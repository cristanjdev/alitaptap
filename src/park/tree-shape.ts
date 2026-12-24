import * as THREE from 'three';
import { seededRandom } from '../../shared/random.ts';

/**
 * The remembrance tree, used by both the park and the lantern's close-up, in the manner of a
 * storybook: a smooth trunk on short roots, a few thick curved boughs, and a round crown of
 * big plump leaves in clusters.
 *
 * The wood is one skin, the way it grows. The limbs are described as centre lines with radii;
 * the thick ones are melted together (a smooth union, meshed with surface nets), so there is no
 * seam or open end where they join, and the thin ones run on from there as tubes that taper to
 * a point. Everything is built once and kept.
 */

/** The height the tree is modelled at, in metres. */
export const TREE_HEIGHT = 3.8;
type Point = readonly [x: number, y: number, z: number, radius: number];

interface Limb {
  /** Centre line, evenly resampled: x, y, z, radius, and metres from the start. */
  line: Float32Array;
  count: number;
  /** A fixed direction square to the limb, from which the angle around it is measured. */
  side: THREE.Vector3;
  /** How often the bark repeats around it. */
  wraps: number;
  /** Depth of the lengthwise folds of an old trunk. */
  folds: number;
}

const STRIDE = 5;
/** Metres of wood one repeat of the bark covers, around and along. */
const BARK_TILE = 0.7;
/** How softly limbs melt into each other: smaller is softer. */
const MELT = 20;
/** Thinner than this, a limb is drawn as a tube. */
const THIN = 0.045;

function limb(points: readonly Point[], folds = 0, samples = 14): Limb {
  const curve = new THREE.CatmullRomCurve3(points.map(([x, y, z]) => new THREE.Vector3(x, y, z)), false, 'centripetal');
  const line = new Float32Array((samples + 1) * STRIDE);
  const at = new THREE.Vector3();
  const before = new THREE.Vector3();
  let along = 0;
  let widest = 0;
  for (let i = 0; i <= samples; i++) {
    const t = i / samples;
    curve.getPoint(t, at);
    if (i > 0) along += at.distanceTo(before);
    before.copy(at);
    const k = t * (points.length - 1);
    const from = Math.min(points.length - 2, Math.floor(k));
    const radius = THREE.MathUtils.lerp(points[from]![3], points[from + 1]![3], k - from);
    widest = Math.max(widest, radius);
    line.set([at.x, at.y, at.z, radius, along], i * STRIDE);
  }
  const first = points[0]!;
  const last = points[points.length - 1]!;
  const dx = last[0] - first[0];
  const dz = last[2] - first[2];
  const flat = Math.hypot(dx, dz);
  const side = flat < 0.2 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(-dz / flat, 0, dx / flat);
  return { line, count: samples + 1, side, wraps: Math.max(1, Math.round((2 * Math.PI * widest) / BARK_TILE)), folds };
}

function treeLimbs(): Limb[] {
  const next = seededRandom(20261224);
  const jitter = (much: number) => (next() - 0.5) * 2 * much;
  const around = (angle: number) => (r: number, y: number, radius: number, turn = 0): Point => [
    Math.cos(angle + turn) * r,
    y,
    Math.sin(angle + turn) * r,
    radius,
  ];
  const limbs: Limb[] = [
    limb(
      [
        [0.01, -0.25, 0, 0.33],
        [0.01, 0.16, 0, 0.27],
        [0.02, 0.6, 0.01, 0.212],
        [0.035, 1.2, 0.02, 0.186],
        [0.0, 1.8, 0.0, 0.186],
        [-0.05, 2.3, -0.02, 0.152],
        [-0.1, 2.9, 0.0, 0.112],
        [-0.04, 3.6, 0.04, 0.05],
      ],
      0.03,
      26,
    ),
  ];

  // Short roots, like fingers holding the ground.
  const roots = 8;
  for (let i = 0; i < roots; i++) {
    const out = around((i / roots) * Math.PI * 2 + 0.2 + jitter(0.16));
    const reach = 0.74 + jitter(0.12);
    const thick = 1 + jitter(0.16);
    const bend = jitter(0.32);
    limbs.push(
      limb([
        out(0.14, 0.52 + jitter(0.12), 0.05 * thick),
        out(0.22, 0.27, 0.085 * thick),
        out(0.36, 0.09, 0.085 * thick, bend * 0.25),
        out(0.56, 0.03, 0.066 * thick, bend * 0.6),
        out(reach, -0.02, 0.03 * thick, bend),
      ]),
    );
  }

  // Three thick boughs sweep up into the crown, each with one fork.
  for (const [angle, leave, reach] of [[0.35, 1.72, 1.05], [2.5, 1.95, 0.95], [4.55, 1.82, 1.0]] as const) {
    const out = around(angle);
    limbs.push(
      limb([
        out(0, leave, 0.135),
        out(0.17, leave + 0.24, 0.13),
        out(0.4, leave + 0.62, 0.108, 0.08),
        out(0.68, leave + 1.1, 0.084, 0.02),
        out(reach, leave + 1.75, 0.04, -0.08),
      ]),
      limb(
        [
          out(0.42, leave + 0.66, 0.075, 0.08),
          out(0.5, leave + 1.05, 0.062, 0.45),
          out(0.62, leave + 1.7, 0.03, 0.8),
        ],
        0,
        10,
      ),
    );
  }
  return limbs;
}

/** How far a point is outside a limb (negative inside), and where along it. */
const nearest = { gap: 0, segment: 0, part: 0 };
function measure({ line, count, folds }: Limb, x: number, y: number, z: number, from = 0, to = count - 1): typeof nearest {
  nearest.gap = Infinity;
  for (let i = from; i < to; i++) {
    const a = i * STRIDE;
    const b = a + STRIDE;
    const ax = line[a]!;
    const ay = line[a + 1]!;
    const az = line[a + 2]!;
    const bx = line[b]! - ax;
    const by = line[b + 1]! - ay;
    const bz = line[b + 2]! - az;
    const k = Math.max(0, Math.min(1, ((x - ax) * bx + (y - ay) * by + (z - az) * bz) / (bx * bx + by * by + bz * bz)));
    const px = x - ax - bx * k;
    const py = y - ay - by * k;
    const pz = z - az - bz * k;
    let radius = line[a + 3]! + (line[b + 3]! - line[a + 3]!) * k;
    if (folds > 0) {
      const turn = Math.atan2(pz, px);
      radius *= 1 + folds * (Math.sin(turn * 5 + y * 1.5) * 0.6 + Math.sin(turn * 3 - y * 2.3) * 0.5);
    }
    const gap = Math.sqrt(px * px + py * py + pz * pz) - radius;
    if (gap < nearest.gap) {
      nearest.gap = gap;
      nearest.segment = i;
      nearest.part = k;
    }
  }
  return nearest;
}

const tangent = new THREE.Vector3();
const across = new THREE.Vector3();
const upright = new THREE.Vector3();

/** Turns around the limb (-0.5 to 0.5) and metres along it, for a point on its bark. */
function barkSpot({ line, side }: Limb, segment: number, part: number, x: number, y: number, z: number): [number, number] {
  const a = segment * STRIDE;
  const b = a + STRIDE;
  tangent.set(line[b]! - line[a]!, line[b + 1]! - line[a + 1]!, line[b + 2]! - line[a + 2]!);
  const px = x - line[a]! - tangent.x * part;
  const py = y - line[a + 1]! - tangent.y * part;
  const pz = z - line[a + 2]! - tangent.z * part;
  tangent.normalize();
  across.copy(side).addScaledVector(tangent, -side.dot(tangent)).normalize();
  upright.crossVectors(tangent, across);
  const turn = Math.atan2(px * upright.x + py * upright.y + pz * upright.z, px * across.x + py * across.y + pz * across.z);
  return [turn / (2 * Math.PI), line[a + 4]! + (line[b + 4]! - line[a + 4]!) * part];
}

class Skin {
  readonly position: number[] = [];
  readonly normal: number[] = [];
  readonly uv: number[] = [];
  readonly color: number[] = [];
  /** Three points of the lists above for every triangle. */
  readonly corners: number[] = [];

  /** Adds a point and gives its number. */
  add(p: ArrayLike<number>, n: ArrayLike<number>, u: number, v: number, c: ArrayLike<number>): number {
    this.position.push(p[0]!, p[1]!, p[2]!);
    this.normal.push(n[0]!, n[1]!, n[2]!);
    this.uv.push(u, v);
    this.color.push(c[0]!, c[1]!, c[2]!);
    return this.position.length / 3 - 1;
  }
}

const three = (values: number[], n: number): [number, number, number] => [values[n * 3]!, values[n * 3 + 1]!, values[n * 3 + 2]!];
const smooth = (from: number, to: number, x: number): number => THREE.MathUtils.smoothstep(x, from, to);

/** A little darker in creases and right by the soil. */
function tint(y: number, open: number): [number, number, number] {
  const light = (0.5 + open * 0.5) * (0.62 + 0.38 * smooth(-0.04, 0.16, y));
  return [light, light, light];
}

/** A tapering tube along a limb from sample `start` on, closed to a point at its end. */
function addTube(skin: Skin, part: Limb, start: number, around: number, step: number): void {
  const { line, count, side, wraps } = part;
  const rows: number[] = [];
  for (let i = start; i < count - 1; i += step) rows.push(i);
  rows.push(count - 1);
  const ring = (i: number) => {
    const a = i * STRIDE;
    const prev = Math.max(0, i - 1) * STRIDE;
    const after = Math.min(count - 1, i + 1) * STRIDE;
    const t = new THREE.Vector3(
      line[after]! - line[prev]!,
      line[after + 1]! - line[prev + 1]!,
      line[after + 2]! - line[prev + 2]!,
    ).normalize();
    const n = side.clone().addScaledVector(t, -side.dot(t)).normalize();
    const b = new THREE.Vector3().crossVectors(t, n);
    const radius = i === count - 1 ? 0.001 : line[a + 3]!;
    return Array.from({ length: around + 1 }, (_, j) => {
      const turn = (j / around) * Math.PI * 2;
      const out = n.clone().multiplyScalar(Math.cos(turn)).addScaledVector(b, Math.sin(turn));
      const y = line[a + 1]! + out.y * radius;
      return skin.add(
        [line[a]! + out.x * radius, y, line[a + 2]! + out.z * radius],
        out.toArray(),
        (j / around) * wraps,
        line[a + 4]! / BARK_TILE,
        tint(y, 1),
      );
    });
  };
  let low = ring(rows[0]!);
  for (const row of rows.slice(1)) {
    const high = ring(row);
    for (let j = 0; j < around; j++) {
      skin.corners.push(low[j]!, low[j + 1]!, high[j]!, high[j]!, low[j + 1]!, high[j + 1]!);
    }
    low = high;
  }
}

/** The thick limbs as one skin. */
function addMelted(skin: Skin, limbs: readonly Limb[], cell: number): void {
  const min = [-1.25, -0.1, -1.25] as const;
  const [nx, ny, nz] = [Math.ceil(2.5 / cell), Math.ceil(4.15 / cell), Math.ceil(2.5 / cell)] as const;
  const size = [nx, ny, nz] as const;
  const index = (i: number, j: number, k: number) => i + nx * (j + ny * k);
  const field = new Float32Array(nx * ny * nz);

  // Each limb adds to the cells around it; the sum's logarithm is the smooth union's distance.
  const margin = 0.16;
  const own = new Float32Array(field.length).fill(Infinity);
  const least = new Float32Array(field.length).fill(Infinity);
  const owners = new Uint8Array(field.length);
  limbs.forEach((part, owner) => {
    const { line, count, folds } = part;
    const touched: number[] = [];
    for (let s = 0; s < count - 1; s++) {
      const a = s * STRIDE;
      const b = a + STRIDE;
      const reach = Math.max(line[a + 3]!, line[b + 3]!) * (1 + folds) + margin;
      const cells = min.map((start, axis) => {
        const low = Math.min(line[a + axis]!, line[b + axis]!) - reach;
        const high = Math.max(line[a + axis]!, line[b + axis]!) + reach;
        return [Math.max(0, Math.ceil((low - start) / cell)), Math.min(size[axis]! - 1, Math.floor((high - start) / cell))] as const;
      });
      const [[i0, i1], [j0, j1], [k0, k1]] = cells as [readonly [number, number], readonly [number, number], readonly [number, number]];
      for (let k = k0; k <= k1; k++) {
        for (let j = j0; j <= j1; j++) {
          for (let i = i0; i <= i1; i++) {
            const { gap } = measure(part, min[0] + i * cell, min[1] + j * cell, min[2] + k * cell, s, s + 1);
            if (gap >= margin) continue;
            const n = index(i, j, k);
            if (own[n] === Infinity) touched.push(n);
            if (gap < own[n]!) own[n] = gap;
          }
        }
      }
    }
    for (const n of touched) {
      const gap = own[n]!;
      own[n] = Infinity;
      field[n]! += Math.exp(-MELT * gap);
      // The trunk keeps its own bark until another limb stands well clear of it.
      const claim = owner === 0 ? gap - 0.045 : gap;
      if (claim < least[n]!) {
        least[n] = claim;
        owners[n] = owner;
      }
    }
  });
  for (let n = 0; n < field.length; n++) field[n] = field[n]! > 0 ? Math.min(margin, -Math.log(field[n]!) / MELT) : margin;

  const sample = (x: number, y: number, z: number): number => {
    const gx = Math.max(0, Math.min(nx - 1.001, (x - min[0]) / cell));
    const gy = Math.max(0, Math.min(ny - 1.001, (y - min[1]) / cell));
    const gz = Math.max(0, Math.min(nz - 1.001, (z - min[2]) / cell));
    const i = Math.floor(gx);
    const j = Math.floor(gy);
    const k = Math.floor(gz);
    const fx = gx - i;
    const fy = gy - j;
    const fz = gz - k;
    let sum = 0;
    for (let c = 0; c < 8; c++) {
      const cx = c & 1;
      const cy = (c >> 1) & 1;
      const cz = c >> 2;
      sum += field[index(i + cx, j + cy, k + cz)]! * (cx ? fx : 1 - fx) * (cy ? fy : 1 - fy) * (cz ? fz : 1 - fz);
    }
    return sum;
  };

  // Surface nets: one point in every cell the surface passes through, joined to its neighbours.
  const pointOf = new Int32Array(field.length).fill(-1);
  const points: number[] = [];
  const normals: number[] = [];
  const colors: number[] = [];
  const normal = new THREE.Vector3();
  const corners = new Float32Array(8);
  for (let k = 0; k < nz - 1; k++) {
    for (let j = 0; j < ny - 1; j++) {
      for (let i = 0; i < nx - 1; i++) {
        let inside = 0;
        for (let c = 0; c < 8; c++) {
          corners[c] = field[index(i + (c & 1), j + ((c >> 1) & 1), k + (c >> 2))]!;
          if (corners[c]! < 0) inside++;
        }
        if (inside === 0 || inside === 8) continue;
        const at = [0, 0, 0];
        let crossings = 0;
        for (let c = 0; c < 8; c++) {
          for (let axis = 0; axis < 3; axis++) {
            const other = c | (1 << axis);
            if (other === c || corners[c]! < 0 === corners[other]! < 0) continue;
            for (let n = 0; n < 3; n++) at[n]! += n === axis ? corners[c]! / (corners[c]! - corners[other]!) : (c >> n) & 1;
            crossings++;
          }
        }
        const x = min[0] + (i + at[0]! / crossings) * cell;
        const y = min[1] + (j + at[1]! / crossings) * cell;
        const z = min[2] + (k + at[2]! / crossings) * cell;
        const e = cell * 0.9;
        normal
          .set(
            sample(x + e, y, z) - sample(x - e, y, z),
            sample(x, y + e, z) - sample(x, y - e, z),
            sample(x, y, z + e) - sample(x, y, z - e),
          )
          .normalize();
        // How open the spot is: in a crease, other wood is near in front of it.
        const reach = 0.13;
        const open = sample(x + normal.x * reach, y + normal.y * reach, z + normal.z * reach) / reach;
        pointOf[index(i, j, k)] = points.length / 3;
        points.push(x, y, z);
        normals.push(normal.x, normal.y, normal.z);
        colors.push(...tint(y, Math.max(0, Math.min(1, open))));
      }
    }
  }

  // A point is shared by its triangles, unless their bark comes from different limbs or sides.
  const shared = new Map<number, number>();
  const triangle = (...ends: [number, number, number]) => {
    // The bark follows whichever limb this bit of skin belongs to.
    const [i, j, k] = min.map((start, axis) => {
      const middle = (points[ends[0] * 3 + axis]! + points[ends[1] * 3 + axis]! + points[ends[2] * 3 + axis]!) / 3;
      return Math.round((middle - start) / cell);
    }) as [number, number, number];
    const which = owners[index(i, j, k)]!;
    const owner = limbs[which]!;
    let first = 0;
    ends.forEach((n, corner) => {
      const [x, y, z] = three(points, n);
      const { segment, part } = measure(owner, x, y, z);
      const [turn, along] = barkSpot(owner, segment, part, x, y, z);
      // Keep a triangle that straddles the limb's back from wrapping the whole way round.
      let round = 0;
      if (corner === 0) first = turn;
      else round = Math.round(turn - first);
      const key = (n * 256 + which) * 4 + round + 1;
      let point = shared.get(key);
      if (point === undefined) {
        point = skin.add([x, y, z], three(normals, n), (turn - round) * owner.wraps, along / BARK_TILE, three(colors, n));
        shared.set(key, point);
      }
      skin.corners.push(point);
    });
  };

  // Each step to a neighbour that crosses the surface is wrapped by the four cells around it.
  const quad = (inwards: boolean, a: number, b: number, c: number, d: number) => {
    const [p, q, r, s] = [pointOf[a]!, pointOf[b]!, pointOf[c]!, pointOf[d]!];
    if (Math.min(p, q, r, s) < 0) return;
    if (inwards) {
      triangle(p, q, r);
      triangle(p, r, s);
    } else {
      triangle(p, r, q);
      triangle(p, s, r);
    }
  };
  const [row, slab] = [nx, nx * ny];
  for (let k = 1; k < nz - 1; k++) {
    for (let j = 1; j < ny - 1; j++) {
      for (let i = 1; i < nx - 1; i++) {
        const n = index(i, j, k);
        const here = field[n]! < 0;
        if (here !== field[n + 1]! < 0) quad(here, n - row - slab, n - slab, n, n - row);
        if (here !== field[n + row]! < 0) quad(here, n - 1 - slab, n - 1, n, n - slab);
        if (here !== field[n + slab]! < 0) quad(here, n - 1 - row, n - row, n, n - 1);
      }
    }
  }
}

type Arrays = Record<'position' | 'normal' | 'uv' | 'color', Float32Array> & { corners: Uint16Array | Uint32Array };
const kept = new Map<string, Arrays>();

function geometryOf(key: string, fill: (skin: Skin) => void): THREE.BufferGeometry {
  let arrays = kept.get(key);
  if (!arrays) {
    const skin = new Skin();
    fill(skin);
    arrays = {
      position: new Float32Array(skin.position),
      normal: new Float32Array(skin.normal),
      uv: new Float32Array(skin.uv),
      color: new Float32Array(skin.color),
      corners: skin.position.length / 3 > 65535 ? new Uint32Array(skin.corners) : new Uint16Array(skin.corners),
    };
    kept.set(key, arrays);
  }
  const geometry = new THREE.BufferGeometry();
  for (const [name, items] of [['position', 3], ['normal', 3], ['uv', 2], ['color', 3]] as const) {
    geometry.setAttribute(name, new THREE.BufferAttribute(arrays[name], items));
  }
  geometry.setIndex(new THREE.BufferAttribute(arrays.corners, 1));
  return geometry;
}

/** The tree's wood, for up close (`near`) or, in a tenth of the triangles, for the distance. */
export function treeWood(detail: 'near' | 'far'): THREE.BufferGeometry {
  return geometryOf(detail, (skin) => {
    const limbs = treeLimbs();
    if (detail === 'far') {
      limbs.forEach((part, i) => addTube(skin, part, 0, i === 0 ? 9 : 5, i === 0 ? 4 : 5));
      return;
    }
    const thick: Limb[] = [];
    for (const part of limbs) {
      let end = part.count;
      while (end > 0 && part.line[(end - 1) * STRIDE + 3]! < THIN) end--;
      if (end > 2) thick.push({ ...part, count: end });
      // Starts inside the thick part, so the change-over is hidden in the wood.
      if (end < part.count) addTube(skin, part, Math.max(0, end - 2), 7, 1);
    }
    addMelted(skin, thick, 0.048);
  });
}

/**
 * The bough a lantern hangs from: out of the trunk at the origin, up and over to one metre
 * away along x, where it passes at y = 1.
 */
export function lanternBough(): THREE.BufferGeometry {
  return geometryOf('bough', (skin) => {
    const bough = limb([
      [-0.02, -0.12, 0, 0.11],
      [0.12, 0.2, 0, 0.092],
      [0.34, 0.62, 0.05, 0.07],
      [0.66, 0.92, 0.03, 0.05],
      [1.0, 1.0, 0, 0.034],
      [1.2, 1.09, -0.05, 0.02],
      [1.36, 1.24, -0.03, 0.006],
    ]);
    const twig = limb(
      [
        [0.72, 0.93, 0.02, 0.034],
        [0.92, 1.08, 0.16, 0.022],
        [1.12, 1.34, 0.27, 0.006],
      ],
      0,
      8,
    );
    addTube(skin, bough, 0, 8, 1);
    addTube(skin, twig, 0, 5, 1);
  });
}

type Colour = readonly [r: number, g: number, b: number];
const linear = (hex: string): Colour => new THREE.Color(hex).toArray() as [number, number, number];
const DEEP = linear('#3A8C35');
const LEAF = linear('#68B53A');
const LIME = linear('#B9DA3E');
const INSIDE = linear('#2A6E2A');

/** From deep green at 0 to lime at 1. */
function green(k: number): Colour {
  const [from, to, part] = k < 0.5 ? [DEEP, LEAF, Math.max(0, k) * 2] : [LEAF, LIME, Math.min(1, k) * 2 - 1];
  return from.map((v, i) => v + (to[i]! - v) * part) as [number, number, number];
}

/** One plump leaf from `base` along `way`, its face towards `face`. */
function addLeaf(
  skin: Skin,
  base: THREE.Vector3,
  way: THREE.Vector3,
  face: THREE.Vector3,
  out: THREE.Vector3,
  length: number,
  colour: Colour,
  near: boolean,
): void {
  const side = new THREE.Vector3().crossVectors(way, face).normalize();
  const width = length * 0.33;
  const point = (along: number, across: number, wide: number): number => {
    // Domed across and bowed along, so it catches the light like something with a body.
    const lift = length * (0.2 * Math.sin(along * Math.PI) - 0.1 * along - 0.09 * Math.abs(across) * Math.sin(along * Math.PI));
    const p = base
      .clone()
      .addScaledVector(way, along * length)
      .addScaledVector(side, across * width * wide)
      .addScaledVector(face, lift);
    const n = face
      .clone()
      .addScaledVector(side, across * 0.6)
      .addScaledVector(way, (along - 0.45) * 0.7)
      .addScaledVector(out, 0.45)
      .normalize();
    // Dark where the leaves of a cluster meet, light towards the tip and along the edge.
    const light = 0.42 + 0.58 * smooth(0, 0.6, along) + 0.1 * Math.abs(across);
    return skin.add(p.toArray(), n.toArray(), 0, 0, colour.map((v) => v * light));
  };
  const rows = near ? ([[0.14, 0.56], [0.38, 0.98], [0.66, 1], [0.89, 0.58]] as const) : ([[0.3, 0.95], [0.76, 0.86]] as const);
  const start = point(0, 0, 0);
  let last: [number, number, number] | null = null;
  for (const [along, wide] of rows) {
    const row: [number, number, number] = [point(along, -1, wide), point(along, 0, wide), point(along, 1, wide)];
    if (last) skin.corners.push(last[0], last[1], row[0], row[0], last[1], row[1], last[1], last[2], row[1], row[1], last[2], row[2]);
    else skin.corners.push(start, row[1], row[0], start, row[2], row[1]);
    last = row;
  }
  const tip = point(1, 0, 0);
  skin.corners.push(last![0], last![1], tip, last![1], last![2], tip);
}

/** A cluster of leaves opening along `out`: an upright few in the middle, a wide ring around. */
function addCluster(
  skin: Skin,
  centre: THREE.Vector3,
  out: THREE.Vector3,
  size: number,
  tone: number,
  dim: number,
  next: () => number,
  near: boolean,
): void {
  const a = new THREE.Vector3(Math.abs(out.y) > 0.9 ? 1 : 0, Math.abs(out.y) > 0.9 ? 0 : 1, 0).cross(out).normalize();
  const b = new THREE.Vector3().crossVectors(out, a);
  const start = next() * Math.PI * 2;
  const rings = near ? ([[4, 0.62, 0.72, 0.16], [7, 1.22, 1, 0]] as const) : ([[2, 0.7, 0.8, 0.16], [5, 1.2, 1.1, 0]] as const);
  for (const [count, lean, long, raise] of rings) {
    for (let i = 0; i < count; i++) {
      const turn = start + raise * 9 + ((i + (next() - 0.5) * 0.35) / count) * Math.PI * 2;
      const tilt = lean + (next() - 0.5) * 0.35;
      const spoke = a.clone().multiplyScalar(Math.cos(turn)).addScaledVector(b, Math.sin(turn));
      const way = out.clone().multiplyScalar(Math.cos(tilt)).addScaledVector(spoke, Math.sin(tilt));
      const face = out.clone().multiplyScalar(Math.sin(tilt)).addScaledVector(spoke, -Math.cos(tilt));
      const colour = green(tone + (next() - 0.5) * 0.34 + raise).map((v) => v * dim) as [number, number, number];
      const base = centre.clone().addScaledVector(out, raise * size);
      addLeaf(skin, base, way, face, out, size * long * (0.9 + next() * 0.2), colour, near);
    }
  }
}

/** The crown's half-width, and its height above and below its middle, in metres. */
export const CROWN = { radius: 1.72, up: 1.42, down: 0.5 } as const;

/** The round crown, around its middle. */
export function treeCrown(detail: 'near' | 'far'): THREE.BufferGeometry {
  return geometryOf(`crown-${detail}`, (skin) => {
    const next = seededRandom(5150);
    const near = detail === 'near';
    const spot = (x: number, y: number, z: number, much: number): THREE.Vector3 => {
      // Not a perfect ball: a few soft bulges.
      const bulge = much * (1 + 0.07 * Math.sin(x * 3.1 + z * 2.3 + 0.6) + 0.06 * Math.cos(z * 3.7 - y * 2.2));
      return new THREE.Vector3(x * CROWN.radius * bulge, y * (y > 0 ? CROWN.up : CROWN.down) * bulge, z * CROWN.radius * bulge);
    };

    // A dark middle, so there is depth and no sky between the clusters.
    const [rows, columns] = near ? [9, 14] : [5, 8];
    const first = skin.position.length / 3;
    for (let r = 0; r <= rows; r++) {
      const up = Math.cos((r / rows) * Math.PI);
      const ring = Math.sin((r / rows) * Math.PI);
      for (let c = 0; c <= columns; c++) {
        const turn = (c / columns) * Math.PI * 2;
        const [x, z] = [Math.cos(turn) * ring, Math.sin(turn) * ring];
        skin.add(spot(x, up, z, 0.84).toArray(), [x, up, z], 0, 0, INSIDE);
        if (r === rows || c === columns) continue;
        const n = first + r * (columns + 1) + c;
        skin.corners.push(n, n + 1, n + columns + 1, n + columns + 1, n + 1, n + columns + 2);
      }
    }

    const clusters = 96;
    for (let i = 0; i < clusters; i++) {
      const y = 1 - (1.98 * (i + 0.5)) / clusters;
      const ring = Math.sqrt(1 - y * y);
      const turn = i * 2.39996;
      const [x, z] = [Math.cos(turn) * ring, Math.sin(turn) * ring];
      const out = new THREE.Vector3(x / CROWN.radius, y / (y > 0 ? CROWN.up : CROWN.down * 2), z / CROWN.radius).normalize();
      const size = (0.42 + next() * 0.09) * (y < -0.3 ? 0.8 : 1);
      const high = smooth(-0.7, 0.8, y);
      addCluster(skin, spot(x, y, z, 0.86 + next() * 0.1), out, size, 0.16 + 0.5 * high + (next() - 0.5) * 0.3, 0.72 + 0.28 * high, next, near);
    }
  });
}

/** A few young leaves among the roots. */
export function treeSprouts(): THREE.BufferGeometry {
  return geometryOf('sprouts', (skin) => {
    const next = seededRandom(77);
    for (const [angle, reach, size] of [[0.5, 0.5, 0.2], [0.95, 0.62, 0.15], [3.6, 0.55, 0.18]] as const) {
      const [x, z] = [Math.cos(angle), Math.sin(angle)];
      const out = new THREE.Vector3(x * 0.4, 1, z * 0.4).normalize();
      addCluster(skin, new THREE.Vector3(x * reach, 0.03, z * reach), out, size, 0.6, 1, next, false);
    }
  });
}
