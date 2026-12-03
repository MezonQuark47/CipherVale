# Ciphervale — web app

Static React + Vite app. Wallets via wagmi (EIP-6963 wallet picker), encryption and decryption
in the browser via `@zama-fhe/react-sdk`. No backend.

```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # dist/
```

Contract addresses and ABIs come from `src/contracts/deployment.json`
(written by `contracts/scripts/export-abi.ts`).

Hosting needs cross-origin isolation headers for multithreaded WASM encryption:
`vercel.json` (Vercel) and `public/_headers` (Cloudflare Pages / Netlify) set them.

> This project is not audited, endorsed or operated by Zama. Use at your own risk.
