import { manilaDay } from '../shared/dates.ts';
import { withLang } from '../shared/paths.ts';
import { consentText, nextReminder, REMINDER_HOURS } from '../shared/reminders.ts';
import type { ReminderLink, ReminderState } from '../shared/types.ts';
import type { User } from './auth.ts';
import { isMock, type AppEnv } from './env.ts';
import { apiError, json, readJson } from './http.ts';
import { reminderEmail, type Email } from './reminder-email.ts';
import { hmac, secretFor, timingSafeEqual } from './session.ts';
import { getStore, type DueReminder } from './store.ts';

/**
 * Date reminders by email (plan: phase 2, "opt-in only, with proof of consent").
 *
 * The owner or a family member turns them on for themselves on the memorial page. A cron
 * trigger runs every hour; between 7 am and 9 pm Manila time it sends each due reminder
 * through Resend, up to 100 in one call, and marks them sent, so a failed hour is retried
 * the next. Every email has a signed stop link that needs no sign-in, and the one-click
 * unsubscribe headers mail apps show.
 */

const BATCH = 100;
// 12 rounds x 3 subrequests (due + Resend + mark) = 36 subrequests, safely within the
// Workers Free tier's 50-subrequest limit, while clearing up to 1,200/hr (16,800/day).
const BATCHES_PER_RUN = 12;

/** Sample-data mode keeps the emails it would have sent here, newest last. */
export const outbox: Email[] = [];

export async function signReminder(env: AppEnv, id: string): Promise<string | null> {
  const secret = secretFor(env);
  return secret ? (await hmac(secret, `reminder:${id}`)).slice(0, 32) : null;
}

async function signed(env: AppEnv, id: string, sig: string | null): Promise<boolean> {
  const expected = await signReminder(env, id);
  return expected !== null && sig !== null && timingSafeEqual(expected, sig);
}

/** GET /api/memorials/:slug/reminder */
export async function readReminder(env: AppEnv, user: User, slug: string): Promise<Response> {
  const state = await getStore(env).reminderFor(user.id, slug);
  return state ? json(state satisfies ReminderState) : apiError(404, 'not_found');
}

/** POST /api/memorials/:slug/reminder {on, lang}: the consent stored is the sentence the page shows. */
export async function setReminder(request: Request, env: AppEnv, user: User, slug: string): Promise<Response> {
  const body = await readJson(request);
  if (typeof body.on !== 'boolean') return apiError(422, 'bad_request');
  const lang = body.lang === 'fil' ? 'fil' : 'en';
  const store = getStore(env);
  const memorial = await store.getMemorial(slug, user.id);
  if (!memorial || 'private' in memorial) return apiError(404, 'not_found');
  const state = await store.setReminder(user, slug, body.on, lang, consentText(memorial.name));
  return state ? json(state satisfies ReminderState) : apiError(404, 'not_found');
}

/** GET /api/memorials/:slug/reminder/example: the email for the memorial's next date, as a page. */
export async function exampleEmail(request: Request, env: AppEnv, user: User, slug: string, lang: 'en' | 'fil'): Promise<Response> {
  const store = getStore(env);
  const memorial = await store.getMemorial(slug, user.id);
  if (!memorial || 'private' in memorial || !memorial.isFamily) return apiError(404, 'not_found');
  const next = nextReminder(memorial, manilaDay());
  if (!next) return apiError(404, 'no_dates');
  const site = new URL(request.url).origin;
  const email = reminderEmail({ name: memorial.name, slug, lang, kinds: next.kinds }, user.email, site, '#', null);
  return new Response(email.html, {
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'private, no-store',
      'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'",
    },
  });
}

/** GET /api/reminders/:id?s=: which memorial a stop link is for. */
export async function readStopLink(env: AppEnv, id: string, sig: string | null): Promise<Response> {
  if (!(await signed(env, id, sig))) return apiError(404, 'not_found');
  const info = await getStore(env).reminderInfo(id);
  return info ? json(info satisfies ReminderLink) : apiError(404, 'not_found');
}

/**
 * POST /api/reminders/:id/stop?s=: from the stop page, or straight from a mail app's
 * unsubscribe button (RFC 8058), which comes from no page of ours: the signature is the check.
 */
export async function stopFromLink(env: AppEnv, id: string, sig: string | null): Promise<Response> {
  if (!(await signed(env, id, sig))) return apiError(404, 'not_found');
  await getStore(env).stopReminder(id);
  // Stopping twice is fine: the link stays valid and says it is done.
  return json({ ok: true });
}

/** Sends through Resend's batch API. Sample-data mode keeps them in the outbox instead. */
async function sendBatch(env: AppEnv, emails: Email[], key: string): Promise<boolean> {
  if (isMock(env)) {
    outbox.push(...emails);
    outbox.splice(0, Math.max(0, outbox.length - 200));
    return true;
  }
  if (!env.RESEND_API_KEY || !env.EMAIL_FROM) {
    console.warn('Reminders are due but RESEND_API_KEY or EMAIL_FROM is not set; nothing sent.');
    return false;
  }
  let response: Response;
  try {
    response = await fetch('https://api.resend.com/emails/batch', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.RESEND_API_KEY}`,
        'Content-Type': 'application/json',
        // A retry of the same batch within 24 hours is not sent twice.
        'Idempotency-Key': key,
      },
      body: JSON.stringify(emails.map((email) => ({ from: env.EMAIL_FROM, ...email }))),
      signal: AbortSignal.timeout(10_000),
    });
  } catch (error) {
    console.error('Resend batch request failed', error);
    return false;
  }
  if (!response.ok) {
    console.error('Resend batch failed', response.status, (await response.text()).slice(0, 300));
    return false;
  }
  return true;
}

async function emailFor(env: AppEnv, reminder: DueReminder, site: string): Promise<Email | null> {
  const sig = await signReminder(env, reminder.id);
  if (!sig) return null;
  const query = `?s=${sig}`;
  const stopPage = `${site}${withLang(`/reminders/off/${reminder.id}`, reminder.lang)}${query}`;
  const stopPost = `${site}/api/reminders/${reminder.id}/stop${query}`;
  return reminderEmail(reminder, reminder.email, site, stopPage, stopPost);
}

export interface RunResult {
  day: string;
  sent: number;
  skipped?: 'outside_hours' | 'not_configured';
}

/**
 * The cron job. `force` skips the 7 am to 9 pm window (sample-data mode's "send now", tests).
 * site: the address in the emails, from SITE_URL (or the request, in sample-data mode).
 */
export async function runReminders(env: AppEnv, now: Date, site: string, force = false): Promise<RunResult> {
  const day = manilaDay(now);
  const hour = (now.getUTCHours() + 8) % 24;
  if (!force && (hour < REMINDER_HOURS.from || hour >= REMINDER_HOURS.until)) return { day, sent: 0, skipped: 'outside_hours' };
  if (!site || !secretFor(env)) return { day, sent: 0, skipped: 'not_configured' };

  const store = getStore(env);
  let sent = 0;
  for (let round = 0; round < BATCHES_PER_RUN; round++) {
    const due = await store.dueReminders(day, BATCH);
    if (due.length === 0) break;
    const emails = (await Promise.all(due.map((r) => emailFor(env, r, site)))).filter((e): e is Email => e !== null);
    const key = `alitaptap-reminders-${day}-${due[0]!.id}-${due.at(-1)!.id}-${due.length}`;
    if (!(await sendBatch(env, emails, key))) break;
    const ids = due.map((r) => r.id);
    try {
      sent += await store.markRemindersSent(ids, day);
    } catch (firstError) {
      // Resend already accepted the batch: retry marking once so the next hour won't resend.
      try {
        sent += await store.markRemindersSent(ids, day);
      } catch (secondError) {
        console.error('Reminders sent via Resend but failed to mark sent', { day, ids, firstError, secondError });
        break;
      }
    }
    if (due.length < BATCH) break;
  }
  if (sent > 0) console.log(`Reminders sent for ${day}: ${sent}`);
  return { day, sent };
}

/** The scheduled() handler's work. */
export async function scheduledReminders(env: AppEnv, scheduledTime: number): Promise<void> {
  const site = (env.SITE_URL ?? '').replace(/\/+$/, '');
  const result = await runReminders(env, new Date(scheduledTime), site);
  if (result.skipped === 'not_configured') console.warn('Reminders need SITE_URL and SESSION_SECRET; none sent.');
}

/** POST /api/dev/reminders {day?}: sample-data mode only, sends a day's reminders now into the outbox. */
export async function devRunReminders(request: Request, env: AppEnv): Promise<Response> {
  if (!isMock(env)) return apiError(404, 'not_found');
  const body = await readJson(request);
  const day = typeof body.day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.day) ? body.day : manilaDay();
  // Noon in Manila on that day.
  const result = await runReminders(env, new Date(`${day}T04:00:00Z`), new URL(request.url).origin, true);
  const emails = result.sent > 0 ? outbox.slice(-result.sent) : [];
  return json({ ...result, emails: emails.map(({ to, subject, text, headers }) => ({ to, subject, text, headers })) });
}
