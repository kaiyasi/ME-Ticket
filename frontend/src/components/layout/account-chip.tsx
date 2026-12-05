'use client';
import Link from 'next/link';
import { short, useAccount } from '@/lib/account';
import { useProfile } from '@/lib/profile';

// Two-tone avatar: the split angle comes from the address.
export function Avatar({ addr, size = 28, src }: { addr: string; size?: number; src?: string }) {
  // eslint-disable-next-line @next/next/no-img-element
  if (src) return <img src={src} alt="" aria-hidden="true" width={size} height={size} className="inline-block shrink-0 rounded-full object-cover" style={{ width: size, height: size }} />;
  let h = 0;
  for (const c of addr ?? '') h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return <span aria-hidden="true" className="inline-block shrink-0 rounded-full"
    style={{ width: size, height: size, background: `conic-gradient(from ${h % 360}deg, var(--pink) 0 50%, var(--blue) 50% 100%)` }} />;
}

export function AccountChip() {
  const acc = useAccount();
  const me = useProfile();
  if (!acc) return <Link href="/profile/" className="btn btn-sm">登入</Link>;
  return (
    <Link href="/profile/" className="inline-flex h-10 items-center gap-2 rounded-[var(--radius-ctl)] pr-3 pl-1.5 text-[.88rem] font-bold text-ink no-underline transition-colors duration-[var(--d-quick)] hover:bg-sunk">
      <Avatar addr={acc.address} src={me?.avatar || undefined} /> <span className="hidden max-w-[9rem] truncate sm:inline">{me?.name || short(acc.address)}</span>
    </Link>
  );
}
