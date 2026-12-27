import { describe, expect, it } from 'vitest';
import './support/test-stores.ts';
import { SAMPLE_PETS } from '../../shared/sample-data.ts';
import type { Grove, LightResult, Memorial, MessageResult, ParkSummary, SearchResult } from '../../shared/types.ts';
import { handleApi } from '../../worker/api.ts';
import type { AppEnv } from '../../worker/env.ts';

/** The API in test mode, on the in-memory store, minus the edge cache. */
const env = {
  TEST_MODE: true,
  SUPABASE_URL: '',
  PHOTOS_BASE_URL: '',
  WRITE_LIMITER: { limit: async () => ({ success: true }) },
  ASSETS: { fetch: async () => new Response('') },
} as unknown as AppEnv;

const ctx = { waitUntil: () => undefined, passThroughOnException: () => undefined, props: {} } as unknown as ExecutionContext;
const ORIGIN = 'http://localhost:5173';

async function call(path: string, init: { method?: string; body?: unknown; cookie?: string; origin?: string | null } = {}) {
  const headers = new Headers({ 'CF-Connecting-IP': '203.0.113.7' });
  if (init.body !== undefined) headers.set('Content-Type', 'application/json');
  if (init.cookie) headers.set('Cookie', init.cookie);
  if (init.origin !== null && init.method === 'POST') headers.set('Origin', init.origin ?? ORIGIN);
  const request = new Request(`${ORIGIN}${path}`, {
    method: init.method ?? 'GET',
    headers,
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
  const response = await handleApi(request, env, ctx);
  const text = await response.text();
  return { status: response.status, headers: response.headers, body: text ? (JSON.parse(text) as unknown) : null };
}

async function session(): Promise<string> {
  const started = await call('/api/session', { method: 'POST', body: { token: '' } });
  expect(started.status).toBe(204);
  const cookie = started.headers.get('Set-Cookie') ?? '';
  expect(cookie).toMatch(/^alt_s=[^;]+; Path=\/api; HttpOnly; SameSite=Lax/);
  return cookie.split(';')[0]!;
}

const BANTAY = 'bantay-b3sw5h';

describe('reads', () => {
  it('serves the sample Cebu park: one grove of 50 lanterns', async () => {
    const park = await call('/api/parks/cebu');
    expect(park.body as ParkSummary).toEqual({ place: 'cebu', groves: 1, lanterns: 50, trees: 50, open: true });
    const grove = (await call('/api/parks/cebu/groves/0')).body as Grove;
    expect(grove.lanterns.map((l) => l.slot)).toEqual(Array.from({ length: 50 }, (_, i) => i));
    expect((await call('/api/parks/atlantis')).status).toBe(404);
  });

  it('opens a memorial by its link', async () => {
    const { status, headers, body } = await call(`/api/memorials/${BANTAY}`);
    expect(status).toBe(200);
    expect(headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(body as Memorial).toMatchObject({ name: 'Bantay', lantern: { place: 'cebu', grove: 0 } });
  });

  it('lists the dates families marked for today', async () => {
    const items = (await call('/api/dates-today')).body as { name: string; kinds: string[] }[];
    expect(items.find((i) => i.name === 'Bantay')?.kinds).toEqual(['fortieth_day']);
    expect(items.find((i) => i.name === 'Mochi')?.kinds).toEqual(['ninth_night']);
  });

  it('finds pets by name, best matches first', async () => {
    const results = (await call('/api/search?q=ban')).body as SearchResult[];
    expect(results[0]?.name).toBe('Bantay');
  });
});

/** Names repeat (there is a public Tagpi in Cebu too), so look pets up by name and place. */
const slugOf = (name: string, place: string) => SAMPLE_PETS.find((p) => p.name === name && p.place === place)!.slug;

describe('unlisted and family-only memorials', () => {
  it('opens an unlisted memorial by link, but never lists it', async () => {
    const unlisted = await call(`/api/memorials/${slugOf('Sir Bubbles', 'iloilo')}`);
    expect(unlisted.status).toBe(200);
    expect((unlisted.body as Memorial).lantern).toBeNull();
    expect((await call('/api/search?q=bubbles')).body).toEqual([]);
    expect((await call('/api/parks/iloilo')).body).toMatchObject({ lanterns: 0 });
  });

  it('keeps a family-only memorial private', async () => {
    const slug = slugOf('Tagpi', 'pampanga');
    const family = await call(`/api/memorials/${slug}`);
    expect(family.status).toBe(403);
    expect(family.body).toMatchObject({ error: 'private' });
    const found = (await call('/api/search?q=tagpi')).body as SearchResult[];
    expect(found.map((r) => r.slug)).toEqual([slugOf('Tagpi', 'cebu')]);
    const cookie = await session();
    const light = await call(`/api/memorials/${slug}/lights`, { method: 'POST', body: {}, cookie });
    expect(light.status).toBe(404);
  });

  it('answers 404 for a memorial that does not exist', async () => {
    expect((await call('/api/memorials/no-such-pet')).status).toBe(404);
  });
});

describe('writes', () => {
  it('needs a session first, and the same origin', async () => {
    const first = await call(`/api/memorials/${BANTAY}/lights`, { method: 'POST', body: {} });
    expect(first.status).toBe(401);
    expect(first.body).toMatchObject({ error: 'session_required', turnstile: false });
    const foreign = await call(`/api/memorials/${BANTAY}/lights`, { method: 'POST', body: {}, origin: 'https://evil.example' });
    expect(foreign.status).toBe(403);
  });

  it('lights a lantern once per visitor per hour', async () => {
    const cookie = await session();
    const lit = (await call(`/api/memorials/${BANTAY}/lights`, { method: 'POST', body: {}, cookie })).body as LightResult;
    expect(lit.lit).toBe(true);
    const again = (await call(`/api/memorials/${BANTAY}/lights`, { method: 'POST', body: {}, cookie })).body as LightResult;
    expect(again).toEqual({ lit: false, lights: lit.lights });
  });

  it('screens messages: links are refused, kind words go up', async () => {
    const cookie = await session();
    const link = await call(`/api/memorials/${BANTAY}/messages`, { method: 'POST', body: { text: 'see bit.ly/abc', name: '' }, cookie });
    expect(link.status).toBe(422);
    expect(link.body).toMatchObject({ error: 'rejected', reason: 'link' });
    const ok = await call(`/api/memorials/${BANTAY}/messages`, { method: 'POST', body: { text: 'Salamat, Bantay.', name: 'Ate Joy' }, cookie });
    expect(ok.status).toBe(201);
    expect(ok.body as MessageResult).toMatchObject({ status: 'visible', message: { name: 'Ate Joy', text: 'Salamat, Bantay.' } });
  });

  it('takes reports, and checks what is reported', async () => {
    const cookie = await session();
    const memorial = (await call(`/api/memorials/${BANTAY}`)).body as Memorial;
    const message = memorial.messages[0]!;
    const report = await call(`/api/memorials/${BANTAY}/reports`, {
      method: 'POST',
      body: { target: 'message', targetId: message.id, reason: 'spam', details: '' },
      cookie,
    });
    expect(report.status).toBe(201);
    const bad = await call(`/api/memorials/${BANTAY}/reports`, {
      method: 'POST',
      body: { target: 'message', targetId: 'not-a-uuid', reason: 'spam', details: '' },
      cookie,
    });
    expect(bad.status).toBe(400);
  });
});
