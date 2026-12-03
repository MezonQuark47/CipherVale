import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Address, Hex } from "viem";
import { useAccount, usePublicClient } from "wagmi";
import { EXPLORER, GAME, GAME_ABI } from "../config";
import {
  ABSTAIN,
  NIGHT_VERB,
  NO_SEAT,
  Phase,
  ROLES,
  STEP_LABEL,
  aliveSeats,
  formatVale,
  hasActed,
  isAlive,
  joinData,
  shortAddr,
  useChronicle,
  useFhe,
  useGame,
  useGameTx,
  useNow,
  type ChronicleEntry,
  type GameView,
} from "../lib/game";
import { useTableTalk } from "../lib/talk";
import { WaxSeal } from "./Seal";

type Secrets = { role: number | null; mask: number; visions: Record<number, { seat: number; shade: boolean | null }> };

export function Table({ id, back }: { id: bigint; back: () => void }) {
  const { address } = useAccount();
  const { game, players, revealed, pending, mySeat, refetch } = useGame(id);
  const chronicle = useChronicle(id);
  const now = useNow();
  const [selected, setSelected] = useState<number | null>(null);
  const secrets = useSecrets(id, mySeat, game);

  useEffect(() => {
    setSelected(null);
  }, [game?.phase, game?.round]);

  if (!game) return <main className="table-screen loading">Lighting the candles…</main>;
  if (game.phase === Phase.None) {
    return (
      <main className="table-screen">
        <p className="notice">Table #{id.toString()} does not exist.</p>
        <button className="btn btn-ghost" onClick={back}>
          Back to tables
        </button>
      </main>
    );
  }

  const me = mySeat;
  const amAlive = me !== null && isAlive(game, me);

  return (
    <main className="table-screen">
      <PhaseBanner game={game} now={now} />
      <div className="table-layout">
        <section className="circle-wrap">
          <Circle
            game={game}
            players={players}
            revealed={revealed}
            me={me}
            me_addr={address}
            secrets={secrets.state}
            selected={selected}
            onSelect={setSelected}
            now={now}
            selectable={canChoose(game, me, secrets.state.role)}
          />
        </section>
        <aside className="side">
          {me !== null && game.phase !== Phase.Lobby && <SealPanel game={game} me={me} secrets={secrets} players={players} />}
          <ActionPanel
            game={game}
            me={me}
            amAlive={amAlive}
            role={secrets.state.role}
            selected={selected}
            setSelected={setSelected}
            pending={pending}
            now={now}
            refetch={() => {
              void refetch();
              void chronicle.refetch();
            }}
            onSealedVision={secrets.rememberInspect}
            revealed={revealed}
          />
          <TableTalk game={game} me={me} />
        </aside>
      </div>
      {(game.phase === Phase.Ended || game.phase === Phase.FinalReveal) && (
        <Unmasking game={game} players={players} revealed={revealed} chronicle={chronicle.data ?? []} />
      )}
      <Chronicle game={game} entries={chronicle.data ?? []} me={me} />
    </main>
  );
}

function canChoose(g: GameView, me: number | null, role: number | null) {
  if (me === null || !isAlive(g, me) || hasActed(g, me)) return false;
  if (g.phase === Phase.Night) return role !== null;
  return g.phase === Phase.Day;
}

// ---------------------------------------------------------------------------------------------
// Private state: role, Shade kin, Oracle visions
// ---------------------------------------------------------------------------------------------

function useSecrets(id: bigint, me: number | null, game: GameView | undefined) {
  const { address } = useAccount();
  const client = usePublicClient();
  const { sdk, userDecrypt } = useFhe();
  const [state, setState] = useState<Secrets>({ role: null, mask: 0, visions: {} });
  const [unsealing, setUnsealing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const tried = useRef(false);
  const storeKey = `cv:${GAME}:${id}:${address}`;

  const unseal = useCallback(async () => {
    if (me === null || !client) return;
    setUnsealing(true);
    setError(null);
    try {
      const read = (fn: string) =>
        client.readContract({ address: GAME, abi: GAME_ABI, functionName: fn, args: [id, me] }) as Promise<Hex>;
      const [roleH, maskH] = await Promise.all([read("roleHandle"), read("shadeMaskHandle")]);
      const out = await userDecrypt(GAME, [roleH, maskH]);
      setState((s) => ({ ...s, role: Number(out[roleH]), mask: Number(out[maskH] ?? 0) }));
    } catch (e) {
      console.error(e);
      setError("The seal would not break. Sign the decryption permit in your wallet.");
    } finally {
      setUnsealing(false);
    }
  }, [client, id, me, userDecrypt]);

  // If this wallet already holds a decryption permit, break the seal without a prompt.
  useEffect(() => {
    if (tried.current || me === null || !game || game.phase < Phase.Night) return;
    tried.current = true;
    sdk.permits
      .hasPermit([GAME])
      .then((ok) => {
        if (ok) void unseal();
      })
      .catch(() => undefined);
  }, [me, game, sdk, unseal]);

  // Oracle visions: we remember which seat was inspected each night (locally), the answer is decrypted from chain.
  const rememberInspect = useCallback(
    (round: number, seat: number) => {
      try {
        localStorage.setItem(`${storeKey}:inspect:${round}`, String(seat));
      } catch {
        /* storage unavailable */
      }
      setState((s) => ({ ...s, visions: { ...s.visions, [round]: { seat, shade: null } } }));
    },
    [storeKey],
  );

  const readVision = useCallback(
    async (round: number) => {
      if (me === null || !client) return;
      let seat = state.visions[round]?.seat;
      if (seat === undefined) {
        try {
          const v = localStorage.getItem(`${storeKey}:inspect:${round}`);
          if (v !== null) seat = Number(v);
        } catch {
          /* ignore */
        }
      }
      const h = (await client.readContract({
        address: GAME,
        abi: GAME_ABI,
        functionName: "insightHandle",
        args: [id, round, me],
      })) as Hex;
      const out = await userDecrypt(GAME, [h]);
      const v = out[h];
      setState((s) => ({ ...s, visions: { ...s.visions, [round]: { seat: seat ?? NO_SEAT, shade: v === true || v === 1n } } }));
    },
    [client, id, me, state.visions, storeKey, userDecrypt],
  );

  return { state, unseal, unsealing, error, rememberInspect, readVision };
}

// ---------------------------------------------------------------------------------------------
// Banner
// ---------------------------------------------------------------------------------------------

function phaseCopy(g: GameView): [string, string] {
  switch (g.phase) {
    case Phase.Lobby:
      return ["The table gathers", `${g.playerCount} of ${g.maxPlayers} seats taken · the host begins when at least 5 are seated`];
    case Phase.Night:
      return [`Night ${g.round}`, "The Shades walk. Every living soul seals one action."];
    case Phase.NightReveal:
      return ["Dawn", "The night is over. Its verdict waits to be unsealed."];
    case Phase.Day:
      return [`Day ${g.round}`, "Speak in the open. Vote in secret."];
    case Phase.DayReveal:
      return ["The vote is sealed", "Unseal the verdict to learn who the village banished."];
    case Phase.FinalReveal:
      return [g.winner === 2 ? "The Shades prevail" : "The village prevails", "Unseal every role to audit the game."];
    case Phase.Ended:
      return [g.winner === 2 ? "The Shades prevail" : "The village prevails", "Every role has been unsealed and verified onchain."];
    case Phase.Cancelled:
      return ["Cancelled", "The host closed this table."];
    default:
      return ["", ""];
  }
}

function PhaseBanner({ game, now }: { game: GameView; now: number }) {
  const [title, sub] = phaseCopy(game);
  const night = game.phase === Phase.Night || game.phase === Phase.NightReveal;
  const timed = game.phase === Phase.Night || game.phase === Phase.Day;
  const left = Math.max(0, game.deadline - now);
  return (
    <div className={`banner ${night ? "is-night" : ""}`}>
      <div>
        <p className="eyebrow">
          Table #{game.id.toString()}
          {game.entryFee > 0n && ` · ${formatVale(game.entryFee)} VALE entry`}
        </p>
        <h1 className="banner-title">{title}</h1>
        <p className="banner-sub">{sub}</p>
      </div>
      {timed && (
        <div className={`clock ${left === 0 ? "is-over" : ""}`}>
          <span className="clock-num mono">
            {Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")}
          </span>
          <span className="clock-label">{left === 0 ? "time is up" : "remaining"}</span>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// The circle of seats
// ---------------------------------------------------------------------------------------------

function Circle(props: {
  game: GameView;
  players: Address[];
  revealed: number[];
  me: number | null;
  me_addr?: Address;
  secrets: Secrets;
  selected: number | null;
  onSelect: (s: number | null) => void;
  now: number;
  selectable: boolean;
}) {
  const { game, players, revealed, me, secrets, selected, onSelect, selectable, now } = props;
  const n = Math.max(game.playerCount, game.phase === Phase.Lobby ? game.maxPlayers : game.playerCount);
  const night = game.phase === Phase.Night || game.phase === Phase.NightReveal;
  const total = game.phase === Phase.Night ? game.nightSeconds : game.phase === Phase.Day ? game.daySeconds : 0;
  const frac = total ? Math.max(0, Math.min(1, (game.deadline - now) / total)) : 0;
  const alive = aliveSeats(game);
  const acted = alive.filter((s) => hasActed(game, s)).length;
  const kinMask = secrets.role === 1 ? secrets.mask : 0;
  const visions = new Map(Object.values(secrets.visions).filter((v) => v.shade !== null).map((v) => [v.seat, v.shade]));

  return (
    <div className={`circle ${night ? "is-night" : "is-day"}`}>
      <div className="hearth">
        <svg viewBox="0 0 120 120" className="hearth-ring">
          <circle cx="60" cy="60" r="54" className="ring-bg" />
          {total > 0 && <circle cx="60" cy="60" r="54" className="ring-fg" strokeDasharray={`${339 * frac} 339`} />}
        </svg>
        <div className="hearth-core">
          <span className="hearth-glyph">{night ? "☾" : game.phase === Phase.Lobby ? "✦" : "☼"}</span>
          {(game.phase === Phase.Night || game.phase === Phase.Day) && (
            <span className="hearth-count">
              {acted}/{alive.length} sealed
            </span>
          )}
          {game.phase === Phase.Lobby && <span className="hearth-count">{game.playerCount} gathered</span>}
        </div>
        <div className="flames" aria-hidden="true">
          <i />
          <i />
          <i />
        </div>
      </div>

      {[...Array(n).keys()].map((s) => {
        const angle = (-90 + (360 / n) * s) * (Math.PI / 180);
        const x = 50 + 41 * Math.cos(angle);
        const y = 50 + 41 * Math.sin(angle);
        const empty = s >= game.playerCount;
        const dead = !empty && game.phase !== Phase.Lobby && !isAlive(game, s);
        const role = revealed[s] !== undefined && revealed[s] !== NO_SEAT ? revealed[s] : null;
        const isMe = s === me;
        const canPick = selectable && !empty && !dead;
        const vision = visions.get(s);
        const classes = [
          "seat",
          empty && "is-empty",
          dead && "is-dead",
          isMe && "is-me",
          selected === s && "is-selected",
          canPick && "is-pickable",
          kinMask & (1 << s) && !isMe && "is-kin",
          !empty && !dead && (game.phase === Phase.Night || game.phase === Phase.Day) && hasActed(game, s) && "has-acted",
        ]
          .filter(Boolean)
          .join(" ");
        return (
          <button
            key={s}
            className={classes}
            style={{ left: `${x}%`, top: `${y}%`, animationDelay: `${s * 60}ms` }}
            disabled={!canPick}
            onClick={() => onSelect(selected === s ? null : s)}
            title={empty ? "Empty seat" : players[s]}
          >
            <span className="seat-num">{s + 1}</span>
            <span className="seat-name">{empty ? "empty" : isMe ? "You" : shortAddr(players[s])}</span>
            {role !== null && (
              <span className={`seat-role tone-${roleTone(role)}`}>
                {ROLES[role].glyph} {ROLES[role].name}
              </span>
            )}
            {kinMask & (1 << s) && !isMe ? <span className="seat-badge kin">kin</span> : null}
            {vision !== undefined && role === null && (
              <span className={`seat-badge ${vision ? "shade" : "clear"}`}>{vision ? "Shade" : "clear"}</span>
            )}
            {s === game.lastVictim && dead && <span className="seat-note">fell at night</span>}
            {s === game.lastBanished && dead && <span className="seat-note">banished</span>}
            <span className="candle" />
          </button>
        );
      })}
    </div>
  );
}

const roleTone = (r: number) => ["bone", "wax", "frost", "moss"][r] ?? "bone";

// ---------------------------------------------------------------------------------------------
// Sealed role panel
// ---------------------------------------------------------------------------------------------

function SealPanel({ game, me, secrets, players }: { game: GameView; me: number; secrets: ReturnType<typeof useSecrets>; players: Address[] }) {
  const { state, unseal, unsealing, error, readVision } = secrets;
  const role = state.role;
  if (role === null) {
    return (
      <div className="card seal-card">
        <button className="seal-button" onClick={unseal} disabled={unsealing}>
          <WaxSeal size={120} spinning={unsealing} glyph="?" />
        </button>
        <div>
          <h3>Your role is sealed</h3>
          <p className="dim">
            It was dealt inside the contract from encrypted randomness. Only your wallet can open it — sign once and your
            browser decrypts it. Nobody else sees what you see.
          </p>
          <button className="btn btn-wax" onClick={unseal} disabled={unsealing}>
            {unsealing ? "Breaking the seal…" : "Break the seal"}
          </button>
          {error && <p className="error">{error}</p>}
        </div>
      </div>
    );
  }
  const r = ROLES[role];
  const kin = [...Array(game.playerCount).keys()].filter((s) => s !== me && state.mask & (1 << s));
  const nights = [...Array(game.round).keys()].map((i) => i + 1).filter((n) => n < game.round || game.phase > Phase.NightReveal);
  return (
    <div className={`card role-card tone-${roleTone(role)}`}>
      <div className="role-head">
        <span className="role-glyph">{r.glyph}</span>
        <div>
          <p className="eyebrow">You are</p>
          <h3 className="role-name">{r.name}</h3>
        </div>
        <span className="role-team">{r.team}</span>
      </div>
      <p className="role-blurb">{r.blurb}</p>
      {role === 1 && (
        <p className="kin">
          {kin.length ? <>Your kin: {kin.map((s) => `seat ${s + 1} (${shortAddr(players[s])})`).join(", ")}</> : "You walk alone."}
        </p>
      )}
      {role === 2 && nights.length > 0 && (
        <div className="visions">
          <p className="eyebrow">Visions</p>
          {nights.map((n) => {
            const v = state.visions[n];
            return (
              <div key={n} className="vision-row">
                <span>Night {n}</span>
                {v && v.shade !== null ? (
                  <span className={v.shade ? "tone-wax" : "tone-moss"}>
                    {v.seat !== NO_SEAT ? `seat ${v.seat + 1}: ` : ""}
                    {v.shade ? "a Shade" : "not a Shade"}
                  </span>
                ) : (
                  <button className="link" onClick={() => readVision(n)}>
                    read vision
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}
      <p className="fine">Decrypted locally with your permit. Still encrypted onchain.</p>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Actions
// ---------------------------------------------------------------------------------------------

function ActionPanel(props: {
  game: GameView;
  me: number | null;
  amAlive: boolean;
  role: number | null;
  selected: number | null;
  setSelected: (s: number | null) => void;
  pending: Hex[];
  now: number;
  refetch: () => void;
  onSealedVision: (round: number, seat: number) => void;
  revealed: number[];
}) {
  const { game, me, amAlive, role, selected, setSelected, pending, now, refetch, onSealedVision, revealed } = props;
  const { address } = useAccount();
  const tx = useGameTx();
  const { encryptSeat, encryptFee, publicDecrypt } = useFhe();
  const isHost = address?.toLowerCase() === game.host.toLowerCase();
  const phaseOver = game.actedMask === game.aliveMask || now >= game.deadline;
  // Remember what we already sent this phase: a lagging RPC node may briefly show the old state.
  const phaseKey = `${game.id}:${game.phase}:${game.round}`;
  const [sentIn, setSentIn] = useState<string | null>(null);
  const acted = me !== null && (hasActed(game, me) || sentIn === phaseKey);

  const run = async (...a: Parameters<typeof tx.send>) => {
    const r = await tx.send(...a);
    refetch();
    return r;
  };

  const sealAndSend = async (fn: "submitNightAction" | "submitDayVote", target: number) => {
    const hash = await run(fn, [], async () => {
      tx.setStep("encrypting");
      const [handle, proof] = await encryptSeat(target);
      return [game.id, handle, proof];
    });
    if (hash) setSentIn(phaseKey);
    if (hash && fn === "submitNightAction" && role === 2) onSealedVision(game.round, target);
    setSelected(null);
  };

  const unsealVerdict = async () => {
    const fn = game.phase === Phase.NightReveal ? "resolveNight" : game.phase === Phase.DayReveal ? "resolveDay" : "finalizeGame";
    await run(fn, [], async () => {
      tx.setStep("decrypting");
      const r = await publicDecrypt(pending);
      return [game.id, r.abiEncodedClearValues, r.decryptionProof];
    });
  };

  const status = (
    <>
      {tx.busy && (
        <p className="status">
          <span className="spinner" /> {STEP_LABEL[tx.step]}
        </p>
      )}
      {tx.error && <p className="error">{tx.error}</p>}
      {tx.lastTx && tx.step === "done" && (
        <p className="fine">
          <a href={`${EXPLORER}/tx/${tx.lastTx}`} target="_blank" rel="noreferrer">
            view transaction ↗
          </a>
        </p>
      )}
    </>
  );

  // Lobby -----------------------------------------------------------------------------------
  if (game.phase === Phase.Lobby) {
    const paid = game.entryFee > 0n;
    const join = () =>
      paid
        ? run(
            "confidentialTransferAndCall",
            [],
            async () => {
              tx.setStep("encrypting");
              const [handle, proof] = await encryptFee(game.entryFee);
              return [GAME, handle, proof, joinData(game.id)];
            },
            "token",
          )
        : run("join", [game.id]);
    return (
      <div className="card actions">
        {me === null ? (
          <>
            <h3>Take a seat</h3>
            <p className="dim">
              {paid
                ? `Entry: ${formatVale(game.entryFee)} VALE, sent as an encrypted ERC-7984 transfer. Nobody sees your balance.`
                : "Free table."}
            </p>
            <button className="btn btn-ember wide" disabled={!address || tx.busy} onClick={join}>
              {!address ? "Connect a wallet" : paid ? "Pay & sit down" : "Sit down"}
            </button>
          </>
        ) : (
          <>
            <h3>You are seat {me + 1}</h3>
            <p className="dim">Share this page so others can join. Roles are dealt the moment the host begins.</p>
            <CopyLink />
          </>
        )}
        {isHost && (
          <div className="host-tools">
            <button className="btn btn-wax wide" disabled={game.playerCount < 5 || tx.busy} onClick={() => run("startGame", [game.id])}>
              {game.playerCount < 5 ? `Need ${5 - game.playerCount} more` : "Begin — deal the roles"}
            </button>
            <button className="link dim" disabled={tx.busy} onClick={() => run("cancelGame", [game.id])}>
              cancel table{paid ? " (refunds everyone)" : ""}
            </button>
          </div>
        )}
        <details className="bots-hint">
          <summary>Short on players?</summary>
          <p>Bot players are ordinary wallets that only see their own sealed role. From the repo:</p>
          <code className="mono">cd bots && npm run bots -- join {game.id.toString()} --count {Math.max(1, 5 - game.playerCount)}</code>
        </details>
        {status}
      </div>
    );
  }

  // Night / Day -----------------------------------------------------------------------------
  if (game.phase === Phase.Night || game.phase === Phase.Day) {
    const night = game.phase === Phase.Night;
    const verb = night && role !== null ? NIGHT_VERB[role] : null;
    const remaining = aliveSeats(game).filter((s) => !hasActed(game, s)).length;
    return (
      <div className="card actions">
        {me === null || !amAlive ? (
          <p className="dim">{me === null ? "You are watching this table." : "You have fallen. Watch the living."}</p>
        ) : acted ? (
          <>
            <h3>{night ? "Your action is sealed" : "Your ballot is sealed"}</h3>
            <p className="dim">
              It sits encrypted onchain. {remaining > 0 ? `Waiting for ${remaining} more.` : "Everyone has acted."}
            </p>
          </>
        ) : night && role === null ? (
          <p className="dim">Break your seal first to learn your role.</p>
        ) : (
          <>
            <h3>{night ? verb!.verb : "Cast your secret ballot"}</h3>
            <p className="dim">{night ? verb!.help : "Pick a seat on the circle, or abstain. Nobody will ever see your vote, only the outcome."}</p>
            <div className="choice">
              {selected !== null ? (
                <span>
                  Chosen: <b>seat {selected + 1}</b>
                  {selected === me && " (you)"}
                </span>
              ) : (
                <span className="dim">Click a seat on the circle</span>
              )}
            </div>
            <button
              className="btn btn-wax wide"
              disabled={selected === null || tx.busy}
              onClick={() => sealAndSend(night ? "submitNightAction" : "submitDayVote", selected!)}
            >
              {night ? verb!.cta : "Seal my ballot"}
            </button>
            {!night && (
              <button className="link dim" disabled={tx.busy} onClick={() => sealAndSend("submitDayVote", ABSTAIN)}>
                abstain
              </button>
            )}
          </>
        )}
        {phaseOver && (
          <button className="btn btn-ember wide" disabled={tx.busy} onClick={() => run(night ? "closeNight" : "closeDay", [game.id])}>
            {night ? "Bring the dawn" : "Close the vote"}
          </button>
        )}
        {status}
      </div>
    );
  }

  // Reveal phases ---------------------------------------------------------------------------
  if (game.phase === Phase.NightReveal || game.phase === Phase.DayReveal || game.phase === Phase.FinalReveal) {
    const final = game.phase === Phase.FinalReveal;
    return (
      <div className="card actions verdict">
        <WaxSeal size={92} spinning={tx.busy} glyph={final ? "✦" : game.phase === Phase.NightReveal ? "☾" : "☼"} />
        <h3>{final ? "Unseal every role" : "Unseal the verdict"}</h3>
        <p className="dim">
          {final
            ? "Every role is now publicly decryptable. Unsealing posts the KMS-signed roles to the contract, which verifies them and records the audit."
            : "Only two values were opened to the world: who fell, and their role. The contract will verify the KMS signature before accepting it."}
        </p>
        <button className="btn btn-ember wide" disabled={tx.busy || !pending.length} onClick={unsealVerdict}>
          {final ? "Unmask everyone" : "Unseal the verdict"}
        </button>
        {status}
      </div>
    );
  }

  // Ended -----------------------------------------------------------------------------------
  if (game.phase === Phase.Ended) {
    const myRole = me !== null ? revealed[me] : null;
    const won = myRole !== null && myRole !== undefined && ((myRole === 1 ? 2 : 1) === game.winner);
    return (
      <div className="card actions">
        <h3>{me === null ? "The game is over" : won ? "You won" : "You lost"}</h3>
        {game.entryFee > 0n && won && (
          <>
            <p className="dim">Claim your share of the encrypted pot ({game.winnerCount} winners).</p>
            <button className="btn btn-ember wide" disabled={tx.busy} onClick={() => run("claim", [game.id])}>
              Claim winnings
            </button>
          </>
        )}
        <a className="btn btn-ghost wide" href="#/">
          Back to tables
        </a>
        {status}
      </div>
    );
  }

  return null;
}

function CopyLink() {
  const [copied, setCopied] = useState(false);
  return (
    <button
      className="btn btn-ghost wide"
      onClick={() => {
        void navigator.clipboard.writeText(window.location.href);
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      }}
    >
      {copied ? "Link copied" : "Copy invite link"}
    </button>
  );
}

/** Who may speak right now: seated players in the lobby, the living by day, everyone once the game is over. */
function canSpeak(game: GameView, me: number | null) {
  if (me === null) return false;
  if (game.phase === Phase.Lobby || game.phase >= Phase.FinalReveal) return true;
  return game.phase === Phase.Day && isAlive(game, me);
}

/** Off-chain table talk (Nostr relays): instant and free, no wallet prompt. */
function TableTalk({ game, me }: { game: GameView; me: number | null }) {
  const { address } = useAccount();
  const { messages, send, connected } = useTableTalk(game.id);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const box = boxRef.current;
    if (box) box.scrollTop = box.scrollHeight;
  }, [messages.length]);

  const speak = canSpeak(game, me);
  const hint =
    me === null
      ? "Only seated players can speak."
      : game.phase === Phase.Night || game.phase === Phase.NightReveal
        ? "The village sleeps. Talk resumes at dawn."
        : !isAlive(game, me)
          ? "The dead keep their silence."
          : "";

  return (
    <div className="card talk">
      <div className="talk-head">
        <h3>Table talk</h3>
        <span className={`talk-dot ${connected ? "on" : ""}`} title={connected ? "Connected" : "Connecting…"} />
      </div>
      <div className="talk-log" ref={boxRef}>
        {messages.length === 0 && <p className="dim">{connected ? "Nobody has spoken yet." : "Listening…"}</p>}
        {messages.map((m) => (
          <p key={m.id} className={`talk-line ${m.seat === me ? "is-me" : ""}`}>
            <b>Seat {m.seat + 1}</b> {m.text}
          </p>
        ))}
      </div>
      {speak ? (
        <form
          className="chat"
          onSubmit={async (e) => {
            e.preventDefault();
            const t = text.trim();
            if (!t || me === null) return;
            setSending(true);
            setError(null);
            try {
              await send(me, address ?? "", t);
              setText("");
            } catch {
              setError("Could not reach the chat relays. Try again.");
            } finally {
              setSending(false);
            }
          }}
        >
          <input value={text} maxLength={280} placeholder="Speak to the table…" onChange={(e) => setText(e.target.value)} />
          <button className="btn btn-ghost" disabled={sending || !text.trim()}>
            {sending ? "…" : "Say"}
          </button>
          {error && <p className="error">{error}</p>}
        </form>
      ) : (
        hint && <p className="fine">{hint}</p>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// End of game audit
// ---------------------------------------------------------------------------------------------

function Unmasking({ game, players, revealed, chronicle }: { game: GameView; players: Address[]; revealed: number[]; chronicle: ChronicleEntry[] }) {
  const audit = chronicle.find((e) => e.kind === "RolesAudited");
  return (
    <section className="unmask">
      <h2 className="section-title">{game.winner === 2 ? "The Shades prevail" : "The village prevails"}</h2>
      <div className="unmask-grid">
        {players.map((p, s) => {
          const r = revealed[s];
          const known = r !== undefined && r !== NO_SEAT;
          return (
            <div key={p} className={`unmask-card ${known ? `tone-${roleTone(r)}` : ""}`} style={{ animationDelay: `${s * 90}ms` }}>
              <span className="unmask-glyph">{known ? ROLES[r].glyph : "?"}</span>
              <span className="unmask-role">{known ? ROLES[r].name : "sealed"}</span>
              <span className="mono dim">
                seat {s + 1} · {shortAddr(p)}
              </span>
            </div>
          );
        })}
      </div>
      {audit && (
        <p className="audit">
          ✓ All roles unsealed with KMS signatures and verified onchain ·{" "}
          <a href={`${EXPLORER}/tx/${audit.tx}`} target="_blank" rel="noreferrer">
            audit transaction ↗
          </a>
        </p>
      )}
    </section>
  );
}

// ---------------------------------------------------------------------------------------------
// Chronicle
// ---------------------------------------------------------------------------------------------

function Chronicle({ game, entries, me }: { game: GameView; entries: ChronicleEntry[]; me: number | null }) {
  const lines = useMemo(() => entries.map((e) => describe(e, me)).filter(Boolean) as Line[], [entries, me]);
  const boxRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // Scroll only the chronicle box, never the page.
    const box = boxRef.current;
    if (box) box.scrollTop = box.scrollHeight;
  }, [lines.length]);
  return (
    <section className="chronicle">
      <h2 className="section-title small">Chronicle of table #{game.id.toString()}</h2>
      <div className="chronicle-scroll" ref={boxRef}>
        {lines.length === 0 && <p className="dim">Nothing has happened yet.</p>}
        {lines.map((l) => (
          <div key={l.key} className={`line line-${l.kind}`}>
            <span className="line-text">{l.text}</span>
            {l.verified && (
              <a className="verified" href={`${EXPLORER}/tx/${l.tx}`} target="_blank" rel="noreferrer" title="KMS signatures checked onchain">
                ✓ verified
              </a>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}

type Line = { key: string; text: string; kind: string; tx: Hex; verified?: boolean };

function describe(e: ChronicleEntry, me: number | null): Line | null {
  const a = e.args;
  const seat = (k = "seat") => {
    const s = Number(a[k]);
    return s === me ? `Seat ${s + 1} (you)` : `Seat ${s + 1}`;
  };
  const base = { key: e.key, tx: e.tx };
  switch (e.kind) {
    case "PlayerJoined":
      return { ...base, kind: "quiet", text: `${seat()} takes a place at the table.` };
    case "RolesDealt":
      return { ...base, kind: "omen", text: `Roles dealt from encrypted onchain randomness. ${Number(a.shadeCount)} Shade${Number(a.shadeCount) > 1 ? "s" : ""} hide among ${Number(a.playerCount)}.` };
    case "PhaseChanged": {
      const p = Number(a.phase);
      if (p === Phase.Night) return { ...base, kind: "night", text: `Night ${Number(a.round)} falls over Ciphervale.` };
      if (p === Phase.Day) return { ...base, kind: "day", text: `Day ${Number(a.round)} breaks.` };
      return null;
    }
    case "NightActionSubmitted":
      return { ...base, kind: "quiet", text: `${seat()} sealed a night action.` };
    case "DayVoteSubmitted":
      return { ...base, kind: "quiet", text: `${seat()} cast a sealed ballot.` };
    case "PlayerDied": {
      const r = ROLES[Number(a.role)]?.name ?? "?";
      return a.atNight
        ? { ...base, kind: "death", verified: true, text: `${seat()} was taken in the night. They were a ${r}.` }
        : { ...base, kind: "death", verified: true, text: `The village banished ${seat().toLowerCase()}. They were a ${r}.` };
    }
    case "NobodyDied":
      return a.atNight
        ? { ...base, kind: "omen", verified: true, text: "Dawn. Nobody fell tonight." }
        : { ...base, kind: "omen", verified: true, text: "The vote was split. Nobody is banished." };
    case "GameEnded":
      return { ...base, kind: "omen", text: Number(a.winner) === 2 ? "The Shades outnumber the living. They prevail." : "The last Shade is gone. The village prevails." };
    case "RolesAudited":
      return { ...base, kind: "omen", verified: true, text: "Every role unsealed and verified against the KMS signatures." };
    case "Said":
      return { ...base, kind: "talk", text: `${seat()}: “${String(a.text)}”` };
    case "Claimed":
      return { ...base, kind: "quiet", text: `${shortAddr(String(a.player))} claimed a share of the pot.` };
    case "GameCancelled":
      return { ...base, kind: "omen", text: "The host cancelled the table." };
    default:
      return null;
  }
}
