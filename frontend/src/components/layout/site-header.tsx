'use client';
import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { Suspense } from 'react';
import { Wordmark } from './wordmark';
import { ThemeToggle } from './theme-toggle';
import { AccountChip } from './account-chip';
import { SiteSearch } from './site-search';

function NavLinks({ c }: { c?: string | null }) {
  const path = usePathname();
  const items = [{ href: '/?c=concert', label: '演唱會', on: path === '/' && c === 'concert' }, { href: '/?c=campus', label: '校園', on: path === '/' && c === 'campus' }];
  return (
    <nav aria-label="主選單" className="hidden items-center gap-1 md:flex">
      {items.map((i) => (
        <Link key={i.href} href={i.href} aria-current={i.on ? 'page' : undefined} scroll={false}
          className={`relative rounded-[var(--radius-ctl)] px-3 py-2 text-[.95rem] font-bold no-underline transition-colors duration-[var(--d-quick)] hover:bg-sunk ${i.on ? 'text-ink after:absolute after:inset-x-3 after:bottom-0.5 after:h-[3px] after:rounded-full after:bg-pink' : 'text-ink'}`}>
          {i.label}
        </Link>
      ))}
    </nav>
  );
}

function Nav() {
  return <NavLinks c={useSearchParams().get('c')} />;
}

export function SiteHeader() {
  const path = usePathname();
  const organizer = path.startsWith('/organizer');
  return (
    <header className="site-header sticky top-0 z-20 bg-paper" style={{ viewTransitionName: 'site-header' }}>
      <div className="mx-auto flex min-h-[var(--head)] w-[min(var(--container-page),100%-2.5rem)] flex-wrap items-center gap-x-5 gap-y-2 py-2 md:flex-nowrap">
        <Wordmark role={organizer ? '主辦方' : undefined} />
        {!organizer && <Suspense fallback={<NavLinks />}><Nav /></Suspense>}
        {!organizer && <div className="order-last w-full md:order-none md:ml-auto md:max-w-[22rem]"><SiteSearch /></div>}
        <div className="ml-auto flex items-center gap-1 md:ml-0">
          {organizer
            ? <Link href="/" className="btn-quiet btn btn-sm">回到購票頁</Link>
            : <Link href="/profile/#tickets" className="btn btn-quiet btn-sm hidden sm:inline-flex" aria-current={path.startsWith('/profile') ? 'page' : undefined}>我的票券</Link>}
          <ThemeToggle />
          {!organizer && <AccountChip />}
        </div>
      </div>
    </header>
  );
}
