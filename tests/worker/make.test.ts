import { describe, expect, it, vi } from 'vitest';
import { addDays } from '../../shared/dates.ts';
import type { Grove, MadeMemorial, Memorial, OwnPet, SearchResult } from '../../shared/types.ts';
import type { AppEnv } from '../../worker/env.ts';
import { moderateImage, moderateText } from '../../worker/moderation.ts';
import { cleanJpeg, MAX_UPLOAD_BYTES, readUploadForm } from '../../worker/photos.ts';
import { SupabaseError } from '../../worker/supabase-store.ts';
import { Browser, contains, env, fullPhoto, jpeg, memorialForm, ORIGIN, PASSWORD, today } from './helpers.ts';
import { testStore } from './support/test-stores.ts';

describe('photo files', () => {
  it('drops location and every other metadata block, and keeps the image', () => {
    const original = jpeg(1200, 1200);
    expect(contains(original, 'GPSLatitude')).toBe(true);
    const clean = cleanJpeg(original)!;
    expect(clean).toMatchObject({ width: 1200, height: 1200 });
    for (const text of ['Exif', 'GPSLatitude', 'xmpmeta', 'taken at home']) expect(contains(clean.bytes, text)).toBe(false);
    expect(contains(clean.bytes, 'JFIF')).toBe(true);
    // Still a well-formed JPEG, ending with the same image data.
    expect(cleanJpeg(clean.bytes)).toMatchObject({ width: 1200, height: 1200 });
    expect([...clean.bytes.slice(-9)]).toEqual([...original.slice(-9)]);
  });

  it('refuses anything that is not a JPEG', () => {
    expect(cleanJpeg(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBeNull();
    expect(cleanJpeg(new Uint8Array([0xff, 0xd8, 0xff, 0xd9]))).toBeNull();
    expect(cleanJpeg(jpeg(400, 400).slice(0, 30))).toBeNull();
  });

  it('refuses oversized multipart uploads even without a Content-Length header', async () => {
    const form = new FormData();
    form.append('extra', new Blob([new Uint8Array(MAX_UPLOAD_BYTES + 1)], { type: 'application/octet-stream' }), 'big.bin');
    const request = new Request(`${ORIGIN}/api/memorials`, { method: 'POST', body: form });
    expect(request.headers.get('Content-Length')).toBeNull();
    const result = await readUploadForm(request);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.response.status).toBe(413);
  });

  it('holds content when OPENAI_API_KEY is missing outside tests, but skips in test mode', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      expect(await moderateText(env, 'hello')).toBe('ok');
      expect(await moderateImage(env, jpeg(400, 400))).toBe('ok');
      const prodNoKey = { ...env, TEST_MODE: false, OPENAI_API_KEY: undefined } as unknown as AppEnv;
      expect(await moderateText(prodNoKey, 'hello')).toBe('unavailable');
      expect(await moderateImage(prodNoKey, jpeg(400, 400))).toBe('unavailable');
    } finally {
      errorSpy.mockRestore();
    }
  });
});

describe('signing in', () => {
  it('registers with a password and a one-time code, once', async () => {
    const browser = new Browser();
    const early = await browser.call('/api/auth/start', { method: 'POST', json: { email: 'ana@example.com' } });
    expect(early).toMatchObject({ status: 401, body: { error: 'session_required' } });

    await browser.call('/api/session', { method: 'POST', json: { token: '' } });
    expect((await browser.call('/api/auth/start', { method: 'POST', json: { email: 'not an email' } })).status).toBe(400);
    const sent = await browser.call('/api/auth/start', { method: 'POST', json: { email: ' Ana@Example.com ' } });
    const code = (sent.body as { devCode: string }).devCode;
    expect(code).toMatch(/^\d{6}$/);

    const wrong = String((Number(code) + 1) % 1_000_000).padStart(6, '0');
    expect((await browser.call('/api/auth/verify', { method: 'POST', json: { email: 'ana@example.com', code: wrong, password: PASSWORD } })).status).toBe(400);
    // A password we refuse does not use the code up.
    for (const [password, problem] of [['short', 'too_short'], ['x'.repeat(73), 'too_long'], ['ana@example.com', 'is_email']]) {
      expect(await browser.call('/api/auth/verify', { method: 'POST', json: { email: 'ana@example.com', code, password } })).toMatchObject({
        status: 400, body: { error: 'weak_password', problem },
      });
    }
    const ok = await browser.call('/api/auth/verify', { method: 'POST', json: { email: 'ana@example.com', code, password: PASSWORD } });
    expect(ok).toMatchObject({ status: 200, body: { user: { email: 'ana@example.com' } } });
    expect([...browser.cookies.keys()].sort()).toEqual(['alt_in', 'alt_s', 'alt_u']);
    expect((await browser.call('/api/me')).body).toEqual({ user: { email: 'ana@example.com' } });

    const reused = await new Browser().call('/api/auth/verify', { method: 'POST', json: { email: 'ana@example.com', code, password: PASSWORD } });
    expect(reused.status).toBe(400);
  });

  it('signs in with the password alone from then on', async () => {
    const email = 'lina@example.com';
    await new Browser().signIn(email);

    const later = new Browser();
    const signIn = (address: string, password: string) => later.call('/api/auth/sign-in', { method: 'POST', json: { email: address, password } });
    expect(await signIn(email, PASSWORD)).toMatchObject({ status: 401, body: { error: 'session_required' } });
    await later.call('/api/session', { method: 'POST', json: { token: '' } });

    // A wrong password and an unknown email look the same.
    const wrong = await signIn(email, 'not the password');
    expect(wrong).toMatchObject({ status: 400, body: { error: 'bad_password' } });
    expect(await signIn('nobody@example.com', PASSWORD)).toEqual(wrong);
    expect(later.cookies.has('alt_u')).toBe(false);

    expect(await signIn(' Lina@Example.com ', PASSWORD)).toMatchObject({ status: 200, body: { user: { email } } });
    expect((await later.call('/api/me')).body).toEqual({ user: { email } });
  });

  it('replaces a forgotten password with a new code', async () => {
    const email = 'mara@example.com';
    const browser = new Browser();
    await browser.signIn(email);
    const sent = await browser.call('/api/auth/start', { method: 'POST', json: { email } });
    const { devCode: code } = sent.body as { devCode: string };
    const fresh = 'another good one';
    expect((await browser.call('/api/auth/verify', { method: 'POST', json: { email, code, password: fresh } })).status).toBe(200);
    expect((await browser.call('/api/auth/sign-in', { method: 'POST', json: { email, password: PASSWORD } })).status).toBe(400);
    expect((await browser.call('/api/auth/sign-in', { method: 'POST', json: { email, password: fresh } })).status).toBe(200);
  });

  it('cannot be forged', async () => {
    const browser = new Browser();
    await browser.signIn('ben@example.com');
    const [id, email64, expires] = browser.cookies.get('alt_u')!.split('.');
    browser.cookies.set('alt_u', `${id}.${email64}.${Number(expires) + 1000}.forged`);
    expect((await browser.call('/api/me')).body).toEqual({ user: null });
    // The page's hint cookie goes too, so the header stops offering "Your memorials".
    expect(browser.cookies.has('alt_in')).toBe(false);
  });

  it('signs out', async () => {
    const browser = new Browser();
    await browser.signIn('cora@example.com');
    expect((await browser.call('/api/auth/sign-out', { method: 'POST' })).status).toBe(204);
    expect(browser.cookies.has('alt_u')).toBe(false);
    expect((await browser.call('/api/me')).body).toEqual({ user: null });
  });
});

describe('making a memorial', () => {
  it('asks to sign in again, and signs out, when the database does not know the account', async () => {
    const owner = new Browser();
    await owner.signIn('gone@example.com');
    const spy = vi.spyOn(testStore, 'createMemorial').mockRejectedValueOnce(
      new SupabaseError('create_memorial', 403, '{"code":"42501","message":"unknown owner"}'),
    );
    try {
      const made = await owner.call('/api/memorials', { method: 'POST', form: memorialForm({ name: 'Kulot', species: 'aspin' }) });
      expect(made).toMatchObject({ status: 401, body: { error: 'sign_in_required' } });
      expect((await owner.call('/api/me')).body).toEqual({ user: null });
    } finally {
      spy.mockRestore();
    }
  });

  it('needs a signed-in owner and our own page', async () => {
    const stranger = new Browser();
    const form = memorialForm({ name: 'Kulot', species: 'aspin' });
    expect((await stranger.call('/api/memorials', { method: 'POST', form })).body).toMatchObject({ error: 'sign_in_required' });
    const owner = new Browser();
    await owner.signIn('dina@example.com');
    const foreign = await owner.call('/api/memorials', { method: 'POST', form: memorialForm({ name: 'Kulot', species: 'aspin' }), origin: 'https://evil.example' });
    expect(foreign.status).toBe(403);
    expect((await owner.call('/api/memorials', { method: 'POST', json: { name: 'Kulot', species: 'aspin' } })).status).toBe(415);
  });

  it('saves the memorial and its photo, hangs the lantern and serves the photo without metadata', async () => {
    const owner = new Browser();
    await owner.signIn('ella@example.com');
    const passed = addDays(today, -3);
    const form = memorialForm(
      { name: 'Kulot', species: 'aspin', place: 'batanes', passed, story: 'Laging nasa pintuan.', markedDates: ['ninth_night', 'birthday'] },
      fullPhoto,
    );
    const made = await owner.call('/api/memorials', { method: 'POST', form });
    expect(made.status).toBe(201);
    const result = made.body as MadeMemorial;
    expect(result).toMatchObject({ status: 'published', photo: 'approved' });
    expect(result.slug).toMatch(/^kulot-[a-hj-km-np-z2-9]{8}$/);

    const visitor = new Browser();
    const memorial = (await visitor.call(`/api/memorials/${result.slug}`)).body as Memorial;
    expect(memorial).toMatchObject({
      name: 'Kulot',
      passed,
      // Birthday was asked for, but there is no birth date to mark it by.
      markedDates: ['ninth_night'],
      lantern: { place: 'batanes', grove: 0, slot: 0 },
      isFamily: false,
      pending: false,
    });
    expect(memorial.photo).toMatchObject({ sensitive: false, pending: false });
    expect(memorial.photo?.large).toMatch(/^\/api\/photos\/p\/[0-9a-f-]{36}\/l\.jpg$/);
    expect(memorial.photo?.card).toMatch(/\/c\.jpg$/);

    const photo = await visitor.call(memorial.photo!.large!);
    expect(photo.status).toBe(200);
    expect(photo.type).toBe('image/jpeg');
    const bytes = photo.body as Uint8Array;
    expect(contains(bytes, 'GPSLatitude')).toBe(false);
    expect(cleanJpeg(bytes)).toMatchObject({ width: 1200, height: 1200 });
    expect((await visitor.call('/api/photos/p/../secret.jpg')).status).toBe(404);

    const grove = (await visitor.call('/api/parks/batanes/groves/0')).body as Grove;
    expect(grove.lanterns).toEqual([expect.objectContaining({ slug: result.slug, photo: memorial.photo?.small })]);
    const found = (await visitor.call('/api/search?q=kulot')).body as SearchResult[];
    expect(found.map((r) => r.slug)).toContain(result.slug);

    const mine = (await owner.call('/api/me/memorials')).body as OwnPet[];
    expect(mine).toEqual([expect.objectContaining({ slug: result.slug, status: 'published', photo: memorial.photo?.small })]);
  });

  it('holds a memorial with words on the hold list for a moderator; only its owner sees it', async () => {
    const owner = new Browser();
    await owner.signIn('fe@example.com');
    const made = (await owner.call('/api/memorials', {
      method: 'POST',
      form: memorialForm({ name: 'Bruno', species: 'dog', place: 'cebu', story: 'Ang gago ng kapitbahay.' }),
    })).body as MadeMemorial;
    expect(made).toMatchObject({ status: 'pending', photo: null });

    expect((await new Browser().call(`/api/memorials/${made.slug}`)).status).toBe(404);
    const own = (await owner.call(`/api/memorials/${made.slug}`)).body as Memorial;
    expect(own).toMatchObject({ name: 'Bruno', pending: true, isFamily: true, lantern: null });
    expect((await owner.call('/api/me/memorials')).body).toEqual([expect.objectContaining({ slug: made.slug, status: 'pending' })]);
    // (The sample pets include another Bruno, so look for this one's link.)
    const found = (await new Browser().call('/api/search?q=bruno')).body as SearchResult[];
    expect(found.map((r) => r.slug)).not.toContain(made.slug);
  });

  it('keeps a sensitive photo out of the parks and out of link previews', async () => {
    const owner = new Browser();
    await owner.signIn('gina@example.com');
    const made = (await owner.call('/api/memorials', {
      method: 'POST',
      form: memorialForm({ name: 'Snow', species: 'puspin', place: 'abra' }, { ...fullPhoto, sensitive: true }),
    })).body as MadeMemorial;
    const memorial = (await new Browser().call(`/api/memorials/${made.slug}`)).body as Memorial;
    expect(memorial.photo).toMatchObject({ sensitive: true, card: null });
    const grove = (await new Browser().call('/api/parks/abra/groves/0')).body as Grove;
    expect(grove.lanterns.find((l) => l.slug === made.slug)?.photo).toBeNull();
    expect(((await owner.call('/api/me/memorials')).body as OwnPet[])[0]?.photo).toBeNull();
  });

  it('opens a family-only memorial for its owner alone', async () => {
    const owner = new Browser();
    await owner.signIn('hana@example.com');
    const made = (await owner.call('/api/memorials', {
      method: 'POST',
      form: memorialForm({ name: 'Ming', species: 'cat', visibility: 'family' }),
    })).body as MadeMemorial;
    expect((await new Browser().call(`/api/memorials/${made.slug}`)).body).toEqual({ error: 'private' });
    expect((await owner.call(`/api/memorials/${made.slug}`)).body).toMatchObject({ name: 'Ming', isFamily: true, lantern: null });
  });

  it('checks the form and the files', async () => {
    const owner = new Browser();
    await owner.signIn('ivy@example.com');
    const send = async (pet: Record<string, unknown>, photo: Parameters<typeof memorialForm>[1] = {}) =>
      (await owner.call('/api/memorials', { method: 'POST', form: memorialForm(pet, photo) })).body;

    expect(await send({ name: '  ', species: 'aspin' })).toMatchObject({ error: 'invalid', field: 'name', problem: 'required' });
    expect(await send({ name: 'Kiko', species: 'unicorn' })).toMatchObject({ field: 'species', problem: 'required' });
    expect(await send({ name: 'Kiko', species: 'dog', story: 'Visit kiko.example.com' })).toMatchObject({ field: 'story', problem: 'link' });
    expect(await send({ name: 'Kiko', species: 'dog', passed: addDays(today, 1) })).toMatchObject({ field: 'passed', problem: 'future' });
    expect(await send({ name: 'Kiko', species: 'dog', place: 'atlantis' })).toMatchObject({ field: 'place', problem: 'unknown' });

    const pet = { name: 'Kiko', species: 'dog' };
    expect(await send(pet, { ...fullPhoto, small: jpeg(300, 300) })).toMatchObject({ error: 'bad_photo', part: 'small', problem: 'wrong_size' });
    expect(await send(pet, { small: fullPhoto.small })).toMatchObject({ part: 'large', problem: 'missing' });
    expect(await send(pet, { ...fullPhoto, card: new Uint8Array([0x89, 0x50, 0x4e, 0x47]) })).toMatchObject({ part: 'card', problem: 'not_jpeg' });
    expect(await send(pet, { ...fullPhoto, large: jpeg(1200, 900) })).toMatchObject({ part: 'large', problem: 'wrong_size' });
    expect((await owner.call('/api/me/memorials')).body).toEqual([]);
  });

  it('stops an account at ten memorials a day', async () => {
    const owner = new Browser();
    await owner.signIn('joy@example.com');
    const statuses: number[] = [];
    for (let i = 0; i < 11; i++) {
      statuses.push((await owner.call('/api/memorials', { method: 'POST', form: memorialForm({ name: `Pet ${i}`, species: 'fish' }) })).status);
    }
    expect(statuses).toEqual([...new Array<number>(10).fill(201), 429]);
  });
});
