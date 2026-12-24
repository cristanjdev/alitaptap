import { describe, expect, it } from 'vitest';
import { buildLayout } from '../src/park/layout.ts';
import { answerMouse, createAnswer, fading, treeAlong } from '../src/park/touch.ts';

const layout = buildLayout('cebu');
const eye = { x: 0, y: 1.5, z: 0 };
const toward = (x: number, y: number, z: number) => {
  const length = Math.hypot(x - eye.x, y - eye.y, z - eye.z);
  return { x: (x - eye.x) / length, y: (y - eye.y) / length, z: (z - eye.z) / length };
};

describe('tapping a tree', () => {
  it('finds the tree whose crown is under the tap', () => {
    const near = layout.trees
      .map((tree, i) => ({ tree, i, away: Math.hypot(tree.x, tree.z) }))
      .sort((a, b) => a.away - b.away)[0]!;
    expect(treeAlong(layout, eye, toward(near.tree.x, near.tree.height + 0.5, near.tree.z))).toBe(near.i);
  });

  it('finds none in the open sky, on the ground, or out of reach', () => {
    expect(treeAlong(layout, eye, { x: 0, y: 1, z: 0 })).toBeNull();
    expect(treeAlong(layout, eye, toward(4, 0, 4))).toBeNull();
    const far = layout.trees[0]!;
    expect(treeAlong(layout, eye, toward(far.x, far.height + 0.5, far.z), 1)).toBeNull();
  });

  it('fades from full to nothing', () => {
    expect(fading(1000, 2, 1000)).toBe(1);
    expect(fading(1000, 2, 2000)).toBeCloseTo(0.25);
    expect(fading(1000, 2, 3000)).toBe(0);
    expect(fading(-Infinity, 2, 1000)).toBe(0);
  });
});

describe('a lantern under the mouse', () => {
  const FRAME = 1 / 60;
  const glowFor = (pointed: boolean) => (pointed ? 1.6 : 0.8);
  /** Runs `seconds` with the mouse on the lantern when `over` says so; gives each frame's swing and glow. */
  const run = (seconds: number, over: (frame: number) => boolean) => {
    const answer = { ...createAnswer(), glow: 0.8 };
    return Array.from({ length: Math.round(seconds / FRAME) }, (_, frame) => {
      answerMouse(answer, over(frame), FRAME, glowFor);
      return { angle: answer.angle, glow: answer.glow };
    });
  };
  const steps = (values: number[]) => values.slice(1).map((value, i) => value - values[i]!);

  it('does not flicker, however fast the mouse goes in and out', () => {
    for (const every of [1, 2, 4, 8]) {
      const frames = run(4, (frame) => Math.floor(frame / every) % 2 === 0);
      expect(Math.max(...steps(frames.map(({ angle }) => angle)).map(Math.abs))).toBeLessThan(0.013);
      // Once bright it stays bright.
      expect(Math.min(...frames.slice(60).map(({ glow }) => glow))).toBeGreaterThan(1.55);
      expect(Math.min(...steps(frames.map(({ glow }) => glow)))).toBeGreaterThan(-0.001);
    }
  });

  it('swings once and comes to rest, and fades after the mouse has left', () => {
    const frames = run(4, (frame) => frame < 6);
    expect(Math.max(...frames.map(({ angle }) => angle))).toBeGreaterThan(0.025);
    expect(Math.abs(frames.at(-1)!.angle)).toBeLessThan(0.0005);
    expect(frames.at(-1)!.glow).toBeCloseTo(0.8, 2);
  });
});
