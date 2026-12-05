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
  "function ownerOf(uint256) view returns (address)",
  "event Claimed(bytes32 indexed meId, uint256 indexed tokenId, uint256 price)",
];
export const SEAT_ABI = [
  "function ticket() view returns (address)",
  "function zoneCount() view returns (uint256)",
  "function zone(uint256) view returns (string,uint256,uint16,uint16)",
  "function seatKey(uint256,uint256,uint256) view returns (uint256)",
  "function seatToken(uint256) view returns (uint256)",
  "function tokenSeat(uint256) view returns (uint256)",
  "function pickSeat(uint256,uint256,uint256,uint256) payable",
  "function pickZone(uint256,uint256) payable",
  "function mode() view returns (uint8)",
];
const seatIface = new ethers.Interface(SEAT_ABI);
export const BLIND_ABI = [
  "function ticket() view returns (address)",
  "function opened() view returns (bool)",
  "function price() view returns (uint256)",
  "function deadline() view returns (uint64)",
  "function eligible(bytes32,address,bool) view returns (bool)",
  "function buy(bytes32) payable",
];
const blindIface = new ethers.Interface(BLIND_ABI);

/** Validate the event's BlindSale; returns {sale, address, price}. */
export async function checkBlindSale(address, ticketAddress, deps) {
  if (!ethers.isAddress(address)) throw new AuthError("bad_request", "blindSale address");
  if (deps.registry && !(await deps.registry.isEvent(address))) throw new AuthError("unknown_event", "blind sale not registered");
  const sale = deps.blindSaleAt(address);
  if ((await sale.ticket()).toLowerCase() !== ticketAddress.toLowerCase()) throw new AuthError("bad_request", "blind sale belongs to another event");
  if (!(await sale.opened())) throw new AuthError("sale_closed", "blind sale not open");
  return { sale, address: ethers.getAddress(address), price: await sale.price() };
}
export const RELAY_ABI = ["function relay(address target, address user, bytes data) payable returns (bytes)"];
const ticketIface = new ethers.Interface(TICKET_ABI);

const bundleOf = (a) => {
  const b = Number(a?.bundle ?? 0);
  if (!Number.isInteger(b) || b < 0 || b > 4) throw new AuthError("bad_request", "bundle 0-4");
  return b;
};

/** Validate a requested seat; returns {seatMap, zone, row, col, surcharge}. */
export async function checkSeat(seat, ticketAddress, deps) {
  if (!seat || !ethers.isAddress(seat.seatMap)) throw new AuthError("bad_request", "seat needs seatMap, zone, row, col");
  const [zone, row, col] = [seat.zone, seat.row, seat.col].map(Number);
  if (![zone, row, col].every((n) => Number.isInteger(n) && n >= 0 && n < 65536)) throw new AuthError("bad_request", "seat zone/row/col");
  if (deps.registry && !(await deps.registry.isEvent(seat.seatMap))) throw new AuthError("unknown_event", "seat map not registered");
  const map = deps.seatMapAt(seat.seatMap);
  if ((await map.ticket()).toLowerCase() !== ticketAddress.toLowerCase()) throw new AuthError("bad_request", "seat map belongs to another event");
  if (BigInt(zone) >= await map.zoneCount()) throw new AuthError("bad_request", "unknown zone");
  const [, surcharge, rows, cols] = await map.zone(zone);
  if (row >= Number(rows) || col >= Number(cols)) throw new AuthError("bad_request", "no such seat");
  if (!deps.allowTaken && (await map.seatToken(await map.seatKey(zone, row, col))) !== 0n) throw new AuthError("seat_taken", "seat already taken");
  return { seatMap: ethers.getAddress(seat.seatMap), zone, row, col, surcharge };
}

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
      const seat = args.seat ? await checkSeat(args.seat, id.request.contract, deps) : null;
      const total = price + (seat?.surcharge ?? 0n);
      const dep = depositAddress(deps.config.depositSeed, id.request.contract, id.meId);
      const balance = deps.provider ? await deps.provider.getBalance(dep.address) : 0n;
      if (balance < total) {
        if (skipsPayment(deps.config, id)) return { fn: "claimTicket", params: [id.meId], value: price, seat, depositKey: null };
        throw new AuthError("underpaid", `deposit has ${ethers.formatEther(balance)} MEC, ${ethers.formatEther(total)} needed`);
      }
      return { fn: "claimTicket", params: [id.meId], value: price, sweep: total, seat, depositKey: dep.address };
    }
    case "seat": {
      // Pick (or re-pick after a failed pick) a seat for a ticket already held.
      const tokenId = BigInt(args.tokenId);
      if ((await ticket.ownerOf(tokenId)).toLowerCase() !== id.wallet.toLowerCase()) throw new AuthError("bad_request", "not your ticket");
      const seat = await checkSeat(args.seat, id.request.contract, deps);
      const dep = depositAddress(deps.config.depositSeed, id.request.contract, id.meId);
      const balance = deps.provider ? await deps.provider.getBalance(dep.address) : 0n;
      if (balance < seat.surcharge) {
        if (skipsPayment(deps.config, id)) return { target: seat.seatMap, iface: seatIface, fn: "pickSeat", params: [tokenId, seat.zone, seat.row, seat.col], value: seat.surcharge, depositKey: null };
        throw new AuthError("underpaid", `deposit has ${ethers.formatEther(balance)} MEC, ${ethers.formatEther(seat.surcharge)} needed`);
      }
      return { target: seat.seatMap, iface: seatIface, fn: "pickSeat", params: [tokenId, seat.zone, seat.row, seat.col], value: seat.surcharge,
        sweep: seat.surcharge, depositKey: seat.surcharge > 0n ? `${dep.address}:seat:${tokenId}:${Date.now()}` : null };
    }
    case "blindBuy": {
      // ME ID from the verified identity only; target is the event's own BlindSale.
      const { address, price } = await checkBlindSale(args.blindSale, id.request.contract, deps);
      const dep = depositAddress(deps.config.depositSeed, id.request.contract, id.meId);
      const balance = deps.provider ? await deps.provider.getBalance(dep.address) : 0n;
      const plan = { target: address, iface: blindIface, fn: "buy", params: [id.meId], value: price };
      if (balance >= price) return { ...plan, sweep: price, depositKey: `${dep.address}:blind` };
      if (skipsPayment(deps.config, id)) return { ...plan, depositKey: null };
      throw new AuthError("underpaid", `deposit has ${ethers.formatEther(balance)} MEC, ${ethers.formatEther(price)} needed`);
    }
    case "zone": {
      // Mode C: choose a zone; the seat is assigned later by draw rank.
      const tokenId = BigInt(args.tokenId);
      if ((await ticket.ownerOf(tokenId)).toLowerCase() !== id.wallet.toLowerCase()) throw new AuthError("bad_request", "not your ticket");
      const seat = await checkSeat({ ...args.seat, row: 0, col: 0 }, id.request.contract, { ...deps, allowTaken: true });
      const dep = depositAddress(deps.config.depositSeed, id.request.contract, id.meId);
      const balance = deps.provider ? await deps.provider.getBalance(dep.address) : 0n;
      const plan = { target: seat.seatMap, iface: seatIface, fn: "pickZone", params: [tokenId, seat.zone], value: seat.surcharge };
      if (seat.surcharge === 0n) return { ...plan, depositKey: null };
      if (balance >= seat.surcharge) return { ...plan, sweep: seat.surcharge, depositKey: `${dep.address}:zone:${tokenId}` };
      if (skipsPayment(deps.config, id)) return { ...plan, depositKey: null };
      throw new AuthError("underpaid", `deposit has ${ethers.formatEther(balance)} MEC, ${ethers.formatEther(seat.surcharge)} needed`);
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
  const iface = plan.iface ?? ticketIface;
  const data = iface.encodeFunctionData(plan.fn, plan.params);
  const tx = await relay.relay(plan.target ?? id.request.contract, id.wallet, data, { value: plan.value ?? 0n });
  const r = await tx.wait();
  const out = { txHash: r.hash, block: r.blockNumber, fn: plan.fn };
  if (plan.seat) {
    // Claim and seat in one order: pick the seat for the token just minted.
    let tokenId = null;
    for (const l of r.logs) {
      try { const p = ticketIface.parseLog(l); if (p?.name === "Claimed") tokenId = p.args.tokenId; } catch { /* other log */ }
    }
    out.tokenId = tokenId?.toString() ?? null;
    try {
      const sd = seatIface.encodeFunctionData("pickSeat", [tokenId, plan.seat.zone, plan.seat.row, plan.seat.col]);
      const st = await relay.relay(plan.seat.seatMap, id.wallet, sd, { value: plan.seat.surcharge });
      const sr = await st.wait();
      out.seatTx = sr.hash;
    } catch (e) {
      out.seatError = "seat_taken";
      out.refundSeat = plan.seat.surcharge;
    }
  }
  return out;
}

export function contracts(config, signer, target) {
  return {
    relay: new ethers.Contract(config.relayAddress, RELAY_ABI, signer),
    ticket: new ethers.Contract(target, TICKET_ABI, signer),
  };
}

/** Test accounts listed in ME_ASSUME_PAID_FOR skip payment. */
export function skipsPayment(config, id) {
  return Boolean(id.signer) && (config.assumePaidFor ?? []).includes(String(id.signer).toLowerCase());
}
