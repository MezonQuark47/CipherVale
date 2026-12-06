// Phase alerts for a player who left the table's tab: a blinking tab title always, plus a system
// notification and a chime once they turn alerts on (needs a click: notification permission and audio).
import { useCallback, useEffect, useRef, useSyncExternalStore } from "react";
import { Phase, type GameView } from "./game";
import { sound } from "./sound";
import { chainNow } from "./clock";
import { every } from "./ticker";

const KEY = "cv:alerts";
const listeners = new Set<() => void>();
let enabled = (() => {
  try {
    return localStorage.getItem(KEY) === "on" && typeof Notification !== "undefined" && Notification.permission === "granted";
  } catch {
    return false;
  }
})();

export const alertsSupported = typeof Notification !== "undefined";

export function useAlertsEnabled() {
  const on = useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    () => enabled,
  );
  const toggle = useCallback(async () => {
    let next = !enabled;
    if (next) {
      sound.prime();
      if (alertsSupported && Notification.permission !== "granted") next = (await Notification.requestPermission()) === "granted";
    }
    enabled = next;
    try {
      localStorage.setItem(KEY, next ? "on" : "off");
    } catch {
      /* storage unavailable */
    }
    listeners.forEach((l) => l());
    return next;
  }, []);
  return { on, toggle, denied: alertsSupported && Notification.permission === "denied" };
}

/** What, if anything, this player should come back for. `null` when nothing needs them. */
export function callFor(game: GameView, me: number | null, acted: boolean, isHost: boolean): string | null {
  const alive = me !== null && ((game.aliveMask >> me) & 1) === 1;
  switch (game.phase) {
    case Phase.Lobby:
      return isHost && game.playerCount >= 5 ? "The table is full — begin the game" : null;
    case Phase.Night:
      return alive && !acted ? `Night ${game.round} — seal your action` : null;
    case Phase.Day:
      return alive && !acted ? `Day ${game.round} — cast your secret ballot` : null;
    case Phase.Ended:
      return me !== null ? (game.winner === 2 ? "The Shades prevail — see who they were" : "The village prevails — see who they were") : null;
    default:
      return null;
  }
}

/**
 * While the tab is hidden: blinks the title and, if enabled, notifies when the player is needed,
 * and once more when fewer than 20 seconds are left to act. Also keeps the table polling on a
 * worker timer, since hidden tabs throttle the normal one.
 */
export function useTabAlerts(opts: { game: GameView | undefined; me: number | null; acted: boolean; isHost: boolean; refetch: () => void }) {
  const { game, me, acted, isHost, refetch } = opts;
  const baseTitle = useRef(document.title);
  const lastCall = useRef<string | null>(null);
  const warned = useRef<string | null>(null);
  const blink = useRef<(() => void) | null>(null);
  const call = game ? callFor(game, me, acted, isHost) : null;
  const phaseKey = game ? `${game.id}:${game.phase}:${game.round}` : "";
  const deadline = game?.deadline ?? 0;
  const timed = game?.phase === Phase.Night || game?.phase === Phase.Day;
  // The worker clock below reads the latest state through refs.
  const refetchRef = useRef(refetch);
  const latest = useRef({ call, phaseKey, deadline, timed });
  useEffect(() => {
    refetchRef.current = refetch;
    latest.current = { call, phaseKey, deadline, timed };
  });

  const stopBlink = useCallback(() => {
    blink.current?.();
    blink.current = null;
    document.title = baseTitle.current;
  }, []);

  const raise = useCallback(
    (text: string, tag: string) => {
      if (!document.hidden) return;
      stopBlink();
      let on = false;
      blink.current = every(1200, () => {
        on = !on;
        document.title = on ? `● ${text}` : baseTitle.current;
      });
      document.title = `● ${text}`;
      if (!enabled) return;
      sound.chime();
      try {
        const n = new Notification("Ciphervale", { body: text, tag, icon: "/favicon.svg", requireInteraction: false });
        n.onclick = () => {
          window.focus();
          n.close();
        };
      } catch {
        /* notifications unavailable */
      }
    },
    [stopBlink],
  );

  // Coming back to the tab ends the blinking.
  useEffect(() => {
    const onVis = () => {
      if (!document.hidden) stopBlink();
    };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      document.removeEventListener("visibilitychange", onVis);
      stopBlink();
    };
  }, [stopBlink]);

  // Hidden tabs throttle timers: keep reading the table, and watch the deadline, on the worker clock.
  useEffect(
    () =>
      every(4000, () => {
        if (!document.hidden) return;
        refetchRef.current();
        const { call: c, phaseKey: k, deadline, timed } = latest.current;
        const left = deadline - chainNow();
        if (timed && c && left > 0 && left <= 20 && warned.current !== k) {
          warned.current = k;
          raise(`${left} seconds left — ${c.split(" — ")[1] ?? c}`, `cv-${k}-last`);
        }
      }),
    [raise],
  );

  useEffect(() => {
    if (call === lastCall.current) return;
    lastCall.current = call;
    if (call) raise(call, `cv-${phaseKey}`);
    else stopBlink();
  }, [call, phaseKey, raise, stopBlink]);
}
