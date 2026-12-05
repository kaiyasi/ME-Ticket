'use client';
// Checkout payment panel: amount first, then a scannable address (phone
// wallets) or a copyable one (desktop), then one button to confirm.
import { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';

export function PayBox({ deposit, seatText, busy, expired, onCheck, probe, children }:
  { deposit: { address: string; me1: string; priceMec: string }; seatText?: string | null; busy: boolean; expired: boolean; onCheck: () => void;
    /** Polled every 8 s; when it turns true the ticket is claimed automatically. */
    probe?: () => Promise<boolean>; children?: React.ReactNode }) {
  const [watching, setWatching] = useState(false);
  const fired = useRef(false);
  const latest = useRef({ busy, onCheck, probe });
  latest.current = { busy, onCheck, probe };
  useEffect(() => {
    if (!probe || expired) return;
    setWatching(true);
    let stop = false;
    const tick = async () => {
      const l = latest.current;
      if (stop || fired.current || l.busy || document.hidden || !l.probe) return;
      if (await l.probe() && !stop && !fired.current) { fired.current = true; l.onCheck(); }
    };
    const id = setInterval(tick, 8000);
    return () => { stop = true; clearInterval(id); setWatching(false); };
  }, [!!probe, expired]); // eslint-disable-line react-hooks/exhaustive-deps
  const [qr, setQr] = useState<string | null>(null);
  const [copied, setCopied] = useState<'me1' | 'evm' | null>(null);
  useEffect(() => {
    QRCode.toDataURL(deposit.me1, { margin: 1, width: 320, color: { dark: '#15182a', light: '#ffffff' } }).then(setQr).catch(() => setQr(null));
  }, [deposit.me1]);
  const copy = (v: string, k: 'me1' | 'evm') => { void navigator.clipboard?.writeText(v); setCopied(k); setTimeout(() => setCopied(null), 1500); };

  return (
    <div className="card mt-4 overflow-hidden">
      <div className="flex flex-wrap items-end justify-between gap-2 border-b border-rule bg-sunk/60 px-5 py-4">
        <div>
          <p className="text-[.8rem] text-muted">應付金額</p>
          <p className="wide text-[2rem] leading-none">{deposit.priceMec} <span className="text-[1rem]">MEC</span></p>
        </div>
        {seatText && <p className="text-[.88rem]">座位：<strong>{seatText}</strong></p>}
      </div>
      <div className="grid gap-5 p-5 sm:grid-cols-[auto_minmax(0,1fr)]">
        <div className="justify-self-center text-center">
          {qr ? <img src={qr} alt="付款地址 QR 碼" width={148} height={148} className="rounded-[8px] border border-rule bg-white" /> : <div className="size-[148px] rounded-[8px] bg-sunk" />}
          <p className="mt-1.5 text-[.75rem] text-muted">用 ME Pass 掃碼付款</p>
        </div>
        <div className="min-w-0">
          <ol className="grid gap-1.5 text-[.9rem]">
            <li>1. 打開 ME Pass，選「轉帳」</li>
            <li>2. 掃描左邊 QR 碼，或貼上下方地址</li>
            <li>3. 輸入 <strong>{deposit.priceMec} MEC</strong> 並送出</li>
          </ol>
          <div className="mt-3 grid gap-2">
            <button type="button" onClick={() => copy(deposit.me1, 'me1')} className="flex w-full cursor-pointer items-center gap-2 rounded-[var(--radius-ctl)] border border-rule px-3 py-2 text-left hover:border-ink">
              <code className="min-w-0 flex-1 truncate text-[.82rem]">{deposit.me1}</code>
              <span className="shrink-0 text-[.8rem] font-bold text-pink-text">{copied === 'me1' ? '已複製 ✓' : '複製'}</span>
            </button>
            <details className="text-[.8rem] text-muted">
              <summary className="cursor-pointer">使用 EVM 錢包（0x 地址）</summary>
              <button type="button" onClick={() => copy(deposit.address, 'evm')} className="mt-2 flex w-full cursor-pointer items-center gap-2 rounded-[var(--radius-ctl)] border border-rule px-3 py-2 text-left hover:border-ink">
                <code className="min-w-0 flex-1 truncate">{deposit.address}</code>
                <span className="shrink-0 font-bold text-pink-text">{copied === 'evm' ? '已複製 ✓' : '複製'}</span>
              </button>
            </details>
          </div>
        </div>
      </div>
      <div className="border-t border-rule px-5 py-4">
        <button type="button" className="btn btn-lg btn-block" onClick={onCheck} disabled={busy || expired}>
          {busy ? <><span className="size-4 animate-spin rounded-full border-2 border-current border-r-transparent" aria-hidden="true" />確認付款中…</> : expired ? '付款期限已過' : '我已付款，完成領票'}
        </button>
        <p className="mt-2 flex items-center justify-center gap-1.5 text-center text-[.78rem] text-muted">
          {watching && !busy && !expired && <span className="size-1.5 animate-pulse rounded-full bg-[#2F4BD8]" aria-hidden="true" />}
          {watching ? '正在等候入帳，收到款項會自動出票，不用一直按。轉帳約 15–30 秒入帳。' : '轉帳約 15–30 秒入帳。按下後系統會確認款項並自動出票。'}
        </p>
        {children}
      </div>
    </div>
  );
}
