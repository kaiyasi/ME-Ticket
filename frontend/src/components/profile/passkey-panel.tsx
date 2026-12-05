'use client';
// Profile: passkeys bound to this ME ID (add this device, remove old ones).
import { useCallback, useEffect, useState } from 'react';
import { deletePasskey, listPasskeys, passkeyRegister, passkeySupported } from '@/lib/passkey';
import { askConfirm } from '@/components/ui/secret-dialog';

type Key = { id: string; created: number; last_used: number | null; transports: string[] };
const fmt = (t: number | null) => (t ? new Date(t).toLocaleString('zh-TW', { hour12: false, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }) : '尚未使用');

export function PasskeyPanel() {
  const [keys, setKeys] = useState<Key[] | null>(null);
  const [msg, setMsg] = useState<{ text: string; tone?: 'ok' | 'bad' } | null>(null);
  const load = useCallback(() => {
    listPasskeys().then((r) => setKeys(r.passkeys)).catch(() => setKeys(null));
  }, []);
  useEffect(load, [load]);
  if (keys === null) return null; // not signed in with a session (address-only view)

  return (
    <section aria-labelledby="pk-h" className="card mt-8 p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 id="pk-h" className="text-[1.15rem]">Passkey 快速登入</h2>
          <p className="text-[.88rem] text-muted">用 Face ID、指紋或裝置密碼登入，不用再輸入助記詞。手機、平板、電腦都可以。</p>
        </div>
        {passkeySupported() && (
          <button type="button" className="btn btn-dark btn-sm" onClick={async () => {
            try { await passkeyRegister(); setMsg({ text: '已在這台裝置建立 Passkey。', tone: 'ok' }); load(); }
            catch (e) { setMsg({ text: `建立失敗：${(e as Error).message}`, tone: 'bad' }); }
          }}>在這台裝置建立</button>
        )}
      </div>
      {keys.length > 0 ? (
        <ul className="mt-4 divide-y divide-rule border-y border-rule">
          {keys.map((k, i) => (
            <li key={k.id} className="flex flex-wrap items-center gap-3 py-3 text-[.9rem]">
              <span className="font-bold">Passkey {i + 1}</span>
              <span className="text-muted">建立 {fmt(k.created)}・上次使用 {fmt(k.last_used)}</span>
              <button type="button" className="btn btn-quiet btn-sm ml-auto text-bad" onClick={async () => {
                if (!(await askConfirm({ title: '移除這個 Passkey？', description: '移除後該裝置要重新用助記詞登入。', confirmLabel: '移除', danger: true }))) return;
                await deletePasskey(k.id).catch(() => {}); load();
              }}>移除</button>
            </li>
          ))}
        </ul>
      ) : <p className="mt-4 text-[.9rem] text-muted">還沒有綁定任何 Passkey。</p>}
      {msg && <p className={`result mt-3 ${msg.tone === 'ok' ? 'result-ok' : 'result-bad'}`}>{msg.text}</p>}
    </section>
  );
}
