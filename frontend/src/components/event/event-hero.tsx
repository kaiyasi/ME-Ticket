'use client';
import Link from 'next/link';
import { ViewTransition } from 'react';
import type { EventItem } from '@/lib/types';
import { dateLabel, dateParts } from '@/lib/events';
import { Stamp } from '@/components/ui/stamp';
import { ArrowLeft } from '@/components/ui/icons';
import type { EventInfo, SaleState } from './use-event-info';

export function EventHero({ ev, info, sale, onBuy }: { ev: EventItem; info: EventInfo; sale: SaleState; onBuy: () => void }) {
  const d = dateParts(ev.date);
  const deadline = info.deadline ? new Date(info.deadline * 1000) : null;
  return (
    <div className="mx-auto w-[min(var(--container-page),100%-2.5rem)]">
      <Link href="/" transitionTypes={['nav-back']} className="btn btn-quiet btn-sm -ml-2 mt-4 mb-2 text-muted"><ArrowLeft size={16} />所有活動</Link>
      <section aria-labelledby="eventTitle"
        className="ticket notch-x grid grid-cols-1 max-md:notch-y max-md:[--cut:14rem] md:min-h-[26rem] md:grid-cols-[minmax(0,1fr)_25rem] md:[--cut:calc(100%-25rem)]">
        <ViewTransition name={`kv-${ev.slug}`} share="kv" default="none">
          <div role="img" aria-label={`${ev.title} 主視覺`} className="h-[14rem] rounded-t-[var(--radius-ticket)] bg-sunk bg-cover bg-center md:h-auto md:rounded-l-[var(--radius-ticket)] md:rounded-tr-none"
            style={{ backgroundImage: `url('${ev.image}')` }} />
        </ViewTransition>
        <div className="perf-t mx-4 flex flex-col items-start px-1 pt-5 pb-6 md:perf-l md:mx-0 md:border-t-0 md:px-7 md:pt-7">
          <Stamp tone={sale.tone} tilt={-3} slam={info.loaded}>{sale.text}</Stamp>
          <p className="wide mt-auto pt-5 text-[clamp(3.2rem,2rem+3.4vw,4.8rem)] leading-[.88] text-pink-text" aria-hidden="true">{d.md}</p>
          <h1 id="eventTitle" className="mt-3 text-[clamp(1.6rem,1.2rem+1.4vw,2.3rem)] leading-tight">{ev.title}</h1>
          <p className="mt-1 font-bold">{dateLabel(ev.date)}</p>
          <p className="text-muted">{ev.city} {ev.venue}</p>
          <dl className="tfield mt-5 grid w-full grid-cols-3 gap-3 border-t border-rule pt-4">
            <div><dt>票價</dt><dd><span className="wide text-[1.25rem]">{info.price}</span> <small className="text-muted">MEC</small></dd></div>
            <div><dt>盲盒票</dt><dd><span className="wide text-[1.25rem]">{info.blindPrice}</span> <small className="text-muted">MEC</small></dd></div>
            <div><dt>總票數</dt><dd><span className="wide text-[1.25rem]">{info.total}</span> <small className="text-muted">張</small></dd></div>
          </dl>
          {ev.open && (
            <div className="mt-5 flex w-full flex-wrap items-center justify-between gap-3">
              <p className="text-[.85rem] text-muted">登記截止<br /><span className="font-bold text-ink">{deadline ? deadline.toLocaleString('zh-TW', { hour12: false, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }) : '讀取中'}</span></p>
              <button type="button" className="btn btn-lg" onClick={onBuy}>立即購票</button>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
