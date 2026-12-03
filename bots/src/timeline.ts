// Dev helper: print a table's event timeline with block times.  npx tsx src/timeline.ts <id>
import { publicClient } from "./bot.js";
import { GAME, deployment, gameAbi } from "./config.js";
const id = BigInt(process.argv[2] ?? 1);
const from = BigInt((deployment.Ciphervale as unknown as { deployBlock?: number }).deployBlock ?? 0);
const logs = await publicClient.getContractEvents({ address: GAME, abi: gameAbi, args: { gameId: id }, fromBlock: from });
const times = new Map<bigint, number>();
for (const l of logs) {
  if (!times.has(l.blockNumber)) times.set(l.blockNumber, Number((await publicClient.getBlock({ blockNumber: l.blockNumber })).timestamp));
  const t = new Date(times.get(l.blockNumber)! * 1000).toISOString().slice(11, 19);
  const a = (l as unknown as { args: Record<string, unknown> }).args;
  const extra = ["seat", "phase", "round"].filter((k) => k in a).map((k) => `${k}=${a[k]}`).join(" ");
  console.log(t, (l as unknown as { eventName: string }).eventName, extra);
}
process.exit(0);
