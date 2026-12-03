// Dev helper: the deployer (HD index 0) opens or cancels a free table.
//   npx tsx src/devtable.ts open | start <id> | cancel <id>
import { createWalletClient, http, parseEventLogs } from "viem";
import { mnemonicToAccount } from "viem/accounts";
import { sepolia } from "viem/chains";
import { publicClient } from "./bot.js";
import { GAME, RPC_URL, gameAbi, mnemonic } from "./config.js";

const [cmd, id] = process.argv.slice(2);
const account = mnemonicToAccount(mnemonic(), { addressIndex: 0 });
const wallet = createWalletClient({ account, chain: sepolia, transport: http(RPC_URL) });
const write = async (functionName: string, args: unknown[]) => {
  const hash = await wallet.writeContract({ address: GAME, abi: gameAbi, functionName, args } as Parameters<typeof wallet.writeContract>[0]);
  return publicClient.waitForTransactionReceipt({ hash });
};
if (cmd === "open") {
  const r = await write("createGame", [8, 60, 60, "0x0000000000000000000000000000000000000000", 0n, false]);
  const [ev] = parseEventLogs({ abi: gameAbi, logs: r.logs, eventName: "GameCreated" }) as unknown as { args: { gameId: bigint } }[];
  console.log(ev.args.gameId.toString());
} else if (cmd === "start") {
  await write("startGame", [BigInt(id)]);
  console.log("started", id);
} else if (cmd === "cancel") {
  await write("cancelGame", [BigInt(id)]);
  console.log("cancelled", id);
}
process.exit(0);
