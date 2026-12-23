import { passwordProblem } from '../shared/passwords.ts';
import { isTestMode, type AppEnv, type CoreEnv } from './env.ts';
import { apiError, json, readJson } from './http.ts';
import { checkPassword, setPassword } from './passwords.ts';
import { hmac, readCookie, secretFor, timingSafeEqual } from './session.ts';

/**
 * Owners register with an email and a password, confirmed once by a 6-digit code sent to that
 * email, and sign in with the password from then on. A forgotten password is replaced the same
 * way it was first set: a code, then the new one. The Worker asks Supabase Auth to send and
 * check codes and passwords, then sets its own signed, HttpOnly cookie, so the browser never
 * holds a Supabase token: every database call goes through the Worker, which passes the
 * owner's id to the database functions.
 *
 * In test mode no email is sent: the code comes back in the response so the flow can be
 * tried locally. Never in Supabase mode.
 *
 * Supabase setup: put {{ .Token }} in both the "Confirm signup" and the "Magic Link" email
 * templates (first sign-ins get the first), so the email carries the 6-digit code, and set
 * the email OTP expiry to 600 seconds. See the README.
 */

const COOKIE = 'alt_u';
/**
 * A second cookie the page can read, holding nothing but "1": it tells the app to show "Your
 * memorials" instead of "Sign in" without asking the Worker on every page view.
 */
const HINT = 'alt_in';
const USER_SECONDS = 30 * 24 * 60 * 60;
const CODE_SECONDS = 10 * 60;
const CODE_TRIES = 5;
const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[a-z]{2,}$/i;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export interface User {
  id: string;
  email: string;
}

export function normalizeEmail(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const email = value.trim().toLowerCase();
  return email.length <= 254 && EMAIL.test(email) ? email : null;
}

const toBase64Url = (text: string): string => {
  let binary = '';
  for (const byte of new TextEncoder().encode(text)) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
};

const fromBase64Url = (value: string): string | null => {
  try {
    const binary = atob(value.replaceAll('-', '+').replaceAll('_', '/'));
    return new TextDecoder().decode(Uint8Array.from(binary, (c) => c.charCodeAt(0)));
  } catch {
    return null;
  }
};

/** The signed-in owner, or null. The cookie holds the id and email, signed with SESSION_SECRET. */
export async function getUser(request: Request, env: AppEnv): Promise<User | null> {
  const secret = secretFor(env);
  const value = readCookie(request, COOKIE);
  if (!secret || !value) return null;
  const [id, email64, expires, signature] = value.split('.');
  if (!id || !email64 || !expires || !signature || !UUID.test(id)) return null;
  if (Number(expires) < Date.now() / 1000) return null;
  const expected = await hmac(secret, `user:${id}.${email64}.${expires}`);
  if (!timingSafeEqual(signature, expected)) return null;
  const email = fromBase64Url(email64);
  return email ? { id, email } : null;
}

/** True when the request carries an owner cookie at all; such requests skip the edge cache. */
export const hasUserCookie = (request: Request): boolean => readCookie(request, COOKIE) !== null;

export const secureFlag = (request: Request): string => (new URL(request.url).protocol === 'https:' ? '; Secure' : '');

async function signedIn(request: Request, env: AppEnv, user: User): Promise<Response> {
  const secret = secretFor(env);
  if (!secret) return apiError(503, 'not_configured');
  const email64 = toBase64Url(user.email);
  const expires = Math.floor(Date.now() / 1000) + USER_SECONDS;
  const signature = await hmac(secret, `user:${user.id}.${email64}.${expires}`);
  const secure = secureFlag(request);
  const headers = new Headers();
  headers.append('Set-Cookie', `${COOKIE}=${user.id}.${email64}.${expires}.${signature}; Path=/api; HttpOnly; SameSite=Lax; Max-Age=${USER_SECONDS}${secure}`);
  headers.append('Set-Cookie', `${HINT}=1; Path=/; SameSite=Lax; Max-Age=${USER_SECONDS}${secure}`);
  return json({ user: { email: user.email } }, { headers });
}

/** Clears both cookies. Also used when the hint outlived a sign-in that is no longer valid. */
export function clearSignIn(request: Request, headers: Headers = new Headers()): Headers {
  const secure = secureFlag(request);
  headers.append('Set-Cookie', `${COOKIE}=; Path=/api; HttpOnly; SameSite=Lax; Max-Age=0${secure}`);
  headers.append('Set-Cookie', `${HINT}=; Path=/; SameSite=Lax; Max-Age=0${secure}`);
  return headers;
}

export function signOut(request: Request): Response {
  const headers = clearSignIn(request);
  headers.set('Cache-Control', 'no-store');
  return new Response(null, { status: 204, headers });
}

// ---------------------------------------------------------------------------------------
// Test mode: codes in memory, one stable made-up user per email.
// ---------------------------------------------------------------------------------------

const mockCodes = new Map<string, { code: string; expires: number; tries: number }>();

/** Everyone who signed in this run, as Supabase's auth.users would list them; the admin app reads it. */
export const mockAccounts = new Map<string, { email: string; createdAt: string; lastSignInAt: string }>();

function randomCode(): string {
  const [value] = crypto.getRandomValues(new Uint32Array(1));
  return String(value! % 1_000_000).padStart(6, '0');
}

export async function mockUserId(email: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`mock-user:${email}`)));
  const hex = [...digest.slice(0, 16)].map((b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

// ---------------------------------------------------------------------------------------
// Supabase Auth (GoTrue) over REST.
// ---------------------------------------------------------------------------------------

async function gotrue(env: CoreEnv, path: string, body: Record<string, unknown>): Promise<Response> {
  const url = env.SUPABASE_URL?.replace(/\/+$/, '');
  const key = env.SUPABASE_ANON_KEY;
  if (!url || !key) throw new Error('Supabase Auth is not configured: set SUPABASE_URL and SUPABASE_ANON_KEY');
  const headers: Record<string, string> = { apikey: key, 'Content-Type': 'application/json' };
  if (key.startsWith('eyJ')) headers.Authorization = `Bearer ${key}`;
  return fetch(`${url}/auth/v1/${path}`, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(8000),
  });
}

export type SendResult = { sent: true; devCode?: string } | 'slow_down' | 'unavailable';
export type CheckResult = User | 'bad_code' | 'slow_down' | 'unavailable';

/**
 * Sends a 6-digit sign-in code to `email` (Supabase Auth; in test mode the code comes
 * back as devCode). Shared by the public site and the admin app.
 */
export async function sendEmailCode(env: CoreEnv, email: string): Promise<SendResult> {
  if (isTestMode(env)) {
    const code = randomCode();
    mockCodes.set(email, { code, expires: Date.now() + CODE_SECONDS * 1000, tries: 0 });
    if (mockCodes.size > 1000) mockCodes.delete(mockCodes.keys().next().value!);
    return { sent: true, devCode: code };
  }

  const response = await gotrue(env, 'otp', { email, create_user: true });
  if (response.status === 429) return 'slow_down';
  if (!response.ok) {
    console.error('Supabase otp failed', response.status, (await response.text()).slice(0, 200));
    return 'unavailable';
  }
  return { sent: true };
}

/** Checks a code sent by sendEmailCode. A code works once. */
export async function checkEmailCode(env: CoreEnv, email: string, code: string): Promise<CheckResult> {
  if (!/^\d{6}$/.test(code)) return 'bad_code';
  if (isTestMode(env)) {
    const entry = mockCodes.get(email);
    if (!entry || entry.expires < Date.now() || entry.tries >= CODE_TRIES) return 'bad_code';
    entry.tries += 1;
    if (!timingSafeEqual(code, entry.code)) return 'bad_code';
    mockCodes.delete(email);
    const id = await mockUserId(email);
    const now = new Date().toISOString();
    mockAccounts.set(id, { email, createdAt: mockAccounts.get(id)?.createdAt ?? now, lastSignInAt: now });
    return { id, email };
  }

  const response = await gotrue(env, 'verify', { type: 'email', email, token: code });
  if (response.status === 429) return 'slow_down';
  if (!response.ok) return 'bad_code';
  const data = (await response.json()) as { user?: { id?: string; email?: string } };
  const id = data.user?.id;
  if (!id || !UUID.test(id)) return 'unavailable';
  return { id, email: data.user?.email?.toLowerCase() ?? email };
}

/** POST /api/auth/start {email}: sends a 6-digit code. Always the same answer for any email. */
export async function startSignIn(request: Request, env: AppEnv): Promise<Response> {
  const body = await readJson(request);
  const email = normalizeEmail(body.email);
  if (!email) return apiError(400, 'bad_email');
  const result = await sendEmailCode(env, email);
  if (result === 'slow_down') return apiError(429, 'slow_down');
  if (result === 'unavailable') return apiError(502, 'auth_unavailable');
  return json(result);
}

/** POST /api/auth/sign-in {email, password}. One answer for a wrong password and an unknown email. */
export async function passwordSignIn(request: Request, env: AppEnv): Promise<Response> {
  const body = await readJson(request);
  const email = normalizeEmail(body.email);
  const password = typeof body.password === 'string' ? body.password : '';
  if (!email || !password) return apiError(400, 'bad_password');
  const result = await checkPassword(env, email, password);
  if (result === 'slow_down') return apiError(429, 'slow_down');
  if (result === 'unavailable') return apiError(502, 'auth_unavailable');
  if (result === 'bad_password') return apiError(400, 'bad_password');
  return signedIn(request, env, result);
}

/**
 * POST /api/auth/verify {email, code, password}: registering, or replacing a forgotten
 * password. The password is saved only once the code proves the email is theirs.
 */
export async function verifySignIn(request: Request, env: AppEnv): Promise<Response> {
  const body = await readJson(request);
  const email = normalizeEmail(body.email);
  const code = typeof body.code === 'string' ? body.code.replace(/\s+/g, '') : '';
  if (!email || !/^\d{6}$/.test(code)) return apiError(400, 'bad_code');
  // Before the code is checked: a code works once, so a refused password must not use it up.
  const password = typeof body.password === 'string' ? body.password : '';
  const problem = passwordProblem(password, email);
  if (problem) return apiError(400, 'weak_password', { problem });
  const result = await checkEmailCode(env, email, code);
  if (result === 'slow_down') return apiError(429, 'slow_down');
  if (result === 'unavailable') return apiError(502, 'auth_unavailable');
  if (result === 'bad_code') return apiError(400, 'bad_code');
  const saved = await setPassword(env, result.id, result.email, password);
  if (saved === 'weak_password') return apiError(400, 'weak_password', { problem: 'rules' });
  if (saved === 'unavailable') return apiError(502, 'auth_unavailable');
  return signedIn(request, env, result);
}
