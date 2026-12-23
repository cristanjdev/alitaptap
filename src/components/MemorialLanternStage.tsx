import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import type { Quality } from '../park/quality.ts';
import { createRisingBellScene, type RisingBellSceneController } from '../park/rising-bell-scene.ts';

const MIN_ZOOM = 0.48;
const MAX_ZOOM = 1.85;
const ZOOM_STEP = 1.22;
const clampZoom = (z: number): number => Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, z));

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
  zoomInLabel?: string;
  zoomOutLabel?: string;
  hideControls?: boolean;
  hideHint?: boolean;
  /** When true, plain mouse-wheel / trackpad scroll zooms directly (ideal for full-screen view). */
  wheelZoom?: boolean;
  open?: boolean;
  replaySignal?: number;
  zoomCommand?: { dir: -1 | 0 | 1; at: number } | null;
  distanceScale?: number;
  lookAtY?: number;
  treeScale?: number;
  showParkGround?: boolean;
  safeInsets?: { top: number; bottom: number };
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
  zoomInLabel = 'Zoom in',
  zoomOutLabel = 'Zoom out',
  hideControls = false,
  hideHint = false,
  wheelZoom = false,
  open,
  replaySignal = 0,
  zoomCommand = null,
  distanceScale = 1,
  lookAtY = 0.02,
  treeScale = 1,
  showParkGround = false,
  safeInsets,
  onFallback,
  onShowPhoto,
}: MemorialLanternStageProps) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [isOpen, setIsOpen] = useState(true);
  const [hasDragged, setHasDragged] = useState(false);

  // Imperative bridge so React buttons and offering triggers smoothly drive the Three.js loop
  const controlsRef = useRef<{
    setTargetOpen: (open: boolean) => void;
    replay: () => void;
    zoomBy: (dir: -1 | 0 | 1) => void;
    burst: (kind: 'firefly' | 'sampaguita' | 'favourite') => void;
    updatePortrait: (src: string | null, fallback: string) => void;
    updatePlaque: (nextName: string, nextSub: string) => void;
    setSafeInsets: (insets: { top: number; bottom: number } | undefined) => void;
  } | null>(null);

  const reducedMotionRef = useRef(reducedMotion);
  reducedMotionRef.current = reducedMotion;

  const wheelZoomRef = useRef(wheelZoom);
  wheelZoomRef.current = wheelZoom;

  const safeInsetsRef = useRef(safeInsets);
  safeInsetsRef.current = safeInsets;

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
        distanceScale,
        lookAtY,
        treeScale,
        showParkGround,
        safeInsets: safeInsetsRef.current,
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
    let zoom = 1;
    let targetZoom = 1;

    controlsRef.current = {
      setTargetOpen(nextOpen: boolean) {
        if (openTimer !== null) {
          window.clearTimeout(openTimer);
          openTimer = null;
        }
        targetOpen = nextOpen ? 1 : 0;
        if (reducedMotionRef.current) openProgress = targetOpen;
      },
      replay() {
        if (openTimer !== null) {
          window.clearTimeout(openTimer);
          openTimer = null;
        }
        openProgress = 0;
        targetOpen = 0;
        targetZoom = 1;
        targetYaw = 0.15;
        targetPitch = 0.06;
        setIsOpen(true);
        openTimer = window.setTimeout(() => {
          targetOpen = 1;
        }, 200);
      },
      zoomBy(dir: -1 | 0 | 1) {
        if (dir === 0) targetZoom = 1;
        else if (dir > 0) targetZoom = clampZoom(targetZoom * ZOOM_STEP);
        else targetZoom = clampZoom(targetZoom / ZOOM_STEP);
        if (reducedMotionRef.current) zoom = targetZoom;
      },
      burst: (kind) => controller.spawnBurst(kind, reducedMotionRef.current),
      updatePortrait: (src, fallback) => {
        void controller.updatePortrait(src, fallback);
      },
      updatePlaque: (nextName, nextSub) => controller.updatePlaque(nextName, nextSub),
      setSafeInsets: (insets) => controller.setSafeInsets(insets),
    };

    // Smooth 360° drag-to-orbit + two-finger pinch-to-zoom
    const pointers = new Map<number, { x: number; y: number }>();
    let pinchDistance: number | null = null;

    const currentPinchDistance = (): number | null => {
      if (pointers.size < 2) return null;
      const iter = pointers.values();
      const a = iter.next().value!;
      const b = iter.next().value!;
      return Math.hypot(a.x - b.x, a.y - b.y);
    };

    const onPointerDown = (e: PointerEvent) => {
      if ((e.target as HTMLElement | null)?.closest('button')) return;
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      wrap.setPointerCapture(e.pointerId);
      pinchDistance = currentPinchDistance();
    };

    const onPointerMove = (e: PointerEvent) => {
      const prev = pointers.get(e.pointerId);
      if (!prev) return;
      const dx = e.clientX - prev.x;
      const dy = e.clientY - prev.y;
      prev.x = e.clientX;
      prev.y = e.clientY;

      if (pointers.size >= 2) {
        const nextDist = currentPinchDistance();
        if (nextDist && pinchDistance && pinchDistance > 4) {
          targetZoom = clampZoom(targetZoom * (nextDist / pinchDistance));
          setHasDragged(true);
        }
        pinchDistance = nextDist;
        return;
      }

      if (Math.abs(dx) + Math.abs(dy) > 3) setHasDragged(true);
      targetYaw -= dx * 0.007;
      targetPitch = Math.max(-0.28, Math.min(0.55, targetPitch + dy * 0.005));
    };

    const onPointerUp = (e: PointerEvent) => {
      if (!pointers.has(e.pointerId)) return;
      pointers.delete(e.pointerId);
      try {
        wrap.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore if already released
      }
      pinchDistance = currentPinchDistance();
    };

    // Mouse wheel / trackpad zoom (direct in full-screen view; Ctrl/Cmd+wheel when embedded in a page)
    const onWheel = (e: WheelEvent) => {
      if (!wheelZoomRef.current && !e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const clampedDelta = Math.max(-180, Math.min(180, e.deltaY));
      targetZoom = clampZoom(targetZoom * Math.exp(-clampedDelta * 0.0018));
      setHasDragged(true);
    };

    // Double-click smoothly resets zoom & orbit to the default framing
    const onDoubleClick = (e: MouseEvent) => {
      if ((e.target as HTMLElement | null)?.closest('button')) return;
      targetZoom = 1;
      targetYaw = 0.15;
      targetPitch = 0.06;
    };

    wrap.addEventListener('pointerdown', onPointerDown);
    wrap.addEventListener('pointermove', onPointerMove);
    wrap.addEventListener('pointerup', onPointerUp);
    wrap.addEventListener('pointercancel', onPointerUp);
    wrap.addEventListener('wheel', onWheel, { passive: false });
    wrap.addEventListener('dblclick', onDoubleClick);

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
      zoom += calm ? targetZoom - zoom : (targetZoom - zoom) * Math.min(1, dt * 8);

      controller.renderFrame({
        openProgress,
        time,
        dt,
        orbitYaw,
        orbitPitch,
        zoom,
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
      wrap.removeEventListener('wheel', onWheel);
      wrap.removeEventListener('dblclick', onDoubleClick);
      controller.dispose();
    };
  }, [quality.antialias, quality.dpr, quality.tier, distanceScale, lookAtY, treeScale, showParkGround]);

  // Sync optional external open/close, replay & zoom controls (used by full-screen park shrine view)
  const openMountedRef = useRef(false);
  useEffect(() => {
    if (open === undefined) return;
    if (!openMountedRef.current) {
      openMountedRef.current = true;
      return;
    }
    setIsOpen(open);
    controlsRef.current?.setTargetOpen(open);
  }, [open]);

  useEffect(() => {
    if (replaySignal > 0) controlsRef.current?.replay();
  }, [replaySignal]);

  useEffect(() => {
    if (zoomCommand) controlsRef.current?.zoomBy(zoomCommand.dir);
  }, [zoomCommand]);

  // Update portrait & plaque dynamically if memorial props update without tearing down WebGL
  useEffect(() => {
    controlsRef.current?.updatePortrait(photoUrl, fallbackPortraitUrl);
  }, [photoUrl, fallbackPortraitUrl]);

  useEffect(() => {
    controlsRef.current?.updatePlaque(name, subtitle);
  }, [name, subtitle]);

  useEffect(() => {
    controlsRef.current?.setSafeInsets(safeInsets);
  }, [safeInsets]);

  // Trigger celebratory bursts when user clicks Light / Sampaguita / Favourite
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
      {!hideControls && (
        <>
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
          <div className="lantern-stage-zoom" role="group" aria-label={`${zoomOutLabel} / ${zoomInLabel}`}>
            <button
              type="button"
              className="lantern-hud-btn icon"
              onClick={() => controlsRef.current?.zoomBy(-1)}
              aria-label={zoomOutLabel}
              title={zoomOutLabel}
            >
              <span aria-hidden="true">−</span>
            </button>
            <button
              type="button"
              className="lantern-hud-btn icon"
              onClick={() => controlsRef.current?.zoomBy(1)}
              aria-label={zoomInLabel}
              title={zoomInLabel}
            >
              <span aria-hidden="true">+</span>
            </button>
          </div>
        </>
      )}
      {!hideHint && !hasDragged && <span className="lantern-stage-hint" aria-hidden="true">{dragHint}</span>}
    </div>
  );
}
