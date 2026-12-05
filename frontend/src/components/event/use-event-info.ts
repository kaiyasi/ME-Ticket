'use client';
// Event facts for the page: deadline, counts and prices. Reads the event
// contract (testnet on a real host, the local Hardhat node on localhost) and
// falls back to the demo config when no chain is reachable.
import { useEffect, useState } from 'react';
import { ethers } from 'ethers';
import { CONFIG } from '@/config.js';
import { TICKET_ABI } from '@/abi.js';
import type { EventItem } from '@/lib/types';
import { isLiveHost, localProvider, testnetProvider } from '@/lib/live';
import { readClearance, type Clearance } from '@/lib/blind';

export type EventInfo = {
  loaded: boolean; demo: boolean; contract: string | null; explorer: string | null;
  deadline: number; drawn: boolean; cancelled: boolean;
  total: number; general: number; blind: number; price: string; blindPrice: string;
  clearance: Clearance | null;
  registrants: number | null; minted: number | null;
  scopeId: string; scopeLabel: string; organizer: string;
  /** Unix seconds, 0 when not set yet. */
  drawnAt: number; claimDeadline: number;
};

export function initialInfo(ev: EventItem): EventInfo {
  const price = ev.open ? CONFIG.ticketPriceMec : ev.price ?? CONFIG.ticketPriceMec;
  return {
    loaded: !ev.open, demo: true, contract: null, explorer: null, deadline: 0, drawn: false, cancelled: false,
    total: CONFIG.totalTickets, general: CONFIG.totalTickets, blind: 0, price, blindPrice: '', clearance: null,
    registrants: null, minted: null, scopeId: '', scopeLabel: '', organizer: '', drawnAt: 0, claimDeadline: 0,
  };
}

export function useEventInfo(ev: EventItem) {
  const [info, setInfo] = useState<EventInfo>(() => initialInfo(ev));
  useEffect(() => {
    if (!ev.open) return;
    let gone = false;
    const live = isLiveHost();
    const addr = live ? ev.address! : CONFIG.localContractAddress;
    (async () => {
      try {
        const provider = live ? testnetProvider() : localProvider();
        const t = new ethers.Contract(addr, TICKET_ABI, provider);
        const [dl, drawn, total, blind, price, regs, minted, cancelled, scopeId, scopeLabel, organizer] = await Promise.all([
          t.registrationDeadline(), t.drawn(), t.totalTickets(), t.blindBoxClaimed(),
          t.ticketPrice(), t.registrantCount(), t.mintedCount(), t.cancelled(),
          t.scopeId(), t.scopeLabel(), t.organizer(),
        ]);
        const [drawnAt, claimDeadline] = await Promise.all([t.drawnAt().catch(() => 0n), t.claimDeadline().catch(() => 0n)]);
        const clearance = live && ev.blindSale ? await readClearance(ev.blindSale).catch(() => null) : null;
        if (gone) return;
        setInfo({
          loaded: true, demo: false, contract: addr, explorer: live ? `${CONFIG.testnet.explorerUrl}/zh-TW/address/${addr}` : null,
          deadline: Number(dl), drawn, cancelled, total: Number(total), general: Number(total), blind: Number(blind),
          price: ethers.formatEther(price), blindPrice: clearance?.opened ? clearance.price : '', clearance, registrants: Number(regs), minted: Number(minted),
          scopeId, scopeLabel, organizer, drawnAt: Number(drawnAt), claimDeadline: Number(claimDeadline),
        });
      } catch {
        if (gone) return;
        setInfo((i) => ({ ...i, loaded: true, demo: true, contract: addr, deadline: Date.now() / 1000 + CONFIG.registrationWindowHours * 3600, registrants: CONFIG.demoRegistrants, minted: 0 }));
      }
    })();
    return () => { gone = true; };
  }, [ev]);
  return info;
}

export type SaleState = { text: string; tone: 'pink' | 'blue' | 'muted' };
export function saleState(ev: EventItem, info: EventInfo, now: number): SaleState {
  if (!ev.open) return { text: '已結束', tone: 'muted' };
  if (info.cancelled) return { text: '已取消', tone: 'muted' };
  if (!info.loaded) return { text: '售票中', tone: 'pink' };
  if (info.clearance?.opened && info.clearance.sold < info.clearance.count && info.clearance.deadline > now) return { text: '盲盒清倉中', tone: 'pink' };
  if (info.drawn) return { text: '領票中', tone: 'blue' };
  if (info.deadline > now) return { text: '登記中', tone: 'pink' };
  return { text: '等待抽籤', tone: 'muted' };
}

/** Ticks once a second; null until mounted so prerendered HTML stays stable. */
export function useNow(active = true) {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    if (!active) return;
    setNow(Date.now() / 1000);
    const id = setInterval(() => setNow(Date.now() / 1000), 1000);
    return () => clearInterval(id);
  }, [active]);
  return now;
}
