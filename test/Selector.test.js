import { describe, it } from "node:test";
import { expect } from "chai";
import { network } from "hardhat";
import { assertDefaultOptions } from "../verification/verify-draw.js";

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

const PRICE = ethers.parseEther("1");
const BLIND_PRICE = ethers.parseEther("0.5");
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

async function registerSingles(ticket, users, names) {
  for (let i = 0; i < names.length; i++) {
    await ticket.connect(users[i]).register(meId(names[i]));
  }
}

// Claim the first winner found, paying the price the contract quotes.
async function claimFirstWinner(ticket, users, names) {
  const winners = await ticket.getWinners();
  const w = winners[0];
  const idx = names.findIndex((n) => meId(n) === w);
  const blind = await ticket.isBlindBoxWinner(w);
  await ticket
    .connect(users[idx])
    .claimTicket(w, { value: blind ? BLIND_PRICE : PRICE });
  return w;
}

describe("ME Ticket — organizer selector options (8)", function () {
  it("multi-round draw: a second draw is allowed, drawRounds == 2", async function () {
    const { ticket, users } = await deploy(2, {
      ...DEFAULT_OPTIONS,
      multiRoundDraw: true,
    });
    await registerSingles(ticket, users, ["a", "b", "c"]);
    await ticket.drawWinners();
    await ticket.drawWinners(); // would revert ("single draw only") by default
    expect(await ticket.drawRounds()).to.equal(2n);
  });

  it("80/20 split: 80% of tickets from the higher-weight pool", async function () {
    const { ticket, organizer, users } = await deploy(5, {
      ...DEFAULT_OPTIONS,
      split8020: true,
    });
    // 4 high-weight (priority tweak above base), 6 base-weight.
    const names = ["h1", "h2", "h3", "h4", "b1", "b2", "b3", "b4", "b5", "b6"];
    await registerSingles(ticket, users, names);
    for (const n of ["h1", "h2", "h3", "h4"]) {
      await ticket.connect(organizer).applyPriorityTweak(meId(n), 2000);
    }
    await ticket.drawWinners();
    const winners = await ticket.getWinners();
    expect(winners.length).to.equal(5);
    // 80% of 5 = 4 from the high pool, 1 from the rest.
    const highWon = ["h1", "h2", "h3", "h4"].filter((n) =>
      winners.includes(meId(n))
    ).length;
    expect(highWon).to.equal(4);
  });

  it("guarantee: a group at the weight cap auto-wins", async function () {
    const { ticket, organizer, users } = await deploy(2, {
      ...DEFAULT_OPTIONS,
      guarantee: true,
    });
    await ticket.connect(users[0]).registerGroup([meId("g1"), meId("g2")]);
    await registerSingles(ticket, users.slice(1), ["s1", "s2", "s3"]);
    // Push the whole group to the cap (base 10000 + 5000).
    for (const n of ["g1", "g2"]) {
      await ticket.connect(organizer).applyPriorityTweak(meId(n), 5000);
      expect(await ticket.weightOf(meId(n))).to.equal(15000n);
    }
    await ticket.drawWinners();
    const winners = await ticket.getWinners();
    expect(winners).to.include(meId("g1"));
    expect(winners).to.include(meId("g2"));
  });

  it("commitment draw: plain register reverts, registerWithCommitment works", async function () {
    const { ticket, users } = await deploy(2, {
      ...DEFAULT_OPTIONS,
      commitmentDraw: true,
    });
    await expectRevert(
      ticket.connect(users[0]).register(meId("a")),
      "commitment required"
    );
    await expectRevert(
      ticket.connect(users[0]).registerGroup([meId("a"), meId("b")]),
      "commitment required"
    );
    await ticket
      .connect(users[0])
      .registerWithCommitment(meId("a"), meId("my-reason"));
    await ticket
      .connect(users[1])
      .registerGroupWithCommitment([meId("b"), meId("c")], meId("reason"));
    expect(await ticket.registrantCount()).to.equal(3n);
  });

  it("fragmentation / rental / season pass: flags stored, default flow unbroken", async function () {
    // These three options do not change the draw itself; enabling one must
    // not break registration, draw, or claim, and the flag must read back.
    // (ticketBundle now has real behaviour — prices, claim, refunds —
    // covered by test/Bundle.test.js, not here.)
    for (const flag of ["fragmentation", "rental", "seasonPass"]) {
      const { ticket, users } = await deploy(2, {
        ...DEFAULT_OPTIONS,
        [flag]: true,
      });
      const opts = await ticket.options();
      expect(opts[flag]).to.equal(true);
      // The other seven flags stay off.
      for (const other of Object.keys(DEFAULT_OPTIONS)) {
        if (other !== flag) expect(opts[other]).to.equal(false);
      }
      await registerSingles(ticket, users, ["a", "b", "c"]);
      await ticket.drawWinners();
      expect((await ticket.getWinners()).length).to.equal(2);
      await claimFirstWinner(ticket, users, ["a", "b", "c"]);
      expect(await ticket.mintedCount()).to.equal(1n);
    }
  });

  it("all 8 options on together: draw and claim still work", async function () {
    const { ticket, users } = await deploy(2, {
      multiRoundDraw: true,
      split8020: true,
      guarantee: true,
      commitmentDraw: true,
      ticketBundle: true,
      fragmentation: true,
      rental: true,
      seasonPass: true,
    });
    // Singles only here: with 80/20 on, a 2-person group cannot fill the
    // last single remaining ticket (groups are never split), so a group
    // would leave the draw at 1 winner out of 2 — correct, but not what
    // this test is checking.
    for (let i = 0; i < 3; i++) {
      await ticket
        .connect(users[i])
        .registerWithCommitment(meId(["a", "b", "c"][i]), meId("reason"));
    }
    await ticket.drawWinners();
    expect((await ticket.getWinners()).length).to.equal(2);
    await claimFirstWinner(ticket, users, ["a", "b", "c"]);
    expect(await ticket.mintedCount()).to.equal(1n);
  });

  it("verification tool refuses the four draw-affecting options, accepts the other four", async function () {
    for (const flag of ["multiRoundDraw", "split8020", "guarantee", "commitmentDraw"]) {
      expect(() => assertDefaultOptions({ [flag]: true })).to.throw(/Refusing to verify/);
    }
    for (const flag of ["ticketBundle", "fragmentation", "rental", "seasonPass"]) {
      expect(() => assertDefaultOptions({ [flag]: true })).to.not.throw();
    }
    expect(() => assertDefaultOptions(DEFAULT_OPTIONS)).to.not.throw();
    expect(() => assertDefaultOptions(null)).to.not.throw();
  });
});
