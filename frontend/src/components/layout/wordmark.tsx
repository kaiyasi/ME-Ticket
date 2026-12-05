import Link from 'next/link';
import { BRAND } from '@/brand';

// "ME" is a stub torn off "Ticket": the notch on its right edge is the tear.
export function Wordmark({ role }: { role?: string }) {
  return (
    <Link href={role ? '/organizer/' : '/'} aria-label={`${BRAND.name} ${role ? '主辦後台' : '首頁'}`}
      className="group inline-flex items-center gap-[7px] text-ink no-underline">
      <span className="wide grid h-8 place-items-center rounded-l-[6px] bg-pink pr-2.5 pl-1.5 text-[1.05rem] text-on-pink transition-transform duration-[var(--d-fast)] ease-[var(--ease-snap)] [mask:radial-gradient(circle_4px_at_100%_50%,#0000_98%,#000)] group-hover:-rotate-6">{BRAND.mark[0]}</span>
      <span className="wide text-[1.3rem] leading-none">{BRAND.mark[1]}</span>
      {role && <span className="ml-2.5 rounded-[4px] bg-band px-2 py-1 text-[.78rem] leading-none font-bold text-band-ink">{role}</span>}
    </Link>
  );
}
