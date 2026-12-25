import { describe, expect, it } from 'vitest';
import { BOATS, MapMotion, RINGS } from '../src/lib/map-motion.ts';
import { MAP_FIREFLIES } from '../src/pages/ph-map-data.ts';

const FRAME = 1 / 60;
const onLand = (x: number) => x > 440 && x < 520;
const map = () => new MapMotion(MAP_FIREFLIES, onLand);
const run = (motion: MapMotion, seconds: number, each?: (i: number) => void) => {
  for (let i = 0; i < seconds / FRAME; i++) {
    each?.(i);
    motion.step(FRAME);
  }
};

describe('the sea around the islands', () => {
  it('keeps the boats near home and upright, however wildly the pointer moves', () => {
    const motion = map();
    let [furthest, tilt, jump, before] = [0, 0, 0, 0];
    run(motion, 20, (i) => {
      const home = BOATS[0]!;
      for (let n = 0; n < 3; n++) motion.move(home.x + motion.boats[0]!.x.at + (n % 2 ? 40 : -40), home.y + (i % 3) * 8);
      const { x, tilt: leaning } = motion.boats[0]!;
      furthest = Math.max(furthest, Math.abs(x.at));
      tilt = Math.max(tilt, Math.abs(leaning.at));
      jump = Math.max(jump, Math.abs(x.at - before));
      before = x.at;
    });
    expect(furthest).toBeLessThan(40);
    expect(tilt).toBeLessThan(28);
    expect(jump).toBeLessThan(1);
  });

  it('leaves rings on the water only, and never too many', () => {
    const motion = map();
    motion.ring(480, 400, 1);
    motion.ring(300, 100, 1);
    motion.ring(430, 400, 1);
    expect(motion.rings).toHaveLength(0);
    for (let i = 0; i < 60; i++) motion.move(300 + (i % 2) * 40, 400);
    expect(motion.rings).toHaveLength(RINGS);
    run(motion, 3);
    expect(motion.rings).toHaveLength(0);
  });

  it('draws fireflies to the pointer, near their towns, and lets them go home', () => {
    const motion = map();
    const town = MAP_FIREFLIES[0]!;
    motion.move(town.x + 25, town.y);
    run(motion, 3);
    const first = motion.fireflies[0]!;
    expect(first.x.at).toBeGreaterThan(3);
    expect(first.glow.at).toBeGreaterThan(0.4);
    for (const { x, y } of motion.fireflies) expect(Math.hypot(x.at, y.at)).toBeLessThan(16);
    motion.leave();
    run(motion, 4);
    expect(Math.abs(first.x.at)).toBeLessThan(2);
    expect(first.glow.at).toBeLessThan(0.01);
  });
});
