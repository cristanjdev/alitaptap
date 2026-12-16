import { isIsoDate } from './dates.ts';
import { isPlaceCode } from './places.ts';
import { hasLink, hasPhone, holdReason, normalizeText, type HoldReason } from './screening.ts';
import {
  DATE_KINDS,
  DEATH_WORDINGS,
  FAVOURITES,
  SEXES,
  SPECIES,
  VISIBILITIES,
  type DateKind,
  type DeathWording,
  type Favourite,
  type Sex,
  type Species,
  type Visibility,
} from './types.ts';

/**
 * What an owner fills in on "Make a memorial" (plan: Create a memorial), and the rules it
 * must pass. The browser checks as the owner types; the Worker checks again and the
 * database's own constraints check a third time.
 */

export const PET_NAME_MAX = 40;
export const BREED_MAX = 60;
export const STORY_MAX = 2000;
export const FAVOURITE_LABEL_MAX = 40;
/** No pet in the database is older than this; catches typos like 1026. */
export const EARLIEST_DATE = '1980-01-01';

export interface PetDraft {
  name: string;
  species: Species;
  breed: string | null;
  sex: Sex | null;
  /** A province, Metro Manila city or "abroad"; never an address. Null hangs it in "All islands". */
  place: string | null;
  born: string | null;
  passed: string | null;
  /** Only the year, for a family who doesn't know the day. Always null when the date is given. */
  bornYear: number | null;
  passedYear: number | null;
  adopted: string | null;
  story: string | null;
  favourite: Favourite | null;
  /** Only with favourite "other": what it was, in the family's words. */
  favouriteLabel: string | null;
  deathWording: DeathWording;
  markedDates: DateKind[];
  visibility: Visibility;
}

export type DraftField = keyof PetDraft;

export type DraftProblem =
  | 'required'
  | 'too_long'
  | 'unknown'
  | 'link'
  | 'phone'
  | 'bad_date'
  | 'future'
  | 'too_early'
  | 'after_passing';

export type DraftCheck =
  | { ok: true; pet: PetDraft; hold: HoldReason | null }
  | { ok: false; field: DraftField; problem: DraftProblem };

/** Which marked dates need which date filled in. Undas needs none. */
const NEEDS: Record<DateKind, 'passed' | 'born' | 'adopted' | null> = {
  ninth_night: 'passed',
  fortieth_day: 'passed',
  first_year: 'passed',
  passing_day: 'passed',
  birthday: 'born',
  adoption_day: 'adopted',
  undas: null,
};

/**
 * The dates a family can mark, given the dates they entered. For a missing pet the date is the
 * day they were last seen, not a death, so the mourning dates counted from it (9th night, 40th
 * day, first year, the day they left) are not offered. A year alone gives no day to mark.
 */
export function markableDates(draft: Pick<PetDraft, 'born' | 'passed' | 'adopted'> & { deathWording?: DeathWording }): DateKind[] {
  return DATE_KINDS.filter((kind) => {
    const need = NEEDS[kind];
    if (need === 'passed' && draft.deathWording === 'missing') return false;
    return need === null || Boolean(draft[need]);
  });
}

const text = (value: unknown): string => normalizeText(typeof value === 'string' ? value : '');
const oneLine = (value: unknown): string => text(value).replace(/\n+/g, ' ');
const length = (value: string): number => [...value].length;

/**
 * Checks and tidies a draft. `today` is Manila's date (YYYY-MM-DD). Marked dates whose date
 * is missing are dropped rather than refused, since the form hides them anyway.
 */
export function checkDraft(input: unknown, today: string): DraftCheck {
  const raw = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const fail = (field: DraftField, problem: DraftProblem): DraftCheck => ({ ok: false, field, problem });

  const name = oneLine(raw.name);
  if (name === '') return fail('name', 'required');
  if (length(name) > PET_NAME_MAX) return fail('name', 'too_long');

  const species = raw.species as Species;
  if (!SPECIES.includes(species)) return fail('species', 'required');

  // 'pumanaw' was once its own choice; it is the Filipino for 'passed_away'.
  if (raw.deathWording === '') return fail('deathWording', 'required');
  const deathWording = (raw.deathWording === 'pumanaw' ? 'passed_away' : (raw.deathWording ?? 'passed_away')) as DeathWording;
  if (!DEATH_WORDINGS.includes(deathWording)) return fail('deathWording', 'unknown');

  const breed = oneLine(raw.breed) || null;
  if (breed && length(breed) > BREED_MAX) return fail('breed', 'too_long');

  let place: string | null = null;
  if (raw.place !== null && raw.place !== undefined && raw.place !== '') {
    // "All islands" is where pets without a place hang; it isn't a place to choose.
    if (!isPlaceCode(raw.place) || raw.place === 'all-islands') return fail('place', 'unknown');
    place = raw.place;
  }

  const dates: Record<'born' | 'passed' | 'adopted', string | null> = { born: null, passed: null, adopted: null };
  for (const field of ['born', 'passed', 'adopted'] as const) {
    const value = raw[field];
    if (value === null || value === undefined || value === '') continue;
    if (!isIsoDate(value)) return fail(field, 'bad_date');
    if (value > today) return fail(field, 'future');
    if (value < EARLIEST_DATE) return fail(field, 'too_early');
    dates[field] = value;
  }
  if (dates.passed) {
    if (dates.born && dates.born > dates.passed) return fail('born', 'after_passing');
    if (dates.adopted && dates.adopted > dates.passed) return fail('adopted', 'after_passing');
  }

  // A year alone, when that is all the family knows. A full date wins over a year.
  const thisYear = Number(today.slice(0, 4));
  const years: Record<'bornYear' | 'passedYear', number | null> = { bornYear: null, passedYear: null };
  for (const [field, date] of [['bornYear', dates.born], ['passedYear', dates.passed]] as const) {
    const value = raw[field];
    if (date || value === null || value === undefined || value === '') continue;
    const year = typeof value === 'number' ? value : typeof value === 'string' && /^\d{4}$/.test(value) ? Number(value) : NaN;
    if (!Number.isInteger(year)) return fail(field, 'bad_date');
    if (year > thisYear) return fail(field, 'future');
    if (year < Number(EARLIEST_DATE.slice(0, 4))) return fail(field, 'too_early');
    years[field] = year;
  }
  const yearOf = (date: string | null, year: number | null) => (date ? Number(date.slice(0, 4)) : year);
  const passedIn = yearOf(dates.passed, years.passedYear);
  if (passedIn !== null) {
    const bornIn = yearOf(dates.born, years.bornYear);
    if (bornIn !== null && bornIn > passedIn) return fail(dates.born ? 'born' : 'bornYear', 'after_passing');
    if (dates.adopted && Number(dates.adopted.slice(0, 4)) > passedIn) return fail('adopted', 'after_passing');
  }

  const story = text(raw.story) || null;
  if (story && length(story) > STORY_MAX) return fail('story', 'too_long');

  let favourite: Favourite | null = null;
  if (raw.favourite !== null && raw.favourite !== undefined && raw.favourite !== '') {
    if (!FAVOURITES.includes(raw.favourite as Favourite)) return fail('favourite', 'unknown');
    favourite = raw.favourite as Favourite;
  }
  const favouriteLabel = favourite === 'other' ? oneLine(raw.favouriteLabel) || null : null;
  if (favouriteLabel && length(favouriteLabel) > FAVOURITE_LABEL_MAX) return fail('favouriteLabel', 'too_long');

  const sex = (raw.sex || null) as Sex | null;
  if (sex !== null && !SEXES.includes(sex)) return fail('sex', 'unknown');

  const visibility = (raw.visibility ?? 'public') as Visibility;
  if (!VISIBILITIES.includes(visibility)) return fail('visibility', 'unknown');

  const wanted = Array.isArray(raw.markedDates) ? raw.markedDates : [];
  if (wanted.some((kind) => !DATE_KINDS.includes(kind as DateKind))) return fail('markedDates', 'unknown');
  const markable = markableDates({ ...dates, deathWording });
  const markedDates = markable.filter((kind) => wanted.includes(kind));

  // Same spam rules as messages: no links or phone numbers anywhere a visitor will read.
  const fields: [DraftField, string | null][] = [['name', name], ['breed', breed], ['favouriteLabel', favouriteLabel], ['story', story]];
  for (const [field, value] of fields) {
    if (!value) continue;
    if (hasLink(value)) return fail(field, 'link');
    if (hasPhone(value)) return fail(field, 'phone');
  }

  const pet: PetDraft = {
    name, species, breed, sex, place, ...dates, ...years, story, favourite, favouriteLabel, deathWording, markedDates, visibility,
  };
  const hold = holdReason([name, breed, favouriteLabel, story].filter(Boolean).join('\n'));
  return { ok: true, pet, hold };
}

/** The text a moderator model should read: everything a visitor will see, in one string. */
export function draftText(pet: PetDraft): string {
  return [pet.name, pet.breed, pet.favouriteLabel, pet.story].filter(Boolean).join('\n');
}

/** A sensible default for a new draft: nothing chosen yet, public, the plan's wording. */
export function emptyDraft(): Omit<PetDraft, 'species'> & { species: Species | '' } {
  return {
    name: '',
    species: '',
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
  };
}
