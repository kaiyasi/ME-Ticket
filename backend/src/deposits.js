// Per-fan deposit addresses: one ordinary wallet address per (event, ME ID),
// derived from a server-side seed. Fans pay any amount >= the ticket price to
// their own address; the relayer checks the balance before relaying the claim.
// The seed is a secret: anyone with it can spend the deposits.
import { ethers } from "ethers";
import { toBech32 } from "@cosmjs/encoding";
import { AuthError } from "./identity.js";

/** @returns {{ address: string, me1: string }} */
export function depositAddress(seed, contract, meId) {
  const key = depositKey(seed, contract, meId);
  const address = ethers.computeAddress(key);
  return { address, me1: toBech32("me", ethers.getBytes(address)) };
}

function depositKey(seed, contract, meId) {
  if (!seed) throw new AuthError("deposit_unavailable", "deposit addresses are not configured");
  return ethers.keccak256(ethers.solidityPacked(
    ["string", "address", "bytes32"], [seed, ethers.getAddress(contract), meId]));
}

/** Signer for one fan's deposit address (used to sweep the payment to the relayer). */
export function depositWallet(seed, contract, meId, provider) {
  return new ethers.Wallet(depositKey(seed, contract, meId), provider);
}
