import { describe, expect, it } from 'vitest';
import { addDays, fortiethDay } from '../../shared/dates.ts';
import { nextReminder, reminderKinds } from '../../shared/reminders.ts';
import type { FamilyInvite, MadeMemorial, ReminderLink, ReminderState, ReviewQueue } from '../../shared/types.ts';
import { handleApi } from '../../worker/api.ts';
import type { AppEnv } from '../../worker/env.ts';
import { reminderEmail } from '../../worker/reminder-email.ts';
import { runReminders } from '../../worker/reminders.ts';
import { Browser, ctx, env, memorialForm, ORIGIN, today } from './helpers.ts';
import { moderator } from './staff-helpers.ts';

type Sent = { to: string; subject: string; text: string; headers: Record<string, string> };
type Run = { day: string; sent: number; emails: Sent[] };

const PASSED = addDays(today, -10);
const FORTIETH = fortiethDay(PASSED);
const PET = {
  name: 'Kulot', species: 'cat', place: 'iloilo', visibility: 'public',
  born: '2015-06-01', passed: PASSED, markedDates: ['fortieth_day', 'birthday'],
};

async function setUp(email = `r-${crypto.randomUUID().slice(0, 8)}@example.com`) {
  const owner = new Browser();
  await owner.signIn(email);
  const made = (await owner.call('/api/memorials', { method: 'POST', form: memorialForm(PET) })).body as MadeMemorial;
  return { owner, slug: made.slug, email };
}

const run = async (browser: Browser, day: string) =>
  (await browser.call('/api/dev/reminders', { method: 'POST', json: { day } })).body as Run;

describe('reminder dates', () => {
  const pet = { born: '2015-06-01', passed: '2026-12-01', adopted: null, markedDates: ['fortieth_day', 'undas'] as const };

  it('sends Undas once, on 1 November, and finds the next date', () => {
    expect(reminderKinds({ ...pet, markedDates: ['undas'] }, '2027-11-01')).toEqual(['undas']);
    expect(reminderKinds({ ...pet, markedDates: ['undas'] }, '2027-11-02')).toEqual([]);
    expect(nextReminder({ ...pet, markedDates: [...pet.markedDates] }, '2026-12-02')).toEqual({ day: fortiethDay('2026-12-01'), kinds: ['fortieth_day'] });
    expect(nextReminder({ ...pet, markedDates: ['fortieth_day'] }, '2027-06-01')).toBeNull();
    expect(nextReminder({ ...pet, markedDates: [] }, '2027-06-01')).toBeNull();
  });

  it('words each date, escapes the name, and carries one-click unsubscribe headers', () => {
    const email = reminderEmail({ name: 'Mimi <3', slug: 'mimi-abc', lang: 'fil', kinds: ['birthday', 'undas'] },
      'a@example.com', 'https://alitaptap.example', 'https://alitaptap.example/fil/reminders/off/x?s=y', 'https://alitaptap.example/api/reminders/x/stop?s=y');
    expect(email.subject).toBe("Today is Mimi <3's birthday");
    expect(email.text).toContain('Undas begins today, a day to remember Mimi <3.');
    expect(email.text).toContain('Light a firefly for Mimi <3 with us: https://alitaptap.example/fil/m/mimi-abc');
    expect(email.html).toContain('Mimi &lt;3');
    expect(email.html).not.toContain('Mimi <3');
    expect(email.headers).toEqual({
      'List-Unsubscribe': '<https://alitaptap.example/api/reminders/x/stop?s=y>',
      'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
    });
  });
});

describe('email reminders', () => {
  it('are for the owner and family only, and record consent', async () => {
    const { owner, slug } = await setUp();
    expect((await new Browser().call(`/api/memorials/${slug}/reminder`)).status).toBe(401);
    const stranger = new Browser();
    await stranger.signIn('stranger.r@example.com');
    expect((await stranger.call(`/api/memorials/${slug}/reminder`)).status).toBe(404);
    expect((await stranger.call(`/api/memorials/${slug}/reminder`, { method: 'POST', json: { on: true } })).status).toBe(404);

    expect((await owner.call(`/api/memorials/${slug}/reminder`)).body).toEqual({ on: false } satisfies ReminderState);
    expect((await owner.call(`/api/memorials/${slug}/reminder`, { method: 'POST', json: { on: 'yes' } })).status).toBe(422);
    expect((await owner.call(`/api/memorials/${slug}/reminder`, { method: 'POST', json: { on: true, lang: 'en' } })).body).toEqual({ on: true });
    expect((await owner.call(`/api/memorials/${slug}/reminder`)).body).toEqual({ on: true });

    const data = (await owner.call('/api/me/export')).body as { reminders: { memorial: string; consentText: string }[] };
    expect(data.reminders).toEqual([expect.objectContaining({
      memorial: slug,
      consentText: "Email me on Kulot's marked dates, at the address I signed in with. I can stop anytime, from a link in every reminder.",
    })]);

    const example = await owner.call(`/api/memorials/${slug}/reminder/example`);
    expect(example.type).toContain('text/html');
    expect(new TextDecoder().decode(example.body as Uint8Array)).toContain("Today is Kulot&#39;s 40th day.");
    expect((await stranger.call(`/api/memorials/${slug}/reminder/example`)).status).toBe(404);
  });

  it('sends once on the date, and stops from the link with no sign-in', async () => {
    const { owner, slug, email } = await setUp();
    await owner.call(`/api/memorials/${slug}/reminder`, { method: 'POST', json: { on: true, lang: 'fil' } });

    expect((await run(owner, addDays(FORTIETH, -1))).emails.filter((e) => e.to === email)).toEqual([]);
    const sent = (await run(owner, FORTIETH)).emails.filter((e) => e.to === email);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ subject: "Today is Kulot's 40th day" });
    expect(sent[0]!.text).toContain(`/fil/m/${slug}`);
    expect(sent[0]!.headers['List-Unsubscribe-Post']).toBe('List-Unsubscribe=One-Click');
    expect((await run(owner, FORTIETH)).emails.filter((e) => e.to === email)).toEqual([]);

    const [, id, sig] = /\/fil\/reminders\/off\/([0-9a-f-]{36})\?s=([\w-]{32})/.exec(sent[0]!.text)!;
    expect((await new Browser().call(`/api/reminders/${id}?s=${sig}`)).body).toEqual({ slug, name: 'Kulot' } satisfies ReminderLink);
    expect((await new Browser().call(`/api/reminders/${id}?s=${'0'.repeat(32)}`)).status).toBe(404);
    expect((await new Browser().call(`/api/reminders/${id}/stop?s=${'0'.repeat(32)}`, { method: 'POST', origin: 'https://mail.example' })).status).toBe(404);

    // A mail app's one-click unsubscribe: another origin, no cookies.
    const stopped = await new Browser().call(`/api/reminders/${id}/stop?s=${sig}`, { method: 'POST', origin: 'https://mail.example' });
    expect(stopped.status).toBe(200);
    expect((await new Browser().call(`/api/reminders/${id}/stop?s=${sig}`, { method: 'POST' })).status).toBe(200);
    expect((await owner.call(`/api/memorials/${slug}/reminder`)).body).toEqual({ on: false });
    expect((await run(owner, '2027-06-01')).emails.filter((e) => e.to === email)).toEqual([]);
  });

  it('stop for family who leave', async () => {
    const { owner, slug } = await setUp();
    const invite = (await owner.call(`/api/memorials/${slug}/family`, { method: 'POST', json: { email: 'kin.r@example.com' } })).body as FamilyInvite;
    const kin = new Browser();
    await kin.signIn('kin.r@example.com');
    await kin.call(`/api/invites/${invite.link.split('/invite/')[1]}/accept`, { method: 'POST' });
    expect((await kin.call(`/api/memorials/${slug}/reminder`, { method: 'POST', json: { on: true } })).body).toEqual({ on: true });
    await kin.call(`/api/memorials/${slug}/leave`, { method: 'POST' });
    expect((await run(owner, FORTIETH)).emails.filter((e) => e.to === 'kin.r@example.com')).toEqual([]);
    expect((await kin.call(`/api/memorials/${slug}/reminder`)).status).toBe(404);
  });

  it('send only from 7 am to 9 pm in Manila, and only with an address for the links', async () => {
    expect(await runReminders(env, new Date('2026-12-11T20:00:00Z'), 'https://a.example')).toMatchObject({ sent: 0, skipped: 'outside_hours' });
    expect(await runReminders(env, new Date('2026-12-11T13:30:00Z'), 'https://a.example')).toMatchObject({ skipped: 'outside_hours' });
    expect(await runReminders(env, new Date('2026-12-11T02:00:00Z'), '')).toMatchObject({ skipped: 'not_configured' });
    expect((await runReminders(env, new Date('2026-12-11T02:00:00Z'), 'https://a.example')).skipped).toBeUndefined();
  });

  it('do not send for hidden memorials, and rate-limit the one-click stop endpoint', async () => {
    const { owner, slug, email } = await setUp();
    await owner.call(`/api/memorials/${slug}/reminder`, { method: 'POST', json: { on: true } });

    const visitor = new Browser();
    await visitor.call('/api/session', { method: 'POST', json: { token: '' } });
    await visitor.call(`/api/memorials/${slug}/reports`, { method: 'POST', json: { target: 'pet', reason: 'false_info', details: '' } });

    const admin = await moderator();
    const id = ((await admin.call('/api/review')).body as ReviewQueue).memorials.find((m) => m.slug === slug)!.id;
    expect((await admin.call('/api/review', { json: { target: 'pet', id, decision: 'remove' } })).status).toBe(200);

    expect((await run(owner, FORTIETH)).emails.filter((e) => e.to === email)).toEqual([]);

    const limitedEnv = { ...env, WRITE_LIMITER: { limit: async () => ({ success: false }) } } as unknown as AppEnv;
    const response = await handleApi(
      new Request(`${ORIGIN}/api/reminders/00000000-0000-4000-8000-000000000001/stop?s=${'a'.repeat(32)}`, {
        method: 'POST',
        headers: { 'CF-Connecting-IP': '203.0.113.9' },
      }),
      limitedEnv,
      ctx,
    );
    expect(response.status).toBe(429);
  });
});
