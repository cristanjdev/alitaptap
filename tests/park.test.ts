import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { GROVE_SIZE, LANTERN_TREES } from '../shared/types.ts';
import { aloneOnTree, grow, GROW_SECONDS, isLit, lanternSize, treeGlow, treeSize, type Growth } from '../src/park/growing.ts';
import { ATLAS_SIZE, atlasCapacity, tileRects, toUv } from '../src/park/atlas.ts';
import { CHARACTER_MODELS, normalizeModelTransform } from '../src/park/character-loader.ts';
import { CHARACTERS } from '../src/park/characters.ts';
import {
  CAMERA_PIVOT_HEIGHT,
  createController,
  DEFAULT_CAMERA_DISTANCE,
  headingToMapDegrees,
  JUMP_GRAVITY,
  JUMP_VELOCITY,
  MAX_CAMERA_PITCH,
  MIN_CAMERA_PITCH,
  RUN_SPEED,
  thirdPersonCamera,
  WALK_SPEED,
} from '../src/park/controller.ts';
import {
  BENCH_HALF_DEPTH,
  BENCH_SEATS,
  benchAtPoint,
  benchSeat,
  buildLayout,
  isWalkable,
  nearestBench,
  pointInPolygon,
  standingSpot,
} from '../src/park/layout.ts';
import {
  ASIDE,
  closeupDistance,
  closeupLens,
  closeupPose,
  flightShot,
  LANTERN_SCALE,
  plainLens,
  poseInPark,
  shotOf,
  type CameraPose,
  type Lens,
} from '../src/park/lantern-flight.ts';
import { mapView, NEAR } from '../src/park/Minimap.tsx';
import { NavGrid } from '../src/park/navgrid.ts';

describe('the small map', () => {
  it('keeps the visitor in the middle close up, and at their place on the whole island', () => {
    expect(mapView(1, 20)).toEqual({ zoom: NEAR, land: -20 * NEAR, mark: 0 });
    expect(mapView(0, 20)).toMatchObject({ zoom: 1, mark: 20 });
    expect(mapView(0, 20).land).toBeCloseTo(0);
  });

  it('keeps the visitor on the same ground all the way in between', () => {
    for (const near of [0.2, 0.5, 0.8]) {
      const { zoom, land, mark } = mapView(near, 20);
      expect(land + 20 * zoom).toBeCloseTo(mark);
    }
  });

  it('draws back in one steady movement as it opens, never in and out again', () => {
    const small = 0.34;
    const onScreen = [1, 0.8, 0.6, 0.4, 0.2, 0].map((near) => mapView(near, 0, small).zoom * (1 - (1 - small) * near));
    const steps = onScreen.slice(1).map((size, i) => size - onScreen[i]!);
    expect(onScreen[0]).toBeCloseTo(small * NEAR);
    expect(onScreen.at(-1)).toBeCloseTo(1);
    for (const step of steps) expect(step).toBeCloseTo((1 - small * NEAR) / steps.length);
  });
});

describe('park layout', () => {
  const layout = buildLayout('cebu');

  it('is the same on every device', () => {
    expect(buildLayout('cebu')).toEqual(layout);
    expect(buildLayout('bohol').coast).not.toEqual(layout.coast);
  });

  it('has a spot for every lantern in a grove, spread one per tree first', () => {
    expect(layout.spots).toHaveLength(GROVE_SIZE);
    expect(layout.trees.filter((t) => t.lanterns)).toHaveLength(LANTERN_TREES);
    for (let slot = 0; slot < GROVE_SIZE; slot++) expect(layout.spots[slot]!.tree).toBe(slot % LANTERN_TREES);
    const firstFifty = new Set(layout.spots.slice(0, LANTERN_TREES).map((s) => s!.tree));
    expect(firstFifty.size).toBe(LANTERN_TREES);
  });

  it('keeps every lantern over the island and apart from its neighbours', () => {
    for (const spot of layout.spots) expect(pointInPolygon(spot!, layout.coast)).toBe(true);
    for (let i = 0; i < layout.spots.length; i++) {
      for (let j = i + 1; j < layout.spots.length; j++) {
        const a = layout.spots[i]!;
        const b = layout.spots[j]!;
        const apart = Math.hypot(a.x - b.x, a.z - b.z) + Math.abs(a.y - b.y);
        expect(apart, `slots ${i} and ${j}`).toBeGreaterThan(0.5);
      }
    }
  });

  it('starts the visitor on open ground', () => {
    expect(isWalkable(layout, layout.spawn)).toBe(true);
  });

  it('uses a tight bench footprint and exposes two seats per bench with walkable approach spots', () => {
    expect(BENCH_SEATS).toBe(2);
    for (let i = 0; i < layout.benches.length; i++) {
      const bench = layout.benches[i]!;
      expect(isWalkable(layout, bench)).toBe(false);
      // Right outside the bench front edge (~0.55m from center) is walkable — no wide circular padding.
      const closeFront = {
        x: bench.x - (BENCH_HALF_DEPTH + 0.3) * Math.cos(bench.angle),
        z: bench.z - (BENCH_HALF_DEPTH + 0.3) * Math.sin(bench.angle),
      };
      expect(isWalkable(layout, closeFront, 0.22)).toBe(true);

      const s0 = benchSeat(layout, i, 0, -1)!;
      const s1 = benchSeat(layout, i, 1, -1)!;
      expect(Math.hypot(s1.x - s0.x, s1.z - s0.z)).toBeGreaterThan(0.75);
      expect(isWalkable(layout, s0.approach, 0.22)).toBe(true);
      expect(isWalkable(layout, s1.approach, 0.22)).toBe(true);
      expect(benchAtPoint(layout, s0)).toEqual({ bench: i, seat: 0 });
      expect(benchAtPoint(layout, s1)).toEqual({ bench: i, seat: 1 });
      expect(nearestBench(layout, s0.approach)?.bench).toBe(i);
    }
  });
});

describe('growing groves', () => {
  it('grows a tree for each of the first 50 pets, and none for the next 100', () => {
    const count = (pets: number) => buildLayout('mindanao', 0, [...Array(pets).keys()]).trees.filter((t) => t.lanterns).length;
    expect([0, 1, 7, 50, 51, 150].map(count)).toEqual([0, 1, 7, 50, 50, 50]);
    expect(buildLayout('mindanao', 0, []).trees.length).toBeGreaterThanOrEqual(8);
  });

  it('moves no tree and no lantern when another tree grows', () => {
    const before = buildLayout('luzon', 2, [0, 9, 61]);
    const after = buildLayout('luzon', 2, [0, 9, 61, 4]);
    const whole = buildLayout('luzon', 2);
    for (const slot of [0, 9, 61]) {
      const [a, b, c] = [before, after, whole].map((l) => {
        const { tree, ...at } = l.spots[slot]!;
        return { ...at, tree: l.trees[tree] };
      });
      expect(b).toEqual(a);
      expect(c).toEqual(a);
    }
    expect(before.spots[4]).toBeNull();
    expect(after.spots[4]).not.toBeNull();
    // Nothing to bump into where no tree stands yet.
    expect(isWalkable(before, whole.trees[4]!)).toBe(true);
    expect(isWalkable(after, whole.trees[4]!)).toBe(false);
  });

  it('gives each grove a shore and trees of its own, all on the island and in reach', () => {
    const first = buildLayout('visayas');
    for (const place of ['visayas', 'luzon', 'elsewhere', 'cebu']) {
      for (const grove of [1, 2, 7, 30]) {
        const layout = buildLayout(place, grove);
        expect(layout.coast).not.toEqual(first.coast);
        const nav = new NavGrid(layout);
        // Nothing stands between the visitor and the camera behind them when they arrive.
        const { x, z } = layout.spawn;
        expect(nav.clearLine(layout.spawn, { x: x * 1.4, z: z * 1.4 }), `${place} ${grove}`).toBe(true);
        layout.spots.forEach((spot, slot) => {
          expect(pointInPolygon(spot!, layout.coast)).toBe(true);
          expect(nav.findPath(layout.spawn, standingSpot(layout, slot)), `${place} ${grove}, slot ${slot}`).not.toBeNull();
        });
      }
    }
  }, 60_000);

  it('grows the tree, then brings the lantern out, then lights it once', () => {
    let lit = 0;
    const growth: Growth = { slug: 'bantay', grows: true, age: -1, onLit: () => lit++ };
    // Waiting for the park to be on screen.
    expect(grow(growth, 0.05)).toBe(false);
    expect(growth.age).toBe(-1);
    growth.age = 0;
    let last = { tall: 0, wide: 0, lantern: 0 };
    for (let t = 0; t < 8; t += 1 / 60) {
      const now = { ...treeSize(growth), lantern: lanternSize(growth) };
      for (const key of ['tall', 'wide', 'lantern'] as const) {
        expect(now[key]).toBeGreaterThanOrEqual(last[key]);
        expect(now[key] - last[key]).toBeLessThan(0.05);
      }
      if (now.lantern > 0) expect(now.tall).toBeGreaterThan(0.9);
      // The tree stays dark until its lantern is lit.
      if (isLit(growth)) expect(now.lantern).toBe(1);
      else expect(treeGlow(growth)).toBe(0);
      last = now;
      grow(growth, 1 / 60);
    }
    expect(last).toEqual({ tall: 1, wide: 1, lantern: 1 });
    expect(treeGlow(growth)).toBe(1);
    expect(lit).toBe(1);
    expect(growth.age).toBeGreaterThan(GROW_SECONDS);
  });

  it('knows whether the tree is there already for another pet', () => {
    const pets = [{ slug: 'bantay', slot: 3 }, { slug: 'mingming', slot: 4 }, { slug: 'tisoy', slot: 53 }];
    expect(aloneOnTree('mingming', pets)).toBe(true);
    expect(aloneOnTree('tisoy', pets)).toBe(false);
    expect(aloneOnTree('nobody', pets)).toBe(false);
  });
});

describe('walking paths', () => {
  const layout = buildLayout('cebu');
  const nav = new NavGrid(layout);

  it('reaches every lantern from the plaza', () => {
    let unreachable = 0;
    for (const slot of layout.spots.keys()) {
      const path = nav.findPath(layout.spawn, standingSpot(layout, slot));
      if (!path) {
        unreachable++;
        continue;
      }
      let from = { x: layout.spawn.x, z: layout.spawn.z };
      for (const point of path) {
        expect(nav.canStand(point)).toBe(true);
        expect(nav.clearLine(nav.nearestOpen(from, 2)!, point)).toBe(true);
        from = point;
      }
    }
    expect(unreachable).toBe(0);
  });

  it('refuses to walk into the sea', () => {
    expect(nav.canStand({ x: -200, z: 0 })).toBe(false);
    expect(nav.findPath(layout.spawn, { x: -200, z: 0 })).toBeNull();
  });

  it('walks straight when nothing is in the way', () => {
    const path = nav.findPath(layout.spawn, { x: 0, z: 9 });
    expect(path).toHaveLength(1);
  });
});

describe('lantern photo atlas', () => {
  it('fits a whole grove', () => {
    expect(atlasCapacity()).toBeGreaterThanOrEqual(GROVE_SIZE);
  });

  it('lays tiles out in rows with gutters', () => {
    expect(tileRects(0).photo).toEqual({ x: 2, y: 2, w: 124, h: 124 });
    expect(tileRects(0).plaque).toEqual({ x: 2, y: 130, w: 124, h: 28 });
    expect(tileRects(16).photo.y).toBe(162);
    const last = tileRects(GROVE_SIZE - 1);
    expect(last.plaque.y + last.plaque.h).toBeLessThanOrEqual(ATLAS_SIZE);
  });

  it('flips rows into texture space', () => {
    const [u, v, w, h] = toUv({ x: 0, y: 0, w: 1024, h: 512 });
    expect([u, v, w, h]).toEqual([0, 0.75, 0.5, 0.25]);
  });
});

describe('third-person avatar camera', () => {
  it('places the camera behind and slightly above the avatar looking north at spawn', () => {
    const controller = createController({ x: 0, z: 10.5, yaw: 0 });
    expect(controller.player.facing).toBe(0);
    expect(controller.player.distance).toBe(DEFAULT_CAMERA_DISTANCE);
    const { position, target } = thirdPersonCamera(controller.player);
    expect(target).toEqual([0, CAMERA_PIVOT_HEIGHT, 10.5]);
    // Yaw 0 looks north (-z), so the camera sits south (+z) behind the avatar and above pivot height.
    expect(position[0]).toBeCloseTo(0, 5);
    expect(position[2]).toBeGreaterThan(10.5);
    expect(position[1]).toBeGreaterThan(CAMERA_PIVOT_HEIGHT);
  });

  it('never clips below ground across all allowed pitch angles', () => {
    for (const pitch of [MIN_CAMERA_PITCH, -0.22, 0, MAX_CAMERA_PITCH]) {
      const { position } = thirdPersonCamera({ x: 3, z: -4, yaw: 1.2, pitch, distance: DEFAULT_CAMERA_DISTANCE });
      expect(position[1]).toBeGreaterThanOrEqual(0.35);
    }
  });

  it('maps character facing angles to clockwise top-down minimap degrees', () => {
    expect(headingToMapDegrees(0)).toBeCloseTo(0, 5);
    expect(headingToMapDegrees(-Math.PI / 2)).toBeCloseTo(90, 5);
    expect(Math.abs(headingToMapDegrees(Math.PI))).toBeCloseTo(180, 5);
    expect(headingToMapDegrees(Math.PI / 2)).toBeCloseTo(-90, 5);
  });

  it('initializes grounded jump state and lifts the camera target smoothly while airborne', () => {
    const controller = createController({ x: 0, z: 10.5, yaw: 0 });
    expect(controller.player.y).toBe(0);
    expect(controller.player.vy).toBe(0);
    expect(controller.player.running).toBe(false);
    expect(RUN_SPEED).toBeGreaterThan(WALK_SPEED);
    expect(JUMP_VELOCITY).toBeGreaterThan(0);
    expect(JUMP_GRAVITY).toBeGreaterThan(0);
    const grounded = thirdPersonCamera(controller.player, CAMERA_PIVOT_HEIGHT);
    const airborne = thirdPersonCamera(controller.player, CAMERA_PIVOT_HEIGHT + 0.5);
    expect(airborne.target[1]).toBeCloseTo(grounded.target[1] + 0.5, 5);
    expect(airborne.position[1]).toBeCloseTo(grounded.position[1] + 0.5, 5);
  });
});

describe('character .glb loader & normalization', () => {
  it('defines target heights and forward yaw offsets for all 5 playable characters', () => {
    for (const id of CHARACTERS) {
      const spec = CHARACTER_MODELS[id];
      expect(spec.id).toBe(id);
      expect(spec.targetHeight).toBeGreaterThan(0.5);
      expect(spec.targetHeight).toBeLessThan(2.0);
    }
  });

  it('normalizes an arbitrary external mesh to ground min.y = 0, centered X/Z, and exact target height', () => {
    const raw = new THREE.Mesh(new THREE.BoxGeometry(2, 4, 2));
    raw.position.set(3, 5, -2);
    const wrapped = normalizeModelTransform(raw, 1.2, Math.PI);
    const box = new THREE.Box3().setFromObject(wrapped);
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    expect(box.min.y).toBeCloseTo(0, 4);
    expect(size.y).toBeCloseTo(1.2, 4);
    expect(center.x).toBeCloseTo(0, 4);
    expect(center.z).toBeCloseTo(0, 4);
  });
});

describe('flying to a lantern', () => {
  type Point = [number, number, number];
  /** Where a point lands on the page, in CSS px, for a camera looking at its target with +y up. */
  const onPage = (point: Point, pose: CameraPose, lens: Lens, canvas: { left: number; top: number; width: number; height: number }) => {
    const minus = (a: Point, b: Point): Point => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
    const dot = (a: Point, b: Point) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    const unit = (a: Point): Point => a.map((v) => v / Math.hypot(...a)) as Point;
    const back = unit(minus(pose.position, pose.target));
    const right = unit([back[2], 0, -back[0]]);
    const up: Point = [back[1] * right[2] - back[2] * right[1], back[2] * right[0] - back[0] * right[2], back[0] * right[1] - back[1] * right[0]];
    const p = minus(point, pose.position);
    const [x, y, z] = [dot(p, right), dot(p, up), dot(p, back)];
    const ndcX = (lens[0] * x + lens[2] * z) / -z;
    const ndcY = (lens[1] * y + lens[3] * z) / -z;
    return [canvas.left + ((ndcX + 1) / 2) * canvas.width, canvas.top + ((1 - ndcY) / 2) * canvas.height];
  };

  it('ends where the close-up begins, to the pixel, on any screen', () => {
    const layout = buildLayout('cebu');
    for (const [width, height, header] of [[1536, 695, 64], [390, 760, 56], [844, 390, 56], [820, 1180, 64]] as const) {
      const view = { left: 0, top: 0, width, height };
      const canvas = { left: 0, top: header, width, height: height - header };
      const insets = { top: 118, bottom: 84, aside: width === 1536 ? width * ASIDE : 0 };
      const pose = closeupPose(closeupDistance(width, height, insets));
      const closeup = closeupLens(view, view, insets);
      const park = closeupLens(view, canvas, insets);
      for (const slot of [0, 17, 77]) {
        const spot = layout.spots[slot]!;
        const facing = 0.4 + slot;
        const parkPose = poseInPark(pose, spot, facing);
        // The dome, the photo's edge and the nameplate, in the close-up's units.
        for (const [x, y, z] of [[0, 1.17, 0], [0.56, 0.02, 1.13], [-0.5, -1.26, 0.03]] as Point[]) {
          const inPark = poseInPark({ position: [x, y, z], target: [0, 0, 0] }, spot, facing).position;
          const a = onPage([x, y, z], pose, closeup, view);
          const b = onPage(inPark, parkPose, park, canvas);
          expect(b[0]).toBeCloseTo(a[0]!, 6);
          expect(b[1]).toBeCloseTo(a[1]!, 6);
          // And it is on the screen, clear of the controls.
          expect(a[0]).toBeGreaterThan(0);
          expect(a[0]).toBeLessThan(width);
        }
      }
    }
    expect(LANTERN_SCALE).toBeGreaterThan(0);
  });

  it('hangs beside the words on a wide screen, whole and at the same size', () => {
    for (const [width, height] of [[1180, 700], [1280, 720], [1536, 695], [1920, 950], [2560, 1080]] as const) {
      const view = { left: 0, top: 0, width, height };
      const middle = { top: 50, bottom: 84, aside: 0 };
      const beside = { ...middle, aside: width * ASIDE };
      const pose = closeupPose(closeupDistance(width, height, beside));
      const lens = closeupLens(view, view, beside);
      const [centre] = onPage([0, 0, 0], pose, lens, view);
      expect(centre).toBeCloseTo(width / 2 + width * ASIDE, 6);
      expect(onPage([1.25, -0.9, 0], pose, lens, view)[0]).toBeLessThan(width);
      expect(closeupDistance(width, height, beside)).toBeCloseTo(closeupDistance(width, height, middle), 6);
    }
  });

  it('starts from the walking view and goes round the tree, not through it', () => {
    const canvas = { left: 0, top: 64, width: 1000, height: 600 };
    const tree = { x: 5, z: -3 };
    const lens = plainLens(62, canvas);
    const from = shotOf({ position: [5, 2.4, 3], target: [5, 1.5, 0] }, lens);
    const to = shotOf({ position: [5.2, 2.8, -6.4], target: [5, 2.6, -4.3] }, [2, 3, 0, 0.1]);
    expect(flightShot(from, to, 0, tree)).toEqual(from);
    expect(flightShot(from, to, 1, tree)).toEqual(to);
    for (let k = 0; k <= 1; k += 0.05) {
      const [x, , z] = flightShot(from, to, k, tree);
      expect(Math.hypot(x - tree.x, z - tree.z)).toBeGreaterThan(3);
    }
  });

  it('passes beside the plaza lamp and other trunks, without a jump', () => {
    const { spots, trees, plaza, spawn } = buildLayout('cebu');
    const posts = [...trees, plaza];
    const lens = plainLens(62, { left: 0, top: 64, width: 1000, height: 600 });
    const start = { x: spawn.x, z: spawn.z + 5 };
    const from = shotOf({ position: [start.x, 2.6, start.z], target: [0, 1.5, 0] }, lens);
    for (const hung of spots.slice(0, 20)) {
      const spot = hung!;
      const tree = trees[spot.tree]!;
      const facing = Math.atan2(spot.x - tree.x, spot.z - tree.z);
      const end = { x: spot.x + Math.sin(facing) * 2.3, z: spot.z + Math.cos(facing) * 2.3 };
      const to = shotOf({ position: [end.x, 2.7, end.z], target: [spot.x, 2.6, spot.z] }, lens);
      expect(flightShot(from, to, 0, tree, posts)).toEqual(from);
      expect(flightShot(from, to, 1, tree, posts)).toEqual(to);
      let last = from;
      for (let k = 0.02; k < 1; k += 0.02) {
        const shot = flightShot(from, to, k, tree, posts);
        expect(Math.hypot(shot[0] - plaza.x, shot[2] - plaza.z)).toBeGreaterThan(1);
        expect(Math.hypot(shot[0] - last[0], shot[2] - last[2])).toBeLessThan(2);
        last = shot;
      }
    }
  });
});
