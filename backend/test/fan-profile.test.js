import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { FanProfileStore } from "../src/store.js";
import { cleanFanProfile, AVATAR_MAX } from "../src/fan-profile.js";

test("fan profile: fields are trimmed, limited and unknown keys dropped", () => {
  const p = cleanFanProfile({ name: "  小明\n ".padEnd(40, "x"), bio: "hi", genres: ["concert", "nope", "concert"], evil: 1, notify: "yes" });
  assert.equal(p.name.length, 24);
  assert.deepEqual(p.genres, ["concert"]);
  assert.equal(p.notify, false);
  assert.equal("evil" in p, false);
});

test("fan profile: bad email and bad avatar are refused", () => {
  assert.throws(() => cleanFanProfile({ email: "nope" }), /email/);
  assert.throws(() => cleanFanProfile({ avatar: "data:image/svg+xml;base64,PHN2Zz4=" }), /avatar/);
  assert.throws(() => cleanFanProfile({ avatar: `data:image/png;base64,${"A".repeat(AVATAR_MAX)}` }), /avatar/);
  assert.equal(cleanFanProfile({ avatar: "data:image/webp;base64,UklGRg==" }).avatar, "data:image/webp;base64,UklGRg==");
});

test("fan profile: stored per ME ID", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "relayer-"));
  const s = new FanProfileStore(dir);
  assert.equal(s.get("0xAB"), null);
  s.set("0xAB", { name: "A" });
  assert.equal(new FanProfileStore(dir).get("0xab").name, "A");
  assert.equal(s.get("0xcd"), null);
});
