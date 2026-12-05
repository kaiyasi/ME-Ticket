'use client';
// One ME ID sign-in for every page: Passkey, or the ME Pass mnemonic/key
// signed once in the browser. Creates the server session cookie.
import { walletFromKey, walletFromPhrase } from '@/browserWallet.js';
import { createRelayerClient } from '@/relayer.js';
import { setAccount } from '@/lib/account';
import { errText } from '@/lib/live';
import { offerPasskey, passkeyLogin, passkeySupported } from '@/lib/passkey';
import { askSecret, PASSKEY } from '@/components/ui/secret-dialog';

export type Session = { did: string; meId: string; wallet: string; kycLevel?: string; signer?: string };

export async function getSession(): Promise<Session | null> {
  try {
    const r = await fetch('/api/session', { credentials: 'same-origin', headers: { 'x-me-ticket': '1' } });
    return r.ok ? ((await r.json()) as Session) : null;
  } catch { return null; }
}

/** Returns the session, or throws with a readable message; null if cancelled. */
export async function meIdLogin(title = '以 ME ID 登入'): Promise<Session | null> {
  const secret = await askSecret({
    title,
    description: '用 ME Pass 帳號的助記詞或私鑰簽名一次，驗證你的 ME ID。之後免再輸入。',
    validate: (s) => {
      try { if (s.split(/\s+/).length >= 12) walletFromPhrase(s); else walletFromKey(s.startsWith('0x') ? s : `0x${s}`); return null; }
      catch { return '助記詞或私鑰不正確，請確認單字與順序。'; }
    },
    passkey: passkeySupported(),
  });
  if (!secret) return null;
  if (secret === PASSKEY) {
    const me = await passkeyLogin();
    setAccount({ address: me.signer || me.wallet, evm: me.wallet, did: me.did, kyc: me.kycLevel });
    return me as Session;
  }
  const t = secret.trim();
  const wallet = t.split(/\s+/).length >= 12 ? walletFromPhrase(t) : walletFromKey(t.startsWith('0x') ? t : `0x${t}`);
  try {
    const me = await createRelayerClient({ signer: wallet.address, signArbitrary: wallet.signArbitrary }).login();
    setAccount({ address: wallet.address, evm: wallet.evmAddress, did: me.did, kyc: me.kycLevel });
    void offerPasskey();
    return me as Session;
  } catch (err) {
    throw new Error(`${errText(err)}（這組助記詞／私鑰的地址是 ${wallet.address}）`);
  }
}
