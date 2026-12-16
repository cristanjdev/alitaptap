import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { datesOn, manilaDay } from '../../shared/dates.ts';
import { memorialPath, parkPath, withLang } from '../../shared/paths.ts';
import { isParkCode, parkName } from '../../shared/places.ts';
import type { Grove, Lantern, Memorial, ParkSummary } from '../../shared/types.ts';
import { ApiError, api, errorKey } from '../api.ts';
import { CharacterBadge, CharacterPicker } from '../components/CharacterPicker.tsx';
import { GoldDot } from '../components/GoldDot.tsx';
import { Footer } from '../components/Header.tsx';
import { Icon } from '../components/Icon.tsx';
import { PetPortrait } from '../components/PetPortrait.tsx';
import { SelectPicker } from '../components/SelectPicker.tsx';
import { useT } from '../i18n.ts';
import { lifeYears, longDate } from '../lib/format.ts';
import { useAsync, useCoarsePointer, useNarrow, usePresence, useReducedMotion, useTitle } from '../lib/hooks.ts';
import { readCharacter, saveCharacter, type CharacterId } from '../park/characters.ts';
import { createController, type ParkController } from '../park/controller.ts';
import { Joystick } from '../park/Joystick.tsx';
import { buildLayout, nearestBench, type ParkLayout, type Vec2 } from '../park/layout.ts';
import type { Flare } from '../park/Lanterns.tsx';
import { ParkMap } from '../park/Minimap.tsx';
import { detectQuality, type Quality } from '../park/quality.ts';

/** three.js and the scene load only when someone actually walks in. */
const ParkScene = lazy(() => import('../park/ParkScene.tsx'));

interface ParkData {
  summary: ParkSummary;
  grove: Grove;
}

async function loadPark(asked: string, groveParam: string | null, lantern: string | null): Promise<ParkData> {
  const summary = await api.park(asked);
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
  const data = useAsync(() => loadPark(place, groveParam, lanternParam), [place, groveParam, lanternParam]);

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

  if (data.status !== 'ready') {
    const missing = data.error instanceof ApiError && data.error.status === 404;
    return (
      <main id="main" className="park-loading">
        {data.status === 'loading' ? (
          <p role="status">{t('park.loading')}</p>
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
      <p role="status">{t('park.loading')}</p>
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
  onList,
}: {
  place: string;
  park: string;
  lanterns: Lantern[];
  quality: Quality;
  focus: string | null;
  groves: React.ReactNode;
  onList: () => void;
}) {
  const { t, lang } = useT();
  const reducedMotion = useReducedMotion();
  const coarse = useCoarsePointer();
  const narrow = useNarrow();
  const layout = useMemo<ParkLayout>(() => buildLayout(place), [place]);
  const controller = useMemo<ParkController>(() => createController(layout.spawn), [layout]);
  const focusSlug = focus && lanterns.some((l) => l.slug === focus) ? focus : null;
  const [selected, setSelected] = useState<string | null>(focusSlug);
  const [flare, setFlare] = useState<Flare | null>(null);
  const [details, setDetails] = useState<Memorial | null>(null);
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
  const selectedPresence = usePresence(Boolean(selectedLantern && !mapOpen), 190);
  const modalLantern = selectedLantern ?? lastLanternRef.current;

  const player = controller.player;
  const nearBench = player.seated ? null : nearestBench(layout, player, 2.0);
  const activeBench = player.seated ? player.seated.bench : nearBench?.bench ?? null;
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
    }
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
    try {
      const result = await api.light(lantern.slug);
      setNotice(t(result.lit ? 'park.lit' : 'memorial.alreadyLit', { name: lantern.name }));
      if (result.lit) setFlare({ slug: lantern.slug, at: Date.now() });
      setDetails((d) => (d && d.slug === lantern.slug ? { ...d, counts: { ...d.counts, lights: result.lights } } : d));
      memorialCache.delete(lantern.slug);
    } catch (error) {
      setNotice(t(`errors.${errorKey(error)}`));
    }
  };

  const today = manilaDay();
  const todayKinds = details && details.slug === selected ? datesOn(details, today) : [];
  const species = (l: Lantern) => t(`species.${l.species}`);

  return (
    <>
      <main id="main" className="park">
        <div className="park-view">
          <Suspense fallback={<p className="park-wait" role="status">{t('park.loading')}</p>}>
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
              focusSlug={focusSlug}
              label={t('park.canvasLabel', { park })}
              onSelect={selectLantern}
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
            <div className="park-bench-bar" role="group" aria-label={t('park.benchControls')}>
              <span className="park-bench-label">{t('park.bench')}</span>
              <div className="park-bench-seats">
                {([0, 1] as const).map((seat) => {
                  const isCurrent = player.seated?.bench === activeBench && player.seated.seat === seat;
                  return (
                    <button
                      key={seat}
                      type="button"
                      className={isCurrent ? 'park-bench-btn active' : 'park-bench-btn'}
                      aria-pressed={isCurrent}
                      onClick={() => controller.sitAt(activeBench, seat)}
                    >
                      {t('park.seatOption', { n: seat + 1 })}
                    </button>
                  );
                })}
              </div>
              {player.seated && (
                <button type="button" className="park-bench-stand" onClick={() => controller.standUp(false)}>
                  {t('park.standUp')}
                </button>
              )}
            </div>
          )}

          {selectedPresence.present && modalLantern && (() => {
            const loaded = details && details.slug === modalLantern.slug ? details : null;
            const source = loaded ?? modalLantern;
            const passingLabel = t(`memorial.deathWording.${loaded?.deathWording ?? 'passed_away'}`);
            const passingDate = source.passed
              ? longDate(source.passed, lang)
              : source.passedYear
                ? String(source.passedYear)
                : '';
            const yearsText = lifeYears(source);
            const hasBorn = Boolean(source.born || source.bornYear);
            const hasPassed = Boolean(source.passed || source.passedYear);
            const yearsLabel =
              hasBorn && hasPassed
                ? t('make.save.years')
                : hasBorn
                  ? t('make.about.born')
                  : t(`make.about.goneShort.${loaded?.deathWording === 'missing' ? 'missing' : 'passed'}`);
            const facts: Array<{ label: string; value: string }> = [
              loaded?.breed?.trim()
                ? { label: t('make.about.breed'), value: loaded.breed.trim() }
                : { label: t('make.save.kind'), value: species(modalLantern) },
              ...(loaded?.sex ? [{ label: t('make.save.sex'), value: t(`sex.${loaded.sex}`) }] : []),
              ...(yearsText ? [{ label: yearsLabel, value: yearsText }] : []),
            ];
            const lastFactWide = facts.length % 2 === 1;
            const favouriteText = loaded?.favourite
              ? loaded.favouriteLabel || t(`make.story.favourites.${loaded.favourite}`)
              : loaded?.favouriteLabel || null;
            const recentMessages = loaded ? loaded.messages.slice(0, 3) : [];
            return (
              <section
                className="park-selected-modal"
                data-state={selectedPresence.state}
                role="dialog"
                aria-modal="false"
                aria-labelledby="park-selected-name"
              >
                <article className="selected-card">
                  <div className="selected-head">
                    <div className="selected-canopy">
                      <span className="selected-canopy-label">
                        {todayKinds.length > 0 ? t('memorial.today') : t('park.selected')}
                      </span>
                      <button
                        type="button"
                        className="selected-close"
                        aria-label={t('report.close')}
                        onClick={() => setSelected(null)}
                      >
                        <Icon name="close" size={16} />
                      </button>
                    </div>
                    <div className="selected-portrait">
                      <div className="capiz-mini">
                        <PetPortrait
                          slug={modalLantern.slug}
                          species={modalLantern.species}
                          photo={modalLantern.photo}
                          alt={modalLantern.photo ? t('memorial.photoAlt', { name: modalLantern.name }) : t('memorial.portraitAlt', { name: modalLantern.name, species: species(modalLantern) })}
                          size={148}
                        />
                      </div>
                    </div>
                  </div>
                  <div className="selected-body">
                    <div className="selected-identity">
                      <h2 id="park-selected-name" className="selected-name">{modalLantern.name}</h2>
                    </div>

                    {passingDate && (
                      <div className="make-preview-inscription">
                        <span className="make-preview-inscription-label">{passingLabel}</span>
                        <span className="make-preview-inscription-date">{passingDate}</span>
                      </div>
                    )}

                    {loaded?.story && (
                      <p className="make-preview-story selected-story-plain">“{loaded.story}”</p>
                    )}

                    {facts.length > 0 && (
                      <div className="make-preview-facts">
                        {facts.map((fact, idx) => (
                          <div
                            key={fact.label}
                            className={lastFactWide && idx === facts.length - 1 ? 'make-preview-fact wide' : 'make-preview-fact'}
                          >
                            <span className="make-preview-fact-label">{fact.label}</span>
                            <span className="make-preview-fact-value">{fact.value}</span>
                          </div>
                        ))}
                      </div>
                    )}

                    {todayKinds.length > 0 && (
                      <div className="selected-today">
                        <p className="selected-today-title">
                          <GoldDot />
                          <span>{t('dates.petDate', { name: modalLantern.name, date: t(`dates.${todayKinds[0]!}`) })}</span>
                        </p>
                        <p className="selected-today-body">{t('memorial.todayBody', { name: modalLantern.name })}</p>
                      </div>
                    )}

                    {loaded && (
                      <div className={loaded.counts.sampaguita > 0 ? 'selected-stats three' : 'selected-stats'}>
                        <div className="selected-stat">
                          <span className="selected-stat-value">{loaded.counts.lights}</span>
                          <span className="selected-stat-label">
                            {t('counts.lights', { count: loaded.counts.lights }).replace(/^\d+\s*/, '')}
                          </span>
                        </div>
                        <div className="selected-stat">
                          <span className="selected-stat-value">{loaded.counts.messages}</span>
                          <span className="selected-stat-label">
                            {t('counts.messages', { count: loaded.counts.messages }).replace(/^\d+\s*/, '')}
                          </span>
                        </div>
                        {loaded.counts.sampaguita > 0 && (
                          <div className="selected-stat">
                            <span className="selected-stat-value">{loaded.counts.sampaguita}</span>
                            <span className="selected-stat-label">
                              {t('counts.sampaguita', { count: loaded.counts.sampaguita }).replace(/^\d+\s*/, '')}
                            </span>
                          </div>
                        )}
                      </div>
                    )}

                    {favouriteText && (
                      <div className="selected-panel">
                        <div className="selected-detail-row">
                          <span className="selected-detail-label">{t('memorial.favourite')}</span>
                          <span className="selected-detail-value">{favouriteText}</span>
                        </div>
                      </div>
                    )}

                    {loaded && (
                      <div className="selected-messages-card">
                        <span className="selected-detail-label">{t('memorial.messages')}</span>
                        {recentMessages.length > 0 ? (
                          <ul className="selected-message-list">
                            {recentMessages.map((msg) => (
                              <li key={msg.id} className="selected-message-item">
                                <p className="selected-message-text">{msg.text}</p>
                                <span className="selected-message-author">— {msg.name || t('memorial.anonymous')}</span>
                              </li>
                            ))}
                          </ul>
                        ) : (
                          <p className="selected-messages-empty">{t('memorial.noMessages')}</p>
                        )}
                      </div>
                    )}
                  </div>
                  <div className="selected-foot">
                    <div className="selected-actions">
                      <Link className="btn btn-gold" to={memorialPath(modalLantern.slug, lang)}>
                        {t('park.openMemorial')}
                      </Link>
                      <button
                        type="button"
                        className="btn btn-outline selected-light-btn"
                        aria-label={t('park.lightFor', { name: modalLantern.name })}
                        onClick={() => light(modalLantern)}
                      >
                        <GoldDot />
                        {t('memorial.light')}
                      </button>
                    </div>
                  </div>
                </article>
              </section>
            );
          })()}

          {!panelOpen && (!narrow || !selectedLantern) && (
            <div className="park-dock">
              {charPresence.present && (
                <CharacterPicker
                  value={character}
                  state={charPresence.state}
                  onChange={chooseCharacter}
                  onClose={() => {
                    setCharOpen(false);
                    charButton.current?.focus();
                  }}
                />
              )}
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
                <div className="park-toolbar" role="group" aria-label={t('park.tools')}>
                  <button
                    ref={charButton}
                    type="button"
                    className={charOpen ? 'park-tool park-char-toggle active' : 'park-tool park-char-toggle'}
                    aria-label={t('park.chooseCharacter')}
                    aria-expanded={charOpen}
                    onClick={() => {
                      setMapOpen(false);
                      setCharOpen((open) => !open);
                    }}
                  >
                    <CharacterBadge id={character} size={28} />
                  </button>
                  {narrow && (
                    <Link to={withLang('/', lang)} className="park-tool" aria-label={t('park.backToIslands')}>
                      <Icon name="map" />
                    </Link>
                  )}
                  <button type="button" className="park-tool" aria-label={t('park.showList')} onClick={onList}>
                    <Icon name="list" />
                  </button>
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
                  onClick={() => {
                    setPanelOpen(false);
                    requestAnimationFrame(() => panelButton.current?.focus());
                  }}
                >
                  <span className="park-sheet-bar" aria-hidden="true" />
                </button>
              )}

              <header className="park-drawer-head">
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
                aria-label={panelOpen ? t('park.closePanel') : t('park.openPanel')}
                onClick={() => {
                  setPanelOpen((open) => {
                    if (!open) setSelected(null);
                    return !open;
                  });
                }}
              >
                <span className="park-drawer-tab-pill">
                  <Icon name={panelOpen ? 'chevron-left' : 'chevron-right'} size={18} />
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
