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

test("profile: validation, public view hides private fields, delete", async () => {
  const o = make();
  const org = o.create(await sign("Org2", A), A);
  assert.throws(() => o.update(org.id, { profile: { taxId: "12" } }, A), { code: "bad_request" });
  assert.throws(() => o.update(org.id, { profile: { website: "http://x.com" } }, A), { code: "bad_request" });
  assert.throws(() => o.update(org.id, { profile: { logo: "data:image/gif;base64,AAAA" } }, A), { code: "bad_request" });
  o.update(org.id, { profile: { website: "https://org.tw", taxId: "12345678", supportEmail: "help@org.tw", logo: "data:image/png;base64,iVBORw0KGgo=" } }, A);
  o.update(org.id, { profile: { supportPhone: "02-1234" } }, A);
  const pub = o.publicByWallet(w.address);
  assert.equal(pub.profile.website, "https://org.tw");
  assert.equal(pub.profile.supportPhone, "02-1234");
  assert.equal(pub.profile.taxId, undefined);
  assert.equal(o.get(org.id, A).org.profile.taxId, "12345678");
  assert.throws(() => o.destroy(org.id, { confirm: "nope" }, A), { code: "bad_request" });
  o.destroy(org.id, { confirm: "Org2" }, A);
  assert.throws(() => o.publicById(org.id), { code: "not_found" });
});
