import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import {
  BREED_MAX,
  EARLIEST_DATE,
  FAVOURITE_LABEL_MAX,
  markableDates,
  PET_NAME_MAX,
  STORY_MAX,
  type DraftField,
} from '../../shared/memorial-form.ts';
import { parkIn, parkName, PLACES, type Place } from '../../shared/places.ts';
import {
  FAVOURITES,
  SEXES,
  SPECIES,
  type DateKind,
  type DeathWording,
  type Favourite,
  type Memorial,
  type ParkList,
  type Sex,
  type Species,
  type Visibility,
} from '../../shared/types.ts';
import { api } from '../api.ts';
import { useT } from '../i18n.ts';
import { usePresence } from '../lib/hooks.ts';
import { DatePicker } from './DatePicker.tsx';
import { Icon, type IconName } from './Icon.tsx';
import { SelectPicker } from './SelectPicker.tsx';

/**
 * The memorial's words and dates, as form fields: used by "Make a memorial" (two of its
 * steps) and by "Change memorial", so both check and show everything the same way.
 * Controls keep the "make-" ids either way: errors focus them by id.
 */

export interface Fields {
  name: string;
  species: Species | '';
  breed: string;
  sex: Sex | '';
  place: string;
  born: string;
  adopted: string;
  passed: string;
  /** "Only know the year": the year box replaces the date box. */
  bornYearOnly: boolean;
  bornYear: string;
  passedYearOnly: boolean;
  passedYear: string;
  deathWording: DeathWording | '';
  story: string;
  favourite: Favourite | '';
  favouriteLabel: string;
  markedDates: DateKind[];
  visibility: Visibility;
}

export const EMPTY_FIELDS: Fields = {
  name: '',
  species: '',
  breed: '',
  sex: '',
  place: '',
  born: '',
  adopted: '',
  passed: '',
  bornYearOnly: false,
  bornYear: '',
  passedYearOnly: false,
  passedYear: '',
  deathWording: '',
  story: '',
  favourite: '',
  favouriteLabel: '',
  // All applicable milestones from the entered dates plus Undas are remembered automatically.
  markedDates: ['ninth_night', 'fortieth_day', 'first_year', 'passing_day', 'birthday', 'adoption_day', 'undas'],
  visibility: 'public',
};

/** A saved memorial, back in the form. */
export function fieldsOf(memorial: Memorial): Fields {
  return {
    name: memorial.name,
    species: memorial.species,
    breed: memorial.breed ?? '',
    sex: memorial.sex ?? '',
    place: memorial.place ?? '',
    born: memorial.born ?? '',
    adopted: memorial.adopted ?? '',
    passed: memorial.passed ?? '',
    bornYearOnly: !memorial.born && memorial.bornYear !== null,
    bornYear: memorial.bornYear === null ? '' : String(memorial.bornYear),
    passedYearOnly: !memorial.passed && memorial.passedYear !== null,
    passedYear: memorial.passedYear === null ? '' : String(memorial.passedYear),
    deathWording: memorial.deathWording,
    story: memorial.story ?? '',
    favourite: memorial.favourite ?? '',
    favouriteLabel: memorial.favouriteLabel ?? '',
    markedDates: [...memorial.markedDates],
    visibility: memorial.visibility,
  };
}

/** The form as the draft shared/memorial-form.ts checks: empty text becomes null. */
export function draftOf(fields: Fields) {
  const orNull = (value: string) => (value.trim() === '' ? null : value);
  const born = fields.bornYearOnly ? null : orNull(fields.born);
  const adopted = orNull(fields.adopted);
  const passed = fields.passedYearOnly ? null : orNull(fields.passed);
  return {
    name: fields.name,
    species: fields.species,
    breed: orNull(fields.breed),
    sex: fields.sex || null,
    place: orNull(fields.place),
    born,
    adopted,
    passed,
    bornYear: fields.bornYearOnly && fields.bornYear ? Number(fields.bornYear) : null,
    passedYear: fields.passedYearOnly && fields.passedYear ? Number(fields.passedYear) : null,
    deathWording: fields.deathWording,
    story: orNull(fields.story),
    favourite: fields.favourite || null,
    favouriteLabel: orNull(fields.favouriteLabel),
    markedDates: markableDates({ born, passed, adopted, deathWording: fields.deathWording || 'passed_away' }),
    visibility: fields.visibility,
  };
}

export type SetField = <K extends keyof Fields>(key: K, value: Fields[K]) => void;
export type ErrorFor = (field: DraftField) => string | null;

interface SectionProps {
  fields: Fields;
  set: SetField;
  errorFor: ErrorFor;
  /** The pet's name as typed so far, or "your pet". */
  petName: string;
}

/**
 * How the parks are laid out right now (staff switch between province and island parks, and
 * can close one), so the form names the park the lantern will actually hang in. Null while
 * loading or if the list cannot be had; the form then names no park.
 */
function useParkList(): ParkList | null {
  const [list, setList] = useState<ParkList | null>(null);
  useEffect(() => {
    let alive = true;
    api.parks().then(
      (found) => alive && setList(found),
      () => undefined,
    );
    return () => {
      alive = false;
    };
  }, []);
  return list;
}

/** The park a place's lantern hangs in under the current layout, and whether it is open. */
function parkOf(list: ParkList | null, place: string): { name: string; open: boolean } | null {
  if (!list) return null;
  const code = parkIn(list.layout, place || null);
  const name = parkName(code);
  if (!name) return null;
  return { name, open: list.parks.find((p) => p.code === code)?.open ?? true };
}

/** The park a place's lantern will hang in, for screens outside the form (the save step). */
export function useParkFor(place: string): { name: string; open: boolean } | null {
  return parkOf(useParkList(), place);
}

const GROUPS = ['luzon', 'ncr', 'visayas', 'mindanao', 'elsewhere'] as const;

function placeGroups(): { group: (typeof GROUPS)[number]; places: Place[] }[] {
  const groupOf = (place: Place) => (place.ncr ? 'ncr' : place.group);
  return GROUPS.map((group) => ({
    group,
    places: PLACES.filter((p) => groupOf(p) === group && p.code !== 'all-islands').toSorted((a, b) => a.name.localeCompare(b.name)),
  }));
}

/** Name, kind, breed, place, dates and how the page says it. */
export function AboutFields({ fields, set, errorFor, today, petName }: SectionProps & { today: string }) {
  const { t } = useT();
  const parks = useParkList();
  const noPlacePark = parkOf(parks, '');
  const happened = fields.deathWording === 'missing' ? 'missing' : fields.deathWording ? 'passed' : '';
  const goneKey = happened || 'passed';
  const dateField = (key: 'born' | 'adopted' | 'passed', label: string, placeholder?: string) => {
    // Born and passed can be just a year, switched directly inside the DatePicker popover.
    const yearKey = key === 'born' ? 'bornYear' : key === 'passed' ? 'passedYear' : null;
    const onlyKey = key === 'born' ? 'bornYearOnly' : 'passedYearOnly';
    const yearOnly = yearKey !== null && fields[onlyKey];
    const fieldId = yearKey && yearOnly ? `make-${yearKey}` : `make-${key}`;
    const error = (yearKey && yearOnly ? errorFor(yearKey) : null) ?? errorFor(key);
    return (
      <Field key={key} id={fieldId} label={label} error={error}>
        <DatePicker
          id={fieldId}
          min={EARLIEST_DATE}
          max={today}
          value={fields[key]}
          onChange={(iso) => {
            set(key, iso);
            if (yearKey) set(onlyKey, false);
          }}
          allowYearOnly={yearKey !== null}
          yearOnly={yearOnly}
          yearValue={yearKey ? fields[yearKey] : ''}
          onSelectYearOnly={
            yearKey
              ? (year) => {
                  set(onlyKey, true);
                  set(yearKey, year);
                }
              : undefined
          }
          onClear={() => {
            set(key, '');
            if (yearKey) {
              set(yearKey, '');
              set(onlyKey, false);
            }
          }}
          placeholder={placeholder}
          ariaLabel={label}
        />
      </Field>
    );
  };
  const placeField = (
    <Field id="make-place" label={t('make.about.place')} error={errorFor('place')}>
      <SelectPicker
        id="make-place"
        value={fields.place}
        onChange={(v) => set('place', v)}
        searchable
        searchPlaceholder={t('selectPicker.searchPlaceholder')}
        emptyText={t('selectPicker.noMatches')}
        options={[
          {
            value: '',
            label: noPlacePark ? t('make.about.noPlaceIn', { park: noPlacePark.name }) : t('make.about.noPlace'),
          },
        ]}
        groups={placeGroups().map(({ group, places }) => ({
          label: t(`make.about.groups.${group}`),
          options: places.map((place) => ({ value: place.code, label: place.name })),
        }))}
        ariaLabel={t('make.about.place')}
      />
    </Field>
  );
  // Two groups: what every memorial needs, then everything optional, labelled once as a group
  // so no field has to say "(optional)" and nobody wonders which ones they must fill in.
  return (
    <>
      <Field id="make-name" label={t('make.about.name')} error={errorFor('name')}>
        <input
          id="make-name"
          type="text"
          autoComplete="off"
          maxLength={PET_NAME_MAX}
          placeholder={t('make.about.namePlaceholder')}
          value={fields.name}
          onChange={(e) => set('name', e.target.value)}
        />
      </Field>
      <div className="field-grid-2">
        <Field id="make-species" label={t('make.about.species')} error={errorFor('species')}>
          <SelectPicker
            id="make-species"
            value={fields.species}
            onChange={(v) => set('species', v as Species)}
            placeholder={t('make.about.choose')}
            options={SPECIES.map((species) => ({
              value: species,
              label: species === 'other' ? t('make.about.speciesOther') : t(`species.${species}`),
            }))}
            ariaLabel={t('make.about.species')}
          />
        </Field>
        <Field id="make-deathWording" label={t('make.about.happened', { name: petName })} error={errorFor('deathWording')}>
          <SelectPicker
            id="make-deathWording"
            value={happened}
            onChange={(choice) => set('deathWording', choice === 'missing' ? 'missing' : 'passed_away')}
            placeholder={t('make.about.chooseHappened')}
            options={(['passed', 'missing'] as const).map((choice) => ({
              value: choice,
              label: t(`make.about.happenings.${choice}`),
            }))}
            ariaLabel={t('make.about.happened', { name: petName })}
          />
        </Field>
      </div>

      <div className="optional-group">
        <fieldset className="optional-fields" aria-describedby="make-optional-hint">
          <legend className="visually-hidden">{t('make.about.optionalTitle')}</legend>
          <div className="optional-group-head">
            <span className="optional-group-badge" aria-hidden="true">{t('make.about.optionalTitle')}</span>
            <p className="optional-group-hint" id="make-optional-hint">{t('make.about.optionalHint')}</p>
          </div>
          <div className="field-grid-2">
            <Field id="make-breed" label={t('make.about.breed')} error={errorFor('breed')}>
              <BreedCombo
                id="make-breed"
                value={fields.breed}
                suggestions={fields.species ? BREED_SUGGESTIONS[fields.species] : []}
                placeholder={
                  fields.species
                    ? `e.g., ${BREED_SUGGESTIONS[fields.species].slice(0, 3).join(', ')}`
                    : t('make.about.breedPlaceholder')
                }
                onChange={(v) => set('breed', v)}
              />
            </Field>
            {/* Only ever shown as a fact: no wording on the site depends on it. */}
            <Field id="make-sex" label={t('make.about.sex', { name: petName })} error={errorFor('sex')}>
              <SelectPicker
                id="make-sex"
                value={fields.sex}
                onChange={(v) => set('sex', v as Sex | '')}
                options={[
                  { value: '', label: t('make.about.sexNotSaying') },
                  ...SEXES.map((sex) => ({ value: sex, label: t(`sex.${sex}`) })),
                ]}
                ariaLabel={t('make.about.sex', { name: petName })}
              />
            </Field>
          </div>
          <div className="field-grid-2">
            {placeField}
            {dateField('passed', t(`make.about.goneDate.${goneKey}`, { name: petName }), t('make.about.goneDateHint'))}
          </div>
          <div className="field-grid-2">
            {dateField('born', t('make.about.born'), t('make.about.bornHint'))}
            {dateField('adopted', t('make.about.adopted'), t('make.about.adoptedHint'))}
          </div>
        </fieldset>
      </div>
    </>
  );
}

const BREED_SUGGESTIONS: Record<Species, readonly string[]> = {
  aspin: ['Aspin', 'Aspin mix', 'Shih Tzu mix', 'Labrador mix', 'Spitz mix', 'Terrier mix', 'Dachshund mix', 'Beagle mix'],
  puspin: ['Puspin', 'Calico', 'Ginger tabby', 'Tuxedo', 'Tilapia tabby', 'Tortoiseshell', 'Siamese mix', 'Persian mix'],
  dog: [
    'Shih Tzu',
    'Pomeranian',
    'Golden Retriever',
    'Labrador Retriever',
    'Chihuahua',
    'Pug',
    'Beagle',
    'Siberian Husky',
    'Poodle',
    'Dachshund',
    'Corgi',
    'Chow Chow',
    'German Shepherd',
    'Maltese',
    'French Bulldog',
    'Mixed breed',
  ],
  cat: [
    'Persian',
    'Siamese',
    'British Shorthair',
    'Scottish Fold',
    'Ragdoll',
    'Maine Coon',
    'Bengal',
    'Himalayan',
    'Russian Blue',
    'Domestic Shorthair',
    'Calico',
    'Ginger tabby',
    'Tuxedo',
  ],
  chicken: ['Native chicken', 'Bantam', 'Silkie', 'Rhode Island Red', 'Gamefowl', 'Polish'],
  bird: ['Lovebird', 'Budgie (Parakeet)', 'Cockatiel', 'Maya', 'Pigeon', 'Parrot', 'Canary', 'Zebra Finch'],
  fish: ['Betta (Fighting fish)', 'Goldfish', 'Koi', 'Guppy', 'Flowerhorn', 'Oscar', 'Molly', 'Arowana'],
  rabbit: ['Holland Lop', 'Netherland Dwarf', 'Lionhead', 'Mini Rex', 'Dutch', 'New Zealand White', 'Angora'],
  hamster: ['Syrian (Golden)', 'Campbell Dwarf', 'Winter White Dwarf', 'Roborovski', 'Chinese'],
  duck: ['Pekin', 'Muscovy (Bibe)', 'Philippine Mallard (Itik)', 'Indian Runner', 'Call Duck'],
  other: ['Guinea Pig', 'Turtle', 'Hedgehog', 'Sugar Glider', 'Ferret', 'Gecko', 'Iguana'],
};

/** Text input with species-aware breed suggestions in a clean scrollable dropdown. */
function BreedCombo({
  id,
  value,
  placeholder,
  suggestions,
  onChange,
}: {
  id: string;
  value: string;
  placeholder: string;
  suggestions: readonly string[];
  onChange: (value: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [highlighted, setHighlighted] = useState(-1);
  const wrapRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listId = `${id}-suggestions`;

  const query = value.trim().toLowerCase();
  const isExact = suggestions.some((item) => item.toLowerCase() === query);
  const visible = !query || isExact ? suggestions : suggestions.filter((item) => item.toLowerCase().includes(query));
  const showMenu = open && visible.length > 0;
  const menuPresence = usePresence(showMenu, 150);
  const lastVisibleRef = useRef(visible);
  if (visible.length > 0) lastVisibleRef.current = visible;
  const menuItems = visible.length > 0 ? visible : lastVisibleRef.current;

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (wrapRef.current?.contains(e.target as Node)) return;
      setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [open]);

  return (
    <div ref={wrapRef} className={showMenu ? 'combo-field open' : 'combo-field'}>
      <input
        ref={inputRef}
        id={id}
        type="text"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={showMenu}
        aria-controls={showMenu ? listId : undefined}
        autoComplete="off"
        maxLength={BREED_MAX}
        placeholder={placeholder}
        value={value}
        onFocus={() => {
          if (suggestions.length > 0) {
            setOpen(true);
            setHighlighted(-1);
          }
        }}
        onClick={() => {
          if (suggestions.length > 0) setOpen(true);
        }}
        onChange={(e) => {
          onChange(e.target.value);
          if (suggestions.length > 0) {
            setOpen(true);
            setHighlighted(-1);
          }
        }}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && showMenu) {
            e.preventDefault();
            setOpen(false);
          } else if (e.key === 'ArrowDown' && suggestions.length > 0) {
            e.preventDefault();
            if (!showMenu) {
              setOpen(true);
              setHighlighted(0);
            } else {
              setHighlighted((i) => (i + 1) % visible.length);
            }
          } else if (e.key === 'ArrowUp' && showMenu) {
            e.preventDefault();
            setHighlighted((i) => (i <= 0 ? visible.length - 1 : i - 1));
          } else if (e.key === 'Enter' && showMenu && highlighted >= 0 && visible[highlighted]) {
            e.preventDefault();
            onChange(visible[highlighted]);
            setOpen(false);
          }
        }}
      />
      {suggestions.length > 0 && (
        <button
          type="button"
          className="combo-chevron"
          tabIndex={-1}
          aria-hidden="true"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            setOpen((was) => !was);
            inputRef.current?.focus();
          }}
        >
          <Icon name="chevron-down" size={16} />
        </button>
      )}
      {menuPresence.present && menuItems.length > 0 && (
        <ul id={listId} className="combo-menu" data-state={menuPresence.state} role="listbox">
          {menuItems.map((item, idx) => {
            const selected = item.toLowerCase() === query;
            return (
              <li key={item} role="option" aria-selected={selected}>
                <button
                  type="button"
                  className={`combo-option${selected ? ' selected' : ''}${idx === highlighted ? ' highlighted' : ''}`}
                  onMouseDown={(e) => e.preventDefault()}
                  onMouseEnter={() => setHighlighted(idx)}
                  onClick={() => {
                    onChange(item);
                    setOpen(false);
                  }}
                >
                  <span>{item}</span>
                  {selected && (
                    <svg className="combo-check" width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                      <path d="M3.2 8.4L6.4 11.6L12.8 4.8" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/** Single text input with a clean dropdown of quick-fill suggestions on click/focus. */
function FavouriteCombo({
  id,
  value,
  activePreset,
  placeholder,
  presets,
  onTextChange,
  onPickPreset,
}: {
  id: string;
  value: string;
  activePreset: Favourite | '';
  placeholder: string;
  presets: { value: Exclude<Favourite, 'other'>; label: string }[];
  onTextChange: (raw: string) => void;
  onPickPreset: (preset: Exclude<Favourite, 'other'>) => void;
}) {
  const [open, setOpen] = useState(false);
  const [highlighted, setHighlighted] = useState(-1);
  const wrapRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listId = `${id}-suggestions`;

  const query = value.trim().toLowerCase();
  const isExactPreset = presets.some((p) => p.label.toLowerCase() === query);
  const visible = !query || isExactPreset ? presets : presets.filter((p) => p.label.toLowerCase().includes(query));
  const showMenu = open && visible.length > 0;
  const menuPresence = usePresence(showMenu, 150);
  const lastVisibleRef = useRef(visible);
  if (visible.length > 0) lastVisibleRef.current = visible;
  const menuItems = visible.length > 0 ? visible : lastVisibleRef.current;

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (wrapRef.current?.contains(e.target as Node)) return;
      setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [open]);

  return (
    <div ref={wrapRef} className={showMenu ? 'combo-field open' : 'combo-field'}>
      <input
        ref={inputRef}
        id={id}
        type="text"
        role="combobox"
        aria-expanded={showMenu}
        aria-autocomplete="list"
        aria-controls={showMenu ? listId : undefined}
        autoComplete="off"
        maxLength={FAVOURITE_LABEL_MAX}
        placeholder={placeholder}
        value={value}
        onFocus={() => {
          setOpen(true);
          setHighlighted(-1);
        }}
        onClick={() => setOpen(true)}
        onChange={(e) => {
          onTextChange(e.target.value);
          setOpen(true);
          setHighlighted(-1);
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            setOpen(true);
            setHighlighted((i) => (visible.length ? (i + 1) % visible.length : -1));
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setOpen(true);
            setHighlighted((i) => (visible.length ? (i <= 0 ? visible.length - 1 : i - 1) : -1));
          } else if (e.key === 'Enter' && showMenu && highlighted >= 0 && visible[highlighted]) {
            e.preventDefault();
            onPickPreset(visible[highlighted]!.value);
            setOpen(false);
          } else if (e.key === 'Escape' && open) {
            e.preventDefault();
            setOpen(false);
          }
        }}
      />
      <button
        type="button"
        className="combo-chevron"
        tabIndex={-1}
        aria-hidden="true"
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => {
          setOpen((was) => !was);
          inputRef.current?.focus();
        }}
      >
        <Icon name="chevron-down" size={16} />
      </button>
      {menuPresence.present && menuItems.length > 0 && (
        <ul id={listId} role="listbox" className="combo-menu" data-state={menuPresence.state}>
          {menuItems.map((preset, index) => {
            const isSelected = activePreset === preset.value;
            const isActive = index === highlighted;
            const cls = ['combo-option', isSelected ? 'selected' : '', isActive ? 'highlighted' : ''].filter(Boolean).join(' ');
            return (
              <li key={preset.value} role="option" aria-selected={isSelected}>
                <button
                  type="button"
                  tabIndex={-1}
                  className={cls}
                  onMouseDown={(e) => e.preventDefault()}
                  onMouseEnter={() => setHighlighted(index)}
                  onClick={() => {
                    onPickPreset(preset.value);
                    setOpen(false);
                  }}
                >
                  <span>{preset.label}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/** The story, the favourite thing and who can see it. Remembrance dates are automatic. */
export function StoryFields({ fields, set, errorFor, petName }: SectionProps) {
  const { t } = useT();
  const park = parkOf(useParkList(), fields.place);
  const favouritePresets = FAVOURITES.filter((f): f is Exclude<Favourite, 'other'> => f !== 'other');
  const favouriteText =
    fields.favourite === 'other'
      ? fields.favouriteLabel
      : fields.favourite
        ? t(`make.story.favourites.${fields.favourite}`)
        : '';

  const onFavouriteTextChange = (raw: string) => {
    const trimmed = raw.trim();
    if (trimmed === '') {
      set('favourite', '');
      set('favouriteLabel', '');
      return;
    }
    const lower = trimmed.toLowerCase();
    const matched = favouritePresets.find(
      (preset) => preset === lower || t(`make.story.favourites.${preset}`).toLowerCase() === lower,
    );
    if (matched) {
      set('favourite', matched);
      set('favouriteLabel', '');
    } else {
      set('favourite', 'other');
      set('favouriteLabel', raw);
    }
  };

  return (
    <>
      <Field
        id="make-story"
        label={t('make.story.label', { name: petName })}
        labelAside={<span className="field-aside">{t('memorial.charsLeft', { count: STORY_MAX - [...fields.story].length })}</span>}
        error={errorFor('story')}
      >
        <textarea
          id="make-story"
          rows={5}
          maxLength={STORY_MAX}
          placeholder={t('make.story.placeholder', { name: petName })}
          value={fields.story}
          onChange={(e) => set('story', e.target.value)}
        />
      </Field>

      <Field
        id="make-favouriteLabel"
        label={t('make.story.favourite')}
        error={errorFor('favouriteLabel') ?? errorFor('favourite')}
      >
        <FavouriteCombo
          id="make-favouriteLabel"
          value={favouriteText}
          activePreset={fields.favourite}
          placeholder={t('make.story.favouritePlaceholder')}
          presets={favouritePresets.map((preset) => ({
            value: preset,
            label: t(`make.story.favourites.${preset}`),
          }))}
          onTextChange={onFavouriteTextChange}
          onPickPreset={(preset) => {
            set('favourite', preset);
            set('favouriteLabel', '');
          }}
        />
      </Field>

      <fieldset className="radios">
        <legend className="field-label">{t('make.story.visibility')}</legend>
        <div className="visibility-grid">
          {([
            ['public', 'globe'],
            ['unlisted', 'link'],
            ['family', 'lock'],
          ] as [Visibility, IconName][]).map(([visibility, icon]) => {
            const checked = fields.visibility === visibility;
            return (
              <label key={visibility} className={checked ? 'visibility-card on' : 'visibility-card'}>
                <input
                  type="radio"
                  name="visibility"
                  className="visually-hidden"
                  checked={checked}
                  onChange={() => set('visibility', visibility)}
                />
                <span className="visibility-card-title">
                  <Icon name={icon} size={16} className="visibility-card-icon" />
                  <span>{t(`make.story.${visibility}`)}</span>
                </span>
                <span className="visibility-card-hint">
                  {visibility === 'public'
                    ? park
                      ? t('make.story.publicHint', { park: park.name })
                      : t('make.story.publicHintNoPark')
                    : t(`make.story.${visibility}Hint`)}
                </span>
              </label>
            );
          })}
        </div>
      </fieldset>
    </>
  );
}

/** A labelled field with its hint and error, tied together for screen readers. */
export function Field({
  id,
  label,
  labelAside,
  hint,
  error,
  children,
}: {
  id: string;
  label: string;
  labelAside?: ReactNode;
  hint?: string;
  error: string | null;
  children: ReactNode;
}) {
  const hintId = useId();
  const errorId = `${id}-error`;
  return (
    <div className={error ? 'field has-error' : 'field'}>
      {labelAside || error ? (
        <div className="field-head">
          <label className="field-label" htmlFor={id}>{label}</label>
          {error ? (
            <span className="field-error" id={errorId} role="alert">{error}</span>
          ) : (
            labelAside
          )}
        </div>
      ) : (
        <label className="field-label" htmlFor={id}>{label}</label>
      )}
      {hint && <p className="muted field-hint" id={hintId}>{hint}</p>}
      <FieldControl describedBy={[hint ? hintId : null, error ? errorId : null].filter(Boolean).join(' ') || undefined} invalid={Boolean(error)}>
        {children}
      </FieldControl>
    </div>
  );
}

/** Adds aria-describedby and aria-invalid to the one control inside a Field. */
function FieldControl({ describedBy, invalid, children }: { describedBy: string | undefined; invalid: boolean; children: ReactNode }) {
  const wrapper = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const control = wrapper.current?.querySelector('input, select, textarea, button[data-field-control]');
    if (!control) return;
    if (describedBy) control.setAttribute('aria-describedby', describedBy);
    else control.removeAttribute('aria-describedby');
    if (invalid) control.setAttribute('aria-invalid', 'true');
    else control.removeAttribute('aria-invalid');
  }, [describedBy, invalid]);
  return <div ref={wrapper} className="field-control">{children}</div>;
}
