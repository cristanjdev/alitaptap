import type { Growth } from './growing.ts';
import { createFlight, type LanternFlight } from './lantern-flight.ts';
import type { Vec2 } from './layout.ts';
import { createTouch, type ParkTouch } from './touch.ts';

/**
 * The bridge between the 3D scene and the page around it. The scene owns movement; the page
 * reads where the visitor is (for the round map and "nearby lanterns") and asks the scene to
 * walk somewhere. Plain mutable state, read every frame, so React never re-renders per frame.
 */
export interface SeatedSpot {
  bench: number;
  seat: 0 | 1;
  side: -1 | 1;
}

export interface PlayerState extends Vec2 {
  /** Height above ground in metres (0 while grounded). */
  y: number;
  /** Vertical velocity in m/s while jumping. */
  vy: number;
  /** Bench & seat currently occupied, or null while standing/walking. */
  seated: SeatedSpot | null;
  /** Camera orbit yaw (0 looks north, -z). */
  yaw: number;
  /** Camera vertical tilt in radians (negative looks slightly down over the avatar). */
  pitch: number;
  /** Direction the avatar is facing (0 faces north, -z). */
  facing: number;
  /** Third-person camera distance behind the avatar, in metres. */
  distance: number;
  walking: boolean;
  /** True while holding Shift and moving across the island. */
  running: boolean;
  target: Vec2 | null;
}

export const WALK_SPEED = 2.4;
export const RUN_SPEED = 4.6;
export const CAMERA_PIVOT_HEIGHT = 1.48;
export const JUMP_VELOCITY = 5.4;
export const JUMP_GRAVITY = 16.5;
export const DEFAULT_CAMERA_DISTANCE = 4.5;
export const MIN_CAMERA_DISTANCE = 2.4;
export const MAX_CAMERA_DISTANCE = 7.8;
export const DEFAULT_CAMERA_PITCH = -0.22;
export const MIN_CAMERA_PITCH = -0.88;
export const MAX_CAMERA_PITCH = 0.28;

/** Converts an avatar heading in radians (0 = north / -z, positive = left) to SVG clockwise degrees. */
export const headingToMapDegrees = (facing: number): number => (-facing * 180) / Math.PI;

/** Computes the third-person camera position and look-at target from the player state. */
export function thirdPersonCamera(
  player: Pick<PlayerState, 'x' | 'z' | 'yaw' | 'pitch' | 'distance'>,
  pivotY = CAMERA_PIVOT_HEIGHT,
): { position: [number, number, number]; target: [number, number, number] } {
  const cosP = Math.cos(player.pitch);
  const dirX = -Math.sin(player.yaw) * cosP;
  const dirY = Math.sin(player.pitch);
  const dirZ = -Math.cos(player.yaw) * cosP;
  const y = Math.max(0.35, pivotY - dirY * player.distance);
  return {
    position: [player.x - dirX * player.distance, y, player.z - dirZ * player.distance],
    target: [player.x, pivotY, player.z],
  };
}

export interface ParkController {
  player: PlayerState;
  /** Thumb stick, each axis -1..1; y is forward. */
  input: { x: number; y: number };
  walkTo: (target: Vec2) => boolean;
  walkToLantern: (slug: string) => boolean;
  sitAt: (bench: number, seat: 0 | 1, side?: -1 | 1) => boolean;
  standUp: (withJump?: boolean) => boolean;
  jump: () => boolean;
  flare: (slug: string) => void;
  /** The camera's flight to a lantern's close-up and back. */
  flight: LanternFlight;
  /** The tree growing for a pet whose memorial was just made, if any. */
  growth: Growth | null;
  /** What the visitor points at or has just tapped. */
  touch: ParkTouch;
  /** Called a few times a second while the visitor moves, and once when they stop. */
  subscribe: (listener: () => void) => () => void;
  notify: () => void;
}

export function createController(start: Vec2 & { yaw: number }): ParkController {
  const listeners = new Set<() => void>();
  return {
    player: {
      x: start.x,
      z: start.z,
      y: 0,
      vy: 0,
      seated: null,
      yaw: start.yaw,
      pitch: DEFAULT_CAMERA_PITCH,
      facing: start.yaw,
      distance: DEFAULT_CAMERA_DISTANCE,
      walking: false,
      running: false,
      target: null,
    },
    input: { x: 0, y: 0 },
    walkTo: () => false,
    walkToLantern: () => false,
    sitAt: () => false,
    standUp: () => false,
    jump: () => false,
    flare: () => undefined,
    flight: createFlight(),
    growth: null,
    touch: createTouch(),
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    notify() {
      for (const listener of listeners) listener();
    },
  };
}
