import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import type { Quality } from '../park/quality.ts';
import { createRisingBellScene, type RisingBellSceneController } from '../park/rising-bell-scene.ts';
import { CARD_HEIGHT, CARD_WIDTH } from '../lib/photo.ts';
import { drawShareCardTypography, fontsReady, type CardTypography } from '../lib/share-card.ts';
import {
  CARD_DEFAULT_PITCH,
  CARD_DEFAULT_YAW,
  CARD_DISTANCE_SCALE,
  CARD_FLOWERS,
  CARD_LOOK_AT_Y,
  CARD_VIEW_OFFSET_X,
} from '../lib/share-card-3d.ts';

export interface ShareCardPreviewProps extends CardTypography {
  subtitle: string;
  photoUrl: string | null;
  fallbackPortraitUrl: string;
  lightsCount: number;
  quality: Quality;
  reducedMotion: boolean;
  ariaLabel: string;
  replayLabel: string;
  onFallback: () => void;
}

export default function ShareCardPreview({
  name,
  line,
  eyebrow,
  host,
  subtitle,
  photoUrl,
  fallbackPortraitUrl,
  lightsCount,
  quality,
  reducedMotion,
  ariaLabel,
  replayLabel,
  onFallback,
}: ShareCardPreviewProps) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const glCanvasRef = useRef<HTMLCanvasElement>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement>(null);
  const replayRef = useRef<(() => void) | null>(null);
  const controlsRef = useRef<{
    updatePortrait: (src: string | null, fallback: string) => void;
    updatePlaque: (nextName: string, nextSub: string) => void;
  } | null>(null);

  const reducedMotionRef = useRef(reducedMotion);
  reducedMotionRef.current = reducedMotion;

  const onFallbackRef = useRef(onFallback);
  onFallbackRef.current = onFallback;

  // Paint crisp 2x HiDPI typography overlay (re-paints once webfonts load)
  useEffect(() => {
    const overlay = overlayCanvasRef.current;
    if (!overlay) return;
    let live = true;
    const paint = () => {
      if (!live) return;
      const ctx = overlay.getContext('2d');
      if (!ctx) return;
      ctx.save();
      ctx.setTransform(overlay.width / CARD_WIDTH, 0, 0, overlay.height / CARD_HEIGHT, 0, 0);
      ctx.clearRect(0, 0, CARD_WIDTH, CARD_HEIGHT);
      drawShareCardTypography(ctx, { name, line, eyebrow, host }, { scrim: true });
      ctx.restore();
    };
    paint();
    void fontsReady().then(paint);
    return () => {
      live = false;
    };
  }, [name, line, eyebrow, host]);

  // Mount the live 3D capiz lantern scene shifted cleanly into the right half
  useEffect(() => {
    const wrap = wrapRef.current;
    const canvas = glCanvasRef.current;
    if (!wrap || !canvas) return;

    let controller: RisingBellSceneController;
    try {
      controller = createRisingBellScene({
        canvas,
        name,
        subtitle,
        photoUrl,
        fallbackPortraitUrl,
        lightsCount,
        sampaguitaCount: CARD_FLOWERS,
        antialias: quality.antialias,
        dpr: Math.min(quality.dpr, 2),
        highQuality: quality.tier === 'high',
        viewOffsetX: CARD_VIEW_OFFSET_X,
        distanceScale: CARD_DISTANCE_SCALE,
        lookAtY: CARD_LOOK_AT_Y,
      });
    } catch {
      onFallbackRef.current();
      return;
    }

    const handleContextLost = (event: Event) => {
      event.preventDefault();
      onFallbackRef.current();
    };
    canvas.addEventListener('webglcontextlost', handleContextLost, false);

    let wake = reducedMotionRef.current ? 1 : 0;
    let targetWake = reducedMotionRef.current ? 1 : 0;
    let wakeTimer: number | null = null;
    if (!reducedMotionRef.current) {
      wakeTimer = window.setTimeout(() => {
        targetWake = 1;
      }, 260);
    }

    replayRef.current = () => {
      if (wakeTimer !== null) {
        window.clearTimeout(wakeTimer);
        wakeTimer = null;
      }
      wake = 0;
      targetWake = 0;
      wakeTimer = window.setTimeout(() => {
        targetWake = 1;
      }, 180);
    };

    controlsRef.current = {
      updatePortrait: (src, fallback) => {
        void controller.updatePortrait(src, fallback);
      },
      updatePlaque: (nextName, nextSub) => controller.updatePlaque(nextName, nextSub),
    };

    const resize = () => {
      controller.resize(wrap.clientWidth, wrap.clientHeight);
    };
    const resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(wrap);
    resize();

    let inView = true;
    const intersectionObserver =
      typeof IntersectionObserver !== 'undefined'
        ? new IntersectionObserver(
            (entries) => {
              inView = entries[0]?.isIntersecting ?? true;
            },
            { threshold: 0.02 },
          )
        : null;
    intersectionObserver?.observe(wrap);

    const clock = new THREE.Clock();
    let rafId = 0;

    const tick = () => {
      rafId = requestAnimationFrame(tick);
      if (document.hidden || !inView) {
        clock.getDelta();
        return;
      }

      const dt = Math.min(clock.getDelta(), 0.05);
      const time = clock.elapsedTime;
      const calm = reducedMotionRef.current;

      const dir = targetWake - wake;
      if (Math.abs(dir) > 0.001) {
        wake += calm ? dir : Math.sign(dir) * Math.min(Math.abs(dir), dt / 3.2);
      }

      controller.renderFrame({
        wake,
        time,
        dt,
        orbitYaw: CARD_DEFAULT_YAW,
        orbitPitch: CARD_DEFAULT_PITCH,
        calm,
      });
    };

    rafId = requestAnimationFrame(tick);

    return () => {
      replayRef.current = null;
      controlsRef.current = null;
      if (wakeTimer !== null) window.clearTimeout(wakeTimer);
      cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
      intersectionObserver?.disconnect();
      canvas.removeEventListener('webglcontextlost', handleContextLost);
      controller.dispose();
    };
  }, [quality.antialias, quality.dpr, quality.tier]);

  useEffect(() => {
    controlsRef.current?.updatePortrait(photoUrl, fallbackPortraitUrl);
  }, [photoUrl, fallbackPortraitUrl]);

  useEffect(() => {
    controlsRef.current?.updatePlaque(name, subtitle);
  }, [name, subtitle]);

  return (
    <div ref={wrapRef} className="made-stage-preview" role="img" aria-label={ariaLabel}>
      <canvas ref={glCanvasRef} className="made-stage-gl" />
      <canvas ref={overlayCanvasRef} className="made-stage-overlay" width={CARD_WIDTH * 2} height={CARD_HEIGHT * 2} />
      {!reducedMotion && (
        <button
          type="button"
          className="made-stage-replay"
          onClick={() => replayRef.current?.()}
          aria-label={replayLabel}
          title={replayLabel}
        >
          <span aria-hidden="true">↻</span>
        </button>
      )}
    </div>
  );
}
