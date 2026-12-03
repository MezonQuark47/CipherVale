// Diagnose a stuck verdict: read pending handles and ask the relayer directly, with timings.
//   npx tsx src/diag-reveal.ts <gameId>
import type { Hex } from "viem";
import { BotWallet, publicClient, readGame } from "./bot.js";
import { GAME, gameAbi } from "./config.js";

const id = BigInt(process.argv[2] ?? 1);
const g = await readGame(id);
const handles = (await publicClient.readContract({ address: GAME, abi: gameAbi, functionName: "getPendingHandles", args: [id] })) as Hex[];
console.log("phase", g.phase, "round", g.round, "pending", handles);
if (handles.length) {
  const r = await new BotWallet(1, "diag").publicDecrypt(handles, 3, console.log);
  console.log(r.clearValues);
}
process.exit(0);
