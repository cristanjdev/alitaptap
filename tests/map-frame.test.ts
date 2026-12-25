import { describe, expect, it } from 'vitest';
import { frameMap, HORIZON, LAND, SEA, SKY } from '../src/lib/map-frame.ts';

const place = (w: number, h: number, header: number) => {
  const { scale, x, y, sky } = frameMap({ w, h, header });
  const [left, top] = [x - w / 2 / scale, y - h / 2 / scale];
  return {
    left: (LAND.minX - left) * scale,
    sea: [(SEA.minX - left) * scale, (SEA.maxX - left) * scale] as const,
    right: (LAND.maxX - left) * scale,
    top: (LAND.minY - top) * scale,
    bottom: (LAND.maxY - top) * scale,
    horizon: (HORIZON + sky - top) * scale,
  };
};

describe('the islands on every screen', () => {
  it.each([
    [900, 600, 64], [1024, 768, 72], [1280, 640, 64], [1366, 620, 64], [1536, 695, 64], [1920, 950, 72], [2560, 1040, 72], [1000, 420, 56],
  ])('beside the words at %i x %i', (w, h, header) => {
    const land = place(w, h, header);
    expect(land.left).toBeGreaterThan(w * 0.4);
    expect(land.right).toBeLessThan(w - 88);
    // As much water to the left as to the right, and under the sky as at the bottom.
    expect(Math.abs(land.left - w * 0.41 - (w - 90 - land.right))).toBeLessThan(1);
    expect(Math.abs(land.top - header * SKY - (h - land.bottom))).toBeLessThan(8);
    expect(land.top - land.horizon).toBeGreaterThan(12);
    expect(land.horizon).toBeCloseTo(header * SKY);
  });

  it.each([[320, 380], [360, 420], [390, 463], [430, 560], [768, 700]])('in the middle of a phone or tablet map of %i x %i', (w, h) => {
    const land = place(w, h, 64);
    expect(Math.abs((land.left + land.right) / 2 - w / 2)).toBeLessThan(w * 0.02);
    // Nothing is cut off at the sides: not the boats, and not the names.
    expect(land.sea[0]).toBeGreaterThan(-0.01);
    expect(land.sea[1]).toBeLessThan(w + 0.01);
    expect(land.top).toBeGreaterThan(land.horizon + 14);
    expect(land.bottom).toBeLessThanOrEqual(h - 27);
  });
});
