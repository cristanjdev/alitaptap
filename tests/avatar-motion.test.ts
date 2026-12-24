import * as THREE from 'three';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { buildCharacter } from '../src/park/Avatar.tsx';
import type { CharacterId } from '../src/park/characters.ts';

// The characters paint their small textures on canvases; here nothing needs to be drawn.
const context: unknown = new Proxy({}, {
  get: (_, key) => (key === 'createImageData' || key === 'getImageData'
    ? (w: number, h: number) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) })
    : () => ({ addColorStop: () => {} })),
  set: () => true,
});
beforeAll(() => {
  vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0, style: {}, getContext: () => context }) });
});
afterAll(() => vi.unstubAllGlobals());

const FRAME = 1 / 60;
/** What the visitor does: stands, walks, runs, walks, stops, and jumps from standing. */
const PLAN = [
  { seconds: 1, walk: 0, run: 0, jump: false },
  { seconds: 1.5, walk: 1, run: 0, jump: false },
  { seconds: 1.5, walk: 1, run: 1, jump: false },
  { seconds: 1, walk: 1, run: 0, jump: false },
  { seconds: 1, walk: 0, run: 0, jump: false },
  { seconds: 0.6, walk: 0, run: 0, jump: true },
  { seconds: 1, walk: 0, run: 0, jump: false },
];

/** The furthest any part turns (radians) or moves (metres) in one frame, when the park has been open for `openFor` seconds. */
function biggestStep(character: CharacterId, openFor: number): { turn: number; move: number } {
  const rig = buildCharacter(character);
  const parts: THREE.Object3D[] = [];
  rig.root.traverse((part) => parts.push(part));
  let before: { turn: THREE.Quaternion; at: THREE.Vector3 }[] | null = null;
  const most = { turn: 0, move: 0 };
  let [t, stride, run, walkPhase] = [openFor, 0, 0, 0];
  for (const part of PLAN) {
    const frames = Math.round(part.seconds / FRAME);
    for (let i = 0; i < frames; i++) {
      t += FRAME;
      stride += (part.walk - stride) * FRAME * 10;
      run += (part.run - run) * FRAME * 10;
      if (part.walk) walkPhase += FRAME * (7.2 + run * 6.8);
      const share = i / frames;
      const y = part.jump ? 4 * 0.5 * share * (1 - share) : 0;
      const vy = part.jump ? 3.3 * (1 - 2 * share) : 0;
      rig.animate({ t, dt: FRAME, y, vy, stride, run, walkPhase, air: Math.min(1, y / 0.32), sit: 0, landDip: 0, reducedMotion: false });
      const now = parts.map((p) => ({ turn: p.quaternion.clone(), at: p.position.clone() }));
      before?.forEach((was, k) => {
        most.turn = Math.max(most.turn, was.turn.angleTo(now[k]!.turn));
        most.move = Math.max(most.move, was.at.distanceTo(now[k]!.at));
      });
      before = now;
    }
  }
  return most;
}

describe('how the characters move', () => {
  for (const character of ['cat', 'aspin', 'keeper', 'spirit', 'tala'] as const) {
    it(`keeps the ${character} smooth however long the park has been open`, () => {
      for (const openFor of [0, 60, 1800]) {
        const { turn, move } = biggestStep(character, openFor);
        expect(turn, `turn after ${openFor} s`).toBeLessThan(0.3);
        expect(move, `move after ${openFor} s`).toBeLessThan(0.07);
      }
    });
  }
});
