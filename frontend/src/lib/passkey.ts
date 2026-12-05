'use client';
// Passkey quick login (Face ID / fingerprint / device PIN). The first login
// still uses the ME Pass key; after that this device's passkey is enough.
import { browserSupportsWebAuthn, startAuthentication, startRegistration } from '@simplewebauthn/browser';
import { askConfirm } from '@/components/ui/secret-dialog';

export type Me = { did: string; meId: string; wallet: string; kycLevel: string; signer: string };
const BOUND = 'me-ticket-passkey-bound';

async function post<T>(path: string, body: unknown = {}): Promise<T> {
  const res = await fetch(path, { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json', 'x-me-ticket': '1' }, body: JSON.stringify(body) });
  const out = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(PASSKEY_ERRORS[out.error] ?? out.message ?? out.error ?? 'Passkey 失敗'), { code: out.error });
  return out as T;
}
const PASSKEY_ERRORS: Record<string, string> = {
  unknown_passkey: '這個 Passkey 還沒綁定 ME ID，請先用助記詞登入一次再綁定。',
  expired: 'Passkey 驗證逾時，請再試一次。',
  me_id_inactive: '這個 ME ID 目前不是有效狀態。',
  session_expired: '請先登入。',
};

export const passkeySupported = () => typeof window !== 'undefined' && browserSupportsWebAuthn();

/** Sign in with a passkey: issues the same session cookie as a key login. */
export async function passkeyLogin(): Promise<Me> {
  const optionsJSON = await post<Parameters<typeof startAuthentication>[0]['optionsJSON']>('/api/passkey/login/options');
  const response = await startAuthentication({ optionsJSON });
  const me = await post<Me>('/api/passkey/login/verify', { response });
  localStorage.setItem(BOUND, '1');
  return me;
}

/** Bind this device's passkey to the signed-in ME ID (needs a session). */
export async function passkeyRegister() {
  const optionsJSON = await post<Parameters<typeof startRegistration>[0]['optionsJSON']>('/api/passkey/register/options');
  const response = await startRegistration({ optionsJSON });
  await post('/api/passkey/register/verify', { response });
  localStorage.setItem(BOUND, '1');
}

export const listPasskeys = () => post<{ passkeys: { id: string; created: number; last_used: number | null; transports: string[] }[] }>('/api/passkey/list');
export const deletePasskey = (id: string) => post<{ removed: boolean }>('/api/passkey/delete', { id });

/** After a key login: offer to bind a passkey once per device. */
export async function offerPasskey(): Promise<string | null> {
  if (!passkeySupported() || localStorage.getItem(BOUND)) return null;
  const ok = await askConfirm({
    title: '下次用 Face ID／指紋登入？',
    description: '在這台裝置建立 Passkey，之後不用再輸入助記詞。Passkey 只存在你的裝置與 Apple／Google 帳號裡，網站拿不到。',
    confirmLabel: '建立 Passkey',
  });
  if (!ok) { localStorage.setItem(BOUND, 'skip'); return null; }
  try { await passkeyRegister(); return '已建立 Passkey，下次可直接用 Face ID／指紋登入。'; }
  catch (e) { return `Passkey 建立失敗：${(e as Error).message}`; }
}
