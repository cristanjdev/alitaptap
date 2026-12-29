/**
 * The way from a lantern in the park to its close-up and back. The park and the close-up are
 * two 3D scenes; what makes them read as one is that the park's camera flies to exactly where
 * the close-up's camera starts, so when one fades into the other the lantern does not move on
 * screen. Both scenes take their numbers from here. Plain maths, no three.js, so it is tested
 * without a browser.
 */

type Vec3 = [number, number, number];

/** The park's lanterns are the close-up's lantern at this size (metres per close-up unit). */
export const LANTERN_SCALE = 0.34;

/** How the close-up frames the lantern at rest. */
export const CLOSEUP_FOV = 38;
export const CLOSEUP_YAW = 0.15;
export const CLOSEUP_PITCH = 0.06;
export const CLOSEUP_LOOK_Y = -0.2;

/** A lantern's string is tied to its bough this far above the lantern's middle, in metres. */
export const STRING_TOP = 1;

/** How the close-up makes room for what is laid over it, in CSS px. */
export interface Insets {
  /** The heights of the controls above and below. */
  top: number;
  bottom: number;
  /** How far right of the middle the lantern hangs, to leave the left side to the words. */
  aside: number;
}

/** That shift on a wide screen, as a part of its width. The words' width in styles.css counts on it. */
export const ASIDE = 0.176;

const DEG = Math.PI / 180;
const lerp = (a: number, b: number, k: number): number => a + (b - a) * k;
export const clamp01 = (x: number): number => Math.max(0, Math.min(1, x));
export const easeInOut = (x: number): number => {
  const k = clamp01(x);
  return k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
};
function smoothstep(from: number, to: number, x: number): number {
  const k = clamp01((x - from) / (to - from));
  return k * k * (3 - 2 * k);
}

/**
 * The close-up camera's distance: the whole lantern, 3.3 tall with a little string and 2.34 wide,
 * fits between the controls above and below, and between its place and the nearer side.
 */
export function closeupDistance(viewW: number, viewH: number, insets: Insets, distanceScale = 1): number {
  const pad = 18;
  const safeH = Math.max(viewH * 0.38, viewH - insets.top - insets.bottom - pad);
  const safeFrac = Math.min(1, safeH / viewH);
  const tanHalfFov = Math.tan(CLOSEUP_FOV * DEG * 0.5);
  const vertical = 3.4 / (2 * tanHalfFov * safeFrac);
  const horizontal = 2.5 / (2 * tanHalfFov * Math.max(0.35, (viewW - 2 * insets.aside) / viewH) * 0.88);
  return Math.max(5.6, vertical, horizontal) * distanceScale;
}

/** The boards that hang under the name plate when today is a date of the pet's. */
export const DAY_BOARD = { wide: 1.5, tall: 0.3, chain: 0.1 };
/** Where the name plate ends, and the lowest that `closeupDistance` keeps in view. */
export const PLATE_END = -1.41;
const LOWEST = -1.9;

/** On a small screen the boards are larger beside the lantern, so they can still be read. `unit` is in CSS px. */
export const boardScale = (unit: number): number => Math.max(1, Math.min(1.6, 23 / (DAY_BOARD.tall * unit)));

/** The height (CSS px) those boards need below the lantern, given the room it has now. */
export function boardRoom(boards: number, room: number): number {
  if (boards === 0 || room <= 0) return 0;
  let more = 0;
  // A smaller lantern has larger boards, which need a little more room again.
  for (let i = 0; i < 4; i++) {
    const end = PLATE_END - boards * (DAY_BOARD.tall + DAY_BOARD.chain) * boardScale(room / (3.4 + more)) - 0.06;
    more = Math.max(0, LOWEST - end);
  }
  return Math.round((room * more) / (3.4 + more));
}

/** How far down (CSS px) the picture's centre moves so the lantern sits midway between the controls. */
export const closeupOffsetY = (insets: Insets): number => (insets.bottom - insets.top) * 0.5;

/** How far the lantern reaches to each side with its door open, as it looks from the front. */
const DOOR_LEFT = 2.36;
const DOOR_RIGHT = 1.3;
/** The opening is never narrower than this (CSS px) where the width allows it, so its inside can be seen. */
const OPENING = 1.33;
const OPENING_PX = 132;
/** Where the words beside the lantern end, as a part of the width. */
const WORDS_END = 0.466;

/**
 * Room for the open door, which swings out to the left: how much further back the camera goes
 * and how far right (CSS px) the lantern moves. Nothing changes where it has the room already.
 * On a sideways phone the camera comes closer instead (`back` under 1), to show what is inside.
 * Between its place beside the words and the middle, it is as far between the two: it slides over.
 */
export function doorRoom(viewW: number, viewH: number, insets: Insets, distance: number): { back: number; right: number } {
  // Half a pixel less, as the shift is in whole ones.
  const share = clamp01(insets.aside / (viewW * ASIDE - 0.5));
  const middle = roomFrom(12, viewW, viewH, 0, distance);
  if (share === 0) return middle;
  const beside = roomFrom(viewW * WORDS_END, viewW, viewH, Math.max(insets.aside, viewW * ASIDE - 0.5), distance);
  return { back: lerp(middle.back, beside.back, share), right: lerp(middle.right, beside.right, share) };
}

function roomFrom(from: number, viewW: number, viewH: number, aside: number, distance: number): { back: number; right: number } {
  const to = viewW - 12;
  const unit = viewH / (2 * Math.tan(CLOSEUP_FOV * DEG * 0.5) * distance);
  const back = Math.max(Math.min(1, (OPENING * unit) / OPENING_PX), ((DOOR_LEFT + DOOR_RIGHT) * unit) / (to - from));
  const middle = viewW / 2 + aside;
  const place = Math.max(from + (DOOR_LEFT * unit) / back, Math.min(to - (DOOR_RIGHT * unit) / back, middle));
  return { back, right: place - middle };
}

/** Something on its way to a place: it sets off softly, slows as it comes near, and never goes past. */
export interface Glide {
  at: number;
  speed: number;
}

/** One step of `dt` towards `to`. It is most of the way there after `seconds`. */
export function glide(it: Glide, to: number, seconds: number, dt: number): number {
  const pull = 4 / seconds;
  const left = it.at - to;
  const push = (it.speed + pull * left) * dt;
  const fade = Math.exp(-pull * dt);
  it.speed = (it.speed - pull * push) * fade;
  it.at = to + (left + push) * fade;
  return it.at;
}

/** Seconds to come close or go back, for the zoom and for the lantern's place alike. */
export const NEARING = 0.5;

/** One step from one framing towards another, `k` from 0 to 1. */
export const easeInsets = (from: Insets, to: Insets, k: number): Insets => ({
  top: lerp(from.top, to.top, k),
  bottom: lerp(from.bottom, to.bottom, k),
  aside: lerp(from.aside, to.aside, k),
});

export interface CameraPose {
  position: Vec3;
  target: Vec3;
}

/** The close-up camera around a lantern at the origin. */
export function closeupPose(distance: number, yaw = CLOSEUP_YAW, pitch = CLOSEUP_PITCH, lookY = CLOSEUP_LOOK_Y): CameraPose {
  return {
    position: [
      Math.sin(yaw) * Math.cos(pitch) * distance,
      lookY + 0.16 + Math.sin(pitch) * distance,
      Math.cos(yaw) * Math.cos(pitch) * distance,
    ],
    target: [0, lookY, 0],
  };
}

/** A row of little lanterns beside the big one, in CSS px (lantern-rows.ts draws them). */
export interface LanternRow {
  letters: { letter: string; x: number }[];
  /** Where the rope is, and how wide the place of one letter is. */
  top: number;
  pitch: number;
}

/** How far the rope hangs through, as a part of a letter's width. */
const SAG = 0.34;

/** The rope through its lanterns: a hanging curve, which goes on as it leaves the last ones. */
export function ropeOf({ letters, top, pitch }: LanternRow): { at: (x: number) => number; first: number; last: number } {
  const first = letters[0]!.x - pitch * 0.8;
  const last = letters[letters.length - 1]!.x + pitch * 0.8;
  const middle = (first + last) / 2;
  const half = (last - first) / 2;
  const sag = SAG * pitch;
  const slope = (2 * sag) / half;
  return {
    first,
    last,
    at: (x) => {
      const out = Math.abs(x - middle) - half;
      return out > 0 ? top - out * slope : top + sag * (1 - ((x - middle) / half) ** 2);
    },
  };
}

/** Where the camera at rest sees something drawn in CSS px, on an upright plane behind the lantern. */
export interface RowFrame {
  /** The view's top left corner on that plane, its turn, and the size of a pixel there. */
  position: Vec3;
  turn: number;
  scale: number;
  /** The camera itself, and how many pixels away it is. */
  eye: Vec3;
  distance: number;
  /** In CSS px: the view's width, where the lantern hangs, and one of its units. */
  width: number;
  centre: number;
  unit: number;
}

export function rowFrame(viewW: number, viewH: number, insets: Insets, back: number, lookY = CLOSEUP_LOOK_Y): RowFrame {
  const beside = { ...insets, aside: viewW * ASIDE };
  const distance = closeupDistance(viewW, viewH, beside);
  const { position: eye, target } = closeupPose(distance, CLOSEUP_YAW, CLOSEUP_PITCH, lookY);
  const [sin, cos] = [Math.sin(CLOSEUP_YAW), Math.cos(CLOSEUP_YAW)];
  const along: Vec3 = [target[0] - eye[0], target[1] - eye[1], target[2] - eye[2]];
  const length = Math.hypot(...along);
  // Past the lantern by `back`, measured level: the middle of the view meets the plane there.
  const level = -(along[0] * sin + along[2] * cos);
  const k = (level + back) / level;
  const pixel = (2 * Math.tan(CLOSEUP_FOV * DEG * 0.5)) / viewH;
  const scale = length * k * pixel;
  const centreX = viewW / 2 + beside.aside;
  const centreY = viewH / 2 - closeupOffsetY(insets);
  return {
    position: [eye[0] + along[0] * k - cos * centreX * scale, eye[1] + along[1] * k + centreY * scale, eye[2] + along[2] * k + sin * centreX * scale],
    turn: CLOSEUP_YAW,
    scale,
    eye,
    distance: (length * k) / scale,
    width: viewW,
    centre: centreX,
    unit: 1 / (length * pixel),
  };
}

/** The same pose around a lantern hanging in the park, at the park's scale and facing `facing`. */
export function poseInPark(pose: CameraPose, lantern: { x: number; y: number; z: number }, facing: number): CameraPose {
  const place = ([x, y, z]: Vec3): Vec3 => {
    const cos = Math.cos(facing);
    const sin = Math.sin(facing);
    return [
      lantern.x + LANTERN_SCALE * (x * cos + z * sin),
      lantern.y + LANTERN_SCALE * y,
      lantern.z + LANTERN_SCALE * (-x * sin + z * cos),
    ];
  };
  return { position: place(pose.position), target: place(pose.target) };
}

/** The four numbers of a perspective matrix that depend on the lens and the canvas: [0], [5], [8], [9]. */
export type Lens = [number, number, number, number];

export interface Rect {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** An ordinary centred lens. */
export function plainLens(fov: number, canvas: Rect): Lens {
  const f = 1 / Math.tan(fov * DEG * 0.5);
  return [f / (canvas.width / canvas.height), f, 0, 0];
}

/**
 * The close-up's lens as seen through the park's canvas, which is smaller than the close-up's
 * (the park starts below the site header).
 */
export function closeupLens(view: Rect, canvas: Rect, insets: Insets): Lens {
  const focal = view.height / (2 * Math.tan(CLOSEUP_FOV * DEG * 0.5));
  const centreX = view.left + view.width / 2 + insets.aside - canvas.left;
  const centreY = view.top + view.height / 2 - closeupOffsetY(insets) - canvas.top;
  return [
    (2 * focal) / canvas.width,
    (2 * focal) / canvas.height,
    1 - (2 * centreX) / canvas.width,
    (2 * centreY) / canvas.height - 1,
  ];
}

/** Everything a camera needs, as one list of numbers: position, target, lens. */
export type Shot = [number, number, number, number, number, number, number, number, number, number];

export const shotOf = (pose: CameraPose, lens: Lens): Shot => [...pose.position, ...pose.target, ...lens];

interface Spot {
  x: number;
  z: number;
}

/** How far the camera keeps from trunks and the plaza lamp, in metres. */
const CLEARANCE = 2;
const STEPS = 24;

/** Swings around the lantern's own tree, `k` from 0 to 1. */
function swing(from: Shot, to: Shot, k: number, tree: Spot): Spot {
  const angleFrom = Math.atan2(from[0] - tree.x, from[2] - tree.z);
  const angleTo = Math.atan2(to[0] - tree.x, to[2] - tree.z);
  const turn = Math.atan2(Math.sin(angleTo - angleFrom), Math.cos(angleTo - angleFrom));
  const angle = angleFrom + turn * k;
  const radius = lerp(Math.hypot(from[0] - tree.x, from[2] - tree.z), Math.hypot(to[0] - tree.x, to[2] - tree.z), k);
  return { x: tree.x + Math.sin(angle) * radius, z: tree.z + Math.cos(angle) * radius };
}

/** How far to step aside at `at`, so the flight bends past whatever stands in its way. */
function sidestep(from: Shot, to: Shot, k: number, tree: Spot, at: Spot, posts: readonly Spot[]): Spot {
  const path = Array.from({ length: STEPS + 1 }, (_, i) => swing(from, to, i / STEPS, tree));
  // The two ends stay where they are.
  const free = smoothstep(0, 0.2, k) * smoothstep(0, 0.2, 1 - k);
  const aside = { x: 0, z: 0 };
  for (const post of posts) {
    if (post.x === tree.x && post.z === tree.z) continue;
    let near = 0;
    let gap = Infinity;
    for (let i = 0; i <= STEPS; i++) {
      const d = Math.hypot(path[i]!.x - post.x, path[i]!.z - post.z);
      if (d < gap) [gap, near] = [d, i];
    }
    if (gap >= CLEARANCE || near === 0 || near === STEPS) continue;
    // Square to the path, on the side it already passes, for the whole flight.
    const before = path[near - 1]!;
    const after = path[near + 1]!;
    const along = Math.hypot(after.x - before.x, after.z - before.z) || 1;
    const nx = (after.z - before.z) / along;
    const nz = -(after.x - before.x) / along;
    const point = path[near]!;
    const side = (point.x - post.x) * nx + (point.z - post.z) * nz;
    const push = side < 0 ? -CLEARANCE - side : CLEARANCE - side;
    const away = Math.hypot(at.x - point.x, at.z - point.z);
    const much = push * free * (1 - smoothstep(0, CLEARANCE * 3, away));
    aside.x += nx * much;
    aside.z += nz * much;
  }
  return aside;
}

/**
 * A point of the flight, `k` from 0 (walking view) to 1 (close-up). The camera swings around
 * the lantern's tree instead of cutting through it, passes beside any `posts` on the way, and
 * turns to the lantern before it arrives.
 */
export function flightShot(from: Shot, to: Shot, k: number, tree: Spot, posts: readonly Spot[] = []): Shot {
  if (k <= 0) return from;
  if (k >= 1) return to;
  const at = swing(from, to, k, tree);
  const aside = sidestep(from, to, k, tree, at, posts);
  const look = 1 - (1 - k) * (1 - k);
  const shot = from.map((value, i) => lerp(value, to[i]!, i >= 3 && i <= 5 ? look : k)) as Shot;
  shot[0] = at.x + aside.x;
  shot[2] = at.z + aside.z;
  return shot;
}

/** Seconds a flight takes: a little longer from across the park. */
export const flightSeconds = (metres: number): number => 0.65 + Math.min(0.45, metres * 0.015);

/**
 * The flight as it is now: plain state that the page sets and the park's camera reads every
 * frame, like the rest of ParkController.
 */
export interface LanternFlight {
  /** The lantern to fly to, or the one being left. */
  slug: string | null;
  /** Fly to the lantern (true), or back to the visitor. */
  toLantern: boolean;
  /** 0 at the visitor, 1 at the lantern. */
  progress: number;
  /** Be at the lantern on the next frame: set while the close-up still hides the park. */
  jump: boolean;
  /** Where the close-up is on the page, and the room it makes for its controls and words. */
  view: Rect | null;
  insets: Insets;
  /** Called on every frame the camera is at the lantern, while flying to it. */
  onArrive: (() => void) | null;
}

export const createFlight = (): LanternFlight => ({
  slug: null,
  toLantern: false,
  progress: 0,
  jump: false,
  view: null,
  insets: { top: 120, bottom: 144, aside: 0 },
  onArrive: null,
});
