'use client';
// Draw results for fans: plain status read from the chain, the fan's own
// result, how fairness works, and the manual recompute tool tucked away.
import { useEffect, useState } from 'react';
import { ethers } from 'ethers';
import { TICKET_ABI } from '@/abi.js';
import { isLiveHost, localProvider, testnetProvider } from '@/lib/live';
import type { EventInfo } from './use-event-info';
import { VerifyPanel } from './verify-panel';
import type { FlowState } from './use-fan-flow';

type Chain = { seed: string; randomness: string; winners: number } | null;

export function DrawResult({ info, s, onBuy, onLogin }: { info: EventInfo; s: FlowState; onBuy: () => void; onLogin: () => void }) {
  const [c, setC] = useState<Chain>(null);
  useEffect(() => {
    if (!info.contract || info.demo) return;
    const t = new ethers.Contract(info.contract, TICKET_ABI, isLiveHost() ? testnetProvider() : localProvider());
    Promise.all([t.publishedSeed(), t.drawRandomness(), info.drawn ? t.getWinners() : Promise.resolve([])])
      .then(([seed, r, w]) => setC({ seed, randomness: r, winners: (w as unknown[]).length })).catch(() => setC(null));
  }, [info.contract, info.demo, info.drawn]);

  const mine = !s.meId
    ? { tone: 'muted', title: '登入看你的結果', body: '登入 ME ID 後，這裡會直接告訴你有沒有抽中。', action: <button type="button" className="btn btn-sm mt-3" onClick={onLogin}>以 ME ID 登入</button> }
    : !s.registered ? { tone: 'muted', title: '你沒有登記這場', body: info.drawn ? '這場已經抽籤。' : '登記截止前都可以登記。', action: info.drawn ? null : <button type="button" className="btn btn-sm mt-3" onClick={onBuy}>前往登記</button> }
    : !info.drawn ? { tone: 'muted', title: '已登記，等待抽籤', body: '結果公布後結果會馬上顯示在這裡。', action: null }
    : s.winner ? { tone: 'ok', title: '🎉 恭喜抽中！', body: s.claimed ? '你已完成付款，票券在「我的票券」。' : '請到「我的票券」在 24 小時內完成付款。', action: null }
    : { tone: 'bad', title: '這次沒有抽中', body: s.waitlistPosition ? `你在候補第 ${s.waitlistPosition} 位，有人退票或逾期就會依序遞補，我們會在這裡通知你。` : '謝謝參加，下一場見。', action: null };
  const toneCls = mine.tone === 'ok' ? 'border-ok' : mine.tone === 'bad' ? 'border-rule' : 'border-rule';

  return (
    <div className="grid gap-8 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
      <div className="grid content-start gap-6">
        <section className={`card border-l-4 ${toneCls} p-6`}>
          <p className="text-[.8rem] font-bold text-muted">我的抽籤結果</p>
          <h3 className="mt-1 text-[1.4rem]">{mine.title}</h3>
          <p className="mt-1 text-muted">{mine.body}</p>
          {mine.action}
        </section>
        <section className="card p-6">
          <h3 className="text-[1.1rem]">抽籤概況</h3>
          <dl className="mt-4 grid grid-cols-3 gap-4 text-center">
            <div><dt className="text-[.8rem] text-muted">狀態</dt><dd className="mt-1 text-[1.15rem] font-bold">{info.cancelled ? '已取消' : info.drawn ? '已公布結果' : '尚未公布結果'}</dd></div>
            <div><dt className="text-[.8rem] text-muted">登記人數</dt><dd className="wide mt-1 text-[1.15rem]">{info.demo ? '—' : info.registrants ?? '—'}</dd></div>
            <div><dt className="text-[.8rem] text-muted">中籤人數</dt><dd className="wide mt-1 text-[1.15rem]">{info.drawn && c ? c.winners : '—'}</dd></div>
          </dl>
          {info.explorer && <a className="link mt-4 inline-block text-[.85rem]" href={info.explorer} target="_blank" rel="noopener">在區塊鏈瀏覽器查看這場活動 ↗</a>}
        </section>
      </div>
      <aside className="grid content-start gap-4">
        <section className="card p-6">
          <h3 className="text-[1.1rem]">抽籤怎麼保證公平</h3>
          <ol className="mt-3 grid gap-3 text-[.92rem]">
            <li><strong>1. 事先公開種子</strong><br /><span className="text-muted">活動建立時就把抽籤種子寫進合約，之後不能改。</span></li>
            <li><strong>2. 抽籤區塊決定亂數</strong><br /><span className="text-muted">抽籤當下用種子加上區塊雜湊算出亂數，主辦方無法預知或挑選。</span></li>
            <li><strong>3. 任何人都能重算</strong><br /><span className="text-muted">用同樣的資料重算，結果必須和鏈上名單一致。</span></li>
          </ol>
        </section>
        <details className="card p-5 text-[.88rem]">
          <summary className="cursor-pointer font-bold">技術資料</summary>
          <dl className="mt-3 grid gap-2 break-all">
            <div><dt className="text-muted">公開種子</dt><dd><code>{c?.seed ?? '—'}</code></dd></div>
            <div><dt className="text-muted">抽籤亂數</dt><dd><code>{c && info.drawn ? c.randomness : '尚未公布結果'}</code></dd></div>
          </dl>
        </details>
      </aside>
      <details className="lg:col-span-2 rounded-[var(--radius-card)] border border-rule p-5">
        <summary className="cursor-pointer font-bold">驗證器</summary>
        <div className="mt-5"><VerifyPanel prefill={s.verifyPrefill} /></div>
      </details>
    </div>
  );
}
