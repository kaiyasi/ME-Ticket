import { describe, it } from "node:test";
import { expect } from "chai";
import { network } from "hardhat";

const { ethers } = await network.create();

async function expectRevert(promise, reason) {
  try { await promise; } catch (err) {
    const msg = err?.message ?? String(err);
    if (reason && !msg.includes(reason)) throw new Error(`expected revert "${reason}", got: ${msg.slice(0, 300)}`);
    return;
  }
  throw new Error(`expected revert "${reason}" but call succeeded`);
}

const PRICE = ethers.parseEther("1");
const BLIND = ethers.parseEther("0.4");
const SEED = ethers.keccak256(ethers.toUtf8Bytes("seed"));
const OPTS = { multiRoundDraw: false, split8020: false, guarantee: false, commitmentDraw: false,
  ticketBundle: false, fragmentation: false, rental: false, seasonPass: false };
const meId = (s) => ethers.keccak256(ethers.toUtf8Bytes(`me:${s}`));

async function deploy(total) {
  const [organizer, relayer, ...users] = await ethers.getSigners();
  const reg = await (await ethers.getContractFactory("MeTicketRegistry")).deploy(organizer.address);
  const relay = await (await ethers.getContractFactory("MeRelay")).deploy(organizer.address);
  await (await reg.setForwarder(await relay.getAddress())).wait();
  await (await relay.setRelayer(relayer.address, true)).wait();
  const ticket = await (await ethers.getContractFactory("TicketNFT")).deploy(
    organizer.address, total, PRICE, ethers.parseEther("0.5"), SEED, OPTS, await reg.getAddress());
  await (await reg.setEvent(await ticket.getAddress(), true)).wait();
  const sale = await (await ethers.getContractFactory("BlindSale")).deploy(await ticket.getAddress(), await reg.getAddress());
  await (await ticket.setBlindSeller(await sale.getAddress())).wait();
  const seats = await (await ethers.getContractFactory("SeatMap")).deploy(await ticket.getAddress(), await reg.getAddress());
  const via = (user, data, value = 0n) => relay.connect(relayer).relay(sale.target, user, data, { value });
  return { ticket, sale, seats, organizer, users, reg, via };
}
const tokenOfOwner = async (ticket, addr) => { for (let t = 1; t <= Number(await ticket.mintedCount()); t++) { try { if ((await ticket.ownerOf(t)) === addr) return t; } catch {} } };
const later = async (s) => { await ethers.provider.send("evm_increaseTime", [s]); await ethers.provider.send("evm_mine", []); };
const now = async () => (await ethers.provider.getBlock("latest")).timestamp;

/** n singles register, draw, every winner claims. Returns winners/losers by index. */
async function drawAndClaim(ticket, users, n) {
  for (let i = 0; i < n; i++) await ticket.connect(users[i]).register(meId(`u${i}`));
  await ticket.drawWinners();
  const winners = await ticket.getWinners();
  const idx = (h) => [...Array(n).keys()].find((i) => meId(`u${i}`) === h);
  for (const w of winners) await ticket.connect(users[idx(w)]).claimTicket(w, { value: PRICE });
  const won = winners.map(idx);
  const lost = [...Array(n).keys()].filter((i) => !won.includes(i));
  return { won, lost };
}

describe("BlindSale — clearance after the general sale", () => {
  it("undersubscribed: nobody gets a blind box, all win general tickets", async () => {
    const { ticket, users } = await deploy(10);
    const { won } = await drawAndClaim(ticket, users, 3);
    expect(won.length).to.equal(3);
    for (let t = 1; t <= 3; t++) expect(await ticket.tokenIsBlindBox(t)).to.equal(false);
    expect(await ticket.blindBoxClaimed()).to.equal(0n);
  });

  it("open needs every winner to hold a ticket; count ≤ remaining; price below general", async () => {
    const { ticket, sale, users } = await deploy(4);
    for (let i = 0; i < 6; i++) await ticket.connect(users[i]).register(meId(`u${i}`));
    await ticket.drawWinners();
    const dl = (await now()) + 3600;
    await expectRevert(sale.open(1, BLIND, dl, false), "general sale not done");
    const winners = await ticket.getWinners();
    for (const w of winners) {
      const i = [...Array(6).keys()].find((k) => meId(`u${k}`) === w);
      await ticket.connect(users[i]).claimTicket(w, { value: PRICE });
    }
    expect(await sale.remaining()).to.equal(0n);
    await expectRevert(sale.open(1, BLIND, dl, false), "bad count");
  });

  it("newcomers buy only through the relayer when open to all; once per ME ID", async () => {
    const { ticket, sale, users, via } = await deploy(4);
    await drawAndClaim(ticket, users, 2); // 2 of 4 sold
    expect(await sale.generalDone()).to.equal(true);
    expect(await sale.remaining()).to.equal(2n);
    await sale.open(2, BLIND, (await now()) + 3600, true);
    const fan = ethers.Wallet.createRandom().address;
    const buy = (id) => sale.interface.encodeFunctionData("buy", [id]);
    // direct call with a made-up ME ID is refused (no relayer vouching)
    await expectRevert(sale.connect(users[5]).buy(meId("new"), { value: BLIND }), "not eligible");
    await expectRevert(via(fan, buy(meId("new")), PRICE), "pay exact price");
    await via(fan, buy(meId("new")), BLIND);
    expect(await ticket.ownerOf(3)).to.equal(fan);
    expect(await ticket.tokenIsBlindBox(3)).to.equal(true);
    expect(await ticket.tokenURI(3)).to.equal("ipfs://meticket/blindbox/hidden");
    await expectRevert(via(fan, buy(meId("new")), BLIND), "not eligible"); // once per ME ID
    // existing winners already hold a ticket
    await expectRevert(sale.connect(users[0]).buy(meId("u0"), { value: BLIND }), "not eligible");
    await expectRevert(ticket.mintBlind(fan, meId("y")), "seller only");
    // reveal now allowed; later sales get the public URI straight away
    await ticket.revealBlindBox();
    expect(await ticket.tokenURI(3)).to.not.equal("ipfs://meticket/blindbox/hidden");
    await via(ethers.Wallet.createRandom().address, buy(meId("new2")), BLIND);
    expect(await ticket.tokenURI(4)).to.not.equal("ipfs://meticket/blindbox/hidden");
    await expectRevert(via(ethers.Wallet.createRandom().address, buy(meId("new3")), BLIND), "sold out");
  });

  it("registrants-only sale refuses newcomers; dropped winners cannot buy; blind box not returnable; cancel refunds", async () => {
    const { ticket, sale, users, via } = await deploy(3);
    await drawAndClaim(ticket, users, 2);
    // winner u0 returns (no waitlist): dropped
    await ticket.connect(users[0]).returnTicket(await tokenOfOwner(ticket, users[0].address));
    expect(await sale.remaining()).to.equal(2n);
    await sale.open(2, BLIND, (await now()) + 3600, false);
    await expectRevert(sale.connect(users[0]).buy(meId("u0"), { value: BLIND }), "not eligible");
    const fan = ethers.Wallet.createRandom().address;
    await expectRevert(via(fan, sale.interface.encodeFunctionData("buy", [meId("n")]), BLIND), "not eligible");
    // open-to-all sale on another event: buy, then try return, then cancel refunds
    const e2 = await deploy(2);
    await drawAndClaim(e2.ticket, e2.users, 1);
    await e2.sale.open(1, BLIND, (await now()) + 3600, true);
    const buyer = e2.users[7];
    // a newcomer may also buy directly? no: only relayed. Use relay with a real signer address.
    await e2.via(buyer.address, e2.sale.interface.encodeFunctionData("buy", [meId("n2")]), BLIND);
    await expectRevert(e2.ticket.connect(buyer).returnTicket(2), "blind box not returnable");
    const before = await ethers.provider.getBalance(buyer.address);
    await e2.ticket.cancelEvent();
    expect((await ethers.provider.getBalance(buyer.address)) - before).to.equal(BLIND);
  });

  it("blind seats: random free seat only after seating closes", async () => {
    const { ticket, sale, seats, users, via } = await deploy(3);
    await seats.setSeatMap(["A"], [0], [1], [3]);
    const dl = (await now()) + 1200;
    await seats.setSeatMode(0, 0, 0, dl);
    await drawAndClaim(ticket, users, 2);
    await seats.connect(users[0]).pickSeat(await tokenOfOwner(ticket, users[0].address), 0, 0, 0);
    await sale.open(1, BLIND, (await now()) + 3600, true);
    await via(ethers.Wallet.createRandom().address, sale.interface.encodeFunctionData("buy", [meId("b")]), BLIND);
    await expectRevert(seats.assignBlindSeats([3]), "seating still open");
    await later(1300);
    await expectRevert(seats.connect(users[1]).pickSeat(await tokenOfOwner(ticket, users[1].address), 0, 0, 1), "seating closed");
    await seats.assignBlindSeats([3]);
    const s3 = await seats.seatOf(3);
    expect(s3.has).to.equal(true);
    expect(s3.col).to.not.equal(0n);
  });

  it("mode B: batches by rank; rank-0 holder goes last; mode C: zone then auto seats by rank", async () => {
    const { ticket, seats, users } = await deploy(4);
    await seats.setSeatMap(["A"], [0], [2], [3]);
    await expectRevert(seats.setSeatMode(1, 0, 600, 0), "bad batch");
    await seats.setSeatMode(1, 2, 600, 0);
    for (let i = 0; i < 4; i++) await ticket.connect(users[i]).register(meId(`u${i}`));
    await ticket.drawWinners();
    const winners = [...(await ticket.getWinners())];
    const idx = (h) => [...Array(4).keys()].find((k) => meId(`u${k}`) === h);
    for (const w of winners) await ticket.connect(users[idx(w)]).claimTicket(w, { value: PRICE });
    const tokenOf = async (h) => { for (let t = 1; t <= 4; t++) if ((await ticket.tokenMeId(t)) === h) return t; };
    const byRank = [];
    for (const w of winners) byRank.push({ w, r: Number(await ticket.rankOf(w)), t: await tokenOf(w) });
    byRank.sort((a, b) => a.r - b.r);
    const late = byRank[3];
    await expectRevert(seats.connect(users[idx(late.w)]).pickSeat(late.t, 0, 0, 0), "not your batch yet");
    await seats.connect(users[idx(byRank[0].w)]).pickSeat(byRank[0].t, 0, 0, 0);
    await later(600);
    await seats.connect(users[idx(late.w)]).pickSeat(late.t, 0, 0, 1);
  });

  it("mode C: pickZone, assignAuto centre-out in rank order, blind seats only after seating closes", async () => {
    const { ticket, seats, users } = await deploy(3);
    await seats.setSeatMap(["A"], [0], [1], [3]);
    const dl = (await now()) + 1200;
    await seats.setSeatMode(2, 0, 0, dl);
    for (let i = 0; i < 3; i++) await ticket.connect(users[i]).register(meId(`u${i}`));
    await ticket.drawWinners();
    const winners = [...(await ticket.getWinners())];
    const idx = (h) => [...Array(3).keys()].find((k) => meId(`u${k}`) === h);
    for (const w of winners) await ticket.connect(users[idx(w)]).claimTicket(w, { value: PRICE });
    const rows = [];
    for (let t = 1; t <= 3; t++) {
      const h = await ticket.tokenMeId(t);
      await expectRevert(seats.connect(users[idx(h)]).pickSeat(t, 0, 0, 0), "seats are assigned");
      await seats.connect(users[idx(h)]).pickZone(t, 0);
      rows.push({ t, r: Number(await ticket.rankOf(h)) });
    }
    rows.sort((a, b) => a.r - b.r);
    await expectRevert(seats.assignAuto([...rows].reverse().map((x) => x.t)), "not in rank order");
    await seats.assignAuto(rows.map((x) => x.t));
    const col = async (t) => (await seats.seatOf(t)).col;
    expect(await col(rows[0].t)).to.equal(1n); // centre first
    expect(await col(rows[1].t)).to.equal(0n);
    expect(await col(rows[2].t)).to.equal(2n);
    expect(await seats.autoPending()).to.equal(0n);
  });

  it("TicketNFT stays within EIP-170", async () => {
    const { ticket } = await deploy(1);
    const code = await ethers.provider.getCode(await ticket.getAddress());
    expect((code.length - 2) / 2).to.be.at.most(24576);
  });
});
