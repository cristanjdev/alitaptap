import { useLayoutEffect, useRef, useState, type MouseEvent, type PointerEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { parkPath } from '../../shared/paths.ts';
import { parkIn, parkName, type ParkLayout } from '../../shared/places.ts';
import { Icon } from '../components/Icon.tsx';
import { useT } from '../i18n.ts';
import { useCoarsePointer } from '../lib/hooks.ts';
import { ISLAND_SHAPES, MAP_FIREFLIES, MOUNTAIN_RIDGES } from './ph-map-data.ts';

/**
 * The home page's Philippine archipelago map at takipsilim (dusk). Uses simplified
 * public-domain Natural Earth 50 m coastlines across all 48 archipelago polygons, grouped
 * into clickable islands. Hovering or focusing an island moves the golden callout pill;
 * clicking opens its park. Zoom buttons enable panning across the map.
 */

const STARS: readonly [x: number, y: number, r: number, opacity: number][] = [
  [-220, 26, 1.1, 0.5], [-130, 62, 0.9, 0.4], [-40, 34, 1.3, 0.65],
  [55, 28, 1.1, 0.6], [132, 68, 0.9, 0.45], [208, 22, 1.3, 0.72],
  [276, 54, 1.0, 0.5], [348, 30, 1.2, 0.68], [416, 62, 0.85, 0.4],
  [488, 20, 1.35, 0.75], [562, 48, 1.0, 0.55], [634, 24, 1.25, 0.7],
  [708, 60, 0.9, 0.48], [776, 28, 1.2, 0.65], [848, 52, 1.0, 0.5],
  [924, 26, 1.3, 0.7], [1012, 64, 0.95, 0.45], [1110, 32, 1.15, 0.55],
  [1215, 58, 1.0, 0.42], [170, 92, 0.75, 0.28], [608, 86, 0.8, 0.3],
  [812, 88, 0.75, 0.28], [312, 84, 0.75, 0.26],
];

const HORIZON_SHIMMER: readonly [x: number, y: number, w: number, opacity: number][] = [
  [372, 139, 136, 0.42],
  [390, 146, 102, 0.32],
  [404, 154, 76, 0.25],
  [386, 163, 44, 0.16],
  [448, 165, 52, 0.16],
  [414, 174, 58, 0.17],
  [424, 186, 40, 0.12],
  [432, 200, 26, 0.08],
];

const LAT_LINES = [220, 328, 436, 544, 652, 760];
const LON_LINES = [-220, -100, 20, 140, 260, 380, 500, 620, 740, 860, 980];

/** Where the callout points for each island-layout park: a central island of the group. */
const PARK_LEAD: Record<string, string> = { luzon: 'luzon', visayas: 'cebu', mindanao: 'mindanao' };

const ZOOMS = [1, 1.6, 2.5];
/** Bounding region of the full archipelago (Batanes to Tawi-Tawi, Palawan to Davao) with margin. */
const FIT = { minX: 220, maxX: 780, minY: 66, maxY: 754 };
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

export function IslandsMap({ layout, highlight }: { layout: ParkLayout; highlight?: string | null }) {
  const { t, lang } = useT();
  const navigate = useNavigate();
  const coarse = useCoarsePointer();
  const box = useRef<HTMLDivElement>(null);
  const pill = useRef<HTMLAnchorElement>(null);
  const drag = useRef<{ id: number; x: number; y: number; moved: boolean } | null>(null);
  const dragged = useRef(false);
  const [size, setSize] = useState({ w: 1000, h: 768 });
  const [zoom, setZoom] = useState(0);
  const [panning, setPanning] = useState(false);
  const [center, setCenter] = useState<{ x: number; y: number } | null>(null);
  const [selected, setSelected] = useState('cebu');
  const [pillWidth, setPillWidth] = useState(215);

  useLayoutEffect(() => {
    const element = box.current!;
    const update = () => setSize({ w: element.clientWidth || 1, h: element.clientHeight || 1 });
    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  /**
   * The island that stands for a park: in the island layout, one central island per park, so
   * moving between islands of one park keeps the callout still instead of jumping to each; in
   * the province layout, the island itself.
   */
  const leadOf = (id: string): string => {
    const item = ISLAND_SHAPES.find((shape) => shape.id === id);
    if (!item) return id;
    const code = parkIn(layout, item.park);
    const group = ISLAND_SHAPES.filter((shape) => parkIn(layout, shape.park) === code);
    if (group.length < 2) return id;
    const named = PARK_LEAD[code];
    return named && group.some((shape) => shape.id === named) ? named : group.reduce((big, shape) => (shape.r > big.r ? shape : big)).id;
  };
  const choose = (id: string) => setSelected(leadOf(id));

  const activeId = highlight ?? selected;
  const island = ISLAND_SHAPES.find((item) => item.id === leadOf(activeId)) ?? ISLAND_SHAPES[0]!;
  // Each island opens its province's park, or its island group's park in the island layout.
  const parkCode = parkIn(layout, island.park);
  const park = parkName(parkCode)!;
  const path = parkPath(parkCode, lang);
  // Every island whose lantern park is the selected one: in the island layout, all of Luzon,
  // the Visayas or Mindanao light up together; in the province layout, just the one island.
  const lit = new Set(ISLAND_SHAPES.filter((item) => parkIn(layout, item.park) === parkCode).map((item) => item.id));
  lit.add(island.id);

  useLayoutEffect(() => {
    if (pill.current) setPillWidth(pill.current.offsetWidth);
  }, [park, lang, size.w]);

  const base = Math.min(size.w / (FIT.maxX - FIT.minX), size.h / (FIT.maxY - FIT.minY), 1.14);
  const scale = base * ZOOMS[zoom]!;
  const halfW = size.w / (2 * scale);
  const halfH = size.h / (2 * scale);
  // On desktop full-bleed hero, frame the archipelago between center and right (~64% across)
  // to balance the floating intro column on the left.
  const desktopShift = size.w >= 900 && zoom === 0 ? Math.min(halfW * 0.28, 250) : 0;
  const home = { x: 498 - desktopShift, y: 414 };
  const minCx = Math.min(FIT.minX + 60, home.x);
  const cx = clamp(center?.x ?? home.x, minCx, FIT.maxX - 60);
  const cy = clamp(center?.y ?? home.y, FIT.minY + 80, FIT.maxY - 50);
  const left = cx - halfW;
  const top = cy - halfH;

  // Position the callout pill in open water beside the selected island, flipping to the
  // opposite side when the preferred side would crowd the map edge or controls, and only
  // drawing the leader line when the pill sits clearly beside the island ring.
  const islandScreenX = (island.cx - left) * scale;
  const anchorScreenX = (island.anchorX - left) * scale;
  const anchorScreenY = (island.anchorY - top) * scale;
  const bottomReserve = size.h < 420 ? 52 : 64;
  const topReserve = size.w >= 900 ? 84 : 12;
  const pillTop = clamp(anchorScreenY - 22, topReserve, Math.max(topReserve, size.h - 44 - bottomReserve));
  const rightReserve = pillTop < 256 ? 76 : 12;
  const maxPillLeft = Math.max(12, size.w - pillWidth - rightReserve);
  const ringGap = island.r * scale + 14;
  const preferRight = island.align === 'right';
  const rightStart = Math.max(anchorScreenX + 8, islandScreenX + ringGap);
  const leftStart = Math.min(anchorScreenX - pillWidth - 8, islandScreenX - ringGap - pillWidth);
  const fitsRight = rightStart <= maxPillLeft;
  const fitsLeft = leftStart >= 12;
  let pillLeft: number;
  if (preferRight) {
    pillLeft = fitsRight ? rightStart : fitsLeft ? leftStart : clamp(anchorScreenX + 8, 12, maxPillLeft);
  } else {
    pillLeft = fitsLeft ? leftStart : fitsRight ? rightStart : clamp(anchorScreenX - pillWidth - 8, 12, maxPillLeft);
  }
  const clearRight = pillLeft >= islandScreenX + island.r * scale + 10;
  const clearLeft = pillLeft + pillWidth <= islandScreenX - island.r * scale - 10;
  const showLeader = clearRight || clearLeft;
  const tipX = left + (clearRight ? pillLeft - 6 : pillLeft + pillWidth + 6) / scale;
  const tipY = top + (pillTop + 22) / scale;
  const dx = tipX - island.cx;
  const dy = tipY - island.cy;
  const dist = Math.hypot(dx, dy) || 1;
  const lineStartX = island.cx + (dx / dist) * island.r;
  const lineStartY = island.cy + (dy / dist) * island.r;
  const elbowX = tipX + (clearRight ? -12 : 12);
  const elbowY = tipY;

  const zoomTo = (next: number) => {
    setZoom(next);
    if (next === 0) {
      setCenter(null);
    } else {
      setCenter({ x: island.cx, y: island.cy });
    }
  };

  const onPointerDown = (event: PointerEvent<SVGSVGElement>) => {
    dragged.current = false;
    if (zoom === 0 || event.button > 0) return;
    drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY, moved: false };
  };
  const onPointerMove = (event: PointerEvent<SVGSVGElement>) => {
    const state = drag.current;
    if (!state || state.id !== event.pointerId) return;
    const moveX = event.clientX - state.x;
    const moveY = event.clientY - state.y;
    if (!state.moved) {
      if (Math.hypot(moveX, moveY) < 6) return;
      state.moved = true;
      dragged.current = true;
      setPanning(true);
      event.currentTarget.setPointerCapture(event.pointerId);
    }
    setCenter({
      x: clamp(cx - moveX / scale, FIT.minX + 60, FIT.maxX - 60),
      y: clamp(cy - moveY / scale, FIT.minY + 80, FIT.maxY - 50),
    });
    state.x = event.clientX;
    state.y = event.clientY;
  };
  const onPointerUp = () => {
    drag.current = null;
    setPanning(false);
  };

  const open = (event: MouseEvent, to: string) => {
    event.preventDefault();
    if (dragged.current) return;
    navigate(to);
  };

  const svgClass = zoom > 0 ? (panning ? 'islands-svg zoomed panning' : 'islands-svg zoomed') : 'islands-svg';

  return (
    <div className="islands" ref={box}>
      <svg
        className={svgClass}
        viewBox={`${left} ${top} ${2 * halfW} ${2 * halfH}`}
        role="group"
        aria-label={t('home.mapLabel')}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
      >
        <defs>
          <linearGradient id="im-sky" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#091E2C" />
            <stop offset="0.46" stopColor="#123647" />
            <stop offset="0.76" stopColor="#265463" />
            <stop offset="0.91" stopColor="#9C6A53" />
            <stop offset="1" stopColor="#E4A46A" />
          </linearGradient>
          <radialGradient id="im-sunset" cx="0.5" cy="0.5" r="0.5">
            <stop offset="0" stopColor="#F9CE8A" stopOpacity="0.62" />
            <stop offset="0.34" stopColor="#DF925A" stopOpacity="0.28" />
            <stop offset="0.68" stopColor="#6D5E66" stopOpacity="0.06" />
            <stop offset="1" stopColor="#123647" stopOpacity="0" />
          </radialGradient>
          <linearGradient id="im-sea" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#245362" />
            <stop offset="0.14" stopColor="#194857" />
            <stop offset="0.54" stopColor="#123A49" />
            <stop offset="0.88" stopColor="#0A2331" />
            <stop offset="1" stopColor="#0A2331" />
          </linearGradient>
          <linearGradient id="im-graticule-fade-grad" x1="0" y1="650" x2="0" y2="748" gradientUnits="userSpaceOnUse">
            <stop offset="0" stopColor="#ffffff" stopOpacity="1" />
            <stop offset="1" stopColor="#ffffff" stopOpacity="0" />
          </linearGradient>
          <mask id="im-graticule-fade">
            <rect x="-400" y="136" width="1800" height="515" fill="#ffffff" />
            <rect x="-400" y="650" width="1800" height="100" fill="url(#im-graticule-fade-grad)" />
          </mask>
          <radialGradient id="im-sea-glow" cx="500" cy="445" r="460" gradientUnits="userSpaceOnUse">
            <stop offset="0" stopColor="#2E707E" stopOpacity="0.32" />
            <stop offset="0.58" stopColor="#143D4C" stopOpacity="0.08" />
            <stop offset="1" stopColor="#071B26" stopOpacity="0" />
          </radialGradient>
          <linearGradient id="im-land-shade" x1="0.15" y1="0.05" x2="0.88" y2="0.95">
            <stop offset="0" stopColor="#B8D89E" stopOpacity="0.28" />
            <stop offset="0.48" stopColor="#4F7A5A" stopOpacity="0" />
            <stop offset="1" stopColor="#163529" stopOpacity="0.34" />
          </linearGradient>
          <radialGradient id="im-ff-halo">
            <stop offset="0" stopColor="#FFECAA" stopOpacity="1" />
            <stop offset="0.3" stopColor="#F4C95D" stopOpacity="0.58" />
            <stop offset="0.66" stopColor="#F4C95D" stopOpacity="0.16" />
            <stop offset="1" stopColor="#F4C95D" stopOpacity="0" />
          </radialGradient>
          <filter id="im-label-shadow" x="-20%" y="-20%" width="140%" height="140%">
            <feDropShadow dx="0" dy="1" stdDeviation="2" floodColor="#071B26" floodOpacity="0.7" />
          </filter>

          <g id="im-ff">
            <circle r="8.2" fill="url(#im-ff-halo)" />
            <circle r="2.6" fill="#FADC7E" opacity="0.85" />
            <circle r="1.15" fill="#FFFDF2" />
          </g>

          {/* Subtle Filipino outrigger paraw / bangka with katig floats and warm banig-accent sail. */}
          <g id="im-bangka">
            <line x1="-18" y1="6.5" x2="18" y2="6.5" stroke="#8BC2C8" strokeWidth="0.9" strokeLinecap="round" opacity="0.35" />
            <line x1="-11" y1="9.5" x2="12" y2="9.5" stroke="#8BC2C8" strokeWidth="0.7" strokeLinecap="round" opacity="0.22" />
            <line x1="-14" y1="4.4" x2="15" y2="4.4" stroke="#CBB28A" strokeWidth="0.85" strokeLinecap="round" opacity="0.75" />
            <line x1="-5" y1="2" x2="-7" y2="4.4" stroke="#BFA57C" strokeWidth="0.65" opacity="0.7" />
            <line x1="5" y1="2" x2="7" y2="4.4" stroke="#BFA57C" strokeWidth="0.65" opacity="0.7" />
            <path d="M-13 0.2 Q0 5.4 14 -0.4 Q10.5 3.6 0 4.2 Q-10 3.6 -13 0.2 Z" fill="#6E462A" />
            <path d="M-12.5 0.2 Q0 3.6 13.5 -0.3" fill="none" stroke="#B58559" strokeWidth="0.65" />
            <line x1="-0.5" y1="1.2" x2="-0.5" y2="-16.5" stroke="#D8C29C" strokeWidth="0.8" />
            <path d="M-0.2 -15.5 Q9.5 -9.5 10.8 -1.8 Q4.8 -2.8 -0.2 -1.6 Z" fill="#F3EDE2" opacity="0.94" />
            <path d="M-0.2 -6.2 Q5.4 -5.8 10.2 -4.2 L10.5 -2.8 Q5.2 -4.2 -0.2 -4.7 Z" fill="#E8833A" opacity="0.72" />
            <path d="M-0.9 -12.8 Q-6.2 -7.6 -7.2 -1.8 Q-3.6 -2.4 -0.9 -1.5 Z" fill="#E6DAC4" opacity="0.82" />
            <circle cx="-11.2" cy="-0.8" r="1.1" fill="#FFE8A3" />
          </g>

          {ISLAND_SHAPES.map((item) => (
            <path key={item.id} id={`im-${item.id}`} d={item.d} />
          ))}

          <clipPath id="im-land-clip">
            {ISLAND_SHAPES.map((item) => (
              <path key={item.id} d={item.d} />
            ))}
          </clipPath>
        </defs>

        {/* Twilight sky, horizon sunset bloom, stars, sea, graticule and subtle compass. */}
        <g aria-hidden="true">
          <rect x="-1400" y="-900" width="3800" height="902" fill="#091E2C" />
          <rect x="-1400" y="0" width="3800" height="136" fill="url(#im-sky)" />
          <rect x="-1400" y="134" width="3800" height="680" fill="url(#im-sea)" />
          <rect x="-1400" y="812" width="3800" height="900" fill="#0A2331" />
          <ellipse cx="440" cy="134" rx="460" ry="118" fill="url(#im-sunset)" />
          <rect x="-1400" y="134" width="3800" height="1000" fill="url(#im-sea-glow)" />

          {/* Soft wispy dusk cloud strata hugging the twilight horizon. */}
          <g fill="#F4BC82" opacity="0.16">
            <rect x="65" y="102" width="168" height="4.5" rx="2.25" />
            <rect x="120" y="111" width="112" height="3" rx="1.5" />
            <rect x="295" y="96" width="132" height="3.5" rx="1.75" />
            <rect x="358" y="116" width="196" height="4" rx="2" opacity="0.85" />
            <rect x="645" y="99" width="184" height="4" rx="2" />
            <rect x="708" y="109" width="108" height="3" rx="1.5" />
            <rect x="-60" y="113" width="140" height="3" rx="1.5" />
            <rect x="880" y="115" width="160" height="3" rx="1.5" />
          </g>

          {/* Soft horizon kiss and calm water shimmer below the dusk glow. */}
          <line x1="-1400" y1="134.5" x2="2400" y2="134.5" stroke="#F8D296" strokeWidth="1" opacity="0.42" />
          <g fill="#F6C886">
            {HORIZON_SHIMMER.map(([x, y, w, opacity]) => (
              <rect key={`${x},${y}`} x={x} y={y} width={w} height="1.6" rx="0.8" opacity={opacity} />
            ))}
          </g>

          {STARS.map(([x, y, r, opacity]) => (
            <circle key={`${x},${y}`} cx={x} cy={y} r={r} fill="#FFF7DC" opacity={opacity} />
          ))}

          {/* Whisper-light nautical graticule lines for cartographic grounding. */}
          <g stroke="#8BC4CA" strokeWidth="0.6" strokeDasharray="2 6" opacity="0.1" mask="url(#im-graticule-fade)">
            {LAT_LINES.map((y) => (
              <line key={`lat-${y}`} x1="-400" y1={y} x2="1400" y2={y} />
            ))}
            {LON_LINES.map((x) => (
              <line key={`lon-${x}`} x1={x} y1="136" x2={x} y2="960" />
            ))}
          </g>

          {/* Subtle minimal compass rose in the quiet southwest sea. */}
          <g transform="translate(274 672)" opacity="0.28">
            <circle r="19" fill="none" stroke="#E9D9B5" strokeWidth="0.7" />
            <circle r="15.5" fill="none" stroke="#E9D9B5" strokeWidth="0.4" strokeDasharray="1.5 2.5" />
            <polygon points="0,-14 2.4,-2.4 0,-4.2 -2.4,-2.4" fill="#F4C95D" />
            <polygon points="0,14 2.2,2.2 0,3.8 -2.2,2.2" fill="#E9D9B5" />
            <polygon points="14,0 2.2,2.2 3.8,0 2.2,-2.2" fill="#E9D9B5" />
            <polygon points="-14,0 -2.2,2.2 -3.8,0 -2.2,-2.2" fill="#E9D9B5" />
            <circle r="1.4" fill="#FBF8F2" />
            <text y="-23" textAnchor="middle" fill="#E9D9B5" fontSize="7.5" fontWeight="600" letterSpacing="1">N</text>
          </g>

          {/* Sea names, restrained and airy. */}
          <g className="sea-labels" fill="#A6D2D6" opacity="0.34" textAnchor="middle">
            <text x="310" y="346">West Philippine</text>
            <text x="310" y="360">Sea</text>
            <text x="698" y="378">Philippine Sea</text>
            <text x="442" y="592">Sulu Sea</text>
          </g>

          {/* Three outrigger bangka resting across open waters. */}
          <use href="#im-bangka" transform="translate(272 448) scale(1.12)" />
          <use href="#im-bangka" transform="translate(692 282) scale(0.74)" />
          <use href="#im-bangka" transform="translate(724 598) scale(0.92) scale(-1 1)" />
        </g>

        {/* Organic shallow-water coastal shelf contours hugging the real shoreline. */}
        <g aria-hidden="true" fill="none" strokeLinejoin="round" strokeLinecap="round">
          <g stroke="#3F8390" strokeWidth="22" opacity="0.13">
            {ISLAND_SHAPES.map((item) => (
              <use key={item.id} href={`#im-${item.id}`} />
            ))}
          </g>
          <g stroke="#56A0A9" strokeWidth="10.5" opacity="0.18">
            {ISLAND_SHAPES.map((item) => (
              <use key={item.id} href={`#im-${item.id}`} />
            ))}
          </g>
          <g stroke="#8BC8C7" strokeWidth="3.8" opacity="0.22">
            {ISLAND_SHAPES.map((item) => (
              <use key={item.id} href={`#im-${item.id}`} />
            ))}
          </g>

          {/* Deep water drop shadow and two-tone paper-craft earth cliff extrusion. */}
          <g fill="#061923" opacity="0.46" transform="translate(1.5 6.8)">
            {ISLAND_SHAPES.map((item) => (
              <use key={item.id} href={`#im-${item.id}`} />
            ))}
          </g>
          <g fill="#493223" transform="translate(0 3.6)">
            {ISLAND_SHAPES.map((item) => (
              <use key={item.id} href={`#im-${item.id}`} />
            ))}
          </g>
          <g fill="#6D4D34" transform="translate(0 1.8)">
            {ISLAND_SHAPES.map((item) => (
              <use key={item.id} href={`#im-${item.id}`} />
            ))}
          </g>
        </g>

        {/* Interactive islands — solid CSS fills avoid Chrome's visited-link dark fill bug. */}
        <g strokeLinejoin="round">
          {ISLAND_SHAPES.map((item) => {
            const to = parkPath(parkIn(layout, item.park), lang);
            const active = lit.has(item.id);
            return (
              <a
                key={item.id}
                href={to}
                className={active ? 'island active' : 'island'}
                // One stop per park for the keyboard: the island layout's three parks, not 17 islands.
                tabIndex={leadOf(item.id) === item.id ? undefined : -1}
                aria-label={t('home.walkIn', { park: parkName(parkIn(layout, item.park)) })}
                onClick={(event) => open(event, to)}
                onMouseEnter={coarse ? undefined : () => choose(item.id)}
                onFocus={() => choose(item.id)}
              >
                <use href={`#im-${item.id}`} />
              </a>
            );
          })}
        </g>

        {/* Directional dusk lighting and subtle mountain-range relief clipped inside coastlines. */}
        <g aria-hidden="true" pointerEvents="none" clipPath="url(#im-land-clip)">
          <rect x="300" y="140" width="390" height="600" fill="url(#im-land-shade)" />
          <g fill="none" strokeLinecap="round" strokeLinejoin="round">
            {MOUNTAIN_RIDGES.map((ridge, index) => (
              <g key={index}>
                <path d={ridge} stroke="#234836" strokeWidth="5.5" opacity="0.34" transform="translate(1.8 2)" />
                <path d={ridge} stroke="#88B580" strokeWidth="2.4" opacity="0.3" transform="translate(-0.8 -0.8)" />
              </g>
            ))}
          </g>
        </g>

        {/* Crisp shoreline highlight on the currently highlighted island so it lifts gently off the map. */}
        <g fill="none" stroke="#F4C95D" strokeWidth="1.35" strokeLinejoin="round" pointerEvents="none" aria-hidden="true">
          {[...lit].map((id) => (
            <use key={id} href={`#im-${id}`} />
          ))}
        </g>

        {/* Fireflies anchored at real cities and towns across the archipelago. */}
        <g aria-hidden="true" pointerEvents="none">
          {MAP_FIREFLIES.map((firefly, index) => (
            <g key={index} transform={`translate(${firefly.x} ${firefly.y}) scale(${firefly.scale})`}>
              <use href="#im-ff" className={firefly.twinkle === 'a' ? 'tw' : firefly.twinkle ? `tw ${firefly.twinkle}` : undefined} />
            </g>
          ))}

          {/* Selection focus ring and angled leader line to the golden callout pill. */}
          {/* One island's ring in the province layout; a whole island group is lit instead. */}
          {lit.size === 1 && (
            <circle cx={island.cx} cy={island.cy} r={island.r} fill="#F4C95D" fillOpacity="0.09" stroke="#F4C95D" strokeWidth="1.25" strokeDasharray="3.2 2.8" />
          )}
          {showLeader && (
            <>
              <path
                d={`M${lineStartX.toFixed(1)} ${lineStartY.toFixed(1)} L${elbowX.toFixed(1)} ${elbowY.toFixed(1)} L${tipX.toFixed(1)} ${tipY.toFixed(1)}`}
                fill="none"
                stroke="#F4C95D"
                strokeWidth="1.25"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <circle cx={tipX} cy={tipY} r="2.3" fill="#F4C95D" />
            </>
          )}

          {/* Archipelago group labels. */}
          <g fill="#FBF8F2" opacity="0.9" className="island-labels" filter="url(#im-label-shadow)">
            <text x="536" y="294">LUZON</text>
            <text x="646" y="460">VISAYAS</text>
            <text x="614" y="732" textAnchor="middle">MINDANAO</text>
          </g>
        </g>
      </svg>

      <Link ref={pill} to={path} className="walk-pill" style={{ left: pillLeft, top: pillTop }}>
        {t('home.walkIn', { park })}
        <Icon name="forward" size={18} />
      </Link>

      <div role="group" aria-label={t('home.mapControls')} className="map-controls">
        <button type="button" aria-label={t('home.zoomIn')} disabled={zoom === ZOOMS.length - 1} onClick={() => zoomTo(zoom + 1)}>
          <Icon name="plus" />
        </button>
        <button type="button" aria-label={t('home.zoomOut')} disabled={zoom === 0} onClick={() => zoomTo(zoom - 1)}>
          <Icon name="minus" />
        </button>
        <a href="#all-parks" aria-label={t('home.showList')}>
          <Icon name="list" />
        </a>
      </div>
      <p className="map-hint">{coarse ? t('home.mapHintTouch') : t('home.mapHint')}</p>
    </div>
  );
}
