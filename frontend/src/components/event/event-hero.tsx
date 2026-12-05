'use client';
import Link from 'next/link';
import { ViewTransition } from 'react';
import type { EventItem } from '@/lib/types';
import { dateLabel } from '@/lib/events';
import { Stamp } from '@/components/ui/stamp';
import { ArrowLeft } from '@/components/ui/icons';
import type { EventInfo, SaleState } from './use-event-info';
import { EventActions } from './event-actions';
import type { Cta } from './buy-box';

export function EventHero({ ev, info, sale, onBuy, cta }: { ev: EventItem; info: EventInfo; sale: SaleState; onBuy: () => void; cta?: Cta }) {
  const deadline = info.deadline ? new Date(info.deadline * 1000) : null;
  return (
    <section aria-labelledby="eventTitle" className="relative overflow-hidden bg-[#0b0d18] text-white">
      <div aria-hidden="true" className="absolute inset-0 scale-110 bg-cover bg-center opacity-45 blur-2xl" style={{ backgroundImage: `url('${ev.image}')` }} />
      <div className="relative mx-auto grid w-[min(var(--container-page),100%-2.5rem)] gap-6 py-6 md:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)] md:items-center md:gap-10 md:py-10">
        <div>
          <Link href="/" transitionTypes={['nav-back']} className="mb-3 inline-flex items-center gap-1.5 text-[.88rem] text-white/75 no-underline hover:text-white"><ArrowLeft size={16} />所有活動</Link>
          <ViewTransition name={`kv-${ev.slug}`} share="kv" default="none">
            <div role="img" aria-label={`${ev.title} 主視覺`} className="aspect-[16/9] w-full rounded-[var(--radius-card)] bg-cover bg-center shadow-[0_20px_60px_rgb(0_0_0/.5)]"
              style={{ backgroundImage: `url('${ev.image}')` }} />
          </ViewTransition>
        </div>
        <div className="flex flex-col items-start">
          <Stamp tone={sale.tone} slam={info.loaded}>{sale.text}</Stamp>
          <p className="mt-4 text-[.9rem] text-white/70">{ev.artist}</p>
          <h1 id="eventTitle" className="mt-1 font-display text-[clamp(2rem,1.4rem+2.4vw,3.2rem)] leading-[1.05] font-semibold">{ev.title}</h1>
          <dl className="mt-5 grid w-full gap-2.5 text-[.95rem]">
            <div className="flex gap-3"><dt className="w-16 shrink-0 text-white/60">時間</dt><dd className="font-bold">{dateLabel(ev.date)}</dd></div>
            <div className="flex gap-3"><dt className="w-16 shrink-0 text-white/60">地點</dt><dd className="font-bold">{ev.city} {ev.venue}</dd></div>
            <div className="flex gap-3"><dt className="w-16 shrink-0 text-white/60">票價</dt><dd className="font-bold">{info.clearance?.opened ? `${info.clearance.price}–${info.price}` : info.price} MEC</dd></div>
            {ev.open && <div className="flex gap-3"><dt className="w-16 shrink-0 text-white/60">登記截止</dt><dd className="font-bold">{deadline ? deadline.toLocaleString('zh-TW', { hour12: false, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }) : '讀取中'}</dd></div>}
          </dl>
          {ev.open && <button type="button" className="btn btn-lg mt-6 w-full sm:w-auto sm:min-w-[12rem]" onClick={cta ? cta.onClick : onBuy} disabled={cta?.disabled}>{cta ? cta.label : '立即購票'}</button>}
          <EventActions ev={ev} />
        </div>
      </div>
    </section>
  );
}
