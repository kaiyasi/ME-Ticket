import test from "node:test";
import assert from "node:assert/strict";
import { parseScan, identifyAtDoor } from "../src/door.js";
import { meIdOfDid } from "../src/identity.js";

const ME1 = "me1dvlwggzc8kgm5ltttq68pxjdu23sju6upj2g57";

test("parseScan reads me1 / 0x / DID from a ME Pass code", () => {
  assert.deepEqual(parseScan(ME1), { address: ME1 });
  assert.deepEqual(parseScan(`mepass://pay?to=${ME1}&amount=0`), { address: ME1 });
  assert.equal(parseScan("0x0B0645000000000000000000000000000000d2345".slice(0, 42)).address.startsWith("me1"), true);
  assert.deepEqual(parseScan("DID:2612035956159"), { did: "2612035956159" });
  assert.equal(parseScan("hello"), null);
});

test("identifyAtDoor resolves the ME ID through KYC", async () => {
  const out = await identifyAtDoor(ME1, async (a) => ({ did: "123456789", address: a, status: "DID_STATUS_ACTIVE", kycLevel: "KYC_LEVEL_TWO" }));
  assert.equal(out.meId, meIdOfDid("123456789"));
  assert.equal(out.kycLevel, "KYC_LEVEL_TWO");
  await assert.rejects(identifyAtDoor(ME1, async () => null), { code: "no_me_id" });
  await assert.rejects(identifyAtDoor("nope"), { code: "bad_request" });
});
