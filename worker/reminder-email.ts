import { memorialPath } from '../shared/paths.ts';
import type { DateKind } from '../shared/types.ts';

/**
 * The reminder email: what day it is, a ready-made invite to paste into Messenger (plan: "a
 * reminder and a ready-made invite to share"), and a link to stop. English only for now:
 * Filipino subscribers get English until a native speaker writes the Filipino version.
 */

export interface ReminderEmailInput {
  name: string;
  slug: string;
  lang: 'en' | 'fil';
  kinds: DateKind[];
}

export interface Email {
  to: string;
  subject: string;
  text: string;
  html: string;
  headers: Record<string, string>;
}

const SENTENCES: Record<DateKind, (name: string) => string> = {
  ninth_night: (name) => `Today is ${name}'s 9th night.`,
  fortieth_day: (name) => `Today is ${name}'s 40th day.`,
  first_year: (name) => `Today is one year of remembering ${name}: babang luksa.`,
  passing_day: (name) => `Today is the day ${name} left, remembered again this year.`,
  birthday: (name) => `Today is ${name}'s birthday.`,
  adoption_day: (name) => `Today is the day ${name} came home.`,
  undas: (name) => `Undas begins today, a day to remember ${name}.`,
};

const escapeHtml = (text: string): string =>
  text.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/**
 * site: the site's origin. stopPage: the page a person opens to stop (in the text). stopPost:
 * the one-click address mail apps call (RFC 8058); null in a preview, which has no headers.
 */
export function reminderEmail(input: ReminderEmailInput, to: string, site: string, stopPage: string, stopPost: string | null): Email {
  const { name, kinds } = input;
  const url = `${site}${memorialPath(input.slug, input.lang)}`;
  const sentences = kinds.map((kind) => SENTENCES[kind](name));
  const subject = sentences[0]!.replace(/\.$/, '');
  const invite = `${sentences[0]} Light a firefly for ${name} with us: ${url}`;

  const text = [
    sentences.join(' '),
    '',
    `Light a firefly for ${name}, and invite the people who loved ${name} too. A message you can copy into Messenger:`,
    '',
    invite,
    '',
    `Open ${name}'s memorial: ${url}`,
    '',
    '--',
    'Alitaptap · a free pet memorial website for the Philippines',
    `You get this because you turned on reminders for ${name}. Stop them: ${stopPage}`,
  ].join('\n');

  const e = escapeHtml;
  const html = `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"><title>${e(subject)}</title></head>
<body style="margin:0;padding:24px;background:#fbf8f2;color:#3a2e28;font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:1.5">
<div style="max-width:520px;margin:0 auto">
<p style="margin:0 0 20px;padding-bottom:14px;border-bottom:1px solid #e6dccb;font-family:Georgia,serif;font-size:22px;font-weight:bold;color:#143d4c"><span style="color:#e0a82e">&#10022;</span> Alitaptap</p>
<p style="font-size:20px;font-weight:bold;margin:0 0 16px">${e(sentences.join(' '))}</p>
<p style="margin:0 0 12px">Light a firefly for ${e(name)}, and invite the people who loved ${e(name)} too. A message you can copy into Messenger:</p>
<p style="margin:0 0 20px;padding:12px 16px;background:#ffffff;border-left:4px solid #e0a82e;border-radius:8px">${e(invite)}</p>
<p style="margin:0 0 28px"><a href="${e(url)}" style="display:inline-block;padding:12px 20px;background:#f4c95d;color:#3a2e28;border-radius:999px;text-decoration:none;font-weight:bold">Open ${e(name)}'s memorial</a></p>
<p style="margin:0;font-size:13px;color:#5c4c43">Alitaptap · a free pet memorial website for the Philippines<br>
You get this because you turned on reminders for ${e(name)}. <a href="${e(stopPage)}" style="color:#5c4c43">Stop these reminders</a></p>
</div>
</body>
</html>`;

  const headers: Record<string, string> = stopPost
    ? { 'List-Unsubscribe': `<${stopPost}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' }
    : {};
  return { to, subject, text, html, headers };
}
