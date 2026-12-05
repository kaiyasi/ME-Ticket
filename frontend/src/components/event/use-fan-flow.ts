'use client';
// The fan's path through one event: login, register, draw, claim, entry,
// plus transfer / return. Ported from the vanilla main.js state machine.
//
// Live host: the fan signs in with their ME Pass account (browser wallet),
// and the backend relayer sends the transactions. Localhost: talks to a
// local Hardhat node when one is running, otherwise simulates the flow so
// it can be walked through end to end.
import { useCallback, useEffect, useRef, useState } from 'react';
import { ethers } from 'ethers';
import { CONFIG } from '@/config.js';
import { TICKET_ABI } from '@/abi.js';
import { createRelayerClient } from '@/relayer.js';
import { walletFromKey, walletFromPhrase, type BrowserWallet } from '@/browserWallet.js';
import { addHistory, setAccount } from '@/lib/account';
import { errText, isLiveHost, localProvider, testnetProvider } from '@/lib/live';
import { askConfirm, askSecret, askText, PASSKEY } from '@/components/ui/secret-dialog';
import { offerPasskey, passkeyLogin, passkeySupported } from '@/lib/passkey';
import type { EventItem } from '@/lib/types';
import { seatLabel, seatOfToken, seatMapContract, readSeatRules, type Seat, type SeatRules } from '@/lib/seats';
import { blindSaleContract } from '@/lib/blind';
import { addMec } from '@/lib/money';

export type Msg = { text: string; tone?: 'ok' | 'bad'; tx?: string } | null;
export type FlowState = {
  meId: string | null; meIdHash: string | null; connected: boolean;
  registered: boolean; groupSize: number; bundle: number; claimPriceMec: string | null;
  drawn: boolean; drawing: number | null; winner: boolean; blindBox: boolean; waitlistPosition: number; waitlistAhead: number;
  claimed: boolean; checkedIn: boolean; checkedInAt: string | null; transferred: boolean; returned: boolean; cancelled: boolean;
  claimDeadlineMs: number | null; tokenId: number | null; buyMode: boolean;
  deposit: { address: string; me1: string; priceMec: string } | null; depositChecking: boolean;
  seat: Seat | null; mySeat: { zone: number; row: number; col: number } | null; seatBusy: boolean;
  rank: number; myZone: number | null; blindBusy: boolean; seatRules: SeatRules | null; seatStartAt: number | null;
  msg: Record<'login' | 'register' | 'draw' | 'recompute' | 'claim' | 'transfer' | 'checkin' | 'cancel' | 'blind', Msg>;
  verifyPrefill: { seed: string; blockHash: string; tickets: string; onchain: string; note: string } | null;
};

const initial: FlowState = {
  meId: null, meIdHash: null, connected: false, registered: false, groupSize: 1, bundle: 0, claimPriceMec: null,
  drawn: false, drawing: null, winner: false, blindBox: false, waitlistPosition: 0, waitlistAhead: 0,
  claimed: false, checkedIn: false, checkedInAt: null, transferred: false, returned: false, cancelled: false,
  claimDeadlineMs: null, tokenId: null, buyMode: false,
  deposit: null, depositChecking: false, seat: null, mySeat: null, seatBusy: false,
  rank: 0, myZone: null, blindBusy: false, seatRules: null, seatStartAt: null,
  msg: { login: null, register: null, draw: null, recompute: null, claim: null, transfer: null, checkin: null, cancel: null, blind: null },
  verifyPrefill: null,
};

const hashMeId = (id: string) => ethers.keccak256(ethers.toUtf8Bytes(id));
export const shortHash = (h?: string | null) => (h ? `${h.slice(0, 10)}…${h.slice(-6)}` : '—');
export const bundleById = (id: number) => CONFIG.bundles.find((b) => b.id === id) ?? CONFIG.bundles[0];
export function bundleTotalMec(bundleId: number, base: string) {
  return addMec(base, bundleById(bundleId).addonMec);
}
function legacyBundleTotal(bundleId: number, blindBox: boolean) {
  return addMec(blindBox ? CONFIG.blindBoxPriceMec : CONFIG.ticketPriceMec, bundleById(bundleId).addonMec);
}

type Chain = {
  contract: ethers.Contract | null; // local Hardhat, signer attached
  read: ethers.Contract | null; // live testnet, read-only
  client: ReturnType<typeof createRelayerClient> | null;
  wallet: BrowserWallet | null;
};

export function useFanFlow(ev: EventItem) {
  const [state, setState] = useState<FlowState>(initial);
  const ref = useRef(state);
  const chain = useRef<Chain>({ contract: null, read: null, client: null, wallet: null });
  const live = useRef(false);
  const timer = useRef<ReturnType<typeof setInterval>>(undefined);

  const patch = useCallback((p: Partial<FlowState> | ((s: FlowState) => Partial<FlowState>)) => {
    const next = { ...ref.current, ...(typeof p === 'function' ? p(ref.current) : p) };
    ref.current = next;
    setState(next);
  }, []);
  const say = useCallback((key: keyof FlowState['msg'], text: string, tone?: 'ok' | 'bad', tx?: string) => {
    patch((s) => ({ msg: { ...s.msg, [key]: { text, tone, tx } } }));
  }, [patch]);

  // ---- connect: testnet (live) or local Hardhat (best effort) ----
  useEffect(() => {
    live.current = isLiveHost();
    if (!ev.open) return;
    if (live.current) {
      chain.current.read = new ethers.Contract(ev.address!, TICKET_ABI, testnetProvider());
      return;
    }
    let gone = false;
    (async () => {
      try {
        const provider = localProvider();
        await provider.getBlockNumber();
        const signer = await provider.getSigner(0);
        const contract = new ethers.Contract(CONFIG.localContractAddress, TICKET_ABI, signer);
        await contract.totalTickets();
        if (gone) return;
        chain.current.contract = contract;
        patch({ connected: true });
      } catch { /* no local node: simulate */ }
    })();
    return () => { gone = true; clearInterval(timer.current); };
  }, [ev, patch]);

  // ---- helpers for the live event ----
  const findMyToken = useCallback(async (): Promise<number | null> => {
    const c = chain.current.read!;
    const me = chain.current.wallet!.evmAddress.toLowerCase();
    for (let start = 0; ; start += 20) {
      const ids = await Promise.all([...Array(20)].map((_, k) => c.mintedTokenIds(start + k).catch(() => null)));
      const owners = await Promise.all(ids.map((id) => (id === null ? null : c.ownerOf(id).catch(() => null))));
      const i = owners.findIndex((o) => o && String(o).toLowerCase() === me);
      if (i >= 0) return Number(ids[i]);
      if (ids.includes(null)) return null;
    }
  }, []);

  const loadLiveDraw = useCallback(async () => {
    const c = chain.current.read!;
    const h = ref.current.meIdHash!;
    const winner = await c.isWinner(h);
    let waitlistPosition = 0;
    if (!winner && ev.blindSale) waitlistPosition = Number(await blindSaleContract(ev.blindSale).waitlistPositionOf(h).catch(() => 0n));
    const rank = winner ? Number(await c.rankOf(h).catch(() => 0n)) : 0;
    patch({ drawn: true, winner, waitlistPosition, waitlistAhead: Math.max(0, waitlistPosition - 1), rank });
  }, [patch, ev]);

  // ---- deposit address (live): one address per fan, shown before paying ----
  useEffect(() => {
    if (!live.current || !state.meId || !state.winner || state.claimed) return;
    const client = chain.current.client;
    if (!client) return;
    // First-come seating: the amount depends on the zone, so wait for a seat.
    // Batches / auto: pay the ticket now, the seat (and its surcharge) later.
    const pickNow = ev.seatMap && !state.blindBox && (state.seatRules?.mode ?? 0) === 0;
    if (pickNow && !state.seat) { patch({ deposit: null }); return; }
    let gone = false;
    client.deposit(state.seat ? { seat: state.seat } : {})
      .then((d) => { if (!gone) patch({ deposit: { address: d.address, me1: d.me1, priceMec: d.priceMec } }); })
      .catch(() => { /* the check button will report the error */ });
    return () => { gone = true; };
  }, [state.meId, state.winner, state.claimed, state.seat, state.blindBox, state.seatRules, ev.seatMap, patch]);

  // Seating rules of a seated event (first come / batches / auto).
  useEffect(() => {
    if (!ev.seatMap || !live.current) return;
    readSeatRules(ev.seatMap).then((seatRules) => patch({ seatRules })).catch(() => {});
  }, [ev.seatMap, patch]);

  // Batches: when this ticket may start picking.
  useEffect(() => {
    if (!ev.seatMap || state.tokenId == null || state.seatRules?.mode !== 1) return;
    seatMapContract(ev.seatMap).batchStart(state.tokenId)
      .then((t: bigint) => patch({ seatStartAt: Number(t) * 1000 })).catch(() => {});
  }, [ev.seatMap, state.tokenId, state.seatRules, patch]);

  // Applies a verified identity (from a fresh signature or an existing
  // session cookie) and restores this fan's state for the event.
  const applyIdentity = useCallback(async (client: ReturnType<typeof createRelayerClient>, wallet: BrowserWallet, me: { did: string; meId: string; kycLevel: string }) => {
    chain.current.client = client;
    chain.current.wallet = wallet;
    patch({ meId: `DID ${me.did}`, meIdHash: me.meId });
    setAccount({ address: wallet.address, evm: wallet.evmAddress, did: me.did, kyc: me.kycLevel });
    say('login', `已登入：${wallet.address}（ME ID ${me.did}，${me.kycLevel} 已驗證）`, 'ok');
    const reg = await chain.current.read!.registrants(me.meId);
    if (reg.wallet !== ethers.ZeroAddress) {
      patch({ registered: true, bundle: Number(reg.bundle) });
      say('register', '這個 ME ID 已經登記過這場活動。');
      if (await chain.current.read!.drawn()) await loadLiveDraw();
    }
    // Also covers clearance buyers who never registered.
    const tokenId = await findMyToken();
    if (tokenId !== null) {
      const blindBox = Boolean(await chain.current.read!.tokenIsBlindBox(tokenId));
      patch({ claimed: true, tokenId, blindBox });
      say('claim', `你持有票券 #${tokenId}。`, 'ok');
      if (ev.seatMap) {
        const mySeat = await seatOfToken(ev.seatMap, tokenId).catch(() => null);
        const z = Number(await seatMapContract(ev.seatMap).tokenZone(tokenId).catch(() => 0n));
        patch({ mySeat, myZone: z > 0 ? z - 1 : null });
      }
    }
    if (!ref.current.claimed) patch({ buyMode: true });
  }, [patch, say, loadLiveDraw, findMyToken]);

  // A browser session (HttpOnly cookie) survives reloads: no key needed.
  useEffect(() => {
    if (!live.current || !ev.open || state.meId) return;
    let gone = false;
    (async () => {
      try {
        const client = createRelayerClient({ signer: '', signArbitrary: async () => { throw new Error('session only'); }, contract: ev.address });
        const me = await client.session();
        if (!me || gone) return;
        await applyIdentity(client, { address: me.signer || me.wallet, evmAddress: me.wallet, signArbitrary: async () => { throw new Error('session only'); } } as BrowserWallet, me);
      } catch { /* not logged in */ }
    })();
    return () => { gone = true; };
  }, [ev, state.meId, applyIdentity]);

  // ---- 1. login ----
  const login = useCallback(async () => {
    if (!live.current) {
      const id = `fan-${Math.floor(Math.random() * 900) + 100}`;
      patch({ meId: id, meIdHash: hashMeId(id) });
      say('login', `已登入：${id}（ME ID 已驗證）。`, 'ok');
      return;
    }
    const secret = await askSecret({
      title: '登入 ME Pass',
      description: '用 ME Pass 帳號的助記詞或私鑰簽名，驗證 ME ID。',
      passkey: passkeySupported(),
      validate: (s) => {
        try { if (/^(0x)?[0-9a-fA-F]{64}$/.test(s)) walletFromKey(s.startsWith('0x') ? s : `0x${s}`); else walletFromPhrase(s); return null; }
        catch { return '助記詞或私鑰不正確，請確認單字與順序。'; }
      },
    });
    if (!secret) return;
    if (secret === PASSKEY) {
      try {
        say('login', '等待 Passkey 驗證…');
        const me = await passkeyLogin();
        const client = createRelayerClient({ signer: '', signArbitrary: async () => { throw new Error('session only'); }, contract: ev.address });
        await client.session();
        await applyIdentity(client, { address: me.signer || me.wallet, evmAddress: me.wallet, signArbitrary: async () => { throw new Error('session only'); } } as BrowserWallet, me);
      } catch (err) { say('login', `Passkey 登入失敗：${errText(err)}`, 'bad'); }
      return;
    }
    let derived: { address: string } | null = null;
    try {
      const t = secret.trim();
      const wallet = /^(0x)?[0-9a-fA-F]{64}$/.test(t) ? walletFromKey(t.startsWith('0x') ? t : `0x${t}`) : walletFromPhrase(t);
      derived = wallet;
      say('login', `驗證 ME ID 中：${wallet.address}…`);
      const client = createRelayerClient({ signer: wallet.address, signArbitrary: wallet.signArbitrary, contract: ev.address });
      const me = await client.login();
      await applyIdentity(client, wallet, me);
      const note = await offerPasskey();
      if (note) say('login', note, note.includes('失敗') ? 'bad' : 'ok');
    } catch (err) {
      say('login', `登入失敗：${errText(err)}${derived ? `（這組助記詞／私鑰的地址是 ${derived.address}）` : ''}`, 'bad');
    }
  }, [ev, patch, say, applyIdentity]);

  // ---- 2. register ----
  const register = useCallback(async (mode: 'single' | 'group', groupText: string) => {
    const s = ref.current;
    if (!s.meId) return say('register', '請先以 ME ID 登入，再登記。', 'bad');
    let ids = [s.meId];
    if (mode === 'group') {
      ids = [s.meId, ...groupText.split('\n').map((x) => x.trim()).filter(Boolean)];
      if (ids.length < 2 || ids.length > 4) return say('register', '團體登記共 2–4 人，請輸入 1–3 位同行者。', 'bad');
    }
    patch({ groupSize: ids.length });
    const bundle = s.bundle;
    const name = bundleById(bundle).name;
    try {
      if (live.current) {
        const others = ids.slice(1);
        if (others.some((d) => !/^\d+$/.test(d))) return say('register', '團員請填 ME ID 的 DID 數字（每位團員要先在本站登入過一次）。', 'bad');
        say('register', '送出中：簽章 → 後端驗證 ME ID → 上鏈…');
        const c = chain.current.client!;
        const r = ids.length > 1
          ? await c.registerGroup([s.meIdHash!, ...others.map((d) => ethers.keccak256(ethers.toUtf8Bytes(`me-did:${d}`)))], bundle)
          : await c.register(bundle);
        addHistory({ event: ev.slug, action: '報名抽籤', tx: r.txHash });
        say('register', `登記完成（${name}）。結果公布後會顯示在這裡，中籤會請你在 24 小時內選位付款。`, 'ok', r.txHash);
      } else if (chain.current.contract) {
        const c = chain.current.contract;
        const tx = bundle > 0
          ? (ids.length === 1 ? await c.registerWithBundle(s.meIdHash, bundle) : await c.registerGroupWithBundle(ids.map(hashMeId), bundle))
          : (ids.length === 1 ? await c.register(s.meIdHash) : await c.registerGroup(ids.map(hashMeId)));
        await tx.wait();
        say('register', `登記成功（已上本機鏈）：${ids.join('、')}，共 ${ids.length} 人，同池一起抽。套票：${name}，領票共 ${legacyBundleTotal(bundle, false)} MEC。`, 'ok');
      } else {
        say('register', `登記成功（本地模擬）：${ids.join('、')}，共 ${ids.length} 人，同池一起抽。套票：${name}，領票共 ${legacyBundleTotal(bundle, false)} MEC。`, 'ok');
      }
      patch({ registered: true });
    } catch (err) {
      say('register', `登記失敗：${errText(err)}`, 'bad');
    }
  }, [ev, patch, say]);

  // ---- 3. draw ----
  const finishDraw = useCallback(async () => {
    const c = chain.current.contract;
    try {
      if (c) {
        const tx = await c.drawWinners();
        const receipt = await tx.wait();
        // The contract draws with blockhash(block.number - 1), so verification uses the previous block.
        const prev = await (c.runner!.provider as ethers.Provider).getBlock(receipt.blockNumber - 1);
        const h = ref.current.meIdHash!;
        const winner = await c.isWinner(h);
        const pos = 0;
        patch({
          drawn: true, drawing: null, winner, waitlistPosition: pos, waitlistAhead: Math.max(0, pos - 1),
          claimDeadlineMs: Date.now() + CONFIG.claimWindowHours * 3600e3,
          verifyPrefill: { seed: CONFIG.publishedSeed, blockHash: prev!.hash!, tickets: String(CONFIG.totalTickets), onchain: (await c.getWinners()).join('\n'), note: '已帶入本次抽籤的種子、blockhash 與鏈上中獎名單。貼上登記名單後按「執行驗證」即可對照。' },
        });
      } else {
        // Deterministic demo draw from the published seed and group size.
        const seedNum = Number(BigInt(ethers.keccak256(ethers.toUtf8Bytes(CONFIG.publishedSeed))) % 1000n);
        const winner = seedNum % 10 < 1 || ref.current.groupSize > 1;
        const pos = winner ? 0 : (seedNum % 800) + 101;
        patch({
          drawn: true, drawing: null, winner, blindBox: false,
          waitlistPosition: pos, waitlistAhead: Math.max(0, pos - 1), claimDeadlineMs: Date.now() + CONFIG.claimWindowHours * 3600e3,
        });
      }
      const s = ref.current;
      say('draw', s.winner
        ? `抽籤完成：你中籤了${s.blindBox ? '（盲盒票，票價較便宜，座位待揭曉）' : ''}！請在 24 小時內完成選位與付款。`
        : '抽籤完成：這次未中籤，已自動成為候補，不用重新登記。', s.winner ? 'ok' : undefined);
    } catch (err) {
      patch({ drawing: null });
      say('draw', `抽籤失敗：${errText(err)}`, 'bad');
    }
  }, [patch, say]);

  const draw = useCallback(async () => {
    const s = ref.current;
    if (!s.registered) return say('draw', '請先登記，再抽籤。', 'bad');
    if (s.drawn) return say('draw', '單次抽籤：已經開過獎了，不會重抽。');
    if (s.drawing !== null) return;
    if (live.current) {
      try {
        if (await chain.current.read!.drawn()) {
          await loadLiveDraw();
          const w = ref.current.winner;
          say('draw', w ? '抽籤完成：你中籤了！請在 24 小時內領票。' : '抽籤完成：這次未中籤，已自動成為候補。', w ? 'ok' : undefined);
        } else say('draw', '還沒抽籤。抽籤由主辦方在鏈上執行，結果公布後再按一次查看結果。');
      } catch (err) { say('draw', `讀取鏈上狀態失敗：${errText(err)}`, 'bad'); }
      return;
    }
    patch((x) => ({ drawing: CONFIG.drawSeconds, msg: { ...x.msg, draw: null } }));
    clearInterval(timer.current);
    timer.current = setInterval(() => {
      const left = (ref.current.drawing ?? 1) - 1;
      if (left > 0) { patch({ drawing: left }); return; }
      clearInterval(timer.current);
      patch({ drawing: 0 });
      void finishDraw();
    }, 1000);
  }, [patch, say, loadLiveDraw, finishDraw]);

  const recompute = useCallback(async () => {
    try {
      const c = chain.current.read ?? chain.current.contract;
      if (!c) return say('recompute', '尚未連上合約，無法讀取抽籤亂數。', 'bad');
      if (!(await c.drawn())) {
        return say('recompute', '尚未公布結果：抽籤亂數要等抽籤交易上鏈、產生抽籤區塊後才能驗證。');
      }
      const r = await c.drawRandomness();
      say('recompute', `鏈上抽籤亂數：${shortHash(r)}（抽籤時以公開種子 + 前一區塊雜湊計算；任何人都能用驗證工具獨立重算）`);
    } catch (err) { say('recompute', `讀取失敗：${errText(err)}`, 'bad'); }
  }, [say]);

  // Payment watcher for the pay box: true once the deposit covers the price.
  const probePaid = useCallback(async () => {
    const client = chain.current.client;
    const s = ref.current;
    if (!live.current || !client || s.claimed) return false;
    const pickNow = ev.seatMap && !s.blindBox && (s.seatRules?.mode ?? 0) === 0;
    if (pickNow && !s.seat) return false;
    try { return (await client.checkDeposit(pickNow && s.seat ? { seat: s.seat } : {})).paid; } catch { return false; }
  }, [ev]);

  // ---- 4. claim ----
  const claim = useCallback(async () => {
    const s = ref.current;
    try {
      if (live.current) {
        const client = chain.current.client;
        if (!client) return say('claim', '請先登入。', 'bad');
        patch({ depositChecking: true });
        try {
          const pickNow = ev.seatMap && !s.blindBox && (s.seatRules?.mode ?? 0) === 0;
          if (pickNow && !s.seat) { say('claim', '請先在座位圖上選一個座位。', 'bad'); return; }
          const seatArgs = pickNow && s.seat ? { seat: s.seat } : {};
          const info = await client.checkDeposit(seatArgs);
          if (!info.paid) {
            say('claim', `尚未收到付款（目前 ${Number(info.balanceMec).toFixed(4)} / ${info.priceMec} MEC）。轉帳後約 15–30 秒再按一次。`);
            return;
          }
          say('claim', '已收到付款，領票中…');
          const r = await client.claim(undefined, seatArgs.seat);
          addHistory({ event: ev.slug, action: '付款領票', tx: r.txHash });
          const tokenId = await findMyToken();
          const mySeat = ev.seatMap && tokenId !== null ? await seatOfToken(ev.seatMap, tokenId).catch(() => null) : null;
          patch({ claimed: true, claimPriceMec: info.priceMec, tokenId, mySeat, seat: null, depositChecking: false });
          if (r.seatError) say('claim', `已領到票券 #${tokenId}，但你選的座位剛被別人選走，座位加價已退回付款地址。請在下方重新選位。`, 'bad');
          else say('claim', `付款完成！票券 #${tokenId}（${info.priceMec} MEC）已存入「我的票券」。`, 'ok', r.txHash);
        } finally {
          patch({ depositChecking: false });
        }
        return;
      }
      const c = chain.current.contract;
      let priceMec: string;
      if (c) {
        const price = await c.priceFor(s.meIdHash);
        priceMec = ethers.formatEther(price);
        await (await c.claimTicket(s.meIdHash, { value: price })).wait();
      } else {
        priceMec = legacyBundleTotal(s.bundle, s.blindBox);
      }
      patch({ claimed: true, claimPriceMec: priceMec, tokenId: s.tokenId ?? 1 });
      const b = bundleById(s.bundle);
      say('claim', `領票成功：已用 ${priceMec} MEC 領票（${b.name}：票價 ${s.blindBox ? CONFIG.blindBoxPriceMec : CONFIG.ticketPriceMec} MEC + 套票加價 ${b.addonMec} MEC，本地${c ? '已上鏈' : '模擬'}）。`, 'ok');
    } catch (err) { say('claim', `領票失敗：${errText(err)}`, 'bad'); }
  }, [ev, patch, say, findMyToken]);

  // ---- transfer / return ----
  const transfer = useCallback(async (to: string) => {
    const s = ref.current;
    if (live.current) {
      // Live: a transfer is a face-value purchase started by the buyer.
      const tokenId = to.trim().replace(/^#/, '');
      if (!/^\d+$/.test(tokenId)) return say('transfer', '請輸入要購買的票券編號（由賣方提供）。', 'bad');
      try {
        const priceMec = ethers.formatEther(await chain.current.read!.tokenPricePaid(tokenId));
        const paymentTx = await askText({
          title: '付款交易雜湊',
          description: `以票面價 ${priceMec} MEC 購買票券 #${tokenId}：請在 ME Pass 轉 ${priceMec} MEC 到 ${CONFIG.testnet.treasuryAddress}，完成後貼上交易雜湊。`,
          placeholder: '0x… 交易雜湊',
        });
        if (!paymentTx) return;
        say('transfer', '確認付款並轉讓中…');
        const r = await chain.current.client!.transfer(tokenId, paymentTx.trim());
        addHistory({ event: ev.slug, action: '承接轉讓', tx: r.txHash });
        patch({ claimed: true, tokenId: Number(tokenId), buyMode: false });
        say('transfer', `購買成功，票券 #${tokenId}（票面價 ${priceMec} MEC）已轉到你的名下。24 小時內不能退票。`, 'ok', r.txHash);
      } catch (err) { say('transfer', `購買失敗：${errText(err)}`, 'bad'); }
      return;
    }
    if (!to.trim()) return say('transfer', '請輸入對方的 ME ID。', 'bad');
    if (s.transferred) return say('transfer', '轉讓限一次，已經轉讓過了。');
    patch({ transferred: true });
    say('transfer', `已轉讓給 ${to.trim()}（由對方按票面價付款，限一次；5% 版稅已自動分給主辦方）。此票已不在你名下。`, 'ok');
  }, [ev, patch, say]);

  const returnTicket = useCallback(async () => {
    const s = ref.current;
    if (live.current) {
      if (!(await askConfirm({ title: `退回票券 #${s.tokenId}？`, description: '會按票面價退款，候補第一名自動遞補。', confirmLabel: '確定退票', danger: true }))) return;
      try {
        say('transfer', '退票中…');
        const r = await chain.current.client!.returnTicket(s.tokenId!);
        addHistory({ event: ev.slug, action: '退票', tx: r.txHash });
        patch({ returned: true });
        say('transfer', '退票完成，票款已退回你的帳戶。', 'ok', r.txHash);
      } catch (err) { say('transfer', `退票失敗：${errText(err)}`, 'bad'); }
      return;
    }
    patch({ returned: true });
    say('transfer', '已退回官方票池，按票面價退款，候補第一名自動遞補。', 'ok');
  }, [ev, patch, say]);

  const cancelSim = useCallback(() => {
    patch({ cancelled: true });
    say('cancel', '活動已取消（本地模擬）：合約自動按票面價以 MEC 退款，退款狀態：已退款。');
  }, [patch, say]);

  // ---- 5. entry ----
  const checkIn = useCallback(() => {
    patch({ checkedIn: true, checkedInAt: new Date().toLocaleDateString('zh-TW') });
    say('checkin', '入場成功：票已升級成收藏版，收藏牆上的票也跟著換了。', 'ok');
  }, [patch, say]);

  const setBundle = useCallback((bundle: number) => patch({ bundle }), [patch]);

  const setSeat = useCallback((seat: Seat | null) => patch({ seat }), [patch]);

  // Holder without a seat (e.g. their pick was taken at the last second).
  const pickSeat = useCallback(async () => {
    const s = ref.current;
    const client = chain.current.client;
    if (!client || !s.seat || s.tokenId == null || !ev.seatMap) return;
    patch({ seatBusy: true });
    try {
      const info = await client.checkDeposit({ seat: s.seat });
      if (!info.paid) { say('claim', `座位加價 ${info.priceMec} MEC 尚未收到（付款地址 ${info.address}）。`); return; }
      const r = await client.pickSeat(s.tokenId, s.seat);
      addHistory({ event: ev.slug, action: '選位', tx: r.txHash });
      const mine = await seatOfToken(ev.seatMap, s.tokenId);
      patch({ mySeat: mine, seat: null });
      say('claim', mine ? `選位完成：${seatLabel(null, mine)}。` : '選位完成。', 'ok', r.txHash);
    } catch (err) { say('claim', `選位失敗：${errText(err)}`, 'bad'); }
    finally { patch({ seatBusy: false }); }
  }, [ev, patch, say]);

  // ---- blind-box clearance: buy one (deposit or test-account skip) ----
  const blindBuy = useCallback(async () => {
    const client = chain.current.client;
    if (!client || !ev.blindSale) return;
    patch({ blindBusy: true });
    try {
      const info = await client.checkDeposit({ blindSale: ev.blindSale });
      if (!info.paid) {
        say('blind', `請先轉 ${info.priceMec} MEC 到你的付款地址 ${info.me1}，入帳後再按一次。`);
        return;
      }
      const r = await client.blindBuy(ev.blindSale);
      addHistory({ event: ev.slug, action: '撿漏盲盒', tx: r.txHash });
      const tokenId = await findMyToken();
      patch({ claimed: true, blindBox: true, tokenId, buyMode: false });
      say('blind', '買到了！座位會在選位結束後隨機分配，到時候票面會顯示座位。', 'ok', r.txHash);
    } catch (err) { say('blind', `購買失敗：${errText(err)}`, 'bad'); }
    finally { patch({ blindBusy: false }); }
  }, [ev, patch, say, findMyToken]);

  // ---- mode C: choose a zone; the seat comes later by draw rank ----
  const pickZone = useCallback(async (zone: number) => {
    const s = ref.current;
    const client = chain.current.client;
    if (!client || s.tokenId == null || !ev.seatMap) return;
    patch({ seatBusy: true });
    try {
      const seat = { seatMap: ev.seatMap, zone, row: 0, col: 0 };
      const info = await client.checkDeposit({ seat, zoneOnly: true });
      if (!info.paid) { say('claim', `票區加價 ${info.priceMec} MEC 尚未收到（付款地址 ${info.me1}）。`); return; }
      const r = await client.pickZone(s.tokenId, seat);
      addHistory({ event: ev.slug, action: '選票區', tx: r.txHash });
      patch({ myZone: zone });
      say('claim', '已選好票區，座位會依抽籤順位自動分配。', 'ok', r.txHash);
    } catch (err) { say('claim', `選票區失敗：${errText(err)}`, 'bad'); }
    finally { patch({ seatBusy: false }); }
  }, [ev, patch, say]);

  return { state, live, login, register, draw, recompute, claim, probePaid, transfer, returnTicket, cancelSim, checkIn, setBundle, setSeat, pickSeat, blindBuy, pickZone };
}

/** Which of the five steps are done, and which one is current. */
export function flowSteps(s: FlowState) {
  const done: Record<number, boolean> = { 1: !!s.meId, 2: s.registered, 3: s.drawn, 4: s.claimed, 5: s.checkedIn };
  let current = 6;
  for (let i = 1; i <= 5; i++) if (!done[i]) { current = i; break; }
  if (s.drawn && !s.winner && !s.claimed) current = 4; // waitlisted: the flow waits at claim
  const summaries: Record<number, string> = {
    1: s.meId ? `已用 ME ID ${s.meId} 登入。` : '',
    2: s.registered ? `已登記，共 ${s.groupSize} 人，同池一起抽。套票：${bundleById(s.bundle).name}。` : '',
    3: s.drawn ? (s.winner ? '已中籤，請到「我的票券」領票。' : `未中籤，候補第 ${s.waitlistPosition} 位，自動等遞補。`) : '',
    4: s.claimed ? `已用 ${s.claimPriceMec ?? CONFIG.ticketPriceMec} MEC 領票（${bundleById(s.bundle).name}）。` : '',
    5: s.checkedIn ? '已入場，票升級成收藏版了。' : '',
  };
  const status = (i: number): 'done' | 'current' | 'locked' => (done[i] ? 'done' : i === current ? 'current' : 'locked');
  const progress = Math.min(4, Object.values(done).filter(Boolean).length) / 4;
  return { done, current, summaries, status, progress };
}
