import { useEffect, useId, useMemo, useRef, type MouseEvent } from 'react';
import type { Lantern } from '../../shared/types.ts';
import { headingToMapDegrees, type ParkController } from './controller.ts';
import type { ParkLayout, Vec2 } from './layout.ts';

/**
 * Realistic Dusk Island Radar minimap with a brass N/S/E/W compass bezel.
 * Draws the park's real geometry (shallow sea shelf, pulsing shoreline foam,
 * textured beach & grass contours, radial stone paths, planked boardwalk,
 * central plaza lamp glow, real tree canopies with shadows, benches, and
 * glowing lanterns). The small map is a still picture: the arrow and its FOV cone sit on a
 * layer of their own that only slides and turns, so the browser never repaints the map's
 * hundreds of shapes while the visitor walks. They follow the avatar with no React re-renders.
 */
export function ParkMap({
  layout,
  lanterns,
  controller,
  selected,
  size,
  interactive,
  onWalk,
}: {
  layout: ParkLayout;
  lanterns: readonly Lantern[];
  controller: ParkController;
  selected: string | null;
  size: number;
  interactive: boolean;
  onWalk?: () => void;
}) {
  const uid = useId().replace(/:/g, '');
  const arrow = useRef<SVGSVGElement>(null);
  const svg = useRef<SVGSVGElement>(null);

  const { bounds } = layout;
  // Slightly wider padding so the full island + boardwalk fit comfortably inside the compass bezel.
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
      };
    });

    const mangroves = layout.mangroves.map((pos) => toMap(pos));

    const benches = layout.benches.map((b) => ({
      ...toMap(b),
      deg: (b.angle * 180) / Math.PI - 90,
    }));

    return { beach, coast, plaza, plazaR, walkStart, walkEnd, planks, paths, trees, mangroves, benches };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layout, cx, cz, span]);

  useEffect(() => {
    let frame = 0;
    let last = '';
    const tick = () => {
      const p = controller.player;
      // Per cent of the map's width, from its middle.
      const mx = ((p.x - cx) / span) * 80;
      const my = ((p.z - cz) / span) * 80;
      const deg = headingToMapDegrees(p.facing);
      const next = `translate(${mx.toFixed(2)}%, ${my.toFixed(2)}%) rotate(${deg.toFixed(1)}deg)`;
      if (next !== last && arrow.current) {
        last = next;
        arrow.current.style.transform = next;
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [controller, cx, cz, span]);

  const click = (event: MouseEvent<SVGSVGElement>) => {
    if (!interactive || !svg.current) return;
    const rect = svg.current.getBoundingClientRect();
    const mx = ((event.clientX - rect.left) / rect.width) * 120;
    const my = ((event.clientY - rect.top) / rect.height) * 120;
    const target = { x: cx + ((mx - 60) / 96) * span, z: cz + ((my - 60) / 96) * span };
    if (controller.walkTo(target)) onWalk?.();
  };

  const idClip = `map-clip-${uid}`;
  const idSea = `map-sea-${uid}`;
  const idShallow = `map-shallow-${uid}`;
  const idSand = `map-sand-${uid}`;
  const idGrass = `map-grass-${uid}`;
  const idTree = `map-tree-${uid}`;
  const idFov = `map-fov-${uid}`;

  return (
    <span className={interactive ? 'park-map interactive' : 'park-map'} aria-hidden="true">
      <svg ref={svg} width={size} height={size} viewBox="0 0 120 120" onClick={click} className="park-map-base">
        <defs>
          <clipPath id={idClip}>
            <circle cx="60" cy="60" r="49.5" />
          </clipPath>
          <radialGradient id={idSea} cx="50%" cy="46%" r="60%">
            <stop offset="0%" stopColor="#1d5f70" />
            <stop offset="58%" stopColor="#113c4d" />
            <stop offset="100%" stopColor="#07212d" />
          </radialGradient>
          <radialGradient id={idShallow} cx="50%" cy="50%" r="48%">
            <stop offset="0%" stopColor="#3e8f94" stopOpacity="0.68" />
            <stop offset="68%" stopColor="#1e6673" stopOpacity="0.42" />
            <stop offset="100%" stopColor="#113c4d" stopOpacity="0" />
          </radialGradient>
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
        </defs>

        {/* Outer antique brass compass bezel */}
        <circle cx="60" cy="60" r="57.5" fill="#091f2a" stroke="#d8ae58" strokeWidth="1.6" />
        <circle cx="60" cy="60" r="54.2" fill="none" stroke="rgba(216, 174, 88, 0.36)" strokeWidth="0.6" />
        <circle cx="60" cy="60" r="49.7" fill="none" stroke="rgba(255, 253, 249, 0.16)" strokeWidth="0.6" />

        <g clipPath={`url(#${idClip})`}>
          {/* Deep dusk sea + shallow coastal shelf */}
          <rect width="120" height="120" fill={`url(#${idSea})`} />
          <circle cx={geometry.plaza.x} cy={geometry.plaza.y} r="44" fill={`url(#${idShallow})`} />

          {/* Gently pulsing shoreline foam halo */}
          <polygon
            points={geometry.beach}
            fill="none"
            stroke="#b9ecee"
            strokeLinejoin="round"
            className="park-map-foam"
          />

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

          {/* Real bench markers */}
          <g fill="#7d5634" stroke="#422a15" strokeWidth="0.3">
            {geometry.benches.map((b, i) => (
              <rect
                key={i}
                x={b.x - 1.9}
                y={b.y - 0.7}
                width="3.8"
                height="1.4"
                rx="0.5"
                transform={`rotate(${b.deg.toFixed(1)} ${b.x.toFixed(2)} ${b.y.toFixed(2)})`}
              />
            ))}
          </g>

          {/* Glowing lanterns */}
          {lanterns.map((lantern) => {
            const spot = layout.spots[lantern.slot];
            if (!spot) return null;
            const m = toMap(spot);
            const isSelected = lantern.slug === selected;
            return (
              <g key={lantern.slug}>
                {isSelected && (
                  <circle cx={m.x} cy={m.y} r="4.2" fill="rgba(255, 243, 196, 0.28)" className="park-map-pulse" />
                )}
                <circle
                  cx={m.x}
                  cy={m.y}
                  r={isSelected ? 2.2 : 1.35}
                  fill={isSelected ? '#fff6cf' : '#f4c95d'}
                />
              </g>
            );
          })}

          {/* Soft glass top sheen */}
          <path d="M12,50 A49.5,49.5 0 0,1 108,50 Q60,36 12,50 Z" fill="rgba(255, 255, 255, 0.05)" />
        </g>

        {/* N / S / E / W brass compass coordinates around the outer ring */}
        <text x="60" y="8.2" textAnchor="middle" fontSize="6.4" fontWeight="800" fill="#f4c95d" fontFamily="Plus Jakarta Sans, system-ui, sans-serif">N</text>
        <text x="60" y="115.6" textAnchor="middle" fontSize="5.4" fontWeight="700" fill="rgba(244, 201, 93, 0.72)" fontFamily="Plus Jakarta Sans, system-ui, sans-serif">S</text>
        <text x="114.2" y="61.9" textAnchor="middle" fontSize="5.4" fontWeight="700" fill="rgba(244, 201, 93, 0.72)" fontFamily="Plus Jakarta Sans, system-ui, sans-serif">E</text>
        <text x="5.8" y="61.9" textAnchor="middle" fontSize="5.4" fontWeight="700" fill="rgba(244, 201, 93, 0.72)" fontFamily="Plus Jakarta Sans, system-ui, sans-serif">W</text>
      </svg>

      {/* Player FOV view cone + crisp directional arrow */}
      <span className="park-map-me">
        <svg ref={arrow} viewBox="-60 -60 120 120">
          <defs>
            <radialGradient id={idFov} cx="50%" cy="100%" r="100%">
              <stop offset="0%" stopColor="#f4c95d" stopOpacity="0.44" />
              <stop offset="100%" stopColor="#f4c95d" stopOpacity="0" />
            </radialGradient>
          </defs>
          <path d="M0,0 L-8.5,-17 A19,19 0 0,1 8.5,-17 Z" fill={`url(#${idFov})`} />
          <polygon points="0,-5 -3.5,3.4 0,1.6 3.5,3.4" fill="#fffdf9" stroke="#071b25" strokeWidth="0.85" />
        </svg>
      </span>
    </span>
  );
}
