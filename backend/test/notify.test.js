import test from "node:test";
import assert from "node:assert/strict";
import { createNotifier, healthWatch } from "../src/notify.js";

test("no env, no channels, nothing sent", async () => {
  const n = createNotifier({}, { fetchImpl: () => { throw new Error("should not call"); } });
  assert.deepEqual(n.channels, []);
  assert.equal(await n.alert("a", "b"), 0);
  assert.equal(await n.email("x@y.z", "a", "b"), false);
});

test("telegram + email, alert only on flips", async () => {
  const calls = [];
  const sent = [];
  const n = createNotifier({ ME_NOTIFY_TG_TOKEN: "t", ME_NOTIFY_TG_CHAT: "c", ME_MAIL_FROM: "f@x", ME_NOTIFY_EMAIL: "ops@x" },
    { fetchImpl: async (u, o) => { calls.push([u, JSON.parse(o.body)]); return { ok: true }; }, mailer: { sendMail: async (m) => sent.push(m) } });
  assert.deepEqual(n.channels, ["telegram", "email"]);
  const watch = healthWatch(n, "T");
  assert.equal(await watch({ ok: true, chain: true }), false);
  assert.equal(await watch({ ok: false, chain: true, kyc: false }), true);
  assert.equal(await watch({ ok: false, chain: true, kyc: false }), false);
  assert.equal(await watch({ ok: true, chain: true, kyc: true }), true);
  assert.equal(calls.length, 2);
  assert.match(calls[0][1].text, /kyc/);
  assert.equal(sent.length, 2);
  assert.equal(sent[0].to, "ops@x");
});
