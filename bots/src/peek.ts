// Dev helper: print a table's phase and players.  npx tsx src/peek.ts <id>
import { readGame } from "./bot.js";
const g = await readGame(BigInt(process.argv[2] ?? 1));
console.log(JSON.stringify({ phase: g.phase, players: g.playerCount, round: g.round, alive: g.aliveMask.toString(2) }));
process.exit(0);
