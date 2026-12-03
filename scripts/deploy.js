import { network } from "hardhat";

// Deploys the shared platform contracts (MeTicketRegistry + MeRelay) and
// the ME Live 2026 demo event. Local by default; on the testnet run with
// --network meTestnet and ME_DEPLOYER_KEY set.
async function main() {
  const { ethers } = await network.create();
  const [deployer] = await ethers.getSigners();
  console.log("Deployer:", deployer.address);
  const seed = ethers.keccak256(ethers.toUtf8Bytes("ME Live 2026 seed"));
  const TicketNFT = await ethers.getContractFactory("TicketNFT");
  const meRegistry = await (await ethers.getContractFactory("MeTicketRegistry")).deploy(deployer.address);
  await meRegistry.waitForDeployment();
  // Trusted relay (ERC-2771): must be set BEFORE events are deployed,
  // each event reads it once at construction. Relayer keys are approved
  // separately with relay.setRelayer(address, true).
  const relay = await (await ethers.getContractFactory("MeRelay")).deploy(deployer.address);
  await relay.waitForDeployment();
  await (await meRegistry.setForwarder(await relay.getAddress())).wait();
  if (process.env.RELAYER_ADDRESS) {
    await (await relay.setRelayer(process.env.RELAYER_ADDRESS, true)).wait();
    console.log("Relayer approved:", process.env.RELAYER_ADDRESS);
  }
  const ticket = await TicketNFT.deploy(
    deployer.address,
    100, // ME Live 2026 demo: 100 tickets
    ethers.parseEther("1"), // 1 MEC face value
    ethers.parseEther("0.5"), // blind-box cheaper
    seed,
    {
      multiRoundDraw: false,
      split8020: false,
      guarantee: false,
      commitmentDraw: false,
      ticketBundle: true, // ME Live 2026 demo: organizer turned bundles ON
      fragmentation: false,
      rental: false,
      seasonPass: false,
    },
    await meRegistry.getAddress()
  );
  await ticket.waitForDeployment();
  await (await meRegistry.setEvent(await ticket.getAddress(), true)).wait();
  console.log("MeTicketRegistry (shared weights):", await meRegistry.getAddress());
  console.log("MeRelay (trusted forwarder):", await relay.getAddress());
  console.log("TicketNFT deployed to:", await ticket.getAddress());
  console.log("Blind-box count (~5%):", (await ticket.blindBoxCount()).toString());
  console.log("Bundles enabled (ticketBundle):", await ticket.options().then((o) => o.ticketBundle));
  console.log("Bundle add-ons (MEC): transport 0.3, lodging 0.8, transport+lodging 1.1, full 1.6");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
