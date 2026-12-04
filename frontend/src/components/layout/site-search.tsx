'use client';
import { useRouter, usePathname, useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { Search } from '@/components/ui/icons';

// The box itself is plain; the search-params wrapper can suspend on the
// static build, so the fallback renders the same box and it is in the HTML.
function SearchBox({ value, onChange, onSubmit }: { value: string; onChange: (v: string) => void; onSubmit: (e: React.FormEvent) => void }) {
  return (
    <form role="search" className="relative w-full" onSubmit={onSubmit}>
      <label htmlFor="siteQ" className="sr-only">搜尋活動</label>
      <Search size={16} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted" />
      <input id="siteQ" type="search" value={value} onChange={(e) => onChange(e.target.value)} placeholder="搜尋活動、演出者、地點" autoComplete="off"
        className="input h-10 rounded-[var(--radius-ctl)] border-rule bg-stock pl-9 text-[.95rem]" />
    </form>
  );
}

function SiteSearchLive() {
  const params = useSearchParams();
  const router = useRouter();
  const path = usePathname();
  const [q, setQ] = useState(params.get('q') ?? '');
  const go = (v: string) => {
    const next = new URLSearchParams(params.toString());
    if (v) next.set('q', v); else next.delete('q');
    const s = next.toString();
    router.replace(`/${s ? `?${s}` : ''}`, { scroll: false });
  };
  return (
    <SearchBox value={q}
      onChange={(v) => { setQ(v); if (path === '/') go(v); }}
      onSubmit={(e) => { e.preventDefault(); if (path !== '/') router.push(`/?q=${encodeURIComponent(q)}`); else go(q); }} />
  );
}

export function SiteSearch() {
  // On the home page typing filters as you go; elsewhere Enter goes home.
  return (
    <Suspense fallback={<SearchBox value="" onChange={() => {}} onSubmit={(e) => e.preventDefault()} />}>
      <SiteSearchLive />
    </Suspense>
  );
}
