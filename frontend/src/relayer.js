// ME Ticket — client for the backend relayer (backend/src/server.js).
// Login verifies an ADR-036 signature once and sets an HttpOnly session
// cookie; after that the key is not needed for register/claim/transfer.
//
// The signing call is injected: `signArbitrary(signerAddress, text)` must
// resolve to { pubkey: base64 compressed key, signature: base64 r||s }.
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
  seat_taken: '這個座位剛被選走了，請換一個座位。',
  bad_payment: '找不到這筆付款，請確認交易已完成。',
  deposit_unavailable: '付款地址尚未設定，請稍後再試。',
  unknown_event: '不是 ME Ticket 的活動。',
  unknown_member: '有團員還沒驗證 ME ID。',
  upstream: 'ME Network 服務暫時連不上，請稍後再試。',
  sale_closed: '盲盒清倉目前沒有開放。',
  session_expired: '登入已過期，請重新登入。',
  csrf_header: '請求來源不明，請重新整理後再試。',
  cross_origin: '請求來源不明，請重新整理後再試。',
  rate_limited: '操作太頻繁了，請等一分鐘再試。',
  relay_quota: '今天的操作次數已達上限，請明天再試。如有急需請聯絡客服。',
  relayer_paused: '服務暫時維護中，你的款項不受影響，請稍後再試。',
  upstream: 'ME Network 服務暫時連不上，請稍後再試。',
  chain_error: '鏈上交易沒有成功，款項不會被扣。請稍後再試，持續失敗請聯絡客服。',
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
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'content-type': 'application/json', 'x-me-ticket': '1' },
    body: JSON.stringify(body),
  });
  const out = await res.json().catch(() => ({}));
  if (!res.ok) throw new RelayerError(out.error ?? 'chain_error', out.message);
  return out;
}

async function get(path, baseUrl) {
  const res = await fetch(`${baseUrl}${path}`, { credentials: 'same-origin', headers: { 'x-me-ticket': '1' } });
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
  let session = false;
  async function signed(action, args) {
    const payload = buildPayload({ contract, action, args });
    const { pubkey, signature } = await signArbitrary(signer, payload);
    return { signer, pubkey, signature, payload };
  }
  async function call(action, args = {}) {
    if (session) return post('/api/relay', { contract, action, args }, baseUrl);
    return post('/api/relay', await signed(action, args), baseUrl);
  }
  return {
    /** True after login() or a successful session() check. */
    get hasSession() { return session; },
    login: async () => {
      const out = await post('/api/login', await signed('login'), baseUrl);
      session = true;
      return out;
    },
    session: async () => {
      try {
        const out = await get('/api/session', baseUrl);
        session = true;
        return out;
      } catch {
        session = false;
        return null;
      }
    },
    logout: async () => {
      session = false;
      return post('/api/logout', {}, baseUrl).catch(() => ({}));
    },
    whoami: async () => post('/api/whoami', await signed('whoami'), baseUrl),
    deposit: async (args = {}) => session
      ? post('/api/deposit', { contract, action: 'deposit', args }, baseUrl)
      : post('/api/deposit', await signed('deposit', args), baseUrl),
    checkDeposit: async (args = {}) => session
      ? post('/api/deposit/check', { contract, action: 'checkDeposit', args }, baseUrl)
      : post('/api/deposit/check', await signed('checkDeposit', args), baseUrl),
    register: async (bundle = 0) => call('register', { bundle }),
    registerGroup: async (members, bundle = 0) => call('registerGroup', { members, bundle }),
    claim: async (paymentTx, seat) => call('claim', { ...(paymentTx ? { paymentTx } : {}), ...(seat ? { seat } : {}) }),
    pickSeat: async (tokenId, seat) => call('seat', { tokenId: String(tokenId), seat }),
    pickZone: async (tokenId, seat) => call('zone', { tokenId: String(tokenId), seat }),
    blindBuy: async (blindSale) => call('blindBuy', { blindSale }),
    transfer: async (tokenId, paymentTx) => call('transfer', { tokenId: String(tokenId), paymentTx }),
    returnTicket: async (tokenId) => call('return', { tokenId: String(tokenId) }),
  };
}
