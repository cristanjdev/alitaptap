/**
 * How the lantern's round door moves: a brass frame on a side hinge, held by a turning latch.
 * It has weight, so it starts slowly, swings, and slows down to a stop; closing, it meets its
 * frame and the latch turns back. Plain maths, so it is tested without a browser.
 */

/** Wide open, in radians: well past square, so that its inner side faces the visitor. */
export const DOOR_OPEN = 2.08;
/** A little open, while it is pointed at. */
export const DOOR_AJAR = 0.26;

export type DoorWish = 'shut' | 'ajar' | 'open';

export interface Door {
  /** 0 across the frame and holding it, 1 turned out of the way. */
  latch: number;
  angle: number;
  speed: number;
  /** How hard it is pushed or slowed just now; the lantern gives way to it. */
  push: number;
}

export const newDoor = (): Door => ({ latch: 0, angle: 0, speed: 0, push: 0 });

const LATCH_SECONDS = 0.26;
const STEP = 1 / 240;

export function moveDoor(door: Door, wish: DoorWish, dt: number, how: { calm?: boolean; quick?: boolean } = {}): void {
  const goal = wish === 'open' ? DOOR_OPEN : wish === 'ajar' ? DOOR_AJAR : 0;
  if (how.calm) {
    Object.assign(door, { latch: goal ? 1 : 0, angle: goal, speed: 0, push: 0 });
    return;
  }
  // Someone in a hurry (the visitor leaves, or goes on to the next pet) pushes it shut.
  const [pull, drag, most, turn] = how.quick ? [95, 15, 160, LATCH_SECONDS / 3] : [7, 4.6, 5.2, LATCH_SECONDS];
  let left = Math.min(dt, 0.1);
  let pushed = 0;
  while (left > 1e-6) {
    const step = Math.min(STEP, left);
    left -= step;
    const resting = door.angle === 0 && door.speed === 0;
    if (resting && (goal === 0 || door.latch < 1)) {
      door.latch = Math.max(0, Math.min(1, door.latch + (goal ? step : -step) / turn));
      continue;
    }
    // Shut means pressed against the frame, so it arrives instead of creeping up to it.
    const to = goal === 0 ? -0.06 : goal;
    const accel = Math.max(-most, Math.min(most, pull * (to - door.angle) - drag * door.speed));
    door.speed += accel * step;
    door.angle += door.speed * step;
    pushed += accel * step;
    if (door.angle <= 0) {
      door.angle = 0;
      // A touch of a rebound off the frame, if it came with any speed.
      door.speed = !how.quick && door.speed < -0.3 ? -door.speed * 0.16 : 0;
    }
  }
  door.push = dt > 0 ? pushed / dt : 0;
}

/** The lantern on its rope: it leans to the side the open door hangs on, and turns against its swing. */
export interface Sway {
  lean: number;
  leanSpeed: number;
  turn: number;
  turnSpeed: number;
}

export const newSway = (): Sway => ({ lean: 0, leanSpeed: 0, turn: 0, turnSpeed: 0 });

const LEAN = 0.026;

export function moveSway(sway: Sway, door: Door, dt: number): void {
  const heavy = LEAN * ((1 - Math.cos(door.angle)) / (1 - Math.cos(DOOR_OPEN)));
  let left = Math.min(dt, 0.1);
  while (left > 1e-6) {
    const step = Math.min(STEP, left);
    left -= step;
    sway.leanSpeed += (9 * (heavy - sway.lean) - 1.7 * sway.leanSpeed) * step;
    sway.lean += sway.leanSpeed * step;
    sway.turnSpeed += (door.push * 0.045 - 6 * sway.turn - 1.9 * sway.turnSpeed) * step;
    sway.turn += sway.turnSpeed * step;
  }
}
