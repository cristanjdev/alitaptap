import { isTestMode, type AppEnv, type CoreEnv } from './env.ts';
import { apiError } from './http.ts';

/**
 * Photo files. The browser makes every copy, redrawn on a canvas as JPEG: a 400 px square for
 * lanterns and lists, a square of up to 1200 px for the memorial page, and the 1200 x 630
 * share card. The Worker never decodes an image: it checks each file is a JPEG of the
 * expected size, strips any metadata blocks a modified client might have left in (location
 * included), and stores it in R2 under a random key, which is also the photo's address.
 *
 * Photos go up through the Worker in the same request that saves the memorial, rather than
 * straight to R2 through signed links: at these sizes it costs nothing extra, and nothing is
 * stored before the owner has signed in and the files have been checked.
 */

export type PhotoPart = 'small' | 'large' | 'card';
export type PhotoProblem = 'missing' | 'not_jpeg' | 'too_big' | 'wrong_size';

interface PartSpec {
  file: 's' | 'l' | 'c';
  maxBytes: number;
  fits: (width: number, height: number) => boolean;
}

export const PHOTO_PARTS: Record<PhotoPart, PartSpec> = {
  small: { file: 's', maxBytes: 250_000, fits: (w, h) => w === 400 && h === 400 },
  large: { file: 'l', maxBytes: 1_500_000, fits: (w, h) => w === h && w >= 400 && w <= 1200 },
  card: { file: 'c', maxBytes: 700_000, fits: (w, h) => w === 1200 && h === 630 },
};

/** Everything a memorial's photo can send, with room for multipart overhead. */
export const MAX_UPLOAD_BYTES = 3_000_000;

/**
 * Reads a multipart memorial upload, checking both Content-Length and the actual size of
 * every part (so chunked uploads without Content-Length cannot bypass MAX_UPLOAD_BYTES).
 */
export async function readUploadForm(request: Request): Promise<{ ok: true; form: FormData } | { ok: false; response: Response }> {
  if (!(request.headers.get('Content-Type') ?? '').startsWith('multipart/form-data')) {
    return { ok: false, response: apiError(415, 'multipart_required') };
  }
  if (Number(request.headers.get('Content-Length') ?? '0') > MAX_UPLOAD_BYTES) {
    return { ok: false, response: apiError(413, 'too_big') };
  }
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return { ok: false, response: apiError(400, 'bad_form') };
  }
  let total = 0;
  for (const [, value] of form) {
    total += typeof value === 'string' ? value.length : value.size;
    if (total > MAX_UPLOAD_BYTES) return { ok: false, response: apiError(413, 'too_big') };
  }
  return { ok: true, form };
}

export const PHOTO_KEY = /^p\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/[slc]\.jpg$/;

const SOI = 0xd8;
const EOI = 0xd9;
const SOS = 0xda;
const APP0 = 0xe0;
const APP2 = 0xe2;
const COM = 0xfe;

/** Markers that stand alone, with no length after them. */
const standalone = (marker: number): boolean => marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7);

/** Start-of-frame markers, which hold the image size. C4, C8 and CC are other tables. */
const isFrame = (marker: number): boolean =>
  marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;

const startsWith = (bytes: Uint8Array, at: number, text: string): boolean =>
  [...text].every((char, i) => bytes[at + i] === char.charCodeAt(0));

export interface CleanJpeg {
  bytes: Uint8Array;
  width: number;
  height: number;
}

/**
 * Reads a JPEG's header segments, keeping only what is needed to show the image: the JFIF
 * block, a colour profile, the tables and the frame. Exif, XMP (where cameras and phones put
 * location), comments and every other application block are dropped. Null if it isn't a
 * well-formed JPEG.
 */
export function cleanJpeg(input: Uint8Array): CleanJpeg | null {
  if (input.length < 4 || input[0] !== 0xff || input[1] !== SOI) return null;
  const keep: Uint8Array[] = [input.subarray(0, 2)];
  let size: { width: number; height: number } | null = null;
  let i = 2;
  while (i + 1 < input.length) {
    if (input[i] !== 0xff) return null;
    const marker = input[i + 1]!;
    if (marker === 0xff) {
      i += 1; // fill byte
      continue;
    }
    if (standalone(marker)) {
      keep.push(input.subarray(i, i + 2));
      i += 2;
      continue;
    }
    if (marker === EOI || i + 3 >= input.length) return null;
    const length = (input[i + 2]! << 8) | input[i + 3]!;
    const end = i + 2 + length;
    if (length < 2 || end > input.length) return null;
    if (marker === SOS) {
      if (!size) return null;
      // The compressed image follows, up to the end of the file. Keep it as it is.
      keep.push(input.subarray(i));
      break;
    }
    if (isFrame(marker)) {
      if (length < 8) return null;
      size = { height: (input[i + 5]! << 8) | input[i + 6]!, width: (input[i + 7]! << 8) | input[i + 8]! };
    }
    const metadata = (marker > APP0 && marker <= 0xef && !(marker === APP2 && startsWith(input, i + 4, 'ICC_PROFILE\0'))) || marker === COM;
    if (!metadata) keep.push(input.subarray(i, end));
    i = end;
  }
  if (!size || size.width === 0 || size.height === 0) return null;
  const total = keep.reduce((sum, part) => sum + part.length, 0);
  const bytes = new Uint8Array(total);
  let at = 0;
  for (const part of keep) {
    bytes.set(part, at);
    at += part.length;
  }
  return { bytes, ...size };
}

export type PhotoFiles = Record<'small' | 'large', CleanJpeg> & { card: CleanJpeg | null };

/** cardAlone: a new share card sent without a photo, when an edit keeps the photo. */
export type ReadPhotos =
  | { ok: true; files: PhotoFiles | null; cardAlone?: CleanJpeg }
  | { ok: false; part: PhotoPart; problem: PhotoProblem };

export async function readPhotoFiles(form: FormData, options: { cardAlone?: boolean } = {}): Promise<ReadPhotos> {
  const found: Partial<Record<PhotoPart, CleanJpeg>> = {};
  for (const part of Object.keys(PHOTO_PARTS) as PhotoPart[]) {
    const value = form.get(part);
    if (value === null) continue;
    if (typeof value === 'string') return { ok: false, part, problem: 'not_jpeg' };
    const spec = PHOTO_PARTS[part];
    if (value.size > spec.maxBytes) return { ok: false, part, problem: 'too_big' };
    const clean = cleanJpeg(new Uint8Array(await value.arrayBuffer()));
    if (!clean) return { ok: false, part, problem: 'not_jpeg' };
    if (!spec.fits(clean.width, clean.height)) return { ok: false, part, problem: 'wrong_size' };
    found[part] = clean;
  }
  if (!found.small && !found.large) {
    if (!found.card) return { ok: true, files: null };
    return options.cardAlone ? { ok: true, files: null, cardAlone: found.card } : { ok: false, part: 'small', problem: 'missing' };
  }
  if (!found.small) return { ok: false, part: 'small', problem: 'missing' };
  if (!found.large) return { ok: false, part: 'large', problem: 'missing' };
  return { ok: true, files: { small: found.small, large: found.large, card: found.card ?? null } };
}

// ---------------------------------------------------------------------------------------
// Storage: R2 when the PHOTOS bucket is bound, memory in test mode without one.
// ---------------------------------------------------------------------------------------

interface Bucket {
  put(key: string, bytes: Uint8Array): Promise<void>;
  get(key: string): Promise<ReadableStream | Uint8Array | null>;
  delete(keys: string[]): Promise<void>;
}

const memory = new Map<string, Uint8Array>();

function bucket(env: CoreEnv): Bucket | null {
  const r2 = env.PHOTOS;
  if (r2) {
    return {
      async put(key, bytes) {
        await r2.put(key, bytes, { httpMetadata: { contentType: 'image/jpeg' } });
      },
      async get(key) {
        return (await r2.get(key))?.body ?? null;
      },
      async delete(keys) {
        await r2.delete(keys);
      },
    };
  }
  if (!isTestMode(env)) return null;
  return {
    async put(key, bytes) {
      memory.set(key, bytes);
      if (memory.size > 300) memory.delete(memory.keys().next().value!);
    },
    async get(key) {
      return memory.get(key) ?? null;
    },
    async delete(keys) {
      for (const key of keys) memory.delete(key);
    },
  };
}

export const photosConfigured = (env: AppEnv): boolean => bucket(env) !== null;

export interface StoredKeys {
  small: string;
  large: string;
  card: string | null;
}

/** Stores the files under one new random folder and returns their keys. */
export async function storePhotos(env: AppEnv, files: PhotoFiles): Promise<StoredKeys> {
  const store = bucket(env);
  if (!store) throw new Error('Photos are not configured: bind the PHOTOS bucket');
  const folder = `p/${crypto.randomUUID()}`;
  const keys: StoredKeys = {
    small: `${folder}/${PHOTO_PARTS.small.file}.jpg`,
    large: `${folder}/${PHOTO_PARTS.large.file}.jpg`,
    card: files.card ? `${folder}/${PHOTO_PARTS.card.file}.jpg` : null,
  };
  await Promise.all([
    store.put(keys.small, files.small.bytes),
    store.put(keys.large, files.large.bytes),
    files.card && keys.card ? store.put(keys.card, files.card.bytes) : Promise.resolve(),
  ]);
  return keys;
}

/**
 * A new share card on its own, when an edit keeps the photo but changes the name or dates.
 * It goes in a new folder: a new address, so no cache or link preview shows the old card.
 */
export async function storeCard(env: AppEnv, card: CleanJpeg): Promise<string> {
  const store = bucket(env);
  if (!store) throw new Error('Photos are not configured: bind the PHOTOS bucket');
  const key = `p/${crypto.randomUUID()}/${PHOTO_PARTS.card.file}.jpg`;
  await store.put(key, card.bytes);
  return key;
}

export async function deletePhotos(env: AppEnv, keys: StoredKeys): Promise<void> {
  await deleteKeys(env, [keys.small, keys.large, ...(keys.card ? [keys.card] : [])]);
}

/**
 * Deletes photo files the database let go of. With `origin`, also drops this data centre's
 * cached copy of /api/photos/<key>; other copies expire within a day (Cache-Control).
 */
export async function deleteKeys(env: CoreEnv, keys: string[], origin?: string): Promise<void> {
  const store = bucket(env);
  const ours = keys.filter((key) => PHOTO_KEY.test(key));
  if (!store || ours.length === 0) return;
  await store.delete(ours);
  if (origin && !isTestMode(env)) {
    await Promise.all(ours.map((key) => caches.default.delete(new Request(`${origin}/api/photos/${key}`))));
  }
}

/**
 * GET /api/photos/<key>. Production can point PHOTOS_BASE_URL at the bucket's own public
 * domain instead; this route keeps local development and a bare deployment working. Keys
 * are random, so an address only reaches the people the page was shown to.
 */
export async function servePhoto(request: Request, env: CoreEnv, ctx: ExecutionContext, key: string): Promise<Response> {
  if (!PHOTO_KEY.test(key)) return apiError(404, 'not_found');
  const cache = isTestMode(env) ? null : caches.default;
  const cacheKey = new Request(new URL(request.url).toString(), { method: 'GET' });
  const hit = await cache?.match(cacheKey);
  if (hit) return hit;

  const body = await bucket(env)?.get(key);
  if (!body) return apiError(404, 'not_found');
  const response = new Response(body, {
    headers: {
      'Content-Type': 'image/jpeg',
      // A day, not forever: a photo a moderator removes stops being served within a day.
      'Cache-Control': 'public, max-age=86400',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; sandbox",
      'Cross-Origin-Resource-Policy': 'same-origin',
    },
  });
  if (cache) ctx.waitUntil(cache.put(cacheKey, response.clone()));
  return response;
}
