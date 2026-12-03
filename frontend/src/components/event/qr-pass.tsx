'use client';
// Simulated dynamic entry code: redraws every 15 s; the ring shows the time
// left before it changes. Labelled as a demo, not a real credential.
import { useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { CONFIG } from '@/config.js';

export function QrPass({ holder }: { holder: string | null }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [counter, setCounter] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setCounter((c) => c + 1), CONFIG.qrRefreshSeconds * 1000);
    return () => clearInterval(id);
  }, []);
  useEffect(() => {
    const ctx = canvas.current?.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, 180, 180); ctx.fillStyle = '#15182a';
    let seed = (counter + 1) * 2654435761;
    for (let y = 0; y < 9; y++) for (let x = 0; x < 9; x++) {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      if (seed % 2 === 0) ctx.fillRect(10 + x * 18, 10 + y * 18, 16, 16);
    }
    ctx.fillRect(10, 10, 48, 48); ctx.fillRect(122, 10, 48, 48); ctx.fillRect(10, 122, 48, 48);
    ctx.fillStyle = '#fff'; ctx.fillRect(20, 20, 28, 28); ctx.fillRect(132, 20, 28, 28); ctx.fillRect(20, 132, 28, 28);
  }, [counter]);
  const C = 2 * Math.PI * 104;
  return (
    <figure className="grid justify-items-center gap-2">
      <div className="relative grid size-[224px] place-items-center">
        <svg className="absolute inset-0 -rotate-90" viewBox="0 0 224 224" aria-hidden="true">
          <circle cx="112" cy="112" r="104" fill="none" stroke="var(--rule)" strokeWidth="4" />
          <motion.circle key={counter} cx="112" cy="112" r="104" fill="none" stroke="var(--pink)" strokeWidth="4" strokeLinecap="round"
            strokeDasharray={C} initial={{ strokeDashoffset: 0 }} animate={{ strokeDashoffset: C }} transition={{ duration: CONFIG.qrRefreshSeconds, ease: 'linear' }} />
        </svg>
        <motion.canvas key={counter} ref={canvas} width={180} height={180} className="rounded-[8px]"
          initial={{ opacity: 0.2, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 0.25 }}
          aria-label="動態入場碼（示範）" />
      </div>
      <figcaption className="text-center text-[.8rem] text-muted">示範用動態碼，每 {CONFIG.qrRefreshSeconds} 秒更新<br /><code>ME-{holder ?? 'guest'}-{counter}</code></figcaption>
    </figure>
  );
}
