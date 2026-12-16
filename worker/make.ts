import { manilaDay } from '../shared/dates.ts';
import { checkDraft, draftText } from '../shared/memorial-form.ts';
import type { MadeMemorial } from '../shared/types.ts';
import type { User } from './auth.ts';
import type { AppEnv } from './env.ts';
import { apiError, json } from './http.ts';
import { moderateImage, moderateText, type ModerationResult } from './moderation.ts';
import {
  deletePhotos,
  photosConfigured,
  readPhotoFiles,
  readUploadForm,
  storePhotos,
  type StoredKeys,
} from './photos.ts';
import { getStore, type NewPhoto } from './store.ts';

/**
 * POST /api/memorials, sent as multipart form data once the owner has signed in:
 *   pet        the form, as JSON (shared/memorial-form.ts checks it)
 *   small      400 x 400 JPEG          ┐ together, or neither
 *   large      square JPEG, ≤ 1200 px  ┘
 *   card       1200 x 630 JPEG share card (optional)
 *   sensitive  "1" if the owner ticked "sensitive photo"
 *
 * Screening decides what goes up at once (plan: "After automatic checks the firefly
 * appears"): words on the hold list or flagged text keep the whole memorial for a moderator;
 * a flagged photo keeps only the photo back, and the lantern shows the illustrated portrait
 * meanwhile. Nothing is ever rejected here for what it says; a person decides.
 */
export async function createMemorial(request: Request, env: AppEnv, user: User): Promise<Response> {
  const upload = await readUploadForm(request);
  if (!upload.ok) return upload.response;
  const { form } = upload;

  const petJson = form.get('pet');
  let raw: unknown = null;
  if (typeof petJson === 'string' && petJson.length <= 20_000) {
    try {
      raw = JSON.parse(petJson);
    } catch {
      raw = null;
    }
  }
  const checked = checkDraft(raw, manilaDay());
  if (!checked.ok) return apiError(422, 'invalid', { field: checked.field, problem: checked.problem });

  const photos = await readPhotoFiles(form);
  if (!photos.ok) return apiError(422, 'bad_photo', { part: photos.part, problem: photos.problem });
  if (photos.files && !photosConfigured(env)) return apiError(503, 'photos_unavailable');

  const sensitive = form.get('sensitive') === '1';
  const [textVerdict, imageVerdict] = await Promise.all<[Promise<ModerationResult>, Promise<ModerationResult>]>([
    moderateText(env, draftText(checked.pet)),
    photos.files ? moderateImage(env, photos.files.small.bytes) : Promise.resolve('ok'),
  ]);
  const hold = checked.hold !== null || textVerdict !== 'ok';

  let keys: StoredKeys | null = null;
  let photo: NewPhoto | null = null;
  if (photos.files) {
    // A sensitive photo gets no share card, so links to the memorial never show it.
    keys = await storePhotos(env, sensitive ? { ...photos.files, card: null } : photos.files);
    photo = { ...keys, sensitive, status: imageVerdict === 'ok' ? 'approved' : 'pending' };
  }

  let made: MadeMemorial | 'daily_limit';
  try {
    made = await getStore(env).createMemorial(user.id, checked.pet, hold, photo);
  } catch (error) {
    if (keys) await deletePhotos(env, keys).catch(() => undefined);
    throw error;
  }
  if (made === 'daily_limit') {
    if (keys) await deletePhotos(env, keys).catch(() => undefined);
    return apiError(429, 'daily_limit');
  }
  return json(made, { status: 201 });
}
