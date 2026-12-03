---
title: Ciphervale Bots
emoji: 🕯️
colorFrom: gray
colorTo: red
sdk: docker
app_port: 7860
pinned: false
license: bsd-3-clause-clear
short_description: Bot players for Ciphervale, a hidden-role game on FHEVM
---

# Ciphervale bot service

Fills empty seats at [Ciphervale](https://ciphervale.vercel.app) tables with bot players.
Bots are ordinary player wallets: each one only decrypts its own sealed role and never decides outcomes.

- `POST /fill {"gameId": "12", "count": 3}` seats free bots at an open table and plays them.
- `GET /health` shows free bots and active tables.

Source: https://github.com/mezonquark47/ciphervale (folder `bots/`).

Required Space secrets: `MNEMONIC` (test-only bot wallets), `ALLOWED_ORIGINS` (the web app URL).
