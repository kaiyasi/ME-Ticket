'use client';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useRef, useState, Suspense } from 'react';
import { AnimatePresence, motion, useMotionValue, useReducedMotion, useSpring } from 'motion/react';
import type { EventItem } from '@/lib/types';
import { EVENTS, cardImage, catLabel, dateParts } from '@/lib/events';
import { statusOf, useListing } from '@/lib/listing';
import { Stamp } from '@/components/ui/stamp';
import { Tabs } from '@/components/ui/tabs';
import { KeyVisual, useMorph } from './morph';

type Filter = 'all' | 'concert' | 'campus';

function TicketCard({ e }: { e: EventItem }) {
  const live = useListing()[e.slug];
  const st = statusOf(e.open, live);
  const d = dateParts(e.date);
  const { claim } = useMorph();
  return (
    <Link href={`/events/${e.slug}/`} transitionTypes={['nav-forward']} onClick={() => claim({ slug: e.slug, from: 'grid' })}
      className="ticket notch-y group flex h-full flex-col text-ink no-underline [--cut:11rem]">
      <div className="relative">
        <KeyVisual slug={e.slug} from="grid" className="relative h-[11rem] overflow-hidden rounded-t-[var(--radius-ticket)] bg-sunk">
          <img src={cardImage(e.image)} alt="" loading="lazy" decoding="async"
            className="h-full w-full object-cover transition-[filter] duration-[var(--d-fast)] group-hover:saturate-[1.15]" />
        </KeyVisual>
        <span className="absolute top-3 right-3 rounded-[4px] bg-stock px-2 py-1 text-[.76rem] leading-none font-bold">{catLabel(e)}</span>
      </div>
      <div className="perf-t mx-4 flex flex-1 flex-col gap-1.5 px-1 pt-4 pb-5">
        <div className="flex items-center justify-between gap-2">
          <p className="wide text-[1.9rem] leading-none">{d.md}</p>
          <Stamp tone={st.tone} tilt={-3}>{st.text}</Stamp>
        </div>
        <p className="text-[.82rem] font-bold text-muted">{d.year} {d.wd} {d.time}</p>
        <h3 className="mt-1 text-[1.12rem] leading-snug"><span className="link-draw">{e.title}</span></h3>
        <p className="text-[.88rem] text-muted">{e.city} {e.venue}</p>
        <p className="mt-auto pt-2 text-[.88rem] text-muted"><span className="wide mr-1 text-[1.15rem] text-ink">{live?.price ?? e.price ?? '—'}</span>MEC 起</p>
      </div>
    </Link>
  );
}

// Past shows, set like the tour dates on a gig poster. On hover the show's
// key visual follows the pointer beside the list.
function TourDates({ list }: { list: EventItem[] }) {
  const reduce = useReducedMotion();
  const box = useRef<HTMLOListElement>(null);
  const [hover, setHover] = useState<EventItem | null>(null);
  const x = useMotionValue(0), y = useMotionValue(0);
  const sx = useSpring(x, { stiffness: 380, damping: 32 }), sy = useSpring(y, { stiffness: 380, damping: 32 });
  return (
    <ol ref={box} className="relative border-t-2 border-ink"
      onPointerMove={(ev) => { const r = box.current!.getBoundingClientRect(); x.set(ev.clientX - r.left); y.set(ev.clientY - r.top); }}
      onPointerLeave={() => setHover(null)}>
      {list.map((e) => {
        const d = dateParts(e.date);
        return (
          <li key={e.slug} onPointerEnter={(ev) => ev.pointerType === 'mouse' && setHover(e)}>
            <Link href={`/events/${e.slug}/`} transitionTypes={['nav-forward']}
              className="group grid grid-cols-[5.5rem_1fr] items-baseline gap-x-4 gap-y-0.5 border-b border-rule py-4 text-ink no-underline transition-colors duration-[var(--d-quick)] hover:bg-stock sm:grid-cols-[7rem_minmax(0,1.3fr)_minmax(0,1fr)_4rem] sm:px-2">
              <span className="wide text-[1.5rem] leading-none sm:text-[1.7rem]">{d.md}</span>
              <span className="min-w-0">
                <span className="link-draw block truncate text-[1.05rem] font-bold">{e.title}</span>
                <span className="block truncate text-[.86rem] text-muted">{e.artist}</span>
              </span>
              <span className="col-start-2 truncate text-[.9rem] text-muted sm:col-start-auto">{e.city} {e.venue}</span>
              <span className="hidden text-right text-[.86rem] text-muted sm:block">{d.year}</span>
            </Link>
          </li>
        );
      })}
      <AnimatePresence>
        {hover && !reduce && (
          <motion.div key="thumb" aria-hidden="true"
            className="pointer-events-none absolute top-0 left-0 z-10 hidden h-[8.5rem] w-[13rem] overflow-hidden rounded-[10px] bg-sunk lg:block"
            style={{ x: sx, y: sy, translateX: '40px', translateY: '-50%' }}
            initial={{ opacity: 0, scale: 0.85, rotate: -4 }} animate={{ opacity: 1, scale: 1, rotate: 2 }} exit={{ opacity: 0, scale: 0.85 }}
            transition={{ duration: 0.2 }}>
            <AnimatePresence initial={false}>
              <motion.div key={hover.slug} className="absolute inset-0 bg-cover bg-center grayscale-[.4]" style={{ backgroundImage: `url('${cardImage(hover.image)}')` }}
                initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }} />
            </AnimatePresence>
          </motion.div>
        )}
      </AnimatePresence>
    </ol>
  );
}

export function EventBrowser() {
  // useSearchParams suspends the prerender; the fallback renders the full list
  // so the event cards are in the static HTML instead of arriving with JS.
  return (
    <Suspense fallback={<Browser params={null} />}>
      <WithParams />
    </Suspense>
  );
}

function WithParams() {
  return <Browser params={useSearchParams()} />;
}

function Browser({ params }: { params: URLSearchParams | null }) {
  const router = useRouter();
  const c = params?.get('c');
  const filter: Filter = c === 'concert' || c === 'campus' ? c : 'all';
  const q = (params?.get('q') ?? '').trim().toLowerCase();
  const setFilter = (f: Filter) => {
    const next = new URLSearchParams(params?.toString() ?? '');
    if (f === 'all') next.delete('c'); else next.set('c', f);
    const s = next.toString();
    router.replace(`/${s ? `?${s}` : ''}`, { scroll: false });
  };
  const match = (e: EventItem) => (filter === 'all' || e.category === filter)
    && (!q || [e.title, e.artist, e.venue, e.city].some((x) => x.toLowerCase().includes(q)));
  const list = EVENTS.filter(match);
  const open = list.filter((e) => e.open).sort((a, b) => a.date.localeCompare(b.date));
  const past = list.filter((e) => !e.open).sort((a, b) => b.date.localeCompare(a.date));
  const count = (f: Filter) => EVENTS.filter((e) => f === 'all' || e.category === f).length;

  return (
    <div className="mx-auto mt-12 w-[min(var(--container-page),100%-2.5rem)]">
      <div className="flex flex-wrap items-end justify-between gap-3 border-b border-rule">
        <Tabs id="cat" label="分類" value={filter} onChange={setFilter} items={[
          { value: 'all', label: <>全部 <span className="text-muted">{count('all')}</span></> },
          { value: 'concert', label: <>演唱會 <span className="text-muted">{count('concert')}</span></> },
          { value: 'campus', label: <>校園 <span className="text-muted">{count('campus')}</span></> },
        ]} />
        {q && (
          <p className="pb-3 text-[.92rem] text-muted">
            搜尋「<span className="font-bold text-ink">{params?.get('q')}</span>」共 {list.length} 場
            <button type="button" className="link ml-3 cursor-pointer" onClick={() => router.replace(filter === 'all' ? '/' : `/?c=${filter}`, { scroll: false })}>清除搜尋</button>
          </p>
        )}
      </div>

      {open.length > 0 && (
        <section aria-labelledby="openTitle" className="mt-8">
          <h2 id="openTitle" className="mb-5 text-[1.6rem]">售票中</h2>
          <motion.ul layout className="grid grid-cols-[repeat(auto-fill,minmax(16.5rem,1fr))] gap-5">
            <AnimatePresence mode="popLayout" initial={false}>
              {open.map((e) => (
                <motion.li key={e.slug} layout initial={{ opacity: 0, y: 16, rotate: -1.5 }} animate={{ opacity: 1, y: 0, rotate: 0 }}
                  exit={{ opacity: 0, scale: 0.92, transition: { duration: 0.15 } }} transition={{ type: 'spring', stiffness: 380, damping: 32 }}>
                  <TicketCard e={e} />
                </motion.li>
              ))}
            </AnimatePresence>
          </motion.ul>
        </section>
      )}

      {past.length > 0 && (
        <section aria-labelledby="pastTitle" className="mt-14">
          <h2 id="pastTitle" className="mb-4 text-[1.6rem]">已結束的場次</h2>
          <TourDates list={past} />
        </section>
      )}

      {list.length === 0 && (
        <div className="mt-10 border-y-2 border-dashed border-rule py-10">
          <p className="font-bold">沒有符合「{params?.get('q')}」的活動。</p>
          <p className="mt-1 text-muted">換個關鍵字，或看看全部活動。</p>
          <button type="button" className="btn btn-ghost mt-4" onClick={() => router.replace('/', { scroll: false })}>看全部活動</button>
        </div>
      )}
    </div>
  );
}
