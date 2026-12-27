import { hashString, seededRandom } from '../../shared/random.ts';
import { GROVE_SIZE, LANTERN_TREES } from '../../shared/types.ts';

/**
 * The shape of an island park, in metres. x runs east, z runs south (three.js), so a camera
 * with yaw 0 looks north. The sun sets in the west (-x). Pure data, shared by the 3D scene,
 * the round map and the "nearby lanterns" list. Each grove of each park gets its own coastline
 * and its own places for trees, but the same plan: a plaza in the middle, lantern trees in rings,
 * a beach all round, and a bamboo boardwalk east into the mangroves.
 *
 * A grove's 150 lanterns hang on 50 trees, three per tree. Slot s hangs on tree s % 50, so each
 * of the first 50 pets grows a tree of its own before any tree gets a second lantern. A tree
 * stands only where a lantern hangs, so the trees are always as many as the pets make them.
 */

export interface Vec2 {
  x: number;
  z: number;
}

export interface Tree extends Vec2 {
  height: number;
  canopy: number;
  /** Lantern trees carry the grove; the rest are scenery near the shore. */
  lanterns: boolean;
  rotation: number;
}

export interface LanternSpot extends Vec2 {
  y: number;
  tree: number;
}

export interface Circle extends Vec2 {
  r: number;
}

export interface Segment {
  from: Vec2;
  to: Vec2;
  width: number;
}

export interface ParkLayout {
  coast: Vec2[];
  beach: Vec2[];
  plaza: Circle;
  paths: Segment[];
  boardwalk: Segment;
  mangroves: Vec2[];
  trees: Tree[];
  /** By slot. Null where the tree has not grown yet. */
  spots: (LanternSpot | null)[];
  benches: (Vec2 & { angle: number })[];
  obstacles: Circle[];
  spawn: Vec2 & { yaw: number };
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
}

export const EYE_HEIGHT = 1.6;
/** How high a tree's first lantern hangs, just above eye level, and how much higher each next one. */
export const LANTERN_HEIGHT = 2.05;
export const LANTERN_HEIGHT_STEP = 0.12;
export const LANTERNS_PER_TREE = GROVE_SIZE / LANTERN_TREES;
/** Trees without lanterns, near the shore, so that a new park isn't bare. */
export const PLAIN_TREES = 14;
export const BENCH_HALF_LENGTH = 0.9;
export const BENCH_HALF_DEPTH = 0.25;
export const BENCH_SEAT_HEIGHT = 0.5;
export const BENCH_SEATS = 2;
export const BENCH_SEAT_OFFSETS: readonly [number, number] = [-0.44, 0.44];

export interface BenchSeat {
  bench: number;
  seat: 0 | 1;
  /** -1 faces inward toward the plaza; +1 faces outward toward the grove. */
  side: -1 | 1;
  x: number;
  z: number;
  facing: number;
  approach: Vec2;
}
const RINGS: readonly [radius: number, trees: number][] = [
  [13, 8],
  [21, 12],
  [29, 15],
  [37, 15],
];
const ISLAND_RADIUS = 47;
const COAST_POINTS = 96;
/** Where the lantern order starts: north-west of the plaza, front-left of the spawn point. */
const START_ANGLE = (235 * Math.PI) / 180;

export function coastRadius(theta: number, shape: readonly number[]): number {
  return ISLAND_RADIUS * (1 + 0.1 * Math.sin(3 * theta + shape[0]!) + 0.06 * Math.sin(5 * theta + shape[1]!) + 0.03 * Math.sin(7 * theta + shape[2]!));
}

export function pointInPolygon(p: Vec2, polygon: readonly Vec2[]): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i]!;
    const b = polygon[j]!;
    if (a.z > p.z !== b.z > p.z && p.x < ((b.x - a.x) * (p.z - a.z)) / (b.z - a.z) + a.x) inside = !inside;
  }
  return inside;
}

export function distanceToSegment(p: Vec2, s: Segment): number {
  const dx = s.to.x - s.from.x;
  const dz = s.to.z - s.from.z;
  const length2 = dx * dx + dz * dz;
  const t = length2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - s.from.x) * dx + (p.z - s.from.z) * dz) / length2));
  return Math.hypot(p.x - (s.from.x + t * dx), p.z - (s.from.z + t * dz));
}

const angleOf = (theta: number) => ((theta % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);

/** How many trees these lanterns make. */
export const treesOf = (lanterns: readonly { slot: number }[]): number =>
  new Set(lanterns.map((lantern) => lantern.slot % LANTERN_TREES)).size;

/** One grove of a park, with the trees that `slots` hang on; without it, with every tree. */
export function buildLayout(place: string, grove = 0, slots?: readonly number[]): ParkLayout {
  const next = seededRandom(hashString(grove === 0 ? `park:${place}` : `park:${place}:${grove}`));
  const shape = [next() * 6.283, next() * 6.283, next() * 6.283];

  const coast: Vec2[] = [];
  const beach: Vec2[] = [];
  for (let i = 0; i < COAST_POINTS; i++) {
    const theta = (i / COAST_POINTS) * Math.PI * 2;
    const r = coastRadius(theta, shape);
    // Wider sand on the west, where the sun sets over the sea.
    const sand = 3 + 4 * Math.max(0, -Math.cos(theta));
    coast.push({ x: r * Math.cos(theta), z: r * Math.sin(theta) });
    beach.push({ x: (r + sand) * Math.cos(theta), z: (r + sand) * Math.sin(theta) });
  }

  const plaza: Circle = { x: 0, z: 0, r: 7 };
  const eastEdge = coastRadius(0, shape) + 3;
  const boardwalk: Segment = { from: { x: eastEdge - 6, z: 0 }, to: { x: eastEdge + 22, z: 0 }, width: 2 };
  const paths: Segment[] = [45, 135, 225, 315].map((deg) => {
    const theta = (deg * Math.PI) / 180;
    const end = coastRadius(theta, shape) - 2;
    return {
      from: { x: plaza.r * Math.cos(theta), z: plaza.r * Math.sin(theta) },
      to: { x: end * Math.cos(theta), z: end * Math.sin(theta) },
      width: 2.2,
    };
  });
  paths.push({ from: { x: plaza.r, z: 0 }, to: { x: boardwalk.from.x, z: 0 }, width: 2.2 });
  const onPath = (p: Vec2, clearance: number) => paths.some((s) => distanceToSegment(p, s) < s.width / 2 + clearance);

  // Lantern trees, ring by ring, each ring ordered from START_ANGLE clockwise (north first).
  const all: Tree[] = [];
  for (const [ringRadius, count] of RINGS) {
    const offset = next() * 0.3;
    const ring: Tree[] = [];
    for (let i = 0; i < count; i++) {
      let theta = START_ANGLE + ((i + 0.5 + offset) / count) * Math.PI * 2;
      let radius = Math.min(ringRadius + (next() - 0.5) * 2, coastRadius(theta, shape) - 4);
      let spot = { x: radius * Math.cos(theta), z: radius * Math.sin(theta) };
      // Nudge trees off the paths.
      for (let tries = 0; tries < 6 && onPath(spot, 1.6); tries++) {
        theta += 0.05;
        radius = Math.min(ringRadius, coastRadius(theta, shape) - 4);
        spot = { x: radius * Math.cos(theta), z: radius * Math.sin(theta) };
      }
      ring.push({ ...spot, height: 3.1 + next() * 0.35, canopy: 2.1 + next() * 0.6, lanterns: true, rotation: next() * Math.PI * 2 });
    }
    all.push(...ring);
  }

  // Trees without lanterns, between the outer ring and the shore.
  for (let i = 0; i < 70 && all.length < LANTERN_TREES + PLAIN_TREES; i++) {
    const theta = next() * Math.PI * 2;
    const edge = coastRadius(theta, shape);
    const radius = 39 + next() * Math.max(0, edge - 42);
    const spot = { x: radius * Math.cos(theta), z: radius * Math.sin(theta) };
    const fromEast = Math.min(angleOf(theta), 2 * Math.PI - angleOf(theta));
    if (radius > edge - 2.5 || onPath(spot, 1.4) || fromEast < 0.15) continue;
    if (all.some((t) => Math.hypot(t.x - spot.x, t.z - spot.z) < 4.5)) continue;
    all.push({ ...spot, height: 2.8 + next() * 1, canopy: 1.8 + next() * 0.9, lanterns: false, rotation: next() * 6.283 });
  }

  const grown = slots && new Set(slots.map((slot) => slot % LANTERN_TREES));
  const trees = all.filter((tree, i) => !tree.lanterns || !grown || grown.has(i));

  const spots: (LanternSpot | null)[] = [];
  for (let slot = 0; slot < GROVE_SIZE; slot++) {
    const branch = Math.floor(slot / LANTERN_TREES);
    const tree = all[slot % LANTERN_TREES]!;
    const treeIndex = trees.indexOf(tree);
    if (treeIndex < 0) {
      spots.push(null);
      continue;
    }
    // Hang the first lantern on the side facing the plaza, so paths show the photos.
    const toPlaza = Math.atan2(-tree.z, -tree.x);
    const angle = toPlaza + (branch * 2 * Math.PI) / LANTERNS_PER_TREE + (branch ? tree.rotation * 0.2 : 0);
    spots.push({
      x: tree.x + 1.3 * Math.cos(angle),
      z: tree.z + 1.3 * Math.sin(angle),
      y: LANTERN_HEIGHT + LANTERN_HEIGHT_STEP * branch,
      tree: treeIndex,
    });
  }

  const mangroves: Vec2[] = [];
  for (let i = 0; i < 26; i++) {
    const along = boardwalk.from.x + 8 + next() * 18;
    const side = (next() < 0.5 ? -1 : 1) * (2.4 + next() * 7);
    mangroves.push({ x: along, z: side });
  }

  const benches = [20, 110, 200, 290].map((deg) => {
    const theta = (deg * Math.PI) / 180;
    return { x: 8.6 * Math.cos(theta), z: 8.6 * Math.sin(theta), angle: theta };
  });

  // Visitors start on the south side of the plaza, turned a little when a tree is in the way there
  // or would stand between them and the camera behind them. Not beside a bench, which asks to be sat on.
  const room = (theta: number) => {
    const view: Segment = { from: { x: 0, z: 0 }, to: { x: 16 * Math.sin(theta), z: 16 * Math.cos(theta) }, width: 0 };
    const start = { x: 10.5 * Math.sin(theta), z: 10.5 * Math.cos(theta) };
    return Math.min(
      ...all.map((tree) => distanceToSegment(tree, view)),
      ...benches.map((bench) => Math.hypot(bench.x - start.x, bench.z - start.z) - 0.4),
    );
  };
  const turn = [0, 0.1, -0.1, 0.2, 0.3, 0.4, 0.5].find((theta) => room(theta) > 2.5) ?? 0;

  const obstacles: Circle[] = [
    { x: 0, z: 0, r: 0.6 },
    ...trees.map((t) => ({ x: t.x, z: t.z, r: 0.55 })),
  ];

  const xs = [...beach.map((p) => p.x), boardwalk.to.x + 4];
  const zs = beach.map((p) => p.z);
  return {
    coast,
    beach,
    plaza,
    paths,
    boardwalk,
    mangroves,
    trees,
    spots,
    benches,
    obstacles,
    spawn: { x: 10.5 * Math.sin(turn), z: 10.5 * Math.cos(turn), yaw: turn },
    bounds: { minX: Math.min(...xs) - 2, maxX: Math.max(...xs) + 2, minZ: Math.min(...zs) - 2, maxZ: Math.max(...zs) + 2 },
  };
}

function benchLocal(bench: Vec2 & { angle: number }, p: Vec2): { along: number; outward: number } {
  const dx = p.x - bench.x;
  const dz = p.z - bench.z;
  const sin = Math.sin(bench.angle);
  const cos = Math.cos(bench.angle);
  return {
    along: dx * sin - dz * cos,
    outward: dx * cos + dz * sin,
  };
}

function benchWorld(bench: Vec2 & { angle: number }, along: number, outward: number): Vec2 {
  const sin = Math.sin(bench.angle);
  const cos = Math.cos(bench.angle);
  return {
    x: bench.x + along * sin + outward * cos,
    z: bench.z - along * cos + outward * sin,
  };
}

/** True when `p` overlaps a bench's oriented footprint (plus `clearance` rounded border). */
export function hitsBench(layout: ParkLayout, p: Vec2, clearance = 0.24): boolean {
  for (const bench of layout.benches) {
    const { along, outward } = benchLocal(bench, p);
    const ex = Math.max(0, Math.abs(along) - BENCH_HALF_LENGTH);
    const ez = Math.max(0, Math.abs(outward) - BENCH_HALF_DEPTH);
    if (Math.hypot(ex, ez) < clearance) return true;
  }
  return false;
}

/** Computes world coordinates, facing angle, and walkable approach spot for one of a bench's 2 seats. */
export function benchSeat(
  layout: ParkLayout,
  benchIndex: number,
  seat: 0 | 1,
  sideOrFrom: -1 | 1 | Vec2 = -1,
): BenchSeat | null {
  const bench = layout.benches[benchIndex];
  if (!bench) return null;
  let side: -1 | 1;
  if (typeof sideOrFrom === 'number') {
    side = sideOrFrom;
  } else {
    side = benchLocal(bench, sideOrFrom).outward > 0.12 ? 1 : -1;
  }
  const along = BENCH_SEAT_OFFSETS[seat];
  const seatPos = benchWorld(bench, along, side * 0.05);
  const approach = benchWorld(bench, along, side * (BENCH_HALF_DEPTH + 0.44));
  const facing = Math.atan2(-(side * Math.cos(bench.angle)), -(side * Math.sin(bench.angle)));
  return {
    bench: benchIndex,
    seat,
    side,
    x: seatPos.x,
    z: seatPos.z,
    facing,
    approach,
  };
}

/** Finds the bench and seat (0 or 1) at a clicked 3D ground/seat point, within optional padding. */
export function benchAtPoint(layout: ParkLayout, p: Vec2, padding = 0.22): { bench: number; seat: 0 | 1 } | null {
  let best: { bench: number; seat: 0 | 1; dist: number } | null = null;
  for (let i = 0; i < layout.benches.length; i++) {
    const bench = layout.benches[i]!;
    const { along, outward } = benchLocal(bench, p);
    if (Math.abs(along) > BENCH_HALF_LENGTH + padding || Math.abs(outward) > BENCH_HALF_DEPTH + padding) continue;
    const ex = Math.max(0, Math.abs(along) - BENCH_HALF_LENGTH);
    const ez = Math.max(0, Math.abs(outward) - BENCH_HALF_DEPTH);
    const dist = Math.hypot(ex, ez);
    if (!best || dist < best.dist) {
      best = { bench: i, seat: along < 0 ? 0 : 1, dist };
    }
  }
  return best ? { bench: best.bench, seat: best.seat } : null;
}

/** Finds the nearest bench (and whichever of its 2 seats is closest) within `maxDistance` of the bench edge. */
export function nearestBench(
  layout: ParkLayout,
  p: Vec2,
  maxDistance = 2.0,
): { bench: number; seat: 0 | 1; distance: number } | null {
  let best: { bench: number; seat: 0 | 1; distance: number } | null = null;
  for (let i = 0; i < layout.benches.length; i++) {
    const bench = layout.benches[i]!;
    const { along, outward } = benchLocal(bench, p);
    const ex = Math.max(0, Math.abs(along) - BENCH_HALF_LENGTH);
    const ez = Math.max(0, Math.abs(outward) - BENCH_HALF_DEPTH);
    const distance = Math.hypot(ex, ez);
    if (distance <= maxDistance && (!best || distance < best.distance)) {
      best = { bench: i, seat: along < 0 ? 0 : 1, distance };
    }
  }
  return best;
}

/** Walkable ground: the island and its beach, plus the boardwalk, minus trunks and benches. */
export function isWalkable(layout: ParkLayout, p: Vec2, clearance = 0.24): boolean {
  const onBoardwalk =
    p.x >= layout.boardwalk.from.x &&
    p.x <= layout.boardwalk.to.x &&
    Math.abs(p.z - layout.boardwalk.from.z) <= layout.boardwalk.width / 2 - 0.2;
  if (!onBoardwalk && !pointInPolygon(p, layout.beach)) return false;
  if (!onBoardwalk) {
    // Keep a step back from the waterline.
    const r = Math.hypot(p.x, p.z);
    const theta = Math.atan2(p.z, p.x);
    const index = Math.round((angleOf(theta) / (Math.PI * 2)) * layout.beach.length) % layout.beach.length;
    const edge = layout.beach[index]!;
    if (r > Math.hypot(edge.x, edge.z) - 0.8) return false;
  }
  if (hitsBench(layout, p, clearance)) return false;
  return !layout.obstacles.some((o) => Math.hypot(p.x - o.x, p.z - o.z) < o.r + clearance);
}

/** Where to stand to look at a lantern: a couple of metres out from its tree, toward the plaza. */
export function standingSpot(layout: ParkLayout, slot: number): Vec2 {
  const spot = layout.spots[slot]!;
  const tree = layout.trees[spot.tree]!;
  const dx = spot.x - tree.x;
  const dz = spot.z - tree.z;
  const length = Math.hypot(dx, dz) || 1;
  return { x: spot.x + (dx / length) * 2.2, z: spot.z + (dz / length) * 2.2 };
}
