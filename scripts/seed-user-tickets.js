// Give one real ME ID two collectible tickets (checked in) and one ticket
// still waiting for the door. Small dedicated events, registered and claimed
// through MeRelay as the fan (the deployer is allowed as a relayer), then the
// organizer checks the first two in.
//   ME_DEPLOYER_KEY=… DID=… WALLET=0x… npx hardhat run scripts/seed-user-tickets.js --network meTestnet
import { network } from "hardhat";

const { ethers } = await network.create();
const [org] = await ethers.getSigners();
const REGISTRY = process.env.REGISTRY ?? "0x3D658BA01c168e896832b7b0785D14a43FCf1250";
const RELAY = process.env.RELAY ?? "0xeCE74E9b73d6AC9D0Eb6f4128Da8099718106135";
const meId = ethers.keccak256(ethers.toUtf8Bytes(`me-did:${process.env.DID}`));
const wallet = ethers.getAddress(process.env.WALLET);
const OPTIONS = { multiRoundDraw: false, split8020: false, guarantee: false, commitmentDraw: false,
  ticketBundle: false, fragmentation: false, rental: false, seasonPass: false };
const PRICE = ethers.parseEther("0.001");
const send = async (p) => (await p).wait();
const EVENTS = (process.env.SLUGS ?? "crimson-pulse:in,blue-hour:in,neon-kite:wait").split(",").map((s) => s.split(":"));

const registry = await ethers.getContractAt("MeTicketRegistry", REGISTRY);
const relay = await ethers.getContractAt("MeRelay", RELAY);
if (!(await relay.isRelayer(org.address))) await send(relay.setRelayer(org.address, true));
const out = {};
for (const [slug, state] of EVENTS) {
  const t = await (await ethers.getContractFactory("TicketNFT")).deploy(org.address, 10, PRICE, PRICE / 2n,
    ethers.keccak256(ethers.toUtf8Bytes(`${slug} seed ${Date.now()}`)), OPTIONS, REGISTRY);
  await t.waitForDeployment();
  const address = await t.getAddress();
  await send(registry.setEvent(address, true));
  await send(relay.relay(address, wallet, t.interface.encodeFunctionData("register", [meId])));
  await send(t.drawWinners({ gasLimit: (await t.drawWinners.estimateGas()) * 3n }));
  await send(relay.relay(address, wallet, t.interface.encodeFunctionData("claimTicket", [meId]), { value: PRICE }));
  const tokenId = await t.mintedTokenIds(0);
  if ((await t.ownerOf(tokenId)) !== wallet) throw new Error(`${slug}: ticket not with the fan`);
  if (state === "in") await send(t.checkIn(tokenId, meId));
  out[slug] = { address, tokenId: Number(tokenId), checkedIn: (await t.registrants(meId)).checkedIn };
  console.log(slug, JSON.stringify(out[slug]));
}
console.log(JSON.stringify(out));
console.log("deployer balance", ethers.formatEther(await ethers.provider.getBalance(org.address)));
