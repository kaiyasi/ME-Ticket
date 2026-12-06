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
    kycLevel: info.kycLevel, level: KYC_RANK[info.kycLevel] ?? 0, regionId: info.regionId ?? null,
  };
}

// The KYC API has no lookup by DID, only the paginated roster. Door staff
// may type the number printed on the ME ID card, so keep a short-lived index
// of the roster and answer from it.
let roster = { at: 0, map: null, loading: null };
const ROSTER_TTL = 10 * 60 * 1000;
const ROSTER_PAGES = 100; // 200 per page

async function loadRoster(fetchImpl) {
  const map = new Map();
  let key = "";
  for (let i = 0; i < ROSTER_PAGES; i++) {
    const url = `${config.cosmosRest}/metaearth/kyc/DIDs?pagination.limit=200${key ? `&pagination.key=${encodeURIComponent(key)}` : ""}`;
    const res = await restFetch(url, { headers: { accept: "application/json", "user-agent": "me-ticket-relayer" } }, fetchImpl);
    const body = await res.json();
    const list = body?.infos ?? body?.DIDs ?? [];
    for (const d of list) if (d?.did) map.set(String(d.did), d);
    key = body?.pagination?.next_key;
    if (!key) break;
  }
  return map;
}

/** Look a DID up in the KYC roster. @returns same shape as fetchMeId, or null */
export async function findDid(did, fetchImpl = fetch) {
  const fresh = roster.map && Date.now() - roster.at < ROSTER_TTL;
  if (!fresh || (!roster.map.has(String(did)) && Date.now() - roster.at > 60_000)) {
    roster.loading ??= loadRoster(fetchImpl).then((map) => { roster = { at: Date.now(), map, loading: null }; }, (e) => { roster.loading = null; throw e; });
    await roster.loading;
  }
  const info = roster.map.get(String(did));
  if (!info) return null;
  return {
    did: info.did, address: info.address, pubkey: null, status: info.status,
    kycLevel: info.kycLevel, level: KYC_RANK[info.kycLevel] ?? 0, regionId: info.regionId ?? null,
  };
}
export function _resetRoster() { roster = { at: 0, map: null, loading: null }; }
