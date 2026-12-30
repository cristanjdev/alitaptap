import i18next from 'i18next';
import { describe, expect, it, vi } from 'vitest';
import { moreSentence, petSentence, todaySentence, todaySigns, type SentencePet } from '../src/lib/pet-sentence.ts';
import { en } from '../src/locales/en.ts';
import { DATE_KINDS, SPECIES, type DateKind } from '../shared/types.ts';

// The language comes from the page's address, and there is no page here.
vi.mock('../src/i18n.ts', () => ({ locale: () => 'en-PH' }));

const i18n = i18next.createInstance();
void i18n.init({ resources: { en: { translation: en } }, lng: 'en', interpolation: { escapeValue: false }, initAsync: false });

const pet: SentencePet = { species: 'puspin', place: 'agusan-del-norte', born: '2012-08-13', passed: '2025-02-03', bornYear: null, passedYear: null };
const parts = (change: Partial<SentencePet> = {}) => petSentence({ ...pet, ...change }, i18n.t, 'en');
const read = (change: Partial<SentencePet> = {}) => parts(change).map((part) => part.text).join('');

describe('the sentence beside an open lantern', () => {
  it('says the kind, the place and both dates, with the answers in gold', () => {
    expect(read()).toBe('A puspin from Agusan del Norte, with us from August 13, 2012 to February 3, 2025.');
    expect(parts().filter((part) => part.gold).map((part) => part.text)).toEqual(['puspin', 'Agusan del Norte', 'August 13, 2012', 'February 3, 2025']);
  });

  it("uses the family's own breed, and the right small word before it", () => {
    expect(read({ species: 'aspin' })).toMatch(/^An aspin from/);
    expect(read({ species: 'dog', breed: ' Golden Retriever ' })).toMatch(/^A Golden Retriever from/);
    expect(read({ breed: '{{passed}} <b>x</b>' })).toMatch(/^A \{\{passed\}\} <b>x<\/b> from/);
  });

  it('does not miss what the family left out', () => {
    const none = { born: null, passed: null };
    expect(read({ place: null, born: null })).toBe('A puspin, who passed away on February 3, 2025.');
    expect(read({ place: 'all-islands', passed: null })).toBe('A puspin, born on August 13, 2012.');
    expect(read({ place: 'abroad', ...none, passedYear: 2025 })).toBe('A puspin from abroad, who passed away in 2025.');
    expect(read({ ...none, bornYear: 2012, passedYear: 2025 })).toBe('A puspin from Agusan del Norte, with us from 2012 to 2025.');
    expect(read({ ...none, bornYear: 2025, passedYear: 2025 })).toBe('A puspin from Agusan del Norte, who passed away in 2025.');
    expect(read(none)).toBe('A puspin from Agusan del Norte, always loved.');
  });

  it("keeps the family's words for how the pet left", () => {
    expect(read({ deathWording: 'missing' })).toBe('A puspin from Agusan del Norte, loved since August 13, 2012 and last seen February 3, 2025.');
    expect(read({ born: null, deathWording: 'missing' })).toContain(', last seen on February 3, 2025.');
    expect(read({ born: null, deathWording: 'rainbow_bridge' })).toContain(', who crossed the rainbow bridge on February 3, 2025.');
  });

  it('has a word for every kind of pet', () => {
    for (const species of SPECIES) expect(read({ species })).not.toContain('park.words');
  });
});

describe('what today is for the pet', () => {
  const today = (kinds: DateKind[], name = 'Max', wording?: 'missing') => todaySentence(name, kinds, i18n.t, wording);
  const say = (...args: Parameters<typeof today>) => today(...args).map((part) => part.text).join('');

  it('says one date, with the date in gold', () => {
    expect(say(['birthday'])).toBe("Today is Max's birthday.");
    expect(today(['birthday']).filter((part) => part.gold).map((part) => part.text)).toEqual(['birthday']);
    expect(say(['passing_day'])).toBe('Today is the day Max left.');
    expect(say(['first_year'], 'Max', 'missing')).toBe('Today is one year since Max was last seen.');
    expect(today([])).toEqual([]);
  });

  it('says every date when more fall on the same day', () => {
    expect(say(['adoption_day', 'birthday'])).toBe("Today is Max's birthday and adoption day.");
    expect(say(['undas', 'fortieth_day', 'birthday'])).toBe("Today is Max's birthday, 40th day and Undas.");
    expect(say(['passing_day', 'birthday'])).toBe("Today is Max's birthday and the day Max left.");
  });

  it('says the first year and the day they left once, as they are the same day', () => {
    expect(say(['passing_day', 'first_year'])).toBe('Today is one year since Max left.');
  });

  it('has a board for each date, and a row of lanterns only for the glad ones', () => {
    const signs = (kinds: DateKind[], born: string | null = '2013-12-29', wording?: 'missing') => todaySigns(kinds, born, '2026-12-29', i18n.t, wording);
    expect(signs(['adoption_day', 'birthday'])).toEqual([
      { board: '13th Birthday', letters: 'BIRTHDAY', happy: true },
      { board: 'Adoption Day', letters: 'ADOPTION DAY', happy: true },
    ]);
    const nth = (year: number) => signs(['birthday'], `${year}-12-29`)[0]!.board;
    expect([2025, 2024, 2023, 2022, 2015, 2005].map(nth)).toEqual(['1st Birthday', '2nd Birthday', '3rd Birthday', '4th Birthday', '11th Birthday', '21st Birthday']);
    expect(signs(['fortieth_day'])).toEqual([{ board: '40th Day', letters: '40TH DAY', happy: false }]);
    expect(signs(['passing_day', 'first_year']).map((sign) => sign.board)).toEqual(['First Year']);
    expect(signs(['passing_day'], null, 'missing').map((sign) => sign.board)).toEqual(['Last Seen This Day']);
    for (const kind of DATE_KINDS) expect(signs([kind])[0]!.board).not.toContain('park.words');
  });

  it('keeps any name as it is, and has words for every kind of date', () => {
    expect(say(['birthday', 'undas'], '{{days}} & $t(brand)')).toBe("Today is {{days}} & $t(brand)'s birthday and Undas.");
    for (const kind of DATE_KINDS) expect(say([kind])).not.toContain('park.words');
  });
});

describe('what else the family told, on the pet\'s own page', () => {
  const told = { name: 'Bogart', sex: null, adopted: null, favourite: null, favouriteLabel: null };
  const more = (change: Partial<Parameters<typeof moreSentence>[0]>) =>
    moreSentence({ ...told, ...change }, i18n.t, 'en').map((part) => (part.gold ? `[${part.text}]` : part.text)).join('');

  it('is one short sentence with their answers in gold', () => {
    expect(more({ adopted: '2026-11-07', sex: 'male' })).toBe('He came home on [November 7, 2026].');
    expect(more({ favourite: 'ball', sex: 'female' })).toBe('She loved [playing ball].');
    expect(more({ adopted: '2026-11-07', favourite: 'other', favouriteLabel: 'mangoes' })).toBe('Bogart came home on [November 7, 2026] and loved [mangoes].');
  });

  it('says nothing when there is nothing more', () => {
    expect(more({ sex: 'male' })).toBe('');
    expect(more({ favourite: 'other' })).toBe('');
  });
});
