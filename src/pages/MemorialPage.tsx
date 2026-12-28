import { lazy, Suspense, useEffect, useId, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import { anniversaryInYear, datesOn, firstYear, fortiethDay, manilaDay, ninthNight } from '../../shared/dates.ts';
import { memorialPath, parkPath, withLang } from '../../shared/paths.ts';
import { parkName, placeName } from '../../shared/places.ts';
import { MESSAGE_MAX, NAME_MAX, screenMessage } from '../../shared/screening.ts';
import type { DateKind, EditedMemorial, MadeMemorial, Memorial, MemorialMessage, OfferingKind } from '../../shared/types.ts';
import { ApiError, api, errorKey } from '../api.ts';
import { Dialog } from '../components/Dialog.tsx';
import { GoldDot } from '../components/GoldDot.tsx';
import { Footer } from '../components/Header.tsx';
import { Icon } from '../components/Icon.tsx';
import { PageLoading } from '../components/Loading.tsx';
import { MadePanel } from '../components/MadePanel.tsx';
import { PetPortrait } from '../components/PetPortrait.tsx';
import { QrDialog } from '../components/QrDialog.tsx';
import { ReminderSwitch } from '../components/ReminderSwitch.tsx';
import { ReportDialog, type ReportRequest } from '../components/ReportDialog.tsx';
import { useT } from '../i18n.ts';
import { givenThisHour, rememberGiven, sendGift, type GiftKind } from '../lib/giving.ts';
import { isSignedIn } from '../lib/account.ts';
import { goneLine, lifeYears, longDate, plainNumber, relativeDay } from '../lib/format.ts';
import { lanternBack } from '../lib/lantern-back.ts';
import { useNarrow, useReducedMotion, useTitle } from '../lib/hooks.ts';
import { takeInitialMemorial } from '../lib/initial-data.ts';
import { portraitUrl } from '../lib/portrait.ts';
import { detectQuality } from '../park/quality.ts';

/** three.js loads only when a visitor opens a memorial on a WebGL2 device. */
const MemorialLanternStage = lazy(() => import('../components/MemorialLanternStage.tsx'));

type State =
  | { status: 'loading' }
  | { status: 'ready'; memorial: Memorial }
  | { status: 'private' }
  | { status: 'missing' }
  | { status: 'error'; error: unknown };

/** visitorView: the page shows the data built for visitors, and a signed-in owner may see more. */
type Loaded = { slug: string; state: State; visitorView?: boolean };

export default function MemorialPage() {
  const { slug = '' } = useParams();
  const { t } = useT();
  const [attempt, setAttempt] = useState(0);
  const [loaded, setLoaded] = useState<Loaded | null>(() => {
    const initial = takeInitialMemorial(slug);
    if (!initial) return null;
    // The page was built for visitors. A signed-in owner may see more (a family-only or
    // still-pending memorial, a photo still being checked), so ask the API, which knows who
    // they are: at once when the visitor page shows nothing, after the first paint otherwise.
    const signedIn = isSignedIn();
    if ((initial.private || !initial.memorial) && signedIn) return null;
    if (initial.private) return { slug, state: { status: 'private' } };
    if (!initial.memorial) return { slug, state: { status: 'missing' } };
    return { slug, state: { status: 'ready', memorial: initial.memorial }, visitorView: signedIn };
  });

  const shown = loaded?.slug === slug;
  const refresh = shown && Boolean(loaded.visitorView);
  useEffect(() => {
    if (shown && !refresh) return;
    let live = true;
    api.memorial(slug).then(
      (memorial) => live && setLoaded({ slug, state: { status: 'ready', memorial } }),
      (error: unknown) => {
        if (!live) return;
        // The visitor page is already on screen: keep it.
        if (refresh) return setLoaded((current) => current && { ...current, visitorView: false });
        const status = error instanceof ApiError ? error.status : 0;
        const state: State = status === 403 ? { status: 'private' } : status === 404 ? { status: 'missing' } : { status: 'error', error };
        setLoaded({ slug, state });
      },
    );
    return () => {
      live = false;
    };
  }, [slug, shown, refresh, attempt]);

  const state: State = loaded?.slug === slug ? loaded.state : { status: 'loading' };

  if (state.status === 'ready') return <MemorialView key={slug} memorial={state.memorial} />;

  return (
    <div className="page-dusk-shrine">
      <main id="main" className="page-narrow">
        {state.status === 'loading' && <PageLoading />}
        {state.status === 'private' && (
          <Notice title={t('memorial.private.title')} body={t('memorial.private.body')} />
        )}
        {state.status === 'missing' && (
          <Notice title={t('memorial.notFound.title')} body={t('memorial.notFound.body')} />
        )}
        {state.status === 'error' && (
          <div>
            <Notice title={t('errors.loadFailed')} body={t(`errors.${errorKey(state.error)}`)} />
            <button
              type="button"
              className="btn btn-gold"
              onClick={() => {
                setLoaded(null);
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

function Notice({ title, body }: { title: string; body: string }) {
  const { t, lang } = useT();
  useTitle(`${title} · Alitaptap`);
  return (
    <div className="notice dark">
      <h1>{title}</h1>
      <p>{body}</p>
      <Link className="btn btn-gold" to={withLang('/', lang)}>{t('pages.back')}</Link>
    </div>
  );
}

function dateOf(kind: DateKind, memorial: Memorial, today: string): string | null {
  const { passed, born, adopted } = memorial;
  const year = Number(today.slice(0, 4));
  switch (kind) {
    case 'ninth_night':
      return passed && ninthNight(passed);
    case 'fortieth_day':
      return passed && fortiethDay(passed);
    case 'first_year':
      return passed && firstYear(passed);
    case 'passing_day':
      // The next one shown: this year's, but never before the second year.
      return passed ? anniversaryInYear(passed, Math.max(year, Number(passed.slice(0, 4)) + 2)) : null;
    case 'birthday':
      return born ? anniversaryInYear(born, year) : null;
    case 'adoption_day':
      return adopted ? anniversaryInYear(adopted, year) : null;
    case 'undas':
      return `${year}-11-01`;
  }
}

function MemorialView({ memorial }: { memorial: Memorial }) {
  const { t, lang } = useT();
  const goneText = goneLine(t, memorial.deathWording, memorial.passed, lang, memorial.passedYear);
  const { slug, name } = memorial;
  const [counts, setCounts] = useState(memorial.counts);
  const [messages, setMessages] = useState<MemorialMessage[]>(memorial.messages);
  useEffect(() => {
    setCounts(memorial.counts);
    setMessages(memorial.messages);
  }, [memorial]);
  const [notice, setNotice] = useState('');
  const [flare, setFlare] = useState(0);
  const [sampaguitaBurst, setSampaguitaBurst] = useState(0);
  const [favouriteBurst, setFavouriteBurst] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);
  const [report, setReport] = useState<ReportRequest | null>(null);
  const [qrOpen, setQrOpen] = useState(false);
  const [cardOpen, setCardOpen] = useState(false);
  const [showSensitive, setShowSensitive] = useState(false);
  const quality = useMemo(detectQuality, []);
  const reducedMotion = useReducedMotion();
  const [lanternMode, setLanternMode] = useState<'3d' | 'photo'>(() => (quality.webgl2 && !quality.saveData ? '3d' : 'photo'));
  const [webglFailed, setWebglFailed] = useState(false);
  const [hiding, setHiding] = useState<MemorialMessage | null>(null);
  const [hideError, setHideError] = useState('');
  const hideTitle = useId();
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const narrow = useNarrow();
  const location = useLocation();
  const navigate = useNavigate();
  const made = (location.state as { made?: MadeMemorial } | null)?.made;
  // Back from "Change memorial": said once, then dropped from history so a reload doesn't repeat it.
  const [edited] = useState(() => (location.state as { edited?: EditedMemorial } | null)?.edited ?? null);
  // Just joined from an invitation link: said once, the same way.
  const [joined] = useState(() => Boolean((location.state as { joined?: boolean } | null)?.joined));
  useEffect(() => {
    if (edited || joined) navigate(location.pathname, { replace: true, state: null });
  }, [edited, joined, navigate, location.pathname]);
  const [leaving, setLeaving] = useState(false);
  const [leaveError, setLeaveError] = useState('');
  const leaveTitle = useId();
  // Held for a check, or taken down: only its owner sees it, so there is nothing to share yet.
  const closed = memorial.pending || memorial.hidden;

  useTitle(`${name} · Alitaptap`);

  const today = manilaDay();
  const todayKinds = datesOn(memorial, today);
  const place = placeName(memorial.place);
  const park = memorial.lantern ? parkName(memorial.lantern.place) : null;
  const kind = memorial.breed ?? t(`species.${memorial.species}`);
  const shareUrl = `${window.location.origin}${memorialPath(slug, lang)}`;
  const favouriteThing = memorial.favouriteLabel ?? (memorial.favourite ? t(`memorial.favouriteThing.${memorial.favourite}`) : t('memorial.favouriteThing.other'));

  useEffect(() => {
    if (!flare) return;
    const timer = setTimeout(() => setFlare(0), 3200);
    return () => clearTimeout(timer);
  }, [flare]);

  /** The gift is shown as soon as it is pressed; the server's answer comes while it is on its way. */
  const give = async (kind: GiftKind) => {
    const already = t(kind === 'light' ? 'memorial.alreadyLit' : 'memorial.alreadyOffered', { name });
    if (givenThisHour(slug, kind)) {
      setNotice(already);
      return;
    }
    const counted = kind === 'light' ? 'lights' : kind;
    const before = counts[counted];
    const setCount = (count: number) => setCounts((c) => ({ ...c, [counted]: count }));
    setBusy(kind);
    setCount(before + 1);
    (kind === 'light' ? setFlare : kind === 'sampaguita' ? setSampaguitaBurst : setFavouriteBurst)(Date.now());
    try {
      const { given, count } = await sendGift(slug, kind);
      rememberGiven(slug, kind);
      setNotice(given ? t(kind === 'light' ? 'memorial.lit' : 'memorial.offered', { name }) : already);
      setCount(count);
    } catch (error) {
      setCount(before);
      setNotice(t(`errors.${errorKey(error)}`));
    } finally {
      setBusy(null);
    }
  };
  const light = () => void give('light');
  const offer = (offering: OfferingKind) => give(offering);

  const share = async () => {
    if (navigator.share) {
      try {
        await navigator.share({ title: `${name} · Alitaptap`, text: t('memorial.lightFor', { name }), url: shareUrl });
        api.event('share_native', slug);
      } catch {
        // The visitor closed the share sheet.
      }
      return;
    }
    await copy();
    api.event('share_messenger', slug);
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setNotice(t('memorial.copied'));
      api.event('copy_link', slug);
    } catch {
      window.prompt(t('memorial.copyLink'), shareUrl);
    }
  };

  const hide = async (message: MemorialMessage) => {
    setHideError('');
    setBusy('hide');
    try {
      await api.hideMessage(message.id);
      setMessages((list) => list.filter((m) => m.id !== message.id));
      setCounts((c) => ({ ...c, messages: Math.max(0, c.messages - 1) }));
      setHiding(null);
      setNotice(t('memorial.messageHidden'));
    } catch (error) {
      setHideError(t(`errors.${errorKey(error)}`));
    } finally {
      setBusy(null);
    }
  };

  const leave = async () => {
    setLeaveError('');
    setBusy('leave');
    try {
      await api.leaveFamily(slug);
      navigate(withLang('/sign-in', lang));
    } catch (error) {
      setLeaveError(t(`errors.${errorKey(error)}`));
      setBusy(null);
    }
  };

  const photo = memorial.photo;
  const blurred = Boolean(photo?.sensitive && !showSensitive);
  const canShow3d = quality.webgl2 && !webglFailed && !blurred;
  const show3dLantern = lanternMode === '3d' && canShow3d;
  const fallbackPortrait = portraitUrl(memorial.species, slug);

  const staticCapizFrame = (
    <div className={flare ? 'capiz-glow flare' : 'capiz-glow'} key={flare}>
      <div className="capiz-frame">
        {photo && photo.large ? (
          <div className={blurred ? 'photo-wrap blurred' : 'photo-wrap'}>
            <img src={photo.large} alt={t('memorial.photoAlt', { name })} width={284} height={284} />
            {blurred && (
              <div className="sensitive-cover">
                <p>{t('memorial.sensitive')}</p>
                <button type="button" className="btn btn-outline" onClick={() => setShowSensitive(true)}>
                  {t('memorial.showPhoto')}
                </button>
              </div>
            )}
          </div>
        ) : (
          <PetPortrait
            slug={slug}
            species={memorial.species}
            alt={t('memorial.portraitAlt', { name, species: kind })}
            size={284}
          />
        )}
        {canShow3d && lanternMode === 'photo' && (
          <button
            type="button"
            className="lantern-view-switch"
            onClick={() => setLanternMode('3d')}
          >
            <GoldDot />
            <span>{t('memorial.lanternStage.lanternView')}</span>
          </button>
        )}
      </div>
    </div>
  );

  // At the top on desktop; on phones under the guestbook, where a visitor ends up.
  const shareButtons = (
    <div className="share-row">
      <button type="button" className="btn btn-teal" onClick={share}>
        <Icon name="share" size={16} />
        <span>{t('memorial.shareMessenger')}</span>
      </button>
      <button type="button" className="btn btn-outline" onClick={copy}>
        <Icon name="link" size={16} />
        <span>{t('memorial.copyLink')}</span>
      </button>
      <button type="button" className="btn btn-outline qr-button" aria-label={t('memorial.qr')} onClick={() => setQrOpen(true)}>
        <Icon name="qr" size={17} />
        <span className="label">{t('memorial.qr')}</span>
      </button>
    </div>
  );

  const showMadePanel = made?.slug === slug || (cardOpen && !closed);
  const showOwnerInline = memorial.isOwner && !showMadePanel;

  const passingLabel = t(`memorial.deathWording.${memorial.deathWording || 'passed_away'}`);
  const passingDate = memorial.passed
    ? longDate(memorial.passed, lang)
    : memorial.passedYear
      ? String(memorial.passedYear)
      : '';
  const yearsText = lifeYears(memorial, lang);
  const hasBorn = Boolean(memorial.born || memorial.bornYear);
  const hasPassed = Boolean(memorial.passed || memorial.passedYear);
  const yearsLabel =
    hasBorn && !hasPassed
      ? t('make.about.born')
      : !hasBorn && hasPassed
        ? t(`make.about.goneShort.${memorial.deathWording === 'missing' ? 'missing' : 'passed'}`)
        : // Within one year it is told in months.
          t(memorial.born && memorial.passed && memorial.born.slice(0, 4) === memorial.passed.slice(0, 4) ? 'make.save.datesTitle' : 'make.save.years');

  const rawPedestalFacts: Array<{ label: string; value: string; wide?: boolean }> = [
    { label: memorial.breed ? t('make.about.breed') : t('make.save.kind'), value: kind },
    ...(memorial.sex ? [{ label: t('make.save.sex'), value: t(`sex.${memorial.sex}`) }] : []),
    ...(yearsText ? [{ label: yearsLabel, value: yearsText }] : []),
  ];
  const pedestalFacts = rawPedestalFacts.map((fact, idx) =>
    rawPedestalFacts.length % 2 === 1 && idx === rawPedestalFacts.length - 1
      ? { ...fact, wide: true }
      : fact,
  );

  const bornText = memorial.born
    ? longDate(memorial.born, lang)
    : memorial.bornYear
      ? String(memorial.bornYear)
      : '';
  const adoptedText = memorial.adopted ? longDate(memorial.adopted, lang) : '';
  const favouriteValue =
    memorial.favouriteLabel?.trim() ||
    (memorial.favourite && memorial.favourite !== 'other' ? t(`make.story.favourites.${memorial.favourite}`) : '');
  const journalDetails: Array<{ label: string; value: string }> = [
    ...(bornText ? [{ label: t('make.about.born'), value: bornText }] : []),
    ...(adoptedText ? [{ label: t('make.about.adopted'), value: adoptedText }] : []),
    ...(favouriteValue ? [{ label: t('memorial.favourite'), value: favouriteValue }] : []),
    ...(place ? [{ label: t('make.save.place'), value: place }] : []),
  ];

  const hasJournalStoryCard = Boolean(
    memorial.story || journalDetails.length > 0 || memorial.markedDates.length > 0,
  );

  const ownerControls = (
    <div className="memorial-owner-controls">
      {!closed && (
        <button type="button" className="memorial-owner-pill" onClick={() => setCardOpen(true)}>
          <Icon name="photo" size={15} />
          <span>{t('memorial.shareCard')}</span>
        </button>
      )}
      <Link className="memorial-owner-pill" to={withLang(`/family/${slug}`, lang)}>
        {t('memorial.family')}
      </Link>
      <Link className="memorial-owner-pill accent" to={withLang(`/edit/${slug}`, lang)}>
        <Icon name="edit" size={15} />
        <span>{t('memorial.edit')}</span>
      </Link>
    </div>
  );

  return (
    <div className="page-light">
      <main id="main" className="memorial">
        <div className="memorial-top">
          <Link
            className="pill"
            to={memorial.lantern ? parkPath(memorial.lantern.place, lang, slug) : withLang('/', lang)}
            aria-label={narrow && park ? t('memorial.backToPark', { park }) : undefined}
          >
            <Icon name="back" size={17} />
            <span>{park ? (narrow ? park : t('memorial.backToPark', { park })) : t('pages.back')}</span>
          </Link>

          <div className="memorial-top-right">
            {!narrow && showOwnerInline && ownerControls}
            {/* A held memorial opens for its owner alone, so there is nothing to share yet. */}
            {closed ? null : narrow ? (
              <button type="button" className="round-button" aria-label={t('memorial.shareThis', { name })} onClick={share}>
                <Icon name="share" />
              </button>
            ) : (
              shareButtons
            )}
          </div>
        </div>

        {narrow && showOwnerInline && (
          <div className="memorial-owner-strip">
            {ownerControls}
          </div>
        )}

        {showMadePanel && (
          <MadePanel
            memorial={memorial}
            made={made?.slug === slug ? made : null}
            onDone={() => {
              setCardOpen(false);
              if (made?.slug === slug) navigate(location.pathname, { replace: true, state: null });
            }}
          />
        )}

        {memorial.isFamily && !memorial.isOwner && (
          <div className="owner-bar">
            <span>{joined ? t('memorial.joined', { name }) : t('memorial.familyOf', { name })}</span>
            <button type="button" className="link-button" onClick={() => setLeaving(true)} aria-label={t('memorial.leaveWho', { name })}>
              {t('memorial.leave')}
            </button>
          </div>
        )}
        {edited && (
          <p className="owner-note" role="status">
            {edited.status === 'pending' ? t('memorial.editedPending') : t('memorial.edited')}
            {edited.photo === 'pending' ? ` ${t('made.photoPending')}` : ''}
          </p>
        )}
        {memorial.pending && !made && !edited && <p className="owner-note">{t('memorial.pendingNote')}</p>}
        {memorial.hidden && <p className="owner-note">{t('memorial.hiddenNote')}</p>}

        <div className="memorial-layout">
          <section className="pedestal-card" aria-labelledby="pet-name">
            <div className={show3dLantern ? 'pedestal-stage is-3d' : 'pedestal-stage is-photo'}>
              {show3dLantern ? (
                <Suspense fallback={staticCapizFrame}>
                  <MemorialLanternStage
                    name={name}
                    subtitle={lifeYears(memorial, lang)}
                    back={lanternBack(memorial, place, t, lang)}
                    photoUrl={photo?.large ?? null}
                    fallbackPortraitUrl={fallbackPortrait}
                    quality={quality}
                    reducedMotion={reducedMotion}
                    flareAt={flare}
                    sampaguitaAt={sampaguitaBurst}
                    favouriteAt={favouriteBurst}
                    lightsCount={counts.lights}
                    sampaguitaCount={counts.sampaguita}
                    ariaLabel={t('memorial.lanternStage.label', { name })}
                    replayLabel={t('memorial.lanternStage.replay')}
                    turnLabel={t('memorial.lanternStage.turn')}
                    photoViewLabel={t('memorial.lanternStage.photoView')}
                    dragHint={t('memorial.lanternStage.dragHint')}
                    zoomInLabel={t('home.zoomIn')}
                    zoomOutLabel={t('home.zoomOut')}
                    onFallback={() => setWebglFailed(true)}
                    onShowPhoto={() => setLanternMode('photo')}
                  />
                </Suspense>
              ) : (
                staticCapizFrame
              )}
            </div>

            <div className="pedestal-body">
              {photo?.pending && <p className="owner-note small">{t('memorial.photoPendingNote')}</p>}
              {photo?.reported && !photo.pending && <p className="owner-note small">{t('memorial.photoReportedNote')}</p>}
              {photo && !photo.pending && !memorial.isFamily && (
                <button type="button" className="link-button small pedestal-report" onClick={() => setReport({ target: 'photo', targetId: photo.id })}>
                  <Icon name="report" size={14} />
                  <span>{t('memorial.reportPhoto')}</span>
                </button>
              )}

              <h1 id="pet-name" className="pedestal-name">{name}</h1>

              {passingDate ? (
                <div className="pedestal-inscription">
                  <span className="pedestal-inscription-label">{passingLabel}</span>
                  <span className="pedestal-inscription-date">{passingDate}</span>
                </div>
              ) : (
                goneText && <p className="pedestal-gone">{goneText}</p>
              )}

              {pedestalFacts.length > 0 && (
                <div className="pedestal-facts">
                  {pedestalFacts.map((fact) => (
                    <div key={fact.label} className={fact.wide ? 'pedestal-fact wide' : 'pedestal-fact'}>
                      <span className="pedestal-fact-label">{fact.label}</span>
                      <span className="pedestal-fact-value">{fact.value}</span>
                    </div>
                  ))}
                </div>
              )}

              {!closed && (
                <div className="pedestal-actions" role="group" aria-label={t('memorial.lightFor', { name })}>
                  <button
                    type="button"
                    className="pedestal-action gold"
                    onClick={light}
                    disabled={busy === 'light'}
                    aria-label={t('memorial.lightFor', { name })}
                  >
                    <Icon name="light" size={20} />
                    <span>{t('memorial.light')}</span>
                  </button>
                  <button
                    type="button"
                    className="pedestal-action"
                    onClick={() => offer('sampaguita')}
                    disabled={busy === 'sampaguita'}
                    aria-label={t('memorial.leaveSampaguita', { name })}
                  >
                    <Icon name="sampaguita" size={20} />
                    <span>{t('memorial.sampaguita')}</span>
                  </button>
                  <button
                    type="button"
                    className="pedestal-action"
                    onClick={() => offer('favourite')}
                    disabled={busy === 'favourite'}
                    aria-label={t('memorial.leaveFavourite', { name, thing: favouriteThing })}
                  >
                    <Icon name="favourite" size={20} />
                    <span>{t('memorial.favourite')}</span>
                  </button>
                  <button
                    type="button"
                    className="pedestal-action"
                    onClick={() => {
                      textareaRef.current?.scrollIntoView({ block: 'center', behavior: reducedMotion ? 'auto' : 'smooth' });
                      textareaRef.current?.focus({ preventScroll: true });
                    }}
                  >
                    <Icon name="message" size={20} />
                    <span>{t('memorial.message')}</span>
                  </button>
                </div>
              )}

              <p className="pedestal-counts">
                {[
                  t('counts.lights', { count: counts.lights, formatted: plainNumber(counts.lights, lang) }),
                  t('counts.sampaguita', { count: counts.sampaguita }),
                  t('counts.messages', { count: counts.messages }),
                ].join(' · ')}
              </p>

              {notice && <p className="action-notice pedestal-notice" role="status" aria-live="polite">{notice}</p>}

              {memorial.lantern && park && (
                <Link className="btn btn-outline pedestal-park-link" to={parkPath(memorial.lantern.place, lang, slug)} state={{ visit: true }}>
                  <Icon name="tree" size={18} />
                  <span>{t('park.visitTree', { name })}</span>
                </Link>
              )}
              {memorial.visibility === 'unlisted' && <p className="muted small-print pedestal-unlisted">{t('memorial.unlisted')}</p>}
            </div>
          </section>

          <div className="memorial-journal">
            {todayKinds.length > 0 && (
              <div className="today-card">
                <div className="today-text">
                  <div className="today-tags">
                    <span className="today-label">{t('memorial.today').toUpperCase()}</span>
                    <span className="phase-tag">{t('memorial.phase2')}</span>
                  </div>
                  <h2>{t('dates.petDate', { name, date: t(`dates.${todayKinds[0]}`) })}</h2>
                  <p>{t('memorial.todayBody', { name })}</p>
                </div>
                {!closed && (
                  <button type="button" className="btn btn-gold btn-lg" onClick={light} disabled={busy === 'light'}>
                    {t('memorial.joinAndLight')}
                  </button>
                )}
              </div>
            )}

            {hasJournalStoryCard && (
              <section className="journal-story-card" aria-labelledby={memorial.story ? 'story-heading' : 'dates-heading'}>
                {memorial.story && (
                  <div className="journal-story-block">
                    <h2 id="story-heading" className="journal-title">{t('memorial.story', { name })}</h2>
                    <p className="journal-story">{memorial.story}</p>
                  </div>
                )}

                {journalDetails.length > 0 && (
                  <div className="journal-details-grid">
                    {journalDetails.map((item) => (
                      <div key={item.label} className="journal-detail-tile">
                        <span className="journal-detail-label">{item.label}</span>
                        <span className="journal-detail-value">{item.value}</span>
                      </div>
                    ))}
                  </div>
                )}

                {memorial.markedDates.length > 0 && (
                  <div className="journal-remembering">
                    <h2 id="dates-heading" className="journal-eyebrow">{t('memorial.rememberingOn')}</h2>
                    <ul className="journal-chips">
                      {memorial.markedDates.map((kind) => {
                        const isToday = todayKinds.includes(kind);
                        const date = dateOf(kind, memorial, today);
                        return (
                          <li key={kind} className={isToday ? 'journal-chip gold' : 'journal-chip'} title={date ? longDate(date, lang) : undefined}>
                            {t(`dates.${kind}`)}
                            {isToday ? ` · ${t('dates.today')}` : ''}
                          </li>
                        );
                      })}
                    </ul>
                    {memorial.isFamily && <ReminderSwitch memorial={memorial} />}
                  </div>
                )}
              </section>
            )}

            {!closed && (
              <section className="journal-guestbook-card" aria-labelledby="messages-heading">
                <div className="journal-guestbook-head">
                  <div>
                    <h2 id="messages-heading" className="journal-title">{t('memorial.messages')}</h2>
                    <p className="journal-guestbook-note">{t('memorial.messagesNote')}</p>
                  </div>
                  <span className="journal-count-pill">{t('counts.messages', { count: counts.messages })}</span>
                </div>

                <MessageForm
                  slug={slug}
                  textareaRef={textareaRef}
                  onPosted={(message) => {
                    if (message) {
                      setMessages((list) => [message, ...list]);
                      setCounts((c) => ({ ...c, messages: c.messages + 1 }));
                    }
                  }}
                />

                {messages.length === 0 ? (
                  <p className="journal-empty">{t('memorial.noMessages')}</p>
                ) : (
                  <ul className="journal-messages">
                    {messages.map((message) => {
                      const who = message.name ?? t('memorial.anonymous');
                      const initial = [...who.trim()][0]?.toUpperCase() || 'A';
                      return (
                        <li key={message.id} className="journal-message">
                          <div className="message-head">
                            <span className="journal-avatar" aria-hidden="true">{initial}</span>
                            <span className="message-name">{who}</span>
                            <span className="message-time">
                              <time dateTime={message.createdAt}>
                                {relativeDay(message.createdAt, lang, { today: t('time.today'), yesterday: t('time.yesterday') })}
                              </time>
                            </span>
                            <span className="spacer" />
                            {/* The family hides a message at once; visitors report it for a moderator. */}
                            {memorial.isFamily ? (
                              <button
                                type="button"
                                className="icon-text-button"
                                aria-label={t('memorial.hideMessage', { name: who })}
                                onClick={() => {
                                  setHideError('');
                                  setHiding(message);
                                }}
                              >
                                <Icon name="hide" size={16} />
                                <span className="label">{t('memorial.hide')}</span>
                              </button>
                            ) : (
                              <button
                                type="button"
                                className="icon-text-button"
                                aria-label={t('memorial.reportMessage', { name: who })}
                                onClick={() => setReport({ target: 'message', targetId: message.id })}
                              >
                                <Icon name="report" size={16} />
                                <span className="label">{t('memorial.report')}</span>
                              </button>
                            )}
                          </div>
                          <p>{message.text}</p>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>
            )}

            {narrow && !closed && <div className="share-bottom">{shareButtons}</div>}
          </div>
        </div>
      </main>
      {/* The family changes or deletes their own memorial; reporting is for visitors. */}
      <Footer onReport={memorial.isFamily ? undefined : () => setReport({ target: 'pet', targetId: null })} />
      <ReportDialog slug={slug} request={report} onClose={() => setReport(null)} />
      <QrDialog open={qrOpen} onClose={() => setQrOpen(false)} url={shareUrl} name={name} slug={slug} />
      <Dialog open={leaving} onClose={() => setLeaving(false)} labelledBy={leaveTitle}>
        <div className="dialog-body">
          <h2 id={leaveTitle}>{t('memorial.leaveTitle', { name })}</h2>
          <p>{memorial.visibility === 'public' ? t('memorial.leaveBody') : t('memorial.leaveBodyPrivate', { name })}</p>
          {leaveError && <p className="form-error" role="alert">{leaveError}</p>}
          <div className="dialog-actions">
            <button type="button" className="btn btn-outline" onClick={() => setLeaving(false)} autoFocus>
              {t('report.cancel')}
            </button>
            <button type="button" className="btn btn-dark" onClick={() => void leave()} disabled={busy === 'leave'}>
              {t('memorial.leave')}
            </button>
          </div>
        </div>
      </Dialog>
      <Dialog open={hiding !== null} onClose={() => setHiding(null)} labelledBy={hideTitle}>
        {hiding && (
          <div className="dialog-body">
            <h2 id={hideTitle}>{t('memorial.hideTitle')}</h2>
            <p>{t('memorial.hideBody')}</p>
            <blockquote className="hide-quote">{hiding.text}</blockquote>
            {hideError && <p className="form-error" role="alert">{hideError}</p>}
            <div className="dialog-actions">
              <button type="button" className="btn btn-outline" onClick={() => setHiding(null)} autoFocus>
                {t('report.cancel')}
              </button>
              <button type="button" className="btn btn-dark" onClick={() => void hide(hiding)} disabled={busy === 'hide'}>
                {t('memorial.hideConfirm')}
              </button>
            </div>
          </div>
        )}
      </Dialog>
    </div>
  );
}

function MessageForm({
  slug,
  textareaRef,
  onPosted,
}: {
  slug: string;
  textareaRef: React.RefObject<HTMLTextAreaElement | null>;
  onPosted: (message: MemorialMessage | null) => void;
}) {
  const { t } = useT();
  const narrow = useNarrow();
  const id = useId();
  const [text, setText] = useState('');
  const [name, setName] = useState('');
  const [state, setState] = useState<'idle' | 'posting'>('idle');
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const left = MESSAGE_MAX - [...text].length;

  const rejected = (reason: string) => t(`memorial.rejected.${reason}`, { max: MESSAGE_MAX });

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const local = screenMessage(text, name);
    if (!local.ok) {
      setFeedback({ kind: 'error', text: rejected(local.reason) });
      return;
    }
    setState('posting');
    setFeedback(null);
    try {
      const result = await api.message(slug, text, name);
      onPosted(result.message);
      setText('');
      setFeedback({ kind: 'ok', text: result.status === 'visible' ? t('memorial.posted') : t('memorial.held') });
    } catch (error) {
      const message = error instanceof ApiError && error.code === 'rejected' && error.reason ? rejected(error.reason) : t(`errors.${errorKey(error)}`);
      setFeedback({ kind: 'error', text: message });
    } finally {
      setState('idle');
    }
  };

  return (
    <form className="journal-composer" onSubmit={submit} noValidate>
      <label htmlFor={`${id}-text`} className="field-label">{t('memorial.leaveMessage')}</label>
      <textarea
        id={`${id}-text`}
        ref={textareaRef}
        rows={3}
        placeholder={t('memorial.messagePlaceholder')}
        value={text}
        onChange={(e) => setText(e.target.value)}
        aria-describedby={`${id}-left`}
      />
      <div className="message-form-row">
        <label htmlFor={`${id}-name`} className="visually-hidden">{t('memorial.yourName')}</label>
        <input
          id={`${id}-name`}
          type="text"
          placeholder={t('memorial.yourName')}
          value={name}
          maxLength={NAME_MAX}
          autoComplete="nickname"
          onChange={(e) => setName(e.target.value)}
        />
        <button type="submit" className="btn btn-teal btn-lg" disabled={state === 'posting'}>
          {state === 'posting' ? t('memorial.posting') : narrow ? t('memorial.postShort') : t('memorial.post')}
        </button>
      </div>
      <div className="journal-composer-meta">
        <p id={`${id}-left`} className={left < 0 ? 'chars-left over' : 'chars-left'}>
          {t('memorial.charsLeft', { count: left })}
        </p>
        {feedback && (
          <p className={feedback.kind === 'error' ? 'form-error' : 'form-ok'} role={feedback.kind === 'error' ? 'alert' : 'status'}>
            {feedback.text}
          </p>
        )}
      </div>
    </form>
  );
}
