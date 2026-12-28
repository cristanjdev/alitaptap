import { useCallback, lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router';
import { datesOn, manilaDay } from '../../shared/dates.ts';
import { memorialPath, parkPath, withLang } from '../../shared/paths.ts';
import { isParkCode, isSpecialPark, parkName, placeName } from '../../shared/places.ts';
import type { DatesTodayItem, Grove, Lantern, MadeMemorial, Memorial, OfferingKind, ParkSummary } from '../../shared/types.ts';
import { ApiError, api, errorKey } from '../api.ts';
import { CharacterBadge, CharacterPicker, preloadPicker } from '../components/CharacterPicker.tsx';
import { GoldDot } from '../components/GoldDot.tsx';
import { Footer } from '../components/Header.tsx';
import { Icon } from '../components/Icon.tsx';
import { PageLoading } from '../components/Loading.tsx';
import { ParkLanternFullView } from '../components/ParkLanternFullView.tsx';
import { ParkKeys, ParkSheet, ParkSign } from '../components/ParkSign.tsx';
import { PetPortrait } from '../components/PetPortrait.tsx';
import { SelectPicker } from '../components/SelectPicker.tsx';
import { useT } from '../i18n.ts';
import { givenThisHour, rememberGiven, sendGift, type GiftKind } from '../lib/giving.ts';
import { useSignedIn } from '../lib/account.ts';
import { lifeYears } from '../lib/format.ts';
import { lanternBack } from '../lib/lantern-back.ts';
import { useAsync, useCoarsePointer, useNarrow, usePresence, useReducedMotion, useTitle } from '../lib/hooks.ts';
import { portraitUrl } from '../lib/portrait.ts';
import { readCharacter, saveCharacter, type CharacterId } from '../park/characters.ts';
import type { CloseupHolder } from '../park/closeup.ts';
import { createController, type ParkController } from '../park/controller.ts';
import { aloneOnTree } from '../park/growing.ts';
import { Joystick } from '../park/Joystick.tsx';
import { plainBack } from '../park/lantern-words.ts';
import { buildLayout, nearestBench, type ParkLayout, type Vec2 } from '../park/layout.ts';
import type { BackWriter, Flare } from '../park/Lanterns.tsx';
import { HEART, ParkMap } from '../park/Minimap.tsx';
import { detectQuality, type Quality } from '../park/quality.ts';

/** three.js and the scene load only when someone actually walks in. */
const loadScene = () => import('../park/ParkScene.tsx');
const ParkScene = lazy(loadScene);
/** If the first picture never comes (a broken graphics driver), show the buttons and the list anyway. */
const DRAW_WAIT_MS = 10_000;

/** How long the line about a new pet's tree stays before the share card comes. */
const PLANTED_MS = 4600;

interface ParkData {
  summary: ParkSummary;
  grove: Grove;
}

/** How the visitor got here: from saving a new memorial, or to see where a pet's tree is. */
interface Arrival {
  made?: MadeMemorial;
  visit?: boolean;
}

/** A pet's lantern as its grove's list has it. */
const lanternOf = (pet: Memorial, slot: number): Lantern => ({
  slug: pet.slug,
  name: pet.name,
  species: pet.species,
  slot,
  photo: pet.photo && !pet.photo.sensitive && !pet.photo.pending ? pet.photo.small : null,
  born: pet.born,
  passed: pet.passed,
  bornYear: pet.bornYear,
  passedYear: pet.passedYear,
});

async function loadPark(
  asked: string,
  groveParam: string | null,
  lantern: string | null,
): Promise<ParkData> {
  const summary = await api.park(asked);
  // An old province link while the island layout is on: the park it now belongs to.
  const place = summary.place;
  if (groveParam !== null && /^\d{1,4}$/.test(groveParam)) {
    return { summary, grove: await api.grove(place, Math.min(Number(groveParam), summary.groves - 1)) };
  }
  // A link to one lantern: open the grove it hangs in. Not public any more: just open the park.
  const pet = lantern ? await api.memorial(lantern).catch(() => null) : null;
  const at = pet?.lantern?.place === place ? pet.lantern : null;
  if (pet && at) {
    const grove = await api.grove(place, at.grove);
    // Groves are kept for a minute, so one just made may not be in it yet.
    const lanterns = grove.lanterns.some((l) => l.slug === pet.slug)
      ? grove.lanterns
      : [...grove.lanterns.filter((l) => l.slot !== at.slot), lanternOf(pet, at.slot)];
    return { summary: { ...summary, groves: Math.max(summary.groves, at.grove + 1) }, grove: { ...grove, lanterns } };
  }
  // The newest grove, where the newest pets are; or the one before, if everyone left it.
  let index = summary.groves - 1;
  let grove = await api.grove(place, index);
  while (grove.lanterns.length === 0 && index > 0) grove = await api.grove(place, --index);
  return { summary, grove };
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
  // Read once, then dropped from history, so that a reload doesn't repeat it.
  const location = useLocation();
  const [arrival] = useState(() => location.state as Arrival | null);
  const { pathname, search } = location;
  /** The pet whose tree to stand at, its lantern still closed. */
  const [visiting, setVisiting] = useState(arrival?.visit ? lanternParam : null);
  useEffect(() => {
    if (arrival) navigate(pathname + search, { replace: true, state: null });
    // Only on arriving.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const quality = useMemo(detectQuality, []);
  const data = useAsync(
    () => loadPark(place, groveParam, lanternParam),
    [place, groveParam, lanternParam],
  );
  // "All islands & abroad" is a park of its own, not an island.
  const title = isSpecialPark(place) ? park.replace(/\b[a-z]/g, (letter) => letter.toUpperCase()) : t('park.title', { park });
  useTitle(`${title} · Alitaptap`);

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

  /** To a pet in another grove of this park. */
  const visitPet = (slug: string) => {
    setVisiting(slug);
    const updated = new URLSearchParams(params);
    updated.set('lantern', slug);
    updated.delete('grove');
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

  // Their memorial is saved whatever happens here: if the park can't show it, its page can.
  const made = arrival?.made;
  const toMemorial = useCallback(() => {
    if (made) navigate(memorialPath(made.slug, lang), { state: { made } });
  }, [made, navigate, lang]);
  const failed = data.status !== 'loading' && data.status !== 'ready';
  useEffect(() => {
    if (made && (failed || showList)) toMemorial();
  }, [made, failed, showList, toMemorial]);

  if (data.status !== 'ready') {
    const missing = data.error instanceof ApiError && data.error.status === 404;
    return (
      <main id="main" className="park-loading">
        {data.status === 'loading' ? (
          <PageLoading label={t('park.loading')} />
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
    return <Moved to={parkPath(summary.place, lang, lanternParam ?? undefined)} arrival={arrival} navigate={navigate} />;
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
        title={title}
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
      title={title}
      lanterns={grove.lanterns}
      quality={quality}
      focus={lanternParam}
      groves={groves}
      grove={grove.grove}
      visit={visiting !== null && visiting === lanternParam}
      onVisit={visitPet}
      planting={Boolean(made)}
      onPlanted={toMemorial}
      onList={() => setView('list')}
    />
  );
}

/** Sends an old link on to the park it lands in now, keeping the history clean. */
function Moved({ to, arrival, navigate }: { to: string; arrival: Arrival | null; navigate: ReturnType<typeof useNavigate> }) {
  const { t } = useT();
  useEffect(() => {
    navigate(to, { replace: true, state: arrival });
  }, [to, arrival, navigate]);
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

/** The signed-in visitor's own pets; nobody's when signed out. */
function useMyPets(): ReadonlySet<string> {
  const signedIn = useSignedIn();
  const [mine, setMine] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => {
    if (!signedIn) {
      setMine(new Set());
      return;
    }
    let live = true;
    api.myMemorials().then(
      (pets) => live && setMine(new Set(pets.filter((pet) => pet.role === 'owner').map((pet) => pet.slug))),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [signedIn]);
  return mine;
}

const NO_DATES: DatesTodayItem[] = [];

function ParkWalk({
  place,
  park,
  title,
  lanterns,
  quality,
  focus,
  groves,
  grove,
  visit,
  onVisit,
  planting,
  onPlanted,
  onList,
}: {
  place: string;
  park: string;
  title: string;
  lanterns: Lantern[];
  quality: Quality;
  focus: string | null;
  groves: React.ReactNode;
  grove: number;
  /** Stand at the tree of `focus`, without opening its lantern. */
  visit: boolean;
  onVisit: (slug: string) => void;
  /** The memorial of `focus` was just made: its tree grows and its lantern is lit. */
  planting: boolean;
  onPlanted: () => void;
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
  const layout = useMemo<ParkLayout>(() => buildLayout(place, grove, lanterns.map((l) => l.slot)), [place, grove, lanterns]);
  const focused = focus ? lanterns.find((l) => l.slug === focus) ?? null : null;
  const focusSlug = focused?.slug ?? null;
  const [stage, setStage] = useState<'growing' | 'lit' | null>(planting && focusSlug ? 'growing' : null);
  const controller = useMemo<ParkController>(() => {
    const made = createController(layout.spawn);
    if (planting && focusSlug) {
      made.growth = { slug: focusSlug, grows: aloneOnTree(focusSlug, lanterns), age: reducedMotion ? Infinity : -1, onLit: () => setStage('lit') };
    }
    return made;
    // The park is built once for each visit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layout]);
  const [selected, setSelected] = useState<string | null>(visit || planting ? null : focusSlug);
  const mine = useMyPets();
  const dates = useAsync(() => api.datesToday(place), [place]);
  // If they can't be had, the sign says there are none: the rest of the park still works.
  const today = dates.status === 'loading' ? null : dates.data ?? NO_DATES;
  const rememberedToday = useMemo(() => new Set(today?.map((pet) => pet.slug)), [today]);
  const treeLine = focused && t(isSpecialPark(place) ? 'park.treeHere' : 'park.treeIn', { name: focused.name, park });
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
  const [notice, setNotice] = useState(visit && treeLine ? treeLine : '');
  /** When the same notice was given once more, to show it again. */
  const [noticeAt, setNoticeAt] = useState(0);
  const [mapOpen, setMapOpen] = useState(false);
  /** The sheet with the park's sign, on a phone. Elsewhere the sign always hangs there. */
  const [sheetOpen, setSheetOpen] = useState(false);
  const panelOpen = narrow && sheetOpen;
  /** The visitor has walked, so knows how. Pointing at the sign shows the keys again. */
  const [walked, setWalked] = useState(false);
  const [signPointed, setSignPointed] = useState(false);
  const [character, setCharacter] = useState<CharacterId>(() => readCharacter());
  const [charOpen, setCharOpen] = useState(false);
  const [, setTick] = useState(0);
  const mapButton = useRef<HTMLButtonElement>(null);
  const panelButton = useRef<HTMLButtonElement>(null);
  const charButton = useRef<HTMLButtonElement>(null);
  /** The lantern being walked to, and the spot the walk ends on. */
  const walk = useRef<{ slug: string; name: string; goal: Vec2 } | null>(null);

  const closePanel = () => {
    setSheetOpen(false);
    requestAnimationFrame(() => panelButton.current?.focus());
  };

  const chooseCharacter = (next: CharacterId) => {
    setCharacter(next);
    saveCharacter(next);
    setNotice(t('park.characterChanged', { name: t(`park.characters.${next}.name`) }));
  };

  useEffect(() => {
    if (!planting) return;
    if (!focusSlug) {
      onPlanted();
      return;
    }
    if (!drawn || stage !== 'growing') return;
    const { growth } = controller;
    const start = window.setTimeout(() => {
      if (growth && growth.age < 0) growth.age = 0;
      else setStage('lit');
    }, 500);
    // The scene never came, or stands still: don't keep them waiting for it.
    const giveUp = window.setTimeout(onPlanted, 14_000);
    return () => {
      window.clearTimeout(start);
      window.clearTimeout(giveUp);
    };
  }, [planting, focusSlug, drawn, stage, controller, onPlanted]);

  // Then the share card comes, unless they'd rather look around: the button stays for that.
  const [staying, setStaying] = useState(false);
  useEffect(() => {
    if (stage !== 'lit' || staying) return;
    const timer = window.setTimeout(onPlanted, PLANTED_MS);
    return () => window.clearTimeout(timer);
  }, [stage, staying, onPlanted]);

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
        setSheetOpen(false);
        requestAnimationFrame(() => panelButton.current?.focus());
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mapOpen, panelOpen, charOpen, selected]);

  // Re-render a few times a second while walking, for the bench within reach. When a walk to a
  // lantern stops, say so: "You're at Kiwi's lantern" if it got there, nothing if the visitor
  // steered away. Walking anywhere else clears the last message, which no longer applies.
  useEffect(
    () =>
      controller.subscribe(() => {
        setTick((n) => n + 1);
        const current = walk.current;
        const player = controller.player;
        if (player.walking) {
          setWalked(true);
          setStaying(true);
        }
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
  // The opened map grows out of the small one and goes back into it.
  const growFromSmall = useCallback((open: HTMLDivElement | null) => {
    const large = open?.querySelector<HTMLElement>('.park-map');
    if (large && mapButton.current) large.style.setProperty('--small', String(mapButton.current.offsetWidth / large.offsetWidth));
  }, []);
  const mapPresence = usePresence(mapOpen, 280);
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
            ? prepareCloseup(closeup, { key: slug, name, subtitle: '', back: plainBack(name), lights: 0, sampaguita: 0, favourite: 0, thing: null, photoUrl: photo, fallback: portraitUrl(species, slug) }, quality)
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

  const selectLantern = (slug: string | null) => {
    if (stage) return;
    setSelected(slug);
    if (slug) {
      setSheetOpen(false);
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

  const walkTo = (lantern: DatesTodayItem) => {
    if (!bySlug.has(lantern.slug)) {
      onVisit(lantern.slug);
      return;
    }
    setSelected(null);
    setSheetOpen(false);
    if (!controller.walkToLantern(lantern.slug)) return;
    const goal = controller.player.target;
    walk.current = goal ? { slug: lantern.slug, name: lantern.name, goal: { x: goal.x, z: goal.z } } : null;
    setNotice(t('park.walking', { name: lantern.name }));
  };

  /** The gift is shown as soon as it is pressed; the server's answer comes while it is on its way. */
  const give = async ({ slug, name }: Lantern, kind: GiftKind) => {
    const already = t(kind === 'light' ? 'memorial.alreadyLit' : 'memorial.alreadyOffered', { name });
    if (givenThisHour(slug, kind)) {
      setNotice(already);
      setNoticeAt(Date.now());
      return;
    }
    const counted = kind === 'light' ? 'lights' : kind;
    const setCount = (count: number) =>
      setDetails((d) => (d && d.slug === slug ? { ...d, counts: { ...d.counts, [counted]: count } } : d));
    const before = details?.slug === slug ? details.counts[counted] : null;
    setBusyOffering(kind);
    if (before !== null) setCount(before + 1);
    (kind === 'light' ? setFlare : kind === 'sampaguita' ? setSampaguitaBurst : setFavouriteBurst)({ slug, at: Date.now() });
    try {
      const { given, count } = await sendGift(slug, kind);
      rememberGiven(slug, kind);
      setNotice(given ? t(kind === 'light' ? 'park.lit' : 'memorial.offered', { name }) : already);
      setCount(count);
      memorialCache.delete(slug);
    } catch (error) {
      if (before !== null) setCount(before);
      setNotice(t(`errors.${errorKey(error)}`));
    } finally {
      setBusyOffering(null);
    }
  };

  const todayKinds = details && details.slug === selected ? datesOn(details, manilaDay()) : [];
  const sign = {
    title,
    empty: lanterns.length === 0 ? t('park.empty', { park }) : null,
    today,
    onWalk: walkTo,
    onList,
  };

  return (
    <>
      <main id="main" className="park">
        <div className={charOpen ? 'park-view is-char-open' : 'park-view'} onPointerDown={stage && !staying ? () => setStaying(true) : undefined}>
          {!drawn && <PageLoading label={t('park.loading')} />}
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

          {narrow && !panelOpen && <h1 className="visually-hidden">{title}</h1>}

          <button
            ref={mapButton}
            type="button"
            className={mapPresence.present ? 'park-map-button is-open' : 'park-map-button'}
            aria-label={t('park.openMap')}
            aria-expanded={mapOpen}
            onClick={() => {
              setCharOpen(false);
              setMapOpen(true);
            }}
          >
            <ParkMap layout={layout} lanterns={lanterns} controller={controller} selected={stage ? focusSlug : selected} mine={mine} today={rememberedToday} size={narrow ? 96 : 160} interactive={false} />
          </button>

          {mapPresence.present && (
            <div ref={growFromSmall} className="park-map-open" data-state={mapPresence.state} role="group" aria-label={t('park.mapHint')}>
              <ParkMap
                layout={layout}
                lanterns={lanterns}
                controller={controller}
                selected={selected}
                mine={mine}
                today={rememberedToday}
                size={narrow ? 340 : 420}
                interactive
                closing={mapPresence.state === 'closing'}
                onWalk={() => setMapOpen(false)}
              />
              <p>
                {t('park.mapHint')}
                {lanterns.some((l) => mine.has(l.slug)) && (
                  <span className="park-map-mine">
                    <svg viewBox="-3.4 -3 6.8 6.4" width="13" height="13" aria-hidden="true">
                      <path d={HEART} />
                    </svg>
                    {t('park.yourPets')}
                  </span>
                )}
              </p>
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

          {coarse && !panelOpen && !selectedLantern && !stage && <Joystick controller={controller} label={t('park.joystick')} />}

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
              noticeAt={noticeAt}
              busyOffering={busyOffering}
              flare={flare}
              sampaguitaBurst={sampaguitaBurst}
              favouriteBurst={favouriteBurst}
              canStep={lanterns.length > 1}
              onClose={() => setSelected(null)}
              onStep={stepLantern}
              onLight={(l) => void give(l, 'light')}
              onOffer={(l, offering) => void give(l, offering)}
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

          {stage && (
            <div className="park-planted" data-lit={stage === 'lit' || undefined} role="status" aria-live="polite">
              {stage === 'lit' && (
                <>
                  <p>{treeLine}</p>
                  <button type="button" className="btn btn-gold" onClick={onPlanted}>{t('park.continue')}</button>
                </>
              )}
            </div>
          )}

          {!stage && !panelOpen && (!narrow || !selectedLantern) && (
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
                    aria-controls="park-sheet"
                    aria-label={t('park.openPanel')}
                    onClick={() => {
                      setSelected(null);
                      setCharOpen(false);
                      setSheetOpen(true);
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
                    onPointerEnter={preloadPicker}
                    onFocus={preloadPicker}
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

          {narrow ? (
            <ParkSheet {...sign} id="park-sheet" hint={coarse ? t('park.touchHint') : null} open={panelOpen} onClose={closePanel}>
              {groves}
            </ParkSheet>
          ) : (
            <>
              <ParkSign {...sign} id="park-sign" away={viewOpen || stage !== null} onPoint={setSignPointed}>
                {groves}
              </ParkSign>
              <ParkKeys shown={(!walked || signPointed) && activeBench === null && !viewOpen && !stage} touch={coarse} />
            </>
          )}
        </div>
      </main>
    </>
  );
}

function ParkList({
  park,
  title,
  lanterns,
  reason,
  groves,
  onWalk,
  walkLabel,
}: {
  park: string;
  title: string;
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
                <h1>{title}</h1>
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
                            {[t(`species.${lantern.species}`), lifeYears(lantern, lang)].filter(Boolean).join(' · ')}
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
