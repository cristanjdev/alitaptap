import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { withLang } from '../../shared/paths.ts';
import closedPicture from '../assets/lantern-closed.webp';
import emptyPicture from '../assets/lantern-empty.webp';
import litPicture from '../assets/lantern-lit.webp';
import openPicture from '../assets/lantern-open.webp';
import { useT } from '../i18n.ts';
import { useCoarsePointer, useReducedMotion } from '../lib/hooks.ts';
import { LanternBranch } from './LanternBranch.tsx';

const loadLantern = () => import('./OpeningLantern.tsx');
const OpeningLantern = lazy(loadLantern);

/** The map comes first: the live lantern is fetched this long after, once the page is idle. */
const SETTLE_MS = 1600;
/** This much of a lantern must be in sight before it opens or lights up. */
const ARRIVED = 0.6;

const savesData = () => (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData === true;

/** Calls `onChange` with true when most of the element has come into sight, and false when all of it has left. */
function useArrival(onChange: (arrived: boolean) => void) {
  const ref = useRef<HTMLDivElement>(null);
  const call = useRef(onChange);
  call.current = onChange;
  useEffect(() => {
    let there = false;
    const watch = new IntersectionObserver(
      ([entry]) => {
        const now = entry!.isIntersecting && (there || entry!.intersectionRatio >= ARRIVED);
        if (now === there) return;
        there = now;
        call.current(now);
      },
      { threshold: [0, ARRIVED] },
    );
    watch.observe(ref.current!);
    return () => watch.disconnect();
  }, []);
  return ref;
}

/** What a memorial is: a lantern whose door opens when you come to it, with the family's words beside it. */
function InsideLantern() {
  const { t } = useT();
  const calm = useReducedMotion();
  const [wanted, setWanted] = useState(false);
  const [ready, setReady] = useState(false);
  const [open, setOpen] = useState(false);
  /** You have come to it; the words stay even when the door is closed again. */
  const [met, setMet] = useState(false);
  /** Shown open and still: for less motion, saved data, or a device that can't draw it. */
  const [still, setStill] = useState(false);
  const picture = calm || still;
  const stage = useArrival((arrived) => {
    setOpen(arrived);
    setMet(arrived);
  });

  useEffect(() => {
    if (picture) return;
    if (savesData()) {
      setStill(true);
      return;
    }
    let idle = 0;
    const later = typeof requestIdleCallback === 'function';
    const timer = window.setTimeout(() => {
      const start = () => void loadLantern().then(() => setWanted(true), () => setStill(true));
      if (later) idle = requestIdleCallback(start, { timeout: 2500 });
      else start();
    }, SETTLE_MS);
    return () => {
      window.clearTimeout(timer);
      if (later) cancelIdleCallback(idle);
    };
  }, [picture]);

  return (
    <section className="home-lantern is-inside" aria-labelledby="inside-title" data-met={met || picture || undefined}>
      <div className="home-lantern-scene">
        <LanternBranch bare mirrored />
        <div ref={stage} className="home-lantern-stage">
          <img
            src={picture ? openPicture : closedPicture}
            alt={t('home.insideAlt')}
            className={ready && !picture ? 'is-away' : undefined}
            width={1000}
            height={1000}
            loading="lazy"
            decoding="async"
          />
          {wanted && !picture && (
            <Suspense fallback={null}>
              <OpeningLantern open={open} onReady={() => setReady(true)} onFallback={() => setStill(true)} />
            </Suspense>
          )}
          {ready && !picture && (
            <button
              type="button"
              className="home-lantern-door"
              aria-label={t(open ? 'home.closeLantern' : 'home.openLantern')}
              onClick={() => setOpen(!open)}
            />
          )}
        </div>
      </div>
      <div className="home-lantern-words">
        <h2 id="inside-title">{t('home.insideTitle')}</h2>
        <p className="home-lantern-story">{t('home.insideStory')}</p>
      </div>
    </section>
  );
}

/** Fireflies that come to the lantern as it lights up: x and y in parts of a hundred, size, seconds, start. */
const FIREFLIES = [
  [21, 44, 5, 4.6, 0.3],
  [30, 78, 4, 5.4, 2.1],
  [74, 38, 5, 5, 1.2],
  [80, 66, 6, 4.2, 3],
  [16, 63, 4, 5.8, 0.9],
  [66, 84, 4, 4.9, 2.6],
] as const;

/** The end of the page: a lantern nobody has yet. It lights up with the button; on a phone, when you come to it. */
function WaitingLantern() {
  const { t, lang } = useT();
  const coarse = useCoarsePointer();
  const [aimed, setAimed] = useState(false);
  const [arrived, setArrived] = useState(false);
  const stage = useArrival(setArrived);
  const aim = { onPointerEnter: () => setAimed(true), onPointerLeave: () => setAimed(false) };

  return (
    <section className="home-lantern is-waiting" aria-labelledby="waiting-title" data-lit={aimed || (coarse && arrived) || undefined}>
      <div className="home-lantern-scene" aria-hidden="true">
        <LanternBranch bare />
        <div ref={stage} className="home-lantern-stage" {...aim}>
          <div className="home-lantern-swing">
            <img src={emptyPicture} alt="" width={1000} height={1000} loading="lazy" decoding="async" />
            <img src={litPicture} alt="" className="is-lit" width={1000} height={1000} loading="lazy" decoding="async" />
          </div>
          {FIREFLIES.map(([x, y, size, seconds, start]) => (
            <span
              key={x}
              className="home-lantern-fly"
              style={{ left: `${x}%`, top: `${y}%`, width: size, height: size, animationDuration: `${seconds}s`, animationDelay: `-${start}s` }}
            />
          ))}
        </div>
      </div>
      <div className="home-lantern-words">
        <h2 id="waiting-title">{t('home.waitingTitle')}</h2>
        <Link to={withLang('/make', lang)} className="btn btn-gold btn-lg" {...aim} onFocus={() => setAimed(true)} onBlur={() => setAimed(false)}>
          {t('home.waitingButton')}
        </Link>
      </div>
    </section>
  );
}

/** Under the map the same sea goes on into the night: a lantern that opens, then one that waits. */
export function HomeNight() {
  return (
    <div className="home-night">
      <InsideLantern />
      <WaitingLantern />
    </div>
  );
}
