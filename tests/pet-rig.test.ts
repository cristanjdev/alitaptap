import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { beforeAll, describe, expect, it } from 'vitest';
import type { CharacterFrameState } from '../src/park/character-loader.ts';
import { BENCH_SEAT_HEIGHT } from '../src/park/layout.ts';
import { pawStep } from '../src/park/limbs.ts';
import { isPet, makePetRig } from '../src/park/pet-rig.ts';

const FRAME = 1 / 60;
const FEET = ['frontL_3', 'frontR_3', 'hindL_3', 'hindR_3'];
let file: ArrayBuffer;
const load = () => new Promise<GLTF>((done, fail) => new GLTFLoader().parse(file.slice(0), '', done, fail));
beforeAll(() => {
  const bytes = readFileSync(new URL('../src/assets/characters/cat.glb', import.meta.url));
  file = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
});

async function cat() {
  const { scene } = await load();
  const stand = new THREE.Group();
  stand.add(scene);
  stand.updateMatrixWorld(true);
  const { animate } = makePetRig(scene, stand, 1);
  const at = (name: string) => {
    stand.updateMatrixWorld(true);
    return new THREE.Vector3().setFromMatrixPosition(scene.getObjectByName(name)!.matrixWorld);
  };
  const pose = (state: Partial<CharacterFrameState>) =>
    animate({ t: 1, dt: FRAME, y: 0, vy: 0, stride: 0, run: 0, walkPhase: 0, air: 0, sit: 0, landDip: 0, reducedMotion: false, ...state });
  return { scene, stand, at, pose };
}

describe("the cat's skeleton", () => {
  it('is a light model with the bones the park moves', async () => {
    expect(file.byteLength).toBeLessThan(1_200_000);
    expect(isPet((await load()).scene)).toBe(true);
    expect(isPet(new THREE.Group())).toBe(false);
  });

  it('keeps every joint smooth from standing to running, stopping, jumping and sitting', async () => {
    for (const openFor of [0, 1800]) {
      const { scene, stand, pose } = await cat();
      const parts: THREE.Object3D[] = [stand];
      scene.traverse((o) => parts.push(o));
      let [t, stride, run, walkPhase, sit] = [openFor, 0, 0, 0, 0];
      let before: THREE.Quaternion[] | null = null;
      // The lower legs whip round when it gallops; everything else moves gently.
      const most = { leg: 0, rest: 0 };
      for (const part of [{ s: 1 }, { s: 1.5, walk: 1 }, { s: 1.5, walk: 1, run: 1 }, { s: 1, walk: 1 }, { s: 1 }, { s: 0.6, jump: true }, { s: 1 }, { s: 1.2, sit: 1 }, { s: 1 }] as { s: number; walk?: number; run?: number; jump?: boolean; sit?: number }[]) {
        const frames = Math.round(part.s / FRAME);
        for (let i = 0; i < frames; i++) {
          t += FRAME;
          stride += ((part.walk ?? 0) - stride) * FRAME * 10;
          run += ((part.run ?? 0) - run) * FRAME * 10;
          sit += ((part.sit ?? 0) - sit) * FRAME * 12;
          if (part.walk) walkPhase += FRAME * (7.2 + run * 6.8);
          const share = i / frames;
          const y = part.jump ? 2 * share * (1 - share) : 0;
          pose({ t, stride, run, walkPhase, sit, y, vy: part.jump ? 3.3 * (1 - 2 * share) : 0, air: Math.min(1, y / 0.32) });
          const now = parts.map((o) => o.quaternion.clone());
          before?.forEach((was, k) => {
            const turn = was.angleTo(now[k]!);
            expect(Number.isFinite(turn)).toBe(true);
            const kind = /_[123]$/.test(parts[k]!.name) ? 'leg' : 'rest';
            most[kind] = Math.max(most[kind], turn);
          });
          before = now;
        }
      }
      expect(most.leg).toBeLessThan(0.6);
      expect(most.rest).toBeLessThan(0.16);
    }
  });

  it('keeps its paws planted while it breathes and looks about', async () => {
    const { at, pose } = await cat();
    pose({ t: 0 });
    const stood = FEET.map(at);
    for (let t = 0; t < 12; t += 0.21) {
      pose({ t });
      FEET.forEach((name, i) => expect(at(name).distanceTo(stood[i]!), name).toBeLessThan(0.004));
    }
  });

  it('never puts a paw into the ground, walking or running', async () => {
    const { at, pose } = await cat();
    for (const run of [0, 0.5, 1]) {
      for (let i = 0; i < 60; i++) pose({ stride: 1, run });
      for (let walkPhase = 0; walkPhase < 14; walkPhase += 0.13) {
        pose({ stride: 1, run, walkPhase });
        for (const name of FEET) expect(at(name).y, name).toBeGreaterThan(0.05);
      }
    }
  });

  it('sits upright on a bench with all four paws on the seat', async () => {
    const { at, pose } = await cat();
    pose({ sit: 1, y: 0 });
    for (const name of FEET) {
      expect(at(name).y).toBeGreaterThan(BENCH_SEAT_HEIGHT + 0.02);
      expect(at(name).y).toBeLessThan(BENCH_SEAT_HEIGHT + 0.14);
    }
    expect(at('chest').y - at('hips').y).toBeGreaterThan(0.05);
  });
});

describe('one step of a paw', () => {
  it('goes back along the ground, then forward through the air, and joins up', () => {
    expect(pawStep(0.2, 0.5, 0.3, 0.1).y).toBe(0);
    expect(pawStep(0.1, 0.5, 0.3, 0.1).z).toBeGreaterThan(pawStep(0.4, 0.5, 0.3, 0.1).z);
    expect(pawStep(0.75, 0.5, 0.3, 0.1).y).toBeCloseTo(0.1, 5);
    const [end, start] = [pawStep(0.99999, 0.5, 0.3, 0.1), pawStep(1, 0.5, 0.3, 0.1)];
    expect(end.z).toBeCloseTo(start.z, 3);
    expect(end.tip).toBeCloseTo(start.tip, 3);
  });
});
