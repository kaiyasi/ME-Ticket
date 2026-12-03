'use client';
// Light/dark switch. The new theme spreads out from the button in a circle
// (View Transitions API); without support it just switches.
import { useEffect, useState } from 'react';
import { flushSync } from 'react-dom';
import { Moon, Sun } from '@/components/ui/icons';
import { Swap } from '@/components/ui/icon-swap';

type Theme = 'light' | 'dark';
export function ThemeToggle() {
  const [theme, setTheme] = useState<Theme | null>(null);
  useEffect(() => { setTheme((document.documentElement.dataset.theme as Theme) ?? 'light'); }, []);

  function apply(next: Theme) {
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem('me-ticket-theme', next); } catch { /* private mode */ }
    setTheme(next);
  }
  function toggle(e: React.MouseEvent<HTMLButtonElement>) {
    const next: Theme = theme === 'dark' ? 'light' : 'dark';
    const doc = document as Document & { startViewTransition?: (cb: () => void) => { ready: Promise<void>; finished: Promise<void> } };
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!doc.startViewTransition || reduce) return apply(next);
    const r = e.currentTarget.getBoundingClientRect();
    const root = document.documentElement;
    root.style.setProperty('--tx', `${r.left + r.width / 2}px`);
    root.style.setProperty('--ty', `${r.top + r.height / 2}px`);
    root.classList.add('theme-switching');
    const vt = doc.startViewTransition(() => flushSync(() => apply(next)));
    vt.finished.finally(() => root.classList.remove('theme-switching'));
  }
  const dark = theme === 'dark';
  return (
    <button type="button" onClick={toggle} aria-pressed={dark} aria-label={dark ? '切換為淺色' : '切換為深色'} title={dark ? '淺色' : '深色'}
      className="grid size-10 cursor-pointer place-items-center rounded-[var(--radius-ctl)] text-ink transition-colors duration-[var(--d-quick)] hover:bg-sunk">
      <Swap k={dark ? 'sun' : 'moon'}>{dark ? <Sun /> : <Moon />}</Swap>
    </button>
  );
}
