import type { CoreEnv } from '../../worker/env.ts';

/**
 * The admin Worker's bindings (admin/cloudflare.config.ts). Written out by hand rather than
 * generated, so it never clashes with the public Worker's generated Env type.
 *
 * Secrets: SESSION_SECRET (its own, not the public site's), SUPABASE_ANON_KEY,
 * SUPABASE_SERVICE_ROLE_KEY, and the staff lists SUPERADMINS and MODERATORS, each
 * "email:BASE32SECRET" pairs, comma-separated (`npm run admin:secret -- you@example.com`).
 */
export interface AdminEnv extends CoreEnv {
  ASSETS: Fetcher;
  /** The public site, for "open on the site" links. */
  SITE_URL: string;
  /** This app's own address, for the link in review emails. */
  ADMIN_URL?: string;
  /** The sender of review emails, and the Resend key. Without both, none are sent. */
  EMAIL_FROM?: string;
  RESEND_API_KEY?: string;
  SUPERADMINS?: string;
  MODERATORS?: string;
  /** Sign-in attempts: per address and per network. */
  AUTH_LIMITER?: RateLimit;
  /** Staff changes: per staff member. */
  WRITE_LIMITER?: RateLimit;
}
