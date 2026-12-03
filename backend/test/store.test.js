import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { PersistentSet } from "../src/store.js";

test("store: add is single-use and survives a restart (same database file)", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "relayer-"));
  const a = new PersistentSet(dir, "used-payments");
  assert.equal(a.add("TX1"), true);
  assert.equal(a.add("TX1"), false);
  const b = new PersistentSet(dir, "used-payments"); // e.g. after a restart
  assert.equal(b.has("TX1"), true);
  assert.equal(b.add("TX1"), false);
  assert.equal(new PersistentSet(dir, "used-nonces").has("TX1"), false); // kinds are separate
});
