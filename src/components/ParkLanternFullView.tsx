import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { memorialPath } from '../../shared/paths.ts';
import { placeName } from '../../shared/places.ts';
import type { DateKind, Lantern, Memorial, OfferingKind } from '../../shared/types.ts';
import { api } from '../api.ts';
import { useT } from '../i18n.ts';
import { lifeYears, longDate } from '../lib/format.ts';
import { lanternBack } from '../lib/lantern-back.ts';
import { portraitUrl } from '../lib/portrait.ts';
import type { CloseupHolder } from '../park/closeup.ts';
import type { LanternFlight } from '../park/lantern-flight.ts';
import type { Flare } from '../park/Lanterns.tsx';
import type { Quality } from '../park/quality.ts';
import { GoldDot } from './GoldDot.tsx';
import { Icon } from './Icon.tsx';
import { PetPortrait } from './PetPortrait.tsx';

const loadStage = () => import('./MemorialLanternStage.tsx');
const MemorialLanternStage = lazy(loadStage);

/**
 * Opening and closing, as one movement with the park behind it:
 *   approach  see-through, while the park's camera flies to the lantern (lantern-flight.ts)
 *             (its close-up is ready by then, or built meanwhile: closeup.ts)
 *   prepare   the camera holds still while the close-up draws its first picture, unseen
 *   open      the close-up fades in over the same lantern, its light wakes, the controls appear
 *   lower     closing: controls away, the light sinks, back to the starting view
 *   leave     the close-up fades out and the camera flies back
 */
type Phase = 'approach' | 'prepare' | 'open' | 'lower' | 'leave';
const FADE_MS = 200;
const LOWER_MS = 480;
/** If the park never gets there (it is still loading, or its 3D failed), open anyway. */
const APPROACH_LIMIT_MS = 4000;

export interface ParkLanternFullViewProps {
  lantern: Lantern;
  details: Memorial | null;
  park: string;
  todayKinds: DateKind[];
  quality: Quality;
  reducedMotion: boolean;
  flight: LanternFlight;
  closeup: CloseupHolder;
  /** Play the way out, then call onExited. */
  closing: boolean;
  onExited: () => void;
  /** The close-up hides the park completely, or no longer does. */
  onCovered: (covered: boolean) => void;
  notice: string;
  busyOffering: 'light' | OfferingKind | null;
  flare: Flare | null;
  sampaguitaBurst: Flare | null;
  favouriteBurst: Flare | null;
  canStep: boolean;
  onClose: () => void;
  onStep: (delta: -1 | 1) => void;
  onLight: (lantern: Lantern) => void;
  onOffer: (lantern: Lantern, offering: OfferingKind) => void;
}

export function ParkLanternFullView({
  lantern,
  details,
  park,
  todayKinds,
  quality,
  reducedMotion,
  flight,
  closeup,
  closing,
  onExited,
  onCovered,
  notice,
  busyOffering,
  flare,
  sampaguitaBurst,
  favouriteBurst,
  canStep,
  onClose,
  onStep,
  onLight,
  onOffer,
}: ParkLanternFullViewProps) {
  const { t, lang } = useT();
  const [lanternMode, setLanternMode] = useState<'3d' | 'photo'>('3d');
  const [stageWebglFailed, setStageWebglFailed] = useState(false);
  const [phase, setPhase] = useState<Phase>('approach');
  const [awake, setAwake] = useState(reducedMotion);
  const rootRef = useRef<HTMLDivElement>(null);
  const coveredRef = useRef(false);
  const phaseRef = useRef(phase);
  phaseRef.current = phase;
  const onExitedRef = useRef(onExited);
  onExitedRef.current = onExited;
  const onCoveredRef = useRef(onCovered);
  onCoveredRef.current = onCovered;
  const [replaySignal, setReplaySignal] = useState(0);
  const [turnSignal, setTurnSignal] = useState(0);
  const zoomSeqRef = useRef(0);
  const [zoomCommand, setZoomCommand] = useState<{ dir: -1 | 0 | 1; at: number } | null>(null);
  const triggerZoom = (dir: -1 | 0 | 1) => {
    zoomSeqRef.current += 1;
    setZoomCommand({ dir, at: zoomSeqRef.current });
  };
  const [dockHidden, setDockHidden] = useState(false);
  const [messagesOpen, setMessagesOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const topBarRef = useRef<HTMLElement>(null);
  const bottomBarRef = useRef<HTMLDivElement>(null);
  const [safeInsets, setSafeInsets] = useState<{ top: number; bottom: number }>({ top: 120, bottom: 144 });

  // Send the park's camera to this lantern, and after stepping to another pet, to that one.
  useLayoutEffect(() => {
    flight.slug = lantern.slug;
  }, [flight, lantern.slug]);

  useLayoutEffect(() => {
    flight.toLantern = true;
    const arrived = () => {
      flight.onArrive = null;
      window.clearTimeout(limit);
      setPhase((now) => (now === 'approach' ? 'prepare' : now));
    };
    const limit = window.setTimeout(arrived, APPROACH_LIMIT_MS);
    flight.onArrive = arrived;
    return () => {
      window.clearTimeout(limit);
      flight.onArrive = null;
      flight.toLantern = false;
      onCoveredRef.current(false);
    };
  }, [flight]);

  // The way in: fade over the park, then wake the light.
  useEffect(() => {
    if (phase !== 'open') return;
    const timer = window.setTimeout(() => {
      setAwake(true);
      coveredRef.current = true;
      onCoveredRef.current(true);
    }, FADE_MS);
    return () => window.clearTimeout(timer);
  }, [phase]);

  // The way out, from wherever the way in had got to.
  useEffect(() => {
    if (!closing) return;
    setMessagesOpen(false);
    // The park has been standing still: put its camera right in front of this lantern again.
    if (coveredRef.current) flight.jump = true;
    coveredRef.current = false;
    onCoveredRef.current(false);
    let timer = 0;
    const leave = () => {
      flight.onArrive = null;
      flight.toLantern = false;
      setPhase('leave');
      timer = window.setTimeout(() => onExitedRef.current(), FADE_MS);
    };
    if (phaseRef.current === 'open' && !reducedMotion) {
      setPhase('lower');
      timer = window.setTimeout(leave, LOWER_MS);
    } else {
      leave();
    }
    return () => window.clearTimeout(timer);
  }, [closing, flight, reducedMotion]);

  // Measure actual top & bottom HUD chrome heights so the 3D lantern always fits cleanly
  // between them on every screen size, DPI scaling, orientation, and when Hide/Show toggles.
  useEffect(() => {
    const measure = () => {
      const topEl = topBarRef.current;
      const bottomEl = bottomBarRef.current;
      // Measure top content height (excluding soft fade-out bottom padding)
      const topH = topEl ? Math.max(0, Math.round(topEl.getBoundingClientRect().height) - 10) : 120;
      const bottomH = dockHidden
        ? 28
        : bottomEl
          ? Math.max(40, Math.round(bottomEl.getBoundingClientRect().height) + 24)
          : 100;
      setSafeInsets((prev) => (prev.top === topH && prev.bottom === bottomH ? prev : { top: topH, bottom: bottomH }));
      flight.insets = { top: topH, bottom: bottomH };
      const root = rootRef.current?.getBoundingClientRect();
      if (root) flight.view = { left: root.left, top: root.top, width: root.width, height: root.height };
    };
    measure();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    if (topBarRef.current) ro?.observe(topBarRef.current);
    if (bottomBarRef.current) ro?.observe(bottomBarRef.current);
    window.addEventListener('resize', measure);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [flight, dockHidden, lantern.slug, Boolean(details?.story)]);

  // Reset per-lantern visual state when stepping between lanterns in full-screen mode
  const shownSlug = useRef(lantern.slug);
  useEffect(() => {
    if (shownSlug.current === lantern.slug) return;
    shownSlug.current = lantern.slug;
    setLanternMode('3d');
    setAwake(true);
    setReplaySignal(0);
    setTurnSignal(0);
    setZoomCommand(null);
    setMessagesOpen(false);
    setCopied(false);
  }, [lantern.slug]);

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 2200);
    return () => window.clearTimeout(timer);
  }, [copied]);

  // Capture navigation keys so stepping lanterns / closing doesn't move the park avatar behind the overlay
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        if (messagesOpen) setMessagesOpen(false);
        else onClose();
      } else if (phaseRef.current !== 'open' || !coveredRef.current) {
        return;
      } else if (canStep && event.key === 'ArrowLeft') {
        event.preventDefault();
        event.stopPropagation();
        onStep(-1);
      } else if (canStep && event.key === 'ArrowRight') {
        event.preventDefault();
        event.stopPropagation();
        onStep(1);
      } else if (event.key === '+' || event.key === '=') {
        event.preventDefault();
        event.stopPropagation();
        triggerZoom(1);
      } else if (event.key === '-' || event.key === '_') {
        event.preventDefault();
        event.stopPropagation();
        triggerZoom(-1);
      } else if (event.key === '0') {
        event.preventDefault();
        event.stopPropagation();
        triggerZoom(0);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [canStep, messagesOpen, onClose, onStep]);

  const loaded = details && details.slug === lantern.slug ? details : null;
  const source = loaded ?? lantern;
  const yearsText = lifeYears(source);
  const kindLabel = loaded?.breed?.trim() || t(`species.${lantern.species}`);
  const placeLabel = placeName(loaded?.place) ?? park;
  const metaLine = [kindLabel, yearsText, placeLabel].filter(Boolean).join(' · ');
  const passingLabel = t(`memorial.deathWording.${loaded?.deathWording ?? 'passed_away'}`);
  const passingDate = source.passed
    ? longDate(source.passed, lang)
    : source.passedYear
      ? String(source.passedYear)
      : '';
  const favouriteText = loaded?.favourite
    ? loaded.favouriteLabel || t(`make.story.favourites.${loaded.favourite}`)
    : loaded?.favouriteLabel || null;
  const favouriteActionThing =
    loaded?.favouriteLabel ??
    (loaded?.favourite ? t(`memorial.favouriteThing.${loaded.favourite}`) : t('memorial.favouriteThing.other'));
  const recentMessages = loaded ? loaded.messages.slice(0, 4) : [];

  const photoUrl = loaded?.photo?.sensitive ? null : (loaded?.photo?.large ?? lantern.photo);
  const fallbackPortrait = portraitUrl(lantern.species, lantern.slug);
  const canShow3d = quality.webgl2 && !stageWebglFailed && !loaded?.photo?.sensitive;
  const show3d = lanternMode === '3d' && canShow3d;

  const stageFlareAt = flare?.slug === lantern.slug ? flare.at : 0;
  const stageSampaguitaAt = sampaguitaBurst?.slug === lantern.slug ? sampaguitaBurst.at : 0;
  const stageFavouriteAt = favouriteBurst?.slug === lantern.slug ? favouriteBurst.at : 0;

  const shareUrl = `${window.location.origin}${memorialPath(lantern.slug, lang)}`;
  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      api.event('copy_link', lantern.slug);
    } catch {
      window.prompt(t('memorial.copyLink'), shareUrl);
    }
  };

  const staticPhotoStage = (
    <div className="full-shrine-photo-stage">
      <div className={stageFlareAt ? 'capiz-glow flare' : 'capiz-glow'} key={stageFlareAt}>
        <div className="capiz-frame">
          <PetPortrait
            slug={lantern.slug}
            species={lantern.species}
            photo={photoUrl}
            alt={
              photoUrl
                ? t('memorial.photoAlt', { name: lantern.name })
                : t('memorial.portraitAlt', { name: lantern.name, species: kindLabel })
            }
            size={260}
          />
        </div>
      </div>
    </div>
  );

  // Nothing to draw first in the photo view: it is ready as soon as the camera is there.
  useEffect(() => {
    if (phase === 'prepare' && !show3d) setPhase('open');
  }, [phase, show3d]);

  const statusText = copied ? t('memorial.copied') : notice || t('park.tapToLight', { name: lantern.name });
  const hasLiveStatus = Boolean(copied || notice);

  return (
    <div
      ref={rootRef}
      className="park-full-shrine"
      data-phase={phase}
      role="dialog"
      aria-modal="true"
      aria-labelledby="park-selected-name"
    >
      {/* The park shows through until the close-up takes over: tapping it turns back. */}
      {(phase === 'approach' || phase === 'prepare') && <div className="full-shrine-tap-away" onClick={onClose} />}

      {/* Full-viewport 3D capiz lantern stage */}
      <div className="full-shrine-stage">
        {show3d ? (
          <Suspense fallback={staticPhotoStage}>
            <MemorialLanternStage
              shared={closeup}
              petKey={lantern.slug}
              name={lantern.name}
              subtitle={yearsText}
              back={lanternBack(source, placeLabel, t, lang)}
              photoUrl={photoUrl}
              fallbackPortraitUrl={fallbackPortrait}
              quality={quality}
              reducedMotion={reducedMotion}
              flareAt={stageFlareAt}
              sampaguitaAt={stageSampaguitaAt}
              favouriteAt={stageFavouriteAt}
              lightsCount={loaded?.counts.lights ?? 0}
              sampaguitaCount={loaded?.counts.sampaguita ?? 0}
              ariaLabel={t('memorial.lanternStage.label', { name: lantern.name })}
              replayLabel={t('memorial.lanternStage.replay')}
              turnLabel={t('memorial.lanternStage.turn')}
              photoViewLabel={t('memorial.lanternStage.photoView')}
              dragHint={t('memorial.lanternStage.dragHint')}
              hideControls
              hideHint
              wheelZoom
              awake={awake}
              leaving={phase === 'lower' || phase === 'leave'}
              hold={phase === 'approach'}
              onReady={() => setPhase((now) => (now === 'prepare' ? 'open' : now))}
              replaySignal={replaySignal}
              turnSignal={turnSignal}
              zoomCommand={zoomCommand}
              safeInsets={safeInsets}
              onFallback={() => setStageWebglFailed(true)}
              onShowPhoto={() => setLanternMode('photo')}
            />
          </Suspense>
        ) : (
          staticPhotoStage
        )}
      </div>

      {/* Top atmospheric scrim & header */}
      <header ref={topBarRef} className="full-shrine-top">
        <div className="full-shrine-top-left">
          <button type="button" className="full-shrine-back" onClick={onClose}>
            <Icon name="back" size={18} />
            <span>{t('park.back')}</span>
          </button>
        </div>

        <div className="full-shrine-header-center">
          <h2 id="park-selected-name" className="full-shrine-name">{lantern.name}</h2>
          {metaLine && (
            <p className="full-shrine-meta">
              {todayKinds.length > 0 && (
                <span className="full-shrine-today-pill">
                  <GoldDot />
                  <span>{t('dates.petDate', { name: lantern.name, date: t(`dates.${todayKinds[0]!}`) })}</span>
                </span>
              )}
              <span>{metaLine}</span>
            </p>
          )}
          {loaded?.story && <p className="full-shrine-quote">“{loaded.story}”</p>}
          <p
            className={hasLiveStatus ? 'full-shrine-status live' : 'full-shrine-status'}
            role="status"
            aria-live="polite"
          >
            {statusText}
          </p>
        </div>

        <div className="full-shrine-top-right">
          {show3d && (
            <>
              <button
                type="button"
                className="full-shrine-icon-btn"
                aria-label={t('home.zoomOut')}
                title={t('home.zoomOut')}
                onClick={() => triggerZoom(-1)}
              >
                <span aria-hidden="true">−</span>
              </button>
              <button
                type="button"
                className="full-shrine-icon-btn"
                aria-label={t('home.zoomIn')}
                title={t('home.zoomIn')}
                onClick={() => triggerZoom(1)}
              >
                <span aria-hidden="true">+</span>
              </button>
              <button
                type="button"
                className="full-shrine-icon-btn"
                aria-label={t('memorial.lanternStage.replay')}
                title={t('memorial.lanternStage.replay')}
                onClick={() => {
                  setAwake(true);
                  setReplaySignal((n) => n + 1);
                }}
              >
                <span aria-hidden="true">↻</span>
              </button>
              <button
                type="button"
                className="full-shrine-pill-btn"
                onClick={() => setTurnSignal((n) => n + 1)}
              >
                {t('memorial.lanternStage.turn')}
              </button>
            </>
          )}
          {canShow3d && (
            <button
              type="button"
              className="full-shrine-pill-btn"
              onClick={() => setLanternMode((m) => (m === '3d' ? 'photo' : '3d'))}
            >
              {show3d ? t('memorial.lanternStage.photoView') : t('memorial.lanternStage.lanternView')}
            </button>
          )}
        </div>
      </header>

      {/* Left & right grove navigation arrows */}
      {canStep && (
        <>
          <button
            type="button"
            className="full-shrine-nav prev"
            aria-label={t('park.previousLantern')}
            onClick={() => onStep(-1)}
          >
            <Icon name="chevron-left" size={20} />
          </button>
          <button
            type="button"
            className="full-shrine-nav next"
            aria-label={t('park.nextLantern')}
            onClick={() => onStep(1)}
          >
            <Icon name="chevron-right" size={20} />
          </button>
        </>
      )}

      {/* Bottom pull-out drawer (mirrors the park side drawer tab, anchored to the bottom edge) */}
      <div className={dockHidden ? 'full-shrine-bottom closed' : 'full-shrine-bottom open'}>
        {messagesOpen && !dockHidden && (
          <section className="full-shrine-popover" aria-label={t('memorial.messages')}>
            <div className="full-shrine-popover-head">
              <div>
                <h3>{t('memorial.messages')}</h3>
                {passingDate && (
                  <p className="full-shrine-popover-sub">
                    {passingLabel} · {passingDate}
                    {favouriteText ? ` · ${t('memorial.favourite')}: ${favouriteText}` : ''}
                  </p>
                )}
              </div>
              <button
                type="button"
                className="full-shrine-popover-close"
                aria-label={t('memorial.close')}
                onClick={() => setMessagesOpen(false)}
              >
                <Icon name="close" size={16} />
              </button>
            </div>
            {recentMessages.length > 0 ? (
              <ul className="full-shrine-msg-list">
                {recentMessages.map((msg) => (
                  <li key={msg.id} className="full-shrine-msg-item">
                    <p>{msg.text}</p>
                    <span>— {msg.name || t('memorial.anonymous')}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="full-shrine-msg-empty">{t('memorial.noMessages')}</p>
            )}
            <div className="full-shrine-popover-foot">
              <Link className="btn btn-gold" to={memorialPath(lantern.slug, lang)}>
                {t('memorial.leaveMessage')}
              </Link>
            </div>
          </section>
        )}

        <div ref={bottomBarRef} className="full-shrine-drawer">
          <button
            type="button"
            className="full-shrine-drawer-tab"
            aria-expanded={!dockHidden}
            aria-label={dockHidden ? t('park.showDock') : t('park.hideDock')}
            title={dockHidden ? t('park.showDock') : t('park.hideDock')}
            onClick={() => {
              setDockHidden((h) => !h);
              setMessagesOpen(false);
            }}
          >
            <span className="full-shrine-drawer-tab-pill" aria-hidden="true">
              <Icon name="chevron-down" size={15} />
            </span>
          </button>

          <div className="full-shrine-drawer-tray" aria-hidden={dockHidden}>
            <div className="full-shrine-drawer-shell" aria-hidden="true">
              <div className="full-shrine-drawer-plate" />
              <svg className="full-shrine-drawer-arch" viewBox="0 0 88 25" preserveAspectRatio="none">
                <path
                  className="arch-fill"
                  d="M 0,25 L 0,22.5 Q 10,22.5 14,14 L 17,8 Q 20,1.5 27,1.5 L 61,1.5 Q 68,1.5 71,8 L 74,14 Q 78,22.5 88,22.5 L 88,25 Z"
                />
                <path
                  className="arch-stroke"
                  d="M 0,22.5 Q 10,22.5 14,14 L 17,8 Q 20,1.5 27,1.5 L 61,1.5 Q 68,1.5 71,8 L 74,14 Q 78,22.5 88,22.5"
                />
              </svg>
            </div>
            <nav className="full-shrine-dock" aria-label={t('park.lightFor', { name: lantern.name })}>
              <button
                type="button"
                className="full-shrine-dock-item gold"
                tabIndex={dockHidden ? -1 : 0}
                disabled={busyOffering === 'light'}
                aria-label={t('park.lightFor', { name: lantern.name })}
                onClick={() => onLight(lantern)}
              >
                <Icon name="light" size={16} />
                <span className="full-shrine-dock-label">{t('memorial.light')}</span>
                {loaded && loaded.counts.lights > 0 && (
                  <span className="full-shrine-count">{loaded.counts.lights}</span>
                )}
              </button>

              <button
                type="button"
                className="full-shrine-dock-item"
                tabIndex={dockHidden ? -1 : 0}
                disabled={busyOffering === 'sampaguita'}
                aria-label={t('memorial.leaveSampaguita', { name: lantern.name })}
                onClick={() => onOffer(lantern, 'sampaguita')}
              >
                <Icon name="sampaguita" size={16} />
                <span className="full-shrine-dock-label">{t('memorial.sampaguita')}</span>
                {loaded && loaded.counts.sampaguita > 0 && (
                  <span className="full-shrine-count">{loaded.counts.sampaguita}</span>
                )}
              </button>

              <button
                type="button"
                className="full-shrine-dock-item"
                tabIndex={dockHidden ? -1 : 0}
                disabled={busyOffering === 'favourite'}
                aria-label={t('memorial.leaveFavourite', { name: lantern.name, thing: favouriteActionThing })}
                onClick={() => onOffer(lantern, 'favourite')}
              >
                <Icon name="favourite" size={16} />
                <span className="full-shrine-dock-label">{t('memorial.favourite')}</span>
                {loaded && loaded.counts.favourite > 0 && (
                  <span className="full-shrine-count">{loaded.counts.favourite}</span>
                )}
              </button>

              <button
                type="button"
                className={messagesOpen ? 'full-shrine-dock-item active' : 'full-shrine-dock-item'}
                tabIndex={dockHidden ? -1 : 0}
                aria-expanded={messagesOpen}
                onClick={() => setMessagesOpen((o) => !o)}
              >
                <Icon name="message" size={16} />
                <span className="full-shrine-dock-label">{t('memorial.messages')}</span>
                {loaded && loaded.counts.messages > 0 && (
                  <span className="full-shrine-count">{loaded.counts.messages}</span>
                )}
              </button>

              <button
                type="button"
                className="full-shrine-dock-item"
                tabIndex={dockHidden ? -1 : 0}
                onClick={() => void copyLink()}
              >
                <Icon name="link" size={16} />
                <span className="full-shrine-dock-label">{copied ? t('memorial.copied') : t('memorial.share')}</span>
              </button>

              <Link
                className="full-shrine-dock-item accent"
                tabIndex={dockHidden ? -1 : 0}
                to={memorialPath(lantern.slug, lang)}
              >
                <span className="full-shrine-dock-label">{t('park.fullMemorial')}</span>
                <Icon name="forward" size={15} />
              </Link>
            </nav>
          </div>
        </div>
      </div>
    </div>
  );
}
