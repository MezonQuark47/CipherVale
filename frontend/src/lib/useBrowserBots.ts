import { useZamaSDK } from "@zama-fhe/react-sdk";
import { useCallback, useEffect, useRef, useState } from "react";
import { BrowserBotTable, createAndFundBots, storedBotKeys, wakeBotService, type BotStatus } from "./browserBots";
import { BOT_SERVICE } from "./bots";
import { Phase, type GameView } from "./game";

export type BotStep = "idle" | "waking" | "funding" | "seating" | "playing" | "error";

/**
 * Runs this table's browser bots while the page is open. Bots created earlier for this table
 * (remembered in this browser) resume after a reload: in the lobby they first take their seats.
 */
export function useBrowserBots(gameId: bigint, game: GameView | undefined) {
  const sdk = useZamaSDK();
  const table = useRef<BrowserBotTable | null>(null);
  const [status, setStatus] = useState<BotStatus | null>(null);
  const [count, setCount] = useState(() => storedBotKeys(gameId).length);
  const [step, setStep] = useState<BotStep>("idle");
  const [error, setError] = useState<string | null>(null);
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const resumed = useRef(false);
  const phase = game?.phase;
  const live = game !== undefined && phase !== Phase.Ended && phase !== Phase.Cancelled && phase !== Phase.None;
  const busy = step === "waking" || step === "funding" || step === "seating";

  const ensureRunning = useCallback(() => {
    const keys = storedBotKeys(gameId);
    if (!keys.length) return null;
    if (!table.current) {
      table.current = new BrowserBotTable(gameId, keys, sdk, setStatus);
      void table.current.play();
    }
    return table.current;
  }, [gameId, sdk]);

  const seat = useCallback(
    async (t: BrowserBotTable) => {
      setStep("seating");
      await t.join();
      setStatus({ line: "Bots are seated. They play from this tab: keep it open.", at: Date.now() });
      setStep("playing");
    },
    [],
  );

  // Wake the (free, sleeping) bot service as soon as an open table is on screen.
  useEffect(() => {
    if (phase === Phase.Lobby && BOT_SERVICE) void wakeBotService();
  }, [phase]);

  // Resume bots for this table after a reload; in the lobby, seat the ones that are not seated yet.
  useEffect(() => {
    if (!live) return;
    const t = ensureRunning();
    if (!t || resumed.current) return;
    resumed.current = true;
    if (phase === Phase.Lobby) {
      // Seating is async work against the chain; start it after this effect has finished.
      void Promise.resolve()
        .then(() => seat(t))
        .catch((e) => {
        setError((e as Error).message.split(/\r?\n/)[0]);
        setStep("error");
      });
    }
  }, [live, phase, ensureRunning, seat]);

  // Stop when leaving the table.
  useEffect(
    () => () => {
      table.current?.stop();
      table.current = null;
      resumed.current = false;
    },
    [gameId],
  );

  // Bots live in this tab: warn before closing it in the middle of a game.
  useEffect(() => {
    if (!count || !live) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    addEventListener("beforeunload", warn);
    return () => removeEventListener("beforeunload", warn);
  }, [count, live]);

  const fill = useCallback(
    async (extra: number) => {
      setError(null);
      setStartedAt(Date.now());
      try {
        const keys = await createAndFundBots(gameId, extra, (s) => setStep(s));
        setCount(keys.length);
        // Restart with the full set so new bots are included.
        table.current?.stop();
        table.current = null;
        resumed.current = true;
        const t = ensureRunning();
        if (t) await seat(t);
      } catch (e) {
        setError((e as Error).message.split(/\r?\n/)[0]);
        setStep("error");
      }
    },
    [gameId, ensureRunning, seat],
  );

  // Bots resumed mid-game are simply playing.
  const shown: BotStep = step === "idle" && count > 0 && live && phase !== Phase.Lobby ? "playing" : step;
  return { count, status, busy, step: shown, error, fill, startedAt };
}
