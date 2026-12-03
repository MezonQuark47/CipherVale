// Dev helper: memory and time for N bot SDKs doing one encryption each.  npx tsx src/bench.ts 4
import { BotWallet } from "./bot.js";
const n = Number(process.argv[2] ?? 4);
const mb = () => Math.round(process.memoryUsage().rss / 1e6);
console.log("start rss", mb(), "MB");
const bots = Array.from({ length: n }, (_, i) => new BotWallet(i + 1, `bot${i + 1}`));
console.log("after constructing", n, "SDKs:", mb(), "MB");
let t = Date.now();
await bots[0].encryptSeat(1);
console.log(`first encryption ${(Date.now() - t) / 1000}s, rss ${mb()} MB`);
t = Date.now();
await Promise.all(bots.slice(1).map((b) => b.encryptSeat(2)));
console.log(`${n - 1} more encryptions in parallel ${(Date.now() - t) / 1000}s, rss ${mb()} MB`);
process.exit(0);
