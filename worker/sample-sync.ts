import { PARK_LAYOUTS, isParkCode } from '../shared/places.ts';
import type { MockStore, SampleParkSettings } from './mock-store.ts';

/**
 * In sample mode the public site (port 5173) and the admin app (port 5175) are two dev servers,
 * each with its own sample data in memory. So that switching the park layout or closing a park
 * in the admin app shows on the public site, as it does live (where both share Supabase), the
 * public sample server asks the admin one for its park settings, at most every two seconds.
 * Only under `npm run dev` (SAMPLE_ADMIN_URL is empty in builds and tests), and if the admin
 * app isn't running nothing changes.
 */
const EVERY_MS = 2000;

let checkedAt = 0;
let pending: Promise<void> | null = null;

export function followAdminParks(store: MockStore, adminUrl: string): Promise<void> {
  if (pending) return pending;
  if (Date.now() - checkedAt < EVERY_MS) return Promise.resolve();
  pending = (async () => {
    try {
      const response = await fetch(adminUrl, { signal: AbortSignal.timeout(500) });
      if (!response.ok) return;
      const settings = readSettings(await response.json());
      if (settings) await store.applyParkSettings(settings);
    } catch {
      // The admin app isn't running: keep this server's own settings.
    } finally {
      checkedAt = Date.now();
      pending = null;
    }
  })();
  return pending;
}

function readSettings(value: unknown): SampleParkSettings | null {
  if (!value || typeof value !== 'object') return null;
  const { layout, closed } = value as Record<string, unknown>;
  if (!PARK_LAYOUTS.includes(layout as SampleParkSettings['layout']) || !Array.isArray(closed)) return null;
  return { layout: layout as SampleParkSettings['layout'], closed: closed.filter((c): c is string => typeof c === 'string' && isParkCode(c)) };
}
