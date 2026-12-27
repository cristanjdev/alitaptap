import type { TFunction } from 'i18next';
import { getPlace } from '../../shared/places.ts';
import type { DeathWording, Lang, Species } from '../../shared/types.ts';
import type { IconName } from '../components/Icon.tsx';
import { longDate } from './format.ts';

export interface FactsPet {
  species: Species;
  breed?: string | null;
  place?: string | null;
  born: string | null;
  passed: string | null;
  bornYear: number | null;
  passedYear: number | null;
  deathWording?: DeathWording;
}

/** The family's own words, short enough for one line. */
const GONE_LABEL: Record<DeathWording, string> = {
  passed_away: 'memorial.deathWording.passed_away',
  rainbow_bridge: 'park.rainbowBridge',
  missing: 'make.about.goneShort.missing',
};

export interface LanternFact {
  icon: IconName;
  label: string;
  value: string;
}

/**
 * The labelled row beside an open lantern: breed, the two dates and where the pet is from, always
 * in this order. What the family left out has no place in the row.
 */
export function lanternFacts(pet: FactsPet, t: TFunction, lang: Lang): LanternFact[] {
  const day = (iso: string | null, year: number | null) => (iso ? longDate(iso, lang) : year ? String(year) : '');
  const breed = pet.breed?.trim();
  const wording = pet.deathWording ?? 'passed_away';
  const place = getPlace(pet.place);
  const facts: LanternFact[] = [
    { icon: 'paw', label: t(breed ? 'make.about.breed' : 'make.save.kind'), value: breed || t(`species.${pet.species}`) },
    { icon: 'cake', label: t('make.about.born'), value: day(pet.born, pet.bornYear) },
    {
      icon: wording === 'missing' ? 'calendar' : 'candle',
      label: t(GONE_LABEL[wording]),
      value: day(pet.passed, pet.passedYear),
    },
    // "All islands" is a park, not a place to be from.
    { icon: 'pin', label: t('park.from'), value: place && place.code !== 'all-islands' ? place.name : '' },
  ];
  return facts.filter((fact) => fact.value !== '');
}
