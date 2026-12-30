import { useEffect, useId, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import { addDays, datesOn, lifeSpanYears, manilaDay } from '../../shared/dates.ts';
import { memorialPath, parkPath, withLang } from '../../shared/paths.ts';
import { parkName } from '../../shared/places.ts';
import { nextReminder } from '../../shared/reminders.ts';
import type { EditedMemorial, MadeMemorial, Memorial, MemorialMessage } from '../../shared/types.ts';
import { ApiError, api, errorKey } from '../api.ts';
import { Dialog } from '../components/Dialog.tsx';
import { GoldWords } from '../components/GoldWords.tsx';
import { Footer } from '../components/Header.tsx';
import { Icon } from '../components/Icon.tsx';
import { PageLoading } from '../components/Loading.tsx';
import { MadePanel, prepareShareCard } from '../components/MadePanel.tsx';
import { MessageTags } from '../components/MessageTags.tsx';
import { PetPortrait } from '../components/PetPortrait.tsx';
import { QrDialog } from '../components/QrDialog.tsx';
import { FavouriteDish, FireflyJar, Garland, SampaguitaPlate, TablePaint } from '../components/RemembranceTable.tsx';
import { WallCalendar } from '../components/WallCalendar.tsx';
import { ReportDialog, type ReportRequest } from '../components/ReportDialog.tsx';
import { useT } from '../i18n.ts';
import { givenThisHour, rememberGiven, sendGift, type GiftKind } from '../lib/giving.ts';
import { isSignedIn } from '../lib/account.ts';
import { longDate, plainNumber } from '../lib/format.ts';
import { useNarrow, useTitle } from '../lib/hooks.ts';
import { takeInitialMemorial } from '../lib/initial-data.ts';
import { moreSentence, petSentence, todaySigns } from '../lib/pet-sentence.ts';
import { LONG_STORY } from '../lib/remembrance.ts';

/** A favourite the family named themselves goes on the table's edge when it is this short. */
const EDGE_LETTERS = 11;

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

function MemorialView({ memorial }: { memorial: Memorial }) {
  const { t, lang } = useT();
  const { slug, name } = memorial;
  const [counts, setCounts] = useState(memorial.counts);
  const [messages, setMessages] = useState<MemorialMessage[]>(memorial.messages);
  useEffect(() => {
    setCounts(memorial.counts);
    setMessages(memorial.messages);
  }, [memorial]);
  const [notice, setNotice] = useState('');
  /** When this visitor last gave each, so that it is seen to arrive. */
  const [given, setGiven] = useState<Record<GiftKind, number>>({ light: 0, sampaguita: 0, favourite: 0 });
  const [busy, setBusy] = useState<string | null>(null);
  const [report, setReport] = useState<ReportRequest | null>(null);
  const [qrOpen, setQrOpen] = useState(false);
  const [showSensitive, setShowSensitive] = useState(false);
  const narrow = useNarrow();
  const [hiding, setHiding] = useState<MemorialMessage | null>(null);
  const [hideError, setHideError] = useState('');
  const hideTitle = useId();
  const location = useLocation();
  const navigate = useNavigate();
  // Just made: its card opens by itself, once.
  const [made, setMade] = useState(() => {
    const now = (location.state as { made?: MadeMemorial } | null)?.made;
    return now?.slug === slug ? now : null;
  });
  const [cardOpen, setCardOpen] = useState(made !== null);
  const cardTitle = useId();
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
  const park = memorial.lantern ? parkName(memorial.lantern.place) : null;
  const kind = memorial.breed ?? t(`species.${memorial.species}`);
  const shareUrl = `${window.location.origin}${memorialPath(slug, lang)}`;
  const favouriteThing = memorial.favouriteLabel ?? (memorial.favourite ? t(`memorial.favouriteThing.${memorial.favourite}`) : t('memorial.favouriteThing.other'));

  const mayShare = memorial.isOwner && !memorial.pending;
  useEffect(() => {
    if (!mayShare) return;
    const timer = window.setTimeout(() => void prepareShareCard(), 1200);
    return () => window.clearTimeout(timer);
  }, [mayShare]);

  const closeCard = () => {
    setCardOpen(false);
    if (location.state) navigate(location.pathname, { replace: true, state: null });
  };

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
    setGiven((g) => ({ ...g, [kind]: Date.now() }));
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
  const picture = photo?.large ? (
    <div className={blurred ? 'photo-wrap blurred' : 'photo-wrap'}>
      <img src={photo.large} alt={t('memorial.photoAlt', { name })} width={400} height={400} />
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
    <PetPortrait slug={slug} species={memorial.species} alt={t('memorial.portraitAlt', { name, species: kind })} size={400} />
  );


  const days = todaySigns(todayKinds, memorial.born, today, t, memorial.deathWording);
  const more = moreSentence(memorial, t, lang);
  const next = nextReminder(memorial, addDays(today, 1));
  const nextDays = next ? todaySigns(next.kinds, memorial.born, next.day, t, memorial.deathWording).map((sign) => sign.board) : [];
  const story = memorial.story?.trim() ?? '';
  const own = memorial.favouriteLabel?.trim() ?? '';
  const favouriteLabel =
    memorial.favourite && memorial.favourite !== 'other'
      ? t(`make.story.favourites.${memorial.favourite}`)
      : own && own.length <= EDGE_LETTERS
        ? own[0]!.toUpperCase() + own.slice(1)
        : t(own ? 'memorial.favourite' : 'memorial.treat');
  // The sentence says the days; the plate only the years.
  const span = lifeSpanYears(memorial);
  const years = [...new Set([span.from, span.to])].filter(Boolean).join(' – ');
  const gifts = [
    {
      kind: 'light',
      label: t('memorial.light'),
      say: t('memorial.lightFor', { name }),
      count: counts.lights,
      art: <FireflyJar lights={counts.lights} given={given.light} />,
    },
    {
      kind: 'sampaguita',
      label: t('memorial.sampaguita'),
      say: t('memorial.leaveSampaguita', { name }),
      count: counts.sampaguita,
      art: <SampaguitaPlate count={counts.sampaguita} given={given.sampaguita} />,
    },
    {
      kind: 'favourite',
      label: favouriteLabel,
      say: t('memorial.leaveFavourite', { name, thing: favouriteThing }),
      count: counts.favourite,
      art: <FavouriteDish thing={own ? 'other' : memorial.favourite === 'other' ? null : memorial.favourite} count={counts.favourite} given={given.favourite} />,
    },
  ] as const;

  return (
    <div className="page-light">
      <main id="main" className="memorial-main">
        <TablePaint />
        <div className="memorial">
        <div className="memorial-top">
          <Link className="park-list-back" to={memorial.lantern ? parkPath(memorial.lantern.place, lang, slug) : withLang('/', lang)}>
            <Icon name="back" size={17} />
            {park ? (narrow ? park : t('park.title', { park })) : t('pages.back')}
          </Link>
          {memorial.isOwner && (
            <div className="memorial-links">
              {!closed && (
                <button type="button" onClick={() => {
                  setMade(null);
                  setCardOpen(true);
                }}>{t('memorial.shareCard')}</button>
              )}
              <Link to={withLang(`/family/${slug}`, lang)}>{t('memorial.family')}</Link>
              <Link to={withLang(`/edit/${slug}`, lang)} aria-label={t('account.editPet', { name })}>{t('account.edit')}</Link>
            </div>
          )}
        </div>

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
        {memorial.pending && !edited && <p className="owner-note">{t('memorial.pendingNote')}</p>}
        {memorial.hidden && <p className="owner-note">{t('memorial.hiddenNote')}</p>}

        </div>

        <section className={next ? 'table has-calendar' : 'table'} aria-labelledby="pet-name">
          <div className="table-name">
            <h1 id="pet-name">{name}</h1>
            {days.map((day) => <p key={day.board} className="memorial-day">{day.board}</p>)}
          </div>

          <div className="table-wood" aria-hidden="true" />
          <div className="table-frame">
            <div className="table-picture">{picture}</div>
            {counts.sampaguita > 0 && <Garland />}
          </div>
          {years && <p className="table-plate">{years}</p>}

          {!closed && (
            <div className="table-gifts" role="group" aria-label={t('memorial.giveHint')}>
              {gifts.map((gift) => (
                <button
                  key={gift.kind}
                  type="button"
                  className={`table-gift is-${gift.kind}`}
                  onClick={() => void give(gift.kind)}
                  disabled={busy === gift.kind}
                  aria-label={gift.say}
                >
                  {gift.art}
                  <span className="table-label">
                    {gift.label}
                    {gift.count > 0 && <span>{plainNumber(gift.count, lang)}</span>}
                  </span>
                </button>
              ))}
              <p className={notice ? 'table-notice is-said' : 'table-notice'} role="status" aria-live="polite">
                {notice || t('memorial.giveHint')}
              </p>
            </div>
          )}

          <p className="memorial-sentence">
            <GoldWords parts={petSentence(memorial, t, lang)} />
            {more.length > 0 && ' '}
            <GoldWords parts={more} />
          </p>
          {story && <blockquote className={story.length > LONG_STORY ? 'memorial-story is-long' : 'memorial-story'}>{story}</blockquote>}

          <WallCalendar
            slug={slug}
            name={name}
            family={memorial.isFamily}
            next={next && { day: next.day, names: nextDays, sentence: t('memorial.next', { days: nextDays.join(', '), date: longDate(next.day, lang) }) }}
          />

          <div className="table-more">
            {/* A held memorial opens for its owner alone, so there is nothing to share yet. */}
            {!closed && (
              <div className="memorial-links">
                <button type="button" onClick={share} aria-label={t('memorial.shareThis', { name })}>
                  <Icon name="share" size={16} />
                  {t('memorial.share')}
                </button>
                <button type="button" onClick={copy}>
                  <Icon name="link" size={16} />
                  {t('memorial.copyLink')}
                </button>
                <button type="button" onClick={() => setQrOpen(true)}>
                  <Icon name="qr" size={16} />
                  {t('memorial.qr')}
                </button>
                {memorial.lantern && park && (
                  <Link to={parkPath(memorial.lantern.place, lang, slug)} state={{ visit: true }}>
                    <Icon name="tree" size={16} />
                    {t('park.visitTree', { name })}
                  </Link>
                )}
              </div>
            )}
            {memorial.visibility === 'unlisted' && <p className="memorial-small">{t('memorial.unlisted')}</p>}
            {photo?.pending && <p className="memorial-small">{t('memorial.photoPendingNote')}</p>}
            {photo?.reported && !photo.pending && <p className="memorial-small">{t('memorial.photoReportedNote')}</p>}
          </div>
        </section>

        {!closed && (
          <section className="memorial-messages" aria-labelledby="messages-heading">
            <h2 id="messages-heading" className="visually-hidden">{t('memorial.messages')}</h2>
            <MessageTags
              slug={slug}
              messages={messages}
              onPosted={(message) => {
                setMessages((list) => [message, ...list]);
                setCounts((c) => ({ ...c, messages: c.messages + 1 }));
              }}
              action={(message, who) =>
                // The family hides a message at once; visitors report it for a moderator.
                memorial.isFamily ? (
                  <button
                    type="button"
                    aria-label={t('memorial.hideMessage', { name: who })}
                    onClick={() => {
                      setHideError('');
                      setHiding(message);
                    }}
                  >
                    {t('memorial.hide')}
                  </button>
                ) : (
                  <button
                    type="button"
                    aria-label={t('memorial.reportMessage', { name: who })}
                    onClick={() => setReport({ target: 'message', targetId: message.id })}
                  >
                    {t('memorial.report')}
                  </button>
                )
              }
            />
          </section>
        )}

        {photo && !photo.pending && !memorial.isFamily && (
          <button type="button" className="memorial-report" onClick={() => setReport({ target: 'photo', targetId: photo.id })}>
            {t('memorial.reportPhoto')}
          </button>
        )}
      </main>
      {/* The family changes or deletes their own memorial; reporting is for visitors. */}
      <Footer onReport={memorial.isFamily ? undefined : () => setReport({ target: 'pet', targetId: null })} />
      <Dialog bare={made?.status !== 'pending'} open={cardOpen} onClose={closeCard} labelledBy={cardTitle}>
        <MadePanel memorial={memorial} made={made} headingId={cardTitle} onDone={closeCard} />
      </Dialog>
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
