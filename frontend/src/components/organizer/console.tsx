'use client';
// Organization workspace. Members sign in with their ME ID; on-chain owner
// actions are signed by the organization wallet, unlocked only when needed.
// Door staff check in through the relayer, no keys (spec organizations-v1).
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
import { blindSaleContract, readClearance, type Clearance } from '@/lib/blind';
import { QrScanner } from './qr-scanner';
import { seatLabel, seatOfToken } from '@/lib/seats';
import { RANK, ROLE_LABEL, api, type Org, type OrgDetail } from '@/lib/orgs';
import type { Session } from '@/lib/me-login';
import { OrgMembers, OrgSettings } from './org-admin';
import { Award, Calendar, Chart, Gear, List, Scan, Seat, Shuffle, Ticket, Users, Wallet } from '@/components/ui/icons';

const REGISTRY_ABI = [
  'function setStaff(address eventContract, address staff, bool allowed)',
  'function isStaff(address eventContract, address account) view returns (bool)',
];
type Res = { text: string; tone?: 'ok' | 'bad'; tx?: string } | null;
type Data = {
  regs: number; minted: number; total: number; general: number; blindCount: number; genClaimed: number; blindClaimed: number;
  genReturned: number; closed: boolean; winners: string[]; claimDeadline: number; clearance: Clearance | null;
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
const SECTION_ICON: Record<Section, (p: { size?: number }) => React.ReactNode> = { overview: Chart, seats: Seat, draw: Shuffle, sale: Ticket, door: Scan, reward: Award, close: Wallet, log: List };
const SECTIONS: { id: Section; label: string; hint: string }[] = [
  { id: 'overview', label: '概況', hint: '銷售與登記數據' },
  { id: 'seats', label: '座位圖', hint: '票區、加價、盲盒配位' },
  { id: 'draw', label: '抽籤', hint: '登記截止後執行一次' },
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

export function OrganizerConsole({ session, detail, orgs, onSwitch, onReload, onLeft }:
  { session: Session; detail: OrgDetail; orgs: Org[]; onSwitch: (id: string | null) => void; onReload: () => Promise<void>; onLeft: () => void }) {
  const me = detail.org.wallet;
  const rank = RANK[detail.role];
  const role = { owner: rank >= RANK.admin, staff: rank >= RANK.staff };
  const [relayerStaff, setRelayerStaff] = useState<boolean | null>(null);
  const live = useRef(false);
  const provider = useRef<ethers.JsonRpcProvider | null>(null);
  const signer = useRef<ethers.Signer | null>(null);
  const ticket = useRef<ethers.Contract | null>(null);
  const registry = useRef<ethers.Contract | null>(null);
  const [addr, setAddr] = useState('');
  const [data, setData] = useState<Data | null>(null);
  const [res, setRes] = useState<Record<string, Res>>({});
  const [log, setLog] = useState<LogLine[]>([]);
  const [netLine, setNetLine] = useState('');
  const [f, setF] = useState({ expireId: '', ciToken: '', ciMeId: '', staff: '' });
  const [section, setSection] = useState<Section>('overview');
  const [scanning, setScanning] = useState(false);
  const [door, setDoor] = useState<{ ok: boolean; text: string; tokenId?: string; meId?: string; ready?: boolean; who?: DoorWho } | null>(null);
  // Door policy is set per event on the staff device: ME Pass (default),
  // ME Pass plus a photo-ID check, or ME Ticket's rotating code only.
  const [doorMode, setDoorModeState] = useState<DoorMode>('mepass');
  useEffect(() => { try { const v = localStorage.getItem(`door-mode:${addr.toLowerCase()}`); if (v === 'mepass' || v === 'id' || v === 'code') setDoorModeState(v); else setDoorModeState('mepass'); } catch { /* private mode */ } }, [addr]);
  const setDoorMode = (m: DoorMode) => { setDoorModeState(m); try { localStorage.setItem(`door-mode:${addr.toLowerCase()}`, m); } catch { /* private mode */ } };
  const [scope, setScope] = useState<{ id: string; label: string; organizer: string } | null>(null);
  const [seriesName, setSeriesName] = useState('');
  const [owned, setOwned] = useState<{ slug: string; title: string; date: string; address: string }[]>([]);
  const [view, setView] = useState<'events' | 'members' | 'settings' | 'event'>('events');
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
    const [regs, minted, total, genClaimed, blindClaimed, price, blindPrice, drawn, revealed, cancelled, deadline, seed, randomness, owner, balance, scopeId, scopeLabel, organizer,
      genReturned, closed, winners, claimDeadline] = await Promise.all([
      t.registrantCount(), t.mintedCount(), t.totalTickets(), t.generalClaimed(), t.blindBoxClaimed(),
      t.ticketPrice(), t.blindBoxPrice(), t.drawn(), t.blindBoxRevealed(), t.cancelled(), t.registrationDeadline(), t.publishedSeed(), t.drawRandomness(),
      t.owner(), provider.current.getBalance(t.target), t.scopeId(), t.scopeLabel(), t.organizer(),
      t.generalReturned(), t.generalClosed(), t.getWinners(), t.claimDeadline(),
    ]);
    const meta = EVENTS.find((e) => e.address?.toLowerCase() === String(t.target).toLowerCase());
    const clearance = live.current && meta?.blindSale ? await readClearance(meta.blindSale).catch(() => null) : null;
    const general = total, blindCount = blindClaimed;
    setScope({ id: scopeId, label: scopeLabel, organizer });
    setData({
      regs: Number(regs), minted: Number(minted), total: Number(total), general: Number(general), blindCount: Number(blindCount),
      genClaimed: Number(genClaimed), blindClaimed: Number(blindClaimed), price: ethers.formatEther(price), blindPrice: ethers.formatEther(blindPrice),
      drawn, revealed, cancelled, deadline: Number(deadline), seed, randomness, balance: ethers.formatEther(balance),
      genReturned: Number(genReturned), closed, winners: [...winners], claimDeadline: Number(claimDeadline), clearance,
    });
    void owner;
    if (detail.relayer && registry.current) setRelayerStaff(await registry.current.isStaff(t.target, detail.relayer).catch(() => null));
  }, [detail.relayer]);

  const loadEvent = useCallback(async (address: string) => {
    if (!ethers.isAddress(address)) { note('活動合約地址格式不對。', 'bad'); return; }
    // Keep addr in step with the loaded contract: title, seat map, door mode
    // and check-in all key on it.
    setAddr(address);
    setDoor(null);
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
    if (!ticket.current || !role.owner) return note('只有擁有者或管理者可以更改獎勵範圍。', 'bad');
    if (!(await ensureSigner())) return;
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
    setSection(rank === RANK.staff ? 'door' : 'overview');
    setView('event');
    requestAnimationFrame(() => window.scrollTo({ top: 0, behavior: 'smooth' }));
  }

  async function applyScopeAll(id: string, label: string) {
    if (!owned.length) return note('沒有可套用的活動。', 'bad');
    if (!(await ensureSigner())) return;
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
    setNetLine(live.current ? 'ME 測試網' : `本機 Hardhat 節點 ${CONFIG.localRpcUrl}`);
    void discover(me);
  }, [loadEvent, discover, me]);


  /** The organization wallet signs owner actions; ask for it only when needed. */
  async function ensureSigner() {
    if (signer.current) return signer.current;
    if (!live.current) signer.current = await provider.current!.getSigner(0);
    else {
      const key = await askSecret({
        title: '解鎖組織錢包',
        description: `這個操作要由組織收款錢包 ${short(me)} 簽署上鏈。私鑰只留在這個分頁的記憶體，重新整理就會清除。`,
        secretKinds: ['key'],
        validate: (x) => {
          try { const w = new ethers.Wallet(x.trim().startsWith('0x') ? x.trim() : `0x${x.trim()}`); return w.address.toLowerCase() === me.toLowerCase() ? null : '這把私鑰不是組織的收款錢包。'; }
          catch { return '私鑰格式不正確。'; }
        },
      });
      if (!key) return null;
      const k = key.trim();
      signer.current = new ethers.Wallet(k.startsWith('0x') ? k : `0x${k}`, provider.current!);
    }
    if (ticket.current) ticket.current = ticket.current.connect(signer.current) as ethers.Contract;
    if (registry.current) registry.current = registry.current.connect(signer.current) as ethers.Contract;
    note('已解鎖組織錢包。');
    return signer.current;
  }

  async function send(key: string, label: string, fn: () => Promise<ethers.ContractTransactionResponse>) {
    if (!(await ensureSigner())) return;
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
  const [clr, setClr] = useState({ count: '1', price: '', deadline: '', all: true });

  async function expireAll() {
    const sg = await ensureSigner();
    if (!sg || !data) return;
    try {
      const todo: string[] = [];
      for (const w of data.winners) {
        const r = await t().registrants(w);
        if (!r.claimed) todo.push(w);
      }
      if (!todo.length) { put('expireAll', '沒有逾期未領的中籤者。'); return; }
      for (let i = 0; i < todo.length; i++) {
        put('expireAll', `處理逾期 ${i + 1} / ${todo.length}…`);
        await (await t().expireClaim(todo[i])).wait();
      }
      put('expireAll', `已處理 ${todo.length} 位逾期者，名額已遞補給候補。`, 'ok');
      note(`處理逾期 ${todo.length} 位`, 'ok');
      await refresh();
    } catch (e) { put('expireAll', `處理失敗：${errText(e)}`, 'bad'); }
  }

  async function openClearance(left: number) {
    const sg = await ensureSigner();
    if (!sg || !data || !evMeta?.blindSale) return;
    const count = Number(clr.count);
    let price: bigint;
    try { price = ethers.parseEther(clr.price || '0'); } catch { put('clear', '價格格式不正確。', 'bad'); return; }
    const dl = clr.deadline ? Math.floor(new Date(clr.deadline).getTime() / 1000) : 0;
    if (!(count >= 1 && count <= left)) { put('clear', `張數要在 1 到 ${left} 之間。`, 'bad'); return; }
    if (price <= 0n || price >= ethers.parseEther(data.price)) { put('clear', `價格要大於 0 且低於一般票 ${data.price} MEC。`, 'bad'); return; }
    if (dl * 1000 <= Date.now()) { put('clear', '截止時間要在未來。', 'bad'); return; }
    await send('clear', '開放清倉', () => blindSaleContract(evMeta.blindSale!, sg).open(count, price, dl, clr.all));
  }
  const evMeta = EVENTS.find((e) => e.address?.toLowerCase() === addr.toLowerCase());
  // Door: everything keys on the ME ID. Staff scan the fan's ME Pass code
  // (or type the DID); the backend resolves it through KYC, then we find
  // this ME ID's ticket on-chain and say plainly whether it can enter.
  async function admit(text: string) {
    const raw = text.trim();
    if (!raw) return setDoor({ ok: false, text: '請掃描 ME Pass 或輸入 DID。' });
    setDoor({ ok: true, text: '查詢中…' });
    let who: DoorWho;
    try {
      const r = await fetch(`${CONFIG.testnet.relayerUrl}/api/door/identify`, { method: 'POST', headers: { 'content-type': 'application/json' }, credentials: 'include', body: JSON.stringify({ text: raw }) });
      const body = await r.json();
      if (!r.ok) return setDoor({ ok: false, text: body.error === 'no_me_id' ? '這個 ME Pass 沒有測試網的 ME ID。' : body.error === 'not_me_id' ? '這組號碼不是 ME ID。ME ID 卡上的條碼是另一組號碼，請改掃 ME Pass「接收地址」QR，或輸入卡片上印的 ME ID。' : body.error === 'bad_request' ? '讀不到 ME ID，請改掃 ME Pass 的個人 QR 碼或輸入 DID。' : body.error === 'entry_code_expired' ? '入場 QR 已過期（可能是截圖），請對方在「我的票券」重新出示。' : body.error === 'entry_code_invalid' ? '入場 QR 無效，請對方重新出示。' : 'ME Network 暫時連不上，請稍後再試。' });
      who = body;
    } catch { return setDoor({ ok: false, text: '網路連線不穩，請稍後再試。' }); }
    if (doorMode === 'code' && !who.dynamic) return setDoor({ ok: false, text: '本場只接受 ME Ticket 動態入場碼，請對方在「我的票券」按「出示入場 QR」。', who });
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
      setDoor({ ok: true, text: `DID ${who.did}・票券 #${tokenId}${await c.tokenIsBlindBox(tokenId) ? '・盲盒票' : '・一般票'}${seat}`, tokenId, meId: who.meId, ready: true, who });
    } catch (e) { setDoor({ ok: false, text: errText(e) }); }
  }
  async function checkinViaOrg(tokenId: string, meId: string) {
    try {
      put('checkin', `票券 #${tokenId} 入場：處理中，約需 15 秒…`);
      const r = await api<{ txHash: string }>(`/api/orgs/${detail.org.id}/checkin`, 'POST', { event: addr, tokenId, meId });
      put('checkin', `票券 #${tokenId} 已入場。`, 'ok', r.txHash);
      note(`票券 #${tokenId} 入場 ${r.txHash}`, 'ok');
      setDoor(null);
      await refresh();
    } catch (e) {
      const m = (e as Error).message;
      put('checkin', /staff only/i.test(m) ? '這場還沒啟用掃碼驗票，請擁有者或管理者在下方啟用。' : `入場失敗：${errText(e)}`, 'bad');
    }
  }
  const onScanCb = useCallback((text: string) => { setScanning(false); void admit(text); },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [addr, evMeta?.seatMap, doorMode]);
  const d = data;
  const now = Date.now() / 1000;
  const staffAddr = () => { if (!ethers.isAddress(f.staff.trim())) { put('staff', '請輸入有效的 0x 地址。', 'bad'); return null; } return f.staff.trim(); };

  const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
  const inputCls = 'input';

  const navBtn = (on: boolean) => `flex shrink-0 cursor-pointer items-center gap-2.5 whitespace-nowrap lg:w-full rounded-[var(--radius-ctl)] px-3 py-2 text-left text-[.92rem] transition-colors duration-[var(--d-quick)] ${on ? 'bg-pink-soft font-bold text-pink-text' : 'text-ink hover:bg-sunk'}`;
  const roleBadge = view === 'event' && d ? <Stamp tone={role.owner ? 'blue' : role.staff ? 'ok' : undefined}>{ROLE_LABEL[detail.role]}</Stamp> : null;
  const sections = SECTIONS.filter((x) => rank >= RANK.admin || (rank === RANK.staff ? x.id === 'door' : ['overview', 'log'].includes(x.id)));

  return (
    <div className="mx-auto grid w-[min(88rem,100%-2rem)] grid-cols-[minmax(0,1fr)] gap-6 py-6 lg:grid-cols-[15rem_minmax(0,1fr)] lg:gap-8">
      {/* ---- sidebar ---- */}
      <aside className="min-w-0 lg:sticky lg:top-[calc(var(--head)+1.5rem)] lg:self-start">
        <div className="card p-4">
          <div className="flex items-center gap-3">
            <span className="grid size-10 shrink-0 place-items-center rounded-full bg-ink font-bold text-paper">{detail.org.name.slice(0, 1)}</span>
            <div className="min-w-0">
              <p className="truncate font-bold">{detail.org.name}</p>
              <p className="truncate text-[.75rem] text-muted">{ROLE_LABEL[detail.role]}・DID {session.did}</p>
            </div>
          </div>
          <nav aria-label="主辦方選單" className="mt-4 flex gap-1 overflow-x-auto lg:grid">
            <button type="button" className={navBtn(view === 'events')} onClick={() => { setView('events'); setData(null); }}>
              <Calendar size={18} />活動<span className="ml-auto rounded-full bg-sunk px-2 text-[.75rem] text-muted">{owned.length}</span>
            </button>
            {rank >= RANK.admin && <button type="button" className={navBtn(view === 'members')} onClick={() => { setView('members'); setData(null); }}><Users size={18} />成員</button>}
            {rank >= RANK.admin && <button type="button" className={navBtn(view === 'settings')} onClick={() => { setView('settings'); setData(null); }}><Gear size={18} />組織設定</button>}
          </nav>
          {view === 'event' && (
            <>
              <p className="mt-5 mb-1.5 truncate px-3 text-[.75rem] font-bold tracking-wide text-muted">{evMeta?.title ?? '活動'}</p>
              <nav aria-label="活動管理" className="flex gap-1 overflow-x-auto lg:grid">
                {sections.map((x) => (
                  <button key={x.id} type="button" className={navBtn(section === x.id)} aria-current={section === x.id ? 'page' : undefined} onClick={() => setSection(x.id)}>{(() => { const I = SECTION_ICON[x.id]; return <I size={18} />; })()}{x.label}</button>
                ))}
              </nav>
            </>
          )}
          <div className="mt-5 grid gap-1 border-t border-rule pt-4">
            <p className="truncate whitespace-nowrap px-3 text-[.75rem] text-muted" title={`chainId ${CONFIG.testnet.chainId}`}>{netLine}</p>
            {orgs.length > 1 && (
              <select aria-label="切換組織" className="input h-9 py-1 text-[.85rem]" value={detail.org.id} onChange={(e) => { setView('events'); setData(null); onSwitch(e.target.value); }}>
                {orgs.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
              </select>
            )}
            <button type="button" className="btn btn-quiet btn-sm justify-start" onClick={() => onSwitch(null)}>← 所有組織</button>
          </div>
        </div>
      </aside>

      {/* ---- main ---- */}
      <div className="min-w-0">
        {view === 'events' && (
          <div className="grid gap-6">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div><h1 className="text-[1.6rem]">活動</h1><p className="text-[.9rem] text-muted">{detail.org.name} 的活動，點選進入管理。</p></div>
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
                {owned.length === 0 && <li className="px-5 py-10 text-center text-muted">這個組織目前還沒有活動。活動合約的擁有者需要是組織的收款錢包。</li>}
              </ul>
            </div>
          </div>
        )}

        {view === 'members' && <OrgMembers detail={detail} session={session} onReload={onReload} onLeft={onLeft} />}

        {view === 'settings' && (
          <OrgSettings detail={detail} session={session} onReload={onReload} onDeleted={onLeft}>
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
          </OrgSettings>
        )}

        {view === 'event' && (
          <div className="grid gap-6">
            {/* event header */}
            <div className="card flex flex-wrap items-center gap-5 p-5">
              {evMeta && <img src={evMeta.image} alt="" className="aspect-[16/9] w-full shrink-0 rounded-[10px] object-cover sm:w-36" />}
              <div className="min-w-[14rem] flex-1">
                <button type="button" className="mb-1 cursor-pointer text-[.82rem] text-muted hover:text-ink" onClick={() => { setView('events'); setData(null); }}>← 活動列表</button>
                <h1 className="text-[1.45rem] leading-tight">{evMeta?.title ?? '活動管理'}</h1>
                <p className="text-[.85rem] text-muted">{evMeta ? `${evMeta.date.replace('T', ' ')}・${evMeta.city} ${evMeta.venue}` : ''}<span className="ml-2 font-mono">{short(addr)}</span></p>
              </div>
              {d && (
                <ul aria-label="活動狀態" className="flex flex-wrap gap-2">
                  <li>{roleBadge}</li>
                  <li><Stamp tone={d.cancelled ? 'pink' : now < d.deadline ? 'pink' : d.drawn ? 'blue' : 'muted'}>{d.cancelled ? '已取消' : now < d.deadline ? '登記中' : d.drawn ? '已公布結果' : '待抽籤'}</Stamp></li>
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
                        { t: '抽籤', done: d.drawn, note: d.drawn ? `亂數 ${d.randomness.slice(0, 12)}…` : '登記截止後執行' },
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
                      <div className="flex justify-between border-b border-rule pb-3"><dt>盲盒清倉</dt><dd className="font-bold">{d.clearance?.opened ? `${d.clearance.price} MEC・已賣 ${d.clearance.sold} / ${d.clearance.count} 張` : '未開放'}</dd></div>
                      <div className="flex justify-between"><dt>盲盒揭曉</dt><dd className="font-bold">{d.revealed ? '已揭曉' : '未揭曉'}</dd></div>
                    </dl>
                  </Panel>
                </div>
              </>
            )}

            {d && section === 'seats' && (
              <div>
                <SeatAdmin seatMap={evMeta?.seatMap} ticket={addr} getSigner={ensureSigner} owner={role.owner} drawn={d.drawn} onLog={note} />
              </div>
            )}

            {d && section === 'draw' && (
              <Panel title="抽籤" desc="登記截止後由主辦方執行，只能一次。">
                <dl className="tfield mb-6 grid gap-4 sm:grid-cols-3">
                  <div><dt>登記截止</dt><dd>{when(d.deadline)}</dd></div>
                  <div><dt>公開種子（雜湊）</dt><dd><code>{`${d.seed.slice(0, 14)}…`}</code></dd></div>
                  <div><dt>抽籤亂數</dt><dd><code>{d.drawn ? `${d.randomness.slice(0, 14)}…` : '尚未公布結果'}</code></dd></div>
                </dl>
                <Op title="執行抽籤" res={res.draw ?? null} action={<button type="button" className="btn" disabled={!role.owner || d.drawn || d.cancelled}
                  onClick={async () => { if (await askConfirm({ title: '現在抽籤？', description: `共 ${d.regs} 人登記。抽籤只能執行一次，結果寫上鏈後無法更改。`, confirmLabel: '抽籤' })) void send('draw', '抽籤', async () => { const est = await t().drawWinners.estimateGas(); return t().drawWinners({ gasLimit: (est * 3n) / 2n }); }); }}>抽籤</button>}>
                  依共用權重做單次加權抽籤，任何人都能用公開種子與抽籤區塊重算結果。
                </Op>
              </Panel>
            )}

            {d && section === 'sale' && (
              <Panel title="售票" desc="中籤者 24 小時內選位付款，逾期由候補遞補。">
                <Op title="處理所有逾期未領" res={res.expireAll ?? null} action={<button type="button" className="btn btn-ghost"
                  disabled={!d.drawn || d.closed || d.cancelled || Date.now() / 1000 <= d.claimDeadline} onClick={() => void expireAll()}>一次處理</button>}>
                  付款期限（{d.claimDeadline ? new Date(d.claimDeadline * 1000).toLocaleString('zh-TW') : '—'}）過後，把還沒付款的中籤者全部標為逾期，名額依序遞補給候補。開放清倉前要先處理完。
                </Op>
                <Op title="開放盲盒清倉" res={res.clear ?? null} action={null}>
                  {(() => {
                    const live = d.genClaimed - d.genReturned + d.blindClaimed;
                    const left = Math.max(0, d.total - live);
                    const pending = d.winners.length - (d.genClaimed - d.genReturned);
                    if (!evMeta?.blindSale) return <p>這場活動沒有部署清倉合約。</p>;
                    if (d.clearance?.opened) return <p>清倉已開放：{d.clearance.price} MEC，已賣 {d.clearance.sold} / {d.clearance.count} 張，{new Date(d.clearance.deadline * 1000).toLocaleString('zh-TW')} 截止，{d.clearance.openToAll ? '開放所有實名用戶' : '限本場登記者'}。</p>;
                    return (
                      <div className="grid gap-3">
                        <p>一般票結束後，把沒人持有的座位用較低價格賣掉。目前空位 <strong className="text-ink">{left}</strong> 張{pending > 0 ? `，還有 ${pending} 位中籤者沒付款（先等付款或處理逾期）` : ''}。開放後一般票就正式結束，不再遞補。</p>
                        <div className="flex flex-wrap items-end gap-3 text-ink">
                          <label className="field">張數<input className="input w-24" inputMode="numeric" value={clr.count} onChange={(e) => setClr({ ...clr, count: e.target.value })} /></label>
                          <label className="field">價格（MEC）<small>要低於 {d.price}</small><input className="input w-28" inputMode="decimal" value={clr.price} onChange={(e) => setClr({ ...clr, price: e.target.value })} /></label>
                          <label className="field">截止<input className="input" type="datetime-local" value={clr.deadline} onChange={(e) => setClr({ ...clr, deadline: e.target.value })} /></label>
                          <label className="flex items-center gap-2 pb-2 text-[.9rem]"><input type="checkbox" checked={clr.all} onChange={(e) => setClr({ ...clr, all: e.target.checked })} />開放給所有實名用戶（不只本場登記者）</label>
                        </div>
                        <div><button type="button" className="btn" disabled={!role.owner || !d.drawn || d.cancelled || pending > 0 || left === 0}
                          onClick={() => void openClearance(left)}>開放清倉</button></div>
                      </div>
                    );
                  })()}
                </Op>
                <Op title="揭曉盲盒票面" res={res.reveal ?? null} action={<button type="button" className="btn btn-ghost" disabled={!role.owner || d.revealed || !d.closed || d.cancelled}
                  onClick={() => send('reveal', '揭曉盲盒', () => t().revealBlindBox())}>揭曉盲盒</button>}>
                  清倉開放後可以揭曉，盲盒票換成正式票面（之後賣出的盲盒直接用正式票面）。座位由「座位圖」的盲盒隨機配位分配。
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
                    <label className="field flex-1">或輸入 ME ID／ME 地址<input className={inputCls} placeholder="ME ID 卡上的號碼" value={f.ciToken} onChange={(e) => setF({ ...f, ciToken: e.target.value })} /></label>
                    <button type="submit" className="btn btn-ghost">查詢</button>
                  </form>
                  {door && (
                    <div className={`mt-4 rounded-[var(--radius-card)] border-2 p-4 ${door.ok ? 'border-ok bg-[color-mix(in_srgb,var(--ok)_8%,transparent)]' : 'border-bad bg-[color-mix(in_srgb,var(--bad)_8%,transparent)]'}`}>
                      <p className={`text-[1.15rem] font-bold ${door.ok ? 'text-ok' : 'text-bad'}`}>{door.ok ? (door.ready ? '✓ 可以入場' : '查詢中') : '✕ 無法入場'}</p>
                      <p className="mt-1 text-[.92rem]">{door.text}</p>
                      {door.who && <MeIdCard who={door.who} idCheck={doorMode === 'id'} />}
                      {door.ready && door.tokenId && (
                        <button type="button" className="btn btn-lg btn-block mt-3" onClick={() => void checkinViaOrg(door.tokenId!, door.meId!)}>確認放行</button>
                      )}
                    </div>
                  )}
                  <ResLine res={res.checkin} className="mt-3" />
                  <fieldset className="mt-5 border-t border-rule pt-4">
                    <legend className="text-[.9rem] font-bold">本場入場方式</legend>
                    <div className="mt-2 grid gap-2">
                      {([
                        ['mepass', '出示 ME Pass（預設）', '掃 ME Pass「接收地址」QR，或輸入 ME ID 卡上的號碼，對照卡片放行。'],
                        ['id', 'ME Pass＋核對證件', '大型或高價場次：放行前再核對身分證件。'],
                        ['code', '只收動態入場碼', '只接受 ME Ticket「我的票券」裡每 15 秒更新的入場 QR，截圖無效。'],
                      ] as const).map(([v, label, d]) => (
                        <label key={v} className={`flex cursor-pointer gap-3 rounded-[var(--radius-ctl)] border p-3 ${doorMode === v ? 'border-pink bg-pink-soft' : 'border-rule'}`}>
                          <input type="radio" name="door-mode" className="mt-1" checked={doorMode === v} onChange={() => setDoorMode(v)} />
                          <span><span className="font-bold">{label}</span><span className="block text-[.8rem] text-muted">{d}</span></span>
                        </label>
                      ))}
                    </div>
                    <p className="mt-2 text-[.78rem] text-muted">設定存在這台驗票裝置上，每台各自設定。</p>
                  </fieldset>
                </Panel>
                <Panel title="掃碼驗票設定" desc="驗票人員用自己的 ME ID 登入就能驗票，不需要私鑰；入場由平台代為送出。每場活動需要先啟用一次。">
                  <p className="text-[.95rem]">狀態：{relayerStaff == null ? '讀取中…' : relayerStaff ? <strong className="text-ok">已啟用</strong> : <strong className="text-bad">尚未啟用</strong>}</p>
                  {relayerStaff === false && (
                    role.owner
                      ? <button type="button" className="btn mt-4" onClick={() => void send('staff', '啟用掃碼驗票', () => registry.current!.setStaff(t().target, detail.relayer, true))}>啟用這場的掃碼驗票</button>
                      : <p className="mt-2 text-[.88rem] text-muted">請組織的擁有者或管理者啟用。</p>
                  )}
                  <p className="mt-4 text-[.85rem] text-muted">要新增驗票人員，請到「成員」產生驗票人員的邀請連結。</p>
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

type DoorWho = { did: string; meId: string; kycLevel: string | null; status: string | null; address: string | null; region: string | null; dynamic?: boolean; byNumber?: boolean };
type DoorMode = 'mepass' | 'id' | 'code';

/** Laid out like the ME ID card in ME Pass, so staff can compare side by side. */
function MeIdCard({ who, idCheck }: { who: DoorWho; idCheck: boolean }) {
  const addr = who.address ? `${who.address.slice(0, 6)}...${who.address.slice(-6)}`.toUpperCase() : '—';
  const level = who.kycLevel === 'KYC_LEVEL_TWO' ? '進階實名' : who.kycLevel === 'KYC_LEVEL_ONE' ? '實名' : '—';
  return (
    <div className="mt-3 overflow-hidden rounded-[14px] bg-[linear-gradient(135deg,#0b2a6b,#123f9c_55%,#0a1a44)] p-4 text-white">
      <p className="text-center text-[.8rem] font-bold tracking-[.2em] text-[#f6b54a]">ME ID CARD</p>
      <div className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-[.78rem]">
        <div><p className="font-bold text-[#f6b54a]">ME ID</p><p className="text-[1.05rem] font-bold tabular-nums">{who.did}</p></div>
        <div className="text-right"><p className="font-bold text-[#f6b54a]">META ZONE</p><p className="text-[1.05rem] font-bold">{who.region ?? '—'}</p></div>
        <div><p className="font-bold text-[#f6b54a]">ADDRESS</p><p className="font-bold">{addr}</p></div>
        <div className="text-right"><p className="font-bold text-[#f6b54a]">KYC</p><p className="font-bold">{level}</p></div>
      </div>
      <p className="mt-3 rounded-[8px] bg-white/12 px-3 py-2 text-[.8rem]">
        {who.dynamic ? '動態入場碼已驗證（60 秒內簽發）。' : who.byNumber ? '手動輸入號碼：請務必對照對方 ME Pass 裡的 ME ID 卡，號碼與地址末碼一致才放行。' : '請對照對方 ME Pass 裡的 ME ID 卡：ME ID 與地址末碼一致才放行。'}
        {idCheck && ' 本場另需核對身分證件。'}
      </p>
    </div>
  );
}
