// Sends Sepolia ETH from the deployer (HD index 0) to every bot wallet that is below the target balance.
//   npm run fund -- [--each 0.01]
import { createWalletClient, formatEther, http, parseEther } from "viem";
import { mnemonicToAccount } from "viem/accounts";
import { sepolia } from "viem/chains";
import { publicClient } from "./bot.js";
import { BOT_INDICES, RPC_URL, mnemonic } from "./config.js";

const i = process.argv.indexOf("--each");
const target = parseEther(i >= 0 ? process.argv[i + 1] : "0.01");

const deployer = mnemonicToAccount(mnemonic(), { addressIndex: 0 });
const wallet = createWalletClient({ account: deployer, chain: sepolia, transport: http(RPC_URL) });

console.log(`deployer ${deployer.address}: ${formatEther(await publicClient.getBalance({ address: deployer.address }))} ETH`);
for (const idx of BOT_INDICES) {
  const bot = mnemonicToAccount(mnemonic(), { addressIndex: idx });
  const bal = await publicClient.getBalance({ address: bot.address });
  if (bal >= target) {
    console.log(`bot${idx} ${bot.address}: ${formatEther(bal)} ETH (ok)`);
    continue;
  }
  const hash = await wallet.sendTransaction({ to: bot.address, value: target - bal });
  await publicClient.waitForTransactionReceipt({ hash });
  console.log(`bot${idx} ${bot.address}: topped up to ${formatEther(target)} ETH`);
}
