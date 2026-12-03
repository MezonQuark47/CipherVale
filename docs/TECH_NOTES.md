# FHEVM technical notes (from docs.zama.org, read 2026-12-03)

Versions were not printed in the docs. Pin them with `npm view <pkg> version` on day 1
and write the exact versions here.

| Package | Purpose | Pinned version |
|---|---|---|
| `@fhevm/solidity` | FHE library + `ZamaEthereumConfig` | TBD |
| `@fhevm/hardhat-plugin` | Hardhat mock/Sepolia FHE tooling | TBD |
| `@openzeppelin/confidential-contracts` | ERC-7984 | TBD |
| `@zama-fhe/sdk` (+ `@zama-fhe/react-sdk`) | Browser encrypt/decrypt (v3.x). `@zama-fhe/relayer-sdk` is legacy — do not use | TBD |

## Contracts

- `import { FHE, euint32, externalEuint32 } from "@fhevm/solidity/lib/FHE.sol";`
- `import { ZamaEthereumConfig } from "@fhevm/solidity/config/ZamaConfig.sol";`
- `contract X is ZamaEthereumConfig { ... }` — addresses auto-resolved by chainid.
- Encrypted input: `function f(externalEuint32 h, bytes calldata proof)` → `FHE.fromExternal(h, proof)`.
- After EVERY write of an encrypted state var: `FHE.allowThis(v); FHE.allow(v, player);`
- `FHE.allowTransient` for passing handles to another contract in the same tx.
- Branching: `FHE.select(cond, a, b)` — no `if` on encrypted values.
- Arithmetic wraps (unchecked). `div`/`rem` only with a plaintext divisor.
- Random: `FHE.randEbool()`, `FHE.randEuint8/16/32/64/128/256()`, bounded `FHE.randEuint8(32)`
  → [0, 31]; **bound must be a power of 2**. Only in state-changing txs (never view / eth_call).
  For 1..6 dice: `FHE.add(FHE.rem(FHE.randEuint16(), 6), 1)` (bias ~1e-4, document it).
- HCU limits (docs, devnet): 20,000,000 HCU per tx, 5,000,000 sequential depth. Verify on Sepolia.

## Public decryption (verifiable outcome)

1. Onchain: `FHE.makePubliclyDecryptable(handle);`
2. Offchain: `sdk.decryption.decryptPublicValues([handle])` → `clearValues`, `abiEncodedClearValues`, `decryptionProof`.
3. Onchain: `FHE.checkSignatures(handles, abiEncodedClearValues, decryptionProof);` (reverts if invalid)
   - handle order must match; add replay protection (state flag).

## User decryption

- SDK permit (EIP-712), signed once per contract set, 30-day TTL.
- `sdk.decryption.decryptValues([{ encryptedValue, contractAddress }])`
- React: gate decrypt hooks behind `useHasPermit` to avoid surprise wallet pop-ups.

## Sepolia

- Chain id 11155111. Relayer: https://relayer.testnet.zama.org (no API key needed on Sepolia).
- ACL 0xf0Ffdc93b7E186bC2f8CB3dAA75D86d1930A433D
- KMS verifier 0xbE0E383937d564D7FF0BC3b46c51f0bF8d5C311A
- Input verifier 0xBBC1fFCdc7C316aAAd72E807D9b0272BE8F84DA0
- cUSDTMock (ERC-7984) 0x4E7B06D78965594eB5EF5414c357ca21E1554491, underlying mock ERC-20
  0xa7dA08FafDC9097Cc0E7D4f113A61e31d7e8e9b0 (public `mint`, max 1,000,000 per call).
- Wrappers registry 0x2f0750Bbb0A246059d80e94c454586a7F27a128e

## Frontend

- Set COOP `same-origin` + COEP `require-corp` headers on the host for multithreaded WASM.
- Wait for the tx receipt before reading new handles.
- Components using SDK hooks are client-only (`"use client"` in Next.js).
