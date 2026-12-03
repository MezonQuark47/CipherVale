# Ciphervale — contracts

Hardhat project (based on the FHEVM Hardhat template).

- `contracts/Ciphervale.sol` — the game: FHE-random role dealing, encrypted night actions and ballots, KMS-verified
  verdicts, final audit, ERC-7984 entry fees.
- `contracts/ValeToken.sol` — ERC-7984 confidential test token with a public faucet.

```bash
npm install
npm test                                   # FHEVM mock tests, incl. HCU budget
npx hardhat deploy --network sepolia       # needs MNEMONIC + SEPOLIA_RPC_URL in ../.env
npx hardhat run scripts/export-abi.ts --network sepolia
npx hardhat verify --network sepolia <address>   # needs ETHERSCAN_API_KEY
```

> This project is not audited, endorsed or operated by Zama. Use at your own risk.
