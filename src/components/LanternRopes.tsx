import { memo, startTransition, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type PointerEvent, type ReactNode } from 'react';
import { Link } from 'react-router';
import type { Species } from '../../shared/types.ts';
import { lanternsOnRope, lanternWidth, ropeDip, ropeSag } from '../lib/lantern-ropes.ts';
import { PetPortrait } from './PetPortrait.tsx';

/** Ropes drawn at first. */
const ROPES = 4;
/** Drawn this far before they are scrolled to, in pixels, so nobody sees them come. */
const AHEAD = 1100;

interface Place {
  /** Lanterns on each rope. */
  each: number;
  /** The width of the page, and where the list begins on it. */
  across: number;
  from: number;
  width: number;
}

/** A push that dies away, as when someone brushes past. */
function nudge(event: PointerEvent<HTMLElement>) {
  const lantern = event.currentTarget.querySelector('.hung-nudge');
  if (event.pointerType !== 'mouse' || !lantern || lantern.getAnimations().length > 0) return;
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const push = event.movementX < 0 ? 1 : -1;
  lantern.animate(
    [0, 5, -3.6, 2.3, -1.3, 0.6, 0].map((turn) => ({ transform: `rotate(${turn * push}deg)`, easing: 'ease-in-out' })),
    { duration: 2600 },
  );
}

export interface HungPet {
  key: string;
  name: string;
  /** Where its lantern leads. */
  to: string;
  /** Who is in the window; without one the lantern is dark and waits for a pet. */
  pet: { slug: string; species: Species; photo: string | null } | null;
  /** The pet's dates that fall today, in gold: the lantern glows brighter. */
  days?: string[];
  /** One short line under the name. */
  note?: string;
  /** Someone just lit a firefly here. */
  lit?: boolean;
  /** Buttons and links of its own, under the lantern. */
  foot?: ReactNode;
}

/** The colours every drawn lantern takes: once on a page that has them. */
export function LanternPaint() {
  return (
    <svg className="lantern-ropes-paint" width="0" height="0" aria-hidden="true">
      <defs>
        <linearGradient id="hung-brass" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#e3b65c" />
          <stop offset="1" stopColor="#8a6225" />
        </linearGradient>
        <radialGradient id="hung-paper" r="0.75">
          <stop offset="0" stopColor="#fff0c4" />
          <stop offset="0.6" stopColor="#f2d28a" />
          <stop offset="1" stopColor="#cf9a4c" />
        </radialGradient>
      </defs>
    </svg>
  );
}

/** A capiz lantern on its cord, swaying, with `children` in the round window. */
export function DrawnLantern({ start = 0, dark = false, children }: { start?: number; dark?: boolean; children: ReactNode }) {
  return (
    <>
      <span className="hung-glow" aria-hidden="true" />
      <span className="hung-sway" style={{ animationDelay: `${-start}s` }}>
        <span className="hung-nudge">
          <svg viewBox="0 0 110 130" aria-hidden="true">
            <path d="M55 0V15" stroke="#caa566" strokeWidth="2" />
            <path d="M42 14H68L101 34H9Z" fill="#2b150c" />
            <rect x="11" y="33" width="88" height="86" fill={dark ? '#2c4650' : 'url(#hung-paper)'} />
            <path d="M34 34V119M76 34V119M11 62H99M11 91H99" stroke={dark ? '#0d2431' : '#b9602a'} strokeWidth="1.5" opacity="0.55" />
            <rect x="8" y="31" width="94" height="4.5" rx="2" fill="url(#hung-brass)" />
            <ellipse cx="55" cy="121" rx="54" ry="7" fill="#24120a" />
            <path d="M1 120A54 8 0 0 0 109 120" fill="none" stroke="url(#hung-brass)" strokeWidth="3" />
            <circle cx="55" cy="76" r="37" fill="none" stroke="url(#hung-brass)" strokeWidth="5" />
          </svg>
          {children}
        </span>
      </span>
    </>
  );
}

/** The rope itself, over the whole width it is given. */
export function Rope() {
  return (
    <svg className="lantern-rope" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
      <path d="M0 0Q50 200 100 0" stroke="#7d6336" strokeWidth="3" />
      <path d="M0 0Q50 200 100 0" stroke="#d2b06d" strokeWidth="1.6" strokeDasharray="4 2.5" />
    </svg>
  );
}

interface HungLanternProps {
  hung: HungPet;
  /** How far the rope has come down here. */
  down: number;
  /** Seconds into its swing, so that no two sway together. */
  start: number;
}

const HungLantern = memo(function HungLantern({ hung, down, start }: HungLanternProps) {
  const { pet, days = [], note, foot } = hung;
  const state = days.length > 0 ? ' is-today' : pet ? '' : ' is-dark';
  return (
    <>
      <Link to={hung.to} className={`hung-lantern${state}${hung.lit ? ' is-lit' : ''}`} style={{ marginTop: down }} onPointerEnter={nudge}>
        <DrawnLantern start={start} dark={!pet}>
          {pet ? (
            <PetPortrait slug={pet.slug} species={pet.species} photo={pet.photo} alt="" size={76} />
          ) : (
            <span className="portrait hung-plus" aria-hidden="true">+</span>
          )}
        </DrawnLantern>
        <span className="hung-name">{hung.name}</span>
        {days.map((day) => <span key={day} className="hung-day">{day}</span>)}
        {note && <span className="hung-years">{note}</span>}
      </Link>
      {foot && <div className="hung-foot">{foot}</div>}
    </>
  );
});

interface LanternRopesProps {
  pets: readonly HungPet[];
  /** Fewer and bigger lanterns, for a short list or one with buttons. */
  large?: boolean;
  /** No more ropes than this, however many pets. */
  most?: number;
}

/** Pets as a list of lanterns hung on ropes, each a link. When one rope is enough they hang in its middle. */
export function LanternRopes({ pets, large = false, most = Infinity }: LanternRopesProps) {
  const listRef = useRef<HTMLUListElement>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<Place>({ each: 3, across: 360, from: 0, width: 360 });
  const [ropes, setRopes] = useState(ROPES);
  const [ropeHeight, setRopeHeight] = useState(0);
  const { across, from, width } = place;
  const each = Math.min(place.each, Math.max(1, pets.length));

  const all = Math.min(most, Math.ceil(pets.length / each));
  const drawn = Math.min(ropes, all);

  useLayoutEffect(() => {
    const list = listRef.current!;
    const measure = () => {
      const box = list.getBoundingClientRect();
      if (box.width === 0) return;
      const next = {
        each: lanternsOnRope(box.width, large),
        across: document.documentElement.clientWidth,
        from: box.left,
        width: box.width,
      };
      setPlace((old) => (old.width === next.width && old.across === next.across && old.from === next.from ? old : next));
      setRopeHeight(Math.round(box.height / Math.max(1, drawn)));
    };
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(list);
    window.addEventListener('resize', measure);
    return () => {
      watch.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [drawn, large]);

  useEffect(() => {
    if (drawn === all) return;
    const watch = new IntersectionObserver(
      ([end]) => {
        if (!end!.isIntersecting) return;
        const missing = innerHeight + AHEAD - end!.boundingClientRect.top;
        const more = Math.max(1, Math.ceil(missing / Math.max(180, ropeHeight)));
        // One at a time while scrolling; all at once after a jump down the page.
        startTransition(() => setRopes(drawn + more));
      },
      { rootMargin: `${AHEAD}px` },
    );
    watch.observe(endRef.current!);
    return () => watch.disconnect();
  }, [drawn, all, ropeHeight]);

  const room = width / place.each;
  const edge = (width - room * each) / 2;
  const style = {
    '--each': each,
    '--room': `${room}px`,
    '--lantern': `${lanternWidth(room, large)}px`,
    '--sag': `${ropeSag(across)}px`,
    '--across': `${across}px`,
    '--from': `${-from}px`,
  } as CSSProperties;

  return (
    <>
      <LanternPaint />
      <ul className="lantern-ropes" ref={listRef} style={style}>
        {pets.slice(0, drawn * each).map((hung, i) => {
          const at = i % each;
          return (
            <li key={hung.key}>
              {at === 0 && <Rope />}
              <HungLantern hung={hung} down={ropeDip(from + edge + room * (at + 0.5), across)} start={(i * 2.7) % 11} />
            </li>
          );
        })}
      </ul>
      {/* Keeps the page as long as it will be once every rope is drawn. */}
      <div ref={endRef} style={{ height: (all - drawn) * ropeHeight }} />
    </>
  );
}
