import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import type { Lantern } from '../../shared/types.ts';
import {
  CAMERA_PIVOT_HEIGHT,
  DEFAULT_CAMERA_PITCH,
  JUMP_GRAVITY,
  JUMP_VELOCITY,
  MAX_CAMERA_DISTANCE,
  MAX_CAMERA_PITCH,
  MIN_CAMERA_DISTANCE,
  MIN_CAMERA_PITCH,
  RUN_SPEED,
  thirdPersonCamera,
  WALK_SPEED,
  type ParkController,
} from './controller.ts';
import {
  closeupDistance,
  closeupLens,
  closeupOffsetY,
  closeupPose,
  easeInOut,
  flightSeconds,
  flightShot,
  plainLens,
  poseInPark,
  shotOf,
  type Insets,
  type Shot,
} from './lantern-flight.ts';
import {
  BENCH_SEAT_HEIGHT,
  benchAtPoint,
  benchSeat,
  isWalkable,
  nearestBench,
  standingSpot,
  type ParkLayout,
  type Vec2,
} from './layout.ts';
import type { NavGrid } from './navgrid.ts';
import { LAMP_HEIGHT, treeAlong } from './touch.ts';

/**
 * Simple, responsive third-person camera and walking controls behind the visitor avatar:
 * - Mouse / trackpad: cursor stays visible. Click a lantern to select it, click the ground to
 *   walk there, drag with the left or right mouse button to orbit smoothly 360°, and scroll to zoom.
 *   What can be tapped (a lantern, the plaza lamp) brightens under the cursor.
 * - Tapping the lamp makes it flare and calls the fireflies in; tapping a tree makes it rustle.
 * - Keyboard: W A S D or arrow keys move relative to the camera, Shift walks briskly, Space jumps,
 *   and Q / E or Left / Right arrows turn the camera smoothly.
 * - Touch: swipe with one finger to orbit, pinch with two fingers to zoom, tap a lantern to
 *   select it, tap the ground to walk there, or use the thumb stick.
 * - Orbit angles and zoom damp in spherical coordinates so rapid turns stay at a steady radius
 *   around the avatar. Reduced motion moves in short steps and snaps turns.
 * - Selecting a lantern flies the camera to it (controller.flight), up to the exact view its
 *   close-up starts from, and back again when it closes.
 */

type Shot3 = [number, number, number];

const BASE_FOV = 62;
const RUN_FOV_BOOST = 5;
const KEY_TURN_SPEED = 2.0;
const AUTO_FOLLOW_SPEED = 0.78;
const AUTO_FOLLOW_DELAY = 1.25;
const AVATAR_TURN_SPEED = 8.8;
const LOOK_YAW_SPEED = 0.0052;
const LOOK_PITCH_SPEED = 0.0038;
const ZOOM_WHEEL_STEP = 0.0042;
const PINCH_ZOOM_STEP = 0.014;
const ARRIVAL_PITCH = -0.06;
const DRAG_THRESHOLD = 6;
const MAX_LOOK_DELTA_X = 160;
const MAX_LOOK_DELTA_Y = 120;
const LOOK_AHEAD = 0.28;
const JUMP_BUFFER = 0.12;
const NOTIFY_EVERY = 0.25;
const MOVE_KEYS = new Set([
  'KeyW',
  'KeyA',
  'KeyS',
  'KeyD',
  'KeyQ',
  'KeyE',
  'ShiftLeft',
  'ShiftRight',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
]);

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
const wrap = (angle: number) => Math.atan2(Math.sin(angle), Math.cos(angle));

function turnToward(current: number, target: number, maxStep: number): number {
  const diff = wrap(target - current);
  return Math.abs(diff) <= maxStep ? target : current + Math.sign(diff) * maxStep;
}

/** Yaw that looks from `from` toward `to`; yaw 0 looks north (-z). */
const yawToward = (from: Vec2, to: Vec2) => Math.atan2(-(to.x - from.x), -(to.z - from.z));

function isTyping(target: EventTarget | null): boolean {
  const element = target as HTMLElement | null;
  return !!element && (element.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(element.tagName));
}

function isInteractiveControl(target: EventTarget | null): boolean {
  const element = target as HTMLElement | null;
  if (!element || typeof element.closest !== 'function') return false;
  return !!element.closest('button, a, summary, [role="button"], [role="link"], [role="combobox"], [role="option"], [role="switch"]');
}

export function Player({
  controller,
  layout,
  nav,
  lanterns,
  focusSlug,
  reducedMotion,
  coarse,
  onSelect,
}: {
  controller: ParkController;
  layout: ParkLayout;
  nav: NavGrid;
  lanterns: readonly Lantern[];
  focusSlug: string | null;
  reducedMotion: boolean;
  coarse: boolean;
  onSelect: (slug: string | null) => void;
}) {
  const camera = useThree((state) => state.camera);
  const gl = useThree((state) => state.gl);
  const keys = useRef(new Set<string>());
  const route = useRef<Vec2[]>([]);
  const arrival = useRef<{ yaw: number; pitch: number } | null>(null);
  const manualLookCooldown = useRef(0);
  const draggingRef = useRef(false);
  const lookUnderMouse = useRef<() => void>(() => undefined);
  const stepTimer = useRef(0);
  const notifyTimer = useRef(0);
  const wasMoving = useRef(false);
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;

  // Desired spherical camera coordinates and smoothed pivot/velocity.
  const targetYaw = useRef(controller.player.yaw);
  const targetPitch = useRef(controller.player.pitch);
  const targetDistance = useRef(controller.player.distance);
  const pivot = useRef({ x: controller.player.x, y: CAMERA_PIVOT_HEIGHT, z: controller.player.z, ready: false });
  const vel = useRef({ x: 0, z: 0 });
  const jumpBuffer = useRef(0);
  const pendingSit = useRef<{ bench: number; seat: 0 | 1; side: -1 | 1 } | null>(null);
  const sitGoal = useRef<{ x: number; z: number; facing: number } | null>(null);
  // The flight to a lantern: which one, the controls' heights as they settle, and what is left
  // of the view it was turned from midway.
  const flown = useRef<{ slug: string | null; insets: Insets | null; seconds: number; shot: Shot | null; left: Shot | null }>({
    slug: null, insets: null, seconds: 0.7, shot: null, left: null,
  });
  const tools = useMemo(
    () => ({
      raycaster: new THREE.Raycaster(),
      ground: new THREE.Plane(new THREE.Vector3(0, 1, 0), 0),
      seatPlane: new THREE.Plane(new THREE.Vector3(0, 1, 0), -BENCH_SEAT_HEIGHT),
      hit: new THREE.Vector3(),
      v: new THREE.Vector3(),
      ndc: new THREE.Vector2(),
    }),
    [],
  );

  const slotOf = useMemo(() => new Map(lanterns.map((l) => [l.slug, l.slot])), [lanterns]);

  // Start beside the lantern we were sent to, or at the plaza, and snap the camera behind the avatar.
  useEffect(() => {
    const player = controller.player;
    const slot = focusSlug ? slotOf.get(focusSlug) : undefined;
    if (slot !== undefined && layout.spots[slot]) {
      const stand = nav.nearestOpen(standingSpot(layout, slot), 4) ?? layout.spawn;
      const heading = yawToward(stand, layout.spots[slot]!);
      player.x = stand.x;
      player.z = stand.z;
      player.facing = heading;
      player.yaw = heading;
      player.pitch = ARRIVAL_PITCH;
    } else {
      player.pitch = DEFAULT_CAMERA_PITCH;
    }
    player.y = 0;
    player.vy = 0;
    player.seated = null;
    jumpBuffer.current = 0;
    pendingSit.current = null;
    sitGoal.current = null;
    targetYaw.current = player.yaw;
    targetPitch.current = player.pitch;
    targetDistance.current = player.distance;
    pivot.current = { x: player.x, y: CAMERA_PIVOT_HEIGHT, z: player.z, ready: true };
    vel.current = { x: 0, z: 0 };
    const { position, target } = thirdPersonCamera(player);
    camera.position.set(...position);
    camera.lookAt(...target);
    controller.notify();
    // Only when the park or the requested lantern changes.
  }, [controller, layout, nav, slotOf, focusSlug, camera]);

  // Let the page ask us to walk, sit, stand, or jump.
  useEffect(() => {
    const enterSeat = (bench: number, seat: 0 | 1, side: -1 | 1): boolean => {
      const player = controller.player;
      const spot = benchSeat(layout, bench, seat, side);
      if (!spot) return false;
      route.current = [];
      arrival.current = null;
      pendingSit.current = null;
      vel.current = { x: 0, z: 0 };
      player.target = null;
      player.walking = false;
      player.y = 0;
      player.vy = 0;
      jumpBuffer.current = 0;
      player.seated = { bench, seat, side: spot.side };
      sitGoal.current = { x: spot.x, z: spot.z, facing: spot.facing };
      if (reducedMotion) {
        player.x = spot.x;
        player.z = spot.z;
        player.facing = spot.facing;
      }
      controller.notify();
      return true;
    };

    const standUp = (withJump = false): boolean => {
      const player = controller.player;
      if (!player.seated) return false;
      const spot = benchSeat(layout, player.seated.bench, player.seated.seat, player.seated.side);
      if (spot) {
        const landing = isWalkable(layout, spot.approach, 0.2) ? spot.approach : nav.nearestOpen(spot.approach, 1.5) ?? spot.approach;
        player.x = landing.x;
        player.z = landing.z;
        player.facing = spot.facing;
      }
      player.seated = null;
      sitGoal.current = null;
      pendingSit.current = null;
      vel.current = { x: 0, z: 0 };
      if (withJump) {
        player.vy = JUMP_VELOCITY;
        jumpBuffer.current = 0;
      }
      controller.notify();
      return true;
    };

    const walkTo = (target: Vec2, face?: { yaw: number; pitch: number }, keepPendingSit = false) => {
      const player = controller.player;
      if (!keepPendingSit) pendingSit.current = null;
      if (player.seated) standUp(false);
      const path = nav.findPath({ x: player.x, z: player.z }, target);
      if (!path || path.length === 0) return false;
      route.current = path;
      arrival.current = face ?? null;
      player.target = path[path.length - 1]!;
      controller.notify();
      return true;
    };

    controller.walkTo = (target) => walkTo(target);
    controller.walkToLantern = (slug) => {
      const slot = slotOf.get(slug);
      if (slot === undefined || !layout.spots[slot]) return false;
      const stand = standingSpot(layout, slot);
      return walkTo(stand, { yaw: yawToward(stand, layout.spots[slot]!), pitch: ARRIVAL_PITCH });
    };
    controller.sitAt = (bench, seat, preferredSide) => {
      const player = controller.player;
      const sideSource = preferredSide ?? (player.seated?.bench === bench ? player.seated.side : { x: player.x, z: player.z });
      const spot = benchSeat(layout, bench, seat, sideSource);
      if (!spot) return false;
      const nearEnough = player.seated?.bench === bench || Math.hypot(player.x - spot.x, player.z - spot.z) <= 2.15;
      if (nearEnough) return enterSeat(bench, seat, spot.side);
      pendingSit.current = { bench, seat, side: spot.side };
      const started = walkTo(spot.approach, undefined, true);
      if (!started) pendingSit.current = null;
      return started;
    };
    controller.standUp = standUp;
    controller.jump = () => {
      if (controller.player.seated) return standUp(true);
      jumpBuffer.current = JUMP_BUFFER;
      if (controller.player.y <= 0.001 && controller.player.vy <= 0) {
        controller.player.vy = JUMP_VELOCITY;
        jumpBuffer.current = 0;
        return true;
      }
      return false;
    };
  }, [controller, nav, layout, slotOf, reducedMotion]);

  // Drag-to-orbit, click/tap-to-select-or-walk, pinch/wheel zoom, and keyboard input.
  useEffect(() => {
    const element = gl.domElement;
    element.tabIndex = 0;
    const active = new Map<number, { x: number; y: number }>();
    const drag = { id: -1, button: 0, startX: 0, startY: 0, lastX: 0, lastY: 0, dragging: false, downAt: 0 };
    let pinching = false;
    let lastPinchGap = 0;
    let lastInputKeyboard = false;

    const pinchGap = (): number => {
      const [a, b] = active.values();
      return a && b ? Math.hypot(b.x - a.x, b.y - a.y) : 0;
    };

    const setDragging = (value: boolean) => {
      draggingRef.current = value;
      if (value) element.dataset.dragging = 'true';
      else delete element.dataset.dragging;
    };

    /** The lantern or the lamp at a place on the canvas, within a finger's or cursor's reach. */
    const lightAt = (px: number, py: number, width: number, height: number): { lantern: string | null; lamp: boolean } => {
      const reach = coarse ? 56 : 44;
      const zoom = height / 2 / Math.tan((((camera as THREE.PerspectiveCamera).fov / 2) * Math.PI) / 180);
      let lantern: string | null = null;
      let lamp = false;
      let best = 1;
      const consider = (x: number, y: number, z: number, size: number): boolean => {
        const away = tools.v.set(x, y, z).distanceTo(camera.position);
        if (away > 52) return false;
        tools.v.project(camera);
        if (tools.v.z < -1 || tools.v.z > 1) return false;
        const miss = Math.hypot(((tools.v.x + 1) / 2) * width - px, ((1 - tools.v.y) / 2) * height - py);
        // Up close a lantern is bigger than a fingertip: all of it counts.
        const share = miss / Math.max(reach, (size * zoom) / away);
        if (share >= best) return false;
        best = share;
        return true;
      };
      for (const item of lanterns) {
        const spot = layout.spots[item.slot];
        if (spot && consider(spot.x, spot.y, spot.z, 0.38)) lantern = item.slug;
      }
      if (consider(0, LAMP_HEIGHT, 0, 0.4)) {
        lamp = true;
        lantern = null;
      }
      return { lantern, lamp };
    };

    // Looked up again as the view moves, not only when the mouse does.
    let mouse: { x: number; y: number } | null = null;
    lookUnderMouse.current = () => {
      const { touch, flight } = controller;
      const rect = element.getBoundingClientRect();
      const found =
        mouse && !draggingRef.current && !flight.toLantern && flight.progress <= 0
          ? lightAt(mouse.x - rect.left, mouse.y - rect.top, rect.width, rect.height)
          : { lantern: null, lamp: false };
      touch.lantern = found.lantern;
      touch.overLamp = found.lamp;
      if (found.lantern || found.lamp) element.dataset.over = 'light';
      else delete element.dataset.over;
    };
    const leave = () => {
      mouse = null;
    };

    const pickAt = (clientX: number, clientY: number) => {
      const rect = element.getBoundingClientRect();
      const px = clientX - rect.left;
      const py = clientY - rect.top;
      const light = lightAt(px, py, rect.width, rect.height);
      if (light.lantern) {
        onSelectRef.current(light.lantern);
        return;
      }
      if (light.lamp) {
        controller.touch.lampAt = performance.now();
        return;
      }
      tools.ndc.set((px / rect.width) * 2 - 1, -(py / rect.height) * 2 + 1);
      tools.raycaster.setFromCamera(tools.ndc, camera);
      const { origin, direction } = tools.raycaster.ray;
      const tree = treeAlong(layout, origin, direction);
      if (tree !== null) {
        Object.assign(controller.touch, { tree, treeAt: performance.now() });
        return;
      }
      if (tools.raycaster.ray.intersectPlane(tools.seatPlane, tools.hit) && tools.hit.distanceTo(camera.position) < 60) {
        const hitBench = benchAtPoint(layout, { x: tools.hit.x, z: tools.hit.z }, 0.22);
        if (hitBench) {
          controller.sitAt(hitBench.bench, hitBench.seat);
          return;
        }
      }
      if (tools.raycaster.ray.intersectPlane(tools.ground, tools.hit) && tools.hit.distanceTo(camera.position) < 85) {
        const hitBench = benchAtPoint(layout, { x: tools.hit.x, z: tools.hit.z }, 0.14);
        if (hitBench) {
          controller.sitAt(hitBench.bench, hitBench.seat);
          return;
        }
        controller.walkTo({ x: tools.hit.x, z: tools.hit.z });
      }
    };

    const down = (event: PointerEvent) => {
      lastInputKeyboard = false;
      delete element.dataset.keyboardFocus;
      if (event.pointerType === 'mouse' && event.button !== 0 && event.button !== 2) return;
      element.focus({ preventScroll: true });
      element.setPointerCapture(event.pointerId);
      active.set(event.pointerId, { x: event.clientX, y: event.clientY });

      if (active.size === 2) {
        pinching = true;
        lastPinchGap = pinchGap();
        drag.id = -1;
        setDragging(false);
        return;
      }

      if (drag.id !== -1 || pinching) return;
      Object.assign(drag, {
        id: event.pointerId,
        button: event.button,
        startX: event.clientX,
        startY: event.clientY,
        lastX: event.clientX,
        lastY: event.clientY,
        dragging: false,
        downAt: performance.now(),
      });
    };

    const move = (event: PointerEvent) => {
      if (event.pointerType === 'mouse') mouse = { x: event.clientX, y: event.clientY };
      if (active.has(event.pointerId)) {
        active.set(event.pointerId, { x: event.clientX, y: event.clientY });
      }
      if (pinching && active.size >= 2) {
        const gap = pinchGap();
        if (lastPinchGap > 0 && gap > 0) {
          targetDistance.current = clamp(
            targetDistance.current + (lastPinchGap - gap) * PINCH_ZOOM_STEP,
            MIN_CAMERA_DISTANCE,
            MAX_CAMERA_DISTANCE,
          );
        }
        lastPinchGap = gap;
        return;
      }
      if (event.pointerId !== drag.id) return;
      const dx = clamp(event.clientX - drag.lastX, -MAX_LOOK_DELTA_X, MAX_LOOK_DELTA_X);
      const dy = clamp(event.clientY - drag.lastY, -MAX_LOOK_DELTA_Y, MAX_LOOK_DELTA_Y);
      drag.lastX = event.clientX;
      drag.lastY = event.clientY;
      if (!drag.dragging && Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) > DRAG_THRESHOLD) {
        drag.dragging = true;
        setDragging(true);
      }
      if (drag.dragging) {
        targetYaw.current = wrap(targetYaw.current - dx * LOOK_YAW_SPEED);
        targetPitch.current = clamp(targetPitch.current - dy * LOOK_PITCH_SPEED, MIN_CAMERA_PITCH, MAX_CAMERA_PITCH);
        arrival.current = null;
        manualLookCooldown.current = AUTO_FOLLOW_DELAY;
      }
    };

    const endPointer = (event: PointerEvent, allowPick: boolean) => {
      active.delete(event.pointerId);
      if (active.size === 0) {
        pinching = false;
        lastPinchGap = 0;
      } else if (active.size < 2) {
        lastPinchGap = 0;
      }
      if (event.pointerId !== drag.id) return;
      const wasClick = !pinching && allowPick && drag.button === 0 && !drag.dragging && performance.now() - drag.downAt < 550;
      drag.id = -1;
      setDragging(false);
      if (wasClick) pickAt(event.clientX, event.clientY);
    };

    const up = (event: PointerEvent) => endPointer(event, true);
    const cancel = (event: PointerEvent) => endPointer(event, false);
    const contextMenu = (event: MouseEvent) => event.preventDefault();

    const wheel = (event: WheelEvent) => {
      event.preventDefault();
      const delta = event.deltaMode === 1 ? event.deltaY * 28 : event.deltaMode === 2 ? event.deltaY * 280 : event.deltaY;
      targetDistance.current = clamp(
        targetDistance.current + clamp(delta, -180, 180) * ZOOM_WHEEL_STEP,
        MIN_CAMERA_DISTANCE,
        MAX_CAMERA_DISTANCE,
      );
    };

    const focus = () => {
      if (lastInputKeyboard) element.dataset.keyboardFocus = 'true';
      else delete element.dataset.keyboardFocus;
    };
    const blur = () => {
      delete element.dataset.keyboardFocus;
    };

    const keydown = (event: KeyboardEvent) => {
      if (event.key === 'Tab') lastInputKeyboard = true;
      if (isTyping(event.target) || event.altKey || event.ctrlKey || event.metaKey) return;
      if (event.code === 'Space') {
        if (isInteractiveControl(event.target)) return;
        event.preventDefault();
        if (!event.repeat) controller.jump();
        return;
      }
      if (event.code === 'KeyF') {
        if (isInteractiveControl(event.target)) return;
        if (event.repeat) return;
        if (controller.player.seated) {
          event.preventDefault();
          controller.standUp(false);
        } else {
          const near = nearestBench(layout, controller.player, 2.0);
          if (near) {
            event.preventDefault();
            controller.sitAt(near.bench, near.seat);
          }
        }
        return;
      }
      if (event.code === 'Digit1' || event.code === 'Digit2') {
        if (isInteractiveControl(event.target)) return;
        if (event.repeat) return;
        const seat: 0 | 1 = event.code === 'Digit1' ? 0 : 1;
        if (controller.player.seated) {
          event.preventDefault();
          controller.sitAt(controller.player.seated.bench, seat);
        } else {
          const near = nearestBench(layout, controller.player, 2.0);
          if (near) {
            event.preventDefault();
            controller.sitAt(near.bench, seat);
          }
        }
        return;
      }
      if (!MOVE_KEYS.has(event.code)) return;
      // Arrow keys scroll the page unless the park has focus.
      if (event.code.startsWith('Arrow') && document.activeElement !== element) return;
      if (event.code !== 'ShiftLeft' && event.code !== 'ShiftRight') event.preventDefault();
      keys.current.add(event.code);
    };
    const keyup = (event: KeyboardEvent) => keys.current.delete(event.code);
    const clear = () => {
      keys.current.clear();
      active.clear();
      pinching = false;
      lastPinchGap = 0;
      drag.id = -1;
      setDragging(false);
    };

    element.addEventListener('pointerdown', down);
    element.addEventListener('pointermove', move);
    element.addEventListener('pointerleave', leave);
    element.addEventListener('pointerup', up);
    element.addEventListener('pointercancel', cancel);
    element.addEventListener('contextmenu', contextMenu);
    element.addEventListener('wheel', wheel, { passive: false });
    element.addEventListener('focus', focus);
    element.addEventListener('blur', blur);
    window.addEventListener('keydown', keydown);
    window.addEventListener('keyup', keyup);
    window.addEventListener('blur', clear);
    return () => {
      lookUnderMouse.current = () => undefined;
      delete element.dataset.over;
      delete element.dataset.dragging;
      delete element.dataset.keyboardFocus;
      element.removeEventListener('pointerdown', down);
      element.removeEventListener('pointermove', move);
      element.removeEventListener('pointerleave', leave);
      element.removeEventListener('pointerup', up);
      element.removeEventListener('pointercancel', cancel);
      element.removeEventListener('contextmenu', contextMenu);
      element.removeEventListener('wheel', wheel);
      element.removeEventListener('focus', focus);
      element.removeEventListener('blur', blur);
      window.removeEventListener('keydown', keydown);
      window.removeEventListener('keyup', keyup);
      window.removeEventListener('blur', clear);
    };
  }, [gl, camera, controller, lanterns, layout, coarse, tools]);

  // What a flight must not go through: every trunk, and the lamp in the middle of the plaza.
  const posts = useMemo(() => [...layout.trees, layout.plaza], [layout]);

  const fly = (camera: THREE.PerspectiveCamera, walking: { position: Shot3; target: Shot3 }, dt: number) => {
    const { flight } = controller;
    const state = flown.current;
    const slot = flight.slug ? slotOf.get(flight.slug) : undefined;
    const spot = slot === undefined ? undefined : layout.spots[slot];
    const tree = spot && layout.trees[spot.tree];
    if (reducedMotion || !spot || !tree || !flight.view || (!flight.toLantern && flight.progress <= 0)) {
      // Nothing to fly to, or no flights wanted: the close-up simply fades in.
      if (flight.progress > 0 || state.shot) camera.updateProjectionMatrix();
      flight.progress = 0;
      state.slug = null;
      state.shot = null;
      state.left = null;
      if (flight.toLantern && (reducedMotion || (flight.slug && !spot))) flight.onArrive?.();
      return;
    }

    const box = gl.domElement.getBoundingClientRect();
    const canvas = { left: box.left, top: box.top, width: Math.max(1, box.width), height: Math.max(1, box.height) };
    let from = shotOf(walking, plainLens(camera.fov, canvas));

    if (flight.jump) {
      flight.jump = false;
      flight.progress = 1;
      state.slug = flight.slug;
      state.left = null;
      state.insets = null;
    } else if (state.slug !== flight.slug) {
      // Another lantern, chosen on the way back: carry on from this view, which melts into the
      // walking one.
      state.left = state.shot && flight.progress > 0 ? (state.shot.map((v, i) => v - from[i]!) as Shot) : null;
      flight.progress = 0;
      state.slug = flight.slug;
      state.insets = null;
      state.seconds = flightSeconds(Math.hypot(spot.x - walking.position[0], spot.z - walking.position[2]));
    }
    if (state.left) {
      const keep = Math.exp(-5 * dt);
      state.left = state.left.map((v) => v * keep) as Shot;
      from = from.map((v, i) => v + state.left![i]!) as Shot;
      if (state.left.every((v) => Math.abs(v) < 0.001)) state.left = null;
    }

    const settle = state.insets ? 1 - Math.exp(-11 * dt) : 1;
    const insets = state.insets ?? flight.insets;
    state.insets = {
      top: insets.top + (flight.insets.top - insets.top) * settle,
      bottom: insets.bottom + (flight.insets.bottom - insets.bottom) * settle,
    };
    const { view } = flight;
    const pose = closeupPose(closeupDistance(view.width, view.height, state.insets));
    const to = shotOf(
      poseInPark(pose, spot, Math.atan2(spot.x - tree.x, spot.z - tree.z)),
      closeupLens(view, canvas, closeupOffsetY(state.insets)),
    );

    flight.progress = clamp(flight.progress + (flight.toLantern ? dt : -dt) / state.seconds, 0, 1);
    const shot = flightShot(from, to, easeInOut(flight.progress), tree, posts);
    state.shot = shot;
    camera.position.set(shot[0], shot[1], shot[2]);
    camera.lookAt(shot[3], shot[4], shot[5]);
    const lens = camera.projectionMatrix.elements;
    lens[0] = shot[6];
    lens[5] = shot[7];
    lens[8] = shot[8];
    lens[9] = shot[9];
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
    if (flight.toLantern && flight.progress >= 1) flight.onArrive?.();
  };

  useFrame((_, rawDelta) => {
    lookUnderMouse.current();
    const dt = Math.min(rawDelta, 0.05);
    const player = controller.player;
    const pressed = keys.current;
    const has = (code: string) => (pressed.has(code) ? 1 : 0);

    if (manualLookCooldown.current > 0) manualLookCooldown.current = Math.max(0, manualLookCooldown.current - dt);

    const turn = has('ArrowLeft') + has('KeyQ') - has('ArrowRight') - has('KeyE');
    if (turn) {
      targetYaw.current = wrap(targetYaw.current + clamp(turn, -1, 1) * KEY_TURN_SPEED * dt);
      arrival.current = null;
      manualLookCooldown.current = AUTO_FOLLOW_DELAY;
    }

    const forward = has('KeyW') + has('ArrowUp') - has('KeyS') - has('ArrowDown') + controller.input.y;
    const side = has('KeyD') - has('KeyA') + controller.input.x;
    const sprinting = Boolean(has('ShiftLeft') || has('ShiftRight'));
    const speed = sprinting ? RUN_SPEED : WALK_SPEED;
    const manualSteer = Math.abs(forward) > 0.05 || Math.abs(side) > 0.05;
    const canAutoFollow = !draggingRef.current && !turn && manualLookCooldown.current <= 0;

    let moving = false;
    let desiredVx = 0;
    let desiredVz = 0;

    if (manualSteer) {
      // Steering by hand stands up if seated and cancels any walk in progress.
      if (player.seated) controller.standUp(false);
      pendingSit.current = null;
      route.current = [];
      arrival.current = null;
      player.target = null;
      const amount = Math.min(1, Math.hypot(forward, side));
      const fx = -Math.sin(player.yaw);
      const fz = -Math.cos(player.yaw);
      let mx = fx * forward + Math.cos(player.yaw) * side;
      let mz = fz * forward - Math.sin(player.yaw) * side;
      const length = Math.hypot(mx, mz) || 1;
      const walkHeading = Math.atan2(-mx, -mz);
      player.facing = reducedMotion ? walkHeading : turnToward(player.facing, walkHeading, AVATAR_TURN_SPEED * dt);
      desiredVx = (mx / length) * amount * speed;
      desiredVz = (mz / length) * amount * speed;
      // Gently align the camera behind the avatar while walking sideways/forward after manual orbit settles.
      if (!reducedMotion && canAutoFollow && forward >= -0.05 && Math.abs(side) > 0.1) {
        targetYaw.current = wrap(turnToward(targetYaw.current, walkHeading, AUTO_FOLLOW_SPEED * Math.abs(side) * dt));
      }
      moving = true;
    } else if (player.seated && sitGoal.current) {
      const goal = sitGoal.current;
      if (reducedMotion) {
        player.x = goal.x;
        player.z = goal.z;
        player.facing = goal.facing;
      } else {
        const sitAlpha = 1 - Math.exp(-14 * dt);
        player.x += (goal.x - player.x) * sitAlpha;
        player.z += (goal.z - player.z) * sitAlpha;
        player.facing = turnToward(player.facing, goal.facing, AVATAR_TURN_SPEED * 1.3 * dt);
      }
      vel.current.x = 0;
      vel.current.z = 0;
    } else if (route.current.length > 0) {
      const target = route.current[0]!;
      const dx = target.x - player.x;
      const dz = target.z - player.z;
      const distance = Math.hypot(dx, dz);
      const pathHeading = Math.atan2(-dx, -dz);
      if (reducedMotion) {
        stepTimer.current -= dt;
        if (stepTimer.current <= 0) {
          stepTimer.current = 0.3;
          const step = Math.min(distance, 1.2);
          if (distance > 0.001) {
            player.x += (dx / distance) * step;
            player.z += (dz / distance) * step;
            player.facing = pathHeading;
            if (canAutoFollow) targetYaw.current = pathHeading;
          }
          if (step >= distance - 0.01) route.current.shift();
        }
      } else {
        const routeSpeed = sprinting ? RUN_SPEED : WALK_SPEED;
        const step = routeSpeed * dt;
        if (distance > 0.1) {
          player.facing = turnToward(player.facing, pathHeading, AVATAR_TURN_SPEED * dt);
          if (canAutoFollow && distance > 0.3) {
            targetYaw.current = wrap(turnToward(targetYaw.current, pathHeading, KEY_TURN_SPEED * 0.9 * dt));
          }
        }
        if (distance <= step) {
          player.x = target.x;
          player.z = target.z;
          route.current.shift();
        } else {
          desiredVx = (dx / distance) * routeSpeed;
          desiredVz = (dz / distance) * routeSpeed;
        }
      }
      if (route.current.length === 0) {
        player.target = null;
        vel.current.x = 0;
        vel.current.z = 0;
        if (pendingSit.current) {
          const pending = pendingSit.current;
          pendingSit.current = null;
          controller.sitAt(pending.bench, pending.seat, pending.side);
        }
      } else {
        moving = true;
      }
    } else if (arrival.current) {
      // Turn the avatar and camera to face the lantern we walked to.
      const goal = arrival.current;
      if (reducedMotion) {
        player.facing = goal.yaw;
        targetYaw.current = goal.yaw;
        targetPitch.current = goal.pitch;
        arrival.current = null;
      } else {
        player.facing = turnToward(player.facing, goal.yaw, AVATAR_TURN_SPEED * dt);
        targetYaw.current = wrap(turnToward(targetYaw.current, goal.yaw, KEY_TURN_SPEED * dt));
        targetPitch.current = turnToward(targetPitch.current, goal.pitch, 0.9 * dt);
        if (
          Math.abs(wrap(goal.yaw - player.facing)) < 0.002 &&
          Math.abs(wrap(goal.yaw - targetYaw.current)) < 0.002 &&
          Math.abs(goal.pitch - targetPitch.current) < 0.002
        ) {
          arrival.current = null;
        }
      }
    }

    // Smooth movement acceleration and stopping (skip while seated on a bench).
    if (!player.seated) {
      if (reducedMotion) {
        vel.current.x = desiredVx;
        vel.current.z = desiredVz;
      } else {
        const accel = moving ? 14 : 16;
        const moveAlpha = 1 - Math.exp(-accel * dt);
        vel.current.x += (desiredVx - vel.current.x) * moveAlpha;
        vel.current.z += (desiredVz - vel.current.z) * moveAlpha;
        if (!moving && Math.hypot(vel.current.x, vel.current.z) < 0.02) {
          vel.current.x = 0;
          vel.current.z = 0;
        }
      }

      const stepX = vel.current.x * dt;
      const stepZ = vel.current.z * dt;
      if (stepX !== 0 || stepZ !== 0) {
        if (isWalkable(layout, { x: player.x + stepX, z: player.z + stepZ }, 0.22)) {
          player.x += stepX;
          player.z += stepZ;
        } else if (isWalkable(layout, { x: player.x + stepX, z: player.z }, 0.22)) {
          player.x += stepX;
          vel.current.z = 0;
        } else if (isWalkable(layout, { x: player.x, z: player.z + stepZ }, 0.22)) {
          player.z += stepZ;
          vel.current.x = 0;
        } else {
          vel.current.x = 0;
          vel.current.z = 0;
        }
      }
    }

    player.walking = !player.seated && (moving || Math.hypot(vel.current.x, vel.current.z) > 0.2);
    player.running = !player.seated && player.walking && sprinting;

    // Vertical jump arc with short input buffer for responsive consecutive hops.
    if (jumpBuffer.current > 0) {
      jumpBuffer.current = Math.max(0, jumpBuffer.current - dt);
      if (!player.seated && player.y <= 0.001 && player.vy <= 0) {
        player.vy = JUMP_VELOCITY;
        jumpBuffer.current = 0;
      }
    }
    if (!player.seated && (player.y > 0 || player.vy > 0)) {
      player.vy -= JUMP_GRAVITY * dt;
      player.y += player.vy * dt;
      if (player.y <= 0) {
        player.y = 0;
        player.vy = 0;
      }
    }

    // Damp orbit angles and zoom in spherical coordinates so rapid turns stay at a steady radius.
    const desiredPivotY = (player.seated ? CAMERA_PIVOT_HEIGHT - 0.2 : CAMERA_PIVOT_HEIGHT) + player.y * 0.55;
    if (!pivot.current.ready || reducedMotion) {
      player.yaw = targetYaw.current;
      player.pitch = targetPitch.current;
      player.distance = targetDistance.current;
      pivot.current = { x: player.x, y: desiredPivotY, z: player.z, ready: true };
    } else {
      const lookAlpha = 1 - Math.exp(-16 * dt);
      const zoomAlpha = 1 - Math.exp(-11 * dt);
      const followAlpha = 1 - Math.exp(-12 * dt);
      const verticalAlpha = 1 - Math.exp(-10 * dt);
      player.yaw = wrap(player.yaw + wrap(targetYaw.current - player.yaw) * lookAlpha);
      player.pitch += (targetPitch.current - player.pitch) * lookAlpha;
      player.distance += (targetDistance.current - player.distance) * zoomAlpha;
      const moveSpeed = Math.hypot(vel.current.x, vel.current.z);
      const lead = moveSpeed > 0.1 ? (LOOK_AHEAD * Math.min(1.5, moveSpeed / WALK_SPEED)) / moveSpeed : 0;
      pivot.current.x += (player.x + vel.current.x * lead - pivot.current.x) * followAlpha;
      pivot.current.y += (desiredPivotY - pivot.current.y) * verticalAlpha;
      pivot.current.z += (player.z + vel.current.z * lead - pivot.current.z) * followAlpha;
    }

    if (camera instanceof THREE.PerspectiveCamera) {
      const targetFov = !reducedMotion && player.running ? BASE_FOV + RUN_FOV_BOOST : BASE_FOV;
      if (Math.abs(camera.fov - targetFov) > 0.02) {
        camera.fov += (targetFov - camera.fov) * (reducedMotion ? 1 : 1 - Math.exp(-8 * dt));
        camera.updateProjectionMatrix();
      }
    }

    const desired = thirdPersonCamera(
      { x: pivot.current.x, z: pivot.current.z, yaw: player.yaw, pitch: player.pitch, distance: player.distance },
      pivot.current.y,
    );
    camera.position.set(...desired.position);
    camera.lookAt(...desired.target);
    if (camera instanceof THREE.PerspectiveCamera) fly(camera, desired, dt);

    notifyTimer.current -= dt;
    if ((player.walking && notifyTimer.current <= 0) || (!player.walking && wasMoving.current)) {
      notifyTimer.current = NOTIFY_EVERY;
      controller.notify();
    }
    wasMoving.current = player.walking;
  });

  return null;
}
