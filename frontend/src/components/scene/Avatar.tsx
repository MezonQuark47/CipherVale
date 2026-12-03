// Original "lantern-bearer" villagers for Ciphervale. Every look is derived from the wallet
// address, so a player keeps the same face across tables.

const CLOAKS = ["#7a3b2e", "#3f5a4a", "#4b4f7a", "#6b5a3a", "#5a3f63", "#2f5966", "#7a6a4a", "#5c3434", "#3d4a5c", "#61553f"];

export type Look = { cloak: string; hood: number; eyes: number; mark: number; lanternLeft: boolean };

export function lookFor(address?: string): Look {
  const h = (address ?? "0x0000000000").toLowerCase().replace(/^0x/, "");
  const n = (i: number) => parseInt(h.slice(i, i + 2) || "0", 16) || 0;
  return {
    cloak: CLOAKS[n(0) % CLOAKS.length],
    hood: n(2) % 3,
    eyes: n(4) % 4,
    mark: n(6) % 4,
    lanternLeft: n(8) % 2 === 0,
  };
}

const HOODS = [
  "M50 4 C33 17 26 34 29 53 C38 46 62 46 71 53 C74 34 67 17 50 4Z", // pointed
  "M50 11 C31 11 25 31 29 53 C38 46 62 46 71 53 C75 31 69 11 50 11Z", // round
  "M50 2 C40 10 30 22 28 53 C38 46 62 46 72 53 C70 30 64 16 58 10 C56 14 54 8 50 2Z", // swept
];

function Eyes({ kind }: { kind: number }) {
  const ink = "#1b1511";
  switch (kind) {
    case 0:
      return (
        <g fill={ink}>
          <rect x="41.5" y="40" width="6" height="2" rx="1" />
          <rect x="52.5" y="40" width="6" height="2" rx="1" />
        </g>
      );
    case 1:
      return (
        <g fill={ink}>
          <circle cx="45" cy="41" r="2.2" />
          <circle cx="55" cy="41" r="2.2" />
        </g>
      );
    case 2:
      return (
        <g fill="none" stroke={ink} strokeWidth="1.8" strokeLinecap="round">
          <path d="M42 42 Q45 38.5 48 42" />
          <path d="M52 42 Q55 38.5 58 42" />
        </g>
      );
    default:
      return (
        <g fill={ink}>
          <path d="M41.5 41 L48 39.5 L47 42.5Z" />
          <path d="M58.5 41 L52 39.5 L53 42.5Z" />
        </g>
      );
  }
}

function Mark({ kind }: { kind: number }) {
  switch (kind) {
    case 1:
      return <path d="M55 44 L55.5 49" stroke="#b3262d" strokeWidth="1.4" strokeLinecap="round" />;
    case 2:
      return <circle cx="50" cy="33.5" r="1.6" fill="#cfa95e" />;
    case 3:
      return (
        <g fill="#8a7f6c">
          <circle cx="46.5" cy="50" r="0.9" />
          <circle cx="50" cy="51" r="0.9" />
          <circle cx="53.5" cy="50" r="0.9" />
        </g>
      );
    default:
      return null;
  }
}

/** A hooded villager holding a lantern. `lit` = the player has sealed their action this phase. */
export function Villager({ look, lit, size = 92, ghost = false }: { look: Look; lit: boolean; size?: number; ghost?: boolean }) {
  const lx = look.lanternLeft ? 24 : 76;
  const handX = look.lanternLeft ? 30 : 70;
  return (
    <svg className={`villager ${ghost ? "is-ghost" : ""}`} width={size} height={size * 1.3} viewBox="0 0 100 130" aria-hidden="true">
      <defs>
        <radialGradient id="lanternGlow">
          <stop offset="0%" stopColor="#ffd08a" stopOpacity=".9" />
          <stop offset="100%" stopColor="#ffb36b" stopOpacity="0" />
        </radialGradient>
      </defs>
      <ellipse cx="50" cy="124" rx="27" ry="5" fill="rgba(0,0,0,.4)" />
      {/* cloak */}
      <path d="M50 30 C30 31 22 62 19 121 L81 121 C78 62 70 31 50 30Z" fill={look.cloak} />
      <path d="M50 30 C63 33 74 62 81 121 L60 121 C61 82 58 46 50 30Z" fill="rgba(0,0,0,.22)" />
      <path d="M22 116 Q50 124 78 116 L79 121 L21 121Z" fill="rgba(0,0,0,.25)" />
      {/* rope belt */}
      <path d="M27 80 Q50 86 73 80" stroke="#c9b48a" strokeOpacity=".55" strokeWidth="2" fill="none" />
      {/* hood */}
      <path d={HOODS[look.hood]} fill={look.cloak} />
      <path d={HOODS[look.hood]} fill="rgba(0,0,0,.18)" />
      <ellipse cx="50" cy="44" rx="17" ry="18" fill="#140f0d" opacity=".75" />
      {/* porcelain mask */}
      <ellipse cx="50" cy="43" rx="12.5" ry="14.5" fill="#ece3cf" />
      <path d="M50 28.5 C58 29 62.5 36 62.5 43 C62.5 50 58 57 50 57.5 C55 52 56 34 50 28.5Z" fill="rgba(0,0,0,.08)" />
      <Eyes kind={look.eyes} />
      <Mark kind={look.mark} />
      {/* hand + lantern */}
      <ellipse cx={handX} cy="86" rx="5" ry="4.5" fill="#d9c7a8" />
      {lit && <circle cx={lx} cy="99" r="20" fill="url(#lanternGlow)" className="lantern-glow" />}
      <path d={`M${handX} 86 L${lx} 89`} stroke="#3a2e24" strokeWidth="1.5" />
      <rect x={lx - 5} y="89" width="10" height="14" rx="2.5" fill="#2b2520" stroke="#6b5a3a" strokeWidth="1.2" />
      <ellipse cx={lx} cy="96.5" rx="2.6" ry="3.8" fill={lit ? "#ffcf7a" : "#3a3530"} className={lit ? "lantern-flame" : ""} />
    </svg>
  );
}

/** A grave marker for the fallen, engraved with their revealed role. */
export function Grave({ role, size = 92 }: { role: number | null; size?: number }) {
  return (
    <svg className="grave" width={size} height={size * 1.3} viewBox="0 0 100 130" aria-hidden="true">
      <ellipse cx="50" cy="122" rx="30" ry="6" fill="rgba(0,0,0,.45)" />
      <path d="M26 121 L26 62 C26 40 74 40 74 62 L74 121Z" fill="#3b3f4a" />
      <path d="M26 121 L26 62 C26 40 50 40 50 44 L50 121Z" fill="rgba(255,255,255,.05)" />
      <path d="M30 116 L70 116" stroke="rgba(0,0,0,.3)" strokeWidth="2" />
      {role !== null ? (
        <g transform="translate(34 64) scale(.32)">
          <RoleEmblem role={role} mono />
        </g>
      ) : (
        <text x="50" y="92" textAnchor="middle" fontSize="22" fill="#8a8f9a" fontFamily="serif">
          ?
        </text>
      )}
      <path d="M20 121 Q30 112 36 121 M64 121 Q72 113 80 121" stroke="#4f6b52" strokeWidth="2.5" fill="none" />
    </svg>
  );
}

const ROLE_COLORS = ["#e9e1cf", "#ff6b62", "#94bdd6", "#7fa585", "#e0b65c"];

/** Original emblems for the four roles (drawn on a 100x100 box). */
export function RoleEmblem({ role, mono = false, size }: { role: number; mono?: boolean; size?: number }) {
  const c = mono ? "#a9aebb" : ROLE_COLORS[role] ?? "#e9e1cf";
  const body = (() => {
    switch (role) {
      case 1: // Shade: a crescent with a trailing veil of smoke
        return (
          <g fill={c}>
            <path d="M62 12 C38 14 24 34 26 56 C28 78 48 92 70 88 C52 82 42 66 43 50 C44 32 52 20 62 12Z" />
            <path d="M44 74 C40 84 46 92 38 98 C50 96 52 86 50 78Z" opacity=".55" />
            <circle cx="66" cy="38" r="4" opacity=".8" />
          </g>
        );
      case 2: // Oracle: an open eye inside a ring of light
        return (
          <g fill="none" stroke={c} strokeWidth="5" strokeLinecap="round">
            <circle cx="50" cy="50" r="40" strokeDasharray="4 9" />
            <path d="M16 50 C30 28 70 28 84 50 C70 72 30 72 16 50Z" />
            <circle cx="50" cy="50" r="11" fill={c} />
          </g>
        );
      case 3: // Warden: a shield with a key
        return (
          <g>
            <path d="M50 8 L84 20 C84 56 72 80 50 94 C28 80 16 56 16 20Z" fill={c} />
            <g fill="#141824">
              <circle cx="50" cy="40" r="9" />
              <rect x="47" y="46" width="6" height="28" rx="2" />
              <rect x="53" y="62" width="9" height="5" />
              <rect x="53" y="69" width="6" height="5" />
            </g>
          </g>
        );
      case 4: // Jester: a grinning half-mask under a three-pointed cap
        return (
          <g>
            <path d="M18 46 C20 22 34 14 50 14 C66 14 80 22 82 46 Z" fill={c} opacity=".35" />
            <path d="M50 16 L30 4 L36 30 Z M50 16 L50 2 L58 28 Z M50 16 L72 6 L64 30 Z" fill={c} />
            <circle cx="30" cy="4" r="4" fill={c} />
            <circle cx="50" cy="2" r="4" fill={c} />
            <circle cx="72" cy="6" r="4" fill={c} />
            <path d="M22 44 C22 74 38 92 50 92 C62 92 78 74 78 44 Z" fill={c} />
            <g fill="#141824">
              <path d="M32 54 Q38 48 44 54 Q38 58 32 54Z" />
              <path d="M56 54 Q62 48 68 54 Q62 58 56 54Z" />
              <path d="M34 68 Q50 84 66 68 Q50 76 34 68Z" />
            </g>
          </g>
        );
      default: // Villager: a lantern
        return (
          <g fill="none" stroke={c} strokeWidth="5" strokeLinejoin="round">
            <path d="M38 22 C38 10 62 10 62 22" />
            <path d="M32 24 L68 24 L64 82 L36 82Z" />
            <path d="M28 88 L72 88" strokeLinecap="round" />
            <path d="M50 40 C42 52 44 64 50 68 C56 64 58 52 50 40Z" fill={c} />
          </g>
        );
    }
  })();
  if (size) {
    return (
      <svg width={size} height={size} viewBox="0 0 100 100" aria-hidden="true">
        {body}
      </svg>
    );
  }
  return body;
}
