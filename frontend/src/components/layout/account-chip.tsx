'use client';
import Link from 'next/link';
import { short, useAccount } from '@/lib/account';

// Two-tone avatar: the split angle comes from the address.
export function Avatar({ addr, size = 28 }: { addr: string; size?: number }) {
  let h = 0;
  for (const c of addr ?? '') h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return <span aria-hidden="true" className="inline-block shrink-0 rounded-full"
    style={{ width: size, height: size, background: `conic-gradient(from ${h % 360}deg, var(--pink) 0 50%, var(--blue) 50% 100%)` }} />;
}

export function AccountChip() {
  const acc = useAccount();
  if (!acc) return <Link href="/profile/" className="btn btn-sm">登入</Link>;
  return (
    <Link href="/profile/" className="inline-flex h-10 items-center gap-2 rounded-[var(--radius-ctl)] pr-3 pl-1.5 text-[.88rem] font-bold text-ink no-underline transition-colors duration-[var(--d-quick)] hover:bg-sunk">
      <Avatar addr={acc.address} /> <span className="hidden sm:inline">{short(acc.address)}</span>
    </Link>
  );
}
