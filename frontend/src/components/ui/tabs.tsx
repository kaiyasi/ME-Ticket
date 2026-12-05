'use client';
// Underline tabs. The ink bar slides to the chosen tab.
import { motion } from 'motion/react';

export type TabItem<T extends string> = { value: T; label: React.ReactNode };
export function Tabs<T extends string>({ id, items, value, onChange, className = '', label }:
  { id: string; items: TabItem<T>[]; value: T; onChange: (v: T) => void; className?: string; label: string }) {
  return (
    <div role="tablist" aria-label={label} className={`flex gap-1 overflow-x-auto overflow-y-hidden [scrollbar-width:none] [&::-webkit-scrollbar]:hidden ${className}`}
      onKeyDown={(e) => {
        if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
        const i = items.findIndex((t) => t.value === value);
        const next = items[(i + (e.key === 'ArrowRight' ? 1 : items.length - 1)) % items.length];
        onChange(next.value);
        (e.currentTarget.querySelector(`[data-v="${next.value}"]`) as HTMLElement | null)?.focus();
      }}>
      {items.map((t) => {
        const on = t.value === value;
        return (
          <button key={t.value} type="button" role="tab" aria-selected={on} tabIndex={on ? 0 : -1} data-v={t.value}
            onClick={() => onChange(t.value)}
            className={`relative shrink-0 cursor-pointer px-3 pt-2.5 pb-3 text-[.97rem] font-bold transition-colors duration-[var(--d-quick)] ${on ? 'text-ink' : 'text-muted hover:text-ink'}`}>
            {t.label}
            {on && <motion.span layoutId={`tab-${id}`} className="absolute inset-x-2 bottom-0 h-[3px] rounded-full bg-ink" transition={{ type: 'spring', stiffness: 520, damping: 38 }} />}
          </button>
        );
      })}
    </div>
  );
}
