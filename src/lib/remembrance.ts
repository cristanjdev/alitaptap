/** The table on a memorial's page: what stands on it, and how the messages hang under it. */

/** Fireflies the jar can hold; past this it only glows. */
export const JAR_HOLDS = 12;

/** How bright the jar is: dark when nobody has lit it, full when it holds all it can. */
export const jarGlow = (lights: number): number => (lights <= 0 ? 0 : 0.45 + 0.55 * Math.min(1, lights / JAR_HOLDS));

/** Letters a tag of one place holds before it takes two. */
const SHORT = { wide: 140, narrow: 70 };

/** How many tags hang side by side on a page this wide. */
export const tagsOnRope = (width: number): number => (width >= 1120 ? 4 : width >= 760 ? 3 : 2);

export interface HungTag<T> {
  item: T;
  /** How many places it takes. */
  span: number;
}

/**
 * Messages in their order, on as many ropes as they need. A long one takes two places, so that it
 * reads as a letter and not as a strip. `first` is what the tag for writing takes on the first rope.
 */
export function tagRopes<T extends { text: string }>(items: readonly T[], each: number, first: number): HungTag<T>[][] {
  const most = each > 2 ? SHORT.wide : SHORT.narrow;
  const ropes: HungTag<T>[][] = [[]];
  let taken = first;
  for (const item of items) {
    const span = [...item.text].length > most ? 2 : 1;
    if (taken + span > each) {
      ropes.push([]);
      taken = 0;
    }
    ropes.at(-1)!.push({ item, span });
    taken += span;
  }
  return ropes;
}

/** A story longer than this has its own place under the table. */
export const LONG_STORY = 160;
