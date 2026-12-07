// MurleyTrac look (owner 2026-12-07: "Call it MurleyTrac for right now. Put some cool fire/EMS graphics on it").
// Original artwork: a Maltese cross badge with a heartbeat line, apparatus chevron striping, and a night scene of a
// medic unit with its light bar on. Plain SVG/CSS — no images or web fonts (works offline and inside the Claude app).

export const APP_NAME = 'MurleyTrac'

/** Maltese cross badge, gold edge, heartbeat line across the middle. */
export function Badge({ className = 'size-10' }: { className?: string }) {
  // one arm of the cross (pointing up), rotated 4 times
  const arm = 'M50 50 L37 8 Q50 15 63 8 Z'
  return (
    <svg viewBox="0 0 100 100" className={className} aria-hidden>
      <g>
        {[0, 90, 180, 270].map((r) => <path key={r} d={arm} transform={`rotate(${r} 50 50)`} fill="#f2b705" stroke="#f2b705" strokeWidth="9" strokeLinejoin="round" />)}
        {[0, 90, 180, 270].map((r) => <path key={r} d={arm} transform={`rotate(${r} 50 50)`} fill="#c8102e" />)}
        {[0, 90, 180, 270].map((r) => <path key={r} d="M50 50 L37 8 Q43 11 50 11.5 Z" transform={`rotate(${r} 50 50)`} fill="#e8344f" />)}
      </g>
      <circle cx="50" cy="50" r="19" fill="#111317" stroke="#f2b705" strokeWidth="3" />
      <path d="M33 51 H42 L45 43 L49 59 L53 38 L56 51 H67" fill="none" stroke="#fff" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

/** "MurleyTrac" wordmark. */
export function Wordmark({ className = '' }: { className?: string }) {
  return (
    <span className={`font-black italic tracking-tight ${className}`}>
      Murley<span className="text-red-600">Trac</span>
    </span>
  )
}

/** Red / yellow chevron striping like the back of an engine. */
export function Chevrons({ className = 'h-1.5' }: { className?: string }) {
  return <div aria-hidden className={`w-full ${className}`} style={{ background: 'repeating-linear-gradient(135deg,#c8102e 0 14px,#f2b705 14px 28px)' }} />
}

/** Night scene: skyline, a medic unit with its lights on, a heartbeat across the sky. Fills its box (slice). */
export function NightScene({ className = '' }: { className?: string }) {
  // skyline blocks, seeded so it never changes
  let seed = 7
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  const blocks: { x: number; w: number; h: number }[] = []
  for (let x = -20; x < 1220; ) { const w = 40 + rnd() * 70; blocks.push({ x, w, h: 60 + rnd() * 150 }); x += w + 4 }
  const windows: { x: number; y: number }[] = []
  for (const b of blocks) for (let wy = 400 - b.h + 14; wy < 380; wy += 22) for (let wx = b.x + 8; wx < b.x + b.w - 10; wx += 16) if (rnd() < 0.22) windows.push({ x: wx, y: wy })
  return (
    <svg viewBox="0 0 1200 520" preserveAspectRatio="xMidYMax slice" className={className} aria-hidden>
      <defs>
        <linearGradient id="mt-sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#0b0d14" />
          <stop offset="0.62" stopColor="#2a1018" />
          <stop offset="1" stopColor="#7a1e12" />
        </linearGradient>
        <radialGradient id="mt-glow" cx="0.5" cy="1" r="0.6">
          <stop offset="0" stopColor="#ff7a1a" stopOpacity="0.55" />
          <stop offset="1" stopColor="#ff7a1a" stopOpacity="0" />
        </radialGradient>
        <radialGradient id="mt-red" cx="0.5" cy="0.5" r="0.5">
          <stop offset="0" stopColor="#ff2a3d" stopOpacity="0.9" />
          <stop offset="1" stopColor="#ff2a3d" stopOpacity="0" />
        </radialGradient>
        <radialGradient id="mt-white" cx="0.5" cy="0.5" r="0.5">
          <stop offset="0" stopColor="#ffffff" stopOpacity="0.85" />
          <stop offset="1" stopColor="#ffffff" stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect width="1200" height="520" fill="url(#mt-sky)" />
      <rect x="-200" y="200" width="1600" height="320" fill="url(#mt-glow)" />
      {/* heartbeat across the sky */}
      <path d="M0 260 H380 L405 260 L420 230 L440 300 L465 190 L490 275 L505 260 H1200" fill="none" stroke="#ff4d5e" strokeOpacity="0.55" strokeWidth="4" strokeLinejoin="round" />
      {/* skyline */}
      <g fill="#120c12">{blocks.map((b, i) => <rect key={i} x={b.x} y={400 - b.h} width={b.w} height={b.h + 20} />)}</g>
      <g fill="#f2b705" opacity="0.5">{windows.map((w, i) => <rect key={i} x={w.x} y={w.y} width="6" height="9" />)}</g>
      {/* street */}
      <rect y="400" width="1200" height="120" fill="#0a0a0d" />
      <g fill="#f2b705" opacity="0.6">{[0, 1, 2, 3, 4, 5, 6, 7].map((i) => <rect key={i} x={i * 160 + 20} y="462" width="80" height="6" />)}</g>
      {/* medic unit */}
      <g transform="translate(470 300)">
        <ellipse cx="160" cy="132" rx="190" ry="10" fill="#000" opacity="0.6" />
        {/* box */}
        <rect x="0" y="10" width="230" height="110" rx="8" fill="#f4f4f2" />
        <rect x="0" y="62" width="230" height="16" fill="#c8102e" />
        <rect x="0" y="80" width="230" height="5" fill="#f2b705" />
        {/* cab */}
        <path d="M230 40 H290 Q300 40 305 52 L325 88 Q330 96 330 104 V120 H230 Z" fill="#e9e9e6" />
        <path d="M240 48 H286 Q292 48 295 55 L310 86 H240 Z" fill="#1d2330" />
        <rect x="230" y="96" width="100" height="10" fill="#c8102e" />
        {/* cross on the box */}
        <g transform="translate(115 38)"><rect x="-6" y="-18" width="12" height="36" fill="#1f5fbf" /><rect x="-18" y="-6" width="36" height="12" fill="#1f5fbf" /></g>
        {/* light bar */}
        <rect x="236" y="30" width="56" height="10" rx="3" fill="#2b2f38" />
        <rect x="238" y="31" width="16" height="8" rx="2" fill="#ff2a3d" />
        <rect x="256" y="31" width="14" height="8" rx="2" fill="#ffffff" />
        <rect x="272" y="31" width="18" height="8" rx="2" fill="#ff2a3d" />
        <rect x="4" y="2" width="20" height="9" rx="2" fill="#ff2a3d" />
        <rect x="206" y="2" width="20" height="9" rx="2" fill="#ff2a3d" />
        <circle className="mt-flash" cx="246" cy="35" r="60" fill="url(#mt-red)" />
        <circle className="mt-flash2" cx="281" cy="35" r="60" fill="url(#mt-red)" />
        <circle cx="263" cy="35" r="34" fill="url(#mt-white)" opacity="0.7" />
        {/* wheels */}
        {[52, 270].map((x) => <g key={x}><circle cx={x} cy="122" r="22" fill="#111" /><circle cx={x} cy="122" r="9" fill="#9aa0a8" /></g>)}
      </g>
    </svg>
  )
}
