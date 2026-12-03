'use client';
// Split-flap characters, like a departure board: each cell flips only when
// its own character changes. Used for countdowns.
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';

export function Flap({ text, className = '' }: { text: string; className?: string }) {
  const reduce = useReducedMotion();
  return (
    <span className={`inline-flex gap-[3px] ${className}`} aria-hidden="true">
      {[...text].map((ch, i) => (
        <span key={i} className="relative inline-grid h-[1.45em] w-[1.05em] place-items-center overflow-hidden rounded-[4px] bg-ink text-paper [perspective:300px]">
          <AnimatePresence mode="popLayout" initial={false}>
            <motion.span
              key={ch}
              className="wide block"
              initial={reduce ? false : { rotateX: -90, opacity: 0.2 }}
              animate={{ rotateX: 0, opacity: 1 }}
              exit={reduce ? { opacity: 0 } : { rotateX: 90, opacity: 0.2 }}
              transition={{ duration: 0.28, ease: [0.3, 0, 0.2, 1] }}
              style={{ transformOrigin: '50% 50%', backfaceVisibility: 'hidden' }}
            >
              {ch}
            </motion.span>
          </AnimatePresence>
          <span className="pointer-events-none absolute inset-x-0 top-1/2 h-px bg-paper/25" />
        </span>
      ))}
    </span>
  );
}
