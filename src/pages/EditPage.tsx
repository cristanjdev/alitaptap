import { useEffect, useId, useRef, useState, type ChangeEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { manilaDay } from '../../shared/dates.ts';
import { checkDraft, type DraftField, type DraftProblem } from '../../shared/memorial-form.ts';
import { memorialPath, withLang } from '../../shared/paths.ts';
import { placeName } from '../../shared/places.ts';
import type { Memorial } from '../../shared/types.ts';
import { ApiError, api, errorKey } from '../api.ts';
import { Dialog } from '../components/Dialog.tsx';
import { Footer } from '../components/Header.tsx';
import { Icon } from '../components/Icon.tsx';
import { LanternPreviewCard } from '../components/LanternPreviewCard.tsx';
import { AboutFields, draftOf, fieldsOf, StoryFields, type Fields } from '../components/MemorialFields.tsx';
import { PetPortrait } from '../components/PetPortrait.tsx';
import { PhotoCrop } from '../components/PhotoCrop.tsx';
import { SignInForm } from '../components/SignInForm.tsx';
import { useT } from '../i18n.ts';
import { isSignedIn, signInChanged } from '../lib/account.ts';
import { lifeYears } from '../lib/format.ts';
import { useTitle } from '../lib/hooks.ts';
import { centredCrop, cropSide, openPicture, preparePhoto, SMALL_SIZE, type Crop, type Picture } from '../lib/photo.ts';
import { renderBestShareCardJpeg, shareCardBio, type CardContent } from '../lib/share-card.ts';

/**
 * "Change memorial" (plan: owners can change a memorial, hide messages, export everything,
 * or delete): the same fields as making one, on one page, and the photo kept, swapped or
 * removed. Only the owner gets the form; the Worker checks again on every save.
 */

type State =
  | { status: 'loading' }
  | { status: 'signedOut' }
  | { status: 'notOwner' }
  | { status: 'ready'; memorial: Memorial }
  | { status: 'error'; error: unknown };

/** /edit/:slug. A new slug starts afresh. */
export default function EditRoute() {
  const { slug = '' } = useParams();
  return <EditPage key={slug} slug={slug} />;
}

function EditPage({ slug }: { slug: string }) {
  const { t, lang } = useT();
  const [state, setState] = useState<State>(() => (isSignedIn() ? { status: 'loading' } : { status: 'signedOut' }));
  const [attempt, setAttempt] = useState(0);

  useTitle(`${t('edit.title')} · Alitaptap`);

  useEffect(() => {
    if (state.status !== 'loading') return;
    let live = true;
    (async (): Promise<State> => {
      const me = await api.me();
      if (!me.user) {
        signInChanged();
        return { status: 'signedOut' };
      }
      try {
        const memorial = await api.memorial(slug);
        return memorial.isOwner ? { status: 'ready', memorial } : { status: 'notOwner' };
      } catch (error) {
        if (error instanceof ApiError && (error.status === 403 || error.status === 404)) return { status: 'notOwner' };
        throw error;
      }
    })().then(
      (next) => live && setState(next),
      (error: unknown) => live && setState({ status: 'error', error }),
    );
    return () => {
      live = false;
    };
  }, [state.status, slug, attempt]);

  if (state.status === 'ready') {
    return <EditForm memorial={state.memorial} onGone={() => setState({ status: 'notOwner' })} />;
  }

  return (
    <div className="page-light">
      <main id="main" className="page-narrow make-page">
        {state.status === 'loading' && <p className="muted" role="status">…</p>}
        {state.status === 'signedOut' && (
          <section className="auth-card" aria-labelledby="edit-signin-title">
            <h1 id="edit-signin-title" className="page-title">{t('edit.title')}</h1>
            <p className="muted">{t('edit.signIn')}</p>
            <SignInForm onSignedIn={() => setState({ status: 'loading' })} />
          </section>
        )}
        {state.status === 'notOwner' && (
          <div className="notice">
            <h1>{t('edit.notOwner.title')}</h1>
            <p>{t('edit.notOwner.body')}</p>
            <Link className="btn btn-gold" to={withLang('/sign-in', lang)}>{t('account.title')}</Link>
          </div>
        )}
        {state.status === 'error' && (
          <div className="notice">
            <h1>{t('errors.loadFailed')}</h1>
            <p>{t(`errors.${errorKey(state.error)}`)}</p>
            <button
              type="button"
              className="btn btn-dark"
              onClick={() => {
                setState({ status: 'loading' });
                setAttempt((n) => n + 1);
              }}
            >
              {t('errors.retry')}
            </button>
          </div>
        )}
      </main>
      <Footer />
    </div>
  );
}

type PhotoMode = 'keep' | 'replace' | 'remove';
type Saving = null | 'preparing' | 'saving';

/** What a share card says: a new card is drawn when it changes. */
const cardWords = (fields: Fields): string =>
  `${fields.name.trim()}\n${lifeYears(draftOf(fields)) || fields.species}`;

/** The saved photo, for drawing a new share card. Same-site photos never taint the canvas. */
async function loadImage(url: string): Promise<HTMLImageElement> {
  const image = new Image();
  if (new URL(url, window.location.href).origin !== window.location.origin) image.crossOrigin = 'anonymous';
  image.src = url;
  await image.decode();
  return image;
}

function EditForm({ memorial, onGone }: { memorial: Memorial; onGone: () => void }) {
  const { t, lang } = useT();
  const navigate = useNavigate();
  const { slug } = memorial;
  const current = memorial.photo;
  const markedBefore = current ? (current.marked ?? current.sensitive) : false;
  const [original] = useState(() => fieldsOf(memorial));
  const [fields, setFields] = useState<Fields>(original);
  const [mode, setMode] = useState<PhotoMode>('keep');
  const [picture, setPicture] = useState<Picture | null>(null);
  const [crop, setCrop] = useState<Crop>({ cx: 0, cy: 0, zoom: 1 });
  const [sensitive, setSensitive] = useState(markedBefore);
  const [photoError, setPhotoError] = useState('');
  const [opening, setOpening] = useState(false);
  const [problem, setProblem] = useState<{ field: DraftField; problem: DraftProblem } | null>(null);
  const [saving, setSaving] = useState<Saving>(null);
  const [saveError, setSaveError] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  const fileInput = useRef<HTMLInputElement>(null);
  const formId = useId();
  const deleteTitle = useId();
  const today = manilaDay();
  const petName = fields.name.trim() || memorial.name;

  // The new photo's address is a local object URL; free it when it changes or the page closes.
  useEffect(() => () => {
    if (picture) URL.revokeObjectURL(picture.url);
  }, [picture]);

  const set = <K extends keyof Fields>(key: K, value: Fields[K]) => {
    setFields((now) => ({ ...now, [key]: value }));
    if (problem?.field === key) setProblem(null);
  };

  const errorFor = (field: DraftField): string | null =>
    problem?.field === field ? t(`make.problems.${problem.problem}`) : null;

  const showProblem = (field: DraftField, found: DraftProblem) => {
    setProblem({ field, problem: found });
    requestAnimationFrame(() => document.getElementById(`make-${field}`)?.focus());
  };

  const choosePhoto = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setPhotoError('');
    setOpening(true);
    try {
      const opened = await openPicture(file);
      setPicture(opened);
      setCrop(centredCrop(opened));
      setMode('replace');
      // A new photo starts unmarked, as when making a memorial.
      setSensitive(false);
    } catch {
      setPhotoError(t('make.photo.unreadable'));
    } finally {
      setOpening(false);
    }
  };

  const keepOld = () => {
    setPicture(null);
    setMode('keep');
    setSensitive(markedBefore);
  };

  const save = async () => {
    const check = checkDraft(draftOf(fields), today);
    if (!check.ok) return showProblem(check.field, check.problem);
    const pet = check.pet;
    const petPlace = placeName(pet.place);
    const petYears = lifeYears(pet);
    const plaqueSubtitle = [petYears, petPlace].filter(Boolean).join(' · ');
    const card = (photo: CanvasImageSource): CardContent => ({
      name: pet.name,
      line: shareCardBio({
        kind: pet.breed?.trim() || t(`species.${pet.species}`),
        place: petPlace,
        years: petYears,
      }),
      eyebrow: t('made.cardEyebrow'),
      invite: t('memorial.lightFor', { name: pet.name }),
      photo,
      species: pet.species,
      seed: pet.name,
      host: window.location.host,
    });
    setSaveError('');
    setSaving('preparing');
    try {
      const form = new FormData();
      form.append('pet', JSON.stringify(pet));
      if (mode === 'replace' && picture) {
        form.append('photo', 'replace');
        const prepared = await preparePhoto(picture, crop);
        form.append('small', prepared.small, 'small.jpg');
        form.append('large', prepared.large, 'large.jpg');
        if (sensitive) form.append('sensitive', '1');
        else form.append('card', await renderBestShareCardJpeg(card(prepared.largeCanvas), { subtitle: plaqueSubtitle }), 'card.jpg');
      } else if (mode === 'remove' && current) {
        form.append('photo', 'remove');
      } else if (current) {
        form.append('photo', 'keep');
        if (sensitive) {
          form.append('sensitive', '1');
        } else {
          // The share card shows the name and years: draw it again when they change, or
          // when there is none yet (the photo was sensitive, or drawing failed before).
          const wordsChanged = cardWords(fields) !== cardWords(original);
          if (wordsChanged || markedBefore || !current.card) {
            try {
              const image = await loadImage(current.large ?? current.small ?? '');
              form.append('card', await renderBestShareCardJpeg(card(image), { subtitle: plaqueSubtitle }), 'card.jpg');
            } catch {
              // An old card would show the old name: links then show the photo itself.
              if (wordsChanged) form.append('dropCard', '1');
            }
          }
        }
      }
      setSaving('saving');
      const edited = await api.editMemorial(slug, form);
      navigate(memorialPath(slug, lang), { state: { edited } });
    } catch (cause) {
      setSaving(null);
      if (cause instanceof ApiError) {
        if (cause.code === 'invalid') return showProblem(cause.details.field as DraftField, cause.details.problem as DraftProblem);
        if (cause.code === 'not_found' || cause.code === 'sign_in_required') {
          if (cause.code === 'sign_in_required') signInChanged();
          return onGone();
        }
        if (cause.code === 'bad_photo') return setSaveError(t('make.save.photo'));
        if (cause.code === 'photos_unavailable') return setSaveError(t('make.save.photos_unavailable'));
      }
      setSaveError(cause instanceof Error && cause.message === 'too_big' ? t('make.save.photo') : t(`errors.${errorKey(cause)}`));
    }
  };

  const remove = async () => {
    setDeleteError('');
    setDeleting(true);
    try {
      await api.deleteMemorial(slug);
      navigate(withLang('/sign-in', lang), { state: { deleted: memorial.name } });
    } catch (cause) {
      setDeleting(false);
      setDeleteError(t(`errors.${errorKey(cause)}`));
    }
  };

  const showSensitive = mode === 'replace' ? picture !== null : mode === 'keep' && current !== null;
  const saveLabel = saving === 'preparing' ? t('make.save.preparing') : saving === 'saving' ? t('make.save.saving') : t('edit.save');

  const sensitiveControl = showSensitive && (
    <div className={sensitive ? 'sensitive-row on' : 'sensitive-row'}>
      <span className="sensitive-toggle-title" id="edit-sensitive-photo-label">{t('make.photo.sensitive')}</span>
      <button
        type="button"
        role="switch"
        aria-checked={sensitive}
        aria-labelledby="edit-sensitive-photo-label"
        aria-describedby="edit-sensitive-photo-hint"
        className={sensitive ? 'sensitive-seg on' : 'sensitive-seg'}
        onClick={() => setSensitive((on) => !on)}
      >
        <span className="sensitive-seg-thumb" aria-hidden="true" />
        <span className="sensitive-seg-opt" aria-hidden="true">
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7-11-7-11-7z" />
            <circle cx="12" cy="12" r="3" />
          </svg>
          {t('make.photo.sensitiveShow')}
        </span>
        <span className="sensitive-seg-opt" aria-hidden="true">
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M17.94 17.94A10.94 10.94 0 0 1 12 20c-7 0-11-8-11-8a21.8 21.8 0 0 1 5.06-5.94" />
            <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a21.8 21.8 0 0 1-2.16 3.19" />
            <line x1="1" y1="1" x2="23" y2="23" />
          </svg>
          {t('make.photo.sensitiveAction')}
        </span>
      </button>
      <p className="sensitive-toggle-hint" id="edit-sensitive-photo-hint">{t('make.photo.sensitiveHint')}</p>
    </div>
  );

  return (
    <div className="page-light">
      <main id="main" className="page-shell make-page edit-page">
        <header className="page-hero edit-hero">
          <div className="page-hero-inner">
            <div className="edit-hero-row">
              <div className="edit-hero-left">
                <Link className="pill" to={memorialPath(slug, lang)}>
                  <Icon name="back" size={16} />
                  {t('edit.back', { name: memorial.name })}
                </Link>
                <h1>{t('edit.title')}</h1>
              </div>
              <div className="edit-hero-actions">
                <Link className="btn btn-outline" to={memorialPath(slug, lang)}>
                  {t('edit.cancel')}
                </Link>
                <button type="submit" form={formId} className="btn btn-gold" disabled={saving !== null}>
                  {saveLabel}
                </button>
              </div>
            </div>
            {memorial.hidden && <p className="owner-note">{t('edit.hiddenNote')}</p>}
          </div>
        </header>

        <div className="page-wide edit-body">
          <div className="edit-grid">
            <form
              id={formId}
              className="edit-form"
              noValidate
              onSubmit={(event) => {
                event.preventDefault();
                void save();
              }}
            >
              <section id="edit-photo" className="make-step edit-section" aria-labelledby="edit-photo-title">
                <h2 id="edit-photo-title">{t('edit.photo.title')}</h2>
                <input ref={fileInput} type="file" accept="image/*" className="visually-hidden" tabIndex={-1} aria-hidden="true" onChange={(e) => void choosePhoto(e)} />
                {mode === 'replace' && picture ? (
                  <>
                    <PhotoCrop picture={picture} crop={crop} onChange={setCrop} blurred={sensitive}>
                      {Math.min(picture.width, picture.height) < SMALL_SIZE && <p className="muted small-print">{t('make.photo.small')}</p>}
                      <div className="make-photo-buttons">
                        <button type="button" className="btn btn-outline" onClick={() => fileInput.current?.click()}>
                          <Icon name="photo" size={16} />
                          {t('make.photo.another')}
                        </button>
                        {current && (
                          <button type="button" className="link-button" onClick={keepOld}>
                            {t('edit.photo.keepOld')}
                          </button>
                        )}
                        <button
                          type="button"
                          className="btn btn-outline photo-remove-btn"
                          onClick={() => {
                            setPicture(null);
                            setMode(current ? 'remove' : 'keep');
                          }}
                        >
                          <Icon name="trash" size={16} />
                          {t('make.photo.remove')}
                        </button>
                      </div>
                    </PhotoCrop>
                    {sensitiveControl}
                  </>
                ) : mode === 'keep' && current ? (
                  <div className="edit-photo-row">
                    <div className="edit-photo-thumb">
                      <img
                        className={sensitive ? 'edit-photo blurred' : 'edit-photo'}
                        src={current.large ?? current.small ?? ''}
                        alt={t('memorial.photoAlt', { name: memorial.name })}
                        width={148}
                        height={148}
                      />
                    </div>
                    <div className="edit-photo-controls">
                      {current.pending && <p className="owner-note small">{t('memorial.photoPendingNote')}</p>}
                      {current.reported && <p className="owner-note small">{t('edit.photo.reported')}</p>}
                      <div className="edit-photo-buttons">
                        <button type="button" className="btn btn-outline" onClick={() => fileInput.current?.click()} disabled={opening}>
                          <Icon name="photo" size={16} />
                          {opening ? t('make.photo.reading') : t('edit.photo.change')}
                        </button>
                        <button
                          type="button"
                          className="btn btn-outline photo-remove-btn"
                          onClick={() => setMode('remove')}
                        >
                          <Icon name="trash" size={16} />
                          {t('make.photo.remove')}
                        </button>
                      </div>
                      {sensitiveControl}
                    </div>
                  </div>
                ) : (
                  <>
                    {mode === 'remove' && (
                      <p className="owner-note small">
                        {t('edit.photo.removed')}{' '}
                        <button type="button" className="link-button" onClick={keepOld}>
                          {t('edit.photo.undo')}
                        </button>
                      </p>
                    )}
                    <button type="button" className="photo-pick" onClick={() => fileInput.current?.click()} disabled={opening}>
                      <Icon name="photo" size={32} />
                      <span>{opening ? t('make.photo.reading') : t('make.photo.choose')}</span>
                    </button>
                    <p className="muted small-print">{t('edit.photo.none')}</p>
                  </>
                )}
                {photoError && <p className="form-error" role="alert">{photoError}</p>}
              </section>

              <section id="edit-about" className="make-step edit-section" aria-labelledby="edit-about-title">
                <h2 id="edit-about-title">{t('make.about.title', { name: petName })}</h2>
                <AboutFields fields={fields} set={set} errorFor={errorFor} petName={petName} today={today} />
              </section>

              <section id="edit-story" className="make-step edit-section" aria-labelledby="edit-story-title">
                <div className="make-step-head">
                  <h2 id="edit-story-title">{t('make.story.title')}</h2>
                  <span className="optional-group-badge">{t('make.about.optionalTitle')}</span>
                </div>
                <StoryFields fields={fields} set={set} errorFor={errorFor} petName={petName} />
              </section>

              <div className="edit-save-bar">
                <div className="edit-save-copy">
                  <p className="muted small-print">{t('edit.checkNote')}</p>
                  {saveError && <p className="form-error" role="alert">{saveError}</p>}
                </div>
                <div className="edit-save-buttons">
                  <Link className="btn btn-outline" to={memorialPath(slug, lang)}>
                    {t('edit.cancel')}
                  </Link>
                  <button type="submit" className="btn btn-gold" disabled={saving !== null}>
                    {saveLabel}
                  </button>
                </div>
              </div>
            </form>

            <div className="edit-aside">
              <nav className="edit-nav" aria-label={t('edit.title')}>
                <a className="edit-nav-link" href="#edit-photo">{t('edit.photo.title')}</a>
                <a className="edit-nav-link" href="#edit-about">{t('make.steps.about')}</a>
                <a className="edit-nav-link" href="#edit-story">{t('make.steps.story')}</a>
                <a className="edit-nav-link danger" href="#edit-delete">{t('edit.delete.title')}</a>
              </nav>

              <LanternPreviewCard
                fields={fields}
                className="make-preview edit-preview"
                media={
                  mode === 'replace' && picture ? (
                    (() => {
                      const side = cropSide(picture, crop.zoom);
                      return (
                        <div className="make-preview-inner">
                          <img
                            src={picture.url}
                            alt=""
                            className={sensitive ? 'make-preview-photo blurred' : 'make-preview-photo'}
                            style={{
                              left: `${(0.5 - crop.cx / side) * 100}%`,
                              top: `${(0.5 - crop.cy / side) * 100}%`,
                              width: `${(picture.width / side) * 100}%`,
                              height: `${(picture.height / side) * 100}%`,
                            }}
                          />
                        </div>
                      );
                    })()
                  ) : mode === 'keep' && current ? (
                    <div className="make-preview-inner">
                      <img
                        src={current.large ?? current.small ?? ''}
                        alt=""
                        className={sensitive ? 'make-preview-photo make-preview-photo-fit blurred' : 'make-preview-photo make-preview-photo-fit'}
                      />
                    </div>
                  ) : (
                    <PetPortrait
                      slug={slug}
                      species={fields.species || 'aspin'}
                      alt=""
                      size={180}
                    />
                  )
                }
              />
            </div>

            <section id="edit-delete" className="danger-zone edit-danger" aria-labelledby="edit-delete-title">
              <div className="edit-danger-copy">
                <h2 id="edit-delete-title">{t('edit.delete.title')}</h2>
                <p className="muted">{t('edit.delete.body', { name: memorial.name })}</p>
              </div>
              <button type="button" className="btn btn-danger" onClick={() => setConfirmDelete(true)}>
                {t('edit.delete.button')}
              </button>
            </section>
          </div>
        </div>
      </main>
      <Footer />

      <Dialog open={confirmDelete} onClose={() => setConfirmDelete(false)} labelledBy={deleteTitle}>
        <div className="dialog-body">
          <h2 id={deleteTitle}>{t('edit.delete.confirmTitle', { name: memorial.name })}</h2>
          <p>{t('edit.delete.confirmBody', { name: memorial.name })}</p>
          {deleteError && <p className="form-error" role="alert">{deleteError}</p>}
          <div className="dialog-actions">
            <button type="button" className="btn btn-outline" onClick={() => setConfirmDelete(false)} disabled={deleting} autoFocus>
              {t('edit.delete.keep')}
            </button>
            <button type="button" className="btn btn-danger" onClick={() => void remove()} disabled={deleting}>
              {deleting ? t('edit.delete.deleting') : t('edit.delete.confirm')}
            </button>
          </div>
        </div>
      </Dialog>
    </div>
  );
}
