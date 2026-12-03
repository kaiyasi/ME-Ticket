import { describe, it } from "node:test";
import { expect } from "chai";
import { network } from "hardhat";
import {
  parseSeed,
  computeRandomness,
  runDraw,
} from "../verification/verify-draw.js";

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

const PRICE = ethers.parseEther("1"); // 1 MEC face value
const BLIND_PRICE = ethers.parseEther("0.5");
const SEED_TEXT = "ME Live 2026 seed";
const SEED = ethers.keccak256(ethers.toUtf8Bytes(SEED_TEXT));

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

async function deploy(totalTickets = 100, options = DEFAULT_OPTIONS) {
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

describe("ME Ticket — ME Live 2026 end-to-end (100 tickets, 1,000 registrants)", function () {
  it("full demo flow on local Hardhat", async function () {
    const { ticket, organizer, users } = await deploy(100);
    const leaders = [organizer, ...users.slice(0, 9)];

    // ---- 1. Register 1,000 people: 200 groups of 4 + 100 groups of 2 ----
    // Groups are registered by a rotating group leader; the contract stores
    // the registering wallet per member, so the leader claims for the group.
    const groups = []; // { members: [labels], leader: signer }
    let n = 0;
    let g = 0;
    for (let i = 0; i < 200; i++) {
      const members = [0, 1, 2, 3].map(() => `fan-${++n}`);
      const leader = leaders[g++ % leaders.length];
      await ticket
        .connect(leader)
        .registerGroup(members.map(meId));
      groups.push({ members, leader });
    }
    for (let i = 0; i < 100; i++) {
      const members = [0, 1].map(() => `fan-${++n}`);
      const leader = leaders[g++ % leaders.length];
      await ticket
        .connect(leader)
        .registerGroup(members.map(meId));
      groups.push({ members, leader });
    }
    expect(n).to.equal(1000);
    expect(await ticket.registrantCount()).to.equal(1000n);

    // ---- 2. Single draw ----
    const tx = await ticket.drawWinners();
    const receipt = await tx.wait();
    console.log(`      draw gas used: ${receipt.gasUsed}`);
    const winners = await ticket.getWinners();
    const waitlist = await ticket.getWaitlist();
    expect(winners.length).to.equal(100);
    expect(waitlist.length).to.equal(900);
    expect(await ticket.blindBoxCount()).to.equal(5n);
    expect(await ticket.generalTickets()).to.equal(95n);
    // Second draw reverts (single draw only).
    await expectRevert(ticket.drawWinners(), "single draw only");

    // Groups are never split: every group is all-win or all-waitlist.
    const winnerSet = new Set(winners.map((w) => w.toLowerCase()));
    for (const grp of groups) {
      const statuses = grp.members.map((m) =>
        winnerSet.has(meId(m).toLowerCase()) ? "win" : "wait"
      );
      expect(new Set(statuses).size).to.equal(1, "group split");
    }
    // Winners' weight reset to base; non-winners got the +2% miss tweak.
    expect(await ticket.weightOf(winners[0])).to.equal(10000n);
    expect(await ticket.weightOf(waitlist[0])).to.equal(10200n);
    expect(await ticket.waitlistPositionOf(waitlist[0])).to.equal(1n);
    expect(await ticket.waitlistPositionOf(winners[0])).to.equal(0n);

    // ---- 3. Verification tool reproduces the on-chain draw at full scale ----
    const drawBlock = await ethers.provider.getBlock(receipt.blockNumber - 1);
    const drawRandomness = await ticket.drawRandomness();
    expect(await ticket.computeRandomness(drawBlock.hash)).to.equal(drawRandomness);
    const tool = runDraw(groups, 100, drawRandomness);
    expect(tool.winners.length).to.equal(100);
    expect(tool.waitlist.length).to.equal(900);
    expect(tool.blindBoxWinners.length).to.equal(5);
    expect(tool.winners.map(meId)).to.deep.equal([...winners]);
    expect(tool.waitlist.map(meId)).to.deep.equal([...waitlist]);
    expect(parseSeed(SEED_TEXT)).to.equal(SEED);
    expect(computeRandomness(SEED, drawBlock.hash)).to.equal(drawRandomness);

    // ---- 4. Claim 97 winners in MEC within the 24h window ----
    // Claim in winner order; price is looked up per winner because the
    // last 5 winners pay the cheaper blind-box price.
    const leaderOf = new Map();
    for (const grp of groups) {
      for (const m of grp.members) leaderOf.set(m, grp.leader);
    }
    const labelOf = new Map(winners.map((w) => [w.toLowerCase(), null]));
    for (const grp of groups) {
      for (const m of grp.members) labelOf.set(meId(m).toLowerCase(), m);
    }
    const claimedTokenOf = new Map(); // winner label -> tokenId
    let minted = 0;
    async function claimWinner(winnerHash) {
      const label = labelOf.get(winnerHash.toLowerCase());
      const blind = await ticket.isBlindBoxWinner(winnerHash);
      const price = blind ? BLIND_PRICE : PRICE;
      const leader = leaderOf.get(label);
      await ticket.connect(leader).claimTicket(winnerHash, { value: price });
      minted++;
      claimedTokenOf.set(label, minted);
      return { label, blind, price };
    }
    for (let i = 0; i < 97; i++) {
      await claimWinner(winners[i]);
    }
    expect(await ticket.mintedCount()).to.equal(97n);
    expect(await ticket.generalClaimed()).to.equal(95n);
    expect(await ticket.blindBoxClaimed()).to.equal(2n);
    // Unclaimed winners: the last 3 (all blind-box).
    const unclaimed = winners.slice(97);
    expect(unclaimed.length).to.equal(3);

    // ---- 5. Transfer once, at face value, 5% royalty to the organizer ----
    // Buyer-initiated: the buyer (a waitlisted person) calls and pays the
    // face value in MEC; the contract splits it — 5% royalty to the
    // organizer, 95% to the seller — and moves the ticket to the buyer.
    const transferWinner = winners[0];
    const transferLabel = labelOf.get(transferWinner.toLowerCase());
    const transferToken = claimedTokenOf.get(transferLabel);
    const seller = leaderOf.get(transferLabel);
    const buyer = users[users.length - 1];
    const orgBalBefore = await ethers.provider.getBalance(organizer.address);
    const sellerBalBefore = await ethers.provider.getBalance(seller.address);
    const buyerBalBefore = await ethers.provider.getBalance(buyer.address);
    const transferTx = await ticket
      .connect(buyer)
      .transferTicket(transferToken, buyer.address, waitlist[0], {
        value: PRICE,
      });
    const transferReceipt = await transferTx.wait();
    // Royalty is asserted from the emitted event.
    const transferEvent = transferReceipt.logs
      .map((l) => {
        try {
          return ticket.interface.parseLog(l);
        } catch {
          return null;
        }
      })
      .find((e) => e && e.name === "Transferred");
    expect(transferEvent).to.not.equal(undefined);
    expect(transferEvent.args.royalty).to.equal(ethers.parseEther("0.05")); // 5% royalty
    // Organizer gets the 5% royalty (plus the 95% seller share if the
    // seller IS the organizer); the seller gets 95% (or 100% if they are
    // the organizer); the buyer paid the face value plus gas. Neither
    // the organizer nor the seller pays gas here — the buyer calls.
    const sellerIsOrganizer = seller.address === organizer.address;
    expect(await ethers.provider.getBalance(organizer.address)).to.equal(
      orgBalBefore + (sellerIsOrganizer ? PRICE : ethers.parseEther("0.05"))
    );
    expect(await ethers.provider.getBalance(seller.address)).to.equal(
      sellerBalBefore +
        (sellerIsOrganizer ? PRICE : ethers.parseEther("0.95"))
    );
    expect(await ethers.provider.getBalance(buyer.address)).to.be.lt(
      buyerBalBefore - PRICE
    );
    expect(await ticket.ownerOf(transferToken)).to.equal(buyer.address);
    expect(await ticket.tokenMeId(transferToken)).to.equal(waitlist[0]);
    // The recipient now holds a ticket, so they leave the waitlist:
    // waitlist shrinks by one and their position is 0.
    expect((await ticket.getWaitlist()).length).to.equal(899);
    expect(await ticket.waitlistPositionOf(waitlist[0])).to.equal(0n);
    expect(await ticket.getWaitlist()).to.not.include(waitlist[0]);
    // A second transfer of the same ticket reverts.
    await expectRevert(
      ticket
        .connect(buyer)
        .transferTicket(transferToken, buyer.address, waitlist[1], {
          value: PRICE,
        }),
      "transfer limited to once"
    );

    // ---- 6. Return to the official pool: face-value refund, waitlist #1 promoted ----
    // Waitlist #1 is now the person after the transfer recipient, and the
    // promoted person must NOT be the transfer recipient (they already
    // hold a ticket — one person, one ticket).
    const waitlistAfterTransfer = await ticket.getWaitlist();
    const waitlistHeadBefore = waitlistAfterTransfer[0];
    expect(waitlistHeadBefore).to.not.equal(waitlist[0]);
    const returnWinner = winners[1];
    const returnLabel = labelOf.get(returnWinner.toLowerCase());
    const returnToken = claimedTokenOf.get(returnLabel);
    const returnLeader = leaderOf.get(returnLabel);
    const balBefore = await ethers.provider.getBalance(returnLeader.address);
    const retTx = await ticket.connect(returnLeader).returnTicket(returnToken);
    const retReceipt = await retTx.wait();
    const retGas = retReceipt.gasUsed * retReceipt.gasPrice;
    const balAfter = await ethers.provider.getBalance(returnLeader.address);
    expect(balAfter - balBefore + retGas).to.equal(PRICE); // face-value refund
    expect(await ticket.isWinner(waitlistHeadBefore)).to.equal(true);
    expect((await ticket.getWaitlist()).length).to.equal(898); // 900 - 1 transferred out - 1 promoted
    expect((await ticket.getWaitlist())[0]).to.not.equal(waitlistHeadBefore);
    // The returned person is dropped: not back on the waitlist.
    expect(await ticket.waitlistPositionOf(returnWinner)).to.equal(0n);
    expect(await ticket.getWaitlist()).to.not.include(returnWinner);
    // The promoted person claims (inherits the returned seat: winners[1]
    // was a general seat, so the promoted person pays the general price).
    const promoted1 = await claimWinner(waitlistHeadBefore);
    expect(await ticket.mintedCount()).to.equal(98n);

    // ---- 7. Expired claim: 25h later, unclaimed win goes to the next waitlist person ----
    await ethers.provider.send("evm_increaseTime", [25 * 60 * 60]);
    await ethers.provider.send("evm_mine");
    const waitlistNow = await ticket.getWaitlist();
    await ticket.expireClaim(unclaimed[0]);
    expect(await ticket.isWinner(unclaimed[0])).to.equal(false);
    expect(await ticket.getWaitlist()).to.not.include(unclaimed[0]);
    expect(await ticket.isWinner(waitlistNow[0])).to.equal(true);
    await claimWinner(waitlistNow[0]);
    // Remaining unclaimed winners claim inside the fresh 24h window.
    await claimWinner(unclaimed[1]);
    await claimWinner(unclaimed[2]);
    expect(await ticket.mintedCount()).to.equal(101n);
    // 95 general (first claims) + 1 general (promoted into the returned
    // general seat) = 96 general; 5 blind-box (2 first claims + 1 promoted
    // into the expired blind seat + the last 2 unclaimed blind winners).
    expect(await ticket.generalClaimed()).to.equal(96n);
    expect(await ticket.blindBoxClaimed()).to.equal(5n);

    // ---- 8. Blind-box reveal (general tickets sold out) + check-in flips to gold ----
    await ticket.connect(organizer).revealBlindBox();
    expect(await ticket.blindBoxRevealed()).to.equal(true);
    // A real blind-box winner (last unclaimed winner) had a hidden URI
    // until the reveal; now it shows the dynamic ticket.
    const blindTokenId = claimedTokenOf.get(
      labelOf.get(unclaimed[2].toLowerCase())
    );
    expect(await ticket.tokenURI(blindTokenId)).to.not.include("hidden");
    expect(await ticket.tokenIsBlindBox(blindTokenId)).to.equal(true);

    const checkinLabel = labelOf.get(winners[2].toLowerCase());
    const checkinToken = claimedTokenOf.get(checkinLabel);
    const checkinLeader = leaderOf.get(checkinLabel);
    const uriBefore = await ticket.tokenURI(checkinToken);
    await expectRevert(
      ticket.checkIn(checkinToken, meId("someone-else")),
      "ticket ME ID does not match"
    );
    await ticket.checkIn(checkinToken, winners[2]);
    const uriAfter = await ticket.tokenURI(checkinToken);
    expect(uriBefore).to.not.equal(uriAfter);
    expect(uriAfter).to.include("collectible"); // gold collectible edition

    // ---- 9. No-show: claimed but never checked in loses 5% weight, no floor ----
    expect(await ticket.weightOf(winners[3])).to.equal(10000n);
    await ticket.connect(organizer).settleNoShows();
    expect(await ticket.weightOf(winners[3])).to.equal(9500n);
    expect(await ticket.weightOf(winners[2])).to.equal(10100n); // checked in: attendance +1%
    await ticket.connect(organizer).settleNoShows(); // not deducted twice
    expect(await ticket.weightOf(winners[3])).to.equal(9500n);

    // ---- 10. Cancellation refunds every outstanding ticket at face value ----
    // 101 tokens minted, 1 burned on return => 100 live tickets. (Distinct
    // holder wallets are fewer: group leaders claim for their groups.)
    let liveTokens = 0;
    const holderAddrs = new Set();
    for (let tid = 1; tid <= 101; tid++) {
      try {
        holderAddrs.add(await ticket.ownerOf(tid));
        liveTokens++;
      } catch {
        // burned (returned) token: no owner
      }
    }
    expect(liveTokens).to.equal(100);
    const sampleHolder = [...holderAddrs][0];
    const sampleBefore = await ethers.provider.getBalance(sampleHolder);
    await ticket.connect(organizer).cancelEvent();
    expect(await ticket.cancelled()).to.equal(true);
    const sampleAfter = await ethers.provider.getBalance(sampleHolder);
    expect(sampleAfter > sampleBefore).to.equal(true); // refunded at face value

    console.log(
      `      E2E summary: 1000 registrants, 100 winners, 900 waitlist, ` +
        `101 mints (97 claims + 2 promotions + 2 late claims), ` +
        `generalClaimed=${await ticket.generalClaimed()}, ` +
        `blindBoxClaimed=${await ticket.blindBoxClaimed()}, ` +
        `contract balance after cancel=${await ethers.provider.getBalance(await ticket.getAddress())}`
    );
  });
});
