import { waitingIn } from '../../shared/admin.ts';
import type { ReviewQueue } from '../../shared/types.ts';
import { sendBatch, type Email } from '../../worker/email.ts';
import { isTestMode } from '../../worker/env.ts';
import type { AdminEnv } from './env.ts';
import { staffEmails } from './staff.ts';
import { getStaffStore } from './store.ts';

/**
 * Tells staff by email that something waits for review, so the 24-hour aim does not depend on
 * someone looking. The cron runs every hour. From 7 am to 9 pm Manila time it writes when
 * something arrived since the last run; the 7 am run covers the night, and also writes when
 * anything has waited past the aim. The email has counts only: no names, texts or photos.
 */

const HOUR = 3_600_000;
const FIRST_HOUR = 7;
/** The hour after the last run of the day. */
const END_HOUR = 21;
const TARGET_HOURS = 24;

export interface AlertResult {
  sent: number;
  skipped?: 'outside_hours' | 'not_configured' | 'nothing_new';
}

const manilaHour = (at: Date): number => (at.getUTCHours() + 8) % 24;

/** Whether a run has something to write about, and how many items are past the aim. */
export function checkWaits(since: string[], now: Date): { due: boolean; late: number } {
  const morning = manilaHour(now) === FIRST_HOUR;
  // Back to the last run: an hour ago, or last night's for the first of the day.
  const from = now.getTime() - (morning ? 24 - END_HOUR + FIRST_HOUR + 1 : 1) * HOUR;
  const times = since.map((at) => Date.parse(at));
  const late = times.filter((t) => t < now.getTime() - TARGET_HOURS * HOUR).length;
  return { due: times.some((t) => t >= from && t < now.getTime()) || (morning && late > 0), late };
}

export async function sendReviewAlert(env: AdminEnv, now: Date): Promise<AlertResult> {
  const hour = manilaHour(now);
  if (hour < FIRST_HOUR || hour >= END_HOUR) return { sent: 0, skipped: 'outside_hours' };
  const to = staffEmails(env);
  if (to.length === 0 || !env.ADMIN_URL || (!isTestMode(env) && (!env.RESEND_API_KEY || !env.EMAIL_FROM))) {
    return { sent: 0, skipped: 'not_configured' };
  }

  const queue = await getStaffStore(env).queue();
  const { due, late } = checkWaits([...queue.memorials, ...queue.photos, ...queue.messages].map((item) => item.since), now);
  if (!due) return { sent: 0, skipped: 'nothing_new' };

  const emails = to.map((address) => alertEmail(address, queue, late, env.ADMIN_URL!));
  const sent = await sendBatch(env, emails, `alitaptap-review-${now.toISOString().slice(0, 13)}`);
  return { sent: sent ? emails.length : 0 };
}

const some = (n: number, one: string): string => `${n} ${n === 1 ? one : `${one}s`}`;

function alertEmail(to: string, queue: ReviewQueue, late: number, adminUrl: string): Email {
  const total = waitingIn(queue);
  const subject = `${some(total, 'item')} waiting for review`;
  const kinds = [
    queue.memorials.length && some(queue.memorials.length, 'memorial'),
    queue.photos.length && some(queue.photos.length, 'photo'),
    queue.messages.length && some(queue.messages.length, 'message'),
  ].filter(Boolean).join(', ');
  const overdue = late > 0 ? ` ${late} past the ${TARGET_HOURS}-hour aim.` : '';
  const url = `${adminUrl.replace(/\/+$/, '')}/review`;
  const line = `${kinds}.${overdue}`;
  return {
    to,
    subject,
    text: `${subject}: ${line}\n\nOpen the review queue: ${url}\n\nAlitaptap admin`,
    html: `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"><title>${subject}</title></head>
<body style="margin:0;padding:24px;background:#f3f5f7;color:#1b2a31;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5">
<div style="max-width:480px;margin:0 auto;padding:24px;background:#ffffff;border-radius:10px">
<p style="margin:0 0 6px;font-size:18px;font-weight:bold">${subject}</p>
<p style="margin:0 0 20px;color:#55656e">${line}</p>
<p style="margin:0"><a href="${url}" style="display:inline-block;padding:10px 18px;background:#14505f;color:#ffffff;border-radius:7px;text-decoration:none;font-weight:bold">Open the review queue</a></p>
</div>
</body>
</html>`,
    headers: {},
  };
}
