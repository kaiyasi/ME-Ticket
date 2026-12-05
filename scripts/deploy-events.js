// Deploy the three open events against an existing scoped registry.
// Usage:
//   ME_DEPLOYER_KEY=… REGISTRY=0x… npx hardhat run scripts/deploy-events.js --network meTestnet
import { network } from "hardhat";

const { ethers } = await network.create();
const [org] = await ethers.getSigners();
const REGISTRY = process.env.REGISTRY;
const OPTIONS = {
  multiRoundDraw: false, split8020: false, guarantee: false, commitmentDraw: false,
  ticketBundle: true, fragmentation: false, rental: false, seasonPass: false,
};
const registry = await ethers.getContractAt("MeTicketRegistry", REGISTRY);

const EVENTS = [
  { slug: "me-live-2026", tickets: 100, price: "1", blind: "0.5" },
  { slug: "summer-solstice", tickets: 80, price: "0.04", blind: "0.02" },
  { slug: "beian-spring", tickets: 40, price: "0.005", blind: "0.0025" },
];
const out = {};
for (const e of EVENTS) {
  const c = await (await ethers.getContractFactory("TicketNFT")).deploy(
    org.address,
    e.tickets,
    ethers.parseEther(e.price),
    ethers.parseEther(e.blind),
    ethers.keccak256(ethers.toUtf8Bytes(`${e.slug} seed`)),
    OPTIONS,
    REGISTRY
  );
  await c.waitForDeployment();
  const addr = await c.getAddress();
  await (await registry.setEvent(addr, true)).wait();
  out[e.slug] = { address: addr, scopeId: await c.scopeId() };
}
console.log(JSON.stringify(out, null, 2));
