'use client';
// Live price and draw state for the open events, read once per visit from
// the testnet. Listings render without it and update when it arrives.
import { useSyncExternalStore } from 'react';
import { ethers } from 'ethers';
import { TICKET_ABI } from '@/abi.js';
import { EVENTS } from './events';
import { testnetProvider } from './live';

export type Live = { price: string; drawn: boolean; cancelled: boolean };
let data: Record<string, Live> = {};
let started = false;
const subs = new Set<() => void>();

function start() {
  if (started) return;
  started = true;
  const provider = testnetProvider();
  Promise.all(EVENTS.filter((e) => e.open).map(async (e) => {
    try {
      const t = new ethers.Contract(e.address!, TICKET_ABI, provider);
      const [p, bp, drawn, cancelled] = await Promise.all([t.ticketPrice(), t.blindBoxPrice(), t.drawn(), t.cancelled()]);
      data = { ...data, [e.slug]: { price: ethers.formatEther(bp < p ? bp : p), drawn, cancelled } };
      subs.forEach((s) => s());
    } catch { /* keep listing without live data */ }
  }));
}
const empty: Record<string, Live> = {};
export function useListing() {
  return useSyncExternalStore((cb) => { subs.add(cb); start(); return () => subs.delete(cb); }, () => data, () => empty);
}

export type Status = { text: string; tone: 'pink' | 'blue' | 'muted' };
export function statusOf(open: boolean, live?: Live): Status {
  if (!open) return { text: '已結束', tone: 'muted' };
  if (!live) return { text: '售票中', tone: 'pink' };
  if (live.cancelled) return { text: '已取消', tone: 'muted' };
  if (live.drawn) return { text: '已開獎', tone: 'blue' };
  return { text: '抽籤登記中', tone: 'pink' };
}
