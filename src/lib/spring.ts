/**
 * Springs, for things that move by themselves and when the pointer touches them. A push always
 * eases in and out, so brushing back and forth quickly can never make anything jump.
 */
export interface Spring {
  at: number;
  speed: number;
}

export const spring = (): Spring => ({ at: 0, speed: 0 });

/** One step towards `rest`. `pace` is how fast it moves, `drag` how soon it stops (1 is without swinging). */
export function swing(s: Spring, rest: number, pace: number, drag: number, dt: number): void {
  s.speed += (pace * pace * (rest - s.at) - 2 * drag * pace * s.speed) * dt;
  s.at += s.speed * dt;
}

/** The fastest a push can make something go, and how far out it no longer gives way. */
export interface Limit {
  speed: number;
  at: number;
}

/** A push. The further it is already out that way, the less it still gives. */
export function push(s: Spring, amount: number, limit: Limit): void {
  const way = Math.sign(amount);
  const most = limit.speed * Math.min(1, Math.max(0, 1 - (way * s.at) / limit.at));
  s.speed = way * Math.max(way * s.speed, Math.min(way * s.speed + Math.abs(amount), most));
}

/** After a pause (another tab, a slow moment) things carry on instead of catching up. */
export const stepOf = (seconds: number): number => Math.min(Math.max(seconds, 0), 1 / 30);
