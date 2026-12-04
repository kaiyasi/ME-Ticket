import { test } from "node:test";
import assert from "node:assert/strict";
import { ethers } from "ethers";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { ProfileStore } from "../src/store.js";

test("organizer profiles are stored per address", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "me-ticket-profile-"));
  try {
    const s = new ProfileStore(dir);
    const a = ethers.Wallet.createRandom().address;
    assert.equal(s.get(a), null);
    s.set(a, { name: "ME Live", contact: "Kai", email: "a@b.c", phone: "", payout: "", note: "" });
    assert.equal(s.get(a).name, "ME Live");
    s.set(a, { name: "ME Live 2", contact: "Kai", email: "a@b.c", phone: "", payout: "", note: "" });
    assert.equal(s.get(a).name, "ME Live 2");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

import { createService } from "../src/service.js";

test("organizer profile: a signature from the organizer address is required", async () => {
  const wallet = ethers.Wallet.createRandom();
  const service = createService({ dataDir: null, registryAddress: ethers.ZeroAddress }, { signer: wallet });
  const profile = { name: "ME Live", contact: "Kai", email: "a@b.c", phone: "0912", payout: "", note: "" };
  const ts = Math.floor(Date.now() / 1000);
  const message = `ME Ticket organizer profile\n${wallet.address}\n${ts}\n${JSON.stringify(profile)}`;
  const signature = await wallet.signMessage(message);
  const saved = await service.saveProfile({ address: wallet.address, ts, signature, profile });
  assert.equal(saved.name, "ME Live");
  assert.equal(service.getProfile(wallet.address).contact, "Kai");
  const other = ethers.Wallet.createRandom();
  await assert.rejects(service.saveProfile({ address: other.address, ts, signature, profile }), { code: "bad_signature" });
});
