/** Wax seal: the visual metaphor for an encrypted value. */
export function WaxSeal({ size = 120, spinning = false, broken = false, glyph = "☾" }: { size?: number; spinning?: boolean; broken?: boolean; glyph?: string }) {
  return (
    <svg
      className={`wax ${spinning ? "wax-spin" : ""} ${broken ? "wax-broken" : ""}`}
      width={size}
      height={size}
      viewBox="0 0 200 200"
      aria-hidden="true"
    >
      <defs>
        <radialGradient id="waxFill" cx="38%" cy="32%" r="75%">
          <stop offset="0%" stopColor="#c63a3a" />
          <stop offset="55%" stopColor="#8f1a20" />
          <stop offset="100%" stopColor="#4a0c10" />
        </radialGradient>
        <filter id="waxRough">
          <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="4" />
          <feDisplacementMap in="SourceGraphic" scale="6" />
        </filter>
      </defs>
      <g filter="url(#waxRough)">
        <path
          d="M100 8c14 0 18 10 30 13s24-2 32 9 2 22 8 33 18 16 16 30-15 16-18 28 4 24-6 33-22 3-33 9-16 18-30 18-18-11-30-14-24 3-32-8-2-23-8-34S8 108 10 94s15-16 18-28-4-24 6-33 22-3 33-9S86 8 100 8z"
          fill="url(#waxFill)"
        />
      </g>
      <circle cx="100" cy="100" r="58" fill="none" stroke="#e9c9a0" strokeOpacity=".55" strokeWidth="2" strokeDasharray="2 6" />
      <circle cx="100" cy="100" r="46" fill="#6d1117" fillOpacity=".55" />
      <text x="100" y="122" textAnchor="middle" fontSize="64" fill="#e9c9a0" fillOpacity=".92" fontFamily="serif">
        {glyph}
      </text>
      {broken && <path d="M60 40 L95 92 L82 104 L118 160" stroke="#0b0d14" strokeWidth="6" fill="none" strokeLinecap="round" />}
    </svg>
  );
}
