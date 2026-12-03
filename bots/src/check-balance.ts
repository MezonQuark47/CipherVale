// Decrypts a bot's confidential VALE balance (only that bot's wallet can do this).
//   npx tsx src/check-balance.ts <botIndex>
import type { Hex } from "viem";
import { BotWallet, publicClient } from "./bot.js";
import { TOKEN, tokenAbi } from "./config.js";

const idx = Number(process.argv[2] ?? 2);
const bot = new BotWallet(idx, `bot${idx}`);
const h = (await publicClient.readContract({ address: TOKEN, abi: tokenAbi, functionName: "confidentialBalanceOf", args: [bot.address] })) as Hex;
await bot.sdk.permits.grantPermit([TOKEN]);
const out = await bot.sdk.decryption.decryptValues([{ encryptedValue: h, contractAddress: TOKEN }]);
console.log(`bot${idx} VALE balance:`, Number(out[h] as bigint) / 1e6);
process.exit(0);
