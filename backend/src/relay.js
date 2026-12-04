// Maps a verified fan request to exactly one TicketNFT call and sends it
// through MeRelay. The fan's ME ID and wallet always come from the verified
// identity, never from the request, so a fan can only act as themselves.
import { ethers } from "ethers";
import { AuthError } from "./identity.js";
import { verifyPayment } from "./payments.js";
import { depositAddress } from "./deposits.js";

export const TICKET_ABI = [
  "function register(bytes32)",
  "function registerWithBundle(bytes32,uint8)",
  "function registerWithCommitment(bytes32,bytes32)",
  "function registerWithCommitmentAndBundle(bytes32,bytes32,uint8)",
  "function registerGroup(bytes32[])",
  "function registerGroupWithBundle(bytes32[],uint8)",
  "function claimTicket(bytes32) payable",
  "function transferTicket(uint256,address,bytes32) payable",
  "function returnTicket(uint256)",
  "function priceFor(bytes32) view returns (uint256)",
  "function tokenPricePaid(uint256) view returns (uint256)",
  "function tokenMeId(uint256) view returns (bytes32)",
];
export const RELAY_ABI = ["function relay(address target, address user, bytes data) payable returns (bytes)"];
const ticketIface = new ethers.Interface(TICKET_ABI);

const bundleOf = (a) => {
  const b = Number(a?.bundle ?? 0);
  if (!Number.isInteger(b) || b < 0 || b > 4) throw new AuthError("bad_request", "bundle 0-4");
  return b;
};

/** Build {fn, params, value, payment} for a verified identity. */
export async function planCall(id, ticket, deps) {
  const { action, args = {} } = id.request;
  const b = bundleOf(args);
  switch (action) {
    case "register": {
      if (args.commitment) {
        if (!ethers.isHexString(args.commitment, 32)) throw new AuthError("bad_request", "commitment bytes32");
        return b ? { fn: "registerWithCommitmentAndBundle", params: [id.meId, args.commitment, b] }
                 : { fn: "registerWithCommitment", params: [id.meId, args.commitment] };
      }
      return b ? { fn: "registerWithBundle", params: [id.meId, b] } : { fn: "register", params: [id.meId] };
    }
    case "registerGroup": {
      // The leader registers the group; every member must be a ME ID the
      // platform has already verified (deps.knownMeIds), and the leader must
      // be one of them.
      const members = args.members;
      if (!Array.isArray(members) || members.length < 2 || members.length > 4) {
        throw new AuthError("bad_request", "group of 2-4 ME IDs");
      }
      if (!members.includes(id.meId)) throw new AuthError("bad_request", "leader must be in the group");
      for (const m of members) {
        if (!deps.knownMeIds.has(m)) throw new AuthError("unknown_member", `member ${m} has not verified a ME ID`);
      }
      return b ? { fn: "registerGroupWithBundle", params: [members, b] } : { fn: "registerGroup", params: [members] };
    }
    case "claim": {
      const price = await ticket.priceFor(id.meId);
      // Legacy path: a Cosmos MsgSend tx hash. Deposit path: the fan pays
      // their own derived address and no hash is needed.
      if (args.paymentTx) {
        const payment = await verifyPayment({ txHash: args.paymentTx, from: id.signer, minWei: price }, deps);
        return { fn: "claimTicket", params: [id.meId], value: price, payment };
      }
      const dep = depositAddress(deps.config.depositSeed, id.request.contract, id.meId);
      const balance = deps.provider ? await deps.provider.getBalance(dep.address) : 0n;
      if (balance < price) throw new AuthError("underpaid", `deposit has ${ethers.formatEther(balance)} MEC, ${ethers.formatEther(price)} needed`);
      return { fn: "claimTicket", params: [id.meId], value: price, depositKey: dep.address };
    }
    case "transfer": {
      const tokenId = BigInt(args.tokenId);
      const price = await ticket.tokenPricePaid(tokenId);
      const payment = await verifyPayment({ txHash: args.paymentTx, from: id.signer, minWei: price }, deps);
      return { fn: "transferTicket", params: [tokenId, id.wallet, id.meId], value: price, payment };
    }
    case "return":
      return { fn: "returnTicket", params: [BigInt(args.tokenId)] };
    default:
      throw new AuthError("bad_request", `unknown action ${action}`);
  }
}

/** Send the planned call through MeRelay; marks the payment used first. */
export async function sendRelayed(id, plan, { relay, payments, deposits }) {
  // Consume before sending (atomic): a payment can fund one call only.
  if (plan.payment && !payments.add(plan.payment.key)) throw new AuthError("payment_used", "payment already used");
  if (plan.depositKey && deposits && !deposits.add(`${plan.depositKey}:${id.meId}`)) {
    throw new AuthError("payment_used", "deposit already used");
  }
  const data = ticketIface.encodeFunctionData(plan.fn, plan.params);
  const tx = await relay.relay(id.request.contract, id.wallet, data, { value: plan.value ?? 0n });
  const r = await tx.wait();
  return { txHash: r.hash, block: r.blockNumber, fn: plan.fn };
}

export function contracts(config, signer, target) {
  return {
    relay: new ethers.Contract(config.relayAddress, RELAY_ABI, signer),
    ticket: new ethers.Contract(target, TICKET_ABI, signer),
  };
}
