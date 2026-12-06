// Private reads on the other players (who you suspect, who you trust), kept only in this browser,
// plus quick callouts that say a read out loud in table talk.
import { useCallback, useState } from "react";
import { GAME } from "../config";

export type Read = "suspect" | "trusted";
export type ReadMarks = Record<number, Read>;

function load(key: string): ReadMarks {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "{}") as ReadMarks;
  } catch {
    return {};
  }
}

function save(key: string, marks: ReadMarks) {
  try {
    localStorage.setItem(key, JSON.stringify(marks));
  } catch {
    /* storage unavailable: marks last until the page closes */
  }
}

export function useReads(gameId: bigint, address?: string) {
  const key = `cv:reads:${GAME}:${gameId}:${(address ?? "watcher").toLowerCase()}`;
  const [state, setState] = useState(() => ({ key, marks: load(key) }));
  const marks = state.key === key ? state.marks : load(key);
  const mark = useCallback(
    (seat: number, read: Read | null) =>
      setState((prev) => {
        const next = { ...(prev.key === key ? prev.marks : load(key)) };
        if (read) next[seat] = read;
        else delete next[seat];
        save(key, next);
        return { key, marks: next };
      }),
    [key],
  );
  return { marks, mark };
}

export type Callout = "accuse" | "vouch" | "ask";

// "seat N" comes first in every line: that is the mention bots (and people) pick up.
const LINES: Record<Callout, (n: number) => string[]> = {
  accuse: (n) => [`I accuse seat ${n}. Something about them is wrong.`, `Seat ${n} is a Shade, I would bet my lantern on it.`, `My ballot goes to seat ${n}.`],
  vouch: (n) => [`Seat ${n} is clean, I would stake my lantern on it.`, `Leave seat ${n} alone. They are clean.`],
  ask: (n) => [`Seat ${n}, where were you last night?`, `Seat ${n}, you have gone quiet. Explain yourself.`, `Seat ${n}, who gets your ballot, and why?`],
};

export function calloutLine(kind: Callout, seat: number) {
  const lines = LINES[kind](seat + 1);
  return lines[Math.floor(Math.random() * lines.length)];
}
