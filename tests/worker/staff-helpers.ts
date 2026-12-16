import { expect } from 'vitest';
import { handleAdminApi } from '../../admin/worker/api.ts';
import type { AdminEnv } from '../../admin/worker/env.ts';
import { DEV_PASSWORD } from '../../admin/worker/passwords.ts';
import { DEV_MODERATOR, DEV_SUPERADMIN, DEV_TOTP_SECRET } from '../../admin/worker/staff.ts';
import { currentTotp } from '../../worker/totp.ts';
// Importing the admin store swaps in the sample store with the staff side, before any request.
import '../../admin/worker/store.ts';

export const ADMIN_ORIGIN = 'http://localhost:5175';

/** The admin Worker in sample-data mode: both staff lists empty, so the sample staff apply. */
export const adminEnv = {
  DATA_MODE: 'mock',
  SUPABASE_URL: '',
  PHOTOS_BASE_URL: '',
  SITE_URL: 'http://localhost:5173',
  ASSETS: { fetch: async () => new Response('') },
} as unknown as AdminEnv;

type Init = { method?: string; json?: unknown; origin?: string | null; contentType?: string; env?: AdminEnv };

/** One staff member's browser on the admin app. */
export class StaffBrowser {
  readonly cookies = new Map<string, string>();

  async call(path: string, init: Init = {}) {
    const method = init.method ?? (init.json !== undefined ? 'POST' : 'GET');
    const headers = new Headers({ 'CF-Connecting-IP': '203.0.113.20' });
    if (method === 'POST') {
      if (init.origin !== null) headers.set('Origin', init.origin ?? ADMIN_ORIGIN);
      headers.set('Content-Type', init.contentType ?? 'application/json');
    }
    if (this.cookies.size) headers.set('Cookie', [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; '));
    const body = method === 'POST' ? JSON.stringify(init.json ?? {}) : undefined;
    const response = await handleAdminApi(new Request(`${ADMIN_ORIGIN}${path}`, { method, headers, body }), init.env ?? adminEnv);
    for (const cookie of response.headers.getSetCookie()) {
      const [pair = '', ...attributes] = cookie.split(';');
      const [name = '', value = ''] = pair.split('=');
      if (attributes.some((a) => a.trim() === 'Max-Age=0')) this.cookies.delete(name);
      else this.cookies.set(name, value);
    }
    const type = response.headers.get('Content-Type') ?? '';
    const data = type.includes('json') ? ((await response.json()) as unknown) : null;
    return { status: response.status, body: data, headers: response.headers };
  }

  /**
   * Signs in as the sign-in page does. The sample staff use the sample password; anyone else
   * (a custom staff list, with the sample authenticator secret) sets TEST_PASSWORD first, with
   * the email code, which signs them in too.
   */
  async signIn(email: string, env: AdminEnv = adminEnv): Promise<void> {
    const totp = await currentTotp(DEV_TOTP_SECRET);
    const sample = (await this.call('/api/auth/sample', { env })).status === 200;
    if (sample && (email === DEV_SUPERADMIN || email === DEV_MODERATOR)) {
      const signedIn = await this.call('/api/auth/sign-in', { json: { email, password: DEV_PASSWORD, totp }, env });
      expect(signedIn.status).toBe(200);
      return;
    }
    const sent = await this.call('/api/auth/reset/start', { json: { email }, env });
    expect(sent.status).toBe(200);
    const { devCode } = sent.body as { devCode: string };
    const set = await this.call('/api/auth/reset', { json: { email, code: devCode, totp, password: TEST_PASSWORD }, env });
    expect(set.status).toBe(200);
  }
}

export const TEST_PASSWORD = 'correct horse battery';

// An authenticator code works once, so each staff member signs in once per test file.
const sessions = new Map<string, Promise<StaffBrowser>>();

export function staff(email: string): Promise<StaffBrowser> {
  let session = sessions.get(email);
  if (!session) {
    session = (async () => {
      const browser = new StaffBrowser();
      await browser.signIn(email);
      return browser;
    })();
    sessions.set(email, session);
  }
  return session;
}

export const superadmin = () => staff(DEV_SUPERADMIN);
export const moderator = () => staff(DEV_MODERATOR);
