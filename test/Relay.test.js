import { describe, it } from "node:test";
import { expect } from "chai";
import { network } from "hardhat";

const { ethers } = await network.create();

const OPTIONS = {
  multiRoundDraw: false, split8020: false, guarantee: false, commitmentDraw: false,
  ticketBundle: false, fragmentation: false, rental: false, seasonPass: false,
};
const meId = (label) => ethers.keccak256(ethers.toUtf8Bytes(label));

async function setup() {
  const [organizer, relayer, fan, other] = await ethers.getSigners();
  const registry = await (await ethers.getContractFactory("MeTicketRegistry")).deploy(organizer.address);
  const relay = await (await ethers.getContractFactory("MeRelay")).deploy(organizer.address);
  await (await registry.setForwarder(await relay.getAddress())).wait();
  await (await relay.setRelayer(relayer.address, true)).wait();
  const ticket = await (await ethers.getContractFactory("TicketNFT")).deploy(
    organizer.address, 2, ethers.parseEther("1"), ethers.parseEther("0.5"),
    meId("relay seed"), OPTIONS, await registry.getAddress()
  );
  await (await registry.setEvent(await ticket.getAddress(), true)).wait();
  // fan: a wallet that never sends a transaction itself (no EVM signer).
  const fanAddr = ethers.Wallet.createRandom().address;
  const via = (signer, user, fn, args, value = 0n) =>
    relay.connect(signer).relay(
      ticket.target, user, ticket.interface.encodeFunctionData(fn, args), { value }
    );
  return { organizer, relayer, fan, other, registry, relay, ticket, fanAddr, via };
}

async function rejects(p, re) {
  try { await p; } catch (e) { return re.test(e.message); }
  return false;
}

describe("ME Ticket — relayed fans (ERC-2771 via MeRelay)", function () {
  it("relayed register + claim: the ticket is minted to the fan, who never signs an EVM tx", async function () {
    const { ticket, fanAddr, relayer, via } = await setup();
    await (await via(relayer, fanAddr, "register", [meId("FAN")])).wait();
    expect((await ticket.registrants(meId("FAN"))).wallet).to.equal(fanAddr);
    await (await ticket.drawWinners()).wait();
    expect(await ticket.isWinner(meId("FAN"))).to.equal(true);
    const price = await ticket.priceFor(meId("FAN"));
    await (await via(relayer, fanAddr, "claimTicket", [meId("FAN")], price)).wait();
    expect(await ticket.balanceOf(fanAddr)).to.equal(1n);
  });

  it("relayed return refunds the fan's own address, not the relayer", async function () {
    const { ticket, fanAddr, relayer, via } = await setup();
    await (await via(relayer, fanAddr, "register", [meId("FAN")])).wait();
    await (await ticket.drawWinners()).wait();
    const price = await ticket.priceFor(meId("FAN"));
    await (await via(relayer, fanAddr, "claimTicket", [meId("FAN")], price)).wait();
    const tokenId = await ticket.mintedTokenIds(0);
    await (await via(relayer, fanAddr, "returnTicket", [tokenId])).wait();
    expect(await ethers.provider.getBalance(fanAddr)).to.equal(price);
  });

  it("only approved relayers can relay", async function () {
    const { other, fanAddr, via } = await setup();
    expect(await rejects(via(other, fanAddr, "register", [meId("X")]), /not a relayer/)).to.equal(true);
  });

  it("organizer actions cannot be relayed, even naming the organizer", async function () {
    const { organizer, relayer, via } = await setup();
    expect(await rejects(via(relayer, organizer.address, "drawWinners", []), /OwnableUnauthorizedAccount/)).to.equal(true);
  });

  it("plain ERC-721 transfers are blocked; tickets move only via transferTicket", async function () {
    const { ticket, organizer, other } = await setup();
    await (await ticket.register(meId("ORG"))).wait();
    await (await ticket.drawWinners()).wait();
    await (await ticket.claimTicket(meId("ORG"), { value: await ticket.priceFor(meId("ORG")) })).wait();
    const tokenId = await ticket.mintedTokenIds(0);
    expect(await rejects(
      ticket.transferFrom(organizer.address, other.address, tokenId), /tickets move only via transferTicket/
    )).to.equal(true);
  });
});
