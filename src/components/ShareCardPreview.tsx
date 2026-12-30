import { useEffect, useRef } from 'react';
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
  /** Hold one still picture, its lantern unlit, until this ends. */
  still: boolean;
  /** The slowest part is over: what is left happens beside other movement. */
  onBuilt: () => void;
  /** The first picture is drawn, photo and all. */
  onReady: () => void;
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
  still,
  onBuilt,
  onReady,
  onFallback,
}: ShareCardPreviewProps) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const glCanvasRef = useRef<HTMLCanvasElement>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement>(null);
  const controlsRef = useRef<{
    updatePortrait: (src: string | null, fallback: string) => void;
    updatePlaque: (nextName: string, nextSub: string) => void;
  } | null>(null);

  const reducedMotionRef = useRef(reducedMotion);
  reducedMotionRef.current = reducedMotion;

  const stillRef = useRef(still);
  stillRef.current = still;

  const onBuiltRef = useRef(onBuilt);
  onBuiltRef.current = onBuilt;

  const onReadyRef = useRef(onReady);
  onReadyRef.current = onReady;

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
        hangStill: true,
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
    let time = 0;
    let live = true;
    let drawn = false;
    /** Something changed that a still picture has to show. */
    let stale = false;

    controlsRef.current = {
      updatePortrait: (src, fallback) => {
        void controller.updatePortrait(src, fallback).then(() => {
          stale = true;
        });
      },
      updatePlaque: (nextName, nextSub) => {
        controller.updatePlaque(nextName, nextSub);
        stale = true;
      },
    };

    const resize = () => {
      controller.resize(wrap.clientWidth, wrap.clientHeight);
      stale = true;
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

    const draw = (dt: number) => {
      stale = false;
      controller.renderFrame({
        wake,
        time,
        dt,
        orbitYaw: CARD_DEFAULT_YAW,
        orbitPitch: CARD_DEFAULT_PITCH,
        calm: reducedMotionRef.current,
      });
    };

    let rafId = 0;
    let last = performance.now();
    const tick = (now: number) => {
      rafId = requestAnimationFrame(tick);
      const dt = Math.min((now - last) / 1000, 0.05);
      last = now;
      if (!drawn || document.hidden || !inView) return;
      if (stillRef.current) {
        if (stale) draw(0);
        return;
      }
      time += dt;
      if (wake < 1) wake = reducedMotionRef.current ? 1 : Math.min(1, wake + dt / 3.2);
      draw(dt);
    };
    rafId = requestAnimationFrame(tick);

    onBuiltRef.current();
    // The rest gets ready before the card moves.
    void Promise.allSettled([controller.ready, fontsReady()])
      .then(() => (live ? controller.warmUp(true) : undefined))
      .catch(() => undefined)
      .then(() => {
        if (!live) return;
        draw(0);
        drawn = true;
        onReadyRef.current();
      });

    return () => {
      live = false;
      controlsRef.current = null;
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
    <div ref={wrapRef} className="card-live" role="img" aria-label={ariaLabel}>
      <canvas ref={glCanvasRef} />
      <canvas ref={overlayCanvasRef} width={CARD_WIDTH * 2} height={CARD_HEIGHT * 2} />
    </div>
  );
}
