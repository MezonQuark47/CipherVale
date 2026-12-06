// Free Sepolia gas for players who arrive with an empty wallet (bot service POST /drip).
import { useCallback, useSyncExternalStore } from "react";
import { createPublicClient, formatEther, parseEther, type Address } from "viem";
import { useAccount, useBalance } from "wagmi";
import { sepolia } from "wagmi/chains";
import { rpcTransport } from "../config";
import { BOT_SERVICE } from "./bots";
import { sleep } from "./ticker";

/** Below this a player may run out mid-game (hosting deals the roles, the heaviest call). */
export const LOW_GAS = parseEther("0.002");
export const PUBLIC_FAUCET = "https://cloud.google.com/application/web3/faucet/ethereum/sepolia";

type DripState = { step: "idle" | "asking" | "waiting" | "done" | "error"; error?: string; amount?: string };
let state: DripState = { step: "idle" };
const listeners = new Set<() => void>();
const set = (s: DripState) => {
  state = s;
  listeners.forEach((l) => l());
};
const client = createPublicClient({ chain: sepolia, transport: rpcTransport() });

/** Asks the bot service for gas and waits until the wallet shows it (load-balanced RPC nodes lag). */
export async function requestGas(address: Address): Promise<boolean> {
  if (!BOT_SERVICE) {
    set({ step: "error", error: "No gas drip on this site. Use a public Sepolia faucet." });
    return false;
  }
  if (state.step === "asking" || state.step === "waiting") return false;
  set({ step: "asking" });
  try {
    const res = await fetch(`${BOT_SERVICE}/drip`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ address }),
      // The free server sleeps when idle and can take a minute to wake.
      signal: AbortSignal.timeout(150_000),
    });
    const body = (await res.json().catch(() => ({}))) as { error?: string; funded?: boolean; amount?: string };
    if (!res.ok) throw new Error(body.error ?? `The gas drip answered ${res.status}.`);
    if (!body.funded) {
      set({ step: "done" });
      return true;
    }
    set({ step: "waiting", amount: body.amount });
    for (let i = 0; i < 20; i++) {
      if ((await client.getBalance({ address })) >= LOW_GAS) break;
      await sleep(2000);
    }
    set({ step: "done", amount: body.amount });
    // The "received" note fades after a while.
    setTimeout(() => {
      if (state.step === "done") set({ step: "idle" });
    }, 10_000);
    return true;
  } catch (e) {
    const msg = (e as Error).name === "TimeoutError" ? "The gas drip did not answer. Try again in a minute." : (e as Error).message.split(/\r?\n/)[0];
    set({ step: "error", error: msg });
    return false;
  }
}

/** The connected wallet's Sepolia ETH and the drip's progress. */
export function useGas() {
  const { address } = useAccount();
  const bal = useBalance({ address, chainId: sepolia.id, query: { enabled: Boolean(address), refetchInterval: 15_000 } });
  const drip = useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    () => state,
  );
  const balance = bal.data?.value;
  const ask = useCallback(async () => {
    if (!address) return false;
    const ok = await requestGas(address);
    await bal.refetch();
    return ok;
  }, [address, bal]);
  return {
    balance,
    eth: balance !== undefined ? Number(formatEther(balance)).toFixed(4) : null,
    low: balance !== undefined && balance < LOW_GAS,
    drip,
    ask,
    canDrip: Boolean(BOT_SERVICE),
  };
}
