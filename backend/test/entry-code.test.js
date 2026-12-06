import test from "node:test";
import assert from "node:assert/strict";
import { issueEntryCode, readEntryCode } from "../src/entry-code.js";
import { identifyAtDoor } from "../src/door.js";

const S = "test-secret";
test("fresh code reads back the DID", () => {
  const { code } = issueEntryCode(S, "2612035956159", 1_800_000_000);
  assert.deepEqual(readEntryCode(S, code, 1_800_000_030), { did: "2612035956159" });
});
test("expired, forged and foreign codes are rejected", () => {
  const { code } = issueEntryCode(S, "2612035956159", 1_800_000_000);
  assert.equal(readEntryCode(S, code, 1_800_000_061).error, "entry_code_expired");
  assert.equal(readEntryCode("other", code, 1_800_000_010).error, "entry_code_invalid");
  assert.equal(readEntryCode(S, code.replace("2612035956159", "2612035956158"), 1_800_000_010).error, "entry_code_invalid");
  assert.equal(readEntryCode(S, "me1abc"), null);
});
test("door accepts a fresh entry code without KYC lookup", async () => {
  const { code } = issueEntryCode(S, "2612035956159");
  const out = await identifyAtDoor(code, () => { throw new Error("no lookup"); }, S, async () => null);
  assert.equal(out.did, "2612035956159");
  assert.equal(out.dynamic, true);
  await assert.rejects(identifyAtDoor(code, undefined, "wrong"), /入場碼無效/);
});
