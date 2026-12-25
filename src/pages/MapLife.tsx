import { useEffect, useRef } from 'react';
import { whileInSight } from '../lib/animate.ts';
import { useReducedMotion } from '../lib/hooks.ts';
import { HORIZON } from '../lib/map-frame.ts';
import { BOATS, MapMotion, RING_LIFE } from '../lib/map-motion.ts';
import { ISLAND_SHAPES, MAP_FIREFLIES } from './ph-map-data.ts';

/**
 * Everything on the islands map that moves: the shimmer under the sunset, the boats, rings on the
 * water and the fireflies. It is painted on one canvas above the map, with the same view, because
 * moving the parts of a drawing this large makes the browser paint much of it again every time.
 * It lets the pointer through to the islands.
 */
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

/** A Filipino outrigger bangka with katig floats and a warm banig-accent sail: shape, colour, line width, opacity. */
const BANGKA: readonly (readonly [d: string, color: string, line: number, opacity: number])[] = [
  ['M-18 6.5H18', '#8BC2C8', 0.9, 0.35],
  ['M-11 9.5H12', '#8BC2C8', 0.7, 0.22],
  ['M-14 4.4H15', '#CBB28A', 0.85, 0.75],
  ['M-5 2L-7 4.4M5 2L7 4.4', '#BFA57C', 0.65, 0.7],
  ['M-13 0.2Q0 5.4 14 -0.4Q10.5 3.6 0 4.2Q-10 3.6 -13 0.2Z', '#6E462A', 0, 1],
  ['M-12.5 0.2Q0 3.6 13.5 -0.3', '#B58559', 0.65, 1],
  ['M-0.5 1.2V-16.5', '#D8C29C', 0.8, 1],
  ['M-0.2 -15.5Q9.5 -9.5 10.8 -1.8Q4.8 -2.8 -0.2 -1.6Z', '#F3EDE2', 0, 0.94],
  ['M-0.2 -6.2Q5.4 -5.8 10.2 -4.2L10.5 -2.8Q5.2 -4.2 -0.2 -4.7Z', '#E8833A', 0, 0.72],
  ['M-0.9 -12.8Q-6.2 -7.6 -7.2 -1.8Q-3.6 -2.4 -0.9 -1.5Z', '#E6DAC4', 0, 0.82],
  ['M-12.3 -0.8A1.1 1.1 0 1 0 -10.1 -0.8A1.1 1.1 0 1 0 -12.3 -0.8Z', '#FFE8A3', 0, 1],
];

/** Tells land from water, with the same coastlines as the map. */
function landTest(): (x: number, y: number) => boolean {
  const pen = document.createElement('canvas').getContext('2d');
  const land = new Path2D(ISLAND_SHAPES.map((shape) => shape.d).join(' '));
  return (x, y) => pen?.isPointInPath(land, x, y) ?? false;
}

/** One firefly, painted once and then stamped everywhere. It is 8.2 units from its middle to its edge. */
const GLOW = 8.2;
function fireflyStamp(): HTMLCanvasElement {
  const stamp = document.createElement('canvas');
  stamp.width = stamp.height = 96;
  const pen = stamp.getContext('2d');
  if (!pen) return stamp;
  pen.scale(48 / GLOW, 48 / GLOW);
  pen.translate(GLOW, GLOW);
  const halo = pen.createRadialGradient(0, 0, 0, 0, 0, GLOW);
  halo.addColorStop(0, 'rgba(255, 236, 170, 1)');
  halo.addColorStop(0.3, 'rgba(244, 201, 93, 0.58)');
  halo.addColorStop(0.66, 'rgba(244, 201, 93, 0.16)');
  halo.addColorStop(1, 'rgba(244, 201, 93, 0)');
  const dot = (r: number, fill: string | CanvasGradient, opacity: number) => {
    pen.globalAlpha = opacity;
    pen.fillStyle = fill;
    pen.beginPath();
    pen.arc(0, 0, r, 0, 2 * Math.PI);
    pen.fill();
  };
  dot(GLOW, halo, 1);
  dot(2.6, '#FADC7E', 0.85);
  dot(1.15, '#FFFDF2', 1);
  return stamp;
}

/** Each firefly brightens and dims slowly, in one of three rhythms; a few always shine. */
const twinkle = (rhythm: 'a' | 'b' | 'c' | undefined, time: number): number =>
  rhythm ? 0.75 - 0.25 * Math.cos(((time - { a: 0, b: 1.1, c: 2.2 }[rhythm]) * 2 * Math.PI) / 3.2) : 1;

export interface MapView {
  left: number;
  top: number;
  width: number;
  height: number;
  /** How far the sky is moved, and the sunset with it: down and across. */
  sky: number;
  west: number;
}

function painter(canvas: HTMLCanvasElement, motion: MapMotion): (view: MapView, time: number) => void {
  const pen = canvas.getContext('2d');
  const stamp = fireflyStamp();
  const bangka = BANGKA.map(([d, color, line, opacity]) => ({ path: new Path2D(d), color, line, opacity }));

  return (view, time) => {
    if (!pen) return;
    const sharp = Math.min(window.devicePixelRatio || 1, 2);
    const [wide, high] = [Math.round(canvas.clientWidth * sharp), Math.round(canvas.clientHeight * sharp)];
    if (canvas.width !== wide || canvas.height !== high) Object.assign(canvas, { width: wide, height: high });
    const scale = wide / view.width;
    pen.setTransform(1, 0, 0, 1, 0, 0);
    pen.clearRect(0, 0, wide, high);
    const base = () => pen.setTransform(scale, 0, 0, scale, -view.left * scale, -view.top * scale);
    base();

    pen.fillStyle = '#F6C886';
    HORIZON_SHIMMER.forEach(([x, y, width, opacity], i) => {
      const wave = 0.5 + 0.5 * Math.sin(time * (0.6 + (i % 3) * 0.17) + i * 1.9);
      const long = width * (0.8 + 0.32 * wave);
      pen.globalAlpha = opacity * (0.62 + 0.38 * wave);
      pen.beginPath();
      pen.roundRect(x + view.west + (width - long) / 2, y + view.sky, long, 1.6, 0.8);
      pen.fill();
    });

    pen.strokeStyle = '#A9DAD8';
    pen.lineWidth = 0.9;
    for (const ring of motion.rings) {
      const part = ring.age / RING_LIFE;
      const across = (3 + 17 * (1 - (1 - part) ** 2)) * ring.size;
      pen.globalAlpha = 0.5 * (1 - part) ** 1.4;
      pen.beginPath();
      pen.ellipse(ring.x, ring.y, across, across * 0.46, 0, 0, 2 * Math.PI);
      pen.stroke();
    }

    pen.lineCap = 'round';
    motion.boats.forEach((boat, i) => {
      const home = BOATS[i]!;
      base();
      pen.translate(home.x + boat.x.at, home.y + boat.y.at);
      pen.rotate((boat.tilt.at * Math.PI) / 180);
      pen.scale(home.flip ? -home.scale : home.scale, home.scale);
      for (const part of bangka) {
        pen.globalAlpha = part.opacity;
        if (part.line) {
          pen.strokeStyle = part.color;
          pen.lineWidth = part.line;
          pen.stroke(part.path);
        } else {
          pen.fillStyle = part.color;
          pen.fill(part.path);
        }
      }
    });

    base();
    motion.fireflies.forEach((fly, i) => {
      const town = MAP_FIREFLIES[i]!;
      const glow = fly.glow.at;
      const r = GLOW * town.scale * (1 + 0.7 * glow);
      pen.globalAlpha = Math.min(1, twinkle(town.twinkle, time) + glow);
      pen.drawImage(stamp, town.x + fly.x.at - r, town.y + fly.y.at - r, 2 * r, 2 * r);
    });
  };
}

export function MapLife({ view }: { view: MapView }) {
  const layer = useRef<HTMLCanvasElement>(null);
  const reducedMotion = useReducedMotion();
  const viewNow = useRef(view);
  const still = useRef<(() => void) | null>(null);
  useEffect(() => {
    viewNow.current = view;
    still.current?.();
  });

  useEffect(() => {
    const canvas = layer.current!;
    const map = canvas.parentElement!;
    const motion = new MapMotion(MAP_FIREFLIES, landTest());
    const paint = painter(canvas, motion);
    if (reducedMotion) {
      // One picture, painted again only when the map is moved, zoomed or resized.
      still.current = () => paint(viewNow.current, 0.8);
      still.current();
      return () => {
        still.current = null;
      };
    }

    /** The pointer on the map; there are no rings above the horizon. */
    const place = (event: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      const { left, top, width, height, sky } = viewNow.current;
      motion.horizon = HORIZON + sky;
      return [left + ((event.clientX - rect.left) * width) / rect.width, top + ((event.clientY - rect.top) * height) / rect.height] as const;
    };
    /** The button and the zoom controls lie over the map, not in the water. */
    const onButton = (event: PointerEvent) => event.target instanceof Element && event.target.closest('.walk-pill, .map-controls') !== null;
    const onMove = (event: PointerEvent) => {
      if (onButton(event)) motion.leave();
      else motion.move(...place(event));
    };
    const onDown = (event: PointerEvent) => {
      if (!onButton(event)) motion.ring(...place(event), 1.7);
    };
    const onAway = () => motion.leave();
    const onUp = (event: PointerEvent) => {
      if (event.pointerType !== 'mouse') motion.leave();
    };
    map.addEventListener('pointermove', onMove, { passive: true });
    map.addEventListener('pointerdown', onDown, { passive: true });
    map.addEventListener('pointerup', onUp, { passive: true });
    map.addEventListener('pointerleave', onAway);
    map.addEventListener('pointercancel', onAway);

    let time = 0;
    const stop = whileInSight(map, (seconds) => {
      time += Math.min(seconds, 0.1);
      motion.step(seconds);
      paint(viewNow.current, time);
    });

    return () => {
      stop();
      map.removeEventListener('pointermove', onMove);
      map.removeEventListener('pointerdown', onDown);
      map.removeEventListener('pointerup', onUp);
      map.removeEventListener('pointerleave', onAway);
      map.removeEventListener('pointercancel', onAway);
    };
  }, [reducedMotion]);

  return <canvas ref={layer} className="map-life" aria-hidden="true" />;
}
