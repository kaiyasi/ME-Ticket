// After the user registered: draw, let every fake winner claim, withdraw the
// fakes' payments back to the deployer. One ticket is left for the user.
//   ME_DEPLOYER_KEY=… EVENTS=slug:0xTicket,slug:0xTicket npx hardhat run scripts/demo-fill.js --network meTestnet
// Fake fans claim from their own derived wallets (see deploy-v3-events.js).
import { network } from "hardhat";

const { ethers } = await network.create();
const send = async (p) => (await p).wait();
const fake = (slug, i) => ethers.keccak256(ethers.toUtf8Bytes(`demo-fake:${slug}:${i}`));
const fakeWallet = (slug, i) => new ethers.Wallet(
  ethers.keccak256(ethers.concat([process.env.ME_DEPLOYER_KEY.trim(), ethers.toUtf8Bytes(`demo-fake-wallet:${slug}:${i}`)])), ethers.provider);
for (const pair of (process.env.EVENTS ?? "").split(",").filter(Boolean)) {
  const [slug, addr] = pair.split(":");
  const t = await ethers.getContractAt("TicketNFT", addr);
  if (!(await t.drawn())) await send(t.drawWinners({ gasLimit: (await t.drawWinners.estimateGas()) * 3n }));
  const [org] = await ethers.getSigners();
  let n = 0;
  for (const w of await t.getWinners()) {
    const r = await t.registrants(w);
    const i = [...Array(50).keys()].find((k) => fake(slug, k) === w);
    if (r.claimed || i === undefined) continue;
    const fw = fakeWallet(slug, i);
    const price = await t.priceFor(w);
    await send(org.sendTransaction({ to: fw.address, value: price }));
    await send(t.connect(fw).claimTicket(w, { value: price }));
    n++;
  }
  if ((await ethers.provider.getBalance(addr)) > 0n && n > 0) await send(t.withdrawOrganizer());
  console.log(addr, `fakes claimed ${n}, winners ${(await t.getWinners()).length}, minted ${await t.mintedCount()}`);
}
