# ME Ticket — Frontend Scaffold (local only)

MetaEarth BEACON hackathon, track: Consumer Products and Payments.
UX-first: ME ID login + a few taps to register, no wallet/gas knowledge
shown; one-click MEC claim; ME Pass + dynamic QR (15s) for entry; waitlist,
reminders and refund status visible at a glance.

**Setup and run steps are in the root README (Quick start). Parts of this file describe the early local-only prototype.**

## Stack

Next.js 16 (App Router, static export) + React 19 + TypeScript, Tailwind CSS 4,
`motion` for animation, React `<ViewTransition>` for page and key-visual morphs.
Routes: `/`, `/events/<slug>/`, `/profile/`, `/organizer/`. The old
`event.html?e=<slug>`, `profile.html` and `organizer.html` URLs redirect.
Chain and relayer helpers stay plain JS in `src/*.js` (the backend tests import them).

## Pages (single app, three views)

1. **活動與登記** — ME Live 2026, 100 tickets, 1,000 registrants (demo).
   ME ID login (simulated locally), solo or group registration 2–4 (same
   pool, drawn together), 48h registration window, live draw in 30 seconds
   with the published seed and a recompute button, waitlist position /
   people ahead / estimated wait. A "驗證抽籤" card on the same page lets
   anyone recompute the draw from the published seed + draw blockhash and
   compare it with the on-chain winners (MATCH / MISMATCH); after a live
   on-chain draw it auto-fills the seed, blockhash, and on-chain winners.
   The standalone tool is served with the build at
   `/verification/index.html`.
2. **我的票券** — one-click MEC claim within the 24h window, with 12h and
   23h reminders shown; transfer once at face value or return to the
   official pool; ME Pass + dynamic QR refreshing every 15 seconds
   (simulated timer + simulated QR pattern in local demo, labelled as
   simulated, not a real entry credential); cancellation automatic
   MEC face-value refund status.
3. **收藏牆** — dynamic NFT that flips to the gold collectible edition at
   check-in, ticket grows as generative art (colour derived from the
   ticket), fan-identity accumulation badges, blind-box ~5% shown
   (5 of 100, cheaper, seats hidden until general tickets sell out).

## What is simulated (local demo)

- ME ID login: creates a demo identity (`fan-###`) and a bytes32 hash.
  Production uses the real ME ID login.
- ME Pass QR: a rotating simulated pattern + code, refreshed every
  15 seconds. It is not a real entry credential.
- MEC payment / claim state: when the local Hardhat node is running and
  the contract is deployed at the configured local address, claim/draw/
  register really call the contract. Otherwise the same flow runs on
  simulated local state so the UX can be walked through end to end.

## Run locally

```bash
# Terminal 1 — local chain + contract (from ../)
npx hardhat node
npx hardhat run scripts/deploy.js --network localhost
# Note the deployed address and update localContractAddress in src/config.js
# if it differs from the default 0x5FbDB2315678afecb367f032d93F642f64180aa3.

# Terminal 2 — frontend (from frontend/)
npm install
npm run dev        # Next.js dev server, http://127.0.0.1:5173 (/api proxied to the relayer on :8787)
npm run build      # static export into out/
npm start          # serve out/ on http://127.0.0.1:5173
npm run typecheck
```

The ABI in `src/abi.js` is copied from
`../artifacts/contracts/TicketNFT.sol/TicketNFT.json`. Re-copy it after
recompiling the contract.

## Testnet — intentionally blank

- Testnet RPC URL and Chain ID: no verified values on record. Take only
  from the official Developer Center / docs.mec.me. Never guess.
  See `src/config.js` — `testnet.rpcUrl`, `testnet.chainId` and
  `testnet.contractAddress` are left blank until deployment.
- Test address (public only, faucet-funded with 2 MEC on ME Hub testnet):
  `me1dvlwggzc8kgm5ltttq68pxjdu23sju6upj2g57`. Not a key, never used as one.
- Deployer signing must be done by the deployer via env var / their own
  machine. No private key, mnemonic, or guessed RPC / Chain ID anywhere
  in this project.
