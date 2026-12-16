import { describe, expect, it } from 'vitest';
import { checkDraft, draftText, markableDates } from '../shared/memorial-form.ts';
import { newSlug, SLUG_PATTERN } from '../shared/paths.ts';

const TODAY = '2026-12-10';
const base = { name: 'Bantay', species: 'aspin' };

describe('the memorial form', () => {
  it('needs only a name and a species, and fills in the rest', () => {
    expect(checkDraft(base, TODAY)).toEqual({
      ok: true,
      hold: null,
      pet: {
        name: 'Bantay',
        species: 'aspin',
        breed: null,
        sex: null,
        place: null,
        born: null,
        passed: null,
        bornYear: null,
        passedYear: null,
        adopted: null,
        story: null,
        favourite: null,
        favouriteLabel: null,
        deathWording: 'passed_away',
        markedDates: [],
        visibility: 'public',
      },
    });
  });

  it('tidies text the way messages are tidied', () => {
    const check = checkDraft({ ...base, name: '  Mr.​  Whiskers \n', story: 'Line one   \n\n\n\nLine two ', breed: '' }, TODAY);
    expect(check.ok && check.pet).toMatchObject({ name: 'Mr. Whiskers', story: 'Line one\n\nLine two', breed: null });
  });

  it.each([
    [{ name: '' }, 'name', 'required'],
    [{ name: 'x'.repeat(41) }, 'name', 'too_long'],
    [{ species: 'dragon' }, 'species', 'required'],
    [{ place: 'all-islands' }, 'place', 'unknown'],
    [{ place: 'Cebu' }, 'place', 'unknown'],
    [{ passed: '2026-13-01' }, 'passed', 'bad_date'],
    [{ passed: '2026-12-11' }, 'passed', 'future'],
    [{ born: '1975-05-01' }, 'born', 'too_early'],
    [{ born: '2026-01-02', passed: '2026-01-01' }, 'born', 'after_passing'],
    [{ adopted: '2026-02-01', passed: '2026-01-01' }, 'adopted', 'after_passing'],
    [{ story: 'x'.repeat(2001) }, 'story', 'too_long'],
    [{ story: 'Call 0917 123 4567 for puppies' }, 'story', 'phone'],
    [{ name: 'shop.example.com' }, 'name', 'link'],
    [{ favourite: 'other', favouriteLabel: 'Visit www.example.org' }, 'favouriteLabel', 'link'],
    [{ favourite: 'bone' }, 'favourite', 'unknown'],
    [{ deathWording: 'died' }, 'deathWording', 'unknown'],
    [{ visibility: 'secret' }, 'visibility', 'unknown'],
    [{ markedDates: ['payday'] }, 'markedDates', 'unknown'],
  ])('refuses %o: %s %s', (change, field, problem) => {
    expect(checkDraft({ ...base, ...change }, TODAY)).toEqual({ ok: false, field, problem });
  });

  it('reads the old "pumanaw" choice as "passed away", which Filipino pages say as Pumanaw', () => {
    expect(checkDraft({ ...base, deathWording: 'pumanaw' }, TODAY)).toMatchObject({ ok: true, pet: { deathWording: 'passed_away' } });
  });

  it('offers no mourning dates for a missing pet: their date is the day they were last seen', () => {
    const missing = checkDraft(
      { ...base, deathWording: 'missing', passed: '2026-11-01', born: '2020-01-01', markedDates: ['ninth_night', 'fortieth_day', 'first_year', 'birthday', 'undas'] },
      TODAY,
    );
    expect(missing).toMatchObject({ ok: true, pet: { deathWording: 'missing', passed: '2026-11-01', markedDates: ['birthday', 'undas'] } });
    expect(markableDates({ born: null, passed: '2026-11-01', adopted: null, deathWording: 'missing' })).toEqual(['undas']);
    expect(markableDates({ born: null, passed: '2026-11-01', adopted: null, deathWording: 'passed_away' })).toEqual([
      'ninth_night', 'fortieth_day', 'first_year', 'passing_day', 'undas',
    ]);
  });

  it('takes boy or girl, or nothing, and nothing else', () => {
    expect(checkDraft({ ...base, sex: 'male' }, TODAY)).toMatchObject({ ok: true, pet: { sex: 'male' } });
    expect(checkDraft({ ...base, sex: '' }, TODAY)).toMatchObject({ ok: true, pet: { sex: null } });
    expect(checkDraft(base, TODAY)).toMatchObject({ ok: true, pet: { sex: null } });
    expect(checkDraft({ ...base, sex: 'other' }, TODAY)).toEqual({ ok: false, field: 'sex', problem: 'unknown' });
  });

  it('takes a year alone when that is all the family knows, but a full date wins', () => {
    const years = checkDraft({ ...base, bornYear: '2012', passedYear: 2024, markedDates: ['birthday', 'first_year', 'undas'] }, TODAY);
    expect(years).toMatchObject({ ok: true, pet: { born: null, passed: null, bornYear: 2012, passedYear: 2024, markedDates: ['undas'] } });
    const both = checkDraft({ ...base, born: '2012-05-01', bornYear: 2010 }, TODAY);
    expect(both).toMatchObject({ ok: true, pet: { born: '2012-05-01', bornYear: null } });
    expect(checkDraft({ ...base, bornYear: 2020, passedYear: 2019 }, TODAY)).toEqual({ ok: false, field: 'bornYear', problem: 'after_passing' });
    expect(checkDraft({ ...base, born: '2020-03-01', passedYear: 2019 }, TODAY)).toEqual({ ok: false, field: 'born', problem: 'after_passing' });
    expect(checkDraft({ ...base, adopted: '2021-01-01', passedYear: 2020 }, TODAY)).toEqual({ ok: false, field: 'adopted', problem: 'after_passing' });
    expect(checkDraft({ ...base, bornYear: 2020, passedYear: 2020 }, TODAY)).toMatchObject({ ok: true });
    expect(checkDraft({ ...base, passedYear: 2027 }, TODAY)).toEqual({ ok: false, field: 'passedYear', problem: 'future' });
    expect(checkDraft({ ...base, bornYear: 1979 }, TODAY)).toEqual({ ok: false, field: 'bornYear', problem: 'too_early' });
    expect(checkDraft({ ...base, bornYear: '20x2' }, TODAY)).toEqual({ ok: false, field: 'bornYear', problem: 'bad_date' });
  });

  it('takes an adoption day without a birthday, as for a pet found on the street', () => {
    const rescue = checkDraft({ ...base, adopted: '2019-06-01', markedDates: ['adoption_day', 'birthday'] }, TODAY);
    expect(rescue).toMatchObject({ ok: true, pet: { born: null, adopted: '2019-06-01', passed: null, markedDates: ['adoption_day'] } });
  });

  it('keeps only the dates that can be marked with the dates given', () => {
    expect(markableDates({ born: null, passed: null, adopted: null })).toEqual(['undas']);
    expect(markableDates({ born: '2015-01-01', passed: '2026-12-01', adopted: null })).toEqual([
      'ninth_night', 'fortieth_day', 'first_year', 'passing_day', 'birthday', 'undas',
    ]);
    const check = checkDraft({ ...base, passed: '2026-12-01', markedDates: ['ninth_night', 'birthday', 'undas'] }, TODAY);
    expect(check.ok && check.pet.markedDates).toEqual(['ninth_night', 'undas']);
  });

  it('keeps the favourite label only for "other"', () => {
    const ball = checkDraft({ ...base, favourite: 'ball', favouriteLabel: 'Red ball' }, TODAY);
    expect(ball.ok && ball.pet).toMatchObject({ favourite: 'ball', favouriteLabel: null });
    const other = checkDraft({ ...base, favourite: 'other', favouriteLabel: 'Lola’s slipper' }, TODAY);
    expect(other.ok && other.pet).toMatchObject({ favourite: 'other', favouriteLabel: 'Lola’s slipper' });
  });

  it('holds hurtful or scam words for a moderator rather than refusing them', () => {
    const held = checkDraft({ ...base, story: 'Send money via GCash to help' }, TODAY);
    expect(held).toMatchObject({ ok: true, hold: 'scam_words' });
    expect(held.ok && draftText(held.pet)).toBe('Bantay\nSend money via GCash to help');
  });

  it('accepts a full, ordinary memorial', () => {
    const check = checkDraft({
      ...base,
      breed: 'Aspin mix',
      place: 'cebu',
      born: '2011-03-02',
      adopted: '2011-05-01',
      passed: '2026-11-30',
      story: 'He waited at the gate every afternoon. 2011 – 2026.',
      favourite: 'tsinelas',
      deathWording: 'rainbow_bridge',
      markedDates: ['ninth_night', 'fortieth_day', 'first_year', 'birthday', 'adoption_day', 'undas'],
      visibility: 'unlisted',
    }, TODAY);
    expect(check).toMatchObject({ ok: true, hold: null, pet: { place: 'cebu', visibility: 'unlisted', deathWording: 'rainbow_bridge' } });
    expect(check.ok && check.pet.markedDates).toHaveLength(6);
  });
});

describe('new memorial links', () => {
  it('are the name plus 8 random characters, and always valid', () => {
    expect(newSlug('Niño Boy')).toMatch(/^nino-boy-[a-hj-km-np-z2-9]{8}$/);
    expect(newSlug('🐶')).toMatch(/^pet-[a-z2-9]{8}$/);
    expect(newSlug(`${'Long name '.repeat(8)}`)).toMatch(/^long-name-[a-z-]*[a-z]-[a-z2-9]{8}$/);
    for (const name of ['Bantay', 'Mr. Whiskers', '---', 'Ñ', 'Lola’s Kitty', 'x'.repeat(80)]) {
      expect(newSlug(name)).toMatch(SLUG_PATTERN);
    }
    expect(newSlug('Bantay')).not.toBe(newSlug('Bantay'));
  });
});
