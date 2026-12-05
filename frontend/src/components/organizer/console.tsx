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

const REGISTRY_ABI = [
  'function setStaff(address eventContract, address staff, bool allowed)',
  'function isStaff(address eventContract, address account) view returns (bool)',
];
type Res = { text: string; tone?: 'ok' | 'bad' } | null;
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

const PHASES = [
  { id: 'ph-seat', label: '座位圖', dot: 'bg-blue' },
  { id: 'ph-draw', label: '開獎', dot: 'bg-pink' },
  { id: 'ph-sale', label: '售票', dot: 'bg-yellow' },
  { id: 'ph-door', label: '入場', dot: 'bg-blue' },
  { id: 'ph-close', label: '結算', dot: 'bg-ink' },
  { id: 'ph-log', label: '操作紀錄', dot: 'bg-rule' },
];

function Op({ title, children, action, res }: { title: string; children: React.ReactNode; action: React.ReactNode; res: Res }) {
  return (
    <div className="grid gap-x-6 gap-y-2 border-b border-dashed border-rule py-5 first:pt-0 last:border-0 last:pb-0 sm:grid-cols-[minmax(0,1fr)_auto]">
      <div>
        <h3 className="text-[1.05rem]">{title}</h3>
        <div className="mt-1 text-[.93rem] text-muted">{children}</div>
      </div>
      <div className="sm:pt-1">{action}</div>
      <AnimatePresence initial={false}>
        {res && <motion.p key={res.text} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}
          className={`result sm:col-span-2 ${res.tone === 'ok' ? 'result-ok' : res.tone === 'bad' ? 'result-bad' : ''}`} aria-live="polite">{res.text}</motion.p>}
      </AnimatePresence>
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
  const [active, setActive] = useState('ph-draw');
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
  const put = (k: string, text: string, tone?: 'ok' | 'bad') => setRes((r) => ({ ...r, [k]: { text, tone } }));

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

  // Side nav follows the phase in view.
  useEffect(() => {
    const io = new IntersectionObserver((es) => es.forEach((e) => e.isIntersecting && setActive(e.target.id)), { rootMargin: '-30% 0px -60% 0px' });
    PHASES.forEach((p) => { const el = document.getElementById(p.id); if (el) io.observe(el); });
    return () => io.disconnect();
  }, []);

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
      put(key, `${label}：等待上鏈 ${tx.hash}`);
      const r = await tx.wait();
      put(key, `${label}完成：區塊 ${r!.blockNumber}，交易 ${r!.hash}`, 'ok');
      note(`${label} 完成 ${r!.hash}`, 'ok');
      await refresh();
    } catch (err) {
      put(key, `${label}失敗：${errText(err)}`, 'bad');
      note(`${label} 失敗：${errText(err)}`, 'bad');
    }
  }
  const t = () => ticket.current!;
  const signedIn = !!me;
  const d = data;
  const roleText = !me ? '尚未登入，只能檢視' : !data ? '已登入' : role.owner ? '主辦方' : role.staff ? '驗票人員' : '不是這場活動的主辦方或驗票人員';
  const now = Date.now() / 1000;
  const staffAddr = () => { if (!ethers.isAddress(f.staff.trim())) { put('staff', '請輸入有效的 0x 地址。', 'bad'); return null; } return f.staff.trim(); };

  return (
    <>
      <section aria-labelledby="consoleTitle" className="relative overflow-hidden bg-band text-band-ink">
        <div className="absolute inset-y-0 right-0 hidden w-[34%] border-l-2 border-dashed border-band-ink/50 bg-[url('/images/organizer-desk-v1.webp')] bg-cover bg-center lg:block" aria-hidden="true" />
        <div className="relative mx-auto w-[min(var(--container-page),100%-2.5rem)] py-12">
          <div className="max-w-[40rem] lg:max-w-[58%]">
            <p className="mb-3 inline-flex items-center gap-2 text-[.9rem] font-bold"><span className="size-2 rounded-full bg-yellow" aria-hidden="true" />{netLine || ' '}</p>
            {view === 'event' ? (
              <>
                <button type="button" className="mb-3 cursor-pointer text-[.9rem] font-bold underline-offset-4 hover:underline" onClick={() => { setView('events'); setData(null); }}>← 我的活動</button>
                <h1 id="consoleTitle" className="wide text-[clamp(2.4rem,1.4rem+3vw,3.6rem)] leading-none">{EVENTS.find((e) => e.address?.toLowerCase() === addr.toLowerCase())?.title ?? '活動管理'}</h1>
                <p className="mt-3 font-mono text-[.85rem] text-band-ink/80">{addr}</p>
                <div className="mt-5 rounded-[var(--radius-ctl)] border border-band-ink/30 p-4">
                  <p className="text-[.8rem] font-bold tracking-wide">這場活動的獎勵範圍</p>
                  <p className="mt-1 text-[.95rem]">目前：<span className="font-bold">{scopeText}</span></p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button type="button" className="btn btn-sm btn-on-band" disabled={!role.owner || !scope} onClick={() => void setScopeTo(organizerScope, '主辦方全部活動')}>主辦方全部</button>
                    <button type="button" className="btn btn-sm btn-on-band" disabled={!role.owner || !scope} onClick={() => void setScopeTo(eventScope, '本場專屬')}>本場專屬</button>
                    <button type="button" className="btn btn-sm btn-on-band" disabled={!role.owner || !scope} onClick={() => void setScopeTo(ethers.ZeroHash, '全站共用')}>全站共用</button>
                  </div>
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <input className="input h-9 min-w-[14rem] flex-1 border-band-ink/50 bg-band-ink/10 text-band-ink" placeholder="系列名稱，例如：ME 2026 巡演" value={seriesName} onChange={(e) => setSeriesName(e.target.value)} />
                    <button type="button" className="btn btn-sm btn-on-band" disabled={!role.owner} onClick={applySeries}>套用系列</button>
                  </div>
                </div>
              </>
            ) : (
              <>
                <h1 id="consoleTitle" className="wide text-[clamp(2.4rem,1.6rem+3vw,4rem)] leading-none">主辦方</h1>
                <p className="mt-4 text-band-ink/85">管理你的活動、獎勵範圍與現場驗票。所有操作都由主辦方帳號直接上鏈。</p>
                <div className="mt-5 flex flex-wrap items-center gap-3">
                  <button type="button" className="btn btn-on-band" onClick={signIn}>{signedIn ? '切換帳號' : '登入主辦方帳號'}</button>
                  <p className="text-[.9rem] text-band-ink/85">{me ? `${me.slice(0, 8)}…${me.slice(-6)}，${roleText}` : roleText}</p>
                </div>
                {signedIn ? (
                  <>
                    <div role="tablist" aria-label="主辦方" className="mt-6 flex gap-1 border-b border-band-ink/30">
                      <button type="button" role="tab" aria-selected={view === 'events'} onClick={() => setView('events')}
                        className={`cursor-pointer px-4 pt-2 pb-2.5 text-[.95rem] font-bold ${view === 'events' ? 'border-b-[3px] border-band-ink text-band-ink' : 'text-band-ink/70 hover:text-band-ink'}`}>我的活動 <span className="opacity-70">{owned.length}</span></button>
                      <button type="button" role="tab" aria-selected={view === 'settings'} onClick={() => setView('settings')}
                        className={`cursor-pointer px-4 pt-2 pb-2.5 text-[.95rem] font-bold ${view === 'settings' ? 'border-b-[3px] border-band-ink text-band-ink' : 'text-band-ink/70 hover:text-band-ink'}`}>設定</button>
                    </div>
                    {view === 'events' ? (
                      <ul className="mt-4 divide-y divide-band-ink/30 border-y border-band-ink/30">
                        {owned.map((e) => (
                          <li key={e.address}>
                            <button type="button" onClick={() => void openEvent(e.address)}
                              className="flex w-full flex-wrap items-center justify-between gap-3 py-3 text-left transition-colors hover:bg-band-ink/10">
                              <span className="min-w-0">
                                <span className="block text-[.98rem] font-bold">{e.title}</span>
                                <span className="block text-[.78rem] opacity-75">{e.date.slice(0, 10)} · {e.address.slice(0, 10)}…{e.address.slice(-6)}</span>
                              </span>
                              <span className="shrink-0 text-[.85rem] font-bold">管理 →</span>
                            </button>
                          </li>
                        ))}
                        {owned.length === 0 && <li className="py-3 text-[.9rem] opacity-80">這個帳號目前不是任何活動的 owner。</li>}
                      </ul>
                    ) : (
                      <div className="mt-4 grid gap-4">
                        <div className="rounded-[var(--radius-ctl)] border border-band-ink/30 p-4">
                          <p className="text-[.8rem] font-bold tracking-wide">登入帳號</p>
                          <p className="mt-1 font-mono text-[.88rem]">{me}</p>
                        </div>
                        <div className="rounded-[var(--radius-ctl)] border border-band-ink/30 p-4">
                          <p className="text-[.8rem] font-bold tracking-wide">主辦方資料</p>
                          <div className="mt-3 grid gap-3 sm:grid-cols-2">
                            <label className="field text-band-ink/80">主辦方名稱
                              <input className="input border-band-ink/50 bg-band-ink/10 text-band-ink" value={profile.name} onChange={(e) => setProfile({ ...profile, name: e.target.value })} placeholder="例如：ME Live 製作" />
                            </label>
                            <label className="field text-band-ink/80">聯絡人
                              <input className="input border-band-ink/50 bg-band-ink/10 text-band-ink" value={profile.contact} onChange={(e) => setProfile({ ...profile, contact: e.target.value })} />
                            </label>
                            <label className="field text-band-ink/80">Email
                              <input className="input border-band-ink/50 bg-band-ink/10 text-band-ink" type="email" value={profile.email} onChange={(e) => setProfile({ ...profile, email: e.target.value })} />
                            </label>
                            <label className="field text-band-ink/80">電話
                              <input className="input border-band-ink/50 bg-band-ink/10 text-band-ink" value={profile.phone} onChange={(e) => setProfile({ ...profile, phone: e.target.value })} />
                            </label>
                          </div>
                          <label className="field mt-3 text-band-ink/80">收款地址（0x…）
                            <input className="input border-band-ink/50 bg-band-ink/10 font-mono text-[.88rem] text-band-ink" value={profile.payout} onChange={(e) => setProfile({ ...profile, payout: e.target.value })} placeholder="0x…" spellCheck={false} />
                          </label>
                          <label className="field mt-3 text-band-ink/80">備註
                            <textarea className="input border-band-ink/50 bg-band-ink/10 text-band-ink" rows={2} value={profile.note} onChange={(e) => setProfile({ ...profile, note: e.target.value })} />
                          </label>
                          <p className="mt-2 text-[.78rem] text-band-ink/70">收款地址作為結算與聯絡用途；鏈上提領目前仍轉給主辦方 owner。</p>
                          <div className="mt-3 flex flex-wrap items-center gap-3">
                            <button type="button" className="btn btn-sm btn-on-band" onClick={saveProfile}>儲存主辦方資料</button>
                            {profileMsg && <p className="text-[.85rem]">{profileMsg}</p>}
                          </div>
                        </div>
                        <div className="rounded-[var(--radius-ctl)] border border-band-ink/30 p-4">
                          <p className="text-[.8rem] font-bold tracking-wide">預設獎勵範圍</p>
                          <p className="mt-1 text-[.9rem] text-band-ink/80">套用到你名下所有活動（{owned.length} 場）。活動內仍可個別調整。</p>
                          <div className="mt-3 flex flex-wrap gap-2">
                            <button type="button" className="btn btn-sm btn-on-band" disabled={!owned.length} onClick={() => void applyScopeAll(organizerScope, '主辦方全部活動')}>主辦方全部</button>
                            <button type="button" className="btn btn-sm btn-on-band" disabled={!owned.length} onClick={() => void applyScopeAll(ethers.ZeroHash, '全站共用')}>全站共用</button>
                          </div>
                          <div className="mt-3 flex flex-wrap items-center gap-2">
                            <input className="input h-9 min-w-[14rem] flex-1 border-band-ink/50 bg-band-ink/10 text-band-ink" placeholder="系列名稱，例如：ME 2026 巡演" value={seriesName} onChange={(e) => setSeriesName(e.target.value)} />
                            <button type="button" className="btn btn-sm btn-on-band" disabled={!owned.length} onClick={applySeriesAll}>套用系列到全部活動</button>
                          </div>
                          {res.settings && <p className={`mt-3 text-[.88rem] ${res.settings.tone === 'ok' ? 'text-[#7fe0b0]' : 'text-[#ff8fb5]'}`}>{res.settings.text}</p>}
                        </div>
                        <details className="text-[.85rem]">
                          <summary className="cursor-pointer opacity-80">用合約地址開啟其他活動</summary>
                          <form className="mt-2 flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); void openEvent(addr.trim()); }}>
                            <label className="field min-w-[18rem] flex-1">活動合約地址
                              <input className="input border-band-ink/50 bg-band-ink/10 font-mono text-[.88rem] text-band-ink hover:border-band-ink" value={addr} onChange={(e) => setAddr(e.target.value)} spellCheck={false} />
                            </label>
                            <button type="submit" className="btn btn-on-band">開啟</button>
                          </form>
                        </details>
                      </div>
                    )}
                  </>
                ) : (
                  <p className="mt-6 text-band-ink/80">登入後會列出你名下的活動。</p>
                )}
              </>
            )}
          </div>
        </div>
      </section>

      {view === 'event' && (
      <div className="mx-auto w-[min(var(--container-page),100%-2.5rem)]">
        <dl aria-label="活動數據" className="tfield card mt-8 grid grid-cols-2 overflow-hidden sm:grid-cols-3 lg:grid-cols-5">
          {[
            ['登記人數', d ? d.regs.toLocaleString() : '—', '一個 ME ID 一筆', 'text-blue-text'],
            ['已領票', d ? d.minted : '—', d ? `總票數 ${d.total}` : '總票數 —', 'text-pink-text'],
            ['一般票', d ? `${d.genClaimed}/${d.general}` : '—', d ? `票價 ${d.price} MEC` : '票價 —', ''],
            ['盲盒票', d ? `${d.blindClaimed}/${d.blindCount}` : '—', d ? `票價 ${d.blindPrice} MEC` : '票價 —', ''],
            ['合約餘額', d ? d.balance : '—', 'MEC', ''],
          ].map(([k, v, sub, tone]) => (
            <div key={k as string} className="border-dashed border-rule px-4 py-4 [&:not(:first-child)]:border-l">
              <dt>{k}</dt>
              <dd className={`wide mt-1 text-[1.75rem] leading-none ${tone}`}><Roll value={v as string} /></dd>
              <small className="mt-1 block text-[.78rem] text-muted">{sub}</small>
            </div>
          ))}
        </dl>
        {d && (
          <ul aria-label="活動狀態" className="mt-4 flex flex-wrap gap-2">
            <li><Stamp tone={d.cancelled ? 'pink' : 'blue'}>{d.cancelled ? '已取消' : '進行中'}</Stamp></li>
            <li><Stamp tone={now < d.deadline ? 'blue' : 'muted'}>{now < d.deadline ? '登記中' : '登記已截止'}</Stamp></li>
            <li><Stamp tone={d.drawn ? 'blue' : 'muted'} slam={d.drawn}>{d.drawn ? '已開獎' : '尚未開獎'}</Stamp></li>
            <li><Stamp tone={d.revealed ? 'blue' : 'muted'}>{d.revealed ? '盲盒已揭曉' : '盲盒未揭曉'}</Stamp></li>
          </ul>
        )}

        <div className="mt-10 grid gap-8 lg:grid-cols-[11rem_minmax(0,1fr)]">
          <nav aria-label="後台段落" className="top-[calc(var(--head)+1.25rem)] flex gap-1 self-start overflow-x-auto lg:sticky lg:grid">
            {PHASES.map((p) => (
              <a key={p.id} href={`#${p.id}`} className={`relative flex shrink-0 items-center gap-2.5 rounded-[var(--radius-ctl)] px-3 py-2 text-[.93rem] font-bold no-underline ${active === p.id ? 'text-ink' : 'text-muted hover:text-ink'}`}>
                {active === p.id && <motion.span layoutId="phase" className="absolute inset-0 rounded-[var(--radius-ctl)] bg-stock" transition={{ type: 'spring', stiffness: 500, damping: 40 }} />}
                <span className={`relative size-2 rounded-full ${p.dot}`} aria-hidden="true" /><span className="relative">{p.label}</span>
              </a>
            ))}
          </nav>

          <div className="grid min-w-0 gap-12">
            <section id="ph-seat" aria-labelledby="ph-seat-h" className="scroll-mt-[calc(var(--head)+1rem)]">
              <h2 id="ph-seat-h" className="mb-4 flex flex-wrap items-baseline gap-x-3 pb-1 text-[1.3rem]">座位圖 <small className="text-[.88rem] font-normal text-muted">開獎前設定票區與座位，開獎後鎖定</small></h2>
              <div className="card p-6">
                <SeatAdmin seatMap={EVENTS.find((e) => e.address?.toLowerCase() === addr.toLowerCase())?.seatMap} ticket={addr}
                  signer={signer.current} owner={role.owner} drawn={!!d?.drawn} onLog={note} />
              </div>
            </section>

            <section id="ph-draw" aria-labelledby="ph-draw-h" className="scroll-mt-[calc(var(--head)+1rem)]">
              <h2 id="ph-draw-h" className="mb-4 flex flex-wrap items-baseline gap-x-3 pb-1 text-[1.3rem]">開獎 <small className="text-[.88rem] font-normal text-muted">登記截止後由主辦方執行，只能一次</small></h2>
              <dl className="tfield mb-5 grid gap-3 sm:grid-cols-3">
                <div><dt>登記截止</dt><dd>{d ? when(d.deadline) : '—'}</dd></div>
                <div><dt>公開種子（雜湊）</dt><dd><code>{d ? `${d.seed.slice(0, 14)}…` : '—'}</code></dd></div>
                <div><dt>抽籤亂數</dt><dd><code>{d ? (d.drawn ? `${d.randomness.slice(0, 14)}…` : '尚未開獎') : '—'}</code></dd></div>
              </dl>
              <div className="card p-6">
                <Op title="執行開獎" res={res.draw ?? null} action={<button type="button" className="btn" disabled={!role.owner || !d || d.drawn || d.cancelled}
                  onClick={() => send('draw', '開獎', async () => { const est = await t().drawWinners.estimateGas(); return t().drawWinners({ gasLimit: (est * 3n) / 2n }); })}>開獎</button>}>
                  依共用權重做單次加權抽籤，結果寫上鏈，任何人都能用公開種子與開獎區塊重算。
                </Op>
              </div>
            </section>

            <section id="ph-sale" aria-labelledby="ph-sale-h" className="scroll-mt-[calc(var(--head)+1rem)]">
              <h2 id="ph-sale-h" className="mb-4 flex flex-wrap items-baseline gap-x-3 pb-1 text-[1.3rem]">售票 <small className="text-[.88rem] font-normal text-muted">抽中者 24 小時內領票，逾期遞補候補</small></h2>
              <div className="card p-6">
                <Op title="揭曉盲盒座位" res={res.reveal ?? null} action={<button type="button" className="btn btn-ghost" disabled={!role.owner || !d || d.revealed || !d.drawn || d.cancelled}
                  onClick={() => send('reveal', '揭曉盲盒', () => t().revealBlindBox())}>揭曉盲盒</button>}>
                  一般票售完後才能揭曉，盲盒票會換成正式票面。
                </Op>
                <Op title="處理逾期未領" res={res.expire ?? null} action={<button type="button" className="btn btn-ghost" disabled={!signedIn}
                  onClick={() => { if (!f.expireId.trim()) return put('expire', '請輸入 ME ID。', 'bad'); void send('expire', '遞補', () => t().expireClaim(meIdOf(f.expireId))); }}>遞補</button>}>
                  輸入逾期者的 ME ID（DID 數字或 0x 雜湊），名額遞補給候補第一位。任何人都能送出。
                  <label className="field mt-3 text-ink">ME ID<input className="input" value={f.expireId} onChange={(e) => setF({ ...f, expireId: e.target.value })} spellCheck={false} /></label>
                </Op>
              </div>
            </section>

            <section id="ph-door" aria-labelledby="ph-door-h" className="scroll-mt-[calc(var(--head)+1rem)]">
              <h2 id="ph-door-h" className="mb-4 flex flex-wrap items-baseline gap-x-3 pb-1 text-[1.3rem]">入場 <small className="text-[.88rem] font-normal text-muted">驗票人員核對 ME Pass 與票上的 ME ID</small></h2>
              <div className="grid gap-4 md:grid-cols-2">
                <div className="card p-6">
                  <h3 className="text-[1.05rem]">驗票</h3>
                  <p className="mt-1 text-[.9rem] text-muted">持票人出示 ME Pass，輸入票券編號與對方的 ME ID。通過後票券變成收藏版，持票人下一場權重 +1%。</p>
                  <div className="mt-4 grid gap-3 sm:grid-cols-[8rem_1fr]">
                    <label className="field">票券編號<input className="input" inputMode="numeric" value={f.ciToken} onChange={(e) => setF({ ...f, ciToken: e.target.value })} /></label>
                    <label className="field">持票人 ME ID<input className="input" value={f.ciMeId} onChange={(e) => setF({ ...f, ciMeId: e.target.value })} spellCheck={false} /></label>
                  </div>
                  <button type="button" className="btn mt-4" disabled={!role.staff} onClick={() => {
                    const id = f.ciToken.trim().replace(/^#/, '');
                    if (!/^\d+$/.test(id) || !f.ciMeId.trim()) return put('checkin', '請輸入票券編號和持票人的 ME ID。', 'bad');
                    void send('checkin', `票券 #${id} 入場`, () => t().checkIn(id, meIdOf(f.ciMeId)));
                  }}>確認入場</button>
                  {res.checkin && <p className={`result mt-3 ${res.checkin.tone === 'ok' ? 'result-ok' : res.checkin.tone === 'bad' ? 'result-bad' : ''}`} aria-live="polite">{res.checkin.text}</p>}
                </div>
                <div className="card p-6">
                  <h3 className="text-[1.05rem]">驗票人員</h3>
                  <p className="mt-1 text-[.9rem] text-muted">指派或取消驗票人員的 EVM 地址。只有這場活動的主辦方可以設定。</p>
                  <label className="field mt-4">驗票人員地址<input className="input font-mono text-[.88rem]" placeholder="0x…" value={f.staff} onChange={(e) => setF({ ...f, staff: e.target.value })} spellCheck={false} /></label>
                  <div className="mt-4 flex flex-wrap gap-2">
                    <button type="button" className="btn" disabled={!role.owner} onClick={() => { const a = staffAddr(); if (a) void send('staff', '指派驗票人員', () => registry.current!.setStaff(t().target, a, true)); }}>指派</button>
                    <button type="button" className="btn btn-ghost" disabled={!role.owner} onClick={() => { const a = staffAddr(); if (a) void send('staff', '取消指派', () => registry.current!.setStaff(t().target, a, false)); }}>取消指派</button>
                    <button type="button" className="btn btn-quiet" onClick={async () => { const a = staffAddr(); if (!a || !registry.current) return; const yes = await registry.current.isStaff(t().target, a); put('staff', yes ? `${a} 是這場活動的驗票人員。` : `${a} 不是驗票人員。`); }}>查詢</button>
                  </div>
                  {res.staff && <p className={`result mt-3 ${res.staff.tone === 'ok' ? 'result-ok' : res.staff.tone === 'bad' ? 'result-bad' : ''}`} aria-live="polite">{res.staff.text}</p>}
                </div>
              </div>
            </section>

            <section id="ph-close" aria-labelledby="ph-close-h" className="scroll-mt-[calc(var(--head)+1rem)]">
              <h2 id="ph-close-h" className="mb-4 flex flex-wrap items-baseline gap-x-3 pb-1 text-[1.3rem]">結算 <small className="text-[.88rem] font-normal text-muted">活動結束後</small></h2>
              <div className="card p-6">
                <Op title="結算缺席" res={res.settle ?? null} action={<button type="button" className="btn btn-ghost" disabled={!role.owner} onClick={() => send('settle', '結算缺席', () => t().settleNoShows())}>結算缺席</button>}>
                  領了票卻沒入場的人，下一場權重 −5%。
                </Op>
                <Op title="提領收入" res={res.withdraw ?? null} action={<button type="button" className="btn btn-ghost" disabled={!role.owner} onClick={() => send('withdraw', '提領', () => t().withdrawOrganizer())}>提領</button>}>
                  把票款與轉讓版稅提領到主辦方地址。
                </Op>
                <Op title="取消活動" res={res.cancel ?? null} action={<button type="button" className="btn btn-danger" disabled={!role.owner || !d || d.cancelled}
                  onClick={async () => { if (await askConfirm({ title: '取消這場活動？', description: '所有已領的票會自動退款，無法復原。', confirmLabel: '確定取消活動', danger: true })) void send('cancel', '取消活動', () => t().cancelEvent()); }}>取消活動</button>}>
                  所有已領的票自動以 MEC 按票面價退款（含套票加價）。無法復原。
                </Op>
              </div>
            </section>

            <section id="ph-log" aria-labelledby="ph-log-h" className="scroll-mt-[calc(var(--head)+1rem)]">
              <h2 id="ph-log-h" className="mb-4 pb-1 text-[1.3rem]">操作紀錄</h2>
              <ol ref={logBox} className="max-h-64 overflow-auto rounded-[12px] bg-[var(--footer)] p-4 font-mono text-[.84rem] leading-relaxed text-[var(--footer-ink)]">
                {log.length === 0 && <li className="opacity-60">尚無操作。</li>}
                <AnimatePresence initial={false}>
                  {log.map((l) => (
                    <motion.li key={l.id} initial={{ opacity: 0, x: -8 }} animate={{ opacity: 1, x: 0 }} className="wrap-anywhere">
                      <span className="opacity-55">{l.t}</span>{'  '}<span className={l.tone === 'bad' ? 'text-[#ff8fb5]' : l.tone === 'ok' ? 'text-[#7fe0b0]' : ''}>{l.text}</span>
                    </motion.li>
                  ))}
                </AnimatePresence>
              </ol>
            </section>
          </div>
        </div>
      </div>
      )}
    </>
  );
}
