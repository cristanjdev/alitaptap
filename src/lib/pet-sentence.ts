import type { TFunction } from 'i18next';
import { getPlace } from '../../shared/places.ts';
import type { DateKind, DeathWording, Lang, Memorial, Species } from '../../shared/types.ts';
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

  return inParts(text);
}

/**
 * "He came home on November 7, 2026 and loved tsinelas.": what else the family told, for the pet's own
 * page. Nothing when they told neither.
 */
export function moreSentence(
  pet: Pick<Memorial, 'name' | 'sex' | 'adopted' | 'favourite' | 'favouriteLabel'>,
  t: TFunction,
  lang: Lang,
): SentencePart[] {
  const loved =
    pet.favouriteLabel?.trim() || (pet.favourite && pet.favourite !== 'other' ? t(`park.words.more.loves.${pet.favourite}`) : '');
  if (!pet.adopted && !loved) return [];
  const told = {
    who: pet.sex ? t(`park.words.more.${pet.sex}`) : pet.name,
    date: gold(pet.adopted ? longDate(pet.adopted, lang) : ''),
    thing: gold(loved),
  };
  return inParts(t(`park.words.more.${pet.adopted && loved ? 'both' : pet.adopted ? 'came' : 'loved'}`, told));
}

const inParts = (text: string): SentencePart[] =>
  text
    .split(new RegExp(`[${OPEN}${SHUT}]`))
    .map((part, i) => ({ text: part, gold: i % 2 === 1 }))
    .filter((part) => part.text !== '');

/** A date of the pet that falls today, as the park itself shows it. */
export interface TodaySign {
  /** On the wooden board under the name: "13th Birthday". */
  board: string;
  /** Spelled by the little lanterns: "BIRTHDAY". */
  letters: string;
  /** A day to be glad about; the others get no row of lanterns. */
  happy: boolean;
}

/** In the order they are hung. The first year is also the day they left, so that one is left out beside it. */
const HUNG: readonly DateKind[] = ['birthday', 'adoption_day', 'ninth_night', 'fortieth_day', 'first_year', 'passing_day', 'undas'];

export function todaySigns(
  kinds: readonly DateKind[],
  born: string | null,
  day: string,
  t: TFunction,
  wording: DeathWording = 'passed_away',
): TodaySign[] {
  return HUNG.filter((kind) => kinds.includes(kind) && !(kind === 'passing_day' && kinds.includes('first_year'))).map((kind) => {
    const years = kind === 'birthday' && born ? Number(day.slice(0, 4)) - Number(born.slice(0, 4)) : 0;
    const label = t(`park.words.signs.${kind === 'passing_day' && wording === 'missing' ? 'passingDayMissing' : kind}`);
    return {
      board: years > 0 ? t('park.words.signs.nth', { count: years, ordinal: true, day: label }) : label,
      letters: label.toUpperCase(),
      happy: kind === 'birthday' || kind === 'adoption_day',
    };
  });
}

/** These belong to the pet, "Max's birthday"; the others are said in full, after them. */
const THEIR_OWN: readonly DateKind[] = ['birthday', 'adoption_day', 'ninth_night', 'fortieth_day'];

/**
 * "Today is Max's birthday and adoption day.": every date of the pet that falls today, in gold.
 * Nothing when there is none.
 */
export function todaySentence(name: string, kinds: readonly DateKind[], t: TFunction, wording: DeathWording = 'passed_away'): SentencePart[] {
  const own = THEIR_OWN.filter((kind) => kinds.includes(kind)).map((kind) => gold(t(`park.words.today.${kind}`)));
  if (own.length > 0) own[0] = t('park.words.today.of', { name, day: own[0] });
  const left = wording === 'missing' ? 'Missing' : '';
  // The first year is also the day they left: said once.
  const rest = kinds.includes('first_year')
    ? [gold(t(`park.words.today.firstYear${left}`, { name }))]
    : kinds.includes('passing_day')
      ? [gold(t(`park.words.today.passingDay${left}`, { name }))]
      : [];
  if (kinds.includes('undas')) rest.push(gold(t('park.words.today.undas')));

  const all = [...own, ...rest];
  if (all.length === 0) return [];
  const last = all.pop()!;
  const days = all.length > 0 ? t('park.words.today.and', { days: all.join(', '), last }) : last;
  return inParts(t('park.words.today.is', { days }));
}
