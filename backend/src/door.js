// Door check: turn what the staff scanned from a fan's ME Pass (a me1…
// address, a 0x address or a DID number) into the fan's ME ID.
import { ethers } from "ethers";
import { toBech32 } from "@cosmjs/encoding";
import { AuthError, meIdOfDid } from "./identity.js";
import { fetchMeId } from "./kyc.js";
import { readEntryCode } from "./entry-code.js";

export function parseScan(text) {
  const t = String(text ?? "").trim();
  const me1 = /\b(me1[02-9ac-hj-np-z]{38})\b/.exec(t)?.[1];
  if (me1) return { address: me1 };
  const hex = /\b(0x[0-9a-fA-F]{40})\b/.exec(t)?.[1];
  if (hex) return { address: toBech32("me", ethers.getBytes(hex)) };
  const did = /(?:did[:=\s]*)?\b(\d{6,20})\b/i.exec(t)?.[1];
  if (did) return { did };
  return null;
}

export async function identifyAtDoor(text, fetchMeIdImpl = fetchMeId, entrySecret = "") {
  const entry = readEntryCode(entrySecret, text);
  if (entry?.error) throw new AuthError(entry.error, entry.error === "entry_code_expired" ? "入場碼已過期，請對方重新整理" : "入場碼無效");
  if (entry) return { did: entry.did, meId: meIdOfDid(entry.did), kycLevel: null, status: null, address: null, dynamic: true };
  const p = parseScan(text);
  if (!p) throw new AuthError("bad_request", "not a ME Pass code");
  if (p.did) return { did: p.did, meId: meIdOfDid(p.did), kycLevel: null, status: null, address: null };
  const info = await fetchMeIdImpl(p.address);
  if (!info) throw new AuthError("no_me_id", "no ME ID for this address");
  return { did: info.did, meId: meIdOfDid(info.did), kycLevel: info.kycLevel, status: info.status, address: info.address };
}
