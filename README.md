# ME Ticket

Fair NFT concert ticketing on ME Network. Built for the MetaEarth BEACON
hackathon (track: Consumer Products and Payments). It works for any size
of concert, from club and campus shows to arena tours.

A fan proves who they are with **ME Pass + ME ID**. They enter **one
weighted, publicly recomputable lottery**, pay in **MEC**, and get an
ERC-721 ticket. The ticket can only change hands at face value, and it
becomes a collectible at the door. Fans never need an EVM wallet and
never pay gas.

**Live demo:** <https://ticket.serelix.xyz> (on-chain evidence:
`verification/EVIDENCE.md`).

**Live on ME Hub testnet** (chainId 400, RPC
`https://beta-hub-8545.explorer-testnet.me`, explorer
<https://www.explorer-testnet.me>):

| Contract | Address |
|---|---|
| `MeTicketRegistry`: scoped weights and door staff | `0x3D658BA01c168e896832b7b0785D14a43FCf1250` |
| `MeRelay`: ERC-2771 trusted forwarder | `0xeCE74E9b73d6AC9D0Eb6f4128Da8099718106135` |
| `TicketNFT`: ME Live 2026 demo event (20 tickets, first-come seats, bundles on) | `0xF9C2eC90f7479B4f2A31B4760348F0923C198f53` |

Reward scope: every event carries a `scopeId`. The default is the organizer's
whole programme (`keccak("me-ticket:organizer:", organizer)`); the organizer
can switch an event to a named series, to itself, or to the global pool. A
check-in adds +1% and one attendance count only inside the current scope, so
rewards stay with the organizer/series that granted them. The organizer
console has the switch; the event page shows the scope and the cumulative
badges.

The 2026-12-04 deployment (Registry `0xDBaA…`, MeRelay `0x7cdb…`, events
`0x9b12…`/`0x7dF0…`/`0x5A4a…`) predates scopes and is archived; do not use it.

## Quick start

**Requirements:** Node.js 22.5 or newer (the relayer uses the built-in
`node:sqlite`), npm, git. No EVM wallet is needed to try the live demo.

```bash
git clone https://github.com/kaiyasi/ME-Ticket.git && cd ME-Ticket
npm install                                  # Hardhat + contract dependencies
(cd backend && npm install)                  # relayer
(cd frontend && npm install)                 # Next.js web app
```

**1. Run the tests (no keys needed)**

```bash
npx hardhat test                  # 52 contract tests
(cd backend && npm test)          # 39 backend tests
```

**2. Run the app against the ME testnet** (uses the deployed contracts above)

```bash
# Terminal 1: relayer on http://127.0.0.1:8787
cd backend
export ME_RELAYER_KEY=0x…            # testnet key holding a little MEC for gas
export ME_RELAY_ADDRESS=0xeCE74E9b73d6AC9D0Eb6f4128Da8099718106135
export ME_REGISTRY_ADDRESS=0x3D658BA01c168e896832b7b0785D14a43FCf1250
export ME_TREASURY_ADDRESS=me1…       # where fan MEC payments go
export ME_DEPOSIT_SEED=$(openssl rand -hex 32)
export ME_ENTRY_SECRET=$(openssl rand -hex 32)
npm start

# Terminal 2: web app, open http://localhost:5173 (Passkeys need "localhost"; /api is proxied to the relayer)
cd frontend && npm run dev
```

The relayer key must be approved on `MeRelay` to relay; with a key that
is not, everything read-only (events, draw verification, profile) still
works. All variable names are listed in `deploy/.env.example`.

**3. Production build:** `cd frontend && npm run build` writes a static
site to `frontend/out/`; serve it behind nginx with `/api` proxied to the
relayer. `deploy/` has the Docker Compose, nginx and backup files used by
the live demo.

## Architecture

```
 Fan (ME Pass only)                       Organizer / door staff (own keys)
   │ 1. signs the request (ADR-036)          │ draw, reveal, cancel, settle,
   │ 2. pays MEC by bank send in ME Pass      │ check-in at the door
   ▼                                          │
 backend/ relayer ───────────────┐            │
   • verifies the ME Pass signature           │
   • ME ID KYC API: DID active, level ≥ event minimum
   • confirms the MEC payment on chain (single use)
   • ME ID = keccak256("me-did:" + DID)  → one person, one ID
   │ relay(target, fanWallet, call)           │
   ▼                                          ▼
 MeRelay (ERC-2771) ──────────────▶ TicketNFT (one per event) ◀──▶ MeTicketRegistry
   only approved relayers             _msgSender() = fan            weights carry over
                                      organizer calls never         between events,
                                      relayed (_checkOwner)         door staff per event,
                                                                    shared draw rule
```

- **Why a relayer?** The ME tech team confirmed that the ME Pass browser
  extension has no `window.ethereum` / EIP-1193. So the fan signs in ME
  Pass, and the platform sends the EVM transaction. This also matches
  the plan's "no wallet to learn, gas paid by the organizer".
- **Whose is the ticket?** It is minted to the EVM address of the fan's
  own ME Pass key. On ME Network the `me1…` address is the bech32 form of
  that same address, so the fan owns the ticket and does not hold it
  through the platform.
- **What the relayer cannot do:**
  - It cannot act as the organizer: `_checkOwner` ignores relayed callers.
  - It cannot send to unknown contracts: it relays only to events listed in `MeTicketRegistry.isEvent`.
  - It cannot reuse a fan request: each signed request names its chain, contract and action, expires in 5 minutes, and works once.

## Contracts (`contracts/`)

### `TicketNFT.sol`: one per event

- **Registration:** individual or group (2–4 people, drawn together),
  48-hour window. One ME ID per registration; a duplicate is rejected.
  The contract stores only the ME ID hash. Commitment and bundle
  variants share one code path.
- **Weighted single draw:** `drawWinners()`. The randomness is
  `keccak256(publishedSeed, blockhash)` and can be recomputed with
  `computeRandomness`. Each group's key is `r × 10000 / avgWeight`, and
  the smallest key draws first. A higher weight moves a group forward but
  never guarantees a ticket. The order is stored (`getDrawOrder`), and
  the waitlist is derived from it.
- **Claim:** pay in MEC, lazy mint, 24-hour window. An expired claim
  promotes the next waitlisted person.
- **Transfer (anti-scalping):** the buyer calls `transferTicket` and pays
  face value. 5% goes to the organizer and 95% to the seller.
  - A ticket can be transferred **once**.
  - After a transfer it **cannot be returned for 24 hours** (cooldown).
  - **Plain ERC-721 `transferFrom` is blocked.** A ticket can only move by mint, burn or `transferTicket`.
- **Return:** `returnTicket` refunds face value. Waitlist #1 is promoted
  and inherits the seat's blind-box status.
- **Door check-in:** `checkIn(tokenId, meId)` can be called **only by the
  organizer or door staff** the organizer appointed. Staff compare the
  holder's ME Pass with the ticket's ME ID. The NFT flips to the
  collectible edition, and **attendance adds +1% weight** (capped at
  15000) for the next event.
- **No-show:** −5%, no floor (`settleNoShows`).
- **Blind box:** about 5% of seats, cheaper, revealed after general sale
  sells out (`revealBlindBox`).
- **Bundles:** the organizer can turn on ticket + transport, lodging or
  food packages. The add-on is paid in MEC and refunded in full on
  return or cancel. Bundles never affect the draw.
- **Cancellation:** `cancelEvent()` refunds every ticket in MEC
  automatically.
- **Organizer selector:** 8 options, all off by default (the locked
  rules). The demo turns bundles on.

### `MeTicketRegistry.sol`: deployed once, shared by all events

- **Weights:** stored in basis points; base is 10000.

  | Event | Change |
  |---|---|
  | Miss | +2% |
  | Attendance | +1% |
  | Win | reset to base |
  | No-show | −5%, no floor |

  Bonuses are capped at 15000. Only authorised event contracts can write
  weights. Anyone can read them, and every change is logged in
  `WeightChanged`.
- **Draw rule:** `weightedOrder` is a pure function. Every event uses
  the same rule, and the off-chain tool reproduces it.
- **Door staff:** `setStaff(event, staff, allowed)` is called by that
  event's organizer.
- **Forwarder:** `forwarder` points to the trusted `MeRelay`. Each event
  reads it once, when it is deployed.

### `MeRelay.sol`: trusted forwarder

`relay(target, user, data)` can be called only by approved relayer keys.
It appends the fan's address (ERC-2771), forwards any MEC sent with the
call, and logs each relay in `Relayed`.

## Backend relayer (`backend/`)

| File | Role |
|---|---|
| `src/adr036.js` | ADR-036 signature check. It handles ME Network keys (eth_secp256k1: keccak address and digest) and classic Cosmos keys. |
| `src/kyc.js` | ME ID lookup `GET /metaearth/kyc/DID?address=`. Uses `kycLevel`; `hasMeId` alone is not enough. |
| `src/identity.js` | Signed request → verified identity. Checks domain, expiry, single-use nonce, active DID, KYC level and address match. |
| `src/payments.js` | Legacy payment path: fan's MEC `MsgSend` to the treasury, checked on chain. Amount must be ≥ the price, and each payment is used once (1 MEC = 1e8 umec = 1e18 wei). |
| `src/deposits.js` | Per-fan deposit addresses derived from `ME_DEPOSIT_SEED` (keccak of seed + event + ME ID). The fan pays their own address; the relayer validates the balance, sweeps it to itself and fronts the same value to the contract. |
| `src/relay.js` | Turns each action into exactly one contract call. The fan's ME ID and wallet always come from the verified identity. |
| `src/server.js` | HTTP API: `POST /api/login`, `POST /api/logout`, `GET /api/session`, `GET/PUT /api/organizer/profile`, `POST /api/whoami`, `POST /api/deposit`, `POST /api/deposit/check`, `POST /api/relay`, `GET /health`. |

To run it:

```bash
cd backend && npm install
ME_RELAYER_KEY=… ME_RELAY_ADDRESS=… ME_REGISTRY_ADDRESS=… ME_TREASURY_ADDRESS=me1… \
ME_DEPOSIT_SEED=… npm start
```

`ME_DEPOSIT_SEED` is a secret master seed (rotation strands funds in already
derived addresses). The claim screen shows the fan a dedicated address; the
"check" button asks `/api/deposit/check` whether it has been funded, and a
claim without `paymentTx` uses and sweeps that deposit. The older
`paymentTx` route is still accepted.

Login verifies the ADR-036 signature once and sets an HttpOnly `me_session`
cookie (12 h, `ME_SESSION_TTL_SEC`). After that the browser calls the API with
the cookie, so the recovery phrase/private key is not needed for register,
claim, transfer or the deposit check. Set `ME_COOKIE_SECURE=1` and `ME_ALLOWED_ORIGIN=https://your.host` behind
HTTPS (the NAS deployment does). The key is never stored: it only lives in the tab
during the login request.

On 2026-12-03 a real testnet ME ID was checked end to end: the KYC API
returned `KYC_LEVEL_TWO`, and the relayed registration went through
(`backend/scripts-live-check.mjs`).

## Verification tool

Anyone can recompute a draw from the published seed, the draw blockhash
and the pre-draw weights:

- CLI: `verification/verify-draw.js --weights`.
- Page: `verification/index.html` has a weights box.
- Frontend: `frontend/src/verify.js`.

Weights that are not listed count as 10000. The tool reproduces the
on-chain draw exactly, locally and on the testnet; see
`verification/testnet-run.json`.

## Tests

```bash
npm install && npx hardhat test          # 52 contract tests
cd backend && npm install && npm test    # 39 backend tests
```

Coverage:

- Locked rules.
- E2E at 1,000 registrants: draw ≈ 21.2M gas, well inside ME Network's
  300M per-transaction cap.
- Organizer selector.
- Bundles.
- Weighted draw, and weights carried across events.
- Relay: fans who never sign an EVM transaction; organizer actions that
  cannot be relayed; the transfer lock.
- Door staff, the attendance bonus and the transfer cooldown.
- Relayer end to end: ME Pass signature → relayer → MeRelay → ticket.

The full on-chain flow also runs on the testnet:

```bash
ME_DEPLOYER_KEY=… npx hardhat run scripts/testnet-e2e.js --network meTestnet
```

It covers register → draw → verification MATCH → MEC claims → transfer
with royalty → return and waitlist promotion → blind-box reveal → door
check-in → no-show → cancellation refunds. The contract balance ends at
0.

## Build notes

- Solidity 0.8.28 with `evmVersion: "paris"`, because ME Network rejects
  `PUSH0`. OpenZeppelin is pinned to 5.0.2 for the same reason.
- `viaIR` is on with optimizer runs 50. TicketNFT is about 24.4 KB, just
  under the 24,576-byte limit.
- The ME testnet RPC returns 403 for requests without a `User-Agent`
  header; `backend/src/provider.js` sets one.
- Pad the gas limit on `drawWinners`. The node's estimate once came back
  short.
- Keys are never committed. Deploy and relayer keys are read from
  environment variables. The local test keys live in
  `~/.config/me-ticket/` with mode 0600.

## Known limits / next steps

- **ME Pass signing API:** the ME tech team confirmed that the ME Pass
  extension exposes no `window.ethereum` / EIP-1193, and its message
  signing method is not public. The live demo therefore signs in with a
  **Passkey** bound to the fan's ME ID (WebAuthn, `backend/src/passkeys.js`).
  At the door, staff scan the ME Pass "receive address" QR, which the app
  already shows. A recovery phrase / key login remains under "Advanced"
  for testnet accounts; the key stays in the tab and is never stored.
- **Group registration:** the leader registers the group, and each member
  must already have verified their ME ID with the platform. Members do
  not yet co-sign.
- **Relayer storage:** single-use records (nonces, payments) live in SQLite
  (`node:sqlite`, built in) with an atomic insert. Several relayer
  processes on one host can share the file. Running across several hosts
  needs a network database behind the same `PersistentSet` interface.

## Before production use

This repository runs on the ME testnet (chainId 400) and is provided as-is.
Before handling real money, review the transaction side carefully:

- **Payments and custody:** ticket payments, per-fan deposit addresses,
  refunds and organizer withdrawals move real assets once on mainnet. Use
  separate keys for the contract owner, the relayer and the deposit seed,
  keep them in a vault, and sweep deposits to cold storage.
- **Smart contracts:** the contracts have not had a third-party audit.
  Audit them before mainnet deployment.
- **Regulation:** accepting virtual assets, issuing refunds and running a
  weighted lottery may need licences or legal review where you operate
  (for example, virtual asset service provider registration and consumer
  protection rules for ticket sales).
- **Relayer gas:** the relayer pays gas for fans. Set
  `ME_RELAY_DAILY_CAP` and `ME_RELAYER_FLOOR`, and monitor `/health/deep`.

The project is provided as-is, without warranty. The authors are not liable
for losses from real transactions made with it.

See `deploy/README.md` and `docs/specs/commercial-launch-v1.md` for the full checklist.

## License

Licensed under the [Apache License 2.0](LICENSE). Copyright 2026 Kaiyasi.
You may use, modify and redistribute this project, including commercially,
as long as you keep the copyright notice, the license and the
[NOTICE](NOTICE) file (source attribution), and mark files you changed.
