import { chainNow } from "./clock";
import { Phase, type LobbyRow } from "./game";

export const PHASE_LABEL: Record<number, string> = {
  [Phase.Lobby]: "open",
  [Phase.Night]: "night",
  [Phase.NightReveal]: "dawn",
  [Phase.Day]: "day",
  [Phase.DayReveal]: "verdict",
  [Phase.FinalReveal]: "unmasking",
  [Phase.Ended]: "ended",
  [Phase.Cancelled]: "cancelled",
};

export type TableFilter = "open" | "live" | "ended" | "all";

/** A game whose phase ran out long ago and nobody moved it on, or a table never started: everyone left. */
const STALL_SECONDS = 30 * 60;
// Reveal phases carry no deadline. A live game passes through them in a minute, so one is only
// counted as alive if this page saw it in a timed phase (night or day) recently.
const seenTimed = new Map<string, number>();
// A table still gathering players after this long was left by its host: nobody will deal the roles.
const ABANDONED_LOBBY_SECONDS = 6 * 3600;
export const isStalled = (g: LobbyRow, now = chainNow()) => {
  if (g.phase === Phase.Lobby) return g.age > ABANDONED_LOBBY_SECONDS;
  if (g.phase < Phase.Lobby || g.phase >= Phase.Ended) return false;
  const id = g.id.toString();
  if (g.deadline > 0) {
    if (now - g.deadline <= STALL_SECONDS) seenTimed.set(id, now);
    return now - g.deadline > STALL_SECONDS;
  }
  return now - (seenTimed.get(id) ?? 0) > STALL_SECONDS;
};

/** Cancelled and abandoned games are left out of every list; their pages still open by link. */
export const filterTables = (rows: LobbyRow[], f: TableFilter) =>
  rows.filter(
    (g) =>
      g.phase !== Phase.Cancelled &&
      !isStalled(g) &&
      (f === "all" || (f === "open" ? g.phase === Phase.Lobby : f === "ended" ? g.phase === Phase.Ended : g.phase > Phase.Lobby && g.phase < Phase.Ended)),
  );
