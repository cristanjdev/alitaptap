import { expect } from 'vitest';
import './support/test-stores.ts';
import { manilaDay } from '../../shared/dates.ts';
import { handleApi } from '../../worker/api.ts';
import type { AppEnv } from '../../worker/env.ts';

/** The Worker in test mode: sign-in codes come back in the response, photos stay in memory. */
export const env = {
  TEST_MODE: true,
  SUPABASE_URL: '',
  PHOTOS_BASE_URL: '',
  WRITE_LIMITER: { limit: async () => ({ success: true }) },
  ASSETS: { fetch: async () => new Response('') },
} as unknown as AppEnv;

export const ctx = { waitUntil: () => undefined, passThroughOnException: () => undefined, props: {} } as unknown as ExecutionContext;
export const ORIGIN = 'http://localhost:5173';

const ascii = (text: string): number[] => [...text].map((c) => c.charCodeAt(0));
const segment = (marker: number, payload: number[]): number[] =>
  [0xff, marker, (payload.length + 2) >> 8, (payload.length + 2) & 0xff, ...payload];

/** A JPEG's structure with made-up image data: enough for the Worker, which never decodes. */
export function jpeg(width: number, height: number): Uint8Array {
  return new Uint8Array([
    0xff, 0xd8,
    ...segment(0xe0, [...ascii('JFIF'), 0, 1, 1, 0, 0, 1, 0, 1, 0, 0]),
    ...segment(0xe1, [...ascii('Exif'), 0, 0, ...ascii('GPSLatitude 14.5995 N 120.9842 E')]),
    ...segment(0xe1, ascii('http://ns.adobe.com/xap/1.0/\0<x:xmpmeta>Manila</x:xmpmeta>')),
    ...segment(0xfe, ascii('taken at home')),
    ...segment(0xdb, new Array<number>(65).fill(1)),
    ...segment(0xc0, [8, height >> 8, height & 0xff, width >> 8, width & 0xff, 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1]),
    ...segment(0xc4, new Array<number>(20).fill(0)),
    ...segment(0xda, [3, 1, 0, 2, 0x11, 3, 0x11, 0, 0x3f, 0]),
    0x12, 0x34, 0xff, 0x00, 0x56, 0xd0, 0x78,
    0xff, 0xd9,
  ]);
}

export const contains = (bytes: Uint8Array, text: string): boolean =>
  new TextDecoder('latin1').decode(bytes).includes(text);

/** One visitor's browser: keeps cookies between calls, the way fetch with credentials does. */
export const PASSWORD = 'firefly lantern 7';

export class Browser {
  readonly cookies = new Map<string, string>();

  async call(path: string, init: { method?: string; json?: unknown; form?: FormData; origin?: string } = {}) {
    const headers = new Headers({ 'CF-Connecting-IP': '203.0.113.9' });
    let body: BodyInit | undefined;
    if (init.json !== undefined) {
      headers.set('Content-Type', 'application/json');
      body = JSON.stringify(init.json);
    } else if (init.form) {
      body = init.form;
    }
    if ((init.method ?? 'GET') === 'POST') headers.set('Origin', init.origin ?? ORIGIN);
    if (this.cookies.size) headers.set('Cookie', [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; '));
    const response = await handleApi(new Request(`${ORIGIN}${path}`, { method: init.method ?? 'GET', headers, body }), env, ctx);
    for (const cookie of response.headers.getSetCookie()) {
      const [pair = '', ...attributes] = cookie.split(';');
      const [name = '', value = ''] = pair.split('=');
      if (attributes.some((a) => a.trim() === 'Max-Age=0')) this.cookies.delete(name);
      else this.cookies.set(name, value);
    }
    const type = response.headers.get('Content-Type') ?? '';
    const data = type.includes('json') ? ((await response.json()) as unknown) : new Uint8Array(await response.arrayBuffer());
    return { status: response.status, type, body: data };
  }

  /** Registers (or sets a new password): the emailed code, once, and a password. */
  async signIn(email: string): Promise<void> {
    expect((await this.call('/api/session', { method: 'POST', json: { token: '' } })).status).toBe(204);
    const sent = await this.call('/api/auth/start', { method: 'POST', json: { email } });
    expect(sent.status).toBe(200);
    const code = (sent.body as { devCode: string }).devCode;
    const verified = await this.call('/api/auth/verify', { method: 'POST', json: { email, code, password: PASSWORD } });
    expect(verified.status).toBe(200);
  }
}

export const today = manilaDay();

export function memorialForm(pet: Record<string, unknown>, photo: { small?: Uint8Array; large?: Uint8Array; card?: Uint8Array; sensitive?: boolean } = {}): FormData {
  const form = new FormData();
  form.append('pet', JSON.stringify(pet));
  for (const part of ['small', 'large', 'card'] as const) {
    const bytes = photo[part];
    if (bytes) form.append(part, new Blob([bytes], { type: 'image/jpeg' }), `${part}.jpg`);
  }
  if (photo.sensitive) form.append('sensitive', '1');
  return form;
}

export const fullPhoto = { small: jpeg(400, 400), large: jpeg(1200, 1200), card: jpeg(1200, 630) };
