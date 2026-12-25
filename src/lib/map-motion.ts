import { HORIZON } from './map-frame.ts';
import { push, spring, stepOf, swing, type Spring } from './spring.ts';

/**
 * How the sea around the islands moves on the home page's map: boats that sail a little and rock,
 * rings on the water where the pointer goes, and fireflies that lean towards it. No drawing
 * happens here. All measures are in the map's own units; tilts are in degrees.
 */
interface Point {
  x: number;
  y: number;
}

export const BOATS: readonly (Point & { scale: number; flip?: boolean })[] = [
  { x: 272, y: 448, scale: 1.12 },
  { x: 692, y: 282, scale: 0.74 },
  { x: 724, y: 598, scale: 0.92, flip: true },
];

/** How near the pointer must be. */
const BOAT_REACH = 44;
const FIREFLY_REACH = 62;
const BOAT_LIMIT = { x: { speed: 34, at: 24 }, y: { speed: 16, at: 9 }, tilt: { speed: 60, at: 16 } };
/** The pointer goes this far between two rings, and a ring lasts this many seconds. */
const RING_EVERY = 24;
export const RING_LIFE = 1.9;
/** At most this many rings at once: the oldest makes way. */
export const RINGS = 12;

export interface Ring extends Point {
  age: number;
  size: number;
}

export class MapMotion {
  readonly boats = BOATS.map(() => ({ x: spring(), y: spring(), tilt: spring() }));
  /** Where each firefly is from its town, and how brightly it glows (0 to 1). */
  readonly fireflies: { x: Spring; y: Spring; glow: Spring }[];
  rings: Ring[] = [];
  /** Where the sea begins. */
  horizon = HORIZON;
  private readonly towns: readonly Point[];
  /** Whether a place is on land: rings only belong on open water. */
  private readonly onLand: (x: number, y: number) => boolean;
  private time = 0;
  private pointer: Point | null = null;
  private sinceRing = 0;

  constructor(towns: readonly Point[], onLand: (x: number, y: number) => boolean) {
    this.towns = towns;
    this.onLand = onLand;
    this.fireflies = towns.map(() => ({ x: spring(), y: spring(), glow: spring() }));
  }

  step(seconds: number): void {
    const dt = stepOf(seconds);
    this.time += dt;
    const t = this.time;

    this.boats.forEach((boat, i) => {
      swing(boat.x, 12 * Math.sin(t * 0.11 + i * 2.1), 0.9, 0.7, dt);
      swing(boat.y, 1.3 * Math.sin(t * 1.15 + i * 1.9) + 3 * Math.sin(t * 0.07 + i), 1.8, 0.45, dt);
      swing(boat.tilt, 2.6 * Math.sin(t * 0.95 + i * 2.6), 2.6, 0.12, dt);
    });

    this.fireflies.forEach((firefly, i) => {
      const town = this.towns[i]!;
      let [x, y] = [1.2 * Math.sin(t * 0.7 + i * 1.7), 1.2 * Math.cos(t * 0.55 + i * 2.9)];
      let glow = 0;
      if (this.pointer) {
        const [dx, dy] = [this.pointer.x - town.x, this.pointer.y - town.y];
        const away = Math.hypot(dx, dy);
        glow = Math.max(0, 1 - away / FIREFLY_REACH);
        // It leans towards the pointer, but always stays near its town.
        const lean = away > 0 ? Math.min(away * 0.6, 11 * glow) / away : 0;
        x += dx * lean;
        y += dy * lean;
      }
      swing(firefly.x, x, 3.4, 0.6, dt);
      swing(firefly.y, y, 3.4, 0.6, dt);
      swing(firefly.glow, glow, 5, 1, dt);
    });

    for (const ring of this.rings) ring.age += dt;
    this.rings = this.rings.filter((ring) => ring.age < RING_LIFE);
  }

  /** The pointer moved to (x, y): boats it passes are pushed along, and it leaves rings on the water. */
  move(x: number, y: number): void {
    const from = this.pointer;
    this.pointer = { x, y };
    if (!from) return;
    const [dx, dy] = [x - from.x, y - from.y];
    this.boats.forEach((boat, i) => {
      const home = BOATS[i]!;
      const near = 1 - Math.hypot(x - home.x - boat.x.at, y - home.y - boat.y.at) / BOAT_REACH;
      if (near <= 0) return;
      push(boat.x, dx * 0.9 * near, BOAT_LIMIT.x);
      push(boat.y, dy * 0.5 * near, BOAT_LIMIT.y);
      push(boat.tilt, dx * 1.6 * near, BOAT_LIMIT.tilt);
    });
    this.sinceRing += Math.hypot(dx, dy);
    if (this.sinceRing >= RING_EVERY) this.ring(x, y, 1);
  }

  /** The pointer left the map: the fireflies go home. */
  leave(): void {
    this.pointer = null;
  }

  /** A ring on the water, unless there is land or sky there. */
  ring(x: number, y: number, size: number): void {
    this.sinceRing = 0;
    const wide = 21 * size;
    const shore = [[0, 0], [1, 0], [-1, 0], [0, 0.5], [0, -0.5], [0.7, 0.35], [-0.7, 0.35], [0.7, -0.35], [-0.7, -0.35]] as const;
    if (y < this.horizon + 4 + wide * 0.5 || shore.some(([dx, dy]) => this.onLand(x + dx * wide, y + dy * wide))) return;
    this.rings = [...this.rings.slice(1 - RINGS), { x, y, size, age: 0 }];
  }
}
