import { test } from "node:test";
import assert from "node:assert/strict";
import { restFetch, UpstreamError } from "../src/net.js";

test("restFetch retries connection failures, then reports the API as unreachable", async () => {
  let calls = 0;
  const flaky = async () => { calls++; if (calls < 3) throw new TypeError("fetch failed"); return { ok: true }; };
  assert.deepEqual(await restFetch("u", {}, flaky, { backoffMs: 1 }), { ok: true });
  assert.equal(calls, 3);
  const down = async () => { throw new TypeError("fetch failed"); };
  await assert.rejects(restFetch("u", {}, down, { backoffMs: 1 }), UpstreamError);
});
