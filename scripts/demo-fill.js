// After the user registered: draw, let every fake winner claim, withdraw the
// fakes' payments back to the deployer. One ticket is left for the user.
//   ME_DEPLOYER_KEY=… EVENTS=0xTicket,0xTicket npx hardhat run scripts/demo-fill.js --network meTestnet
import { network } from "hardhat";

const { ethers } = await network.create();
const send = async (p) => (await p).wait();
for (const addr of (process.env.EVENTS ?? "").split(",").filter(Boolean)) {
  const t = await ethers.getContractAt("TicketNFT", addr);
  if (!(await t.drawn())) await send(t.drawWinners({ gasLimit: (await t.drawWinners.estimateGas()) * 3n }));
  const [org] = await ethers.getSigners();
  let n = 0;
  for (const w of await t.getWinners()) {
    const r = await t.registrants(w);
    if (r.claimed || r.wallet.toLowerCase() !== org.address.toLowerCase()) continue;
    await send(t.claimTicket(w, { value: await t.priceFor(w) }));
    n++;
  }
  if ((await ethers.provider.getBalance(addr)) > 0n && n > 0) await send(t.withdrawOrganizer());
  console.log(addr, `fakes claimed ${n}, winners ${(await t.getWinners()).length}, minted ${await t.mintedCount()}`);
}
