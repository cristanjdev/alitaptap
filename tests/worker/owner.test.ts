import { describe, expect, it } from 'vitest';
import type {
  EditedMemorial,
  ExportedPet,
  Grove,
  MadeMemorial,
  Memorial,
  MessageResult,
  OwnPet,
} from '../../shared/types.ts';
import { base32Decode, base32Encode, checkTotp, totpAt } from '../../worker/totp.ts';
import { Browser, fullPhoto, jpeg, memorialForm, ORIGIN, PASSWORD } from './helpers.ts';

const PET = { name: 'Kulot', species: 'aspin', place: 'batanes', passed: '2026-12-07' };

/** The same form as making one, plus the photo instructions an edit carries. */
function editForm(
  pet: Record<string, unknown>,
  options: { photo?: 'keep' | 'replace' | 'remove'; files?: Partial<typeof fullPhoto>; sensitive?: boolean; dropCard?: boolean } = {},
): FormData {
  const form = memorialForm(pet, { ...options.files, sensitive: options.sensitive });
  if (options.photo) form.append('photo', options.photo);
  if (options.dropCard) form.append('dropCard', '1');
  return form;
}

async function make(owner: Browser, pet: Record<string, unknown> = PET, photo: Partial<typeof fullPhoto> = fullPhoto) {
  const made = await owner.call('/api/memorials', { method: 'POST', form: memorialForm(pet, photo) });
  expect(made.status).toBe(201);
  return made.body as MadeMemorial;
}

const read = async (browser: Browser, slug: string) => (await browser.call(`/api/memorials/${slug}`)).body as Memorial;

describe('authenticator codes (RFC 6238)', () => {
  // The RFC's SHA-1 test vectors, cut to the 6 digits authenticator apps show.
  const secret = base32Encode(new TextEncoder().encode('12345678901234567890'));

  it.each([
    [59, '287082'],
    [1111111109, '081804'],
    [1111111111, '050471'],
    [1234567890, '005924'],
    [2000000000, '279037'],
    [20000000000, '353130'],
  ])('at %i seconds the code is %s', async (seconds, code) => {
    expect(await totpAt(base32Decode(secret)!, Math.floor(seconds / 30))).toBe(code);
    expect(await checkTotp(secret, code, seconds * 1000)).toBe(true);
  });

  it('allows one step of clock drift either way, and no more', async () => {
    const at = 1111111109 * 1000;
    expect(await checkTotp(secret, '081804', at + 30_000)).toBe(true);
    expect(await checkTotp(secret, '081804', at - 30_000)).toBe(true);
    expect(await checkTotp(secret, '081804', at + 90_000)).toBe(false);
    expect(await checkTotp(secret, '81804', at)).toBe(false);
    expect(await checkTotp('not base32!', '081804', at)).toBe(false);
  });

  it('reads secrets the way apps write them', () => {
    expect(secret).toBe('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
    expect(base32Decode('gezd gnbv gy3t qojq gezd gnbv gy3t qojq')).toEqual(base32Decode(secret));
  });
});

describe('changing a memorial', () => {
  it('is for its owner alone', async () => {
    const owner = new Browser();
    await owner.signIn('owner1@example.com');
    const made = await make(owner);
    const stranger = new Browser();
    await stranger.signIn('stranger@example.com');

    const edit = (browser: Browser) => browser.call(`/api/memorials/${made.slug}/edit`, { method: 'POST', form: editForm({ ...PET, name: 'Mine' }) });
    expect((await edit(new Browser())).status).toBe(401);
    expect((await edit(stranger)).status).toBe(404);
    expect((await stranger.call(`/api/memorials/${made.slug}/delete`, { method: 'POST' })).status).toBe(404);
    expect(await read(stranger, made.slug)).toMatchObject({ name: 'Kulot', isOwner: false, isFamily: false });
    expect(await read(owner, made.slug)).toMatchObject({ isOwner: true, isFamily: true });
    // Only from our own pages.
    const elsewhere = await owner.call(`/api/memorials/${made.slug}/edit`, { method: 'POST', form: editForm(PET), origin: 'https://evil.example' });
    expect(elsewhere.status).toBe(403);
  });

  it('checks and screens the words again, and swaps the share card when the name changes', async () => {
    const owner = new Browser();
    await owner.signIn('owner2@example.com');
    const made = await make(owner);
    const before = await read(owner, made.slug);
    const oldCard = before.photo!.card!;

    const renamed = await owner.call(`/api/memorials/${made.slug}/edit`, {
      method: 'POST',
      form: editForm({ ...PET, name: 'Kulot Boy', story: 'Always at the gate.' }, { files: { card: jpeg(1200, 630) } }),
    });
    expect(renamed).toMatchObject({ status: 200, body: { slug: made.slug, status: 'published', photo: 'approved' } satisfies EditedMemorial });
    const after = await read(new Browser(), made.slug);
    expect(after).toMatchObject({ name: 'Kulot Boy', story: 'Always at the gate.' });
    expect(after.photo!.card).not.toBe(oldCard);
    expect(after.photo!.small).toBe(before.photo!.small);
    expect((await owner.call(oldCard)).status).toBe(404);
    expect((await owner.call(after.photo!.card!)).status).toBe(200);

    const invalid = await owner.call(`/api/memorials/${made.slug}/edit`, { method: 'POST', form: editForm({ ...PET, name: '' }) });
    expect(invalid).toMatchObject({ status: 422, body: { error: 'invalid', field: 'name', problem: 'required' } });

    // Words on the hold list take it back for review; kind words put it up again.
    const held = await owner.call(`/api/memorials/${made.slug}/edit`, { method: 'POST', form: editForm({ ...PET, story: 'Ang gago ng kapitbahay.' }) });
    expect(held.body).toMatchObject({ status: 'pending' });
    expect((await new Browser().call(`/api/memorials/${made.slug}`)).status).toBe(404);
    expect(await read(owner, made.slug)).toMatchObject({ pending: true, lantern: null });
    const kind = await owner.call(`/api/memorials/${made.slug}/edit`, { method: 'POST', form: editForm({ ...PET, story: 'Mahal ka namin.' }) });
    expect(kind.body).toMatchObject({ status: 'published' });
    expect(await read(new Browser(), made.slug)).toMatchObject({ pending: false, lantern: { place: 'batanes' } });
  });

  it('replaces, marks and removes the photo, deleting the old files', async () => {
    const owner = new Browser();
    await owner.signIn('owner3@example.com');
    const made = await make(owner);
    const first = (await read(owner, made.slug)).photo!;

    const replaced = await owner.call(`/api/memorials/${made.slug}/edit`, {
      method: 'POST',
      form: editForm(PET, { photo: 'replace', files: { small: jpeg(400, 400), large: jpeg(800, 800), card: jpeg(1200, 630) } }),
    });
    expect(replaced.body).toMatchObject({ photo: 'approved' });
    const second = (await read(owner, made.slug)).photo!;
    expect(second.small).not.toBe(first.small);
    for (const url of [first.small!, first.large!, first.card!]) expect((await owner.call(url)).status).toBe(404);

    // Sensitive: blurred, no share card, no photo on the lantern.
    const marked = await owner.call(`/api/memorials/${made.slug}/edit`, { method: 'POST', form: editForm(PET, { sensitive: true }) });
    expect(marked.status).toBe(200);
    expect((await read(new Browser(), made.slug)).photo).toMatchObject({ sensitive: true, card: null });
    expect((await owner.call(second.card!)).status).toBe(404);
    const memorial = await read(new Browser(), made.slug);
    const grove = (await owner.call(`/api/parks/batanes/groves/${memorial.lantern!.grove}`)).body as Grove;
    expect(grove.lanterns.find((l) => l.slug === made.slug)!.photo).toBeNull();

    const removed = await owner.call(`/api/memorials/${made.slug}/edit`, { method: 'POST', form: editForm(PET, { photo: 'remove' }) });
    expect(removed.body).toMatchObject({ photo: null });
    expect((await read(owner, made.slug)).photo).toBeNull();
    for (const url of [second.small!, second.large!]) expect((await owner.call(url)).status).toBe(404);

    // Photo files only come with photo=replace, and replace needs them.
    const stray = await owner.call(`/api/memorials/${made.slug}/edit`, { method: 'POST', form: editForm(PET, { files: fullPhoto }) });
    expect(stray.status).toBe(400);
    const empty = await owner.call(`/api/memorials/${made.slug}/edit`, { method: 'POST', form: editForm(PET, { photo: 'replace' }) });
    expect(empty).toMatchObject({ status: 422, body: { error: 'bad_photo', part: 'small', problem: 'missing' } });
  });
});

describe('deleting a memorial', () => {
  it('removes it, its lantern and its photo files for good', async () => {
    const owner = new Browser();
    await owner.signIn('owner4@example.com');
    const made = await make(owner, { ...PET, name: 'Gone Soon' });
    const memorial = await read(owner, made.slug);
    const grove = `/api/parks/batanes/groves/${memorial.lantern!.grove}`;
    expect(((await owner.call(grove)).body as Grove).lanterns.map((l) => l.slug)).toContain(made.slug);

    expect((await owner.call(`/api/memorials/${made.slug}/delete`, { method: 'POST' })).status).toBe(200);
    expect((await owner.call(`/api/memorials/${made.slug}`)).status).toBe(404);
    for (const url of [memorial.photo!.small!, memorial.photo!.large!, memorial.photo!.card!]) {
      expect((await owner.call(url)).status).toBe(404);
    }
    expect(((await owner.call(grove)).body as Grove).lanterns.map((l) => l.slug)).not.toContain(made.slug);
    expect(((await owner.call('/api/me/memorials')).body as OwnPet[]).map((p) => p.slug)).not.toContain(made.slug);
    expect((await owner.call(`/api/memorials/${made.slug}/delete`, { method: 'POST' })).status).toBe(404);
  });
});

describe('hiding a message and exporting', () => {
  it('lets the owner hide any message at once, and download everything', async () => {
    const owner = new Browser();
    await owner.signIn('owner5@example.com');
    const made = await make(owner, { ...PET, name: 'Mochi', story: 'Our first cat.' });

    const visitor = new Browser();
    await visitor.call('/api/session', { method: 'POST', json: { token: '' } });
    const posted = await visitor.call(`/api/memorials/${made.slug}/messages`, { method: 'POST', json: { text: 'Rest well, Mochi.', name: 'Tita' } });
    const message = (posted.body as MessageResult).message!;
    await visitor.call(`/api/memorials/${made.slug}/messages`, { method: 'POST', json: { text: 'Salamat sa lahat.', name: '' } });

    const stranger = new Browser();
    await stranger.signIn('stranger2@example.com');
    expect((await stranger.call(`/api/messages/${message.id}/hide`, { method: 'POST' })).status).toBe(404);
    expect((await new Browser().call(`/api/messages/${message.id}/hide`, { method: 'POST' })).status).toBe(401);
    expect((await owner.call(`/api/messages/${message.id}/hide`, { method: 'POST' })).status).toBe(200);
    const shown = await read(visitor, made.slug);
    expect(shown.messages.map((m) => m.text)).toEqual(['Salamat sa lahat.']);
    expect(shown.counts.messages).toBe(1);

    expect((await new Browser().call('/api/me/export')).status).toBe(401);
    const exported = await owner.call('/api/me/export');
    expect(exported.status).toBe(200);
    const data = exported.body as { account: { email: string }; memorials: ExportedPet[] };
    expect(data.account.email).toBe('owner5@example.com');
    const pet = data.memorials.find((p) => p.slug === made.slug)!;
    expect(pet).toMatchObject({ name: 'Mochi', story: 'Our first cat.', status: 'published' });
    expect(pet.photos[0]!.large).toMatch(new RegExp(`^${ORIGIN}/api/photos/p/`));
    expect(pet.messages.map((m) => [m.text, m.status])).toEqual([
      ['Rest well, Mochi.', 'hidden'],
      ['Salamat sa lahat.', 'visible'],
    ]);
    expect(JSON.stringify(data)).not.toMatch(/visitor/i);
  });
});

describe('deleting an account', () => {
  const remove = (browser: Browser, password: unknown) => browser.call('/api/me/delete', { method: 'POST', json: { password } });

  it('needs the password, then takes every memorial, photo and the sign-in with it', async () => {
    const owner = new Browser();
    await owner.signIn('goodbye@example.com');
    const first = await make(owner);
    const second = await make(owner, { ...PET, name: 'Isa Pa' });
    const photo = (await read(owner, first.slug)).photo!;
    const other = new Browser();
    await other.signIn('staying@example.com');
    const kept = await make(other);

    expect((await remove(new Browser(), PASSWORD)).status).toBe(401);
    for (const wrong of ['not my password', '', undefined]) {
      expect(await remove(owner, wrong)).toMatchObject({ status: 400, body: { error: 'bad_password' } });
    }
    expect((await owner.call(`/api/memorials/${first.slug}`)).status).toBe(200);

    expect(await remove(owner, PASSWORD)).toMatchObject({ status: 200, body: { ok: true } });
    expect((await owner.call('/api/me')).body).toEqual({ user: null });
    expect(owner.cookies.has('alt_u')).toBe(false);
    expect(owner.cookies.has('alt_in')).toBe(false);
    for (const slug of [first.slug, second.slug]) expect((await other.call(`/api/memorials/${slug}`)).status).toBe(404);
    expect((await other.call(photo.small!)).status).toBe(404);
    expect((await other.call(`/api/memorials/${kept.slug}`)).status).toBe(200);
    const back = await owner.call('/api/auth/sign-in', { method: 'POST', json: { email: 'goodbye@example.com', password: PASSWORD } });
    expect(back).toMatchObject({ status: 400, body: { error: 'bad_password' } });
  });

  it('leaves other people’s memorials: family access ends with the account', async () => {
    const owner = new Browser();
    await owner.signIn('host@example.com');
    const made = await make(owner, { ...PET, visibility: 'family' });
    const kin = new Browser();
    await kin.signIn('kin-leaving@example.com');
    const invite = (await owner.call(`/api/memorials/${made.slug}/family`, { method: 'POST', json: { email: 'kin-leaving@example.com' } })).body as { link: string };
    expect((await kin.call(`/api/invites/${invite.link.split('/invite/')[1]}/accept`, { method: 'POST' })).status).toBe(200);
    expect((await remove(kin, PASSWORD)).status).toBe(200);
    expect(((await owner.call(`/api/memorials/${made.slug}/family`)).body as { members: unknown[] }).members).toEqual([]);
    expect((await owner.call(`/api/memorials/${made.slug}`)).status).toBe(200);
  });

  it('is refused from another site', async () => {
    const owner = new Browser();
    await owner.signIn('elsewhere@example.com');
    const answer = await owner.call('/api/me/delete', { method: 'POST', json: { password: PASSWORD }, origin: 'https://evil.example' });
    expect(answer.status).toBe(403);
  });
});
