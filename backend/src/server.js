// ME Ticket relayer HTTP API.
//   GET  /health
//   POST /api/whoami          {signer, pubkey, signature, payload}  -> ME ID, wallet
//   POST /api/deposit         -> this fan's payment address + price
//   POST /api/deposit/check   -> { paid, balanceWei }
//   POST /api/relay           {signer, pubkey, signature, payload}  -> tx hash
// payload is the exact JSON string the fan signed in ME Pass (ADR-036):
//   {"app":"ME Ticket","chainId":400,"contract":"0x..","action":"register",
//    "args":{},"nonce":"<random>","expires":<unix seconds>}
import http from "node:http";
import { ethers } from "ethers";
import { meProvider } from "./provider.js";
import { config } from "./config.js";
import { createService } from "./service.js";
import { AuthError } from "./identity.js";
import { UpstreamError } from "./net.js";

for (const k of ["relayerKey", "relayAddress", "registryAddress", "treasuryAddress"]) {
  if (!config[k]) { console.error(`missing config: ${k}`); process.exit(1); }
}
const provider = meProvider(config.evmRpc, config.chainId);
const signer = new ethers.NonceManager(new ethers.Wallet(config.relayerKey, provider));
const service = createService(config, { signer });

const MAX_BODY = 64 * 1024;
const send = (res, code, obj) => {
  res.writeHead(code, {
    "content-type": "application/json",
    "access-control-allow-origin": process.env.ME_ALLOWED_ORIGIN ?? "*",
    "access-control-allow-headers": "content-type",
  });
  res.end(JSON.stringify(obj));
};
let queue = Promise.resolve(); // one relayed tx at a time: nonces stay ordered

http.createServer(async (req, res) => {
  if (req.method === "OPTIONS") return send(res, 204, {});
  if (req.method === "GET" && req.url === "/health") return send(res, 200, { ok: true, chainId: config.chainId });
  if (req.method !== "POST" || !["/api/relay", "/api/whoami", "/api/deposit", "/api/deposit/check"].includes(req.url)) return send(res, 404, { error: "not_found" });
  let raw = "";
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > MAX_BODY) return send(res, 413, { error: "too_large" });
  }
  let body;
  try { body = JSON.parse(raw); } catch { return send(res, 400, { error: "bad_request" }); }
  try {
    const out = req.url === "/api/whoami"
      ? await service.whoami(body)
      : req.url === "/api/deposit"
        ? await service.depositInfo(body)
        : req.url === "/api/deposit/check"
          ? await service.checkDeposit(body)
          : await (queue = queue.catch(() => {}).then(() => service.handle(body)));
    send(res, 200, out);
  } catch (e) {
    if (e instanceof AuthError) return send(res, 400, { error: e.code, message: e.message });
    if (e instanceof UpstreamError) { console.error(e.message); return send(res, 503, { error: "upstream", message: e.message }); }
    console.error(e);
    send(res, 502, { error: "chain_error", message: e.shortMessage ?? "transaction failed" });
  }
}).listen(config.port, () => console.log(`ME Ticket relayer on :${config.port}`));
