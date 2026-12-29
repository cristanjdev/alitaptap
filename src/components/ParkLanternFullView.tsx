import { lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import { manilaDay } from '../../shared/dates.ts';
import { memorialPath } from '../../shared/paths.ts';
import { placeName } from '../../shared/places.ts';
import type { DateKind, Lantern, Memorial, OfferingKind } from '../../shared/types.ts';
import { api } from '../api.ts';
import { useT } from '../i18n.ts';
import { lifeYears, longDate } from '../lib/format.ts';
import { lanternBack } from '../lib/lantern-back.ts';
import { petSentence, todaySentence, todaySigns, type SentencePart } from '../lib/pet-sentence.ts';
import { portraitUrl } from '../lib/portrait.ts';
import type { CloseupHolder } from '../park/closeup.ts';
import { ASIDE, boardRoom, type Insets, type LanternFlight } from '../park/lantern-flight.ts';
import type { LanternRow } from '../park/lantern-flight.ts';
import type { Flare } from '../park/Lanterns.tsx';
import type { Quality } from '../park/quality.ts';
import { Icon, type IconName } from './Icon.tsx';
import { LanternRows } from './LanternRows.tsx';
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
/** How long the note above the buttons stays. */
const NOTE_MS = 5000;
/** A story of up to this many letters is written larger, so that it doesn't look lost. */
const SHORT_STORY = 90;
/** A date or a name longer than this may break into two lines. */
const WHOLE_LETTERS = 26;
/** How tall a story is before "Read More": as many lines as the styles give it, or fewer. */
function closedHeight(story: HTMLElement): number {
  const style = getComputedStyle(story);
  const lines = parseFloat(style.lineHeight) * parseFloat(style.getPropertyValue('--lines'));
  const whole = (story.firstElementChild as HTMLElement).offsetHeight;
  return lines > 0 && whole > lines + 2 ? Math.round(lines) : whole;
}

/** The styles put the story in quotation marks; a family that typed its own doesn't get two pairs. */
const withoutQuotes = (text: string) => text.trim().replace(/^["“]([^"“”]+)["”]$/, '$1');

/** The family's words. A story too long for its place ends in a fade, and "Read More" opens it there. */
function LanternStory({ text, open, reachable, onToggle }: {
  text: string;
  open: boolean;
  /** The words are on the screen, so the button can be reached. */
  reachable: boolean;
  onToggle: () => void;
}) {
  const { t } = useT();
  const boxRef = useRef<HTMLParagraphElement>(null);
  const [size, setSize] = useState({ closed: 0, opened: 0, whole: 0 });
  const [atEnd, setAtEnd] = useState(false);
  const [atTop, setAtTop] = useState(true);

  useLayoutEffect(() => {
    const box = boxRef.current;
    const words = box?.firstElementChild as HTMLElement | null;
    if (!box || !words) return;
    const measure = () => {
      const whole = words.offsetHeight;
      const most = parseFloat(getComputedStyle(box).maxHeight);
      const next = { closed: closedHeight(box), opened: most > 0 ? Math.min(whole, Math.floor(most)) : whole, whole };
      setSize((prev) => (prev.closed === next.closed && prev.opened === next.opened && prev.whole === next.whole ? prev : next));
    };
    measure();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    ro?.observe(words);
    window.addEventListener('resize', measure);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [text]);

  useEffect(() => {
    if (!open) boxRef.current?.scrollTo?.({ top: 0 });
    setAtEnd(false);
    setAtTop(true);
  }, [open]);

  const cut = size.whole > size.closed;
  const scrolls = open && size.whole > size.opened;
  return (
    <div className="full-shrine-story">
      <p
        ref={boxRef}
        id="full-shrine-story"
        className={[
          'full-shrine-quote',
          text.length <= SHORT_STORY && 'is-short',
          cut && (open ? scrolls && !atEnd : true) && 'is-cut',
          scrolls && 'scrolls',
          scrolls && !atTop && 'is-under',
        ].filter(Boolean).join(' ')}
        style={cut ? { height: open ? size.opened : size.closed } : undefined}
        tabIndex={scrolls && reachable ? 0 : undefined}
        onScroll={(e) => {
          const el = e.currentTarget;
          if (!open) return;
          setAtTop(el.scrollTop <= 4);
          setAtEnd(el.scrollTop + el.clientHeight >= el.scrollHeight - 4);
        }}
      >
        <span>
          {withoutQuotes(text).split(/\s*\n\s*/).filter(Boolean).map((paragraph, i) => (
            <span key={i}>{paragraph}</span>
          ))}
        </span>
      </p>
      {cut && (
        <button
          type="button"
          className="full-shrine-more"
          aria-expanded={open}
          aria-controls="full-shrine-story"
          tabIndex={reachable ? undefined : -1}
          onClick={onToggle}
        >
          {open ? t('park.showLess') : t('park.readMore')}
        </button>
      )}
    </div>
  );
}

/** The words wait this long for the pet's story, then show without it. */
const WORDS_WAIT_MS = 1500;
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
  /** When the same notice was given once more. */
  noticeAt: number;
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

/** 1200 lights read 1.2K, so a number never outgrows its coin. */
const COUNT = new Intl.NumberFormat('en', { notation: 'compact' });

/** A sentence with the family's answers in gold; a short answer stays on one line. */
function GoldWords({ parts }: { parts: SentencePart[] }) {
  return parts.map((part, i) =>
    part.gold ? (
      <strong key={i} className={part.text.length <= WHOLE_LETTERS ? 'is-whole' : undefined}>{part.text}</strong>
    ) : (
      part.text
    ),
  );
}

/** What is on a button of the ledge: the icon, the label, and how many. */
function DockFace({ icon, label, count = 0, given = 0, iconLast = false }: {
  icon: IconName;
  label: string;
  count?: number;
  /** When it was last given: the icon answers once. */
  given?: number;
  iconLast?: boolean;
}) {
  return (
    <>
      {!iconLast && (
        <span key={given} className={given ? `full-shrine-dock-icon is-given ${icon}` : 'full-shrine-dock-icon'}>
          <Icon name={icon} size={20} />
        </span>
      )}
      <span>{label}</span>
      {count > 0 && (
        <span key={count} className="full-shrine-count">
          {COUNT.format(count)}
        </span>
      )}
      {iconLast && <Icon name={icon} size={18} />}
    </>
  );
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
  noticeAt,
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
  const [near, setNear] = useState(false);
  const [storyOpen, setStoryOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  /** The lantern's door is open, with what people left inside. */
  const [doorOpen, setDoorOpen] = useState(false);
  const topBarRef = useRef<HTMLElement>(null);
  const bottomBarRef = useRef<HTMLDivElement>(null);
  const wordsRef = useRef<HTMLDivElement>(null);
  const wordsAwayRef = useRef(false);
  /** Where the little lanterns hang beside the big one. */
  const [rowsPlace, setRowsPlace] = useState<LanternRow[] | null>(null);
  const boards = todayKinds.length;
  const [safeInsets, setSafeInsets] = useState<Insets>({ top: 120, bottom: 144, aside: 0 });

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
    setDoorOpen(false);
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
  // Where the styles stand the words beside the lantern, it hangs right of the middle.
  useEffect(() => {
    const measure = () => {
      const topEl = topBarRef.current;
      const bottomEl = bottomBarRef.current;
      // Measure top content height (excluding soft fade-out bottom padding)
      // and what "Read More" opened: that lies over the lantern, which stays where it is.
      const story = topEl?.querySelector<HTMLElement>('.full-shrine-quote');
      const opened = story ? Math.max(0, story.offsetHeight - closedHeight(story)) : 0;
      const topH = topEl ? Math.max(0, Math.round(topEl.getBoundingClientRect().height - opened) - 10) : 120;
      const bottomH = dockHidden
        ? 44
        : bottomEl
          ? Math.max(40, Math.round(bottomEl.getBoundingClientRect().height) + 24)
          : 100;
      bottomEl?.parentElement?.style.setProperty('--ledge', `${bottomEl.offsetHeight}px`);
      const root = rootRef.current?.getBoundingClientRect();
      const beside = wordsRef.current !== null && getComputedStyle(wordsRef.current).position === 'absolute';
      const more = boardRoom(boards, (root?.height ?? 0) - topH - bottomH);
      const next = { top: topH, bottom: bottomH + more, aside: root && beside ? Math.round(root.width * ASIDE) : 0 };
      setSafeInsets((prev) =>
        prev.top === next.top && prev.bottom === next.bottom && prev.aside === next.aside ? prev : next,
      );
      flight.insets = next;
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
  }, [flight, dockHidden, lantern.slug, Boolean(details?.story), boards]);

  // Reset per-lantern visual state when stepping between lanterns in full-screen mode
  const shownSlug = useRef(lantern.slug);
  useEffect(() => {
    if (shownSlug.current === lantern.slug) return;
    shownSlug.current = lantern.slug;
    setAwake(true);
    setReplaySignal(0);
    setTurnSignal(0);
    setZoomCommand(null);
    setMessagesOpen(false);
    setStoryOpen(false);
    setCopied(false);
    setDoorOpen(false);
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
        else if (doorOpen) setDoorOpen(false);
        else if (storyOpen && !wordsAwayRef.current) setStoryOpen(false);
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
  }, [canStep, doorOpen, messagesOpen, onClose, onStep, storyOpen]);

  const loaded = details && details.slug === lantern.slug ? details : null;
  const source = loaded ?? lantern;
  const sentence = petSentence(source, t, lang);
  const todays = todaySentence(lantern.name, todayKinds, t, loaded?.deathWording);
  const signs = todaySigns(todayKinds, source.born, manilaDay(), t, loaded?.deathWording);
  const yearsText = lifeYears(source, lang);
  const kindLabel = loaded?.breed?.trim() || t(`species.${lantern.species}`);
  const placeLabel = placeName(loaded?.place) ?? park;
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
  // Where the lantern can't be drawn, the photo stands in for it.
  const show3d = quality.webgl2 && !stageWebglFailed && !loaded?.photo?.sensitive;
  // Every date has its board, and the glad ones a row of little lanterns too. Without the 3D there
  // is no board, so the lanterns spell them all.
  const rows = signs.filter((sign) => sign.happy || !show3d).map((sign) => sign.letters);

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

  // Up close the lantern takes the whole view, from the middle.
  const isNear = near && show3d;
  const stageInsets = useMemo(() => (isNear ? { ...safeInsets, aside: 0 } : safeInsets), [isNear, safeInsets]);

  // The words come all together, not the name first and the story pushing it up later.
  const [waited, setWaited] = useState('');
  useEffect(() => {
    const timer = window.setTimeout(() => setWaited(lantern.slug), WORDS_WAIT_MS);
    return () => window.clearTimeout(timer);
  }, [lantern.slug]);
  const wordsAway = isNear || messagesOpen || (!loaded && waited !== lantern.slug);
  wordsAwayRef.current = wordsAway;

  // One note above the buttons, for a moment: how to open the lantern at first, then the answer to
  // what was pressed. While an offering is on its way the note goes, and doesn't change its words.
  const lastNote = useRef('');
  // Unless the lantern hangs well to the side, the hint would lie over the boards under it.
  const hintInTheWay = signs.length > 0 && stageInsets.aside < 265;
  const empty = loaded !== null && loaded.counts.lights + loaded.counts.sampaguita + loaded.counts.favourite === 0;
  const hint =
    show3d && !doorOpen
      ? t('park.tapToOpen')
      : doorOpen && empty
        ? t('park.emptyLantern')
        : t('park.tapToLight', { name: lantern.name });
  const note = busyOffering
    ? lastNote.current
    : copied
      ? t('memorial.copied')
      : notice || hint;
  lastNote.current = note;
  const [noteShown, setNoteShown] = useState(false);
  useEffect(() => {
    if (phase !== 'open' || busyOffering) return;
    setNoteShown(true);
    const timer = window.setTimeout(() => setNoteShown(false), NOTE_MS);
    return () => window.clearTimeout(timer);
  }, [phase, busyOffering, note, noticeAt]);

  return (
    <div
      ref={rootRef}
      className={doorOpen ? 'park-full-shrine door-open' : 'park-full-shrine'}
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
              days={signs.map((sign) => sign.board)}
              rows={rowsPlace}
              photoUrl={photoUrl}
              fallbackPortraitUrl={fallbackPortrait}
              quality={quality}
              reducedMotion={reducedMotion}
              flareAt={stageFlareAt}
              sampaguitaAt={stageSampaguitaAt}
              favouriteAt={stageFavouriteAt}
              lightsCount={loaded?.counts.lights ?? 0}
              sampaguitaCount={loaded?.counts.sampaguita ?? 0}
              favouriteCount={loaded?.counts.favourite ?? 0}
              favouriteThing={loaded?.favourite ?? null}
              open={doorOpen}
              onOpen={setDoorOpen}
              openLabel={t('park.openLantern')}
              closeLabel={t('park.closeLantern')}
              ariaLabel={t('memorial.lanternStage.label', { name: lantern.name })}
              replayLabel={t('memorial.lanternStage.replay')}
              turnLabel={t('memorial.lanternStage.turn')}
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
              safeInsets={stageInsets}
              onFallback={() => setStageWebglFailed(true)}
              onNear={setNear}
            />
          </Suspense>
        ) : (
          staticPhotoStage
        )}
      </div>

      {/* Top atmospheric scrim & header */}
      <header ref={topBarRef} className={storyOpen ? 'full-shrine-top story-open' : 'full-shrine-top'}>
        <div className="full-shrine-top-left">
          <button type="button" className="full-shrine-back" onClick={onClose}>
            <Icon name="back" size={18} />
            <span>{t('park.back')}</span>
          </button>
        </div>

        <div ref={wordsRef} className={wordsAway ? 'full-shrine-header-center is-away' : 'full-shrine-header-center'}>
          {rows.length > 0 && <LanternRows key={`rows ${lantern.slug}`} words={rows} inScene={show3d} onPlace={setRowsPlace} />}
          <h2
            id="park-selected-name"
            className={lantern.name.length > 12 ? 'full-shrine-name is-long' : 'full-shrine-name'}
          >
            {lantern.name}
          </h2>
          {/* The boards and the lanterns say it to the eye. */}
          {todays.length > 0 && <p className="visually-hidden">{todays.map((part) => part.text).join('')}</p>}
          <p className={loaded?.story ? 'full-shrine-words has-story' : 'full-shrine-words'}>
            <GoldWords parts={sentence} />
          </p>
          {loaded?.story && (
            <LanternStory
              key={lantern.slug}
              text={loaded.story}
              open={storyOpen}
              reachable={!wordsAway}
              onToggle={() => setStoryOpen((value) => !value)}
            />
          )}
        </div>

        <div className="full-shrine-top-right">
          {show3d && (
            <>
              <button
                type="button"
                className="full-shrine-icon-btn"
                aria-label={t('home.zoomOut')}
                data-tip={t('home.zoomOut')}
                onClick={() => triggerZoom(-1)}
              >
                <Icon name="minus" size={20} />
              </button>
              <button
                type="button"
                className="full-shrine-icon-btn"
                aria-label={t('home.zoomIn')}
                data-tip={t('home.zoomIn')}
                onClick={() => triggerZoom(1)}
              >
                <Icon name="plus" size={20} />
              </button>
              <button
                type="button"
                className="full-shrine-icon-btn"
                aria-label={t('memorial.lanternStage.replay')}
                data-tip={t('memorial.lanternStage.replay')}
                onClick={() => {
                  setDoorOpen(false);
                  setAwake(true);
                  setReplaySignal((n) => n + 1);
                }}
              >
                <span key={replaySignal} className={replaySignal ? 'full-shrine-turn is-turning' : 'full-shrine-turn'}>
                  <Icon name="replay" size={20} />
                </span>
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
            <Icon name="chevron-left" size={28} />
          </button>
          <button
            type="button"
            className="full-shrine-nav next"
            aria-label={t('park.nextLantern')}
            onClick={() => onStep(1)}
          >
            <Icon name="chevron-right" size={28} />
          </button>
        </>
      )}

      {/* Bottom pull-out drawer (mirrors the park side drawer tab, anchored to the bottom edge) */}
      <div className={dockHidden ? 'full-shrine-bottom closed' : 'full-shrine-bottom open'}>
        <p
          className={[
            'full-shrine-status',
            (copied || notice) && 'live',
            // The hint would only stand in the way of the messages.
            noteShown && !busyOffering && ((!messagesOpen && !hintInTheWay) || copied || notice) && 'shown',
          ].filter(Boolean).join(' ')}
          role="status"
          aria-live="polite"
        >
          {note}
        </p>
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
            onClick={() => {
              setDockHidden((h) => !h);
              setMessagesOpen(false);
            }}
          >
            <Icon name="chevron-down" size={24} />
          </button>

          <div className="full-shrine-drawer-tray" aria-hidden={dockHidden}>
            <span className="full-shrine-rise" aria-hidden="true">
              <svg width="132" height="31" viewBox="0 0 132 31">
                <path className="shine" d="M0 19C24 19 28 0 48 0H84C104 0 108 19 132 19" />
                <path className="edge" d="M0 19C24 19 28 0 48 0H84C104 0 108 19 132 19" />
                <path className="gold" d="M0 28C28 28 33 7 51 7H81C99 7 104 28 132 28" />
              </svg>
            </span>
            <nav className="full-shrine-dock" aria-label={t('park.lightFor', { name: lantern.name })}>
              <button
                type="button"
                className="full-shrine-dock-item gold"
                tabIndex={dockHidden ? -1 : 0}
                disabled={busyOffering === 'light'}
                aria-label={t('park.lightFor', { name: lantern.name })}
                onClick={() => onLight(lantern)}
              >
                <DockFace icon="light" label={t('memorial.light')} count={loaded?.counts.lights} given={stageFlareAt} />
              </button>

              <button
                type="button"
                className="full-shrine-dock-item"
                tabIndex={dockHidden ? -1 : 0}
                disabled={busyOffering === 'sampaguita'}
                aria-label={t('memorial.leaveSampaguita', { name: lantern.name })}
                onClick={() => onOffer(lantern, 'sampaguita')}
              >
                <DockFace icon="sampaguita" label={t('memorial.sampaguita')} count={loaded?.counts.sampaguita} given={stageSampaguitaAt} />
              </button>

              <button
                type="button"
                className="full-shrine-dock-item"
                tabIndex={dockHidden ? -1 : 0}
                disabled={busyOffering === 'favourite'}
                aria-label={t('memorial.leaveFavourite', { name: lantern.name, thing: favouriteActionThing })}
                onClick={() => onOffer(lantern, 'favourite')}
              >
                <DockFace icon="favourite" label={t('memorial.favourite')} count={loaded?.counts.favourite} given={stageFavouriteAt} />
              </button>

              <button
                type="button"
                className={messagesOpen ? 'full-shrine-dock-item active' : 'full-shrine-dock-item'}
                tabIndex={dockHidden ? -1 : 0}
                aria-expanded={messagesOpen}
                onClick={() => setMessagesOpen((o) => !o)}
              >
                <DockFace icon="message" label={t('memorial.messages')} count={loaded?.counts.messages} />
              </button>

              <button
                type="button"
                className={copied ? 'full-shrine-dock-item active' : 'full-shrine-dock-item'}
                tabIndex={dockHidden ? -1 : 0}
                onClick={() => void copyLink()}
              >
                <DockFace icon="link" label={t('memorial.share')} />
              </button>

              <Link
                className="full-shrine-dock-item gold"
                tabIndex={dockHidden ? -1 : 0}
                to={memorialPath(lantern.slug, lang)}
              >
                <DockFace icon="forward" label={t('park.fullMemorial')} iconLast />
              </Link>
            </nav>
          </div>
        </div>
      </div>
    </div>
  );
}
