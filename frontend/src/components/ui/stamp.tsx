'use client';
// Rubber stamp: the status marker. `slam` stamps it down when it first
// appears or when its text changes (a decision was just made).
import { motion, useReducedMotion } from 'motion/react';

type Tone = 'pink' | 'blue' | 'ok' | 'muted' | 'solid';
export function Stamp({ children, tone = 'muted', slam = false, size = 'md', tilt = 0, className = '' }:
  { children: React.ReactNode; tone?: Tone; slam?: boolean; size?: 'md' | 'lg'; tilt?: number; className?: string }) {
  const reduce = useReducedMotion();
  const cls = `stamp ${tone === 'muted' ? '' : `stamp-${tone}`} ${size === 'lg' ? 'stamp-lg stamp-ink' : ''} ${className}`;
  if (!slam || reduce) return <span className={cls} style={tilt ? { rotate: `${tilt}deg` } : undefined}>{children}</span>;
  return (
    <motion.span
      key={String(children)}
      className={cls}
      initial={{ scale: 1.9, opacity: 0, rotate: tilt - 8 }}
      animate={{ scale: 1, opacity: 1, rotate: tilt }}
      transition={{ type: 'spring', stiffness: 700, damping: 22, mass: 0.7 }}
    >
      {children}
    </motion.span>
  );
}
