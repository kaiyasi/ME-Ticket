// Passkey (WebAuthn) quick login. A fan first signs in once with their ME
// Pass key (ADR-036), then binds this device's passkey to that verified ME
// ID. Later the passkey alone issues the same session cookie; the ME ID's
// KYC status is looked up again on every passkey login.
import {
  generateRegistrationOptions, verifyRegistrationResponse,
  generateAuthenticationOptions, verifyAuthenticationResponse,
} from "@simplewebauthn/server";
import { AuthError } from "./identity.js";
import { fetchMeId } from "./kyc.js";

const b64url = (buf) => Buffer.from(buf).toString("base64url");
const challengeOf = (response) => {
  try { return JSON.parse(Buffer.from(response.response.clientDataJSON, "base64url").toString("utf8")).challenge; }
  catch { throw new AuthError("bad_request", "clientDataJSON"); }
};

export function createPasskeys({ config, store, sessions, fetchMeIdImpl = fetchMeId }) {
  const rpID = config.rpId;
  const origins = config.passkeyOrigins;

  async function registerOptions(session) {
    const existing = store.list(session.meId);
    const opts = await generateRegistrationOptions({
      rpName: "ME Ticket", rpID,
      userName: `ME ID ${session.did}`, userDisplayName: `ME ID ${session.did}`,
      userID: Buffer.from(session.meId.slice(2), "hex"),
      attestationType: "none",
      excludeCredentials: existing.map((c) => ({ id: c.id, transports: c.transports })),
      authenticatorSelection: { residentKey: "required", userVerification: "required" },
    });
    store.challenge(opts.challenge, "register", session.meId);
    return opts;
  }

  async function registerVerify(session, response) {
    const ch = store.consume(challengeOf(response), "register");
    if (!ch || ch.meId !== session.meId) throw new AuthError("expired", "passkey challenge expired");
    let v;
    try {
      v = await verifyRegistrationResponse({ response, expectedChallenge: () => true, expectedOrigin: origins, expectedRPID: rpID, requireUserVerification: true });
    } catch (e) { throw new AuthError("bad_signature", `passkey registration failed: ${e.message}`); }
    if (!v.verified) throw new AuthError("bad_signature", "passkey registration not verified");
    const c = v.registrationInfo.credential;
    store.add({ id: c.id, publicKey: b64url(c.publicKey), counter: c.counter, transports: response.response.transports ?? c.transports }, session);
    return { id: c.id };
  }

  async function loginOptions() {
    const opts = await generateAuthenticationOptions({ rpID, userVerification: "required" });
    store.challenge(opts.challenge, "login", null);
    return opts;
  }

  async function loginVerify(response) {
    const cred = store.get(response?.id);
    if (!cred) throw new AuthError("unknown_passkey", "this passkey is not registered");
    if (!store.consume(challengeOf(response), "login")) throw new AuthError("expired", "passkey challenge expired");
    let v;
    try {
      v = await verifyAuthenticationResponse({
        response, expectedChallenge: () => true, expectedOrigin: origins, expectedRPID: rpID, requireUserVerification: true,
        credential: { id: cred.id, publicKey: Buffer.from(cred.public_key, "base64url"), counter: cred.counter, transports: cred.transports },
      });
    } catch (e) { throw new AuthError("bad_signature", `passkey login failed: ${e.message}`); }
    if (!v.verified) throw new AuthError("bad_signature", "passkey not verified");
    store.used(cred.id, v.authenticationInfo.newCounter);
    // KYC can change: check the ME ID is still active before issuing a session.
    let kycLevel = cred.kyc;
    const meid = await fetchMeIdImpl(cred.signer).catch(() => null);
    if (meid) {
      if (meid.status !== "DID_STATUS_ACTIVE") throw new AuthError("me_id_inactive", "ME ID is not active");
      kycLevel = meid.kycLevel;
    }
    const id = { signer: cred.signer, wallet: cred.wallet, did: cred.did, meId: cred.me_id, kycLevel };
    const token = sessions.create(id, config.sessionTtlSec);
    return { token, ...id };
  }

  return {
    registerOptions, registerVerify, loginOptions, loginVerify,
    list: (session) => store.list(session.meId),
    remove: (session, credId) => store.remove(credId, session.meId),
  };
}
