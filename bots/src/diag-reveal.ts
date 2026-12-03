// Diagnose a stuck verdict: read pending handles and ask the relayer directly, with timings.
//   npx tsx src/diag-reveal.ts <gameId>
import type { Hex } from "viem";
import { BotWallet, publicClient, readGame } from "./bot.js";
import { GAME, gameAbi } from "./config.js";

const id = BigInt(process.argv[2] ?? 1);
const g = await readGame(id);
const handles = (await publicClient.readContract({ address: GAME, abi: gameAbi, functionName: "getPendingHandles", args: [id] })) as Hex[];
console.log("phase", g.phase, "round", g.round, "pending", handles);
const bot = new BotWallet(1, "diag");
for (let i = 1; i <= 3; i++) {
  const t = Date.now();
  try {
    const r = await Promise.race([
      bot.sdk.decryption.decryptPublicValues(handles),
      new Promise<never>((_, j) => setTimeout(() => j(new Error("timeout 60s")), 60_000)),
    ]);
    console.log(`attempt ${i}: OK in ${Date.now() - t} ms`, r.clearValues);
    break;
  } catch (e) {
    const err = e as Error & { cause?: unknown; code?: string };
    console.log(`attempt ${i}: FAIL after ${Date.now() - t} ms:`, err.name, err.code ?? "", err.message, err.cause ? JSON.stringify(err.cause, null, 0)?.slice(0, 400) : "");
  }
}
process.exit(0);
