import type { OfferingKind } from '../../shared/types.ts';
import { api } from '../api.ts';

/**
 * What this visitor has given, and in which hour. The server takes one of each kind for each pet
 * in an hour of the clock, so a second press can be answered at once, without asking it.
 */
export type GiftKind = 'light' | OfferingKind;

const KEY = 'alitaptap.given';
const HOUR = 3_600_000;
const hourNow = () => Math.floor(Date.now() / HOUR);

function read(): Record<string, number> {
  try {
    const stored: unknown = JSON.parse(window.localStorage.getItem(KEY) ?? '{}');
    if (!stored || typeof stored !== 'object') return {};
    // Only this hour matters, so it never grows.
    return Object.fromEntries(Object.entries(stored).filter(([, hour]) => hour === hourNow()));
  } catch {
    return {};
  }
}

export const givenThisHour = (slug: string, kind: GiftKind): boolean => `${slug} ${kind}` in read();

export function rememberGiven(slug: string, kind: GiftKind): void {
  try {
    window.localStorage.setItem(KEY, JSON.stringify({ ...read(), [`${slug} ${kind}`]: hourNow() }));
  } catch {
    // Not kept: the server still knows.
  }
}

/** Gives it; `given` is false when this visitor already had this hour. */
export async function sendGift(slug: string, kind: GiftKind): Promise<{ given: boolean; count: number }> {
  if (kind === 'light') {
    const { lit, lights } = await api.light(slug);
    return { given: lit, count: lights };
  }
  const { offered, count } = await api.offer(slug, kind);
  return { given: offered, count };
}
