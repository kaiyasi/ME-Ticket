// Demo events for seating modes + blind-box clearance (spec seating-blindsale-v2).
// Reuses the Registry. Per event: TicketNFT + SeatMap + BlindSale, registered,
// seat mode set, BlindSale wired. Demo fill:
//   - me-live-2026 (A first come), summer-solstice (B batches), beian-spring (C auto):
//     20 tickets, 19 fake registrants. After the user registers (20th), run
//     scripts/demo-fill.js to draw and let the fakes claim: one ticket stays for the user.
//   - tidal-echo (clearance demo): 20 tickets, 15 fakes, drawn and claimed now,
//     clearance opened for the 5 left: the user buys one as a newcomer.
// Fake ME IDs are registered and claimed from the deployer wallet; the fakes'
// payments are withdrawn back to the deployer after each claim batch.
//   ME_DEPLOYER_KEY=… OLD_EVENTS=0x..,0x.. npx hardhat run scripts/deploy-v3-events.js --network meTestnet
import { network } from "hardhat";

const { ethers } = await network.create();
const [org] = await ethers.getSigners();
const REGISTRY = process.env.REGISTRY ?? "0x3D658BA01c168e896832b7b0785D14a43FCf1250";
const OPTIONS = {
  multiRoundDraw: false, split8020: false, guarantee: false, commitmentDraw: false,
  ticketBundle: true, fragmentation: false, rental: false, seasonPass: false,
};
const DAY = 86400;
const now = Math.floor(Date.now() / 1000);
const zones = [["VIP 搖滾區", "0.002", 1, 5], ["A 區", "0", 3, 5]]; // 20 seats
const ALL = [
  { slug: "me-live-2026", mode: 0, fakes: 19 },
  { slug: "summer-solstice", mode: 1, batchSize: 5, batchSeconds: 600, fakes: 19 },
  { slug: "beian-spring", mode: 2, fakes: 19 },
  { slug: "tidal-echo", mode: 0, fakes: 15, clearance: { price: "0.005", hours: 72 }, seatHours: 1 },
];
const ONLY = (process.env.ONLY ?? "").split(",").filter(Boolean);
const EVENTS = ONLY.length ? ALL.filter((e) => ONLY.includes(e.slug)) : ALL;
const PRICE = ethers.parseEther("0.01");
const fake = (slug, i) => ethers.keccak256(ethers.toUtf8Bytes(`demo-fake:${slug}:${i}`));
const send = async (p) => (await p).wait();
// Each fake fan has its own wallet (derived from the deployer key, so no new
// secret to keep), so the organizer's wallet never holds the fakes' tickets.
const fakeWallet = (slug, i) => new ethers.Wallet(
  ethers.keccak256(ethers.concat([process.env.ME_DEPLOYER_KEY.trim(), ethers.toUtf8Bytes(`demo-fake-wallet:${slug}:${i}`)])), ethers.provider);
const GAS_FUND = ethers.parseEther(process.env.GAS_FUND ?? "0.0002");

const registry = await ethers.getContractAt("MeTicketRegistry", REGISTRY);
const out = {};
for (const e of EVENTS) {
  const t = await (await ethers.getContractFactory("TicketNFT")).deploy(
    org.address, 20, PRICE, ethers.parseEther("0.005"),
    ethers.keccak256(ethers.toUtf8Bytes(`${e.slug} seed ${Date.now()}`)), OPTIONS, REGISTRY);
  await t.waitForDeployment();
  const address = await t.getAddress();
  const m = await (await ethers.getContractFactory("SeatMap")).deploy(address, REGISTRY);
  await m.waitForDeployment();
  const seatMap = await m.getAddress();
  const s = await (await ethers.getContractFactory("BlindSale")).deploy(address, REGISTRY);
  await s.waitForDeployment();
  const blindSale = await s.getAddress();
  for (const a of [address, seatMap, blindSale]) await send(registry.setEvent(a, true));
  await send(t.setBlindSeller(blindSale));
  if ((await t.blindSeller()) !== blindSale) throw new Error(`blind seller not set for ${e.slug}`);
  await send(m.setSeatMap(zones.map((z) => z[0]), zones.map((z) => ethers.parseEther(z[1])), zones.map((z) => z[2]), zones.map((z) => z[3])));
  const seatDeadline = now + (e.seatHours ?? 7 * 24) * 3600;
  await send(m.setSeatMode(e.mode, e.batchSize ?? 0, e.batchSeconds ?? 0, seatDeadline));
  for (let i = 0; i < e.fakes; i++) {
    const w = fakeWallet(e.slug, i);
    await send(org.sendTransaction({ to: w.address, value: e.clearance ? GAS_FUND + PRICE : GAS_FUND }));
    await send(t.connect(w).register(fake(e.slug, i)));
  }
  out[e.slug] = { address, seatMap, blindSale };
  if (e.clearance) {
    await send(t.drawWinners({ gasLimit: (await t.drawWinners.estimateGas()) * 3n }));
    for (const w of await t.getWinners()) {
      const i = [...Array(e.fakes).keys()].find((k) => fake(e.slug, k) === w);
      await send(t.connect(fakeWallet(e.slug, i)).claimTicket(w, { value: PRICE }));
    }
    await send(t.withdrawOrganizer());
    const left = await s.remaining();
    await send(s.open(left, ethers.parseEther(e.clearance.price), now + e.clearance.hours * 3600, true));
    out[e.slug].clearance = { count: left.toString(), price: e.clearance.price };
  }
  console.log(e.slug, JSON.stringify(out[e.slug]));
}
for (const a of (process.env.OLD_EVENTS ?? "").split(",").filter(Boolean)) {
  await send(registry.setEvent(a, false));
  console.log("disabled", a);
}
console.log(JSON.stringify(out));
console.log("deployer balance", ethers.formatEther(await ethers.provider.getBalance(org.address)));
void DAY;
