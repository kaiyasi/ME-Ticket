'use client';
// Signed-in account and local order history. Only public data is stored
// (address, DID); keys never leave the tab's memory.
import { useSyncExternalStore } from 'react';

export type Account = { address: string; evm: string; did?: string; kyc?: string };
export type HistoryEntry = { at: number; event: string; action: string; tx: string };

const KEY = 'me-ticket-account';
const HIST = 'me-ticket-history';
const listeners = new Set<() => void>();
let cached: { raw: string | null; value: Account | null } = { raw: null, value: null };

function read(): Account | null {
  let raw: string | null = null;
  try { raw = localStorage.getItem(KEY); } catch { /* private mode */ }
  if (raw !== cached.raw) {
    let value: Account | null = null;
    try { value = raw ? (JSON.parse(raw) as Account) : null; } catch { value = null; }
    cached = { raw, value };
  }
  return cached.value;
}
function emit() { listeners.forEach((l) => l()); }

export function getAccount() { return read(); }
export function setAccount(acc: Account) {
  try { localStorage.setItem(KEY, JSON.stringify(acc)); } catch { /* private mode */ }
  emit();
}
export function clearAccount() {
  try { localStorage.removeItem(KEY); } catch { /* private mode */ }
  emit();
}
export function useAccount() {
  return useSyncExternalStore(
    (cb) => { listeners.add(cb); window.addEventListener('storage', cb); return () => { listeners.delete(cb); window.removeEventListener('storage', cb); }; },
    read,
    () => null,
  );
}

export function addHistory(entry: Omit<HistoryEntry, 'at'>) {
  try {
    const list = JSON.parse(localStorage.getItem(HIST) ?? '[]') as HistoryEntry[];
    list.unshift({ at: Date.now(), ...entry });
    localStorage.setItem(HIST, JSON.stringify(list.slice(0, 100)));
  } catch { /* private mode */ }
}
export function getHistory(): HistoryEntry[] {
  try { return JSON.parse(localStorage.getItem(HIST) ?? '[]') as HistoryEntry[]; } catch { return []; }
}

export const short = (a?: string | null) => (a ? `${a.slice(0, 8)}…${a.slice(-4)}` : '');
