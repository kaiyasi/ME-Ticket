'use client';
// Reward-scope helpers: organizer (default), series, one event, or global.
// Scope ids are derived exactly like MeTicketRegistry does on-chain.
import { useEffect, useState } from 'react';
import { ethers } from 'ethers';
import { CONFIG } from '@/config.js';
import { testnetProvider } from './live';

export const GLOBAL_SCOPE = ethers.ZeroHash;
export const organizerScopeId = (organizer: string) =>
  ethers.keccak256(ethers.solidityPacked(['string', 'address'], ['me-ticket:organizer:', organizer]));
export const eventScopeId = (event: string) =>
  ethers.keccak256(ethers.solidityPacked(['string', 'address'], ['me-ticket:event:', event]));
export const seriesScopeId = (name: string) =>
  ethers.keccak256(ethers.solidityPacked(['string', 'bytes32'], ['me-ticket:series:', ethers.keccak256(ethers.toUtf8Bytes(name))]));

export type ScopeKind = 'organizer' | 'series' | 'event' | 'global' | 'unknown';
export function scopeKind(scopeId: string, organizer: string, event: string): ScopeKind {
  if (!scopeId) return 'unknown';
  if (scopeId === GLOBAL_SCOPE) return 'global';
  if (organizer && scopeId === organizerScopeId(organizer)) return 'organizer';
  if (event && scopeId === eventScopeId(event)) return 'event';
  return 'series';
}
export const scopeKindLabel = (k: ScopeKind) => ({
  organizer: '主辦方全部活動', series: '系列活動', event: '本場專屬', global: '全站共用', unknown: '—',
})[k];

const REGISTRY_ABI = [
  'function weightOf(bytes32 scope, bytes32 meId) view returns (int256)',
  'function attendanceOf(bytes32 scope, bytes32 meId) view returns (uint256)',
];

export type ScopeStats = { weight: number; attendance: number; loaded: boolean };
export function useScopeStats(scopeId: string, meIdHash: string | null): ScopeStats {
  const [stats, setStats] = useState<ScopeStats>({ weight: 10000, attendance: 0, loaded: false });
  useEffect(() => {
    if (!scopeId || !meIdHash) { setStats({ weight: 10000, attendance: 0, loaded: false }); return; }
    let gone = false;
    (async () => {
      try {
        const c = new ethers.Contract(CONFIG.testnet.registryAddress, REGISTRY_ABI, testnetProvider());
        const [w, a] = await Promise.all([c.weightOf(scopeId, meIdHash), c.attendanceOf(scopeId, meIdHash)]);
        if (!gone) setStats({ weight: Number(w), attendance: Number(a), loaded: true });
      } catch { if (!gone) setStats({ weight: 10000, attendance: 0, loaded: false }); }
    })();
    return () => { gone = true; };
  }, [scopeId, meIdHash]);
  return stats;
}
