import { bindings, defineConfig } from 'cf/config';

/**
 * The admin app: its own Worker, admin.<account subdomain>.workers.dev, apart from the public
 * site. Same database and photo bucket; its own secrets and sessions, so a problem on one
 * side does not open the other.
 *
 * Secrets (admin/.dev.vars locally, Worker secrets in production): SESSION_SECRET (not the
 * public site's), SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY, SUPERADMINS and MODERATORS.
 * For a second lock in front of the sign-in page, put the hostname behind Cloudflare Access.
 */
export default defineConfig(({ mode }) => ({
  worker: {
    name: 'admin',
    compatibilityDate: '2026-12-07',
    entrypoint: './worker/index.ts',
    assets: {
      notFoundHandling: 'single-page-application',
      runWorkerFirst: ['/api/*'],
    },
    env: {
      ASSETS: bindings.assets(),
      // Sign-in attempts: per address and per network, a few a minute.
      AUTH_LIMITER: bindings.rateLimit({ namespace: '1003', simple: { limit: 6, period: 60 } }),
      // Staff changes: generous, but a runaway script stops.
      WRITE_LIMITER: bindings.rateLimit({ namespace: '1004', simple: { limit: 120, period: 60 } }),
      // The public site's photos, to show in the review queue and the managers, and to delete.
      PHOTOS: bindings.r2({ name: 'alitaptap-photos' }),
      DATA_MODE: bindings.text<'mock' | 'supabase'>(mode === 'production' || mode === 'supabase' ? 'supabase' : 'mock'),
      SUPABASE_URL: bindings.text<string>('https://ietywkhkxxhehjikaksa.supabase.co'),
      PHOTOS_BASE_URL: bindings.text<string>(''),
      SITE_URL: bindings.text<string>(mode === 'production' || mode === 'supabase' ? 'https://app.alitaptap.workers.dev' : 'http://localhost:5173'),

      SESSION_SECRET: bindings.secret(),
      SUPABASE_ANON_KEY: bindings.secret(),
      SUPABASE_SERVICE_ROLE_KEY: bindings.secret(),
      SUPERADMINS: bindings.secret(),
      MODERATORS: bindings.secret(),
    },
    observability: { enabled: true },
  },
}));
