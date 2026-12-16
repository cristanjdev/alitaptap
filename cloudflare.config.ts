import { bindings, defineConfig, triggers } from 'cf/config';

/**
 * The Cloudflare Worker and its bindings (this replaced wrangler.jsonc when the Cloudflare
 * Vite plugin moved to cloudflare.config.ts). One static site plus one Worker: only the
 * paths in `runWorkerFirst` run the Worker first; every other request is a free static-asset
 * hit, and unknown paths get index.html (the single-page app).
 */
export default defineConfig(({ mode }) => ({
  worker: {
    // The Worker's name is the first part of its free address: app.<account subdomain>.workers.dev.
    name: 'app',
    compatibilityDate: '2026-12-07',
    // A path rather than an import: the Worker's Env type is inferred from this file, so
    // importing the Worker here would make its types depend on themselves.
    entrypoint: './worker/index.ts',
    assets: {
      notFoundHandling: 'single-page-application',
      runWorkerFirst: ['/api/*', '/m/*', '/fil/m/*'],
    },
    // Date reminders: every hour, at 5 past; the Worker sends only from 7 am to 9 pm Manila.
    triggers: [triggers.scheduled({ schedule: '5 * * * *' })],
    env: {
      ASSETS: bindings.assets(),

      // Per-visitor write limits (lights, offerings, messages, reports). Applies per location.
      WRITE_LIMITER: bindings.rateLimit({ namespace: '1001', simple: { limit: 30, period: 60 } }),
      // Sign-in codes: a few a minute per email and per visitor, so nobody can flood an inbox.
      AUTH_LIMITER: bindings.rateLimit({ namespace: '1002', simple: { limit: 5, period: 60 } }),

      // The small and large photo copies and share cards. Local development keeps a copy of
      // the bucket on disk; create the real one, named alitaptap-photos, with
      // `cf r2 buckets create` or in the Cloudflare dashboard.
      PHOTOS: bindings.r2({ name: 'alitaptap-photos' }),

      // "mock" serves the sample pets from memory, so the site runs with no accounts at all:
      // `npm run dev` and the tests. "supabase" reads and writes the real database: production
      // builds, and `npm run dev:supabase` (Vite mode "supabase") with the secrets in .dev.vars.
      DATA_MODE: bindings.text<'mock' | 'supabase'>(mode === 'production' || mode === 'supabase' ? 'supabase' : 'mock'),
      SUPABASE_URL: bindings.text<string>('https://ietywkhkxxhehjikaksa.supabase.co'),
      // `npm run dev` only: where the admin app's sample server tells its park layout, so this
      // sample server follows it (worker/sample-sync.ts). Empty everywhere else, tests included.
      SAMPLE_ADMIN_URL: bindings.text<string>(mode === 'development' ? 'http://localhost:5175/api/sample/parks' : ''),
      // Public address of the photo bucket (its custom domain, such as https://photos.example).
      // Empty: the Worker serves photos itself at /api/photos. If you set a custom domain here,
      // also add its origin to connect-src in public/_headers (for share-picture fetching) and
      // enable CORS on the R2 bucket (for the 3D lantern atlas and edit-page card redraw).
      PHOTOS_BASE_URL: bindings.text<string>(''),
      // The site's public address, such as https://alitaptap.ph: the links in reminder emails.
      SITE_URL: bindings.text<string>('https://app.alitaptap.workers.dev'),
      // The sender of reminder emails, on a domain verified with Resend, such as
      // "Alitaptap <alaala@alitaptap.ph>".
      EMAIL_FROM: bindings.text<string>(''),

      // Secrets: set them in .dev.vars locally (see .dev.vars.example) and as Worker secrets
      // in production. Mock mode runs without any of them; local dev only warns.
      SESSION_SECRET: bindings.secret(),
      TURNSTILE_SECRET: bindings.secret(),
      OPENAI_API_KEY: bindings.secret(),
      SUPABASE_ANON_KEY: bindings.secret(),
      SUPABASE_SERVICE_ROLE_KEY: bindings.secret(),
      // Resend, for reminder emails (sign-in codes go through Supabase's own email settings).
      RESEND_API_KEY: bindings.secret(),
    },
    observability: { enabled: true },
  },
}));
