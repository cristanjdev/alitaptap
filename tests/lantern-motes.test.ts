import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { buildMotes, MOTES, roundIn } from '../src/park/lantern-motes.ts';
import { PHOTO_RADIUS, PHOTO_Y } from '../src/park/lantern-shape.ts';

const mote = (seconds: number) => ({ at: [0, 0, 0] as const, way: [0, 1, 0] as const, size: 0.1, seconds, color: new THREE.Color('#fff') });

describe('the specks of light', () => {
  it('go out by themselves, and are not drawn when there are none', () => {
    const motes = buildMotes();
    motes.update(0.016, 500);
    expect(motes.points.visible).toBe(false);
    motes.add(mote(0.5));
    motes.add(mote(1));
    motes.update(0.1, 500);
    expect(motes.points.visible).toBe(true);
    expect(motes.alive()).toBe(2);
    motes.update(0.5, 500);
    expect(motes.alive()).toBe(1);
    motes.update(0.5, 500);
    motes.update(0.016, 500);
    expect(motes.alive()).toBe(0);
    expect(motes.points.visible).toBe(false);
  });

  it('never outgrow their number: the oldest gives way', () => {
    const motes = buildMotes();
    for (let i = 0; i < MOTES + 50; i++) motes.add(mote(5));
    motes.update(0.016, 500);
    expect(motes.alive()).toBe(MOTES);
  });
});

describe('a firefly on its way in', () => {
  it('never passes in front of the photo', () => {
    for (const side of [-1, 1])
      for (let lane = 0; lane < 7; lane++)
        for (let k = 0; k <= 1; k += 0.01) {
          const [x, y, z] = roundIn(side, lane, k);
          if (z > 0) expect(Math.hypot(x, y - PHOTO_Y)).toBeGreaterThan(PHOTO_RADIUS);
        }
  });

  it('ends at the same edge of the shade, whichever way it came', () => {
    for (const side of [-1, 1])
      for (let lane = 0; lane < 7; lane++) {
        const [x, y, z] = roundIn(side, lane, 1);
        expect(x * side).toBeCloseTo(1.002, 2);
        expect(y).toBeCloseTo(0.72, 5);
        expect(z).toBeCloseTo(0.522, 2);
      }
  });
});
