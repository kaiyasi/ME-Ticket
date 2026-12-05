'use client';
// In-page dialogs for secrets and short confirmations. A 12-word recovery
// phrase needs a real form, so nothing here uses window.prompt().
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';

type SecretKind = 'phrase' | 'key';
type Request = {
  id: number;
  mode: 'secret' | 'text' | 'confirm';
  confirmLabel?: string;
  danger?: boolean;
  title: string;
  description?: string;
  placeholder?: string;
  secretKinds: SecretKind[];
  validate?: (value: string) => string | null;
  passkey?: boolean;
  resolve: (value: string | null) => void;
};

type Options = {
  title: string;
  description?: string;
  /** Which secret forms to offer. Defaults to both. */
  secretKinds?: SecretKind[];
  /** Return an error message to keep the dialog open. */
  validate?: (value: string) => string | null;
  /** Offer "sign in with a passkey"; resolves to PASSKEY when chosen. */
  passkey?: boolean;
};

export const PASSKEY = '__passkey__';

let current: Request | null = null;
let seq = 0;
const subs = new Set<() => void>();
const emit = () => { subs.forEach((f) => f()); };

function open(mode: Request['mode'], o: Options & { placeholder?: string; confirmLabel?: string; danger?: boolean }) {
  return new Promise<string | null>((resolve) => {
    current = { id: ++seq, mode, title: o.title, description: o.description, placeholder: o.placeholder, secretKinds: o.secretKinds ?? ['phrase', 'key'], validate: o.validate, passkey: o.passkey, confirmLabel: o.confirmLabel, danger: o.danger, resolve };
    emit();
  });
}

/** Ask for a recovery phrase or a private key. Resolves to null when cancelled. */
export const askSecret = (o: Options) => open('secret', o);

/** Ask for a single line of text (e.g. a transaction hash). */
export const askText = (o: Options & { placeholder?: string }) => open('text', o);

/** In-page replacement for window.confirm. Resolves true only when confirmed. */
export const askConfirm = (o: { title: string; description?: string; confirmLabel?: string; danger?: boolean }) =>
  open('confirm', o).then((v) => v !== null);

function close(value: string | null) {
  const req = current;
  current = null;
  emit();
  req?.resolve(value);
}

const PHRASE_COUNTS = [12, 15, 18, 21, 24];

export function SecretDialogHost() {
  const req = useSyncExternalStore((cb) => { subs.add(cb); return () => subs.delete(cb); }, () => current, () => null);
  const panel = useRef<HTMLDivElement>(null);
  const firstField = useRef<HTMLInputElement>(null);
  const [mode, setMode] = useState<SecretKind>('phrase');
  const [advanced, setAdvanced] = useState(false);
  const [words, setWords] = useState<string[]>(() => Array(12).fill(''));
  const [key, setKey] = useState('');
  const [text, setText] = useState('');
  const [reveal, setReveal] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Reset whenever a new request opens.
  useEffect(() => {
    if (!req) return;
    setMode(req.secretKinds[0]);
    setWords(Array(12).fill(''));
    setKey(''); setText(''); setReveal(false); setError(null); setAdvanced(false);
    const prev = document.activeElement as HTMLElement | null;
    const t = setTimeout(() => firstField.current?.focus(), 20);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); close(null); }
      if (e.key !== 'Tab' || !panel.current) return;
      const f = [...panel.current.querySelectorAll<HTMLElement>('button, input, textarea, [href]')].filter((el) => !el.hasAttribute('disabled'));
      if (!f.length) return;
      const i = f.indexOf(document.activeElement as HTMLElement);
      if (e.shiftKey && (i <= 0)) { e.preventDefault(); f[f.length - 1].focus(); }
      else if (!e.shiftKey && i === f.length - 1) { e.preventDefault(); f[0].focus(); }
    };
    document.addEventListener('keydown', onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      clearTimeout(t);
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = overflow;
      prev?.focus?.();
    };
  }, [req?.id]);

  const submit = useCallback((e?: React.FormEvent) => {
    e?.preventDefault();
    if (!req) return;
    let value: string;
    const active = req.secretKinds.includes(mode) ? mode : req.secretKinds[0];
    if (req.mode === 'confirm') { close('ok'); return; }
    if (req.mode === 'text') {
      value = text.trim();
      if (!value) { setError('請輸入內容。'); return; }
    } else if (active === 'phrase') {
      const n = words.filter((w) => w.trim()).length;
      if (n !== words.length) { setError(`還有 ${words.length - n} 個單字沒填。`); return; }
      if (!PHRASE_COUNTS.includes(n)) { setError('助記詞應為 12、15、18、21 或 24 個單字。'); return; }
      value = words.map((w) => w.trim().toLowerCase()).join(' ');
    } else {
      value = key.trim();
      if (!/^(0x)?[0-9a-f]{64}$/i.test(value)) { setError('私鑰應為 64 位十六進位字元。'); return; }
    }
    const invalid = req.validate?.(value) ?? null;
    if (invalid) { setError(invalid); return; }
    close(value);
  }, [req, mode, words, key, text]);

  if (!req) return null;
  const activeMode: SecretKind = req.secretKinds.includes(mode) ? mode : req.secretKinds[0];
  const phrase = activeMode === 'phrase' && req.mode === 'secret';

  // Distribute a pasted phrase across the boxes, starting at `from`.
  const pasteWords = (raw: string, from: number) => {
    const parts = raw.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (!parts.length) return;
    if (parts.length > 12 && parts.length <= 24) setWords(Array(24).fill(''));
    const next = [...(parts.length > 12 ? Array(24).fill('') : words)];
    if (parts.length === 1) next[from] = parts[0];
    else parts.slice(0, next.length).forEach((w, i) => { next[i] = w; });
    setWords(next);
    setError(null);
    const target = Math.min(parts.length, next.length) - 1;
    if (target >= 0) requestAnimationFrame(() => panel.current?.querySelectorAll<HTMLInputElement>('[data-word]')[Math.max(0, target)]?.focus());
  };

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-ink/45 p-4 backdrop-blur-[2px]" role="presentation"
      onMouseDown={(e) => { if (e.target === e.currentTarget) close(null); }}>
      <div ref={panel} role="dialog" aria-modal="true" aria-labelledby="secretTitle" aria-describedby={req.description ? 'secretDesc' : undefined}
        className="w-full max-w-[32rem] rounded-[var(--radius-card)] border border-rule bg-stock p-5 text-ink shadow-[var(--shadow-lift)] sm:p-6">
        <div className="flex items-start gap-3">
          <h2 id="secretTitle" className="flex-1 text-[1.3rem]">{req.title}</h2>
          <button type="button" className="btn btn-quiet btn-sm -mr-1" aria-label="關閉" onClick={() => close(null)}>✕</button>
        </div>
        {req.description && <p id="secretDesc" className="mt-2 text-[.9rem] text-muted">{req.description}</p>}

        {req.mode === 'secret' && req.passkey && (
          <div className="mt-4 grid gap-3">
            <button type="button" className="btn btn-dark btn-lg btn-block" onClick={() => close(PASSKEY)}>
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="9" cy="8" r="4" /><path d="M2 21v-1a6 6 0 0 1 9.5-4.9" /><circle cx="18" cy="15" r="2.5" /><path d="M18 17.5V22M18 20h2" /></svg>
              用 Passkey 登入（Face ID／指紋）
            </button>
            <p className="text-center text-[.8rem] text-muted">第一次使用？先用 ME 帳號登入一次，再到「個人資料」綁定 Passkey，之後不必再輸入助記詞。</p>
            {!advanced ? (
              <button type="button" className="link cursor-pointer justify-self-center text-[.85rem]" onClick={() => setAdvanced(true)}>用助記詞或私鑰登入（進階）</button>
            ) : (
              <p className="rounded-[var(--radius-ctl)] bg-sunk px-3 py-2 text-[.8rem] text-muted">助記詞只在你的瀏覽器裡用來簽一次登入訊息，不會送出或儲存。請只在自己的裝置輸入；任何人私訊要你提供助記詞都是詐騙。</p>
            )}
          </div>
        )}
        {!(req.mode === 'secret' && req.passkey && !advanced) && req.mode === 'secret' && req.secretKinds.length > 1 && (
          <div role="tablist" aria-label="登入方式" className="mt-4 flex gap-1 border-b border-rule">
            {([['phrase', '助記詞'], ['key', '私鑰']] as const).filter(([k]) => req.secretKinds.includes(k)).map(([k, label]) => (
              <button key={k} type="button" role="tab" aria-selected={mode === k} tabIndex={mode === k ? 0 : -1}
                onClick={() => { setMode(k); setError(null); }}
                className={`cursor-pointer px-3 pt-2 pb-2.5 text-[.95rem] font-bold ${mode === k ? 'border-b-[3px] border-ink text-ink' : 'text-muted hover:text-ink'}`}>{label}</button>
            ))}
          </div>
        )}

        {req.mode === 'secret' && req.passkey && !advanced ? (
          <div className="mt-4 flex justify-end"><button type="button" className="btn btn-ghost btn-sm" onClick={() => close(null)}>取消</button></div>
        ) : (
        <form className="mt-4 grid gap-3" onSubmit={submit}>
          {req.mode === 'confirm' ? null : phrase ? (
            <>
              <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
                {words.map((w, i) => (
                  <label key={i} className="relative">
                    <span className="absolute top-1 left-2 text-[.68rem] leading-none text-muted">{i + 1}</span>
                    <input data-word ref={i === 0 ? firstField : undefined} value={w} onChange={(e) => {
                      const v = e.target.value;
                      if (/\s/.test(v.trim())) {
                        const parts = v.trim().split(/\s+/);
                        const next = [...words]; parts.forEach((p, j) => { if (i + j < next.length) next[i + j] = p; }); setWords(next);
                        requestAnimationFrame(() => panel.current?.querySelectorAll<HTMLInputElement>('[data-word]')[Math.min(i + parts.length, words.length - 1)]?.focus());
                      } else {
                        const next = [...words]; next[i] = v.replace(/\s/g, ''); setWords(next);
                      }
                      setError(null);
                    }}
                    onPaste={(e) => { const t = e.clipboardData.getData('text'); if (/\s/.test(t.trim())) { e.preventDefault(); pasteWords(t, i); } }}
                    onKeyDown={(e) => {
                      const boxes = panel.current?.querySelectorAll<HTMLInputElement>('[data-word]');
                      if (e.key === ' ' && boxes) { e.preventDefault(); boxes[Math.min(i + 1, words.length - 1)]?.focus(); }
                      else if (e.key === 'Backspace' && !words[i] && boxes && i > 0) { e.preventDefault(); boxes[i - 1]?.focus(); }
                    }}
                    className="input w-full py-2 pr-2 pl-6 font-mono text-[.9rem]" autoComplete="off" autoCapitalize="none" spellCheck={false}
                    aria-label={`第 ${i + 1} 個單字`} />
                  </label>
                ))}
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 text-[.82rem] text-muted">
                <span>{words.filter((w) => w.trim()).length} / {words.length} 個單字</span>
                <button type="button" className="link cursor-pointer" onClick={() => {
                  const next = words.length === 12 ? [...words, ...Array(12).fill('')] : words.slice(0, 12); setWords(next);
                }}>{words.length === 12 ? '我有 24 個單字' : '改回 12 個單字'}</button>
              </div>
            </>
          ) : req.mode === 'text' ? (
            <input ref={firstField} className="input font-mono text-[.9rem]" value={text}
              onChange={(e) => { setText(e.target.value); setError(null); }} placeholder={req.placeholder} autoComplete="off" spellCheck={false} aria-label={req.title} />
          ) : (
            <div className="relative">
              <input ref={firstField} className="input w-full pr-16 font-mono text-[.9rem]" type={reveal ? 'text' : 'password'}
                value={key} onChange={(e) => { setKey(e.target.value); setError(null); }} placeholder="64 位十六進位私鑰"
                autoComplete="off" autoCapitalize="none" spellCheck={false} aria-label="私鑰" />
              <button type="button" className="absolute inset-y-0 right-2 my-auto h-7 cursor-pointer px-2 text-[.82rem] font-bold" onClick={() => setReveal((v) => !v)}>{reveal ? '隱藏' : '顯示'}</button>
            </div>
          )}

          {error && <p className="result result-bad" role="alert">{error}</p>}
          <div className="mt-1 flex items-center justify-end gap-2">
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => close(null)}>取消</button>
            <button type="submit" ref={req.mode === 'confirm' ? (el) => { if (el) firstField.current = el as unknown as HTMLInputElement; } : undefined}
              className={`btn btn-sm${req.danger ? ' btn-danger' : ''}`}>{req.confirmLabel ?? (req.mode === 'secret' ? '登入' : '確定')}</button>
          </div>
        </form>
        )}
      </div>
    </div>
  );
}
