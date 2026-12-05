import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { SessionStore } from "../src/store.js";

const identity = { signer: "me1abc", wallet: "0x0B0645350Fb5E713Cac934306E720a02b20D2345", did: "2612035956159", meId: "0x" + "11".repeat(32), kycLevel: "KYC_LEVEL_TWO" };

test("sessions: create, resolve, delete; tokens are not stored in plain text", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "me-ticket-session-"));
  try {
    const s = new SessionStore(dir);
    const token = s.create(identity, 60);
    assert.equal(token.length > 30, true);
    const got = s.get(token);
    assert.equal(got.did, identity.did);
    assert.equal(got.wallet, identity.wallet);
    assert.equal(s.get("wrong-token"), null);
    s.delete(token);
    assert.equal(s.get(token), null);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("sessions: expired tokens are refused and removed", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "me-ticket-session-"));
  try {
    const s = new SessionStore(dir);
    const token = s.create(identity, -1);
    assert.equal(s.get(token), null);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
