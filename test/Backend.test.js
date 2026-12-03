// End to end: fake ME Pass signature -> relayer service -> MeRelay ->
// TicketNFT on the local chain. KYC and Cosmos payment lookups are mocked
// (they are live REST calls on the testnet).
import { describe, it } from "node:test";
import { expect } from "chai";
import { network } from "hardhat";
import { createService } from "../backend/src/service.js";
import { fakeMePass, kycFor, nonce } from "../backend/test/helpers.js";

const { ethers } = await network.create();
const OPTIONS = {
  multiRoundDraw: false, split8020: false, guarantee: false, commitmentDraw: false,
  ticketBundle: false, fragmentation: false, rental: false, seasonPass: false,
};

async function setup() {
  const [organizer, relayerSigner] = await ethers.getSigners();
  const registry = await (await ethers.getContractFactory("MeTicketRegistry")).deploy(organizer.address);
  const relay = await (await ethers.getContractFactory("MeRelay")).deploy(organizer.address);
  await (await registry.setForwarder(await relay.getAddress())).wait();
  await (await relay.setRelayer(relayerSigner.address, true)).wait();
  const ticket = await (await ethers.getContractFactory("TicketNFT")).deploy(
    organizer.address, 1, ethers.parseEther("1"), ethers.parseEther("0.5"),
    ethers.id("backend seed"), OPTIONS, await registry.getAddress());
  await (await registry.setEvent(await ticket.getAddress(), true)).wait();

  const fan = await fakeMePass();
  const treasury = "me1treasury";
  const paymentTx = "AB".repeat(32);
  const fetchImpl = async () => ({ json: async () => ({
    tx_response: { code: 0 },
    tx: { body: { messages: [{ "@type": "/cosmos.bank.v1beta1.MsgSend", from_address: fan.signer,
      to_address: treasury, amount: [{ denom: "umec", amount: "100000000" }] }] } },
  }) });
  const config = { chainId: 400, bech32Prefix: "me", requestTtlSec: 300, kycMinimum: {}, dataDir: null,
    registryAddress: await registry.getAddress(), relayAddress: await relay.getAddress(), treasuryAddress: treasury };
  const service = createService(config, { signer: relayerSigner, fetchImpl,
    fetchMeIdImpl: kycFor([{ pass: fan, did: "2612035956159" }]) });
  const ask = async (action, args = {}, contract = ticket.target) => fan.sign({ app: "ME Ticket", chainId: 400,
    contract, action, args, nonce: nonce(), expires: Math.floor(Date.now() / 1000) + 120 });
  return { ticket, service, fan, ask, paymentTx };
}

describe("ME Ticket — relayer service end to end", function () {
  it("a fan with only ME Pass registers, wins, pays in MEC and gets the NFT", async function () {
    const { ticket, service, ask, paymentTx } = await setup();
    const reg = await service.handle(await ask("register"));
    expect(reg.fn).to.equal("register");
    expect((await ticket.registrants(reg.meId)).wallet).to.equal(reg.wallet);
    await (await ticket.drawWinners()).wait();
    await service.handle(await ask("claim", { paymentTx }));
    expect(await ticket.balanceOf(reg.wallet)).to.equal(1n);
  });

  it("a payment tx cannot be reused and unknown contracts are refused", async function () {
    const { ticket, service, ask, paymentTx } = await setup();
    await service.handle(await ask("register"));
    await (await ticket.drawWinners()).wait();
    await service.handle(await ask("claim", { paymentTx }));
    let code;
    try { await service.handle(await ask("claim", { paymentTx })); } catch (e) { code = e.code; }
    expect(code).to.equal("payment_used");
    try { await service.handle(await ask("register", {}, "0x" + "22".repeat(20))); } catch (e) { code = e.code; }
    expect(code).to.equal("unknown_event");
  });
});
