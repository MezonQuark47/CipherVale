import type { Address } from "viem";
import { NO_SEAT, Phase, ROLES, ROLE_TONE, aliveSeats, hasActed, isAlive, shortAddr, type GameView } from "../../lib/game";
import type { TalkMessage } from "../../lib/talk";
import { Grave, RoleEmblem, Villager } from "./Avatar";
import { lookFor } from "./looks";
import { seatPosition } from "./layout";
import { Scene } from "./Scene";

type Secrets = { role: number | null; mask: number; visions: Record<number, { seat: number; shade: boolean | null }> };

const BUBBLE_SECONDS = 9;

/** What the player's chosen target means this phase, shown above the target's head. */
function intentFor(phase: number, role: number | null): { glyph: string; label: string; tone: string } {
  if (phase === Phase.Day) return { glyph: "⚖", label: "your ballot", tone: "wax" };
  switch (role) {
    case 1:
      return { glyph: "☾", label: "marked", tone: "wax" };
    case 2:
      return { glyph: "◉", label: "inspect", tone: "frost" };
    case 3:
      return { glyph: "⛨", label: "shield", tone: "moss" };
    default:
      return { glyph: "✦", label: "vigil", tone: "bone" };
  }
}

export function Village(props: {
  game: GameView;
  players: Address[];
  revealed: number[];
  me: number | null;
  secrets: Secrets;
  selected: number | null;
  onSelect: (s: number | null) => void;
  selectable: boolean;
  now: number;
  talk: TalkMessage[];
  /** Seat the player may not pick (the Warden's shield from last night). */
  blocked?: number | null;
  /** Optional nickname lookup. */
  nameOf?: (address?: string) => string | undefined;
}) {
  const { game, players, revealed, me, secrets, selected, onSelect, selectable, now, talk, blocked, nameOf } = props;
  const lobby = game.phase === Phase.Lobby;
  const count = lobby ? game.maxPlayers : game.playerCount;
  const night = game.phase === Phase.Night || game.phase === Phase.NightReveal;
  const timed = game.phase === Phase.Night || game.phase === Phase.Day;
  const total = game.phase === Phase.Night ? game.nightSeconds : game.daySeconds;
  const alive = aliveSeats(game);
  const sealed = alive.filter((s) => hasActed(game, s)).length;
  const kinMask = secrets.role === 1 ? secrets.mask : 0;
  const visions = new Map(Object.values(secrets.visions).filter((v) => v.shade !== null).map((v) => [v.seat, v.shade]));
  const intent = intentFor(game.phase, secrets.role);

  // Latest message per seat, shown as a speech bubble for a few seconds.
  const bubbles = new Map<number, string>();
  for (const m of talk) if (now - m.at < BUBBLE_SECONDS && !m.text.startsWith("::")) bubbles.set(m.seat, m.text);

  return (
    <Scene night={night} timerFraction={timed && total ? (game.deadline - now) / total : undefined}>
      <div className="hearth-label">
        {timed && (
          <span>
            {sealed}/{alive.length} sealed
          </span>
        )}
        {lobby && <span>{game.playerCount} gathered</span>}
      </div>

      {Array.from({ length: count }, (_, s) => {
        const pos = seatPosition(s, count);
        const empty = s >= game.playerCount;
        const dead = !empty && !lobby && !isAlive(game, s);
        const role = revealed[s] !== undefined && revealed[s] !== NO_SEAT ? revealed[s] : null;
        const isMe = s === me;
        const kin = (kinMask & (1 << s)) !== 0 && !isMe;
        const vision = visions.get(s);
        const lit = !empty && !dead && timed && hasActed(game, s);
        const isBlocked = blocked !== null && blocked !== undefined && blocked === s && !dead;
        const pickable = selectable && !empty && !dead && !isBlocked;
        const bubble = bubbles.get(s);

        const classes = [
          "actor",
          empty && "is-empty",
          dead && "is-dead",
          isMe && "is-me",
          kin && "is-kin",
          pickable && "is-pickable",
          selected === s && "is-selected",
        ]
          .filter(Boolean)
          .join(" ");

        return (
          <button
            key={s}
            className={classes}
            style={{ left: `${pos.left}%`, top: `${pos.top}%`, zIndex: Math.round(pos.depth), animationDelay: `${s * 70}ms` }}
            disabled={!pickable}
            onClick={() => onSelect(selected === s ? null : s)}
            title={empty ? "Empty seat" : players[s]}
          >
            {bubble && !dead && <span className="bubble">{bubble}</span>}
            {selected === s && (
              <span className={`intent tone-${intent.tone}`}>
                <b>{intent.glyph}</b> {intent.label}
              </span>
            )}
            <span className="actor-ring" />
            {empty ? (
              <span className="actor-empty">empty</span>
            ) : dead ? (
              <Grave role={role} size={84} />
            ) : (
              <Villager look={lookFor(players[s])} lit={lit} size={84} />
            )}
            {!empty && (
              <span className="plate">
                <b>{s + 1}</b> {isMe ? "You" : (nameOf?.(players[s]) ?? shortAddr(players[s]))}
                {role !== null && <em className={`tone-${ROLE_TONE[role] ?? "bone"}`}>{ROLES[role].name}</em>}
              </span>
            )}
            {kin && <span className="badge kin">kin</span>}
            {isBlocked && <span className="badge rested">shielded last night</span>}
            {vision !== undefined && role === null && <span className={`badge ${vision ? "shade" : "clear"}`}>{vision ? "Shade" : "clear"}</span>}
            {dead && s === game.lastVictim && <span className="badge fell">fell</span>}
            {dead && s === game.lastBanished && <span className="badge fell">banished</span>}
          </button>
        );
      })}
    </Scene>
  );
}

export { RoleEmblem };
