import { useEffect, useRef } from 'react';
import type { Species } from '../../shared/types.ts';
import { whileInSight } from '../lib/animate.ts';
import {
  BranchMotion,
  branchPath,
  branchY,
  HEIGHT,
  LANTERNS,
  lanternAt,
  LEAVES,
  sag,
  WIDTH,
  type Hanging,
} from '../lib/branch-motion.ts';
import { useReducedMotion } from '../lib/hooks.ts';
import { portraitUrl } from '../lib/portrait.ts';

/**
 * Three capiz lanterns under a mango branch, beside the map on the home page. They have the
 * shape of the lanterns in the parks, with drawn pets in them. The leaves and lanterns move in
 * the wind and when the pointer brushes them, and the lantern under the pointer glows brighter.
 * Only a picture: it never takes the pointer from the map, and there is nothing to press.
 * Further down the page the branch is `bare`, for the big lanterns there, and `mirrored` when it
 * comes in from the right.
 */
const GREENS = ['#16322c', '#1f4437', '#2b5641'];
const PETS: readonly { species: Species; seed: string }[] = [
  { species: 'puspin', seed: 'pet-c3' },
  { species: 'aspin', seed: 'pet-a1' },
  { species: 'rabbit', seed: 'pet-a1' },
];
/** Fireflies that come out around the lantern under the pointer: x, y, size, seconds, start. */
const FIREFLIES = [
  [-14, 40, 2.6, 3.4, 0.4],
  [2, 118, 2, 4.1, 2.2],
  [132, 60, 2.4, 3.7, 1.3],
  [118, 126, 2.8, 4.6, 3.1],
  [100, -4, 1.9, 3.9, 0.9],
] as const;

/** A lantern is drawn 120 wide and 132 high, below its cord. */
const LANTERN_WIDTH = 120;
const LANTERN_HEIGHT = 132;

const percent = (part: number, whole: number): string => `${((part / whole) * 100).toFixed(3)}%`;

/** A pointed oval growing to the right from its stem. */
const leafPath = (length: number): string => {
  const [middle, side] = [(length * 0.45).toFixed(1), (length * 0.27).toFixed(1)];
  return `M0 0Q${middle} -${side} ${length} 0Q${middle} ${side} 0 0Z`;
};
const leafTurn = (i: number, more = 0, down = 0): string => {
  const [x, y, , angle] = LEAVES[i]!;
  return `translate(${x} ${(y + down).toFixed(2)}) rotate(${(angle + more).toFixed(2)})`;
};

function Leaves({ green }: { green: number }) {
  return (
    <g fill={GREENS[green]}>
      {LEAVES.map((leaf, i) => leaf[4] === green && <path key={i} data-leaf={i} d={leafPath(leaf[2])} transform={leafTurn(i)} />)}
    </g>
  );
}

function Lantern({ left, cord, width, species, seed }: Hanging & { species: Species; seed: string }) {
  const line = (cord * LANTERN_WIDTH) / width;
  const viewBox = `0 0 ${LANTERN_WIDTH} ${(line + LANTERN_HEIGHT).toFixed(1)}`;
  const down = `translate(0 ${line.toFixed(1)})`;
  return (
    <div
      className="lantern-branch-lantern"
      style={{ left: percent(left, WIDTH), top: percent(branchY(left + width / 2), HEIGHT), width: percent(width, WIDTH) }}
    >
      <svg className="lantern-branch-swing" viewBox={viewBox}>
        <g transform={down}>
          <circle cx="60" cy="69" r="144" fill="url(#lantern-glow)" />
          <circle className="lantern-branch-lit" cx="60" cy="69" r="168" fill="url(#lantern-glow)" />
          <path d={`M60 2V${(-line).toFixed(1)}`} stroke="#b59a5e" strokeWidth="2" />
          <circle cx="60" cy="6" r="4.5" fill="none" stroke="#d9a441" strokeWidth="2.5" />
          <path d="M32 25Q37 11 60 11T88 25Q60 31 32 25Z" fill="#d9a441" />
          <path d="M9 25Q60 33 111 25V105Q60 115 9 105Z" fill="url(#lantern-shade)" />
          <path className="lantern-branch-lit" d="M9 25Q60 33 111 25V105Q60 115 9 105Z" fill="#fff6dc" />
          <path
            d="M20 27V108M33 27V108M50 27V108M70 27V108M87 27V108M100 27V108M9 46Q60 54 111 46M9 66Q60 74 111 66M9 86Q60 94 111 86"
            fill="none"
            stroke="#c9a868"
            strokeWidth="1.2"
            opacity="0.65"
          />
          <path d="M6 21Q60 29 114 21V28Q60 36 6 28Z" fill="#d9a441" />
          <path d="M4 103Q60 113 116 103V110Q60 121 4 110Z" fill="#6b452b" />
          <path d="M4 103Q60 113 116 103V106Q60 116 4 106Z" fill="#d9a441" />
          <circle cx="60" cy="69" r="36" fill="#d9a441" />
          <image href={portraitUrl(species, seed)} x="28" y="37" width="64" height="64" clipPath="url(#lantern-window)" />
        </g>
      </svg>
      <svg className="lantern-branch-flies" viewBox={viewBox}>
        <g transform={down}>
          {FIREFLIES.map(([x, y, size, seconds, start]) => (
            <g key={x} style={{ animationDuration: `${seconds}s`, animationDelay: `-${start}s` }}>
              <circle cx={x} cy={y} r={size * 6} fill="url(#lantern-glow)" />
              <circle cx={x} cy={y} r={size} fill="#fff3c4" />
            </g>
          ))}
        </g>
      </svg>
    </div>
  );
}

export function LanternBranch({ bare = false, mirrored = false }: { bare?: boolean; mirrored?: boolean }) {
  const scene = useRef<HTMLDivElement>(null);
  const reducedMotion = useReducedMotion();

  useEffect(() => {
    const box = scene.current!;
    const lanterns = [...box.querySelectorAll<HTMLElement>('.lantern-branch-lantern')];
    const swings = lanterns.map((lantern) => lantern.querySelector<SVGElement>('.lantern-branch-swing')!);
    const leaves: SVGPathElement[] = [];
    for (const leaf of box.querySelectorAll<SVGPathElement>('[data-leaf]')) leaves[Number(leaf.dataset.leaf)] = leaf;
    const branch = box.querySelector('.lantern-branch-wood')!;
    const motion = new BranchMotion();
    let lit = -1;
    let last: { x: number; y: number } | null = null;

    const light = (next: number) => {
      if (next === lit) return;
      lanterns[lit]?.removeAttribute('data-lit');
      lanterns[next]?.setAttribute('data-lit', '');
      lit = next;
    };

    // The picture lets the pointer through to the map, so it follows the pointer from the window.
    const onMove = (event: PointerEvent) => {
      const rect = box.getBoundingClientRect();
      if (rect.width === 0) return;
      const x = ((mirrored ? rect.right - event.clientX : event.clientX - rect.left) * WIDTH) / rect.width;
      const y = ((event.clientY - rect.top) * WIDTH) / rect.width;
      const covered = event.target instanceof Element && event.target.closest('.site-header, dialog, [role="dialog"]') !== null;
      light(covered || bare ? -1 : lanternAt(x, y, lit));
      if (last && !covered) motion.brush(x, y, x - last.x, y - last.y);
      last = covered ? null : { x, y };
    };
    const onAway = () => {
      light(-1);
      last = null;
    };
    const onUp = (event: PointerEvent) => {
      if (event.pointerType !== 'mouse') onAway();
    };
    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('pointerup', onUp, { passive: true });
    window.addEventListener('pointercancel', onAway, { passive: true });
    document.documentElement.addEventListener('pointerleave', onAway);

    const draw = (seconds: number) => {
      motion.step(seconds);
      const bend = motion.bend.at;
      branch.setAttribute('d', branchPath(bend));
      motion.leaves.forEach((leaf, i) => leaves[i]!.setAttribute('transform', leafTurn(i, leaf.at, sag(LEAVES[i]![0], bend))));
      motion.lanterns.forEach((lantern, i) => {
        const swing = swings[i];
        if (!swing) return;
        const { left, cord, width } = LANTERNS[i]!;
        const height = cord + (width * LANTERN_HEIGHT) / LANTERN_WIDTH;
        const down = (sag(left + width / 2, bend) / height) * 100;
        swing.style.transform = `translateY(${down.toFixed(3)}%) rotate(${lantern.at.toFixed(3)}deg)`;
      });
    };
    // It rests while it is scrolled out of sight, and always for visitors who prefer less motion.
    const stop = reducedMotion ? null : whileInSight(box, draw);

    return () => {
      stop?.();
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onAway);
      document.documentElement.removeEventListener('pointerleave', onAway);
      light(-1);
    };
  }, [reducedMotion, bare, mirrored]);

  return (
    <div className={mirrored ? 'lantern-branch is-mirrored' : 'lantern-branch'} aria-hidden="true">
      <div className="lantern-branch-scene" ref={scene}>
        {!bare && LANTERNS.map((lantern, i) => <Lantern key={lantern.left} {...lantern} {...PETS[i]!} />)}
        <svg className="lantern-branch-tree" viewBox={`0 0 ${WIDTH} ${HEIGHT}`}>
          {!bare && <defs>
            <radialGradient id="lantern-glow">
              <stop offset="0" stopColor="#ffd27a" stopOpacity="0.42" />
              <stop offset="0.58" stopColor="#ffd27a" stopOpacity="0.1" />
              <stop offset="1" stopColor="#ffd27a" stopOpacity="0" />
            </radialGradient>
            <linearGradient id="lantern-shade">
              <stop offset="0" stopColor="#d8b06a" />
              <stop offset="0.3" stopColor="#fbeecb" />
              <stop offset="0.7" stopColor="#fbeecb" />
              <stop offset="1" stopColor="#d8b06a" />
            </linearGradient>
            <clipPath id="lantern-window">
              <circle cx="60" cy="69" r="32" />
            </clipPath>
          </defs>}
          <Leaves green={0} />
          <path className="lantern-branch-wood" d={branchPath(0)} fill="#46342a" />
          <Leaves green={1} />
          <Leaves green={2} />
        </svg>
      </div>
    </div>
  );
}
