'use client';
// Seat map for one event, read from its SeatMap contract and refreshed
// every few seconds so seats taken by other fans disappear.
import { useCallback, useEffect, useState } from 'react';
import { ethers } from 'ethers';
import { testnetProvider } from './live';

export const SEAT_ABI = [
  'function zoneCount() view returns (uint256)',
  'function zone(uint256) view returns (string name, uint256 surcharge, uint16 rows, uint16 cols)',
  'function occupancy(uint256) view returns (bool[])',
  'function seatOf(uint256) view returns (bool has, uint256 zi, uint256 row, uint256 col)',
  'function mode() view returns (uint8)',
  'function batchSize() view returns (uint16)',
  'function batchSeconds() view returns (uint32)',
  'function seatDeadline() view returns (uint64)',
  'function batchStart(uint256) view returns (uint256)',
  'function tokenZone(uint256) view returns (uint256)',
];

/** 0 = first come, 1 = batches by draw rank, 2 = auto seats by rank. */
export type SeatMode = 0 | 1 | 2;
export const SEAT_MODE_LABEL: Record<SeatMode, string> = { 0: '先搶先贏', 1: '分批選位', 2: '系統配位' };
export type SeatRules = { mode: SeatMode; batchSize: number; batchSeconds: number; seatDeadline: number };

export async function readSeatRules(address: string): Promise<SeatRules> {
  const c = seatMapContract(address);
  const [mode, batchSize, batchSeconds, seatDeadline] = await Promise.all([c.mode(), c.batchSize(), c.batchSeconds(), c.seatDeadline()]);
  return { mode: Number(mode) as SeatMode, batchSize: Number(batchSize), batchSeconds: Number(batchSeconds), seatDeadline: Number(seatDeadline) };
}

export type Zone = { index: number; name: string; surcharge: bigint; surchargeMec: string; rows: number; cols: number; taken: boolean[] };
export type Seat = { seatMap: string; zone: number; row: number; col: number };

export const rowLabel = (r: number) => (r < 26 ? String.fromCharCode(65 + r) : `R${r + 1}`);
export const seatLabel = (zones: Zone[] | null, s: { zone: number; row: number; col: number }) =>
  `${zones?.[s.zone]?.name ?? `第 ${s.zone + 1} 區`} ${rowLabel(s.row)} 排 ${s.col + 1} 號`;

export function seatMapContract(address: string, provider: ethers.Provider = testnetProvider()) {
  return new ethers.Contract(address, SEAT_ABI, provider);
}

export function useSeatMap(address: string | undefined, refreshMs = 8000) {
  const [zones, setZones] = useState<Zone[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    if (!address) return;
    try {
      const c = seatMapContract(address);
      const n = Number(await c.zoneCount());
      const out: Zone[] = [];
      for (let i = 0; i < n; i++) {
        const [z, taken] = await Promise.all([c.zone(i), c.occupancy(i)]);
        out.push({ index: i, name: z.name, surcharge: z.surcharge, surchargeMec: ethers.formatEther(z.surcharge), rows: Number(z.rows), cols: Number(z.cols), taken: [...taken] });
      }
      setZones(out);
      setError(null);
    } catch (e) { setError((e as Error).message); }
  }, [address]);
  useEffect(() => {
    if (!address) return;
    void load();
    const t = setInterval(() => { if (document.visibilityState === 'visible') void load(); }, refreshMs);
    return () => clearInterval(t);
  }, [address, load, refreshMs]);
  return { zones, error, reload: load };
}

export async function seatOfToken(address: string, tokenId: number) {
  const s = await seatMapContract(address).seatOf(tokenId);
  return s.has ? { zone: Number(s.zi), row: Number(s.row), col: Number(s.col) } : null;
}
