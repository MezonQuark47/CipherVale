import { useEffect, useRef, useState } from "react";
import { EXPLORER } from "../../config";
import { Phase, ROLES, ROLE_TONE, type ChronicleEntry } from "../../lib/game";
import { sound } from "../../lib/sound";
import { RoleEmblem, Villager } from "./Avatar";
import { BloodMoon } from "./BloodMoon";
import { lookFor } from "./looks";

type Moment = {
  key: string;
  kind: "night" | "day" | "death" | "calm" | "dealt" | "end";
  title: string;
  sub: string;
  role?: number;
  tx?: string;
  /** A Shade kill: the seat that fell at night and the night it happened. */
  kill?: { seat: number; round: number };
};

function toMoment(e: ChronicleEntry, me: number | null, nameAt?: (seat: number) => string | undefined): Moment | null {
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
      const roleName = ROLES[role]?.name ?? "?";
      const nick = nameAt?.(s);
      return a.atNight
        ? s === me
          ? { key: e.key, kind: "death", role, kill: { seat: s, round: Number(a.round) }, title: "You were taken in the night", sub: `You were the ${roleName}. Your lantern is out; from now on you watch the living.` }
          : { key: e.key, kind: "death", role, kill: { seat: s, round: Number(a.round) }, title: `${nick ?? seatName(s)} was taken in the night`, sub: `${nick ? `Seat ${s + 1}. ` : ""}They were the ${roleName}.` }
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
const reducedMotion = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

export function Moments({
  entries,
  me,
  loaded,
  nameAt,
}: {
  entries: ChronicleEntry[];
  me: number | null;
  loaded: boolean;
  nameAt?: (seat: number) => string | undefined;
}) {
  const seen = useRef<Set<string> | null>(null);
  const [queue, setQueue] = useState<Moment[]>([]);
  const nameRef = useRef(nameAt);
  useEffect(() => {
    nameRef.current = nameAt;
  });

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
      const m = toMoment(e, me, nameRef.current);
      if (m) fresh.push(["PlayerDied", "NobodyDied", "GameEnded"].includes(e.kind) ? { ...m, tx: e.tx } : m);
    }
    // Syncing with an external stream (new chain events), which is what effects are for.
    // eslint-disable-next-line react/set-state-in-effect
    if (fresh.length) setQueue((q) => [...q, ...fresh]);
  }, [entries, me, loaded]);

  const current = queue[0];
  // A Shade kill gets the blood moon on every screen (it plays its own sound and ends itself).
  const bloodMoon = current?.kill !== undefined && current.role !== undefined && !reducedMotion();
  useEffect(() => {
    if (!current || bloodMoon) return;
    const cue = { night: "night", day: "day", death: "death", calm: "day", dealt: "reveal", end: current.role === 4 ? "jester" : "reveal" } as const;
    sound.play(cue[current.kind]);
    const t = setTimeout(() => setQueue((q) => q.slice(1)), current.kind === "death" || current.kind === "end" ? 4200 : 2800);
    return () => clearTimeout(t);
  }, [current, bloodMoon]);

  if (!current) return null;
  if (bloodMoon && current.kill && current.role !== undefined) {
    return (
      <BloodMoon
        key={current.key}
        seat={current.kill.seat}
        role={current.role}
        eyebrow={`Dawn · after night ${current.kill.round}`}
        title={current.title}
        sub={current.sub}
        tx={current.tx}
        onDone={() => setQueue((q) => q.slice(1))}
      />
    );
  }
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

/** The Oracle's answer, the moment it is decrypted: one seat, Shade or not. */
export function VisionReveal({
  round,
  name,
  who,
  shade,
  onClose,
}: {
  round: number;
  name: string;
  who?: string;
  shade: boolean;
  onClose: () => void;
}) {
  useEffect(() => {
    sound.play(shade ? "death" : "reveal");
    const key = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    addEventListener("keydown", key);
    return () => removeEventListener("keydown", key);
  }, [shade, onClose]);
  return (
    <div className="reveal vision-reveal" onClick={onClose}>
      <div className="reveal-stage" onClick={(e) => e.stopPropagation()}>
        <div className={`reveal-card quick tone-${shade ? "wax" : "moss"}`}>
          <p className="eyebrow">Your vision · night {round}</p>
          {who && (
            <span className="vision-figure">
              <Villager look={lookFor(who)} lit={!shade} size={92} />
            </span>
          )}
          <p className="vision-name">{name}</p>
          <h2>{shade ? "is a Shade" : "is not a Shade"}</h2>
          <p className="reveal-blurb">
            {shade
              ? "You found one of them. Only you know it: convince the village by day without giving yourself away."
              : "This soul walks in the light. Look elsewhere tomorrow night."}
          </p>
          <p className="fine">The contract answered in ciphertext. Only your wallet could decrypt it; nobody else will ever see it.</p>
          <button className="btn btn-ember" onClick={onClose}>
            Back to the night
          </button>
        </div>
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
