'use client';
// Live mode: served from a real host (not localhost), pages talk to the ME
// Hub testnet through the backend relayer instead of simulating.
import { useSyncExternalStore } from 'react';
import { ethers } from 'ethers';
import { CONFIG } from '@/config.js';

export function isLiveHost() {
  return !['localhost', '127.0.0.1', ''].includes(globalThis.location?.hostname ?? '');
}
/** null during prerender / first paint, then the real answer. */
export function useLive(): boolean | null {
  return useSyncExternalStore(() => () => {}, isLiveHost, () => null);
}
export function testnetProvider() {
  return new ethers.JsonRpcProvider(CONFIG.testnet.rpcUrl, CONFIG.testnet.chainId, { staticNetwork: true });
}
export const errText = (err: unknown) => {
  const e = err as { reason?: string; shortMessage?: string; message?: string };
  return e?.reason || e?.shortMessage || e?.message || String(err);
};
/** Local Hardhat node (chainId 31337). Static network: no retry loop when it is not running. */
export function localProvider() {
  return new ethers.JsonRpcProvider(CONFIG.localRpcUrl, 31337, { staticNetwork: true });
}
