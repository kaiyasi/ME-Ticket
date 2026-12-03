// Live testnet check of the fan path through the hosted relayer, on a fresh
// small event (the ME Live demo event is left untouched until demo day):
// browser-wallet signature -> relayer register -> organizer draw ->
// MEC bank payment -> relayed claim -> relayed return (refund to the fan).
// Usage: ME_DEPLOYER_KEY=… FAN_PAYMENTS="<claimTxHash>" npx hardhat run scripts/live-relay-flow.js --network meTestnet
import { network } from "hardhat";
import { readFileSync, writeFileSync } from "node:fs";
import { walletFromKey } from "../frontend/src/browserWallet.js";
import { buildPayload } from "../frontend/src/relayer.js";

const BASE = process.env.RELAYER_URL ?? "https://ticket.serelix.xyz";
const REGISTRY = "0xDBaA9ec3764F40304497a5F2b0309Fbcd0E29abD";
const { ethers } = await network.connect();
const [org] = await ethers.getSigners();
const fanKey = readFileSync(`${process.env.HOME}/.config/me-ticket/deployer.key`, "utf8").trim();
const fan = walletFromKey(fanKey.startsWith("0x") ? fanKey : `0x${fanKey}`);
const state = process.env.EVENT ? { event: process.env.EVENT } : {};

async function relay(contract, action, args = {}) {
  const payload = buildPayload({ contract, action, args });
  const { pubkey, signature } = await fan.signArbitrary(fan.address, payload);
  const res = await fetch(`${BASE}/api/relay`, { method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ signer: fan.address, pubkey, signature, payload }) });
  const out = await res.json();
  if (!res.ok) throw new Error(`${action}: ${JSON.stringify(out)}`);
  console.log(action, out.txHash, out.block);
  return out;
}

const OPTIONS = { multiRoundDraw: false, split8020: false, guarantee: false, commitmentDraw: false,
  ticketBundle: false, fragmentation: false, rental: false, seasonPass: false };
const t = state.event ? await ethers.getContractAt("TicketNFT", state.event) : null;
if (!state.event) {
  const ev = await (await ethers.getContractFactory("TicketNFT")).deploy(org.address, 2, ethers.parseEther("0.01"),
    ethers.parseEther("0.005"), ethers.keccak256(ethers.toUtf8Bytes("live relay flow")), OPTIONS, REGISTRY);
  await ev.waitForDeployment();
  const addr = await ev.getAddress();
  const reg = await ethers.getContractAt("MeTicketRegistry", REGISTRY);
  await (await reg.setEvent(addr, true)).wait();
  console.log("event", addr);
  const r = await relay(addr, "register", { bundle: 0 });
  const tx = await ev.drawWinners({ gasLimit: 3_000_000 });
  console.log("drawWinners", (await tx.wait()).hash);
  console.log("winner", await ev.isWinner(r.meId), "price MEC", ethers.formatEther(await ev.priceFor(r.meId)));
} else {
  const fanEvm = fan.evmAddress;
  const before = await ethers.provider.getBalance(fanEvm);
  await relay(state.event, "claim", { paymentTx: process.env.PAYMENT_TX });
  const tokenId = await t.mintedTokenIds(0);
  console.log("ticket", tokenId, "owner is fan", (await t.ownerOf(tokenId)) === fanEvm);
  await relay(state.event, "return", { tokenId: String(tokenId) });
  const after = await ethers.provider.getBalance(fanEvm);
  console.log("refund to fan MEC", ethers.formatEther(after - before));
}
