import { describe, expect, it } from 'vitest';
import type { BufferGeometry } from 'three';
import {
  PHOTO_RADIUS,
  PHOTO_Z,
  SHADE_RADIUS,
  shadeWithWindows,
  WINDOW,
} from '../src/park/lantern-shape.ts';
import { breakLines, fitWords } from '../src/park/lantern-words.ts';
import { lanternBough, treeCrown, treeSprouts, treeWood } from '../src/park/tree-shape.ts';

/** The open edges of a surface, as loops of points: a closed surface has none. */
function openLoops(geometry: BufferGeometry): number[][][] {
  const position = geometry.getAttribute('position');
  const index = geometry.getIndex()!;
  const key = (n: number) => [position.getX(n), position.getY(n), position.getZ(n)].map((v) => v.toFixed(5)).join();
  const uses = new Map<string, number>();
  for (let i = 0; i < index.count; i += 3) {
    const corners = [0, 1, 2].map((c) => key(index.getX(i + c)));
    corners.forEach((from, c) => {
      const edge = [from, corners[(c + 1) % 3]!].sort().join('|');
      uses.set(edge, (uses.get(edge) ?? 0) + 1);
    });
  }
  const next = new Map<string, string[]>();
  for (const [edge, count] of uses) {
    if (count !== 1) continue;
    const [a, b] = edge.split('|') as [string, string];
    next.set(a, [...(next.get(a) ?? []), b]);
    next.set(b, [...(next.get(b) ?? []), a]);
  }
  const loops: number[][][] = [];
  const seen = new Set<string>();
  for (const start of next.keys()) {
    if (seen.has(start)) continue;
    seen.add(start);
    const loop = [start];
    for (const point of loop) {
      for (const other of next.get(point)!) {
        if (seen.has(other)) continue;
        seen.add(other);
        loop.push(other);
      }
    }
    loops.push(loop.map((point) => point.split(',').map(Number)));
  }
  return loops;
}

describe('the tree', () => {
  it('is made of whole numbers of sound triangles', () => {
    for (const geometry of [treeWood('near'), treeWood('far'), treeCrown('near'), treeCrown('far'), treeSprouts(), lanternBough()]) {
      const position = geometry.getAttribute('position');
      const index = geometry.getIndex()!;
      expect(index.count % 3).toBe(0);
      expect(Math.max(...index.array)).toBeLessThan(position.count);
      for (const name of ['position', 'normal', 'uv', 'color']) {
        expect(geometry.getAttribute(name).array.every(Number.isFinite)).toBe(true);
      }
    }
  });

  it('is one closed skin: only its base in the soil and the ends of thin limbs are open', () => {
    const loops = openLoops(treeWood('near'));
    const base = loops.filter((loop) => loop.every(([, y]) => y! < -0.05) && loop.length > 7);
    expect(base).toHaveLength(1);
    // A thin limb is a seven-sided tube: it starts inside a thick one and ends in a point.
    const ends = loops.filter((loop) => loop !== base[0]);
    expect(ends.every((loop) => loop.length === 7)).toBe(true);
    expect(ends.length % 2).toBe(0);
  });
});

describe('the lantern', () => {
  it('keeps the photo and the words inside the shade, each in its window', () => {
    expect(Math.hypot(PHOTO_RADIUS, PHOTO_Z)).toBeLessThan(SHADE_RADIUS);
    expect(PHOTO_RADIUS).toBeLessThan(WINDOW);
    const position = shadeWithWindows().getAttribute('position');
    for (let i = 0; i < position.count; i++) {
      const [x, y, z] = [position.getX(i), position.getY(i), position.getZ(i)];
      expect(Math.hypot(x, z)).toBeCloseTo(SHADE_RADIUS, 5);
      expect(Math.hypot(x, y)).toBeGreaterThan(WINDOW - 1e-6);
    }
  });

  it('looks the same after half a turn, so the pet can change while it is edge-on', () => {
    const position = shadeWithWindows().getAttribute('position');
    const key = (x: number, y: number, z: number) => [x, y, z].map((v) => (Math.round(v * 1e4) / 1e4 + 0).toFixed(4)).join();
    const points = new Set(Array.from({ length: position.count }, (_, i) => key(position.getX(i), position.getY(i), position.getZ(i))));
    for (let i = 0; i < position.count; i++) {
      expect(points.has(key(-position.getX(i), position.getY(i), -position.getZ(i)))).toBe(true);
    }
  });
});

describe('the words at the back', () => {
  const measure = (text: string) => Array.from(text).length;
  const layoutAt = (size: number) => ({ most: Math.floor(100 / size), widthOf: () => 200 / size, measure });

  it('breaks between words, and inside one only when it is wider than the line', () => {
    expect(breakLines('our good old boy', 2, () => 8, measure)).toEqual(['our good', 'old boy']);
    expect(breakLines('asdasdasdasd ok', 3, () => 5, measure)).toEqual(['asdas', 'dasda', 'sd ok']);
    expect(breakLines('one two three', 1, () => 7, measure)).toBeNull();
  });

  it('uses the biggest letters that fit, and never loses words before the smallest', () => {
    expect(fitWords('good boy', [20, 10], layoutAt)).toEqual({ size: 20, lines: ['good boy'] });
    const longer = 'the best dog there ever was, asleep by the door every single night until we came home';
    const small = fitWords(longer, [20, 10], layoutAt);
    expect(small.size).toBe(10);
    expect(small.lines.join(' ')).toBe(longer);
  });

  it('cuts a very long text with an ellipsis, inside the lines there are', () => {
    const { size, lines } = fitWords('woof '.repeat(400), [20, 10], layoutAt);
    expect(size).toBe(10);
    expect(lines.length).toBeLessThanOrEqual(10);
    expect(lines.every((line) => measure(line) <= 20)).toBe(true);
    expect(lines.at(-1)!.endsWith('…')).toBe(true);
  });

});
