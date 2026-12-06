'use client';
// Camera QR scanner for door staff. Uses the native BarcodeDetector where it
// exists (Chrome/Android) and falls back to jsQR (iOS Safari and others).
import { useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';

type Detector = { detect: (src: CanvasImageSource) => Promise<{ rawValue: string }[]> };

export function QrScanner({ onResult, onClose }: { onResult: (text: string) => void; onClose: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [err, setErr] = useState<string | null>(null);
  const [hit, setHit] = useState(false);
  useEffect(() => {
    let stream: MediaStream | null = null;
    let raf = 0;
    let done = false;
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const BD = (globalThis as unknown as { BarcodeDetector?: new (o: { formats: string[] }) => Detector }).BarcodeDetector;
    let detector: Detector | null = null;
    (async () => {
      try {
        if (BD) {
          // QR plus common 1D/2D formats where the browser supports them.
          const want = ['qr_code', 'code_128', 'code_39', 'ean_13', 'itf', 'data_matrix', 'pdf417', 'aztec'];
          const have = await (BD as unknown as { getSupportedFormats?: () => Promise<string[]> }).getSupportedFormats?.().catch(() => ['qr_code']) ?? ['qr_code'];
          detector = new BD({ formats: want.filter((f) => have.includes(f)) });
        }
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
        const v = video.current!;
        v.srcObject = stream;
        await v.play();
        const tick = async () => {
          if (done) return;
          if (v.readyState >= 2) {
            let text: string | null = null;
            if (detector) {
              const r = await detector.detect(v).catch(() => []);
              text = r[0]?.rawValue ?? null;
            } else if (ctx) {
              canvas.width = v.videoWidth; canvas.height = v.videoHeight;
              ctx.drawImage(v, 0, 0);
              const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
              text = jsQR(img.data, img.width, img.height)?.data ?? null;
            }
            if (text) { done = true; navigator.vibrate?.(80); setHit(true); setTimeout(() => onResult(text!), 600); return; }
          }
          raf = requestAnimationFrame(() => void tick());
        };
        void tick();
      } catch { setErr('無法開啟相機。請允許相機權限，或改用下方手動輸入 ME ID。'); }
    })();
    return () => { done = true; cancelAnimationFrame(raf); stream?.getTracks().forEach((t) => t.stop()); };
  }, [onResult]);

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/80 p-4" role="dialog" aria-modal="true" aria-label="掃描入場 QR 碼">
      <div className="w-full max-w-[26rem] overflow-hidden rounded-[var(--radius-card)] bg-stock">
        <div className="relative aspect-square bg-black">
          <video ref={video} playsInline muted className="h-full w-full object-cover" />
          <div aria-hidden="true" className={`pointer-events-none absolute inset-[18%] rounded-[16px] border-4 shadow-[0_0_0_999px_rgb(0_0_0/.35)] transition-colors ${hit ? 'border-[#22c55e]' : 'border-white/85'}`} />
          {hit && <p className="absolute inset-x-0 bottom-4 text-center text-[.95rem] font-bold text-white drop-shadow">✓ 已讀取，查詢中…</p>}
        </div>
        <div className="flex items-center gap-3 p-4">
          <p className="flex-1 text-[.88rem] text-muted">{err ?? (hit ? '已讀取 ME Pass。' : '把對方 ME Pass「接收地址」的 QR（或入場 QR）放進框內。')}</p>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onClose}>關閉</button>
        </div>
      </div>
    </div>
  );
}
