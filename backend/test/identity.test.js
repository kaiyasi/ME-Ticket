import { test } from "node:test";
import assert from "node:assert/strict";
import { verifyAdr036 } from "../src/adr036.js";
import { resolveIdentity, meIdOfDid } from "../src/identity.js";
import { PersistentSet } from "../src/store.js";
import { fakeMePass, kycFor, nonce } from "./helpers.js";

const CONTRACT = "0x" + "11".repeat(20);
const config = { chainId: 400, bech32Prefix: "me", requestTtlSec: 300, kycMinimum: {} };
const req = (extra = {}) => ({ app: "ME Ticket", chainId: 400, contract: CONTRACT, action: "register",
  args: {}, nonce: nonce(), expires: Math.floor(Date.now() / 1000) + 120, ...extra });

test("ADR-036: valid signature verifies (ME eth-style and cosmos keys); tampering does not", async () => {
  const c = await fakeMePass("cosmos");
  const cs = await c.sign(req());
  assert.equal(await verifyAdr036({ ...cs, data: cs.payload }), true);
  const a = await fakeMePass(), b = await fakeMePass();
  const s = await a.sign(req());
  assert.equal(await verifyAdr036({ ...s, data: s.payload }), true);
  assert.equal(await verifyAdr036({ ...s, data: s.payload.replace("register", "checkIn") }), false);
  assert.equal(await verifyAdr036({ ...s, signer: b.signer, data: s.payload }), false);
});

test("identity: ME ID from the DID, nonce single-use, key must match the DID", async () => {
  const a = await fakeMePass(), b = await fakeMePass();
  const deps = { config, nonces: new PersistentSet(null, "n"), fetchMeIdImpl: kycFor([{ pass: a, did: "111" }]) };
  const s = await a.sign(req());
  const id = await resolveIdentity(s, deps);
  assert.equal(id.meId, meIdOfDid("111"));
  await assert.rejects(resolveIdentity(s, deps), { code: "replayed" });
  // the KYC answer is for another address (e.g. a stale or wrong lookup)
  const kyc = async () => ({ did: "222", address: a.signer, status: "DID_STATUS_ACTIVE", level: 2 });
  await assert.rejects(resolveIdentity(await b.sign(req()), { ...deps, fetchMeIdImpl: kyc }), { code: "key_mismatch" });
});

test("identity: no ME ID, expired request, wrong chain, KYC level too low", async () => {
  const a = await fakeMePass();
  const base = { config, nonces: new PersistentSet(null, "n") };
  await assert.rejects(resolveIdentity(await a.sign(req()), { ...base, fetchMeIdImpl: async () => null }), { code: "no_me_id" });
  const ok = kycFor([{ pass: a, did: "1", kycLevel: "KYC_LEVEL_ONE" }]);
  await assert.rejects(resolveIdentity(await a.sign(req({ expires: 1 })), { ...base, fetchMeIdImpl: ok }), { code: "expired" });
  await assert.rejects(resolveIdentity(await a.sign(req({ chainId: 1 })), { ...base, fetchMeIdImpl: ok }), { code: "wrong_domain" });
  const strict = { ...config, kycMinimum: { [CONTRACT]: 2 } };
  await assert.rejects(resolveIdentity(await a.sign(req()), { ...base, config: strict, fetchMeIdImpl: ok }), { code: "kyc_level" });
});
