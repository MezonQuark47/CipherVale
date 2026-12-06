# Confidentiality design

Every encrypted value in `Ciphervale.sol`, who can decrypt it, and why the game breaks if it
were public.

| State | Type | Who can decrypt | If it were public |
|---|---|---|---|
| `_role[seat]` | `euint8` | only that seat's player (until the final unmasking) | Everyone would know the Shades; the game has no game. A visible Jester would simply never be banished |
| `_isShade[seat]` | `ebool` | nobody (contract only) | Same as roles |
| `_shadeMask[seat]` | `euint8` | only that seat's player; non-zero only for Shades | The killer team would be public |
| Night target (input) | `externalEuint8` | nobody | Shade victims, Warden shields and Oracle inspections reveal roles |
| `_tally[seat]` (night) | `euint8` | nobody | Shade vote counts reveal who the Shades targeted |
| `_guarded[seat]` | `ebool` | nobody | Shades would avoid the shielded seat and learn who the Warden is |
| `_lastGuard`, `_nextGuard` | `euint8` | nobody | Would reveal whom the Warden protects. A repeated shield is ignored homomorphically instead of reverting, because a revert would expose the Warden |
| `_insight[round][seat]` | `ebool` | only that seat; true only for the Oracle that saw a Shade | Shades would know they were found |
| Day ballot (input) + `_tally` (day) | `euint8` | nobody | Bandwagoning, retaliation, and Shades steering visible votes |
| `_paid[seat]` | `ebool` | only the payer | Leaks whether a player's balance covered the fee |
| `_notice[round][seat]` | `euint8` | only that player | A Warden's "repeated shield had no effect" would expose the Warden; every player gets one, so they all look alike |
| `_nightAction[round][seat]` | `euint8` | the acting player; everyone after the game | Same as night targets; opened only once the game is over, for the replay |
| `_pot`, `_share`, VALE balances | `euint64` | balances: owner only | Exposes players' bankrolls |
| Paid-winner count (inside `finalizeGame`) | `euint8` | nobody | It is the sum of the winners' `_paid` flags: public, it would leak whose fee was refunded |

## What is decrypted, and when

Only phase outcomes are made publicly decryptable:

- after a night: the victim seat (or "nobody") and the victim's role;
- after a vote: the banished seat (or "nobody") and their role;
- after the game: every role, for the audit, and every logged night action, for the replay.

A protected kill and "no Shade voted" both decrypt to the same "nobody", so the Warden's success
is not revealed.

## Hiding roles in transaction patterns

FHE hides values, but transactions are still public. Ciphervale removes the metadata leak:

- **Every** living player must submit one night action, with the same function, the same calldata
  shape and the same onchain work. Villagers' decoys are discarded homomorphically.
- Oracle insights exist for every player (encrypted `false` for non-Oracles), so storage writes
  look identical.
- Day ballots allow an encrypted abstain, so abstaining is indistinguishable from voting.

## Access control rules

- After every write: `FHE.allowThis` (the contract keeps using the value) and `FHE.allow` only for
  the player who owns it.
- `FHE.makePubliclyDecryptable` is called only on outcome handles and, at the end, on roles.
- Tests assert that a player cannot decrypt another player's role or the Oracle's insight, and that
  roles are not publicly decryptable during the game.
