// ME Ticket — verify the tool against the real contract (local only).
//
// Run from the me-ticket folder:
//   npx hardhat run verification/test-against-chain.js
//
// Steps:
//  1. Deploy TicketNFT with the demo seed and 3 tickets, default options.
//  2. Register the same demo groups from verification/registrants-demo.json,
//     in file order (group order on-chain = registration order).
//  3. Call drawWinners(), read getWinners() / getWaitlist() /
//     drawRandomness() on-chain, and recover the blockhash the draw used:
//     blockhash(block.number - 1) of the block the draw tx was mined in.
//  4. Write verification/expected-demo.json with the on-chain values.
//  5. Run verification/verify-draw.js on the same inputs and check its
//     output matches the on-chain winners / waitlist / randomness exactly.
//  6. Exit 0 on MATCH, 1 on MISMATCH.
//
// Local only. No testnet, no guessed RPC / Chain ID, no private key.

import { network } from "hardhat";
import { readFileSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import path from "node:path";

const VERIFICATION_DIR = path.join(process.cwd(), "verification");
const REGISTRANTS_FILE = path.join(VERIFICATION_DIR, "registrants-demo.json");
const EXPECTED_FILE = path.join(VERIFICATION_DIR, "expected-demo.json");
const TOOL_OUTPUT_FILE = path.join(VERIFICATION_DIR, "tool-output-demo.json");

const SEED_TEXT = "ME Live 2026 seed";
const TOTAL_TICKETS = 3;

async function main() {
  const { ethers } = await network.create();
  const [organizer] = await ethers.getSigners();

  const groups = JSON.parse(readFileSync(REGISTRANTS_FILE, "utf8"));
  const seed = ethers.keccak256(ethers.toUtf8Bytes(SEED_TEXT));
  const price = ethers.parseEther("1");
  const blindPrice = ethers.parseEther("0.5");

  const TicketNFT = await ethers.getContractFactory("TicketNFT");
  const meRegistry = await (await ethers.getContractFactory("MeTicketRegistry")).deploy(organizer.address);
  await meRegistry.waitForDeployment();
  const ticket = await TicketNFT.deploy(
    organizer.address,
    TOTAL_TICKETS,
    price,
    blindPrice,
    seed,
    {
      multiRoundDraw: false,
      split8020: false,
      guarantee: false,
      commitmentDraw: false,
      ticketBundle: false,
      fragmentation: false,
      rental: false,
      seasonPass: false,
    },
    await meRegistry.getAddress()
  );
  await ticket.waitForDeployment();
  await (await meRegistry.setEvent(await ticket.getAddress(), true)).wait();
  console.log("Deployed:", await ticket.getAddress());

  // Register in file order. A 1-member group is a single registration;
  // 2-4 members use registerGroup. On-chain group order = this order.
  const meIdOf = (label) => ethers.keccak256(ethers.toUtf8Bytes(label));
  for (const g of groups) {
    const ids = g.members.map(meIdOf);
    if (ids.length === 1) {
      await ticket.register(ids[0]);
    } else {
      await ticket.registerGroup(ids);
    }
    console.log(`Registered group ${g.groupId}: ${g.members.join(", ")}`);
  }

  // Draw, and recover the blockhash the contract actually used.
  const tx = await ticket.drawWinners();
  const receipt = await tx.wait();
  const drawBlockNumber = receipt.blockNumber;
  const prevBlock = await ethers.provider.getBlock(drawBlockNumber - 1);
  const blockHash = prevBlock.hash;
  console.log(`Draw mined in block ${drawBlockNumber}; blockhash used: ${blockHash}`);

  const drawRandomness = await ticket.drawRandomness();
  const onChainWinners = await ticket.getWinners();
  const onChainWaitlist = await ticket.getWaitlist();
  console.log(`On-chain drawRandomness: ${drawRandomness}`);
  console.log(`On-chain winners (${onChainWinners.length}): ${onChainWinners.join(", ")}`);
  console.log(`On-chain waitlist (${onChainWaitlist.length}): ${onChainWaitlist.join(", ")}`);

  // Sanity: the contract's own computeRandomness must agree.
  const recomputed = await ticket.computeRandomness(blockHash);
  if (recomputed !== drawRandomness) {
    throw new Error(`computeRandomness mismatch: ${recomputed} != ${drawRandomness}`);
  }
  console.log("computeRandomness(blockHash) agrees with drawRandomness.");

  const expected = {
    publishedSeedText: SEED_TEXT,
    publishedSeed: seed,
    totalTickets: TOTAL_TICKETS,
    drawBlockNumber,
    blockHash,
    drawRandomness,
    winners: [...onChainWinners],
    waitlist: [...onChainWaitlist],
    // Label mapping so a reader can see which label each hash is.
    labels: Object.fromEntries(
      groups.flatMap((g) => g.members.map((m) => [m, meIdOf(m)]))
    ),
  };
  writeFileSync(EXPECTED_FILE, JSON.stringify(expected, null, 2) + "\n");
  console.log(`On-chain results written to ${EXPECTED_FILE}`);

  // Run the verification tool on the same inputs.
  let toolExit = 0;
  let toolStdout = "";
  try {
    toolStdout = execFileSync(
      "node",
      [
        path.join(VERIFICATION_DIR, "verify-draw.js"),
        "--seed",
        SEED_TEXT,
        "--blockhash",
        blockHash,
        "--registrants",
        REGISTRANTS_FILE,
        "--tickets",
        String(TOTAL_TICKETS),
        "--winners",
        EXPECTED_FILE,
        "--output",
        TOOL_OUTPUT_FILE,
      ],
      { encoding: "utf8" }
    );
  } catch (err) {
    toolExit = err.status ?? 1;
    toolStdout = err.stdout ?? "";
    console.log(toolStdout);
    console.log(err.stderr ?? "");
  }
  console.log(toolStdout);
  if (toolStdout.includes("MATCH") && !toolStdout.includes("MISMATCH") && toolExit === 0) {
    console.log("RESULT: MATCH — tool reproduces the on-chain draw exactly.");
  } else {
    throw new Error(`RESULT: MISMATCH (tool exit ${toolExit}) — see output above.`);
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
