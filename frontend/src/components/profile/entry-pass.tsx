'use client';
// Rotating entry QR: a code the relayer signed seconds ago, refreshed every
// 15 s, so a screenshot is useless at the door within a minute.
import { useEffect, useState } from 'react';
import QRCode from 'qrcode';

export function EntryPass() {
  const [open, setOpen] = useState(false);
  const [qr, setQr] = useState<string | null>(null);
  const [left, setLeft] = useState(0);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    if (!open) return;
    let stop = false; let exp = 0;
    const load = async () => {
      try {
        const r = await fetch('/api/me/entry-code', { credentials: 'same-origin' });
        const out = await r.json();
        if (!r.ok) throw new Error(out.error === 'session_expired' ? '請先用簽名或 Passkey 登入。' : '暫時無法產生入場碼。');
        exp = out.expiresAt;
        const url = await QRCode.toDataURL(out.code, { margin: 1, width: 360, errorCorrectionLevel: 'M', color: { dark: '#15182a', light: '#ffffff' } });
        if (!stop) { setQr(url); setErr(null); }
      } catch (e) { if (!stop) setErr((e as Error).message); }
    };
    void load();
    const refresh = setInterval(load, 15_000);
    const tick = setInterval(() => setLeft(Math.max(0, exp - Math.floor(Date.now() / 1000))), 500);
    return () => { stop = true; clearInterval(refresh); clearInterval(tick); };
  }, [open]);

  if (!open) return (
    <div className="card flex flex-wrap items-center gap-4 px-5 py-4">
      <div className="min-w-0 flex-1">
        <p className="font-bold">入場時出示 ME Pass</p>
        <p className="mt-0.5 text-[.85rem] text-muted">打開 ME Pass 錢包的「接收地址」QR 給工作人員掃描，或報出 ME ID 卡上的號碼。工作人員會對照你的 ME ID 卡放行。</p>
      </div>
      <button type="button" className="btn btn-ghost btn-sm" onClick={() => setOpen(true)}>主辦方要求時：出示動態入場 QR</button>
    </div>
  );
  return (
    <div className="card grid justify-items-center gap-3 px-6 py-6 text-center">
      <p className="font-bold">入場 QR</p>
      {err ? <p className="result result-bad">{err}</p>
        : qr ? <img src={qr} alt="入場 QR 碼" width={220} height={220} className="rounded-[10px] border border-rule bg-white" />
        : <div className="size-[220px] animate-pulse rounded-[10px] bg-sunk" />}
      <p className="flex items-center gap-1.5 text-[.85rem] text-muted"><span className="size-1.5 animate-pulse rounded-full bg-[#2F4BD8]" aria-hidden="true" />每 15 秒自動更新・截圖無法使用{left > 0 ? `（${left} 秒內有效）` : ''}</p>
      <p className="text-[.8rem] text-muted">請把亮度調高，讓工作人員掃描。</p>
      <button type="button" className="btn btn-ghost btn-sm" onClick={() => setOpen(false)}>收起</button>
    </div>
  );
}
