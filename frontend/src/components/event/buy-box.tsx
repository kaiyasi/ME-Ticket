'use client';
import type { EventItem } from '@/lib/types';
import { Stamp } from '@/components/ui/stamp';
import { Roll } from '@/components/ui/roll';
import { Countdown } from './countdown';
import type { EventInfo, SaleState } from './use-event-info';

// The stub you keep: state, countdown, prices, and the way in.
export type Cta = { label: string; onClick: () => void; disabled: boolean } | null;

export function BuyBox({ ev, info, sale, now, onBuy, onTickets, cta }:
  { ev: EventItem; info: EventInfo; sale: SaleState; now: number | null; onBuy: () => void; onTickets: () => void; cta?: Cta }) {
  const left = info.deadline && now ? info.deadline - now : 0;
  return (
    <aside aria-labelledby="buyTitle" className="card sticky top-[calc(var(--head)+3.5rem)] grid gap-5 p-6">
      <div className="-mx-6 -mt-6 border-b border-rule px-6 pt-5 pb-4">
        <Stamp tone={sale.tone}>{sale.text}</Stamp>
        <h2 id="buyTitle" className="mt-2 text-[1.15rem] leading-snug">{ev.title}</h2>
      </div>
      {ev.open && !info.cancelled && (
        <div>
          <p className="mb-1.5 text-[.8rem] text-muted">{info.drawn ? '已公布結果' : left > 0 ? '距離登記截止' : '登記已截止'}</p>
          {info.clearance?.opened ? <p className="font-bold">盲盒清倉中，剩 {Math.max(0, info.clearance.count - info.clearance.sold)} 張</p>
            : info.drawn ? <p className="font-bold">中籤者請在 24 小時內領票</p>
            : left > 0 ? <Countdown seconds={left} />
            : <p className="font-bold">{info.loaded ? '等待主辦方抽籤' : '讀取中'}</p>}
        </div>
      )}
      {!ev.open && <p className="font-bold">活動已結束，感謝參與。</p>}
      <ul className="border-y border-rule">
        <li className="flex items-baseline justify-between border-b border-rule py-2.5"><span>一般票</span><strong className="wide">{info.price} MEC</strong></li>
        <li className="flex items-baseline justify-between py-2.5"><span>盲盒票（清倉）</span>{info.clearance?.opened
          ? <strong className="wide"><span className="bg-[linear-gradient(transparent_60%,var(--yellow)_60%)]">{info.clearance.price}</span> MEC</strong>
          : <span className="text-[.85rem] text-muted">一般票結束後視剩餘開放</span>}</li>
      </ul>
      {ev.open && (
        <dl className="tfield grid grid-cols-3 text-center">
          <div><dt>已登記</dt><dd><Roll value={info.registrants == null || info.demo ? '—' : `${info.registrants.toLocaleString()}`} /></dd></div>
          <div><dt>總票數</dt><dd>{info.total}</dd></div>
          <div><dt>已領票</dt><dd><Roll value={info.minted ?? '—'} /></dd></div>
        </dl>
      )}
      <div className="grid gap-2">
        {cta
          ? <button type="button" className="btn btn-lg btn-block" onClick={cta.onClick} disabled={cta.disabled || info.cancelled}>{cta.label}</button>
          : <button type="button" className="btn btn-lg btn-block" onClick={onBuy} disabled={!ev.open || info.cancelled}>{ev.open ? '立即購票' : '活動已結束'}</button>}
        {cta?.label !== '查看我的票券' && <button type="button" className="btn btn-ghost btn-block" onClick={onTickets}>我的票券</button>}
      </div>
    </aside>
  );
}
