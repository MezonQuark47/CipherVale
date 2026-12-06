import { useEffect, useRef, useState, type RefObject } from "react";
import { useQuery } from "@tanstack/react-query";
import gsap from "gsap";
import type { Hex } from "viem";
import { usePublicClient } from "wagmi";
import { EXPLORER, GAME, GAME_ABI } from "../config";
import { Phase, ROLES, aliveSeats, hasActed, type ChronicleEntry, type GameView } from "../lib/game";

const short = (h?: string) => (h ? `${h.slice(0, 6)}…${h.slice(-4)}` : "—");
const ZERO = /^0x0*$/;

// ---------------------------------------------------------------------------------------------
// HUD: the phase, the contract sigil (a timer), how many lanterns are lit, and the two tools
// ---------------------------------------------------------------------------------------------

const RAIL: [string, number[]][] = [
  ["Night", [Phase.Night]],
  ["Dawn", [Phase.NightReveal]],
  ["Day", [Phase.Day]],
  ["Verdict", [Phase.DayReveal]],
];

export function Hud(props: {
  game: GameView;
  now: number;
  title: string;
  sub: string;
  xray: boolean;
  hood: boolean;
  onXray: () => void;
  onHood: () => void;
}) {
  const { game, now, title, sub, xray, hood, onXray, onHood } = props;
  const timed = game.phase === Phase.Night || game.phase === Phase.Day;
  const reckoning = game.phase === Phase.NightReveal || game.phase === Phase.DayReveal || game.phase === Phase.FinalReveal;
  const total = game.phase === Phase.Night ? game.nightSeconds : game.daySeconds;
  const left = Math.max(0, game.deadline - now);
  const frac = timed && total ? left / total : game.phase === Phase.Lobby ? game.playerCount / game.maxPlayers : 1;
  const alive = aliveSeats(game);
  const acted = alive.filter((s) => hasActed(game, s)).length;
  const cur = RAIL.findIndex(([, ps]) => ps.includes(game.phase));
  const ticks = Array.from({ length: 36 }, (_, t) => {
    const a = (t / 36) * Math.PI * 2;
    const r2 = t % 3 ? 47 : 50;
    return <line key={t} x1={59 + Math.cos(a) * 44} y1={59 + Math.sin(a) * 44} x2={59 + Math.cos(a) * r2} y2={59 + Math.sin(a) * r2} stroke="#ffb547" strokeWidth="1" opacity=".45" />;
  });
  const sigilText = timed ? `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}` : game.phase === Phase.Lobby ? `${game.playerCount}/${game.maxPlayers}` : reckoning ? "…" : "✦";
  const sigilLabel = game.phase === Phase.Night ? "contract · until dawn" : game.phase === Phase.Day ? "contract · until the vote" : reckoning ? "contract · reckoning" : game.phase === Phase.Lobby ? "contract · gathering" : "contract · sealed";

  return (
    <div className="ll-hud">
      <div className="ll-phase">
        <small>
          Table {game.id.toString()} · {game.entryFee > 0n ? "staked" : "free"} · {game.phase === Phase.Lobby ? game.maxPlayers : game.playerCount} souls
          {game.withJester && " · jester"}
        </small>
        <h1>{title}</h1>
        <p>{sub}</p>
        {game.phase !== Phase.Lobby && (
          <div className="ll-phases">
            {RAIL.map(([label], i) => (
              <span key={label} className={i === cur ? "on" : cur > i || game.phase >= Phase.FinalReveal ? "past" : ""}>
                {label}
                {i === 0 || i === 2 ? ` ${game.round}` : ""}
              </span>
            ))}
          </div>
        )}
      </div>
      <div className={`ll-sigil ${reckoning ? "busy" : ""}`} title="The contract: every sealed move flies here">
        <svg viewBox="0 0 118 118">
          <circle cx="59" cy="59" r="54" fill="rgba(5,7,11,.6)" stroke="rgba(201,214,227,.12)" strokeWidth="2" />
          <circle cx="59" cy="59" r="54" fill="none" stroke="#ffb547" strokeWidth="2" strokeDasharray="339" strokeDashoffset={339 * (1 - frac)} strokeLinecap="round" transform="rotate(-90 59 59)" style={{ transition: "stroke-dashoffset 1s linear" }} />
          <g className="ring">{ticks}</g>
        </svg>
        <b>{sigilText}</b>
        <small>{sigilLabel}</small>
        <div className="pulse" />
      </div>
      <div className="ll-hud-r">
        <div className="ll-count">
          {timed ? (
            <>
              <b>
                {acted} / {alive.length}
              </b>
              {game.phase === Phase.Night ? "lanterns lit" : "ballots cast"}
            </>
          ) : game.phase === Phase.Lobby ? (
            <>
              <b>
                {game.playerCount} / {game.maxPlayers}
              </b>
              souls seated
            </>
          ) : (
            <>
              <b>{alive.length}</b>still standing
            </>
          )}
        </div>
        <div className="ll-tools">
          <button className={`ll-tool ${xray ? "on" : ""}`} onClick={onXray} title="See the table the way Sepolia sees it">
            X-ray<kbd>X</kbd>
          </button>
          <button className={`ll-tool ${hood ? "on" : ""}`} onClick={onHood} title="Chain feed, access control and FHE cost">
            Under the hood<kbd>D</kbd>
          </button>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Under the hood: live chain feed, who may decrypt what, and what the FHE work costs
// ---------------------------------------------------------------------------------------------

function feedLine(e: ChronicleEntry): string {
  const a = e.args;
  const seat = a.seat !== undefined ? `seat ${Number(a.seat) + 1}` : "";
  switch (e.kind) {
    case "NightActionSubmitted":
      return `${seat} · round ${Number(a.round)} · target encrypted`;
    case "DayVoteSubmitted":
      return `${seat} · round ${Number(a.round)} · ballot encrypted`;
    case "PhaseChanged":
      return `→ phase ${Number(a.phase)} · round ${Number(a.round)}`;
    case "PlayerDied":
      return `${seat} · role ${ROLES[Number(a.role)]?.name ?? "?"} · KMS-verified`;
    case "NobodyDied":
      return "verdict: nobody · KMS-verified";
    case "RolesDealt":
      return `${Number(a.playerCount)} roles from FHE.randEuint32`;
    case "RolesAudited":
      return "all roles unsealed · FHE.checkSignatures";
    case "NightLogVerified":
      return "night log unsealed · FHE.checkSignatures";
    case "GameEnded":
      return Number(a.winner) === 2 ? "Shades win" : "village wins";
    default:
      return seat;
  }
}

const HCU: [string, number][] = [
  ["startGame (8 seats)", 13.5],
  ["submitNightAction", 2.5],
  ["closeNight", 2.7],
  ["submitDayVote", 1.0],
  ["closeDay", 3.0],
];

export function Hood(props: { open: boolean; game: GameView; me: number | null; role: number | null; entries: ChronicleEntry[]; pending: Hex[] }) {
  const { open, game, me, role, entries, pending } = props;
  const client = usePublicClient();
  const mine = useQuery({
    queryKey: ["myHandles", GAME, game.id.toString(), me, game.round, game.phase],
    enabled: Boolean(open && client && me !== null && game.phase >= Phase.Night),
    queryFn: async () => {
      const read = (fn: string, args: unknown[]) => client!.readContract({ address: GAME, abi: GAME_ABI, functionName: fn, args }) as Promise<Hex>;
      const lastNight = game.phase === Phase.Night ? game.round - 1 : game.round;
      const [roleH, maskH, insightH, noticeH] = await Promise.all([
        read("roleHandle", [game.id, me]),
        read("shadeMaskHandle", [game.id, me]),
        lastNight >= 1 ? read("insightHandle", [game.id, lastNight, me]) : Promise.resolve("0x0" as Hex),
        lastNight >= 1 ? read("noticeHandle", [game.id, lastNight, me]) : Promise.resolve("0x0" as Hex),
      ]);
      return { roleH, maskH, insightH, noticeH, lastNight };
    },
  });
  const [bars, setBars] = useState(false);
  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => setBars(true), 80);
    return () => clearTimeout(t);
  }, [open]);

  const d = mine.data;
  const acl: { k: string; h?: string; who: string[]; note: string }[] = [];
  if (me === null) acl.push({ k: "you are watching", who: [], note: "spectators can decrypt nothing but published verdicts" });
  else if (game.phase === Phase.Lobby) acl.push({ k: "role", who: [], note: "not dealt yet: drawn with FHE.randEuint32 when the host begins" });
  else {
    acl.push({ k: "your role", h: d?.roleH, who: ["you", "contract"], note: role !== null ? `decrypted in your browser → ${ROLES[role].name}` : "only your permit can open it" });
    acl.push({ k: "Shade kin mask", h: d?.maskH, who: ["you", "contract"], note: role === 1 ? "you see your kin" : "empty unless you are a Shade" });
    if (d && d.lastNight >= 1 && !ZERO.test(d.insightH)) acl.push({ k: `Oracle insight · night ${d.lastNight}`, h: d.insightH, who: ["you", "contract"], note: "meaningful only if you are the Oracle" });
    if (d && d.lastNight >= 1 && !ZERO.test(d.noticeH)) acl.push({ k: `private notice · night ${d.lastNight}`, h: d.noticeH, who: ["you"], note: "encrypted error code instead of a revert" });
  }
  if (pending.length) acl.push({ k: "verdict handles", h: pending[0], who: ["everyone"], note: `${pending.length} value(s) marked publicly decryptable` });

  const feed = [...entries].reverse().slice(0, 40);

  return (
    <div className="ll-hood" aria-hidden={!open}>
      <div>
        <h6>
          Chain feed{" "}
          <span>
            Sepolia ·{" "}
            <a href={`${EXPLORER}/address/${GAME}`} target="_blank" rel="noreferrer">
              {short(GAME)}
            </a>
          </span>
        </h6>
        <div className="ll-feed">
          {feed.length === 0 && <i>No events yet.</i>}
          {feed.map((e) => (
            <div className="ev" key={e.key}>
              <span className="blk">#{Number(e.block).toLocaleString("en")}</span>
              <span>
                <b>{e.kind}</b> <i>{feedLine(e)}</i>
                <br />
                <a href={`${EXPLORER}/tx/${e.tx}`} target="_blank" rel="noreferrer">
                  tx {short(e.tx)} ↗
                </a>
              </span>
            </div>
          ))}
        </div>
      </div>
      <div>
        <h6>
          Your secrets · ACL <span>who may decrypt</span>
        </h6>
        <div className="ll-acl">
          {acl.map((a) => (
            <div className="item" key={a.k}>
              <div className="top">
                {a.k}
                <span>{a.h ? short(a.h) : ""}</span>
              </div>
              <div className="who">
                {a.who.map((w) => (
                  <em key={w} className={w === "contract" ? "c" : ""}>
                    {w}
                  </em>
                ))}
                <span>{a.note}</span>
              </div>
            </div>
          ))}
        </div>
      </div>
      <div>
        <h6>
          FHE cost · HCU <span>measured in tests</span>
        </h6>
        <div className="ll-hcu">
          {HCU.map(([n, v]) => (
            <div className="bar" key={n}>
              {n}
              <b>{v}M / 20M</b>
              <div className="track2">
                <i style={{ width: bars ? `${(v / 20) * 100}%` : 0 }} />
              </div>
            </div>
          ))}
          <p className="note">
            Verdicts are opened with <b>FHE.makePubliclyDecryptable</b> and accepted only after <b>FHE.checkSignatures</b> — KMS-signed and
            replay-proof.
          </p>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// A short title card when you sit down at a table
// ---------------------------------------------------------------------------------------------

export function TableIntro({ stage, id, title, souls }: { stage: RefObject<HTMLElement | null>; id: bigint; title: string; souls: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const tl = useRef<gsap.core.Timeline | null>(null);
  // Played once per table and browser session; coming back to the table goes straight in.
  const seenKey = `cv:intro:${id}`;
  const [done, setDone] = useState(() => {
    try {
      return sessionStorage.getItem(seenKey) !== null;
    } catch {
      return false;
    }
  });
  // A passive effect: the stage's ref is attached only after children's layout effects run.
  useEffect(() => {
    const st = stage.current;
    if (!st || !ref.current) return;
    try {
      sessionStorage.setItem(seenKey, "1");
    } catch {
      /* storage unavailable */
    }
    const ctx = gsap.context(() => {
      const ui = st.querySelectorAll(".ll-hud, .ll-col");
      tl.current = gsap
        .timeline({ onComplete: () => setDone(true) })
        .set(st.querySelector(".ll-world"), { scale: 1.12, filter: "blur(6px)" })
        .set(ui, { opacity: 0 })
        .from(ref.current!.querySelector("small"), { opacity: 0, y: 10, duration: 0.6 })
        .from(ref.current!.querySelector("h1"), { opacity: 0, y: 30, filter: "blur(10px)", duration: 1 }, "-=.3")
        .from(ref.current!.querySelector("p"), { opacity: 0, duration: 0.6 }, "-=.4")
        .to(ref.current, { autoAlpha: 0, duration: 1 }, "+=.6")
        .to(st.querySelector(".ll-world"), { scale: 1, filter: "blur(0px)", duration: 2.2, ease: "power3.out", clearProps: "scale,filter" }, "<")
        .from(st.querySelectorAll(".ll-seat"), { y: -40, opacity: 0, stagger: 0.09, duration: 0.8, ease: "back.out(1.6)", clearProps: "opacity" }, "-=1.6")
        .to(ui, { opacity: 1, duration: 0.8, stagger: 0.12, clearProps: "opacity" }, "-=.9");
    }, stage);
    return () => ctx.revert();
    // Played once, when the table first opens.
  }, [stage, seenKey]);
  if (done) return null;
  return (
    <div className="ll-intro" ref={ref} onClick={() => tl.current?.progress(1)}>
      <div>
        <small>Ciphervale · table {id.toString()}</small>
        <h1>{title}</h1>
        <p>{souls} souls · one fire · nobody knows</p>
      </div>
    </div>
  );
}
