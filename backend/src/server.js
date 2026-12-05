// ME Ticket relayer HTTP API.
//   POST /api/login           signed request -> session cookie (HttpOnly)
//   POST /api/logout          clears the session
//   GET  /api/session         { did, meId, wallet, kycLevel } or 401
//   GET|PUT /api/me/profile   the signed-in fan's profile (name, avatar, …)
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
import { issueEntryCode } from "./entry-code.js";
import { createNotifier, healthWatch } from "./notify.js";
import { createOrgs } from "./orgs.js";
import { UpstreamError } from "./net.js";
import { createLimiter, LIMITS, bucketOf, clientIp } from "./ratelimit.js";

const limiter = createLimiter();

for (const k of ["relayerKey", "relayAddress", "registryAddress", "treasuryAddress"]) {
  if (!config[k]) { console.error(`missing config: ${k}`); process.exit(1); }
}
const provider = meProvider(config.evmRpc, config.chainId);
const signer = new ethers.NonceManager(new ethers.Wallet(config.relayerKey, provider));
const service = createService(config, { signer });
const OWNER_ABI = ["function owner() view returns (address)", "function checkIn(uint256 tokenId, bytes32 meId)"];
let relayerAddress = "";
signer.getAddress().then((a) => { relayerAddress = a; });
const orgs = createOrgs({
  dir: config.dataDir,
  relayerAddress: () => relayerAddress,
  ownerOf: (event) => new ethers.Contract(event, OWNER_ABI, provider).owner(),
  checkIn: async (event, tokenId, meId) => {
    const tx = await (queue = queue.catch(() => {}).then(() => new ethers.Contract(event, OWNER_ABI, signer).checkIn(tokenId, meId)));
    await tx.wait();
    return tx.hash;
  },
});

const COOKIE = "me_session";
const MAX_BODY = 1536 * 1024; // org logo + cover as data URLs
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
let deepCache = { at: 0, body: {} };
// Deep check for monitors: no amounts or addresses, only pass/fail flags.
async function deepHealth() {
  if (Date.now() - deepCache.at < 30_000) return deepCache.body;
  const check = async (fn) => { try { return await Promise.race([fn(), new Promise((_, r) => setTimeout(() => r(new Error("timeout")), 8000))]); } catch { return false; } };
  const [chain, relayerFunded, kyc] = await Promise.all([
    check(async () => (await provider.getBlockNumber()) > 0),
    check(async () => (await provider.getBalance(await signer.getAddress())) >= config.relayerFloorWei * 5n),
    check(async () => (await fetch(`${config.cosmosRest}/cosmos/base/tendermint/v1beta1/node_info`)).ok),
  ]);
  deepCache = { at: Date.now(), body: { ok: chain && relayerFunded && kyc, chain, relayerFunded, kyc } };
  return deepCache.body;
}
const notifier = createNotifier();
if (notifier.channels.length) {
  const watch = healthWatch(notifier, process.env.NEXT_PUBLIC_BRAND_NAME ?? "ME Ticket");
  setInterval(() => { deepHealth().then(watch).catch((e) => console.error("watch:", e.message)); }, 5 * 60_000).unref();
  console.log("notify channels:", notifier.channels.join(", "));
}
let queue = Promise.resolve(); // one relayed tx at a time: nonces stay ordered

http.createServer(async (req, res) => {
  if (req.method === "OPTIONS") return send(res, 204, {});
  if (req.method === "GET" && req.url === "/health") return send(res, 200, { ok: true, chainId: config.chainId });
  // Deep check for monitors: no amounts or addresses, only pass/fail flags.
  if (req.method === "GET" && req.url === "/health/deep") {
    const body = await deepHealth();
    return send(res, body.ok ? 200 : 503, body);
  }
  { const b = bucketOf(req.method, req.url); const wait = limiter(`${b}:${clientIp(req)}`, LIMITS[b]);
    if (wait) return send(res, 429, { error: "rate_limited", retryAfter: wait }, { "retry-after": String(wait) }); }
  if (req.method === "GET" && req.url === "/api/session") {
    const session = service.sessionOf(cookies(req)[COOKIE]);
    if (!session) return send(res, 401, { error: "session_expired" });
    return send(res, 200, { did: session.did, meId: session.meId, wallet: session.wallet, kycLevel: session.kycLevel, signer: session.signer });
  }
  if (req.method === "GET" && req.url === "/api/me/entry-code") {
    const session = service.sessionOf(cookies(req)[COOKIE]);
    if (!session) return send(res, 401, { error: "session_expired" });
    if (!config.entrySecret) return send(res, 503, { error: "entry_disabled" });
    return send(res, 200, issueEntryCode(config.entrySecret, session.did));
  }
  if (req.url === "/api/me/profile") {
    const session = service.sessionOf(cookies(req)[COOKIE]);
    if (!session) return send(res, 401, { error: "session_expired" });
    if (req.method === "GET") return send(res, 200, { profile: service.myProfile(session) });
    if (req.method !== "PUT") return send(res, 405, { error: "method_not_allowed" });
    if (!sameOrigin(req)) return send(res, 403, { error: "cross_origin" });
    if (req.headers["x-me-ticket"] !== "1") return send(res, 403, { error: "csrf_header" });
    let raw = "";
    for await (const chunk of req) {
      raw += chunk;
      if (raw.length > 128 * 1024) return send(res, 413, { error: "too_large" });
    }
    try {
      return send(res, 200, { profile: service.saveMyProfile(JSON.parse(raw || "{}"), session) });
    } catch (e) {
      if (e instanceof AuthError) return send(res, 400, { error: e.code, message: e.message });
      if (e instanceof SyntaxError) return send(res, 400, { error: "bad_request" });
      console.error(e);
      return send(res, 500, { error: "server_error" });
    }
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
  if (req.method === "GET" && req.url.startsWith("/api/public/orgs")) {
    const u = new URL(req.url, "http://local");
    const id = u.pathname.split("/")[4];
    try {
      return send(res, 200, id ? orgs.publicById(id) : orgs.publicByWallet(u.searchParams.get("wallet") ?? ""));
    } catch (e) {
      if (e instanceof AuthError) return send(res, 404, { error: e.code });
      throw e;
    }
  }
  if (req.url.startsWith("/api/orgs") || req.url.startsWith("/api/invites/")) {
    if (!sameOrigin(req)) return send(res, 403, { error: "cross_origin" });
    const session = service.sessionOf(cookies(req)[COOKIE]);
    const path = new URL(req.url, "http://local").pathname.split("/").filter(Boolean).slice(1); // ["orgs", id, ...]
    let body = {};
    if (req.method !== "GET") {
      if (req.headers["x-me-ticket"] !== "1") return send(res, 403, { error: "csrf_header" });
      let raw = "";
      for await (const chunk of req) {
        raw += chunk;
        if (raw.length > MAX_BODY) return send(res, 413, { error: "too_large" });
      }
      try { body = raw ? JSON.parse(raw) : {}; } catch { return send(res, 400, { error: "bad_request" }); }
    }
    const M = req.method;
    try {
      if (path[0] === "invites" && M === "GET" && path.length === 2) return send(res, 200, orgs.preview(path[1]));
      if (!session) return send(res, 401, { error: "session_expired" });
      if (path[0] === "invites" && M === "POST" && path[2] === "accept") return send(res, 200, orgs.accept(path[1], session));
      if (path[0] === "orgs") {
        const [, id, sub, subId] = path;
        if (!id && M === "GET") return send(res, 200, { orgs: orgs.list(session) });
        if (!id && M === "POST") return send(res, 200, orgs.create(body, session));
        if (id && !sub && M === "GET") return send(res, 200, orgs.get(id, session));
        if (id && !sub && M === "PATCH") return send(res, 200, orgs.update(id, body, session));
        if (id && !sub && M === "DELETE") return send(res, 200, orgs.destroy(id, body, session));
        if (sub === "invites" && !subId && M === "POST") return send(res, 200, orgs.invite(id, body, session));
        if (sub === "invites" && subId && M === "DELETE") return send(res, 200, orgs.revokeInvite(id, subId, session));
        if (sub === "members" && subId && M === "PATCH") return send(res, 200, orgs.setRole(id, subId, body.role, session));
        if (sub === "members" && subId && M === "DELETE") return send(res, 200, orgs.remove(id, subId, session));
        if (sub === "checkin" && M === "POST") return send(res, 200, await orgs.checkin(id, body, session));
      }
      return send(res, 404, { error: "not_found" });
    } catch (e) {
      if (e instanceof AuthError) return send(res, e.code === "forbidden" ? 403 : e.code === "not_found" ? 404 : 400, { error: e.code, message: e.message });
      console.error(e);
      return send(res, 502, { error: "chain_error", message: e.shortMessage ?? e.message });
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
      return send(res, 200, await identifyAtDoor(body.text, undefined, config.entrySecret));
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
