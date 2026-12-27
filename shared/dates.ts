import { DATE_KINDS, type DateKind } from './types.ts';

/**
 * Memorial dates, always reckoned in Manila time (UTC+8; the Philippines has no daylight
 * saving). Dates are ISO strings, YYYY-MM-DD. The database mirrors these rules in
 * `memorial_date_kinds()`; tests/db.test.ts checks that the two agree.
 */

const MANILA_OFFSET_MS = 8 * 60 * 60 * 1000;

/**
 * DECISION FOR THE ADVISORY GROUP: we count the day of passing as day 1, as many Filipino
 * families do for the pasiyam and the 40th day, so the 9th night falls 8 days after passing.
 * Set to 0 to count from the day after. Keep `passing_day_number()` in the database in step.
 */
export const PASSING_DAY_NUMBER = 1;

export function manilaDay(now: Date = new Date()): string {
  return new Date(now.getTime() + MANILA_OFFSET_MS).toISOString().slice(0, 10);
}

function parse(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y!, m! - 1, d!));
}

function format(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function isIsoDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  return format(parse(value)) === value;
}

export function addDays(iso: string, days: number): string {
  const date = parse(iso);
  date.setUTCDate(date.getUTCDate() + days);
  return format(date);
}

export function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

export const ninthNight = (passed: string): string => addDays(passed, 9 - PASSING_DAY_NUMBER);
export const fortiethDay = (passed: string): string => addDays(passed, 40 - PASSING_DAY_NUMBER);

/** The day a yearly anniversary falls in `year`. 29 Feb falls on 28 Feb in common years. */
export function anniversaryInYear(date: string, year: number): string {
  const [, m, d] = date.split('-').map(Number);
  const day = m === 2 && d === 29 && !isLeapYear(year) ? 28 : d!;
  return `${year}-${String(m).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/** Babang luksa: the first anniversary of passing. 29 Feb falls on 28 Feb the next year. */
export function firstYear(passed: string): string {
  return anniversaryInYear(passed, Number(passed.slice(0, 4)) + 1);
}

/** True when `day` is a yearly return of `date` (a later year, same month and day). */
export function isAnniversary(date: string, day: string): boolean {
  const [y0, m0, d0] = date.split('-').map(Number);
  const [y1, m1, d1] = day.split('-').map(Number);
  if (y1! <= y0!) return false;
  if (m0 === m1 && d0 === d1) return true;
  // Born or adopted on 29 Feb: remember it on 28 Feb in common years.
  return m0 === 2 && d0 === 29 && m1 === 2 && d1 === 28 && !isLeapYear(y1!);
}

/**
 * The day they left, every year from the second on: the first is babang luksa (first_year),
 * which has its own name, so the two never fall on the same day.
 */
export function isPassingDay(passed: string, day: string): boolean {
  return isAnniversary(passed, day) && Number(day.slice(0, 4)) >= Number(passed.slice(0, 4)) + 2;
}

export const isUndas = (day: string): boolean => day.endsWith('-11-01') || day.endsWith('-11-02');

export interface DatedPet {
  born: string | null;
  passed: string | null;
  adopted: string | null;
  markedDates: readonly DateKind[];
}

/** The dates a family chose to mark that fall on `day`. Unmarked dates never show. */
export function datesOn(pet: DatedPet, day: string): DateKind[] {
  const hits = new Set<DateKind>();
  for (const kind of pet.markedDates) {
    switch (kind) {
      case 'ninth_night':
        if (pet.passed && ninthNight(pet.passed) === day) hits.add(kind);
        break;
      case 'fortieth_day':
        if (pet.passed && fortiethDay(pet.passed) === day) hits.add(kind);
        break;
      case 'first_year':
        if (pet.passed && firstYear(pet.passed) === day) hits.add(kind);
        break;
      case 'passing_day':
        if (pet.passed && isPassingDay(pet.passed, day)) hits.add(kind);
        break;
      case 'birthday':
        if (pet.born && isAnniversary(pet.born, day)) hits.add(kind);
        break;
      case 'adoption_day':
        if (pet.adopted && isAnniversary(pet.adopted, day)) hits.add(kind);
        break;
      case 'undas':
        if (isUndas(day)) hits.add(kind);
        break;
    }
  }
  return DATE_KINDS.filter((k) => hits.has(k));
}

export const yearOf = (iso: string | null): string | null => (iso ? iso.slice(0, 4) : null);

/** The years a pet lived, from full dates or, when that is all the family knew, years alone. */
export interface LifeSpan {
  born: string | null;
  passed: string | null;
  bornYear?: number | null;
  passedYear?: number | null;
}

export function lifeSpanYears(pet: LifeSpan): { from: string | null; to: string | null } {
  return {
    from: yearOf(pet.born) ?? (pet.bornYear ? String(pet.bornYear) : null),
    to: yearOf(pet.passed) ?? (pet.passedYear ? String(pet.passedYear) : null),
  };
}

/**
 * The time a pet lived, in few words: "2012 – 2024", or "2012". Within a single year the year says
 * little, so with both days known it gives the months: "November – December 2026",
 * or "November 2026".
 */
export function lifeSpanText(pet: LifeSpan, locale: string): string {
  const { from, to } = lifeSpanYears(pet);
  if (!from || !to || from !== to) return [from, to].filter(Boolean).join(' – ');
  if (!pet.born || !pet.passed) return from;
  const month = (iso: string) =>
    new Intl.DateTimeFormat(locale, { month: 'long', timeZone: 'UTC' }).format(new Date(`${iso}T00:00:00Z`));
  const [first, last] = [month(pet.born), month(pet.passed)];
  return first === last ? `${first} ${from}` : `${first} – ${last} ${from}`;
}
