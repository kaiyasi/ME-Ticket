// Reset demo events: deploy fresh TicketNFTs against the existing Registry and
// disable the previous ones. Usage:
//   ME_DEPLOYER_KEY=… OLD_EVENTS=0x..,0x.. npx hardhat run scripts/reset-events.js --network meTestnet
import { network } from "hardhat";

const { ethers } = await network.create();
const [org] = await ethers.getSigners();
const REGISTRY = "0x3D658BA01c168e896832b7b0785D14a43FCf1250";
const OPTIONS = {
  multiRoundDraw: false, split8020: false, guarantee: false, commitmentDraw: false,
  ticketBundle: true, fragmentation: false, rental: false, seasonPass: false,
};
const EVENTS = [
  { slug: "me-live-2026", tickets: 100, price: "1", blind: "0.5" },
  { slug: "summer-solstice", tickets: 80, price: "0.04", blind: "0.02" },
  { slug: "beian-spring", tickets: 40, price: "0.005", blind: "0.0025" },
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
  out[e.slug] = addr;
  console.log(e.slug, addr);
}
for (const a of (process.env.OLD_EVENTS ?? "").split(",").filter(Boolean)) {
  await (await registry.setEvent(a, false)).wait();
  console.log("disabled", a);
}
console.log(JSON.stringify(out));
