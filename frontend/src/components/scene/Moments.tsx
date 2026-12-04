import { useEffect, useRef, useState } from "react";
import { EXPLORER } from "../../config";
import { Phase, ROLES, ROLE_TONE, type ChronicleEntry } from "../../lib/game";
import { sound } from "../../lib/sound";
import { RoleEmblem } from "./Avatar";

type Moment = { key: string; kind: "night" | "day" | "death" | "calm" | "dealt" | "end"; title: string; sub: string; role?: number; tx?: string };

function toMoment(e: ChronicleEntry, me: number | null): Moment | null {
  const a = e.args;
  const seatName = (s: number) => (s === me ? "You" : `Seat ${s + 1}`);
  switch (e.kind) {
    case "RolesDealt":
      return { key: e.key, kind: "dealt", title: "The roles are dealt", sub: "Drawn in the dark by the contract itself. Break your seal to learn yours." };
    case "PhaseChanged": {
      const p = Number(a.phase);
      if (p === Phase.Night) return { key: e.key, kind: "night", title: `Night ${Number(a.round)} falls`, sub: "Every soul seals one action. The Shades are walking." };
      if (p === Phase.Day) return { key: e.key, kind: "day", title: `Day ${Number(a.round)}`, sub: "Speak in the open. Vote in secret." };
      return null;
    }
    case "PlayerDied": {
      const s = Number(a.seat);
      const role = Number(a.role);
      if (!a.atNight && role === 4) {
        return { key: e.key, kind: "end", role, title: `The village banished ${seatName(s).toLowerCase()}…`, sub: "…and the Jester laughs last. They wanted this. The Jester wins; the game goes on." };
      }
      return a.atNight
        ? { key: e.key, kind: "death", role, title: `${seatName(s)} ${s === me ? "were" : "was"} taken in the night`, sub: `They were the ${ROLES[role]?.name ?? "?"}.` }
        : { key: e.key, kind: "death", role, title: `The village banished ${seatName(s).toLowerCase()}`, sub: `They were the ${ROLES[role]?.name ?? "?"}.` };
    }
    case "NobodyDied":
      return a.atNight
        ? { key: e.key, kind: "calm", title: "Nobody fell tonight", sub: "Either the Shades held back, or the Warden stood guard." }
        : { key: e.key, kind: "calm", title: "The vote is split", sub: "Nobody is banished today." };
    case "GameEnded":
      return Number(a.winner) === 2
        ? { key: e.key, kind: "end", role: 1, title: "The Shades prevail", sub: "They now outnumber the living." }
        : { key: e.key, kind: "end", role: 0, title: "The village prevails", sub: "The last Shade is gone." };
    default:
      return null;
  }
}

/** Full-screen story beats for things that just happened (never replays history on load). */
export function Moments({ entries, me, loaded }: { entries: ChronicleEntry[]; me: number | null; loaded: boolean }) {
  const seen = useRef<Set<string> | null>(null);
  const [queue, setQueue] = useState<Moment[]>([]);

  useEffect(() => {
    if (!loaded) return;
    // The first loaded snapshot is history: remember it without replaying it.
    if (seen.current === null) {
      seen.current = new Set(entries.map((e) => e.key));
      return;
    }
    const fresh: Moment[] = [];
    for (const e of entries) {
      if (seen.current.has(e.key)) continue;
      seen.current.add(e.key);
      const m = toMoment(e, me);
      if (m) fresh.push(["PlayerDied", "NobodyDied", "GameEnded"].includes(e.kind) ? { ...m, tx: e.tx } : m);
    }
    // Syncing with an external stream (new chain events), which is what effects are for.
    // eslint-disable-next-line react/set-state-in-effect
    if (fresh.length) setQueue((q) => [...q, ...fresh]);
  }, [entries, me, loaded]);

  const current = queue[0];
  useEffect(() => {
    if (!current) return;
    const cue = { night: "night", day: "day", death: "death", calm: "day", dealt: "reveal", end: current.role === 4 ? "jester" : "reveal" } as const;
    sound.play(cue[current.kind]);
    const t = setTimeout(() => setQueue((q) => q.slice(1)), current.kind === "death" || current.kind === "end" ? 4200 : 2800);
    return () => clearTimeout(t);
  }, [current]);

  if (!current) return null;
  return (
    <div className={`moment moment-${current.kind}`} onClick={() => setQueue((q) => q.slice(1))} role="status">
      <div className="moment-inner" key={current.key}>
        {current.role !== undefined && (
          <div className="moment-emblem">
            <RoleEmblem role={current.role} size={110} />
          </div>
        )}
        {current.kind === "night" && <div className="moment-glyph">☾</div>}
        {current.kind === "day" && <div className="moment-glyph sun">☼</div>}
        <h2>{current.title}</h2>
        <p>{current.sub}</p>
        {current.tx && (
          <div className="ll-proof">
            <span>✓ KMS signatures checked onchain</span>
            <span>FHE.checkSignatures</span>
            <a href={`${EXPLORER}/tx/${current.tx}`} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()}>
              tx {current.tx.slice(0, 8)}… ↗
            </a>
          </div>
        )}
      </div>
    </div>
  );
}

/** The first time a player breaks their seal: the wax splits and the role card turns over. */
export function RoleReveal({ storageKey, role, onClose }: { storageKey: string; role: number | null; onClose?: () => void }) {
  // Shown once per table and wallet: remembered in sessionStorage, read once when the table opens.
  const [seenBefore] = useState(() => {
    try {
      return sessionStorage.getItem(storageKey) !== null;
    } catch {
      return false;
    }
  });
  const [dismissed, setDismissed] = useState(false);
  const open = role !== null && !seenBefore && !dismissed;

  if (!open || role === null) return null;
  const r = ROLES[role];
  const close = () => {
    try {
      sessionStorage.setItem(storageKey, "1");
    } catch {
      /* storage unavailable */
    }
    setDismissed(true);
    onClose?.();
  };
  return (
    <div className="reveal" onClick={close}>
      <div className="reveal-stage" onClick={(e) => e.stopPropagation()}>
        <div className="reveal-wax left" />
        <div className="reveal-wax right" />
        <div className={`reveal-card tone-${ROLE_TONE[role] ?? "bone"}`}>
          <p className="eyebrow">You are</p>
          <RoleEmblem role={role} size={120} />
          <h2>{r.name}</h2>
          <p className="reveal-team">{r.team}</p>
          <p className="reveal-blurb">{r.blurb}</p>
          <p className="fine">Only your wallet could open this. To everyone else it is still sealed.</p>
          <button className="btn btn-ember" onClick={close}>
            Take your place
          </button>
        </div>
      </div>
    </div>
  );
}
