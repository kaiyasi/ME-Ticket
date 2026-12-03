// The frontend builds the exact text the fan signs; the backend must
// accept it as is (same fields, same chain, valid expiry).
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildPayload } from "../../frontend/src/relayer.js";
import { resolveIdentity, meIdOfDid } from "../src/identity.js";
import { PersistentSet } from "../src/store.js";
import { fakeMePass, kycFor } from "./helpers.js";

test("frontend payload is accepted by the relayer's identity check", async () => {
  const fan = await fakeMePass();
  const payload = buildPayload({ contract: "0x" + "11".repeat(20), action: "register", args: { bundle: 0 } });
  const s = await fan.sign(JSON.parse(payload));
  assert.equal(s.payload, payload); // field order preserved: signs the same text
  const id = await resolveIdentity(s, {
    config: { chainId: 400, bech32Prefix: "me", requestTtlSec: 300, kycMinimum: {} },
    nonces: new PersistentSet(null, "n"), fetchMeIdImpl: kycFor([{ pass: fan, did: "42" }]),
  });
  assert.equal(id.meId, meIdOfDid("42"));
});
