import { addDays, datesOn, type DatedPet } from './dates.ts';
import type { DateKind } from './types.ts';

/**
 * Date reminders (plan: "on each date the owner gets a reminder and a ready-made invite to
 * share"). The database mirrors reminderKinds() in private.reminder_kinds().
 */

/** Reminders go out between 7 am and 9 pm Manila time on the day itself. */
export const REMINDER_HOURS = { from: 7, until: 21 } as const;

/** The marked dates a reminder is sent for on `day`. Undas gets one reminder, on 1 November. */
export function reminderKinds(pet: DatedPet, day: string): DateKind[] {
  return datesOn(pet, day).filter((kind) => !(kind === 'undas' && day.endsWith('-11-02')));
}

/** The next day, from `from` on, with a reminder; null if none of the marked dates comes again. */
export function nextReminder(pet: DatedPet, from: string): { day: string; kinds: DateKind[] } | null {
  if (pet.markedDates.length === 0) return null;
  // Every yearly date comes round within 366 days, and one-off dates are at most a year after passing.
  for (let i = 0; i <= 400; i++) {
    const day = addDays(from, i);
    const kinds = reminderKinds(pet, day);
    if (kinds.length > 0) return { day, kinds };
  }
  return null;
}

/**
 * What the person agrees to when they turn reminders on, stored word for word as proof of
 * consent. The page shows this same sentence (src/locales/en.ts). A Filipino version needs a
 * native speaker: add it here and in fil.ts together.
 */
export const REMINDER_CONSENT: Record<'en', string> = {
  en: "Email me on {{name}}'s marked dates, at the address I signed in with. I can stop anytime, from a link in every reminder.",
};

export function consentText(name: string): string {
  return REMINDER_CONSENT.en.replace('{{name}}', name);
}
