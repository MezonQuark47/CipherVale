# Ciphervale

**A hidden-role social deduction game where nobody — not the host, not a server, not even the
developers — knows who the killers are.**

Roles are dealt inside the contract from onchain FHE randomness, every night action and every
day ballot is encrypted, and the contract resolves the village in the dark. Only the outcome of
each phase is ever decrypted, and that decryption is verified onchain.

Built on the Zama Protocol (FHEVM) · deployed on Sepolia.

> This project is not audited, endorsed or operated by Zama. Use at your own risk.

- Live demo: _TBD_
- Video: _TBD_

## How to play

1. Connect a wallet on Sepolia and open a table (5–8 seats, optional confidential VALE entry fee),
   or join one from the list. Empty seats can be filled with bot players.
2. The host begins. Roles are dealt: **Shades** (1 or 2), one **Oracle**, one **Warden**, the rest
   **Villagers**. Click the wax seal to decrypt your own role. Shades also see their kin.
3. **Night** — every living player seals one target:
   - Shade: mark a victim · Warden: shield a player (not the same seat two nights in a row) · Oracle: inspect a player · Villager and Jester: a decoy.
   - Optional **Jester** (host's choice): a neutral player who wins if the village banishes them by day; the game then goes on.
4. **Dawn** — anyone unseals the verdict: who fell (unless shielded) and their role.
5. **Day** — talk at the table (instant off-chain chat, no wallet prompt), then cast a **secret ballot**. The most-voted player is banished
   (ties banish nobody).
6. The village wins when every Shade is gone; the Shades win when they match the living villagers.
7. **Unmasking** — every role is decrypted and verified onchain. Winners split the encrypted pot.

## Why FHE (and why this game cannot exist on a transparent chain)

| Encrypted value | If it were public |
|---|---|
| Each player's role | The game is over before it starts |
| Shade kin mask | Anyone could read the killer team |
| Night targets | Victim, shielded and inspected seats leak, and roles follow |
| Oracle insight | Shades would know whom to kill next |
| Day ballots | Bandwagoning and retaliation; Shades coordinate on visible votes |
| VALE stakes and balances | Players' bankrolls are exposed |

Commit–reveal cannot replace this: resolving a night needs everyone's role and target at once,
so someone would have to know them all. With FHE the contract computes the result on
ciphertexts and nobody ever holds the full picture. Details: [docs/CONFIDENTIALITY.md](docs/CONFIDENTIALITY.md).

Fairness and verifiability: [docs/FAIRNESS.md](docs/FAIRNESS.md).

## Architecture

```
contracts/   Hardhat + FHEVM. Ciphervale.sol (game), ValeToken.sol (ERC-7984 test token with faucet)
frontend/    React + Vite + wagmi + @zama-fhe/react-sdk. Static site, no backend.
bots/        Node bot players (@zama-fhe/sdk). Each bot is an ordinary wallet.
docs/        Requirements, design, confidentiality and fairness notes.
```

- **Dealing** — `startGame` draws `FHE.randEuint32()` per seat, ranks the encrypted keys
  pairwise (`FHE.lt`) and maps rank → role with `FHE.select`. Each role is `FHE.allow`ed only to
  its owner; Shades also get an encrypted bitmask of their kin.
- **Night** — `submitNightAction(externalEuint8 target, proof)` from every living player. The
  contract adds to the Shade tally only if the sender is a Shade, marks the shield only if the
  sender is the Warden, and computes "target is a Shade" only for the Oracle — all with
  `FHE.and/select`, so every call does identical work.
- **Verdict** — `closeNight` / `closeDay` reduce the encrypted tallies to an encrypted
  `(seat, role)` pair and `FHE.makePubliclyDecryptable` only those two handles. Anyone fetches
  the KMS-signed cleartexts from the relayer and calls `resolveNight` / `resolveDay`, which run
  `FHE.checkSignatures` before applying the result.
- **Stakes** — paid tables are joined with `ValeToken.confidentialTransferAndCall`; the game's
  `onConfidentialTransferReceived` hook accepts only the exact fee (otherwise the token refunds)
  and adds it to an encrypted pot. Winners claim `pot / winners` via `confidentialTransfer`.

HCU per transaction (8 players, measured in tests): `startGame` 12.6M, `submitNightAction` 2.3M,
`closeNight` 2.7M, `submitDayVote` 1.0M, `closeDay` 3.0M — all under the 20M per-tx limit.

## Contract addresses (Sepolia)

| Contract | Address |
|---|---|
| Ciphervale | [`0xe27f04D3Bb4069884a3d0F1039985287862F1465`](https://sepolia.etherscan.io/address/0xe27f04D3Bb4069884a3d0F1039985287862F1465) |
| ValeToken (ERC-7984) | [`0x8477bbE0262789123a756EF95a9c786e9eAc5D02`](https://sepolia.etherscan.io/address/0x8477bbE0262789123a756EF95a9c786e9eAc5D02) |

Both contracts are source-verified on Etherscan. Played end-to-end on Sepolia with bot players: table #1 (free) and table #2 (10 VALE entry,
winner claimed the encrypted pot), including every KMS-verified verdict and the final role audit.

## Local setup

Requirements: Node 20+ (22 recommended).

```bash
# contracts
cd contracts
npm install
npm test                      # 33 tests in the FHEVM mock environment

# secrets for deployment / bots live in ../.env (git-ignored):
#   MNEMONIC="..."  SEPOLIA_RPC_URL=...  ETHERSCAN_API_KEY=...
npx hardhat deploy --network sepolia
npx hardhat run scripts/export-abi.ts --network sepolia   # writes ABIs + addresses for frontend and bots

# frontend
cd ../frontend
npm install
npm run dev                   # http://localhost:5173

# bots (optional)
cd ../bots
npm install
npm run fund -- --each 0.01   # top up bot wallets from the deployer
npm run bots -- join <tableId> --count 4
npm run bots -- host --count 5   # bots open and fill a table themselves
```

## Tests

`contracts/test/Ciphervale.ts` covers lobby rules, role dealing for 5–8 players, randomness
across games, access control (a player cannot decrypt another's role or the Oracle's insight;
roles are not publicly decryptable mid-game), night kills, Warden saves, Oracle insights,
tie-breaking, secret ballots (majority, tie, abstain), forged-verdict and replay rejection,
full games to both win conditions with the final audit, ERC-7984 entry fees, refunds and
payouts, and an HCU budget check for every FHE-heavy transaction.

```bash
cd contracts && npm test
```

## Disclaimer

This project is not audited, endorsed or operated by Zama. Use at your own risk.
