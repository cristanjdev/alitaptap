import { describe, expect, it } from 'vitest';
import { JAR_HOLDS, jarGlow, tagRopes, tagsOnRope } from '../src/lib/remembrance.ts';

const short = (n: number) => Array.from({ length: n }, (_, i) => ({ text: `Run free ${i}` }));
const long = { text: 'a'.repeat(200) };

describe('the table of remembrance', () => {
  it('keeps the jar dark until somebody lights it, then brighter up to what it holds', () => {
    expect(jarGlow(0)).toBe(0);
    expect(jarGlow(1)).toBeGreaterThan(0.4);
    expect(jarGlow(6)).toBeGreaterThan(jarGlow(1));
    expect(jarGlow(JAR_HOLDS)).toBe(1);
    expect(jarGlow(5000)).toBe(1);
  });

  it('hangs more tags side by side on a wider page', () => {
    expect([360, 768, 1300].map(tagsOnRope)).toEqual([2, 3, 4]);
  });

  it('always has a first rope, for the tag to write on', () => {
    expect(tagRopes([], 4, 1)).toEqual([[]]);
  });

  it('keeps every message in its order and never overfills a rope', () => {
    const items = [...short(3), long, ...short(5), long, long];
    for (const [each, first] of [[4, 1], [3, 1], [2, 2]] as const) {
      const ropes = tagRopes(items, each, first);
      expect(ropes.flat().map((tag) => tag.item)).toEqual(items);
      ropes.forEach((rope, i) => {
        expect(rope.reduce((sum, tag) => sum + tag.span, i === 0 ? first : 0)).toBeLessThanOrEqual(each);
      });
    }
  });

  it('gives a long message two places', () => {
    expect(tagRopes([long, ...short(1)], 4, 1)).toEqual([[{ item: long, span: 2 }, { item: { text: 'Run free 0' }, span: 1 }]]);
  });
});
