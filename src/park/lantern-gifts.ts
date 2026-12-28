import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Favourite, OfferingKind } from '../../shared/types.ts';

/**
 * What people left for the pet, as it lies in the lantern: one firefly for each light, one flower
 * for each sampaguita, one of the pet's favourite thing for each of those. There are no numbers
 * here; there are as many as there are, until the lantern is full.
 */
export const FULL = { lights: 160, sampaguita: 60, favourite: 12 } as const;

const DROP_SECONDS = 1.25;
const HITS = 0.55;
/** Seconds from letting a thing go until it first touches the floor. */
export const LANDS = DROP_SECONDS * HITS;
const SETTLE_SECONDS = 1.7;
const PETALS = 7;
const GOLDEN = 2.39996;

export interface GiftParts {
  wood: THREE.Texture | null;
  petal: THREE.Material;
  center: THREE.Material;
  glow: THREE.Texture;
  flyBody: THREE.Material;
  flyWing: THREE.Material;
  /** A firefly's flash, 0 to 1. */
  flash: (time: number, rate: number, phase: number, duty?: number) => number;
}

export interface LanternGifts {
  group: THREE.Group;
  set: (lights: number, sampaguita: number, favourite: number, thing: Favourite | null) => void;
  /** One more comes in through the open door and settles with the others; one that waits is not seen yet. */
  drop: (kind: OfferingKind, waits?: boolean) => void;
  /** Those that wait may come in now; whether there were any. */
  letFall: () => boolean;
  /** A new firefly is on its way: it is not inside yet, though it is counted. */
  awaitLight: () => void;
  /** It has come in, here, and flies on from there. */
  lightIn: (x: number, y: number, z: number) => void;
  /** Straight to how many there are now, for the next time the door opens. */
  settle: () => void;
  update: (light: number, time: number, dt: number, calm: boolean) => void;
  /** How bright the fireflies make it, 0 to 1. */
  glow: () => number;
  dispose: () => void;
}

export interface Place {
  x: number;
  y: number;
  z: number;
  /** Turned about its upright, and tipped outward from the middle of the heap. */
  turn: number;
  tip: number;
}

const eased = (k: number): number => k * k * (3 - 2 * k);
const clamp01 = (k: number): number => Math.max(0, Math.min(1, k));
const part = (x: number): number => x - Math.floor(x);

/** Rings of the heap in the dish, lowest first: how many, how far out, how high. */
const RINGS = [[1, 0, 0.05], [5, 0.078, 0.052], [9, 0.15, 0.062], [6, 0.085, 0.09], [1, 0, 0.1], [7, 0.12, 0.112], [4, 0.055, 0.137], [1, 0, 0.172]] as const;

/** Where each flower lies, around the dish's middle: heaped in the dish first, then strewn before it. */
export function flowerPlaces(): Place[] {
  const places: Place[] = [];
  for (const [n, r, y] of RINGS) {
    for (let k = 0; k < n; k++) {
      // From the front round to the back, so that the first few are the ones that show.
      const a = Math.PI / 2 + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * ((Math.PI * 2) / n) + r * 3;
      places.push({ x: Math.cos(a) * r, y, z: Math.sin(a) * r, turn: places.length * 1.3, tip: r * 4 });
    }
  }
  for (let i = 0; places.length < FULL.sampaguita; i++) {
    const a = i * GOLDEN;
    const r = 0.27 + 0.22 * Math.sqrt(part(i * 0.618));
    const [x, z] = [Math.cos(a) * r, Math.sin(a) * r];
    // On the floor, but not past its front edge, through the wall, or under the things beside.
    if (z > 0.36 || x > 0.27 || x < -0.32) continue;
    if (places.some((one) => one.y < 0.03 && Math.hypot(one.x - x, one.z - z) < 0.055)) continue;
    places.push({ x, y: 0.018, z, turn: i * 2.1, tip: 0.12 });
  }
  return places;
}

const BALL = 0.075;
/** How thick each thing is, lying on another. */
const THICK: Record<Exclude<Favourite, 'ball'>, number> = { biscuit: 0.056, fish: 0.072, tsinelas: 0.052, other: 0.044 };

/** Where each favourite thing lies: balls stacked like oranges, the rest in three small piles. */
export function thingPlaces(kind: Favourite): Place[] {
  if (kind === 'ball') {
    const d = BALL * 2;
    const row = d * 0.866;
    const up = d * 0.8165;
    const spots: [number, number, number][] = [];
    for (let level = 0; level < 3; level++) {
      const side = 3 - level;
      for (let r = 0; r < side; r++) {
        for (let k = 0; k < side - r; k++) spots.push([(k - (side - r - 1) / 2) * d, level * up, 0.1 - r * row - level * row * (1 / 3)]);
      }
    }
    // The last two of a dozen lie loose in front.
    spots.push([-0.078, 0, 0.24], [0.08, 0, 0.242]);
    return spots.map(([x, y, z], i) => ({ x, y, z, turn: i * 1.9, tip: 0 }));
  }
  const piles = [[-0.09, 0.12, 0.35], [0.09, 0.03, -0.45], [-0.03, -0.16, 1.1]] as const;
  return Array.from({ length: FULL.favourite }, (_, i) => {
    const [x, z, turn] = piles[i % 3]!;
    const level = Math.floor(i / 3);
    return { x: x + Math.sin(i * 2.7) * 0.014 * level, y: level * THICK[kind], z: z + Math.cos(i * 1.9) * 0.014 * level, turn: turn + level * 0.55 * (i % 2 ? 1 : -1), tip: 0 };
  });
}

interface Piece {
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
}

/** The pet's favourite thing, small enough to go in at the door. It stands on y = 0. */
function favouriteThing(thing: Favourite, paint: (color: string, roughness?: number) => THREE.Material): Piece[] {
  const byMaterial = new Map<THREE.Material, THREE.BufferGeometry[]>();
  const place = new THREE.Object3D();
  const size = thing === 'ball' ? 1 : 1.2;
  const add = (
    geometry: THREE.BufferGeometry,
    material: THREE.Material,
    at: [number, number, number],
    scale: [number, number, number] = [1, 1, 1],
    turn: [number, number, number] = [0, 0, 0],
  ) => {
    place.position.set(...at);
    place.scale.set(...scale);
    place.rotation.set(...turn);
    place.updateMatrix();
    byMaterial.set(material, [...(byMaterial.get(material) ?? []), geometry.applyMatrix4(place.matrix).scale(size, size, size)]);
  };
  if (thing === 'ball') {
    add(new THREE.SphereGeometry(BALL, 26, 18), paint('#C24A2C', 0.62), [0, BALL, 0]);
    add(new THREE.TorusGeometry(BALL, 0.004, 6, 40), paint('#F3D9BF', 0.8), [0, BALL, 0], [1, 1, 1], [0.5, 0.35, 0]);
  } else if (thing === 'fish') {
    const skin = paint('#8FA7AE', 0.34);
    add(new THREE.SphereGeometry(0.06, 22, 14), skin, [0.02, 0.034, 0], [1.75, 0.55, 0.8]);
    add(new THREE.ConeGeometry(0.05, 0.075, 4), skin, [-0.105, 0.034, 0], [1, 1, 0.3], [Math.PI / 2, 0, -Math.PI / 2]);
    add(new THREE.ConeGeometry(0.026, 0.05, 4), skin, [0.02, 0.06, 0], [1, 1, 0.3], [0, 0, 0.5]);
    add(new THREE.SphereGeometry(0.0075, 8, 8), paint('#1D1A16', 0.3), [0.092, 0.046, 0.026]);
  } else if (thing === 'tsinelas') {
    add(new THREE.CylinderGeometry(0.06, 0.06, 0.02, 28), paint('#2F6F8F', 0.8), [0, 0.012, 0], [0.82, 1, 1.75]);
    for (const side of [-1, 1]) {
      add(new THREE.TorusGeometry(0.052, 0.0075, 8, 20, Math.PI * 0.62), paint('#E9E2D0', 0.7), [side * 0.018, 0.012, -0.018], [1, 1, 1], [0, side * 0.95 + Math.PI / 2, 0]);
    }
  } else if (thing === 'biscuit') {
    const baked = paint('#B97A3C', 0.9);
    add(new THREE.CapsuleGeometry(0.026, 0.1, 6, 14), baked, [0, 0.024, 0], [1, 1, 0.85], [0, 0, Math.PI / 2]);
    for (const x of [-0.07, 0.07]) for (const z of [-0.022, 0.022]) add(new THREE.SphereGeometry(0.031, 14, 12), baked, [x, 0.025, z], [1, 0.8, 1]);
  } else {
    // A round treat, for whatever theirs was.
    add(new THREE.CylinderGeometry(0.078, 0.082, 0.032, 28), paint('#C08A48', 0.92), [0, 0.016, 0]);
    for (let i = 0; i < 6; i++) {
      const r = 0.02 + (i % 3) * 0.018;
      add(new THREE.SphereGeometry(0.009, 8, 6), paint('#4A2A14', 0.8), [Math.cos(i * 1.9) * r, 0.032, Math.sin(i * 1.9) * r], [1, 0.5, 1]);
    }
  }
  return [...byMaterial].map(([material, pieces]) => {
    const geometry = mergeGeometries(pieces.map((one) => one.toNonIndexed()));
    pieces.forEach((one) => one.dispose());
    return { geometry, material };
  });
}

function shadowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  const fade = ctx.createRadialGradient(32, 32, 6, 32, 32, 32);
  fade.addColorStop(0, 'rgba(14, 6, 2, 0.72)');
  fade.addColorStop(1, 'rgba(14, 6, 2, 0)');
  ctx.fillStyle = fade;
  ctx.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(canvas);
}

/** A firefly without its light, head towards +z. */
function flyBody(): THREE.BufferGeometry {
  const ball = (r: number, sx: number, sy: number, sz: number, z: number) => new THREE.SphereGeometry(r, 7, 6).scale(sx, sy, sz).translate(0, 0, z);
  return mergeGeometries([ball(0.0064, 1, 0.9, 1, 0.018), ball(0.0085, 0.95, 0.72, 1.2, 0.007), ball(0.0086, 0.9, 0.66, 1.55, -0.007)]);
}

export function buildGifts(parts: GiftParts, dishAt: THREE.Vector3, thingsAt: THREE.Vector3): LanternGifts {
  const group = new THREE.Group();
  const painted = new Map<string, THREE.Material>();
  const paint = (color: string, roughness = 0.7): THREE.Material => {
    const key = `${color}${roughness}`;
    if (!painted.has(key)) painted.set(key, new THREE.MeshStandardMaterial({ color, roughness, emissive: color, emissiveIntensity: 0.16 }));
    return painted.get(key)!;
  };
  const many = (geometry: THREE.BufferGeometry, material: THREE.Material, count: number, parent: THREE.Object3D): THREE.InstancedMesh => {
    const mesh = new THREE.InstancedMesh(geometry, material, count);
    mesh.frustumCulled = false;
    mesh.count = 0;
    parent.add(mesh);
    return mesh;
  };

  const shadowTex = shadowTexture();
  const shadowMat = new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false });
  const shadowGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);

  // ---- Sampaguita, in a wooden dish ----
  const dish = new THREE.Group();
  dish.position.copy(dishAt);
  group.add(dish);
  const dishWood = new THREE.MeshStandardMaterial({ map: parts.wood, color: '#E2B98A', emissive: '#6B4020', emissiveIntensity: 0.3, roughness: 0.6, side: THREE.DoubleSide });
  const outline = [[0, 0.012], [0.11, 0.012], [0.185, 0.026], [0.222, 0.048], [0.233, 0.051], [0.23, 0.04], [0.19, 0.012], [0.12, 0], [0, 0]];
  dish.add(new THREE.Mesh(new THREE.LatheGeometry(outline.map(([x, y]) => new THREE.Vector2(x, y)), 40), dishWood));
  const dishShadow = new THREE.Mesh(shadowGeo, shadowMat);
  dishShadow.position.set(0, 0.004, 0.01);
  dishShadow.scale.set(0.62, 1, 0.56);
  dish.add(dishShadow);

  // One flower as one shape: seven narrow petals, a little cupped.
  const petals: THREE.BufferGeometry[] = [];
  const petalAt = new THREE.Object3D();
  petalAt.rotation.order = 'YXZ';
  for (let k = 0; k < PETALS; k++) {
    const a = (k / PETALS) * Math.PI * 2;
    petalAt.position.set(Math.cos(a) * 0.033, 0.006, Math.sin(a) * 0.033);
    petalAt.rotation.set(0, -a, 0.36);
    petalAt.scale.set(1.12, 0.34, 0.56);
    petalAt.updateMatrix();
    petals.push(new THREE.SphereGeometry(0.028, 8, 6).applyMatrix4(petalAt.matrix));
  }
  const blooms = many(mergeGeometries(petals), parts.petal, FULL.sampaguita, dish);
  const hearts = many(new THREE.SphereGeometry(0.0095, 8, 6).translate(0, 0.008, 0), parts.center, FULL.sampaguita, dish);
  const beds = flowerPlaces();
  const at = new THREE.Object3D();
  const placeFlower = (i: number, x: number, y: number, z: number, tip: number, turn: number) => {
    const bed = beds[i]!;
    const away = Math.atan2(bed.z, bed.x);
    at.position.set(x, y, z);
    at.rotation.set(Math.sin(away) * tip, turn, -Math.cos(away) * tip);
    at.scale.setScalar(0.96 + (i % 4) * 0.05);
    at.updateMatrix();
    blooms.setMatrixAt(i, at.matrix);
    hearts.setMatrixAt(i, at.matrix);
  };

  // ---- The pet's favourite thing ----
  const things = new THREE.Group();
  things.position.copy(thingsAt);
  group.add(things);
  let thingKind: Favourite | null = null;
  let thingBeds: Place[] = [];
  let pieces: THREE.InstancedMesh[] = [];
  const thingShadows = many(shadowGeo, shadowMat, FULL.favourite, things);
  const placeThing = (i: number, dx: number, dy: number, dz: number, roll: number, size: number) => {
    const bed = thingBeds[i]!;
    at.position.set(bed.x + dx, bed.y + dy, bed.z + dz);
    at.rotation.set(roll, bed.turn, 0);
    at.scale.setScalar(size);
    at.updateMatrix();
    for (const mesh of pieces) mesh.setMatrixAt(i, at.matrix);
    // On the floor below it, fainter by being smaller the higher it is.
    at.position.set(bed.x + dx, 0.004, bed.z + dz + 0.006);
    at.rotation.set(0, 0, 0);
    at.scale.setScalar(bed.y > 0.01 || size < 1 ? 0.0001 : 0.27 * Math.max(0.2, 1 - dy));
    at.updateMatrix();
    thingShadows.setMatrixAt(i, at.matrix);
  };
  const showThing = (kind: Favourite) => {
    if (kind === thingKind) return;
    thingKind = kind;
    thingBeds = thingPlaces(kind);
    for (const mesh of pieces) {
      things.remove(mesh);
      mesh.geometry.dispose();
      mesh.dispose();
    }
    pieces = favouriteThing(kind, paint).map(({ geometry, material }) => many(geometry, material, FULL.favourite, things));
    laidThings = -1;
  };

  // ---- Fireflies ----
  const bodies = many(flyBody(), parts.flyBody, FULL.lights, group);
  const tails = many(new THREE.SphereGeometry(0.0092, 7, 6).scale(0.95, 0.8, 1.4).translate(0, -0.001, -0.02), new THREE.MeshBasicMaterial({ color: '#FFFFFF' }), FULL.lights, group);
  const wings = many(new THREE.CircleGeometry(0.0155, 8).scale(1.5, 0.45, 1).rotateX(-Math.PI / 2).translate(0.02, 0, -0.004), parts.flyWing, FULL.lights * 2, group);
  // Each one's light, a soft round facing the open door.
  const halos = many(
    new THREE.PlaneGeometry(1, 1),
    new THREE.MeshBasicMaterial({ map: parts.glow, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, toneMapped: false }),
    FULL.lights,
    group,
  );
  halos.renderOrder = 2;

  const flies = Array.from({ length: FULL.lights }, (_, i) => {
    // Spread through the whole space, however many of them there are.
    const a = part(0.31 + i * 0.7549) * Math.PI * 2;
    const r = Math.sqrt(part(0.17 + i * 0.5698));
    // Every third likes to sit on the wall, and only flies a round now and then.
    const sits = i % 3 === 2;
    return {
      // The far ones a little to the left: the door is looked into from that side.
      x: Math.cos(a) * r * (sits ? 0.6 : 0.42) - (sits ? 0.13 : 0.07),
      y: 0.14 + Math.sin(a) * r * (sits ? 0.44 : 0.33),
      z: sits ? -0.712 : -0.16 + (part(i * 0.4301) - 0.5) * 0.66,
      sits,
      face: part(i * 0.881) * Math.PI * 2,
      phase: part(i * 0.618),
      pace: 0.5 + part(i * 0.277) * 0.35,
      gold: i % 4 !== 0,
    };
  });

  const here = new THREE.Vector3();
  const soon = new THREE.Vector3();
  const from = new THREE.Vector3();
  const flying = new THREE.Quaternion();
  const sitting = new THREE.Quaternion();
  const basis = new THREE.Matrix4();
  const [side, up, ahead] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  const turnTo = (forward: THREE.Vector3, above: THREE.Vector3, out: THREE.Quaternion) => {
    side.crossVectors(above, forward).normalize();
    up.crossVectors(forward, side);
    return out.setFromRotationMatrix(basis.makeBasis(side, up, forward));
  };
  /** How far off the wall one that sits is, 0 sitting to 1 flying: a round of a few seconds. */
  const airborne = (fly: (typeof flies)[number], t: number): number => {
    if (!fly.sits) return 1;
    const round = part(t / (13 + fly.phase * 9) + fly.phase);
    return eased(clamp01(round / 0.07)) * (1 - eased(clamp01((round - 0.3) / 0.08)));
  };
  const where = (fly: (typeof flies)[number], t: number, out: THREE.Vector3): THREE.Vector3 => {
    const w = t * fly.pace + fly.phase * 40;
    const [x, y, z] = [
      Math.sin(w) * 0.17 + Math.sin(w * 1.73 + 1) * 0.055,
      Math.cos(w * 0.81 + fly.phase * 5) * 0.11 + Math.sin(w * 1.41) * 0.04,
      Math.cos(w * 0.67 + fly.phase * 3) * 0.15,
    ];
    const free = airborne(fly, t);
    return out.set(fly.x + x * free, fly.y + y * free, fly.z + (fly.sits ? (0.42 + z) * free : z));
  };
  const matrix = new THREE.Matrix4();
  const wingTurn = new THREE.Matrix4();
  const size = new THREE.Vector3();
  const color = new THREE.Color();
  const [gold, green, dim, bright] = ['#FFDF7A', '#EDF68C', '#8E7A34', '#FFFFE2'].map((c) => new THREE.Color(c));

  // ---- How many of each ----
  let counts = { lights: 0, sampaguita: 0, favourite: 0 };
  let falling: { kind: OfferingKind; age: number; waits: boolean }[] = [];
  let shown = 0;
  let coming = 0;
  let newcomers: { fly: number; age: number; from: THREE.Vector3 }[] = [];
  /** What lies there as last placed, so that only a change is placed again. */
  let laidFlowers = -1;
  let laidThings = -1;
  const lightsNow = () => Math.max(0, Math.min(FULL.lights, counts.lights) - coming);

  const set: LanternGifts['set'] = (lights, sampaguita, favourite, thing) => {
    counts = { lights: Math.max(0, lights), sampaguita: Math.max(0, sampaguita), favourite: Math.max(0, favourite) };
    showThing(thing ?? 'other');
  };
  set(0, 0, 0, null);

  const update: LanternGifts['update'] = (light, time, dt, calm) => {
    falling = calm ? [] : falling.filter((one) => one.waits || (one.age += dt / DROP_SECONDS) < 1);

    const flowers = Math.min(FULL.sampaguita, counts.sampaguita);
    const flowersFalling = falling.filter((one) => one.kind === 'sampaguita');
    if (flowers !== laidFlowers || flowersFalling.length) {
      blooms.count = hearts.count = flowers;
      for (let i = 0; i < flowers; i++) {
        const bed = beds[i]!;
        const k = flowersFalling[i - (flowers - flowersFalling.length)]?.age ?? 1;
        // In over the sill and down, turning as it comes, slower than a stone.
        const go = 1 - eased(Math.min(1, k * 1.15));
        placeFlower(i, bed.x + (0.3 - bed.x) * go, bed.y + (0.95 - bed.y) * (1 - k) * (1 + 0.35 * k), bed.z + (0.85 - bed.z) * go, bed.tip + (1 - k) * 1.6, bed.turn + (1 - k) * 4);
      }
      blooms.instanceMatrix.needsUpdate = hearts.instanceMatrix.needsUpdate = true;
      laidFlowers = flowersFalling.length ? -1 : flowers;
    }

    const kept = Math.min(FULL.favourite, counts.favourite);
    const thingsFalling = falling.filter((one) => one.kind === 'favourite');
    if (kept !== laidThings || thingsFalling.length) {
      for (const mesh of [...pieces, thingShadows]) mesh.count = kept;
      for (let i = 0; i < kept; i++) {
        const one = thingsFalling[i - (kept - thingsFalling.length)];
        const k = one?.age ?? 1;
        // Falls, then two bounces, the second a small one, rolling a little as it goes.
        const over = 1 - Math.min(1, k / HITS);
        const drop = k < HITS ? 1 - (k / HITS) ** 2 : 0;
        const bounce = (from: number, to: number, high: number) => (k > from && k < to ? Math.sin(((k - from) / (to - from)) * Math.PI) * high : 0);
        const rolls = over * 2.4 + Math.max(0, 1 - (k - HITS) / (1 - HITS)) * (k >= HITS ? 0.35 : 0);
        placeThing(i, -0.25 * over, drop * 0.9 + bounce(HITS, 0.84, 0.075) + bounce(0.84, 1, 0.018), 0.6 * over, k < HITS ? over * 2.05 + 0.35 : rolls, one?.waits ? 0.0001 : 1);
      }
      for (const mesh of [...pieces, thingShadows]) mesh.instanceMatrix.needsUpdate = true;
      laidThings = thingsFalling.length ? -1 : kept;
    }

    const wanted = lightsNow();
    shown = calm ? wanted : shown + Math.max(-dt * 12, Math.min(dt * 12, wanted - shown));
    newcomers = newcomers.filter((one) => (one.age += dt / SETTLE_SECONDS) < 1);
    const t = calm ? 40 : time;
    const count = Math.ceil(shown);
    // Many together each look a little smaller, or their light would run into one.
    const glowSize = 0.2 - 0.075 * Math.min(1, shown / FULL.lights);
    for (let i = 0; i < count; i++) {
      const fly = flies[i]!;
      const is = clamp01(shown - i);
      where(fly, t, here);
      where(fly, t + 0.05, soon);
      const newcomer = newcomers.find((one) => one.fly === i);
      if (newcomer) {
        const k = eased(newcomer.age);
        here.lerpVectors(newcomer.from, from.copy(here), k);
        soon.lerpVectors(newcomer.from, from.copy(soon), Math.min(1, k + 0.02));
      }
      const free = newcomer ? 1 : airborne(fly, t);
      ahead.subVectors(soon, here);
      ahead.y *= 0.5;
      if (ahead.lengthSq() < 1e-10) ahead.set(0, 0, 1);
      turnTo(ahead.normalize(), up.set(0, 1, 0), flying);
      if (free < 1) {
        // Flat on the wall, back to the room.
        turnTo(ahead.set(Math.cos(fly.face), Math.sin(fly.face), 0), up.set(0, 0, 1), sitting);
        flying.slerp(sitting, 1 - free);
      }
      matrix.compose(here, flying, size.setScalar(is));
      bodies.setMatrixAt(i, matrix);
      tails.setMatrixAt(i, matrix);
      // Beating in the air, folded back at rest.
      const beat = calm ? 0.2 : 0.2 + Math.sin(time * 47 + i * 2.3) * 0.75;
      for (const [k, way] of [[0, 0], [1, Math.PI]] as const) {
        wingTurn.makeRotationY(way + (way ? -1 : 1) * 1.15 * (1 - free));
        wings.setMatrixAt(i * 2 + k, wingTurn.premultiply(basis.makeRotationZ((way ? -1 : 1) * beat * free)).premultiply(matrix));
      }
      const shine = calm ? 0.75 : parts.flash(time, 0.16 + (i % 5) * 0.025, fly.phase, 0.62);
      tails.setColorAt(i, color.copy(dim!).lerp(bright!, shine));
      ahead.set(0, 0, -0.02).applyQuaternion(flying).add(here);
      ahead.z += 0.012;
      matrix.compose(ahead, sitting.identity(), size.setScalar(glowSize * is * (0.55 + 0.6 * shine)));
      halos.setMatrixAt(i, matrix);
      halos.setColorAt(i, color.copy(fly.gold ? gold! : green!).multiplyScalar(light * (0.28 + 0.72 * shine)));
    }
    bodies.count = tails.count = halos.count = count;
    wings.count = count * 2;
    for (const mesh of [bodies, tails, wings, halos]) mesh.instanceMatrix.needsUpdate = true;
    for (const mesh of [tails, halos]) if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  };

  return {
    group,
    set,
    drop: (kind, waits = false) => falling.push({ kind, age: 0, waits }),
    letFall: () => {
      const any = falling.some((one) => one.waits);
      for (const one of falling) one.waits = false;
      return any;
    },
    awaitLight: () => {
      coming += 1;
    },
    lightIn: (x, y, z) => {
      coming = Math.max(0, coming - 1);
      const now = lightsNow();
      if (now === 0 || counts.lights > FULL.lights) return;
      // It is there already, so it does not fade in.
      shown = now;
      newcomers.push({ fly: now - 1, age: 0, from: new THREE.Vector3(x, y, z) });
    },
    settle: () => {
      falling = falling.filter((one) => one.waits);
      newcomers = [];
      shown = lightsNow();
    },
    update,
    glow: () => Math.min(1, shown / 40),
    dispose: () => {
      shadowTex.dispose();
      painted.forEach((one) => one.dispose());
      [blooms, hearts, thingShadows, bodies, tails, wings, halos, ...pieces].forEach((mesh) => mesh.dispose());
    },
  };
}
