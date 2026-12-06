# Ciphervale — Game Design

A hidden-role social deduction game where **no one — not the host, not the deployer, not a
server — knows who the killers are**. Roles are dealt by onchain FHE randomness, night actions
are encrypted, and only the outcome of each night and each vote is ever decrypted.

## Setting

Ciphervale is a valley village. At night the **Shades** walk among the villagers. By day the
village gathers, talks and votes in secret to banish someone. Every death reveals the role of
the fallen.

## Roles

| Id | Role | Team | Night action |
|---|---|---|---|
| 0 | Villager | Village | Submits a decoy action (ignored) so their transaction is indistinguishable |
| 1 | Shade | Shades | Votes for a victim. Shades see who their fellow Shades are; a mark on a Shade (a fellow or itself) does not count |
| 2 | Oracle | Village | Inspects one player; privately learns "Shade / not Shade" |
| 3 | Warden | Village | Protects one player (self allowed, never the same seat two nights in a row); a protected victim survives |
| 4 | Jester (optional) | Neutral | Submits a decoy. Wins if the village banishes them by day; the game then goes on and the Jester is counted among the winners |

Player count 5–8. Shades: 1 for 5–6 players, 2 for 7–8. Always 1 Oracle and 1 Warden. The host may add a Jester
(dealt in place of one villager). The Jester's whole game depends on confidentiality: if their role were visible,
nobody would ever banish them.

## Round flow

1. **Lobby** — host creates a game (max players, phase durations, optional ERC-7984 entry fee).
   Players join; with a fee they join through `confidentialTransferAndCall` on the token in
   one transaction.
2. **Dealing** — host starts; the contract draws `FHE.randEuint16` per player and ranks the
   encrypted keys to produce a uniformly random role permutation. Each player can decrypt
   only their own role. Shades additionally get an encrypted bitmask of their fellow Shades.
3. **Night** — every alive player submits one encrypted target (`externalEuint8` + proof).
   Everyone sends the same call with the same calldata shape, so the chain shows nothing
   about who is who. The contract homomorphically:
   - adds the vote to the Shade tally only if the sender is a Shade,
   - marks the target protected only if the sender is the Warden,
   - computes "target is a Shade" only if the sender is the Oracle, stored as that player's
     private insight (all other players get an encrypted `false`, so insights look identical).
4. **Night reveal** — after all alive players acted (or the deadline passed) anyone closes the
   night. The contract computes the encrypted victim (top Shade vote, ties → lowest seat,
   cancelled if protected) and the victim's role, marks only those two values publicly
   decryptable. Anyone fetches the KMS-signed cleartexts from the relayer and submits them;
   the contract checks them with `FHE.checkSignatures` and applies the death.
5. **Day** — alive players talk (off-chain table talk over Nostr relays: instant, no wallet prompt) and cast an **encrypted secret
   ballot**. Abstain is allowed. Nobody can see who voted for whom.
6. **Day reveal** — the encrypted tally is reduced to "banished seat (or none on a tie) + role",
   publicly decrypted and verified exactly like the night.
7. Repeat 3–6 until a team wins (checked in plaintext from revealed roles):
   - Village wins when no Shade is alive.
   - Shades win when alive Shades ≥ alive non-Shades.
8. **Final reveal** — every role is made publicly decryptable and verified onchain, so the
   whole game can be audited. Winners claim an equal share of the encrypted pot.

## Why the game breaks on a transparent chain

| Hidden value | If it were public |
|---|---|
| Roles | The game is over before it starts |
| Shade fellow mask | Anyone could read the killer team |
| Night targets | Victim, protected player and inspected player leak; roles follow |
| Oracle insight | Shades would know who to kill next |
| Day ballots | Bandwagoning and retaliation; Shades coordinate on visible votes |
| Stakes / balances | (ERC-7984) players' bankrolls stay private |

A commit-reveal scheme cannot replace this: someone (a host or server) would have to know
every role to resolve the night. With FHE the contract resolves it without anyone knowing.

## Fairness and verifiability

- Role permutation comes from `FHE.randEuint16` inside the contract. No `prevrandao`, no server.
- Every revealed outcome is checked onchain against KMS signatures (`FHE.checkSignatures`);
  forged results revert. Replay is blocked by the phase state machine.
- At the end every role is publicly decrypted and verified, so anyone can audit that the
  dealt roles match the deaths, the Oracle's answers and the final result.

## Stakes (ERC-7984)

- Optional per-game entry fee paid in an ERC-7984 confidential token (our `VALE` test token with
  a public faucet, or any ERC-7984 such as the Sepolia cUSDT mock).
- The contract records each player's actually transferred amount (encrypted) and an encrypted
  "paid in full" flag. The encrypted pot is split among the winners who paid in full; a winner who did not gets 0.
  How many winners paid is itself encrypted, and FHE divides only by plaintext, so the contract computes pot / k for
  every possible k and selects the one that matches. Only rounding dust (less than 1 micro-VALE per winner) stays.
- Cancelled lobby → each player is refunded their own encrypted amount. The host can cancel at any time; once a table
  has waited 6 hours (`LOBBY_SECONDS`) without starting, anyone can, so an absent host cannot lock the fees.
- Paid tables only accept the stake token fixed at deployment (`STAKE_TOKEN`, VALE).

## Bots

Bots are ordinary players: separate wallets driven by a Node script that uses the Zama SDK to
decrypt their own role and play with simple heuristics. They hold no extra information and
the contracts do not know they are bots. They let us demo a full 5–8 seat game with one human.

## Limits and known trade-offs

- Night victim tie-break is "lowest seat"; two Shades should agree (they see each other).
- Day ties banish nobody.
- Tx timing is public; actions are padded by requiring every alive player to act each night.
- Dice-free design: the only randomness is the role permutation.
