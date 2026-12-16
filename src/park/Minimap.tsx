import { useEffect, useMemo, useRef, type MouseEvent } from 'react';
import type { Lantern } from '../../shared/types.ts';
import { headingToMapDegrees, type ParkController } from './controller.ts';
import type { ParkLayout, Vec2 } from './layout.ts';

/**
 * The small round map (plan: "A small round map shows where you are"). The arrow follows the
 * visitor without re-rendering React: it is moved directly on each animation frame.
 * Expanded, clicking the map walks there.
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
  const arrow = useRef<SVGGElement>(null);
  const svg = useRef<SVGSVGElement>(null);
  const { bounds } = layout;
  const span = Math.max(bounds.maxX - bounds.minX, bounds.maxZ - bounds.minZ) * 1.04;
  const cx = (bounds.minX + bounds.maxX) / 2;
  const cz = (bounds.minZ + bounds.maxZ) / 2;
  const toMap = (p: Vec2) => ({ x: 50 + ((p.x - cx) / span) * 100, y: 50 + ((p.z - cz) / span) * 100 });
  const outline = (points: readonly Vec2[]) => points.map((p) => { const m = toMap(p); return `${m.x.toFixed(2)},${m.y.toFixed(2)}`; }).join(' ');

  const shapes = useMemo(() => ({ beach: outline(layout.beach), coast: outline(layout.coast) }), [layout]);

  useEffect(() => {
    let frame = 0;
    let last = '';
    const tick = () => {
      const p = controller.player;
      const mx = 50 + ((p.x - cx) / span) * 100;
      const my = 50 + ((p.z - cz) / span) * 100;
      const deg = headingToMapDegrees(p.facing);
      // Follow the avatar's facing direction (0 = north / up on the map), independent of camera orbit.
      const next = `translate(${mx.toFixed(2)} ${my.toFixed(2)}) rotate(${deg.toFixed(1)})`;
      if (next !== last) {
        last = next;
        arrow.current?.setAttribute('transform', next);
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [controller, cx, cz, span]);

  const click = (event: MouseEvent<SVGSVGElement>) => {
    if (!interactive || !svg.current) return;
    const rect = svg.current.getBoundingClientRect();
    const mx = ((event.clientX - rect.left) / rect.width) * 100;
    const my = ((event.clientY - rect.top) / rect.height) * 100;
    const target = { x: cx + ((mx - 50) / 100) * span, z: cz + ((my - 50) / 100) * span };
    if (controller.walkTo(target)) onWalk?.();
  };

  const plaza = toMap(layout.plaza);
  const walkStart = toMap(layout.boardwalk.from);
  const walkEnd = toMap(layout.boardwalk.to);

  return (
    <svg
      ref={svg}
      width={size}
      height={size}
      viewBox="0 0 100 100"
      aria-hidden="true"
      onClick={click}
      className={interactive ? 'park-map interactive' : 'park-map'}
    >
      <circle cx="50" cy="50" r="49" fill="#0F3345" stroke="#F3EDE2" strokeWidth="1.2" opacity="0.95" />
      <polygon points={shapes.beach} fill="#CDB38A" />
      <polygon points={shapes.coast} fill="#4F7A5A" />
      <line x1={walkStart.x} y1={walkStart.y} x2={walkEnd.x} y2={walkEnd.y} stroke="#BFA57C" strokeWidth="2" strokeLinecap="round" />
      <circle cx={plaza.x} cy={plaza.y} r={(layout.plaza.r / span) * 100} fill="#CDB894" />
      {lanterns.map((lantern) => {
        const spot = layout.spots[lantern.slot];
        if (!spot) return null;
        const m = toMap(spot);
        const isSelected = lantern.slug === selected;
        return <circle key={lantern.slug} cx={m.x} cy={m.y} r={isSelected ? 2.6 : 1.4} fill={isSelected ? '#FFF3C4' : '#F4C95D'} />;
      })}
      <g ref={arrow}>
        <polygon points="0,-5 -3.6,4 0,2.2 3.6,4" fill="#FFFFFF" stroke="#0F3345" strokeWidth="0.8" />
      </g>
    </svg>
  );
}
