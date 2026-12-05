import hardhatEthers from "@nomicfoundation/hardhat-ethers";
import hardhatNodeTestRunner from "@nomicfoundation/hardhat-node-test-runner";
import { configVariable } from "hardhat/config";

/**
 * ME Ticket — local development config.
 *
 * (History) Originally local only. No testnet/mainnet RPC URL or Chain ID is configured here on
 * purpose: no verified ME Network testnet RPC / Chain ID values were found
 * in public official docs at build time (2026-12-02). Do NOT guess values.
 * Add them only from the official Developer Center / docs.mec.me once
 * verified, then deploy with a deployer key held by the deployer (never
 * committed, never pasted in chat).
 *
 * Testnet deployer / test address (public only, faucet-funded with 2 MEC
 * on ME Hub testnet, confirmed 2026-12-02 21:17 Taipei):
 *   me1dvlwggzc8kgm5ltttq68pxjdu23sju6upj2g57
 * This address is recorded here only as the intended deployer placeholder.
 * It is NOT a private key and must never be used as one.
 */

export default {
  plugins: [hardhatEthers, hardhatNodeTestRunner],
  solidity: {
    version: "0.8.28",
    settings: {
      evmVersion: "paris",
      optimizer: { enabled: true, runs: 10 },
      viaIR: true,
    },
  },
  networks: {
    // Simulate a pre-Osaka EVM like ME Network (block gas limit ~4.29B, no
    // EIP-7825 16.7M per-tx cap). The 1,000-registrant draw needs ~20M gas.
    default: { type: "edr-simulated", chainType: "l1", hardfork: "cancun", blockGasLimit: 100_000_000 },
    hardhat: { type: "edr-simulated" },
    localhost: {
      type: "http",
      url: "http://127.0.0.1:8545",
    },
    // ME Network beta testnet (ME Hub EVM). Values checked live on
    // 2026-12-03: eth_chainId = 0x190 (400), and the faucet-funded deployer
    // me1dvlw...g57 = 0x6b3ee420583d91ba7d6b5834709a4de2a309735c holds 2 MEC
    // there. Source of the URL is third-party (not yet in docs.mec.me);
    // awaiting devsupport@mec.me confirmation.
    // The chain rejects PUSH0, so evmVersion is "paris" and OpenZeppelin is
    // pinned to 5.0.2 (5.6 uses mcopy, which needs a cancun target).
    // Private key comes from the ME_DEPLOYER_KEY env var only.
    meTestnet: {
      type: "http",
      url: "https://beta-hub-8545.explorer-testnet.me",
      chainId: 400,
      accounts: [configVariable("ME_DEPLOYER_KEY")],
    },
  },
  paths: {
    sources: "./contracts",
    tests: "./test",
    cache: "./cache",
    artifacts: "./artifacts",
  },
};
