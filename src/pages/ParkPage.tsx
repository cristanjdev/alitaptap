import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { datesOn, manilaDay } from '../../shared/dates.ts';
import { memorialPath, parkPath, withLang } from '../../shared/paths.ts';
import { getPlace, isParkCode, parkName, placeName } from '../../shared/places.ts';
import type { Grove, Lantern, Memorial, OfferingKind, ParkSummary } from '../../shared/types.ts';
import { ApiError, api, errorKey } from '../api.ts';
import { CharacterBadge, CharacterPicker } from '../components/CharacterPicker.tsx';
import { GoldDot } from '../components/GoldDot.tsx';
import { Footer } from '../components/Header.tsx';
import { Icon } from '../components/Icon.tsx';
import { PageLoading } from '../components/Loading.tsx';
import { ParkLanternFullView } from '../components/ParkLanternFullView.tsx';
import { PetPortrait } from '../components/PetPortrait.tsx';
import { SelectPicker } from '../components/SelectPicker.tsx';
import { useT } from '../i18n.ts';
import { lifeYears } from '../lib/format.ts';
import { lanternBack } from '../lib/lantern-back.ts';
import { useAsync, useCoarsePointer, useNarrow, usePresence, useReducedMotion, useTitle } from '../lib/hooks.ts';
import { portraitUrl } from '../lib/portrait.ts';
import { readCharacter, saveCharacter, type CharacterId } from '../park/characters.ts';
import type { CloseupHolder } from '../park/closeup.ts';
import { createController, type ParkController } from '../park/controller.ts';
import { Joystick } from '../park/Joystick.tsx';
import { plainBack } from '../park/lantern-words.ts';
import { buildLayout, nearestBench, type ParkLayout, type Vec2 } from '../park/layout.ts';
import type { BackWriter, Flare } from '../park/Lanterns.tsx';
import { ParkMap } from '../park/Minimap.tsx';
import { detectQuality, type Quality } from '../park/quality.ts';

/** three.js and the scene load only when someone actually walks in. */
const loadScene = () => import('../park/ParkScene.tsx');
const ParkScene = lazy(loadScene);
/** If the first picture never comes (a broken graphics driver), show the buttons and the list anyway. */
const DRAW_WAIT_MS = 10_000;

interface ParkData {
  summary: ParkSummary;
  grove: Grove;
}

async function loadPark(
  asked: string,
  groveParam: string | null,
  lantern: string | null,
  onSummary: (summary: ParkSummary) => void,
): Promise<ParkData> {
  const summary = await api.park(asked);
  onSummary(summary);
  // An old province link while the island layout is on: the park it now belongs to.
  const place = summary.place;
  let index = groveParam !== null && /^\d{1,4}$/.test(groveParam) ? Math.min(Number(groveParam), summary.groves - 1) : 0;
  if (groveParam === null && lantern) {
    // A link to one lantern: open the grove it hangs in.
    try {
      const memorial = await api.memorial(lantern);
      if (memorial.lantern?.place === place) index = memorial.lantern.grove;
    } catch {
      // Not public any more: just open the park.
    }
  }
  return { summary, grove: await api.grove(place, index) };
}

export default function ParkPage() {
  const { place = '' } = useParams();
  const { t } = useT();
  const park = isParkCode(place) ? parkName(place) : null;

  if (!park) {
    return (
      <div className="page-light">
        <main id="main" className="page-narrow">
          <div className="notice">
            <h1>{t('park.unknownPark')}</h1>
            <BackLink />
          </div>
        </main>
        <Footer />
      </div>
    );
  }
  return <Park key={place} place={place} park={park} />;
}

function BackLink() {
  const { t, lang } = useT();
  return (
    <Link className="btn btn-gold" to={withLang('/', lang)}>
      {t('pages.back')}
    </Link>
  );
}

/** More groves than this, and the switcher becomes previous / next and a menu. */
const GROVE_BUTTONS = 8;

function Park({ place, park }: { place: string; park: string }) {
  const { t, lang } = useT();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const groveParam = params.get('grove');
  const lanternParam = params.get('lantern');
  const view = params.get('view');
  const quality = useMemo(detectQuality, []);
  // How many pets are here is known before their lanterns are, so it can be read while they load.
  const [remembered, setRemembered] = useState(0);
  const data = useAsync(
    () => loadPark(place, groveParam, lanternParam, (found) => setRemembered(found.place === place ? found.lanterns : 0)),
    [place, groveParam, lanternParam],
  );
  // Nothing for an empty park: "0 pets" would only be sad.
  const note =
    remembered === 0
      ? undefined
      : // "in Abroad" is not a sentence.
        place === 'elsewhere' || getPlace(place)?.kind === 'special'
        ? t('park.rememberedHere', { count: remembered })
        : t('park.remembered', { count: remembered, park });

  useTitle(`${t('park.title', { park })} · Alitaptap`);

  const setView = (next: 'list' | '3d' | null) => {
    const updated = new URLSearchParams(params);
    if (next) updated.set('view', next);
    else updated.delete('view');
    setParams(updated, { replace: true });
  };
  const setGrove = (grove: number) => {
    const updated = new URLSearchParams(params);
    updated.set('grove', String(grove));
    updated.delete('lantern');
    setParams(updated);
  };

  const canWalk = quality.webgl2;
  const listByDefault = !canWalk || quality.saveData;
  const showList = view === 'list' || (listByDefault && view !== '3d') || !canWalk;
  const listReason = !canWalk ? t('park.noWebgl') : quality.saveData && view !== 'list' ? t('park.saveData') : null;

  // Fetched along with the park's data, not after it. If it fails, drawing the scene says so.
  useEffect(() => {
    if (!showList) loadScene().catch(() => undefined);
  }, [showList]);

  if (data.status !== 'ready') {
    const missing = data.error instanceof ApiError && data.error.status === 404;
    return (
      <main id="main" className="park-loading">
        {data.status === 'loading' ? (
          <PageLoading label={t('park.loading')} note={note} />
        ) : (
          <div className="notice dark">
            <h1>{missing ? t('park.unknownPark') : t('errors.loadFailed')}</h1>
            {!missing && <p>{t(`errors.${errorKey(data.error)}`)}</p>}
            {!missing && (
              <button type="button" className="btn btn-gold" onClick={data.retry}>{t('errors.retry')}</button>
            )}
          </div>
        )}
      </main>
    );
  }

  const { summary, grove } = data.data!;
  if (summary.place !== place) {
    return <Moved to={parkPath(summary.place, lang, lanternParam ?? undefined)} navigate={navigate} />;
  }
  const groveNav = summary.groves > 1 && (
    summary.groves <= GROVE_BUTTONS ? (
      <nav aria-label={t('park.groves')} className="grove-switch">
        {Array.from({ length: summary.groves }, (_, i) => (
          <button key={i} type="button" aria-pressed={i === grove.grove} onClick={() => setGrove(i)}>
            {t('park.grove', { n: i + 1 })}
          </button>
        ))}
      </nav>
    ) : (
      <nav aria-label={t('park.groves')} className="grove-switch">
        <button type="button" disabled={grove.grove === 0} onClick={() => setGrove(grove.grove - 1)} aria-label={t('park.previousGrove')}>
          <Icon name="back" size={18} />
        </button>
        <SelectPicker
          className="grove-select"
          ariaLabel={t('park.groves')}
          value={String(grove.grove)}
          onChange={(v) => setGrove(Number(v))}
          searchPlaceholder={t('selectPicker.searchPlaceholder')}
          emptyText={t('selectPicker.noMatches')}
          options={Array.from({ length: summary.groves }, (_, i) => ({
            value: String(i),
            label: t('park.groveOf', { n: i + 1, total: summary.groves }),
          }))}
        />
        <button type="button" disabled={grove.grove === summary.groves - 1} onClick={() => setGrove(grove.grove + 1)} aria-label={t('park.nextGrove')}>
          <Icon name="forward" size={18} />
        </button>
      </nav>
    )
  );
  const groves = (
    <>
      {!summary.open && <p className="park-closed" role="note">{t('park.closed')}</p>}
      {groveNav}
    </>
  );

  if (showList) {
    return (
      <ParkList
        park={park}
        lanterns={grove.lanterns}
        reason={listReason}
        groves={groves}
        onWalk={canWalk ? () => setView(listByDefault ? '3d' : null) : null}
        walkLabel={quality.saveData && view !== 'list' ? t('park.walkAnyway') : t('park.show3d')}
      />
    );
  }

  return (
    <ParkWalk
      key={grove.grove}
      place={place}
      park={park}
      lanterns={grove.lanterns}
      quality={quality}
      focus={lanternParam}
      groves={groves}
      note={note}
      onList={() => setView('list')}
    />
  );
}

/** Sends an old link on to the park it lands in now, keeping the history clean. */
function Moved({ to, navigate }: { to: string; navigate: ReturnType<typeof useNavigate> }) {
  const { t } = useT();
  useEffect(() => {
    navigate(to, { replace: true });
  }, [to, navigate]);
  return (
    <main id="main" className="park-loading">
      <PageLoading label={t('park.loading')} />
    </main>
  );
}

/** The selected pet's memorial, for its counts and today's dates; cached briefly for the visit. */
const MEMORIAL_CACHE_MS = 30_000;
const memorialCache = new Map<string, { at: number; promise: Promise<Memorial> }>();
function memorialFor(slug: string): Promise<Memorial> {
  const now = Date.now();
  const cached = memorialCache.get(slug);
  if (cached && now - cached.at < MEMORIAL_CACHE_MS) return cached.promise;
  const promise = api.memorial(slug);
  promise.catch(() => {
    if (memorialCache.get(slug)?.promise === promise) memorialCache.delete(slug);
  });
  memorialCache.set(slug, { at: now, promise });
  return promise;
}

function ParkWalk({
  place,
  park,
  lanterns,
  quality,
  focus,
  groves,
  note,
  onList,
}: {
  place: string;
  park: string;
  lanterns: Lantern[];
  quality: Quality;
  focus: string | null;
  groves: React.ReactNode;
  /** Read while the park is being drawn. */
  note: string | undefined;
  onList: () => void;
}) {
  const { t, lang } = useT();
  // The loading screen stays until the park is on screen, not only until its code has arrived.
  const [drawn, setDrawn] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setDrawn(true), DRAW_WAIT_MS);
    return () => window.clearTimeout(timer);
  }, []);
  const reducedMotion = useReducedMotion();
  const coarse = useCoarsePointer();
  const narrow = useNarrow();
  const layout = useMemo<ParkLayout>(() => buildLayout(place), [place]);
  const controller = useMemo<ParkController>(() => createController(layout.spawn), [layout]);
  const focusSlug = focus && lanterns.some((l) => l.slug === focus) ? focus : null;
  const [selected, setSelected] = useState<string | null>(focusSlug);
  const [flare, setFlare] = useState<Flare | null>(null);
  const [sampaguitaBurst, setSampaguitaBurst] = useState<Flare | null>(null);
  const [favouriteBurst, setFavouriteBurst] = useState<Flare | null>(null);
  const [busyOffering, setBusyOffering] = useState<'light' | OfferingKind | null>(null);
  const [details, setDetails] = useState<Memorial | null>(null);
  const backs = useMemo<BackWriter>(
    () => ({
      first: (lantern) => lanternBack(lantern, null, t, lang),
      whole: async ({ slug }) => {
        const memorial = await memorialFor(slug);
        return lanternBack(memorial, placeName(memorial.place) ?? park, t, lang);
      },
    }),
    [t, lang, park],
  );
  const [notice, setNotice] = useState('');
  const [mapOpen, setMapOpen] = useState(false);
  const [panelOpen, setPanelOpen] = useState(false);
  const [character, setCharacter] = useState<CharacterId>(() => readCharacter());
  const [charOpen, setCharOpen] = useState(false);
  const [, setTick] = useState(0);
  const mapButton = useRef<HTMLButtonElement>(null);
  const panelButton = useRef<HTMLButtonElement>(null);
  const charButton = useRef<HTMLButtonElement>(null);
  /** The lantern being walked to, and the spot the walk ends on. */
  const walk = useRef<{ slug: string; name: string; goal: Vec2 } | null>(null);

  const closePanel = () => {
    setPanelOpen(false);
    requestAnimationFrame(() => panelButton.current?.focus());
  };

  const chooseCharacter = (next: CharacterId) => {
    setCharacter(next);
    saveCharacter(next);
    setNotice(t('park.characterChanged', { name: t(`park.characters.${next}.name`) }));
  };

  useEffect(() => {
    if (!mapOpen && !panelOpen && !charOpen && !selected) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (mapOpen) {
        setMapOpen(false);
        mapButton.current?.focus();
      } else if (charOpen) {
        setCharOpen(false);
        charButton.current?.focus();
      } else if (selected) {
        setSelected(null);
      } else if (panelOpen) {
        setPanelOpen(false);
        requestAnimationFrame(() => panelButton.current?.focus());
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mapOpen, panelOpen, charOpen, selected]);

  // Re-render a few times a second while walking, for the nearby list. When a walk to a
  // lantern stops, say so: "You're at Kiwi's lantern" if it got there, nothing if the visitor
  // steered away. Walking anywhere else clears the last message, which no longer applies.
  useEffect(
    () =>
      controller.subscribe(() => {
        setTick((n) => n + 1);
        const current = walk.current;
        const player = controller.player;
        if (!current) {
          if (player.walking) setNotice('');
          return;
        }
        if (player.walking) return;
        walk.current = null;
        const arrived = Math.hypot(player.x - current.goal.x, player.z - current.goal.z) < 0.3;
        setNotice(arrived ? t('park.arrived', { name: current.name }) : '');
        if (arrived) setSelected(current.slug);
      }),
    [controller, t],
  );

  useEffect(() => {
    setDetails(null);
    if (!selected) return;
    let live = true;
    memorialFor(selected).then(
      (memorial) => live && setDetails(memorial),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [selected]);

  const bySlug = useMemo(() => new Map(lanterns.map((l) => [l.slug, l])), [lanterns]);
  const selectedLantern = selected ? bySlug.get(selected) ?? null : null;
  const lastLanternRef = useRef<Lantern | null>(null);
  if (selectedLantern) lastLanternRef.current = selectedLantern;
  const mapPresence = usePresence(mapOpen, 180);
  const charPresence = usePresence(charOpen && !mapOpen, 180);
  // The close-up stays until it has played its way out, and starts afresh each time it opens.
  const viewOpen = Boolean(selectedLantern && !mapOpen);
  const [view, setView] = useState({ open: false, mounted: false, key: 0 });
  if (view.open !== viewOpen) setView({ open: viewOpen, mounted: true, key: viewOpen ? view.key + 1 : view.key });
  const [parkCovered, setParkCovered] = useState(false);
  // One close-up scene for the whole visit, built ahead while the visitor stands still.
  const closeup = useMemo<CloseupHolder>(() => ({ current: null }), []);
  const firstLantern = lanterns[0];
  useEffect(() => {
    if (!firstLantern) return;
    let live = true;
    const timer = window.setInterval(() => {
      if (controller.player.walking || controller.flight.toLantern || document.hidden) return;
      window.clearInterval(timer);
      const { slug, name, photo, species } = firstLantern;
      void import('../park/closeup.ts')
        .then(({ prepareCloseup }) =>
          live
            ? prepareCloseup(closeup, { key: slug, name, subtitle: '', back: plainBack(name), lights: 0, sampaguita: 0, photoUrl: photo, fallback: portraitUrl(species, slug) }, quality)
            : undefined,
        )
        // No WebGL for a second scene: opening a lantern falls back to its photo.
        .catch(() => undefined);
    }, 1500);
    return () => {
      live = false;
      window.clearInterval(timer);
    };
  }, [closeup, controller, firstLantern, quality]);
  useEffect(
    () => () => {
      closeup.current?.controller.dispose();
      closeup.current = null;
    },
    [closeup],
  );
  const modalLantern = selectedLantern ?? lastLanternRef.current;

  const player = controller.player;
  const nearBench = player.seated ? null : nearestBench(layout, player, 2.0);
  const activeBench = player.seated ? player.seated.bench : nearBench?.bench ?? null;
  const seatedKey = player.seated ? `${player.seated.bench}:${player.seated.seat}` : null;
  const [benchHudAwake, setBenchHudAwake] = useState(true);
  const benchHudTimer = useRef<number | null>(null);
  const scheduleBenchHudFade = () => {
    if (benchHudTimer.current !== null) window.clearTimeout(benchHudTimer.current);
    benchHudTimer.current = window.setTimeout(() => setBenchHudAwake(false), 2600);
  };
  useEffect(() => {
    if (!seatedKey) {
      if (benchHudTimer.current !== null) window.clearTimeout(benchHudTimer.current);
      setBenchHudAwake(true);
      return;
    }
    setBenchHudAwake(true);
    scheduleBenchHudFade();
    return () => {
      if (benchHudTimer.current !== null) window.clearTimeout(benchHudTimer.current);
    };
  }, [seatedKey]);
  const nearby = lanterns
    .filter((l) => l.slug !== selected && layout.spots[l.slot])
    .map((l) => {
      const spot = layout.spots[l.slot]!;
      return { lantern: l, distance: Math.hypot(spot.x - player.x, spot.z - player.z) };
    })
    .sort((a, b) => a.distance - b.distance)
    .slice(0, 3);

  const selectLantern = (slug: string | null) => {
    setSelected(slug);
    if (slug) {
      setPanelOpen(false);
      setCharOpen(false);
      setMapOpen(false);
      setNotice('');
    }
  };

  const stepLantern = (delta: -1 | 1) => {
    if (lanterns.length < 2 || !selected) return;
    const idx = lanterns.findIndex((l) => l.slug === selected);
    if (idx === -1) return;
    const next = lanterns[(idx + delta + lanterns.length) % lanterns.length]!;
    setSelected(next.slug);
    setNotice('');
  };

  const walkTo = (lantern: Lantern) => {
    setSelected(null);
    setPanelOpen(false);
    if (!controller.walkToLantern(lantern.slug)) return;
    const goal = controller.player.target;
    walk.current = goal ? { slug: lantern.slug, name: lantern.name, goal: { x: goal.x, z: goal.z } } : null;
    setNotice(t('park.walking', { name: lantern.name }));
  };

  const light = async (lantern: Lantern) => {
    setBusyOffering('light');
    try {
      const result = await api.light(lantern.slug);
      setNotice(t(result.lit ? 'park.lit' : 'memorial.alreadyLit', { name: lantern.name }));
      if (result.lit) setFlare({ slug: lantern.slug, at: Date.now() });
      setDetails((d) => (d && d.slug === lantern.slug ? { ...d, counts: { ...d.counts, lights: result.lights } } : d));
      memorialCache.delete(lantern.slug);
    } catch (error) {
      setNotice(t(`errors.${errorKey(error)}`));
    } finally {
      setBusyOffering(null);
    }
  };

  const offer = async (lantern: Lantern, offering: OfferingKind) => {
    setBusyOffering(offering);
    try {
      const result = await api.offer(lantern.slug, offering);
      setNotice(t(result.offered ? 'memorial.offered' : 'memorial.alreadyOffered', { name: lantern.name }));
      if (result.offered) {
        if (offering === 'sampaguita') setSampaguitaBurst({ slug: lantern.slug, at: Date.now() });
        else setFavouriteBurst({ slug: lantern.slug, at: Date.now() });
      }
      setDetails((d) => (d && d.slug === lantern.slug ? { ...d, counts: { ...d.counts, [offering]: result.count } } : d));
      memorialCache.delete(lantern.slug);
    } catch (error) {
      setNotice(t(`errors.${errorKey(error)}`));
    } finally {
      setBusyOffering(null);
    }
  };

  const today = manilaDay();
  const todayKinds = details && details.slug === selected ? datesOn(details, today) : [];
  const species = (l: Lantern) => t(`species.${l.species}`);

  return (
    <>
      <main id="main" className="park">
        <div className={charOpen ? 'park-view is-char-open' : 'park-view'}>
          {!drawn && <PageLoading label={t('park.loading')} note={note} />}
          <Suspense fallback={null}>
            <ParkScene
              layout={layout}
              lanterns={lanterns}
              controller={controller}
              character={character}
              quality={quality}
              reducedMotion={reducedMotion}
              coarse={coarse}
              selected={selected}
              flare={flare}
              paused={parkCovered}
              backdrop={charOpen}
              focusSlug={focusSlug}
              label={t('park.canvasLabel', { park })}
              onSelect={selectLantern}
              backs={backs}
              onDrawn={() => setDrawn(true)}
            />
          </Suspense>

          {!panelOpen && <h1 className="visually-hidden">{t('park.title', { park })}</h1>}

          <button
            ref={mapButton}
            type="button"
            className="park-map-button"
            aria-label={t('park.openMap')}
            aria-expanded={mapOpen}
            onClick={() => {
              setCharOpen(false);
              setMapOpen(true);
            }}
          >
            <ParkMap layout={layout} lanterns={lanterns} controller={controller} selected={selected} size={narrow ? 80 : 128} interactive={false} />
          </button>

          {mapPresence.present && (
            <div className="park-map-open" data-state={mapPresence.state} role="group" aria-label={t('park.mapHint')}>
              <ParkMap
                layout={layout}
                lanterns={lanterns}
                controller={controller}
                selected={selected}
                size={narrow ? 260 : 320}
                interactive
                onWalk={() => setMapOpen(false)}
              />
              <p>{t('park.mapHint')}</p>
              <button
                type="button"
                className="icon-button"
                aria-label={t('park.closeMap')}
                autoFocus
                onClick={() => {
                  setMapOpen(false);
                  mapButton.current?.focus();
                }}
              >
                <Icon name="close" />
              </button>
            </div>
          )}

          {coarse && !panelOpen && !selectedLantern && <Joystick controller={controller} label={t('park.joystick')} />}

          {activeBench !== null && !mapOpen && (!narrow || (!panelOpen && !selectedLantern)) && (
            player.seated ? (
              <div
                className={benchHudAwake ? 'park-bench-hud' : 'park-bench-hud is-faded'}
                role="group"
                aria-label={t('park.benchControls')}
                onPointerEnter={() => {
                  if (benchHudTimer.current !== null) window.clearTimeout(benchHudTimer.current);
                  setBenchHudAwake(true);
                }}
                onPointerLeave={scheduleBenchHudFade}
                onFocus={() => {
                  if (benchHudTimer.current !== null) window.clearTimeout(benchHudTimer.current);
                  setBenchHudAwake(true);
                }}
                onBlur={scheduleBenchHudFade}
              >
                <div className="park-bench-hud-group">
                  {([0, 1] as const).map((seat) => {
                    const isCurrent = player.seated?.seat === seat;
                    return (
                      <button
                        key={seat}
                        type="button"
                        className={isCurrent ? 'park-hud-action active' : 'park-hud-action'}
                        aria-pressed={isCurrent}
                        onClick={() => controller.sitAt(activeBench, seat)}
                      >
                        {!coarse && <kbd className="park-prompt-key is-sm">{seat + 1}</kbd>}
                        <span className="park-prompt-label">
                          {t('park.seatOption', { n: seat + 1 })}
                        </span>
                      </button>
                    );
                  })}
                </div>
                <button
                  type="button"
                  className="park-hud-action is-stand"
                  onClick={() => controller.standUp(false)}
                >
                  {!coarse && <kbd className="park-prompt-key is-sm is-gold">{t('park.sitKey')}</kbd>}
                  <span className="park-prompt-label">{t('park.standUp')}</span>
                </button>
              </div>
            ) : (
              <button
                type="button"
                className="park-bench-prompt"
                aria-label={t('park.sitAction')}
                onClick={() => {
                  if (nearBench) controller.sitAt(nearBench.bench, nearBench.seat);
                }}
              >
                {!coarse && <kbd className="park-prompt-key">{t('park.sitKey')}</kbd>}
                <span className="park-prompt-label">{t('park.sitAction')}</span>
              </button>
            )
          )}

          {view.mounted && modalLantern && (
            <ParkLanternFullView
              key={view.key}
              lantern={modalLantern}
              details={details}
              park={park}
              todayKinds={todayKinds}
              quality={quality}
              reducedMotion={reducedMotion}
              flight={controller.flight}
              closeup={closeup}
              closing={!viewOpen}
              onExited={() => setView((now) => (now.open ? now : { ...now, mounted: false }))}
              onCovered={setParkCovered}
              notice={notice}
              busyOffering={busyOffering}
              flare={flare}
              sampaguitaBurst={sampaguitaBurst}
              favouriteBurst={favouriteBurst}
              canStep={lanterns.length > 1}
              onClose={() => setSelected(null)}
              onStep={stepLantern}
              onLight={(l) => void light(l)}
              onOffer={(l, offering) => void offer(l, offering)}
            />
          )}

          {charPresence.present && (
            <CharacterPicker
              value={character}
              quality={quality}
              state={charPresence.state}
              onChange={chooseCharacter}
              onClose={() => {
                setCharOpen(false);
                charButton.current?.focus();
              }}
            />
          )}

          {!panelOpen && (!narrow || !selectedLantern) && (
            <div className="park-dock">
              {notice && !charOpen && (
                <p className="park-toast" role="status" aria-live="polite">{notice}</p>
              )}
              <div className="park-dock-row">
                {narrow && (
                  <button
                    ref={panelButton}
                    type="button"
                    className="park-drawer-toggle"
                    aria-expanded={false}
                    aria-controls="park-drawer"
                    aria-label={t('park.openPanel')}
                    onClick={() => {
                      setSelected(null);
                      setCharOpen(false);
                      setPanelOpen(true);
                    }}
                  >
                    <GoldDot />
                    <span>{t('park.lanterns', { count: lanterns.length })}</span>
                  </button>
                )}
                <div className={narrow ? 'park-toolbar' : 'park-toolbar is-single'} role="group" aria-label={t('park.tools')}>
                  <button
                    ref={charButton}
                    type="button"
                    className={charOpen ? 'park-tool park-char-toggle active' : 'park-tool park-char-toggle'}
                    aria-label={t('park.chooseCharacter')}
                    title={t('park.characters.' + character + '.name')}
                    aria-expanded={charOpen}
                    onClick={() => {
                      setMapOpen(false);
                      setCharOpen((open) => !open);
                    }}
                  >
                    <CharacterBadge id={character} size={narrow ? 34 : 44} />
                  </button>
                  {narrow && (
                    <Link to={withLang('/', lang)} className="park-tool" aria-label={t('park.backToIslands')}>
                      <Icon name="map" />
                    </Link>
                  )}
                </div>
              </div>
            </div>
          )}

          <div className={panelOpen ? 'park-drawer-wrap open' : 'park-drawer-wrap'}>
            <aside
              id="park-drawer"
              className="park-aside"
              aria-label={t('park.aside')}
              aria-hidden={!panelOpen}
              inert={!panelOpen || undefined}
            >
              {narrow && (
                <button
                  type="button"
                  className="park-sheet-handle"
                  aria-label={t('park.closePanel')}
                  onClick={closePanel}
                >
                  <span className="park-sheet-bar" aria-hidden="true" />
                </button>
              )}

              <header className="park-drawer-head">
                <button type="button" className="park-drawer-close" aria-label={t('park.closePanel')} onClick={closePanel}>
                  <Icon name="close" size={18} />
                </button>
                <h1>{t('park.title', { park })}</h1>
                {!narrow && <p>{t('park.intro')}</p>}
                {coarse && <p className="park-title-hint">{t('park.touchHint')}</p>}
              </header>

              <div className="park-drawer-body">
                {lanterns.length === 0 ? (
                  <div className="park-select-prompt">
                    <p>{t('park.empty', { park })}</p>
                    <Link to={withLang('/make', lang)} className="btn btn-gold">{t('header.makeMemorial')}</Link>
                  </div>
                ) : (
                  <div className="park-select-prompt inline">
                    <GoldDot />
                    <p>{coarse ? t('park.selectHintTouch') : t('park.selectHint')}</p>
                  </div>
                )}

                <p className="action-notice" role="status" aria-live="polite">{!selectedLantern ? notice : ''}</p>

                {nearby.length > 0 && (
                  <section className="park-drawer-section" aria-labelledby="park-nearby">
                    <h2 id="park-nearby" className="eyebrow">{t('park.nearby')}</h2>
                    <ul className="pet-rows park-pet-rows">
                      {nearby.map(({ lantern }) => (
                        <li key={lantern.slug} className="pet-row">
                          <PetPortrait slug={lantern.slug} species={lantern.species} photo={lantern.photo} alt="" size={44} className="rounded" />
                          <div className="pet-row-text">
                            <button type="button" className="pet-row-name link-like" onClick={() => selectLantern(lantern.slug)}>
                              {lantern.name}
                            </button>
                            <div className="pet-row-meta">
                              {[species(lantern), lifeYears(lantern)].filter(Boolean).join(' · ')}
                            </div>
                          </div>
                          <button
                            type="button"
                            className="btn btn-outline"
                            aria-label={t('park.walkThereTo', { name: lantern.name })}
                            onClick={() => walkTo(lantern)}
                          >
                            {t('park.walkThere')}
                          </button>
                        </li>
                      ))}
                    </ul>
                  </section>
                )}

                {groves}
              </div>

              <footer className="park-drawer-foot">
                <button type="button" className="park-list-btn" onClick={onList}>
                  <Icon name="list" size={18} />
                  {t('park.showList')}
                </button>
                {!coarse && !narrow && (
                  <div className="park-controls">
                    <div className="keycaps" aria-hidden="true">
                      <span className="w">W</span>
                      <span className="a">A</span>
                      <span>S</span>
                      <span>D</span>
                    </div>
                    <div className="legend-lines">
                      <div><strong>{t('park.legendWalk')}</strong> {t('park.legendWalkHow')}</div>
                      <div><strong>{t('park.legendLook')}</strong> {t('park.legendLookHow')}</div>
                      <div><strong>{t('park.legendGo')}</strong> {t('park.legendGoHow')}</div>
                    </div>
                  </div>
                )}
              </footer>
            </aside>
            {(!selectedLantern || panelOpen) && (
              <button
                ref={!narrow ? panelButton : undefined}
                type="button"
                className="park-drawer-tab"
                aria-expanded={panelOpen}
                aria-controls="park-drawer"
                aria-label={t('park.openPanel')}
                onClick={() => {
                  setSelected(null);
                  setPanelOpen(true);
                }}
              >
                <span className="park-drawer-tab-pill" aria-hidden="true">
                  <svg className="park-drawer-arch" viewBox="0 0 25 88" preserveAspectRatio="none">
                    <path
                      className="arch-fill"
                      d="M 0,0 L 2.5,0 Q 2.5,10 11,14 L 17,17 Q 23.5,20 23.5,27 L 23.5,61 Q 23.5,68 17,71 L 11,74 Q 2.5,78 2.5,88 L 0,88 Z"
                    />
                    <path
                      className="arch-stroke"
                      d="M 2.5,0 Q 2.5,10 11,14 L 17,17 Q 23.5,20 23.5,27 L 23.5,61 Q 23.5,68 17,71 L 11,74 Q 2.5,78 2.5,88"
                    />
                  </svg>
                  <Icon name="chevron-right" size={15} />
                </span>
              </button>
            )}
          </div>
        </div>
      </main>
    </>
  );
}

function ParkList({
  park,
  lanterns,
  reason,
  groves,
  onWalk,
  walkLabel,
}: {
  park: string;
  lanterns: Lantern[];
  reason: string | null;
  groves: React.ReactNode;
  onWalk: (() => void) | null;
  walkLabel: string;
}) {
  const { t, lang } = useT();
  const [filter, setFilter] = useState('');
  const term = filter.trim().toLowerCase();
  const shown = term ? lanterns.filter((l) => l.name.toLowerCase().includes(term)) : lanterns;

  return (
    <div className="page-light">
      <main id="main" className="park-list-page">
        <header className="park-list-hero">
          <div className="park-list-hero-inner">
            <div className="park-list-head">
              <div className="park-list-title">
                <Link to={withLang('/', lang)} className="pill">
                  <Icon name="back" size={16} />
                  {t('park.backToIslands')}
                </Link>
                <h1>{t('park.title', { park })}</h1>
                <p className="park-list-intro">{reason ?? t('park.intro')}</p>
              </div>
              {onWalk && (
                <button type="button" className="btn btn-teal btn-lg" onClick={onWalk}>
                  <Icon name="walk" />
                  {walkLabel}
                </button>
              )}
            </div>
            {groves}
          </div>
        </header>

        <div className="page-wide park-list">
          {lanterns.length === 0 ? (
            <div className="park-list-empty">
              <GoldDot />
              <p>{t('park.empty', { park })}</p>
              <Link to={withLang('/make', lang)} className="btn btn-gold btn-lg">
                {t('header.makeMemorial')}
              </Link>
            </div>
          ) : (
            <>
              <div className="park-list-bar">
                <div className="park-filter-field">
                  <Icon name="search" size={17} />
                  <label htmlFor="park-filter" className="visually-hidden">{t('park.filter')}</label>
                  <input
                    id="park-filter"
                    type="search"
                    value={filter}
                    maxLength={40}
                    placeholder={t('park.filter')}
                    onChange={(e) => setFilter(e.target.value)}
                  />
                </div>
                <p className="park-list-count" aria-live="polite">
                  {t('park.lanterns', { count: shown.length })}
                </p>
              </div>

              {shown.length === 0 ? (
                <p className="park-list-none muted">{t('search.none', { q: filter.trim() })}</p>
              ) : (
                <ul className="lantern-list">
                  {shown.map((lantern) => (
                    <li key={lantern.slug}>
                      <Link to={memorialPath(lantern.slug, lang)} className="lantern-card">
                        <PetPortrait slug={lantern.slug} species={lantern.species} photo={lantern.photo} alt="" size={60} className="rounded" />
                        <span className="lantern-card-text">
                          <span className="lantern-card-name">{lantern.name}</span>
                          <span className="muted">
                            {[t(`species.${lantern.species}`), lifeYears(lantern)].filter(Boolean).join(' · ')}
                          </span>
                        </span>
                        <Icon name="chevron-right" size={18} className="lantern-card-arrow" />
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </div>
      </main>
      <Footer />
    </div>
  );
}
