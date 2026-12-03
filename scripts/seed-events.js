// Deploys event contracts for the open listings that have no address yet
// and authorises them in the platform registry.
// Usage: ME_DEPLOYER_KEY=… SEED="slug:tickets:price:blind,…" npx hardhat run scripts/seed-events.js --network meTestnet
import { network } from "hardhat";

const REGISTRY = "0xDBaA9ec3764F40304497a5F2b0309Fbcd0E29abD";
const { ethers } = await network.connect();
const [org] = await ethers.getSigners();
const OPTIONS = { multiRoundDraw: false, split8020: false, guarantee: false, commitmentDraw: false,
  ticketBundle: true, fragmentation: false, rental: false, seasonPass: false };
const reg = await ethers.getContractAt("MeTicketRegistry", REGISTRY);
console.log("deployer", org.address, ethers.formatEther(await ethers.provider.getBalance(org.address)), "MEC");
for (const item of process.env.SEED.split(",")) {
  const [slug, tickets, price, blind] = item.split(":");
  const c = await (await ethers.getContractFactory("TicketNFT")).deploy(org.address, Number(tickets), ethers.parseEther(price),
    ethers.parseEther(blind), ethers.keccak256(ethers.toUtf8Bytes(`${slug} seed`)), OPTIONS, REGISTRY);
  await c.waitForDeployment();
  const addr = await c.getAddress();
  await (await reg.setEvent(addr, true)).wait();
  console.log(slug, addr);
}
