// The relayer core, independent of HTTP so it can be tested directly.
import { ethers } from "ethers";
import { resolveIdentity, AuthError } from "./identity.js";
import { planCall, sendRelayed, contracts } from "./relay.js";
import { PersistentSet, SessionStore } from "./store.js";
import { depositAddress, depositWallet } from "./deposits.js";

const REGISTRY_ABI = ["function isEvent(address) view returns (bool)"];

export function createService(config, { signer, fetchMeIdImpl, fetchImpl, now } = {}) {
  const nonces = new PersistentSet(config.dataDir, "used-nonces");
  const payments = new PersistentSet(config.dataDir, "used-payments");
  const deposits = new PersistentSet(config.dataDir, "used-deposits");
  const knownMeIds = new PersistentSet(config.dataDir, "verified-me-ids");
  const sessions = new SessionStore(config.dataDir);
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

  /** The fan's own deposit address + the exact price for this order. */
  async function depositInfo(req, session) {
    const id = await identify(req, session);
    const { ticket } = await eventOf(id);
    const price = await ticket.priceFor(id.meId);
    const d = depositAddress(config.depositSeed, id.request.contract, id.meId);
    return { address: d.address, me1: d.me1, priceWei: price.toString(), priceMec: ethers.formatEther(price) };
  }

  /** Has the deposit address received enough yet? */
  async function checkDeposit(req, session) {
    const id = await identify(req, session);
    const { ticket } = await eventOf(id);
    const price = await ticket.priceFor(id.meId);
    const d = depositAddress(config.depositSeed, id.request.contract, id.meId);
    const balance = provider ? await provider.getBalance(d.address) : 0n;
    return {
      address: d.address, me1: d.me1, priceWei: price.toString(), priceMec: ethers.formatEther(price),
      balanceWei: balance.toString(), balanceMec: ethers.formatEther(balance), paid: balance >= price,
    };
  }

  async function handle(req, session) {
    const id = await identify(req, session);
    const { relay, ticket } = await eventOf(id);
    const plan = await planCall(id, ticket, { config, payments, knownMeIds, fetchImpl, provider });
    // Deposit path: move the fan's payment to the relayer first, so the
    // relayer can front the same value to the contract in the relayed call.
    if (plan.depositKey && provider) {
      const deposit = depositWallet(config.depositSeed, id.request.contract, id.meId, provider);
      const tx = await deposit.sendTransaction({ to: await signer.getAddress(), value: plan.value });
      await tx.wait();
    }
    const sent = await sendRelayed(id, plan, { relay, payments, deposits });
    return { ...sent, meId: id.meId, wallet: id.wallet };
  }

  return { whoami, login, sessionOf, logout, depositInfo, checkDeposit, handle };
}
