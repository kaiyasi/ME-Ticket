// Pilot: time 1000-registrant registration + draw on local Hardhat.
// Not a test — run with: npx hardhat run scripts/pilot-e2e.js
import { network } from "hardhat";

async function main() {
  const { ethers } = await network.create();
  const t0 = Date.now();
  const [organizer, ...users] = await ethers.getSigners();
  const seed = ethers.keccak256(ethers.toUtf8Bytes("ME Live 2026 seed"));
  const TicketNFT = await ethers.getContractFactory("TicketNFT");
  const ticket = await TicketNFT.deploy(
    organizer.address, 100,
    ethers.parseEther("1"), ethers.parseEther("0.5"), seed,
    { multiRoundDraw: false, split8020: false, guarantee: false, commitmentDraw: false, ticketBundle: false, fragmentation: false, rental: false, seasonPass: false }
  );
  await ticket.waitForDeployment();
  console.log("deployed in", Date.now() - t0, "ms");

  const meId = (n) => ethers.keccak256(ethers.toUtf8Bytes(n));
  // 200 groups of 4 (800) + 100 groups of 2 (200) = 1000 registrants, 300 groups.
  let n = 0;
  const leaders = [organizer, ...users.slice(0, 9)];
  let g = 0;
  const regStart = Date.now();
  for (let i = 0; i < 200; i++) {
    const ids = [0, 1, 2, 3].map(() => meId(`fan-${++n}`));
    await ticket.connect(leaders[g++ % leaders.length]).registerGroup(ids);
  }
  for (let i = 0; i < 100; i++) {
    const ids = [0, 1].map(() => meId(`fan-${++n}`));
    await ticket.connect(leaders[g++ % leaders.length]).registerGroup(ids);
  }
  console.log("registered", n, "in", Date.now() - regStart, "ms; count:", (await ticket.registrantCount()).toString());

  const drawStart = Date.now();
  const tx = await ticket.drawWinners();
  const receipt = await tx.wait();
  console.log("draw gas:", receipt.gasUsed.toString(), "in", Date.now() - drawStart, "ms");
  const winners = await ticket.getWinners();
  const waitlist = await ticket.getWaitlist();
  console.log("winners:", winners.length, "waitlist:", waitlist.length, "blindBox:", (await ticket.blindBoxCount()).toString());
  // Claim first 5 winners to time claims.
  const claimStart = Date.now();
  for (let i = 0; i < 5; i++) {
    const w = winners[i];
    const r = await ticket.registrants(w);
    const signer = leaders.find((s) => s.address === r.wallet) ?? organizer;
    const blind = await ticket.isBlindBoxWinner(w);
    await ticket.connect(signer).claimTicket(w, { value: blind ? ethers.parseEther("0.5") : ethers.parseEther("1") });
  }
  console.log("5 claims in", Date.now() - claimStart, "ms");
  console.log("TOTAL", Date.now() - t0, "ms");
}
main().catch((e) => { console.error(e); process.exitCode = 1; });
