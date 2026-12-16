import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import type { Quality } from '../park/quality.ts';
import { createRisingBellScene, type RisingBellSceneController } from '../park/rising-bell-scene.ts';

export interface MemorialLanternStageProps {
  name: string;
  subtitle: string;
  photoUrl: string | null;
  fallbackPortraitUrl: string;
  quality: Quality;
  reducedMotion: boolean;
  flareAt: number;
  sampaguitaAt: number;
  favouriteAt: number;
  lightsCount: number;
  ariaLabel: string;
  replayLabel: string;
  openLabel: string;
  closeLabel: string;
  photoViewLabel: string;
  dragHint: string;
  onFallback: () => void;
  onShowPhoto: () => void;
}

export default function MemorialLanternStage({
  name,
  subtitle,
  photoUrl,
  fallbackPortraitUrl,
  quality,
  reducedMotion,
  flareAt,
  sampaguitaAt,
  favouriteAt,
  lightsCount,
  ariaLabel,
  replayLabel,
  openLabel,
  closeLabel,
  photoViewLabel,
  dragHint,
  onFallback,
  onShowPhoto,
}: MemorialLanternStageProps) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [isOpen, setIsOpen] = useState(true);
  const [hasDragged, setHasDragged] = useState(false);

  // Imperative bridge so React buttons and MemorialPage offering triggers smoothly drive the Three.js loop
  const controlsRef = useRef<{
    setTargetOpen: (open: boolean) => void;
    replay: () => void;
    burst: (kind: 'firefly' | 'sampaguita' | 'favourite') => void;
    updatePortrait: (src: string | null, fallback: string) => void;
    updatePlaque: (nextName: string, nextSub: string) => void;
  } | null>(null);

  const reducedMotionRef = useRef(reducedMotion);
  reducedMotionRef.current = reducedMotion;

  const onFallbackRef = useRef(onFallback);
  onFallbackRef.current = onFallback;

  useEffect(() => {
    const wrap = wrapRef.current;
    const canvas = canvasRef.current;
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
        antialias: quality.antialias,
        dpr: quality.dpr,
        highQuality: quality.tier === 'high',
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

    // Animation state: start closed & smoothly lift open (or immediately open when reducedMotion)
    let openProgress = reducedMotionRef.current ? 1 : 0;
    let targetOpen = reducedMotionRef.current ? 1 : 0;
    let openTimer: number | null = null;
    if (!reducedMotionRef.current) {
      openTimer = window.setTimeout(() => {
        targetOpen = 1;
      }, 280);
    }

    let orbitYaw = 0.15;
    let orbitPitch = 0.06;
    let targetYaw = 0.15;
    let targetPitch = 0.06;

    controlsRef.current = {
      setTargetOpen(open: boolean) {
        if (openTimer !== null) {
          window.clearTimeout(openTimer);
          openTimer = null;
        }
        targetOpen = open ? 1 : 0;
        if (reducedMotionRef.current) openProgress = targetOpen;
      },
      replay() {
        if (openTimer !== null) {
          window.clearTimeout(openTimer);
          openTimer = null;
        }
        openProgress = 0;
        targetOpen = 0;
        setIsOpen(true);
        openTimer = window.setTimeout(() => {
          targetOpen = 1;
        }, 200);
      },
      burst: (kind) => controller.spawnBurst(kind, reducedMotionRef.current),
      updatePortrait: (src, fallback) => {
        void controller.updatePortrait(src, fallback);
      },
      updatePlaque: (nextName, nextSub) => controller.updatePlaque(nextName, nextSub),
    };

    // Smooth 360° drag-to-orbit
    let drag: { id: number; x: number; y: number } | null = null;
    const onPointerDown = (e: PointerEvent) => {
      if ((e.target as HTMLElement | null)?.closest('button')) return;
      drag = { id: e.pointerId, x: e.clientX, y: e.clientY };
      wrap.setPointerCapture(e.pointerId);
    };
    const onPointerMove = (e: PointerEvent) => {
      if (!drag || drag.id !== e.pointerId) return;
      const dx = e.clientX - drag.x;
      const dy = e.clientY - drag.y;
      if (Math.abs(dx) + Math.abs(dy) > 3) setHasDragged(true);
      targetYaw -= dx * 0.007;
      targetPitch = Math.max(-0.28, Math.min(0.55, targetPitch + dy * 0.005));
      drag.x = e.clientX;
      drag.y = e.clientY;
    };
    const onPointerUp = (e: PointerEvent) => {
      if (drag && drag.id === e.pointerId) {
        try {
          wrap.releasePointerCapture(e.pointerId);
        } catch {
          // Ignore if already released
        }
        drag = null;
      }
    };
    wrap.addEventListener('pointerdown', onPointerDown);
    wrap.addEventListener('pointermove', onPointerMove);
    wrap.addEventListener('pointerup', onPointerUp);
    wrap.addEventListener('pointercancel', onPointerUp);

    // Responsive sizing
    const resize = () => {
      controller.resize(wrap.clientWidth, wrap.clientHeight);
    };
    const resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(wrap);
    resize();

    // Pause rendering when tab hidden or canvas scrolled offscreen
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

      const dir = targetOpen - openProgress;
      if (Math.abs(dir) > 0.001) {
        openProgress += calm ? dir : Math.sign(dir) * Math.min(Math.abs(dir), dt * 0.85);
      }

      orbitYaw += (targetYaw - orbitYaw) * Math.min(1, dt * 7);
      orbitPitch += (targetPitch - orbitPitch) * Math.min(1, dt * 7);

      controller.renderFrame({
        openProgress,
        time,
        dt,
        orbitYaw,
        orbitPitch,
        calm,
      });
    };

    rafId = requestAnimationFrame(tick);

    return () => {
      controlsRef.current = null;
      if (openTimer !== null) window.clearTimeout(openTimer);
      cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
      intersectionObserver?.disconnect();
      canvas.removeEventListener('webglcontextlost', handleContextLost);
      wrap.removeEventListener('pointerdown', onPointerDown);
      wrap.removeEventListener('pointermove', onPointerMove);
      wrap.removeEventListener('pointerup', onPointerUp);
      wrap.removeEventListener('pointercancel', onPointerUp);
      controller.dispose();
    };
  }, [quality.antialias, quality.dpr, quality.tier]);

  // Update portrait & plaque dynamically if memorial props update without tearing down WebGL
  useEffect(() => {
    controlsRef.current?.updatePortrait(photoUrl, fallbackPortraitUrl);
  }, [photoUrl, fallbackPortraitUrl]);

  useEffect(() => {
    controlsRef.current?.updatePlaque(name, subtitle);
  }, [name, subtitle]);

  // Trigger celebratory bursts when user clicks Light / Sampaguita / Favourite on MemorialPage
  useEffect(() => {
    if (flareAt > 0) controlsRef.current?.burst('firefly');
  }, [flareAt]);

  useEffect(() => {
    if (sampaguitaAt > 0) controlsRef.current?.burst('sampaguita');
  }, [sampaguitaAt]);

  useEffect(() => {
    if (favouriteAt > 0) controlsRef.current?.burst('favourite');
  }, [favouriteAt]);

  const toggleOpen = () => {
    const next = !isOpen;
    setIsOpen(next);
    controlsRef.current?.setTargetOpen(next);
  };

  const replay = () => {
    controlsRef.current?.replay();
  };

  return (
    <div ref={wrapRef} className="lantern-stage" role="region" aria-label={ariaLabel}>
      <canvas ref={canvasRef} className="lantern-stage-canvas" />
      <div className="lantern-stage-controls">
        <button type="button" className="lantern-hud-btn" onClick={replay} aria-label={replayLabel} title={replayLabel}>
          <span aria-hidden="true">↻</span>
          <span>{replayLabel}</span>
        </button>
        <button type="button" className="lantern-hud-btn" onClick={toggleOpen} aria-pressed={isOpen}>
          {isOpen ? closeLabel : openLabel}
        </button>
        <button type="button" className="lantern-hud-btn" onClick={onShowPhoto}>
          {photoViewLabel}
        </button>
      </div>
      {!hasDragged && <span className="lantern-stage-hint" aria-hidden="true">{dragHint}</span>}
    </div>
  );
}
