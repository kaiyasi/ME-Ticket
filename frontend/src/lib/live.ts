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
// Contract revert reasons and network errors -> plain Chinese.
const FRIENDLY: [RegExp, string][] = [
  [/draw already run|single draw only/i, '這場已經抽過籤了。'], [/draw not run/i, '還沒抽籤。'], [/missing revert data/i, '鏈上拒絕了這筆操作，條件還沒滿足。'],
  [/registration closed/i, '登記已經截止。'], [/no registrants/i, '還沒有人登記。'],
  [/general tickets not sold out/i, '一般票還沒售完，暫時不能揭曉盲盒。'], [/staff only/i, '你不是這場活動的驗票人員。'],
  [/already checked in/i, '這張票已經入場過了。'], [/already claimed|already holds a ticket|one person one ticket/i, '你已經持有這場的票了。'],
  [/duplicate ME ID|already registered/i, '這個 ME ID 已經登記過了。'], [/not a winner/i, '這個 ME ID 沒有中籤。'],
  [/claim window expired/i, '付款期限已過。'], [/claim window still open/i, '付款期限還沒結束。'],
  [/event cancelled/i, '活動已取消。'], [/transfer cooldown/i, '取得票券後 24 小時內不能退票或轉讓。'],
  [/transfer limited to once/i, '這張票已經轉讓過一次，不能再轉讓。'], [/seat taken/i, '這個座位剛被選走了，請換一個座位。'],
  [/nothing to withdraw/i, '目前沒有可提領的金額。'], [/insufficient funds/i, '帳號餘額不足以支付手續費。'],
  [/not the ticket holder/i, '你不是這張票的持有人。'], [/user rejected|denied/i, '已取消。'],
  [/Failed to fetch|NetworkError|timeout/i, '網路連線不穩，請稍後再試。'],
];
export const errText = (err: unknown) => {
  const e = err as { reason?: string; shortMessage?: string; message?: string };
  const raw = e?.reason || e?.shortMessage || e?.message || String(err);
  const hit = FRIENDLY.find(([re]) => re.test(raw))?.[1];
  if (hit) return hit;
  // Unknown engineering text (revert data, RPC dumps): say what to do and
  // keep a short reference for support instead of the raw message.
  if (/0x[0-9a-f]{8,}|revert|CALL_EXCEPTION|UNKNOWN_ERROR|could not|code=|\{/i.test(raw) || raw.length > 80) {
    const ref = raw.replace(/\s+/g, ' ').slice(0, 40);
    return `操作沒有成功，請稍後再試。持續失敗請聯絡客服並附上：${ref}`;
  }
  return raw;
};
/** Local Hardhat node (chainId 31337). Static network: no retry loop when it is not running. */
export function localProvider() {
  return new ethers.JsonRpcProvider(CONFIG.localRpcUrl, 31337, { staticNetwork: true });
}
