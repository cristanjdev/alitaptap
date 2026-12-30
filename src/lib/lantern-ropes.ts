/** The lanterns of a park's list hang from ropes that cross the whole page, one rope for each row. */

/** How many lanterns hang on a rope in a list this wide. Large ones have room for buttons under them. */
export const lanternsOnRope = (width: number, large = false): number =>
  large
    ? Math.max(2, Math.floor(width / (width >= 1000 ? 230 : 190)))
    : width >= 1000 ? Math.floor(width / 180) : Math.max(3, Math.floor(width / 150));

/** A lantern's width where each has `room` for itself: smaller on a phone, and never touching the next. */
export const lanternWidth = (room: number, large = false): number => Math.min(large ? 160 : 118, Math.round(room * 0.72));

/** How far the middle of a rope hangs below its ends. */
export const ropeSag = (across: number): number => Math.round(Math.min(26, Math.max(12, across * 0.016)));

/** How far the rope has come down at `x`, on a page `across` wide. */
export function ropeDip(x: number, across: number): number {
  const part = Math.min(1, Math.max(0, x / across));
  return ropeSag(across) * 4 * part * (1 - part);
}

/** The pets with a date today come first; the others keep their order. */
export function todayFirst<T extends { slug: string }>(pets: readonly T[], today: ReadonlyMap<string, unknown>): T[] {
  return [...pets.filter((pet) => today.has(pet.slug)), ...pets.filter((pet) => !today.has(pet.slug))];
}
