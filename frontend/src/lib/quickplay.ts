// "Play now": one click opens a free five-seat table, the table page fills it with four browser
// bots and then asks the host (the player) to begin. Two wallet prompts in total: open and begin.
import { useCallback, useState } from "react";
import { parseEventLogs, type Address } from "viem";
import { useAccount, usePublicClient } from "wagmi";
import { GAME, GAME_ABI } from "../config";
import { useGameTx } from "./game";
import { LOW_GAS, requestGas } from "./gas";

export const QUICK = { seats: 5, night: 90, day: 150, bots: 4 } as const;
const ZERO: Address = "0x0000000000000000000000000000000000000000";

/** fill: bots still need seats · begin: waiting to deal the roles · done: nothing left to automate */
export type QuickStage = "fill" | "begin" | "done";
const key = (id: bigint) => `cv:quick:${GAME}:${id}`;

export function readQuickStage(id: bigint): QuickStage | null {
  try {
    return sessionStorage.getItem(key(id)) as QuickStage | null;
  } catch {
    return null;
  }
}

/** `seats`: how many souls to seat before beginning (Play now: 5; a rematch: as many as last time). */
export function writeQuickStage(id: bigint, stage: QuickStage, seats?: number) {
  try {
    sessionStorage.setItem(key(id), stage);
    if (seats) sessionStorage.setItem(`${key(id)}:seats`, String(seats));
  } catch {
    /* storage unavailable: the player finishes by hand */
  }
}

function readQuickSeats(id: bigint): number {
  try {
    const n = Number(sessionStorage.getItem(`${key(id)}:seats`));
    return n >= 5 && n <= 8 ? n : QUICK.seats;
  } catch {
    return QUICK.seats;
  }
}

/** The table page's view of a quick-play table. */
export function useQuickStage(id: bigint) {
  const [stage, setStage] = useState(() => readQuickStage(id));
  const [seats] = useState(() => readQuickSeats(id));
  const set = useCallback(
    (s: QuickStage) => {
      writeQuickStage(id, s);
      setStage(s);
    },
    [id],
  );
  return { stage, set, seats };
}

/** The "Play now" button's work: gas if needed, then open the table and go there. */
export function useQuickPlay(open: (id: bigint) => void) {
  const { address, isConnected } = useAccount();
  const client = usePublicClient();
  const tx = useGameTx();
  const [gasStep, setGasStep] = useState(false);

  const start = useCallback(async () => {
    if (!isConnected || !address) {
      dispatchEvent(new Event("ll:connect"));
      return;
    }
    if (client && (await client.getBalance({ address })) < LOW_GAS) {
      setGasStep(true);
      // If the drip fails the wallet may still hold enough to open a table; the wallet will tell.
      await requestGas(address);
      setGasStep(false);
    }
    const hash = await tx.send("createGame", [QUICK.seats, QUICK.night, QUICK.day, ZERO, 0n, false]);
    if (!hash || !client) return;
    // Take the id from the receipt; a load-balanced RPC may still serve stale state right after mining.
    const receipt = await client.getTransactionReceipt({ hash });
    const [created] = parseEventLogs({ abi: GAME_ABI, logs: receipt.logs, eventName: "GameCreated" }) as unknown as { args: { gameId: bigint } }[];
    writeQuickStage(created.args.gameId, "fill");
    open(created.args.gameId);
  }, [address, client, isConnected, open, tx]);

  return { start, tx, gasStep, busy: gasStep || tx.busy, isConnected };
}
