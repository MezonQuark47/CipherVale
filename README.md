# Ciphervale

[![CI](https://github.com/mezonquark47/ciphervale/actions/workflows/ci.yml/badge.svg)](https://github.com/mezonquark47/ciphervale/actions/workflows/ci.yml)

**A hidden-role social deduction game where nobody — not the host, not a server, not even the
developers — knows who the killers are.**

Roles are dealt inside the contract from onchain FHE randomness, every night action and every
day ballot is encrypted, and the contract resolves the village in the dark. Only the outcome of
each phase is ever decrypted, and that decryption is verified onchain. When the game ends, the
whole night log is unsealed and verified, so anyone can replay exactly what happened.

Built on the Zama Protocol (FHEVM) · deployed on Sepolia.

> This project is not audited, endorsed or operated by Zama. Use at your own risk.

- Live demo: **[ciphervale.vercel.app](https://ciphervale.vercel.app)** (Sepolia; press **Play now** to play a full table with four bots)
- Video: _TBD_

## Highlights

- **Nobody knows the roles.** Dealt from `FHE.randEuint32` inside the contract; each player can decrypt only their own.
- **Every night action looks the same.** All living players send one encrypted target; villagers' decoys are discarded homomorphically, so transactions reveal nothing.
- **Secret ballots.** Votes are tallied encrypted; only "who was banished, and their role" is opened.
- **Verified verdicts.** Every opened value is checked onchain with `FHE.checkSignatures`.
- **Full replay after the game.** All night actions become publicly decryptable at the end and the log is verified onchain ("What happened in the dark").
- **Private notices** (Zama's encrypted error-code pattern): a Warden repeating a shield, or a player whose entry fee was refunded, is told privately instead of a revert that would leak their role.
- **ERC-7984 stakes.** Optional confidential VALE entry fee; the winners who paid in full split an encrypted pot.
- **Optional Jester** (host's choice): wins if the village banishes them by day.
- **Playable alone, in one click.** "Play now" opens a five-seat table and seats four bot players that run inside your own tab: throwaway wallets that only decrypt their own role, sealing their moves with your browser's Zama SDK. You sign twice: open, then begin. "Fill with bots" does the same for any free table.
- **Arrive with an empty wallet.** A small drip sends a new player enough Sepolia ETH for a few games (only when their balance is low, once a day).
- **Play from another tab.** The tab title blinks, and an optional system notification and chime fire, when it is your move or 20 seconds before the deadline. Bots and the table keep their pace in a background tab (worker timers).
- **Illustrated village**, original lantern-bearer avatars, story moments, ambient sound, nicknames and rematches.

## How to play

1. Connect a wallet on Sepolia and open a table (5–8 seats, optional VALE fee, optional Jester), or join one.
   Playing alone? Press **Play now**: four bots join you. Short on players at any free table? Press **Fill with bots**.
2. The host begins. Roles are dealt: **Shades** (1 or 2), one **Oracle**, one **Warden**, optionally a
   **Jester**, the rest **Villagers**. Click the wax seal to decrypt your own role. Shades also see their kin.
3. **Night** — every living player seals one target:
   Shade: mark a victim · Warden: shield a player (not the same seat two nights in a row) ·
   Oracle: inspect a player · Villager and Jester: a decoy. Your lantern lights up once you have acted.
4. **Dawn** — the verdict is unsealed: who fell (unless shielded) and their role.
5. **Day** — talk at the table (instant off-chain chat), then cast a **secret ballot**. Ties banish nobody.
   A banished Jester wins, and the game goes on.
6. The village wins when every Shade is gone; the Shades win when they match the living.
7. **Unmasking and replay** — every role and every night action is unsealed and verified. Winners split the pot.

## Why FHE (and why this game cannot exist on a transparent chain)

| Encrypted value | If it were public |
|---|---|
| Each player's role | The game is over before it starts; a visible Jester is never banished |
| Shade kin mask | Anyone could read the killer team |
| Night targets | Victim, shielded and inspected seats leak, and roles follow |
| Oracle insight | Shades would know whom to kill next |
| Day ballots | Bandwagoning and retaliation; Shades coordinate on visible votes |
| VALE stakes and balances | Players' bankrolls are exposed |

Commit–reveal cannot replace this: resolving a night needs everyone's role and target at once,
so someone would have to know them all. With FHE the contract computes the result on ciphertexts
and nobody ever holds the full picture. Details: [docs/CONFIDENTIALITY.md](docs/CONFIDENTIALITY.md) ·
fairness and verifiability: [docs/FAIRNESS.md](docs/FAIRNESS.md) · game design: [docs/GAME_DESIGN.md](docs/GAME_DESIGN.md).

## Architecture

```mermaid
flowchart LR
  P[Player browser<br/>React + wagmi + @zama-fhe/react-sdk] -- encrypted inputs / txs --> C[(Ciphervale.sol<br/>Sepolia)]
  B[Browser bots in the player's tab<br/>throwaway wallets] -- same as any player --> C
  F[Gas faucet<br/>bots/ serve /fund, /drip] -. tiny Sepolia ETH .-> B
  F -. test ETH for new players .-> P
  C -- FHE ops --> X[Zama coprocessor]
  P -- user / public decryption --> R[Zama relayer + KMS]
  R -- KMS-signed cleartexts --> P
  P -- resolveNight / resolveDay / finalizeGame / verifyNightLog<br/>FHE.checkSignatures --> C
  P <-- table talk, nicknames --> N[(Nostr relays)]
  T[(ValeToken.sol<br/>ERC-7984)] -- confidentialTransferAndCall --> C
```

```
contracts/   Hardhat + FHEVM. Ciphervale.sol (game), ValeToken.sol (ERC-7984 test token with faucet)
frontend/    React + Vite + wagmi + @zama-fhe/react-sdk. Static site.
bots/        Node bot players (CLI) and a small service: a gas faucet for browser bots (/fund) and new players (/drip).
docs/        Design, confidentiality and fairness notes.
```

- **Dealing** — `startGame` draws `FHE.randEuint32()` per seat, ranks the encrypted keys pairwise
  (`FHE.lt`) and maps rank → role with `FHE.select`. Each role is `FHE.allow`ed only to its owner;
  Shades also get an encrypted bitmask of their kin.
- **Night** — `submitNightAction(externalEuint8 target, proof)` from every living player. The
  contract adds to the Shade tally only if the sender is a Shade, marks the shield only if the
  sender is the Warden (and not a repeat of last night's), and computes "target is a Shade" only
  for the Oracle — all with `FHE.and/select`, so every call does identical work.
- **Verdict** — `closeNight` / `closeDay` reduce the encrypted tallies to an encrypted
  `(seat, role)` pair and `FHE.makePubliclyDecryptable` only those two handles. Anyone fetches the
  KMS-signed cleartexts from the relayer and calls `resolveNight` / `resolveDay`, which run
  `FHE.checkSignatures` before applying the result. Replay is blocked by the phase state machine.
- **Replay** — when a team wins, every role and every logged night action becomes publicly
  decryptable; `finalizeGame` and `verifyNightLog` verify them onchain.
- **Stakes** — paid tables are joined with `ValeToken.confidentialTransferAndCall`; the hook
  accepts only the exact fee (otherwise the token refunds) and adds it to an encrypted pot.

HCU per transaction (8 players with a Jester, measured in tests): `startGame` 13.5M,
`submitNightAction` 2.5M, `closeNight` 2.7M, `submitDayVote` 1.0M, `closeDay` 3.0M — all under the
20M per-tx limit.

Design trade-off: Zama's docs suggest a >95-block timelock before granting access to very
high-value secrets because of reorgs. A game round lasts minutes, so roles are granted at once;
a reorg would at worst replay a deal, never leak another player's role.

## Contract addresses (Sepolia)

| Contract | Address |
|---|---|
| Ciphervale | [`0x7184051B0E9adfC74A6E1BA6F8bF37bAA1895AF9`](https://sepolia.etherscan.io/address/0x7184051B0E9adfC74A6E1BA6F8bF37bAA1895AF9#code) |
| ValeToken (ERC-7984) | [`0x8477bbE0262789123a756EF95a9c786e9eAc5D02`](https://sepolia.etherscan.io/address/0x8477bbE0262789123a756EF95a9c786e9eAc5D02#code) |

Both contracts are source-verified on Etherscan and have been played end-to-end on Sepolia
(humans and bots), including every KMS-verified verdict, the role audit and the night-log audit.

## Local setup

Requirements: Node 22.

```bash
# contracts
cd contracts
npm install
npm test                      # 50 tests in the FHEVM mock environment
npm run lint                  # solhint + eslint + prettier

# secrets for deployment / bots live in ../.env (git-ignored):
#   MNEMONIC="..."  SEPOLIA_RPC_URL=...  ETHERSCAN_API_KEY=...
npx hardhat deploy --network sepolia
npx hardhat run scripts/export-abi.ts --network sepolia   # ABIs + addresses for frontend and bots

# web app
cd ../frontend
npm install
npm run dev                   # http://localhost:5173  (set VITE_BOT_SERVICE_URL to enable "Play now" and "Fill with bots")

# bots
cd ../bots
npm install
npm run fund -- --each 0.02   # top up bot wallets from the deployer
npm run bots -- join <tableId> --count 4
npm run bots -- host --count 6 --jester
npm run serve                 # gas for browser bots and new players (PORT, ALLOWED_ORIGINS, PLAYER_DRIP_ETH)
```

## Deployment

- **Web app (Vercel):** import the repo, root directory `frontend`, framework Vite. Set
  `VITE_BOT_SERVICE_URL` to the bot service URL. `vercel.json` adds the COOP/COEP headers the
  Zama SDK uses for multithreaded encryption. Reads go to `VITE_SEPOLIA_RPC_URL` (default publicnode)
  and fall back to `VITE_SEPOLIA_FALLBACK_RPC_URL` (default Tenderly's public gateway), since some
  publicnode nodes refuse logs older than a few days. Timers follow Sepolia's block clock, not the
  player's computer clock.
- **Bot faucet (Render, free plan):** `render.yaml` is a ready Blueprint (root `bots`,
  `npm run serve`). Set `MNEMONIC` (test-only funder wallet) and `ALLOWED_ORIGINS` (the web app URL).
  Optional budgets: `PLAYER_DRIP_ETH` (0.005), `PLAYER_DRIPS_PER_HOUR` (20), `PLAYER_DRIPS_PER_DAY` (30),
  `PLAYER_DRIP_RESERVE_ETH` (0.05: player drips pause below it), `BOT_DRIP_ETH` (0.001), `BOT_DRIPS_PER_HOUR` (60),
  `BOT_DRIPS_PER_DAY` (150), `BOT_DRIPS_PER_IP_DAY` (28). Bots are only funded for the empty seats of an open free
  table and send their unused gas back when the game ends. `SERVER_BOTS=on` re-enables server-side bots (`/fill`).
  Bots themselves run in the player's browser: FHE input proofs need a real CPU, which a free 0.1-CPU
  instance cannot provide, while a desktop browser seals a move in a few seconds.

## Tests

`contracts/test/Ciphervale.ts` (50 tests) covers lobby rules, role dealing for 5–8 players with
and without a Jester, randomness across games, access control (a player cannot decrypt another's
role, insight or notice; roles are not publicly decryptable mid-game), night kills, Shades unable
to mark Shades, Warden saves and the no-repeat rule with its private notice, Oracle insights,
tie-breaking, secret ballots, forged-verdict and replay rejection, full games to every win condition,
the Jester's win and loss, the role audit, the night-log audit (also an empty one), ERC-7984 fees,
the stake-token check, refunds (also when a stranger closes an abandoned lobby), a pot split among
the winners who paid in full, and an HCU budget check for every FHE-heavy transaction. CI runs them on every push.

## Known limitations

- Splitting the pot leaves rounding dust (under 1 micro-VALE per winner) in the contract, and if no winner paid in
  full the pot stays there.
- Table talk and nicknames live on public Nostr relays and are not signed by the wallet, so a determined user could
  post under another seat. Actions, ballots and verdicts are onchain and cannot be spoofed.
- One person controlling several seats can share what those seats know; no social-deduction game can prevent that.
- The gas faucet is a convenience run by this project, with budgets per table, client IP, hour and day. When it rests,
  players use a public Sepolia faucet.

## Disclaimer

This project is not audited, endorsed or operated by Zama. Use at your own risk.
