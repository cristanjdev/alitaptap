import type { TFunction } from 'i18next';
import { describe, expect, it, vi } from 'vitest';
import { lanternBack, lifeMarks } from '../src/lib/lantern-back.ts';
import { lanternFacts } from '../src/lib/lantern-facts.ts';
import { BACK_TILES, NEAR_BACKS, shareTiles } from '../src/park/back-sheet.ts';
import { middleWidth } from '../src/park/lantern-words.ts';

// The language comes from the page's address, and there is no page here.
vi.mock('../src/i18n.ts', () => ({ locale: () => 'en-PH' }));

const t = ((key: string) => key) as unknown as TFunction;
const none = { bornYear: null, passedYear: null };

describe('the life ring', () => {
  it('marks each birthday and the adoption day in their place', () => {
    const { birthdays, adopted } = lifeMarks({ ...none, born: '2020-01-01', passed: '2024-01-01', adopted: '2021-01-01' });
    expect(birthdays).toHaveLength(3);
    expect(birthdays[1]).toBeCloseTo(0.5, 2);
    expect(adopted).toBeCloseTo(birthdays[0]!, 5);
  });

  it('spaces birthdays evenly when only the years are known, and gives no adoption day', () => {
    const { birthdays, adopted } = lifeMarks({ born: null, passed: '2024-06-01', bornYear: 2020, passedYear: null, adopted: '2021-01-01' });
    expect(birthdays.map((day) => day.toFixed(2))).toEqual(['0.25', '0.50', '0.75']);
    expect(adopted).toBeNull();
  });

  it('marks nothing it cannot know, or that cannot be', () => {
    for (const pet of [
      { ...none, born: null, passed: '2024-06-01' },
      { ...none, born: '2024-06-01', passed: null },
      { ...none, born: '2024-06-01', passed: '2020-06-01' },
      { ...none, born: '2024-06-01', passed: '2024-06-01' },
    ]) expect(lifeMarks({ ...pet, adopted: '2022-01-01' })).toEqual({ birthdays: [], adopted: null });
    expect(lifeMarks({ ...none, born: '2020-01-01', passed: '2024-01-01', adopted: '2019-01-01' }).adopted).toBeNull();
  });

  it('leaves out what the family left blank', () => {
    const bare = { ...none, name: 'Mochi', species: 'aspin' as const, born: null, passed: null };
    expect(lanternBack(bare, null, t, 'en')).toEqual({
      name: 'Mochi', words: null, kind: 'species.aspin', place: null, born: '', passed: '', favourite: null, birthdays: [], adopted: null,
    });
    const full = lanternBack({ ...bare, sex: 'female', passedYear: 2026, story: ' Good \n girl ', favourite: 'other', favouriteLabel: 'Rice' }, 'Cebu', t, 'en');
    expect(full).toMatchObject({ kind: 'species.aspin · sex.female', words: 'Good girl', born: '', passed: '2026', favourite: { kind: 'other', label: 'Rice' } });
  });

  it('keeps the middle clear of the ring', () => {
    expect(middleWidth(512, 50)).toBe(676);
    expect(middleWidth(230, 100)).toBeLessThan(middleWidth(330, 100));
  });
});

describe('the backs of the lanterns in the park', () => {
  it('gives the nearest lanterns a tile each, and keeps the shared one free', () => {
    const owners = new Int16Array(BACK_TILES).fill(-1);
    const near = Array.from({ length: NEAR_BACKS }, (_, i) => i);
    expect(shareTiles(near, owners)).toHaveLength(NEAR_BACKS);
    expect(owners[0]).toBe(-1);
    expect([...owners.slice(1)].sort((a, b) => a - b)).toEqual(near);
    expect(shareTiles(near, owners)).toEqual([]);
  });

  it('takes a tile only from a lantern left behind, and an empty one first', () => {
    const owners = new Int16Array(BACK_TILES).fill(-1);
    shareTiles([1, 2, 3], owners);
    const before = owners.slice();
    const [added] = shareTiles([2, 3, 4], owners);
    expect(before[added!]).toBe(-1);
    expect(owners).toContain(1);

    shareTiles(Array.from({ length: NEAR_BACKS }, (_, i) => 100 + i), owners);
    const kept = owners.indexOf(110);
    const [taken] = shareTiles([...Array.from({ length: NEAR_BACKS - 1 }, (_, i) => 101 + i), 7], owners);
    expect(owners[taken!]).toBe(7);
    expect(owners).not.toContain(100);
    expect(owners.indexOf(110)).toBe(kept);
  });
});

describe('the labelled row beside an open lantern', () => {
  const pet = { ...none, species: 'dog' as const, born: '2014-03-12', passed: '2026-11-03' };

  it('says everything the family gave, in one order', () => {
    const facts = lanternFacts({ ...pet, breed: 'Aspin', place: 'cebu', deathWording: 'rainbow_bridge' }, t, 'en');
    expect(facts.map((fact) => fact.label)).toEqual(['make.about.breed', 'make.about.born', 'park.rainbowBridge', 'park.from']);
    expect(facts.map((fact) => fact.value)).toEqual(['Aspin', expect.stringContaining('2014'), expect.stringContaining('2026'), 'Cebu']);
  });

  it('leaves out what is not known, and "All islands", which is a park', () => {
    const facts = lanternFacts({ ...none, species: 'dog', born: null, passed: null, passedYear: 2026, place: 'all-islands', deathWording: 'missing' }, t, 'en');
    expect(facts).toEqual([
      { icon: 'paw', label: 'make.save.kind', value: 'species.dog' },
      { icon: 'calendar', label: 'make.about.goneShort.missing', value: '2026' },
    ]);
  });
});
