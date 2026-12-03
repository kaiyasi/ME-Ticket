# ME Ticket — Plan Book for Claude

**For Claude (the coding agent taking over / continuing this project). Read this file first, then the code in `code/`. Do not invent values marked blank. Do not guess RPC / Chain ID.**

> **Status update, 2026-12-03.** `README.md` is now the source of truth for the architecture and the live testnet addresses. Changes:
> - Weighted draw through the shared `MeTicketRegistry`.
> - `MeRelay` (ERC-2771) and the `backend/` relayer, built on ME Pass signatures, the ME ID KYC API and MEC payments.
> - Door check-in by staff only, with an attendance bonus.
> - A 24-hour transfer cooldown.
> - Plain ERC-721 transfers are blocked.
>
> RPC and Chain ID were confirmed by the ME tech team: `https://beta-hub-8545.explorer-testnet.me`, chain 400. Where this plan describes the old shuffle draw or holder-initiated check-in, it is outdated.

- Project: ME Ticket — NFT ticketing on ME Network, fair lottery, ticket grows into a collectible
- Hackathon: MetaEarth BEACON (Taiwan edition), track: **Consumer Products and Payments**, UX first
- Submission deadline: **2026-12-06 23:59 Taipei time**. Demo Day: 2026-12-24
- Demo scenario: **ME Live 2026, 100 tickets, 1,000 registrants**, 3.5-minute demo
- Status as of 2026-12-03 10:00 Taipei: **local work complete, testnet deployment is the only remaining blocker**
- Champion line: **ticket grows / ticket accumulates / ticket cannot be copied**
- Language: plan / code comments / UI in English; user speaks Traditional Chinese (zh-TW). Place names in data stay as-is.

## 1. What ME Ticket is

A fan registers with ME ID, enters a single fair lottery, claims the ticket in MEC if they win, enters with ME Pass + a dynamic QR (refreshes every 15 s), and the ticket flips to a gold collectible edition at check-in. Non-winners automatically become waitlist in random order, no re-registration. Everything a judge needs to trust the draw is recomputable: seed published in advance, result verifiable by anyone.

ME services used:
- **ME ID** — identity, advanced verification reused, ticket bound to ME ID, one person one ticket. No separate verification system, no face matching.
- **ME Pass** — fan entry point: login, claim reminders (12h / 23h push in the 24h claim window), dynamic QR entry.
- **ME Network (Beta Testnet, EVM-compatible)** — TicketNFT.sol runs here.
- **MEC** — payment / settlement: claim pays in MEC, transfer royalty 5% in MEC to organiser, return / cancellation refunds in MEC at face value.
- **ME Hub** — settlement layer. Test address below is funded on ME Hub testnet.
- **Developer Center / faucet** — test tokens (2 MEC per claim, one per address per day).

## 2. Locked fairness rules (defaults — do not change)

- Single draw, not staged release; single pool. A second `drawWinners()` reverts.
- No guarantee. Each miss only tweaks probability **+1–3%** (implemented +200 bps = +2%); winning resets to base.
- No commitment draw. Registration is direct.
- Priority is only a probability tweak in the same pool, with a cap (15000 bps), winning resets it — not a separate pool.
- No-show (has ticket, does not come, does not return/release): probability **reduced, no floor** (−500 bps in `settleNoShows`).
- Group registration 2–4 people, same pool, drawn together, never split.
- Claim pays in MEC, lazy mint, **24-hour claim window**; expired claim goes to the next waitlist person with a fresh 24h window.
- Transfer: bound to ME ID, one person one ticket, face value, limited to once, or return to official pool at face value for waitlist matching. Buyer-initiated: buyer pays face value, contract splits 5% royalty to organiser / 95% to seller.
- Entry: ME Pass + ticket; ticket's ME ID must match logged-in ME ID.
- Check-in transforms the dynamic NFT into a collectible edition (gold).
- Blind-box tickets: cheaper than general (0.5 MEC vs 1 MEC), fixed allocation **~5%** of total (5 of 100), written into the contract in advance, seats revealed only after all general tickets are sold out.
- Lottery seed published in advance, result recomputable by anyone; randomness is `keccak256(publishedSeed, blockhash)`, exposed via `computeRandomness()`. VRF is an advanced option only, not used.
- Registration window 48h.
- **Banned — must not appear anywhere in plan, code, UI, or docs:** AI recall video, setlist. (Verified zero occurrences.)

## 3. Organiser selector model (8 options — NOT hardcoded platform rules)

All 8 are organiser choices made before the event. When not chosen, the default is the locked rule above. All default `false` in the contract except where noted.

1. Multi-round draw
2. 80/20 split
3. Guarantee
4. Commitment draw
5. **Ticket + transport / lodging / food / travel bundle — ON for the ME Live 2026 demo** (see §4)
6. Fragmentation
7. Rental
8. Cross-event season pass

Verification tool refuses when a draw-affecting selector flag is on (multi-round, 80/20, guarantee, commitment).

## 4. Ticket bundles (ON for the demo, 2026-12-03 user decision)

Five choices at registration, one bundle per group, fixed MEC add-on on top of ticket face value. The bundle **never affects the draw** — same pool, same winners, same weights.

| Bundle | Add-on | Total claim (general, 1 MEC) | Total claim (blind-box, 0.5 MEC) |
|---|---|---|---|
| Ticket only | 0 | 1 MEC | 0.5 MEC |
| Ticket + transport | +0.3 | 1.3 MEC | 0.8 MEC |
| Ticket + lodging | +0.8 | 1.8 MEC | 1.3 MEC |
| Ticket + transport + lodging | +1.1 | 2.1 MEC | 1.6 MEC |
| Ticket + transport + lodging + food/travel | +1.6 | 2.6 MEC | 2.1 MEC |

Contract: `bundleAddon(id)` / `bundleOf(meId)` / `priceFor(meId)` / `tokenBundle(tokenId)`; `registerWithBundle`, `registerGroupWithBundle`. Claim pays `priceFor` in MEC. `tokenPricePaid` is the total paid, so return / cancellation refund the full bundle amount. Token URI carries `…/bundle-N` (hidden while a blind-box seat is unrevealed, kept on the collectible after check-in). Bundles revert with "bundles not enabled" when the selector is off.

## 5. UX-first principle

ME ID login + a few taps to register, no wallet/gas knowledge shown; one-click MEC claim; ME Pass + dynamic QR every 15s for entry; waitlist, reminders, and MEC refunds visible in-app. Bar: a first-time fan completes registration / claim / entry without a tutorial.

Frontend flow (5 steps, do not re-merge them into one long page):
01 Login → 02 Register → 03 Draw → 04 Claim → 05 Entry. Completed steps collapse to a one-line summary; future steps are locked with "complete the previous step first". Tabs: Event & Registration (steps 1–3), My Tickets (steps 4–5), Collection Wall (collection only), Judges: Verify Draw (verification tool, separate — plain-language intro: for judges to recompute the draw, fans do not need it).

**Frontend design note (user instruction, 2026-12-03): the previous agent's frontend visual design was judged too plain / not good. Do NOT redesign the frontend aesthetics on your own initiative. Keep the existing design as-is; fix functionality, bugs, and testnet wiring only. Any visual redesign needs the user's explicit direction and a reference they provide.**

Design system currently in place (for reference only, do not change without being asked): blog-editorial style — warm paper light `#F6F1E8`, ticket red `#DB493D` main accent; dark mode main accent is bright blue `#58B9D9` (NOT red-black), background near-black with blue hint `#0C1216`, cards `#181C1F`, text off-white `#F2F1ED`. Light = Mafuyu, dark = Ritsuka (GIVEN). Single centred editorial column, thin 1px rules, tracklist rows, ADMIT ONE ticket.

## 6. Code — what is in `code/`

```
code/
  contracts/TicketNFT.sol        # ERC721, Solidity 0.8.28, OpenZeppelin 5.6.1
  test/TicketNFT.test.js         # 12 locked-rule tests
  test/E2E.test.js               # 1 E2E test, ME Live 2026 at 1,000 registrants
  test/Selector.test.js          # 7 organiser-selector tests
  test/Bundle.test.js            # 8 bundle tests
  scripts/deploy.js              # local deploy, ME Live 2026 100-ticket params, bundle ON
  scripts/check-frontend-integration.js
  hardhat.config.js              # local only; testnet block COMMENTED OUT with placeholders
  frontend/                      # React + Vite, 3 pages + verification page
    index.html  src/main.js  src/config.js  src/verify.js  src/abi.js
    public/verification/index.html
  verification/                  # standalone draw-verification tool (seed + blockhash)
  README.md  TEST_REPORT.md     # full details, read both
  preview.html                   # single-file built frontend preview (local demo mode)
```

Key contract functions: `register`, `registerGroup`, `registerWithBundle`, `registerGroupWithBundle`, `drawWinners`, `weightOf`, `computeRandomness`, `claimTicket`, `transferTicket` (buyer-initiated), `returnTicket`, `expireClaim`, `checkIn`, `settleNoShows`, `cancelEvent`, `getWaitlist`, `waitlistPositionOf`, `revealBlindBox`, plus selector config.

Key facts / traps (all verified, do not re-break them):
- Waitlist is **derived** from shuffled group order minus winners, not written in storage — writing ~900 entries made the draw run out of gas at 1,000 registrants. Draw gas now ~14.0M.
- Blind-box status is fixed at draw time in a `blindBoxOf` mapping; a promoted winner inherits the vacated seat's status.
- One person holds at most one ticket, enforced by an O(1) `holdsTicket` map consulted by claim, transfer, promotion, and waitlist. Returned/expired winners are marked `dropped` and never re-enter the waitlist.
- Group claiming is by group leader (pre-existing design).
- 80/20 split can leave a ticket unfilled when 1 ticket remains and the next group has 2+ members (groups never split).
- **Bytecode 23,808 bytes, limit 24,576 — close to the limit after the bundle code. Do not add much more to the contract.** If new logic is needed, put it off-contract or remove something first.
- Frontend demo flow is simulated unless the local Hardhat node runs (`npx hardhat node` + deploy at the configured local address).

## 7. Verified results (local only, 2026-12-03)

- `npx hardhat test` — **28 passing, 0 failing** (12 locked-rule + 1 E2E + 7 selector + 8 bundle)
- E2E ME Live 2026: 200 groups of 4 + 100 groups of 2 = 1,000 registrants → single draw → **100 winners, 900 waitlist**; 97 claims in MEC within 24h; transfer once with 5% royalty; return promotes waitlist #1; 25h-expired claim promotes next; 101 mints (general 96, blind-box 5); check-in flips URI to gold; no-show settles to 9,500 bps; cancellation refunds all 100 live tickets, contract balance ends at **0**
- Verification tool vs real contract: **MATCH** (randomness, winners, waitlist), at demo and 1,000-registrant scale, including a live on-chain draw
- Frontend: `npm run build` passes, `vite preview` root and `/verification/index.html` both 200, local deploy works (`0x5FbDB2315678afecb367f032d93F642f64180aa3` on local Hardhat)
- Toolchain: Node v24.22.1, Hardhat 3.24.0, Solidity 0.8.28 (Cancun), OpenZeppelin 5.6.1, ethers v6

Run locally:
```bash
npm install
npx hardhat compile
npx hardhat test
npx hardhat run scripts/deploy.js   # local Hardhat network only
cd frontend && npm install && npm run build
```

## 8. What remains (in order)

1. **Testnet deployment — only remaining technical blocker.** Email requesting EVM RPC URL, numeric EVM Chain ID, testnet explorer URL, and Hub vs RollApp was sent to `devsupport@mec.me` on **2026-12-03 00:06 Taipei** from the user's Gmail. **As of a Gmail check on 2026-12-03 09:51 Taipei, no reply had arrived** (only the sent email and two faucet verification-code emails from 2026-12-02 21:14/21:19). Check Gmail again for a reply before doing anything else. **Do NOT guess RPC / Chain ID.** Public docs / GitHub issues contain conflicting Cosmos-style IDs (`mechain_900-1`, `mechain_100-1`, etc.) — those are NOT EVM numeric Chain IDs, do not use them.
   - Test address (public only): `me1dvlwggzc8kgm5ltttq68pxjdu23sju6upj2g57`, faucet-funded **2 MEC on ME Hub testnet**, confirmed 2026-12-02 21:17 Taipei. Private key is held by the deployer, never committed or pasted in chat; deploy via env var only. 2 MEC may need a faucet top-up for a full 100-ticket demo flow (one claim per address per day).
   - On reply: fill the commented testnet block in `hardhat.config.js`, deploy, verify the contract on the testnet explorer, re-run draw / claim / return / check-in on testnet, record the contract address.
2. **Demo video (3.5 min, ME Live 2026):** judges scan QR to register, draw runs live in 30 seconds, seed published and recomputable; ticket flips to gold collectible at check-in. Record only after testnet deployment works. Backup if testnet fails: pre-recorded video; offline QR if venue network fails.
3. **Submission materials (placeholders still blank — do not invent):** repository link, live demo / test deployment link, demo video link, team name, team members (3–5, names and roles), team captain name/contact, TicketNFT contract address on ME Network. The English submission brief is in the project files (`me-ticket-submission-brief.docx`) — read it before writing submission text; it has a "User Experience First" section and the same placeholders.
4. **BEACON submission portal:** as of last official-page checks 2026-12-02 it had not appeared. Check https://www.mec.me/en-US/hackathon/beacon again. Do NOT present HARBOR's checklist / weights as BEACON's (HARBOR is the separate global edition: submission 2026-12-21, 2–5 people, 100,000 USDT pool — not this team).

## 9. Rules for continuing this project

- Do not guess RPC, Chain ID, explorer URLs, contract addresses, team names, or member names. Blank means blank.
- Do not add timeline dates or "landing" wording to the plan book; the plan book is a standard project plan document, no timeline attached.
- Do not mention teammates in the plan book (user instruction 2026-12-02: pure Space / plan version only).
- Do not reintroduce the banned items (§2). Do not reintroduce a hard Qmax / two-option design — this is ME Ticket, not the Taichung project (a separate C++ course project, completely separate, do not mix it in).
- Verify every change with `npx hardhat test` and a frontend build before reporting it done. Report actual test counts and what you checked, not estimates.
