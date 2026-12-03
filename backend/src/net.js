// Calls to the ME Network REST API. The API host can be slow to accept
// connections from some networks, so connection failures are retried a
// few times before giving up with UpstreamError (HTTP 503 to the client).
export class UpstreamError extends Error {
  constructor(message) { super(message); this.code = "upstream"; }
}

export async function restFetch(url, init, fetchImpl = fetch, { attempts = 3, backoffMs = 500 } = {}) {
  let last;
  for (let i = 0; i < attempts; i++) {
    try {
      return await fetchImpl(url, init);
    } catch (e) {
      last = e; // network-level failure (timeout, reset); HTTP errors are returned, not thrown
      if (i < attempts - 1) await new Promise((r) => setTimeout(r, backoffMs * (i + 1)));
    }
  }
  throw new UpstreamError(`ME Network API unreachable: ${last?.cause?.code ?? last?.message}`);
}
