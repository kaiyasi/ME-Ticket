// ME Ticket — Demo verification tool (Node CLI).
//
// Verifies the DEFAULT locked-rule draw only: single draw, single pool,
// no guarantee, no commitment. It replicates TicketNFT.sol exactly:
//   drawRandomness = keccak256(abi.encodePacked(publishedSeed, blockHash))
//   weighted group order = sort groups by key (ascending, ties by index):
//     r   = uint256(keccak256(abi.encodePacked(drawRandomness, uint256 g))) >> 128
//     avg = sum(max(weight, 1) of members) / memberCount   (bps, >= 1)
//     key = r * 10000 / avg       -> a higher weight draws earlier
//   weights = each ME ID's weight in MeTicketRegistry just BEFORE the draw
//     (base 10000 if not given; read it with an eth_call at block draw-1).
//   selection = walk the ordered groups; skip a group if its size
//     is greater than the remaining tickets; otherwise the whole group
//     wins together (never split). Everyone else waitlists in weighted
//     group order. Blind-box = the last blindBoxCount winners, where
//     blindBoxCount = totalTickets * 5 / 100.
// Weights DO change the draw order (see above). They are written back
// after the draw (miss +2% capped, win resets to base, no-show -5% with no
// floor), so pass the weights from BEFORE the draw with --weights. If any draw-affecting organizer
// selector flag is enabled, this tool refuses to claim a match.
//
// On-chain ME IDs are bytes32 hashes (keccak256 of the ME ID string).
// This tool works on group order and member labels, NOT on on-chain
// bytes32 values: it matches on-chain winners by registration order.
// When comparing against an on-chain winners file, hex entries are
// compared against keccak256(utf8(label)) of the tool's winner labels.
//
// Usage:
//   node verify-draw.js --seed "ME Live 2026 seed" --blockhash 0x... \
//     --registrants registrants.json --tickets 100 \
//     [--weights weights.json] [--winners expected.json] \
//     [--options options.json] [--output out.json]
// --weights accepts { "<label or 0x meId>": bps, ... }; missing = 10000.
// --seed accepts plain text (hashed with keccak256) or a 0x bytes32 hex.
// --winners accepts a JSON array of winner labels/hex, or an object
//   { winners: [...], waitlist: [...], drawRandomness: "0x..." }.
// --options accepts a JSON object of organizer selector flags; if any of
//   multiRoundDraw / split8020 / guarantee / commitmentDraw is true, the
//   tool refuses (exit 1) because that draw is not the default locked rule.
//
// Local only. No network, no testnet, no private key, no mnemonic.

import { readFileSync, writeFileSync } from "node:fs";
import { ethers } from "ethers";

export const DRAW_SELECTOR_FLAGS = [
  "multiRoundDraw",
  "split8020",
  "guarantee",
  "commitmentDraw",
];

export function parseSeed(seedInput) {
  if (typeof seedInput !== "string" || seedInput.length === 0) {
    throw new Error("--seed is required (plain text or a 0x bytes32 hex)");
  }
  if (/^0x[0-9a-fA-F]{64}$/.test(seedInput)) return seedInput.toLowerCase();
  return ethers.keccak256(ethers.toUtf8Bytes(seedInput));
}

export function computeRandomness(publishedSeed, blockHash) {
  if (!/^0x[0-9a-fA-F]{64}$/.test(blockHash)) {
    throw new Error("--blockhash must be a 0x bytes32 hex (64 hex chars)");
  }
  // keccak256(abi.encodePacked(publishedSeed, blockHash))
  return ethers.solidityPackedKeccak256(
    ["bytes32", "bytes32"],
    [publishedSeed, blockHash.toLowerCase()]
  );
}

export const BASE_WEIGHT_BPS = 10000n;

// weights: { label | 0x meId -> bps }. Returns the weight of a label.
export function weightFor(weights, label) {
  if (!weights) return BASE_WEIGHT_BPS;
  if (weights[label] !== undefined) return BigInt(weights[label]);
  const id = labelToMeId(label);
  for (const k of Object.keys(weights)) {
    if (k.toLowerCase() === id) return BigInt(weights[k]);
  }
  return BASE_WEIGHT_BPS;
}

// Exact replica of TicketNFT._weightedGroupOrder.
// order holds indices into the groups array, in registration order.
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
    const key = (r * BASE_WEIGHT_BPS) / avg;
    return (key << 32n) | BigInt(i);
  });
  keyed.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  return keyed.map((v) => Number(v & 0xffffffffn));
}

export function blindBoxCountFor(totalTickets) {
  return Math.floor((totalTickets * 5) / 100);
}

// Default locked-rule selection. groups: [{ groupId, members: [...] }]
// in registration order. Returns { order, winners, waitlist, blindBoxWinners }.
export function runDraw(groups, totalTickets, drawRandomness, weights = null) {
  if (!Number.isInteger(totalTickets) || totalTickets <= 0) {
    throw new Error("--tickets must be a positive integer");
  }
  const order = weightedGroupOrder(groups, drawRandomness, weights);
  const groupWon = new Array(groups.length).fill(false);
  const winners = [];
  let remaining = totalTickets;
  for (const g of order) {
    const members = groups[g].members;
    if (members.length > remaining) continue; // group never split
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
  // Last blindBoxCount winners pay the cheaper blind-box price.
  // Guard: if fewer winners than blindBoxCount, take all winners.
  // The contract's isBlindBoxWinner uses the same min() guard
  // (fixed 2026-12-03; it used to underflow in that edge case).
  const blindBoxWinners =
    blindBoxCount > 0 && winners.length > 0
      ? winners.slice(-Math.min(blindBoxCount, winners.length))
      : [];
  return { order, winners, waitlist, blindBoxWinners, blindBoxCount };
}

export function assertDefaultOptions(options) {
  if (!options) return;
  const enabled = DRAW_SELECTOR_FLAGS.filter((f) => options[f]);
  if (enabled.length > 0) {
    throw new Error(
      `Refusing to verify: organizer selector flag(s) enabled (${enabled.join(
        ", "
      )}). This tool only verifies the default locked-rule draw ` +
        `(single draw, single pool, no guarantee, no commitment).`
    );
  }
}

function labelToMeId(label) {
  return ethers.keccak256(ethers.toUtf8Bytes(label));
}

// Compare tool results against on-chain data. onChain may be an array
// (winners only) or { winners, waitlist, drawRandomness }.
// Hex entries are compared to keccak256(label); plain entries to the label.
export function compareWithOnChain(result, onChain, drawRandomness) {
  const details = [];
  let match = true;
  const onChainWinners = Array.isArray(onChain) ? onChain : onChain.winners || [];
  const onChainWaitlist = Array.isArray(onChain) ? null : onChain.waitlist || null;
  const onChainRandomness = Array.isArray(onChain) ? null : onChain.drawRandomness || null;

  const entryMatches = (entry, label) => {
    if (typeof entry === "string" && /^0x[0-9a-fA-F]{64}$/.test(entry)) {
      return entry.toLowerCase() === labelToMeId(label);
    }
    return entry === label;
  };
  const listMatches = (expected, actual) => {
    if (expected.length !== actual.length) return false;
    return expected.every((entry, i) => entryMatches(entry, actual[i]));
  };

  if (onChainRandomness) {
    const ok = onChainRandomness.toLowerCase() === drawRandomness.toLowerCase();
    details.push(`drawRandomness: ${ok ? "MATCH" : "MISMATCH"}`);
    if (!ok) match = false;
  }
  const winnersOk = listMatches(onChainWinners, result.winners);
  details.push(
    `winners (${onChainWinners.length} on-chain vs ${result.winners.length} tool): ${winnersOk ? "MATCH" : "MISMATCH"}`
  );
  if (!winnersOk) match = false;
  if (onChainWaitlist) {
    const waitOk = listMatches(onChainWaitlist, result.waitlist);
    details.push(
      `waitlist (${onChainWaitlist.length} on-chain vs ${result.waitlist.length} tool): ${waitOk ? "MATCH" : "MISMATCH"}`
    );
    if (!waitOk) match = false;
  }
  return { match, details };
}

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith("--")) throw new Error(`unexpected argument: ${a}`);
    const key = a.slice(2);
    if (i + 1 >= argv.length) throw new Error(`missing value for ${a}`);
    args[key] = argv[++i];
  }
  return args;
}

function printResult({ seed, blockHash, drawRandomness, groups, result, tickets }) {
  console.log("ME Ticket — draw verification (default locked rules only)");
  console.log(`publishedSeed:   ${seed}`);
  console.log(`blockHash:       ${blockHash}`);
  console.log(`drawRandomness:  ${drawRandomness}`);
  console.log(`totalTickets:    ${tickets} (blind-box ~5%: ${result.blindBoxCount})`);
  console.log(
    `weighted order:  ${result.order.map((g) => groups[g].groupId ?? `group-${g}`).join(" -> ")}`
  );
  console.log(`winners (${result.winners.length}):`);
  for (const w of result.winners) console.log(`  ${w}`);
  console.log(`waitlist (${result.waitlist.length}):`);
  for (const w of result.waitlist) console.log(`  ${w}`);
  console.log(`blind-box winners (${result.blindBoxWinners.length}):`);
  for (const w of result.blindBoxWinners) console.log(`  ${w} (cheaper price)`);
  console.log(
    "Note: order = weighted lottery (key = r / avg weight) using the " +
      "weights from before the draw. 80/20 selector is OFF."
  );
}

const isMain = import.meta.url === `file://${process.argv[1]}`;
if (isMain) {
  try {
    const args = parseArgs(process.argv.slice(2));
    if (!args.seed || !args.blockhash || !args.registrants || !args.tickets) {
      console.error(
        "Usage: node verify-draw.js --seed \"ME Live 2026 seed\" --blockhash 0x... " +
          "--registrants registrants.json --tickets 100 [--weights weights.json] " +
          "[--winners expected.json] [--options options.json] [--output out.json]"
      );
      process.exit(2);
    }
    const groups = JSON.parse(readFileSync(args.registrants, "utf8"));
    if (!Array.isArray(groups) || groups.length === 0) {
      throw new Error("registrants file must be a non-empty JSON array of groups");
    }
    for (const g of groups) {
      if (!Array.isArray(g.members) || g.members.length === 0) {
        throw new Error(`group ${g.groupId ?? "?"} has no members`);
      }
      if (g.members.length > 4) {
        throw new Error(`group ${g.groupId ?? "?"} has ${g.members.length} members (max 4)`);
      }
    }
    let options = null;
    if (args.options) options = JSON.parse(readFileSync(args.options, "utf8"));
    assertDefaultOptions(options);

    const tickets = Number(args.tickets);
    const seed = parseSeed(args.seed);
    const drawRandomness = computeRandomness(seed, args.blockhash);
    const weights = args.weights ? JSON.parse(readFileSync(args.weights, "utf8")) : null;
    const result = runDraw(groups, tickets, drawRandomness, weights);
    printResult({ seed, blockHash: args.blockhash, drawRandomness, groups, result, tickets });

    const full = {
      publishedSeed: seed,
      blockHash: args.blockhash,
      drawRandomness,
      totalTickets: tickets,
      blindBoxCount: result.blindBoxCount,
      weightedGroupOrder: result.order.map((g) => groups[g].groupId ?? g),
      weightedGroupIndices: result.order,
      winners: result.winners,
      waitlist: result.waitlist,
      blindBoxWinners: result.blindBoxWinners,
    };
    if (args.output) {
      writeFileSync(args.output, JSON.stringify(full, null, 2) + "\n");
      console.log(`Result written to ${args.output}`);
    }

    if (args.winners) {
      const onChain = JSON.parse(readFileSync(args.winners, "utf8"));
      const cmp = compareWithOnChain(result, onChain, drawRandomness);
      for (const d of cmp.details) console.log(d);
      console.log(cmp.match ? "MATCH" : "MISMATCH");
      process.exit(cmp.match ? 0 : 1);
    }
  } catch (err) {
    console.error(`Error: ${err.message}`);
    process.exit(1);
  }
}
