import type { ParkLayout } from './layout.ts';
import { CROWN } from './tree-shape.ts';

/**
 * What the visitor is pointing at or has just tapped in the park, so the lights and trees can
 * answer. Plain mutable state, read every frame, like the rest of the controller.
 */
export interface ParkTouch {
  /** The lantern under the mouse. */
  lantern: string | null;
  /** The mouse is over the plaza lamp. */
  overLamp: boolean;
  /** When the lamp was last tapped, in milliseconds (performance.now), or -Infinity. */
  lampAt: number;
  /** The tree last tapped or landed beside, and when. */
  tree: number | null;
  treeAt: number;
}

export const createTouch = (): ParkTouch => ({ lantern: null, overLamp: false, lampAt: -Infinity, tree: null, treeAt: -Infinity });

/** The plaza lamp's light, in metres above the ground. */
export const LAMP_HEIGHT = 3.55;
/** How long the lamp stays bright after a tap, and a tree goes on rustling, in seconds. */
export const LAMP_SECONDS = 6;
export const RUSTLE_SECONDS = 1.6;

/** From 1 at the moment of a tap down to 0 when it's over. */
export function fading(at: number, seconds: number, now = performance.now()): number {
  const age = (now - at) / 1000;
  return age < 0 || age >= seconds ? 0 : (1 - age / seconds) ** 2;
}

/**
 * How a lantern answers the mouse: a swing on its string that always plays out by itself, and a
 * glow that lingers. However fast the mouse goes in and out, neither starts over or stops short.
 */
export interface LanternAnswer {
  /** The swing, in radians, and its speed. */
  angle: number;
  speed: number;
  /** Seconds since the last push. */
  sincePush: number;
  /** Seconds since the mouse was last on it. */
  sincePointed: number;
  glow: number;
}

export const createAnswer = (): LanternAnswer => ({ angle: 0, speed: 0, sincePush: Infinity, sincePointed: Infinity, glow: 1 });

/** The push from being chosen, and the lighter one from the mouse, in radians a second. */
export const CHOSEN_PUSH = 1.3;
const MOUSE_PUSH = 0.7;
/** The mouse can push a lantern again only after this long, when it hangs still. */
const PUSH_AGAIN = 1.4;
/** How long a lantern stays bright after the mouse has left, in seconds. */
const LINGER = 0.35;

/** Moves the answer on by a frame; `glowFor` says how bright the lantern should be, pointed at or not. */
export function answerMouse(answer: LanternAnswer, over: boolean, dt: number, glowFor: (pointed: boolean) => number): void {
  answer.sincePush += dt;
  answer.sincePointed = over ? 0 : answer.sincePointed + dt;
  if (over && answer.sincePush > PUSH_AGAIN) {
    answer.speed += MOUSE_PUSH;
    answer.sincePush = 0;
  }
  answer.speed += (-140 * answer.angle - 9 * answer.speed) * dt;
  answer.angle += answer.speed * dt;
  const wanted = glowFor(answer.sincePointed < LINGER);
  answer.glow += (wanted - answer.glow) * (1 - Math.exp(-(wanted > answer.glow ? 7 : 3) * dt));
}

interface Point {
  x: number;
  y: number;
  z: number;
}

/** The nearest tree whose crown a line of sight goes through, within `reach` metres. */
export function treeAlong(layout: ParkLayout, from: Point, direction: Point, reach = 40): number | null {
  let found: number | null = null;
  let nearest = reach;
  layout.trees.forEach((tree, i) => {
    const wide = tree.canopy * 0.74;
    const tall = ((CROWN.up + CROWN.down) / 2) * (0.5 + (wide / CROWN.radius) * 0.5);
    // Squeezed so that the crown is a ball of radius 1 around the origin.
    const x = (from.x - tree.x) / wide;
    const y = (from.y - (tree.height + 0.08 + tall * 0.48)) / tall;
    const z = (from.z - tree.z) / wide;
    const dx = direction.x / wide;
    const dy = direction.y / tall;
    const dz = direction.z / wide;
    const a = dx * dx + dy * dy + dz * dz;
    const b = x * dx + y * dy + z * dz;
    const inside = b * b - a * (x * x + y * y + z * z - 1);
    if (inside < 0) return;
    const far = (-b + Math.sqrt(inside)) / a;
    const near = Math.max(0, (-b - Math.sqrt(inside)) / a);
    if (far < 0 || near >= nearest) return;
    nearest = near;
    found = i;
  });
  return found;
}
