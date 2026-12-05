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
  return (
    <div className="grid gap-4">
      <fieldset className="grid gap-3 rounded-[var(--radius-card)] border border-rule p-4">
        <legend className="px-1 text-[.95rem] font-bold">選位方式</legend>
        <div className="grid gap-2 sm:grid-cols-3">
          {([
            [0, '先搶先贏', '中籤者付款後同時開放選位，先選先得。'],
            [1, '分批選位', '依抽籤順位分批，輪到才能選；不拚手速。'],
            [2, '系統配位', '中籤者只選票區，系統依順位配最好的位子。'],
          ] as [SeatMode, string, string][]).map(([v, t, d]) => (
            <label key={v} className={`cursor-pointer rounded-[var(--radius-ctl)] border p-3 ${mode === v ? 'border-ink' : 'border-rule'}`}>
              <span className="flex items-center gap-2 font-bold"><input type="radio" name="seat-mode" checked={mode === v} disabled={drawn} onChange={() => setMode(v)} />{t}</span>
              <span className="mt-1 block text-[.82rem] text-muted">{d}</span>
            </label>
          ))}
        </div>
        <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_18rem]">
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {mode === 1 && <label className="field">每批人數<input className="input" inputMode="numeric" value={batchSize} disabled={drawn} onChange={(e) => setBatchSize(e.target.value)} /></label>}
            {mode === 1 && <label className="field">每批時間（分鐘）<input className="input" inputMode="numeric" value={batchMin} disabled={drawn} onChange={(e) => setBatchMin(e.target.value)} /></label>}
            <label className="field">選位截止<input className="input" type="datetime-local" value={deadline} disabled={drawn} onChange={(e) => setDeadline(e.target.value)} />
              <small>過了就不能再選，之後才能幫盲盒票配位；留空表示不設截止。</small></label>
          </div>
          <div className="grid gap-3 rounded-[var(--radius-ctl)] bg-sunk/60 p-4 text-[.88rem]">
            <p className="font-bold">鏈上目前設定</p>
            <dl className="grid gap-1.5">
              <div className="flex justify-between gap-3"><dt className="text-muted">方式</dt><dd className="font-bold">{rules ? SEAT_MODE_LABEL[rules.mode] : '讀取中'}</dd></div>
              {rules?.mode === 1 && <div className="flex justify-between gap-3"><dt className="text-muted">分批</dt><dd>每批 {rules.batchSize} 人／{Math.round(rules.batchSeconds / 60)} 分鐘</dd></div>}
              <div className="flex justify-between gap-3"><dt className="text-muted">截止</dt><dd>{rules?.seatDeadline ? new Date(rules.seatDeadline * 1000).toLocaleString('zh-TW', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '未設定'}</dd></div>
            </dl>
            <button type="button" className="btn btn-sm" disabled={!owner || drawn || busy} onClick={saveMode}>{drawn ? '已抽籤，選位方式已鎖定' : '儲存選位方式'}</button>
          </div>
        </div>
      </fieldset>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[32rem] border-collapse text-[.92rem]">
          <thead><tr className="border-b border-rule text-left text-[.8rem] text-muted">
            <th className="py-2 font-medium">票區名稱</th><th className="py-2 font-medium">加價（MEC）</th><th className="py-2 font-medium">排數</th><th className="py-2 font-medium">每排座位</th><th className="py-2 font-medium">席數</th><th />
          </tr></thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i} className="border-b border-rule">
                <td className="py-2 pr-2"><input className="input py-1.5" value={r.name} disabled={drawn} onChange={(e) => set(i, 'name', e.target.value)} aria-label="票區名稱" /></td>
                <td className="py-2 pr-2"><input className="input py-1.5" inputMode="decimal" value={r.surcharge} disabled={drawn} onChange={(e) => set(i, 'surcharge', e.target.value)} aria-label="加價" /></td>
                <td className="py-2 pr-2"><input className="input w-20 py-1.5" inputMode="numeric" value={r.rows} disabled={drawn} onChange={(e) => set(i, 'rows', e.target.value)} aria-label="排數" /></td>
                <td className="py-2 pr-2"><input className="input w-20 py-1.5" inputMode="numeric" value={r.cols} disabled={drawn} onChange={(e) => set(i, 'cols', e.target.value)} aria-label="每排座位" /></td>
                <td className="wide py-2">{(Number(r.rows) || 0) * (Number(r.cols) || 0)}</td>
                <td className="py-2 text-right">{!drawn && rows.length > 1 && <button type="button" className="btn btn-quiet btn-sm" onClick={() => setRows(rows.filter((_, j) => j !== i))}>刪除</button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {!drawn && <button type="button" className="btn btn-ghost btn-sm" onClick={() => setRows([...rows, { name: `${String.fromCharCode(65 + rows.length)} 區`, surcharge: '0', rows: '3', cols: '10' }])} disabled={rows.length >= 16}>新增票區</button>}
        <span className="text-[.88rem] text-muted">共 {seats} 席{zones ? `・鏈上目前 ${zones.length} 區` : ''}</span>
        <span className="flex-1" />
        <button type="button" className="btn" disabled={!owner || drawn || busy} onClick={save}>{drawn ? '已公布結果，座位圖已鎖定' : '儲存座位圖'}</button>
        {rules?.mode === 2 && <button type="button" className="btn btn-ghost" disabled={!owner || !drawn || busy} onClick={assignAutoSeats}>依順位自動配位</button>}
        <button type="button" className="btn btn-ghost" disabled={!owner || !drawn || busy || (!!rules?.seatDeadline && !closed)} onClick={assignBlind}
          title={rules?.seatDeadline && !closed ? '選位截止後才能配位' : undefined}>盲盒隨機配位</button>
      </div>
      {msg && <p className={`result ${msg.tone === 'ok' ? 'result-ok' : msg.tone === 'bad' ? 'result-bad' : ''}`} aria-live="polite">{msg.text}</p>}
    </div>
  );
}
