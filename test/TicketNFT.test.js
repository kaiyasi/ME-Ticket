import { describe, it } from "node:test";
import { expect } from "chai";
import { network } from "hardhat";

const { ethers } = await network.create();

// Plain-chai revert helper (hardhat-chai-matchers is not used: its latest
// release does not work with Hardhat 3 in this environment).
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

const PRICE = ethers.parseEther("1"); // 1 MEC face value
const BLIND_PRICE = ethers.parseEther("0.5"); // blind-box cheaper than general
const SEED = ethers.keccak256(ethers.toUtf8Bytes("ME Live 2026 seed"));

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

async function deploy(totalTickets = 10, options = DEFAULT_OPTIONS) {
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

/** Register `names` as singles, each from its own signer. */
async function registerSingles(ticket, users, names) {
  for (let i = 0; i < names.length; i++) {
    await ticket.connect(users[i]).register(meId(names[i]));
  }
}

describe("ME Ticket — locked plan rules", function () {
  it("seed recomputation matches: anyone can recompute the draw from the published seed", async function () {
    const { ticket } = await deploy();
    const blockHash = ethers.keccak256(ethers.toUtf8Bytes("some block hash"));
    const expected = ethers.solidityPackedKeccak256(
      ["bytes32", "bytes32"],
      [SEED, blockHash]
    );
    expect(await ticket.computeRandomness(blockHash)).to.equal(expected);
    expect(await ticket.publishedSeed()).to.equal(SEED);
  });

  it("duplicate ME ID registration is rejected", async function () {
    const { ticket, users } = await deploy();
    await ticket.connect(users[0]).register(meId("alice"));
    await expectRevert(
      ticket.connect(users[1]).register(meId("alice")),
      "duplicate ME ID"
    );
    // Same wallet re-registering the same ME ID is also rejected.
    await expectRevert(
      ticket.connect(users[0]).register(meId("alice")),
      "duplicate ME ID"
    );
  });

  it("group is not split: all members win together or waitlist together", async function () {
    const { ticket, users } = await deploy(10);
    // Group of 3 + 9 singles = 12 registrants, 10 tickets.
    await ticket.connect(users[0]).registerGroup([meId("g1"), meId("g2"), meId("g3")]);
    await registerSingles(ticket, users.slice(1), [
      "s1", "s2", "s3", "s4", "s5", "s6", "s7", "s8", "s9",
    ]);
    await ticket.drawWinners();
    const winners = await ticket.getWinners();
    const waitlist = await ticket.getWaitlist();
    expect(winners.length + waitlist.length).to.equal(12);
    const groupStatus = ["g1", "g2", "g3"].map((n) =>
      winners.includes(meId(n)) ? "win" : "wait"
    );
    expect(new Set(groupStatus).size).to.equal(1, "group members split");
    // Winners' weight resets to base; non-winners get the +2% miss tweak.
    for (const name of ["g1", "g2", "g3"]) {
      const w = await ticket.weightOf(meId(name));
      expect(w).to.equal(groupStatus[0] === "win" ? 10000n : 10200n);
    }
  });

  it("single draw only by default: a second draw reverts", async function () {
    const { ticket, users } = await deploy(2);
    await registerSingles(ticket, users, ["a", "b", "c"]);
    await ticket.drawWinners();
    await expectRevert(ticket.drawWinners(), "single draw only");
  });

  it("return goes to waitlist #1 automatically", async function () {
    const { ticket, users } = await deploy(2);
    await registerSingles(ticket, users, ["a", "b", "c"]);
    await ticket.drawWinners();
    const winners = await ticket.getWinners();
    const waitlistBefore = await ticket.getWaitlist();
    expect(winners.length).to.equal(2);
    expect(waitlistBefore.length).to.equal(1);
    const waitlisted = waitlistBefore[0];

    // The winner claims, then returns the ticket at face value.
    const winnerIdx = winners[0] === meId("a") ? 0 : winners[0] === meId("b") ? 1 : 2;
    const winnerSigner = users[winnerIdx];
    const winnerMeId = winners[0];
    const isBlind = await ticket.isBlindBoxWinner(winnerMeId);
    const price = isBlind ? BLIND_PRICE : PRICE;
    await ticket.connect(winnerSigner).claimTicket(winnerMeId, { value: price });
    const balBefore = await ethers.provider.getBalance(winnerSigner.address);
    const tx = await ticket.connect(winnerSigner).returnTicket(1);
    const receipt = await tx.wait();
    const gasUsed = receipt.gasUsed * receipt.gasPrice;
    const balAfter = await ethers.provider.getBalance(winnerSigner.address);
    expect(balAfter - balBefore + gasUsed).to.equal(price); // face-value refund

    // Waitlist #1 is now a winner and can claim.
    expect(await ticket.isWinner(waitlisted)).to.equal(true);
    expect(await ticket.getWaitlist()).to.have.length(0);
    const waitlistedIdx = ["a", "b", "c"].findIndex((n) => meId(n) === waitlisted);
    const wlIsBlind = await ticket.isBlindBoxWinner(waitlisted);
    await ticket.connect(users[waitlistedIdx]).claimTicket(waitlisted, {
      value: wlIsBlind ? BLIND_PRICE : PRICE,
    });
    expect(await ticket.ownerOf(2)).to.equal(users[waitlistedIdx].address);
  });

  it("other person's ME ID is rejected at check-in", async function () {
    const { ticket, users } = await deploy(2);
    await registerSingles(ticket, users, ["a", "b"]);
    await ticket.drawWinners();
    const winners = await ticket.getWinners();
    const winnerMeId = winners[0];
    const winnerIdx = ["a", "b"].findIndex((n) => meId(n) === winnerMeId);
    const isBlind = await ticket.isBlindBoxWinner(winnerMeId);
    await ticket.connect(users[winnerIdx]).claimTicket(winnerMeId, {
      value: isBlind ? BLIND_PRICE : PRICE,
    });
    const otherMeId = winnerMeId === meId("a") ? meId("b") : meId("a");
    await expectRevert(
      ticket.checkIn(1, otherMeId),
      "ticket ME ID does not match"
    );
    // Correct ME ID checks in and the NFT becomes the collectible edition.
    const uriBefore = await ticket.tokenURI(1);
    await ticket.checkIn(1, winnerMeId);
    const uriAfter = await ticket.tokenURI(1);
    expect(uriBefore).to.not.equal(uriAfter);
    expect(uriAfter).to.include("collectible");
  });

  it("expired claim goes to the next waitlist person", async function () {
    const { ticket, users } = await deploy(1);
    await registerSingles(ticket, users, ["a", "b"]);
    await ticket.drawWinners();
    const winners = await ticket.getWinners();
    const waitlist = await ticket.getWaitlist();
    expect(winners.length).to.equal(1);
    expect(waitlist.length).to.equal(1);
    // Move past the 24h claim window, then expire the unclaimed win.
    await ethers.provider.send("evm_increaseTime", [25 * 60 * 60]);
    await ethers.provider.send("evm_mine");
    await ticket.expireClaim(winners[0]);
    expect(await ticket.isWinner(waitlist[0])).to.equal(true);
    const wlIdx = ["a", "b"].findIndex((n) => meId(n) === waitlist[0]);
    const isBlind = await ticket.isBlindBoxWinner(waitlist[0]);
    await ticket.connect(users[wlIdx]).claimTicket(waitlist[0], {
      value: isBlind ? BLIND_PRICE : PRICE,
    });
  });

  it("simulated cancellation refunds all tickets in MEC at face value", async function () {
    const { ticket, organizer, users } = await deploy(10);
    await registerSingles(ticket, users, ["a", "b", "c"]);
    await ticket.drawWinners();
    const winners = await ticket.getWinners();
    // Note: 10 tickets, 3 registrants — all win; blind-box count is 0
    // (10 * 5% = 0), so every claim pays the full face value.
    const claimed = [];
    for (const w of winners) {
      const idx = ["a", "b", "c"].findIndex((n) => meId(n) === w);
      await ticket.connect(users[idx]).claimTicket(w, { value: PRICE });
      claimed.push(users[idx]);
    }
    // Balances right before cancellation (claims already paid).
    const before = [];
    for (const signer of claimed) {
      before.push(await ethers.provider.getBalance(signer.address));
    }
    await ticket.connect(organizer).cancelEvent();
    for (let i = 0; i < claimed.length; i++) {
      const after = await ethers.provider.getBalance(claimed[i].address);
      expect(after - before[i]).to.equal(PRICE); // full face-value refund
    }
    expect(await ticket.cancelled()).to.equal(true);
  });

  it("blind-box is ~5% of total, cheaper, seats hidden until general sells out", async function () {
    const { ticket } = await deploy(100);
    expect(await ticket.blindBoxCount()).to.equal(5n);
    expect(await ticket.generalTickets()).to.equal(95n);
    expect(await ticket.blindBoxPrice()).to.be.lt(await ticket.ticketPrice());
    await expectRevert(ticket.revealBlindBox(), "general tickets not sold out");
  });

  it("blind-box edge: fewer winners than blind-box count does not underflow", async function () {
    // 100 tickets => blindBoxCount 5, but only 3 registrants win.
    // isBlindBoxWinner used to underflow on winnerIds.length - blindBoxCount
    // and claimTicket reverted for every winner (fixed 2026-12-03).
    const { ticket, users } = await deploy(100);
    await registerSingles(ticket, users, ["a", "b", "c"]);
    await ticket.drawWinners();
    const winners = await ticket.getWinners();
    expect(winners.length).to.equal(3);
    for (const w of winners) {
      expect(await ticket.isBlindBoxWinner(w)).to.equal(true);
      const idx = ["a", "b", "c"].findIndex((n) => meId(n) === w);
      await ticket.connect(users[idx]).claimTicket(w, { value: BLIND_PRICE });
    }
    expect(await ticket.mintedCount()).to.equal(3n);
  });

  it("organizer selector defaults are the locked rules", async function () {
    const { ticket } = await deploy();
    const opts = await ticket.options();
    expect(opts.multiRoundDraw).to.equal(false);
    expect(opts.split8020).to.equal(false);
    expect(opts.guarantee).to.equal(false);
    expect(opts.commitmentDraw).to.equal(false);
    expect(opts.ticketBundle).to.equal(false);
    expect(opts.fragmentation).to.equal(false);
    expect(opts.rental).to.equal(false);
    expect(opts.seasonPass).to.equal(false);
  });

  it("no-show without return reduces weight with no floor", async function () {
    const { ticket, organizer, users } = await deploy(2);
    await registerSingles(ticket, users, ["a", "b"]);
    await ticket.drawWinners();
    const winners = await ticket.getWinners();
    const winnerMeId = winners[0];
    const winnerIdx = ["a", "b"].findIndex((n) => meId(n) === winnerMeId);
    const isBlind = await ticket.isBlindBoxWinner(winnerMeId);
    await ticket.connect(users[winnerIdx]).claimTicket(winnerMeId, {
      value: isBlind ? BLIND_PRICE : PRICE,
    });
    // Claimed but never checked in -> no-show.
    await ticket.connect(organizer).settleNoShows();
    expect(await ticket.weightOf(winnerMeId)).to.equal(10000n - 500n);
    // A second settle does not deduct again for the same ticket.
    await ticket.connect(organizer).settleNoShows();
    expect(await ticket.weightOf(winnerMeId)).to.equal(10000n - 500n);
  });
});
