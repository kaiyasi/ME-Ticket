import { describe, it } from "node:test";
import { expect } from "chai";
import { network } from "hardhat";
import { views } from "./views.js";
import { runDraw, weightedGroupOrder } from "../verification/verify-draw.js";

const { ethers } = await network.create();

const OPTIONS = {
  multiRoundDraw: false, split8020: false, guarantee: false, commitmentDraw: false,
  ticketBundle: false, fragmentation: false, rental: false, seasonPass: false,
};
const meId = (label) => ethers.keccak256(ethers.toUtf8Bytes(label));

async function deployRegistry() {
  const [organizer] = await ethers.getSigners();
  const registry = await (await ethers.getContractFactory("MeTicketRegistry")).deploy(organizer.address);
  await registry.waitForDeployment();
  return registry;
}

async function deployEvent(registry, totalTickets, seedText) {
  const [organizer] = await ethers.getSigners();
  const ticket = await (await ethers.getContractFactory("TicketNFT")).deploy(
    organizer.address, totalTickets, ethers.parseEther("1"), ethers.parseEther("0.5"),
    ethers.keccak256(ethers.toUtf8Bytes(seedText)), OPTIONS, await registry.getAddress()
  );
  await ticket.waitForDeployment();
  await (await registry.setEvent(await ticket.getAddress(), true)).wait();
  return ticket;
}

async function drawAndRecover(ticket) {
  const receipt = await (await ticket.drawWinners()).wait();
  const blockHash = (await ethers.provider.getBlock(receipt.blockNumber - 1)).hash;
  return { blockHash, randomness: await ticket.drawRandomness() };
}

describe("ME Ticket — weighted lottery (weights read from the shared registry)", function () {
  it("the draw reads on-chain weights; the tool reproduces it given the pre-draw weights", async function () {
    const registry = await deployRegistry();
    const ticket = await deployEvent(registry, 3, "weighted seed");
    const groups = [
      { groupId: "A", members: ["W-A1", "W-A2"] },
      { groupId: "B", members: ["W-B"] },
      { groupId: "C", members: ["W-C"] },
      { groupId: "D", members: ["W-D1", "W-D2", "W-D3"] },
      { groupId: "E", members: ["W-E"] },
    ];
    for (const g of groups) {
      const ids = g.members.map(meId);
      if (ids.length === 1) await ticket.register(ids[0]);
      else await ticket.registerGroup(ids);
    }
    // Different weights before the draw: priority tweak (capped at 15000)
    // and a negative weight (no floor), which counts as 1 bps in the key.
    await ticket.applyPriorityTweak(meId("W-B"), 5000);
    await ticket.applyPriorityTweak(meId("W-C"), -20000);
    const weights = {};
    for (const g of groups) for (const m of g.members) weights[m] = (await ticket.weightOf(meId(m))).toString();
    expect(weights["W-B"]).to.equal("15000");
    expect(weights["W-C"]).to.equal("-10000");

    const { blockHash, randomness } = await drawAndRecover(ticket);
    const tool = runDraw(groups, 3, randomness, weights);
    expect([...(await ticket.getWinners())]).to.deep.equal(tool.winners.map(meId));
    expect([...(await (await views(ethers, ticket)).getWaitlist())]).to.deep.equal(tool.waitlist.map(meId));
    expect((await ticket.getDrawOrder()).map(Number)).to.deep.equal(tool.order);
    // Without the weights the tool would (in general) produce a different
    // order; with them it matches exactly. blockHash is what judges use.
    expect(blockHash).to.match(/^0x[0-9a-f]{64}$/);
  });

  it("weights carry over to the next event through the registry", async function () {
    const registry = await deployRegistry();
    const first = await deployEvent(registry, 1, "event one");
    await first.register(meId("C-1"));
    await first.register(meId("C-2"));
    await drawAndRecover(first);
    const [winner] = await first.getWinners();
    const [loser] = await (await views(ethers, first)).getWaitlist();
    const scope = await first.scopeId();
    expect(await registry.weightOf(scope, loser)).to.equal(10200n); // miss +2%
    expect(await registry.weightOf(scope, winner)).to.equal(10000n); // win resets

    // Next event, same registry: the +2% is still there and is used.
    const second = await deployEvent(registry, 1, "event two");
    expect(await second.weightOf(loser)).to.equal(10200n);
    await second.register(loser);
    await second.register(winner);
    const { randomness } = await drawAndRecover(second);
    const labelOf = { [loser]: "L", [winner]: "W" };
    const groups = [{ groupId: "1", members: ["L"] }, { groupId: "2", members: ["W"] }];
    const tool = runDraw(groups, 1, randomness, { L: "10200", W: "10000" });
    expect(labelOf[(await second.getWinners())[0]]).to.equal(tool.winners[0]);
  });

  it("only authorised event contracts can write weights", async function () {
    const registry = await deployRegistry();
    let reverted = false;
    try {
      await registry.setWeight(ethers.ZeroHash, meId("X"), 15000);
    } catch (e) {
      reverted = /not an authorised event/.test(e.message);
    }
    expect(reverted).to.equal(true);
  });

  it("a higher weight wins more often, without any guarantee", function () {
    // 1 ticket, two singles: heavy (cap 15000) vs base (10000), 4,000 seeds.
    const groups = [{ groupId: "H", members: ["H"] }, { groupId: "B", members: ["B"] }];
    let heavyWins = 0;
    const N = 4000;
    for (let s = 0; s < N; s++) {
      const r = ethers.keccak256(ethers.toUtf8Bytes(`seed-${s}`));
      if (weightedGroupOrder(groups, r, { H: "15000", B: "10000" })[0] === 0) heavyWins++;
    }
    const rate = heavyWins / N;
    // key = r / w gives P(heavy first) = 1 - 1/(2*1.5) = 0.667
    expect(rate).to.be.greaterThan(0.62);
    expect(rate).to.be.lessThan(0.71);
  });
});
