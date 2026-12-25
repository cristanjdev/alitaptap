import { SLUG_PATTERN } from '../shared/paths.ts';
import { isParkCode } from '../shared/places.ts';
import { normalizeText, screenMessage } from '../shared/screening.ts';
import {
  OFFERINGS,
  REPORT_REASONS,
  REPORT_TARGETS,
  type Grove,
  type Memorial,
  type MessageResult,
  type OfferingKind,
  type ReportReason,
  type ReportTarget,
} from '../shared/types.ts';
import { clearSignIn, getUser, hasUserCookie, normalizeEmail, passwordSignIn, signOut, startSignIn, verifySignIn } from './auth.ts';
import { isTestMode, photoUrl, type AppEnv } from './env.ts';
import { apiError, clientIp, isSameOrigin, json, readJson } from './http.ts';
import { createMemorial } from './make.ts';
import { acceptInvite, familyList, inviteFamily, leaveFamily, readInvite, removeFamily, TOKEN_PATTERN } from './family.ts';
import { moderateText } from './moderation.ts';
import { devRunReminders, exampleEmail, readReminder, readStopLink, setReminder, stopFromLink } from './reminders.ts';
import { deleteAccount, deleteMemorial, editMemorial, exportData, hideMessage } from './owner.ts';
import { servePhoto } from './photos.ts';
import { getSession, startSession, turnstileRequired, visitorId } from './session.ts';
import { getStore, type PrivateMemorial } from './store.ts';
import { SupabaseError } from './supabase-store.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EVENT_NAMES = new Set(['share_messenger', 'share_native', 'copy_link', 'qr_download']);

const isPrivate = (m: Memorial | PrivateMemorial): m is PrivateMemorial => 'private' in m;

export function withPhotoUrls(env: AppEnv, memorial: Memorial): Memorial {
  if (!memorial.photo) return memorial;
  const { small, large, card } = memorial.photo;
  return {
    ...memorial,
    photo: { ...memorial.photo, small: photoUrl(env, small), large: photoUrl(env, large), card: photoUrl(env, card) },
  };
}

async function allow(limiter: RateLimit | undefined, key: string): Promise<boolean> {
  if (!limiter) return true;
  const { success } = await limiter.limit({ key });
  return success;
}

/** Rate-limit keys for an email address, without handing the address itself to the limiter. */
async function emailKey(email: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(email)));
  return [...digest.slice(0, 12)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Public reads are cached at the edge for a short while, so a shared link going viral costs few database reads. */
async function cached(
  request: Request,
  env: AppEnv,
  ctx: ExecutionContext,
  seconds: number,
  produce: () => Promise<Response>,
): Promise<Response> {
  if (isTestMode(env)) return produce();
  const cache = caches.default;
  const key = new Request(request.url, { method: 'GET' });
  const hit = await cache.match(key);
  if (hit) return hit;
  const response = await produce();
  if (response.status === 200) {
    response.headers.set('Cache-Control', `public, max-age=${seconds}`);
    ctx.waitUntil(cache.put(key, response.clone()));
  }
  return response;
}

async function handleRead(request: Request, env: AppEnv, ctx: ExecutionContext, path: string, url: URL): Promise<Response> {
  const store = getStore(env);
  let match: RegExpExecArray | null;

  if (path === '/api/health') return json({ ok: true });

  if (path.startsWith('/api/photos/')) return servePhoto(request, env, ctx, path.slice('/api/photos/'.length));

  if (path === '/api/me') {
    const user = await getUser(request, env);
    // A hint cookie left over from an expired sign-in is cleared, so the header stops saying "Your memorials".
    const headers = user ? undefined : clearSignIn(request);
    return json({ user: user ? { email: user.email } : null }, { headers });
  }

  if (path === '/api/me/export') {
    const user = await getUser(request, env);
    if (!user) return apiError(401, 'sign_in_required');
    return exportData(request, env, user);
  }


  // The active park layout and its parks, for the home page's map and list.
  if (path === '/api/parks') return cached(request, env, ctx, 60, async () => json(await store.parkList()));

  if ((match = /^\/api\/memorials\/([^/]+)\/family$/.exec(path))) {
    const user = await getUser(request, env);
    if (!user) return apiError(401, 'sign_in_required');
    return SLUG_PATTERN.test(match[1]!) ? familyList(env, user, match[1]!) : apiError(404, 'not_found');
  }

  if ((match = /^\/api\/memorials\/([^/]+)\/reminder(\/example)?$/.exec(path))) {
    const user = await getUser(request, env);
    if (!user) return apiError(401, 'sign_in_required');
    if (!SLUG_PATTERN.test(match[1]!)) return apiError(404, 'not_found');
    if (match[2]) return exampleEmail(request, env, user, match[1]!, url.searchParams.get('lang') === 'fil' ? 'fil' : 'en');
    return readReminder(env, user, match[1]!);
  }

  if ((match = /^\/api\/reminders\/([^/]+)$/.exec(path))) {
    if (!UUID.test(match[1]!)) return apiError(404, 'not_found');
    return readStopLink(env, match[1]!.toLowerCase(), url.searchParams.get('s'));
  }

  if ((match = /^\/api\/invites\/([^/]+)$/.exec(path))) {
    if (!TOKEN_PATTERN.test(match[1]!)) return apiError(404, 'not_found');
    return readInvite(env, await getUser(request, env), match[1]!);
  }

  if (path === '/api/me/memorials') {
    const user = await getUser(request, env);
    if (!user) return apiError(401, 'sign_in_required');
    const pets = await store.listPets(user.id);
    return json(pets.map((pet) => ({ ...pet, photo: photoUrl(env, pet.photo) })));
  }

  if ((match = /^\/api\/memorials\/([^/]+)$/.exec(path))) {
    const slug = match[1]!;
    if (!SLUG_PATTERN.test(slug)) return apiError(404, 'not_found');
    // Owners and family get their own view (pending memorials and photos, family-only pages), never cached.
    if (hasUserCookie(request)) {
      const user = await getUser(request, env);
      const memorial = await store.getMemorial(slug, user?.id ?? null);
      if (!memorial) return apiError(404, 'not_found');
      if (isPrivate(memorial)) return apiError(403, 'private');
      return json(withPhotoUrls(env, memorial), { headers: { 'Cache-Control': 'private, no-store' } });
    }
    return cached(request, env, ctx, 15, async () => {
      const memorial = await store.getMemorial(slug);
      if (!memorial) return apiError(404, 'not_found');
      if (isPrivate(memorial)) return apiError(403, 'private');
      return json(withPhotoUrls(env, memorial));
    });
  }

  if ((match = /^\/api\/parks\/([a-z0-9-]+)$/.exec(path))) {
    const place = match[1]!;
    if (!isParkCode(place)) return apiError(404, 'not_found');
    return cached(request, env, ctx, 60, async () => {
      const park = await store.getPark(place);
      return park ? json(park) : apiError(404, 'not_found');
    });
  }

  if ((match = /^\/api\/parks\/([a-z0-9-]+)\/groves\/(\d{1,4})$/.exec(path))) {
    const place = match[1]!;
    if (!isParkCode(place)) return apiError(404, 'not_found');
    return cached(request, env, ctx, 60, async () => {
      const grove: Grove = await store.getGrove(place, Number(match![2]));
      return json({ ...grove, lanterns: grove.lanterns.map((l) => ({ ...l, photo: photoUrl(env, l.photo) })) });
    });
  }

  if (path === '/api/dates-today') {
    const place = url.searchParams.get('place');
    if (place !== null && !isParkCode(place)) return apiError(404, 'not_found');
    return cached(request, env, ctx, 300, async () => {
      const items = await store.datesToday(place, 20);
      return json(items.map((item) => ({ ...item, photo: photoUrl(env, item.photo) })));
    });
  }

  if (path === '/api/search') {
    const query = normalizeText(url.searchParams.get('q') ?? '').slice(0, 40);
    if (query.length < 2) return json([]);
    return cached(request, env, ctx, 60, async () => {
      const results = await store.search(query, 20);
      return json(results.map((r) => ({ ...r, photo: photoUrl(env, r.photo) })));
    });
  }

  return apiError(404, 'not_found');
}

async function handleWrite(request: Request, env: AppEnv, path: string): Promise<Response> {
  const store = getStore(env);
  const ip = clientIp(request);

  if (path === '/api/session') {
    if (!(await allow(env.WRITE_LIMITER, `ip:${ip}`))) return apiError(429, 'slow_down');
    return startSession(request, env);
  }

  if (path === '/api/auth/verify') {
    const body = await readJson(request.clone());
    const email = normalizeEmail(body.email);
    if (!email) return apiError(400, 'bad_code');
    if (!(await allow(env.WRITE_LIMITER, `ip:${ip}`)) || !(await allow(env.AUTH_LIMITER, `verify:${await emailKey(email)}`))) {
      return apiError(429, 'slow_down');
    }
    return verifySignIn(request, env);
  }

  if (path === '/api/auth/sign-out') return signOut(request);

  if (path === '/api/memorials') {
    const user = await getUser(request, env);
    if (!user) return apiError(401, 'sign_in_required');
    if (!(await allow(env.WRITE_LIMITER, `u:${user.id}`))) return apiError(429, 'slow_down');
    if (await store.isBlocked(user.id)) return apiError(403, 'blocked');
    return createMemorial(request, env, user);
  }

  // Checks a password, so it shares sign-in's limit for that email. Open to blocked accounts too.
  if (path === '/api/me/delete') {
    const user = await getUser(request, env);
    if (!user) return apiError(401, 'sign_in_required');
    if (!(await allow(env.WRITE_LIMITER, `u:${user.id}`)) || !(await allow(env.AUTH_LIMITER, `sign-in:${await emailKey(user.email)}`))) {
      return apiError(429, 'slow_down');
    }
    return deleteAccount(request, env, user);
  }

  if (path === '/api/dev/reminders') return devRunReminders(request, env);

  // The owner's and family's tools: all need a signed-in user. Staff tools live in the admin app.

  const owned = /^\/api\/memorials\/([^/]+)\/(edit|delete|family|leave|reminder)$/.exec(path);
  const hide = /^\/api\/messages\/([^/]+)\/hide$/.exec(path);
  const unfamily = /^\/api\/family\/([^/]+)\/remove$/.exec(path);
  const accept = /^\/api\/invites\/([^/]+)\/accept$/.exec(path);
  if (owned || hide || unfamily || accept) {
    const user = await getUser(request, env);
    if (!user) return apiError(401, 'sign_in_required');
    if (!(await allow(env.WRITE_LIMITER, `u:${user.id}`))) return apiError(429, 'slow_down');
    // A blocked account can still delete, leave, hide and download; it cannot make, change or share.
    const changes = (owned && ['edit', 'family'].includes(owned[2]!)) || accept;
    if (changes && (await store.isBlocked(user.id))) return apiError(403, 'blocked');
    if (owned && SLUG_PATTERN.test(owned[1]!)) {
      const slug = owned[1]!;
      if (owned[2] === 'edit') return editMemorial(request, env, user, slug);
      if (owned[2] === 'delete') return deleteMemorial(request, env, user, slug);
      if (owned[2] === 'family') return inviteFamily(request, env, user, slug);
      if (owned[2] === 'reminder') return setReminder(request, env, user, slug);
      return leaveFamily(env, user, slug);
    }
    if (hide && UUID.test(hide[1]!)) return hideMessage(env, user, hide[1]!.toLowerCase());
    if (unfamily && UUID.test(unfamily[1]!)) return removeFamily(env, user, unfamily[1]!.toLowerCase());
    if (accept && TOKEN_PATTERN.test(accept[1]!)) return acceptInvite(env, user, accept[1]!);
    return apiError(404, 'not_found');
  }

  const session = await getSession(request, env);

  // Sending a code costs an email, so it needs a visitor session (Turnstile) like any other write.
  if (path === '/api/auth/start') {
    if (!session) return apiError(401, 'session_required', { turnstile: turnstileRequired(env) });
    const body = await readJson(request.clone());
    const email = normalizeEmail(body.email);
    if (!email) return apiError(400, 'bad_email');
    if (!(await allow(env.AUTH_LIMITER, `start:s:${session.id}`)) || !(await allow(env.AUTH_LIMITER, `start:e:${await emailKey(email)}`))) {
      return apiError(429, 'slow_down');
    }
    return startSignIn(request, env);
  }

  // Guessing passwords needs a visitor session too, and is limited per email and per network.
  if (path === '/api/auth/sign-in') {
    if (!session) return apiError(401, 'session_required', { turnstile: turnstileRequired(env) });
    const email = normalizeEmail((await readJson(request.clone())).email);
    if (!email) return apiError(400, 'bad_password');
    if (!(await allow(env.WRITE_LIMITER, `ip:${ip}`)) || !(await allow(env.AUTH_LIMITER, `sign-in:${await emailKey(email)}`))) {
      return apiError(429, 'slow_down');
    }
    return passwordSignIn(request, env);
  }

  if (path === '/api/events') {
    if (!(await allow(env.WRITE_LIMITER, `ip:${ip}`))) return apiError(429, 'slow_down');
    const body = await readJson(request);
    const name = typeof body.name === 'string' ? body.name : '';
    const slug = typeof body.slug === 'string' && SLUG_PATTERN.test(body.slug) ? body.slug : null;
    if (!EVENT_NAMES.has(name)) return apiError(400, 'unknown_event');
    await store.logEvent(name, slug, session ? await visitorId(env, session) : null);
    return new Response(null, { status: 204 });
  }

  const match = /^\/api\/memorials\/([^/]+)\/(lights|offerings|messages|reports)$/.exec(path);
  if (!match || !SLUG_PATTERN.test(match[1]!)) return apiError(404, 'not_found');
  const [, slug, action] = match as unknown as [string, string, string];

  if (!session) return apiError(401, 'session_required', { turnstile: turnstileRequired(env) });
  if (!(await allow(env.WRITE_LIMITER, `s:${session.id}`))) return apiError(429, 'slow_down');
  const visitor = await visitorId(env, session);
  const user = hasUserCookie(request) ? await getUser(request, env) : null;
  const userId = user?.id ?? null;
  const body = await readJson(request);

  switch (action) {
    case 'lights': {
      const result = await store.addLight(slug, visitor, userId);
      return result ? json(result) : apiError(404, 'not_found');
    }

    case 'offerings': {
      const kind = body.kind as OfferingKind;
      if (!OFFERINGS.includes(kind)) return apiError(400, 'unknown_offering');
      const result = await store.addOffering(slug, kind, visitor, userId);
      return result ? json(result) : apiError(404, 'not_found');
    }

    case 'messages': {
      const screened = screenMessage(body.text, body.name);
      if (!screened.ok) return apiError(422, 'rejected', { reason: screened.reason });
      let status: 'visible' | 'held' = screened.hold ? 'held' : 'visible';
      let holdReason: string | null = screened.hold;
      if (status === 'visible') {
        const verdict = await moderateText(env, screened.name ? `${screened.name}\n${screened.text}` : screened.text);
        if (verdict !== 'ok') {
          status = 'held';
          holdReason = verdict === 'flagged' ? 'moderation' : 'moderation_unavailable';
        }
      }
      const stored = await store.addMessage(slug, { name: screened.name, text: screened.text, status, holdReason }, visitor, userId);
      if (!stored) return apiError(404, 'not_found');
      const result: MessageResult = {
        status: stored.status,
        message: stored.status === 'visible'
          ? { id: stored.id, name: stored.name, text: stored.text, createdAt: stored.createdAt }
          : null,
      };
      return json(result, { status: 201 });
    }

    case 'reports': {
      const target = body.target as ReportTarget;
      const reason = body.reason as ReportReason;
      const targetId = typeof body.targetId === 'string' ? body.targetId : null;
      if (!REPORT_TARGETS.includes(target) || !REPORT_REASONS.includes(reason)) return apiError(400, 'bad_report');
      if (target !== 'pet' && (!targetId || !UUID.test(targetId))) return apiError(400, 'bad_report');
      const details = typeof body.details === 'string' ? normalizeText(body.details).slice(0, 500) || null : null;
      const ok = await store.addReport(slug, target, target === 'pet' ? null : targetId, reason, details, visitor, userId);
      return ok ? json({ ok: true }, { status: 201 }) : apiError(404, 'not_found');
    }
  }
  return apiError(404, 'not_found');
}

export async function handleApi(request: Request, env: AppEnv, ctx: ExecutionContext): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, '');
  try {
    if (request.method === 'GET' || request.method === 'HEAD') return await handleRead(request, env, ctx, path, url);
    if (request.method === 'POST') {
      // A reminder's stop link is posted by mail apps (one-click unsubscribe), from no page of
      // ours; its signature is the check, still rate-limited per IP.
      const stop = /^\/api\/reminders\/([^/]+)\/stop$/.exec(path);
      if (stop) {
        if (!(await allow(env.WRITE_LIMITER, `ip:${clientIp(request)}`))) return apiError(429, 'slow_down');
        return UUID.test(stop[1]!) ? await stopFromLink(env, stop[1]!.toLowerCase(), url.searchParams.get('s')) : apiError(404, 'not_found');
      }
      if (!isSameOrigin(request)) return apiError(403, 'bad_origin');
      return await handleWrite(request, env, path);
    }
    return apiError(405, 'method_not_allowed');
  } catch (error) {
    // A sign-in cookie for an account the database doesn't have (one left from an old local
    // setup, or an account deleted meanwhile): sign out and ask to sign in again, keeping
    // whatever the page holds, instead of failing.
    const unknownOwner = error instanceof SupabaseError && error.status === 403 && error.message.includes('unknown owner');
    const unknownUser = error instanceof SupabaseError && error.status === 409 && error.message.includes('Key (user_id)=');
    if (unknownOwner || unknownUser) {
      return json({ error: 'sign_in_required' }, { status: 401, headers: clearSignIn(request) });
    }
    console.error('API error', request.method, path, error);
    return apiError(500, 'server_error');
  }
}
