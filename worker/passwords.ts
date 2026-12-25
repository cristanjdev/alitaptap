import { PASSWORD_MAX_BYTES } from '../shared/passwords.ts';
import { mockAccounts, mockUserId } from './auth.ts';
import { isTestMode, type CoreEnv } from './env.ts';
import { timingSafeEqual } from './session.ts';

/**
 * Passwords for both apps. They are Supabase Auth passwords on the person's own account:
 * Supabase stores them hashed (bcrypt) and neither Worker keeps one. A password is only ever
 * set right after its owner entered a code sent to their email.
 *
 * In test mode they live in memory (salted hashes).
 */

export type PasswordCheck = { id: string; email: string } | 'bad_password' | 'slow_down' | 'unavailable';

// ---------------------------------------------------------------------------------------
// Test mode
// ---------------------------------------------------------------------------------------

const mockPasswords = new Map<string, { salt: string; hash: string }>();

async function mockHash(salt: string, password: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${salt}:${password}`)));
  return [...digest].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Tests only. */
export const hasMockPassword = (email: string): boolean => mockPasswords.has(email);

async function mockSet(email: string, password: string) {
  const salt = crypto.randomUUID();
  mockPasswords.set(email, { salt, hash: await mockHash(salt, password) });
}

async function mockCheck(email: string, password: string): Promise<boolean> {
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

function authUrl(env: CoreEnv): string {
  const url = env.SUPABASE_URL?.replace(/\/+$/, '');
  if (!url) throw new Error('Supabase Auth is not configured: set SUPABASE_URL');
  return `${url}/auth/v1`;
}

/** Checks an account's password. Says only right or wrong, never whether the account exists. */
export async function checkPassword(env: CoreEnv, email: string, password: string): Promise<PasswordCheck> {
  if (!password || new TextEncoder().encode(password).length > PASSWORD_MAX_BYTES) return 'bad_password';
  if (isTestMode(env)) {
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
  // Both apps keep their own sessions; end the one Supabase just opened.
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

/** Sets the password on the person's own account, found by an email code they just entered. */
export async function setPassword(env: CoreEnv, id: string, email: string, password: string): Promise<'ok' | 'weak_password' | 'unavailable'> {
  if (isTestMode(env)) {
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

/** Removes the sign-in from Supabase Auth, and with it the profile, family links and reminders. */
export async function deleteSignIn(env: CoreEnv, id: string): Promise<void> {
  if (isTestMode(env)) {
    const email = mockAccounts.get(id)?.email;
    if (email) mockPasswords.delete(email);
    mockAccounts.delete(id);
    return;
  }
  const key = env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) throw new Error('Supabase is not configured: set SUPABASE_SERVICE_ROLE_KEY');
  const response = await fetch(`${authUrl(env)}/admin/users/${id}`, {
    method: 'DELETE',
    headers: authHeaders(key),
    signal: AbortSignal.timeout(8000),
  });
  // 404: already gone, which is what was wanted.
  if (!response.ok && response.status !== 404) {
    throw new Error(`Supabase account delete failed with ${response.status}: ${(await response.text()).slice(0, 200)}`);
  }
}
