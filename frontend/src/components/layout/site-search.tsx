'use client';
import { useRouter, usePathname, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { Search } from '@/components/ui/icons';

// On the home page typing filters as you go; elsewhere Enter goes home.
export function SiteSearch() {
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
    <form role="search" className="relative w-full" onSubmit={(e) => { e.preventDefault(); if (path !== '/') router.push(`/?q=${encodeURIComponent(q)}`); else go(q); }}>
      <label htmlFor="siteQ" className="sr-only">搜尋活動</label>
      <Search size={16} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted" />
      <input id="siteQ" type="search" value={q} placeholder="搜尋活動、演出者、地點" autoComplete="off"
        onChange={(e) => { setQ(e.target.value); if (path === '/') go(e.target.value); }}
        className="input h-10 rounded-[var(--radius-ctl)] border-rule bg-stock pl-9 text-[.95rem]" />
    </form>
  );
}
