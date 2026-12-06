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

export const filterTables = (rows: LobbyRow[], f: TableFilter) =>
  rows.filter((g) => g.phase !== Phase.Cancelled && (f === "all" || (f === "open" ? g.phase === Phase.Lobby : f === "ended" ? g.phase === Phase.Ended : g.phase > Phase.Lobby && g.phase < Phase.Ended)));

