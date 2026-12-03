# ME Ticket — Test Report

## Latest round: 2026-12-03, platform architecture and ME testnet

| Check | Result |
|---|---|
| `npx hardhat test` | **42 passing, 0 failing** |
| `cd backend && npm test` | **5 passing, 0 failing** |
| Frontend integration (`scripts/check-frontend-integration.js`) | **MATCH** |
| `frontend` `npm run build` | passes |
| Testnet full flow (`scripts/testnet-e2e.js --network meTestnet`) | all steps pass, verification **MATCH**, contract ends at 0 MEC (`verification/testnet-run.json`) |
| Live relayer with a real ME ID (`backend/scripts-live-check.mjs`) | KYC `KYC_LEVEL_TWO`; relayed `register` tx `0xe746d385…6f23` |

What changed this round:

- **Weighted draw.** Weights live in the shared `MeTicketRegistry` and carry over between events. A group's key is `r × 10000 / avgWeight`; the draw order is stored on chain. The verification tool takes the pre-draw weights.
- **ERC-2771 relay (`MeRelay`) and backend relayer.** Fans act with ME Pass only. The relayer checks:
  - the ADR-036 signature;
  - the ME ID's KYC level;
  - the MEC payment.
- **Security fix.** Plain ERC-721 `transferFrom` used to bypass the face-value, once-only and royalty rules. It is now blocked.
- **Door check-in.** Only the organizer or staff the organizer appointed can check a ticket in (previously the holder checked themselves in). Attendance adds +1% weight, capped.
- **Transfer cooldown.** A transferred ticket cannot be returned for 24 hours.
- **Size and gas.**
  - Compiler: `viaIR`, optimizer runs 50.
  - TicketNFT: about 24.4 KB, under the 24,576-byte limit.
  - Draw at 1,000 registrants: about 21.2M gas. ME's per-transaction cap is 300M.
- **Testnet deploy issue.** On one run the node's gas estimate for `drawWinners` came back short and the draw ran out of gas. The script now adds 50% to the estimate.

New tests:

- `test/Weighted.test.js` (4)
- `test/Relay.test.js` (5)
- `test/CheckIn.test.js` (3)
- `test/Backend.test.js` (2)
- `backend/test/identity.test.js` (3)

---

## Earlier round (local only, before testnet)

Date: 2026-12-03 (Taipei). Scope: local only — Hardhat + Vite.
No testnet deployment, no private key, no guessed RPC / Chain ID.

## Result summary

| Check | Result |
|---|---|
| `npx hardhat test` | **28 passing, 0 failing** (2 consecutive runs after the bundle change; see below) |
| Verification tool vs real contract (`verification/test-against-chain.js`) | **MATCH** (randomness, winners, waitlist) |
| Verification page logic (`verification/test-html-logic.mjs`) | **PASS** (demo MATCH + selector refusal) |
| Frontend verification module vs CLI tool (`/tmp/check-frontend-verify.mjs`) | **PASS** (demo MATCH, 1000-scale agreement) |
| Frontend verification vs live on-chain draw (`scripts/check-frontend-integration.js`) | **MATCH** |
| Frontend build (`npm run build` in `frontend/`) | **PASS** (Vite, 1.78s; CSS 23.33 kB, JS 315.15 kB) |
| Frontend preview (`vite preview`, `http://localhost:5173/`) | **200** root page; **200** `/verification/index.html`; bundle selector present in served page |
| Local deploy (`npx hardhat run scripts/deploy.js`) | **PASS**, `0x5FbDB2315678afecb367f032d93F642f64180aa3`, blind-box 5, bundles enabled |
| Deployed bytecode | 23,808 bytes (limit 24,576 — close to the limit after the bundle code; do not add much more to the contract) |
| Single-file preview (`preview.html`) | **358,122 bytes**, CSS+JS inlined, `localStorage` stripped (preview only), bundle UI present |

## Ticket bundles — enabled for the ME Live 2026 demo (2026-12-03)

The organizer selector `ticketBundle` is now **ON** in the demo deploy
(`scripts/deploy.js`, `frontend/src/config.js` `bundleEnabled: true`).
Five choices, fixed MEC add-ons on top of the ticket face value:

| Bundle | Add-on | Total claim (general ticket) | Total claim (blind-box) |
|---|---|---|---|
| 只有票 | 0 MEC | 1 MEC | 0.5 MEC |
| 票 + 交通 | +0.3 MEC | 1.3 MEC | 0.8 MEC |
| 票 + 住宿 | +0.8 MEC | 1.8 MEC | 1.3 MEC |
| 票 + 交通 + 住宿 | +1.1 MEC | 2.1 MEC | 1.6 MEC |
| 票 + 交通 + 住宿 + 餐飲 / 旅遊 | +1.6 MEC | 2.6 MEC | 2.1 MEC |

Contract (`contracts/TicketNFT.sol`): `bundleAddon(id)` / `bundleOf(meId)` /
`priceFor(meId)` / `tokenBundle(tokenId)`; `registerWithBundle` and
`registerGroupWithBundle` (one bundle per group); claim pays
`priceFor` in MEC; `tokenPricePaid` is the total, so return /
cancellation refund the full bundle amount; token URI carries
`…/bundle-N` (hidden while a blind-box seat is unrevealed, kept on the
collectible after check-in). **The bundle never affects the draw** — same
pool, same winners, same weights; the draw test recomputes winners with
the verification tool, which takes no bundle input. Bundles revert with
"bundles not enabled" when the selector is off, and "unknown bundle"
for id > 4. Frontend: bundle radio selector in Step 02 (登記), total
carried into Step 04領票 button / claim result, bundle shown on the
collection-wall ticket. Tests: 8 new tests in `test/Bundle.test.js`
(prices, off/on, claim price + ticket record, group bundle, draw
unaffected, full return refund 2.6 MEC, blind-box + bundle 0.8 MEC,
cancellation full refunds, contract balance 0).

Two test bugs found while writing the bundle tests (contract was correct):
- Comparing winners across two separate deploys fails because each draw
  uses a different block's blockhash as its seed — rewritten to compare
  against the verification tool's recomputation from the same randomness.
- A blind-box winner's token URI is the hidden URI before reveal, so it
  cannot carry `/bundle-1` yet — the test now asserts the hidden URI
  does not leak the bundle, and check-in flips to a collectible URI that
  does carry it.

## What the 20 Hardhat tests cover

- Locked rules (12 tests, `test/TicketNFT.test.js`): seed recomputation,
  duplicate ME ID rejected, group not split, single draw only, return →
  waitlist #1, wrong ME ID rejected at check-in + URI flips to collectible,
  expired claim → next waitlist person, cancellation refunds all at face
  value, blind-box ~5% / cheaper / hidden, selector defaults are the locked
  rules, no-show −5% with no floor (and not deducted twice), blind-box edge
  (fewer winners than blind-box count does not underflow).
- E2E, ME Live 2026 demo (1 test, `test/E2E.test.js`): 1,000 registrants
  (200 groups of 4 + 100 groups of 2) → single draw → **100 winners,
  900 waitlist**, draw gas **13,976,115**; verification tool reproduces the
  on-chain winners/waitlist exactly at full scale; 97 claims in MEC within
  24h; transfer once at face value **paid by the buyer** with 5% royalty
  to the organizer (95% to the seller);
  transfer recipient leaves the waitlist; return at face value promotes
  waitlist #1 (never the transfer recipient); 25h-later expired claim
  promotes the next waitlist person; remaining winners claim in the fresh
  24h window; 101 mints total, generalClaimed 96, blindBoxClaimed 5;
  blind-box reveal after general sell-out; check-in flips URI to the
  collectible edition; no-show settles to 9,500 bps; cancellation refunds
  all 100 live tickets and the contract balance ends at 0.
- Organizer selector (7 tests, `test/Selector.test.js`): multi-round draw
  allows a 2nd draw; 80/20 split takes 4 of 5 tickets from the high-weight
  pool; guarantee auto-wins a group at the weight cap; commitment draw
  rejects plain `register` and accepts `registerWithCommitment`;
  fragmentation / rental / season pass each store their flag and leave
  the default draw/claim flow unbroken (ticketBundle now has real
  behaviour — see the bundle section above); all 8 flags on together
  still draws and claims; the verification tool refuses the four
  draw-affecting flags and accepts the other four.
- Ticket bundles (8 tests, `test/Bundle.test.js`): see the bundle section
  above — fixed prices, off/on gating, claim price = ticket + add-on,
  group bundle, draw unaffected, full return refund, blind-box + bundle,
  cancellation full refunds.

## Bugs found and fixed in this round (2026-12-03)

1. **Draw ran out of gas at 1,000 registrants (BLOCKER).** `drawWinners()`
   wrote ~900 waitlist entries plus a `waitlistPosition` per member into
   storage, exceeding the 30M block gas limit. Fixed by deriving the
   waitlist instead of materialising it: `getWaitlist()` /
   `waitlistPositionOf()` compute it from the shuffled group order minus
   the winner set, and `_promoteNext()` scans for the first non-winner.
   Draw gas is now **~14.0M** for 100 tickets / 1,000 registrants. The
   legacy `waitlistPosition` struct field is kept (always 0) for ABI
   stability; use `waitlistPositionOf()`.
2. **Blind-box underflow (found in review, fixed before it could bite).**
   `isBlindBoxWinner` computed `winnerIds.length - blindBoxCount`, which
   underflows when fewer people win than the blind-box count (e.g. 100
   tickets, 3 registrants) and made every claim revert. Fixed with a
   `min()` guard; regression test added.
3. **Blind-box status moved when someone returned/expired (found by E2E).**
   Blind-box was positional in `winnerIds`, so `_removeWinner`'s swap
   could move a winner in/out of the blind-box set. Fixed: blind-box is
   now fixed at draw time in a `blindBoxOf` mapping, and a promoted
   winner inherits the vacated seat's status.
4. **Promotion could give a second ticket (found by E2E).** A waitlisted
   person who received a transferred ticket could still be promoted and
   claim again. Fixed with an O(1) `holdsTicket` map: the derived
   waitlist, promotion, and claim all consult it, so one person holds at
   most one ticket. (`_promoteNext` also now resets the promoted
   winner's weight to base, like a normal win.)
5. **Returned/expired winners re-appeared on the waitlist (found while
   fixing 1).** The derived waitlist is "non-winners in shuffled order",
   which re-included dropped winners. Fixed with a `dropped` flag +
   `droppedCount`.
6. **Transfer economics were backwards (found by a flaky E2E test).**
   `transferTicket` had the SELLER call and front `msg.value`, so the
   buyer got the ticket free on-chain and the seller paid the royalty.
   The E2E test failed intermittently (~2 in 15 runs) on the organizer
   balance assertion: whenever the shuffled draw made the organizer the
   group leader of the transferred ticket, the organizer-as-seller paid
   gas on top of fronting the price, so the balance went down by exactly
   the gas cost. Fixed by making the transfer buyer-initiated: the buyer
   calls and pays the face value; the contract splits it (5% royalty to
   the organizer, 95% to the seller). After the fix the suite passed
   6 consecutive runs with no failures. Anyone may buy at face value;
   a ticket can only change hands this way once, and the seller cannot
   refuse a face-value sale — that is the anti-scalping property.

## Known quirks (not fixed — documented, no test depends on them)

- **Group claiming is by group leader.** `registerGroup` stores the
  registering wallet for every member, so the leader claims/checks in
  for the group. Individual wallets apply to solo registrations only.
  (Pre-existing contract design; the E2E test uses rotating leaders.)
- **80/20 split can leave a ticket unfilled.** If only 1 ticket remains
  and the next group has 2+ members, the group is skipped (never split),
  so the draw can end below the ticket count. Covered by a test note in
  `test/Selector.test.js` (the all-8-on test uses singles).
- **Frontend demo flow is simulated unless the local node runs.** ME ID
  login, ME Pass QR, and the claim state are simulated; with
  `npx hardhat node` + deploy at the configured local address, register /
  draw / claim really hit the local contract.
- **`verification/expected-demo.json` is regenerated on every run** of
  `test-against-chain.js` (new blockhash/winners each run). The fixed
  recorded demo in `verification/index.html` ("Load demo") and in
  `frontend/src/verify.js` (`DEMO_VERIFICATION`) is a separate, stable
  recorded run — that is what the HTML-logic and frontend-verify checks
  assert against.

## Verification tool integrated into the frontend

- New `frontend/src/verify.js`: same logic as
  `verification/verify-draw.js`, using the frontend's bundled ethers.
  `verifyDraw()` takes seed / blockhash / tickets / registrants /
  on-chain winners and returns winners, waitlist, blind-box winners and
  a MATCH / MISMATCH comparison; it refuses when a draw-affecting
  selector flag is on.
- New "驗證抽籤（任何人都能重算）" card on the event page
  (`frontend/index.html` + handlers in `frontend/src/main.js`): seed,
  blockhash, tickets, registrants, on-chain winners, "載入已驗證的示範"
  and "執行驗證" buttons. After a live on-chain draw, the card auto-fills
  the seed, the draw block's blockhash, the ticket count, and the on-chain
  winners; the judge pastes the registrant list (or uses Load demo).
- The standalone tool is also served with the built site:
  `frontend/public/verification/index.html` (copied from
  `verification/index.html`), linked from the card, reachable at
  `/verification/index.html` (preview check: 200).
- `frontend/src/abi.js` was regenerated from the recompiled contract
  (105 entries; `waitlistPositionOf` present, `waitlistIds` removed,
  `droppedCount` added).

## Still blocking testnet deployment

- **ME Network testnet RPC URL and numeric EVM Chain ID: still no verified
  values.** Email requesting them was sent to devsupport@mec.me on
  2026-12-03 (from the user's connected Gmail). Do not guess values from
  public docs or GitHub issues (conflicting `mechain_*` Cosmos-style IDs
  found there are not EVM Chain IDs).
- Deployer signing: the faucet-funded test address
  `me1dvlwggzc8kgm5ltttq68pxjdu23sju6upj2g57` (2 MEC on ME Hub testnet,
  confirmed 2026-12-02 21:17 Taipei) is recorded only as a public-address
  placeholder. Its private key must be supplied by the deployer via env
  var at deploy time, never committed or pasted in chat.
- Faucet top-up: 2 MEC covers a small test deploy; a full 100-ticket demo
  flow may need more (one claim per address per day).
- After testnet deploy: verify the contract on the testnet explorer,
  re-run the draw/claim/return/check-in flow against the deployed
  address, and record the contract address for the submission brief.

## Files changed / added in this round

- `contracts/TicketNFT.sol` — derived waitlist, `blindBoxOf` mapping,
  `holdsTicket` map, `dropped` flag, blind-box underflow guard,
  promotion weight reset, buyer-initiated transfer.
- `test/TicketNFT.test.js` — blind-box underflow regression test
  (12 tests total).
- `test/E2E.test.js` — new, ME Live 2026 full flow at 1,000 registrants.
- `test/Selector.test.js` — new, all 8 organizer selector options.
- `frontend/src/verify.js` — new, embedded verification module.
- `frontend/src/main.js`, `frontend/index.html` — verification card +
  live-draw auto-fill.
- `frontend/public/verification/index.html` — new copy of the standalone tool.
- `frontend/src/abi.js` — regenerated from the recompiled contract.
- `scripts/pilot-e2e.js` — gas/timing pilot for the 1,000-registrant draw.
- `scripts/check-frontend-integration.js` — frontend verify vs live chain.
- `verification/README.md`, `verification/verify-draw.js` — underflow
  note updated to "fixed".
