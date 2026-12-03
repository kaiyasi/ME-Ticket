// The relayer core, independent of HTTP so it can be tested directly.
import { ethers } from "ethers";
import { resolveIdentity, AuthError } from "./identity.js";
import { planCall, sendRelayed, contracts } from "./relay.js";
import { PersistentSet } from "./store.js";

const REGISTRY_ABI = ["function isEvent(address) view returns (bool)"];

export function createService(config, { signer, fetchMeIdImpl, fetchImpl, now } = {}) {
  const nonces = new PersistentSet(config.dataDir, "used-nonces");
  const payments = new PersistentSet(config.dataDir, "used-payments");
  const knownMeIds = new PersistentSet(config.dataDir, "verified-me-ids");
  const registry = new ethers.Contract(config.registryAddress, REGISTRY_ABI, signer);

  /** Verify only (lets a fan see their ME ID before acting). */
  async function whoami(req) {
    const id = await resolveIdentity(req, { config, nonces, fetchMeIdImpl, now });
    knownMeIds.add(id.meId);
    return { meId: id.meId, wallet: id.wallet, did: id.did, kycLevel: id.kycLevel };
  }

  async function handle(req) {
    const id = await resolveIdentity(req, { config, nonces, fetchMeIdImpl, now });
    knownMeIds.add(id.meId);
    // Relay only to event contracts the platform registry authorised.
    if (!(await registry.isEvent(id.request.contract))) throw new AuthError("unknown_event", "not an ME Ticket event");
    const { relay, ticket } = contracts(config, signer, id.request.contract);
    const plan = await planCall(id, ticket, { config, payments, knownMeIds, fetchImpl });
    const sent = await sendRelayed(id, plan, { relay, payments });
    return { ...sent, meId: id.meId, wallet: id.wallet };
  }

  return { whoami, handle };
}
