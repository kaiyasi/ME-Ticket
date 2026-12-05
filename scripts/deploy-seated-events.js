// Fresh demo events with seat maps. Reuses the Registry; deploys TicketNFT
// (+ SeatMap for seated venues), registers both, sets zones, disables OLD_EVENTS.
//   ME_DEPLOYER_KEY=… OLD_EVENTS=0x..,0x.. npx hardhat run scripts/deploy-seated-events.js --network meTestnet
import { network } from "hardhat";

const { ethers } = await network.create();
const [org] = await ethers.getSigners();
const REGISTRY = "0x3D658BA01c168e896832b7b0785D14a43FCf1250";
const OPTIONS = {
  multiRoundDraw: false, split8020: false, guarantee: false, commitmentDraw: false,
  ticketBundle: true, fragmentation: false, rental: false, seasonPass: false,
};
const EVENTS = [
  { slug: "me-live-2026", tickets: 100, price: "1", blind: "0.5",
    zones: [["VIP 搖滾區", "0.5", 2, 10], ["A 區", "0.2", 4, 10], ["B 區", "0", 4, 10]] },
  { slug: "summer-solstice", tickets: 80, price: "0.04", blind: "0.02",
    zones: [["內野 VIP", "0.02", 2, 10], ["內野 A", "0.01", 3, 10], ["外野", "0", 3, 10]] },
  { slug: "beian-spring", tickets: 40, price: "0.005", blind: "0.0025", zones: null },
];
const registry = await ethers.getContractAt("MeTicketRegistry", REGISTRY);
const out = {};
for (const e of EVENTS) {
  const c = await (await ethers.getContractFactory("TicketNFT")).deploy(
    org.address, e.tickets, ethers.parseEther(e.price), ethers.parseEther(e.blind),
    ethers.keccak256(ethers.toUtf8Bytes(`${e.slug} seed ${Date.now()}`)), OPTIONS, REGISTRY);
  await c.waitForDeployment();
  const addr = await c.getAddress();
  await (await registry.setEvent(addr, true)).wait();
  out[e.slug] = { address: addr };
  if (e.zones) {
    const m = await (await ethers.getContractFactory("SeatMap")).deploy(addr, REGISTRY);
    await m.waitForDeployment();
    const seatMap = await m.getAddress();
    await (await registry.setEvent(seatMap, true)).wait();
    await (await m.setSeatMap(e.zones.map((z) => z[0]), e.zones.map((z) => ethers.parseEther(z[1])), e.zones.map((z) => z[2]), e.zones.map((z) => z[3]))).wait();
    out[e.slug].seatMap = seatMap;
  }
  console.log(e.slug, JSON.stringify(out[e.slug]));
}
for (const a of (process.env.OLD_EVENTS ?? "").split(",").filter(Boolean)) {
  await (await registry.setEvent(a, false)).wait();
  console.log("disabled", a);
}
console.log(JSON.stringify(out));
