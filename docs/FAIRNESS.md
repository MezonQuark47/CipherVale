# Fairness and verifiability

## Randomness

The only chance element is the role permutation. It is produced inside the contract:

1. For each seat `s`: `key[s] = (FHE.randEuint32() << 3) | s`. The low bits make keys distinct.
2. For every pair of seats, `FHE.lt(key[o], key[s])` decides who ranks lower; ranks are summed
   homomorphically.
3. `rank < shadeCount` → Shade, `rank == shadeCount` → Oracle, `rank == shadeCount + 1` → Warden,
   `rank == shadeCount + 2` → Jester (only on tables that include one), otherwise Villager.

Ranking i.i.d. uniform keys gives a uniformly random permutation. A collision in the 29 random
bits (probability below 1e-7 for 8 seats) would fall back to seat order; this is the only bias.

No `block.prevrandao`, no blockhash, no server, no commit-reveal by a host. Nobody, including the
deployer, can see or influence the result: the random values never exist in cleartext.

## Verified outcomes

Every outcome that changes the game is decrypted by the Zama KMS and **checked onchain**:

- `resolveNight`, `resolveDay` and `finalizeGame` call `FHE.checkSignatures(handles, cleartexts, proof)`.
  Forged cleartexts revert (tested).
- The handles to verify are stored by the contract when the phase closes; the order is fixed.
- Replay is impossible: each resolve function only runs in its own reveal phase, and the phase
  advances (and the pending list is cleared) as soon as a verdict is accepted (tested).
- Anyone can submit a verdict, so a game cannot be stalled by one player. Phase deadlines let
  anyone close a phase if some players never act.

## End-of-game audit

When a team wins, every role is made publicly decryptable and `finalizeGame` verifies them all
against the KMS signatures and emits `RolesAudited`. Anyone can then check that:

- the deaths revealed during the game match the audited roles,
- the winner follows from the rules,
- the Oracle's announced findings (if they shared them) were truthful.

## Night-log replay

Every night action is also stored as an encrypted handle. When a team wins, those handles become
publicly decryptable and anyone can call `verifyNightLog`, which checks the KMS signatures and emits
the complete log (round, seat, target). Together with the audited roles this proves that every
night's verdict followed the rules: who the Shades marked, who the Warden shielded, who the Oracle
inspected. Day ballots are never opened.

## Stakes

- The entry fee is accepted only if the encrypted transferred amount equals the fee
  (`FHE.eq`); otherwise the ERC-7984 token refunds it automatically and the player can play but
  never claims.
- Winners split `pot / winners`. A winner who did not pay in full receives an encrypted 0.
- A cancelled lobby refunds every paid player.
