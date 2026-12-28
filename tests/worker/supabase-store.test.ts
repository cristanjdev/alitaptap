import { afterEach, describe, expect, it, vi } from 'vitest';
import { SupabaseStaffStore } from '../../admin/worker/store.ts';
import type { CoreEnv } from '../../worker/env.ts';
import { SupabaseError, SupabaseStore } from '../../worker/supabase-store.ts';

const env: CoreEnv = { SUPABASE_URL: 'https://db.example', SUPABASE_ANON_KEY: 'sb_anon', SUPABASE_SERVICE_ROLE_KEY: 'sb_service' };

afterEach(() => vi.unstubAllGlobals());

describe('calling the database', () => {
  it('gives up on a database that never answers', async () => {
    // The real 10 seconds, shortened; the call has to pass the signal on for this to end at all.
    const limit = vi.spyOn(AbortSignal, 'timeout').mockImplementation(() => AbortSignal.abort(new DOMException('too slow', 'TimeoutError')));
    vi.stubGlobal('fetch', (_url: string, init: RequestInit) =>
      new Promise((_resolve, reject) => {
        if (init.signal?.aborted) reject(init.signal.reason as Error);
      }));
    await expect(new SupabaseStore(env).parkList()).rejects.toThrow('too slow');
    expect(limit).toHaveBeenCalledWith(10_000);
    limit.mockRestore();
  });

  it('reads with the public key, writes with the service key, and reports an error status', async () => {
    const keys: (string | null)[] = [];
    vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
      keys.push(new Headers(init.headers).get('apikey'));
      return keys.length < 3 ? Response.json({ purge: [], slugs: [] }) : new Response('nope', { status: 500 });
    });
    const store = new SupabaseStore(env);
    await store.parkList();
    await store.deleteAccount('00000000-0000-4000-8000-000000000001');
    expect(keys).toEqual(['sb_anon', 'sb_service']);
    await expect(store.parkList()).rejects.toBeInstanceOf(SupabaseError);
  });

  it('accepts the empty answer of a function that returns nothing, as recording a staff sign-in does', async () => {
    vi.stubGlobal('fetch', async () => new Response(null, { status: 204 }));
    const actor = { id: '00000000-0000-4000-8000-000000000001', email: 'admin@example.com', role: 'superadmin' as const };
    await expect(new SupabaseStaffStore(env).record(actor, 'staff.sign_in')).resolves.toBeUndefined();
  });
});
