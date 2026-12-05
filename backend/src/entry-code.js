// Rotating entry code: the fan's page shows a QR of a code the relayer signed
// a moment ago, so a screenshot stops working within a minute.
//   METICKET1.<did>.<unix seconds>.<hmac, 22 chars base64url>
import { createHmac, timingSafeEqual } from "node:crypto";

export const ENTRY_TTL_SEC = 60;
const RE = /^METICKET1\.(\d{6,20})\.(\d{10})\.([A-Za-z0-9_-]{22})$/;
const mac = (secret, did, ts) => createHmac("sha256", secret).update(`me-entry:${did}.${ts}`).digest("base64url").slice(0, 22);

export function issueEntryCode(secret, did, now = Math.floor(Date.now() / 1000)) {
  if (!secret) throw new Error("entry secret not configured");
  return { code: `METICKET1.${did}.${now}.${mac(secret, did, now)}`, expiresAt: now + ENTRY_TTL_SEC };
}

/** null when the text is not an entry code; throws when it is one but bad. */
export function readEntryCode(secret, text, now = Math.floor(Date.now() / 1000)) {
  const m = RE.exec(String(text ?? "").trim());
  if (!m) return null;
  const [, did, ts, sig] = m;
  const want = Buffer.from(mac(secret, did, ts));
  const got = Buffer.from(sig);
  if (!secret || want.length !== got.length || !timingSafeEqual(want, got)) return { error: "entry_code_invalid" };
  const age = now - Number(ts);
  if (age > ENTRY_TTL_SEC || age < -30) return { error: "entry_code_expired" };
  return { did };
}
