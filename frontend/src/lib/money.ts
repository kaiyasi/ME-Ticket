// Exact MEC arithmetic: decimal strings in, decimal string out (no float drift).
import { formatEther, parseEther } from 'ethers';

const wei = (v: string | number | bigint) => (typeof v === 'bigint' ? v : parseEther(String(v || '0')));

/** Sum MEC amounts exactly, e.g. addMec('0.04', '0.3') === '0.34'. */
export function addMec(...parts: (string | number | bigint)[]) {
  return fmtMec(parts.reduce<bigint>((a, b) => a + wei(b), 0n));
}

/** Format wei or a MEC string without trailing zeros ("1.0" -> "1"). */
export function fmtMec(v: string | number | bigint) {
  const s = formatEther(wei(v));
  return s.includes('.') ? s.replace(/\.?0+$/, '') : s;
}
