import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import type { Abi, Address } from "viem";

const here = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(here, "../../.env") });

type Deployment = {
  chainId: number;
  Ciphervale: { address: Address | null; abi: Abi };
  ValeToken: { address: Address | null; abi: Abi };
};

function loadDeployment(): Deployment {
  const file = path.resolve(here, "deployment.json");
  if (!fs.existsSync(file)) {
    throw new Error("bots/src/deployment.json missing. Run `npx hardhat run scripts/export-abi.ts --network sepolia` in contracts/.");
  }
  const d = JSON.parse(fs.readFileSync(file, "utf8")) as Deployment;
  if (!d.Ciphervale.address || !d.ValeToken.address) throw new Error("Contracts are not deployed on this network yet.");
  return d;
}

export const deployment = loadDeployment();
export const GAME = deployment.Ciphervale.address as Address;
export const TOKEN = deployment.ValeToken.address as Address;
export const gameAbi = deployment.Ciphervale.abi;
export const tokenAbi = deployment.ValeToken.abi;

export const RPC_URL = process.env.SEPOLIA_RPC_URL || "https://ethereum-sepolia-rpc.publicnode.com";

export function mnemonic(): string {
  const m = process.env.MNEMONIC;
  if (!m) throw new Error("MNEMONIC missing in .env");
  return m;
}

/** Bot wallets use HD indices 1..7 (index 0 is the deployer). */
export const BOT_INDICES = [1, 2, 3, 4, 5, 6, 7];
