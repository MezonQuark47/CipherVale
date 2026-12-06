import { createConfig as createZamaConfig } from "@zama-fhe/react-sdk/wagmi";
import { sepolia as sepoliaFhe } from "@zama-fhe/sdk/chains";
import { web } from "@zama-fhe/sdk/web";
import { fallback, http, type Abi, type Address } from "viem";
import { createConfig } from "wagmi";
import { injected } from "wagmi/connectors";
import { sepolia } from "wagmi/chains";
import deployment from "./contracts/deployment.json";

export const RPC_URL = import.meta.env.VITE_SEPOLIA_RPC_URL || "https://ethereum-sepolia-rpc.publicnode.com";
export const FALLBACK_RPC_URL = import.meta.env.VITE_SEPOLIA_FALLBACK_RPC_URL || "https://sepolia.gateway.tenderly.co";

/**
 * Every read goes to RPC_URL first and to FALLBACK_RPC_URL when it fails. Some publicnode nodes refuse
 * logs older than a few days ("pruned history unavailable"), which hid the history of older tables;
 * Tenderly's public gateway serves the full range.
 */
export const rpcTransport = () => fallback([http(RPC_URL), http(FALLBACK_RPC_URL)]);

type Deployed = { address: Address | null; deployBlock?: number | null; abi: Abi };
const d = deployment as unknown as { Ciphervale: Deployed; ValeToken: Deployed };

export const GAME = d.Ciphervale.address as Address;
export const TOKEN = d.ValeToken.address as Address;
export const GAME_ABI = d.Ciphervale.abi;
export const TOKEN_ABI = d.ValeToken.abi;
export const DEPLOY_BLOCK = BigInt(d.Ciphervale.deployBlock ?? 0);
export const IS_DEPLOYED = Boolean(d.Ciphervale.address);

export const EXPLORER = "https://sepolia.etherscan.io";
export const DISCLAIMER = "This project is not audited, endorsed or operated by Zama. Use at your own risk.";

export const wagmiConfig = createConfig({
  chains: [sepolia],
  connectors: [injected()],
  transports: { [sepolia.id]: rpcTransport() },
});

export const zamaConfig = createZamaConfig({
  chains: [sepoliaFhe],
  wagmiConfig,
  relayers: { [sepoliaFhe.id]: web() },
});
