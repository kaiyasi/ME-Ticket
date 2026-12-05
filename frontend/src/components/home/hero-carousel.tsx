'use client';
// Full-width key-visual carousel for featured events (tixCraft-style banner).
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import type { EventItem } from '@/lib/types';
import { dateLabel } from '@/lib/events';
import { statusOf, useListing } from '@/lib/listing';
import { Stamp } from '@/components/ui/stamp';
import { ArrowLeft, ArrowRight } from '@/components/ui/icons';

const PERIOD = 6000;

export function HeroCarousel({ events }: { events: EventItem[] }) {
  const n = events.length;
  const [i, setI] = useState(0);
  const [paused, setPaused] = useState(false);
  const reduce = useReducedMotion();
  const live = useListing();
  const go = useCallback((d: number) => setI((v) => (v + d + n) % n), [n]);
  useEffect(() => {
    if (paused || reduce || n < 2) return;
    const t = setTimeout(() => go(1), PERIOD);
    return () => clearTimeout(t);
  }, [i, paused, reduce, go, n]);
  const e = events[i];
  const st = statusOf(e.open, live[e.slug]);

  return (
    <section aria-roledescription="carousel" aria-label="精選活動" className="relative overflow-hidden bg-[#0b0d18]"
      onPointerEnter={() => setPaused(true)} onPointerLeave={() => setPaused(false)} onFocus={() => setPaused(true)} onBlur={() => setPaused(false)}>
      {/* Wide screens: the same picture, blurred, fills the sides so the banner has no flat bands. */}
      <AnimatePresence initial={false}>
        <motion.img key={`bg-${e.slug}`} src={e.image} alt="" aria-hidden="true"
          className="pointer-events-none absolute inset-0 h-full w-full scale-110 object-cover opacity-60 blur-2xl brightness-50"
          initial={{ opacity: 0 }} animate={{ opacity: 0.6 }} exit={{ opacity: 0 }} transition={{ duration: reduce ? 0 : 0.7 }} />
      </AnimatePresence>
      <div className="relative mx-auto aspect-[4/3] max-h-[34rem] w-full max-w-[100rem] overflow-hidden sm:aspect-[21/9] min-[100rem]:[mask-image:linear-gradient(to_right,transparent,#000_6rem,#000_calc(100%-6rem),transparent)]">
        <AnimatePresence initial={false}>
          <motion.img key={e.slug} src={e.image} alt="" className="absolute inset-0 h-full w-full object-cover"
            initial={{ opacity: 0, scale: 1.04 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }} transition={{ duration: reduce ? 0 : 0.7 }} />
        </AnimatePresence>
        <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/30 to-transparent sm:bg-gradient-to-r sm:from-black/80 sm:via-black/35" />
        <div className="absolute inset-x-0 bottom-0 mx-auto w-[min(var(--container-page),100%-2.5rem)] pb-8 text-white sm:pb-12">
          <Stamp tone={st.tone}>{st.text}</Stamp>
          <h2 className="mt-3 max-w-[40rem] font-display text-[clamp(1.8rem,1rem+3.4vw,3.6rem)] leading-[1.05] font-semibold">{e.title}</h2>
          <p className="mt-2 text-[.95rem] opacity-90 sm:text-[1.05rem]">{dateLabel(e.date)}・{e.city} {e.venue}</p>
          <div className="mt-5 flex items-center gap-3">
            <Link href={`/events/${e.slug}/`} transitionTypes={['nav-forward']} className="btn btn-lg">立即購票</Link>
            <Link href={`/events/${e.slug}/#info`} className="btn btn-lg border-white/40 bg-white/10 text-white backdrop-blur hover:bg-white/20">活動資訊</Link>
          </div>
        </div>
        {n > 1 && <>
          <button type="button" aria-label="上一個" onClick={() => go(-1)} className="absolute top-1/2 left-3 hidden h-11 w-11 -translate-y-1/2 cursor-pointer place-items-center rounded-full bg-black/35 text-white backdrop-blur hover:bg-black/55 md:grid"><ArrowLeft /></button>
          <button type="button" aria-label="下一個" onClick={() => go(1)} className="absolute top-1/2 right-3 hidden h-11 w-11 -translate-y-1/2 cursor-pointer place-items-center rounded-full bg-black/35 text-white backdrop-blur hover:bg-black/55 md:grid"><ArrowRight /></button>
        </>}
      </div>
      {n > 1 && (
        <div className="absolute right-0 bottom-4 left-0 mx-auto flex w-[min(var(--container-page),100%-2.5rem)] justify-end gap-2" role="tablist" aria-label="選擇精選活動">
          {events.map((x, k) => (
            <button key={x.slug} type="button" role="tab" aria-selected={k === i} aria-label={x.title} onClick={() => setI(k)}
              className={`h-1.5 cursor-pointer rounded-full transition-all duration-[var(--d-fast)] ${k === i ? 'w-8 bg-white' : 'w-4 bg-white/40 hover:bg-white/70'}`} />
          ))}
        </div>
      )}
    </section>
  );
}
