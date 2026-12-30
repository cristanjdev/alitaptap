import { useEffect, useRef } from 'react';
import { portraitUrl } from '../lib/portrait.ts';
import { CLOSEUP_PITCH, CLOSEUP_YAW } from '../park/lantern-flight.ts';
import { detectQuality } from '../park/quality.ts';
import { createRisingBellScene, type RisingBellSceneController } from '../park/rising-bell-scene.ts';

/** The pet in the window is drawn and made up: no family's own. */
const PET = { name: 'Bantay', years: '2012 – 2025', portrait: portraitUrl('aspin', 'pet-a1') };
/**
 * Where the lantern is in its square. The still pictures (assets/lantern-closed.webp and
 * lantern-open.webp) were taken with these, so changing them means taking those again.
 */
const FRAME = { viewOffsetX: -0.14, lookAtY: 0.35, distanceScale: 1 };
/** Its light wakes in this many seconds, and from this part of it on the door may open. */
const WAKE_SECONDS = 2.6;
const DOOR_FROM = 0.4;
/** How far it turns after the pointer, in radians. */
const FOLLOW = 0.11;

interface OpeningLanternProps {
  /** Its light is on and its door is open. */
  open: boolean;
  /** The first picture is drawn, just like the still one it takes over from. */
  onReady: () => void;
  /** This device can't show it. */
  onFallback: () => void;
}

/** The park's own lantern on the home page, live and see-through, over the page's sea. */
export default function OpeningLantern({ open, onReady, onFallback }: OpeningLanternProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const openRef = useRef(open);
  openRef.current = open;
  const calls = useRef({ onReady, onFallback });
  calls.current = { onReady, onFallback };

  useEffect(() => {
    const canvas = canvasRef.current!;
    const box = canvas.parentElement!;
    const quality = detectQuality();
    if (quality.tier === 'none') {
      calls.current.onFallback();
      return;
    }
    let scene: RisingBellSceneController;
    try {
      scene = createRisingBellScene({
        canvas,
        name: PET.name,
        subtitle: PET.years,
        fallbackPortraitUrl: PET.portrait,
        lightsCount: 12,
        // A small picture, so even a phone can draw it sharp.
        antialias: true,
        dpr: Math.min(window.devicePixelRatio || 1, 2),
        highQuality: quality.tier === 'high',
        hangStill: true,
        opens: true,
        bare: true,
        ...FRAME,
      });
    } catch {
      calls.current.onFallback();
      return;
    }

    let live = true;
    let frame = 0;
    let before = 0;
    let time = 0;
    let wake = 0;
    let yaw = 0;
    let toYaw = 0;
    let inSight = false;
    let drawn = false;

    const draw = (dt: number, calm = false) => {
      time += dt;
      if (openRef.current) wake = Math.min(1, wake + dt / WAKE_SECONDS);
      yaw += (toYaw - yaw) * (1 - Math.exp(-dt * 3));
      scene.renderFrame({
        wake,
        door: openRef.current && wake > DOOR_FROM ? 'open' : 'shut',
        time,
        dt,
        orbitYaw: CLOSEUP_YAW + yaw,
        orbitPitch: CLOSEUP_PITCH,
        calm,
      });
    };
    const next = (now: number) => {
      frame = requestAnimationFrame(next);
      const dt = Math.min((now - before) / 1000, 0.05);
      before = now;
      draw(dt);
    };
    const run = () => {
      cancelAnimationFrame(frame);
      if (!inSight || !drawn) return;
      before = performance.now();
      frame = requestAnimationFrame(next);
    };

    const sized = new ResizeObserver(() => {
      scene.resize(box.clientWidth, box.clientHeight);
      if (drawn) draw(0);
    });
    sized.observe(box);
    scene.resize(box.clientWidth, box.clientHeight);

    const seen = new IntersectionObserver(([entry]) => {
      inSight = entry!.isIntersecting;
      // Out of sight it goes back to sleep, to wake again for the next time.
      if (!inSight && drawn) {
        time = wake = yaw = toYaw = 0;
        draw(0, true);
      }
      run();
    });
    seen.observe(box);

    const onMove = (event: PointerEvent) => {
      if (event.pointerType !== 'mouse' || !inSight) return;
      toYaw = Math.max(-1, Math.min(1, (event.clientX / window.innerWidth) * 2 - 1)) * FOLLOW;
    };
    window.addEventListener('pointermove', onMove, { passive: true });
    const onLost = (event: Event) => {
      event.preventDefault();
      calls.current.onFallback();
    };
    canvas.addEventListener('webglcontextlost', onLost);

    scene.ready
      .then(() => {
        if (!live) return;
        scene.setGifts(12, 0, 1, 'ball');
        return scene.warmUp(true);
      })
      .catch(() => undefined)
      .then(async () => {
        // Once with the door open, still unseen: what is inside is ready before anyone looks in.
        for (const [light, door] of [[1, 'open'], [0, 'shut']] as const) {
          if (!live) return;
          scene.renderFrame({ wake: light, door, time: 0, dt: 0, orbitYaw: CLOSEUP_YAW, orbitPitch: CLOSEUP_PITCH, calm: true });
          await new Promise(requestAnimationFrame);
        }
        if (!live) return;
        draw(0);
        drawn = true;
        calls.current.onReady();
        run();
      });

    return () => {
      live = false;
      cancelAnimationFrame(frame);
      sized.disconnect();
      seen.disconnect();
      window.removeEventListener('pointermove', onMove);
      canvas.removeEventListener('webglcontextlost', onLost);
      scene.dispose();
    };
  }, []);

  return <canvas ref={canvasRef} aria-hidden="true" />;
}
