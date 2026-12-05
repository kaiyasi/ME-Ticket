import test from "node:test";
import assert from "node:assert/strict";
import { createLimiter, bucketOf } from "../src/ratelimit.js";

test("limits per key and resets after the window", () => {
  let t = 0;
  const allow = createLimiter({ windowMs: 1000, now: () => t });
  for (let i = 0; i < 3; i++) assert.equal(allow("a", 3), 0);
  assert.ok(allow("a", 3) > 0);
  assert.equal(allow("b", 3), 0);
  t = 1001;
  assert.equal(allow("a", 3), 0);
});

test("buckets", () => {
  assert.equal(bucketOf("POST", "/api/login"), "login");
  assert.equal(bucketOf("POST", "/api/relay"), "relay");
  assert.equal(bucketOf("POST", "/api/deposit/check"), "relay");
  assert.equal(bucketOf("GET", "/api/session"), "read");
  assert.equal(bucketOf("PUT", "/api/me/profile"), "write");
});
