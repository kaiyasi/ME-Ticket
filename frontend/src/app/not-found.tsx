import Link from 'next/link';
import { Stamp } from '@/components/ui/stamp';

export default function NotFound() {
  return (
    <div className="mx-auto mt-16 grid w-[min(36rem,100%-2.5rem)] justify-items-start gap-4">
      <Stamp tone="pink" size="lg" tilt={-6}>無效票券</Stamp>
      <h1 className="text-[2rem]">找不到這一頁</h1>
      <p className="text-muted">網址可能打錯了，或這場活動已經下架。</p>
      <Link href="/" className="btn">回到所有活動</Link>
    </div>
  );
}
