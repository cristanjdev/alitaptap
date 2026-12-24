import { lifeSpanYears, type LifeSpan } from '../../shared/dates.ts';
import type { Lang } from '../../shared/types.ts';
import type { TFunction } from 'i18next';
import type { DeathWording } from '../../shared/types.ts';
import { locale } from '../i18n.ts';

/**
 * The memorial's line about how the pet is gone, e.g. "Passed away · 7 December 2026" or
 * "Never came home · last seen 7 December 2026". Without a date it is just the words, so the
 * family's choice always shows.
 */
export function goneLine(t: TFunction, wording: DeathWording, date: string | null, lang: Lang, year: number | null = null): string {
  if (date) return t(`memorial.goneLine.${wording}`, { date: longDate(date, lang) });
  if (year) return t(`memorial.goneLine.${wording}`, { date: String(year) });
  return t(`memorial.deathWording.${wording}`);
}

/**
 * A warm narrative passing sentence for the lantern preview card, e.g.
 * "Passed away on December 1, 2026." or "Never came home after December 1, 2026."
 */
export function goneNarrative(
  t: TFunction,
  wording: DeathWording | '',
  date: string | null,
  lang: Lang,
  year: number | null = null,
): { text: string; isPlaceholder: boolean } {
  if (!wording && !date && !year) {
    return { text: t('memorial.goneNarrative.placeholder'), isPlaceholder: true };
  }
  const key: DeathWording = wording || 'passed_away';
  if (date) {
    return { text: t(`memorial.goneNarrative.date.${key}`, { date: longDate(date, lang) }), isPlaceholder: false };
  }
  if (year) {
    return { text: t(`memorial.goneNarrative.year.${key}`, { year: String(year) }), isPlaceholder: false };
  }
  return { text: t(`memorial.goneNarrative.undated.${key}`), isPlaceholder: false };
}

/** "2012 – 2024", "2012", or "" when no year is known. */
export function lifeYears(pet: LifeSpan): string {
  const { from, to } = lifeSpanYears(pet);
  if (from && to) return from === to ? from : `${from} – ${to}`;
  return from ?? to ?? '';
}

/** "Oct 30, 2017", short enough for the back of a lantern. */
export function shortDate(iso: string, lang: Lang): string {
  return new Intl.DateTimeFormat(locale(lang), { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(
    new Date(`${iso}T00:00:00Z`),
  );
}

export function longDate(iso: string, lang: Lang): string {
  return new Intl.DateTimeFormat(locale(lang), {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(`${iso}T00:00:00Z`));
}

/** "Today", "Yesterday", "3 days ago": counted in Manila days. */
export function relativeDay(isoTime: string, lang: Lang, labels: { today: string; yesterday: string }, now = new Date()): string {
  const manila = (d: Date) => Math.floor((d.getTime() + 8 * 3_600_000) / 86_400_000);
  const days = manila(now) - manila(new Date(isoTime));
  if (days <= 0) return labels.today;
  if (days === 1) return labels.yesterday;
  if (days < 30) return new Intl.RelativeTimeFormat(locale(lang), { numeric: 'auto' }).format(-days, 'day');
  return new Intl.DateTimeFormat(locale(lang), { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Manila' })
    .format(new Date(isoTime));
}

export function plainNumber(value: number, lang: Lang): string {
  return new Intl.NumberFormat(locale(lang)).format(value);
}
