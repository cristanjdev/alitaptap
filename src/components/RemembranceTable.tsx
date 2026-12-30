import type { ReactNode } from 'react';
import type { Favourite } from '../../shared/types.ts';
import { JAR_HOLDS, jarGlow } from '../lib/remembrance.ts';

/** Where a thing lies in its heap: x, y, turn. Drawn in this order, so later ones lie on top. */
type Spot = readonly [number, number, number];

/** The colours of everything on the table: once on the page. */
export function TablePaint() {
  return (
    <svg className="table-paint" width="0" height="0" aria-hidden="true">
      <defs>
        <linearGradient id="table-brass" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#8d6224" />
          <stop offset="0.22" stopColor="#f3d58b" />
          <stop offset="0.5" stopColor="#c4933f" />
          <stop offset="0.82" stopColor="#e2b559" />
          <stop offset="1" stopColor="#6f4b1a" />
        </linearGradient>
        <linearGradient id="table-glass" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#d9f0ee" stopOpacity="0.42" />
          <stop offset="0.16" stopColor="#d9f0ee" stopOpacity="0.1" />
          <stop offset="0.8" stopColor="#d9f0ee" stopOpacity="0.07" />
          <stop offset="1" stopColor="#d9f0ee" stopOpacity="0.32" />
        </linearGradient>
        <linearGradient id="table-china" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#cbbd9f" />
          <stop offset="1" stopColor="#f3ead6" />
        </linearGradient>
        <linearGradient id="table-clay" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#1f474c" />
          <stop offset="0.3" stopColor="#4c8b90" />
          <stop offset="1" stopColor="#173a3f" />
        </linearGradient>
        <linearGradient id="table-cane" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#8a6231" />
          <stop offset="0.35" stopColor="#d8b172" />
          <stop offset="1" stopColor="#7c5527" />
        </linearGradient>
        <radialGradient id="table-petal" cx="0.5" cy="0.2" r="0.9">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="0.7" stopColor="#f6f4e6" />
          <stop offset="1" stopColor="#cfd2ba" />
        </radialGradient>
        <linearGradient id="table-baked" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#efc27f" />
          <stop offset="1" stopColor="#ad6f33" />
        </linearGradient>
        <linearGradient id="table-scales" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#4d6f7d" />
          <stop offset="0.45" stopColor="#a9c3c8" />
          <stop offset="1" stopColor="#eef3ee" />
        </linearGradient>
        <radialGradient id="table-ball" cx="0.36" cy="0.3" r="0.8">
          <stop offset="0" stopColor="#ff9a7c" />
          <stop offset="0.45" stopColor="#cf4634" />
          <stop offset="1" stopColor="#6d1c17" />
        </radialGradient>
        <linearGradient id="table-paper" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#dcb27a" />
          <stop offset="1" stopColor="#9b6b38" />
        </linearGradient>
        <symbol id="table-flower" viewBox="-12 -12 24 24" overflow="visible">
          {[0, 52, 103, 154, 206, 257, 309].map((turn) => (
            <path key={turn} d="M0 0C-5 -3 -4.6 -9.6 0 -11C4.6 -9.6 5 -3 0 0Z" fill="url(#table-petal)" stroke="#a3a88a" strokeWidth="0.45" transform={`rotate(${turn})`} />
          ))}
          {[24, 96, 168, 240, 312].map((turn) => (
            <path key={turn} d="M0 0C-3.4 -2 -3 -6 0 -7C3 -6 3.4 -2 0 0Z" fill="#fffef8" stroke="#b3b799" strokeWidth="0.45" transform={`rotate(${turn})`} />
          ))}
          <circle r="1.7" fill="#e6e2ae" />
        </symbol>
      </defs>
    </svg>
  );
}

/** Things in a heap. The newest falls into its place when it has just been given. */
function Heap({ spots, count, given, children }: { spots: readonly Spot[]; count: number; given: number; children: ReactNode }) {
  const shown = Math.min(count, spots.length);
  const place = (i: number, fresh: boolean) => {
    const [x, y, turn] = spots[i]!;
    return (
      <g key={fresh ? `new ${given}` : i} transform={`translate(${x} ${y}) rotate(${turn})`}>
        {fresh ? <g className="gift-falls">{children}</g> : children}
      </g>
    );
  };
  // On a full heap one more still falls on top.
  const over = given > 0 && count > spots.length;
  return (
    <>
      {spots.slice(0, shown).map((_, i) => place(i, given > 0 && !over && i === shown - 1))}
      {over && place(spots.length - 1, true)}
    </>
  );
}

/** Where each firefly flies: how far to each side, how long it takes, and when it began. */
const FLIGHTS = Array.from({ length: JAR_HOLDS }, (_, i) => ({
  left: 18 + ((i * 37) % 64),
  top: 24 + ((i * 53) % 62),
  far: 9 + ((i * 7) % 12),
  high: 7 + ((i * 5) % 13),
  across: 5.2 + ((i * 1.7) % 4.6),
  up: 3.9 + ((i * 2.3) % 4.1),
  blink: 2.6 + ((i * 1.3) % 2.9),
  size: 1 + ((i * 0.37) % 0.6),
}));

/** Fireflies in a jar, one for each light, up to what it holds. The lid lifts to let a new one in. */
export function FireflyJar({ lights, given }: { lights: number; given: number }) {
  const shown = Math.min(lights, JAR_HOLDS);
  return (
    <span className="gift-art jar">
      <span className="jar-glow" style={{ opacity: jarGlow(lights) }} />
      <span className="gift-shadow" />
      <svg viewBox="0 0 120 164">
        <path d="M30 24V32Q12 38 12 56V142Q12 156 26 156H94Q108 156 108 142V56Q108 38 90 32V24Z" fill="rgba(180, 220, 220, 0.07)" />
        <ellipse cx="60" cy="148" rx="42" ry="6" fill="rgba(217, 240, 238, 0.14)" />
      </svg>
      <span className="jar-flies">
        {FLIGHTS.slice(0, shown).map((fly, i) => {
          const fresh = given > 0 && i === shown - 1;
          return (
            <span
              key={fresh ? `new ${given}` : i}
              className={fresh ? 'jar-fly is-new' : 'jar-fly'}
              style={{ left: `${fly.left}%`, top: `${fly.top}%`, '--far': `${fly.far}cqw`, '--high': `${fly.high}cqh`, '--size': fly.size } as React.CSSProperties}
            >
              <span style={{ animationDuration: `${fly.across}s`, animationDelay: `${-i * 1.9}s` }}>
                <span style={{ animationDuration: `${fly.up}s`, animationDelay: `${-i * 2.7}s` }}>
                  <i style={{ animationDuration: `${fly.blink}s`, animationDelay: `${-i * 0.83}s` }} />
                </span>
              </span>
            </span>
          );
        })}
      </span>
      <svg viewBox="0 0 120 164">
        <path d="M30 24V32Q12 38 12 56V142Q12 156 26 156H94Q108 156 108 142V56Q108 38 90 32V24Z" fill="url(#table-glass)" stroke="rgba(220, 240, 238, 0.34)" />
        <path d="M21 58V136" stroke="#f4fffd" strokeOpacity="0.42" strokeWidth="4" strokeLinecap="round" />
        <path d="M99 64V104" stroke="#f4fffd" strokeOpacity="0.2" strokeWidth="2.5" strokeLinecap="round" />
      </svg>
      {given > 0 && <span key={given} className="jar-comes"><i /></span>}
      <svg key={`lid ${given}`} className={given > 0 ? 'jar-lid is-lifting' : 'jar-lid'} viewBox="0 0 120 164">
        <path d="M25 9Q25 5 30 5H90Q95 5 95 9V25Q95 28 91 28H29Q25 28 25 25Z" fill="url(#table-brass)" />
        <path d="M25 11H95" stroke="#fff0c2" strokeOpacity="0.55" />
        <path d="M25 23.5H95" stroke="#4d3210" strokeOpacity="0.5" />
      </svg>
    </span>
  );
}

const FLOWERS: readonly Spot[] = [
  [68, 62, 10], [93, 63, 60], [80, 55, 35], [44, 63, 80], [117, 62, 15], [57, 54, 50], [104, 54, 5],
  [80, 69, 70], [56, 69, 40], [105, 69, 20], [69, 47, 25], [92, 46, 75], [80, 40, 0], [58, 46, 45], [81, 58, 12], [81, 33, 66],
];

const Plate = () => (
  <>
    <ellipse cx="80" cy="69" rx="74" ry="15" fill="#9d8f73" />
    <ellipse cx="80" cy="66" rx="74" ry="15" fill="url(#table-china)" />
    <ellipse cx="80" cy="65" rx="55" ry="9.5" fill="#b9aa8b" opacity="0.55" />
  </>
);

/** A white plate of sampaguita, one flower for each that was left. */
export function SampaguitaPlate({ count, given }: { count: number; given: number }) {
  return (
    <span className="gift-art plate">
      <span className="gift-shadow" />
      <svg viewBox="0 0 160 86">
        <Plate />
        <Heap spots={FLOWERS} count={count} given={given}>
          <use href="#table-flower" x="-13" y="-13" width="26" height="26" />
        </Heap>
      </svg>
    </span>
  );
}

const BISCUITS: readonly Spot[] = [
  [66, 45, -14], [94, 43, 18], [44, 43, 22], [78, 37, 4], [110, 42, -24], [58, 34, -20], [95, 32, 12], [75, 26, -6], [84, 18, 14],
];
const FISH: readonly Spot[] = [[80, 60, 4], [74, 52, -8], [88, 45, 7], [76, 37, -4]];
const BALLS: readonly Spot[] = [[80, 50, 0], [52, 53, 40], [108, 53, -30], [66, 32, 20], [95, 32, -50], [80, 13, 10]];
const SLIPPERS: readonly Spot[] = [[80, 58, 0], [74, 47, -7], [86, 36, 6]];
const PARCELS: readonly Spot[] = [[58, 50, -3], [103, 51, 4], [80, 27, 2]];

const Biscuit = () => (
  <path d="M-15 -4.5A6.5 6.5 0 1 1 -8 -10.5Q0 -7.5 8 -10.5A6.5 6.5 0 1 1 15 -4.5A6.5 6.5 0 1 1 8 1.5Q0 -1 -8 1.5A6.5 6.5 0 1 1 -15 -4.5Z" transform="translate(0 4.5)" fill="url(#table-baked)" stroke="#8a5425" strokeWidth="0.8" />
);

const Fish = () => (
  <g>
    <path d="M30 0L46 -9Q42 0 46 9Z" fill="#5c7f8b" />
    <path d="M-42 1Q-24 -15 6 -11Q24 -8 33 0Q22 9 4 11Q-26 13 -42 1Z" fill="url(#table-scales)" stroke="#3b5964" strokeWidth="0.8" />
    <path d="M-8 -11.5Q4 -19 14 -9.5Z" fill="#4d6f7d" />
    <path d="M-24 -8Q-18 0 -24 8" fill="none" stroke="#3b5964" strokeWidth="1" />
    <circle cx="-31" cy="-2" r="2.3" fill="#fdfbe9" />
    <circle cx="-31" cy="-2" r="1.2" fill="#10222a" />
  </g>
);

const Ball = () => (
  <g>
    <circle r="16" fill="url(#table-ball)" />
    <path d="M-15.3 -4.5Q0 5 15.3 -4.5" fill="none" stroke="#f7e6c6" strokeWidth="3.4" opacity="0.9" />
  </g>
);

const Slipper = ({ x }: { x: number }) => (
  <g transform={`translate(${x} 0)`}>
    <path d="M-30 5Q-31 -4 -17 -5Q-5 -4 8 -8Q29 -11 30 1Q30 11 10 10Q-6 8 -16 11Q-29 13 -30 5Z" fill="#123f4a" transform="translate(0 3)" />
    <path d="M-30 5Q-31 -4 -17 -5Q-5 -4 8 -8Q29 -11 30 1Q30 11 10 10Q-6 8 -16 11Q-29 13 -30 5Z" fill="#e9dcc0" />
    <path d="M20 0Q8 -13 -6 -4M20 0Q9 10 -4 8" fill="none" stroke="#2c7f8c" strokeWidth="4" strokeLinecap="round" />
  </g>
);

const Slippers = () => (
  <g transform="scale(0.92)">
    <Slipper x={-32} />
    <Slipper x={33} />
  </g>
);

const Parcel = () => (
  <g>
    <rect x="-21" y="-13" width="42" height="27" rx="2" fill="url(#table-paper)" />
    <path d="M-21 0.5H21M0 -13V14" stroke="#f3e2bd" strokeWidth="1.8" />
    <path d="M0 -13C-13 -25 -13 -11 0 -13C13 -25 13 -11 0 -13Z" fill="none" stroke="#f3e2bd" strokeWidth="1.8" />
  </g>
);

/** A bilao, the round tray woven of bamboo. */
const Bilao = ({ front = false }: { front?: boolean }) =>
  front ? (
    <path d="M6 64A74 15 0 0 0 154 64V69A74 15 0 0 1 6 69Z" fill="url(#table-cane)" />
  ) : (
    <>
      <ellipse cx="80" cy="64" rx="74" ry="15" fill="#6b4822" />
      <ellipse cx="80" cy="64" rx="69" ry="12.5" fill="#c39a5c" />
      <path d="M22 60Q80 76 138 60M16 65Q80 84 144 65M28 57Q80 66 132 57M40 74L62 53M62 76L80 52M88 76L100 53M112 74L118 55" fill="none" stroke="#8c6430" strokeOpacity="0.55" strokeWidth="1.2" />
    </>
  );

/** What the pet loved, as many as were left. Anything the family named themselves comes wrapped. */
export function FavouriteDish({ thing, count, given }: { thing: Favourite | null; count: number; given: number }) {
  const heap = { count, given };
  if (thing === null || thing === 'biscuit') {
    return (
      <span className="gift-art bowl">
        <span className="gift-shadow" />
        <svg viewBox="0 0 150 92">
          <ellipse cx="75" cy="46" rx="66" ry="11" fill="#102d31" />
          <Heap spots={BISCUITS} {...heap}><Biscuit /></Heap>
          <path d="M9 46A66 11 0 0 0 141 46Q134 86 104 88H46Q16 86 9 46Z" fill="url(#table-clay)" />
          <path d="M9 46A66 11 0 0 0 141 46" fill="none" stroke="#7fb5b8" strokeWidth="2.5" />
        </svg>
      </span>
    );
  }
  return (
    <span className="gift-art plate">
      <span className="gift-shadow" />
      <svg viewBox="0 0 160 86">
        {thing === 'fish' ? <Plate /> : <Bilao />}
        {thing === 'fish' && <Heap spots={FISH} {...heap}><Fish /></Heap>}
        {thing === 'ball' && <Heap spots={BALLS} {...heap}><Ball /></Heap>}
        {thing === 'tsinelas' && <Heap spots={SLIPPERS} {...heap}><Slippers /></Heap>}
        {thing === 'other' && <Heap spots={PARCELS} {...heap}><Parcel /></Heap>}
        {thing !== 'fish' && <Bilao front />}
      </svg>
    </span>
  );
}

const BEADS = 21;

/** A sampaguita garland over the frame, once somebody has left one. */
export function Garland() {
  const at = (i: number) => {
    const x = i / (BEADS - 1);
    return [1 + 98 * x, 2 + 46 * x * (1 - x)] as const;
  };
  return (
    <svg className="frame-garland" viewBox="0 0 100 24" aria-hidden="true">
      <path d="M1 2Q50 25 99 2" fill="none" stroke="#d9ddc4" strokeWidth="0.5" />
      {Array.from({ length: BEADS }, (_, i) => {
        const [x, y] = at(i);
        const size = i === 0 || i === BEADS - 1 ? 8 : 6.4;
        return <use key={i} href="#table-flower" x={-size / 2} y={-size / 2} width={size} height={size} transform={`translate(${x} ${y}) rotate(${i * 23})`} />;
      })}
    </svg>
  );
}
