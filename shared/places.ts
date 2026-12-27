/**
 * Every place a pet can hang in: the 82 provinces, Metro Manila's 16 cities and Pateros,
 * plus two special parks. Grouped by island group for the map and the picker. This file
 * is the source of truth; `npm run db:generate` writes the matching database migration.
 * Self-contained on purpose (no imports) so Node can run the generator scripts directly.
 */

export type IslandGroup = 'luzon' | 'visayas' | 'mindanao' | 'elsewhere';
export type PlaceKind = 'province' | 'city' | 'municipality' | 'special';

export interface Place {
  code: string;
  name: string;
  group: IslandGroup;
  kind: PlaceKind;
  /** Metro Manila: one park per city, plus Pateros. */
  ncr: boolean;
}

export function slugify(name: string): string {
  return name
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

const provinces = (group: IslandGroup, names: string[]): Place[] =>
  names.map((name) => ({ code: slugify(name), name, group, kind: 'province', ncr: false }));

const LUZON = provinces('luzon', [
  'Abra', 'Albay', 'Apayao', 'Aurora', 'Bataan', 'Batanes', 'Batangas', 'Benguet', 'Bulacan',
  'Cagayan', 'Camarines Norte', 'Camarines Sur', 'Catanduanes', 'Cavite', 'Ifugao', 'Ilocos Norte',
  'Ilocos Sur', 'Isabela', 'Kalinga', 'La Union', 'Laguna', 'Marinduque', 'Masbate',
  'Mountain Province', 'Nueva Ecija', 'Nueva Vizcaya', 'Occidental Mindoro', 'Oriental Mindoro',
  'Palawan', 'Pampanga', 'Pangasinan', 'Quezon', 'Quirino', 'Rizal', 'Romblon', 'Sorsogon',
  'Tarlac', 'Zambales',
]);

const VISAYAS = provinces('visayas', [
  'Aklan', 'Antique', 'Biliran', 'Bohol', 'Capiz', 'Cebu', 'Eastern Samar', 'Guimaras', 'Iloilo',
  'Leyte', 'Negros Occidental', 'Negros Oriental', 'Northern Samar', 'Samar', 'Siquijor',
  'Southern Leyte',
]);

const MINDANAO = provinces('mindanao', [
  'Agusan del Norte', 'Agusan del Sur', 'Basilan', 'Bukidnon', 'Camiguin', 'Cotabato',
  'Davao de Oro', 'Davao del Norte', 'Davao del Sur', 'Davao Occidental', 'Davao Oriental',
  'Dinagat Islands', 'Lanao del Norte', 'Lanao del Sur', 'Maguindanao del Norte',
  'Maguindanao del Sur', 'Misamis Occidental', 'Misamis Oriental', 'Sarangani', 'South Cotabato',
  'Sultan Kudarat', 'Sulu', 'Surigao del Norte', 'Surigao del Sur', 'Tawi-Tawi',
  'Zamboanga del Norte', 'Zamboanga del Sur', 'Zamboanga Sibugay',
]);

const METRO_MANILA: Place[] = [
  'Caloocan', 'Las Piñas', 'Makati', 'Malabon', 'Mandaluyong', 'Manila', 'Marikina', 'Muntinlupa',
  'Navotas', 'Parañaque', 'Pasay', 'Pasig', 'Quezon City', 'San Juan', 'Taguig', 'Valenzuela',
].map((name): Place => ({ code: slugify(name), name, group: 'luzon', kind: 'city', ncr: true }))
  .concat([{ code: 'pateros', name: 'Pateros', group: 'luzon', kind: 'municipality', ncr: true }]);

/**
 * Public memorials need a lantern somewhere. Pets with no province hang in "All islands";
 * pets of families abroad (OFWs, relatives overseas) hang in "Abroad".
 */
const SPECIAL: Place[] = [
  { code: 'all-islands', name: 'All islands', group: 'elsewhere', kind: 'special', ncr: false },
  { code: 'abroad', name: 'Abroad', group: 'elsewhere', kind: 'special', ncr: false },
];

export const PLACES: readonly Place[] = [...LUZON, ...METRO_MANILA, ...VISAYAS, ...MINDANAO, ...SPECIAL];

const BY_CODE = new Map(PLACES.map((p) => [p.code, p]));

export function getPlace(code: string | null | undefined): Place | undefined {
  return code ? BY_CODE.get(code) : undefined;
}

export function isPlaceCode(code: unknown): code is string {
  return typeof code === 'string' && BY_CODE.has(code);
}

/** The park a public pet hangs in under the province layout: its place, or "All islands". */
export function parkFor(placeCode: string | null | undefined): string {
  return placeCode && BY_CODE.has(placeCode) ? placeCode : 'all-islands';
}

/**
 * Moderators choose how the parks are laid out: one per province (and Metro Manila city), or
 * one per island group. Every pet keeps a lantern in both, so switching moves nobody.
 */
export type ParkLayout = 'province' | 'island';
export const PARK_LAYOUTS: readonly ParkLayout[] = ['province', 'island'];

export interface IslandPark {
  code: 'luzon' | 'visayas' | 'mindanao' | 'elsewhere';
  name: string;
}

/** The island layout's parks. "elsewhere" holds pets from abroad and pets with no place. */
export const ISLAND_PARKS: readonly IslandPark[] = [
  { code: 'luzon', name: 'Luzon' },
  { code: 'visayas', name: 'Visayas' },
  { code: 'mindanao', name: 'Mindanao' },
  { code: 'elsewhere', name: 'All islands & abroad' },
];

const ISLAND_BY_CODE = new Map(ISLAND_PARKS.map((p) => [p.code as string, p]));

/** The island park a pet hangs in under the island layout. */
export function islandParkFor(placeCode: string | null | undefined): IslandPark['code'] {
  const group = getPlace(placeCode)?.group;
  return group === 'luzon' || group === 'visayas' || group === 'mindanao' ? group : 'elsewhere';
}

/** The park a place opens in the given layout. */
export function parkIn(layout: ParkLayout, placeCode: string | null | undefined): string {
  return layout === 'island' ? islandParkFor(placeCode) : parkFor(placeCode);
}

/** A park of either layout. */
export function isParkCode(code: unknown): code is string {
  return typeof code === 'string' && (BY_CODE.has(code) || ISLAND_BY_CODE.has(code));
}

/** A park that is no place of its own: abroad, or no place given. */
export const isSpecialPark = (code: string): boolean => code === 'elsewhere' || getPlace(code)?.kind === 'special';

export function parkName(code: string | null | undefined): string | null {
  if (!code) return null;
  return ISLAND_BY_CODE.get(code)?.name ?? BY_CODE.get(code)?.name ?? null;
}

export function placeName(code: string | null | undefined): string | null {
  return getPlace(code)?.name ?? null;
}
