import { describe, expect, it } from 'vitest';
import { lanternsOnRope, lanternWidth, ropeDip, ropeSag, todayFirst } from '../src/lib/lantern-ropes.ts';

describe('the ropes of a park list', () => {
  it('hold seven lanterns on a computer and three on a phone, which never touch', () => {
    expect(lanternsOnRope(1288)).toBe(7);
    for (const width of [288, 358, 398]) expect(lanternsOnRope(width)).toBe(3);
    for (let width = 288; width <= 1400; width += 7) {
      const room = width / lanternsOnRope(width);
      expect(lanternWidth(room)).toBeGreaterThan(60);
      expect(lanternWidth(room)).toBeLessThan(room - 10);
    }
  });

  it('hold fewer large lanterns, two on a phone', () => {
    expect(lanternsOnRope(1288, true)).toBe(5);
    for (const width of [288, 358, 398]) expect(lanternsOnRope(width, true)).toBe(2);
    for (let width = 288; width <= 1400; width += 7) {
      const room = width / lanternsOnRope(width, true);
      expect(lanternWidth(room, true)).toBeLessThan(room - 10);
    }
  });

  it('hang lowest in the middle of the page', () => {
    expect(ropeDip(0, 1536)).toBe(0);
    expect(ropeDip(1536, 1536)).toBe(0);
    expect(ropeDip(768, 1536)).toBe(ropeSag(1536));
    expect(ropeDip(300, 1536)).toBeCloseTo(ropeDip(1236, 1536));
  });

  it("begin with today's pets and keep the others in order", () => {
    const pets = ['bantay', 'bogart', 'choco', 'max'].map((slug) => ({ slug }));
    expect(todayFirst(pets, new Map([['max', 1], ['bogart', 1]])).map((pet) => pet.slug)).toEqual(['bogart', 'max', 'bantay', 'choco']);
  });
});
