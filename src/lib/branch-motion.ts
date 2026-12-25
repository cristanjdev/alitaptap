/**
 * How the mango branch on the home page moves: its leaves in the wind, the branch itself, and
 * the lanterns hanging from it. Everything is a spring, so a push always eases in and out, and
 * brushing back and forth quickly can never make it jump. No drawing happens here.
 * All measures are in the drawing's own units, 660 wide; angles are in degrees.
 */
import { push, spring, stepOf, swing, type Spring } from './spring.ts';

export const WIDTH = 660;
export const HEIGHT = 270;

/** Mango leaves along the branch: x, y, length, angle, and which of the three greens. */
export const LEAVES: readonly (readonly [number, number, number, number, number])[] = [
  [-13, 61, 53, 153, 2], [-7, 60, 45, 53, 0], [-14, 56, 43, 53, 1], [17, 55, 48, 100, 2], [7, 58, 47, 96, 1], [8, 56, 48, -145, 1],
  [31, 50, 41, 99, 0], [38, 49, 36, -19, 2], [29, 53, 46, 105, 0], [54, 53, 50, 49, 2], [57, 52, 41, 137, 2], [52, 49, 34, -164, 2],
  [79, 48, 41, 102, 0], [75, 46, 51, -19, 1], [78, 53, 47, 52, 1], [101, 46, 44, 116, 2], [95, 48, 37, -30, 1], [102, 45, 50, 109, 1],
  [123, 50, 45, -12, 2], [120, 45, 43, -164, 0], [127, 48, 54, 84, 1], [143, 51, 48, -141, 0], [152, 52, 46, 57, 2], [151, 52, 41, -19, 2],
  [174, 51, 49, 31, 0], [168, 49, 36, 115, 2], [169, 52, 50, 108, 0], [194, 53, 51, 31, 0], [199, 55, 33, -14, 2], [195, 52, 32, -28, 1],
  [222, 55, 51, -142, 1], [218, 56, 41, 71, 2], [212, 56, 33, -17, 1], [242, 58, 32, 55, 0], [249, 56, 51, 95, 0], [241, 53, 44, 154, 1],
  [273, 55, 49, 143, 2], [272, 59, 32, 79, 1], [263, 59, 39, -15, 2], [293, 58, 37, -37, 2], [293, 61, 34, 62, 2], [297, 60, 36, 51, 0],
  [325, 61, 37, 60, 0], [321, 56, 47, -17, 1], [320, 61, 42, -19, 1], [346, 59, 36, 84, 2], [354, 64, 32, 96, 2], [352, 61, 35, -33, 2],
  [376, 60, 37, 123, 0], [376, 59, 35, 128, 0], [374, 60, 46, 52, 1], [407, 64, 37, 32, 2], [409, 58, 35, 51, 1], [399, 60, 40, 98, 0],
  [433, 61, 40, 98, 0], [432, 60, 42, -149, 2], [438, 63, 43, -142, 0], [462, 56, 41, 152, 1], [469, 59, 35, -33, 2], [466, 58, 29, -158, 0],
  [494, 54, 29, 70, 2], [489, 60, 35, -13, 1], [494, 59, 38, -30, 1], [530, 58, 38, 56, 2], [524, 57, 41, 38, 2], [521, 57, 43, 50, 0],
  [558, 51, 43, 120, 1], [559, 52, 38, -143, 0], [560, 51, 38, 64, 0], [596, 44, 30, 98, 1], [587, 49, 35, 127, 1], [597, 46, 43, 96, 1],
];

export interface Hanging {
  /** Its left edge, the length of its cord, and how wide it is. The cord is tied above its middle. */
  left: number;
  cord: number;
  width: number;
}

export const LANTERNS: readonly Hanging[] = [
  { left: 96, cord: 56, width: 138 },
  { left: 286, cord: 92, width: 104 },
  { left: 446, cord: 44, width: 86 },
];

interface Point {
  x: number;
  y: number;
}

/** The middle of the branch, from the edge of the window (0) to its tip (1). */
function along(t: number): Point {
  const s = 1 - t;
  const at = (a: number, b: number, c: number, d: number) => s ** 3 * a + 3 * t * s ** 2 * b + 3 * t ** 2 * s * c + t ** 3 * d;
  return { x: at(-20, 150, 330, 600), y: at(62, 20, 92, 44) };
}

const STEPS = 24;
const SPINE = Array.from({ length: STEPS + 1 }, (_, i) => {
  const t = i / STEPS;
  return { ...along(t), half: 10 * (1 - t) ** 1.2 + 1.6 };
});

/** How far down the branch is at x when its tip is down by `bend`. It is held at the window's edge. */
export const sag = (x: number, bend: number): number => bend * Math.max(0, x / 600) ** 1.8;

/** The height of the branch at x, at rest. */
export function branchY(x: number): number {
  const next = Math.max(1, SPINE.findIndex((p) => p.x >= x));
  const [a, b] = [SPINE[next - 1]!, SPINE[next]!];
  return a.y + ((b.y - a.y) * (x - a.x)) / (b.x - a.x);
}

/** The outline of the branch, bent. */
export function branchPath(bend: number): string {
  const edge = (side: number) =>
    SPINE.map((p) => `${p.x.toFixed(1)} ${(p.y + side * p.half + sag(p.x, bend)).toFixed(1)}`);
  return `M${edge(-1).join(' ')} L${edge(1).reverse().join(' ')}Z`;
}

/** The middle of a lantern's shade, and how near the pointer must be to be on it. */
const middles = LANTERNS.map(({ left, cord, width }) => {
  const x = left + width / 2;
  return { x, y: branchY(x) + cord + width * 0.56, reach: width * 0.6 };
});

/**
 * Which lantern the pointer is on, or -1. It is measured from where the lantern hangs at rest,
 * and the one that is already lit is let go a little later, so a swinging lantern doesn't flicker.
 */
export function lanternAt(x: number, y: number, lit = -1): number {
  return middles.findIndex((m, i) => Math.hypot(x - m.x, y - m.y) < m.reach * (i === lit ? 1.15 : 1));
}

/** The fastest a push can make each part go, and how far out it no longer gives way. */
const LIMITS = {
  lantern: { speed: 30, at: 18 },
  leaf: { speed: 210, at: 45 },
  bend: { speed: 26, at: 14 },
};

/** How near the pointer moves a leaf. */
const LEAF_REACH = 52;

export class BranchMotion {
  /** How far down the tip of the branch is. */
  readonly bend = spring();
  readonly lanterns: Spring[] = LANTERNS.map(spring);
  readonly leaves: Spring[] = LEAVES.map(spring);
  private time = 0;

  /** Moves everything on by `seconds`. */
  step(seconds: number): void {
    const dt = stepOf(seconds);
    this.time += dt;
    const t = this.time;

    swing(this.bend, 2.6 * Math.sin(t * 0.55) + 1.2 * Math.sin(t * 1.27), 2.6, 0.13, dt);
    this.lanterns.forEach((lantern, i) => {
      const { cord, width } = LANTERNS[i]!;
      const pace = (2 * Math.PI) / (0.27 * Math.sqrt(cord + width * 0.55));
      swing(lantern, 1.3 * Math.sin(t * 0.8 - i * 1.7), pace, 0.08, dt);
    });
    this.leaves.forEach((leaf, i) => {
      const [x, , length] = LEAVES[i]!;
      // A gust travels along the branch; each leaf also trembles a little on its own.
      const gust = Math.sin(t * 0.9 - x * 0.011) * 4.5 + Math.sin(t * 2.1 + i * 2.4) * 1.8;
      swing(leaf, gust - this.bend.speed * 0.3, 7.6 - length * 0.055, 0.14, dt);
    });
  }

  /** The pointer went by, from (x - dx, y - dy) to (x, y): it takes what it touches along. */
  brush(x: number, y: number, dx: number, dy: number): void {
    const on = lanternAt(x, y);
    if (on >= 0) {
      // A lantern hangs below its cord, so pushing it right turns it the other way round.
      push(this.lanterns[on]!, dx * -0.2, LIMITS.lantern);
      push(this.bend, dy * 0.1, LIMITS.bend);
    }
    if (x < 620 && Math.abs(y - branchY(Math.min(x, 599))) < 34) {
      push(this.bend, dy * 0.22, LIMITS.bend);
    }
    this.leaves.forEach((leaf, i) => {
      const [stemX, stemY, length, angle] = LEAVES[i]!;
      const turn = (angle * Math.PI) / 180;
      const [ux, uy] = [Math.cos(turn), Math.sin(turn)];
      const away = Math.hypot(x - stemX - (ux * length) / 2, y - stemY - (uy * length) / 2);
      if (away > LEAF_REACH) return;
      push(leaf, (ux * dy - uy * dx) * 5 * (1 - away / LEAF_REACH), LIMITS.leaf);
    });
  }
}
