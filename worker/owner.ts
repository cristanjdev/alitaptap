import { manilaDay } from '../shared/dates.ts';
import { checkDraft, draftText } from '../shared/memorial-form.ts';
import { clearSignIn, type User } from './auth.ts';
import { isTestMode, photoUrl, type AppEnv } from './env.ts';
import { apiError, json, readJson } from './http.ts';
import { moderateImage, moderateText, type ModerationResult } from './moderation.ts';
import { checkPassword, deleteSignIn } from './passwords.ts';
import { deleteKeys, photosConfigured, readPhotoFiles, readUploadForm, storeCard, storePhotos } from './photos.ts';
import { getStore, type PhotoChange } from './store.ts';

/** The copy of the memorial cached for visitors (worker/api.ts, 15 seconds) goes at once. */
async function forgetCached(env: AppEnv, origin: string, slug: string): Promise<void> {
  if (isTestMode(env)) return;
  await caches.default.delete(new Request(`${origin}/api/memorials/${slug}`)).catch(() => false);
}

/**
 * The owner's tools (plan: owners "can hide messages, export everything, or delete").
 *
 * POST /api/memorials/:slug/edit, multipart like making one (worker/make.ts):
 *   pet        the whole form again, as JSON, checked and screened like a new memorial
 *   photo      "keep" (the default), "replace" (with small and large) or "remove"
 *   small, large, card     the new photo's copies, with photo=replace
 *   card       with photo=keep: a new share card, because the name or dates changed
 *   dropCard   "1" with photo=keep: the name or dates changed, but no new card was drawn
 *   sensitive  "1" if the kept or new photo is sensitive
 */
export async function editMemorial(request: Request, env: AppEnv, user: User, slug: string): Promise<Response> {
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

  const mode = form.get('photo') ?? 'keep';
  if (mode !== 'keep' && mode !== 'replace' && mode !== 'remove') return apiError(400, 'bad_form');
  const photos = await readPhotoFiles(form, { cardAlone: mode === 'keep' });
  if (!photos.ok) return apiError(422, 'bad_photo', { part: photos.part, problem: photos.problem });
  if (mode === 'replace' && !photos.files) return apiError(422, 'bad_photo', { part: 'small', problem: 'missing' });
  if (mode !== 'replace' && photos.files) return apiError(400, 'bad_form');
  if ((photos.files || photos.cardAlone) && !photosConfigured(env)) return apiError(503, 'photos_unavailable');

  const sensitive = form.get('sensitive') === '1';
  const [textVerdict, imageVerdict] = await Promise.all<[Promise<ModerationResult>, Promise<ModerationResult>]>([
    moderateText(env, draftText(checked.pet)),
    photos.files ? moderateImage(env, photos.files.small.bytes) : Promise.resolve('ok'),
  ]);
  const hold = checked.hold !== null || textVerdict !== 'ok';

  // Files stored for this edit, deleted again if the database turns it down.
  let stored: string[] = [];
  let change: PhotoChange;
  if (mode === 'replace') {
    // A sensitive photo gets no share card, so links to the memorial never show it.
    const keys = await storePhotos(env, sensitive ? { ...photos.files!, card: null } : photos.files!);
    stored = [keys.small, keys.large, ...(keys.card ? [keys.card] : [])];
    change = { action: 'replace', ...keys, sensitive, status: imageVerdict === 'ok' ? 'approved' : 'pending' };
  } else if (mode === 'remove') {
    change = { action: 'remove' };
  } else {
    change = { action: 'keep', sensitive };
    if (!sensitive && photos.cardAlone) {
      const card = await storeCard(env, photos.cardAlone);
      stored = [card];
      change.card = card;
    } else if (form.get('dropCard') === '1') {
      change.card = null;
    }
  }

  const origin = new URL(request.url).origin;
  let result;
  try {
    result = await getStore(env).updateMemorial(user.id, slug, checked.pet, hold, change);
  } catch (error) {
    await deleteKeys(env, stored).catch(() => undefined);
    throw error;
  }
  if (result === 'not_found') {
    await deleteKeys(env, stored).catch(() => undefined);
    return apiError(404, 'not_found');
  }
  const { purge, ...edited } = result;
  await deleteKeys(env, purge, origin).catch((error: unknown) => console.error('Photo files left behind after an edit', purge, error));
  await forgetCached(env, origin, slug);
  return json(edited);
}

/** POST /api/memorials/:slug/delete: the memorial and everything on it, for good. */
export async function deleteMemorial(request: Request, env: AppEnv, user: User, slug: string): Promise<Response> {
  const result = await getStore(env).deleteMemorial(user.id, slug);
  if (result === 'not_found') return apiError(404, 'not_found');
  const origin = new URL(request.url).origin;
  await deleteKeys(env, result.purge, origin).catch((error: unknown) =>
    console.error('Photo files left behind after a delete', result.purge, error),
  );
  await forgetCached(env, origin, slug);
  return json({ ok: true });
}

/**
 * POST /api/me/delete {password}: the account, every memorial it made and their photos, for
 * good. The password is asked again, so a phone left signed in is not enough.
 */
export async function deleteAccount(request: Request, env: AppEnv, user: User): Promise<Response> {
  const body = await readJson(request);
  const checked = await checkPassword(env, user.email, typeof body.password === 'string' ? body.password : '');
  if (checked === 'slow_down') return apiError(429, 'slow_down');
  if (checked === 'unavailable') return apiError(502, 'auth_unavailable');
  // A different id: the address has a newer account, and this sign-in is left from the old one.
  if (checked === 'bad_password' || checked.id !== user.id) return apiError(400, 'bad_password');

  const { purge, slugs } = await getStore(env).deleteAccount(user.id);
  const origin = new URL(request.url).origin;
  await deleteKeys(env, purge, origin).catch((error: unknown) =>
    console.error('Photo files left behind after deleting an account', purge, error),
  );
  await Promise.all(slugs.map((slug) => forgetCached(env, origin, slug)));
  try {
    await deleteSignIn(env, user.id);
  } catch (error) {
    // Still signed in, so trying again finishes it.
    console.error('Account data deleted but the sign-in remains', user.id, error);
    return apiError(502, 'sign_in_left');
  }
  return json({ ok: true }, { headers: clearSignIn(request) });
}

/** POST /api/messages/:id/hide: the owner hides a message on their pet's page at once. */
export async function hideMessage(env: AppEnv, user: User, id: string): Promise<Response> {
  return (await getStore(env).hideMessage(user.id, id)) ? json({ ok: true }) : apiError(404, 'not_found');
}

/** GET /api/me/export: everything the owner made, as a JSON file, photos as full addresses. */
export async function exportData(request: Request, env: AppEnv, user: User): Promise<Response> {
  const origin = new URL(request.url).origin;
  const address = (key: string | null) => {
    const url = photoUrl(env, key);
    return url && new URL(url, origin).toString();
  };
  const pets = (await getStore(env).exportFor(user.id)).map((pet) => ({
    ...pet,
    photos: pet.photos.map((photo) => ({
      ...photo,
      small: address(photo.small),
      large: address(photo.large),
      card: address(photo.card),
    })),
  }));
  const reminders = await getStore(env).remindersOf(user.id);
  const body = { exportedAt: new Date().toISOString(), site: origin, account: { email: user.email }, memorials: pets, reminders };
  return new Response(JSON.stringify(body, null, 2), {
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Disposition': `attachment; filename="alitaptap-${manilaDay()}.json"`,
      'Cache-Control': 'no-store',
    },
  });
}
