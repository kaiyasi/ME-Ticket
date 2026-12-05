'use client';
// Organizer: define the seat map (zones) before the draw, and give blind-box
// tickets random seats after it. Direct transactions from the organizer key.
import { useEffect, useState } from 'react';
import { ethers } from 'ethers';
import { TICKET_ABI } from '@/abi.js';
import { useSeatMap, readSeatRules, SEAT_MODE_LABEL, type SeatMode, type SeatRules } from '@/lib/seats';
import { errText } from '@/lib/live';

const ADMIN_ABI = [
  'function setSeatMap(string[] names, uint256[] surcharges, uint16[] rows, uint16[] cols)',
  'function assignBlindSeats(uint256[] tokenIds)',
  'function tokenSeat(uint256) view returns (uint256)',
  'function tokenZone(uint256) view returns (uint256)',
  'function setSeatMode(uint8 mode, uint16 batchSize, uint32 batchSeconds, uint64 seatDeadline)',
  'function assignAuto(uint256[] tokenIds)',
  'function autoPending() view returns (uint256)',
];
type Row = { name: string; surcharge: string; rows: string; cols: string };
const DEFAULT: Row[] = [
  { name: 'VIP', surcharge: '0.5', rows: '2', cols: '10' },
  { name: 'A 區', surcharge: '0', rows: '4', cols: '12' },
  { name: 'B 區', surcharge: '0', rows: '4', cols: '12' },
];

export function SeatAdmin({ seatMap, ticket, getSigner, owner, drawn, onLog }:
  { seatMap?: string; ticket: string; getSigner: () => Promise<ethers.Signer | null>; owner: boolean; drawn: boolean; onLog: (t: string, tone?: 'ok' | 'bad') => void }) {
  const { zones, reload } = useSeatMap(seatMap, 15000);
  const [rows, setRows] = useState<Row[]>(DEFAULT);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; tone?: 'ok' | 'bad' } | null>(null);
  const [rules, setRules] = useState<SeatRules | null>(null);
  const [mode, setMode] = useState<SeatMode>(0);
  const [batchSize, setBatchSize] = useState('5');
  const [batchMin, setBatchMin] = useState('10');
  const [deadline, setDeadline] = useState('');
  useEffect(() => {
    if (!seatMap) return;
    readSeatRules(seatMap).then((r) => {
      setRules(r); setMode(r.mode);
      if (r.batchSize) setBatchSize(String(r.batchSize));
      if (r.batchSeconds) setBatchMin(String(Math.round(r.batchSeconds / 60)));
      if (r.seatDeadline) setDeadline(new Date(r.seatDeadline * 1000 - new Date().getTimezoneOffset() * 60e3).toISOString().slice(0, 16));
    }).catch(() => {});
  }, [seatMap]);
  useEffect(() => {
    if (zones?.length) setRows(zones.map((z) => ({ name: z.name, surcharge: z.surchargeMec, rows: String(z.rows), cols: String(z.cols) })));
  }, [zones?.length]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!seatMap) return <p className="text-[.93rem] text-muted">這場活動沒有座位圖（不分座位，依票種入場）。</p>;
  const seats = rows.reduce((n, r) => n + (Number(r.rows) || 0) * (Number(r.cols) || 0), 0);
  const set = (i: number, k: keyof Row, v: string) => setRows(rows.map((r, j) => (j === i ? { ...r, [k]: v } : r)));

  async function save() {
    const signer = await getSigner();
    if (!signer) return;
    setBusy(true); setMsg({ text: '儲存座位圖：送出中…' });
    try {
      const c = new ethers.Contract(seatMap!, ADMIN_ABI, signer);
      const tx = await c.setSeatMap(rows.map((r) => r.name.trim()), rows.map((r) => ethers.parseEther(r.surcharge || '0')),
        rows.map((r) => Number(r.rows)), rows.map((r) => Number(r.cols)));
      await tx.wait();
      setMsg({ text: `座位圖已儲存：${rows.length} 區、${seats} 席，交易 ${tx.hash}`, tone: 'ok' });
      onLog(`座位圖已儲存 ${tx.hash}`, 'ok');
      void reload();
    } catch (e) { setMsg({ text: `儲存失敗：${errText(e)}`, tone: 'bad' }); }
    finally { setBusy(false); }
  }

  async function saveMode() {
    const signer = await getSigner();
    if (!signer) return;
    const size = Number(batchSize), mins = Number(batchMin);
    const dl = deadline ? Math.floor(new Date(deadline).getTime() / 1000) : 0;
    if (mode === 1 && (!(size >= 1) || !(mins >= 10))) { setMsg({ text: '分批選位：每批至少 1 人、每批至少 10 分鐘。', tone: 'bad' }); return; }
    if (dl && dl * 1000 < Date.now()) { setMsg({ text: '選位截止時間要在未來。', tone: 'bad' }); return; }
    setBusy(true); setMsg({ text: '儲存選位方式：送出中…' });
    try {
      const c = new ethers.Contract(seatMap!, ADMIN_ABI, signer);
      const tx = await c.setSeatMode(mode, mode === 1 ? size : 0, mode === 1 ? mins * 60 : 0, dl);
      await tx.wait();
      setRules(await readSeatRules(seatMap!));
      setMsg({ text: `選位方式已設為「${SEAT_MODE_LABEL[mode]}」`, tone: 'ok' });
      onLog(`選位方式：${SEAT_MODE_LABEL[mode]} ${tx.hash}`, 'ok');
    } catch (e) { setMsg({ text: `儲存失敗：${errText(e)}`, tone: 'bad' }); }
    finally { setBusy(false); }
  }

  async function assignAutoSeats() {
    const signer = await getSigner();
    if (!signer) return;
    setBusy(true); setMsg({ text: '系統配位：讀取票券…' });
    try {
      const t = new ethers.Contract(ticket, TICKET_ABI, signer);
      const m = new ethers.Contract(seatMap!, ADMIN_ABI, signer);
      const list: { id: bigint; rank: number }[] = [];
      for (let i = 0; ; i++) {
        const id = await t.mintedTokenIds(i).catch(() => null);
        if (id === null) break;
        if ((await m.tokenZone(id)) === 0n || (await m.tokenSeat(id)) !== 0n) continue;
        const r = Number(await t.rankOf(await t.tokenMeId(id)));
        list.push({ id, rank: r === 0 ? Number.MAX_SAFE_INTEGER : r });
      }
      if (!list.length) { setMsg({ text: '沒有等待配位的票。' }); return; }
      list.sort((a, b) => a.rank - b.rank);
      const tx = await m.assignAuto(list.map((x) => x.id));
      await tx.wait();
      setMsg({ text: `已依抽籤順位為 ${list.length} 張票配位，交易 ${tx.hash}`, tone: 'ok' });
      onLog(`系統配位 ${list.length} 張 ${tx.hash}`, 'ok');
      void reload();
    } catch (e) { setMsg({ text: `配位失敗：${errText(e)}`, tone: 'bad' }); }
    finally { setBusy(false); }
  }

  async function assignBlind() {
    const signer = await getSigner();
    if (!signer) return;
    setBusy(true); setMsg({ text: '盲盒配位：讀取票券…' });
    try {
      const t = new ethers.Contract(ticket, TICKET_ABI, signer);
      const m = new ethers.Contract(seatMap!, ADMIN_ABI, signer);
      const ids: bigint[] = [];
      for (let i = 0; ; i++) {
        const id = await t.mintedTokenIds(i).catch(() => null);
        if (id === null) break;
        if ((await t.tokenIsBlindBox(id)) && !(await t.tokenRefunded(id)) && (await m.tokenSeat(id)) === 0n) ids.push(id);
      }
      if (!ids.length) { setMsg({ text: '沒有需要配位的盲盒票。' }); return; }
      const tx = await m.assignBlindSeats(ids);
      await tx.wait();
      setMsg({ text: `已為 ${ids.length} 張盲盒票隨機配位，交易 ${tx.hash}`, tone: 'ok' });
      onLog(`盲盒配位 ${ids.length} 張 ${tx.hash}`, 'ok');
      void reload();
    } catch (e) { setMsg({ text: `配位失敗：${errText(e)}`, tone: 'bad' }); }
    finally { setBusy(false); }
  }

  const closed = !!rules?.seatDeadline && Date.now() / 1000 > rules.seatDeadline;
  const dirtyMode = !!rules && (rules.mode !== mode
    || (mode === 1 && (rules.batchSize !== Number(batchSize) || rules.batchSeconds !== Number(batchMin) * 60)));
  const fmt = (t: number) => new Date(t * 1000).toLocaleString('zh-TW', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  const ZONE_TONES = ['bg-pink', 'bg-blue', 'bg-ink/70', 'bg-yellow', 'bg-pink/50', 'bg-blue/50'];

  const card = (n: number, title: string, desc: string, body: React.ReactNode, foot: React.ReactNode) => (
    <section className="overflow-hidden rounded-[var(--radius-card)] border border-rule bg-paper">
      <header className="flex items-start gap-3 border-b border-rule px-5 py-4">
        <span className="grid size-7 shrink-0 place-items-center rounded-full bg-ink text-[.8rem] font-bold text-paper">{n}</span>
        <div><h3 className="text-[1.02rem]">{title}</h3><p className="mt-0.5 text-[.85rem] text-muted">{desc}</p></div>
      </header>
      <div className="p-5">{body}</div>
      <footer className="flex flex-wrap items-center gap-3 border-t border-rule bg-sunk/40 px-5 py-3">{foot}</footer>
    </section>
  );

  return (
    <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_19rem]">
      <div className="grid min-w-0 gap-6">
        {card(1, '票區', '名稱、加價與座位數。抽籤後鎖定。',
          <div className="grid gap-2">
            <div className="grid grid-cols-[minmax(0,1fr)_6.5rem_4.5rem_4.5rem_3rem_2rem] gap-2 px-1 text-[.78rem] text-muted max-sm:hidden">
              <span>票區名稱</span><span>加價 MEC</span><span>排數</span><span>每排</span><span className="text-right">席數</span><span />
            </div>
            {rows.map((r, i) => (
              <div key={i} className="grid grid-cols-3 items-end gap-2 max-sm:rounded-[var(--radius-ctl)] max-sm:border max-sm:border-rule max-sm:p-3 sm:grid-cols-[minmax(0,1fr)_6.5rem_4.5rem_4.5rem_3rem_2rem] sm:items-center">
                <span className="col-span-3 flex min-w-0 items-center gap-2 sm:col-span-1">
                  <span className={`size-3 shrink-0 rounded-[3px] ${ZONE_TONES[i % ZONE_TONES.length]}`} aria-hidden="true" />
                  <input className="input py-1.5" value={r.name} disabled={drawn} onChange={(e) => set(i, 'name', e.target.value)} aria-label="票區名稱" />
                  {!drawn && rows.length > 1 && <button type="button" className="px-1 text-muted hover:text-ink sm:hidden" aria-label={`刪除 ${r.name}`} onClick={() => setRows(rows.filter((_, j) => j !== i))}>✕</button>}
                </span>
                {([['surcharge', '加價 MEC', 'decimal'], ['rows', '排數', 'numeric'], ['cols', '每排', 'numeric']] as [keyof Row, string, 'decimal' | 'numeric'][]).map(([k, label, mode]) => (
                  <label key={k} className="grid gap-1 text-[.75rem] text-muted">
                    <span className="sm:sr-only">{label}</span>
                    <input className="input py-1.5 text-ink" inputMode={mode} value={r[k]} disabled={drawn} onChange={(e) => set(i, k, e.target.value)} aria-label={label} />
                  </label>
                ))}
                <span className="wide text-right max-sm:hidden">{(Number(r.rows) || 0) * (Number(r.cols) || 0)}</span>
                <span className="text-right max-sm:hidden">{!drawn && rows.length > 1 && (
                  <button type="button" className="text-muted hover:text-ink" aria-label={`刪除 ${r.name}`} onClick={() => setRows(rows.filter((_, j) => j !== i))}>✕</button>
                )}</span>
              </div>
            ))}
          </div>,
          <>
            {!drawn && <button type="button" className="btn btn-ghost btn-sm" disabled={rows.length >= 16}
              onClick={() => setRows([...rows, { name: `${String.fromCharCode(65 + rows.length)} 區`, surcharge: '0', rows: '3', cols: '10' }])}>＋ 新增票區</button>}
            <span className="text-[.85rem] text-muted">{rows.length} 區・共 {seats} 席</span>
            <span className="flex-1" />
            <button type="button" className="btn btn-sm" disabled={!owner || drawn || busy} onClick={save}>{drawn ? '已鎖定' : '儲存票區'}</button>
          </>)}

        {card(2, '選位方式', '中籤者怎麼選座位。抽籤後鎖定。',
          <div className="grid gap-4">
            <div className="grid gap-2 sm:grid-cols-3">
              {([
                [0, '先搶先贏', '付款後同時開放，先選先得。'],
                [1, '分批選位', '依抽籤順位分批，輪到才能選。'],
                [2, '系統配位', '只選票區，依順位配最好的位子。'],
              ] as [SeatMode, string, string][]).map(([v, t, d]) => (
                <label key={v} className={`cursor-pointer rounded-[var(--radius-ctl)] border-2 p-3 transition-colors ${mode === v ? 'border-pink bg-pink/5' : 'border-rule hover:border-muted'}`}>
                  <span className="flex items-center gap-2 font-bold"><input type="radio" name="seat-mode" className="accent-[var(--pink)]" checked={mode === v} disabled={drawn} onChange={() => setMode(v)} />{t}</span>
                  <span className="mt-1 block text-[.82rem] text-muted">{d}</span>
                </label>
              ))}
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              {mode === 1 && <label className="field">每批人數<input className="input" inputMode="numeric" value={batchSize} disabled={drawn} onChange={(e) => setBatchSize(e.target.value)} /></label>}
              {mode === 1 && <label className="field">每批時間（分鐘）<input className="input" inputMode="numeric" value={batchMin} disabled={drawn} onChange={(e) => setBatchMin(e.target.value)} /></label>}
              <label className={`field ${mode === 1 ? '' : 'sm:col-span-2'}`}>選位截止
                <input className="input" type="datetime-local" value={deadline} disabled={drawn} onChange={(e) => setDeadline(e.target.value)} /></label>
            </div>
            <p className="text-[.82rem] text-muted">截止後不能再選位，主辦才能幫盲盒票隨機配位。留空表示不設截止。</p>
          </div>,
          <>
            <span className="text-[.85rem] text-muted">{dirtyMode ? '尚未儲存的變更' : '已與鏈上一致'}</span>
            <span className="flex-1" />
            <button type="button" className="btn btn-sm" disabled={!owner || drawn || busy} onClick={saveMode}>{drawn ? '已鎖定' : '儲存選位方式'}</button>
          </>)}

        {card(3, '抽籤後配位', '依選位方式，在抽籤後由主辦執行。',
          <ul className="grid gap-3 text-[.9rem]">
            {rules?.mode === 2 && (
              <li className="flex flex-wrap items-center justify-between gap-3">
                <span><strong>依順位自動配位</strong><br /><span className="text-muted">把已選票區的票，依抽籤順位排進該區前排中間的位子。</span></span>
                <button type="button" className="btn btn-ghost btn-sm" disabled={!owner || !drawn || busy} onClick={assignAutoSeats}>執行</button>
              </li>
            )}
            <li className="flex flex-wrap items-center justify-between gap-3">
              <span><strong>盲盒隨機配位</strong><br /><span className="text-muted">{rules?.seatDeadline && !closed ? `選位截止（${fmt(rules.seatDeadline)}）後才能執行。` : '用公開亂數，從剩下的空位分配給盲盒票。'}</span></span>
              <button type="button" className="btn btn-ghost btn-sm" disabled={!owner || !drawn || busy || (!!rules?.seatDeadline && !closed)} onClick={assignBlind}>執行</button>
            </li>
          </ul>,
          <span className="text-[.85rem] text-muted">{drawn ? '已抽籤，可以執行。' : '抽籤後才能執行。'}</span>)}

        {msg && <p className={`result ${msg.tone === 'ok' ? 'result-ok' : msg.tone === 'bad' ? 'result-bad' : ''}`} aria-live="polite">{msg.text}</p>}
      </div>

      <aside className="grid gap-4 lg:sticky lg:top-[calc(var(--head)+1.5rem)]">
        <section className="rounded-[var(--radius-card)] border border-rule bg-paper p-5">
          <p className="text-[.8rem] text-muted">目前設定（鏈上）</p>
          <dl className="mt-3 grid gap-2.5 text-[.9rem]">
            <div className="flex justify-between gap-3"><dt className="text-muted">總座位</dt><dd className="wide">{zones ? zones.reduce((n, z) => n + z.rows * z.cols, 0) : '—'}</dd></div>
            <div className="flex justify-between gap-3"><dt className="text-muted">已占用</dt><dd className="wide">{zones ? zones.reduce((n, z) => n + z.taken.filter(Boolean).length, 0) : '—'}</dd></div>
            <div className="flex justify-between gap-3"><dt className="text-muted">選位方式</dt><dd className="font-bold">{rules ? SEAT_MODE_LABEL[rules.mode] : '—'}</dd></div>
            {rules?.mode === 1 && <div className="flex justify-between gap-3"><dt className="text-muted">分批</dt><dd>{rules.batchSize} 人／{Math.round(rules.batchSeconds / 60)} 分</dd></div>}
            <div className="flex justify-between gap-3"><dt className="text-muted">選位截止</dt><dd>{rules?.seatDeadline ? fmt(rules.seatDeadline) : '未設定'}</dd></div>
            <div className="flex justify-between gap-3"><dt className="text-muted">狀態</dt><dd className="font-bold">{drawn ? (closed ? '選位已截止' : '選位中') : '可編輯'}</dd></div>
          </dl>
        </section>
        <section className="rounded-[var(--radius-card)] border border-rule bg-paper p-5">
          <p className="mb-3 text-[.8rem] text-muted">座位預覽</p>
          <div className="mb-3 rounded-[4px] bg-ink/80 py-1 text-center text-[.7rem] font-bold tracking-[.3em] text-paper">STAGE</div>
          <div className="grid gap-3">
            {rows.map((r, i) => {
              const R = Math.min(Number(r.rows) || 0, 20), C = Math.min(Number(r.cols) || 0, 30);
              const taken = zones?.[i]?.taken;
              return (
                <div key={i}>
                  <p className="mb-1 flex justify-between text-[.75rem]"><span className="font-bold">{r.name || `第 ${i + 1} 區`}</span><span className="text-muted">{Number(r.surcharge) > 0 ? `+${r.surcharge}` : '不加價'}</span></p>
                  <div className="grid justify-center gap-[3px]" style={{ gridTemplateColumns: `repeat(${C || 1}, minmax(0, 14px))` }}>
                    {Array.from({ length: R * C }, (_, k) => (
                      <span key={k} className={`aspect-square rounded-[3px] ${taken?.[k] ? 'bg-muted/40' : ZONE_TONES[i % ZONE_TONES.length]}`} />
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
          <p className="mt-3 text-[.75rem] text-muted">灰色為已被選走的座位。</p>
        </section>
      </aside>
    </div>
  );
}
