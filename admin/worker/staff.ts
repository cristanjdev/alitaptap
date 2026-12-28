import type { Staff, StaffRole } from '../../shared/admin.ts';
import { isTestMode } from '../../worker/env.ts';
import { hmac, readCookie, secretFor, timingSafeEqual } from '../../worker/session.ts';
import type { AdminEnv } from './env.ts';

/**
 * Who is staff, and their signed-in sessions.
 *
 * The lists live in Worker secrets, not the database, so nobody who reaches the database
 * can make themselves staff, and removing a line takes effect on the next request: the role
 * is looked up again every time, never trusted from the cookie.
 *
 * In test mode with both lists empty, admin@example.com is a superadmin and
 * moderator@example.com a moderator.
 */

export const DEV_SUPERADMIN = 'admin@example.com';
export const DEV_MODERATOR = 'moderator@example.com';
/** Test mode only. Base32, 20 bytes. */
export const DEV_TOTP_SECRET = 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP';

export const STAFF_COOKIE = 'alt_staff';
/** A working day. Staff sign in again after 12 hours. */
export const STAFF_SECONDS = 12 * 60 * 60;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface Actor {
  id: string;
  email: string;
  role: StaffRole;
}

function parse(list: string | undefined): Map<string, string> {
  const out = new Map<string, string>();
  for (const entry of (list ?? '').split(',')) {
    const at = entry.lastIndexOf(':');
    if (at <= 0) continue;
    const email = entry.slice(0, at).trim().toLowerCase();
    const secret = entry.slice(at + 1).trim();
    if (email && secret) out.set(email, secret);
  }
  return out;
}

/** The staff member's role and authenticator secret; superadmin wins if listed in both. */
export function staffEntry(env: AdminEnv, email: string): { role: StaffRole; secret: string } | null {
  const empty = !env.SUPERADMINS?.trim() && !env.MODERATORS?.trim();
  const supers = empty && isTestMode(env) ? new Map([[DEV_SUPERADMIN, DEV_TOTP_SECRET]]) : parse(env.SUPERADMINS);
  const mods = empty && isTestMode(env) ? new Map([[DEV_MODERATOR, DEV_TOTP_SECRET]]) : parse(env.MODERATORS);
  const key = email.toLowerCase();
  const superSecret = supers.get(key);
  if (superSecret) return { role: 'superadmin', secret: superSecret };
  const modSecret = mods.get(key);
  return modSecret ? { role: 'moderator', secret: modSecret } : null;
}

/** Everyone on the staff lists, for the email that says something waits for review. */
export function staffEmails(env: AdminEnv): string[] {
  if (!env.SUPERADMINS?.trim() && !env.MODERATORS?.trim()) return isTestMode(env) ? [DEV_SUPERADMIN, DEV_MODERATOR] : [];
  return [...new Set([...parse(env.SUPERADMINS).keys(), ...parse(env.MODERATORS).keys()])];
}

const encode = (text: string): string =>
  btoa(String.fromCharCode(...new TextEncoder().encode(text))).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
const decode = (text: string): string | null => {
  try {
    const bin = atob(text.replaceAll('-', '+').replaceAll('_', '/'));
    return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
  } catch {
    return null;
  }
};

const secure = (request: Request): string => (new URL(request.url).protocol === 'https:' ? '; Secure' : '');

/** Set-Cookie for a new session: HttpOnly, same-site only, this host only. */
export async function sessionCookie(request: Request, env: AdminEnv, actor: Actor): Promise<{ cookie: string; expiresAt: string }> {
  const secret = secretFor(env);
  if (!secret) throw new Error('SESSION_SECRET is not set');
  const expires = Math.floor(Date.now() / 1000) + STAFF_SECONDS;
  const email = encode(actor.email);
  const signature = await hmac(secret, `staff:${actor.id}.${email}.${expires}`);
  return {
    cookie: `${STAFF_COOKIE}=${actor.id}.${email}.${expires}.${signature}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${STAFF_SECONDS}${secure(request)}`,
    expiresAt: new Date(expires * 1000).toISOString(),
  };
}

export const clearCookie = (request: Request): string =>
  `${STAFF_COOKIE}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0${secure(request)}`;

/** The signed-in staff member, with their role as the lists say now; null if none or no longer staff. */
export async function getStaff(request: Request, env: AdminEnv): Promise<(Actor & Pick<Staff, 'expiresAt'>) | null> {
  const secret = secretFor(env);
  const value = readCookie(request, STAFF_COOKIE);
  if (!secret || !value) return null;
  const [id, email64, expires, signature] = value.split('.');
  if (!id || !UUID.test(id) || !email64 || !expires || !/^\d{1,12}$/.test(expires) || !signature) return null;
  if (Number(expires) < Date.now() / 1000) return null;
  if (!timingSafeEqual(signature, await hmac(secret, `staff:${id}.${email64}.${expires}`))) return null;
  const email = decode(email64);
  if (!email) return null;
  const entry = staffEntry(env, email);
  if (!entry) return null;
  return { id: id.toLowerCase(), email, role: entry.role, expiresAt: new Date(Number(expires) * 1000).toISOString() };
}
