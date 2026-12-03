'use client';
// Recompute a draw from the published seed and the draw block's hash, and
// compare it with the on-chain winners. The shuffle order plays back group
// by group so the result can be followed, then MATCH / MISMATCH is stamped.
import { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import { verifyDraw, DEMO_VERIFICATION } from '@/verify.js';
import { Stamp } from '@/components/ui/stamp';
import { shortHash } from './use-fan-flow';

type Out = ReturnType<typeof verifyDraw>;
type Prefill = { seed: string; blockHash: string; tickets: string; onchain: string; note: string } | null;

export function VerifyPanel({ prefill }: { prefill: Prefill }) {
  const [f, setF] = useState({ seed: 'ME Live 2026 seed', blockHash: '', tickets: '3', registrants: '', onchain: '' });
  const [out, setOut] = useState<Out | null>(null);
  const [note, setNote] = useState<{ text: string; bad?: boolean } | null>(null);
  const [run, setRun] = useState(0);
  useEffect(() => {
    if (!prefill) return;
    setF((x) => ({ ...x, seed: prefill.seed, blockHash: prefill.blockHash, tickets: prefill.tickets, onchain: prefill.onchain }));
    setNote({ text: prefill.note });
  }, [prefill]);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });

  function demo() {
    setF({ seed: DEMO_VERIFICATION.seedText, blockHash: DEMO_VERIFICATION.blockHash, tickets: String(DEMO_VERIFICATION.tickets), registrants: DEMO_VERIFICATION.registrantsText, onchain: DEMO_VERIFICATION.onchainText });
    setOut(null);
    setNote({ text: '已載入已驗證的示範（3 張票、4 組、10 人）。按「執行驗證」應該會對上。' });
  }
  function verify() {
    try {
      const o = verifyDraw({ seedInput: f.seed, blockHash: f.blockHash, tickets: f.tickets, registrantsText: f.registrants, onchainText: f.onchain });
      if (o.refused) { setOut(null); setNote({ text: `拒絕驗證：有影響抽籤的主辦方選項被開啟（${o.enabled.join('、')}）。本工具只驗證預設鎖定規則的抽籤。`, bad: true }); return; }
      setOut(o); setNote(null); setRun((r) => r + 1);
    } catch (err) {
      setOut(null); setNote({ text: `驗證失敗：${(err as Error).message}`, bad: true });
    }
  }
  const winners = new Set(out?.result.winners ?? []);
  const groups = out ? out.result.order.map((g) => out.groups[g].groupId) : [];
  const steps = groups.length;

  return (
    <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <div>
        <p className="mb-5 max-w-[40rem] text-muted">輸入公開種子與開獎區塊的 blockhash，重算抽籤結果。任何人都能做，不需要信任平台。</p>
        <div className="grid gap-4 sm:grid-cols-[1fr_6rem]">
          <label className="field">公開種子<input className="input" value={f.seed} onChange={set('seed')} /></label>
          <label className="field">總票數<input className="input" type="number" min={1} value={f.tickets} onChange={set('tickets')} /></label>
          <label className="field sm:col-span-2">開獎區塊的 blockhash<input className="input font-mono text-[.88rem]" placeholder="0x…（64 個十六進位字元）" value={f.blockHash} onChange={set('blockHash')} /></label>
          <label className="field sm:col-span-2">登記名單<small>每行一組，成員用逗號分開；行的順序就是登記順序。</small>
            <textarea className="input" rows={4} placeholder={'A: MEID-ANA, MEID-BEN, MEID-CID\nB: MEID-DAN, MEID-EVA'} value={f.registrants} onChange={set('registrants')} /></label>
          <label className="field sm:col-span-2">鏈上中獎名單（選填）<small>每行一位，可貼 ME ID 或 0x 雜湊。</small>
            <textarea className="input" rows={3} value={f.onchain} onChange={set('onchain')} /></label>
        </div>
        <p className="mt-3 text-[.85rem] text-muted">只驗證預設規則的抽籤（單次、單池、無保底、無承諾）。主辦方開啟影響抽籤的選項時，工具會拒絕驗證。</p>
        <div className="mt-4 flex flex-wrap gap-2">
          <button type="button" className="btn" onClick={verify}>執行驗證</button>
          <button type="button" className="btn btn-ghost" onClick={demo}>載入已驗證的示範</button>
        </div>
        {note && <p className={`result mt-3 ${note.bad ? 'result-bad' : ''}`} aria-live="polite">{note.text}</p>}
        <p className="mt-4 text-[.85rem] text-muted">也可以開獨立版：<a className="link" href="/verification/index.html" target="_blank" rel="noopener">抽籤驗證工具</a></p>
      </div>

      <div aria-live="polite">
        {!out && <div className="grid h-full min-h-[14rem] place-items-center rounded-[12px] border-2 border-dashed border-rule p-6 text-center text-muted">驗證結果會出現在這裡。<br />還沒有資料的話，先載入示範。</div>}
        {out && (
          <div key={run} className="ticket p-6">
            <div className="flex items-start justify-between gap-4">
              <dl className="tfield grid gap-2 text-[.9rem]">
                <div><dt>公開種子雜湊</dt><dd><code>{shortHash(out.seed)}</code></dd></div>
                <div><dt>drawRandomness</dt><dd><code>{shortHash(out.drawRandomness)}</code></dd></div>
              </dl>
              {out.comparison && (
                <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: steps * 0.12 + 0.2 }}>
                  <Stamp tone={out.comparison.ok ? 'ok' : 'pink'} size="lg" tilt={-6} slam>{out.comparison.ok ? 'MATCH 對上了' : 'MISMATCH 對不上'}</Stamp>
                </motion.div>
              )}
            </div>
            <h4 className="mt-5 mb-2 text-[.95rem]">洗牌順序</h4>
            <ol className="flex flex-wrap gap-2">
              {groups.map((g, i) => (
                <motion.li key={`${g}-${i}`} className="wide rounded-[6px] bg-sunk px-2.5 py-1.5 text-[.9rem]"
                  initial={{ opacity: 0, y: -10, rotate: -6 }} animate={{ opacity: 1, y: 0, rotate: 0 }} transition={{ delay: i * 0.12, type: 'spring', stiffness: 500, damping: 26 }}>
                  {i + 1}. {g}
                </motion.li>
              ))}
            </ol>
            <h4 className="mt-5 mb-2 text-[.95rem]">中獎 {out.result.winners.length} 人</h4>
            <ul className="flex flex-wrap gap-1.5">
              {out.result.winners.map((w, i) => (
                <motion.li key={w} className="rounded-[4px] bg-yellow px-2 py-1 text-[.82rem] font-bold text-on-yellow"
                  initial={{ opacity: 0, scale: 0.6 }} animate={{ opacity: 1, scale: 1 }} transition={{ delay: steps * 0.12 + i * 0.05 }}>{w}</motion.li>
              ))}
            </ul>
            <p className="mt-4 text-[.88rem] text-muted">候補 {out.result.waitlist.length} 人：{out.result.waitlist.slice(0, 10).filter((w) => !winners.has(w)).join('、')}{out.result.waitlist.length > 10 ? `……等 ${out.result.waitlist.length} 人` : ''}</p>
            <p className="text-[.88rem] text-muted">盲盒中獎：{out.result.blindBoxWinners.join('、') || '無'}</p>
            {out.comparison
              ? <p className="mt-2 text-[.88rem]">鏈上名單 {out.comparison.expectedCount} 人，重算 {out.comparison.computedCount} 人。</p>
              : <p className="mt-2 text-[.88rem] text-muted">沒有貼上鏈上中獎名單，所以只顯示重算結果。</p>}
          </div>
        )}
      </div>
    </div>
  );
}
