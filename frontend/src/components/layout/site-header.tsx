'use client';
import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { Suspense } from 'react';
import { Wordmark } from './wordmark';
import { ThemeToggle } from './theme-toggle';
import { AccountChip } from './account-chip';
import { SiteSearch } from './site-search';

const CATS = [
  { c: null, label: '全部活動' },
  { c: 'concert', label: '演唱會' },
  { c: 'campus', label: '校園活動' },
] as const;

function CatBar({ c }: { c?: string | null }) {
  const path = usePathname();
  return (
    <nav aria-label="活動分類" className="-mb-px flex gap-1 overflow-x-auto">
      {CATS.map((i) => {
        const on = path === '/' && (c ?? null) === i.c;
        return (
          <Link key={i.label} href={i.c ? `/?c=${i.c}` : '/'} scroll={false} aria-current={on ? 'page' : undefined}
            className={`shrink-0 border-b-2 px-3 py-2.5 text-[.92rem] font-bold no-underline transition-colors duration-[var(--d-quick)] ${on ? 'border-pink text-ink' : 'border-transparent text-muted hover:text-ink'}`}>
            {i.label}
          </Link>
        );
      })}
      <Link href="/verification/index.html" className="ml-auto hidden shrink-0 border-b-2 border-transparent px-3 py-2.5 text-[.88rem] text-muted no-underline hover:text-ink sm:block">抽籤公平性驗證</Link>
    </nav>
  );
}

function Cats() {
  return <CatBar c={useSearchParams().get('c')} />;
}

export function SiteHeader() {
  const path = usePathname();
  const organizer = path.startsWith('/organizer');
  return (
    <header className="site-header sticky top-0 z-20 bg-stock" style={{ viewTransitionName: 'site-header' }}>
      <div className="mx-auto flex min-h-[var(--head)] w-[min(var(--container-page),100%-2.5rem)] flex-wrap items-center gap-x-6 gap-y-2 py-2 md:flex-nowrap">
        <Wordmark role={organizer ? '主辦方後台' : undefined} />
        {!organizer && <div className="order-last w-full md:order-none md:max-w-[28rem] md:flex-1"><SiteSearch /></div>}
        <div className="ml-auto flex items-center gap-1">
          {organizer
            ? <Link href="/" className="btn btn-quiet btn-sm">回到售票首頁</Link>
            : <>
                <Link href="/organizer/" className="btn btn-quiet btn-sm hidden lg:inline-flex">主辦方專區</Link>
                <Link href="/profile/#tickets" className="btn btn-quiet btn-sm hidden sm:inline-flex" aria-current={path.startsWith('/profile') ? 'page' : undefined}>我的票券</Link>
              </>}
          <ThemeToggle />
          {!organizer && <AccountChip />}
        </div>
      </div>
      {!organizer && (
        <div className="border-t border-rule">
          <div className="mx-auto w-[min(var(--container-page),100%-2.5rem)]">
            <Suspense fallback={<CatBar />}><Cats /></Suspense>
          </div>
        </div>
      )}
    </header>
  );
}
