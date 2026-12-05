'use client';
// Organizer console. Organizer actions are direct EVM transactions signed by
// the organizer's own key (the contract refuses them through the relayer).
// Door staff use the same page for check-in.
import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ethers } from 'ethers';
import { CONFIG } from '@/config.js';
import { TICKET_ABI } from '@/abi.js';
import { errText, isLiveHost, localProvider, testnetProvider } from '@/lib/live';
import { Roll } from '@/components/ui/roll';
import { Stamp } from '@/components/ui/stamp';
import { askConfirm, askSecret } from '@/components/ui/secret-dialog';
import { EVENTS } from '@/lib/events';
import { SeatAdmin } from './seat-admin';
import { QrScanner } from './qr-scanner';
import { seatLabel, seatOfToken } from '@/lib/seats';

const REGISTRY_ABI = [
  'function setStaff(address eventContract, address staff, bool allowed)',
  'function isStaff(address eventContract, address account) view returns (bool)',
];
type Res = { text: string; tone?: 'ok' | 'bad'; tx?: string } | null;
type Data = {
  regs: number; minted: number; total: number; general: number; blindCount: number; genClaimed: number; blindClaimed: number;
  price: string; blindPrice: string; drawn: boolean; revealed: boolean; cancelled: boolean; deadline: number; seed: string; randomness: string; balance: string;
};
type LogLine = { id: number; t: string; text: string; tone?: 'ok' | 'bad' };

/** ME ID: a DID number becomes keccak256("me-did:" + DID); 0x… is taken as is. */
function meIdOf(text: string) {
  const t = text.trim();
  if (/^0x[0-9a-fA-F]{64}$/.test(t)) return t;
  if (/^\d+$/.test(t)) return ethers.keccak256(ethers.toUtf8Bytes(`me-did:${t}`));
  return ethers.keccak256(ethers.toUtf8Bytes(t));
}
const when = (sec: number) => (sec ? new Date(sec * 1000).toLocaleString('zh-TW', { hour12: false }) : '—');

type Section = 'overview' | 'seats' | 'draw' | 'sale' | 'door' | 'reward' | 'close' | 'log';
const SECTIONS: { id: Section; label: string; hint: string }[] = [
  { id: 'overview', label: '概況', hint: '銷售與登記數據' },
  { id: 'seats', label: '座位圖', hint: '票區、加價、盲盒配位' },
  { id: 'draw', label: '開獎', hint: '登記截止後執行一次' },
  { id: 'sale', label: '售票', hint: '盲盒揭曉、逾期遞補' },
  { id: 'door', label: '入場驗票', hint: '驗票與驗票人員' },
  { id: 'reward', label: '獎勵範圍', hint: '出席加成累計在哪裡' },
  { id: 'close', label: '結算', hint: '缺席、提領、取消' },
  { id: 'log', label: '操作紀錄', hint: '本次操作的交易' },
];

function Op({ title, children, action, res }: { title: string; children: React.ReactNode; action: React.ReactNode; res: Res }) {
  return (
    <div className="grid gap-x-6 gap-y-2 border-b border-rule py-5 first:pt-0 last:border-0 last:pb-0 sm:grid-cols-[minmax(0,1fr)_auto]">
      <div>
        <h3 className="text-[1rem]">{title}</h3>
        <div className="mt-1 text-[.9rem] text-muted">{children}</div>
      </div>
      <div className="sm:pt-1">{action}</div>
      <ResLine res={res} className="sm:col-span-2" />
    </div>
  );
}

function ResLine({ res, className = '' }: { res: Res | undefined; className?: string }) {
  return (
    <AnimatePresence initial={false}>
      {res && <motion.p key={res.text} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}
        className={`result ${className} ${res.tone === 'ok' ? 'result-ok' : res.tone === 'bad' ? 'result-bad' : ''}`} aria-live="polite">{res.text}
        {res.tx && <a className="link ml-2 text-[.85rem]" href={`${CONFIG.testnet.explorerUrl}/zh-TW/tx/${res.tx}`} target="_blank" rel="noopener">查看交易紀錄 ↗</a>}</motion.p>}
    </AnimatePresence>
  );
}

function Panel({ title, desc, children, aside }: { title: string; desc?: string; children: React.ReactNode; aside?: React.ReactNode }) {
  return (
    <section className="card p-5 sm:p-6">
      <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
        <div><h2 className="text-[1.15rem]">{title}</h2>{desc && <p className="mt-0.5 text-[.88rem] text-muted">{desc}</p>}</div>
        {aside}
      </div>
      {children}
    </section>
  );
}

function Kpi({ label, value, sub, bar }: { label: string; value: string | number; sub?: string; bar?: number }) {
  return (
    <div className="card p-5">
      <p className="text-[.8rem] text-muted">{label}</p>
      <p className="wide mt-2 text-[1.9rem] leading-none"><Roll value={String(value)} /></p>
      {bar != null && <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-sunk"><div className="h-full rounded-full bg-pink transition-[width] duration-[var(--d-slow)]" style={{ width: `${Math.min(100, Math.round(bar * 100))}%` }} /></div>}
      {sub && <p className="mt-2 text-[.8rem] text-muted">{sub}</p>}
    </div>
  );
}

export function OrganizerConsole() {
  const live = useRef(false);
  const provider = useRef<ethers.JsonRpcProvider | null>(null);
  const signer = useRef<ethers.Signer | null>(null);
  const ticket = useRef<ethers.Contract | null>(null);
  const registry = useRef<ethers.Contract | null>(null);
  const [addr, setAddr] = useState('');
  const [me, setMe] = useState<string | null>(null);
  const [role, setRole] = useState({ owner: false, staff: false });
  const [data, setData] = useState<Data | null>(null);
  const [res, setRes] = useState<Record<string, Res>>({});
  const [log, setLog] = useState<LogLine[]>([]);
  const [netLine, setNetLine] = useState('');
  const [f, setF] = useState({ expireId: '', ciToken: '', ciMeId: '', staff: '' });
  const [section, setSection] = useState<Section>('overview');
  const [scanning, setScanning] = useState(false);
  const [door, setDoor] = useState<{ ok: boolean; text: string; tokenId?: string; meId?: string; ready?: boolean } | null>(null);
  const [scope, setScope] = useState<{ id: string; label: string; organizer: string } | null>(null);
  const [seriesName, setSeriesName] = useState('');
  const [owned, setOwned] = useState<{ slug: string; title: string; date: string; address: string }[]>([]);
  const [view, setView] = useState<'events' | 'settings' | 'event'>('events');
  const [profile, setProfile] = useState({ name: '', contact: '', email: '', phone: '', payout: '', note: '' });
  const [profileMsg, setProfileMsg] = useState<string | null>(null);
  const logBox = useRef<HTMLOListElement>(null);
  const seq = useRef(0);

  const note = useCallback((text: string, tone?: 'ok' | 'bad') => {
    setLog((l) => [...l, { id: ++seq.current, t: new Date().toLocaleTimeString('zh-TW', { hour12: false }), text, tone }]);
  }, []);
  useEffect(() => { logBox.current?.scrollTo({ top: logBox.current.scrollHeight, behavior: 'smooth' }); }, [log]);
  const put = (k: string, text: string, tone?: 'ok' | 'bad', tx?: string) => setRes((r) => ({ ...r, [k]: { text, tone, tx } }));

  const refresh = useCallback(async () => {
    const t = ticket.current;
    if (!t || !provider.current) return;
    const [regs, minted, total, general, blindCount, genClaimed, blindClaimed, price, blindPrice, drawn, revealed, cancelled, deadline, seed, randomness, owner, balance, scopeId, scopeLabel, organizer] = await Promise.all([
      t.registrantCount(), t.mintedCount(), t.totalTickets(), t.generalTickets(), t.blindBoxCount(), t.generalClaimed(), t.blindBoxClaimed(),
      t.ticketPrice(), t.blindBoxPrice(), t.drawn(), t.blindBoxRevealed(), t.cancelled(), t.registrationDeadline(), t.publishedSeed(), t.drawRandomness(),
      t.owner(), provider.current.getBalance(t.target), t.scopeId(), t.scopeLabel(), t.organizer(),
    ]);
    setScope({ id: scopeId, label: scopeLabel, organizer });
    setData({
      regs: Number(regs), minted: Number(minted), total: Number(total), general: Number(general), blindCount: Number(blindCount),
      genClaimed: Number(genClaimed), blindClaimed: Number(blindClaimed), price: ethers.formatEther(price), blindPrice: ethers.formatEther(blindPrice),
      drawn, revealed, cancelled, deadline: Number(deadline), seed, randomness, balance: ethers.formatEther(balance),
    });
    const a = signer.current ? await signer.current.getAddress() : null;
    const isOwner = !!a && String(owner).toLowerCase() === a.toLowerCase();
    const isStaff = isOwner || (!!a && await registry.current!.isStaff(t.target, a).catch(() => false));
    setRole({ owner: isOwner, staff: isStaff });
  }, []);

  const loadEvent = useCallback(async (address: string) => {
    if (!ethers.isAddress(address)) { note('活動合約地址格式不對。', 'bad'); return; }
    const runner = signer.current ?? provider.current!;
    ticket.current = new ethers.Contract(address, TICKET_ABI, runner);
    try {
      const regAddr = await ticket.current.registry();
      registry.current = new ethers.Contract(regAddr, REGISTRY_ABI, runner);
      await refresh();
      note(`讀取活動 ${address}`);
    } catch (err) { setData(null); note(`讀取失敗：${errText(err)}`, 'bad'); }
  }, [note, refresh]);

  async function setScopeTo(id: string, label: string) {
    if (!ticket.current || !signer.current) return note('請先登入主辦方帳號。', 'bad');
    if (!role.owner) return note('只有主辦方可以更改獎勵範圍。', 'bad');
    try {
      await (await ticket.current.setScope(id, label)).wait();
      await refresh();
      note(`獎勵範圍已改為：${label}`, 'ok');
    } catch (err) { note(`更改失敗：${errText(err)}`, 'bad'); }
  }

  const organizerScope = me ? ethers.keccak256(ethers.solidityPacked(['string', 'address'], ['me-ticket:organizer:', me])) : '';
  const eventScope = ethers.isAddress(addr) ? ethers.keccak256(ethers.solidityPacked(['string', 'address'], ['me-ticket:event:', addr])) : '';
  const scopeText = scope ? (scope.label || (scope.id === ethers.ZeroHash ? '全站共用' : scope.id === organizerScope ? '主辦方全部活動' : scope.id === eventScope ? '本場專屬' : '系列活動')) : '尚未讀取';
  const applySeries = () => {
    const name = seriesName.trim();
    if (!name) return note('請先輸入系列名稱。', 'bad');
    const id = ethers.keccak256(ethers.solidityPacked(['string', 'bytes32'], ['me-ticket:series:', ethers.keccak256(ethers.toUtf8Bytes(name))]));
    void setScopeTo(id, name);
  };

  const discover = useCallback(async (who: string) => {
    const p = provider.current;
    if (!p) return [] as { slug: string; title: string; date: string; address: string }[];
    const found: { slug: string; title: string; date: string; address: string }[] = [];
    await Promise.all(EVENTS.filter((e) => e.open).map(async (e) => {
      try {
        const c = new ethers.Contract(e.address!, ['function owner() view returns (address)'], p);
        if (String(await c.owner()).toLowerCase() === who.toLowerCase()) {
          found.push({ slug: e.slug, title: e.title, date: e.date, address: e.address! });
        }
      } catch { /* not an event contract */ }
    }));
    found.sort((a, b) => a.date.localeCompare(b.date));
    setOwned(found);
    return found;
  }, []);

  function applySeriesAll() {
    const name = seriesName.trim();
    if (!name) return note('請先輸入系列名稱。', 'bad');
    const id = ethers.keccak256(ethers.solidityPacked(['string', 'bytes32'], ['me-ticket:series:', ethers.keccak256(ethers.toUtf8Bytes(name))]));
    void applyScopeAll(id, name);
  }

  async function openEvent(address: string) {
    await loadEvent(address);
    setSection('overview');
    setView('event');
    requestAnimationFrame(() => window.scrollTo({ top: 0, behavior: 'smooth' }));
  }

  async function applyScopeAll(id: string, label: string) {
    if (!signer.current || !owned.length) return note('沒有可套用的活動。', 'bad');
    try {
      for (const e of owned) {
        const c = new ethers.Contract(e.address, TICKET_ABI, signer.current);
        await (await c.setScope(id, label)).wait();
      }
      await refresh();
      put('settings', `已套用到 ${owned.length} 場活動：${label}`, 'ok');
      note(`已套用到 ${owned.length} 場活動：${label}`, 'ok');
    } catch (err) { put('settings', `套用失敗：${errText(err)}`, 'bad'); note(`套用失敗：${errText(err)}`, 'bad'); }
  }

  useEffect(() => {
    live.current = isLiveHost();
    provider.current = live.current ? testnetProvider() : localProvider();
    const a = live.current ? CONFIG.testnet.contractAddress : CONFIG.localContractAddress;
    setAddr(a);
    setNetLine(live.current ? `ME Network 測試網，chainId ${CONFIG.testnet.chainId}` : `本機 Hardhat 節點 ${CONFIG.localRpcUrl}`);
  }, [loadEvent]);


  async function signIn() {
    try {
      if (live.current) {
        const key = await askSecret({
          title: '主辦方登入',
          description: '用主辦方或驗票人員帳號的私鑰簽名。主辦方操作直接上鏈，不經 relayer。',
          secretKinds: ['key'],
          validate: (s) => {
            const hex = s.startsWith('0x') ? s : `0x${s}`;
            try { new ethers.Wallet(hex); return null; } catch { return '私鑰格式不正確。'; }
          },
        });
        if (!key) return;
        const k = key.trim();
        signer.current = new ethers.Wallet(k.startsWith('0x') ? k : `0x${k}`, provider.current!);
      } else {
        signer.current = await provider.current!.getSigner(0);
      }
      const a = await signer.current.getAddress();
      setMe(a);
      note(`登入 ${a}`);
      await discover(a);
      try {
        const ts = Math.floor(Date.now() / 1000);
        const signature = await signer.current!.signMessage(`ME Ticket organizer profile read\n${a}\n${ts}`);
        const r = await fetch('/api/organizer/profile/read', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ address: a, ts, signature }) });
        const j = await r.json();
        if (j.profile) setProfile({ name: j.profile.name ?? '', contact: j.profile.contact ?? '', email: j.profile.email ?? '', phone: j.profile.phone ?? '', payout: j.profile.payout ?? '', note: j.profile.note ?? '' });
      } catch { /* no profile yet */ }
      setView('events');
    } catch (err) { note(`登入失敗：${errText(err)}`, 'bad'); }
  }

  async function saveProfile() {
    if (!signer.current || !me) return;
    const clean = {
      name: profile.name.trim().slice(0, 80),
      contact: profile.contact.trim().slice(0, 60),
      email: profile.email.trim().slice(0, 120),
      phone: profile.phone.trim().slice(0, 40),
      payout: profile.payout.trim().slice(0, 42),
      note: profile.note.trim().slice(0, 300),
    };
    if (clean.payout && !ethers.isAddress(clean.payout)) return setProfileMsg('收款地址格式不正確（0x…）。');
    try {
      const ts = Math.floor(Date.now() / 1000);
      const message = `ME Ticket organizer profile\n${me}\n${ts}\n${JSON.stringify(clean)}`;
      const signature = await signer.current.signMessage(message);
      const r = await fetch('/api/organizer/profile', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ address: me, ts, signature, profile: clean }) });
      const j = await r.json();
      if (!r.ok) return setProfileMsg(`儲存失敗：${j.message ?? j.error}`);
      setProfile(j.profile);
      setProfileMsg('已儲存');
    } catch (err) { setProfileMsg(`儲存失敗：${errText(err)}`); }
  }

  async function send(key: string, label: string, fn: () => Promise<ethers.ContractTransactionResponse>) {
    try {
      put(key, `${label}：送出中…`);
      const tx = await fn();
      put(key, `${label}：處理中，約需 15 秒…`);
      const r = await tx.wait();
      put(key, `${label}完成。`, 'ok', r!.hash);
      note(`${label} 完成 ${r!.hash}`, 'ok');
      await refresh();
    } catch (err) {
      put(key, `${label}失敗：${errText(err)}`, 'bad');
      note(`${label} 失敗：${errText(err)}`, 'bad');
    }
  }
  const t = () => ticket.current!;
  const evMeta = EVENTS.find((e) => e.address?.toLowerCase() === addr.toLowerCase());
  // Door: everything keys on the ME ID. Staff scan the fan's ME Pass code
  // (or type the DID); the backend resolves it through KYC, then we find
  // this ME ID's ticket on-chain and say plainly whether it can enter.
  async function admit(text: string) {
    const raw = text.trim();
    if (!raw) return setDoor({ ok: false, text: '請掃描 ME Pass 或輸入 DID。' });
    setDoor({ ok: true, text: '查詢中…' });
    let who: { did: string; meId: string; kycLevel: string | null; status: string | null };
    try {
      const r = await fetch(`${CONFIG.testnet.relayerUrl}/api/door/identify`, { method: 'POST', headers: { 'content-type': 'application/json' }, credentials: 'include', body: JSON.stringify({ text: raw }) });
      const body = await r.json();
      if (!r.ok) return setDoor({ ok: false, text: body.error === 'no_me_id' ? '這個 ME Pass 沒有測試網的 ME ID。' : body.error === 'bad_request' ? '讀不到 ME ID，請改掃 ME Pass 的個人 QR 碼或輸入 DID。' : 'ME Network 暫時連不上，請稍後再試。' });
      who = body;
    } catch { return setDoor({ ok: false, text: '網路連線不穩，請稍後再試。' }); }
    if (who.status && who.status !== 'DID_STATUS_ACTIVE') return setDoor({ ok: false, text: `DID ${who.did} 目前不是有效狀態。` });
    try {
      const c = t();
      const reg = await c.registrants(who.meId);
      if (!reg.exists) return setDoor({ ok: false, text: `DID ${who.did} 沒有登記這場活動。` });
      if (reg.checkedIn) return setDoor({ ok: false, text: `DID ${who.did} 已經入場過了。` });
      const n = Number(await c.mintedCount());
      let tokenId: string | null = null;
      for (let id = n; id >= 1 && !tokenId; id--) {
        if ((await c.tokenMeId(id)) === who.meId && !(await c.tokenRefunded(id))) tokenId = String(id);
      }
      if (!tokenId) return setDoor({ ok: false, text: `DID ${who.did} 沒有這場的有效票券${reg.isWinner ? '（中籤但尚未付款或已退票）' : ''}。` });
      let seat = '';
      if (evMeta?.seatMap) {
        const st = await seatOfToken(evMeta.seatMap, Number(tokenId)).catch(() => null);
        if (st) seat = `・座位 ${seatLabel(null, st)}`;
      }
      setDoor({ ok: true, text: `DID ${who.did}・票券 #${tokenId}${await c.tokenIsBlindBox(tokenId) ? '・盲盒票' : '・一般票'}${seat}`, tokenId, meId: who.meId, ready: true });
    } catch (e) { setDoor({ ok: false, text: errText(e) }); }
  }
  const onScanCb = useCallback((text: string) => { setScanning(false); void admit(text); },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [addr, evMeta?.seatMap]);
  const signedIn = !!me;
  const d = data;
  const roleText = !me ? '尚未登入，只能檢視' : !data ? '已登入' : role.owner ? '主辦方' : role.staff ? '驗票人員' : '不是這場活動的主辦方或驗票人員';
  const now = Date.now() / 1000;
  const staffAddr = () => { if (!ethers.isAddress(f.staff.trim())) { put('staff', '請輸入有效的 0x 地址。', 'bad'); return null; } return f.staff.trim(); };

  const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
  const inputCls = 'input';

  if (!signedIn) {
    return (
      <div className="relative min-h-[calc(100dvh-var(--head))] overflow-hidden bg-[#0b0d18] text-white">
        <div aria-hidden="true" className="absolute inset-0 bg-[url('/images/organizer-desk-v1.webp')] bg-cover bg-center opacity-30 blur-[2px]" />
        <div className="absolute inset-0 bg-gradient-to-br from-[#0b0d18] via-[#0b0d18]/85 to-transparent" aria-hidden="true" />
        <div className="relative mx-auto grid w-[min(var(--container-page),100%-2.5rem)] gap-10 py-16 lg:grid-cols-[1.1fr_1fr] lg:items-center lg:py-24">
          <div>
            <p className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1 text-[.8rem] backdrop-blur"><span className="size-2 rounded-full bg-[#5fd39a]" aria-hidden="true" />{netLine || ' '}</p>
            <h1 className="mt-5 font-display text-[clamp(2.4rem,1.6rem+3vw,4rem)] leading-[1.05] font-semibold">ME Ticket 主辦方後台</h1>
            <p className="mt-4 max-w-[34rem] text-[1.02rem] text-white/80">建立座位圖、執行公開可驗證的抽籤、現場驗票、結算票款。所有操作由你的主辦方帳號直接簽名上鏈。</p>
            <ul className="mt-8 grid gap-3 text-[.95rem] text-white/85 sm:grid-cols-2">
              {['票區與座位圖設定', '一鍵開獎，結果可重算', '驗票人員指派與入場', '票款、轉讓版稅提領'].map((x) => (
                <li key={x} className="flex items-center gap-2.5"><span className="grid size-5 place-items-center rounded-full bg-pink text-[.7rem]" aria-hidden="true">✓</span>{x}</li>
              ))}
            </ul>
          </div>
          <div className="rounded-[var(--radius-card)] bg-stock p-7 text-ink shadow-[var(--shadow-lift)]">
            <h2 className="text-[1.3rem]">登入</h2>
            <p className="mt-1 text-[.9rem] text-muted">使用主辦方或驗票人員帳號的私鑰。私鑰只在你的瀏覽器裡簽名，不會送到伺服器。</p>
            <button type="button" className="btn btn-lg btn-block mt-6" onClick={signIn}>登入主辦方帳號</button>
            {log.length > 0 && <p className={`result mt-3 ${log[log.length - 1].tone === 'bad' ? 'result-bad' : ''}`}>{log[log.length - 1].text}</p>}
            <p className="mt-6 border-t border-rule pt-4 text-[.82rem] text-muted">還不是主辦方？上架活動請聯絡 ME Ticket 團隊。</p>
          </div>
        </div>
      </div>
    );
  }

  const navBtn = (on: boolean) => `flex shrink-0 cursor-pointer items-center gap-2.5 whitespace-nowrap lg:w-full rounded-[var(--radius-ctl)] px-3 py-2 text-left text-[.92rem] transition-colors duration-[var(--d-quick)] ${on ? 'bg-pink-soft font-bold text-pink-text' : 'text-ink hover:bg-sunk'}`;
  const roleBadge = view === 'event' && d ? (role.owner ? <Stamp tone="blue">主辦方</Stamp> : role.staff ? <Stamp tone="ok">驗票人員</Stamp> : <Stamp>僅檢視</Stamp>) : null;

  return (
    <div className="mx-auto grid w-[min(88rem,100%-2rem)] grid-cols-[minmax(0,1fr)] gap-6 py-6 lg:grid-cols-[15rem_minmax(0,1fr)] lg:gap-8">
      {/* ---- sidebar ---- */}
      <aside className="min-w-0 lg:sticky lg:top-[calc(var(--head)+1.5rem)] lg:self-start">
        <div className="card p-4">
          <div className="flex items-center gap-3">
            <span className="grid size-10 shrink-0 place-items-center rounded-full bg-ink font-bold text-paper">{(profile.name || 'M').slice(0, 1)}</span>
            <div className="min-w-0">
              <p className="truncate font-bold">{profile.name || '未命名主辦方'}</p>
              <p className="truncate font-mono text-[.75rem] text-muted">{me && short(me)}</p>
            </div>
          </div>
          <nav aria-label="主辦方選單" className="mt-4 flex gap-1 overflow-x-auto lg:grid">
            <button type="button" className={navBtn(view === 'events')} onClick={() => { setView('events'); setData(null); }}>
              <span aria-hidden="true">▦</span>我的活動<span className="ml-auto rounded-full bg-sunk px-2 text-[.75rem] text-muted">{owned.length}</span>
            </button>
            <button type="button" className={navBtn(view === 'settings')} onClick={() => { setView('settings'); setData(null); }}><span aria-hidden="true">⚙</span>主辦方設定</button>
          </nav>
          {view === 'event' && (
            <>
              <p className="mt-5 mb-1.5 truncate px-3 text-[.75rem] font-bold tracking-wide text-muted">{evMeta?.title ?? '活動'}</p>
              <nav aria-label="活動管理" className="flex gap-1 overflow-x-auto lg:grid">
                {SECTIONS.map((x) => (
                  <button key={x.id} type="button" className={navBtn(section === x.id)} aria-current={section === x.id ? 'page' : undefined} onClick={() => setSection(x.id)}>{x.label}</button>
                ))}
              </nav>
            </>
          )}
          <div className="mt-5 grid gap-1 border-t border-rule pt-4">
            <p className="px-3 text-[.75rem] text-muted">{netLine}</p>
            <button type="button" className="btn btn-quiet btn-sm justify-start" onClick={signIn}>切換帳號</button>
          </div>
        </div>
      </aside>

      {/* ---- main ---- */}
      <div className="min-w-0">
        {view === 'events' && (
          <div className="grid gap-6">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div><h1 className="text-[1.6rem]">我的活動</h1><p className="text-[.9rem] text-muted">這個帳號名下的活動合約，點選進入管理。</p></div>
            </div>
            <div className="card overflow-hidden">
              <div className="hidden grid-cols-[minmax(0,2.2fr)_1fr_1fr_6rem] gap-4 border-b border-rule bg-sunk/60 px-5 py-2.5 text-[.78rem] font-bold text-muted md:grid">
                <span>活動</span><span>演出日期</span><span>合約</span><span />
              </div>
              <ul className="divide-y divide-rule">
                {owned.map((e) => {
                  const meta = EVENTS.find((x) => x.slug === e.slug);
                  return (
                    <li key={e.address}>
                      <button type="button" onClick={() => void openEvent(e.address)}
                        className="grid w-full cursor-pointer grid-cols-[4.5rem_minmax(0,1fr)] items-center gap-4 px-5 py-4 text-left transition-colors hover:bg-sunk/60 md:grid-cols-[minmax(0,2.2fr)_1fr_1fr_6rem]">
                        <span className="flex min-w-0 items-center gap-4 max-md:contents">
                          <img src={meta?.image} alt="" className="aspect-[4/3] w-[4.5rem] shrink-0 rounded-[8px] object-cover" />
                          <span className="min-w-0">
                            <span className="block truncate font-bold">{e.title}</span>
                            <span className="block truncate text-[.82rem] text-muted">{meta ? `${meta.city} ${meta.venue}` : ''}{meta?.seatMap ? '・劃位' : '・不劃位'}</span>
                          </span>
                        </span>
                        <span className="text-[.88rem] max-md:col-start-2 max-md:-mt-3">{e.date.slice(0, 10)}</span>
                        <span className="hidden font-mono text-[.8rem] text-muted md:block">{short(e.address)}</span>
                        <span className="hidden text-right text-[.88rem] font-bold text-pink-text md:block">管理 →</span>
                      </button>
                    </li>
                  );
                })}
                {owned.length === 0 && <li className="px-5 py-10 text-center text-muted">這個帳號目前不是任何活動的主辦方。</li>}
              </ul>
            </div>
          </div>
        )}

        {view === 'settings' && (
          <div className="grid gap-6">
            <div><h1 className="text-[1.6rem]">主辦方設定</h1><p className="text-[.9rem] text-muted">對外顯示的主辦方資料與所有活動的預設值。</p></div>
            <Panel title="主辦方資料" desc="名稱會公開顯示；聯絡資訊只有你用簽章才讀得到。" aside={<button type="button" className="btn btn-sm" onClick={saveProfile}>儲存</button>}>
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="field">主辦方名稱<input className={inputCls} value={profile.name} onChange={(e) => setProfile({ ...profile, name: e.target.value })} placeholder="例如：ME Live 製作" /></label>
                <label className="field">聯絡人<input className={inputCls} value={profile.contact} onChange={(e) => setProfile({ ...profile, contact: e.target.value })} /></label>
                <label className="field">Email<input className={inputCls} type="email" value={profile.email} onChange={(e) => setProfile({ ...profile, email: e.target.value })} /></label>
                <label className="field">電話<input className={inputCls} value={profile.phone} onChange={(e) => setProfile({ ...profile, phone: e.target.value })} /></label>
                <label className="field sm:col-span-2">收款地址<small>結算與聯絡用途；鏈上提領目前仍轉給主辦方帳號。</small>
                  <input className={`${inputCls} font-mono text-[.88rem]`} value={profile.payout} onChange={(e) => setProfile({ ...profile, payout: e.target.value })} placeholder="0x…" spellCheck={false} /></label>
                <label className="field sm:col-span-2">備註<textarea className={inputCls} rows={2} value={profile.note} onChange={(e) => setProfile({ ...profile, note: e.target.value })} /></label>
              </div>
              {profileMsg && <p className={`result mt-3 ${profileMsg === '已儲存' ? 'result-ok' : 'result-bad'}`}>{profileMsg}</p>}
            </Panel>
            <Panel title="預設獎勵範圍" desc={`一次套用到你名下全部 ${owned.length} 場活動，活動內仍可個別調整。`}>
              <div className="flex flex-wrap gap-2">
                <button type="button" className="btn btn-ghost btn-sm" disabled={!owned.length} onClick={() => void applyScopeAll(organizerScope, '主辦方全部活動')}>主辦方全部活動</button>
                <button type="button" className="btn btn-ghost btn-sm" disabled={!owned.length} onClick={() => void applyScopeAll(ethers.ZeroHash, '全站共用')}>全站共用</button>
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <input className={`${inputCls} h-9 min-w-[14rem] flex-1 py-1.5`} placeholder="系列名稱，例如：ME 2026 巡演" value={seriesName} onChange={(e) => setSeriesName(e.target.value)} />
                <button type="button" className="btn btn-sm" disabled={!owned.length} onClick={applySeriesAll}>套用系列</button>
              </div>
              <ResLine res={res.settings} className="mt-3" />
            </Panel>
            <Panel title="用合約地址開啟活動" desc="開啟不在清單上的活動（例如你被指派為驗票人員的場次）。">
              <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); void openEvent(addr.trim()); }}>
                <label className="field min-w-[18rem] flex-1">活動合約地址<input className={`${inputCls} font-mono text-[.88rem]`} value={addr} onChange={(e) => setAddr(e.target.value)} spellCheck={false} /></label>
                <button type="submit" className="btn">開啟</button>
              </form>
            </Panel>
          </div>
        )}

        {view === 'event' && (
          <div className="grid gap-6">
            {/* event header */}
            <div className="card flex flex-wrap items-center gap-5 p-5">
              {evMeta && <img src={evMeta.image} alt="" className="aspect-[16/9] w-full shrink-0 rounded-[10px] object-cover sm:w-36" />}
              <div className="min-w-[14rem] flex-1">
                <button type="button" className="mb-1 cursor-pointer text-[.82rem] text-muted hover:text-ink" onClick={() => { setView('events'); setData(null); }}>← 我的活動</button>
                <h1 className="text-[1.45rem] leading-tight">{evMeta?.title ?? '活動管理'}</h1>
                <p className="text-[.85rem] text-muted">{evMeta ? `${evMeta.date.replace('T', ' ')}・${evMeta.city} ${evMeta.venue}` : ''}<span className="ml-2 font-mono">{short(addr)}</span></p>
              </div>
              {d && (
                <ul aria-label="活動狀態" className="flex flex-wrap gap-2">
                  <li>{roleBadge}</li>
                  <li><Stamp tone={d.cancelled ? 'pink' : now < d.deadline ? 'pink' : d.drawn ? 'blue' : 'muted'}>{d.cancelled ? '已取消' : now < d.deadline ? '登記中' : d.drawn ? '已開獎' : '待開獎'}</Stamp></li>
                </ul>
              )}
            </div>
            {!d && <p className="text-muted">讀取活動資料中…</p>}

            {d && section === 'overview' && (
              <>
                <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                  <Kpi label="登記人數" value={d.regs.toLocaleString()} sub="一個 ME ID 一筆" />
                  <Kpi label="已售出" value={`${d.minted} / ${d.total}`} bar={d.total ? d.minted / d.total : 0} sub={`售出率 ${d.total ? Math.round((d.minted / d.total) * 100) : 0}%`} />
                  <Kpi label="一般票" value={`${d.genClaimed} / ${d.general}`} bar={d.general ? d.genClaimed / d.general : 0} sub={`票價 ${d.price} MEC`} />
                  <Kpi label="合約餘額" value={d.balance} sub="MEC，可於結算提領" />
                </div>
                <div className="grid gap-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
                  <Panel title="活動進度">
                    <ol className="grid gap-4">
                      {[
                        { t: '設定座位圖', done: true, note: evMeta?.seatMap ? '到「座位圖」調整票區' : '本場不劃位' },
                        { t: '登記抽籤', done: now >= d.deadline, note: `截止 ${when(d.deadline)}` },
                        { t: '開獎', done: d.drawn, note: d.drawn ? `亂數 ${d.randomness.slice(0, 12)}…` : '登記截止後執行' },
                        { t: '選位與付款', done: d.drawn && d.genClaimed >= d.general, note: `一般票 ${d.genClaimed}/${d.general}、盲盒 ${d.blindClaimed}/${d.blindCount}` },
                        { t: '入場與結算', done: false, note: '演出當天驗票，結束後結算' },
                      ].map((x, i) => (
                        <li key={x.t} className="flex items-start gap-3">
                          <span className={`grid size-7 shrink-0 place-items-center rounded-full text-[.8rem] font-bold ${x.done ? 'bg-blue text-on-blue' : 'bg-sunk text-muted'}`}>{x.done ? '✓' : i + 1}</span>
                          <div><p className="font-bold">{x.t}</p><p className="text-[.85rem] text-muted">{x.note}</p></div>
                        </li>
                      ))}
                    </ol>
                  </Panel>
                  <Panel title="票種">
                    <dl className="grid gap-3 text-[.92rem]">
                      <div className="flex justify-between border-b border-rule pb-3"><dt>一般票</dt><dd className="font-bold">{d.price} MEC・{d.general} 張</dd></div>
                      <div className="flex justify-between border-b border-rule pb-3"><dt>盲盒票</dt><dd className="font-bold">{d.blindPrice} MEC・{d.blindCount} 張</dd></div>
                      <div className="flex justify-between"><dt>盲盒揭曉</dt><dd className="font-bold">{d.revealed ? '已揭曉' : '未揭曉'}</dd></div>
                    </dl>
                  </Panel>
                </div>
              </>
            )}

            {d && section === 'seats' && (
              <Panel title="座位圖" desc="開獎前設定票區、加價與座位數，開獎後鎖定。盲盒票在開獎後由系統隨機配位。">
                <SeatAdmin seatMap={evMeta?.seatMap} ticket={addr} signer={signer.current} owner={role.owner} drawn={d.drawn} onLog={note} />
              </Panel>
            )}

            {d && section === 'draw' && (
              <Panel title="開獎" desc="登記截止後由主辦方執行，只能一次。">
                <dl className="tfield mb-6 grid gap-4 sm:grid-cols-3">
                  <div><dt>登記截止</dt><dd>{when(d.deadline)}</dd></div>
                  <div><dt>公開種子（雜湊）</dt><dd><code>{`${d.seed.slice(0, 14)}…`}</code></dd></div>
                  <div><dt>抽籤亂數</dt><dd><code>{d.drawn ? `${d.randomness.slice(0, 14)}…` : '尚未開獎'}</code></dd></div>
                </dl>
                <Op title="執行開獎" res={res.draw ?? null} action={<button type="button" className="btn" disabled={!role.owner || d.drawn || d.cancelled}
                  onClick={async () => { if (await askConfirm({ title: '現在開獎？', description: `共 ${d.regs} 人登記。開獎只能執行一次，結果寫上鏈後無法更改。`, confirmLabel: '開獎' })) void send('draw', '開獎', async () => { const est = await t().drawWinners.estimateGas(); return t().drawWinners({ gasLimit: (est * 3n) / 2n }); }); }}>開獎</button>}>
                  依共用權重做單次加權抽籤，任何人都能用公開種子與開獎區塊重算結果。
                </Op>
              </Panel>
            )}

            {d && section === 'sale' && (
              <Panel title="售票" desc="抽中者 24 小時內選位付款，逾期由候補遞補。">
                <Op title="揭曉盲盒票面" res={res.reveal ?? null} action={<button type="button" className="btn btn-ghost" disabled={!role.owner || d.revealed || !d.drawn || d.cancelled}
                  onClick={() => send('reveal', '揭曉盲盒', () => t().revealBlindBox())}>揭曉盲盒</button>}>
                  一般票售完後才能揭曉，盲盒票會換成正式票面。
                </Op>
                <Op title="處理逾期未領" res={res.expire ?? null} action={<button type="button" className="btn btn-ghost"
                  onClick={() => { if (!f.expireId.trim()) return put('expire', '請輸入 ME ID。', 'bad'); void send('expire', '遞補', () => t().expireClaim(meIdOf(f.expireId))); }}>遞補</button>}>
                  輸入逾期者的 ME ID（DID 數字或 0x 雜湊），名額遞補給候補第一位。
                  <label className="field mt-3 max-w-[24rem] text-ink">ME ID<input className={inputCls} value={f.expireId} onChange={(e) => setF({ ...f, expireId: e.target.value })} spellCheck={false} /></label>
                </Op>
              </Panel>
            )}

            {d && section === 'door' && (
              <div className="grid gap-6 xl:grid-cols-2">
                <Panel title="驗票" desc="掃描持票人 ME Pass 上的 QR 碼，以 ME ID 查出這場的票券，有效才放行。入場後票券升級為收藏版，下一場權重 +1%。">
                  <button type="button" className="btn btn-dark btn-lg btn-block" disabled={!role.staff} onClick={() => setScanning(true)}>
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3M7 12h10" /></svg>
                    掃描 ME Pass
                  </button>
                  {!role.staff && <p className="mt-2 text-[.82rem] text-muted">只有主辦方或驗票人員可以驗票。</p>}
                  <form className="mt-4 flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); void admit(f.ciToken); }}>
                    <label className="field flex-1">或手動輸入 DID／ME 地址<input className={inputCls} placeholder="例如 2612035956159" value={f.ciToken} onChange={(e) => setF({ ...f, ciToken: e.target.value })} /></label>
                    <button type="submit" className="btn btn-ghost">查詢</button>
                  </form>
                  {door && (
                    <div className={`mt-4 rounded-[var(--radius-card)] border-2 p-4 ${door.ok ? 'border-ok bg-[color-mix(in_srgb,var(--ok)_8%,transparent)]' : 'border-bad bg-[color-mix(in_srgb,var(--bad)_8%,transparent)]'}`}>
                      <p className={`text-[1.15rem] font-bold ${door.ok ? 'text-ok' : 'text-bad'}`}>{door.ok ? (door.ready ? '✓ 可以入場' : '查詢中') : '✕ 無法入場'}</p>
                      <p className="mt-1 text-[.92rem]">{door.text}</p>
                      {door.ready && door.tokenId && (
                        <button type="button" className="btn btn-lg btn-block mt-3" onClick={() => void send('checkin', `票券 #${door.tokenId} 入場`, () => t().checkIn(door.tokenId!, door.meId!)).then(() => setDoor(null))}>確認放行</button>
                      )}
                    </div>
                  )}
                  <ResLine res={res.checkin} className="mt-3" />
                </Panel>
                <Panel title="驗票人員" desc="指派或取消驗票人員的錢包地址，只有主辦方可以設定。">
                  <label className="field">驗票人員地址<input className={`${inputCls} font-mono text-[.88rem]`} placeholder="0x…" value={f.staff} onChange={(e) => setF({ ...f, staff: e.target.value })} spellCheck={false} /></label>
                  <div className="mt-4 flex flex-wrap gap-2">
                    <button type="button" className="btn" disabled={!role.owner} onClick={() => { const a = staffAddr(); if (a) void send('staff', '指派驗票人員', () => registry.current!.setStaff(t().target, a, true)); }}>指派</button>
                    <button type="button" className="btn btn-ghost" disabled={!role.owner} onClick={() => { const a = staffAddr(); if (a) void send('staff', '取消指派', () => registry.current!.setStaff(t().target, a, false)); }}>取消指派</button>
                    <button type="button" className="btn btn-quiet" onClick={async () => { const a = staffAddr(); if (!a || !registry.current) return; const yes = await registry.current.isStaff(t().target, a); put('staff', yes ? `${a} 是這場活動的驗票人員。` : `${a} 不是驗票人員。`); }}>查詢</button>
                  </div>
                  <ResLine res={res.staff} className="mt-3" />
                </Panel>
              </div>
            )}

            {d && section === 'reward' && (
              <Panel title="獎勵範圍" desc="出席加成（+1%）與累計場次記在哪個範圍。">
                <p className="mb-4 text-[.95rem]">目前：<span className="font-bold">{scopeText}</span></p>
                <div className="grid gap-3 sm:grid-cols-3">
                  {[
                    { id: organizerScope, label: '主辦方全部活動', d: '在你所有活動間累計' },
                    { id: eventScope, label: '本場專屬', d: '只在這場活動有效' },
                    { id: ethers.ZeroHash, label: '全站共用', d: '所有主辦方共用' },
                  ].map((o) => (
                    <button key={o.label} type="button" disabled={!role.owner || !scope} onClick={() => void setScopeTo(o.id, o.label)}
                      className={`cursor-pointer rounded-[var(--radius-card)] border p-4 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${scope?.id === o.id ? 'border-pink bg-pink-soft' : 'border-rule hover:border-ink'}`}>
                      <p className="font-bold">{o.label}</p><p className="mt-1 text-[.82rem] text-muted">{o.d}</p>
                    </button>
                  ))}
                </div>
                <div className="mt-4 flex flex-wrap items-center gap-2">
                  <input className={`${inputCls} h-9 min-w-[14rem] flex-1 py-1.5`} placeholder="系列名稱，例如：ME 2026 巡演" value={seriesName} onChange={(e) => setSeriesName(e.target.value)} />
                  <button type="button" className="btn btn-sm" disabled={!role.owner} onClick={applySeries}>套用系列</button>
                </div>
              </Panel>
            )}

            {d && section === 'close' && (
              <Panel title="結算" desc="活動結束後執行。">
                <Op title="結算缺席" res={res.settle ?? null} action={<button type="button" className="btn btn-ghost" disabled={!role.owner} onClick={() => send('settle', '結算缺席', () => t().settleNoShows())}>結算缺席</button>}>
                  領了票卻沒入場的人，下一場權重 −5%。
                </Op>
                <Op title="提領收入" res={res.withdraw ?? null} action={<button type="button" className="btn btn-ghost" disabled={!role.owner} onClick={() => send('withdraw', '提領', () => t().withdrawOrganizer())}>提領 {d.balance} MEC</button>}>
                  票款與轉讓版稅提領到主辦方帳號。座位加價在座位圖合約，需另外結算。
                </Op>
                <Op title="取消活動" res={res.cancel ?? null} action={<button type="button" className="btn btn-danger" disabled={!role.owner || d.cancelled}
                  onClick={async () => { if (await askConfirm({ title: '取消這場活動？', description: '所有已領的票會自動退款，無法復原。', confirmLabel: '確定取消活動', danger: true })) void send('cancel', '取消活動', () => t().cancelEvent()); }}>取消活動</button>}>
                  所有已領的票自動以 MEC 按票面價退款（含套票加價），無法復原。
                </Op>
              </Panel>
            )}

            {d && section === 'log' && (
              <Panel title="操作紀錄" desc="這次登入後的操作與交易。">
                <ol ref={logBox} className="max-h-[28rem] overflow-auto rounded-[10px] bg-[var(--footer)] p-4 font-mono text-[.84rem] leading-relaxed text-[var(--footer-ink)]">
                  {log.length === 0 && <li className="opacity-60">尚無操作。</li>}
                  {log.map((l) => (
                    <li key={l.id} className="wrap-anywhere"><span className="opacity-55">{l.t}</span>{'  '}<span className={l.tone === 'bad' ? 'text-[#ff8fb5]' : l.tone === 'ok' ? 'text-[#7fe0b0]' : ''}>{l.text}</span></li>
                  ))}
                </ol>
              </Panel>
            )}
          </div>
        )}
      </div>
      {scanning && <QrScanner onResult={onScanCb} onClose={() => setScanning(false)} />}
    </div>
  );
}
