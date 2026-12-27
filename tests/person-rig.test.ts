import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { describe, expect, it } from 'vitest';
import type { CharacterFrameState } from '../src/park/character-loader.ts';
import { BENCH_SEAT_HEIGHT } from '../src/park/layout.ts';
import { isPerson, makePersonRig } from '../src/park/person-rig.ts';
import { isPet, makePetRig } from '../src/park/pet-rig.ts';

const FRAME = 1 / 60;

async function figure(name: string) {
  const bytes = readFileSync(new URL(`../src/assets/characters/${name}.glb`, import.meta.url));
  const { scene } = await new Promise<GLTF>((done, fail) => new GLTFLoader().parse(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer, '', done, fail));
  const stand = new THREE.Group();
  stand.add(scene);
  stand.updateMatrixWorld(true);
  const { animate } = (isPet(scene) ? makePetRig : makePersonRig)(scene, stand, 1);
  const at = (bone: string) => {
    stand.updateMatrixWorld(true);
    return new THREE.Vector3().setFromMatrixPosition(scene.getObjectByName(bone)!.matrixWorld);
  };
  const pose = (state: Partial<CharacterFrameState>) =>
    animate({ t: 1, dt: FRAME, y: 0, vy: 0, stride: 0, run: 0, walkPhase: 0, air: 0, sit: 0, landDip: 0, reducedMotion: false, ...state });
  return { bytes: bytes.byteLength, scene, stand, at, pose };
}

/** The sharpest turn of any joint in one frame, from standing to running, stopping, jumping and sitting. */
async function sharpest(name: string): Promise<{ limb: number; rest: number }> {
  const { scene, stand, pose } = await figure(name);
  const parts: THREE.Object3D[] = [stand];
  scene.traverse((o) => parts.push(o));
  let [t, stride, run, walkPhase, sit] = [600, 0, 0, 0, 0];
  let before: THREE.Quaternion[] | null = null;
  const most = { limb: 0, rest: 0 };
  for (const part of [{ s: 1 }, { s: 1.5, walk: 1 }, { s: 1.5, walk: 1, run: 1 }, { s: 1, walk: 1 }, { s: 1 }, { s: 0.6, jump: true }, { s: 1 }, { s: 1.2, sit: 1 }, { s: 1 }] as { s: number; walk?: number; run?: number; jump?: boolean; sit?: number }[]) {
    const frames = Math.round(part.s / FRAME);
    for (let i = 0; i < frames; i++) {
      t += FRAME;
      stride += ((part.walk ?? 0) - stride) * FRAME * 10;
      run += ((part.run ?? 0) - run) * FRAME * 10;
      sit += ((part.sit ?? 0) - sit) * FRAME * 12;
      if (part.walk) walkPhase += FRAME * (7.2 + run * 6.8);
      const y = part.jump ? 2 * (i / frames) * (1 - i / frames) : 0;
      pose({ t, stride, run, walkPhase, sit, y, vy: part.jump ? 3.3 * (1 - (2 * i) / frames) : 0, air: Math.min(1, y / 0.32) });
      const now = parts.map((o) => o.quaternion.clone());
      before?.forEach((was, k) => {
        const turn = was.angleTo(now[k]!);
        expect(Number.isFinite(turn), parts[k]!.name).toBe(true);
        // Sitting down folds the gown like legs, and swings a hung lantern clear.
        const kind = /_[123]$|^gown|^lantern$/.test(parts[k]!.name) ? 'limb' : 'rest';
        most[kind] = Math.max(most[kind], turn);
      });
      before = now;
    }
  }
  return most;
}

describe.each(['aspin', 'keeper', 'diwata', 'tala', 'kitten'])('the %s', (name) => {
  it('is light enough for phones and has the bones the park moves', async () => {
    const { bytes, scene } = await figure(name);
    expect(bytes).toBeLessThan(1_600_000);
    expect(isPet(scene) !== isPerson(scene)).toBe(true);
    expect(scene.getObjectByName('glow')).toBeDefined();
  });

  it('moves smoothly from standing to running, stopping, jumping and sitting', async () => {
    const most = await sharpest(name);
    expect(most.limb).toBeLessThan(0.6);
    expect(most.rest).toBeLessThan(0.2);
  });
});

describe.each(['keeper', 'tala'])('the feet of %s', (name) => {
  it('stay planted while standing', async () => {
    const { at, pose } = await figure(name);
    pose({ t: 0 });
    const stood = ['legL_3', 'legR_3'].map(at);
    for (let t = 0; t < 12; t += 0.21) {
      pose({ t });
      ['legL_3', 'legR_3'].forEach((bone, i) => expect(at(bone).distanceTo(stood[i]!)).toBeLessThan(0.006));
    }
  });

  it('never go into the ground, and take turns', async () => {
    const { at, pose } = await figure(name);
    for (const run of [0, 1]) {
      for (let i = 0; i < 60; i++) pose({ stride: 1, run });
      const ahead = new Set<boolean>();
      for (let walkPhase = 0; walkPhase < 14; walkPhase += 0.13) {
        pose({ stride: 1, run, walkPhase });
        for (const bone of ['legL_3', 'legR_3']) expect(at(bone).y, bone).toBeGreaterThan(0.04);
        ahead.add(at('legL_3').z > at('legR_3').z);
      }
      expect(ahead.size).toBe(2);
    }
  });

  it('hang in front of the bench when sitting on it', async () => {
    const { at, pose } = await figure(name);
    pose({ sit: 1 });
    expect(at('legL_1').y).toBeGreaterThan(BENCH_SEAT_HEIGHT);
    expect(at('legL_1').y).toBeLessThan(BENCH_SEAT_HEIGHT + 0.12);
    expect(at('legL_3').y).toBeLessThan(BENCH_SEAT_HEIGHT);
    expect(at('legL_3').z).toBeGreaterThan(at('legL_1').z + 0.1);
  });
});

it('keeps the staff of the keeper upright and just touching the ground on a walk', async () => {
  const { at, pose, scene } = await figure('keeper');
  const held = at('staff').y;
  let lowest = Infinity;
  for (let i = 0; i < 60; i++) pose({ stride: 1 });
  for (let walkPhase = 0; walkPhase < 14; walkPhase += 0.13) {
    pose({ stride: 1, walkPhase });
    lowest = Math.min(lowest, at('staff').y);
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(scene.getObjectByName('staff')!.getWorldQuaternion(new THREE.Quaternion()));
    expect(up.y).toBeGreaterThan(0.99);
  }
  expect(Math.abs(lowest - held)).toBeLessThan(0.02);
});
