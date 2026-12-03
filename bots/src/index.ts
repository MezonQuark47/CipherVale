// Ciphervale bot runner.
//   npm run bots -- join <gameId> [--count 4]      seat bots in an existing lobby, then play
//   npm run bots -- host [--count 5] [--fee 10] [--jester]   a bot hosts a new game, bots fill it, then play
//   npm run bots -- play <gameId>                   resume playing with bots already seated
// Bots are ordinary players: each wallet only decrypts its own role/insights.

import { parseEventLogs, parseUnits } from "viem";
import { BotWallet, readGame } from "./bot.js";
import { BOT_INDICES, TOKEN, gameAbi } from "./config.js";
import { joinAll, log, play } from "./runner.js";



const args = process.argv.slice(2);
const flag = (name: string, def?: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : def;
};


async function main() {
  const [cmd, idArg] = args;
  const count = Number(flag("count", cmd === "host" ? "5" : "4"));
  // --bots 3,4,5 picks exact wallets (used by the bot service to run several tables at once).
  const indices = flag("bots") ? flag("bots")!.split(",").map(Number) : BOT_INDICES.slice(0, count);
  const bots = indices.map((i) => new BotWallet(i, `bot${i}`));
  let gameId: bigint;

  if (cmd === "host") {
    const fee = flag("fee") ? parseUnits(flag("fee")!, 6) : 0n;
    const host = bots[0];
    const receipt = await host.game("createGame", [8, Number(flag("night", "90")), Number(flag("day", "120")), fee ? TOKEN : "0x0000000000000000000000000000000000000000", fee, args.includes("--jester")]);
    // Read the id from the receipt: a load-balanced RPC can still serve stale state right after mining.
    const [created] = parseEventLogs({ abi: gameAbi, logs: receipt.logs, eventName: "GameCreated" }) as unknown as { args: { gameId: bigint } }[];
    gameId = created.args.gameId;
    log(host.label, `created game #${gameId}`);
    if (fee) await joinAll(gameId, bots, fee);
    else await joinAll(gameId, bots.slice(1), 0n);
  } else if (cmd === "join" || cmd === "play") {
    if (!idArg) throw new Error("game id required");
    gameId = BigInt(idArg);
    if (cmd === "join") {
      const g = await readGame(gameId);
      await joinAll(gameId, bots, g.entryFee);
    }
  } else {
    console.log("usage: npm run bots -- <host|join|play> [gameId] [--count N] [--fee VALE] [--start]");
    return;
  }

  await play(gameId, bots, cmd === "host" || args.includes("--start"), { min: Number(flag("min", "5")) });
}

// Open relay sockets keep Node alive, so exit explicitly when the game is over.
main().then(
  () => process.exit(0),
  (e) => {
    console.error(e);
    process.exit(1);
  },
);
