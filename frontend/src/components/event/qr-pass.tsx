'use client';
// Entry QR: a real QR code that rotates every few seconds (screenshots go
// stale). Payload: METIX|<event contract>|<token id>|<time slot>. Door staff
// scan it in the organizer console, which reads the token id and checks the
// holder on-chain.
import { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import QRCode from 'qrcode';
import { CONFIG } from '@/config.js';

export const entryPayload = (contract: string, tokenId: number, slot: number) => `METIX|${contract}|${tokenId}|${slot}`;
export function parseEntryPayload(text: string) {
  const m = /^METIX\|(0x[0-9a-fA-F]{40})\|(\d+)\|(\d+)$/.exec(text.trim());
  return m ? { contract: m[1], tokenId: m[2], slot: Number(m[3]) } : null;
}

export function QrPass({ contract, tokenId }: { contract: string; tokenId: number | null }) {
  const period = CONFIG.qrRefreshSeconds;
  const [slot, setSlot] = useState(() => Math.floor(Date.now() / 1000 / period));
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    const id = setInterval(() => setSlot(Math.floor(Date.now() / 1000 / period)), 1000);
    return () => clearInterval(id);
  }, [period]);
  useEffect(() => {
    if (tokenId == null) { setSrc(null); return; }
    QRCode.toDataURL(entryPayload(contract, tokenId, slot), { margin: 1, width: 360, color: { dark: '#15182a', light: '#ffffff' } }).then(setSrc).catch(() => setSrc(null));
  }, [contract, tokenId, slot]);
  const C = 2 * Math.PI * 104;
  const left = period - (Math.floor(Date.now() / 1000) % period);
  return (
    <figure className="grid justify-items-center gap-2">
      <div className="relative grid size-[224px] place-items-center">
        <svg className="absolute inset-0 -rotate-90" viewBox="0 0 224 224" aria-hidden="true">
          <circle cx="112" cy="112" r="104" fill="none" stroke="var(--rule)" strokeWidth="4" />
          {src && <motion.circle key={slot} cx="112" cy="112" r="104" fill="none" stroke="var(--pink)" strokeWidth="4" strokeLinecap="round"
            strokeDasharray={C} initial={{ strokeDashoffset: C * (1 - left / period) }} animate={{ strokeDashoffset: C }} transition={{ duration: left, ease: 'linear' }} />}
        </svg>
        {src
          ? <motion.img key={slot} src={src} alt={`票券 #${tokenId} 入場 QR 碼`} width={180} height={180} className="rounded-[8px] bg-white"
              initial={{ opacity: 0.3, scale: 0.97 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 0.25 }} />
          : <div className="grid size-[180px] place-items-center rounded-[8px] bg-sunk p-4 text-center text-[.82rem] text-muted">付款完成後，入場 QR 碼會出現在這裡。</div>}
      </div>
      {src && <figcaption className="text-center text-[.8rem] text-muted">票券 #{tokenId}・每 {period} 秒更新</figcaption>}
    </figure>
  );
}
