// Live integration check: deploy, draw on-chain, then verify with the
// FRONTEND's verify.js (frontend/src/verify.js) using the real blockhash
// and on-chain winners. Run: npx hardhat run scripts/check-frontend-integration.js
import { network } from "hardhat";
import { verifyDraw } from "../frontend/src/verify.js";

async function main() {
  const { ethers } = await network.create();
  const [organizer] = await ethers.getSigners();
  const seed = ethers.keccak256(ethers.toUtf8Bytes("ME Live 2026 seed"));
  const TicketNFT = await ethers.getContractFactory("TicketNFT");
  const meRegistry = await (await ethers.getContractFactory("MeTicketRegistry")).deploy(organizer.address);
  await meRegistry.waitForDeployment();
  const ticket = await TicketNFT.deploy(
    organizer.address, 3,
    ethers.parseEther("1"), ethers.parseEther("0.5"), seed,
    { multiRoundDraw: false, split8020: false, guarantee: false, commitmentDraw: false, ticketBundle: false, fragmentation: false, rental: false, seasonPass: false },
    await meRegistry.getAddress()
  );
  await ticket.waitForDeployment();
  await (await meRegistry.setEvent(await ticket.getAddress(), true)).wait();
  const groups = [
    ["MEID-ANA", "MEID-BEN", "MEID-CID"],
    ["MEID-DAN", "MEID-EVA"],
    ["MEID-FAY", "MEID-GUS", "MEID-HAL", "MEID-IDA"],
    ["MEID-JAY"],
  ];
  const meId = (n) => ethers.keccak256(ethers.toUtf8Bytes(n));
  for (const g of groups) {
    if (g.length === 1) await ticket.register(meId(g[0]));
    else await ticket.registerGroup(g.map(meId));
  }
  const tx = await ticket.drawWinners();
  const receipt = await tx.wait();
  const prevBlock = await ethers.provider.getBlock(receipt.blockNumber - 1);
  const winners = await ticket.getWinners();
  const registrantsText = groups.map((g, i) => `${"ABCD"[i]}: ${g.join(", ")}`).join("\n");
  const out = verifyDraw({
    seedInput: "ME Live 2026 seed",
    blockHash: prevBlock.hash,
    tickets: 3,
    registrantsText,
    onchainText: [...winners].join("\n"),
  });
  if (out.refused) throw new Error("unexpected refusal");
  if (!out.comparison || !out.comparison.ok) {
    throw new Error(`frontend verify vs live chain: MISMATCH (computed ${out.result.winners}, on-chain ${[...winners]})`);
  }
  console.log("FRONTEND INTEGRATION: MATCH — frontend verify.js reproduces the live on-chain draw.");
  console.log("  drawRandomness:", out.drawRandomness);
  console.log("  winners:", out.result.winners.join(", "));
}
main().catch((e) => { console.error(e); process.exitCode = 1; });
