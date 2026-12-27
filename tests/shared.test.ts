import { describe, expect, it } from 'vitest';
import { addDays, anniversaryInYear, datesOn, firstYear, fortiethDay, isAnniversary, isIsoDate, isUndas, lifeSpanText, lifeSpanYears, manilaDay, ninthNight } from '../shared/dates.ts';
import { langFromPath, matchMemorialPath, memorialPath, parkPath, stripLang, withLang } from '../shared/paths.ts';
import { getPlace, isPlaceCode, parkFor, PLACES, slugify } from '../shared/places.ts';
import { ISLAND_SHAPES } from '../src/pages/ph-map-data.ts';
import { hasLink, hasPhone, MESSAGE_MAX, NAME_MAX, screenMessage } from '../shared/screening.ts';
import { materialise, SAMPLE_PETS } from '../shared/sample-data.ts';

describe('dates (Manila time, passing day counts as day 1)', () => {
  it('reads the calendar day in Manila, not UTC', () => {
    expect(manilaDay(new Date('2026-12-09T15:59:00Z'))).toBe('2026-12-09');
    expect(manilaDay(new Date('2026-12-09T16:00:00Z'))).toBe('2026-12-10');
  });

  it('counts the 9th night and 40th day from the day of passing', () => {
    expect(ninthNight('2026-12-01')).toBe('2026-12-09');
    expect(fortiethDay('2026-12-01')).toBe('2027-01-09');
    expect(fortiethDay('2024-02-01')).toBe('2024-03-11');
  });

  it('moves a 29 February first year to 28 February', () => {
    expect(firstYear('2024-02-29')).toBe('2025-02-28');
    expect(firstYear('2027-02-28')).toBe('2028-02-28');
    expect(firstYear('2026-12-10')).toBe('2027-12-10');
  });

  it('remembers 29 February birthdays on 28 February in common years only', () => {
    expect(isAnniversary('2020-02-29', '2025-02-28')).toBe(true);
    expect(isAnniversary('2020-02-29', '2028-02-28')).toBe(false);
    expect(isAnniversary('2020-02-29', '2028-02-29')).toBe(true);
    expect(isAnniversary('2020-06-15', '2020-06-15')).toBe(false);
    expect(anniversaryInYear('2020-02-29', 2026)).toBe('2026-02-28');
    expect(anniversaryInYear('2020-02-29', 2028)).toBe('2028-02-29');
  });

  it('knows Undas and real dates', () => {
    expect(isUndas('2026-11-01')).toBe(true);
    expect(isUndas('2026-11-02')).toBe(true);
    expect(isUndas('2026-11-03')).toBe(false);
    expect(isIsoDate('2026-02-30')).toBe(false);
    expect(isIsoDate('2028-02-29')).toBe(true);
  });

  it('shows only the dates the family chose, in a fixed order', () => {
    const today = '2026-12-10';
    const pet = { born: '2015-12-10', passed: addDays(today, -39), adopted: null };
    expect(datesOn({ ...pet, markedDates: ['birthday', 'fortieth_day'] }, today)).toEqual(['fortieth_day', 'birthday']);
    expect(datesOn({ ...pet, markedDates: ['ninth_night'] }, today)).toEqual([]);
    expect(datesOn({ ...pet, markedDates: [] }, today)).toEqual([]);
  });

  it('remembers the day they left every year from the second; the first is babang luksa', () => {
    const pet = { born: null, passed: '2024-03-15', adopted: null, markedDates: ['first_year', 'passing_day'] as const };
    expect(datesOn({ ...pet, markedDates: [...pet.markedDates] }, '2025-03-15')).toEqual(['first_year']);
    expect(datesOn({ ...pet, markedDates: [...pet.markedDates] }, '2026-03-15')).toEqual(['passing_day']);
    expect(datesOn({ ...pet, markedDates: [...pet.markedDates] }, '2031-03-15')).toEqual(['passing_day']);
    expect(datesOn({ ...pet, markedDates: [...pet.markedDates] }, '2026-03-16')).toEqual([]);
  });

  it('gives the years lived from full dates or years alone', () => {
    expect(lifeSpanYears({ born: '2012-05-01', passed: null, bornYear: null, passedYear: 2024 })).toEqual({ from: '2012', to: '2024' });
    expect(lifeSpanYears({ born: null, passed: null, bornYear: null, passedYear: null })).toEqual({ from: null, to: null });
  });

  it('tells a life within one year in months, when both days are known', () => {
    const span = (born: string | null, passed: string | null, bornYear: number | null = null, passedYear: number | null = null) =>
      lifeSpanText({ born, passed, bornYear, passedYear }, 'en-PH');
    expect(span('2026-11-01', '2026-12-01')).toBe('November – December 2026');
    expect(span('2026-11-01', '2026-11-20')).toBe('November 2026');
    expect(span('2025-12-30', '2026-01-02')).toBe('2025 – 2026');
    expect(span('2026-11-01', null, null, 2026)).toBe('2026');
    expect(span(null, '2026-11-20')).toBe('2026');
    expect(span(null, null)).toBe('');
  });
});

describe('message screening', () => {
  it('accepts kind words, Filipino included', () => {
    const result = screenMessage('Salamat, Bantay. Pahinga ka na.', 'Tita Mely');
    expect(result).toMatchObject({ ok: true, hold: null });
  });

  it('rejects links and phone numbers, which scams need', () => {
    expect(screenMessage('see www.example.com', '')).toEqual({ ok: false, reason: 'link' });
    expect(screenMessage('visit example dot com', '')).toEqual({ ok: false, reason: 'link' });
    expect(screenMessage('text me 0917 123 4567', '')).toEqual({ ok: false, reason: 'phone' });
    expect(hasLink('I miss you so much')).toBe(false);
    expect(hasPhone('He lived 15 years, from 2011 to 2026')).toBe(false);
    // Missing space after a period shouldn't reject ordinary sentences, while real short links still fail.
    for (const ok of ['Miss you.me and ate love you', 'Come back.to us', 'Stay with.us always', 'He was so.fun']) {
      expect(hasLink(ok), ok).toBe(false);
    }
    for (const bad of ['t.me/spam', 'wa.me/63917', 'youtu.be/abc', 'linktr.ee/foo', 'donate.me/help', 'sub.example.app', 'bit.ly/abc']) {
      expect(hasLink(bad), bad).toBe(true);
    }
  });

  it('enforces the lengths', () => {
    expect(screenMessage('   ', '')).toEqual({ ok: false, reason: 'empty' });
    expect(screenMessage('a'.repeat(MESSAGE_MAX + 1), '')).toEqual({ ok: false, reason: 'too_long' });
    expect(screenMessage('ok', 'n'.repeat(NAME_MAX + 1))).toEqual({ ok: false, reason: 'name_too_long' });
  });

  it('holds scam words for a person to check instead of rejecting them', () => {
    const result = screenMessage('Send load via GCash please', '');
    expect(result.ok).toBe(true);
    expect(result.ok && result.hold).toBeTruthy();
  });
});

describe('paths (English at /, Filipino under /fil)', () => {
  it('adds and removes the language prefix', () => {
    expect(withLang('/m/bantay-b3sw5h', 'fil')).toBe('/fil/m/bantay-b3sw5h');
    expect(withLang('/fil/m/bantay-b3sw5h', 'en')).toBe('/m/bantay-b3sw5h');
    expect(withLang('/', 'fil')).toBe('/fil');
    expect(stripLang('/fil')).toBe('/');
    expect(langFromPath('/filipino')).toBe('en');
    expect(langFromPath('/fil/park/cebu')).toBe('fil');
  });

  it('builds memorial and park links', () => {
    expect(memorialPath('bantay-b3sw5h', 'en')).toBe('/m/bantay-b3sw5h');
    expect(parkPath('cebu', 'fil', 'bantay-b3sw5h')).toBe('/fil/park/cebu?lantern=bantay-b3sw5h');
  });

  it('matches only well-formed memorial slugs', () => {
    expect(matchMemorialPath('/fil/m/bantay-b3sw5h')).toEqual({ slug: 'bantay-b3sw5h', lang: 'fil' });
    expect(matchMemorialPath('/m/Bad_Slug')).toBeNull();
    expect(matchMemorialPath('/m/a')).toBeNull();
    expect(matchMemorialPath('/m/bantay-b3sw5h/extra')).toBeNull();
  });
});

describe('places', () => {
  it('has every province, Metro Manila city and Pateros, plus two special parks', () => {
    expect(PLACES).toHaveLength(101);
    expect(new Set(PLACES.map((p) => p.code)).size).toBe(101);
    expect(PLACES.filter((p) => p.kind === 'province')).toHaveLength(82);
    expect(PLACES.filter((p) => p.ncr)).toHaveLength(17);
  });

  it('slugs names and finds parks', () => {
    expect(slugify('Las Piñas')).toBe('las-pinas');
    expect(getPlace('quezon-city')?.ncr).toBe(true);
    expect(parkFor(null)).toBe('all-islands');
    expect(parkFor('atlantis')).toBe('all-islands');
    expect(parkFor('cebu')).toBe('cebu');
    for (const shape of ISLAND_SHAPES) expect(isPlaceCode(shape.park), shape.id).toBe(true);
  });
});

describe('sample data', () => {
  it('never has a pet passing before it was born', () => {
    for (const spec of SAMPLE_PETS) {
      const pet = materialise(spec, new Date('2026-12-10T04:00:00Z'));
      if (pet.born && pet.passed) expect(pet.passed >= pet.born, pet.name).toBe(true);
    }
  });
});
