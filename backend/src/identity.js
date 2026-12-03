// Turns a signed fan request into a verified identity:
//   ME Pass ADR-036 signature  -> the fan controls `signer` (me1...)
//   ME ID registry (KYC API)   -> signer's address has an ACTIVE DID at
//                                 the needed level (the DID's own pubkey is
//                                 a separate DID key, not the wallet key)
// The on-chain ME ID is keccak256("me-did:" + did): one person, one ID,
// however many wallets they open. The fan's ticket wallet is the EVM
// address of the same key, so ownership is provable with ME Pass alone.
import { ethers } from "ethers";
import { fromBase64, toHex } from "@cosmjs/encoding";
import { verifyAdr036 } from "./adr036.js";
import { fetchMeId } from "./kyc.js";

export class AuthError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}

export const meIdOfDid = (did) => ethers.keccak256(ethers.toUtf8Bytes(`me-did:${did}`));
export const walletOfPubkey = (pubkeyB64) => ethers.computeAddress(`0x${toHex(fromBase64(pubkeyB64))}`);

/**
 * @param req {signer, pubkey, signature, payload}  payload = the exact
 *   JSON string the fan signed: {app, chainId, contract, action, args,
 *   nonce, expires}
 */
export async function resolveIdentity(req, { config, nonces, fetchMeIdImpl = fetchMeId, now = () => Date.now() }) {
  const { signer, pubkey, signature, payload } = req ?? {};
  if (![signer, pubkey, signature, payload].every((v) => typeof v === "string")) {
    throw new AuthError("bad_request", "signer, pubkey, signature, payload required");
  }
  if (!(await verifyAdr036({ signer, pubkey, signature, data: payload }, config.bech32Prefix))) {
    throw new AuthError("bad_signature", "ME Pass signature does not verify");
  }
  let p;
  try { p = JSON.parse(payload); } catch { throw new AuthError("bad_request", "payload is not JSON"); }
  if (p.app !== "ME Ticket" || Number(p.chainId) !== config.chainId) {
    throw new AuthError("wrong_domain", "request is for another app or chain");
  }
  if (!ethers.isAddress(p.contract)) throw new AuthError("bad_request", "contract address required");
  const t = now() / 1000;
  if (!(p.expires > t && p.expires - t <= config.requestTtlSec)) throw new AuthError("expired", "request expired");
  if (typeof p.nonce !== "string" || p.nonce.length < 16) throw new AuthError("bad_request", "nonce required");
  const nonceKey = `${signer}:${p.nonce}`;
  if (nonces.has(nonceKey)) throw new AuthError("replayed", "request already used");

  const meid = await fetchMeIdImpl(signer);
  if (!meid) throw new AuthError("no_me_id", "no ME ID for this address");
  if (meid.status !== "DID_STATUS_ACTIVE") throw new AuthError("me_id_inactive", "ME ID is not active");
  if (meid.address !== signer) throw new AuthError("key_mismatch", "ME ID belongs to another address");
  const minimum = config.kycMinimum[p.contract.toLowerCase()] ?? 1;
  if (meid.level < minimum) throw new AuthError("kyc_level", `ME ID level ${minimum} required`);

  // consume only after every check passed; atomic, so a concurrent replay loses
  if (!nonces.add(nonceKey)) throw new AuthError("replayed", "request already used");
  return {
    request: p, signer, did: meid.did, kycLevel: meid.kycLevel,
    meId: meIdOfDid(meid.did), wallet: walletOfPubkey(pubkey),
  };
}
