import { ethers } from "ethers";
// Runtime configuration. Every value comes from the environment; the
// defaults are the ME Network testnet endpoints confirmed by the ME tech
// team (2026-12-03). No secret has a default.
export const config = {
  // Gas guard: relayed calls per ME ID per UTC day, and the relayer floor
  // below which relaying pauses (keeps fees for check-in and refunds).
  relayDailyCap: Number(process.env.ME_RELAY_DAILY_CAP ?? 30),
  relayerFloorWei: ethers.parseEther(process.env.ME_RELAYER_FLOOR ?? "0.02"),
  port: Number(process.env.PORT ?? 8787),
  evmRpc: process.env.ME_EVM_RPC ?? "https://beta-hub-8545.explorer-testnet.me",
  chainId: Number(process.env.ME_CHAIN_ID ?? 400),
  cosmosRest: process.env.ME_COSMOS_REST ?? "https://beta-hub-1317.explorer-testnet.me",
  bech32Prefix: "me",
  registryAddress: process.env.ME_REGISTRY_ADDRESS ?? "",
  relayAddress: process.env.ME_RELAY_ADDRESS ?? "",
  relayerKey: process.env.ME_RELAYER_KEY ?? "", // EVM private key approved on MeRelay
  // Cosmos address that receives fans' MEC payments (the relayer's own
  // account, so the MEC it fronts to the contract is replenished).
  treasuryAddress: process.env.ME_TREASURY_ADDRESS ?? "",
  // Minimum ME ID level per event contract (lowercased address), default 1.
  kycMinimum: JSON.parse(process.env.ME_KYC_MINIMUM ?? "{}"),
  requestTtlSec: 300,
  // Browser login session lifetime (the private key is only needed to log in).
  sessionTtlSec: Number(process.env.ME_SESSION_TTL_SEC ?? 43200),
  // Exact browser origin allowed to use the session cookie (prod: https://ticket.serelix.xyz).
  allowedOrigin: process.env.ME_ALLOWED_ORIGIN ?? "",
  // Passkeys: relying-party ID (the site's host) and the origins allowed to use it.
  rpId: process.env.ME_RP_ID ?? "localhost",
  passkeyOrigins: (process.env.ME_PASSKEY_ORIGINS ?? process.env.ME_ALLOWED_ORIGIN ?? "http://localhost:5173").split(",").map((s) => s.trim()).filter(Boolean),
  // Master seed for per-fan deposit addresses (see deposits.js). Keep it
  // secret; rotating it strands funds in previously derived addresses.
  depositSeed: process.env.ME_DEPOSIT_SEED ?? "",
  // Signs rotating entry QR codes. Falls back to a key derived from the
  // deposit seed (domain-separated) so existing deployments keep working.
  entrySecret: process.env.ME_ENTRY_SECRET
    || (process.env.ME_DEPOSIT_SEED ? ethers.keccak256(ethers.toUtf8Bytes(`me-entry-secret:${process.env.ME_DEPOSIT_SEED}`)) : ""),
  // Testing: these me1 accounts skip payment; the relayer fronts the price.
  assumePaidFor: (process.env.ME_ASSUME_PAID_FOR ?? "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean),
  dataDir: process.env.ME_DATA_DIR ?? new URL("../data/", import.meta.url).pathname,
};
