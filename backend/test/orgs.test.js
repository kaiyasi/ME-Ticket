import test from "node:test";
import assert from "node:assert/strict";
import { ethers } from "ethers";
import { createOrgs, walletMessage } from "../src/orgs.js";

const A = { did: "1001", meId: "0x" + "a".repeat(64) };
const B = { did: "1002", meId: "0x" + "b".repeat(64) };
const C = { did: "1003", meId: "0x" + "c".repeat(64) };
const w = ethers.Wallet.createRandom();
const ts = () => Math.floor(Date.now() / 1000);
const make = (calls = []) => createOrgs({ dir: null, relayerAddress: "0xRelayer", ownerOf: async () => w.address, checkIn: async (...a) => { calls.push(a); return "0xtx"; } });
const sign = async (name, s) => { const t = ts(); return { name, wallet: w.address, ts: t, signature: await w.signMessage(walletMessage(name, s.did, t)) }; };

test("create needs a signature from the wallet; wallet is unique", async () => {
  const o = make();
  await assert.rejects(async () => o.create({ name: "X", wallet: w.address, ts: ts(), signature: "0x00" }, A), { code: "bad_signature" });
  const org = o.create(await sign("聲光工作室", A), A);
  assert.equal(org.role, "owner");
  assert.deepEqual(o.list(A).map((x) => x.name), ["聲光工作室"]);
  await assert.rejects(async () => o.create(await sign("Other", B), B), { code: "wallet_taken" });
});

test("invites, roles, permissions, last owner, staff check-in", async () => {
  const calls = [];
  const o = make(calls);
  const org = o.create(await sign("Org", A), A);
  const inv = o.invite(org.id, { role: "admin" }, A);
  assert.deepEqual(o.preview(inv.token).role, "admin");
  o.accept(inv.token, B);
  assert.throws(() => o.accept(inv.token, C), { code: "invite_invalid" });
  assert.throws(() => o.invite(org.id, { role: "admin" }, B), { code: "forbidden" });
  const st = o.invite(org.id, { role: "staff" }, B);
  o.accept(st.token, C);
  assert.equal(o.get(org.id, C).members, undefined);
  assert.equal(o.get(org.id, B).members.length, 3);
  assert.throws(() => o.update(org.id, { name: "N" }, B), { code: "forbidden" });
  assert.throws(() => o.setRole(org.id, A.did, "admin", A), { code: "last_owner" });
  assert.throws(() => o.remove(org.id, A.did, A), { code: "last_owner" });
  const r = await o.checkin(org.id, { event: w.address, tokenId: 3, meId: "0x" + "d".repeat(64) }, C);
  assert.equal(r.txHash, "0xtx"); assert.equal(calls.length, 1);
  o.setRole(org.id, C.did, "viewer", A);
  await assert.rejects(o.checkin(org.id, { event: w.address, tokenId: 3, meId: "0x" + "d".repeat(64) }, C), { code: "forbidden" });
  o.remove(org.id, C.did, B);
  assert.throws(() => o.get(org.id, C), { code: "forbidden" });
});
