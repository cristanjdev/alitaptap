/**
 * Playable 3D park visitor characters. Kept free of Three.js so ParkPage can render the
 * character picker without pulling the 3D engine into the main bundle.
 */

export type CharacterId = 'cat' | 'aspin' | 'keeper' | 'spirit' | 'tala';

export const CHARACTERS: readonly CharacterId[] = ['cat', 'aspin', 'keeper', 'spirit', 'tala'];

export const DEFAULT_CHARACTER: CharacterId = 'cat';

const STORAGE_KEY = 'alitaptap:character';

function isCharacterId(value: unknown): value is CharacterId {
  return typeof value === 'string' && (CHARACTERS as readonly string[]).includes(value);
}

export function readCharacter(): CharacterId {
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    return isCharacterId(stored) ? stored : DEFAULT_CHARACTER;
  } catch {
    return DEFAULT_CHARACTER;
  }
}

export function saveCharacter(id: CharacterId): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, id);
  } catch {
    // Private browsing or blocked storage; keep in memory for this visit.
  }
}
