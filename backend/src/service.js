// The relayer core, independent of HTTP so it can be tested directly.
import { ethers } from "ethers";
import { resolveIdentity, AuthError } from "./identity.js";
import { planCall, sendRelayed, contracts, checkSeat, checkBlindSale, SEAT_ABI, BLIND_ABI, skipsPayment } from "./relay.js";
import { PersistentSet, SessionStore, ProfileStore, PasskeyStore, FanProfileStore } from "./store.js";
import { cleanFanProfile } from "./fan-profile.js";
import { createPasskeys } from "./passkeys.js";
import { depositAddress, depositWallet } from "./deposits.js";

const REGISTRY_ABI = ["function isEvent(address) view returns (bool)"];

export function createService(config, { signer, fetchMeIdImpl, fetchImpl, now } = {}) {
  const nonces = new PersistentSet(config.dataDir, "used-nonces");
  const payments = new PersistentSet(config.dataDir, "used-payments");
  const deposits = new PersistentSet(config.dataDir, "used-deposits");
  const knownMeIds = new PersistentSet(config.dataDir, "verified-me-ids");
  const sessions = new SessionStore(config.dataDir);
  const profiles = new ProfileStore(config.dataDir);
  const fanProfiles = new FanProfileStore(config.dataDir);
  const passkeys = createPasskeys({ config, store: new PasskeyStore(config.dataDir), sessions, fetchMeIdImpl });
  const registry = new ethers.Contract(config.registryAddress, REGISTRY_ABI, signer);
  const provider = signer.provider;

  async function identify(req, session) {
    if (session) {
      return {
        request: { contract: req.contract, action: req.action, args: req.args ?? {} },
        signer: session.signer, did: session.did, meId: session.meId, wallet: session.wallet, kycLevel: session.kycLevel,
      };
    }
    const id = await resolveIdentity(req, { config, nonces, fetchMeIdImpl, now });
    knownMeIds.add(id.meId);
    return id;
  }

  async function eventOf(id) {
    // Relay only to event contracts the platform registry authorised.
    if (!(await registry.isEvent(id.request.contract))) throw new AuthError("unknown_event", "not an ME Ticket event");
    return contracts(config, signer, id.request.contract);
  }

  /** Verify only (lets a fan see their ME ID before acting). */
  async function whoami(req) {
    const id = await identify(req);
    return { meId: id.meId, wallet: id.wallet, did: id.did, kycLevel: id.kycLevel };
  }

  /** Verify the key once and issue a browser session cookie. */
  async function login(req) {
    const id = await identify(req);
    const token = sessions.create(id, config.sessionTtlSec);
    return { token, meId: id.meId, wallet: id.wallet, did: id.did, kycLevel: id.kycLevel, signer: id.signer };
  }

  function sessionOf(token) {
    return sessions.get(token);
  }

  function logout(token) {
    sessions.delete(token);
  }

  function seatDeps(d) {
    return { ...d, registry, seatMapAt: (a) => new ethers.Contract(a, SEAT_ABI, provider ?? signer),
      blindSaleAt: (a) => new ethers.Contract(a, BLIND_ABI, provider ?? signer) };
  }

  /** Ticket price (+ bundle) plus the chosen seat's zone surcharge, if any. */
  async function orderTotal(id, ticket) {
    const args = id.request.args ?? {};
    if (id.request.action === "seat") return (await checkSeat(args.seat, id.request.contract, seatDeps({}))).surcharge;
    // Deposit / check calls say what the order is for in args.
    if (id.request.action === "zone" || args.zoneOnly) return (await checkSeat({ ...args.seat, row: 0, col: 0 }, id.request.contract, seatDeps({ allowTaken: true }))).surcharge;
    if (id.request.action === "blindBuy" || args.blindSale) return (await checkBlindSale(args.blindSale, id.request.contract, seatDeps({}))).price;
    const price = await ticket.priceFor(id.meId);
    if (!args.seat) return price;
    return price + (await checkSeat(args.seat, id.request.contract, seatDeps({}))).surcharge;
  }

  /** The fan's own deposit address + the exact price for this order. */
  async function depositInfo(req, session) {
    const id = await identify(req, session);
    const { ticket } = await eventOf(id);
    const price = await orderTotal(id, ticket);
    const d = depositAddress(config.depositSeed, id.request.contract, id.meId);
    return { address: d.address, me1: d.me1, priceWei: price.toString(), priceMec: ethers.formatEther(price) };
  }

  /** Has the deposit address received enough yet? */
  async function checkDeposit(req, session) {
    const id = await identify(req, session);
    const { ticket } = await eventOf(id);
    const price = await orderTotal(id, ticket);
    const d = depositAddress(config.depositSeed, id.request.contract, id.meId);
    const balance = provider ? await provider.getBalance(d.address) : 0n;
    return {
      address: d.address, me1: d.me1, priceWei: price.toString(), priceMec: ethers.formatEther(price),
      balanceWei: balance.toString(), balanceMec: ethers.formatEther(balance), paid: balance >= price || skipsPayment(config, id), assumed: balance < price && skipsPayment(config, id),
    };
  }

  const relayCount = new Map(); // `${day}:${meId}` -> relayed calls today
  async function gasGuard(meId) {
    const day = Math.floor(Date.now() / 86_400_000);
    const key = `${day}:${meId}`;
    const n = (relayCount.get(key) ?? 0) + 1;
    if (n > (config.relayDailyCap ?? Infinity)) throw new AuthError("relay_quota", "今天的操作次數已達上限，請明天再試");
    if (provider && config.relayerFloorWei && (await provider.getBalance(await signer.getAddress())) < config.relayerFloorWei) {
      console.error("relayer balance below floor: relaying paused");
      throw new AuthError("relayer_paused", "服務暫時維護中，請稍後再試");
    }
    if (relayCount.size > 50_000) for (const k of relayCount.keys()) if (!k.startsWith(`${day}:`)) relayCount.delete(k);
    relayCount.set(key, n);
  }

  async function handle(req, session) {
    const id = await identify(req, session);
    await gasGuard(id.meId);
    const { relay, ticket } = await eventOf(id);
    const plan = await planCall(id, ticket, seatDeps({ config, payments, knownMeIds, fetchImpl, provider }));
    // Deposit path: move the fan's payment to the relayer first, so the
    // relayer can front the same value to the contract in the relayed call.
    if (plan.depositKey && provider) {
      const deposit = depositWallet(config.depositSeed, id.request.contract, id.meId, provider);
      const tx = await deposit.sendTransaction({ to: await signer.getAddress(), value: plan.sweep ?? plan.value });
      await tx.wait();
    }
    const sent = await sendRelayed(id, plan, { relay, payments, deposits });
    // The seat went to someone else between check and pick: give the
    // surcharge back to the fan's deposit so they can pick another seat.
    if (sent.refundSeat && provider) {
      const back = depositAddress(config.depositSeed, id.request.contract, id.meId).address;
      await (await signer.sendTransaction({ to: back, value: sent.refundSeat })).wait();
    }
    delete sent.refundSeat;
    return { ...sent, meId: id.meId, wallet: id.wallet };
  }

  function cleanProfile(p) {
    const str = (v, n) => String(v ?? '').trim().slice(0, n);
    return {
      name: str(p?.name, 80),
      contact: str(p?.contact, 60),
      email: str(p?.email, 120),
      phone: str(p?.phone, 40),
      payout: str(p?.payout, 42),
      note: str(p?.note, 300),
    };
  }

  function profileMessage(address, ts, profile) {
    return `ME Ticket organizer profile\n${address}\n${ts}\n${JSON.stringify(profile)}`;
  }

  async function saveProfile({ address, ts, signature, profile }) {
    if (!ethers.isAddress(address)) throw new AuthError("bad_request", "valid organizer address required");
    if (!Number.isFinite(Number(ts)) || Math.abs(Date.now() / 1000 - Number(ts)) > 600) {
      throw new AuthError("expired", "profile signature expired");
    }
    const clean = cleanProfile(profile);
    if (clean.payout && !ethers.isAddress(clean.payout)) throw new AuthError("bad_request", "payout must be an address");
    let signer;
    try { signer = ethers.verifyMessage(profileMessage(address, ts, clean), signature); } catch { throw new AuthError("bad_signature", "profile signature invalid"); }
    if (signer.toLowerCase() !== address.toLowerCase()) throw new AuthError("bad_signature", "profile signature does not match the organizer");
    return profiles.set(address, clean);
  }

  // Public view: only the display name. Contact details need the owner's signature.
  function getProfile(address) {
    if (!ethers.isAddress(address)) throw new AuthError("bad_request", "valid organizer address required");
    const p = profiles.get(address);
    return p ? { name: p.name ?? "" } : null;
  }

  function readOwnProfile({ address, ts, signature }) {
    if (!ethers.isAddress(address)) throw new AuthError("bad_request", "valid organizer address required");
    if (!Number.isFinite(Number(ts)) || Math.abs(Date.now() / 1000 - Number(ts)) > 600) {
      throw new AuthError("expired", "profile signature expired");
    }
    let signer;
    try { signer = ethers.verifyMessage(`ME Ticket organizer profile read\n${address}\n${ts}`, signature); } catch { throw new AuthError("bad_signature", "profile signature invalid"); }
    if (signer.toLowerCase() !== address.toLowerCase()) throw new AuthError("bad_signature", "profile signature does not match the organizer");
    return profiles.get(address);
  }

  const myProfile = (session) => fanProfiles.get(session.meId);
  const saveMyProfile = (body, session) => fanProfiles.set(session.meId, cleanFanProfile(body));

  return { whoami, login, sessionOf, logout, depositInfo, checkDeposit, handle, saveProfile, getProfile, readOwnProfile, passkeys, myProfile, saveMyProfile };
}
