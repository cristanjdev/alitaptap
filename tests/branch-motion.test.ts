import { describe, expect, it } from 'vitest';
import { BranchMotion, branchY, LANTERNS, lanternAt } from '../src/lib/branch-motion.ts';

const FRAME = 1 / 60;
const run = (motion: BranchMotion, seconds: number, each?: (i: number) => void) => {
  for (let i = 0; i < seconds / FRAME; i++) {
    each?.(i);
    motion.step(FRAME);
  }
};
const first = LANTERNS[0]!;
const middle = { x: first.left + first.width / 2, y: branchY(first.left + first.width / 2) + first.cord + first.width / 2 };

describe('the mango branch on the home page', () => {
  it('swings a lantern the way it is pushed, and no other', () => {
    const [pushed, still] = [new BranchMotion(), new BranchMotion()];
    for (let i = 0; i < 6; i++) pushed.brush(middle.x + i * 8, middle.y, 8, 0);
    run(pushed, 0.4);
    run(still, 0.4);
    expect(pushed.lanterns[0]!.at).toBeLessThan(-2);
    expect(pushed.lanterns[1]!.at).toBeCloseTo(still.lanterns[1]!.at);
  });

  it('never swings wildly, or jumps, however fast it is brushed', () => {
    const motion = new BranchMotion();
    let before = 0;
    let furthest = 0;
    let jump = 0;
    run(motion, 20, (i) => {
      const dx = Math.floor(i / 20) % 2 ? 90 : -90;
      for (let n = 0; n < 4; n++) motion.brush(middle.x, middle.y, dx, 40);
      motion.brush(200, 60, dx, 60);
      const { at: angle } = motion.lanterns[0]!;
      furthest = Math.max(furthest, Math.abs(angle));
      jump = Math.max(jump, Math.abs(angle - before));
      before = angle;
    });
    expect(furthest).toBeLessThan(20);
    expect(jump).toBeLessThan(1);
    expect(Math.max(...motion.leaves.map((leaf) => Math.abs(leaf.at)))).toBeLessThan(60);
    expect(Math.abs(motion.bend.at)).toBeLessThan(20);
  });

  it('holds still leaves that are pushed the same way without stopping', () => {
    const motion = new BranchMotion();
    let furthest = 0;
    run(motion, 5, () => {
      for (const x of [40, 160, 300, 440, 560]) motion.brush(x, 70, 60, 60);
      furthest = Math.max(furthest, ...motion.leaves.map((leaf) => Math.abs(leaf.at)));
    });
    expect(furthest).toBeLessThan(60);
  });

  it('settles back to a gentle breeze', () => {
    const motion = new BranchMotion();
    motion.brush(middle.x, middle.y, 500, 200);
    motion.brush(300, 60, 300, 300);
    run(motion, 25);
    expect(Math.abs(motion.lanterns[0]!.at)).toBeLessThan(2.5);
    expect(Math.max(...motion.leaves.map((leaf) => Math.abs(leaf.at)))).toBeLessThan(12);
  });

  it('keeps a lantern lit a little past its edge, so it does not flicker', () => {
    const edge = middle.x + first.width * 0.64;
    expect(lanternAt(middle.x, middle.y)).toBe(0);
    expect(lanternAt(edge, middle.y)).toBe(-1);
    expect(lanternAt(edge, middle.y, 0)).toBe(0);
    expect(lanternAt(620, 250)).toBe(-1);
  });
});
