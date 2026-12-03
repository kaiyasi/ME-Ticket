'use client';
import type { EventItem } from '@/lib/types';
import { Stamp } from '@/components/ui/stamp';
import { Roll } from '@/components/ui/roll';
import { Countdown } from './countdown';
import type { EventInfo, SaleState } from './use-event-info';

// The stub you keep: state, countdown, prices, and the way in.
export function BuyBox({ ev, info, sale, now, onBuy, onTickets }:
  { ev: EventItem; info: EventInfo; sale: SaleState; now: number | null; onBuy: () => void; onTickets: () => void }) {
  const left = info.deadline && now ? info.deadline - now : 0;
  return (
    <aside aria-labelledby="buyTitle" className="ticket notch-y sticky top-[calc(var(--head)+1.25rem)] grid gap-5 p-6 [--cut:6.6rem]">
      <div className="-mx-6 -mt-6 min-h-[6.6rem] border-b-2 border-dashed border-rule px-6 pt-5 pb-4">
        <Stamp tone={sale.tone} tilt={-3}>{sale.text}</Stamp>
        <h2 id="buyTitle" className="mt-2 text-[1.35rem] leading-snug">{ev.title}</h2>
      </div>
      {ev.open && !info.cancelled && (
        <div>
          <p className="mb-1.5 text-[.8rem] text-muted">{info.drawn ? '已開獎' : left > 0 ? '距離登記截止' : '登記已截止'}</p>
          {info.drawn ? <p className="font-bold">中獎者請在 24 小時內領票</p>
            : left > 0 ? <Countdown seconds={left} />
            : <p className="font-bold">{info.loaded ? '等待主辦方開獎' : '讀取中'}</p>}
        </div>
      )}
      {!ev.open && <p className="font-bold">活動已結束，感謝參與。</p>}
      <ul className="border-y border-rule">
        <li className="flex items-baseline justify-between border-b border-rule py-2.5"><span>一般票</span><strong className="wide">{info.price} MEC</strong></li>
        <li className="flex items-baseline justify-between py-2.5"><span>盲盒票</span><strong className="wide"><span className="bg-[linear-gradient(transparent_60%,var(--yellow)_60%)]">{info.blindPrice}</span> MEC</strong></li>
      </ul>
      {ev.open && (
        <dl className="tfield grid grid-cols-3 text-center">
          <div><dt>已登記</dt><dd><Roll value={info.registrants == null ? '—' : `${info.registrants.toLocaleString()}`} />{info.demo && info.registrants != null && <small className="block text-[.7rem] font-normal text-muted">示範</small>}</dd></div>
          <div><dt>總票數</dt><dd>{info.total}</dd></div>
          <div><dt>已領票</dt><dd><Roll value={info.minted ?? '—'} /></dd></div>
        </dl>
      )}
      <div className="grid gap-2">
        <button type="button" className="btn btn-lg btn-block" onClick={onBuy} disabled={!ev.open || info.cancelled}>{ev.open ? '立即購票' : '活動已結束'}</button>
        <button type="button" className="btn btn-ghost btn-block" onClick={onTickets}>我的票券</button>
      </div>
    </aside>
  );
}
