# Season 5 — Confidential Gaming: Official Requirements

Source: https://forms.zama.org/zama-developer-program-mainnet-season-5-confidential-gaming
Read in full on 2026-12-03 (all 6 form pages: intro, challenge, submission guidelines,
Step 1 Register, Step 2 Submit, thank-you page).

> Everything in this file is a HARD requirement unless marked "(scoring)" or "(optional)".
> Missing any hard requirement = not eligible / not considered.

## 1. Deadline

- **December 14, 2026, 23:59 AOE** (= Dec 15, 11:59 UTC = **Dec 15, 14:59 Turkey time**).
- Internal target: submit by **Dec 13** to keep a safety day.
- **One submission per email address, cannot be edited after submit.** Submit only the final version.

## 2. Challenge statement (verbatim intent)

"Create the best onchain game where confidentiality or verifiable fairness unlocks something
that isn't possible today, using the Zama Protocol as the confidentiality layer."

Objective: a functioning onchain game that **only works because its state can stay encrypted**,
that **people actually want to play**, with a **polished, intuitive frontend that makes
confidentiality feel effortless**.

## 3. Capabilities the game must demonstrate

1. Uses the Zama Protocol (FHEVM) as the confidentiality layer.
2. A clean, well-designed frontend that walks the player through the flow.
3. Hands, moves, entries, results or balances that must stay hidden remain **encrypted onchain**.
4. **Only the right players can decrypt** the values relevant to them (ACL + user decryption).
5. Where the game involves chance, **randomness is generated onchain** (FHE.randEuintX)
   and **outcomes are verifiable** (public decryption + FHE.checkSignatures).
6. (encouraged) Extra features that improve gameplay, accessibility or replayability.

## 4. Hard requirements checklist

- [ ] Functioning game built on the Zama Protocol
- [ ] Deployed on **Sepolia testnet** (contracts verified on Etherscan)
- [ ] Uses **ERC-7984 confidential tokens** where applicable (stakes, pot, rewards, chips)
- [ ] Demonstrates a game that **could not exist on a transparent chain**
- [ ] Smart contract code base (public GitHub repo)
- [ ] Frontend code base (public GitHub repo; same repo is fine — submit same link twice)
- [ ] **Working demo deployed on a website** (public URL, works with a normal wallet on Sepolia)
- [ ] Clear, well-structured project documentation (README + docs/)
- [ ] **3-minute video pitch** — see §6
- [ ] **Thread or article on X** — see §7
- [ ] Project name **must not contain "Zama"** (anywhere in the name) — else not eligible for rewards
- [ ] Disclaimer shown **in the app AND in the README**, exact text:
      `This project is not audited, endorsed or operated by Zama. Use at your own risk.`
- [ ] Submission email **matches the email used to request the (relayer) API key**

## 5. Judging criteria (scoring)

Judged on gameplay, confidentiality design, fairness, code quality, and how meaningfully
confidentiality shapes the game:

| Criterion | Question judges ask |
|---|---|
| Gameplay and UX | Is the game fun and intuitive? Does it make working with encrypted state feel simple? |
| Confidentiality design | What stays encrypted, and does it matter? Would the game break if the state were public? |
| Fairness | Where the game involves chance, is randomness generated onchain and can players verify the outcome? |
| Functionality | Does the game work end-to-end on Sepolia? Can a full round be played and verified? |
| Demo quality | How effectively does the 3-minute video communicate the game? |
| Code quality | Is the code clean, well-tested, and documented? |

No weights were published. Treat all six as equal.

## 6. Video rules

- Length: **maximum 3 minutes**.
- **Real-person pitch only. AI-generated video or voice will not be considered.**
  (The user records it in their own voice/face. No TTS, no AI avatar.)
- Host: **X preferred**, otherwise **YouTube or Loom**. Any other host = not considered.

## 7. X post rules

- Share the project on X, **tag @zama** and use **#ZamaDeveloperProgram**.
- Can be a single post, a thread, an article, or the pitch video itself.

## 8. Form fields (what we must have ready)

Step 1 — Register
- Email * (must match API-key request email)
- GitHub profile * (URL)
- X profile * (URL)
- LinkedIn profile (optional)
- Team members (optional; name, email, wallet, GitHub, role — one per line)

Step 2 — Submit
- Project name * (no "Zama")
- Description * (single-line text input — prepare a tight 1–3 sentence pitch)
- Link to smart contract code base *
- Link to frontend code base *
- Demo website *
- Video pitch * (X / YouTube / Loom link)
- Link to X post *
- Feedback on the Zama Protocol (optional — fill it; shows engagement)
- Leaderboard appearance * (Yes with GitHub + X / No, anonymous)
- Captcha + optional marketing-email checkbox

After submit: keep a project thread on the Zama Community Forum updated.

## 9. Rewards

5,000 cUSDT total, up to 3 winners: 1st 2,500 / 2nd 1,500 / 3rd 1,000.
Distribution may be adjusted based on submission quality.

## 10. Official resources

- Quick start: https://docs.zama.org/protocol/solidity-guides/getting-started/quick-start-tutorial
- SDK: https://docs.zama.org/protocol/sdk
- Hardhat template: https://github.com/zama-ai/fhevm-hardhat-template
- Random: https://docs.zama.org/protocol/solidity-guides/smart-contract/operations/random
- OpenZeppelin confidential contracts: https://github.com/OpenZeppelin/openzeppelin-confidential-contracts
- Examples: https://docs.zama.org/protocol/examples/
- Sepolia addresses: https://docs.zama.org/protocol/protocol-apps/addresses/testnet/sepolia
- Confidential token registry: https://github.com/zama-ai/protocol-registry/blob/main/testnet.md#ethereum-sepolia-ethereum_sepolia
- Relayer API key guide: https://docs.zama.org/protocol/sdk/guides/relayer-api-keys
