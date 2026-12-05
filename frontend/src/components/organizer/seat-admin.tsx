'use client';
// Organizer: define the seat map (zones) before the draw, and give blind-box
// tickets random seats after it. Direct transactions from the organizer key.
import { useEffect, useState } from 'react';
import { ethers } from 'ethers';
import { TICKET_ABI } from '@/abi.js';
import { useSeatMap } from '@/lib/seats';
import { errText } from '@/lib/live';

const ADMIN_ABI = [
  'function setSeatMap(string[] names, uint256[] surcharges, uint16[] rows, uint16[] cols)',
  'function assignBlindSeats(uint256[] tokenIds)',
  'function tokenSeat(uint256) view returns (uint256)',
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

  return (
    <div className="grid gap-4">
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
        <button type="button" className="btn btn-ghost" disabled={!owner || !drawn || busy} onClick={assignBlind}>盲盒隨機配位</button>
      </div>
      {msg && <p className={`result ${msg.tone === 'ok' ? 'result-ok' : msg.tone === 'bad' ? 'result-bad' : ''}`} aria-live="polite">{msg.text}</p>}
    </div>
  );
}
