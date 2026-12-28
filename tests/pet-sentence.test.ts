import i18next from 'i18next';
import { describe, expect, it, vi } from 'vitest';
import { petSentence, type SentencePet } from '../src/lib/pet-sentence.ts';
import { en } from '../src/locales/en.ts';
import { SPECIES } from '../shared/types.ts';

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
