// ME Ticket relayer HTTP API.
//   POST /api/login           signed request -> session cookie (HttpOnly)
//   POST /api/logout          clears the session
//   GET  /api/session         { did, meId, wallet, kycLevel } or 401
//   POST /api/whoami          signed request -> ME ID, wallet (no session)
//   POST /api/deposit         session or signed -> this fan's payment address
//   POST /api/deposit/check   session or signed -> { paid, balanceWei }
//   POST /api/relay           session or signed -> tx hash
// payload (signed) is the exact JSON the fan signs in ME Pass (ADR-036):
//   {"app":"ME Ticket","chainId":400,"contract":"0x..","action":"register",
//    "args":{},"nonce":"<random>","expires":<unix seconds>}
import http from "node:http";
import { ethers } from "ethers";
import { meProvider } from "./provider.js";
import { config } from "./config.js";
import { createService } from "./service.js";
import { AuthError } from "./identity.js";
import { identifyAtDoor } from "./door.js";
import { UpstreamError } from "./net.js";

for (const k of ["relayerKey", "relayAddress", "registryAddress", "treasuryAddress"]) {
  if (!config[k]) { console.error(`missing config: ${k}`); process.exit(1); }
}
const provider = meProvider(config.evmRpc, config.chainId);
const signer = new ethers.NonceManager(new ethers.Wallet(config.relayerKey, provider));
const service = createService(config, { signer });

const COOKIE = "me_session";
const MAX_BODY = 64 * 1024;
const secureCookie = process.env.ME_COOKIE_SECURE === "1";

function cookies(req) {
  const out = {};
  for (const part of String(req.headers.cookie ?? "").split(";")) {
    const i = part.indexOf("=");
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}
const sessionCookie = (token) =>
  `${COOKIE}=${encodeURIComponent(token)}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${config.sessionTtlSec}${secureCookie ? "; Secure" : ""}`;
const clearCookie = () => `${COOKIE}=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0${secureCookie ? "; Secure" : ""}`;

const send = (res, code, obj, headers = {}) => {
  res.writeHead(code, { "content-type": "application/json", "cache-control": "no-store", ...headers });
  res.end(JSON.stringify(obj));
};
// Same-origin check for cookie-authenticated writes (CORS is not used by the app).
function sameOrigin(req) {
  const o = req.headers.origin;
  if (!o) return true;
  if (config.allowedOrigin) return o === config.allowedOrigin;
  try { return new URL(o).host === (req.headers["x-forwarded-host"] ?? req.headers.host); } catch { return false; }
}
let queue = Promise.resolve(); // one relayed tx at a time: nonces stay ordered

http.createServer(async (req, res) => {
  if (req.method === "OPTIONS") return send(res, 204, {});
  if (req.method === "GET" && req.url === "/health") return send(res, 200, { ok: true, chainId: config.chainId });
  if (req.method === "GET" && req.url === "/api/session") {
    const session = service.sessionOf(cookies(req)[COOKIE]);
    if (!session) return send(res, 401, { error: "session_expired" });
    return send(res, 200, { did: session.did, meId: session.meId, wallet: session.wallet, kycLevel: session.kycLevel, signer: session.signer });
  }
  if (req.url.startsWith("/api/organizer/profile")) {
    if (!sameOrigin(req)) return send(res, 403, { error: "cross_origin" });
    try {
      if (req.method === "GET") {
        const address = new URL(req.url, "http://local").searchParams.get("address");
        return send(res, 200, { profile: service.getProfile(address) });
      }
      if (req.method === "PUT") {
        let raw = "";
        for await (const chunk of req) {
          raw += chunk;
          if (raw.length > MAX_BODY) return send(res, 413, { error: "too_large" });
        }
        let body;
        try { body = JSON.parse(raw); } catch { return send(res, 400, { error: "bad_request" }); }
        return send(res, 200, { profile: await service.saveProfile(body) });
      }
      if (req.method === "POST" && req.url === "/api/organizer/profile/read") {
        let raw = "";
        for await (const chunk of req) {
          raw += chunk;
          if (raw.length > MAX_BODY) return send(res, 413, { error: "too_large" });
        }
        let body;
        try { body = JSON.parse(raw); } catch { return send(res, 400, { error: "bad_request" }); }
        return send(res, 200, { profile: service.readOwnProfile(body) });
      }
      return send(res, 405, { error: "method_not_allowed" });
    } catch (e) {
      if (e instanceof AuthError) return send(res, 400, { error: e.code, message: e.message });
      console.error(e);
      return send(res, 500, { error: "server_error" });
    }
  }
  if (req.method === "POST" && req.url === "/api/door/identify") {
    if (!sameOrigin(req)) return send(res, 403, { error: "cross_origin" });
    let raw = "";
    for await (const chunk of req) {
      raw += chunk;
      if (raw.length > 4096) return send(res, 413, { error: "too_large" });
    }
    try {
      const body = JSON.parse(raw || "{}");
      return send(res, 200, await identifyAtDoor(body.text));
    } catch (e) {
      if (e instanceof AuthError) return send(res, 400, { error: e.code, message: e.message });
      if (e instanceof SyntaxError) return send(res, 400, { error: "bad_request" });
      console.error(e);
      return send(res, 502, { error: "kyc_unreachable" });
    }
  }
  if (req.method === "POST" && req.url.startsWith("/api/passkey/")) {
    if (!sameOrigin(req)) return send(res, 403, { error: "cross_origin" });
    if (req.headers["x-me-ticket"] !== "1") return send(res, 403, { error: "csrf_header" });
    let raw = "";
    for await (const chunk of req) {
      raw += chunk;
      if (raw.length > MAX_BODY) return send(res, 413, { error: "too_large" });
    }
    let body;
    try { body = raw ? JSON.parse(raw) : {}; } catch { return send(res, 400, { error: "bad_request" }); }
    const pk = service.passkeys;
    const session = service.sessionOf(cookies(req)[COOKIE]);
    const needSession = () => { if (!session) throw new AuthError("session_expired", "sign in first"); return session; };
    try {
      switch (req.url) {
        case "/api/passkey/login/options": return send(res, 200, await pk.loginOptions());
        case "/api/passkey/login/verify": {
          const out = await pk.loginVerify(body.response);
          return send(res, 200, { did: out.did, meId: out.meId, wallet: out.wallet, kycLevel: out.kycLevel, signer: out.signer }, { "set-cookie": sessionCookie(out.token) });
        }
        case "/api/passkey/register/options": return send(res, 200, await pk.registerOptions(needSession()));
        case "/api/passkey/register/verify": return send(res, 200, await pk.registerVerify(needSession(), body.response));
        case "/api/passkey/list": return send(res, 200, { passkeys: pk.list(needSession()) });
        case "/api/passkey/delete": return send(res, 200, { removed: pk.remove(needSession(), String(body.id ?? "")) });
        default: return send(res, 404, { error: "not_found" });
      }
    } catch (e) {
      if (e instanceof AuthError) return send(res, e.code === "session_expired" ? 401 : 400, { error: e.code, message: e.message });
      console.error(e);
      return send(res, 500, { error: "server_error" });
    }
  }
  if (req.method !== "POST" || !["/api/relay", "/api/whoami", "/api/login", "/api/logout", "/api/deposit", "/api/deposit/check"].includes(req.url)) {
    return send(res, 404, { error: "not_found" });
  }
  let raw = "";
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > MAX_BODY) return send(res, 413, { error: "too_large" });
  }
  let body;
  try { body = raw ? JSON.parse(raw) : {}; } catch { return send(res, 400, { error: "bad_request" }); }

  const token = cookies(req)[COOKIE];
  const session = token ? service.sessionOf(token) : null;
  // Cookie-authenticated writes need the app header and must be same-origin.
  if (session && !sameOrigin(req)) return send(res, 403, { error: "cross_origin" });
  if (session && req.url !== "/api/logout" && req.headers["x-me-ticket"] !== "1") return send(res, 403, { error: "csrf_header" });

  try {
    if (req.url === "/api/login") {
      const out = await service.login(body);
      return send(res, 200, { did: out.did, meId: out.meId, wallet: out.wallet, kycLevel: out.kycLevel, signer: out.signer }, { "set-cookie": sessionCookie(out.token) });
    }
    if (req.url === "/api/logout") {
      service.logout(token);
      return send(res, 200, { ok: true }, { "set-cookie": clearCookie() });
    }
    if (req.url === "/api/whoami") return send(res, 200, await service.whoami(body));
    if (!session) return send(res, 401, { error: "session_expired" });
    if (req.url === "/api/deposit") return send(res, 200, await service.depositInfo(body, session));
    if (req.url === "/api/deposit/check") return send(res, 200, await service.checkDeposit(body, session));
    const out = await (queue = queue.catch(() => {}).then(() => service.handle(body, session)));
    send(res, 200, out);
  } catch (e) {
    if (e instanceof AuthError) return send(res, 400, { error: e.code, message: e.message });
    if (e instanceof UpstreamError) { console.error(e.message); return send(res, 503, { error: "upstream", message: e.message }); }
    console.error(e);
    send(res, 502, { error: "chain_error", message: e.shortMessage ?? "transaction failed" });
  }
}).listen(config.port, () => console.log(`ME Ticket relayer on :${config.port}`));
