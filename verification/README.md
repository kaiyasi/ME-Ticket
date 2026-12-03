# ME Ticket — Draw Verification Tool

Prove the lottery was fair. Anyone — a judge, an attendee, the organizer —
can recompute the draw from two public values and check it against the
on-chain result. No wallet, no private key, no server needed.

## What it verifies

The **default locked-rule draw only**: single draw, single pool, no
guarantee, no commitment. It replicates `TicketNFT.sol` exactly:

- `drawRandomness = keccak256(abi.encodePacked(publishedSeed, blockHash))`
- Weighted group order (the rule lives in `MeTicketRegistry.weightedOrder`
  and is shared by every event): for each group `g` (registration
  order), `r = uint256(keccak256(abi.encodePacked(drawRandomness, g))) >> 128`,
  `avg` = the members' average weight in bps (a member below 1 counts as
  1), `key = r * 10000 / avg`. Groups are sorted by `(key, g)` ascending.
  A higher weight moves a group forward, but nothing is guaranteed.
- Selection: walk the ordered groups; skip a group if its size is
  greater than the remaining tickets; otherwise the whole group wins
  together (groups are never split). Everyone else becomes waitlist in
  the same order.
- Blind-box: the last `totalTickets * 5 / 100` winners pay the cheaper
  blind-box price.

**Weights are an input.** Use the weights from right before the draw.
They are public: `MeTicketRegistry.weightOf(meId)`, and every change is
logged in `WeightChanged`. A first-time ME ID is 10000. Pass them with
`--weights weights.json` (`{ "label-or-hex": "10200", ... }`), or use the
page's weights box. Unlisted members count as 10000. If any
draw-affecting organizer selector flag is enabled (multi-round draw,
80/20 split, guarantee, commitment draw), this tool **refuses** to claim
a match and says so.

## CLI: `verify-draw.js`

```bash
# From the me-ticket folder (uses ethers from ./node_modules, no new deps).
node verification/verify-draw.js \
  --seed "ME Live 2026 seed" \
  --blockhash 0x769547c1a46e1a79f11c52d52dcc30fee03d554426dee1855fcdc1e6e81af59b \
  --registrants verification/registrants-demo.json \
  --tickets 3 \
  [--winners verification/expected-demo.json] \
  [--weights weights.json] \
  [--options options.json] \
  [--output out.json]
```

- `--winners` takes a JSON array of winner labels/hex, or an object
  `{ winners: [...], waitlist: [...], drawRandomness: "0x..." }`.
  The tool prints a `MATCH` / `MISMATCH` line per item and exits 0 on
  MATCH, 1 on MISMATCH.
- `--options` takes a JSON object of organizer selector flags. If any of
  `multiRoundDraw` / `split8020` / `guarantee` / `commitmentDraw` is true,
  the tool refuses (exit 1).

## Browser page: `index.html`

Standalone, no build step. Open it directly in a browser (double-click,
or `python3 -m http.server` in this folder) — it loads ethers v6 from a
CDN, so it needs network access for that one script.

- Fill in seed, blockhash, total tickets, and registrants (one group per
  line, members comma-separated, optional `Label:` prefix).
- **Load demo** fills the verified demo below in one click, including the
  on-chain winners for the MATCH check. **Run verification** shows the
  randomness, weighted order, winners, waitlist, and blind-box winners.
- Tick a selector checkbox and the page refuses instead of verifying.

## Verified demo (checked against the real contract)

`registrants-demo.json` — 10 registrants in 4 groups, 3 tickets:

| Group | Members |
|---|---|
| A | MEID-ANA, MEID-BEN, MEID-CID |
| B | MEID-DAN, MEID-EVA |
| C | MEID-FAY, MEID-GUS, MEID-HAL, MEID-IDA |
| D | MEID-JAY |

- Seed text: `ME Live 2026 seed`
  (`0x68fad6d9b090f5fe4a9f7c1cb0e2f25b9af6b7f11fc31e4b5c095541326790c7`)
- Draw blockhash: `0x769547c1a46e1a79f11c52d52dcc30fee03d554426dee1855fcdc1e6e81af59b`
- On-chain `drawRandomness`:
  `0x7fb8321737a4d16e2d2157d21b77e04b3b8a761046cb5f5942eb5478170bc768`
- Weights: all 10000 (first event)
- Weighted group order: A → D → B → C
- Winners: MEID-ANA, MEID-BEN, MEID-CID (group A takes all 3 tickets).
- Waitlist: MEID-JAY, MEID-DAN, MEID-EVA, MEID-FAY, MEID-GUS, MEID-HAL, MEID-IDA
- Blind-box winners: none (`3 × 5% = 0`)

Reproduce it:

```bash
npx hardhat run verification/test-against-chain.js
```

That script deploys `TicketNFT` locally, registers the demo groups,
runs the real `drawWinners()`, writes the on-chain values to
`expected-demo.json`, runs `verify-draw.js` on the same inputs, and
exits 0 only if everything matches. Result on 2026-12-03 (weighted rule): **MATCH**
(randomness, winners, and waitlist all match).

Note: each fresh run mines a new local chain, so the draw blockhash —
and therefore the order and winners — change from run to run.
What is stable is the **MATCH**. The values above are one recorded
verified run (the same one the browser page's **Load demo** button
fills in), so a judge can replay exactly that draw in one click.

The browser page logic is tested the same way by
`verification/test-html-logic.mjs` (runs the page's inline script in
Node with a stub DOM and the real ethers library): `node verification/test-html-logic.mjs`.

## Limits

- **Default draw only.** Any enabled draw-affecting selector option =
  refusal, not a match. The other four selector options (ticket bundle,
  fragmentation, rental, season pass) do not change the draw itself.
- **Labels, not hashes.** The tool matches on-chain winners by
  registration order; it does not recompute ME ID hashes from real ME IDs
  (those are the organizer's data).
- **Edge case (fixed 2026-12-03):** if fewer people win than
  `blindBoxCount`, the contract's `isBlindBoxWinner` used to underflow on
  `winnerIds.length - blindBoxCount` when a winner claimed. It now uses
  `min(blindBoxCount, winners.length)`, matching this tool. This can only
  happen when `totalTickets >= 20` yet fewer than `blindBoxCount` people
  win — not reachable in the 100-ticket / 1,000-registrant demo — and is
  covered by a regression test in `test/TicketNFT.test.js`.
- **Local only.** No testnet deployment here: no verified ME Network
  testnet RPC / Chain ID is on record, and no private key is used or
  stored anywhere in this folder.

## On the ME testnet

`scripts/testnet-e2e.js` runs a real draw on ME Hub testnet (chainId 400)
and runs this tool against it. The inputs and outputs are recorded in
`registrants-testnet.json`, `expected-testnet.json`,
`tool-output-testnet.json` and `testnet-run.json` (verification: **MATCH**).
