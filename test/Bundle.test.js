import { describe, it } from "node:test";
import { expect } from "chai";
import { network } from "hardhat";
import { runDraw } from "../verification/verify-draw.js";

const { ethers } = await network.create();

async function expectRevert(promise, reason) {
  try {
    await promise;
  } catch (err) {
    const msg = err && err.message ? err.message : String(err);
    if (reason && !msg.includes(reason)) {
      throw new Error(`expected revert "${reason}", got: ${msg.slice(0, 300)}`);
    }
    return;
  }
  throw new Error(`expected revert "${reason}" but call succeeded`);
}

function meId(name) {
  return ethers.keccak256(ethers.toUtf8Bytes(name));
}

const PRICE = ethers.parseEther("1"); // 1 MEC ticket face value
const BLIND_PRICE = ethers.parseEther("0.5");
const SEED = ethers.keccak256(ethers.toUtf8Bytes("ME Live 2026 seed"));

// Bundle ids: 0 ticket only, 1 transport, 2 lodging,
// 3 transport+lodging, 4 full (transport+lodging+food/travel).
const ADDON = {
  0: ethers.parseEther("0"),
  1: ethers.parseEther("0.3"),
  2: ethers.parseEther("0.8"),
  3: ethers.parseEther("1.1"),
  4: ethers.parseEther("1.6"),
};

const DEFAULT_OPTIONS = {
  multiRoundDraw: false,
  split8020: false,
  guarantee: false,
  commitmentDraw: false,
  ticketBundle: false,
  fragmentation: false,
  rental: false,
  seasonPass: false,
};
const BUNDLE_OPTIONS = { ...DEFAULT_OPTIONS, ticketBundle: true };

async function deploy(totalTickets = 10, options = BUNDLE_OPTIONS) {
  const [organizer, ...users] = await ethers.getSigners();
  const TicketNFT = await ethers.getContractFactory("TicketNFT");
  const meRegistry = await (await ethers.getContractFactory("MeTicketRegistry")).deploy(organizer.address);
  await meRegistry.waitForDeployment();
  const ticket = await TicketNFT.deploy(
    organizer.address,
    totalTickets,
    PRICE,
    BLIND_PRICE,
    SEED,
    options,
    await meRegistry.getAddress()
  );
  await ticket.waitForDeployment();
  await (await meRegistry.setEvent(await ticket.getAddress(), true)).wait();
  return { ticket, organizer, users };
}

async function registerSingles(ticket, users, names) {
  for (let i = 0; i < names.length; i++) {
    await ticket.connect(users[i]).register(meId(names[i]));
  }
}

describe("ME Ticket — ticket bundles (organizer selector ON for ME Live 2026 demo)", function () {
  it("bundle add-on prices are fixed: transport 0.3, lodging 0.8, both 1.1, full 1.6 MEC", async function () {
    const { ticket } = await deploy();
    for (const [id, addon] of Object.entries(ADDON)) {
      expect(await ticket.bundleAddon(Number(id))).to.equal(addon);
    }
    await expectRevert(ticket.bundleAddon(5), "unknown bundle");
    expect(await ticket.BUNDLE_FULL()).to.equal(4n);
  });

  it("bundles are rejected when the selector is off, accepted when on", async function () {
    const off = await deploy(10, DEFAULT_OPTIONS);
    await expectRevert(
      off.ticket.connect(off.users[0]).registerWithBundle(meId("a"), 1),
      "bundles not enabled"
    );
    await expectRevert(
      off.ticket
        .connect(off.users[0])
        .registerGroupWithBundle([meId("a"), meId("b")], 2),
      "bundles not enabled"
    );
    // Plain registration (ticket only) still works with the selector off.
    await off.ticket.connect(off.users[0]).register(meId("a"));
    expect(await off.ticket.bundleOf(meId("a"))).to.equal(0n);

    const on = await deploy();
    await on.ticket.connect(on.users[0]).registerWithBundle(meId("a"), 1);
    expect(await on.ticket.bundleOf(meId("a"))).to.equal(1n);
    await expectRevert(
      on.ticket.connect(on.users[1]).registerWithBundle(meId("b"), 5),
      "unknown bundle"
    );
  });

  it("claim price = ticket + bundle add-on; ticket records the bundle", async function () {
    const { ticket, users } = await deploy(2);
    // 2 tickets, 3 registrants: "a" chooses lodging (1 + 0.8 = 1.8 MEC),
    // "b" ticket only, "c" full bundle (not a winner here, no claim).
    await ticket.connect(users[0]).registerWithBundle(meId("a"), 2);
    await ticket.connect(users[1]).register(meId("b"));
    await ticket.connect(users[2]).registerWithBundle(meId("c"), 4);
    expect(await ticket.priceFor(meId("a"))).to.equal(ethers.parseEther("1.8"));
    expect(await ticket.priceFor(meId("b"))).to.equal(PRICE);
    expect(await ticket.priceFor(meId("c"))).to.equal(ethers.parseEther("2.6"));
    await ticket.drawWinners();
    const winners = await ticket.getWinners();
    // Claim every winner at the price the contract quotes.
    for (const w of winners) {
      const idx = ["a", "b", "c"].findIndex((n) => meId(n) === w);
      const price = await ticket.priceFor(w);
      const blind = await ticket.isBlindBoxWinner(w);
      // Blind-box winners pay blind price + bundle add-on instead.
      const expected = blind
        ? BLIND_PRICE + ADDON[Number(await ticket.bundleOf(w))]
        : PRICE + ADDON[Number(await ticket.bundleOf(w))];
      expect(price).to.equal(expected);
      await ticket.connect(users[idx]).claimTicket(w, { value: price });
    }
    expect(await ticket.mintedCount()).to.equal(2n);
    // The ticket stores its bundle and the full amount paid.
    let aPaid = null;
    let aBundle = null;
    for (let tid = 1; tid <= 2; tid++) {
      if ((await ticket.tokenMeId(tid)) === meId("a")) {
        aPaid = await ticket.tokenPricePaid(tid);
        aBundle = await ticket.tokenBundle(tid);
      }
    }
    if (aPaid !== null) {
      // "a" won: lodging bundle, 1 + 0.8 = 1.8 MEC (no blind-box here:
      // 2 tickets => blindBoxCount 0).
      expect(aBundle).to.equal(2n);
      expect(aPaid).to.equal(ethers.parseEther("1.8"));
    }
  });

  it("group bundle: one bundle for the whole group, every member pays it", async function () {
    // 2 tickets, only the group of 2 registers: both win for sure.
    const { ticket, users } = await deploy(2);
    await ticket
      .connect(users[0])
      .registerGroupWithBundle([meId("g1"), meId("g2")], 3); // transport+lodging, 1.1 add-on
    expect(await ticket.bundleOf(meId("g1"))).to.equal(3n);
    expect(await ticket.bundleOf(meId("g2"))).to.equal(3n);
    expect(await ticket.priceFor(meId("g1"))).to.equal(ethers.parseEther("2.1"));
    await ticket.drawWinners();
    const winners = await ticket.getWinners();
    expect(winners).to.include(meId("g1"));
    expect(winners).to.include(meId("g2"));
    // Group leader claims for the group, 2.1 MEC each.
    for (const n of ["g1", "g2"]) {
      await ticket
        .connect(users[0])
        .claimTicket(meId(n), { value: ethers.parseEther("2.1") });
    }
    expect(await ticket.mintedCount()).to.equal(2n);
    expect(await ticket.tokenBundle(1)).to.equal(3n);
    expect(await ticket.tokenBundle(2)).to.equal(3n);
    expect(await ticket.tokenPricePaid(1)).to.equal(ethers.parseEther("2.1"));
  });

  it("bundle does not affect the draw: winners match the verification tool, which takes no bundle input", async function () {
    // Two separate deploys draw at different blocks, so their blockhash
    // seed differs — comparing two contracts directly would fail even
    // with bundles off. Instead: the draw result must match the
    // verification tool's recomputation from the same randomness, and
    // the tool's inputs are only (groups, tickets, randomness) — no
    // bundle anywhere. Weights also move exactly as the locked rules say.
    const { ticket, users } = await deploy(3);
    const names = ["a", "b", "c", "d", "e", "f"];
    for (let i = 0; i < names.length; i++) {
      await ticket.connect(users[i]).registerWithBundle(meId(names[i]), (i % 4) + 1);
    }
    const tx = await ticket.drawWinners();
    const receipt = await tx.wait();
    const drawBlock = await ethers.provider.getBlock(receipt.blockNumber - 1);
    const randomness = await ticket.drawRandomness();
    expect(await ticket.computeRandomness(drawBlock.hash)).to.equal(randomness);
    const groups = names.map((n) => ({ members: [n] }));
    const tool = runDraw(groups, 3, randomness);
    const winners = await ticket.getWinners();
    expect(tool.winners.map(meId)).to.deep.equal([...winners]);
    expect(tool.waitlist.map(meId)).to.deep.equal([...(await ticket.getWaitlist())]);
    // Winners reset to base, losers +2% — regardless of bundle chosen.
    expect(await ticket.weightOf(winners[0])).to.equal(10000n);
    expect(await ticket.weightOf((await ticket.getWaitlist())[0])).to.equal(10200n);
  });

  it("return refunds the full bundle amount (ticket + add-on) in MEC", async function () {
    // 1 ticket, only "a" registers: wins for sure, no blind-box (1 * 5% = 0).
    const { ticket, users } = await deploy(1);
    await ticket.connect(users[0]).registerWithBundle(meId("a"), 4); // full, 2.6 MEC
    await ticket.drawWinners();
    expect(await ticket.getWinners()).to.deep.equal([meId("a")]);
    await ticket.connect(users[0]).claimTicket(meId("a"), { value: ethers.parseEther("2.6") });
    const balBefore = await ethers.provider.getBalance(users[0].address);
    const tx = await ticket.connect(users[0]).returnTicket(1);
    const receipt = await tx.wait();
    const gasUsed = receipt.gasUsed * receipt.gasPrice;
    const balAfter = await ethers.provider.getBalance(users[0].address);
    expect(balAfter - balBefore + gasUsed).to.equal(ethers.parseEther("2.6")); // full bundle refund
  });

  it("blind-box winner with a bundle pays blind price + bundle add-on", async function () {
    // 100 tickets => 5 blind-box; only 2 registrants, both win as blind-box.
    const { ticket, users } = await deploy(100);
    await ticket.connect(users[0]).registerWithBundle(meId("a"), 1); // transport
    await ticket.connect(users[1]).registerWithBundle(meId("b"), 0);
    await ticket.drawWinners();
    expect(await ticket.isBlindBoxWinner(meId("a"))).to.equal(true);
    expect(await ticket.priceFor(meId("a"))).to.equal(
      ethers.parseEther("0.8") // 0.5 blind + 0.3 transport
    );
    await ticket
      .connect(users[0])
      .claimTicket(meId("a"), { value: ethers.parseEther("0.8") });
    expect(await ticket.tokenPricePaid(1)).to.equal(ethers.parseEther("0.8"));
    expect(await ticket.tokenBundle(1)).to.equal(1n);
    // The blind-box hidden URI does NOT leak the bundle (seat hidden
    // until reveal) — the bundle lives on-chain in tokenBundle.
    expect(await ticket.tokenURI(1)).to.equal("ipfs://meticket/blindbox/hidden");
    // Check-in flips to the collectible edition and keeps the bundle on it.
    await ticket.checkIn(1, meId("a"));
    const uri = await ticket.tokenURI(1);
    expect(uri).to.include("collectible");
    expect(uri).to.include("/bundle-1");
  });

  it("cancellation refunds the full bundle amount for every ticket", async function () {
    const { ticket, organizer, users } = await deploy(10);
    await ticket.connect(users[0]).registerWithBundle(meId("a"), 3); // 2.1 MEC
    await ticket.connect(users[1]).registerWithBundle(meId("b"), 1); // 1.3 MEC
    await ticket.connect(users[2]).register(meId("c")); // 1 MEC
    await ticket.drawWinners();
    const winners = await ticket.getWinners();
    const before = new Map();
    for (const w of winners) {
      const idx = ["a", "b", "c"].findIndex((n) => meId(n) === w);
      const price = await ticket.priceFor(w);
      await ticket.connect(users[idx]).claimTicket(w, { value: price });
      before.set(users[idx].address, await ethers.provider.getBalance(users[idx].address));
    }
    await ticket.connect(organizer).cancelEvent();
    for (const w of winners) {
      const idx = ["a", "b", "c"].findIndex((n) => meId(n) === w);
      const price = await ticket.priceFor(w);
      const after = await ethers.provider.getBalance(users[idx].address);
      expect(after - before.get(users[idx].address)).to.equal(price);
    }
    expect(await ethers.provider.getBalance(await ticket.getAddress())).to.equal(0n);
  });
});
