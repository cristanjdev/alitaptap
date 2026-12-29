import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import type { Favourite } from '../../shared/types.ts';
import { dropCloseup, openCloseup, type CloseupHolder, type CloseupPet } from '../park/closeup.ts';
import { CLOSEUP_PITCH, CLOSEUP_YAW, glide, NEARING, type Glide, type Insets } from '../park/lantern-flight.ts';
import type { LanternRow } from '../park/lantern-flight.ts';
import type { LanternBack } from '../park/lantern-words.ts';
import type { Quality } from '../park/quality.ts';
import { createRisingBellScene, type Aim, type DoorWish, type RisingBellSceneController } from '../park/rising-bell-scene.ts';

const MIN_ZOOM = 0.48;
const MAX_ZOOM = 1.85;
const ZOOM_STEP = 1.22;
/** Seconds the light takes to wake, and to sink again on the way out. */
const WAKE_SECONDS = 4.2;
const SLEEP_SECONDS = 0.42;
/** Played again, the light goes out slowly first. */
const DIM_SECONDS = 0.9;
/** How long the lantern stays open by itself, to show the gift that fell in. */
const SHOW_GIFT = 2.4;
/** The door is far enough open for a gift to come in. */
const DOOR_CLEAR = 0.6;
/** Seconds the lantern turns to bring the next pet round. */
const CHANGE_SECONDS = 0.8;
const HALF_TURN = Math.PI;
/** A step closer while the words are in front, to read them. */
const READING_ZOOM = 1.3;
/** From here the lantern reaches over what stands beside it. It has to go back a little further to leave. */
const NEAR_ZOOM = 1.15;
const FAR_ZOOM = 1.09;
/** Edge-on to the camera: neither the photo nor the words can be seen. */
const EDGE_ON = CLOSEUP_YAW + Math.PI / 2;
/** The door opens once the photo is this nearly in front. */
const FACING = 0.4;
/** A press that moved less than this (px), and was shorter than this (ms), is a tap. */
const TAP_MOVE = 7;
const TAP_MS = 600;
/** Resting on the lantern this long unlatches the door a little. */
const AJAR_AFTER = 0.14;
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
  /** What today is for the pet, on boards under the name. */
  days?: readonly string[];
  /** The little lanterns that spell it, and where they hang. */
  rows?: LanternRow[] | null;
  photoUrl: string | null;
  fallbackPortraitUrl: string;
  quality: Quality;
  reducedMotion: boolean;
  flareAt: number;
  sampaguitaAt: number;
  favouriteAt: number;
  lightsCount: number;
  sampaguitaCount: number;
  /** How many favourite things are inside, and what they are. */
  favouriteCount?: number;
  favouriteThing?: Favourite | null;
  /** Whether the lantern's door is open. Left out, it has no door that opens. */
  open?: boolean;
  /** The lantern was pressed, to open or close it. */
  onOpen?: (open: boolean) => void;
  openLabel?: string;
  closeLabel?: string;
  ariaLabel: string;
  replayLabel: string;
  turnLabel: string;
  photoViewLabel?: string;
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
  safeInsets?: Insets;
  onFallback: () => void;
  /** Without it there is no Photo button. */
  onShowPhoto?: () => void;
  /** The lantern has come so near that it reaches past its usual place, or has gone back. */
  onNear?: (near: boolean) => void;
}

export default function MemorialLanternStage({
  shared,
  petKey = '',
  name,
  subtitle,
  back: givenBack,
  days: givenDays,
  rows = null,
  photoUrl,
  fallbackPortraitUrl,
  quality,
  reducedMotion,
  flareAt,
  sampaguitaAt,
  favouriteAt,
  lightsCount,
  sampaguitaCount,
  favouriteCount = 0,
  favouriteThing = null,
  open,
  onOpen,
  openLabel = '',
  closeLabel = '',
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
  onNear,
}: MemorialLanternStageProps) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wordRef = useRef<HTMLButtonElement>(null);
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
    setSafeInsets: (insets: Insets | undefined) => void;
    setRows: (rows: LanternRow[] | null) => void;
    faceFront: () => void;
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
  const onNearRef = useRef(onNear);
  onNearRef.current = onNear;
  const openRef = useRef(open);
  openRef.current = open;
  const onOpenRef = useRef(onOpen);
  onOpenRef.current = onOpen;
  const rowsRef = useRef(rows);
  rowsRef.current = rows;

  // Made anew by the page each time it draws; a new one only counts when something in it changed.
  const backText = JSON.stringify(givenBack);
  const back = useMemo(() => JSON.parse(backText) as LanternBack, [backText]);

  const daysText = JSON.stringify(givenDays ?? []);
  const days = useMemo(() => JSON.parse(daysText) as string[], [daysText]);

  const holdRef = useRef(hold);
  holdRef.current = hold;

  const awakeRef = useRef(awake);
  awakeRef.current = awake;

  useEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    const pet: CloseupPet = { key: petKey, photoUrl, fallback: fallbackPortraitUrl, name, subtitle, back, lights: lightsCount, sampaguita: sampaguitaCount, favourite: favouriteCount, thing: favouriteThing, days };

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
        controller.updateDays(days);
        controller.setOfferings(pet.lights, pet.sampaguita);
        controller.setGifts(pet.lights, pet.sampaguita, pet.favourite, pet.thing);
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
    /** Going out, to wake again. */
    let again = false;
    /** The door has opened by itself for a gift: whether it is in, and for how long. */
    let giving: { fell: boolean; age: number } | null = null;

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
      controller.updateDays(pet.days ?? []);
      if (pet.lights !== shown.lights || pet.sampaguita !== shown.sampaguita) controller.setOfferings(pet.lights, pet.sampaguita);
      controller.setGifts(pet.lights, pet.sampaguita, pet.favourite, pet.thing);
      shown = pet;
    };
    const zoom: Glide = { at: 1, speed: 0 };
    let targetZoom = 1;
    let near = false;
    /** Turn to the words as soon as the door has closed. */
    let turnAfter = false;
    let leavingNow = false;
    /** Where a mouse rests on the lantern, what it is on, and for how long. */
    let pointer: { x: number; y: number } | null = null;
    let aim: Aim = null;
    let aimed = 0;
    let press: { x: number; y: number; at: number; moved: boolean } | null = null;
    let toggledAt = 0;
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
        again = false;
        targetWake = next ? 1 : 0;
        if (reducedMotionRef.current) wake = targetWake;
      },
      faceFront() {
        if (!change) comeToRest(nearestFront(spin));
      },
      turnOver() {
        if (change) return;
        if (openRef.current) {
          // It closes first, then turns.
          turnAfter = true;
          onOpenRef.current?.(false);
          return;
        }
        comeToRest(nearestFace(restSpin) + HALF_TURN);
      },
      leave() {
        leavingNow = true;
        turnAfter = false;
        again = false;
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
        recentre();
        if (reducedMotionRef.current) return;
        stopWakeTimer();
        targetWake = 0;
        again = true;
      },
      zoomBy(dir: -1 | 0 | 1) {
        if (dir === 0) targetZoom = 1;
        else if (dir > 0) targetZoom = clampZoom(targetZoom * ZOOM_STEP);
        else targetZoom = clampZoom(targetZoom / ZOOM_STEP);
        if (reducedMotionRef.current) Object.assign(zoom, { at: targetZoom, speed: 0 });
      },
      burst(kind) {
        const shut = openRef.current === false && controller.doorShare() < DOOR_CLEAR;
        if (kind !== 'favourite' || !shut || reducedMotionRef.current || change || leavingNow || targetWake === 0) {
          controller.spawnBurst(kind, reducedMotionRef.current);
          return;
        }
        // It belongs inside, so the lantern opens for it, shows it, and closes again.
        comeToRest(nearestFront(spin));
        targetZoom = 1;
        controller.holdGift();
        giving = { fell: false, age: 0 };
      },
      setSafeInsets: (insets) => controller.setSafeInsets(insets),
      setRows: (next) => controller.setRows(next),
    };
    controller.setRows(rowsRef.current);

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
      press = pointers.size === 0 && e.button === 0 ? { x: e.clientX, y: e.clientY, at: e.timeStamp, moved: false } : null;
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      dragging = true;
      dragged = 0;
      wrap.setPointerCapture(e.pointerId);
      pinchDistance = currentPinchDistance();
    };

    const pointAt = (e: PointerEvent) => {
      const box = wrap.getBoundingClientRect();
      return { x: e.clientX - box.left, y: e.clientY - box.top };
    };
    const onPointerLeave = () => {
      pointer = null;
    };
    /** A tap opens the lantern, or closes it. */
    const onTap = (e: PointerEvent) => {
      if (openRef.current === undefined || leavingNow || change || e.timeStamp - toggledAt < 380) return;
      const { x, y } = pointAt(e);
      if (!controller.aimAt(x, y)) return;
      // The words are in front: the photo first.
      if (!openRef.current && Math.round(restSpin / HALF_TURN) % 2 !== 0) return;
      toggledAt = e.timeStamp;
      if (giving) {
        // Tapped while it shows the gift: it closes at once.
        if (giving.fell) giving = null;
        return;
      }
      onOpenRef.current?.(!openRef.current);
    };

    const onPointerMove = (e: PointerEvent) => {
      if (e.pointerType === 'mouse') pointer = pointAt(e);
      if (press && Math.hypot(e.clientX - press.x, e.clientY - press.y) > TAP_MOVE) press.moved = true;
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
        // On to whichever side it is swinging to; open, always back to the front.
        const to = spin + dragged + spinSpeed * 0.28;
        if (!change) comeToRest(openRef.current ? nearestFront(to) : nearestFace(to));
        if (press && !press.moved && e.type === 'pointerup' && e.timeStamp - press.at < TAP_MS) onTap(e);
      }
      press = null;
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
    wrap.addEventListener('pointerleave', onPointerLeave);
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
      wake += calm ? toWake : Math.max(-dt / (again ? DIM_SECONDS : SLEEP_SECONDS), Math.min(dt / WAKE_SECONDS, toWake));
      if (again && wake === 0) {
        again = false;
        wakeIn(260);
      }

      // The door shuts before the lantern turns away or sinks back into the park.
      const share = controller.doorShare();
      if (turnAfter && !openRef.current && share < 0.02) {
        turnAfter = false;
        comeToRest(nearestFace(restSpin) + HALF_TURN);
      }
      if (change && change.age === 0 && share > 0.03) {
        dragged = 0;
        spinSpeed = 0;
        change.from = spin;
      } else if (change) {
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
      if (near !== targetZoom > (near ? FAR_ZOOM : NEAR_ZOOM)) {
        near = !near;
        onNearRef.current?.(near);
      }
      if (calm) Object.assign(zoom, { at: targetZoom, speed: 0 });
      else glide(zoom, targetZoom, NEARING, dt);

      const inFront = Math.abs(spin - nearestFront(spin)) < FACING;
      let door: DoorWish = 'shut';
      if (openRef.current !== undefined) {
        aim = pointer && !leavingNow && !change ? controller.aimAt(pointer.x, pointer.y) : null;
        aimed = aim && !dragging ? aimed + dt : 0;
        if (giving && (leavingNow || change || openRef.current)) {
          controller.letFall();
          giving = null;
        }
        if (giving) {
          if (!giving.fell && share > DOOR_CLEAR) {
            giving.fell = true;
            controller.letFall();
          } else if (giving.fell && (giving.age += dt) > SHOW_GIFT) giving = null;
        }
        if (leavingNow || change) door = 'shut';
        else if (openRef.current || giving) door = inFront || share > 0.1 ? 'open' : 'shut';
        else if (aimed > AJAR_AFTER && inFront && wake > 0.6) door = 'ajar';
        const cursor = aim && (openRef.current || inFront) ? 'pointer' : '';
        if (wrap.style.cursor !== cursor) wrap.style.cursor = cursor;
      }

      controller.renderFrame({
        door,
        hurry: leavingNow || change !== null,
        wake,
        spin,
        time,
        dt,
        orbitYaw: CLOSEUP_YAW,
        orbitPitch,
        zoom: zoom.at,
        calm,
      });
      const spot = openRef.current === undefined ? null : controller.wordSpot();
      if (spot && wordRef.current) {
        wordRef.current.style.transform = `translate(${spot[0].toFixed(1)}px, ${spot[1].toFixed(1)}px) translate(-50%, 0)`;
        // Not over what is inside, while that is looked at.
        const shows = aimed > AJAR_AFTER && (openRef.current ? aim !== 'inside' : inFront && wake > 0.6);
        wordRef.current.classList.toggle('shown', shows);
      }
      // The second frame is on screen by the time a third would start.
      if (drawn < 2 && ++drawn === 2) requestAnimationFrame(() => live && onReadyRef.current?.());
    };

    rafId = requestAnimationFrame(tick);

    return () => {
      live = false;
      controlsRef.current = null;
      if (near) onNearRef.current?.(false);
      stopWakeTimer();
      cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
      intersectionObserver?.disconnect();
      canvas.removeEventListener('webglcontextlost', handleContextLost);
      wrap.removeEventListener('pointerdown', onPointerDown);
      wrap.removeEventListener('pointermove', onPointerMove);
      wrap.removeEventListener('pointerup', onPointerUp);
      wrap.removeEventListener('pointercancel', onPointerUp);
      wrap.removeEventListener('pointerleave', onPointerLeave);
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
      favourite: favouriteCount,
      thing: favouriteThing,
      days,
    });
  }, [petKey, photoUrl, fallbackPortraitUrl, name, subtitle, back, days, lightsCount, sampaguitaCount, favouriteCount, favouriteThing]);

  // To the photo first, if the words are in front
  useEffect(() => {
    if (open) controlsRef.current?.faceFront();
  }, [open]);

  useEffect(() => {
    if (leaving) controlsRef.current?.leave();
  }, [leaving]);

  useEffect(() => {
    controlsRef.current?.setSafeInsets(safeInsets);
  }, [safeInsets]);

  useEffect(() => {
    controlsRef.current?.setRows(rows);
  }, [rows]);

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
      {open !== undefined && (
        <button ref={wordRef} type="button" className="lantern-stage-word" aria-expanded={open} onClick={() => onOpen?.(!open)}>
          {open ? closeLabel : openLabel}
        </button>
      )}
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
            {onShowPhoto && (
              <button type="button" className="lantern-hud-btn" onClick={onShowPhoto}>
                {photoViewLabel}
              </button>
            )}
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
