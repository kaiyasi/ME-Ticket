import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { ethers } from "ethers";
import { depositAddress } from "../src/deposits.js";

const seed = "0x" + "11".repeat(32);
const event = "0x9b12C806bC57ba640d5052Dd569F8c31595C65e3";
const meId = ethers.keccak256(ethers.toUtf8Bytes("me-did:2612035956159"));

describe("deposit addresses", () => {
  it("is deterministic per (seed, event, ME ID)", () => {
    const a = depositAddress(seed, event, meId);
    const b = depositAddress(seed, event, meId);
    assert.equal(a.address, b.address);
    assert.ok(ethers.isAddress(a.address));
    assert.match(a.me1, /^me1[0-9a-z]{38}$/);
  });

  it("gives each ME ID a different address", () => {
    const other = ethers.keccak256(ethers.toUtf8Bytes("me-did:2612035956160"));
    assert.notEqual(depositAddress(seed, event, meId).address, depositAddress(seed, event, other).address);
  });

  it("refuses to derive without a configured seed", () => {
    assert.throws(() => depositAddress("", event, meId), { code: "deposit_unavailable" });
  });
});
