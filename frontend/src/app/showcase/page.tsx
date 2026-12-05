import type { Metadata } from 'next';
import { EVENTS, dateLabel } from '@/lib/events';
import { NftTicket } from '@/components/ticket/nft-ticket';
import { ThemeToggle } from '@/components/layout/theme-toggle';

export const metadata: Metadata = { title: '票券樣式' };

export default function Showcase() {
  const ev = EVENTS.find((e) => e.slug === 'me-live-2026')!;
  const date = dateLabel(ev.date);
  const venue = `${ev.city} ${ev.venue}`;
  return (
    <div className="mx-auto w-[min(72rem,100%-2.5rem)] py-14">
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="text-[.8rem] font-bold tracking-[.12em] text-muted">ME TICKET</p>
          <h1 className="wide mt-2 text-[clamp(1.6rem,1.2rem+2vw,2.4rem)] leading-none">票券樣式</h1>
          <p className="mt-3 text-muted">同一張票的兩個狀態：一般票，以及入場後升級的收藏版。</p>
        </div>
        <ThemeToggle />
      </div>

      <div className="mt-10 grid justify-center gap-10 sm:grid-cols-2">
        <figure className="mx-auto w-full max-w-[22rem]">
          <figcaption className="mb-3 flex items-baseline justify-between gap-3">
            <span className="text-[1rem] font-bold">一般票</span>
            <span className="text-[.8rem] text-muted">領票後・未入場</span>
          </figcaption>
          <NftTicket state="pass" title={ev.title} image={ev.image} date={date} venue={venue}
            holder="DID 2612035956159" tokenId={1} total={100} kind="一般票" bundle="只有票" />
        </figure>

        <figure className="mx-auto w-full max-w-[22rem]">
          <figcaption className="mb-3 flex items-baseline justify-between gap-3">
            <span className="text-[1rem] font-bold">收藏版</span>
            <span className="text-[.8rem] text-muted">入場後・金色票面</span>
          </figcaption>
          <NftTicket state="collectible" title={ev.title} image={ev.image} date={date} venue={venue}
            holder="DID 2612035956159" tokenId={1} total={100} kind="一般票" checkedInAt={date.slice(0, 10)} />
        </figure>
      </div>

      <p className="mt-10 text-center text-[.82rem] text-muted">樣式示意；實際票券內容以鏈上資料為準。</p>
    </div>
  );
}
