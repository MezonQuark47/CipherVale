// Sends Sepolia test ETH from the deployer (HD index 0).
//   npx tsx src/send.ts <to> <amountEth>
import { createWalletClient, formatEther, http, isAddress, parseEther } from "viem";
import { mnemonicToAccount } from "viem/accounts";
import { sepolia } from "viem/chains";
import { publicClient } from "./bot.js";
import { RPC_URL, mnemonic } from "./config.js";

const [to, amount] = process.argv.slice(2);
if (!to || !isAddress(to) || !amount) throw new Error("usage: tsx src/send.ts <to> <amountEth>");
const deployer = mnemonicToAccount(mnemonic(), { addressIndex: 0 });
const wallet = createWalletClient({ account: deployer, chain: sepolia, transport: http(RPC_URL) });
const hash = await wallet.sendTransaction({ to, value: parseEther(amount) });
await publicClient.waitForTransactionReceipt({ hash });
console.log(`sent ${amount} Sepolia ETH to ${to}: https://sepolia.etherscan.io/tx/${hash}`);
console.log(`deployer left: ${formatEther(await publicClient.getBalance({ address: deployer.address }))} ETH`);
