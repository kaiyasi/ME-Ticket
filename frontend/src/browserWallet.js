// ME Ticket — browser wallet (fallback until ME Pass exposes a dapp
// signing API). The fan imports the recovery phrase of their ME Pass
// account; the key is derived the same way ME Pass derives it
// (eth_secp256k1, m/44'/60'/0'/0/0), so the me1… address, and therefore
// the ME ID KYC record, is the same.
//
// The key lives only in this tab's memory: nothing is written to storage,
// and a reload signs the fan out. Testnet use only.
//
// Signing is ADR-036 exactly as backend/src/adr036.js verifies it:
// amino sorted-JSON sign doc, keccak256 digest, 64-byte r||s.
import { ethers } from 'ethers';

const CHARSET = 'qpzry9x8gf2tvdw0s3jn54khce6mua7l';

function polymod(values) {
  const G = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3];
  let chk = 1;
  for (const v of values) {
    const top = chk >>> 25;
    chk = ((chk & 0x1ffffff) << 5) ^ v;
    for (let i = 0; i < 5; i++) if ((top >>> i) & 1) chk ^= G[i];
  }
  return chk;
}

function convertBits(data, from, to) {
  let acc = 0, bits = 0;
  const out = [];
  const max = (1 << to) - 1;
  for (const v of data) {
    acc = (acc << from) | v;
    bits += from;
    while (bits >= to) { bits -= to; out.push((acc >>> bits) & max); }
  }
  if (bits > 0) out.push((acc << (to - bits)) & max);
  return out;
}

/** bech32 (BIP-173) encode: 20 address bytes -> me1… */
export function toBech32(prefix, bytes) {
  const data = convertBits(bytes, 8, 5);
  const hrp = [...prefix].map((c) => c.charCodeAt(0));
  const expanded = [...hrp.map((c) => c >> 5), 0, ...hrp.map((c) => c & 31)];
  const mod = polymod([...expanded, ...data, 0, 0, 0, 0, 0, 0]) ^ 1;
  const checksum = [0, 1, 2, 3, 4, 5].map((i) => (mod >>> (5 * (5 - i))) & 31);
  return `${prefix}1${[...data, ...checksum].map((d) => CHARSET[d]).join('')}`;
}

function sortKeys(v) {
  if (Array.isArray(v)) return v.map(sortKeys);
  if (v && typeof v === 'object') {
    return Object.fromEntries(Object.keys(v).sort().map((k) => [k, sortKeys(v[k])]));
  }
  return v;
}

/** Same bytes as @cosmjs/amino serializeSignDoc. */
function serializeSignDoc(doc) {
  const json = JSON.stringify(sortKeys(doc))
    .replace(/&/g, '\\u0026').replace(/</g, '\\u003c').replace(/>/g, '\\u003e');
  return ethers.toUtf8Bytes(json);
}

function b64(bytes) {
  return btoa(String.fromCharCode(...bytes));
}

function adr036SignDoc(signer, data) {
  return {
    chain_id: '',
    account_number: '0',
    sequence: '0',
    fee: { gas: '0', amount: [] },
    msgs: [{ type: 'sign/MsgSignData', value: { signer, data: b64(ethers.toUtf8Bytes(data)) } }],
    memo: '',
  };
}

/**
 * @param {string} phrase  ME Pass recovery phrase (12/24 words)
 * @returns {{address:string, evmAddress:string, signArbitrary:Function}}
 */
export function walletFromPhrase(phrase) {
  const w = ethers.HDNodeWallet.fromPhrase(phrase.trim().toLowerCase().split(/\s+/).join(' '));
  return walletFromKey(w.privateKey);
}

export function walletFromKey(privateKey) {
  const key = new ethers.SigningKey(privateKey);
  const evmAddress = ethers.computeAddress(key.publicKey);
  const address = toBech32('me', ethers.getBytes(evmAddress));
  const pubkey = b64(ethers.getBytes(ethers.SigningKey.computePublicKey(key.publicKey, true)));
  return {
    address,
    evmAddress,
    async signArbitrary(signer, text) {
      if (signer !== address) throw new Error('signer mismatch');
      const digest = ethers.keccak256(serializeSignDoc(adr036SignDoc(signer, text)));
      const sig = key.sign(digest);
      return { pubkey, signature: b64(ethers.getBytes(ethers.concat([sig.r, sig.s]))) };
    },
  };
}
