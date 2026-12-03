'use client';
// Swaps one icon/label for another with a small turn, e.g. copy -> copied.
import { AnimatePresence, motion } from 'motion/react';

export function Swap({ k, children }: { k: string; children: React.ReactNode }) {
  return (
    <span className="relative inline-grid">
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.span key={k} className="inline-flex items-center gap-1.5"
          initial={{ opacity: 0, scale: 0.6, rotate: -30 }} animate={{ opacity: 1, scale: 1, rotate: 0 }}
          exit={{ opacity: 0, scale: 0.6, rotate: 30 }} transition={{ duration: 0.22, ease: [0.2, 0.8, 0.2, 1] }}>
          {children}
        </motion.span>
      </AnimatePresence>
    </span>
  );
}
