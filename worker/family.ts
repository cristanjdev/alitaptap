import { withLang } from '../shared/paths.ts';
import type { FamilyInvite, InviteInfo } from '../shared/types.ts';
import { normalizeEmail, type User } from './auth.ts';
import type { AppEnv } from './env.ts';
import { apiError, json, readJson } from './http.ts';
import { getStore } from './store.ts';

/**
 * Inviting family (plan: family_members, "who can open a family-only memorial").
 *
 * The owner types a relative's email and gets a link to send them: the site sends no email
 * of its own. The link holds a random token; the database keeps only its SHA-256, and the
 * link works only for someone signed in with that email (their sign-in code proves the
 * address is theirs), for 14 days. Family open a family-only memorial, see it while it is
 * held, and hide messages. Only the owner changes or deletes it.
 */

const INVITE_DAYS = 14;
export const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

function newToken(): string {
  let binary = '';
  for (const byte of crypto.getRandomValues(new Uint8Array(32))) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export async function hashToken(token: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token)));
  return [...digest].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** "r•••@gmail.com": enough to know which address to sign in with, not enough to collect. */
export function maskEmail(email: string): string {
  const at = email.lastIndexOf('@');
  return `${email.slice(0, 1)}•••${email.slice(at)}`;
}

/** GET /api/memorials/:slug/family: who the owner invited, joined or waiting. */
export async function familyList(env: AppEnv, user: User, slug: string): Promise<Response> {
  const members = await getStore(env).familyFor(user.id, slug);
  return members ? json({ members }) : apiError(404, 'not_found');
}

/** POST /api/memorials/:slug/family {email, lang}: a new link to send (shown once). */
export async function inviteFamily(request: Request, env: AppEnv, user: User, slug: string): Promise<Response> {
  const body = await readJson(request);
  const email = normalizeEmail(body.email);
  if (!email) return apiError(422, 'bad_email');
  if (email === user.email) return apiError(422, 'self');
  const token = newToken();
  const expiresAt = new Date(Date.now() + INVITE_DAYS * 86_400_000).toISOString();
  const result = await getStore(env).inviteFamily(user.id, slug, email, await hashToken(token), expiresAt);
  if ('error' in result) return apiError(result.error === 'not_found' ? 404 : 422, result.error);
  const lang = body.lang === 'fil' ? 'fil' : 'en';
  const invite: FamilyInvite = {
    id: result.id,
    email,
    link: `${new URL(request.url).origin}${withLang(`/invite/${token}`, lang)}`,
    expiresAt,
  };
  return json(invite, { status: 201 });
}

/** POST /api/family/:id/remove: the owner takes someone off, or cancels an invitation. */
export async function removeFamily(env: AppEnv, user: User, id: string): Promise<Response> {
  return (await getStore(env).removeFamily(user.id, id)) ? json({ ok: true }) : apiError(404, 'not_found');
}

/** POST /api/memorials/:slug/leave: a family member leaves. */
export async function leaveFamily(env: AppEnv, user: User, slug: string): Promise<Response> {
  return (await getStore(env).leaveFamily(user.id, slug)) ? json({ ok: true }) : apiError(404, 'not_found');
}

/** GET /api/invites/:token: what the invitation page shows. */
export async function readInvite(env: AppEnv, user: User | null, token: string): Promise<Response> {
  const stored = await getStore(env).inviteInfo(await hashToken(token));
  if (!stored) return apiError(404, 'not_found');
  const theirs = user !== null && user.email === stored.email;
  const state: InviteInfo['state'] = stored.joined
    ? 'joined'
    : stored.expired
      ? 'expired'
      : user && !theirs
        ? 'wrong_email'
        : 'open';
  const info: InviteInfo = {
    slug: stored.slug,
    name: stored.name,
    species: stored.species,
    email: theirs ? stored.email : maskEmail(stored.email),
    state,
    signedIn: user !== null,
  };
  return json(info);
}

/** POST /api/invites/:token/accept: joins the family, signed in with the invited email. */
export async function acceptInvite(env: AppEnv, user: User, token: string): Promise<Response> {
  const result = await getStore(env).acceptInvite(await hashToken(token), user.id, user.email);
  if ('error' in result) {
    const status = result.error === 'not_found' ? 404 : result.error === 'expired' ? 410 : 403;
    return apiError(status, result.error);
  }
  return json(result);
}
