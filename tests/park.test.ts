import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { GROVE_SIZE } from '../shared/types.ts';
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
  LANTERN_TREES,
  nearestBench,
  pointInPolygon,
  standingSpot,
} from '../src/park/layout.ts';
import {
  closeupDistance,
  closeupLens,
  closeupOffsetY,
  closeupPose,
  flightShot,
  LANTERN_SCALE,
  plainLens,
  poseInPark,
  shotOf,
  type CameraPose,
  type Lens,
} from '../src/park/lantern-flight.ts';
import { NavGrid } from '../src/park/navgrid.ts';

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
    const firstFifty = new Set(layout.spots.slice(0, LANTERN_TREES).map((s) => s.tree));
    expect(firstFifty.size).toBe(LANTERN_TREES);
  });

  it('keeps every lantern over the island and apart from its neighbours', () => {
    for (const spot of layout.spots) expect(pointInPolygon(spot, layout.coast)).toBe(true);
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
      const insets = { top: 118, bottom: 84 };
      const pose = closeupPose(closeupDistance(width, height, insets));
      const offsetY = closeupOffsetY(insets);
      const closeup = closeupLens(view, view, offsetY);
      const park = closeupLens(view, canvas, offsetY);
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
    for (const spot of spots.slice(0, 20)) {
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
