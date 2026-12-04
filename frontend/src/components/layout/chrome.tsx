'use client';
// Site chrome, except on the standalone showcase page used for screenshots.
import { usePathname } from 'next/navigation';
import { SiteHeader } from './site-header';
import { SiteFooter } from './site-footer';

export function Chrome({ children }: { children: React.ReactNode }) {
  const bare = usePathname().startsWith('/showcase');
  return (
    <>
      {!bare && <SiteHeader />}
      {children}
      {!bare && <SiteFooter />}
    </>
  );
}
