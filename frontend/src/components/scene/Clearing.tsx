import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import type { Address } from "viem";
import { NO_SEAT, Phase, ROLES, hasActed, isAlive, shortAddr, type ChronicleEntry, type GameView } from "../../lib/game";
import type { ReadMarks } from "../../lib/reads";
import type { TalkMessage } from "../../lib/talk";

type Secrets = { role: number | null; mask: number; visions: Record<number, { seat: number; shade: boolean | null }> };

const HEX = "0123456789abcdef";
const BUBBLE_SECONDS = 9;

/** Seat i of n on the clearing's ellipse, in the 1600x900 scene space (seat 0 nearest the viewer). */
function seatSpot(i: number, n: number, me: number | null) {
  // Rotate the ring so the player's own seat sits at the front.
  const k = me !== null ? (i - me + n) % n : i;
  const a = Math.PI / 2 + (k / n) * Math.PI * 2;
  return { x: 800 + Math.cos(a) * 400, y: 560 + Math.sin(a) * 135, depth: (Math.sin(a) + 1) / 2 };
}

const GROUND = `<defs><radialGradient id="ll-clear" cx="50%" cy="50%"><stop offset="0" stop-color="#ff9a3d" stop-opacity=".22"/><stop offset=".5" stop-color="#ff9a3d" stop-opacity=".05"/><stop offset="1" stop-color="#000" stop-opacity="0"/></radialGradient><radialGradient id="ll-moonG"><stop offset="0" stop-color="#fff6e2"/><stop offset=".7" stop-color="#dfe7f0"/><stop offset="1" stop-color="#dfe7f0" stop-opacity="0"/></radialGradient></defs>
<circle cx="1110" cy="190" r="60" fill="url(#ll-moonG)" opacity=".14"/><circle class="ll-moon" cx="1110" cy="190" r="24" fill="#e9eef4" opacity=".75"/>
<path d="M0 420 Q240 360 520 400 T1100 380 T1600 410 L1600 900 L0 900Z" fill="#0b1119"/>
${([[70, 430, 1.3], [200, 400, 0.9], [330, 420, 1.1], [1290, 410, 1], [1420, 400, 1.2], [1540, 440, 1.4], [980, 395, 0.7], [610, 405, 0.7]] as const).map(([x, y, s]) => `<path transform="translate(${x} ${y}) scale(${s})" d="M0 -110 L26 -55 L13 -55 L33 -18 L-33 -18 L-13 -55 L-26 -55 Z" fill="#070b11"/>`).join("")}
<path d="M0 470 Q300 420 600 450 T1200 430 T1600 460 L1600 900 L0 900Z" fill="#0a0f16"/>
<ellipse cx="800" cy="560" rx="560" ry="200" fill="url(#ll-clear)"/>
<ellipse cx="800" cy="560" rx="400" ry="135" fill="none" stroke="rgba(201,214,227,.1)" stroke-dasharray="2 10"/>
<g transform="translate(800 488) scale(.55)"><ellipse rx="90" ry="20" fill="#ff8a3d" opacity=".25"/><path d="M-22 0 Q-28 -56 0 -92 Q6 -52 26 -44 Q30 -18 22 0Z" fill="#ffb547"><animate attributeName="d" dur="1.4s" repeatCount="indefinite" values="M-22 0 Q-28 -56 0 -92 Q6 -52 26 -44 Q30 -18 22 0Z;M-22 0 Q-20 -60 4 -98 Q2 -50 24 -40 Q32 -20 22 0Z;M-22 0 Q-28 -56 0 -92 Q6 -52 26 -44 Q30 -18 22 0Z"/></path><path d="M-9 0 Q-12 -30 3 -52 Q9 -26 12 0Z" fill="#fff1c9"/></g>`;

function Hooded({ id, me, kin }: { id: string; me: boolean; kin: boolean }) {
  const eye = me ? "#ffb547" : kin ? "#ff6a4a" : "#9fb2c8";
  return (
    <svg className="fig" width="70" height="110" viewBox="0 0 70 110" aria-hidden="true">
      <defs>
        <radialGradient id={id}>
          <stop offset="0" stopColor="#ffb547" stopOpacity=".9" />
          <stop offset="1" stopColor="#ffb547" stopOpacity="0" />
        </radialGradient>
      </defs>
      <circle className="lglow" cx="52" cy="80" r="26" fill={`url(#${id})`} />
      <path d="M35 4 C17 4 10 24 11 44 L4 104 L66 104 L59 44 C60 24 53 4 35 4Z" fill={me ? "#2a2018" : kin ? "#2a1513" : "#161d29"} />
      <ellipse cx="35" cy="38" rx="12" ry="15" fill="#05070b" />
      <circle cx="30" cy="38" r="1.6" fill={eye} />
      <circle cx="40" cy="38" r="1.6" fill={eye} />
      <line x1="52" y1="62" x2="52" y2="72" stroke="#3a4658" />
      <rect className="lamp" x="46" y="72" width="12" height="16" rx="3" fill="#1b2230" />
    </svg>
  );
}

function GraveFig({ role }: { role: number | null }) {
  return (
    <svg className="fig" width="70" height="110" viewBox="0 0 70 110" aria-hidden="true">
      <path d="M15 104 L15 52 Q15 30 35 30 Q55 30 55 52 L55 104Z" fill="#1a212c" stroke="rgba(201,214,227,.18)" />
      <text x="35" y="72" textAnchor="middle" fontFamily="Bodoni Moda" fontStyle="italic" fontSize="11" fill={role === 1 ? "#ff8f78" : "#c9d6e3"} opacity=".85">
        {role !== null ? ROLES[role].name : "?"}
      </text>
    </svg>
  );
}

function EmptyFig() {
  return (
    <svg className="fig" width="70" height="110" viewBox="0 0 70 110" aria-hidden="true">
      <path d="M35 4 C17 4 10 24 11 44 L4 104 L66 104 L59 44 C60 24 53 4 35 4Z" fill="none" stroke="rgba(201,214,227,.25)" strokeDasharray="3 5" />
    </svg>
  );
}

type Packet = { from: { x: number; y: number }; to: { x: number; y: number }; c: { x: number; y: number }; t0: number; dur: number; chars: string; color: string; onDone?: () => void };

export function Clearing(props: {
  stage: RefObject<HTMLElement | null>;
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
  blocked?: number | null;
  nameOf: (a?: string) => string | undefined;
  entries: ChronicleEntry[];
  entriesLoaded: boolean;
  handles: Record<number, string>;
  reads?: ReadMarks;
}) {
  const { stage, game, players, revealed, me, secrets, selected, onSelect, selectable, now, talk, blocked, nameOf, entries, entriesLoaded, handles, reads = {} } = props;
  const world = useRef<HTMLDivElement>(null);
  const fx = useRef<HTMLCanvasElement>(null);
  const [box, setBox] = useState({ w: 1600, h: 900 });
  const [tip, setTip] = useState<{ seat: number; x: number; y: number } | null>(null);
  const packets = useRef<Packet[]>([]);
  const dust = useRef<{ x: number; y: number; vx: number; vy: number; life: number; color: string }[]>([]);

  const lobby = game.phase === Phase.Lobby;
  const count = lobby ? game.maxPlayers : game.playerCount;
  const timed = game.phase === Phase.Night || game.phase === Phase.Day;
  const kinMask = secrets.role === 1 ? secrets.mask : 0;
  const visions = new Map(Object.values(secrets.visions).filter((v) => v.shade !== null).map((v) => [v.seat, v.shade]));
  const bubbles = new Map<number, string>();
  // Messages are stamped with Sepolia time; one stamped far ahead (a sender's clock off) must not stick.
  for (const m of talk) if (now - m.at < BUBBLE_SECONDS && now - m.at > -30 && !m.text.startsWith("::")) bubbles.set(m.seat, m.text);

  // Track the world's size: the scene is drawn "slice"-fitted, seats follow the same mapping.
  useLayoutEffect(() => {
    const el = world.current!;
    const ro = new ResizeObserver(() => setBox({ w: el.offsetWidth, h: el.offsetHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const scale = Math.max(box.w / 1600, box.h / 900);
  const toBox = (x: number, y: number) => ({ x: box.w / 2 + (x - 800) * scale, y: box.h / 2 + (y - 450) * scale });

  // Camera drift with the mouse.
  useEffect(() => {
    const st = stage.current;
    if (!st) return;
    const move = (e: MouseEvent) => {
      const r = st.getBoundingClientRect();
      const dx = (e.clientX - r.left) / r.width - 0.5;
      const dy = (e.clientY - r.top) / r.height - 0.5;
      if (world.current) world.current.style.transform = `translate(${-dx * 22}px, ${-dy * 10}px)`;
    };
    st.addEventListener("mousemove", move);
    return () => st.removeEventListener("mousemove", move);
  }, [stage]);

  // Particles: fireflies, sparks from the fire, ciphertext packets and dust.
  useEffect(() => {
    const cv = fx.current!;
    const ctx = cv.getContext("2d")!;
    let flies: { x: number; y: number; vx: number; vy: number; p: number }[] = [];
    let sparks: { x: number; y: number; vx: number; vy: number; life: number }[] = [];
    let raf = 0;
    const size = () => {
      const r = cv.getBoundingClientRect();
      cv.width = r.width * devicePixelRatio;
      cv.height = r.height * devicePixelRatio;
      ctx.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0);
      flies = Array.from({ length: 26 }, () => ({ x: Math.random() * r.width, y: r.height * (0.35 + Math.random() * 0.55), vx: (Math.random() - 0.5) * 0.4, vy: (Math.random() - 0.5) * 0.3, p: Math.random() * 6 }));
    };
    const fire = () => {
      const w = world.current!;
      const sc = Math.max(w.offsetWidth / 1600, w.offsetHeight / 900);
      const wr = w.getBoundingClientRect();
      const cr = cv.getBoundingClientRect();
      return { x: wr.left - cr.left + w.offsetWidth / 2, y: wr.top - cr.top + w.offsetHeight / 2 + (470 - 450) * sc };
    };
    const bez = (a: Packet["from"], c: Packet["c"], b: Packet["to"], t: number) => {
      const u = 1 - t;
      return { x: u * u * a.x + 2 * u * t * c.x + t * t * b.x, y: u * u * a.y + 2 * u * t * c.y + t * t * b.y };
    };
    const draw = (now: number) => {
      const w = cv.width / devicePixelRatio;
      const h = cv.height / devicePixelRatio;
      ctx.clearRect(0, 0, w, h);
      const day = stage.current?.dataset.sky === "day";
      for (const f of flies) {
        f.p += 0.03;
        f.x += f.vx + Math.sin(f.p) * 0.2;
        f.y += f.vy + Math.cos(f.p * 0.7) * 0.15;
        if (f.x < 0) f.x = w;
        if (f.x > w) f.x = 0;
        if (f.y < h * 0.3) f.vy = Math.abs(f.vy);
        if (f.y > h) f.vy = -Math.abs(f.vy);
        ctx.fillStyle = `rgba(255,214,120,${day ? 0.08 : 0.35 + Math.sin(f.p * 2) * 0.35})`;
        ctx.shadowColor = "rgba(255,190,80,.9)";
        ctx.shadowBlur = 10;
        ctx.beginPath();
        ctx.arc(f.x, f.y, 1.6, 0, 6.28);
        ctx.fill();
      }
      ctx.shadowBlur = 0;
      const fp = fire();
      if (Math.random() < 0.5) sparks.push({ x: fp.x + (Math.random() - 0.5) * 20, y: fp.y, vx: (Math.random() - 0.5) * 0.7, vy: -1 - Math.random() * 1.6, life: 1 });
      sparks = sparks.filter((s) => (s.life -= 0.012) > 0);
      for (const s of sparks) {
        s.x += s.vx + Math.sin(s.y / 20) * 0.3;
        s.y += s.vy;
        ctx.fillStyle = `rgba(255,${(150 + s.life * 80) | 0},60,${s.life})`;
        ctx.fillRect(s.x, s.y, 2, 2);
      }
      dust.current = dust.current.filter((d) => (d.life -= 0.015) > 0);
      for (const d of dust.current) {
        d.x += d.vx;
        d.y += d.vy;
        d.vy += 0.03;
        ctx.fillStyle = `rgba(${d.color},${d.life * 0.8})`;
        ctx.fillRect(d.x, d.y, 2, 2);
      }
      ctx.font = "12px 'Spline Sans Mono', monospace";
      ctx.textAlign = "center";
      packets.current = packets.current.filter((pk) => {
        const t = Math.min(1, (now - pk.t0) / pk.dur);
        const e = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
        for (let k = 0; k < 14; k++) {
          const p = bez(pk.from, pk.c, pk.to, Math.max(0, e - k * 0.018));
          ctx.fillStyle = `rgba(${pk.color},${(1 - k / 14) * 0.95})`;
          ctx.shadowColor = `rgba(${pk.color},.9)`;
          ctx.shadowBlur = k === 0 ? 14 : 0;
          ctx.fillText(pk.chars[k] ?? "0", p.x, p.y);
        }
        ctx.shadowBlur = 0;
        if (t >= 1) {
          pk.onDone?.();
          return false;
        }
        return true;
      });
      raf = requestAnimationFrame(draw);
    };
    size();
    raf = requestAnimationFrame(draw);
    addEventListener("resize", size);
    return () => {
      cancelAnimationFrame(raf);
      removeEventListener("resize", size);
    };
  }, [stage]);

  // New chain events become motion: sealed moves fly to the contract, the fallen turn to dust.
  const seen = useRef<Set<string> | null>(null);
  useEffect(() => {
    if (!entriesLoaded) return;
    if (seen.current === null) {
      seen.current = new Set(entries.map((e) => e.key));
      return;
    }
    const st = stage.current;
    const cv = fx.current;
    if (!st || !cv) return;
    const cr = cv.getBoundingClientRect();
    const center = (el: Element | null) => {
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { x: r.left - cr.left + r.width / 2, y: r.top - cr.top + r.height / 2 };
    };
    for (const e of entries) {
      if (seen.current.has(e.key)) continue;
      seen.current.add(e.key);
      const seat = Number(e.args.seat);
      if (e.kind === "NightActionSubmitted" || e.kind === "DayVoteSubmitted") {
        const from = center(st.querySelector(`.ll-seat[data-i="${seat}"] .lamp`));
        const to = center(st.querySelector(".ll-sigil"));
        if (!from || !to) continue;
        const night = e.kind === "NightActionSubmitted";
        packets.current.push({
          from,
          to,
          c: { x: (from.x + to.x) / 2 + (Math.random() - 0.5) * 120, y: Math.min(from.y, to.y) - 160 },
          t0: performance.now(),
          dur: 1400,
          chars: Array.from({ length: 16 }, () => HEX[(Math.random() * 16) | 0]).join(""),
          color: night ? "255,181,71" : "201,214,227",
          onDone: () => {
            const p = st.querySelector(".ll-sigil .pulse");
            if (!p) return;
            p.classList.remove("go");
            void (p as HTMLElement).offsetWidth;
            p.classList.add("go");
          },
        });
      }
      if (e.kind === "PlayerDied") {
        const at = center(st.querySelector(`.ll-seat[data-i="${seat}"]`));
        if (at) for (let k = 0; k < 70; k++) dust.current.push({ x: at.x, y: at.y, vx: (Math.random() - 0.5) * 3, vy: -Math.random() * 3, life: 1, color: Number(e.args.role) === 1 ? "255,143,120" : "201,214,227" });
      }
    }
  }, [entries, entriesLoaded, stage]);

  // Beam from the player to the chosen seat.
  let beam = "";
  if (me !== null && selected !== null && selected !== me) {
    const a = seatSpot(me, count, me);
    const t = seatSpot(selected, count, me);
    beam = `M${a.x} ${a.y - 70} Q 800 ${Math.min(a.y, t.y) - 200} ${t.x} ${t.y - 60}`;
  }

  const tipFor = (s: number) => {
    const p = players[s];
    const dead = !lobby && !isAlive(game, s);
    const role = revealed[s] !== undefined && revealed[s] !== NO_SEAT ? revealed[s] : null;
    const status = s >= game.playerCount ? "empty seat" : dead ? "fallen · role public" : timed ? (hasActed(game, s) ? "sealed ✓" : "deciding…") : lobby ? "seated" : "waiting";
    const roleText = role !== null ? ROLES[role].name : s === me ? (secrets.role !== null ? `${ROLES[secrets.role].name} (only you)` : "break your seal") : "sealed";
    return { p, status, roleText };
  };

  return (
    <>
      <div className="ll-world" ref={world}>
        <div className="ll-sky" />
        <div className="ll-sky dawn" />
        <div className="ll-sky day" />
        <svg className="ll-ground" viewBox="0 0 1600 900" preserveAspectRatio="xMidYMid slice" dangerouslySetInnerHTML={{ __html: GROUND }} />
        <svg className="ll-ground" viewBox="0 0 1600 900" preserveAspectRatio="xMidYMid slice" style={{ zIndex: 13, pointerEvents: "none" }}>
          <defs>
            <linearGradient id="ll-beamGrad" x1="0" x2="1">
              <stop offset="0" stopColor="#ffb547" />
              <stop offset="1" stopColor="#ffe3b0" />
            </linearGradient>
          </defs>
          {beam && <path className="ll-beam" d={beam} />}
        </svg>
        <div className="ll-fog f1" />
        <div className="ll-fog f2" />
        <div className="ll-seats">
          {Array.from({ length: count }, (_, s) => {
            const spot = seatSpot(s, count, me);
            const pos = toBox(spot.x, spot.y);
            const empty = s >= game.playerCount;
            const dead = !empty && !lobby && !isAlive(game, s);
            const role = revealed[s] !== undefined && revealed[s] !== NO_SEAT ? revealed[s] : null;
            const isMe = s === me;
            const kin = (kinMask & (1 << s)) !== 0 && !isMe;
            const vision = visions.get(s);
            const lit = !empty && !dead && timed && hasActed(game, s);
            const isBlocked = blocked !== null && blocked !== undefined && blocked === s && !dead;
            // The contract ignores a Shade's mark on a Shade (itself included), so those seats are not offered.
            const shadeSeat = secrets.role === 1 && game.phase === Phase.Night && (isMe || (secrets.mask & (1 << s)) !== 0);
            const pickable = selectable && !empty && !dead && !isBlocked && !shadeSeat;
            const bubble = bubbles.get(s);
            const name = empty ? "empty" : isMe ? (nameOf(players[s]) ?? "You") : (nameOf(players[s]) ?? shortAddr(players[s]));
            const cls = ["ll-seat", isMe && "me", dead && "dead", empty && "empty", pickable && "pickable", lit && "sealed", selected === s && "target"].filter(Boolean).join(" ");
            return (
              <button
                key={s}
                data-i={s}
                className={cls}
                disabled={!pickable}
                onClick={() => onSelect(selected === s ? null : s)}
                onMouseEnter={(e) => {
                  const st = stage.current!.getBoundingClientRect();
                  const r = e.currentTarget.getBoundingClientRect();
                  setTip({ seat: s, x: Math.min(r.right - st.left + 10, st.width - 270), y: r.top - st.top + 20 });
                }}
                onMouseLeave={() => setTip(null)}
                style={{ left: pos.x, top: pos.y, transform: `translate(-50%,-88%) scale(${(0.72 + spot.depth * 0.38) * scale * 1.25})`, zIndex: 10 + Math.round(spot.depth * 10) }}
              >
                {bubble && !dead && <span className="bubble">{bubble}</span>}
                <span className="ringg" />
                {empty ? <EmptyFig /> : dead ? <GraveFig role={role} /> : <Hooded id={`ll-lg${s}`} me={isMe} kin={kin} />}
                <span className="name">{name}</span>
                <span className="sub">
                  {empty ? "waiting" : dead ? (s === game.lastBanished ? "banished" : "fell") : `seat ${s + 1}`}
                  {role !== null && !dead && <em> · {ROLES[role].name}</em>}
                </span>
                {kin && <span className="badge kin">kin</span>}
                {isBlocked && <span className="badge">shielded last night</span>}
                {vision !== undefined && role === null && <span className={`badge ${vision ? "shade" : "clear"}`}>{vision ? "Shade" : "clear"}</span>}
                {reads[s] && !dead && !isMe && role === null && <span className={`badge read ${reads[s]}`}>{reads[s] === "suspect" ? "? suspect" : "✓ trusted"}</span>}
                {!empty && <span className="xname">{handles[s] ?? shortAddr(players[s])}</span>}
              </button>
            );
          })}
        </div>
      </div>
      <canvas className="ll-fx" ref={fx} />
      <div className="ll-scan" />
      {tip &&
        (() => {
          const t = tipFor(tip.seat);
          return (
            <div className="ll-tip on" style={{ left: tip.x, top: tip.y }}>
              <h6>
                {tip.seat >= game.playerCount ? "Empty seat" : (nameOf(t.p) ?? shortAddr(t.p))}
                {tip.seat === me && " · you"}
              </h6>
              <div className="row">
                seat <b>{tip.seat + 1}</b>
              </div>
              <div className="row">
                status <b className={t.status.startsWith("sealed") ? "amber" : ""}>{t.status}</b>
              </div>
              <div className="row">
                role <b className={tip.seat === me ? "amber" : ""}>{t.roleText}</b>
              </div>
              {reads[tip.seat] && (
                <div className="row">
                  your read <b className={reads[tip.seat] === "suspect" ? "wax" : "green"}>{reads[tip.seat] === "suspect" ? "suspect" : "trusted"}</b>
                </div>
              )}
              {tip.seat < game.playerCount && (
                <div className="row">
                  chain sees <b className="green">{handles[tip.seat] ?? "an address"}</b>
                </div>
              )}
            </div>
          );
        })()}
    </>
  );
}
