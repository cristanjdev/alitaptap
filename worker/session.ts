import { isTestMode, type AppEnv, type CoreEnv } from './env.ts';
import { apiError, clientIp, readJson } from './http.ts';

/**
 * Visitors light and write without an account. Before the first write in a session the
 * browser passes Cloudflare Turnstile once; the Worker then sets a signed, HttpOnly cookie
 * for 12 hours, so later lights and messages skip the check. The database only ever sees a
 * keyed hash of the session id, never an IP address: many Filipino mobile users share one
 * IP through carrier-grade NAT, so per-IP limits would block whole neighbourhoods.
 */

const COOKIE = 'alt_s';
const SESSION_SECONDS = 12 * 60 * 60;
const DEV_SECRET = 'dev-only-secret-not-for-production';
const encoder = new TextEncoder();

export interface Session {
  id: string;
}

export function secretFor(env: CoreEnv): string | null {
  if (env.SESSION_SECRET && env.SESSION_SECRET.length >= 16) return env.SESSION_SECRET;
  return isTestMode(env) ? DEV_SECRET : null;
}

/** Turnstile is required unless we're in test mode with no secret configured. */
export function turnstileRequired(env: AppEnv): boolean {
  return Boolean(env.TURNSTILE_SECRET) || !isTestMode(env);
}

export async function hmac(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const signature = new Uint8Array(await crypto.subtle.sign('HMAC', key, encoder.encode(message)));
  let binary = '';
  for (const byte of signature) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

export function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export function readCookie(request: Request, name: string): string | null {
  for (const part of (request.headers.get('Cookie') ?? '').split(';')) {
    const [key, ...rest] = part.trim().split('=');
    if (key === name) return rest.join('=');
  }
  return null;
}

export async function getSession(request: Request, env: AppEnv): Promise<Session | null> {
  const secret = secretFor(env);
  const value = readCookie(request, COOKIE);
  if (!secret || !value) return null;
  const [id, expires, signature] = value.split('.');
  if (!id || !expires || !signature || !/^[0-9a-f-]{36}$/.test(id)) return null;
  if (Number(expires) < Date.now() / 1000) return null;
  const expected = await hmac(secret, `${id}.${expires}`);
  return timingSafeEqual(signature, expected) ? { id } : null;
}

/** The id stored with lights and messages: a keyed hash, so a leaked row can't be replayed. */
export async function visitorId(env: AppEnv, session: Session): Promise<string> {
  return (await hmac(secretFor(env) ?? DEV_SECRET, `visitor:${session.id}`)).slice(0, 32);
}

async function verifyTurnstile(env: AppEnv, token: string, ip: string): Promise<boolean> {
  const form = new FormData();
  form.append('secret', env.TURNSTILE_SECRET ?? '');
  form.append('response', token);
  if (ip !== 'local') form.append('remoteip', ip);
  try {
    const response = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      body: form,
      signal: AbortSignal.timeout(5000),
    });
    const result = (await response.json()) as { success?: boolean };
    return result.success === true;
  } catch {
    return false;
  }
}

/** POST /api/session with {token}: checks Turnstile, then sets the session cookie. */
export async function startSession(request: Request, env: AppEnv): Promise<Response> {
  const secret = secretFor(env);
  if (!secret) return apiError(503, 'not_configured');

  if (turnstileRequired(env)) {
    if (!env.TURNSTILE_SECRET) return apiError(503, 'not_configured');
    const body = await readJson(request);
    const token = typeof body.token === 'string' ? body.token : '';
    if (!token || token.length > 2048 || !(await verifyTurnstile(env, token, clientIp(request)))) {
      return apiError(403, 'challenge_failed');
    }
  }

  const id = crypto.randomUUID();
  const expires = Math.floor(Date.now() / 1000) + SESSION_SECONDS;
  const signature = await hmac(secret, `${id}.${expires}`);
  const secure = new URL(request.url).protocol === 'https:' ? '; Secure' : '';
  return new Response(null, {
    status: 204,
    headers: {
      'Set-Cookie': `${COOKIE}=${id}.${expires}.${signature}; Path=/api; HttpOnly; SameSite=Lax; Max-Age=${SESSION_SECONDS}${secure}`,
      'Cache-Control': 'no-store',
    },
  });
}
