// Exports contract ABIs and deployed addresses for the frontend and the bots.
// Usage: npx hardhat run scripts/export-abi.ts --network sepolia
import * as fs from "fs";
import * as path from "path";
import { artifacts, deployments, network } from "hardhat";

async function main() {
  const out: Record<string, unknown> = { chainId: network.config.chainId, network: network.name };
  for (const name of ["Ciphervale", "ValeToken"]) {
    const artifact = await artifacts.readArtifact(name);
    let address: string | null = null;
    let deployBlock: number | null = null;
    try {
      const d = await deployments.get(name);
      address = d.address;
      deployBlock = d.receipt?.blockNumber ?? null;
    } catch {
      console.warn(`No ${name} deployment on ${network.name}`);
    }
    out[name] = { address, deployBlock, abi: artifact.abi };
  }

  const targets = [
    path.resolve(__dirname, "../../frontend/src/contracts/deployment.json"),
    path.resolve(__dirname, "../../bots/src/deployment.json"),
  ];
  for (const file of targets) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(out, null, 2) + "\n");
    console.log(`Wrote ${path.relative(process.cwd(), file)}`);
  }
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
