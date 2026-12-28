import { can, REASON_MAX, waitingIn, type Area, type Page } from '../../shared/admin.ts';
import { isParkCode, PARK_LAYOUTS, type ParkLayout } from '../../shared/places.ts';
import { REPORT_TARGETS, REVIEW_DECISIONS, type ReportTarget, type ReviewDecision, type ReviewQueue, type Visibility } from '../../shared/types.ts';
import { checkEmailCode, normalizeEmail, sendEmailCode } from '../../worker/auth.ts';
import { isTestMode, photoUrl } from '../../worker/env.ts';
import { apiError, clientIp, json, readJson } from '../../worker/http.ts';
import { deleteKeys, servePhoto } from '../../worker/photos.ts';
import { currentTotp, matchTotp } from '../../worker/totp.ts';
import type { AdminEnv } from './env.ts';
import { checkPassword, passwordProblem, setPassword } from './passwords.ts';
import { clearCookie, DEV_TOTP_SECRET, getStaff, sessionCookie, staffEntry, type Actor } from './staff.ts';
import { getStaffStore, type Cursor, type MemorialChange } from './store.ts';

/**
 * The admin app's API. Every route but sign-in needs a staff session, and each one checks
 * the role against PERMISSIONS (shared/admin.ts): moderators get the review queue only.
 * Changes need a same-origin JSON POST, so another site cannot make a signed-in browser act.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const VISIBILITIES: readonly Visibility[] = ['public', 'unlisted', 'family'];
const STATUSES = ['pending', 'published', 'hidden'] as const;
const PAGE_SIZE = 50;
const NO_STORE = { 'Cache-Control': 'private, no-store' };

async function allow(limiter: RateLimit | undefined, key: string): Promise<boolean> {
  if (!limiter) return true;
  return (await limiter.limit({ key })).success;
}

async function hashKey(text: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
  return [...digest.slice(0, 12)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

const ok = (body: unknown, headers?: HeadersInit): Response => json(body, { headers: { ...NO_STORE, ...headers } });

/** A reason as typed: trimmed, at most REASON_MAX characters; null when empty. */
function reasonOf(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const text = value.trim();
  return text ? text.slice(0, REASON_MAX) : null;
}

const encodeCursor = (value: unknown): string => btoa(JSON.stringify(value)).replaceAll('=', '');

function decodeCursor<T>(text: string | null, check: (value: unknown) => value is T): T | null {
  if (!text) return null;
  try {
    const value: unknown = JSON.parse(atob(text));
    return check(value) ? value : null;
  } catch {
    return null;
  }
}

const isTimeCursor = (v: unknown): v is Cursor =>
  typeof v === 'object' && v !== null && typeof (v as Cursor).at === 'string' && !Number.isNaN(Date.parse((v as Cursor).at)) &&
  typeof (v as Cursor).id === 'string' && UUID.test((v as Cursor).id);
const isIdCursor = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) > 0;

function page<T, C>(raw: { items: T[]; next: C | null }): Page<T> {
  return { items: raw.items, next: raw.next === null ? null : encodeCursor(raw.next) };
}

function withPhotoUrls(env: AdminEnv, queue: ReviewQueue): ReviewQueue {
  const url = (key: string) => photoUrl(env, key) ?? key;
  return {
    memorials: queue.memorials.map((m) => ({ ...m, photo: m.photo && { small: url(m.photo.small), large: url(m.photo.large) } })),
    photos: queue.photos.map((p) => ({ ...p, small: url(p.small), large: url(p.large) })),
    messages: queue.messages,
  };
}

/** Deletes photo files the database let go of; a failure is logged, never shown as a failed change. */
async function purge(env: AdminEnv, keys: string[], what: string) {
  if (keys.length === 0) return;
  await deleteKeys(env, keys).catch((error: unknown) => console.error(`Photo files left behind after ${what}`, keys, error));
}

// ---------------------------------------------------------------------------------------
// Sign-in: password plus authenticator code. Setting or resetting the password: email code
// plus authenticator code. Every answer is the same for staff and strangers.
// ---------------------------------------------------------------------------------------

const sixDigits = (value: unknown): string => (typeof value === 'string' ? value.replace(/\s+/g, '') : '');

/** Counted per step, so the password step does not use up the tries of the code step. */
async function limited(request: Request, env: AdminEnv, kind: string, email: string): Promise<boolean> {
  return !(await allow(env.AUTH_LIMITER, `${kind}:${await hashKey(email)}`)) || !(await allow(env.AUTH_LIMITER, `${kind}:ip:${clientIp(request)}`));
}

async function startSession(request: Request, env: AdminEnv, actor: Actor, action: `staff.${string}`): Promise<Response> {
  const { cookie, expiresAt } = await sessionCookie(request, env, actor);
  await getStaffStore(env).record(actor, action, { ip: await hashKey(clientIp(request)) });
  return ok({ staff: { email: actor.email, role: actor.role, expiresAt } }, { 'Set-Cookie': cookie });
}

/**
 * POST /api/auth/password {email, password}: the sign-in page's first step, so a mistyped
 * password shows before the code is asked for. It grants nothing: signIn checks everything
 * again. A wrong password and an address that is not staff get the same answer, and the
 * password is checked before the list so the time taken does not tell them apart either.
 */
async function checkFirstStep(request: Request, env: AdminEnv): Promise<Response> {
  const body = await readJson(request);
  const email = normalizeEmail(body.email);
  const password = typeof body.password === 'string' ? body.password : '';
  if (!email || !password) return apiError(400, 'bad_password');
  if (await limited(request, env, 'password', email)) return apiError(429, 'slow_down');
  const user = await checkPassword(env, email, password);
  if (user === 'slow_down') return apiError(429, 'slow_down');
  if (user === 'unavailable') return apiError(502, 'auth_unavailable');
  if (user === 'bad_password' || !staffEntry(env, email)) return apiError(400, 'bad_password');
  return ok({ ok: true });
}

/** POST /api/auth/sign-in {email, password, totp}: both right, or no session. */
async function signIn(request: Request, env: AdminEnv): Promise<Response> {
  const body = await readJson(request);
  const email = normalizeEmail(body.email);
  const password = typeof body.password === 'string' ? body.password : '';
  const totp = sixDigits(body.totp);
  if (!email || !password || !/^\d{6}$/.test(totp)) return apiError(400, 'bad_sign_in');
  if (await limited(request, env, 'sign-in', email)) return apiError(429, 'slow_down');
  const entry = staffEntry(env, email);
  if (!entry) return apiError(400, 'bad_sign_in');
  // The authenticator code first: it costs nothing and needs no call to Supabase.
  const step = await matchTotp(entry.secret, totp);
  if (step === null) return apiError(400, 'bad_sign_in');
  const user = await checkPassword(env, email, password);
  if (user === 'slow_down') return apiError(429, 'slow_down');
  if (user === 'unavailable') return apiError(502, 'auth_unavailable');
  if (user === 'bad_password') return apiError(400, 'bad_sign_in');
  if (!(await getStaffStore(env).claimTotp(email, step))) return apiError(400, 'bad_sign_in');
  return startSession(request, env, { id: user.id, email, role: entry.role }, 'staff.sign_in');
}

/**
 * POST /api/auth/reset/start {email}: emails a code to listed staff only, for setting or
 * resetting the password. (The tests get the code back.)
 */
async function startReset(request: Request, env: AdminEnv): Promise<Response> {
  const email = normalizeEmail((await readJson(request)).email);
  if (!email) return apiError(400, 'bad_email');
  if (await limited(request, env, 'reset-start', email)) return apiError(429, 'slow_down');
  const entry = staffEntry(env, email);
  if (!entry) return ok({ sent: true });
  const sent = await sendEmailCode(env, email);
  if (sent === 'slow_down') return apiError(429, 'slow_down');
  if (sent === 'unavailable') return apiError(502, 'auth_unavailable');
  if (!isTestMode(env)) return ok({ sent: true });
  // Tests only: the code, and the authenticator code too for the test staff's shared secret.
  return ok({ sent: true, devCode: sent.devCode, ...(entry.secret === DEV_TOTP_SECRET ? { devTotp: await currentTotp(entry.secret) } : {}) });
}

/** POST /api/auth/reset {email, code, totp, password}: sets a new password and signs in. */
async function resetPassword(request: Request, env: AdminEnv): Promise<Response> {
  const body = await readJson(request);
  const email = normalizeEmail(body.email);
  const code = sixDigits(body.code);
  const totp = sixDigits(body.totp);
  const password = typeof body.password === 'string' ? body.password : '';
  if (!email || !/^\d{6}$/.test(code) || !/^\d{6}$/.test(totp)) return apiError(400, 'bad_code');
  const problem = passwordProblem(password, email);
  if (problem) return apiError(400, 'weak_password', { problem });
  if (await limited(request, env, 'reset', email)) return apiError(429, 'slow_down');
  const entry = staffEntry(env, email);
  if (!entry) return apiError(400, 'bad_code');
  const step = await matchTotp(entry.secret, totp);
  if (step === null) return apiError(400, 'bad_code');
  const user = await checkEmailCode(env, email, code);
  if (user === 'slow_down') return apiError(429, 'slow_down');
  if (user === 'unavailable') return apiError(502, 'auth_unavailable');
  if (user === 'bad_code') return apiError(400, 'bad_code');
  if (!(await getStaffStore(env).claimTotp(email, step))) return apiError(400, 'bad_code');
  const set = await setPassword(env, user.id, email, password);
  if (set === 'weak_password') return apiError(400, 'weak_password', { problem: 'rules' });
  if (set === 'unavailable') return apiError(502, 'auth_unavailable');
  return startSession(request, env, { id: user.id, email, role: entry.role }, 'staff.password_set');
}

// ---------------------------------------------------------------------------------------
// The routes
// ---------------------------------------------------------------------------------------

const MEMORIAL = /^\/api\/memorials\/([0-9a-f-]{36})(\/delete)?$/i;
const ACCOUNT = /^\/api\/accounts\/([0-9a-f-]{36})(\/reveal|\/block|\/delete)?$/i;

export async function handleAdminApi(request: Request, env: AdminEnv): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname;
  const method = request.method;

  if (method !== 'GET' && method !== 'POST') return apiError(405, 'method_not_allowed');
  if (method === 'POST') {
    // Same-origin JSON only: a form on another site can send neither.
    const origin = request.headers.get('Origin');
    if (origin !== url.origin) return apiError(403, 'bad_origin');
    if (!(request.headers.get('Content-Type') ?? '').startsWith('application/json')) return apiError(415, 'json_only');
  }

  if (path.startsWith('/api/photos/') && method === 'GET') {
    // Photos for the review queue and the managers. Staff only, never cached by the edge.
    if (!(await getStaff(request, env))) return apiError(401, 'sign_in_required');
    const response = await servePhoto(request, env, { waitUntil: () => undefined } as unknown as ExecutionContext, path.slice('/api/photos/'.length));
    const headers = new Headers(response.headers);
    headers.set('Cache-Control', 'private, no-store');
    return new Response(response.body, { status: response.status, headers });
  }

  if (path === '/api/auth/password' && method === 'POST') return checkFirstStep(request, env);
  if (path === '/api/auth/sign-in' && method === 'POST') return signIn(request, env);
  if (path === '/api/auth/reset/start' && method === 'POST') return startReset(request, env);
  if (path === '/api/auth/reset' && method === 'POST') return resetPassword(request, env);

  const staff = await getStaff(request, env);
  if (path === '/api/session' && method === 'GET') {
    return ok({ staff: staff && { email: staff.email, role: staff.role, expiresAt: staff.expiresAt }, siteUrl: env.SITE_URL });
  }
  if (path === '/api/auth/sign-out' && method === 'POST') {
    if (staff) await getStaffStore(env).record(staff, 'staff.sign_out');
    return new Response(null, { status: 204, headers: { 'Set-Cookie': clearCookie(request), ...NO_STORE } });
  }

  if (!staff) return apiError(401, 'sign_in_required');
  if (method === 'POST' && !(await allow(env.WRITE_LIMITER, `staff:${staff.id}`))) return apiError(429, 'slow_down');
  const store = getStaffStore(env);
  const need = (area: Area): Response | null => (can(staff.role, area) ? null : apiError(403, 'not_allowed'));
  const params = url.searchParams;

  // Overview
  if (path === '/api/stats' && method === 'GET') {
    const denied = need('overview');
    if (denied) return denied;
    const days = Number(params.get('days') ?? 30);
    return ok(await store.stats(Number.isFinite(days) ? Math.round(days) : 30));
  }

  // How many wait, for the number beside "Review queue"
  if (path === '/api/review/count' && method === 'GET') {
    const denied = need('review');
    if (denied) return denied;
    return ok({ waiting: waitingIn(await store.queue()) });
  }

  // Review queue: moderators too
  if (path === '/api/review') {
    const denied = need('review');
    if (denied) return denied;
    if (method === 'GET') return ok(withPhotoUrls(env, await store.queue()));
    const { target, id, decision } = await readJson(request);
    if (
      !REPORT_TARGETS.includes(target as ReportTarget) ||
      typeof id !== 'string' ||
      !UUID.test(id) ||
      !REVIEW_DECISIONS.includes(decision as ReviewDecision) ||
      (decision === 'sensitive' && target !== 'photo')
    ) {
      return apiError(400, 'bad_review');
    }
    const result = await store.decide(staff, target as ReportTarget, id.toLowerCase(), decision as ReviewDecision);
    if (result === 'not_found') return apiError(404, 'not_found');
    await purge(env, result.purge, 'a review');
    return ok({ ok: true });
  }

  // Parks
  if (path === '/api/parks' || path === '/api/parks/layout' || path === '/api/parks/open') {
    const denied = need('parks');
    if (denied) return denied;
    if (path === '/api/parks' && method === 'GET') return ok(await store.parks());
    if (path === '/api/parks/layout' && method === 'POST') {
      const { layout } = await readJson(request);
      if (!PARK_LAYOUTS.includes(layout as ParkLayout)) return apiError(400, 'bad_layout');
      await store.switchLayout(staff, layout as ParkLayout);
      return ok(await store.parks());
    }
    if (path === '/api/parks/open' && method === 'POST') {
      const { park, open } = await readJson(request);
      if (!isParkCode(park) || typeof open !== 'boolean') return apiError(400, 'bad_park');
      if (!(await store.openPark(staff, park, open))) return apiError(404, 'not_found');
      return ok(await store.parks());
    }
  }

  // Memorials
  if (path === '/api/memorials' && method === 'GET') {
    const denied = need('memorials');
    if (denied) return denied;
    const status = params.get('status');
    const visibility = params.get('visibility');
    const place = params.get('place');
    const raw = await store.memorials({
      query: params.get('q')?.trim().slice(0, 80) || null,
      status: STATUSES.includes(status as (typeof STATUSES)[number]) ? (status as (typeof STATUSES)[number]) : null,
      visibility: VISIBILITIES.includes(visibility as Visibility) ? (visibility as Visibility) : null,
      place: place && /^[a-z0-9-]{2,40}$/.test(place) ? place : null,
      before: decodeCursor(params.get('cursor'), isTimeCursor),
      limit: PAGE_SIZE,
    });
    return ok(page({ ...raw, items: raw.items.map((m) => ({ ...m, photo: m.photo && photoUrl(env, m.photo) })) }));
  }

  const memorial = path.match(MEMORIAL);
  if (memorial) {
    const denied = need('memorials');
    if (denied) return denied;
    const id = memorial[1]!.toLowerCase();
    if (!memorial[2] && method === 'GET') {
      const found = await store.memorial(id);
      if (!found) return apiError(404, 'not_found');
      const photo = found.photo && { ...found.photo, small: photoUrl(env, found.photo.small) ?? '', large: photoUrl(env, found.photo.large) ?? '' };
      return ok({ ...found, photo });
    }
    if (method !== 'POST') return apiError(405, 'method_not_allowed');
    const body = await readJson(request);
    const reason = reasonOf(body.reason);
    if (memorial[2]) {
      if (!reason) return apiError(400, 'reason_required');
      const result = await store.removeMemorial(staff, id, reason);
      if (!result) return apiError(404, 'not_found');
      await purge(env, result.purge, 'deleting a memorial');
      return ok({ ok: true });
    }
    const change: MemorialChange = {};
    if (body.status !== undefined) {
      if (body.status !== 'published' && body.status !== 'hidden') return apiError(400, 'bad_change');
      change.status = body.status;
    }
    if (body.visibility !== undefined) {
      if (!VISIBILITIES.includes(body.visibility as Visibility)) return apiError(400, 'bad_change');
      change.visibility = body.visibility as Visibility;
    }
    if (!change.status && !change.visibility) return apiError(400, 'bad_change');
    if (change.status === 'hidden' && !reason) return apiError(400, 'reason_required');
    const result = await store.changeMemorial(staff, id, change, reason);
    return result ? ok(result) : apiError(404, 'not_found');
  }

  // Accounts
  if (path === '/api/accounts' && method === 'GET') {
    const denied = need('accounts');
    if (denied) return denied;
    const blocked = params.get('blocked');
    return ok(page(await store.accounts({
      query: params.get('q')?.trim().toLowerCase().slice(0, 120) || null,
      blocked: blocked === 'yes' ? true : blocked === 'no' ? false : null,
      before: decodeCursor(params.get('cursor'), isTimeCursor),
      limit: PAGE_SIZE,
    })));
  }

  const account = path.match(ACCOUNT);
  if (account) {
    const denied = need('accounts');
    if (denied) return denied;
    const id = account[1]!.toLowerCase();
    const action = account[2];
    if (!action && method === 'GET') {
      const found = await store.account(id);
      return found ? ok(found) : apiError(404, 'not_found');
    }
    if (method !== 'POST' || !action) return apiError(405, 'method_not_allowed');
    const body = await readJson(request);
    const reason = reasonOf(body.reason);
    if (action === '/reveal') {
      if (!reason || reason.length < 3) return apiError(400, 'reason_required');
      const email = await store.revealEmail(staff, id, reason);
      return email ? ok({ email }) : apiError(404, 'not_found');
    }
    if (action === '/block') {
      if (typeof body.blocked !== 'boolean') return apiError(400, 'bad_change');
      if (body.blocked && !reason) return apiError(400, 'reason_required');
      if (id === staff.id) return apiError(400, 'not_yourself');
      return (await store.setBlocked(staff, id, body.blocked, reason)) ? ok({ blocked: body.blocked }) : apiError(404, 'not_found');
    }
    // /delete
    if (!reason) return apiError(400, 'reason_required');
    if (id === staff.id) return apiError(400, 'not_yourself');
    const result = await store.removeAccount(staff, id, reason);
    if (!result) return apiError(404, 'not_found');
    await purge(env, result.purge, 'deleting an account');
    try {
      await store.deleteSignIn(id);
    } catch (error) {
      // The data is gone; the sign-in is not. Trying again finishes it.
      console.error('Account data deleted but the sign-in remains', id, error);
      return apiError(502, 'sign_in_left');
    }
    return ok({ ok: true, memorials: result.memorials });
  }

  // Activity log
  if (path === '/api/activity' && method === 'GET') {
    const denied = need('activity');
    if (denied) return denied;
    const action = params.get('action');
    const targetType = params.get('targetType');
    const targetId = params.get('targetId');
    return ok(page(await store.activity({
      action: action && /^[a-z_.]{2,40}$/.test(action) ? action : null,
      targetType: targetType && /^[a-z]{2,20}$/.test(targetType) ? targetType : null,
      targetId: targetId && /^[A-Za-z0-9_-]{1,64}$/.test(targetId) ? targetId : null,
      before: decodeCursor(params.get('cursor'), isIdCursor),
      limit: PAGE_SIZE,
    })));
  }

  return apiError(404, 'not_found');
}
