import { describe, expect, it } from 'vitest';
import type { FamilyInvite, FamilyMember, InviteInfo, LightResult, MadeMemorial, Memorial, MessageResult, OfferingResult, OwnPet } from '../../shared/types.ts';
import { maskEmail } from '../../worker/family.ts';
import { Browser, memorialForm, ORIGIN } from './helpers.ts';

const PET = { name: 'Choco', species: 'dog', place: 'iloilo', visibility: 'family' };

async function setUp(pet: Record<string, unknown> = PET) {
  const owner = new Browser();
  await owner.signIn(`owner-${crypto.randomUUID().slice(0, 8)}@example.com`);
  const made = (await owner.call('/api/memorials', { method: 'POST', form: memorialForm(pet) })).body as MadeMemorial;
  return { owner, slug: made.slug };
}

const tokenOf = (invite: FamilyInvite) => invite.link.split('/invite/')[1]!;

describe('inviting family', () => {
  it('masks the address for everyone but the person invited', () => {
    expect(maskEmail('rosario@gmail.com')).toBe('r•••@gmail.com');
  });

  it('gives the owner a link that only the invited email can use', async () => {
    const { owner, slug } = await setUp();
    const tita = new Browser();
    await tita.signIn('tita.family@example.com');
    expect((await tita.call(`/api/memorials/${slug}`)).status).toBe(403);

    // Only the owner invites, with a real address that isn't their own.
    const ask = (browser: Browser, email: string, lang?: string) =>
      browser.call(`/api/memorials/${slug}/family`, { method: 'POST', json: { email, lang } });
    expect((await ask(tita, 'someone@example.com')).status).toBe(404);
    expect((await ask(new Browser(), 'someone@example.com')).status).toBe(401);
    expect((await ask(owner, 'not an email')).body).toMatchObject({ error: 'bad_email' });
    const made = await ask(owner, 'Tita.Family@Example.com');
    expect(made.status).toBe(201);
    const invite = made.body as FamilyInvite;
    expect(invite).toMatchObject({ email: 'tita.family@example.com' });
    expect(invite.link).toMatch(new RegExp(`^${ORIGIN}/invite/[A-Za-z0-9_-]{43}$`));
    expect(((await ask(owner, 'lola@example.com', 'fil')).body as FamilyInvite).link).toContain('/fil/invite/');
    expect(((await owner.call(`/api/memorials/${slug}/family`)).body as { members: FamilyMember[] }).members)
      .toMatchObject([{ email: 'tita.family@example.com', joined: false }, { email: 'lola@example.com', joined: false }]);
    expect((await tita.call(`/api/memorials/${slug}/family`)).status).toBe(404);

    // Opening the link: signed out, signed in as someone else, then as Tita.
    const token = tokenOf(invite);
    const read = async (browser: Browser) => (await browser.call(`/api/invites/${token}`)).body as InviteInfo;
    expect(await read(new Browser())).toMatchObject({ name: 'Choco', slug, email: 't•••@example.com', state: 'open', signedIn: false });
    const cousin = new Browser();
    await cousin.signIn('cousin@example.com');
    expect(await read(cousin)).toMatchObject({ state: 'wrong_email', signedIn: true, email: 't•••@example.com' });
    expect((await cousin.call(`/api/invites/${token}/accept`, { method: 'POST' })).body).toMatchObject({ error: 'wrong_email' });
    expect(await read(tita)).toMatchObject({ state: 'open', email: 'tita.family@example.com' });

    expect((await tita.call(`/api/invites/${token}/accept`, { method: 'POST' })).body).toEqual({ slug });
    expect(await read(tita)).toMatchObject({ state: 'joined' });
    expect((await tita.call(`/api/memorials/${slug}`)).body).toMatchObject({ name: 'Choco', isFamily: true, isOwner: false });
    expect(((await tita.call('/api/me/memorials')).body as OwnPet[]).find((p) => p.slug === slug)).toMatchObject({ role: 'family' });
    expect((await cousin.call(`/api/memorials/${slug}`)).status).toBe(403);

    // Owner and accepted family can light, offer and message on a family-only memorial; strangers cannot.
    expect(((await owner.call(`/api/memorials/${slug}/lights`, { method: 'POST', json: {} })).body as LightResult).lit).toBe(true);
    expect(((await tita.call(`/api/memorials/${slug}/offerings`, { method: 'POST', json: { kind: 'sampaguita' } })).body as OfferingResult).offered).toBe(true);
    expect(((await tita.call(`/api/memorials/${slug}/messages`, { method: 'POST', json: { text: 'Miss you, Choco.', name: 'Tita' } })).body as MessageResult).status).toBe('visible');
    expect((await cousin.call(`/api/memorials/${slug}/lights`, { method: 'POST', json: {} })).status).toBe(404);
    expect((await cousin.call(`/api/memorials/${slug}/reports`, { method: 'POST', json: { target: 'pet', reason: 'spam', details: '' } })).status).toBe(404);

    // Family don't change or delete it.
    expect((await tita.call(`/api/memorials/${slug}/delete`, { method: 'POST' })).status).toBe(404);

    // The owner takes Tita off again.
    const members = ((await owner.call(`/api/memorials/${slug}/family`)).body as { members: FamilyMember[] }).members;
    const id = members.find((m) => m.joined)!.id;
    expect((await tita.call(`/api/family/${id}/remove`, { method: 'POST' })).status).toBe(404);
    expect((await owner.call(`/api/family/${id}/remove`, { method: 'POST' })).status).toBe(200);
    expect((await tita.call(`/api/memorials/${slug}`)).status).toBe(403);
  });

  it('lets family hide messages and leave', async () => {
    const { owner, slug } = await setUp({ ...PET, visibility: 'public' });
    const invite = (await owner.call(`/api/memorials/${slug}/family`, { method: 'POST', json: { email: 'kuya@example.com' } })).body as FamilyInvite;
    const kuya = new Browser();
    await kuya.signIn('kuya@example.com');
    await kuya.call(`/api/invites/${tokenOf(invite)}/accept`, { method: 'POST' });

    const visitor = new Browser();
    await visitor.call('/api/session', { method: 'POST', json: { token: '' } });
    const posted = (await visitor.call(`/api/memorials/${slug}/messages`, { method: 'POST', json: { text: 'Not nice.', name: '' } })).body as MessageResult;
    expect((await kuya.call(`/api/messages/${posted.message!.id}/hide`, { method: 'POST' })).status).toBe(200);
    expect(((await visitor.call(`/api/memorials/${slug}`)).body as Memorial).messages).toEqual([]);

    expect((await kuya.call(`/api/memorials/${slug}/leave`, { method: 'POST' })).status).toBe(200);
    expect(((await kuya.call(`/api/memorials/${slug}`)).body as Memorial).isFamily).toBe(false);
    expect((await kuya.call(`/api/memorials/${slug}/leave`, { method: 'POST' })).status).toBe(404);
  });

  it('turns away the owner’s own address and links that were never made', async () => {
    const owner = new Browser();
    await owner.signIn('self-invite@example.com');
    const made = (await owner.call('/api/memorials', { method: 'POST', form: memorialForm(PET) })).body as MadeMemorial;
    const self = await owner.call(`/api/memorials/${made.slug}/family`, { method: 'POST', json: { email: 'self-invite@example.com' } });
    expect(self.body).toMatchObject({ error: 'self' });
    expect((await owner.call(`/api/invites/${'x'.repeat(43)}`)).status).toBe(404);
    expect((await owner.call('/api/invites/short')).status).toBe(404);
    expect((await owner.call(`/api/invites/${'x'.repeat(43)}/accept`, { method: 'POST' })).status).toBe(404);
  });
});
