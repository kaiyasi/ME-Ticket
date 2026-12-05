'use client';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import type { EventItem } from '@/lib/types';
import { EVENTS, cardImage, catLabel, dateLabel } from '@/lib/events';
import { statusOf, useListing } from '@/lib/listing';
import { Stamp } from '@/components/ui/stamp';
import { KeyVisual, useMorph } from './morph';

type Filter = 'all' | 'concert' | 'campus';

function TicketCard({ e }: { e: EventItem }) {
  const live = useListing()[e.slug];
  const st = statusOf(e.open, live);
  const { claim } = useMorph();
  return (
    <Link href={`/events/${e.slug}/`} transitionTypes={['nav-forward']} onClick={() => claim({ slug: e.slug, from: 'grid' })}
      className="card card-hover group flex h-full flex-col overflow-hidden text-ink no-underline">
      <div className="relative">
        <KeyVisual slug={e.slug} from="grid" className="relative aspect-[16/9] overflow-hidden bg-sunk">
          <img src={cardImage(e.image)} alt="" loading="lazy" decoding="async"
            className="h-full w-full object-cover transition-transform duration-[var(--d-slow)] ease-[var(--ease-out)] group-hover:scale-[1.04]" />
        </KeyVisual>
        <span className="absolute top-3 left-3"><Stamp tone={st.tone}>{st.text}</Stamp></span>
      </div>
      <div className="flex flex-1 flex-col gap-1 p-4">
        <p className="text-[.82rem] font-bold text-pink-text">{dateLabel(e.date)}</p>
        <h3 className="line-clamp-2 text-[1.05rem] leading-snug">{e.title}</h3>
        <p className="text-[.85rem] text-muted">{catLabel(e)}・{e.city} {e.venue}</p>
        <div className="mt-auto flex items-end justify-between gap-2 border-t border-rule pt-3">
          <p className="text-[.8rem] text-muted"><span className="wide mr-1 text-[1.1rem] text-ink">{live?.price ?? e.price ?? '—'}</span>MEC 起</p>
          <span className="text-[.85rem] font-bold text-pink-text">購票 →</span>
        </div>
      </div>
    </Link>
  );
}

function PastCard({ e }: { e: EventItem }) {
  return (
    <Link href={`/events/${e.slug}/`} transitionTypes={['nav-forward']}
      className="card card-hover group flex gap-3 overflow-hidden p-2.5 text-ink no-underline">
      <img src={cardImage(e.image)} alt="" loading="lazy" decoding="async" className="aspect-square w-20 shrink-0 rounded-[10px] object-cover grayscale-[.35]" />
      <div className="min-w-0 py-0.5">
        <p className="text-[.78rem] text-muted">{dateLabel(e.date)}</p>
        <p className="truncate font-bold">{e.title}</p>
        <p className="truncate text-[.82rem] text-muted">{e.city} {e.venue}</p>
      </div>
    </Link>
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
  const match = (e: EventItem) => (filter === 'all' || e.category === filter)
    && (!q || [e.title, e.artist, e.venue, e.city].some((x) => x.toLowerCase().includes(q)));
  const list = EVENTS.filter(match);
  const open = list.filter((e) => e.open).sort((a, b) => a.date.localeCompare(b.date));
  const past = list.filter((e) => !e.open).sort((a, b) => b.date.localeCompare(a.date));

  return (
    <div className="mx-auto mt-10 w-[min(var(--container-page),100%-2.5rem)]">
      {q && (
        <p className="mb-6 text-[.92rem] text-muted">
          搜尋「<span className="font-bold text-ink">{params?.get('q')}</span>」共 {list.length} 場
          <button type="button" className="link ml-3 cursor-pointer" onClick={() => router.replace(filter === 'all' ? '/' : `/?c=${filter}`, { scroll: false })}>清除搜尋</button>
        </p>
      )}

      {open.length > 0 && (
        <section aria-labelledby="openTitle">
          <div className="mb-5 flex items-end justify-between"><h2 id="openTitle" className="text-[1.5rem]">熱門售票</h2><p className="text-[.88rem] text-muted">{open.length} 場活動</p></div>
          <motion.ul layout className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
            <AnimatePresence mode="popLayout" initial={false}>
              {open.map((e) => (
                <motion.li key={e.slug} layout initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }}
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
          <h2 id="pastTitle" className="mb-4 text-[1.5rem]">已結束活動</h2>
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{past.map((e) => <li key={e.slug}><PastCard e={e} /></li>)}</ul>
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
