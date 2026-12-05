// Fixed-window rate limiter per client key (IP). In memory: one relayer process.
// Writes (POST/PUT) are tighter than reads; login and relay (which spend
// relayer gas or hit the KYC API) are tightest.
export function createLimiter({ windowMs = 60_000, now = () => Date.now() } = {}) {
  const hits = new Map();
  let sweep = now();
  return function allow(key, limit) {
    const t = now();
    if (t - sweep > windowMs) { for (const [k, v] of hits) if (t - v.start > windowMs) hits.delete(k); sweep = t; }
    let e = hits.get(key);
    if (!e || t - e.start > windowMs) { e = { start: t, n: 0 }; hits.set(key, e); }
    e.n++;
    return e.n <= limit ? 0 : Math.ceil((e.start + windowMs - t) / 1000);
  };
}

export const LIMITS = { login: 10, relay: 20, write: 60, read: 240 };

export function bucketOf(method, url) {
  const path = String(url).split("?")[0];
  if (path === "/api/login" || path === "/api/whoami") return "login";
  if (path === "/api/relay" || path.startsWith("/api/deposit")) return "relay";
  return method === "GET" ? "read" : "write";
}

// Behind Cloudflare -> nginx: trust CF's header, else the socket.
export function clientIp(req) {
  return String(req.headers["cf-connecting-ip"] ?? req.socket?.remoteAddress ?? "?");
}
