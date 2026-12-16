import { mockAccounts, mockUserId } from '../../worker/auth.ts';
import { isMock } from '../../worker/env.ts';
import { timingSafeEqual } from '../../worker/session.ts';
import type { AdminEnv } from './env.ts';
import { DEV_MODERATOR, DEV_SUPERADMIN } from './staff.ts';

/**
 * Staff passwords.
 *
 * In live mode they are Supabase Auth passwords on the staff member's own account: Supabase
 * stores them hashed (bcrypt) and this app never keeps one. Staff set or reset their own
 * password from the sign-in page with an email code plus their authenticator code; nobody,
 * superadmins included, can see or set someone else's.
 *
 * In sample-data mode they live in memory (salted hashes) and are lost on restart; the sample
 * staff share DEV_PASSWORD.
 */

export const PASSWORD_MIN = 12;
/** Supabase hashes with bcrypt, which reads at most 72 bytes. */
export const PASSWORD_MAX_BYTES = 72;
/** Sample-data mode only. */
export const DEV_PASSWORD = 'sample-password';

export type PasswordProblem = 'too_short' | 'too_long' | 'is_email';

/** Why a new password is refused, or null when it will do. */
export function passwordProblem(password: string, email: string): PasswordProblem | null {
  if ([...password].length < PASSWORD_MIN) return 'too_short';
  if (new TextEncoder().encode(password).length > PASSWORD_MAX_BYTES) return 'too_long';
  const lower = password.toLowerCase();
  const name = email.split('@')[0] ?? '';
  if (lower === email || (name.length >= 4 && lower.includes(name))) return 'is_email';
  return null;
}

export type PasswordCheck = { id: string; email: string } | 'bad_password' | 'slow_down' | 'unavailable';

// ---------------------------------------------------------------------------------------
// Sample-data mode
// ---------------------------------------------------------------------------------------

const mockPasswords = new Map<string, { salt: string; hash: string }>();

async function mockHash(salt: string, password: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${salt}:${password}`)));
  return [...digest].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function mockSet(email: string, password: string) {
  const salt = crypto.randomUUID();
  mockPasswords.set(email, { salt, hash: await mockHash(salt, password) });
}

async function mockCheck(email: string, password: string): Promise<boolean> {
  if (!mockPasswords.has(email) && (email === DEV_SUPERADMIN || email === DEV_MODERATOR)) await mockSet(email, DEV_PASSWORD);
  const entry = mockPasswords.get(email);
  // Hash even when there is no entry, so a missing account takes as long as a wrong password.
  const hash = await mockHash(entry?.salt ?? 'none', password);
  return entry !== undefined && timingSafeEqual(hash, entry.hash);
}

// ---------------------------------------------------------------------------------------
// Supabase Auth
// ---------------------------------------------------------------------------------------

function authHeaders(key: string): Record<string, string> {
  const headers: Record<string, string> = { apikey: key, 'Content-Type': 'application/json' };
  if (key.startsWith('eyJ')) headers.Authorization = `Bearer ${key}`;
  return headers;
}

function authUrl(env: AdminEnv): string {
  const url = env.SUPABASE_URL?.replace(/\/+$/, '');
  if (!url) throw new Error('Supabase Auth is not configured: set SUPABASE_URL');
  return `${url}/auth/v1`;
}

/** Checks a staff member's password. Says only right or wrong, never whether the account exists. */
export async function checkPassword(env: AdminEnv, email: string, password: string): Promise<PasswordCheck> {
  if (!password || new TextEncoder().encode(password).length > PASSWORD_MAX_BYTES) return 'bad_password';
  if (isMock(env)) {
    if (!(await mockCheck(email, password))) return 'bad_password';
    const id = await mockUserId(email);
    const now = new Date().toISOString();
    mockAccounts.set(id, { email, createdAt: mockAccounts.get(id)?.createdAt ?? now, lastSignInAt: now });
    return { id, email };
  }

  const key = env.SUPABASE_ANON_KEY;
  if (!key) throw new Error('Supabase Auth is not configured: set SUPABASE_ANON_KEY');
  let response: Response;
  try {
    response = await fetch(`${authUrl(env)}/token?grant_type=password`, {
      method: 'POST',
      headers: authHeaders(key),
      body: JSON.stringify({ email, password }),
      signal: AbortSignal.timeout(8000),
    });
  } catch (error) {
    console.error('Supabase password check failed', error);
    return 'unavailable';
  }
  if (response.status === 429) return 'slow_down';
  if (response.status === 400 || response.status === 401 || response.status === 422) return 'bad_password';
  if (!response.ok) {
    console.error('Supabase password check failed', response.status, (await response.text()).slice(0, 200));
    return 'unavailable';
  }
  const data = (await response.json()) as { access_token?: string; user?: { id?: string; email?: string } };
  // The admin app keeps its own session; end the one Supabase just opened.
  if (data.access_token) {
    await fetch(`${authUrl(env)}/logout?scope=local`, {
      method: 'POST',
      headers: { ...authHeaders(key), Authorization: `Bearer ${data.access_token}` },
      signal: AbortSignal.timeout(5000),
    }).catch(() => undefined);
  }
  const id = data.user?.id;
  if (!id) return 'unavailable';
  return { id, email: data.user?.email?.toLowerCase() ?? email };
}

/** Sets the password on the staff member's own account, found by an email code they just entered. */
export async function setPassword(env: AdminEnv, id: string, email: string, password: string): Promise<'ok' | 'weak_password' | 'unavailable'> {
  if (isMock(env)) {
    await mockSet(email, password);
    return 'ok';
  }
  const key = env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) throw new Error('Supabase is not configured: set SUPABASE_SERVICE_ROLE_KEY');
  let response: Response;
  try {
    response = await fetch(`${authUrl(env)}/admin/users/${id}`, {
      method: 'PUT',
      headers: authHeaders(key),
      body: JSON.stringify({ password }),
      signal: AbortSignal.timeout(8000),
    });
  } catch (error) {
    console.error('Supabase password update failed', error);
    return 'unavailable';
  }
  // Supabase's own rules (length, leaked-password check) can be stricter than ours.
  if (response.status === 422) return 'weak_password';
  if (!response.ok) {
    console.error('Supabase password update failed', response.status, (await response.text()).slice(0, 200));
    return 'unavailable';
  }
  return 'ok';
}
