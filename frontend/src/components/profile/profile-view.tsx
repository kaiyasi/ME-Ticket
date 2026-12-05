'use client';
// Sign in by wallet address (view only) or by signing with the ME Pass
// account; then booking records, tickets held and collectible editions.
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ethers } from 'ethers';
import { TICKET_ABI } from '@/abi.js';
import { toBech32, walletFromKey, walletFromPhrase } from '@/browserWallet.js';
import { createRelayerClient } from '@/relayer.js';
import { EVENTS, cardImage, dateLabel } from '@/lib/events';
import type { EventItem } from '@/lib/types';
import { clearAccount, getHistory, setAccount, short, useAccount, type Account, type HistoryEntry } from '@/lib/account';
import { errText, testnetProvider } from '@/lib/live';
import { Avatar } from '@/components/layout/account-chip';
import { NftTicket } from '@/components/ticket/nft-ticket';
import { Stamp } from '@/components/ui/stamp';
import { Tabs } from '@/components/ui/tabs';
import { Swap } from '@/components/ui/icon-swap';
import { Check, Copy } from '@/components/ui/icons';
import { askSecret, PASSKEY } from '@/components/ui/secret-dialog';
import { EntryPass } from './entry-pass';
import { PasskeyPanel } from './passkey-panel';
import { ProfileSettings } from './profile-settings';
import { clearProfileCache, loadProfile, useProfile } from '@/lib/profile';
import { offerPasskey, passkeyLogin, passkeySupported } from '@/lib/passkey';

// ---- address parsing: me1… (bech32) or 0x… ----
const CHARSET = 'qpzry9x8gf2tvdw0s3jn54khce6mua7l';
function bech32Data(addr: string) {
  const s = addr.toLowerCase();
  const words = [...s.slice(s.lastIndexOf('1') + 1, -6)].map((c) => CHARSET.indexOf(c));
  if (words.some((w) => w < 0)) throw new Error('bad');
  let acc = 0, bits = 0; const out: number[] = [];
  for (const w of words) { acc = (acc << 5) | w; bits += 5; while (bits >= 8) { bits -= 8; out.push((acc >> bits) & 0xff); } }
  return new Uint8Array(out);
}
function parseAddress(text: string): Account {
  const t = text.trim();
  if (ethers.isAddress(t)) return { evm: ethers.getAddress(t), address: toBech32('me', ethers.getBytes(t)) };
  const m: string = text.trim().toLowerCase(); // isAddress narrows t to never here
  if (/^me1[02-9ac-hj-np-z]{38}$/.test(m)) {
    const bytes = bech32Data(m);
    if (bytes.length !== 20 || toBech32('me', bytes) !== m) throw new Error('bad');
    return { evm: ethers.getAddress(ethers.hexlify(bytes)), address: m };
  }
  throw new Error('bad');
}

type Held = { ev: EventItem; tokenId: number; blind: boolean; checkedIn: boolean; total: number };
type Row = { ev: EventItem; tickets: Held[]; status: { text: string; tone: 'pink' | 'blue' | 'ok' | 'muted' | 'solid' } };

async function readEvent(ev: EventItem, acc: Account, provider: ethers.Provider) {
  const t = new ethers.Contract((ev.address ?? ev.ledger)!, TICKET_ABI, provider);
  const minted = Number(await t.mintedCount());
  const ids = await Promise.all([...Array(minted).keys()].map((i) => t.mintedTokenIds(i)));
  const myMeId = acc.did ? ethers.keccak256(ethers.toUtf8Bytes(`me-did:${acc.did}`)) : null;
  // A ticket is mine if it carries my ME ID (signed-in) or sits in my wallet.
  const [owners, meIds] = await Promise.all([
    Promise.all(ids.map((id) => t.ownerOf(id).catch(() => ethers.ZeroAddress))),
    myMeId ? Promise.all(ids.map((id) => t.tokenMeId(id).catch(() => ethers.ZeroHash))) : Promise.resolve([] as string[]),
  ]);
  const mine = ids.filter((_, i) => owners[i] !== ethers.ZeroAddress
    && (String(owners[i]).toLowerCase() === acc.evm.toLowerCase() || (myMeId && meIds[i] === myMeId)));
  const tickets: Held[] = await Promise.all(mine.map(async (id) => {
    const [meId, blind, total] = await Promise.all([t.tokenMeId(id), t.tokenIsBlindBox(id), t.totalTickets()]);
    const reg = await t.registrants(meId);
    return { ev, tokenId: Number(id), blind, checkedIn: reg.checkedIn, total: Number(total) };
  }));
  let reg: { winner: boolean; claimed: boolean; dropped: boolean; drawn: boolean } | null = null;
  if (acc.did) {
    const r = await t.registrants(ethers.keccak256(ethers.toUtf8Bytes(`me-did:${acc.did}`)));
    if (r.exists) reg = { winner: r.isWinner, claimed: r.claimed, dropped: r.dropped, drawn: await t.drawn() };
  }
  let status: Row['status'] | null = null;
  if (tickets.some((x) => x.checkedIn)) status = { text: '已入場', tone: 'solid' };
  else if (tickets.length) status = { text: '待入場', tone: 'blue' };
  else if (reg?.dropped) status = { text: '已退票', tone: 'muted' };
  else if (reg && !reg.drawn) status = { text: '等待抽籤', tone: 'muted' };
  else if (reg) status = reg.winner && !reg.claimed ? { text: '中籤，待付款', tone: 'pink' } : reg.winner ? { text: '已付款', tone: 'blue' } : { text: '候補中', tone: 'muted' };
  return status ? { ev, tickets, status } : null;
}

function Login() {
  const [addr, setAddr] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  async function keyLogin() {
    const secret = await askSecret({
      title: '登入 ME Pass',
      description: '驗證你的 ME ID（實名），一人一票。',
      validate: (s) => {
        try { if (s.split(/\s+/).length >= 12) walletFromPhrase(s); else walletFromKey(s.startsWith('0x') ? s : `0x${s}`); return null; }
        catch { return '助記詞或私鑰不正確，請確認單字與順序。'; }
      },
      passkey: passkeySupported(),
    });
    if (!secret) return;
    if (secret === PASSKEY) {
      try {
        setMsg('等待 Passkey 驗證…');
        const me = await passkeyLogin();
        setAccount({ address: me.signer || me.wallet, evm: me.wallet, did: me.did, kyc: me.kycLevel });
        setMsg(null);
      } catch (err) { setMsg(`Passkey 登入失敗：${errText(err)}`); }
      return;
    }
    let derived: { address: string } | null = null;
    try {
      const t = secret.trim();
      const wallet = t.split(/\s+/).length >= 12 ? walletFromPhrase(t) : walletFromKey(t.startsWith('0x') ? t : `0x${t}`);
      derived = wallet;
      setMsg(`驗證 ME ID 中：${wallet.address}…`);
      const me = await createRelayerClient({ signer: wallet.address, signArbitrary: wallet.signArbitrary }).login();
      setAccount({ address: wallet.address, evm: wallet.evmAddress, did: me.did, kyc: me.kycLevel });
      setMsg(await offerPasskey());
    } catch (err) { setMsg(`登入失敗：${errText(err)}${derived ? `（這組助記詞／私鑰的地址是 ${derived.address}）` : ''}`); }
  }
  return (
    <motion.section aria-labelledby="loginTitle" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }}
      className="card mx-auto mt-10 grid max-w-[27rem] gap-4 px-7 pb-7">
      <h1 id="loginTitle" className="-mx-7 flex h-[5rem] items-center border-b border-rule px-7 text-[1.6rem]">登入</h1>
      <form className="grid gap-3" onSubmit={(e) => {
        e.preventDefault();
        try { setAccount(parseAddress(addr)); } catch { setMsg('地址格式不對，請輸入 me1… 或 0x… 地址。'); }
      }}>
        <label className="field">錢包地址
          <input className="input font-mono text-[.9rem]" value={addr} onChange={(e) => setAddr(e.target.value)} spellCheck={false} autoComplete="off" placeholder="me1… 或 0x…" required />
        </label>
        <button type="submit" className="btn btn-block">用錢包地址登入</button>
        <p className="text-[.85rem] text-muted">可以看訂票紀錄與收藏。報名、付款時再簽名。</p>
      </form>
      <p className="flex items-center gap-3 text-[.85rem] text-muted before:flex-1 before:border-t before:border-rule after:flex-1 after:border-t after:border-rule">或</p>
      <button type="button" className="btn btn-ghost btn-block" onClick={keyLogin}>用 ME Pass 帳號簽名登入</button>
      {msg && <p className="result result-bad" aria-live="polite">{msg}</p>}
    </motion.section>
  );
}

type Tab = 'orders' | 'tickets' | 'collect' | 'settings';
function Profile({ acc }: { acc: Account }) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [hist, setHist] = useState<HistoryEntry[]>([]);
  const [tab, setTab] = useState<Tab>('orders');
  const [copied, setCopied] = useState(false);
  const me = useProfile();
  useEffect(() => {
    if (location.hash === '#tickets') setTab('tickets');
    if (location.hash === '#settings') setTab('settings');
    setHist(getHistory());
  }, []);
  useEffect(() => { if (acc.did) loadProfile().catch(() => {}); }, [acc.did]);
  useEffect(() => {
    let gone = false;
    setRows(null);
    const provider = testnetProvider();
    Promise.all(EVENTS.filter((e) => e.address || e.ledger).map((e) => readEvent(e, acc, provider).catch(() => null)))
      .then((r) => { if (!gone) setRows(r.filter(Boolean) as Row[]); });
    return () => { gone = true; };
  }, [acc]);
  const all = rows?.flatMap((r) => r.tickets) ?? [];
  const active = all.filter((x) => !x.checkedIn), collected = all.filter((x) => x.checkedIn);
  const card = (x: Held) => (
    <NftTicket key={`${x.ev.slug}-${x.tokenId}`} state={x.checkedIn ? 'collectible' : x.blind ? 'blind' : 'pass'} title={x.ev.title} image={x.ev.image}
      date={dateLabel(x.ev.date)} venue={`${x.ev.city} ${x.ev.venue}`} holder={me?.name ? `${me.name}・DID ${acc.did}` : acc.did ? `DID ${acc.did}` : short(acc.address)}
      tokenId={x.tokenId} total={x.total} kind={x.blind ? '盲盒票' : '一般票'} checkedInAt={x.checkedIn ? '已入場' : ''} />
  );
  const n = (v: number) => (rows ? <span className="wide ml-1 text-muted">{v}</span> : null);

  return (
    <div className="mx-auto mt-10 w-[min(var(--container-page),100%-2.5rem)]">
      <header className="flex flex-wrap items-center gap-5">
        <Avatar addr={acc.address} size={64} src={me?.avatar || undefined} />
        <div className="min-w-[14rem] flex-1">
          {me?.name
            ? <><h1 className="text-[clamp(1.4rem,1rem+1.4vw,2rem)]">{me.name}</h1><p className="text-[.85rem] text-muted" title={acc.address}>{short(acc.address)}{me.city ? `・${me.city}` : ''}</p></>
            : <><h1 className="wide text-[clamp(1.4rem,1rem+1.4vw,2rem)] break-all" title={acc.address}>{short(acc.address)}</h1><p className="text-[.85rem] text-muted"><code>{acc.evm}</code></p></>}
          {me?.bio && <p className="mt-1 max-w-[40rem] text-[.9rem]">{me.bio}</p>}
          <p className="mt-2 flex flex-wrap gap-2">
            {acc.did ? <><Stamp tone="blue">ME ID 已驗證</Stamp><Stamp>DID {acc.did}</Stamp></> : <Stamp>錢包地址登入（只能檢視）</Stamp>}
          </p>
        </div>
        <div className="flex gap-2">
          <button type="button" className="btn btn-ghost" onClick={async () => {
            try { await navigator.clipboard.writeText(acc.address); setCopied(true); setTimeout(() => setCopied(false), 1600); } catch { /* no clipboard */ }
          }}>
            <Swap k={copied ? 'y' : 'n'}>{copied ? <><Check size={16} />已複製</> : <><Copy size={16} />複製地址</>}</Swap>
          </button>
          <button type="button" className="btn btn-quiet" onClick={() => { void fetch('/api/logout', { method: 'POST', headers: { 'x-me-ticket': '1' } }).catch(() => {}); clearAccount(); clearProfileCache(); }}>登出</button>
        </div>
      </header>

      
      <div className="mt-8 mb-6 border-b border-rule">
        <Tabs id="profile" label="我的資料" value={tab} onChange={setTab} items={[
          { value: 'orders', label: <>訂票紀錄{n(rows?.length ?? 0)}</> },
          { value: 'tickets', label: <>我的票券{n(active.length)}</> },
          { value: 'collect', label: <>收藏{n(collected.length)}</> },
          ...(acc.did ? [{ value: 'settings' as Tab, label: <>個人資料</> }] : []),
        ]} />
      </div>

      {tab === 'settings' && acc.did ? (
        <div className="grid gap-0">
          <ProfileSettings addr={acc.address} did={acc.did} evm={acc.evm} kyc={acc.kyc} />
          <PasskeyPanel />
        </div>
      ) : !rows ? (
        <ul aria-label="讀取鏈上資料中" className="grid gap-3">
          {[0, 1].map((i) => <li key={i} className="h-[6.5rem] animate-pulse rounded-[var(--radius-ticket)] bg-sunk" />)}
        </ul>
      ) : (
        <AnimatePresence mode="wait" initial={false}>
          <motion.div key={tab} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }}>
            {tab === 'orders' && (rows.length ? (
              <ul className="grid gap-3">
                {rows.map((r, i) => (
                  <motion.li key={r.ev.slug} initial={{ opacity: 0, x: -12 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: i * 0.05 }}>
                    <Link href={`/events/${r.ev.slug}/`} transitionTypes={['nav-forward']}
                      className="card card-hover group grid grid-cols-[7rem_minmax(0,1fr)] overflow-hidden text-ink no-underline sm:grid-cols-[10rem_minmax(0,1fr)_auto]">
                      <div className="min-h-[6.5rem] bg-sunk bg-cover bg-center" style={{ backgroundImage: `url('${cardImage(r.ev.image)}')` }} />
                      <div className="px-5 py-4">
                        <p className="text-[.82rem] font-bold text-pink-text">{dateLabel(r.ev.date)}</p>
                        <h3 className="text-[1.08rem]"><span className="link-draw">{r.ev.title}</span></h3>
                        <p className="text-[.86rem] text-muted">{r.ev.city} {r.ev.venue}</p>
                        {hist.filter((h) => h.event === r.ev.slug).map((h) => <p key={h.tx} className="text-[.8rem] text-muted">{h.action} <code>{h.tx.slice(0, 10)}…</code></p>)}
                      </div>
                      <div className="col-start-2 flex items-center gap-3 px-5 pb-4 sm:col-start-auto sm:flex-col sm:items-end sm:justify-center sm:py-4">
                        <Stamp tone={r.status.tone}>{r.status.text}</Stamp>
                        {r.tickets.length > 0 && <span className="wide text-[.95rem]">{r.tickets.length} 張</span>}
                      </div>
                    </Link>
                  </motion.li>
                ))}
              </ul>
            ) : (
              <div className="card px-6 py-10">
                <p className="font-bold">還沒有訂票紀錄。</p>
                {!acc.did && <p className="mt-1 text-muted">用錢包地址登入只看得到已取票的紀錄；簽名登入後才看得到報名中、中籤的訂單。</p>}
                <Link href="/" className="btn mt-4">去看活動</Link>
              </div>
            ))}
            {tab !== 'orders' && (() => {
              const list = tab === 'tickets' ? active : collected;
              return list.length
                ? <div className="grid gap-6">{tab === 'tickets' && acc.did && <EntryPass />}<div className={`grid gap-6 ${'grid-cols-[repeat(auto-fill,minmax(min(24rem,100%),1fr))]'}`}>{list.map(card)}</div></div>
                : <p className="card px-6 py-10 text-muted">{tab === 'tickets' ? '目前沒有持有中的票券。' : '入場後，票券會升級成收藏版出現在這裡。'}</p>;
            })()}
          </motion.div>
        </AnimatePresence>
      )}
    </div>
  );
}

export function ProfileView() {
  const acc = useAccount();
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  if (!mounted) return <div className="min-h-[50vh]" />;
  return acc ? <Profile acc={acc} /> : <Login />;
}
