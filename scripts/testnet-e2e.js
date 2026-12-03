// ME Ticket — full flow on a live network (ME Network testnet or local).
//
//   ME_DEPLOYER_KEY=$(cat ~/.config/me-ticket/deployer.key) \
//     npx hardhat run scripts/testnet-e2e.js --network meTestnet
//
// Deploys a small low-price TEST event (separate from the 100-ticket demo
// contract), then runs on-chain: register (individual + groups) → single
// draw → verification tool recompute → MEC claims → buyer-initiated
// transfer with 5% royalty → return + waitlist promotion → blind-box
// reveal → check-in (collectible) → no-show settlement → cancellation
// refunds → organizer withdraw. Every tx hash is written to
// verification/testnet-run.json.
//
// Not covered here: expireClaim (needs the real 24h claim window to pass).
//
// Fan wallets are throwaway test keys kept in ~/.config/me-ticket/
// fan-keys.json (0600), created on first run. Nothing secret is printed.

import { network } from "hardhat";
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { homedir } from "node:os";
import path from "node:path";

const TOTAL_TICKETS = 20; // blindBoxCount = 20 * 5% = 1
const PRICE = "0.01"; // MEC, test price
const BLIND_PRICE = "0.005";
const FAN_FUNDING = "0.1"; // MEC per fan wallet
const N_FANS = 4;
const SEED_TEXT = "ME Live 2026 testnet seed";

const ROOT = process.cwd();
const VDIR = path.join(ROOT, "verification");
const REG_FILE = path.join(VDIR, "registrants-testnet.json");
const EXPECTED_FILE = path.join(VDIR, "expected-testnet.json");
const TOOL_OUT = path.join(VDIR, "tool-output-testnet.json");
const RUN_FILE = path.join(VDIR, "testnet-run.json");
const KEY_DIR = path.join(homedir(), ".config", "me-ticket");
const FAN_FILE = path.join(KEY_DIR, "fan-keys.json");

const { ethers } = await network.create();
const [organizer] = await ethers.getSigners();
const chainId = (await ethers.provider.getNetwork()).chainId;
const log = [];
const step = async (label, txPromise) => {
  const tx = await txPromise;
  const r = await tx.wait();
  log.push({ step: label, tx: r.hash, block: r.blockNumber, gasUsed: r.gasUsed.toString() });
  console.log(`✓ ${label}  tx ${r.hash}  block ${r.blockNumber}`);
  return r;
};

// ---- fan wallets (throwaway test keys) ----
let fanKeys;
if (existsSync(FAN_FILE)) {
  fanKeys = JSON.parse(readFileSync(FAN_FILE, "utf8"));
} else {
  mkdirSync(KEY_DIR, { recursive: true, mode: 0o700 });
  fanKeys = Array.from({ length: N_FANS }, () => ethers.Wallet.createRandom().privateKey);
  writeFileSync(FAN_FILE, JSON.stringify(fanKeys) + "\n", { mode: 0o600 });
}
const fans = fanKeys.map((k) => new ethers.Wallet(k, ethers.provider));
console.log(`chainId ${chainId}; organizer ${organizer.address}`);
console.log(`fans: ${fans.map((f) => f.address).join(", ")}`);

for (const [i, f] of fans.entries()) {
  const bal = await ethers.provider.getBalance(f.address);
  if (bal < ethers.parseEther("0.05")) {
    await step(`fund fan ${i}`, organizer.sendTransaction({ to: f.address, value: ethers.parseEther(FAN_FUNDING) }));
  }
}

// ---- deploy test event ----
const seed = ethers.keccak256(ethers.toUtf8Bytes(SEED_TEXT));
const Factory = await ethers.getContractFactory("TicketNFT");
const meRegistry = await (await ethers.getContractFactory("MeTicketRegistry")).deploy(organizer.address);
await meRegistry.waitForDeployment();
const ticket = await Factory.deploy(
  organizer.address, TOTAL_TICKETS, ethers.parseEther(PRICE), ethers.parseEther(BLIND_PRICE), seed,
  { multiRoundDraw: false, split8020: false, guarantee: false, commitmentDraw: false,
    ticketBundle: true, fragmentation: false, rental: false, seasonPass: false },
  await meRegistry.getAddress()
);
const deployRcpt = await ticket.deploymentTransaction().wait();
await (await meRegistry.setEvent(await ticket.getAddress(), true)).wait();
const addr = await ticket.getAddress();
log.push({ step: "deploy test event", tx: deployRcpt.hash, block: deployRcpt.blockNumber, contract: addr });
console.log(`✓ deploy  ${addr}  tx ${deployRcpt.hash}`);

// ---- registrations: 1 group of 4, 1 group of 2, 19 individuals = 25 people ----
const groups = [{ groupId: "G1", members: ["T-G1-A", "T-G1-B", "T-G1-C", "T-G1-D"] },
                { groupId: "G2", members: ["T-G2-A", "T-G2-B"] }];
for (let i = 1; i <= 19; i++) groups.push({ groupId: `S${i}`, members: [`T-S${String(i).padStart(2, "0")}`] });
writeFileSync(REG_FILE, JSON.stringify(groups, null, 2) + "\n");

const meIdOf = (label) => ethers.keccak256(ethers.toUtf8Bytes(label));
const walletOf = new Map(); // meId -> fan wallet that registered it
for (const [gi, g] of groups.entries()) {
  const fan = fans[gi % fans.length];
  const ids = g.members.map(meIdOf);
  ids.forEach((id) => walletOf.set(id, fan));
  const c = ticket.connect(fan);
  await step(`register ${g.groupId} (${g.members.length})`,
    ids.length === 1 ? c.register(ids[0]) : c.registerGroup(ids));
}

// ---- single draw ----
// Pad the estimate: on the ME testnet the node's estimate for the draw
// has come back short once (out of gas at exactly the estimated limit).
const drawGas = (await ticket.drawWinners.estimateGas()) * 3n / 2n;
const drawRcpt = await step("drawWinners", ticket.drawWinners({ gasLimit: drawGas }));
const blockHash = (await ethers.provider.getBlock(drawRcpt.blockNumber - 1)).hash;
const randomness = await ticket.drawRandomness();
const winners = [...(await ticket.getWinners())];
const waitlist = [...(await ticket.getWaitlist())];
console.log(`winners ${winners.length}, waitlist ${waitlist.length}, randomness ${randomness}`);

// ---- verification tool recompute ----
writeFileSync(EXPECTED_FILE, JSON.stringify({ publishedSeedText: SEED_TEXT, publishedSeed: seed,
  totalTickets: TOTAL_TICKETS, drawBlockNumber: drawRcpt.blockNumber, blockHash,
  drawRandomness: randomness, winners, waitlist }, null, 2) + "\n");
let verify = "MISMATCH";
try {
  const out = execFileSync("node", [path.join(VDIR, "verify-draw.js"), "--seed", SEED_TEXT,
    "--blockhash", blockHash, "--registrants", REG_FILE, "--tickets", String(TOTAL_TICKETS),
    "--winners", EXPECTED_FILE, "--output", TOOL_OUT], { encoding: "utf8" });
  if (out.includes("MATCH") && !out.includes("MISMATCH")) verify = "MATCH";
} catch (e) { console.log(e.stdout ?? "", e.stderr ?? ""); }
console.log(`verification tool vs chain: ${verify}`);

// ---- claims in MEC (all winners) ----
const tokenOf = new Map();
for (const id of winners) {
  const fan = walletOf.get(id);
  const price = await ticket.priceFor(id);
  const r = await step(`claim ${id.slice(0, 10)}`, ticket.connect(fan).claimTicket(id, { value: price }));
  const ev = r.logs.map((l) => { try { return ticket.interface.parseLog(l); } catch { return null; } })
    .find((e) => e && e.name === "Claimed");
  tokenOf.set(id, ev.args.tokenId);
}

// ---- buyer-initiated transfer, 5% royalty ----
// seller = first winner; buyer = waitlist person registered from a different wallet
const sellerId = winners[0];
const seller = walletOf.get(sellerId);
const buyerId = waitlist.find((id) => walletOf.get(id).address !== seller.address);
const buyer = walletOf.get(buyerId);
const tTok = tokenOf.get(sellerId);
const tPrice = await ticket.tokenPricePaid(tTok);
const orgBefore = await ethers.provider.getBalance(organizer.address);
await step("transferTicket (buyer pays face value)", ticket.connect(buyer).transferTicket(tTok, buyer.address, buyerId, { value: tPrice }));
const royalty = (await ethers.provider.getBalance(organizer.address)) - orgBefore;
console.log(`royalty to organizer: ${ethers.formatEther(royalty)} MEC (expected ${ethers.formatEther(tPrice * 500n / 10000n)})`);

// ---- return → waitlist #1 promoted, then claims ----
const wlBefore = [...(await ticket.getWaitlist())];
const retId = winners[1];
await step("returnTicket (refund face value)", ticket.connect(walletOf.get(retId)).returnTicket(tokenOf.get(retId)));
const promoted = wlBefore[0];
const promotedIsWinner = await ticket.isWinner(promoted);
console.log(`waitlist #1 promoted: ${promotedIsWinner}`);
await step("promoted waitlist #1 claims", ticket.connect(walletOf.get(promoted)).claimTicket(promoted, { value: await ticket.priceFor(promoted) }));

// ---- blind-box reveal ----
await step("revealBlindBox", ticket.revealBlindBox());

// ---- check-in → collectible ----
const ciId = winners[2];
const ciTok = tokenOf.get(ciId);
const uriBefore = await ticket.tokenURI(ciTok);
await step("checkIn (organizer at the door)", ticket.checkIn(ciTok, ciId));
const uriAfter = await ticket.tokenURI(ciTok);
console.log(`URI ${uriBefore} → ${uriAfter}`);

// ---- no-show settlement ----
const nsId = winners[3];
const wBefore = await ticket.weightOf(nsId);
await step("settleNoShows", ticket.settleNoShows());
const wAfter = await ticket.weightOf(nsId);
console.log(`no-show weight ${wBefore} → ${wAfter}`);

// ---- cancellation refunds + organizer withdraw ----
const balBefore = await ethers.provider.getBalance(addr);
await step("cancelEvent (auto MEC refunds)", ticket.cancelEvent());
const balAfterCancel = await ethers.provider.getBalance(addr);
if (balAfterCancel > 0n) await step("withdrawOrganizer", ticket.withdrawOrganizer());
const balEnd = await ethers.provider.getBalance(addr);
console.log(`contract balance ${ethers.formatEther(balBefore)} → ${ethers.formatEther(balAfterCancel)} (after refunds) → ${ethers.formatEther(balEnd)}`);

writeFileSync(RUN_FILE, JSON.stringify({
  chainId: chainId.toString(), contract: addr, organizer: organizer.address,
  fans: fans.map((f) => f.address), seedText: SEED_TEXT, totalTickets: TOTAL_TICKETS,
  price: PRICE, blindBoxPrice: BLIND_PRICE, registrants: 25,
  winners: winners.length, waitlist: waitlist.length, verification: verify,
  royalty: ethers.formatEther(royalty), promotedWaitlist1: promotedIsWinner,
  checkInURI: { before: uriBefore, after: uriAfter },
  noShowWeight: { before: wBefore.toString(), after: wAfter.toString() },
  contractBalanceEnd: ethers.formatEther(balEnd), steps: log,
}, null, 2) + "\n");
console.log(`run record → ${RUN_FILE}`);
