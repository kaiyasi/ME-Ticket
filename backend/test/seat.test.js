import test from "node:test";
import assert from "node:assert/strict";
import { ethers } from "ethers";
import { checkSeat, planCall } from "../src/relay.js";

const TICKET = ethers.Wallet.createRandom().address;
const MAP = ethers.Wallet.createRandom().address;
const taken = new Set(["0:1:1"]);
const map = {
  ticket: async () => TICKET,
  zoneCount: async () => 2n,
  zone: async (z) => (z === 0 ? ["VIP", ethers.parseEther("0.5"), 2, 3] : ["A", 0n, 5, 5]),
  seatKey: async (z, r, c) => `${z}:${r}:${c}`,
  seatToken: async (k) => (taken.has(k) ? 7n : 0n),
};
const deps = { registry: { isEvent: async (a) => a === MAP }, seatMapAt: () => map };

test("checkSeat: validates map, zone bounds and availability", async () => {
  const s = await checkSeat({ seatMap: MAP, zone: 0, row: 0, col: 2 }, TICKET, deps);
  assert.equal(s.surcharge, ethers.parseEther("0.5"));
  await assert.rejects(checkSeat({ seatMap: MAP, zone: 0, row: 1, col: 1 }, TICKET, deps), { code: "seat_taken" });
  await assert.rejects(checkSeat({ seatMap: MAP, zone: 0, row: 2, col: 0 }, TICKET, deps), { code: "bad_request" });
  await assert.rejects(checkSeat({ seatMap: MAP, zone: 5, row: 0, col: 0 }, TICKET, deps), { code: "bad_request" });
  await assert.rejects(checkSeat({ seatMap: MAP, zone: 0, row: 0, col: 0 }, ethers.ZeroAddress, deps), { code: "bad_request" });
  await assert.rejects(checkSeat({ seatMap: TICKET, zone: 0, row: 0, col: 0 }, TICKET, deps), { code: "unknown_event" });
});

test("claim with a seat needs ticket price + surcharge in the deposit", async () => {
  const meId = ethers.id("FAN");
  const id = { meId, wallet: ethers.ZeroAddress, request: { contract: TICKET, action: "claim", args: { seat: { seatMap: MAP, zone: 0, row: 0, col: 0 } } } };
  const ticket = { priceFor: async () => ethers.parseEther("1") };
  const config = { depositSeed: "seed" };
  const poor = { ...deps, config, provider: { getBalance: async () => ethers.parseEther("1.2") } };
  await assert.rejects(planCall(id, ticket, poor), { code: "underpaid" });
  const rich = { ...deps, config, provider: { getBalance: async () => ethers.parseEther("1.5") } };
  const plan = await planCall(id, ticket, rich);
  assert.equal(plan.value, ethers.parseEther("1"));
  assert.equal(plan.sweep, ethers.parseEther("1.5"));
  assert.equal(plan.seat.zone, 0);
});
