// ME Ticket — draw verification, embedded in the frontend demo.
// Same logic as verification/verify-draw.js (and verification/index.html):
// the weighted lottery (weights = each ME ID's registry weight just before
// the draw; base 10000 when not given). Default rules only — single pool, no
// guarantee, no commitment. If any draw-affecting organizer selector
// flag is enabled, verification refuses instead of claiming a match.
// Uses the frontend's bundled ethers (no CDN, no wallet, no server).
import { ethers } from "ethers";

export const DRAW_SELECTOR_FLAGS = [
  "multiRoundDraw",
  "split8020",
  "guarantee",
  "commitmentDraw",
];

export function parseSeed(seedInput) {
  seedInput = (seedInput || "").trim();
  if (!seedInput) throw new Error("Published seed is required.");
  if (/^0x[0-9a-fA-F]{64}$/.test(seedInput)) return seedInput.toLowerCase();
  return ethers.keccak256(ethers.toUtf8Bytes(seedInput));
}

export function computeRandomness(publishedSeed, blockHash) {
  if (!/^0x[0-9a-fA-F]{64}$/.test((blockHash || "").trim())) {
    throw new Error("Blockhash must be a 0x bytes32 hex (64 hex chars).");
  }
  return ethers.solidityPackedKeccak256(
    ["bytes32", "bytes32"],
    [publishedSeed, blockHash.trim().toLowerCase()]
  );
}

export const BASE_WEIGHT_BPS = 10000n;

export function weightFor(weights, label) {
  if (!weights) return BASE_WEIGHT_BPS;
  if (weights[label] !== undefined) return BigInt(weights[label]);
  const id = labelToMeId(label);
  for (const k of Object.keys(weights)) {
    if (k.toLowerCase() === id) return BigInt(weights[k]);
  }
  return BASE_WEIGHT_BPS;
}

// Exact replica of MeTicketRegistry.weightedOrder (see
// verification/verify-draw.js): key = r * 10000 / avgWeight, ascending,
// ties by registration index; members below 1 bps count as 1.
export function weightedGroupOrder(groups, drawRandomness, weights) {
  const keyed = groups.map((g, i) => {
    let sum = 0n;
    for (const m of g.members) {
      const w = weightFor(weights, m);
      sum += w < 1n ? 1n : w;
    }
    let avg = sum / BigInt(g.members.length);
    if (avg === 0n) avg = 1n;
    const r =
      BigInt(ethers.solidityPackedKeccak256(["bytes32", "uint256"], [drawRandomness, BigInt(i)])) >> 128n;
    return (((r * BASE_WEIGHT_BPS) / avg) << 32n) | BigInt(i);
  });
  keyed.sort((x, y) => (x < y ? -1 : x > y ? 1 : 0));
  return keyed.map((v) => Number(v & 0xffffffffn));
}

// Parse the optional weights textarea: one "label: bps" per line.
// Missing labels use the base weight 10000.
export function parseWeights(text) {
  const weights = {};
  for (const rawLine of String(text || "").split("\n")) {
    const line = rawLine.trim();
    if (!line) continue;
    const colon = line.lastIndexOf(":");
    if (colon <= 0) throw new Error("Weight line must be 'label: bps': " + line);
    const bps = line.slice(colon + 1).trim();
    if (!/^-?\d+$/.test(bps)) throw new Error("Weight must be an integer (bps): " + line);
    weights[line.slice(0, colon).trim()] = bps;
  }
  return Object.keys(weights).length ? weights : null;
}

export function blindBoxCountFor(totalTickets) {
  return Math.floor((totalTickets * 5) / 100);
}

// Default locked-rule selection. groups: [{ groupId, members: [...] }]
// in registration order. Groups are never split.
export function runDraw(groups, totalTickets, drawRandomness, weights = null) {
  const order = weightedGroupOrder(groups, drawRandomness, weights);
  const groupWon = new Array(groups.length).fill(false);
  const winners = [];
  let remaining = totalTickets;
  for (const g of order) {
    const members = groups[g].members;
    if (members.length > remaining) continue;
    for (const m of members) winners.push(m);
    groupWon[g] = true;
    remaining -= members.length;
    if (remaining === 0) break;
  }
  const waitlist = [];
  for (const g of order) {
    if (groupWon[g]) continue;
    for (const m of groups[g].members) waitlist.push(m);
  }
  const blindBoxCount = blindBoxCountFor(totalTickets);
  const blindBoxWinners =
    blindBoxCount > 0 && winners.length > 0
      ? winners.slice(-Math.min(blindBoxCount, winners.length))
      : [];
  return { order, winners, waitlist, blindBoxWinners, blindBoxCount };
}

export function labelToMeId(label) {
  return ethers.keccak256(ethers.toUtf8Bytes(label));
}

// Parse the registrants textarea: one group per line, members
// comma-separated, optional "Label:" prefix. Line order = registration order.
export function parseRegistrants(text) {
  const groups = [];
  for (const rawLine of String(text || "").split("\n")) {
    const line = rawLine.trim();
    if (!line) continue;
    let label = "Group " + (groups.length + 1);
    let rest = line;
    const colon = line.indexOf(":");
    if (colon > 0) {
      label = line.slice(0, colon).trim();
      rest = line.slice(colon + 1);
    }
    const members = rest.split(",").map((s) => s.trim()).filter(Boolean);
    if (members.length === 0) {
      throw new Error("A registrant line has no members: " + line);
    }
    if (members.length > 4) {
      throw new Error(
        `Group ${label} has ${members.length} members (max 4).`
      );
    }
    groups.push({ groupId: label, members });
  }
  if (groups.length === 0) throw new Error("Enter at least one registrant group.");
  return groups;
}

// Compare computed winners against pasted on-chain winners (labels or 0x hashes).
export function compareWinners(computedWinners, onchainText) {
  const expected = String(onchainText || "")
    .split("\n")
    .map((s) => s.trim())
    .filter(Boolean);
  if (expected.length === 0) return null;
  const entryMatches = (entry, label) =>
    /^0x[0-9a-fA-F]{64}$/.test(entry)
      ? entry.toLowerCase() === labelToMeId(label)
      : entry === label;
  const ok =
    expected.length === computedWinners.length &&
    expected.every((e, i) => entryMatches(e, computedWinners[i]));
  return { ok, expectedCount: expected.length, computedCount: computedWinners.length };
}

// Full verification in one call. Throws on bad input; returns a result
// object, or { refused, enabled } when a draw-affecting selector flag is on.
export function verifyDraw({
  seedInput,
  blockHash,
  tickets,
  registrantsText,
  onchainText,
  weightsText = "",
  selectorFlags = {},
}) {
  const enabled = DRAW_SELECTOR_FLAGS.filter((f) => selectorFlags[f]);
  if (enabled.length > 0) return { refused: true, enabled };
  const groups = parseRegistrants(registrantsText);
  const totalTickets = Number(tickets);
  if (!Number.isInteger(totalTickets) || totalTickets <= 0) {
    throw new Error("Total tickets must be a positive integer.");
  }
  const seed = parseSeed(seedInput);
  const drawRandomness = computeRandomness(seed, blockHash);
  const weights = parseWeights(weightsText);
  const result = runDraw(groups, totalTickets, drawRandomness, weights);
  const comparison = compareWinners(result.winners, onchainText);
  return { seed, drawRandomness, groups, result, comparison };
}

// The fixed recorded demo (same values as verification/index.html "Load demo").
export const DEMO_VERIFICATION = {
  seedText: "ME Live 2026 seed",
  blockHash:
    "0x769547c1a46e1a79f11c52d52dcc30fee03d554426dee1855fcdc1e6e81af59b",
  tickets: 3,
  registrantsText:
    "A: MEID-ANA, MEID-BEN, MEID-CID\nB: MEID-DAN, MEID-EVA\nC: MEID-FAY, MEID-GUS, MEID-HAL, MEID-IDA\nD: MEID-JAY",
  onchainText: "MEID-ANA\nMEID-BEN\nMEID-CID",
  drawRandomness:
    "0x7fb8321737a4d16e2d2157d21b77e04b3b8a761046cb5f5942eb5478170bc768",
};
