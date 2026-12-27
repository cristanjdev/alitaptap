import { useEffect, useRef, useState, type ChangeEvent, type ReactNode, type RefObject } from 'react';
import { Link, useNavigate } from 'react-router';
import { manilaDay } from '../../shared/dates.ts';
import { checkDraft, type DraftField, type DraftProblem } from '../../shared/memorial-form.ts';
import { memorialPath, parkPath, withLang } from '../../shared/paths.ts';
import { placeName } from '../../shared/places.ts';
import { ApiError, api, errorKey } from '../api.ts';
import { Footer } from '../components/Header.tsx';
import { Icon } from '../components/Icon.tsx';
import { LanternPreviewCard } from '../components/LanternPreviewCard.tsx';
import { Loading } from '../components/Loading.tsx';
import { AboutFields, draftOf, EMPTY_FIELDS, StoryFields, useParkFor, type Fields } from '../components/MemorialFields.tsx';
import { PetPortrait } from '../components/PetPortrait.tsx';
import { PhotoCrop } from '../components/PhotoCrop.tsx';
import { SignInForm, type SignInStage } from '../components/SignInForm.tsx';
import { useT } from '../i18n.ts';
import { signInChanged, useSignedIn } from '../lib/account.ts';
import { lifeYears, longDate } from '../lib/format.ts';
import { useReducedMotion, useTitle } from '../lib/hooks.ts';
import { centredCrop, cropSide, openPicture, preparePhoto, SMALL_SIZE, type Crop, type Picture } from '../lib/photo.ts';
import { detectQuality } from '../park/quality.ts';
import { keepCard, renderBestShareCardJpeg, shareCardBio } from '../lib/share-card.ts';

/**
 * "Make a memorial" (plan: Create a memorial): a photo, a few details, a few lines, then
 * creating an account or signing in, last, so nobody has to make an account before they know
 * what they are making. The words are kept in this tab while the owner goes to their email.
 */

const STORE_KEY = 'alitaptap-make-v2';

function savedFields(): Fields {
  try {
    sessionStorage.removeItem('alitaptap-make');
    const saved = JSON.parse(sessionStorage.getItem(STORE_KEY) ?? 'null') as Partial<Fields> | null;
    return saved && typeof saved === 'object' ? { ...EMPTY_FIELDS, ...saved } : EMPTY_FIELDS;
  } catch {
    return EMPTY_FIELDS;
  }
}

const STEPS = ['photo', 'about', 'story', 'save'] as const;
type Step = 0 | 1 | 2 | 3;

const FIELD_STEP: Record<DraftField, Step> = {
  name: 1,
  species: 1,
  breed: 1,
  sex: 1,
  place: 1,
  born: 1,
  adopted: 1,
  passed: 1,
  bornYear: 1,
  passedYear: 1,
  deathWording: 1,
  story: 2,
  favourite: 2,
  favouriteLabel: 2,
  markedDates: 2,
  visibility: 2,
};

type Saving = null | 'preparing' | 'saving';

export default function MakePage() {
  const { t, lang } = useT();
  const navigate = useNavigate();
  const signedInHint = useSignedIn();
  const reducedMotion = useReducedMotion();
  const [step, setStep] = useState<Step>(0);
  const [stepDir, setStepDir] = useState<'none' | 'forward' | 'backward'>('none');
  const [fields, setFields] = useState<Fields>(savedFields);
  const [picture, setPicture] = useState<Picture | null>(null);
  const [crop, setCrop] = useState<Crop>({ cx: 0, cy: 0, zoom: 1 });
  const [sensitive, setSensitive] = useState(false);
  const [photoError, setPhotoError] = useState('');
  const [opening, setOpening] = useState(false);
  const [problem, setProblem] = useState<{ field: DraftField; problem: DraftProblem } | null>(null);
  const [account, setAccount] = useState<{ checked: boolean; email: string | null; ended?: boolean }>({ checked: false, email: null });
  const [saving, setSaving] = useState<Saving>(null);
  const [saveError, setSaveError] = useState('');
  const [signInStage, setSignInStage] = useState<SignInStage>('register');
  const heading = useRef<HTMLHeadingElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const firstStep = useRef(true);
  const today = manilaDay();

  useTitle(`${t('make.title')} · Alitaptap`);

  useEffect(() => {
    try {
      sessionStorage.setItem(STORE_KEY, JSON.stringify(fields));
    } catch {
      // Private browsing: the words just aren't kept if the tab reloads.
    }
  }, [fields]);

  // The photo's address is a local object URL; free it when the photo changes or the page closes.
  useEffect(() => () => {
    if (picture) URL.revokeObjectURL(picture.url);
  }, [picture]);

  const goToStep = (nextStep: Step) => {
    if (nextStep === step) return;
    if (nextStep !== 3) setSignInStage('register');
    setStepDir(nextStep > step ? 'forward' : 'backward');
    setStep(nextStep);
  };

  useEffect(() => {
    if (firstStep.current) {
      firstStep.current = false;
      return;
    }
    heading.current?.focus({ preventScroll: true });
    window.scrollTo({ top: 0, behavior: reducedMotion ? 'auto' : 'smooth' });
  }, [step, reducedMotion]);

  // On the last step, find out who is signed in (the hint cookie can be stale).
  useEffect(() => {
    if (step !== 3 || account.checked) return;
    if (!signedInHint) {
      setAccount({ checked: true, email: null });
      return;
    }
    let live = true;
    api.me().then(
      (me) => live && setAccount({ checked: true, email: me.user?.email ?? null }),
      () => live && setAccount({ checked: true, email: null }),
    );
    return () => {
      live = false;
    };
  }, [step, account.checked, signedInHint]);

  const set = <K extends keyof Fields>(key: K, value: Fields[K]) => {
    setFields((current) => ({ ...current, [key]: value }));
    if (problem?.field === key) setProblem(null);
  };

  const petName = fields.name.trim() || t('make.yourPet');
  const draft = draftOf(fields);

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
    } catch {
      setPhotoError(t('make.photo.unreadable'));
    } finally {
      setOpening(false);
    }
  };

  /** Checks the whole form; stops at the first problem on or before `upTo`. */
  const firstProblem = (upTo: Step) => {
    const check = checkDraft(draft, today);
    if (check.ok || FIELD_STEP[check.field] > upTo) return null;
    return { field: check.field, problem: check.problem };
  };

  const next = () => {
    const found = firstProblem(step);
    if (found) {
      setProblem(found);
      goToStep(FIELD_STEP[found.field]);
      requestAnimationFrame(() => document.getElementById(`make-${found.field}`)?.focus());
      return;
    }
    setProblem(null);
    goToStep(Math.min(3, step + 1) as Step);
  };

  const save = async () => {
    const check = checkDraft(draft, today);
    if (!check.ok) {
      setProblem({ field: check.field, problem: check.problem });
      goToStep(FIELD_STEP[check.field]);
      return;
    }
    const pet = check.pet;
    setSaveError('');
    setSaving('preparing');
    try {
      const form = new FormData();
      form.append('pet', JSON.stringify(pet));
      let card: Blob | null = null;
      if (picture) {
        const prepared = await preparePhoto(picture, crop);
        form.append('small', prepared.small, 'small.jpg');
        form.append('large', prepared.large, 'large.jpg');
        if (sensitive) {
          form.append('sensitive', '1');
        } else {
          const petPlace = placeName(pet.place);
          const petYears = lifeYears(pet, lang);
          card = await renderBestShareCardJpeg(
            {
              name: pet.name,
              line: shareCardBio({
                kind: pet.breed?.trim() || t(`species.${pet.species}`),
                place: petPlace,
                years: petYears,
              }),
              eyebrow: t('made.cardEyebrow'),
              invite: t('memorial.lightFor', { name: pet.name }),
              photo: prepared.largeCanvas,
              species: pet.species,
              seed: pet.name,
              host: window.location.host,
            },
            { subtitle: petYears },
          );
          form.append('card', card, 'card.jpg');
        }
      }
      setSaving('saving');
      const made = await api.makeMemorial(form);
      if (card) keepCard(made.slug, card);
      try {
        sessionStorage.removeItem(STORE_KEY);
      } catch {
        // Nothing kept, nothing to clear.
      }
      // In the parks now: they watch its tree grow there first, and its page comes after.
      const { webgl2, saveData } = detectQuality();
      const lantern =
        made.status === 'published' && pet.visibility === 'public' && webgl2 && !saveData
          ? await api.memorial(made.slug).then((memorial) => memorial.lantern, () => null)
          : null;
      navigate(lantern ? parkPath(lantern.place, lang, made.slug) : memorialPath(made.slug, lang), { state: { made } });
    } catch (cause) {
      setSaving(null);
      if (cause instanceof ApiError) {
        if (cause.code === 'sign_in_required') {
          // The page thought they were signed in; say why it asks again.
          setSignInStage('sign-in');
          setAccount({ checked: true, email: null, ended: true });
          signInChanged();
          return;
        }
        if (cause.code === 'invalid') {
          const field = cause.details.field as DraftField;
          setProblem({ field, problem: cause.details.problem as DraftProblem });
          goToStep(FIELD_STEP[field] ?? 1);
          return;
        }
        if (cause.code === 'bad_photo') {
          setSaveError(t('make.save.photo'));
          return;
        }
        if (cause.code === 'daily_limit' || cause.code === 'photos_unavailable') {
          setSaveError(t(`make.save.${cause.code}`));
          return;
        }
      }
      setSaveError(cause instanceof Error && cause.message === 'too_big' ? t('make.save.photo') : t(`errors.${errorKey(cause)}`));
    }
  };

  /** A field's error, if the current problem is about it. */
  const errorFor = (field: DraftField): string | null =>
    problem?.field === field ? t(`make.problems.${problem.problem}`) : null;

  const stepName = t(`make.steps.${STEPS[step]}`);
  const isSaveStep = step === 3;
  const isSaveReady = isSaveStep && Boolean(account.checked && account.email);
  const stepStageClass = isSaveStep
    ? 'make-step-stage step-reveal'
    : stepDir === 'forward'
      ? 'make-step-stage step-enter-forward'
      : stepDir === 'backward'
        ? 'make-step-stage step-enter-backward'
        : 'make-step-stage';

  const previewCard = (
    <LanternPreviewCard
      className="make-preview"
      fields={fields}
      media={
        picture ? (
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
        ) : (
          <PetPortrait
            slug={fields.name.trim() || 'preview'}
            species={fields.species || 'aspin'}
            alt=""
            size={180}
          />
        )
      }
    />
  );

  return (
    <div className="page-light">
      <main id="main" className="page-shell make-page">
        <header className="page-hero">
          <div className="page-hero-inner">
            <div className="page-hero-title">
              <h1>{t('make.title')}</h1>
              <div className={step === 0 ? 'hero-lead-collapse open' : 'hero-lead-collapse'} aria-hidden={step !== 0}>
                <p className="page-hero-lead">{t('make.intro')}</p>
              </div>
            </div>

            <ol className="make-progress" aria-label={t('make.step', { n: step + 1, total: STEPS.length, name: stepName })}>
              {STEPS.map((key, index) => {
                const isDone = index < step;
                const isCurrent = index === step;
                const label = t(`make.steps.${key}`);
                const badge = (
                  <>
                    <span className="make-step-num" aria-hidden="true">
                      {isDone ? (
                        <svg width="14" height="14" viewBox="0 0 16 16" fill="none">
                          <path d="M3.2 8.4L6.4 11.6L12.8 4.8" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" />
                        </svg>
                      ) : (
                        index + 1
                      )}
                    </span>
                    <span className="make-step-label">{label}</span>
                  </>
                );
                return (
                  <li key={key} className={isDone ? 'done' : isCurrent ? 'current' : undefined} aria-current={isCurrent ? 'step' : undefined}>
                    {isDone ? (
                      <button
                        type="button"
                        className="make-progress-btn"
                        disabled={saving !== null}
                        onClick={() => goToStep(index as Step)}
                      >
                        {badge}
                      </button>
                    ) : (
                      badge
                    )}
                  </li>
                );
              })}
            </ol>
          </div>
        </header>

        <div className="page-wide make-body">
          <div className={isSaveStep ? 'make-grid is-save-ready' : step === 0 && picture ? 'make-grid is-photo-ready' : 'make-grid'}>
          <div className="make-column">
          <section className={isSaveStep ? 'make-step make-step-flush' : 'make-step'} aria-labelledby="make-step-title">
          <div key={`step-${step}`} className={stepStageClass}>

          {step === 0 && (
            <>
              <div className="make-step-intro">
                <h2 id="make-step-title" ref={heading} tabIndex={-1}>{t('make.photo.title')}</h2>
                <p className="muted">{t('make.photo.hint')}</p>
              </div>
              <input ref={fileInput} type="file" accept="image/*" className="visually-hidden" tabIndex={-1} aria-hidden="true" onChange={(e) => void choosePhoto(e)} />
              <div key={picture ? 'crop' : 'pick'} className="photo-panel-stage">
                {picture ? (
                  <PhotoCrop picture={picture} crop={crop} onChange={setCrop} blurred={sensitive}>
                    {Math.min(picture.width, picture.height) < SMALL_SIZE && <p className="muted small-print photo-small-note">{t('make.photo.small')}</p>}
                    <div className={sensitive ? 'sensitive-row on' : 'sensitive-row'}>
                      <span className="sensitive-toggle-title" id="sensitive-photo-label">{t('make.photo.sensitive')}</span>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={sensitive}
                        aria-labelledby="sensitive-photo-label"
                        aria-describedby="sensitive-photo-hint"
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
                      <p className="sensitive-toggle-hint" id="sensitive-photo-hint">{t('make.photo.sensitiveHint')}</p>
                    </div>
                    <div className="make-photo-buttons">
                      <button type="button" className="btn btn-outline" onClick={() => fileInput.current?.click()}>
                        <Icon name="photo" size={16} />
                        {t('make.photo.another')}
                      </button>
                      <button
                        type="button"
                        className="btn photo-remove-btn"
                        onClick={() => setPicture(null)}
                      >
                        <Icon name="trash" size={16} />
                        {t('make.photo.remove')}
                      </button>
                    </div>
                  </PhotoCrop>
                ) : (
                  <button type="button" className="photo-pick" onClick={() => fileInput.current?.click()} disabled={opening}>
                    <Icon name="photo" size={32} />
                    <span>{opening ? t('make.photo.reading') : t('make.photo.choose')}</span>
                  </button>
                )}
              </div>
              {photoError && <p className="form-error" role="alert">{photoError}</p>}
            </>
          )}

          {step === 1 && (
            <>
              <h2 id="make-step-title" ref={heading} tabIndex={-1}>{t('make.about.title', { name: petName })}</h2>
              <AboutFields fields={fields} set={set} errorFor={errorFor} petName={petName} today={today} />
            </>
          )}

          {step === 2 && (
            <>
              <div className="make-step-head">
                <h2 id="make-step-title" ref={heading} tabIndex={-1}>{t('make.story.title')}</h2>
                <span className="optional-group-badge">{t('make.about.optionalTitle')}</span>
              </div>
              <StoryFields fields={fields} set={set} errorFor={errorFor} petName={petName} />
            </>
          )}

          {isSaveStep && (
            isSaveReady ? (
              <SaveSummary
                fields={fields}
                email={account.email!}
                preview={previewCard}
                headingRef={heading}
                saving={saving}
                saveError={saveError}
                goTo={goToStep}
                onBack={() => goToStep(2)}
                onSave={() => void save()}
              />
            ) : (
              <div className="save-split">
                <div className="save-preview-col">
                  {previewCard}
                </div>

                <div className="save-sheet is-signin">
                  <div className="save-sheet-bar">
                    <button type="button" className="save-back-btn" onClick={() => goToStep(2)} disabled={saving !== null}>
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <line x1="19" y1="12" x2="5" y2="12" />
                        <polyline points="12 19 5 12 12 5" />
                      </svg>
                      {t('make.back')}
                    </button>
                    <span className="save-step-pill">{t('make.save.finalStep')}</span>
                  </div>

                  <div className="save-sheet-body is-editorial">
                    <div className="save-sheet-header">
                      <h2 id="make-step-title" ref={heading} tabIndex={-1} className="save-sheet-heading">
                        {signInStage === 'code'
                          ? t('signIn.codeTitle')
                          : signInStage === 'register'
                            ? t('make.save.registerTitle')
                            : signInStage === 'forgot'
                              ? t('signIn.forgotTitle')
                              : t('make.save.title')}
                      </h2>
                      {account.checked && !saving && signInStage !== 'code' && (
                        account.ended ? (
                          <p className="save-sheet-intro" role="alert">{t('make.save.signInEnded')}</p>
                        ) : (
                          <p className="muted save-sheet-intro">{t('make.save.intro')}</p>
                        )
                      )}
                    </div>
                    {!account.checked ? (
                      <Loading size="small" />
                    ) : saving ? (
                      <p role="status">{saving === 'preparing' ? t('make.save.preparing') : t('make.save.saving')}</p>
                    ) : (
                      <SignInForm
                        initialStage={signInStage === 'code' ? 'register' : signInStage}
                        verifyLabel={t('signIn.verifyAndSave')}
                        registerSubmitLabel={t('make.save.createAndSave')}
                        showModeTabs
                        onStageChange={setSignInStage}
                        onSignedIn={(email) => {
                          setAccount({ checked: true, email });
                          void save();
                        }}
                      />
                    )}
                  </div>

                  <div className="save-sheet-foot is-legal-only">
                    {saveError && <p className="form-error" role="alert">{saveError}</p>}
                    <p className="muted small-print save-sheet-legal">
                      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
                        <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                      </svg>
                      <span>
                        {t('make.save.privacy')} <Link to={withLang('/terms', lang)}>{t('footer.terms')}</Link> · <Link to={withLang('/privacy', lang)}>{t('footer.privacy')}</Link>
                      </span>
                    </p>
                  </div>
                </div>
              </div>
            )
          )}

          </div>

          {!isSaveStep && (
          <div className={step === 0 && picture ? 'make-step-foot has-divider' : 'make-step-foot'}>
            {step === 0 && !picture ? (
              <>
                <p className="muted small-print make-skip-note">{t('make.photo.skipHint')}</p>
                <button type="button" className="btn btn-outline" onClick={next}>
                  {t('make.photo.skip')}
                </button>
              </>
            ) : (
              <>
                {step > 0 ? (
                  <button type="button" className="btn btn-outline btn-lg" onClick={() => goToStep(Math.max(0, step - 1) as Step)} disabled={saving !== null}>
                    {t('make.back')}
                  </button>
                ) : (
                  <span />
                )}
                {step < 3 && (
                  <button type="button" className="btn btn-dark btn-lg" onClick={next}>
                    {t('make.next')}
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <line x1="5" y1="12" x2="19" y2="12" />
                      <polyline points="12 5 19 12 12 19" />
                    </svg>
                  </button>
                )}
              </>
            )}
          </div>
          )}
        </section>
          </div>
          </div>
        </div>
      </main>
      <Footer />
    </div>
  );
}

/**
 * Unified 2-column Save review: the live memorial keepsake card on the left
 * paired with an uncluttered white review & publish sheet on the right.
 */
function SaveSummary({ fields, email, preview, headingRef, saving, saveError, goTo, onBack, onSave }: {
  fields: Fields;
  email: string;
  preview: ReactNode;
  headingRef: RefObject<HTMLHeadingElement | null>;
  saving: Saving;
  saveError: string;
  goTo: (step: Step) => void;
  onBack: () => void;
  onSave: () => void;
}) {
  const { t, lang } = useT();
  const park = useParkFor(fields.place);
  const draft = draftOf(fields);
  const formatDay = (date: string | null, year: number | null): string =>
    date ? longDate(date, lang) : year ? String(year) : '';

  const passedLabel = t(`make.about.goneShort.${fields.deathWording === 'missing' ? 'missing' : 'passed'}`);
  const passedText = formatDay(draft.passed, draft.passedYear);
  const bornText = formatDay(draft.born, draft.bornYear);
  const adoptedText = formatDay(draft.adopted, null);
  const favourite =
    fields.favourite === 'other'
      ? fields.favouriteLabel.trim()
      : fields.favourite
        ? t(`make.story.favourites.${fields.favourite}`)
        : '';

  const dateRows: Array<{ label: string; value: string; quiet?: boolean }> = [
    ...(passedText ? [{ label: passedLabel, value: passedText }] : []),
    ...(bornText ? [{ label: t('make.about.born'), value: bornText }] : []),
    ...(adoptedText ? [{ label: t('make.about.adopted'), value: adoptedText }] : []),
  ];
  if (dateRows.length === 0) {
    dateRows.push({ label: passedLabel, value: t('make.save.notGiven'), quiet: true });
  }

  const visibilityText = t(`make.story.${fields.visibility}`);

  const detailRows: Array<{ label: string; value: string }> = [
    ...(favourite ? [{ label: t('memorial.favourite'), value: favourite }] : []),
    { label: t('make.save.visibility'), value: visibilityText },
    ...(fields.visibility === 'public' && park ? [{ label: t('make.save.park'), value: park.name }] : []),
  ];

  return (
    <div className="save-split">
      <div className="save-preview-col">
        {preview}
      </div>

      <div className="save-sheet">
        <div className="save-sheet-body">
          <h2 id="make-step-title" ref={headingRef} tabIndex={-1} className="save-sheet-heading">
            {t('make.save.readyTitle')}
          </h2>

          <div className="save-sheet-groups">
            <section className="save-sheet-group">
              <div className="save-sheet-head">
                <h3>{t('make.save.datesTitle')}</h3>
                <button type="button" className="save-edit-link" onClick={() => goTo(1)}>
                  {t('make.save.edit')}
                </button>
              </div>
              <dl className="save-sheet-list">
                {dateRows.map((row) => (
                  <div key={row.label} className="save-sheet-kv">
                    <dt>{row.label}</dt>
                    <dd className={row.quiet ? 'quiet' : undefined}>{row.value}</dd>
                  </div>
                ))}
              </dl>
            </section>

            <section className="save-sheet-group">
              <div className="save-sheet-head">
                <h3>{t('make.save.detailsTitle')}</h3>
                <button type="button" className="save-edit-link" onClick={() => goTo(2)}>
                  {t('make.save.edit')}
                </button>
              </div>
              <dl className="save-sheet-list">
                {detailRows.map((row) => (
                  <div key={row.label} className="save-sheet-kv">
                    <dt>{row.label}</dt>
                    <dd>{row.value}</dd>
                  </div>
                ))}
              </dl>
            </section>

            <div className="save-sheet-account">
              <span>{t('make.save.account')}</span>
              <strong>{email}</strong>
            </div>
          </div>
        </div>

        <div className="save-sheet-foot">
          {saveError && <p className="form-error" role="alert">{saveError}</p>}
          <p className="muted small-print save-sheet-legal">
            {t('make.save.privacy')} <Link to={withLang('/terms', lang)}>{t('footer.terms')}</Link> · <Link to={withLang('/privacy', lang)}>{t('footer.privacy')}</Link>
          </p>
          <div className="save-sheet-actions">
            <button type="button" className="btn btn-outline btn-lg" onClick={onBack} disabled={saving !== null}>
              {t('make.back')}
            </button>
            <button type="button" className="btn btn-gold btn-lg" onClick={onSave} disabled={saving !== null}>
              {saving === 'preparing' ? t('make.save.preparing') : saving === 'saving' ? t('make.save.saving') : t('make.save.save')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
