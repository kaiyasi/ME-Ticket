'use client';
// The lottery while it runs: registrants' IDs spin past a window and slow
// down as the draw closes, then the result is stamped.
import { useMemo } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { CONFIG } from '@/config.js';
import { Roll } from '@/components/ui/roll';

const ROW = 44;
export function DrawReel({ left }: { left: number }) {
  const reduce = useReducedMotion();
  const ids = useMemo(() => Array.from({ length: 60 }, (_, i) => `fan-${String((i * 7919 + 211) % 900 + 100)}`), []);
  const total = CONFIG.drawSeconds;
  return (
    <div className="my-3 grid gap-3 sm:grid-cols-[1fr_auto] sm:items-center">
      <div className="relative h-[132px] overflow-hidden rounded-[10px] bg-ink text-paper" aria-hidden="true">
        <motion.ul initial={{ y: 0 }} animate={reduce ? {} : { y: -(ids.length - 3) * ROW }} transition={{ duration: total, ease: [0.1, 0.55, 0.25, 1] }}>
          {ids.map((id, i) => <li key={i} className="wide grid h-[44px] place-items-center text-[1.15rem] opacity-80">{id}</li>)}
        </motion.ul>
        <div className="pointer-events-none absolute inset-x-0 top-1/2 h-[44px] -translate-y-1/2 border-y-2 border-yellow" />
        <div className="pointer-events-none absolute inset-0 bg-[linear-gradient(var(--ink),transparent_35%,transparent_65%,var(--ink))]" />
      </div>
      <p className="text-[.95rem] text-muted" aria-live="polite">
        開獎中 <Roll className="wide text-[1.4rem] text-ink" value={left} /> 秒
        <span className="mt-2 block h-[3px] w-full min-w-[8rem] overflow-hidden rounded-full bg-rule">
          <motion.span className="block h-full origin-left bg-yellow" initial={{ scaleX: 0 }} animate={{ scaleX: 1 }} transition={{ duration: total, ease: 'linear' }} />
        </span>
      </p>
    </div>
  );
}
