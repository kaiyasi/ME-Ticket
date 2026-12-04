// ME Ticket — client for the backend relayer (backend/src/server.js).
// The fan signs each request in ME Pass (ADR-036, "sign arbitrary data");
// the relayer verifies it, checks the ME ID, and sends the transaction.
//
// The signing call is injected: `signArbitrary(signerAddress, text)` must
// resolve to { pubkey: base64 compressed key, signature: base64 r||s }.
// Wire it to the ME Pass extension once its method is confirmed; until
// then nothing here assumes a provider name.
import { CONFIG } from './config.js';

const ERRORS = {
  bad_signature: 'ME Pass 簽章驗證失敗，請重新簽署。',
  expired: '請求已逾時，請重新操作。',
  replayed: '這個請求已經用過，請重新操作。',
  no_me_id: '這個地址在 ME 測試網查無 ME ID（主網與測試網的 ID 是分開的）。',
  me_id_inactive: 'ME ID 未啟用。',
  kyc_level: 'ME ID 認證等級不足，這場活動需要較高等級的認證。',
  key_mismatch: '簽署地址和 ME ID 不符。',
  payment_used: '這筆付款已經用過。',
  underpaid: '付款金額不足。',
  bad_payment: '找不到這筆付款，請確認交易已完成。',
  deposit_unavailable: '付款地址尚未設定，請稍後再試。',
  unknown_event: '不是 ME Ticket 的活動。',
  unknown_member: '有團員還沒驗證 ME ID。',
  upstream: 'ME Network 服務暫時連不上，請稍後再試。',
};

function randomNonce() {
  const b = new Uint8Array(16);
  crypto.getRandomValues(b);
  return btoa(String.fromCharCode(...b));
}

/** The exact JSON text the fan signs. Field order is fixed. */
export function buildPayload({ contract, action, args = {}, now = Date.now() }) {
  return JSON.stringify({
    app: 'ME Ticket',
    chainId: CONFIG.testnet.chainId,
    contract,
    action,
    args,
    nonce: randomNonce(),
    expires: Math.floor(now / 1000) + 120,
  });
}

export class RelayerError extends Error {
  constructor(code, message) { super(ERRORS[code] ?? message ?? code); this.code = code; }
}

async function post(path, body, baseUrl) {
  const res = await fetch(`${baseUrl}${path}`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  });
  const out = await res.json().catch(() => ({}));
  if (!res.ok) throw new RelayerError(out.error ?? 'chain_error', out.message);
  return out;
}

/**
 * @param {object} o
 * @param {string} o.signer      fan's me1… address
 * @param {Function} o.signArbitrary  (signer, text) => {pubkey, signature}
 * @param {string} [o.baseUrl]   relayer URL (CONFIG.testnet.relayerUrl)
 * @param {string} [o.contract]  event contract (defaults to CONFIG.testnet.contractAddress)
 */
export function createRelayerClient({ signer, signArbitrary, baseUrl = CONFIG.testnet.relayerUrl || globalThis.location?.origin, contract = CONFIG.testnet.contractAddress }) {
  if (!baseUrl) throw new Error('relayer URL not configured (CONFIG.testnet.relayerUrl)');
  async function signed(action, args) {
    const payload = buildPayload({ contract, action, args });
    const { pubkey, signature } = await signArbitrary(signer, payload);
    return { signer, pubkey, signature, payload };
  }
  return {
    whoami: async () => post('/api/whoami', await signed('whoami'), baseUrl),
    deposit: async () => post('/api/deposit', await signed('deposit'), baseUrl),
    checkDeposit: async () => post('/api/deposit/check', await signed('checkDeposit'), baseUrl),
    register: async (bundle = 0) => post('/api/relay', await signed('register', { bundle }), baseUrl),
    registerGroup: async (members, bundle = 0) => post('/api/relay', await signed('registerGroup', { members, bundle }), baseUrl),
    claim: async (paymentTx) => post('/api/relay', await signed('claim', paymentTx ? { paymentTx } : {}), baseUrl),
    transfer: async (tokenId, paymentTx) => post('/api/relay', await signed('transfer', { tokenId: String(tokenId), paymentTx }), baseUrl),
    returnTicket: async (tokenId) => post('/api/relay', await signed('return', { tokenId: String(tokenId) }), baseUrl),
  };
}
