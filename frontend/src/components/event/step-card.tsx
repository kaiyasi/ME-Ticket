'use client';
// One step of the purchase flow. Only the current step is open; a finished
// step folds into its one-line summary with a check that draws itself.
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { CONFIG } from '@/config.js';

export function StepCard({ n, title, status, summary, lockNote, children, id }:
  { n: number; title: string; status: 'done' | 'current' | 'locked'; summary?: string; lockNote?: string; children: React.ReactNode; id?: string }) {
  const reduce = useReducedMotion();
  const open = status === 'current';
  return (
    <motion.article id={id} layout={!reduce} transition={{ duration: 0.3, ease: [0.2, 0.8, 0.2, 1] }}
      className={`rounded-[var(--radius-card)] border px-5 py-4 sm:px-6 ${status === 'current' ? 'border-pink bg-stock shadow-[var(--shadow)]' : status === 'done' ? 'border-rule bg-stock' : 'border-dashed border-rule'}`}>
      <motion.header layout="position" className="flex items-center gap-3">
        <span className={`grid size-8 shrink-0 place-items-center rounded-full text-[.9rem] ${status === 'current' ? 'bg-pink text-on-pink' : status === 'done' ? 'bg-blue text-on-blue' : 'border-2 border-rule text-muted'}`}>
          {status === 'done'
            ? <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <motion.path d="M5 12.5l4.5 4.5L19 7.5" initial={reduce ? false : { pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 0.35, delay: 0.1 }} />
              </svg>
            : <span className="wide">{n}</span>}
        </span>
        <h3 className={`text-[1.15rem] ${status === 'locked' ? 'text-muted' : ''}`}>{title}</h3>
        <span className="sr-only">{status === 'done' ? '已完成' : status === 'current' ? '進行中' : '未開始'}</span>
      </motion.header>
      {status === 'done' && summary && <motion.p layout="position" className="mt-1.5 pl-11 text-[.93rem] text-blue-text">{summary}</motion.p>}
      {status === 'locked' && lockNote && <p className="mt-1.5 pl-11 text-[.9rem] text-muted">{lockNote}</p>}
      <AnimatePresence initial={false}>
        {open && (
          <motion.div key="body" initial={reduce ? false : { height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.32, ease: [0.2, 0.8, 0.2, 1] }} className="overflow-hidden">
            <div className="pt-4 sm:pl-11">{children}</div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.article>
  );
}

const txUrl = (tx: string) => `${CONFIG.testnet.explorerUrl}/zh-TW/tx/${tx}`;

export function Result({ msg }: { msg: { text: string; tone?: 'ok' | 'bad'; tx?: string } | null }) {
  return (
    <div aria-live="polite" className="min-h-0">
      <AnimatePresence mode="wait" initial={false}>
        {msg && (
          <motion.p key={msg.text} className={`result mt-3 ${msg.tone === 'ok' ? 'result-ok' : msg.tone === 'bad' ? 'result-bad' : ''}`}
            initial={{ opacity: 0, y: 6, x: 0 }} animate={msg.tone === 'bad' ? { opacity: 1, y: 0, x: [0, -6, 6, -4, 4, 0] } : { opacity: 1, y: 0 }}
            exit={{ opacity: 0 }} transition={{ duration: 0.3 }}>
            {msg.text}
            {msg.tx && <> <a className="link ml-1 text-[.85rem] whitespace-nowrap" href={txUrl(msg.tx)} target="_blank" rel="noopener">查看交易紀錄 ↗</a></>}
          </motion.p>
        )}
      </AnimatePresence>
    </div>
  );
}
