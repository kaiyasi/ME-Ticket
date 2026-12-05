import { describe, it } from "node:test";
import { expect } from "chai";
import { network } from "hardhat";

const { ethers } = await network.create();
const OPTIONS = {
  multiRoundDraw: false, split8020: false, guarantee: false, commitmentDraw: false,
  ticketBundle: false, fragmentation: false, rental: false, seasonPass: false,
};
const meId = (l) => ethers.keccak256(ethers.toUtf8Bytes(l));
const E = (v) => ethers.parseEther(v);

async function rejects(p, re) {
  try { await p; } catch (e) { return re.test(e.message); }
  return false;
}

function claimedId(ticket, receipt) {
  for (const l of receipt.logs) {
    try { const p = ticket.interface.parseLog(l); if (p?.name === "Claimed") return p.args.tokenId; } catch { /* other contract */ }
  }
  throw new Error("no Claimed event");
}

async function setup(total = 20) {
  const signers = await ethers.getSigners();
  const [organizer, relayer] = signers;
  const registry = await (await ethers.getContractFactory("MeTicketRegistry")).deploy(organizer.address);
  const relay = await (await ethers.getContractFactory("MeRelay")).deploy(organizer.address);
  await (await registry.setForwarder(await relay.getAddress())).wait();
  await (await relay.setRelayer(relayer.address, true)).wait();
  const ticket = await (await ethers.getContractFactory("TicketNFT")).deploy(
    organizer.address, total, E("1"), E("0.5"), meId("seat seed"), OPTIONS, await registry.getAddress());
  await (await registry.setEvent(ticket.target, true)).wait();
  const seats = await (await ethers.getContractFactory("SeatMap")).deploy(ticket.target, await registry.getAddress());
  await (await registry.setEvent(seats.target, true)).wait();
  return { signers, organizer, relayer, relay, ticket, seats };
}

// Register fans 2..(2+n), draw, everyone who won claims. Returns [{signer, id, tokenId, blind}].
async function claimAll(ticket, signers, n) {
  const fans = signers.slice(2, 2 + n);
  for (const [i, f] of fans.entries()) await (await ticket.connect(f).register(meId(`F${i}`))).wait();
  await (await ticket.drawWinners()).wait();
  const out = [];
  for (const [i, f] of fans.entries()) {
    const id = meId(`F${i}`);
    if (!(await ticket.isWinner(id))) continue;
    const r = await (await ticket.connect(f).claimTicket(id, { value: await ticket.priceFor(id) })).wait();
    const tokenId = claimedId(ticket, r);
    out.push({ signer: f, id, tokenId, blind: await ticket.tokenIsBlindBox(tokenId) });
  }
  return out;
}

describe("SeatMap — pick your seat after winning", function () {
  it("organizer sets zones before the draw only", async function () {
    const { ticket, seats, signers } = await setup();
    await (await seats.setSeatMap(["VIP", "A"], [E("0.5"), 0n], [2, 3], [5, 5])).wait();
    expect(await seats.zoneCount()).to.equal(2n);
    expect(await rejects(seats.connect(signers[3]).setSeatMap(["X"], [0n], [1], [1]), /organizer only/)).to.equal(true);
    await claimAll(ticket, signers, 3);
    expect(await rejects(seats.setSeatMap(["X"], [0n], [1], [1]), /draw already run/)).to.equal(true);
  });

  it("holder picks a seat once, pays the zone surcharge; seats are unique", async function () {
    const { ticket, seats, signers } = await setup();
    await (await seats.setSeatMap(["VIP", "A"], [E("0.5"), 0n], [2, 3], [5, 5])).wait();
    const general = (await claimAll(ticket, signers, 4)).filter((t) => !t.blind);
    const [a, b] = general;
    expect(await rejects(seats.connect(a.signer).pickSeat(a.tokenId, 0, 0, 0, { value: 0n }), /exact zone surcharge/)).to.equal(true);
    await (await seats.connect(a.signer).pickSeat(a.tokenId, 0, 0, 0, { value: E("0.5") })).wait();
    expect(await rejects(seats.connect(b.signer).pickSeat(b.tokenId, 0, 0, 0, { value: E("0.5") }), /seat taken/)).to.equal(true);
    expect(await rejects(seats.connect(a.signer).pickSeat(a.tokenId, 1, 0, 1), /already seated/)).to.equal(true);
    expect(await rejects(seats.connect(b.signer).pickSeat(a.tokenId, 1, 0, 1), /not the ticket holder/)).to.equal(true);
    expect(await rejects(seats.connect(b.signer).pickSeat(b.tokenId, 1, 9, 0), /no such seat/)).to.equal(true);
    await (await seats.connect(b.signer).pickSeat(b.tokenId, 1, 2, 4)).wait();
    const s = await seats.seatOf(b.tokenId);
    expect([s.has, s.zi, s.row, s.col]).to.deep.equal([true, 1n, 2n, 4n]);
    const occ = await seats.occupancy(0);
    expect(occ[0]).to.equal(true);
    expect(occ.filter(Boolean).length).to.equal(1);
  });

  it("returning the ticket releases the seat and refunds the surcharge", async function () {
    const { ticket, seats, signers } = await setup();
    await (await seats.setSeatMap(["VIP"], [E("0.5")], [2], [5])).wait();
    const [a] = (await claimAll(ticket, signers, 3)).filter((t) => !t.blind);
    await (await seats.connect(a.signer).pickSeat(a.tokenId, 0, 1, 1, { value: E("0.5") })).wait();
    expect(await rejects(seats.release(a.tokenId), /ticket still valid/)).to.equal(true);
    await ethers.provider.send("evm_increaseTime", [25 * 3600]);
    await ethers.provider.send("evm_mine", []);
    await (await ticket.connect(a.signer).returnTicket(a.tokenId)).wait();
    const before = await ethers.provider.getBalance(a.signer.address);
    await (await seats.connect(signers[1]).release(a.tokenId)).wait();
    expect(await ethers.provider.getBalance(a.signer.address) - before).to.equal(E("0.5"));
    expect((await seats.occupancy(0))[6]).to.equal(false);
  });

  it("blind-box tickets cannot pick; organizer assigns them random free seats", async function () {
    const { ticket, seats, signers } = await setup(20);
    await (await seats.setSeatMap(["A"], [0n], [5], [5])).wait();
    const all = await claimAll(ticket, signers, 15);
    const blind = all.filter((t) => t.blind);
    expect(blind.length).to.be.greaterThan(0);
    expect(await rejects(seats.connect(blind[0].signer).pickSeat(blind[0].tokenId, 0, 0, 0), /blind box seats are assigned/)).to.equal(true);
    const g = all.find((t) => !t.blind);
    await (await seats.connect(g.signer).pickSeat(g.tokenId, 0, 0, 0)).wait();
    await (await seats.assignBlindSeats(blind.map((t) => t.tokenId))).wait();
    for (const t of blind) expect((await seats.seatOf(t.tokenId)).has).to.equal(true);
    const taken = (await seats.occupancy(0)).filter(Boolean).length;
    expect(taken).to.equal(1 + blind.length);
  });

  it("a relayed fan can pick a seat through MeRelay", async function () {
    const { ticket, seats, relay, relayer, signers } = await setup();
    await (await seats.setSeatMap(["A"], [E("0.1")], [2], [2])).wait();
    const fan = ethers.Wallet.createRandom().address;
    const via = (target, fn, args, value = 0n) => relay.connect(relayer).relay(target.target, fan, target.interface.encodeFunctionData(fn, args), { value });
    for (let i = 0; i < 3; i++) await (await ticket.connect(signers[2 + i]).register(meId(`O${i}`))).wait();
    await (await via(ticket, "register", [meId("FAN")])).wait();
    await (await ticket.drawWinners()).wait();
    if (!(await ticket.isWinner(meId("FAN")))) return; // draw is random; covered when it wins
    const r = await (await via(ticket, "claimTicket", [meId("FAN")], await ticket.priceFor(meId("FAN")))).wait();
    const tokenId = claimedId(ticket, r);
    if (await ticket.tokenIsBlindBox(tokenId)) return;
    await (await via(seats, "pickSeat", [tokenId, 0, 1, 1], E("0.1"))).wait();
    expect((await seats.seatOf(tokenId)).has).to.equal(true);
  });
});
