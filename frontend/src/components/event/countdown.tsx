'use client';
import { Flap } from '@/components/ui/flap';

const pad = (n: number) => String(n).padStart(2, '0');
export function Countdown({ seconds }: { seconds: number }) {
  const d = Math.floor(seconds / 86400), h = Math.floor((seconds % 86400) / 3600), m = Math.floor((seconds % 3600) / 60), s = Math.floor(seconds % 60);
  const unit = 'mx-1 text-[.8rem] font-bold text-muted';
  return (
    <p className="flex flex-wrap items-center text-[1.35rem]" role="timer" aria-label={`剩 ${d} 天 ${h} 小時 ${m} 分`}>
      {d > 0 && <><Flap text={String(d)} /><span className={unit}>天</span></>}
      <Flap text={pad(h)} /><span className={unit}>時</span>
      <Flap text={pad(m)} /><span className={unit}>分</span>
      <Flap text={pad(s)} /><span className={unit}>秒</span>
    </p>
  );
}
