import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { parseEventLogs, type Address, type Hex } from "viem";
import { useAccount, usePublicClient, useReadContract } from "wagmi";
import { EXPLORER, GAME, GAME_ABI, TOKEN, TOKEN_ABI } from "../config";
import {
  ABSTAIN,
  NIGHT_VERB,
  NO_SEAT,
  Phase,
  ROLES,
  ROLE_TONE,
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
  readGuard,
  roleWithArticle,
  useGameTx,
  writeGuard,
  useNow,
  type ChronicleEntry,
  type GameView,
} from "../lib/game";
import { alertsSupported, useAlertsEnabled, useTabAlerts } from "../lib/alerts";
import { useClockOffset } from "../lib/clock";
import { calloutLine, useReads, type Callout } from "../lib/reads";
import { BOT_SERVICE } from "../lib/bots";
import { useQuickStage, writeQuickStage } from "../lib/quickplay";
import { useBrowserBots } from "../lib/useBrowserBots";
import { publishName, savedName, useNames } from "../lib/names";
import { sound, useAmbience } from "../lib/sound";
import { useTableTalk, type TalkMessage } from "../lib/talk";
import { NightReplay } from "./Replay";
import { RoleEmblem, Villager } from "./scene/Avatar";
import { lookFor } from "./scene/looks";
import { Moments, RoleReveal, VisionReveal } from "./scene/Moments";
import { Clearing } from "./scene/Clearing";
import { Hood, Hud, TableIntro } from "./TableStage";
import { useRoleHandles } from "../lib/stage";
import { WaxSeal } from "./Seal";

type Secrets = { role: number | null; mask: number; visions: Record<number, { seat: number; shade: boolean | null }> };

export function Table({ id, back }: { id: bigint; back: () => void }) {
  const { address } = useAccount();
  const { game, players, revealed, pending, mySeat, refetch } = useGame(id);
  const chronicle = useChronicle(id);
  const now = useNow();
  // A selection only lives for the phase it was made in.
  const phaseKey = `${game?.phase}:${game?.round}`;
  const [pick, setPick] = useState<{ key: string; seat: number } | null>(null);
  const selected = pick && pick.key === phaseKey ? pick.seat : null;
  const setSelected = (seat: number | null) => setPick(seat === null ? null : { key: phaseKey, seat });
  const secrets = useSecrets(id, mySeat, game);
  // When this player fell, from the chain's own record of it.
  const fell = useMemo(() => {
    const d = (chronicle.data ?? []).find((e) => e.kind === "PlayerDied" && mySeat !== null && Number(e.args.seat) === mySeat);
    return d ? { round: Number(d.args.round), atNight: Boolean(d.args.atNight) } : null;
  }, [chronicle.data, mySeat]);
  const talk = useTableTalk(id);
  const nameOf = useNames(players);
  const bots = useBrowserBots(id, game);
  const reads = useReads(id, address);
  useAmbience(game?.phase === Phase.Night || game?.phase === Phase.NightReveal);
  const isHost = Boolean(address && game && address.toLowerCase() === game.host.toLowerCase());
  useTabAlerts({
    game,
    me: mySeat,
    acted: game !== undefined && mySeat !== null && hasActed(game, mySeat),
    isHost,
    refetch: () => {
      void refetch();
      void chronicle.refetch();
    },
  });

  // Play now: this table was opened by one click; seat the bots, then hand over to the Begin step.
  const quick = useQuickStage(id);
  const calledBots = useRef(false);
  useEffect(() => {
    // Wait for the wallet to reconnect after a reload before deciding who the host is.
    if (!quick.stage || quick.stage === "done" || !game || game.phase === Phase.None || !address) return;
    if (game.phase !== Phase.Lobby || !isHost) return quick.set("done");
    if (quick.stage !== "fill") return;
    if (bots.step === "playing" || game.playerCount >= Math.min(quick.seats, game.maxPlayers)) return quick.set("begin");
    // Bots stored by an earlier visit are seated by useBrowserBots itself.
    if (calledBots.current || bots.count > 0 || bots.busy || bots.step === "error") return;
    calledBots.current = true;
    void bots.fill(Math.max(1, Math.min(quick.seats, game.maxPlayers) - game.playerCount));
  }, [quick, game, isHost, bots, address]);

  const stage = useRef<HTMLElement>(null);
  const [xray, setXray] = useState(false);
  const [hood, setHood] = useState(false);
  const handles = useRoleHandles(game, players);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest("input, textarea")) return;
      if (e.key.toLowerCase() === "x") setXray((v) => !v);
      if (e.key.toLowerCase() === "d") setHood((v) => !v);
    };
    addEventListener("keydown", key);
    return () => removeEventListener("keydown", key);
  }, []);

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
  const [title, sub] = phaseCopy(game);
  // A fallen player watches the rest of the game as a ghost: the clearing loses its colour.
  const ghost = me !== null && game.phase >= Phase.Night && game.phase <= Phase.FinalReveal && !isAlive(game, me);
  const sky =
    game.phase === Phase.Day || game.phase === Phase.DayReveal ? "day" : game.phase === Phase.FinalReveal || game.phase === Phase.Ended ? "dawn" : "night";

  return (
    <main className="table-screen ll-table-page">
      <section className={`ll-scene ${xray ? "xray" : ""} ${hood ? "hood-on" : ""} ${ghost ? "ghost" : ""}`} data-sky={sky} ref={stage}>
        <Clearing
          stage={stage}
          game={game}
          players={players}
          revealed={revealed}
          me={me}
          secrets={secrets.state}
          selected={selected}
          onSelect={setSelected}
          now={now}
          selectable={canChoose(game, me, secrets.state.role)}
          talk={talk.messages}
          nameOf={(a) => nameOf(a)}
          blocked={secrets.state.role === 3 && game.phase === Phase.Night ? readGuard(id, address, game.round - 1) : null}
          entries={chronicle.data ?? []}
          entriesLoaded={chronicle.isFetched}
          handles={handles}
          reads={reads.marks}
        />
        <Hud game={game} now={now} title={title} sub={sub} xray={xray} hood={hood} onXray={() => setXray((v) => !v)} onHood={() => setHood((v) => !v)} />
        <div className="ll-xbanner">You are seeing what Sepolia sees · ciphertext handles only</div>
        {ghost && <div className="ll-ghost">You are a ghost now · watch the living</div>}
        <div className="ll-col left">
          <a className="ll-back" href="#/tables">
            ← All tables
          </a>
          {me !== null && game.phase !== Phase.Lobby && <SealPanel game={game} me={me} secrets={secrets} players={players} nameOf={nameOf} fell={fell} />}
          <TableTalk game={game} me={me} talk={talk} nameOf={nameOf} players={players} reads={reads} />
        </div>
        <div className="ll-col right">
          <ClockNote />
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
            talk={talk}
            bots={bots}
            quick={quick}
            vision={
              secrets.state.role === 2
                ? {
                    ...secrets.state.visions[game.round],
                    reading: secrets.reading[game.round],
                    name: (() => {
                      const s = secrets.state.visions[game.round]?.seat;
                      return s !== undefined && s !== NO_SEAT ? (nameOf(players[s]) ?? `seat ${s + 1}`) : undefined;
                    })(),
                  }
                : undefined
            }
          />
          <BotStatusLine bots={bots} />
          {me !== null && game.phase !== Phase.Ended && game.phase !== Phase.Cancelled && <AlertToggle />}
        </div>
        <Hood open={hood} game={game} me={me} role={secrets.state.role} entries={chronicle.data ?? []} pending={pending} />
        <TableIntro stage={stage} id={id} title={title} souls={game.phase === Phase.Lobby ? game.maxPlayers : game.playerCount} />
      </section>
      <Moments entries={chronicle.data ?? []} me={me} loaded={chronicle.isFetched} nameAt={(s) => nameOf(players[s])} />
      {me !== null && <RoleReveal storageKey={`cv:reveal:${GAME}:${id}:${address}`} role={secrets.state.role} />}
      {secrets.justSeen && (
        <VisionReveal
          round={secrets.justSeen.round}
          shade={secrets.justSeen.shade}
          who={secrets.justSeen.seat !== NO_SEAT ? players[secrets.justSeen.seat] : undefined}
          name={
            secrets.justSeen.seat !== NO_SEAT
              ? `${nameOf(players[secrets.justSeen.seat]) ?? shortAddr(players[secrets.justSeen.seat])} · seat ${secrets.justSeen.seat + 1}`
              : "The soul you chose"
          }
          onClose={secrets.clearJustSeen}
        />
      )}
      <div className="ll-below">
        {(game.phase === Phase.Ended || game.phase === Phase.FinalReveal) && (
          <>
            <Unmasking game={game} players={players} revealed={revealed} chronicle={chronicle.data ?? []} nameOf={nameOf} />
            <NightReplay game={game} players={players} revealed={revealed} chronicle={chronicle.data ?? []} nameOf={nameOf} />
          </>
        )}
        <Chronicle game={game} entries={chronicle.data ?? []} me={me} players={players} nameOf={nameOf} />
      </div>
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
      if (out[roleH] === undefined || out[roleH] === null) throw new Error("role not decryptable yet");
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

  // Oracle visions. The contract writes the encrypted answer in the same transaction as the inspection
  // and allows only this wallet to read it, so it is decrypted right away (no wait for dawn). Which seat
  // was inspected is remembered locally; the chain only ever holds the encrypted target.
  const inspectedSeat = useCallback(
    (round: number): number | undefined => {
      try {
        const v = localStorage.getItem(`${storeKey}:inspect:${round}`);
        return v !== null ? Number(v) : undefined;
      } catch {
        return undefined;
      }
    },
    [storeKey],
  );
  const [reading, setReading] = useState<Record<number, "reading" | "error">>({});
  const [justSeen, setJustSeen] = useState<{ round: number; seat: number; shade: boolean } | null>(null);
  const inFlight = useRef(new Set<number>());

  const readVision = useCallback(
    async (round: number, announce = false) => {
      if (me === null || !client || inFlight.current.has(round)) return;
      inFlight.current.add(round);
      setReading((r) => ({ ...r, [round]: "reading" }));
      const seat = inspectedSeat(round) ?? NO_SEAT;
      try {
        // A lagging RPC node may not show the new handle yet right after the transaction.
        let h = ZERO_HANDLE;
        for (let i = 0; i < 10 && /^0x0+$/.test(h); i++) {
          if (i) await sleep(2000);
          h = (await client.readContract({ address: GAME, abi: GAME_ABI, functionName: "insightHandle", args: [id, round, me] })) as Hex;
        }
        if (/^0x0+$/.test(h)) throw new Error("no vision recorded for this night");
        const out = await userDecrypt(GAME, [h]);
        const shade = out[h] === true || out[h] === 1n;
        setState((s) => ({ ...s, visions: { ...s.visions, [round]: { seat, shade } } }));
        setReading((r) => {
          const next = { ...r };
          delete next[round];
          return next;
        });
        if (announce) setJustSeen({ round, seat, shade });
      } catch (e) {
        console.error(e);
        setReading((r) => ({ ...r, [round]: "error" }));
      } finally {
        inFlight.current.delete(round);
      }
    },
    [client, id, me, inspectedSeat, userDecrypt],
  );

  /** Called once the Oracle's inspection is mined: remember the seat and read the answer at once. */
  const rememberInspect = useCallback(
    (round: number, seat: number) => {
      try {
        localStorage.setItem(`${storeKey}:inspect:${round}`, String(seat));
      } catch {
        /* storage unavailable */
      }
      setState((s) => ({ ...s, visions: { ...s.visions, [round]: { seat, shade: null } } }));
      void readVision(round, true);
    },
    [storeKey, readVision],
  );

  // After a reload the Oracle's earlier visions are read again without a click (the permit already exists).
  const round = game?.round ?? 0;
  const acted = game !== undefined && me !== null && hasActed(game, me);
  useEffect(() => {
    if (state.role !== 2 || me === null) return;
    for (let n = 1; n <= round; n++) {
      const done = state.visions[n]?.shade !== null && state.visions[n] !== undefined;
      const mayExist = n < round || acted || (game?.phase ?? 0) > Phase.Night;
      // Started after this effect: reading updates state.
      if (!done && mayExist && !reading[n] && inspectedSeat(n) !== undefined) void Promise.resolve().then(() => readVision(n));
    }
  }, [state.role, state.visions, me, round, acted, game?.phase, reading, inspectedSeat, readVision]);

  return { state, unseal, unsealing, error, rememberInspect, readVision, reading, justSeen, clearJustSeen: () => setJustSeen(null) };
}

const ZERO_HANDLE = ("0x" + "0".repeat(64)) as Hex;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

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

const roleTone = (r: number) => ROLE_TONE[r] ?? "bone";

// ---------------------------------------------------------------------------------------------
// Sealed role panel
// ---------------------------------------------------------------------------------------------

function SealPanel({
  game,
  me,
  secrets,
  players,
  nameOf,
  fell,
}: {
  game: GameView;
  me: number;
  secrets: ReturnType<typeof useSecrets>;
  players: Address[];
  nameOf: (a?: string) => string | undefined;
  fell: { round: number; atNight: boolean } | null;
}) {
  const { state, unseal, unsealing, error, readVision, reading } = secrets;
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
  // Tonight's vision is listed as soon as it was sealed; earlier nights always.
  const nights = [...Array(game.round).keys()].map((i) => i + 1).filter((n) => n < game.round || game.phase > Phase.Night || state.visions[n] !== undefined);
  return (
    <div className={`card role-card tone-${roleTone(role)}`}>
      <div className="role-head">
        <span className="role-glyph">
          <RoleEmblem role={role} size={54} />
        </span>
        <div>
          <p className="eyebrow">You are</p>
          <h3 className="role-name">{r.name}</h3>
        </div>
        <span className="role-team">{r.team}</span>
      </div>
      <p className="role-blurb">{r.blurb}</p>
      {fell && (
        <p className="fallen-line">
          You {fell.atNight ? `were taken on night ${fell.round}` : `were banished on day ${fell.round}`}.{" "}
          {game.phase === Phase.Ended ? "Your role is public now." : "You watch the rest as a ghost."}
        </p>
      )}
      {role === 1 && (
        <p className="kin">
          {kin.length ? <>Your kin: {kin.map((s) => `seat ${s + 1} (${nameOf(players[s]) ?? shortAddr(players[s])})`).join(", ")}</> : "You walk alone."}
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
                {fell && n > fell.round ? (
                  <span className="dim">you were already dead</span>
                ) : v && v.shade !== null ? (
                  <span className={v.shade ? "tone-wax" : "tone-moss"}>
                    {v.seat !== NO_SEAT ? `${nameOf(players[v.seat]) ?? `seat ${v.seat + 1}`}: ` : ""}
                    {v.shade ? "a Shade" : "not a Shade"}
                  </span>
                ) : reading[n] === "reading" ? (
                  <span className="dim">
                    <span className="spinner" /> reading the vision…
                  </span>
                ) : (
                  <button className="link" onClick={() => readVision(n, true)}>
                    {reading[n] === "error" ? "try again" : "read vision"}
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}
      {role === 3 && <WardenNotice game={game} me={me} />}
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
  talk: ReturnType<typeof useTableTalk>;
  bots: ReturnType<typeof useBrowserBots>;
  quick: ReturnType<typeof useQuickStage>;
  vision?: { seat?: number; shade?: boolean | null; reading?: "reading" | "error"; name?: string };
}) {
  const { game, me, amAlive, role, selected, setSelected, pending, now, refetch, onSealedVision, revealed, talk, bots, quick, vision } = props;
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

  // Play now: once the bots are seated, ask the host to begin (once; after that the button stays).
  const askedBegin = useRef(false);
  const refetchRef = useRef(refetch);
  useEffect(() => {
    refetchRef.current = refetch;
  });
  const readyToBegin = quick.stage === "begin" && isHost && game.phase === Phase.Lobby && game.playerCount >= Math.min(quick.seats, game.maxPlayers) && !tx.busy;
  const { send } = tx;
  useEffect(() => {
    if (!readyToBegin || askedBegin.current) return;
    askedBegin.current = true;
    quick.set("done");
    sound.chime();
    void send("startGame", [game.id]).then(() => refetchRef.current());
  }, [readyToBegin, quick, send, game.id]);

  const sealAndSend = async (fn: "submitNightAction" | "submitDayVote", target: number) => {
    const hash = await run(fn, [], async () => {
      tx.setStep("encrypting");
      const [handle, proof] = await encryptSeat(target);
      return [game.id, handle, proof];
    });
    if (hash) {
      setSentIn(phaseKey);
      sound.play("seal");
    }
    if (hash && fn === "submitNightAction" && role === 2) onSealedVision(game.round, target);
    if (hash && fn === "submitNightAction" && role === 3) writeGuard(game.id, address, game.round, target);
    setSelected(null);
  };

  const [attempt, setAttempt] = useState(0);
  const unsealVerdict = async () => {
    const fn = game.phase === Phase.NightReveal ? "resolveNight" : game.phase === Phase.DayReveal ? "resolveDay" : "finalizeGame";
    await run(fn, [], async () => {
      tx.setStep("decrypting");
      const r = await publicDecrypt(pending, (n) => setAttempt(n));
      return [game.id, r.abiEncodedClearValues, r.decryptionProof];
    });
    sound.play("reveal");
  };

  const status = (
    <>
      {tx.busy && (
        <p className="status">
          <span className="spinner" /> {STEP_LABEL[tx.step]}
          {tx.step === "decrypting" && attempt > 1 && ` (try ${attempt})`}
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
    // Anyone can open a paid table with any token; this site only pays fees in VALE.
    const foreignToken = paid && game.token.toLowerCase() !== TOKEN.toLowerCase();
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
              {foreignToken
                ? "This table asks for a token this site does not support, so you cannot join it from here."
                : paid
                  ? `Entry: ${formatVale(game.entryFee)} VALE, sent as an encrypted ERC-7984 transfer. Nobody sees your balance.`
                  : "Free table."}
            </p>
            {paid && !foreignToken && address && <ValeCheck fee={game.entryFee} />}
            <button className="btn btn-ember wide" disabled={tx.busy || foreignToken} onClick={() => (address ? join() : dispatchEvent(new Event("ll:connect")))}>
              {!address ? "Connect a wallet to sit down" : paid ? "Pay & sit down" : "Sit down"}
            </button>
          </>
        ) : quick.stage && isHost ? (
          <QuickSteps game={game} bots={bots} seats={Math.min(quick.seats, game.maxPlayers)} begun={tx.busy && tx.step !== "error"} />
        ) : (
          <>
            <h3>You are seat {me + 1}</h3>
            <p className="dim">Share this page so others can join. Roles are dealt the moment the host begins.</p>
            <NameEditor />
            {paid && <PaidCheck game={game} me={me} />}
            <CopyLink />
          </>
        )}
        {isHost && (
          <div className="host-tools">
            <button className={`btn btn-wax wide ${game.playerCount >= 5 && !tx.busy ? "ll-ready" : ""}`} disabled={game.playerCount < 5 || tx.busy} onClick={() => run("startGame", [game.id])}>
              {game.playerCount < 5 ? `Need ${5 - game.playerCount} more` : "Begin — deal the roles"}
            </button>
            <button className="link dim" disabled={tx.busy} onClick={() => run("cancelGame", [game.id])}>
              cancel table{paid ? " (refunds everyone)" : ""}
            </button>
          </div>
        )}
        {!isHost && game.deadline > 0 && now >= game.deadline && (
          <div className="host-tools">
            <p className="fine">
              The host has not started this table for six hours, so anyone may close it{paid ? " and every paid seat is refunded" : ""}.
            </p>
            <button className="btn btn-ghost wide" disabled={tx.busy} onClick={() => run("cancelGame", [game.id])}>
              {paid ? "Close the table and refund everyone" : "Close this table"}
            </button>
          </div>
        )}
        {BOT_SERVICE && !paid && game.playerCount < game.maxPlayers && <FillWithBots game={game} bots={bots} />}
        <details className="bots-hint">
          <summary>How do bots play?</summary>
          <p>
            Bots are ordinary wallets: each one decrypts only its own sealed role and plays by simple rules. They hold no
            extra knowledge. You can also run them yourself:
          </p>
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
            <h3>{night ? (role === 2 ? "Your vision is sealed" : "Your action is sealed") : "Your ballot is sealed"}</h3>
            {night && role === 2 && vision && (
              <p className={`vision-now ${vision.shade === true ? "shade" : vision.shade === false ? "clear" : ""}`}>
                {vision.shade === true || vision.shade === false ? (
                  <>
                    <b>{vision.name ?? "That soul"}</b> {vision.shade ? "is a Shade." : "is not a Shade."}
                  </>
                ) : vision.reading === "error" ? (
                  "Your vision could not be read yet. Try again from your role card."
                ) : (
                  <>
                    <span className="spinner" /> Reading your vision{vision.name ? ` of ${vision.name}` : ""}…
                  </>
                )}
              </p>
            )}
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
    const known = myRole !== null && myRole !== undefined && myRole !== NO_SEAT;
    const won = known && ((myRole === 4 && game.jesterWon) || (myRole !== 4 && (myRole === 1 ? 2 : 1) === game.winner));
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
        <ShareOnX game={game} me={me} role={known ? myRole : null} won={won} />
        <Rematch game={game} me={me} talk={talk} withBots={bots.count > 0} />
        <a className="btn btn-ghost wide" href="#/tables">
          Back to tables
        </a>
        {status}
      </div>
    );
  }

  return null;
}

/**
 * The Warden's private notice for last night (Zama's encrypted error-code pattern): a repeated shield
 * cannot revert without exposing the Warden, so the contract records a code only the Warden can read.
 */
function WardenNotice({ game, me }: { game: GameView; me: number }) {
  const client = usePublicClient();
  const { userDecrypt } = useFhe();
  const round = game.phase === Phase.Night ? game.round - 1 : game.round;
  const q = useQuery({
    queryKey: ["notice", GAME, game.id.toString(), round, me],
    enabled: Boolean(client) && round >= 1 && game.phase !== Phase.NightReveal,
    staleTime: Infinity,
    queryFn: async () => {
      const h = (await client!.readContract({ address: GAME, abi: GAME_ABI, functionName: "noticeHandle", args: [game.id, round, me] })) as Hex;
      if (/^0x0+$/.test(h)) return null;
      const out = await userDecrypt(GAME, [h]);
      return Number(out[h] as bigint);
    },
  });
  if (q.data !== 1) return null;
  return <p className="tone-wax notice-line">Your shield on night {round} had no effect: you shielded the same seat two nights in a row.</p>;
}

/** Nickname shown instead of the address (stored off-chain with table talk). */
function NameEditor() {
  const { address } = useAccount();
  const [name, setName] = useState(() => savedName(address));
  const [state, setState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  return (
    <form
      className="name-editor"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!address) return;
        setState("saving");
        try {
          setName(await publishName(address, name));
          setState("saved");
        } catch {
          setState("error");
        }
      }}
    >
      <label>
        Your name at the table
        <div className="chat">
          <input value={name} maxLength={18} placeholder="e.g. Mira" onChange={(e) => setName(e.target.value)} />
          <button className="btn btn-ghost" disabled={state === "saving" || !name.trim()}>
            {state === "saving" ? "…" : state === "saved" ? "Saved" : "Save"}
          </button>
        </div>
      </label>
      {state === "error" && <p className="error">Could not reach the relays. Try again.</p>}
    </form>
  );
}

/**
 * Before paying: a confidential transfer larger than the balance silently moves 0 (it cannot revert without
 * revealing the balance), which would seat the player as unpaid. So a wallet that never minted VALE is
 * offered the faucet first, and everyone is told what happens with too little.
 */
function ValeCheck({ fee }: { fee: bigint }) {
  const { address } = useAccount();
  const tx = useGameTx();
  const minted = useReadContract({
    address: TOKEN,
    abi: TOKEN_ABI,
    functionName: "lastFaucet",
    args: [address!],
    query: { enabled: Boolean(address) },
  });
  const never = minted.data === 0n;
  return (
    <div className="vale-check">
      {never ? (
        <>
          <p className="fine">
            You hold no VALE yet. Mint 100 free test VALE first: with too little, the encrypted transfer moves nothing and you would sit
            as unpaid.
          </p>
          <button
            className="btn btn-ghost wide"
            disabled={tx.busy}
            onClick={async () => {
              if (await tx.send("faucet", [], undefined, "token")) await minted.refetch();
            }}
          >
            {tx.busy ? STEP_LABEL[tx.step] || "Minting…" : "Get 100 test VALE"}
          </button>
          {tx.error && <p className="error">{tx.error}</p>}
        </>
      ) : (
        <p className="fine">
          Make sure your encrypted balance covers {formatVale(fee)} VALE: with too little the transfer moves nothing and you sit as unpaid.
        </p>
      )}
    </div>
  );
}

/** The encrypted "paid in full" flag is readable by the payer only (Zama's encrypted error-code pattern). */
function PaidCheck({ game, me }: { game: GameView; me: number }) {
  const client = usePublicClient();
  const { userDecrypt } = useFhe();
  const [state, setState] = useState<"idle" | "checking" | "paid" | "refunded" | "error">("idle");
  const check = async () => {
    setState("checking");
    try {
      const h = (await client!.readContract({ address: GAME, abi: GAME_ABI, functionName: "paidHandle", args: [game.id, me] })) as Hex;
      const out = await userDecrypt(GAME, [h]);
      setState(out[h] === true ? "paid" : "refunded");
    } catch {
      setState("error");
    }
  };
  return (
    <p className="paid-check">
      {state === "paid" && <span className="tone-moss">✓ Your entry fee was accepted. You share the pot if you win.</span>}
      {state === "refunded" && (
        <span className="tone-wax">Your transfer did not match the fee and was refunded. You can play, but cannot claim.</span>
      )}
      {(state === "idle" || state === "error") && (
        <button className="link" onClick={check}>
          {state === "error" ? "Could not check, try again" : "Privately check my entry fee"}
        </button>
      )}
      {state === "checking" && <span className="dim">Decrypting your receipt…</span>}
    </p>
  );
}

/** Play now: where the one-click table is, from lighting it to dealing the roles. */
function QuickSteps({ game, bots, seats, begun }: { game: GameView; bots: ReturnType<typeof useBrowserBots>; seats: number; begun: boolean }) {
  const seated = game.playerCount >= seats;
  const steps: [string, boolean, boolean][] = [
    [`Table ${game.id.toString()} is lit — you hold seat 1`, true, false],
    [`Bots take the ${seats - 1} other seats`, seated, !seated && (bots.busy || bots.step === "playing")],
    ["Sign Begin in your wallet — the contract deals every role in the dark", false, seated],
  ];
  return (
    <>
      <h3>Your table is almost ready</h3>
      <ol className="quick-steps">
        {steps.map(([label, done, now]) => (
          <li key={label} className={done ? "done" : now ? "now" : ""}>
            {label}
          </li>
        ))}
      </ol>
      {seated && !begun && <p className="fine">If the wallet prompt was closed, press Begin below.</p>}
    </>
  );
}

/** Opt-in system notifications for when this player is needed (the tab title blinks either way). */
function AlertToggle() {
  const { on, toggle, denied } = useAlertsEnabled();
  if (!alertsSupported) return null;
  return (
    <div className="alert-toggle">
      <button className={`ll-toggle ${on ? "on" : ""}`} aria-pressed={on} onClick={() => void toggle()} disabled={denied && !on}>
        <i />
        <span>{on ? "You will be alerted when it is your move, even from another tab" : "Alert me when it is my move, even in another tab"}</span>
      </button>
      {denied && <p className="fine">Notifications are blocked for this site; the tab title still blinks when you are needed.</p>}
    </div>
  );
}

const BOT_STEPS: [string, string][] = [
  ["waking", "Waking the bot service"],
  ["funding", "Sending each bot a little Sepolia gas"],
  ["seating", "Bots take their seats"],
  ["playing", "Seated · they play from this tab"],
];

function FillWithBots({ game, bots }: { game: GameView; bots: ReturnType<typeof useBrowserBots> }) {
  const missing = Math.max(1, 5 - game.playerCount);
  return (
    <div className="fill-bots">
      <button className="btn btn-ghost wide" disabled={bots.busy} onClick={() => bots.fill(missing)}>
        {bots.busy ? "Seating bots…" : game.playerCount >= 5 ? "Add another bot" : `Fill ${missing} seat${missing === 1 ? "" : "s"} with bots`}
      </button>
      {!bots.busy && bots.step !== "playing" && (
        <p className="fine">Takes about a minute. Bots play from this tab, using your browser to seal their moves — keep it open until the game ends.</p>
      )}
      {bots.error && (
        <p className="error">
          {bots.error}{" "}
          <button className="link" onClick={() => bots.fill(missing)}>
            Try again
          </button>
        </p>
      )}
    </div>
  );
}

/** Live progress of this tab's bots: each step, the current line and the time spent. */
function BotStatusLine({ bots }: { bots: ReturnType<typeof useBrowserBots> }) {
  // startedAt comes from this computer's clock, so the elapsed time is measured on it too.
  const [ms, setMs] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setMs(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  if (!bots.count && !bots.busy) return null;
  const cur = BOT_STEPS.findIndex(([k]) => k === bots.step);
  const secs = bots.startedAt && bots.busy ? Math.max(0, Math.round((ms - bots.startedAt) / 1000)) : null;
  return (
    <div className="card bot-status">
      <div className="bot-head">
        <span className={`bot-dot ${bots.step === "error" ? "err" : ""}`} />
        <b>
          {bots.count ? `${bots.count} bot${bots.count === 1 ? "" : "s"} at this table` : "Calling bots"}
        </b>
        {secs !== null && <span className="mono dim">{secs}s</span>}
      </div>
      {bots.busy || bots.step === "playing" ? (
        <ol className="bot-steps">
          {BOT_STEPS.map(([k, label], i) => (
            <li key={k} className={i < cur || bots.step === "playing" ? "done" : i === cur ? "now" : ""}>
              {label}
              {k === "waking" && i === cur && <em> — the free server can take up to a minute</em>}
            </li>
          ))}
        </ol>
      ) : null}
      <span className="dim">{bots.status?.line ?? ""}</span>
    </div>
  );
}

const REMATCH = "::rematch::";
const isSystemTalk = (m: TalkMessage) => m.text.startsWith(REMATCH);

/** After the game: open a new table with the same settings and invite everyone through table talk. */
function Rematch({ game, me, talk, withBots }: { game: GameView; me: number | null; talk: ReturnType<typeof useTableTalk>; withBots: boolean }) {
  const { address } = useAccount();
  const client = usePublicClient();
  const tx = useGameTx();
  const invite = [...talk.messages].reverse().find(isSystemTalk);
  const inviteId = invite ? invite.text.slice(REMATCH.length) : null;
  if (inviteId) {
    return (
      <a className="btn btn-wax wide" href={`#/table/${inviteId}`}>
        Join the rematch at table #{inviteId}
      </a>
    );
  }
  if (me === null || !address) return null;
  return (
    <>
      <button
        className="btn btn-wax wide"
        disabled={tx.busy}
        onClick={async () => {
          const hash = await tx.send("createGame", [
            game.maxPlayers,
            game.nightSeconds,
            game.daySeconds,
            game.token,
            game.entryFee,
            game.withJester,
          ]);
          if (!hash) return;
          const receipt = await client!.getTransactionReceipt({ hash });
          const [created] = parseEventLogs({ abi: GAME_ABI, logs: receipt.logs, eventName: "GameCreated" }) as unknown as {
            args: { gameId: bigint };
          }[];
          const id = created.args.gameId.toString();
          // A game played with this tab's bots: the new table fills itself and asks to begin, like Play now.
          if (withBots && game.entryFee === 0n) writeQuickStage(created.args.gameId, "fill", game.playerCount);
          await talk.send(me, address, REMATCH + id).catch(() => undefined);
          window.location.hash = `#/table/${id}`;
        }}
      >
        {tx.busy ? STEP_LABEL[tx.step] || "Opening…" : "Rematch — same table, new roles"}
      </button>
      {tx.error && <p className="error">{tx.error}</p>}
    </>
  );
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
function TableTalk({
  game,
  me,
  talk,
  nameOf,
  players,
  reads,
}: {
  game: GameView;
  me: number | null;
  talk: ReturnType<typeof useTableTalk>;
  nameOf: (a?: string) => string | undefined;
  players: Address[];
  reads: ReturnType<typeof useReads>;
}) {
  const { address } = useAccount();
  const { send, connected } = talk;
  const inPlay = game.phase >= Phase.Night && game.phase <= Phase.DayReveal;
  const messages = talk.messages.filter((m) => !isSystemTalk(m));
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
            <b>{nameOf(players[m.seat]) ?? `Seat ${m.seat + 1}`}</b> {m.text}
          </p>
        ))}
      </div>
      {inPlay && (
        <ReadsBar
          game={game}
          me={me}
          players={players}
          nameOf={nameOf}
          reads={reads}
          speak={speak && game.phase === Phase.Day}
          say={(t) => send(me!, address ?? "", t)}
        />
      )}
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

/**
 * Private reads on the other living players (only this browser keeps them; they show on the circle too),
 * and, by day, quick callouts that say a read out loud: accuse, vouch or question a seat.
 */
function ReadsBar({
  game,
  me,
  players,
  nameOf,
  reads,
  speak,
  say,
}: {
  game: GameView;
  me: number | null;
  players: Address[];
  nameOf: (a?: string) => string | undefined;
  reads: ReturnType<typeof useReads>;
  speak: boolean;
  say: (text: string) => Promise<void>;
}) {
  const [focus, setFocus] = useState<number | null>(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const seats = aliveSeats(game).filter((s) => s !== me);
  if (!seats.length) return null;
  const f = focus !== null && seats.includes(focus) ? focus : null;
  const label = (s: number) => nameOf(players[s]) ?? `Seat ${s + 1}`;
  const toggle = (s: number, read: "suspect" | "trusted") => reads.mark(s, reads.marks[s] === read ? null : read);
  const callout = async (kind: Callout) => {
    if (f === null) return;
    setSending(true);
    setError(null);
    try {
      await say(calloutLine(kind, f));
      if (kind === "accuse") reads.mark(f, "suspect");
      if (kind === "vouch") reads.mark(f, "trusted");
    } catch {
      setError("Could not reach the chat relays. Try again.");
    } finally {
      setSending(false);
    }
  };
  return (
    <div className="reads">
      <p className="reads-head">
        Your reads <span>only you see these</span>
      </p>
      <div className="reads-chips">
        {seats.map((s) => (
          <button
            key={s}
            className={`read-chip ${reads.marks[s] ?? ""} ${f === s ? "on" : ""}`}
            title={label(s)}
            aria-pressed={f === s}
            onClick={() => setFocus(f === s ? null : s)}
          >
            {s + 1}
            {reads.marks[s] === "suspect" ? <i>?</i> : reads.marks[s] === "trusted" ? <i>✓</i> : null}
          </button>
        ))}
      </div>
      {f === null ? (
        <p className="fine">Pick a seat to mark it{speak ? ", or call it out to the table" : ""}.</p>
      ) : (
        <div className="reads-actions">
          <span className="reads-who">
            {label(f)}
            {nameOf(players[f]) ? ` · seat ${f + 1}` : ""}
          </span>
          <div className="reads-row">
            <button className={reads.marks[f] === "suspect" ? "on suspect" : ""} onClick={() => toggle(f, "suspect")}>
              Suspect
            </button>
            <button className={reads.marks[f] === "trusted" ? "on trusted" : ""} onClick={() => toggle(f, "trusted")}>
              Trust
            </button>
          </div>
          {speak && (
            <div className="reads-row aloud">
              <span>Say it</span>
              <button disabled={sending} onClick={() => void callout("accuse")}>
                Accuse
              </button>
              <button disabled={sending} onClick={() => void callout("vouch")}>
                Vouch
              </button>
              <button disabled={sending} onClick={() => void callout("ask")}>
                Question
              </button>
            </div>
          )}
          {error && <p className="error">{error}</p>}
        </div>
      )}
    </div>
  );
}

/** After the game: post the result with a link to this table (the player edits the post before sending). */
function ShareOnX({ game, me, role, won }: { game: GameView; me: number | null; role: number | null; won: boolean }) {
  const side = game.winner === 2 ? "The Shades took the village" : "The village caught every Shade";
  const mine =
    me === null || role === null
      ? ""
      : role === 4 && game.jesterWon
        ? " I was the Jester and talked my way into being banished: a win."
        : ` I was the ${ROLES[role].name} and ${won ? "won" : "lost"}.`;
  const text = `${side} at table #${game.id.toString()} of Ciphervale.${mine} Roles dealt by encrypted onchain randomness, every move sealed with FHE, every role audited onchain.`;
  const url = `${window.location.origin}/#/table/${game.id.toString()}`;
  return (
    <a
      className="btn btn-ghost wide share-x"
      href={`https://x.com/intent/tweet?text=${encodeURIComponent(text)}&url=${encodeURIComponent(url)}`}
      target="_blank"
      rel="noreferrer"
    >
      <span aria-hidden="true">𝕏</span> Share the result
    </a>
  );
}

/** This computer's clock is off: say so, since the timers (which follow Sepolia) differ from it. */
function ClockNote() {
  const off = useClockOffset();
  if (Math.abs(off) < 20) return null;
  const a = Math.abs(off);
  const span = a >= 60 ? `${Math.floor(a / 60)} min${a % 60 ? ` ${a % 60} s` : ""}` : `${a} s`;
  return (
    <p className="clock-note">
      Your computer's clock is {span} {off > 0 ? "behind" : "ahead"}. Timers here follow Sepolia's clock, so they stay right.
    </p>
  );
}

// ---------------------------------------------------------------------------------------------
// End of game audit
// ---------------------------------------------------------------------------------------------

function Unmasking({
  game,
  players,
  revealed,
  chronicle,
  nameOf,
}: {
  game: GameView;
  players: Address[];
  revealed: number[];
  chronicle: ChronicleEntry[];
  nameOf: (a?: string) => string | undefined;
}) {
  const audit = chronicle.find((e) => e.kind === "RolesAudited");
  return (
    <section className="unmask">
      <h2 className="section-title">{game.winner === 2 ? "The Shades prevail" : "The village prevails"}</h2>
      {game.jesterWon && <p className="jester-note">…and the Jester, banished by the village, laughed last. They win too.</p>}
      <div className="unmask-grid">
        {players.map((p, s) => {
          const r = revealed[s];
          const known = r !== undefined && r !== NO_SEAT;
          return (
            <div key={p} className={`unmask-card ${known ? `tone-${roleTone(r)}` : ""}`} style={{ animationDelay: `${s * 90}ms` }}>
              <span className="unmask-figure">
                <Villager look={lookFor(p)} lit={known && r !== 1} size={62} />
                {known && (
                  <span className="unmask-emblem">
                    <RoleEmblem role={r} size={34} />
                  </span>
                )}
              </span>
              <span className="unmask-role">{known ? ROLES[r].name : "sealed"}</span>
              <span className="mono dim">
                seat {s + 1} · {nameOf(p) ?? shortAddr(p)}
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

function Chronicle({
  game,
  entries,
  me,
  players,
  nameOf,
}: {
  game: GameView;
  entries: ChronicleEntry[];
  me: number | null;
  players: Address[];
  nameOf: (a?: string) => string | undefined;
}) {
  const lines = useMemo(() => entries.map((e) => describe(e, me, (s) => nameOf(players[s]))).filter(Boolean) as Line[], [entries, me, nameOf, players]);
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

function describe(e: ChronicleEntry, me: number | null, nameAt: (seat: number) => string | undefined): Line | null {
  const a = e.args;
  const seat = (k = "seat") => {
    const s = Number(a[k]);
    const label = nameAt(s) ? `${nameAt(s)} (seat ${s + 1})` : `Seat ${s + 1}`;
    return s === me ? `${label} (you)` : label;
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
      const r = roleWithArticle(Number(a.role));
      return a.atNight
        ? { ...base, kind: "death", verified: true, text: `${seat()} was taken in the night. They were ${r}.` }
        : { ...base, kind: "death", verified: true, text: `The village banished ${seat().toLowerCase()}. They were ${r}.` };
    }
    case "NobodyDied":
      return a.atNight
        ? { ...base, kind: "omen", verified: true, text: "Dawn. Nobody fell tonight." }
        : { ...base, kind: "omen", verified: true, text: "The vote was split. Nobody is banished." };
    case "NightLogVerified":
      return { ...base, kind: "omen", verified: true, text: "The full night log was unsealed and verified against the KMS signatures." };
    case "JesterWon":
      return { ...base, kind: "omen", text: `${seat()} was the Jester. Banishing them was exactly what they wanted: the Jester wins.` };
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
