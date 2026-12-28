import { describe, expect, it } from 'vitest';
import type { AdminAccount, AdminAccountRow, AdminMemorial, AdminMemorialRow, AdminStats, AuditEntry, Page } from '../../shared/admin.ts';
import type { MadeMemorial, Memorial, MessageResult, OwnPet, ReviewQueue } from '../../shared/types.ts';
import type { AdminEnv } from '../../admin/worker/env.ts';
import { checkWaits, sendReviewAlert } from '../../admin/worker/review-alert.ts';
import { DEV_SUPERADMIN, DEV_TOTP_SECRET, STAFF_COOKIE } from '../../admin/worker/staff.ts';
import { outbox } from '../../worker/email.ts';
import { currentTotp } from '../../worker/totp.ts';
import { Browser, fullPhoto, memorialForm } from './helpers.ts';
import { DEV_PASSWORD } from '../../admin/worker/passwords.ts';
import { adminEnv, moderator, StaffBrowser, superadmin, TEST_PASSWORD } from './staff-helpers.ts';

const PET = { name: 'Kulot', species: 'aspin', place: 'batanes', passed: '2026-12-07' };

async function make(owner: Browser, pet: Record<string, unknown> = PET, photo: Partial<typeof fullPhoto> = fullPhoto) {
  const made = await owner.call('/api/memorials', { method: 'POST', form: memorialForm(pet, photo) });
  expect(made.status).toBe(201);
  return made.body as MadeMemorial;
}

async function owner(email: string): Promise<Browser> {
  const browser = new Browser();
  await browser.signIn(email);
  return browser;
}

const idOf = async (slug: string): Promise<string> => {
  const admin = await superadmin();
  const list = (await admin.call(`/api/memorials?q=${slug}`)).body as Page<AdminMemorialRow>;
  return list.items.find((m) => m.slug === slug)!.id;
};

const accountId = async (email: string): Promise<string> => {
  const admin = await superadmin();
  const list = (await admin.call(`/api/accounts?q=${encodeURIComponent(email)}`)).body as Page<AdminAccountRow>;
  expect(list.items).toHaveLength(1);
  return list.items[0]!.id;
};

const activity = async (query = ''): Promise<AuditEntry[]> =>
  ((await (await superadmin()).call(`/api/activity${query}`)).body as Page<AuditEntry>).items;

describe('staff sign-in', () => {
  const wrong = (code: string) => String((Number(code) + 500_000) % 1_000_000).padStart(6, '0');
  /** The code for the next 30-second step, which is still accepted (clock drift), so not a replay. */
  const nextTotp = async () => (await currentTotp(DEV_TOTP_SECRET, Date.now() + 30_000))!;

  it('answers every address the same, and emails codes to listed staff only', async () => {
    const browser = new StaffBrowser();
    const stranger = await browser.call('/api/auth/reset/start', { json: { email: 'someone@example.com' } });
    expect(stranger).toMatchObject({ status: 200, body: { sent: true } });
    expect(stranger.body).not.toHaveProperty('devCode');
    expect((await browser.call('/api/auth/reset/start', { json: { email: 'not an email' } })).status).toBe(400);
    const totp = (await currentTotp(DEV_TOTP_SECRET))!;
    expect(await browser.call('/api/auth/sign-in', { json: { email: 'someone@example.com', password: DEV_PASSWORD, totp } })).toMatchObject({
      status: 400,
      body: { error: 'bad_sign_in' },
    });
    expect((await browser.call('/api/auth/reset', { json: { email: 'someone@example.com', code: '123456', totp, password: TEST_PASSWORD } })).status).toBe(400);
  });

  it('sets a password with the email code and the authenticator code, then signs in with password and authenticator code', async () => {
    const email = 'second-admin@example.com';
    const env = { ...adminEnv, SUPERADMINS: `${email}:${DEV_TOTP_SECRET}` } as AdminEnv;
    const browser = new StaffBrowser();
    const totp = (await currentTotp(DEV_TOTP_SECRET))!;
    // No password yet: nothing signs in.
    expect((await browser.call('/api/auth/sign-in', { json: { email, password: TEST_PASSWORD, totp }, env })).status).toBe(400);
    expect((await browser.call('/api/auth/sign-in', { json: { email: DEV_SUPERADMIN, password: DEV_PASSWORD, totp }, env })).status).toBe(400);

    const sent = (await browser.call('/api/auth/reset/start', { json: { email }, env })).body as { devCode: string; devTotp: string };
    expect(sent.devTotp).toBe(totp);
    const reset = (password: string, code = sent.devCode, authenticator = totp) =>
      browser.call('/api/auth/reset', { json: { email, code, totp: authenticator, password }, env });
    expect((await reset('short')).body).toEqual({ error: 'weak_password', problem: 'too_short' });
    expect((await reset('x'.repeat(73))).body).toEqual({ error: 'weak_password', problem: 'too_long' });
    expect((await reset('my second-admin password')).body).toEqual({ error: 'weak_password', problem: 'is_email' });
    expect((await reset(TEST_PASSWORD, sent.devCode, wrong(totp))).status).toBe(400);
    expect((await reset(TEST_PASSWORD, wrong(sent.devCode))).status).toBe(400);

    const set = await reset(TEST_PASSWORD);
    expect(set).toMatchObject({ status: 200, body: { staff: { email, role: 'superadmin' } } });
    const cookie = set.headers.get('Set-Cookie')!;
    expect(cookie).toContain(`${STAFF_COOKIE}=`);
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/SameSite=Strict/);

    // Signing in: the password and the authenticator code, both right, and that code used once.
    const next = await nextTotp();
    const signIn = (password: string, code: string) => new StaffBrowser().call('/api/auth/sign-in', { json: { email, password, totp: code }, env });
    expect(await signIn(TEST_PASSWORD, totp)).toMatchObject({ status: 400, body: { error: 'bad_sign_in' } }); // used to set the password
    expect((await signIn('wrong password here', next)).status).toBe(400);
    expect((await signIn(TEST_PASSWORD, wrong(next))).status).toBe(400);
    const again = new StaffBrowser();
    expect((await again.call('/api/auth/sign-in', { json: { email: ` ${email.toUpperCase()} `, password: TEST_PASSWORD, totp: next }, env })).status).toBe(200);
    expect((await signIn(TEST_PASSWORD, next)).status).toBe(400); // replayed

    expect((await again.call('/api/session', { env })).body).toMatchObject({ staff: { email, role: 'superadmin' } });
    // Taken off the list: the session stops working on the next request.
    expect((await again.call('/api/session')).body).toMatchObject({ staff: null });
    expect((await again.call('/api/stats')).status).toBe(401);
  });

  it('checks the password before asking for the code, without signing in or saying who is staff', async () => {
    const browser = new StaffBrowser();
    const first = (email: string, password: string, env = adminEnv) => browser.call('/api/auth/password', { json: { email, password }, env });
    const right = await first(DEV_SUPERADMIN, DEV_PASSWORD);
    expect(right).toMatchObject({ status: 200, body: { ok: true } });
    expect(right.headers.get('Set-Cookie')).toBeNull();
    expect((await browser.call('/api/stats')).status).toBe(401);

    const refused = { status: 400, body: { error: 'bad_password' } };
    expect(await first(DEV_SUPERADMIN, 'wrong password here')).toMatchObject(refused);
    expect(await first('someone@example.com', DEV_PASSWORD)).toMatchObject(refused);
    // The right password on an account that is not staff gets the same answer.
    const others = { ...adminEnv, SUPERADMINS: `other-admin@example.com:${DEV_TOTP_SECRET}` } as AdminEnv;
    expect(await first(DEV_SUPERADMIN, DEV_PASSWORD, others)).toMatchObject(refused);
  });

  it('never hands out an authenticator secret, not even for the password', async () => {
    const browser = new StaffBrowser();
    const json = { email: DEV_SUPERADMIN, password: DEV_PASSWORD, code: '000000' };
    for (const path of ['/api/auth/authenticator', '/api/auth/authenticator/start', '/api/auth/password']) {
      expect(JSON.stringify((await browser.call(path, { json })).body)).not.toContain(DEV_TOTP_SECRET);
    }
    expect((await browser.call('/api/auth/authenticator', { json })).status).not.toBe(200);
  });

  it('limits tries per step: a sign-in with a few slips goes through, guessing codes does not', async () => {
    const email = 'slow-typist@example.com';
    const used = new Map<string, number>();
    const env = {
      ...adminEnv,
      MODERATORS: `${email}:${DEV_TOTP_SECRET}`,
      AUTH_LIMITER: {
        limit: async ({ key }: { key: string }) => {
          used.set(key, (used.get(key) ?? 0) + 1);
          return { success: used.get(key)! <= 6 };
        },
      },
    } as unknown as AdminEnv;
    await new StaffBrowser().signIn(email, env); // sets TEST_PASSWORD
    const post = (path: string, more: Record<string, unknown>) => new StaffBrowser().call(`/api/auth/${path}`, { json: { email, password: TEST_PASSWORD, ...more }, env });

    expect((await post('password', { password: 'wrong password here' })).status).toBe(400);
    expect((await post('password', {})).status).toBe(200);
    const bad = wrong(await nextTotp());
    for (let i = 0; i < 6; i++) expect((await post('sign-in', { totp: bad })).status).toBe(400);
    expect(await post('sign-in', { totp: await nextTotp() })).toMatchObject({ status: 429, body: { error: 'slow_down' } });
    // Another address from the same network is held back too.
    expect((await new StaffBrowser().call('/api/auth/sign-in', { json: { email: 'x@example.com', password: 'y', totp: '000000' }, env })).status).toBe(429);
  });

  it('signs out, and records signing in, setting a password and signing out', async () => {
    const env = { ...adminEnv, SUPERADMINS: `${DEV_SUPERADMIN}:${DEV_TOTP_SECRET}`, MODERATORS: `leaving-mod@example.com:${DEV_TOTP_SECRET}` } as AdminEnv;
    const browser = new StaffBrowser();
    await browser.signIn('leaving-mod@example.com', env);
    expect((await browser.call('/api/session', { env })).body).toMatchObject({ staff: { role: 'moderator' } });
    expect((await browser.call('/api/auth/sign-out', { json: {}, env })).status).toBe(204);
    expect(browser.cookies.has(STAFF_COOKIE)).toBe(false);
    expect((await browser.call('/api/review', { env })).status).toBe(401);
    await superadmin();
    const log = await activity('?action=staff.');
    expect(log.map((a) => a.action)).toEqual(expect.arrayContaining(['staff.sign_in', 'staff.password_set', 'staff.sign_out']));
    expect(log.find((a) => a.action === 'staff.password_set')!.details).not.toHaveProperty('ip', '203.0.113.20');
    expect(JSON.stringify(log)).not.toContain(TEST_PASSWORD);
  });

  it('refuses changes from other sites and non-JSON bodies', async () => {
    const admin = await superadmin();
    expect((await admin.call('/api/parks/layout', { json: { layout: 'island' }, origin: 'https://evil.example' })).status).toBe(403);
    expect((await admin.call('/api/parks/layout', { json: { layout: 'island' }, origin: null })).status).toBe(403);
    expect((await admin.call('/api/parks/layout', { json: { layout: 'island' }, contentType: 'text/plain' })).status).toBe(415);
    expect((await admin.call('/api/stats', { method: 'DELETE' })).status).toBe(405);
  });

  it('has no sample sign-in, and no staff without the lists outside tests', async () => {
    const live = { ...adminEnv, TEST_MODE: false } as AdminEnv;
    // The old sample sign-in route is gone: like any unknown route, it asks for sign-in first.
    expect((await new StaffBrowser().call('/api/auth/sample')).status).toBe(401);
    // No lists in live mode: nobody is staff, and the answer is the same as for anyone.
    expect((await new StaffBrowser().call('/api/auth/reset/start', { json: { email: DEV_SUPERADMIN }, env: live })).body).toEqual({ sent: true });
  });
});

describe('roles', () => {
  it('give moderators the review queue and nothing else', async () => {
    const mod = await moderator();
    expect((await mod.call('/api/review')).status).toBe(200);
    for (const path of ['/api/stats', '/api/memorials', '/api/accounts', '/api/parks', '/api/activity']) {
      expect((await mod.call(path)).status, path).toBe(403);
    }
    expect((await mod.call('/api/memorials/00000000-0000-4000-8000-000000000001', { json: { status: 'hidden', reason: 'x' } })).status).toBe(403);
    expect((await mod.call('/api/accounts/00000000-0000-4000-8000-000000000001/reveal', { json: { reason: 'checking' } })).status).toBe(403);
  });

  it('give superadmins everything; strangers nothing', async () => {
    const admin = await superadmin();
    for (const path of ['/api/stats', '/api/memorials', '/api/accounts', '/api/parks', '/api/activity', '/api/review']) {
      expect((await admin.call(path)).status, path).toBe(200);
    }
    for (const path of ['/api/stats', '/api/review', '/api/photos/p/x/small.jpg']) {
      expect((await new StaffBrowser().call(path)).status, path).toBe(401);
    }
  });
});

describe('the overview', () => {
  it('counts memorials, accounts and activity, with daily series', async () => {
    const someone = await owner('stats-owner@example.com');
    await make(someone, { ...PET, name: 'Bilang' });
    const stats = (await (await superadmin()).call('/api/stats?days=14')).body as AdminStats;
    expect(stats.days).toHaveLength(14);
    for (const series of Object.values(stats.series)) expect(series).toHaveLength(14);
    expect(stats.series.memorials.at(-1)).toBeGreaterThanOrEqual(1);
    expect(stats.totals.memorials).toBeGreaterThanOrEqual(51);
    expect(stats.totals.accounts).toBeGreaterThanOrEqual(1);
    expect(stats.totals.parkLayout).toBe('province');
    expect(((await (await superadmin()).call('/api/stats?days=1000')).body as AdminStats).days).toHaveLength(90);
  });
});

describe('the review queue', () => {
  it('lists what screening held and what visitors reported, and records each decision', async () => {
    const someone = await owner('queue-owner@example.com');
    const held = await make(someone, { ...PET, name: 'Held Pet', story: 'Ang gago ng kapitbahay.' }, {});
    const open = await make(someone, { ...PET, name: 'Open Pet' });
    const openPhoto = ((await someone.call(`/api/memorials/${open.slug}`)).body as Memorial).photo!;

    const visitor = new Browser();
    await visitor.call('/api/session', { method: 'POST', json: { token: '' } });
    const heldMessage = await visitor.call(`/api/memorials/${open.slug}/messages`, { method: 'POST', json: { text: 'Gago ka.', name: '' } });
    expect((heldMessage.body as MessageResult).status).toBe('held');
    await visitor.call(`/api/memorials/${open.slug}/reports`, {
      method: 'POST',
      json: { target: 'photo', targetId: openPhoto.id, reason: 'upsetting', details: 'Too sad to see' },
    });

    const mod = await moderator();
    const queue = (await mod.call('/api/review')).body as ReviewQueue;
    const heldItem = queue.memorials.find((m) => m.slug === held.slug)!;
    expect(heldItem).toMatchObject({ held: true, story: 'Ang gago ng kapitbahay.', reports: [] });
    const photoItem = queue.photos.find((p) => p.id === openPhoto.id)!;
    expect(photoItem).toMatchObject({ held: false, slug: open.slug, reports: [{ reason: 'upsetting', details: 'Too sad to see' }] });
    expect(photoItem.large).toMatch(/^\/api\/photos\/p\//);
    // Staff see the photo on the admin app's own address.
    expect((await mod.call(photoItem.large)).status).toBe(200);
    const messageItem = queue.messages.find((m) => m.slug === open.slug)!;
    expect(messageItem).toMatchObject({ held: true, text: 'Gago ka.', holdReason: 'word_list' });

    const decide = (json: unknown) => mod.call('/api/review', { json });
    expect((await decide({ target: 'pet', id: heldItem.id, decision: 'sensitive' })).status).toBe(400);
    expect((await decide({ target: 'pet', id: 'not-an-id', decision: 'keep' })).status).toBe(400);
    expect((await decide({ target: 'pet', id: heldItem.id, decision: 'keep' })).status).toBe(200);
    expect((await new Browser().call(`/api/memorials/${held.slug}`)).body).toMatchObject({ pending: false, lantern: { place: 'batanes' } });
    expect((await decide({ target: 'message', id: messageItem.id, decision: 'remove' })).status).toBe(200);
    expect((await decide({ target: 'message', id: messageItem.id, decision: 'remove' })).status).toBe(404);
    expect((await decide({ target: 'photo', id: photoItem.id, decision: 'remove' })).status).toBe(200);
    expect(((await someone.call(`/api/memorials/${open.slug}`)).body as Memorial).photo).toBeNull();

    const after = (await mod.call('/api/review')).body as ReviewQueue;
    expect(after.memorials.map((m) => m.slug)).not.toContain(held.slug);
    expect(after.photos.map((p) => p.id)).not.toContain(photoItem.id);

    const log = await activity('?action=review.');
    expect(log.slice(0, 3).map((a) => [a.action, a.targetType, a.targetId, a.actor])).toEqual([
      ['review.remove', 'photo', photoItem.id, 'moderator@example.com'],
      ['review.remove', 'message', messageItem.id, 'moderator@example.com'],
      ['review.keep', 'pet', heldItem.id, 'moderator@example.com'],
    ]);
  });

  it('takes a reported memorial down: hidden from everyone but its owner', async () => {
    const someone = await owner('queue-owner2@example.com');
    const made = await make(someone, { ...PET, name: 'Reported Pet' });
    const visitor = new Browser();
    await visitor.call('/api/session', { method: 'POST', json: { token: '' } });
    await visitor.call(`/api/memorials/${made.slug}/reports`, { method: 'POST', json: { target: 'pet', reason: 'false_info', details: '' } });

    const mod = await moderator();
    const id = ((await mod.call('/api/review')).body as ReviewQueue).memorials.find((m) => m.slug === made.slug)!.id;
    expect((await mod.call('/api/review', { json: { target: 'pet', id, decision: 'remove' } })).status).toBe(200);
    expect((await new Browser().call(`/api/memorials/${made.slug}`)).status).toBe(404);
    expect((await someone.call(`/api/memorials/${made.slug}`)).body).toMatchObject({ hidden: true, lantern: null });
    expect(((await someone.call('/api/me/memorials')).body as OwnPet[]).find((p) => p.slug === made.slug)!.status).toBe('hidden');
  });
});

describe('photos and messages nobody reported', () => {
  it('can be blurred or removed by staff from the memorial, and never by strangers', async () => {
    const someone = await owner('unreported-owner@example.com');
    const made = await make(someone, { ...PET, name: 'Unreported Pet' });
    const visitor = new Browser();
    await visitor.call('/api/session', { method: 'POST', json: { token: '' } });
    await visitor.call(`/api/memorials/${made.slug}/messages`, { method: 'POST', json: { text: 'Good dog.', name: 'Ana' } });

    const admin = await superadmin();
    const path = `/api/memorials/${await idOf(made.slug)}`;
    const read = async () => (await admin.call(path)).body as AdminMemorial;
    const before = await read();
    expect(before.reports).toEqual([]);
    expect(before.photo).toMatchObject({ status: 'approved', sensitive: false });
    const message = before.messages.find((m) => m.text === 'Good dog.')!;
    expect(message.status).toBe('visible');

    expect((await new StaffBrowser().call('/api/review', { json: { target: 'message', id: message.id, decision: 'remove' } })).status).toBe(401);
    const decide = async (json: unknown) => (await admin.call('/api/review', { json })).status;
    expect(await decide({ target: 'message', id: message.id, decision: 'remove' })).toBe(200);
    expect(await decide({ target: 'photo', id: before.photo!.id, decision: 'sensitive' })).toBe(200);
    expect(await read()).toMatchObject({ photo: { sensitive: true }, counts: { messages: 0 } });
    expect(await decide({ target: 'photo', id: before.photo!.id, decision: 'remove' })).toBe(200);
    expect((await read()).photo).toBeNull();
    expect((await admin.call(before.photo!.large)).status).toBe(404);
  });
});

describe('telling staff that something waits', () => {
  const alert = (now: Date, env: AdminEnv = { ...adminEnv, ADMIN_URL: 'https://admin.example' }) => sendReviewAlert(env, now);
  /** The next time after `from` that it is this hour in Manila. */
  const nextAt = (hour: number, from: number) => {
    const at = new Date(from);
    at.setUTCHours((hour + 16) % 24, 10, 0, 0);
    while (at.getTime() <= from) at.setUTCDate(at.getUTCDate() + 1);
    return at;
  };

  it('counts what waits, for moderators too, and not for strangers', async () => {
    const mod = await moderator();
    const count = async () => ((await mod.call('/api/review/count')).body as { waiting: number }).waiting;
    const before = await count();
    const held = await make(await owner('count-owner@example.com'), { ...PET, name: 'Counted Pet', story: 'Ang gago ng kapitbahay.' }, {});
    expect(await count()).toBe(before + 1);
    await mod.call('/api/review', { json: { target: 'pet', id: await idOf(held.slug), decision: 'keep' } });
    expect(await count()).toBe(before);
    expect((await new StaffBrowser().call('/api/review/count')).status).toBe(401);
  });

  it('emails every staff member once, with counts and no names or texts', async () => {
    await make(await owner('alert-owner@example.com'), { ...PET, name: 'Secret Name', story: 'Ang gago ng kapitbahay.' }, {});
    // The 7 am run covers the night, whatever time the test runs at.
    const morning = nextAt(7, Date.now() + 24 * 3_600_000);
    outbox.length = 0;
    expect(await alert(morning)).toEqual({ sent: 2 });
    expect(outbox.map((e) => e.to)).toEqual(['admin@example.com', 'moderator@example.com']);
    expect(outbox[0]!.subject).toMatch(/^\d+ items? waiting for review$/);
    expect(outbox[0]!.text).toContain('https://admin.example/review');
    expect(outbox[0]!.text).toContain('past the 24-hour aim');
    expect(outbox[0]!.text + outbox[0]!.html).not.toMatch(/Secret Name|gago/);

    // Later that day nothing new came in, so nothing is sent again.
    expect(await alert(nextAt(8, morning.getTime()))).toEqual({ sent: 0, skipped: 'nothing_new' });
    expect(outbox).toHaveLength(2);
  });

  it('writes once for each new item: within the hour by day, at 7 am for the night', () => {
    const manila = (text: string) => new Date(`${text}+08:00`);
    const due = (since: string, now: string) => checkWaits([manila(since).toISOString()], manila(now)).due;
    expect(due('2026-12-10T11:30', '2026-12-10T12:10')).toBe(true);
    expect(due('2026-12-10T11:30', '2026-12-10T13:10')).toBe(false);
    // The last run of the day is at 20:10; what comes after it waits for the morning.
    expect(due('2026-12-10T20:09', '2026-12-10T20:10')).toBe(true);
    expect(due('2026-12-10T20:09', '2026-12-11T07:10')).toBe(false);
    expect(due('2026-12-10T20:10', '2026-12-11T07:10')).toBe(true);
    expect(due('2026-12-11T06:00', '2026-12-11T07:10')).toBe(true);
    expect(due('2026-12-11T06:00', '2026-12-11T08:10')).toBe(false);
    // Past the 24-hour aim: once each morning until it is decided.
    expect(checkWaits([manila('2026-12-09T10:00').toISOString()], manila('2026-12-11T07:10'))).toEqual({ due: true, late: 1 });
    expect(checkWaits([manila('2026-12-09T10:00').toISOString()], manila('2026-12-11T08:10'))).toEqual({ due: false, late: 1 });
  });

  it('stays quiet at night, and without a sender', async () => {
    expect(await alert(nextAt(22, Date.now()))).toEqual({ sent: 0, skipped: 'outside_hours' });
    const live = { ...adminEnv, TEST_MODE: false, ADMIN_URL: 'https://admin.example', SUPERADMINS: `a@example.com:${DEV_TOTP_SECRET}` } as AdminEnv;
    expect(await alert(nextAt(12, Date.now()), live)).toEqual({ sent: 0, skipped: 'not_configured' });
  });
});

describe('the memorials manager', () => {
  it('lists newest first a page at a time, with filters', async () => {
    const admin = await superadmin();
    const first = (await admin.call('/api/memorials')).body as Page<AdminMemorialRow>;
    expect(first.items).toHaveLength(50);
    expect(first.next).toBeTruthy();
    const second = (await admin.call(`/api/memorials?cursor=${first.next}`)).body as Page<AdminMemorialRow>;
    expect(second.items.length).toBeGreaterThan(0);
    expect(second.items.map((m) => m.id)).not.toContain(first.items[0]!.id);
    const all = [...first.items, ...second.items];
    expect(new Set(all.map((m) => m.id)).size).toBe(all.length);

    const bantay = (await admin.call('/api/memorials?q=bantay')).body as Page<AdminMemorialRow>;
    expect(bantay.items.map((m) => m.name)).toContain('Bantay');
    expect(((await admin.call('/api/memorials?place=cebu')).body as Page<AdminMemorialRow>).items.every((m) => m.place === 'cebu')).toBe(true);
    expect(((await admin.call('/api/memorials?status=hidden&visibility=public')).body as Page<AdminMemorialRow>).items.every((m) => m.status === 'hidden')).toBe(true);
    // A cursor that is not one of ours is ignored, not an error.
    expect((await admin.call('/api/memorials?cursor=garbage')).status).toBe(200);
  });

  it('shows one memorial with its owner masked, and takes it down with a reason', async () => {
    const someone = await owner('manager-owner@example.com');
    const made = await make(someone, { ...PET, name: 'Tala' });
    const admin = await superadmin();
    const id = await idOf(made.slug);

    const detail = (await admin.call(`/api/memorials/${id}`)).body as AdminMemorial;
    expect(detail).toMatchObject({ name: 'Tala', status: 'published', visibility: 'public', owner: { email: 'm•••@example.com', blocked: false } });
    expect(detail.photo!.small).toMatch(/^\/api\/photos\//);
    expect((await admin.call('/api/memorials/00000000-0000-4000-8000-000000000009')).status).toBe(404);

    expect((await admin.call(`/api/memorials/${id}`, { json: { status: 'hidden' } })).body).toMatchObject({ error: 'reason_required' });
    expect((await admin.call(`/api/memorials/${id}`, { json: { status: 'removed', reason: 'x' } })).status).toBe(400);
    expect((await admin.call(`/api/memorials/${id}`, { json: { status: 'hidden', reason: 'Copied from another site' } })).body).toEqual({ status: 'hidden', visibility: 'public' });
    expect((await new Browser().call(`/api/memorials/${made.slug}`)).status).toBe(404);
    expect((await admin.call(`/api/memorials/${id}`, { json: { status: 'published', visibility: 'unlisted' } })).body).toEqual({ status: 'published', visibility: 'unlisted' });
    expect((await new Browser().call(`/api/memorials/${made.slug}`)).body).toMatchObject({ name: 'Tala', lantern: null });

    const history = ((await admin.call(`/api/memorials/${id}`)).body as AdminMemorial).history;
    expect(history.map((h) => h.action)).toEqual(['memorial.update', 'memorial.update']);
    expect(history[1]!.details).toMatchObject({ reason: 'Copied from another site', before: { status: 'published' }, after: { status: 'hidden' } });
  });

  it('deletes a memorial and its photo files, with a reason', async () => {
    const someone = await owner('manager-owner2@example.com');
    const made = await make(someone, { ...PET, name: 'Wala' });
    const photo = ((await someone.call(`/api/memorials/${made.slug}`)).body as Memorial).photo!;
    const admin = await superadmin();
    const id = await idOf(made.slug);
    expect((await admin.call(`/api/memorials/${id}/delete`, { json: {} })).body).toMatchObject({ error: 'reason_required' });
    expect((await admin.call(`/api/memorials/${id}/delete`, { json: { reason: 'Owner asked by email' } })).status).toBe(200);
    expect((await someone.call(`/api/memorials/${made.slug}`)).status).toBe(404);
    expect((await someone.call(photo.small!)).status).toBe(404);
    expect((await admin.call(`/api/memorials/${id}/delete`, { json: { reason: 'again' } })).status).toBe(404);
    const [entry] = await activity(`?targetType=pet&targetId=${id}`);
    expect(entry).toMatchObject({ action: 'memorial.delete', actor: DEV_SUPERADMIN, details: { name: 'Wala', reason: 'Owner asked by email', photoFiles: 3 } });
  });
});

describe('the accounts manager', () => {
  it('lists accounts with masked addresses; the full address takes a recorded reason', async () => {
    const email = 'accounts-owner@example.com';
    const someone = await owner(email);
    await make(someone, { ...PET, name: 'Ari' });
    const admin = await superadmin();
    const list = (await admin.call(`/api/accounts?q=${email}`)).body as Page<AdminAccountRow>;
    expect(list.items).toEqual([expect.objectContaining({ email: 'a•••@example.com', blocked: false, memorials: 1 })]);
    expect(JSON.stringify(list)).not.toContain(email);
    const id = list.items[0]!.id;
    // Part of an address finds nothing, so a masked one can't be worked out bit by bit.
    for (const part of ['accounts-owner', '@example.com', email.slice(0, -1)]) {
      expect(((await admin.call(`/api/accounts?q=${encodeURIComponent(part)}`)).body as Page<AdminAccountRow>).items).toEqual([]);
    }
    expect(((await admin.call(`/api/accounts?q=${id}`)).body as Page<AdminAccountRow>).items).toHaveLength(1);

    const detail = (await admin.call(`/api/accounts/${id}`)).body as AdminAccount;
    expect(detail).toMatchObject({ email: 'a•••@example.com', blocked: null, memorials: [{ name: 'Ari' }] });
    expect((await admin.call(`/api/accounts/${id}/reveal`, { json: {} })).body).toMatchObject({ error: 'reason_required' });
    expect((await admin.call(`/api/accounts/${id}/reveal`, { json: { reason: 'Reply to their email' } })).body).toEqual({ email });
    const [entry] = await activity(`?targetType=account&targetId=${id}`);
    expect(entry).toMatchObject({ action: 'account.reveal_email', details: { reason: 'Reply to their email' } });
    expect(JSON.stringify(entry)).not.toContain(email);
  });

  it('blocks an account: no new, changed or shared memorials; download and delete still work', async () => {
    const email = 'blocked-owner@example.com';
    const someone = await owner(email);
    const made = await make(someone, { ...PET, name: 'Bawal' });
    const admin = await superadmin();
    const id = await accountId(email);

    expect((await admin.call(`/api/accounts/${id}/block`, { json: { blocked: true } })).body).toMatchObject({ error: 'reason_required' });
    expect((await admin.call(`/api/accounts/${id}/block`, { json: { blocked: true, reason: 'Spam memorials' } })).body).toEqual({ blocked: true });

    const again = await someone.call('/api/memorials', { method: 'POST', form: memorialForm({ ...PET, name: 'Isa pa' }) });
    expect(again).toMatchObject({ status: 403, body: { error: 'blocked' } });
    const edit = await someone.call(`/api/memorials/${made.slug}/edit`, { method: 'POST', form: memorialForm({ ...PET, name: 'Binago' }) });
    expect(edit).toMatchObject({ status: 403, body: { error: 'blocked' } });
    const invite = await someone.call(`/api/memorials/${made.slug}/family`, { method: 'POST', json: { email: 'kin@example.com' } });
    expect(invite).toMatchObject({ status: 403, body: { error: 'blocked' } });
    expect((await someone.call('/api/me/export')).status).toBe(200);
    expect(((await admin.call(`/api/accounts/${id}`)).body as AdminAccount).blocked).toMatchObject({ reason: 'Spam memorials' });

    expect((await admin.call(`/api/accounts/${id}/block`, { json: { blocked: false } })).body).toEqual({ blocked: false });
    expect((await someone.call('/api/memorials', { method: 'POST', form: memorialForm({ ...PET, name: 'Isa pa' }) })).status).toBe(201);
    expect((await activity(`?targetType=account&targetId=${id}`)).map((a) => a.action)).toEqual(['account.unblock', 'account.block']);
  });

  it('deletes an account with everything it made, but never the staff member’s own', async () => {
    const email = 'leaving-owner@example.com';
    const someone = await owner(email);
    const made = await make(someone, { ...PET, name: 'Paalam' });
    const admin = await superadmin();
    const id = await accountId(email);
    expect((await admin.call(`/api/accounts/${id}/delete`, { json: {} })).body).toMatchObject({ error: 'reason_required' });
    expect((await admin.call(`/api/accounts/${id}/delete`, { json: { reason: 'Asked to be forgotten' } })).body).toEqual({ ok: true, memorials: 1 });
    expect((await new Browser().call(`/api/memorials/${made.slug}`)).status).toBe(404);
    expect((await admin.call(`/api/accounts/${id}`)).status).toBe(404);
    expect(((await admin.call(`/api/accounts?q=${email}`)).body as Page<AdminAccountRow>).items).toEqual([]);

    const self = (await admin.call('/api/accounts?q=admin@example.com')).body as Page<AdminAccountRow>;
    expect((await admin.call(`/api/accounts/${self.items[0]!.id}/delete`, { json: { reason: 'oops' } })).body).toMatchObject({ error: 'not_yourself' });
    expect((await admin.call(`/api/accounts/${self.items[0]!.id}/block`, { json: { blocked: true, reason: 'oops' } })).body).toMatchObject({ error: 'not_yourself' });
  });
});

describe('the activity log', () => {
  it('lists newest first, a page at a time, and filters by action', async () => {
    const admin = await superadmin();
    for (let i = 0; i < 3; i++) {
      await admin.call('/api/parks/open', { json: { park: 'siquijor', open: i % 2 === 1 } });
    }
    await admin.call('/api/parks/open', { json: { park: 'siquijor', open: true } });
    const parks = await activity('?action=parks.');
    expect(parks.slice(0, 4).map((a) => a.action)).toEqual(['parks.open', 'parks.close', 'parks.open', 'parks.close']);
    expect(parks[0]).toMatchObject({ targetType: 'park', targetId: 'siquijor', actor: DEV_SUPERADMIN, role: 'superadmin' });

    const all = await activity();
    expect(all.map((a) => a.id)).toEqual(all.map((a) => a.id).toSorted((a, b) => b - a));
    expect((await admin.call('/api/activity?cursor=bad')).status).toBe(200);
  });
});
