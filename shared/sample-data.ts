import { addDays, isLeapYear, manilaDay } from './dates.ts';
import { slugify } from './places.ts';
import { hashString, seededRandom, shortCode } from './random.ts';
import type { DateKind, DeathWording, Favourite, Sex, Species, Visibility } from './types.ts';

/**
 * Sample memorials for the prototype: 50 lanterns in the Cebu park (the plan's test scene),
 * a few elsewhere, one unlisted and one family-only. Dates are relative to "today" so the
 * "dates today" strip always has something: Bantay's 40th day, Mochi's 9th night and
 * Choco's birthday all fall on the day you run it. Used by the Worker's mock store and by
 * `npm run db:seed`, which writes the same pets into supabase/seed.sql.
 */

export interface SampleMessage {
  name: string | null;
  text: string;
  daysAgo: number;
  hoursAgo: number;
}

export interface SampleSpec {
  slug: string;
  name: string;
  species: Species;
  breed: string | null;
  sex: Sex | null;
  place: string;
  /** Born `bornYearsAgo` years before today, then `bornDayShift` days earlier (0 = birthday today). */
  bornYearsAgo: number;
  bornDayShift: number;
  passedDaysAgo: number;
  adoptedYearsAgo: number | null;
  story: string | null;
  favourite: Favourite | null;
  favouriteLabel: string | null;
  deathWording: DeathWording;
  markedDates: DateKind[];
  visibility: Visibility;
  /** Null for unlisted and family-only pets: they never hang in a park. */
  grove: number | null;
  slot: number | null;
  lights: number;
  sampaguita: number;
  favouriteCount: number;
  messages: SampleMessage[];
}

type Detail = Partial<Omit<SampleSpec, 'slug' | 'name' | 'grove' | 'slot'>>;

const DETAILS: Record<string, Detail> = {
  Bantay: {
    species: 'aspin', sex: 'male', bornYearsAgo: 15, bornDayShift: 120, passedDaysAgo: 39,
    story:
      'Bantay guarded our gate in Mandaue for fifteen years and greeted every tricycle with a ' +
      "wagging tail. He loved pan de sal, afternoon naps under the mango tree, and Lola's old tsinelas.",
    favourite: 'other', favouriteLabel: 'pan de sal', deathWording: 'rainbow_bridge',
    markedDates: ['ninth_night', 'fortieth_day', 'first_year', 'undas'],
    lights: 214, sampaguita: 37, favouriteCount: 12,
    messages: [
      { name: 'Tita Mely', text: 'Salamat, Bantay. You kept us safe every night.', daysAgo: 2, hoursAgo: 3 },
      { name: 'Carlo', text: 'Miss you, buddy. Pasyal ka ulit sa panaginip ko.', daysAgo: 1, hoursAgo: 5 },
      { name: 'Ate Joy', text: 'Pahinga ka na, Bantay. Salamat sa labinlimang taon.', daysAgo: 0, hoursAgo: 2 },
    ],
  },
  Mingming: {
    species: 'puspin', bornYearsAgo: 12, bornDayShift: 64, passedDaysAgo: 230,
    story: 'Mingming slept on the warm rice cooker every morning and waited by the door at six.',
    favourite: 'fish', markedDates: ['first_year', 'birthday'], lights: 96, sampaguita: 14,
    messages: [{ name: 'Joanna', text: 'Our sweet Mingming. Salamat sa lambing.', daysAgo: 30, hoursAgo: 1 }],
  },
  Choco: {
    species: 'dog', breed: 'Shih Tzu', bornYearsAgo: 9, bornDayShift: 0, passedDaysAgo: 400,
    favourite: 'ball', markedDates: ['birthday', 'first_year'], lights: 61,
  },
  Kiwi: { species: 'bird', breed: 'Lovebird', bornYearsAgo: 6, passedDaysAgo: 75, favourite: 'other', favouriteLabel: 'millet' },
  Nemo: { species: 'fish', breed: 'Goldfish', bornYearsAgo: 3, passedDaysAgo: 140 },
  Tweety: { species: 'bird', breed: 'Canary', bornYearsAgo: 5, passedDaysAgo: 300 },
  Bunny: { species: 'rabbit', bornYearsAgo: 4, passedDaysAgo: 520 },
  Dodong: { species: 'chicken', breed: 'Rooster', bornYearsAgo: 7, passedDaysAgo: 610, story: 'Dodong woke the whole barangay at four, every day, without fail.' },
  Bogart: { species: 'dog', breed: 'Labrador Retriever', bornYearsAgo: 13, passedDaysAgo: 95 },
  Siopao: { species: 'cat', breed: 'Persian', bornYearsAgo: 10, passedDaysAgo: 180 },
  Hamtaro: { species: 'hamster', bornYearsAgo: 2, passedDaysAgo: 45 },
};

const CEBU_NAMES = [
  'Bantay', 'Mingming', 'Choco', 'Kiwi', 'Brownie', 'Whitey', 'Tagpi', 'Bruno', 'Coco', 'Princess',
  'Peanut', 'Snowy', 'Lucky', 'Chichi', 'Muning', 'Kitkat', 'Pepper', 'Bella', 'Tiger', 'Bimbo',
  'Bunny', 'Nemo', 'Tweety', 'Kulot', 'Bogart', 'Hershey', 'Oreo', 'Cookie', 'Sushi', 'Mango',
  'Ube', 'Siopao', 'Taho', 'Pandesal', 'Bibingka', 'Kisses', 'Tisoy', 'Pogi', 'Ganda', 'Bebe',
  'Dodong', 'Inday', 'Popoy', 'Basha', 'Biscuit', 'Tofu', 'Kape', 'Latte', 'Hamtaro', 'Itim',
];

const DOG_BREEDS = ['Shih Tzu', 'Pomeranian', 'Chihuahua', 'Golden Retriever', 'Beagle', 'Japanese Spitz', 'Siberian Husky'];
const CAT_BREEDS = ['Persian', 'Siamese', 'Scottish Fold'];

function generatedDetail(name: string): Detail {
  const next = seededRandom(hashString(name));
  const roll = next();
  const species: Species =
    roll < 0.38 ? 'aspin' : roll < 0.7 ? 'puspin' : roll < 0.82 ? 'dog' : roll < 0.9 ? 'cat'
      : roll < 0.94 ? 'bird' : roll < 0.97 ? 'rabbit' : 'duck';
  const breed = species === 'dog' ? DOG_BREEDS[Math.floor(next() * DOG_BREEDS.length)]!
    : species === 'cat' ? CAT_BREEDS[Math.floor(next() * CAT_BREEDS.length)]! : null;
  const bornYearsAgo = 2 + Math.floor(next() * 14);
  const bornDayShift = 1 + Math.floor(next() * 300);
  // Passed at least two months after being born.
  const lifeDays = bornYearsAgo * 365 + bornDayShift;
  return {
    species,
    breed,
    bornYearsAgo,
    bornDayShift,
    passedDaysAgo: 20 + Math.floor(next() * Math.min(1100, lifeDays - 80)),
    markedDates: next() < 0.5 ? ['first_year'] : [],
    lights: Math.floor(next() * 120),
    sampaguita: Math.floor(next() * 20),
  };
}

function spec(name: string, place: string, grove: number | null, slot: number | null, detail: Detail): SampleSpec {
  return {
    slug: `${slugify(name)}-${shortCode(`${name}@${place}`)}`,
    name,
    species: 'aspin',
    breed: null,
    sex: null,
    place,
    bornYearsAgo: 8,
    bornDayShift: 90,
    passedDaysAgo: 100,
    adoptedYearsAgo: null,
    story: null,
    favourite: null,
    favouriteLabel: null,
    deathWording: 'passed_away',
    markedDates: [],
    visibility: 'public',
    lights: 0,
    sampaguita: 0,
    favouriteCount: 0,
    messages: [],
    ...detail,
    grove,
    slot,
  };
}

export const SAMPLE_PETS: readonly SampleSpec[] = [
  ...CEBU_NAMES.map((name, slot) => spec(name, 'cebu', 0, slot, { ...generatedDetail(name), ...DETAILS[name] })),
  spec('Mochi', 'davao-del-sur', 0, 0, {
    species: 'puspin', bornYearsAgo: 4, bornDayShift: 200, passedDaysAgo: 8,
    markedDates: ['ninth_night', 'fortieth_day'], deathWording: 'passed_away', lights: 23,
  }),
  spec('Brownie', 'quezon-city', 0, 0, { species: 'aspin', bornYearsAgo: 11, passedDaysAgo: 60, lights: 40 }),
  spec('Max', 'quezon-city', 0, 1, { species: 'dog', breed: 'Golden Retriever', bornYearsAgo: 12, passedDaysAgo: 330 }),
  spec('Sir Bubbles', 'iloilo', null, null, {
    species: 'fish', breed: 'Betta', bornYearsAgo: 2, passedDaysAgo: 12, visibility: 'unlisted',
    story: 'Sir Bubbles built a new bubble nest every Sunday.',
  }),
  spec('Tagpi', 'pampanga', null, null, {
    species: 'aspin', bornYearsAgo: 14, passedDaysAgo: 25, visibility: 'family',
    story: 'For the family only.',
  }),
];

/** `years` calendar years before `day`; 29 Feb becomes 28 Feb in common years (as Postgres does). */
export function yearsBefore(day: string, years: number): string {
  const [y, m, d] = day.split('-').map(Number);
  const year = y! - years;
  const dd = m === 2 && d === 29 && !isLeapYear(year) ? 28 : d!;
  return `${year}-${String(m).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
}

export interface MaterialisedMessage {
  id: string;
  name: string | null;
  text: string;
  createdAt: string;
}

export interface MaterialisedPet extends SampleSpec {
  born: string;
  passed: string;
  /** Sample pets always have full dates. */
  bornYear: null;
  passedYear: null;
  adopted: string | null;
  materialisedMessages: MaterialisedMessage[];
}

/** A stable, UUID-shaped id, so sample messages look like database rows. */
export function sampleUuid(seed: string): string {
  const next = seededRandom(hashString(seed));
  const hex = Array.from({ length: 32 }, () => Math.floor(next() * 16).toString(16)).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20)}`;
}

export function materialise(pet: SampleSpec, now: Date = new Date()): MaterialisedPet {
  const today = manilaDay(now);
  return {
    ...pet,
    born: addDays(yearsBefore(today, pet.bornYearsAgo), -pet.bornDayShift),
    passed: addDays(today, -pet.passedDaysAgo),
    adopted: pet.adoptedYearsAgo === null ? null : yearsBefore(today, pet.adoptedYearsAgo),
    bornYear: null,
    passedYear: null,
    materialisedMessages: pet.messages.map((m, i) => ({
      id: sampleUuid(`${pet.slug}#${i}`),
      name: m.name,
      text: m.text,
      createdAt: new Date(now.getTime() - (m.daysAgo * 24 + m.hoursAgo) * 3_600_000).toISOString(),
    })),
  };
}
