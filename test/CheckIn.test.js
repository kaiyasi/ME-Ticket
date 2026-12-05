import { describe, it } from "node:test";
import { expect } from "chai";
import { network } from "hardhat";

const { ethers } = await network.create();
const OPTIONS = {
  multiRoundDraw: false, split8020: false, guarantee: false, commitmentDraw: false,
  ticketBundle: false, fragmentation: false, rental: false, seasonPass: false,
};
const meId = (l) => ethers.keccak256(ethers.toUtf8Bytes(l));
const rejects = async (p, re) => { try { await p; } catch (e) { return re.test(e.message); } return false; };

async function setup(tickets = 1) {
  const [organizer, staff, fanA, fanB, stranger] = await ethers.getSigners();
  const registry = await (await ethers.getContractFactory("MeTicketRegistry")).deploy(organizer.address);
  const ticket = await (await ethers.getContractFactory("TicketNFT")).deploy(
    organizer.address, tickets, ethers.parseEther("1"), ethers.parseEther("0.5"),
    meId("door seed"), OPTIONS, await registry.getAddress());
  await (await registry.setEvent(ticket.target, true)).wait();
  return { organizer, staff, fanA, fanB, stranger, registry, ticket };
}

async function winAndClaim(ticket, fan, label) {
  await (await ticket.connect(fan).register(meId(label))).wait();
  await (await ticket.drawWinners()).wait();
  await (await ticket.connect(fan).claimTicket(meId(label), { value: await ticket.priceFor(meId(label)) })).wait();
}

describe("ME Ticket — door check-in by staff, attendance weight, transfer cooldown", function () {
  it("only the organizer or appointed staff can check in; the holder cannot", async function () {
    const { organizer, staff, fanA, stranger, registry, ticket } = await setup();
    await winAndClaim(ticket, fanA, "A");
    expect(await rejects(ticket.connect(fanA).checkIn(1, meId("A")), /staff only/)).to.equal(true);
    expect(await rejects(registry.connect(stranger).setStaff(ticket.target, staff.address, true), /only the event organizer/)).to.equal(true);
    await (await registry.connect(organizer).setStaff(ticket.target, staff.address, true)).wait();
    await (await ticket.connect(staff).checkIn(1, meId("A"))).wait();
    expect(await ticket.tokenURI(1)).to.include("collectible");
  });

  it("attendance adds +1% to the shared weight, capped at 15000", async function () {
    const { registry, ticket, fanA } = await setup();
    await winAndClaim(ticket, fanA, "A"); // win resets to 10000
    await (await ticket.checkIn(1, meId("A"))).wait();
    const scope = await ticket.scopeId();
    expect(await registry.weightOf(scope, meId("A"))).to.equal(10100n);
    await (await ticket.applyPriorityTweak(meId("A"), 5000)).wait(); // to the cap
    expect(await registry.weightOf(scope, meId("A"))).to.equal(15000n);
  });

  it("after a transfer the ticket cannot be returned for 24 hours", async function () {
    const { ticket, fanA, fanB } = await setup();
    await (await ticket.connect(fanB).register(meId("B"))).wait();
    await (await ticket.connect(fanA).register(meId("A"))).wait();
    await (await ticket.drawWinners()).wait();
    const [w] = await ticket.getWinners();
    const [holder, buyer, buyerId] = w === meId("A") ? [fanA, fanB, meId("B")] : [fanB, fanA, meId("A")];
    await (await ticket.connect(holder).claimTicket(w, { value: await ticket.priceFor(w) })).wait();
    const tokenId = await ticket.mintedTokenIds(0);
    await (await ticket.connect(buyer).transferTicket(tokenId, buyer.address, buyerId, { value: await ticket.tokenPricePaid(tokenId) })).wait();
    expect(await rejects(ticket.connect(buyer).returnTicket(tokenId), /transfer cooldown/)).to.equal(true);
    await ethers.provider.send("evm_increaseTime", [24 * 3600]);
    await ethers.provider.send("evm_mine", []);
    await (await ticket.connect(buyer).returnTicket(tokenId)).wait();
    void holder;
  });
});
