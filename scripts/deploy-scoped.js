// Fresh scoped deployment: new Registry (scope-aware) + MeRelay + the three
// open events, each defaulting to the organizer-wide reward scope.
// Usage:
//   ME_DEPLOYER_KEY=… RELAYER_ADDRESS=0x… npx hardhat run scripts/deploy-scoped.js --network meTestnet
import { network } from "hardhat";

const { ethers } = await network.create();
const [org] = await ethers.getSigners();
const RELAYER = process.env.RELAYER_ADDRESS;
const OPTIONS = {
  multiRoundDraw: false, split8020: false, guarantee: false, commitmentDraw: false,
  ticketBundle: true, fragmentation: false, rental: false, seasonPass: false,
};

const registry = await (await ethers.getContractFactory("MeTicketRegistry")).deploy(org.address);
await registry.waitForDeployment();
const relay = await (await ethers.getContractFactory("MeRelay")).deploy(org.address);
await relay.waitForDeployment();
await (await registry.setForwarder(await relay.getAddress())).wait();
if (RELAYER) await (await relay.setRelayer(RELAYER, true)).wait();

const EVENTS = [
  { slug: "me-live-2026", tickets: 100, price: "1", blind: "0.5" },
  { slug: "summer-solstice", tickets: 80, price: "0.04", blind: "0.02" },
  { slug: "beian-spring", tickets: 40, price: "0.005", blind: "0.0025" },
];
const out = { organizer: org.address, registry: await registry.getAddress(), relay: await relay.getAddress(), events: {} };
for (const e of EVENTS) {
  const c = await (await ethers.getContractFactory("TicketNFT")).deploy(
    org.address,
    e.tickets,
    ethers.parseEther(e.price),
    ethers.parseEther(e.blind),
    ethers.keccak256(ethers.toUtf8Bytes(`${e.slug} seed`)),
    OPTIONS,
    await registry.getAddress()
  );
  await c.waitForDeployment();
  const addr = await c.getAddress();
  await (await registry.setEvent(addr, true)).wait();
  out.events[e.slug] = { address: addr, scopeId: await c.scopeId(), tickets: e.tickets, price: e.price, blind: e.blind };
}
console.log(JSON.stringify(out, null, 2));
