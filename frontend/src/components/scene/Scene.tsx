import type { ReactNode } from "react";

// The valley of Ciphervale: an original illustrated backdrop drawn in SVG (viewBox 1000 x 700).
// Players stand on an ellipse around the fire (see seatPosition); everything else is scenery.

export const SCENE_W = 1000;
export const SCENE_H = 700;
const FIRE = { x: 500, y: 420 };

/** Position of a seat as percentages of the scene box. */
export function seatPosition(seat: number, count: number) {
  const angle = (-90 + (360 / count) * seat) * (Math.PI / 180);
  const x = FIRE.x + 330 * Math.cos(angle);
  const y = FIRE.y + 178 * Math.sin(angle);
  return { left: (x / SCENE_W) * 100, top: (y / SCENE_H) * 100, depth: y };
}

const STARS = Array.from({ length: 46 }, (_, i) => ({
  x: (i * 97 + 31) % 1000,
  y: ((i * 53 + 17) % 190) + 8,
  r: i % 7 === 0 ? 1.8 : i % 3 === 0 ? 1.2 : 0.8,
  d: (i % 5) * 0.7,
}));

const COTTAGES = [
  { x: 150, y: 250, s: 0.85, flip: false },
  { x: 290, y: 205, s: 0.72, flip: true },
  { x: 700, y: 200, s: 0.75, flip: false },
  { x: 845, y: 245, s: 0.9, flip: true },
  { x: 60, y: 420, s: 1, flip: false },
  { x: 945, y: 430, s: 1, flip: true },
];

const TREES = [
  { x: 210, y: 230, s: 0.7 },
  { x: 400, y: 190, s: 0.55 },
  { x: 600, y: 188, s: 0.6 },
  { x: 780, y: 215, s: 0.7 },
  { x: 40, y: 330, s: 1 },
  { x: 965, y: 320, s: 0.95 },
  { x: 70, y: 640, s: 1.2 },
  { x: 930, y: 650, s: 1.25 },
];

function Cottage({ x, y, s, flip, night }: { x: number; y: number; s: number; flip: boolean; night: boolean }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${flip ? -s : s} ${s})`}>
      <ellipse cx="0" cy="6" rx="70" ry="10" fill="rgba(0,0,0,.35)" />
      <path d="M-55 4 L-55 -50 L55 -50 L55 4Z" fill="#3b3229" />
      <path d="M5 4 L5 -50 L55 -50 L55 4Z" fill="rgba(0,0,0,.25)" />
      <path d="M-68 -46 L0 -98 L68 -46Z" fill="#5a2f27" />
      <path d="M0 -98 L68 -46 L36 -46Z" fill="rgba(0,0,0,.25)" />
      <path d="M-68 -46 L68 -46" stroke="#2a1d17" strokeWidth="4" />
      <rect x="-40" y="-36" width="22" height="20" rx="3" fill={night ? "#ffc56b" : "#4d5a63"} className={night ? "window-lit" : ""} />
      <path d="M-29 -36 L-29 -16 M-40 -26 L-18 -26" stroke="#2a1d17" strokeWidth="2.5" />
      <path d="M14 4 L14 -30 Q26 -40 38 -30 L38 4Z" fill="#241b15" />
      <rect x="30" y="-120" width="12" height="30" fill="#3b3229" />
      {night && <circle cx="-29" cy="-26" r="30" fill="url(#windowGlow)" />}
    </g>
  );
}

function Tree({ x, y, s }: { x: number; y: number; s: number }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${s})`}>
      <ellipse cx="0" cy="4" rx="34" ry="8" fill="rgba(0,0,0,.35)" />
      <rect x="-5" y="-30" width="10" height="34" fill="#2e241c" />
      <path d="M0 -120 L36 -40 L-36 -40Z" fill="#1f3a2f" />
      <path d="M0 -96 L44 -14 L-44 -14Z" fill="#244536" />
      <path d="M0 -120 L36 -40 L8 -40Z M0 -96 L44 -14 L14 -14Z" fill="rgba(0,0,0,.25)" />
    </g>
  );
}

export function Scene({ night, children, timerFraction }: { night: boolean; children?: ReactNode; timerFraction?: number }) {
  return (
    <div className={`scene ${night ? "is-night" : "is-day"}`}>
      <svg className="scene-bg" viewBox={`0 0 ${SCENE_W} ${SCENE_H}`} preserveAspectRatio="xMidYMid slice" aria-hidden="true">
        <defs>
          <linearGradient id="skyNight" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#070a14" />
            <stop offset="100%" stopColor="#18203a" />
          </linearGradient>
          <linearGradient id="skyDay" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#2b2238" />
            <stop offset="60%" stopColor="#7a4a3e" />
            <stop offset="100%" stopColor="#c97c4a" />
          </linearGradient>
          <radialGradient id="ground" cx="50%" cy="60%" r="65%">
            <stop offset="0%" stopColor="#6b5640" />
            <stop offset="45%" stopColor="#4a3c2e" />
            <stop offset="100%" stopColor="#24301f" />
          </radialGradient>
          <radialGradient id="fireGlow">
            <stop offset="0%" stopColor="#ffb36b" stopOpacity=".75" />
            <stop offset="40%" stopColor="#e8833a" stopOpacity=".28" />
            <stop offset="100%" stopColor="#e8833a" stopOpacity="0" />
          </radialGradient>
          <radialGradient id="windowGlow">
            <stop offset="0%" stopColor="#ffc56b" stopOpacity=".45" />
            <stop offset="100%" stopColor="#ffc56b" stopOpacity="0" />
          </radialGradient>
          <radialGradient id="nightShade" cx="50%" cy="60%" r="60%">
            <stop offset="0%" stopColor="#0a1020" stopOpacity="0" />
            <stop offset="35%" stopColor="#0a1020" stopOpacity=".35" />
            <stop offset="100%" stopColor="#060912" stopOpacity=".8" />
          </radialGradient>
        </defs>

        {/* sky */}
        <rect width="1000" height="320" fill="url(#skyDay)" className="sky-day" />
        <rect width="1000" height="320" fill="url(#skyNight)" className="sky-night" />
        <g className="stars">
          {STARS.map((s, i) => (
            <circle key={i} cx={s.x} cy={s.y} r={s.r} fill="#e9e1cf" style={{ animationDelay: `${s.d}s` }} />
          ))}
        </g>
        <g className="moon">
          <circle cx="820" cy="80" r="34" fill="#e8e4d6" />
          <circle cx="806" cy="70" r="34" fill="#18203a" opacity=".92" />
        </g>
        <circle className="sun" cx="180" cy="250" r="46" fill="#f3a35a" />

        {/* mountains */}
        <path d="M0 250 L90 170 L170 215 L290 120 L410 200 L520 140 L640 210 L760 125 L880 195 L1000 150 L1000 320 L0 320Z" fill="#1a1f2e" />
        <path d="M0 290 L140 225 L260 262 L420 200 L560 270 L720 220 L860 265 L1000 230 L1000 330 L0 330Z" fill="#141826" />

        {/* ground */}
        <rect y="300" width="1000" height="400" fill="#1d2a1c" />
        <ellipse cx="500" cy="440" rx="560" ry="300" fill="url(#ground)" />
        <ellipse cx="500" cy="430" rx="380" ry="205" fill="#5b4a38" opacity=".55" />
        <ellipse cx="500" cy="430" rx="380" ry="205" fill="none" stroke="#3b3024" strokeWidth="3" strokeDasharray="10 14" opacity=".6" />
        <path d="M500 700 Q470 600 500 560" stroke="#5b4a38" strokeWidth="30" fill="none" opacity=".45" strokeLinecap="round" />

        {COTTAGES.map((c, i) => (
          <Cottage key={i} {...c} night={night} />
        ))}
        {TREES.map((t, i) => (
          <Tree key={i} {...t} />
        ))}

        {/* fire */}
        <circle cx={FIRE.x} cy={FIRE.y} r="190" fill="url(#fireGlow)" className="fire-glow" />
        <g transform={`translate(${FIRE.x} ${FIRE.y})`}>
          <ellipse cx="0" cy="18" rx="62" ry="16" fill="rgba(0,0,0,.45)" />
          {Array.from({ length: 9 }, (_, i) => {
            const a = (i / 9) * Math.PI * 2;
            return <ellipse key={i} cx={Math.cos(a) * 46} cy={12 + Math.sin(a) * 12} rx="9" ry="6" fill="#4a4d57" />;
          })}
          <path d="M-36 14 L30 -2 M-30 -2 L36 14" stroke="#3a281c" strokeWidth="10" strokeLinecap="round" />
          {timerFraction !== undefined && (
            <ellipse
              cx="0"
              cy="12"
              rx="78"
              ry="24"
              fill="none"
              stroke="#e8833a"
              strokeWidth="3"
              strokeLinecap="round"
              pathLength={100}
              strokeDasharray={`${Math.max(0, Math.min(1, timerFraction)) * 100} 100`}
              className="fire-timer"
            />
          )}
          <g className="flames">
            <path className="flame f1" d="M0 6 C-26 -10 -18 -46 -4 -78 C2 -50 24 -40 18 -12 C16 0 8 6 0 6Z" fill="#e8833a" />
            <path className="flame f2" d="M2 6 C-14 -6 -10 -32 2 -56 C6 -34 18 -24 14 -6 C12 2 8 6 2 6Z" fill="#ffb36b" />
            <path className="flame f3" d="M1 6 C-6 0 -4 -16 2 -30 C6 -16 10 -8 8 0 C6 4 4 6 1 6Z" fill="#fff0c9" />
          </g>
        </g>

        {/* darkness of night, lit by the fire */}
        <rect width="1000" height="700" fill="url(#nightShade)" className="night-shade" />
      </svg>

      <div className="fireflies" aria-hidden="true">
        {Array.from({ length: 12 }, (_, i) => (
          <i key={i} style={{ left: `${(i * 37) % 95}%`, top: `${45 + ((i * 23) % 45)}%`, animationDelay: `${i * 0.9}s` }} />
        ))}
      </div>

      <div className="scene-actors">{children}</div>
    </div>
  );
}
