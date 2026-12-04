import { useZamaSDK } from "@zama-fhe/react-sdk";
import { useCallback, useEffect, useRef, useState } from "react";
import { BrowserBotTable, createAndFundBots, storedBotKeys, type BotStatus } from "./browserBots";
import { Phase, type GameView } from "./game";

/**
 * Runs this table's browser bots while the page is open. Bots created earlier for this table
 * (remembered in this browser) resume automatically after a reload.
 */
export function useBrowserBots(gameId: bigint, game: GameView | undefined) {
  const sdk = useZamaSDK();
  const table = useRef<BrowserBotTable | null>(null);
  const [status, setStatus] = useState<BotStatus | null>(null);
  const [count, setCount] = useState(() => storedBotKeys(gameId).length);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const live = game !== undefined && game.phase !== Phase.Ended && game.phase !== Phase.Cancelled && game.phase !== Phase.None;

  const ensureRunning = useCallback(() => {
    const keys = storedBotKeys(gameId);
    if (!keys.length) return null;
    if (!table.current) {
      table.current = new BrowserBotTable(gameId, keys, sdk, setStatus);
      void table.current.play();
    }
    return table.current;
  }, [gameId, sdk]);

  // Resume bots for this table after a reload.
  useEffect(() => {
    if (live) ensureRunning();
  }, [live, ensureRunning]);

  // Stop when leaving the table.
  useEffect(
    () => () => {
      table.current?.stop();
      table.current = null;
    },
    [gameId],
  );

  const fill = useCallback(
    async (extra: number) => {
      setBusy(true);
      setError(null);
      try {
        setStatus({ line: "Creating bot wallets and fetching a little Sepolia gas…", at: Date.now() });
        const keys = await createAndFundBots(gameId, storedBotKeys(gameId).length + extra);
        setCount(keys.length);
        // Restart with the full set so new bots are included.
        table.current?.stop();
        table.current = null;
        const t = ensureRunning();
        await t?.join();
        setStatus({ line: "Bots are seated. They play from this tab: keep it open.", at: Date.now() });
      } catch (e) {
        setError((e as Error).message.split(/\r?\n/)[0]);
      } finally {
        setBusy(false);
      }
    },
    [gameId, ensureRunning],
  );

  return { count, status, busy, error, fill };
}
