// ME ID lookup. Per the ME tech team: hasMeId alone proves nothing; the
// kycLevel field decides (KYC_LEVEL_ONE = real person, KYC_LEVEL_TWO =
// advanced). Testnet and mainnet ME IDs are separate.
import { config } from "./config.js";
import { restFetch } from "./net.js";

export const KYC_RANK = { KYC_LEVEL_ONE: 1, KYC_LEVEL_TWO: 2 };

/** @returns {Promise<null | {did, address, pubkey, status, kycLevel, level}>} */
export async function fetchMeId(address, fetchImpl = fetch) {
  const url = `${config.cosmosRest}/metaearth/kyc/DID?address=${encodeURIComponent(address)}`;
  const res = await restFetch(url, { headers: { accept: "application/json", "user-agent": "me-ticket-relayer" } }, fetchImpl);
  const body = await res.json();
  if (!body?.info) return null; // {"code":13,"message":"did not found"}
  const info = body.info;
  let pubkey = null;
  try { pubkey = JSON.parse(info.pubkey).key; } catch { /* malformed: treated as no key */ }
  return {
    did: info.did, address: info.address, pubkey, status: info.status,
    kycLevel: info.kycLevel, level: KYC_RANK[info.kycLevel] ?? 0,
  };
}
