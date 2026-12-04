'use client';
// A stack of featured tickets. The front one is the hero; it can be swiped
// or flicked away, and the next ticket rises from the stack. Auto-advances,
// pausing while the pointer or focus is on it.
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { motion, useReducedMotion, type PanInfo } from 'motion/react';
import type { EventItem } from '@/lib/types';
import { cardImage, dateParts } from '@/lib/events';
import { statusOf, useListing } from '@/lib/listing';
import { Stamp } from '@/components/ui/stamp';
import { ArrowLeft, ArrowRight } from '@/components/ui/icons';
import { KeyVisual, useMorph } from './morph';

const PERIOD = 7000;

export function FeaturedDeck({ events }: { events: EventItem[] }) {
  const n = events.length;
  const [front, setFront] = useState(0);
  const [dir, setDir] = useState<1 | -1>(1);
  const [leavingSlug, setLeaving] = useState<string | null>(null);
  const [paused, setPaused] = useState(false);
  const reduce = useReducedMotion();
  const live = useListing();
  const { claim } = useMorph();
  const go = useCallback((d: 1 | -1) => {
    setDir(d);
    // Forward: the front ticket leaves. Back: the ticket at the back comes round to the front.
    setLeaving(events[d === 1 ? front : (front - 1 + n) % n].slug);
    setFront((front + d + n) % n);
  }, [front, n, events]);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => {
    if (paused || reduce) return;
    timer.current = setTimeout(() => go(1), PERIOD);
    return () => clearTimeout(timer.current);
  }, [front, paused, reduce, go]);

  const onDragEnd = (_: unknown, info: PanInfo) => {
    if (info.offset.x < -90 || info.velocity.x < -500) go(1);
    else if (info.offset.x > 90 || info.velocity.x > 500) go(-1);
  };

  return (
    <section aria-roledescription="carousel" aria-label="精選活動" className="mx-auto mt-6 w-[min(var(--container-page),100%-2.5rem)]"
      onPointerEnter={() => setPaused(true)} onPointerLeave={() => setPaused(false)} onFocus={() => setPaused(true)} onBlur={() => setPaused(false)}>
      <div className="relative grid pb-7">
        {events.map((e, i) => {
          const pos = (i - front + n) % n; // 0 = front
          const d = dateParts(e.date);
          const st = statusOf(e.open, live[e.slug]);
          const isFront = pos === 0;
          // The ticket that just left the front swings out to the side before tucking in at the back.
          const leaving = leavingSlug === e.slug && !reduce;
          return (
            <motion.div
              key={e.slug}
              className="col-start-1 row-start-1"
              style={{ zIndex: n - pos, transformOrigin: '50% 100%' }}
              initial={false}
              animate={{
                y: pos * 14,
                scale: 1 - pos * 0.035,
                opacity: pos > 2 ? 0 : 1,
                x: leaving ? (dir === 1 ? ['0%', '-62%', '0%'] : ['0%', '62%', '0%']) : '0%',
                rotate: leaving ? (dir === 1 ? [0, -5, 0] : [0, 5, 0]) : 0,
                filter: `brightness(${1 - pos * 0.06})`,
              }}
              transition={leaving ? { duration: 0.75, times: [0, 0.45, 1], ease: [0.3, 0, 0.2, 1] } : { type: 'spring', stiffness: 260, damping: 30 }}
              onAnimationComplete={() => { if (leaving) setLeaving(null); }}
              drag={isFront && !reduce ? 'x' : false}
              dragConstraints={{ left: 0, right: 0 }}
              dragElastic={0.6}
              onDragEnd={onDragEnd}
              aria-hidden={!isFront}
              inert={!isFront}
            >
              <Link href={`/events/${e.slug}/`} transitionTypes={['nav-forward']} draggable={false}
                onClick={() => claim({ slug: e.slug, from: 'deck' })}
                className="ticket notch-x group grid min-h-[22rem] grid-cols-1 text-ink no-underline md:min-h-[27rem] md:grid-cols-[minmax(0,1fr)_22rem] md:[--cut:calc(100%-22rem)] max-md:notch-y max-md:[--cut:13rem]">
                <KeyVisual slug={e.slug} from="deck" className="h-[13rem] rounded-t-[var(--radius-ticket)] bg-sunk bg-cover bg-center md:h-auto md:rounded-l-[var(--radius-ticket)] md:rounded-tr-none"
                  style={{ backgroundImage: `url('${cardImage(e.image)}')` }} />
                <div className="perf-t mx-4 flex flex-col items-start gap-1 px-1 pt-5 pb-6 md:perf-l md:mx-0 md:border-t-0 md:px-7 md:pt-7">
                  <Stamp tone={st.tone} tilt={-3}>{st.text}</Stamp>
                  <p className="wide mt-auto pt-6 text-[clamp(3.4rem,2rem+4vw,5.4rem)] leading-[.88] text-pink-text">{d.md}</p>
                  <p className="mb-2 font-bold">{d.year} {d.wd} {d.time}</p>
                  <h2 className="link-draw text-[clamp(1.35rem,1.1rem+1vw,1.9rem)] leading-tight">{e.title}</h2>
                  <p className="mb-4 text-muted">{e.city} {e.venue}</p>
                  <span className="btn btn-lg">立即購票</span>
                </div>
              </Link>
            </motion.div>
          );
        })}
      </div>
      <div className="mt-2 flex items-center gap-3">
        <button type="button" className="btn btn-quiet btn-sm" onClick={() => go(-1)} aria-label="上一張"><ArrowLeft /></button>
        <p className="wide text-[.95rem]" aria-live="polite">
          <span className="sr-only">第 </span>{front + 1}<span className="text-muted"> / {n}</span>
        </p>
        <button type="button" className="btn btn-quiet btn-sm" onClick={() => go(1)} aria-label="下一張"><ArrowRight /></button>
        <div className="ml-2 h-[3px] flex-1 overflow-hidden rounded-full bg-rule" aria-hidden="true">
          <motion.div key={`${front}-${paused}`} className="h-full origin-left bg-ink"
            initial={{ scaleX: 0 }} animate={{ scaleX: paused || reduce ? 0 : 1 }} transition={{ duration: PERIOD / 1000, ease: 'linear' }} />
        </div>
      </div>
    </section>
  );
}
