import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { dropCloseup, openCloseup, type CloseupHolder, type CloseupPet } from '../park/closeup.ts';
import { CLOSEUP_PITCH, CLOSEUP_YAW } from '../park/lantern-flight.ts';
import type { LanternBack } from '../park/lantern-words.ts';
import type { Quality } from '../park/quality.ts';
import { createRisingBellScene, type RisingBellSceneController } from '../park/rising-bell-scene.ts';

const MIN_ZOOM = 0.48;
const MAX_ZOOM = 1.85;
const ZOOM_STEP = 1.22;
/** Seconds the light takes to wake, and to sink again on the way out. */
const WAKE_SECONDS = 3.2;
const SLEEP_SECONDS = 0.42;
/** Seconds the lantern turns to bring the next pet round. */
const CHANGE_SECONDS = 0.8;
const HALF_TURN = Math.PI;
/** A step closer while the words are in front, to read them. */
const READING_ZOOM = 1.3;
/** Edge-on to the camera: neither the photo nor the words can be seen. */
const EDGE_ON = CLOSEUP_YAW + Math.PI / 2;
/** Longest wait for the photo and shaders before drawing without them. */
const READY_LIMIT = 900;

const clampZoom = (z: number): number => Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, z));

export interface MemorialLanternStageProps {
  /** The park's own close-up scene, shown here and left as it is afterwards. Without it, the stage builds one of its own. */
  shared?: CloseupHolder;
  /** Whose lantern this is. When it changes, the lantern turns and comes round as the new pet's. */
  petKey?: string;
  name: string;
  subtitle: string;
  /** What is written on the back of the lantern. */
  back: LanternBack;
  photoUrl: string | null;
  fallbackPortraitUrl: string;
  quality: Quality;
  reducedMotion: boolean;
  flareAt: number;
  sampaguitaAt: number;
  favouriteAt: number;
  lightsCount: number;
  sampaguitaCount: number;
  ariaLabel: string;
  replayLabel: string;
  turnLabel: string;
  photoViewLabel: string;
  dragHint: string;
  zoomInLabel?: string;
  zoomOutLabel?: string;
  hideControls?: boolean;
  hideHint?: boolean;
  /** When true, plain mouse-wheel / trackpad scroll zooms directly (ideal for full-screen view). */
  wheelZoom?: boolean;
  /** Whether the light may wake. Given as false at first, it waits; left out, it wakes by itself. */
  awake?: boolean;
  /** Get everything ready, but draw nothing yet. */
  hold?: boolean;
  /** Let the light sink and turn back to the starting view, ready to fade into the park. */
  leaving?: boolean;
  /** The first picture is drawn, photo included. */
  onReady?: () => void;
  replaySignal?: number;
  /** Goes up by one for each half turn, between the photo and the words. */
  turnSignal?: number;
  zoomCommand?: { dir: -1 | 0 | 1; at: number } | null;
  safeInsets?: { top: number; bottom: number };
  onFallback: () => void;
  onShowPhoto: () => void;
}

export default function MemorialLanternStage({
  shared,
  petKey = '',
  name,
  subtitle,
  back: givenBack,
  photoUrl,
  fallbackPortraitUrl,
  quality,
  reducedMotion,
  flareAt,
  sampaguitaAt,
  favouriteAt,
  lightsCount,
  sampaguitaCount,
  ariaLabel,
  replayLabel,
  turnLabel,
  photoViewLabel,
  dragHint,
  zoomInLabel = 'Zoom in',
  zoomOutLabel = 'Zoom out',
  hideControls = false,
  hideHint = false,
  wheelZoom = false,
  awake,
  hold = false,
  leaving = false,
  onReady,
  replaySignal = 0,
  turnSignal = 0,
  zoomCommand = null,
  safeInsets,
  onFallback,
  onShowPhoto,
}: MemorialLanternStageProps) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [hasDragged, setHasDragged] = useState(false);

  // Imperative bridge so React buttons and offering triggers smoothly drive the Three.js loop
  const controlsRef = useRef<{
    setAwake: (awake: boolean) => void;
    turnOver: () => void;
    replay: () => void;
    zoomBy: (dir: -1 | 0 | 1) => void;
    burst: (kind: 'firefly' | 'sampaguita' | 'favourite') => void;
    leave: () => void;
    setPet: (pet: CloseupPet) => void;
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

  const onReadyRef = useRef(onReady);
  onReadyRef.current = onReady;

  // Made anew by the page each time it draws; a new one only counts when something in it changed.
  const backText = JSON.stringify(givenBack);
  const back = useMemo(() => JSON.parse(backText) as LanternBack, [backText]);

  const holdRef = useRef(hold);
  holdRef.current = hold;

  const awakeRef = useRef(awake);
  awakeRef.current = awake;

  useEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    const pet: CloseupPet = { key: petKey, photoUrl, fallback: fallbackPortraitUrl, name, subtitle, back, lights: lightsCount, sampaguita: sampaguitaCount };

    let canvas: HTMLCanvasElement;
    let controller: RisingBellSceneController;
    let ready: Promise<unknown>;
    try {
      if (shared) {
        ({ canvas, controller } = openCloseup(shared, pet, quality));
        wrap.prepend(canvas);
        ready = controller.updatePortrait(pet.photoUrl, pet.fallback);
        controller.updatePlaque(pet.name, pet.subtitle);
        controller.updateBack(pet.back);
        controller.setOfferings(pet.lights, pet.sampaguita);
        // Straight to these controls' heights, not gliding from the last lantern's.
        controller.setSafeInsets(undefined);
        controller.setSafeInsets(safeInsetsRef.current);
      } else {
        canvas = canvasRef.current!;
        controller = createRisingBellScene({
          canvas,
          name,
          subtitle,
          back,
          photoUrl,
          fallbackPortraitUrl,
          lightsCount,
          sampaguitaCount,
          antialias: quality.antialias,
          dpr: quality.dpr,
          highQuality: quality.tier === 'high',
          safeInsets: safeInsetsRef.current,
        });
        ready = controller.ready;
      }
    } catch {
      onFallbackRef.current();
      return;
    }

    const handleContextLost = (event: Event) => {
      event.preventDefault();
      if (shared) dropCloseup(shared);
      onFallbackRef.current();
    };
    canvas.addEventListener('webglcontextlost', handleContextLost, false);

    // The light: asleep at first, then waking at an even pace (at once with reduced motion).
    const held = awakeRef.current === false;
    let wake = reducedMotionRef.current && !held ? 1 : 0;
    let targetWake = wake;
    let wakeTimer: number | null = null;
    const wakeIn = (ms: number) => {
      if (wakeTimer !== null) window.clearTimeout(wakeTimer);
      wakeTimer = window.setTimeout(() => {
        wakeTimer = null;
        targetWake = 1;
      }, ms);
    };
    const stopWakeTimer = () => {
      if (wakeTimer !== null) window.clearTimeout(wakeTimer);
      wakeTimer = null;
    };
    if (!reducedMotionRef.current && !held) wakeIn(280);

    // The turn on its string, a little springy, coming to rest on the photo or on the words.
    let spin = 0;
    let spinSpeed = 0;
    let restSpin = 0;
    let dragging = false;
    const nearestFace = (angle: number) => Math.round(angle / HALF_TURN) * HALF_TURN;
    const nearestFront = (angle: number) => Math.round(angle / (2 * HALF_TURN)) * 2 * HALF_TURN;

    let orbitPitch = CLOSEUP_PITCH;
    let targetPitch = CLOSEUP_PITCH;
    /** Back to the photo by the shortest way round, however often the lantern was spun. */
    const recentre = () => {
      targetZoom = 1;
      restSpin = nearestFront(spin);
      targetPitch = CLOSEUP_PITCH;
    };

    // Changing the pet: the lantern turns away until it is edge-on, becomes the other pet's, and
    // comes round to its photo. Its two halves look the same edge-on, so the change is not seen.
    let shown = pet;
    let nextPet: CloseupPet | null = null;
    let change: { from: number; age: number } | null = null;
    const show = (pet: CloseupPet) => {
      if (pet.photoUrl !== shown.photoUrl || pet.fallback !== shown.fallback) void controller.updatePortrait(pet.photoUrl, pet.fallback);
      if (pet.name !== shown.name || pet.subtitle !== shown.subtitle) controller.updatePlaque(pet.name, pet.subtitle);
      if (pet.back !== shown.back) controller.updateBack(pet.back);
      if (pet.lights !== shown.lights || pet.sampaguita !== shown.sampaguita) controller.setOfferings(pet.lights, pet.sampaguita);
      shown = pet;
    };
    let zoom = 1;
    let targetZoom = 1;
    const comeToRest = (at: number) => {
      const wasWords = Math.round(restSpin / HALF_TURN) % 2 !== 0;
      restSpin = at;
      const isWords = Math.round(at / HALF_TURN) % 2 !== 0;
      if (isWords && !wasWords && targetZoom === 1) targetZoom = READING_ZOOM;
      if (!isWords && wasWords && targetZoom === READING_ZOOM) targetZoom = 1;
    };

    controlsRef.current = {
      setAwake(next) {
        stopWakeTimer();
        targetWake = next ? 1 : 0;
        if (reducedMotionRef.current) wake = targetWake;
      },
      turnOver() {
        if (change) return;
        comeToRest(nearestFace(restSpin) + HALF_TURN);
      },
      leave() {
        stopWakeTimer();
        targetWake = 0;
        dragging = false;
        recentre();
      },
      setPet(pet) {
        if (pet.key === shown.key && !nextPet) {
          show(pet);
        } else if (reducedMotionRef.current) {
          recentre();
          show(pet);
        } else {
          recentre();
          nextPet = pet;
          // Already coming round as the one before: turn away once more.
          if (!change || change.age >= 0.5) change = { from: spin, age: 0 };
          // In the browser's cache by the time the lantern is edge-on.
          const ahead = new Image();
          if (pet.photoUrl) ahead.crossOrigin = 'anonymous';
          ahead.src = pet.photoUrl ?? pet.fallback;
        }
      },
      replay() {
        wake = 0;
        targetWake = 0;
        recentre();
        wakeIn(200);
      },
      zoomBy(dir: -1 | 0 | 1) {
        if (dir === 0) targetZoom = 1;
        else if (dir > 0) targetZoom = clampZoom(targetZoom * ZOOM_STEP);
        else targetZoom = clampZoom(targetZoom / ZOOM_STEP);
        if (reducedMotionRef.current) zoom = targetZoom;
      },
      burst: (kind) => controller.spawnBurst(kind, reducedMotionRef.current),
      setSafeInsets: (insets) => controller.setSafeInsets(insets),
    };

    // Smooth 360° drag-to-orbit + two-finger pinch-to-zoom
    const pointers = new Map<number, { x: number; y: number }>();
    let pinchDistance: number | null = null;
    /** How far this drag has turned the lantern, not yet shown. */
    let dragged = 0;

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
      dragging = true;
      dragged = 0;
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
      dragged += dx * 0.009;
      targetPitch = Math.max(-0.28, Math.min(0.55, targetPitch + dy * 0.005));
    };

    const onPointerUp = (e: PointerEvent) => {
      if (!pointers.has(e.pointerId)) return;
      pointers.delete(e.pointerId);
      if (pointers.size === 0) {
        dragging = false;
        // On to whichever side it is swinging to.
        if (!change) comeToRest(nearestFace(spin + dragged + spinSpeed * 0.28));
      }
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

    // Double-click smoothly goes back to the photo at the default zoom
    const onDoubleClick = (e: MouseEvent) => {
      if ((e.target as HTMLElement | null)?.closest('button')) return;
      recentre();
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
    let live = true;
    // Drawn off-screen first only when somebody waits for it; a page's own lantern just starts.
    let prepared = !onReadyRef.current;
    let drawn = 0;
    if (!prepared) {
      const limit = new Promise<void>((resolve) => window.setTimeout(resolve, READY_LIMIT));
      void Promise.race([Promise.all([ready, controller.warmUp()]), limit]).then(() => {
        prepared = true;
      });
    }

    const tick = () => {
      rafId = requestAnimationFrame(tick);
      if (document.hidden || !inView || holdRef.current || !prepared) {
        clock.getDelta();
        return;
      }

      const dt = Math.min(clock.getDelta(), 0.05);
      const time = clock.elapsedTime;
      const calm = reducedMotionRef.current;

      const toWake = targetWake - wake;
      wake += calm ? toWake : Math.max(-dt / SLEEP_SECONDS, Math.min(dt / WAKE_SECONDS, toWake));

      if (change) {
        change.age += dt / CHANGE_SECONDS;
        dragged = 0;
        spinSpeed = 0;
        if (change.age >= 0.5 && nextPet) {
          show(nextPet);
          nextPet = null;
        }
        const k = Math.min(1, change.age);
        if (k < 0.5) {
          // Away to the nearest edge-on ahead.
          const edge = EDGE_ON + Math.ceil((change.from - EDGE_ON) / HALF_TURN + 0.15) * HALF_TURN;
          spin = change.from + (edge - change.from) * (1 - Math.cos(k * Math.PI));
        } else {
          spin = (EDGE_ON - HALF_TURN) * (1 - Math.sin((k - 0.5) * Math.PI));
        }
        if (k >= 1) change = null;
        restSpin = 0;
      } else if (dragging) {
        const step = dragged * (calm ? 1 : Math.min(1, dt * 22));
        dragged -= step;
        spin += step;
        if (dt > 0) spinSpeed += (step / dt - spinSpeed) * Math.min(1, dt * 14);
      } else if (calm) {
        spin = restSpin;
        spinSpeed = 0;
      } else {
        // Leaving, it must be back at the photo before the park shows through.
        const [pull, drag] = targetWake === 0 ? [190, 26] : [17, 4.9];
        for (let i = 0; i < 4; i++) {
          spinSpeed += (pull * (restSpin - spin) - drag * spinSpeed) * (dt / 4);
          spin += spinSpeed * (dt / 4);
        }
      }

      orbitPitch += (targetPitch - orbitPitch) * Math.min(1, dt * 7);
      zoom += calm ? targetZoom - zoom : (targetZoom - zoom) * Math.min(1, dt * 8);

      controller.renderFrame({
        wake,
        spin,
        time,
        dt,
        orbitYaw: CLOSEUP_YAW,
        orbitPitch,
        zoom,
        calm,
      });
      // The second frame is on screen by the time a third would start.
      if (drawn < 2 && ++drawn === 2) requestAnimationFrame(() => live && onReadyRef.current?.());
    };

    rafId = requestAnimationFrame(tick);

    return () => {
      live = false;
      controlsRef.current = null;
      stopWakeTimer();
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
      if (shared) canvas.remove();
      else controller.dispose();
    };
  }, [quality.antialias, quality.dpr, quality.tier, shared]);

  // Sync optional external wake, turn, replay & zoom controls (used by full-screen park shrine view)
  const awakeMountedRef = useRef(false);
  useEffect(() => {
    if (awake === undefined) return;
    if (!awakeMountedRef.current) {
      awakeMountedRef.current = true;
      return;
    }
    controlsRef.current?.setAwake(awake);
  }, [awake]);

  useEffect(() => {
    if (turnSignal > 0) controlsRef.current?.turnOver();
  }, [turnSignal]);

  useEffect(() => {
    if (replaySignal > 0) controlsRef.current?.replay();
  }, [replaySignal]);

  useEffect(() => {
    if (zoomCommand) controlsRef.current?.zoomBy(zoomCommand.dir);
  }, [zoomCommand]);

  // A better photo, new offerings or the family's words for the same pet, or another pet altogether
  useEffect(() => {
    controlsRef.current?.setPet({
      key: petKey,
      photoUrl,
      fallback: fallbackPortraitUrl,
      name,
      subtitle,
      back,
      lights: lightsCount,
      sampaguita: sampaguitaCount,
    });
  }, [petKey, photoUrl, fallbackPortraitUrl, name, subtitle, back, lightsCount, sampaguitaCount]);

  useEffect(() => {
    if (leaving) controlsRef.current?.leave();
  }, [leaving]);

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

  const replay = () => {
    controlsRef.current?.replay();
  };

  return (
    <div ref={wrapRef} className="lantern-stage" role="region" aria-label={ariaLabel}>
      {shared ? null : <canvas ref={canvasRef} className="lantern-stage-canvas" />}
      {!hideControls && (
        <>
          <div className="lantern-stage-controls">
            <button type="button" className="lantern-hud-btn" onClick={replay} aria-label={replayLabel} title={replayLabel}>
              <span aria-hidden="true">↻</span>
              <span>{replayLabel}</span>
            </button>
            <button type="button" className="lantern-hud-btn" onClick={() => controlsRef.current?.turnOver()}>
              {turnLabel}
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
