type Secret =
  | 'SESSION_SECRET'
  | 'TURNSTILE_SECRET'
  | 'OPENAI_API_KEY'
  | 'SUPABASE_ANON_KEY'
  | 'SUPABASE_SERVICE_ROLE_KEY'
  | 'RESEND_API_KEY';
type Optional = Secret | 'PHOTOS' | 'AUTH_LIMITER';

/**
 * The Worker's bindings, from cloudflare.config.ts. Secrets come from .dev.vars locally and
 * Worker secrets in production; any of them may be missing (the tests need none), so the
 * code treats them as optional, along with the photo bucket and the sign-in rate limiter.
 */
export type AppEnv = Omit<Env, Optional> & Partial<Pick<Env, Optional>> & { TEST_MODE?: boolean };

/**
 * What the data store, sign-in codes, sessions and photos need. Both Workers have these: the
 * public site's (AppEnv) and the admin app's (admin/worker/env.ts), so the shared modules
 * take this instead of either Worker's full environment.
 */
export interface CoreEnv {
  /**
   * Set only by the automated tests (tests/worker/helpers.ts), never in cloudflare.config.ts:
   * sign-in codes come back in the response, photos stay in memory and nothing calls Supabase,
   * OpenAI or Resend. The site itself, local dev included, always runs on Supabase.
   */
  TEST_MODE?: boolean;
  SUPABASE_URL?: string;
  PHOTOS_BASE_URL?: string;
  SESSION_SECRET?: string;
  SUPABASE_ANON_KEY?: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
  PHOTOS?: R2Bucket;
}

export const isTestMode = (env: Pick<CoreEnv, 'TEST_MODE'>): boolean => env.TEST_MODE === true;

/**
 * Turns a storage key into a photo URL: on the bucket's public domain when PHOTOS_BASE_URL
 * is set, otherwise through the Worker's /api/photos route (a path, not a full URL).
 */
export function photoUrl(env: CoreEnv, key: string | null | undefined): string | null {
  if (!key) return null;
  if (/^https?:\/\//.test(key)) return key;
  const base = env.PHOTOS_BASE_URL?.replace(/\/+$/, '') || '/api/photos';
  return `${base}/${key.replace(/^\/+/, '')}`;
}
