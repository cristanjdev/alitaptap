import { useEffect, useId, useMemo, useRef, type MouseEvent } from 'react';
import type { Lantern } from '../../shared/types.ts';
import { useReducedMotion } from '../lib/hooks.ts';
import { headingToMapDegrees, type ParkController } from './controller.ts';
import type { ParkLayout, Vec2 } from './layout.ts';

/** The part of the drawing that shows: the island fills it, with a little room for the pier. */
const EDGE = 15;
const VIEW = 90;
/** How much closer the small map looks. */
export const NEAR = 2.4;
/** How much larger the drop is on the opened map. */
const OPEN_DROP = 1.35;
/** The heart beside its own drawing, which is five units wide. */
const HEART_SIZE = 0.72;
/** How long the opened map takes to grow and to shrink. */
const OPEN_MS = 360;
const OPEN_DELAY_MS = 70;
const CLOSE_MS = 280;

/**
 * What the map looks at, `near` going from 1 (close, the visitor in the middle) to 0 (the whole
 * island). `me` is where the visitor is on the whole map, from its middle. `small` is the small
 * map's size beside the opened one's, which shrinks to it: the zoom allows for that, so that on
 * the screen the island goes from one size to the other in one steady movement.
 */
export function mapView(near: number, me: number, small = 1): { zoom: number; land: number; mark: number } {
  const zoom = (1 - near + NEAR * small * near) / (1 - (1 - small) * near);
  return { zoom, land: -me * zoom * near, mark: me * zoom * (1 - near) };
}
/** Around its own middle, five units wide. */
export const HEART = 'M0,2.7 C-3.4,0.3 -3.1,-2.3 -1.5,-2.3 C-0.7,-2.3 -0.2,-1.8 0,-1.2 C0.2,-1.8 0.7,-2.3 1.5,-2.3 C3.1,-2.3 3.4,0.3 0,2.7 Z';

/**
 * The park from above: only the island, with nothing around it, so the park shows through.
 * Draws the park's real geometry (shoreline foam, beach and grass contours, stone paths, planked
 * boardwalk, central plaza lamp glow, tree canopies with shadows).
 * Three lanterns hang on a tree, too close together to tell apart from above, so each tree has one
 * small light. Only what the visitor may be looking for glows: pets remembered today, their own
 * pets and the lantern they opened.
 * The small map looks closely at where the visitor stands and slides along with them; opened, it
 * draws back to the whole island. The land and the drop sit on layers of their own that only
 * slide and turn, so the browser never repaints the map's hundreds of shapes while the visitor
 * walks, with no React re-renders.
 */
export function ParkMap({
  layout,
  lanterns,
  controller,
  selected,
  mine,
  today,
  size,
  interactive,
  closing = false,
  onWalk,
}: {
  layout: ParkLayout;
  lanterns: readonly Lantern[];
  controller: ParkController;
  selected: string | null;
  /** The signed-in visitor's own pets, marked with a heart. */
  mine: ReadonlySet<string>;
  /** Pets with a marked date today. */
  today: ReadonlySet<string>;
  size: number;
  /** The opened map: the whole island, to click on. */
  interactive: boolean;
  closing?: boolean;
  onWalk?: () => void;
}) {
  const uid = useId().replace(/:/g, '');
  const me = useRef<HTMLSpanElement>(null);
  const drop = useRef<SVGSVGElement>(null);
  const svg = useRef<SVGSVGElement>(null);
  const land = useRef<HTMLSpanElement>(null);
  const near = useRef(1);
  const frame = useRef<HTMLSpanElement>(null);
  const reducedMotion = useReducedMotion();

  const { bounds } = layout;
  const span = Math.max(bounds.maxX - bounds.minX, bounds.maxZ - bounds.minZ) * 1.18;
  const cx = (bounds.minX + bounds.maxX) / 2;
  const cz = (bounds.minZ + bounds.maxZ) / 2;

  const toMap = (p: Vec2) => ({
    x: 60 + ((p.x - cx) / span) * 96,
    y: 60 + ((p.z - cz) / span) * 96,
  });

  const outline = (points: readonly Vec2[]) =>
    points
      .map((p) => {
        const m = toMap(p);
        return `${m.x.toFixed(2)},${m.y.toFixed(2)}`;
      })
      .join(' ');

  const geometry = useMemo(() => {
    const beach = outline(layout.beach);
    const coast = outline(layout.coast);
    const plaza = toMap(layout.plaza);
    const plazaR = (layout.plaza.r / span) * 96;

    const walkStart = toMap(layout.boardwalk.from);
    const walkEnd = toMap(layout.boardwalk.to);
    const wdx = walkEnd.x - walkStart.x;
    const wdy = walkEnd.y - walkStart.y;
    const wLen = Math.hypot(wdx, wdy) || 1;
    const nx = -wdy / wLen;
    const ny = wdx / wLen;
    const plankCount = Math.max(4, Math.floor(wLen / 3.2));
    const planks: Array<{ x1: number; y1: number; x2: number; y2: number }> = [];
    for (let i = 1; i < plankCount; i++) {
      const f = i / plankCount;
      const px = walkStart.x + wdx * f;
      const py = walkStart.y + wdy * f;
      planks.push({
        x1: px - nx * 1.5,
        y1: py - ny * 1.5,
        x2: px + nx * 1.5,
        y2: py + ny * 1.5,
      });
    }

    const paths = layout.paths.map((seg) => ({
      from: toMap(seg.from),
      to: toMap(seg.to),
      width: Math.max(1.2, (seg.width / span) * 96),
    }));

    const trees = layout.trees.map((tree) => {
      const m = toMap(tree);
      return {
        x: m.x,
        y: m.y,
        r: Math.max(1.8, (tree.canopy / span) * 96 * 0.92),
        lit: tree.lanterns,
      };
    });

    const mangroves = layout.mangroves.map((pos) => toMap(pos));

    return { beach, coast, plaza, plazaR, walkStart, walkEnd, planks, paths, trees, mangroves };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layout, cx, cz, span]);

  const marks = useMemo(() => {
    const byTree = new Map<number, { tree: number; isSelected: boolean; isMine: boolean }>();
    for (const { slug, slot } of lanterns) {
      const tree = layout.spots[slot]?.tree;
      const isSelected = slug === selected;
      const isMine = mine.has(slug);
      if (tree === undefined || !(isSelected || isMine || today.has(slug))) continue;
      const mark = byTree.get(tree);
      byTree.set(tree, { tree, isSelected: isSelected || !!mark?.isSelected, isMine: isMine || !!mark?.isMine });
    }
    return [...byTree.values()].sort((a, b) => Number(a.isMine) - Number(b.isMine));
  }, [layout, lanterns, selected, mine, today]);

  useEffect(() => {
    let request = 0;
    let last = '';
    const from = near.current;
    const to = interactive && !closing ? 0 : 1;
    const start = performance.now() + (closing ? 0 : OPEN_DELAY_MS);
    const tick = (now: number) => {
      const done = reducedMotion ? 1 : Math.min(1, Math.max(0, (now - start) / (closing ? CLOSE_MS : OPEN_MS)));
      near.current = from + (to - from) * done * done * (3 - 2 * done);
      const p = controller.player;
      // Per cent of the map's width, from its middle.
      const mx = ((p.x - cx) / span) * (9600 / VIEW);
      const my = ((p.z - cz) / span) * (9600 / VIEW);
      const deg = headingToMapDegrees(p.facing);
      const small = interactive ? Number(frame.current?.style.getPropertyValue('--small')) || undefined : undefined;
      const x = mapView(near.current, mx, small);
      const y = mapView(near.current, my, small);
      const next = `translate(${x.mark.toFixed(2)}%, ${y.mark.toFixed(2)}%)`;
      // The opened map shrinks as it closes, but the drop on it only goes back to its small size.
      const size = interactive ? (OPEN_DROP + (1 - OPEN_DROP) * near.current) / (1 - (1 - (small ?? 1)) * near.current) : 1;
      const turn = `rotate(${deg.toFixed(1)}deg) scale(${size.toFixed(3)})`;
      // The small map's land is drawn large, so that it stays sharp: its per cents are of that size.
      const ground = interactive
        ? `translate(${x.land.toFixed(2)}%, ${y.land.toFixed(2)}%) scale(${x.zoom.toFixed(4)})`
        : `translate(${(-mx).toFixed(2)}%, ${(-my).toFixed(2)}%)`;
      if (next + turn + ground !== last && me.current && drop.current && land.current) {
        last = next + turn + ground;
        me.current.style.transform = next;
        drop.current.style.transform = turn;
        land.current.style.transform = ground;
        if (interactive) frame.current?.style.setProperty('--near', near.current.toFixed(4));
      }
      request = requestAnimationFrame(tick);
    };
    request = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(request);
  }, [controller, cx, cz, span, interactive, closing, reducedMotion]);

  const click = (event: MouseEvent<SVGSVGElement>) => {
    if (!interactive || !svg.current) return;
    const rect = svg.current.getBoundingClientRect();
    const mx = ((event.clientX - rect.left) / rect.width) * VIEW + EDGE;
    const my = ((event.clientY - rect.top) / rect.height) * VIEW + EDGE;
    const target = { x: cx + ((mx - 60) / 96) * span, z: cz + ((my - 60) / 96) * span };
    if (controller.walkTo(target)) onWalk?.();
  };

  const idSand = `map-sand-${uid}`;
  const idGrass = `map-grass-${uid}`;
  const idTree = `map-tree-${uid}`;
  const idGlow = `map-glow-${uid}`;
  const viewBox = `${EDGE} ${EDGE} ${VIEW} ${VIEW}`;

  return (
    <span ref={frame} className={interactive ? 'park-map interactive' : 'park-map near'} aria-hidden="true">
      <span ref={land} className="park-map-land" style={interactive ? undefined : { inset: `${(-(NEAR - 1) * 50).toFixed(1)}%` }}>
      <svg className="park-map-shadow" viewBox={viewBox}>
        <polygon points={geometry.beach} />
      </svg>
      {/* Gently pulsing shoreline foam, just past the sand: on its own, so only it is repainted. */}
      <svg className="park-map-shore" viewBox={viewBox}>
        <polygon points={geometry.beach} fill="none" stroke="#cdeff0" strokeLinejoin="round" className="park-map-foam" />
      </svg>
      <svg ref={svg} width={size} height={size} viewBox={viewBox} onClick={click} className="park-map-base">
        <defs>
          <radialGradient id={idSand} cx="44%" cy="42%" r="58%">
            <stop offset="0%" stopColor="#e4cfa5" />
            <stop offset="100%" stopColor="#b99c72" />
          </radialGradient>
          <radialGradient id={idGrass} cx="42%" cy="38%" r="64%">
            <stop offset="0%" stopColor="#5a8b60" />
            <stop offset="62%" stopColor="#3f6948" />
            <stop offset="100%" stopColor="#2a4a34" />
          </radialGradient>
          <radialGradient id={idTree} cx="35%" cy="35%" r="65%">
            <stop offset="0%" stopColor="#396643" />
            <stop offset="100%" stopColor="#1a3322" />
          </radialGradient>
          <radialGradient id={idGlow}>
            <stop offset="0%" stopColor="#fff6cf" />
            <stop offset="25%" stopColor="#ffd35e" stopOpacity="0.9" />
            <stop offset="100%" stopColor="#ffb93a" stopOpacity="0" />
          </radialGradient>
        </defs>

        {/* Textured sand beach + interior grass */}
        <polygon points={geometry.beach} fill={`url(#${idSand})`} stroke="#9e855c" strokeWidth="0.4" strokeLinejoin="round" />
        <polygon points={geometry.coast} fill={`url(#${idGrass})`} stroke="rgba(24, 48, 32, 0.35)" strokeWidth="0.4" strokeLinejoin="round" />

        {/* Subtle inner elevation tint */}
        <circle cx={geometry.plaza.x} cy={geometry.plaza.y} r={Math.max(12, geometry.plazaR * 2.5)} fill="rgba(116, 162, 112, 0.16)" />

        {/* Bamboo boardwalk pier with plank crossbars */}
        <line
          x1={geometry.walkStart.x}
          y1={geometry.walkStart.y}
          x2={geometry.walkEnd.x}
          y2={geometry.walkEnd.y}
          stroke="#4d3622"
          strokeWidth="3.8"
          strokeLinecap="round"
        />
        <line
          x1={geometry.walkStart.x}
          y1={geometry.walkStart.y}
          x2={geometry.walkEnd.x}
          y2={geometry.walkEnd.y}
          stroke="#c8a877"
          strokeWidth="2.8"
          strokeLinecap="round"
        />
        <g stroke="#7a5938" strokeWidth="0.55">
          {geometry.planks.map((p, i) => (
            <line key={i} x1={p.x1} y1={p.y1} x2={p.x2} y2={p.y2} />
          ))}
        </g>

        {/* Radial cobblestone walking paths */}
        <g stroke="#b9a47e" strokeLinecap="round" opacity="0.72">
          {geometry.paths.map((p, i) => (
            <line key={i} x1={p.from.x} y1={p.from.y} x2={p.to.x} y2={p.to.y} strokeWidth={p.width} />
          ))}
        </g>

        {/* Coastal mangroves */}
        <g>
          {geometry.mangroves.map((m, i) => (
            <circle key={i} cx={m.x} cy={m.y} r="1.4" fill="rgba(42, 78, 56, 0.72)" />
          ))}
        </g>

        {/* Real park tree canopies with offset shadows */}
        <g>
          {geometry.trees.map((tr, i) => (
            <g key={i}>
              <circle cx={tr.x + 0.55} cy={tr.y + 0.75} r={tr.r} fill="rgba(7, 22, 16, 0.36)" />
              <circle cx={tr.x} cy={tr.y} r={tr.r} fill={`url(#${idTree})`} />
            </g>
          ))}
        </g>

        {/* Central plaza with concentric stone ring & warm lamp post glow */}
        <circle cx={geometry.plaza.x} cy={geometry.plaza.y} r={geometry.plazaR} fill="#d5be93" stroke="#9d855d" strokeWidth="0.7" />
        <circle
          cx={geometry.plaza.x}
          cy={geometry.plaza.y}
          r={geometry.plazaR * 0.58}
          fill="none"
          stroke="rgba(122, 95, 58, 0.42)"
          strokeWidth="0.5"
        />
        <circle cx={geometry.plaza.x} cy={geometry.plaza.y} r={geometry.plazaR * 0.65} fill="rgba(244, 201, 93, 0.34)" />
        <circle cx={geometry.plaza.x} cy={geometry.plaza.y} r="1.1" fill="#fff4c4" />

        {/* A small light on every tree with lanterns */}
        <g fill="#f3cf7a">
          {geometry.trees.map((tr, i) => tr.lit && <circle key={i} cx={tr.x} cy={tr.y} r="0.85" />)}
        </g>

        {/* The trees of the pets that matter now, the visitor's own on top */}
        {marks.map(({ tree, isSelected, isMine }) => {
          const { x, y } = geometry.trees[tree]!;
          return (
            <g key={tree}>
              {isSelected && <circle cx={x} cy={y} r="3.2" fill="rgba(255, 243, 196, 0.28)" className="park-map-pulse" />}
              <circle cx={x} cy={y} r={isSelected ? 5 : 3.9} fill={`url(#${idGlow})`} />
              {isMine ? (
                <path d={HEART} transform={`translate(${x.toFixed(2)} ${y.toFixed(2)}) scale(${HEART_SIZE})`} fill="#ffd45e" stroke="#3a2008" strokeWidth="0.6" />
              ) : (
                <circle cx={x} cy={y} r={isSelected ? 1.6 : 1.2} fill="#fff3c0" />
              )}
            </g>
          );
        })}
      </svg>
      </span>

      {/* The visitor: a soft drop, its tip where they look. */}
      <span ref={me} className="park-map-me">
        <svg ref={drop} viewBox="-14 -14 28 28">
          <path
            d="M0,-11 C2.6,-6.2 7,-3.2 7,1.8 A7,7 0 0 1 -7,1.8 C-7,-3.2 -2.6,-6.2 0,-11 Z"
            fill="#fffaf0"
            stroke="#123647"
            strokeWidth="1.6"
            strokeLinejoin="round"
          />
          <circle cy="1.8" r="2.5" fill="#d4951a" />
        </svg>
      </span>
    </span>
  );
}
