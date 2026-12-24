import type { TFunction } from 'i18next';
import type { Favourite, Lang, Sex, Species } from '../../shared/types.ts';
import { lifeSpanYears } from '../../shared/dates.ts';
import type { LanternBack } from '../park/lantern-words.ts';
import { shortDate } from './format.ts';

/** What is known of the pet; a lantern in the park knows less than its memorial. */
export interface BackPet {
  name: string;
  species: Species;
  born: string | null;
  passed: string | null;
  bornYear: number | null;
  passedYear: number | null;
  breed?: string | null;
  sex?: Sex | null;
  adopted?: string | null;
  story?: string | null;
  favourite?: Favourite | null;
  favouriteLabel?: string | null;
}

const YEAR = 365.2425 * 86_400_000;
const time = (iso: string) => Date.parse(`${iso}T00:00:00Z`);

/** Everything written on the back of a pet's lantern. What the family left out stays empty. */
export function lanternBack(pet: BackPet, place: string | null | undefined, t: TFunction, lang: Lang): LanternBack {
  const years = lifeSpanYears(pet);
  const thing = pet.favouriteLabel?.trim() || (pet.favourite && pet.favourite !== 'other' ? t(`make.story.favourites.${pet.favourite}`) : '');
  return {
    name: pet.name,
    words: pet.story?.replace(/\s+/g, ' ').trim() || null,
    kind: [pet.breed?.trim() || t(`species.${pet.species}`), pet.sex && t(`sex.${pet.sex}`)].filter(Boolean).join(' · '),
    place: place?.trim() || null,
    born: pet.born ? shortDate(pet.born, lang) : (years.from ?? ''),
    passed: pet.passed ? shortDate(pet.passed, lang) : (years.to ?? ''),
    favourite: thing ? { kind: pet.favourite ?? 'other', label: thing } : null,
    ...lifeMarks(pet),
  };
}

/** Where the birthdays and the adoption day fall on the way from the first day (0) to the last (1). */
export function lifeMarks(pet: Pick<BackPet, 'born' | 'passed' | 'bornYear' | 'passedYear' | 'adopted'>): { birthdays: number[]; adopted: number | null } {
  const { from, to } = lifeSpanYears(pet);
  if (!from || !to) return { birthdays: [], adopted: null };
  const exact = pet.born !== null && pet.passed !== null;
  const start = exact ? time(pet.born!) : Date.UTC(Number(from), 0, 1);
  const end = exact ? time(pet.passed!) : Date.UTC(Number(to), 0, 1);
  const life = end - start;
  if (!(life > 0) || life > 60 * YEAR) return { birthdays: [], adopted: null };
  const birthdays: number[] = [];
  const first = new Date(start);
  for (let age = 1; ; age++) {
    const day = Date.UTC(first.getUTCFullYear() + age, first.getUTCMonth(), first.getUTCDate());
    if (day >= end) break;
    birthdays.push((day - start) / life);
  }
  const joined = exact && pet.adopted ? (time(pet.adopted) - start) / life : NaN;
  return { birthdays, adopted: joined >= 0 && joined <= 1 ? joined : null };
}
