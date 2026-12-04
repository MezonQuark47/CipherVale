// Copy of bots/src/brain.ts (same heuristics for server and browser bots).
// Simple heuristics. A bot only uses information its own wallet can decrypt
// (its role, its fellow-Shade mask if it is a Shade, its own Oracle insights)
// plus public information (deaths, revealed roles, table talk).

import { keccak256, encodePacked } from "viem";

export const VILLAGER = 0;
export const SHADE = 1;
export const ORACLE = 2;
export const WARDEN = 3;
export const JESTER = 4;
export const ROLE_NAMES = ["Villager", "Shade", "Oracle", "Warden", "Jester"];
export const ABSTAIN = 254;

export type Memory = {
  role: number;
  shadeMask: number; // non-zero only for Shades
  inspected: Map<number, boolean>; // Oracle: seat -> is Shade
  lastInspect?: { round: number; seat: number };
  suspicion: Map<number, number>; // seat -> how often others accused it
  lastGuard?: { round: number; seat: number }; // Warden: last shield (cannot repeat two nights in a row)
};

export function newMemory(): Memory {
  return { role: -1, shadeMask: 0, inspected: new Map(), suspicion: new Map() };
}

/** Deterministic pseudo-random pick so Shade bots agree on the same victim. */
function pick<T>(items: T[], ...seed: (number | bigint)[]): T {
  const h = keccak256(encodePacked(seed.map(() => "uint256"), seed.map((s) => BigInt(s))));
  return items[Number(BigInt(h) % BigInt(items.length))];
}

export function nightTarget(m: Memory, me: number, alive: number[], gameId: bigint, round: number): number {
  const others = alive.filter((s) => s !== me);
  switch (m.role) {
    case SHADE: {
      const prey = alive.filter((s) => !(m.shadeMask & (1 << s)));
      // Kill the Oracle-looking player first: whoever is most trusted (least suspected).
      return pick(prey, gameId, round, 0xdead);
    }
    case WARDEN: {
      // The contract ignores a shield on the same seat as last night, so never repeat it.
      const banned = m.lastGuard && m.lastGuard.round === round - 1 ? m.lastGuard.seat : -1;
      const choices = alive.filter((s) => s !== banned);
      const seat = choices.includes(me) && Math.random() < 0.35 ? me : pick(choices.filter((s) => s !== me).length ? choices.filter((s) => s !== me) : choices, gameId, round, me, Date.now());
      if (!m.lastGuard || m.lastGuard.round !== round) m.lastGuard = { round, seat };
      return m.lastGuard.seat;
    }
    case ORACLE: {
      const unknown = others.filter((s) => !m.inspected.has(s));
      return pick(unknown.length ? unknown : others, gameId, round, me);
    }
    default:
      // Villagers' targets are ignored by the contract; send a plausible-looking one.
      return pick(others, gameId, round, me, 7);
  }
}

/**
 * Seats the Oracle knows are Shades: inspected as Shade, or deduced when the number of
 * uninspected living seats equals the number of Shades still alive (public information).
 */
export function oracleKnownShades(m: Memory, me: number, alive: number[], aliveShades: number): number[] {
  const others = alive.filter((s) => s !== me);
  const seen = others.filter((s) => m.inspected.get(s) === true);
  const unknown = others.filter((s) => !m.inspected.has(s));
  if (seen.length < aliveShades && unknown.length > 0 && unknown.length === aliveShades - seen.length) {
    return [...seen, ...unknown];
  }
  return seen;
}

export function dayVote(m: Memory, me: number, alive: number[], gameId: bigint, round: number, aliveShades = 1): number {
  const others = alive.filter((s) => s !== me);
  // The Jester wants to be banished: vote for itself, or stir the pot elsewhere.
  if (m.role === JESTER) return Math.random() < 0.6 ? me : pick(others, gameId, round, me, 21);
  if (m.role === ORACLE) {
    const known = oracleKnownShades(m, me, alive, aliveShades)[0];
    if (known !== undefined) return known;
  }
  if (m.role === SHADE) {
    const prey = others.filter((s) => !(m.shadeMask & (1 << s)));
    return mostSuspected(m, prey) ?? pick(prey, gameId, round, me, 3);
  }
  const cleared = others.filter((s) => m.inspected.get(s) !== false);
  return mostSuspected(m, cleared) ?? (Math.random() < 0.15 ? ABSTAIN : pick(cleared, gameId, round, me, 5));
}

function mostSuspected(m: Memory, candidates: number[]): number | undefined {
  let best: number | undefined;
  let score = 0;
  for (const s of candidates) {
    const v = m.suspicion.get(s) ?? 0;
    if (v > score) [best, score] = [s, v];
  }
  return best;
}

/** Table talk. Bots never reveal private information except the Oracle's (that is the Oracle's choice). */
export function dayLine(
  m: Memory,
  me: number,
  alive: number[],
  victim: number | null,
  gameId: bigint,
  round: number,
  aliveShades = 1,
) {
  const others = alive.filter((s) => s !== me);
  if (m.role === JESTER) {
    const jesterLines = [
      "Maybe I am a Shade. Maybe I'm not. Vote and find out.",
      "I was out walking last night. Alone. Make of that what you will.",
      "If you are so sure, banish me. Go on.",
      `Seat ${pick(others, gameId, round, me, 31) + 1} is lying, but you will never believe me.`,
    ];
    return pick(jesterLines, gameId, round, me, 37);
  }
  if (m.role === ORACLE) {
    const shade = oracleKnownShades(m, me, alive, aliveShades)[0];
    if (shade !== undefined) {
      return m.inspected.get(shade) === true
        ? `I have seen the dark in seat ${shade + 1}. Banish them.`
        : `Everyone else I looked at was clean. It has to be seat ${shade + 1}.`;
    }
    const clear = [...m.inspected.entries()].find(([s, v]) => !v && alive.includes(s));
    if (clear) return `Seat ${clear[0] + 1} is clean, I am certain of it.`;
  }
  const target = m.role === SHADE ? others.filter((s) => !(m.shadeMask & (1 << s))) : others;
  const accused = pick(target, gameId, round, me, 11);
  const lines = [
    `Seat ${accused + 1} has been very quiet. Too quiet.`,
    `I don't trust seat ${accused + 1}.`,
    victim !== null ? `Seat ${victim + 1} was onto something. Who gains from that?` : `Nobody fell last night. The Warden is with us.`,
    `My vote leans toward seat ${accused + 1}.`,
    `Let's not rush. But seat ${accused + 1} worries me.`,
  ];
  return pick(lines, gameId, round, me, 13);
}

/** Parse "seat N" mentions from table talk to build suspicion. */
export function absorbTalk(m: Memory, speaker: number, text: string) {
  // "seat 3", "#3", or a bare "3 is sus" all count as a mention of seat 3.
  const match = /(?:seat\s*|#)?\b([1-8])\b/i.exec(text);
  if (!match) return;
  const seat = Number(match[1]) - 1;
  if (seat === speaker) return;
  const clean = /clean|trust him|trust her|certain of it/i.test(text) && !/don't trust/i.test(text);
  m.suspicion.set(seat, (m.suspicion.get(seat) ?? 0) + (clean ? -2 : 1));
}
