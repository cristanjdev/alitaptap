import type { TFunction } from 'i18next';
import { getPlace } from '../../shared/places.ts';
import type { DeathWording, Lang, Species } from '../../shared/types.ts';
import { longDate } from './format.ts';

export interface SentencePet {
  species: Species;
  breed?: string | null;
  place?: string | null;
  born: string | null;
  passed: string | null;
  bornYear: number | null;
  passedYear: number | null;
  deathWording?: DeathWording;
}

/** A piece of the sentence; what the family gave is in gold. */
export interface SentencePart {
  text: string;
  gold: boolean;
}

/** Stand around the family's answers while the sentence is put together; nobody can type them. */
const OPEN = '\u0001';
const SHUT = '\u0002';
const gold = (value: string) => `${OPEN}${value.replaceAll(OPEN, '').replaceAll(SHUT, '')}${SHUT}`;

/**
 * "A puspin from Agusan del Norte, with us from August 13, 2012 to February 3, 2025.": the kind, the
 * place and the dates as one sentence. What the family left out is not missed in it.
 */
export function petSentence(pet: SentencePet, t: TFunction, lang: Lang): SentencePart[] {
  const breed = pet.breed?.trim();
  const kind = breed || t(`park.words.kinds.${pet.species}`);
  let text = t(/^[aeio]/i.test(kind) ? 'park.words.an' : 'park.words.a', { kind: gold(kind) });

  // "All islands" is a park, not a place to be from.
  const place = getPlace(pet.place);
  if (place && place.code !== 'all-islands') {
    text = t('park.words.from', { pet: text, place: gold(place.code === 'abroad' ? t('park.words.abroad') : place.name) });
  }

  const born = pet.born ? longDate(pet.born, lang) : pet.bornYear ? String(pet.bornYear) : '';
  const passed = pet.passed ? longDate(pet.passed, lang) : pet.passedYear ? String(pet.passedYear) : '';
  const wording = pet.deathWording ?? 'passed_away';
  const dates = { pet: text, born: gold(born), passed: gold(passed) };
  // "From 2026 to 2026" says nothing more than the one year.
  if (born && passed && born !== passed) text = t(wording === 'missing' ? 'park.words.bothMissing' : 'park.words.both', dates);
  else if (passed) text = t(`park.words.${pet.passed ? 'passedOn' : 'passedIn'}.${wording}`, dates);
  else if (born) text = t(pet.born ? 'park.words.bornOn' : 'park.words.bornIn', dates);
  else text = t('park.words.noDates', dates);

  return text
    .split(new RegExp(`[${OPEN}${SHUT}]`))
    .map((part, i) => ({ text: part, gold: i % 2 === 1 }))
    .filter((part) => part.text !== '');
}
