import test from "node:test";
import assert from "node:assert/strict";
import { PasskeyStore, SessionStore } from "../src/store.js";
import { createPasskeys } from "../src/passkeys.js";

const config = { rpId: "localhost", passkeyOrigins: ["http://localhost:5173"], sessionTtlSec: 60 };
const session = { signer: "me1abc", wallet: "0x" + "11".repeat(20), did: "123", meId: "0x" + "ab".repeat(32), kycLevel: "KYC_LEVEL_TWO" };
const clientData = (challenge) => Buffer.from(JSON.stringify({ type: "webauthn.get", challenge, origin: "http://localhost:5173" })).toString("base64url");

test("passkey challenges are one-time and bound to their kind and ME ID", () => {
  const store = new PasskeyStore(null);
  store.challenge("c1", "register", session.meId);
  assert.equal(store.consume("c1", "login"), null);
  assert.deepEqual(store.consume("c1", "register"), { meId: session.meId });
  assert.equal(store.consume("c1", "register"), null);
  store.challenge("c2", "login", null, -1);
  assert.equal(store.consume("c2", "login"), null);
});

test("passkey store keeps credentials per ME ID; only the owner can delete", () => {
  const store = new PasskeyStore(null);
  store.add({ id: "cred-1", publicKey: "pk", counter: 0, transports: ["internal"] }, session);
  assert.equal(store.get("cred-1").me_id, session.meId);
  assert.equal(store.list(session.meId).length, 1);
  assert.equal(store.remove("cred-1", "0xother"), false);
  assert.equal(store.remove("cred-1", session.meId), true);
  assert.equal(store.get("cred-1"), null);
});

test("passkey options and login rejections", async () => {
  const store = new PasskeyStore(null);
  const pk = createPasskeys({ config, store, sessions: new SessionStore(null), fetchMeIdImpl: async () => null });
  const reg = await pk.registerOptions(session);
  assert.equal(reg.rp.id, "localhost");
  assert.equal(reg.authenticatorSelection.userVerification, "required");
  const login = await pk.loginOptions();
  await assert.rejects(pk.loginVerify({ id: "nope", response: { clientDataJSON: clientData(login.challenge) } }), { code: "unknown_passkey" });
  store.add({ id: "cred-2", publicKey: "pk", counter: 0 }, session);
  await assert.rejects(pk.loginVerify({ id: "cred-2", response: { clientDataJSON: clientData("never-issued") } }), { code: "expired" });
  await assert.rejects(pk.registerVerify(session, { id: "x", response: { clientDataJSON: clientData("never-issued") } }), { code: "expired" });
});
