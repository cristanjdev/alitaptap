import * as THREE from 'three';
import type { Favourite } from '../../shared/types.ts';
import { boardScale, CLOSEUP_FOV, CLOSEUP_YAW, closeupDistance, closeupOffsetY, closeupPose, DAY_BOARD, doorRoom, glide, type LanternRow, rowFrame, LANTERN_SCALE, NEARING, PLATE_END, STRING_TOP, type Glide, type Insets } from './lantern-flight.ts';
import { LEDGE_RADIUS, LEDGE_Y, PHOTO_RADIUS, PHOTO_Y, PHOTO_Z, SHADE_HEIGHT, SHADE_RADIUS, SHADE_Y, shadeWithWindows, windowBevel, windowRing } from './lantern-shape.ts';
import { DOOR_OPEN, moveDoor, moveSway, newDoor, newSway, type DoorWish } from './lantern-door.ts';
import { buildInside, type LanternInside } from './lantern-inside.ts';
import { LANDS } from './lantern-gifts.ts';
import { buildMotes, roundIn } from './lantern-motes.ts';
import { buildRows } from './lantern-rows.ts';
import { drawBack, plainBack, type LanternBack } from './lantern-words.ts';
import { LANTERN_HEIGHT, LANTERN_HEIGHT_STEP } from './layout.ts';
import { CROWN, lanternBough, TREE_HEIGHT, treeCrown, treeSprouts, treeWood } from './tree-shape.ts';
import { barkTextures, leafMaterial } from './tree-textures.ts';

export interface RisingBellSceneOptions {
  canvas: HTMLCanvasElement;
  name: string;
  subtitle: string;
  /** What is written on the back of the lantern. */
  back?: LanternBack;
  photoUrl?: string | null;
  photoSource?: CanvasImageSource | null;
  fallbackPortraitUrl: string;
  lightsCount: number;
  /** Sampaguita resting on the ledge, one for each that was left. */
  sampaguitaCount?: number;
  antialias: boolean;
  dpr: number;
  highQuality: boolean;
  /** Keep drawing buffer intact so 2D canvas drawImage / toBlob can read frames directly. */
  preserveDrawingBuffer?: boolean;
  /** Fractional horizontal frustum offset (-0.22 shifts the lantern to ~72% from left). */
  viewOffsetX?: number;
  /** Multiplier on camera distance (>1 zooms slightly out to frame the entire lantern). */
  distanceScale?: number;
  /** Vertical look target override. */
  lookAtY?: number;
  /** Adds subtle dusk island lawn, sea horizon, and distant park trees (for clicked park view). */
  showParkGround?: boolean;
  /** Before its light wakes, hang without swaying, as the park's lantern it fades from and into. */
  hangStill?: boolean;
  /** The room to leave for the controls and words over the picture, so the whole lantern shows. */
  safeInsets?: Insets;
  /** The photo's frame is a door, with what people left behind it. */
  opens?: boolean;
  /** Only the lantern on its cord, see-through behind: no sky, tree or ground, and the camera keeps still. */
  bare?: boolean;
}

export interface RisingBellFrameState {
  /** 0 asleep to 1 fully alight, at an even pace: rising, the fireflies come one by one. */
  wake: number;
  /** Turn of the whole lantern on its string, in radians: 0 shows the photo, π the words. */
  spin?: number;
  /** Elapsed time in seconds for gentle sway, firefly drift, and twinkle. */
  time: number;
  /** Frame delta in seconds (used to advance offering burst particles). */
  dt: number;
  orbitYaw: number;
  orbitPitch: number;
  /** Camera zoom factor (1 = default, >1 zooms in, <1 zooms out). */
  zoom?: number;
  calm: boolean;
  /** What the door should do, and whether it is in a hurry. */
  door?: DoorWish;
  hurry?: boolean;
}

export type { DoorWish };

/** A place in the picture, in CSS px from its top left corner. */
export type Spot = [x: number, y: number];

/** What the pointer is on: the lantern, or when it is open its door, or what is inside. */
export type Aim = 'lantern' | 'door' | 'inside' | null;

export interface RisingBellSceneController {
  ready: Promise<void>;
  /**
   * Compiles shaders and uploads textures in the background, so the first frame is quick.
   * While the canvas is `unseen` it is also drawn once, a few things at a time.
   */
  warmUp: (unseen?: boolean) => Promise<void>;
  resize: (width: number, height: number) => void;
  setSafeInsets: (insets: Insets | undefined) => void;
  renderFrame: (state: RisingBellFrameState) => void;
  updatePortrait: (src: string | null, fallback: string, source?: CanvasImageSource | null) => Promise<void>;
  updatePlaque: (nextName: string, nextSub: string) => void;
  updateBack: (back: LanternBack) => void;
  /** What today is for the pet, one board each. */
  updateDays: (days: readonly string[]) => void;
  /** The little lanterns that spell it beside the big one, or none. */
  setRows: (rows: LanternRow[] | null) => void;
  /** How many lights and sampaguita were left here. */
  setOfferings: (lights: number, sampaguita: number) => void;
  /** Everything behind the door: how many of each, and what the pet's favourite thing is. */
  setGifts: (lights: number, sampaguita: number, favourite: number, thing: Favourite | null) => void;
  /** How far the door is open, 0 to 1. */
  doorShare: () => number;
  aimAt: (x: number, y: number) => Aim;
  /** Where the word for the door goes, as last drawn. Null without a door. */
  wordSpot: () => Spot | null;
  spawnBurst: (kind: 'firefly' | 'sampaguita' | 'favourite', reducedMotion: boolean) => void;
  /** One more of the pet's favourite thing for inside: it waits until the door is open and `letFall` is called. */
  holdGift: () => void;
  letFall: () => void;
  dispose: () => void;
}

/** A sampaguita on the ledge, or on its way down to it. */
interface Flower {
  group: THREE.Group;
  slot: number;
  falling: boolean;
  age: number;
}

/** A firefly on its way into the lantern after someone tapped Light. */
/** What a firefly on its way leaves behind it: how far along it is, and what is owed. */
interface Trail {
  owed: number;
  last: THREE.Vector3 | null;
}
const newTrail = (): Trail => ({ owed: 0, last: null });

interface Visitor {
  rig: { group: THREE.Group; wingL: THREE.Group; wingR: THREE.Group; glow: THREE.Sprite };
  from: THREE.Vector3;
  side: number;
  age: number;
  /** Through the open door, not under the eaves. */
  inside: boolean;
  trail: Trail;
}

/** Fireflies that come while the lantern wakes, and lights that can wander inside it. */
const COMERS = 7;
const INNER_LIGHTS = 8;
/** In at the open door, or once round the lantern first. */
const VISIT_SECONDS = { inside: 1.35, round: 2 };
const FLOWER_SLOTS = 18;
const FALL_SECONDS = 1.9;
/** When the `i`th firefly slips in, as a share of the waking. */
const arrivalOf = (i: number): number => 0.36 + (i / (COMERS - 1)) * 0.48;
/** How long one's round is, as a share of the waking. */
const ROUND = 0.35;
/** All of them are in, and the lantern is at its brightest. */
const ALIGHT = 0.93;
const LOOSE_PETALS = 14;

const smooth = (from: number, to: number, x: number): number => {
  const k = Math.max(0, Math.min(1, (x - from) / (to - from)));
  return k * k * (3 - 2 * k);
};

interface FireflyRig {
  group: THREE.Group;
  wingL: THREE.Group;
  wingR: THREE.Group;
  tailMat: THREE.MeshBasicMaterial;
  glow: THREE.Sprite;
  trailA: THREE.Sprite;
  trailB: THREE.Sprite;
  x: number;
  y: number;
  z: number;
  rx: number;
  ry: number;
  rz: number;
  speed: number;
  phase: number;
  flashRate: number;
  flashDuty: number;
  wingRate: number;
  baseScale: number;
  baseColor: THREE.Color;
  dimColor: THREE.Color;
}

interface DistantFirefly {
  sprite: THREE.Sprite;
  x: number;
  y: number;
  z: number;
  phase: number;
  rate: number;
  baseScale: number;
}

/** Organic Philippine firefly bioluminescent pulse: warm resting ember, quick rise, lingering golden decay. */
function fireflyFlash(time: number, rate: number, phase: number, duty = 0.56): number {
  const u = (((time * rate + phase) % 1) + 1) % 1;
  if (u >= duty) {
    return 0.24 + 0.06 * Math.sin(time * 2.1 + phase * 13.0);
  }
  const k = u / duty;
  const env =
    k < 0.24
      ? Math.pow(Math.sin((k / 0.24) * (Math.PI * 0.5)), 1.35)
      : Math.pow(1 - (k - 0.24) / 0.76, 1.85);
  return 0.24 + 0.76 * env;
}

function loadImage(src: string, crossOrigin: boolean): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    if (crossOrigin) img.crossOrigin = 'anonymous';
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`image ${src}`));
    img.src = src;
  });
}

function makeDuskSkyTex(): THREE.CanvasTexture {
  const cv = document.createElement('canvas');
  cv.width = 64;
  cv.height = 512;
  const ctx = cv.getContext('2d')!;
  const g = ctx.createLinearGradient(0, 0, 0, 512);
  g.addColorStop(0, '#081B29');
  g.addColorStop(0.45, '#123647');
  g.addColorStop(0.76, '#1F4F5E');
  g.addColorStop(0.92, '#7D5E4C');
  g.addColorStop(1, '#BC8657');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 512);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function makeWoodTex(base = '#6E4427', grain = '#351C0E'): THREE.CanvasTexture {
  const cv = document.createElement('canvas');
  cv.width = 512;
  cv.height = 512;
  const ctx = cv.getContext('2d')!;
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 130; i++) {
    const y = (i / 130) * 512;
    ctx.strokeStyle = grain;
    ctx.globalAlpha = 0.1 + ((i * 29) % 8) * 0.02;
    ctx.lineWidth = 1.5 + (i % 3);
    ctx.beginPath();
    for (let x = 0; x <= 512; x += 24) {
      const wave = Math.sin(x * 0.018 + i * 0.6) * 4;
      if (x === 0) ctx.moveTo(x, y + wave);
      else ctx.lineTo(x, y + wave);
    }
    ctx.stroke();
  }
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

function makeCapizShellTex(cols = 10, rows = 5): THREE.CanvasTexture {
  const cv = document.createElement('canvas');
  cv.width = 2048;
  cv.height = 512;
  const ctx = cv.getContext('2d')!;
  ctx.scale(4, 1);
  ctx.fillStyle = '#F5EFE2';
  ctx.fillRect(0, 0, 512, 512);
  const cw = 512 / cols;
  const ch = 512 / rows;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const x = c * cw;
      const y = r * ch;
      const g = ctx.createRadialGradient(x + cw * 0.42, y + ch * 0.36, 3, x + cw * 0.5, y + ch * 0.5, cw * 0.85);
      const w = ((r * 7 + c * 11) % 5) * 4;
      g.addColorStop(0, `rgb(255,${250 - w},${234 - w})`);
      g.addColorStop(0.65, `rgb(${238 - w},${229 - w},${208 - w})`);
      g.addColorStop(1, `rgb(${216 - w},${204 - w},${182 - w})`);
      ctx.fillStyle = g;
      ctx.fillRect(x + 1, y + 3, cw - 2, ch - 6);
    }
  }
  ctx.fillStyle = '#8A6034';
  for (let c = 0; c <= cols; c++) ctx.fillRect(c * cw - 1.2, 0, 2.4, 512);
  for (let r = 0; r <= rows; r++) ctx.fillRect(0, r * ch - 4, 512, 8);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

/**
 * The shadows that leaves throw on the paper once there is light behind it: on the two sides,
 * clear of the windows. Both halves are alike, so half a turn of the lantern looks the same.
 */
function makeLeafShadowTex(): THREE.CanvasTexture {
  const cv = document.createElement('canvas');
  cv.width = 1024;
  cv.height = 512;
  const ctx = cv.getContext('2d')!;
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, 1024, 512);
  // Pixels are wider than they are high by this much on the shade.
  const wide = (2 * Math.PI * SHADE_RADIUS) / 1024 / (SHADE_HEIGHT / 512);
  const leaf = (x: number, y: number, long: number, turn: number, dark: number) => {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(1 / wide, 1);
    ctx.rotate(turn);
    ctx.fillStyle = `rgba(70, 52, 28, ${dark})`;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(long * 0.45, -long * 0.34, long, 0);
    ctx.quadraticCurveTo(long * 0.45, long * 0.34, 0, 0);
    ctx.fill();
    ctx.restore();
  };
  for (const middle of [256, 768]) {
    ctx.filter = 'blur(3px)';
    ctx.strokeStyle = 'rgba(70, 52, 28, 0.6)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(middle - 86, -6);
    ctx.quadraticCurveTo(middle - 34, 170, middle + 26, 330);
    ctx.stroke();
    for (let i = 0; i < 8; i++) {
      const k = (i + 0.6) / 8;
      const x = middle - 86 + 112 * k - 10 * Math.sin(k * Math.PI);
      const y = -6 + 336 * k;
      leaf(x, y, 92 - i * 5, i % 2 ? 0.15 + i * 0.03 : 2.35 - i * 0.03, 0.55 - i * 0.03);
    }
    leaf(middle + 26, 330, 74, 1.15, 0.4);
    ctx.filter = 'blur(6px)';
    leaf(middle + 70, 60, 120, 2.1, 0.24);
    leaf(middle - 60, 470, 110, -0.7, 0.2);
  }
  ctx.filter = 'none';
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = THREE.RepeatWrapping;
  return t;
}

function drawPlaqueCanvas(cv: HTMLCanvasElement, name: string, subtitle: string): void {
  const ctx = cv.getContext('2d')!;
  const w = 512;
  const h = 144;
  ctx.save();
  ctx.setTransform(cv.width / w, 0, 0, cv.height / h, 0, 0);
  ctx.fillStyle = '#5D3A21';
  ctx.fillRect(0, 0, w, h);

  // Subtle wood grain strokes
  ctx.strokeStyle = 'rgba(34, 17, 7, 0.25)';
  ctx.lineWidth = 2;
  for (let y = 12; y < h; y += 14) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.bezierCurveTo(w * 0.33, y + 3, w * 0.66, y - 3, w, y);
    ctx.stroke();
  }

  ctx.strokeStyle = '#DFB65D';
  ctx.lineWidth = 6;
  ctx.strokeRect(10, 10, w - 20, h - 20);

  ctx.fillStyle = '#FBF8F2';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const hasSub = subtitle.trim().length > 0;
  let nameSize = hasSub ? 50 : 56;
  const maxW = w - 56;
  ctx.font = `600 ${nameSize}px "Fraunces Variable", Georgia, serif`;
  while (ctx.measureText(name).width > maxW && nameSize > 24) {
    nameSize -= 2;
    ctx.font = `600 ${nameSize}px "Fraunces Variable", Georgia, serif`;
  }
  ctx.fillText(name, w / 2, hasSub ? 58 : h / 2 + 2, maxW);

  if (hasSub) {
    const sub = subtitle.toUpperCase();
    let subSize = 21;
    ctx.font = `600 ${subSize}px "Plus Jakarta Sans Variable", system-ui, sans-serif`;
    while (ctx.measureText(sub).width > maxW && subSize > 13) {
      subSize -= 1;
      ctx.font = `600 ${subSize}px "Plus Jakarta Sans Variable", system-ui, sans-serif`;
    }
    ctx.fillStyle = '#F4C95D';
    ctx.fillText(sub, w / 2, 106, maxW);
  }
  ctx.restore();
}

function makeGlowTex(
  inner = 'rgba(255, 252, 228, 1)',
  mid = 'rgba(244, 201, 93, 0.68)',
  outer = 'rgba(244, 201, 93, 0)',
): THREE.CanvasTexture {
  const cv = document.createElement('canvas');
  cv.width = 64;
  cv.height = 64;
  const ctx = cv.getContext('2d')!;
  const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 32);
  g.addColorStop(0, inner);
  g.addColorStop(0.32, mid);
  g.addColorStop(1, outer);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/**
 * Crisp realistic firefly bioluminescent texture:
 * blazing warm-white pinpoint core -> vivid chartreuse-gold luciferin corona -> whisper-soft golden bloom.
 */
function makeFireflyGlowTex(): THREE.CanvasTexture {
  const cv = document.createElement('canvas');
  cv.width = 128;
  cv.height = 128;
  const ctx = cv.getContext('2d')!;
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0.0, 'rgba(255, 255, 244, 1)');
  g.addColorStop(0.065, 'rgba(255, 254, 212, 0.99)');
  g.addColorStop(0.14, 'rgba(244, 244, 114, 0.88)');
  g.addColorStop(0.27, 'rgba(240, 212, 74, 0.44)');
  g.addColorStop(0.48, 'rgba(228, 184, 52, 0.15)');
  g.addColorStop(0.74, 'rgba(212, 162, 42, 0.035)');
  g.addColorStop(1.0, 'rgba(212, 162, 42, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function drawPortraitPlaceholder(cv: HTMLCanvasElement): void {
  const ctx = cv.getContext('2d')!;
  const s = cv.width;
  const g = ctx.createRadialGradient(s * 0.5, s * 0.45, s * 0.06, s * 0.5, s * 0.5, s * 0.55);
  g.addColorStop(0, '#FFF6DF');
  g.addColorStop(0.65, '#E9D6B5');
  g.addColorStop(1, '#C5A57A');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, s, s);
}

function drawPortraitSource(cv: HTMLCanvasElement, source: CanvasImageSource): void {
  const ctx = cv.getContext('2d')!;
  const s = cv.width;
  const w =
    source instanceof HTMLImageElement
      ? source.naturalWidth || source.width || s
      : source instanceof HTMLCanvasElement
        ? source.width
        : s;
  const h =
    source instanceof HTMLImageElement
      ? source.naturalHeight || source.height || s
      : source instanceof HTMLCanvasElement
        ? source.height
        : s;
  const side = Math.min(w, h);
  const sx = (w - side) / 2;
  const sy = (h - side) / 2;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.clearRect(0, 0, s, s);
  ctx.fillStyle = '#F3EDE2';
  ctx.fillRect(0, 0, s, s);
  ctx.drawImage(source, sx, sy, side, side, 0, 0, s, s);

  // Subtle outer-edge vignette only so the circular photo rests naturally inside the brass bezel without dulling the subject
  const vig = ctx.createRadialGradient(s * 0.5, s * 0.5, s * 0.38, s * 0.5, s * 0.5, s * 0.51);
  vig.addColorStop(0, 'rgba(58, 46, 40, 0)');
  vig.addColorStop(1, 'rgba(58, 46, 40, 0.16)');
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, s, s);
}

/**
 * Shared Three.js capiz lantern scene used by both the interactive
 * MemorialLanternStage and the live / exported 3D Share Card (PNG, GIF, JPEG).
 */
/** The same wood and brass as the name's; the letters are drawn again alone, for their glow. */
function drawDayCanvas(cv: HTMLCanvasElement, label: string, glowOnly: boolean): void {
  const ctx = cv.getContext('2d')!;
  const { width: w, height: h } = cv;
  ctx.save();
  ctx.fillStyle = glowOnly ? '#000' : '#5D3A21';
  ctx.fillRect(0, 0, w, h);
  if (!glowOnly) {
    ctx.strokeStyle = 'rgba(24, 11, 4, 0.34)';
    ctx.lineWidth = 3;
    for (let y = 16; y < h; y += 19) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.bezierCurveTo(w * 0.33, y + 5, w * 0.66, y - 5, w, y);
      ctx.stroke();
    }
    ctx.strokeStyle = '#DFB65D';
    ctx.lineWidth = 9;
    ctx.strokeRect(12, 12, w - 24, h - 24);
  }
  let size = 116;
  const face = () => (ctx.font = `600 ${size}px "Fraunces Variable", Georgia, serif`);
  face();
  while (ctx.measureText(label).width > w - 110 && size > 50) {
    size -= 2;
    face();
  }
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  if (glowOnly) {
    ctx.shadowColor = 'rgba(255, 176, 56, 0.9)';
    ctx.shadowBlur = 30;
  }
  ctx.fillStyle = glowOnly ? '#FFCF73' : '#FFE3A0';
  ctx.fillText(label, w / 2, h / 2 + size * 0.03, w - 90);
  ctx.restore();
}

interface DayBoard {
  hinge: THREE.Group;
  label: string;
  draw: () => void;
  material: THREE.MeshStandardMaterial;
}

/** How far behind the big lantern the little ones hang. */
const ROWS_BACK = 1.1;

/** A board folds away behind the name plate at this angle. */
const FOLDED = 1.5;

export function createRisingBellScene(options: RisingBellSceneOptions): RisingBellSceneController {
  const {
    canvas,
    name,
    subtitle,
    back = plainBack(name),
    photoUrl = null,
    photoSource = null,
    fallbackPortraitUrl,
    lightsCount,
    sampaguitaCount = 0,
    antialias,
    dpr,
    highQuality,
    preserveDrawingBuffer = false,
    viewOffsetX = 0,
    distanceScale = 1,
    lookAtY = -0.16,
    showParkGround = false,
    hangStill = false,
    safeInsets,
    opens = false,
    bare = false,
  } = options;

  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias,
    powerPreference: 'high-performance',
    alpha: bare,
    preserveDrawingBuffer,
  });
  // Asking for shader errors makes the first frame wait for the graphics card.
  renderer.debug.checkShaderErrors = false;

  renderer.setPixelRatio(dpr);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.16;
  if (highQuality) {
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
  }

  const scene = new THREE.Scene();
  const skyTex = makeDuskSkyTex();
  if (!bare) {
    scene.background = skyTex;
    scene.fog = new THREE.FogExp2('#133747', 0.04);
  }

  const camera = new THREE.PerspectiveCamera(CLOSEUP_FOV, 1, 0.1, 60);
  scene.add(new THREE.HemisphereLight('#94D0E0', '#4A6854', 1.12));

  const duskSun = new THREE.DirectionalLight('#FFD8A6', 1.25);
  duskSun.position.set(4.5, 4.4, 5.2);
  if (highQuality) duskSun.castShadow = true;
  scene.add(duskSun);

  const moonRim = new THREE.DirectionalLight('#7CCCE0', 0.85);
  moonRim.position.set(-5, 3.8, -2.5);
  scene.add(moonRim);

  // The lantern's own light on the tree, its ledge and nameplate
  const innerLight = new THREE.PointLight('#FFCE7A', 0.7, 16, 1.3);
  innerLight.position.set(0, 0.92, 0.28);
  scene.add(innerLight);

  // Warm lantern-to-tree bounce light illuminating the long bark trunk, forked boughs, roots, and leaf undersides
  const trunkFill = new THREE.PointLight('#FFDF9E', 3.1, 18, 1.3);
  trunkFill.position.set(0.35, 1.25, -0.45);
  scene.add(trunkFill);

  // Subtle lower warm glow so the flared roots and long tree trunk stay readable against the dusk lawn
  const rootFill = new THREE.PointLight('#E6BE86', 1.4, 14, 1.6);
  rootFill.position.set(0.5, -3.2, -0.4);
  scene.add(rootFill);

  // Procedural PBR textures
  const bark = bare ? null : barkTextures();
  const barks = bark ? [bark.map, bark.normalMap] : [];
  const woodTex = makeWoodTex('#6E4427', '#351C0E');
  const darkWoodTex = makeWoodTex('#4B2D19', '#221107');
  const capizCylTex = makeCapizShellTex(10, 5);
  const leafShadowTex = makeLeafShadowTex();
  const fireflyGlowTex = makeFireflyGlowTex();
  const haloTex = makeGlowTex('rgba(255, 206, 122, 0.95)', 'rgba(250, 180, 84, 0.42)', 'rgba(240, 170, 80, 0)');

  const maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());

  // High-resolution dynamic pet portrait canvas texture (1024x1024 for crisp closeups and HD share cards)
  const portraitCanvas = document.createElement('canvas');
  portraitCanvas.width = 1024;
  portraitCanvas.height = 1024;
  drawPortraitPlaceholder(portraitCanvas);
  const portraitTex = new THREE.CanvasTexture(portraitCanvas);
  portraitTex.colorSpace = THREE.SRGBColorSpace;
  portraitTex.anisotropy = maxAniso;
  portraitTex.minFilter = THREE.LinearMipmapLinearFilter;
  portraitTex.magFilter = THREE.LinearFilter;

  // High-resolution dynamic dangling narra nameplate canvas texture (1024x288)
  const plaqueCanvas = document.createElement('canvas');
  plaqueCanvas.width = 1024;
  plaqueCanvas.height = 288;
  drawPlaqueCanvas(plaqueCanvas, name, subtitle);
  const plaqueTex = new THREE.CanvasTexture(plaqueCanvas);
  plaqueTex.colorSpace = THREE.SRGBColorSpace;
  plaqueTex.anisotropy = maxAniso;
  plaqueTex.minFilter = THREE.LinearMipmapLinearFilter;
  plaqueTex.magFilter = THREE.LinearFilter;

  // The round paper at the back, with the pet's life around it
  const wordsCanvas = document.createElement('canvas');
  wordsCanvas.width = 1024;
  wordsCanvas.height = 1024;
  let written = back;
  drawBack(wordsCanvas, written);
  const wordsTex = new THREE.CanvasTexture(wordsCanvas);
  wordsTex.colorSpace = THREE.SRGBColorSpace;
  wordsTex.anisotropy = maxAniso;

  // Shared materials
  const matTree = new THREE.MeshStandardMaterial({ color: '#745B42', ...bark, vertexColors: true, roughness: 0.92 });
  const matLeaves = leafMaterial();
  const matNarra = new THREE.MeshStandardMaterial({ map: woodTex, bumpMap: woodTex, bumpScale: 0.018, roughness: 0.58, metalness: 0.05 });
  const matDarkWood = new THREE.MeshStandardMaterial({ map: darkWoodTex, bumpMap: darkWoodTex, bumpScale: 0.015, roughness: 0.54, metalness: 0.08 });
  const matRope = new THREE.MeshStandardMaterial({ color: '#D4BE94', roughness: 0.88 });
  const matBrass = new THREE.MeshStandardMaterial({ color: '#E3BA60', roughness: 0.26, metalness: 0.8 });
  const matBud = new THREE.MeshStandardMaterial({ color: '#FFFDF7', emissive: '#FFF0C4', emissiveIntensity: 0.18, roughness: 0.5 });
  const matPetal = new THREE.MeshStandardMaterial({ color: '#FFFDF8', emissive: '#FFF3D4', emissiveIntensity: 0.16, roughness: 0.48 });
  const matCenter = new THREE.MeshStandardMaterial({ color: '#F4C95D', roughness: 0.4 });
  const matSmallLeaf = new THREE.MeshStandardMaterial({ color: '#466E4F', roughness: 0.72 });
  // Paper lit from inside: evenly by the lantern's light, and softly wherever a firefly is
  // behind it. Leaves throw their shadows on it once there is light.
  const paper = {
    uWake: { value: 0 },
    uShadows: { value: leafShadowTex },
    uFireflies: { value: Array.from({ length: INNER_LIGHTS }, () => new THREE.Vector4()) },
  };
  const matCapizCyl = new THREE.MeshStandardMaterial({
    map: capizCylTex,
    color: '#D9BC8A',
    emissive: new THREE.Color('#FFB04A'),
    emissiveMap: capizCylTex,
    emissiveIntensity: 0.3,
    roughness: 0.42,
    metalness: 0.02,
  });
  matCapizCyl.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, paper);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\n varying vec3 vOnShade;\n varying vec2 vAround;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n vOnShade = position;\n vAround = uv;');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vOnShade;
        varying vec2 vAround;
        uniform float uWake;
        uniform sampler2D uShadows;
        uniform vec4 uFireflies[${INNER_LIGHTS}];`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        float shadow = mix(1.0, texture2D(uShadows, vAround).r, 0.8 * uWake);
        // Brightest around the middle, where the light is.
        totalEmissiveRadiance *= mix(1.0, 1.18 - 0.42 * vOnShade.y * vOnShade.y, uWake);
        for (int i = 0; i < ${INNER_LIGHTS}; i++) {
          vec3 away = vOnShade - uFireflies[i].xyz;
          totalEmissiveRadiance += diffuseColor.rgb * vec3(1.0, 0.86, 0.36) * uFireflies[i].w * exp(-dot(away, away) * 16.0);
        }
        totalEmissiveRadiance *= shadow;
        diffuseColor.rgb *= shadow;`,
      );
  };
  const matPlaque = new THREE.MeshStandardMaterial({ map: plaqueTex, roughness: 0.62, metalness: 0.08 });
  // Glare-free archival portrait finish: true-to-photo clarity without specular hotspot from lantern lights
  const matPhoto = new THREE.MeshBasicMaterial({ map: portraitTex, toneMapped: false });
  const matWords = new THREE.MeshBasicMaterial({ map: wordsTex, toneMapped: false });
  const matFireflyBody = new THREE.MeshStandardMaterial({
    color: '#3A2B1C',
    emissive: new THREE.Color('#473B12'),
    emissiveIntensity: 0.42,
    roughness: 0.58,
    metalness: 0.06,
  });
  const matFireflyWing = new THREE.MeshBasicMaterial({
    color: '#F8F4C8',
    transparent: true,
    opacity: 0.22,
    side: THREE.DoubleSide,
    depthWrite: false,
  });

  // Shared small geometries (reused to keep draw/memory footprint lean)
  const budGeo = new THREE.SphereGeometry(0.036, 7, 7);
  const petalGeo = new THREE.SphereGeometry(0.032, 6, 6);
  const centerGeo = new THREE.SphereGeometry(0.018, 6, 6);
  const smallLeafGeo = new THREE.SphereGeometry(0.048, 6, 6);
  const ffHeadGeo = new THREE.SphereGeometry(0.0062, 6, 6);
  const ffThoraxGeo = new THREE.SphereGeometry(0.008, 7, 7);
  const ffAbdomenGeo = new THREE.SphereGeometry(0.0082, 7, 7);
  const ffTailGeo = new THREE.SphereGeometry(0.0095, 7, 7);
  const ffWingGeo = new THREE.CircleGeometry(0.0155, 8);

  // The park's own tree, at the size it has beside a park lantern: the lantern hangs from the
  // bough that comes towards the camera, 1.3 m out from the trunk.
  const METRE = 1 / LANTERN_SCALE;
  const groundY = -LANTERN_HEIGHT * METRE;
  const trunkZ = -1.3 * METRE;
  const makeCrown = (detail: 'near' | 'far', x: number, y: number, z: number, wide: number, turn: number) => {
    const crown = new THREE.Mesh(treeCrown(detail), matLeaves);
    crown.position.set(x, y, z);
    crown.rotation.y = turn;
    crown.scale.setScalar(wide / CROWN.radius);
    return crown;
  };

  /** The trunk and the boughs. */
  const timber: THREE.Mesh[] = [];
  const foliage = new THREE.Group();
  if (!bare) {
    const canopy = new THREE.Group();
    canopy.position.set(0, groundY, trunkZ);
    canopy.scale.setScalar(METRE);
    const wood = new THREE.Mesh(treeWood('near'), matTree);
    wood.rotation.y = 0.9;
    wood.scale.y = 3.3 / TREE_HEIGHT;
    const sprouts = new THREE.Mesh(treeSprouts(), matLeaves);
    sprouts.rotation.y = 0.9;
    canopy.add(wood, sprouts);
    timber.push(wood);
    for (let i = 0; i < 3; i++) {
      const bough = new THREE.Mesh(lanternBough(), matTree);
      bough.position.y = LANTERN_HEIGHT + LANTERN_HEIGHT_STEP * i + STRING_TOP - 1;
      bough.rotation.y = -Math.PI / 2 - (i * 2 * Math.PI) / 3;
      bough.scale.x = 1.3;
      canopy.add(bough);
      timber.push(bough);
    }
    foliage.add(makeCrown('near', 0, 3.4, 0, 1.75, 0.9));
    canopy.add(foliage);
    scene.add(canopy);
  }

  // Hanging sampaguita garlands physically attached right to the left & right wooden boughs
  const makeHangingGarland = (x: number, y: number, z: number, len = 0.88): THREE.Group => {
    const g = new THREE.Group();
    g.position.set(x, y, z);
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, len, 5), matSmallLeaf);
    stem.position.y = -len / 2;
    g.add(stem);
    const n = Math.max(4, Math.floor(len / 0.12));
    for (let i = 0; i < n; i++) {
      const b = new THREE.Mesh(budGeo, matBud);
      b.position.set(Math.sin(i * 1.4) * 0.025, -0.07 - i * 0.11, Math.cos(i * 1.4) * 0.025);
      g.add(b);
    }
    return g;
  };

  const garlandZ = trunkZ + 0.72 * 1.3 * METRE;
  const garlandY = (STRING_TOP - 0.09) * METRE;
  if (!bare) scene.add(makeHangingGarland(0, garlandY, garlandZ, 0.95), makeHangingGarland(0.06, garlandY - 0.1, garlandZ - 0.55, 0.72));

  // In full-screen clicked park view, ground the long tree on the dusk island lawn with tall branching companion trees
  if (showParkGround && !bare) {
    const lawn = new THREE.Mesh(
      new THREE.CircleGeometry(60, 48),
      new THREE.MeshStandardMaterial({ color: '#32563F', roughness: 0.96 }),
    );
    lawn.rotation.x = -Math.PI / 2;
    lawn.position.set(0, groundY, -7);
    scene.add(lawn);

    const sea = new THREE.Mesh(
      new THREE.CircleGeometry(150, 48),
      new THREE.MeshStandardMaterial({ color: '#1C4654', roughness: 0.9 }),
    );
    sea.rotation.x = -Math.PI / 2;
    sea.position.set(0, groundY - 0.22, -16);
    scene.add(sea);

    const others = new THREE.Group();
    others.position.y = groundY;
    others.scale.setScalar(METRE);
    const far = treeWood('far');
    const spots: ReadonlyArray<[x: number, z: number, height: number, canopy: number]> = [
      [-5.2, -7.5, 3.1, 2.3],
      [5.6, -8.4, 3.4, 2.5],
      [-9.5, -13, 3.0, 2.3],
      [1.6, -15, 3.3, 2.4],
      [10.5, -14, 3.2, 2.5],
    ];
    spots.forEach(([x, z, height, width], i) => {
      const tree = new THREE.Mesh(far, matTree);
      tree.position.set(x, 0, z);
      tree.rotation.y = i * 1.3;
      tree.scale.y = height / TREE_HEIGHT;
      others.add(tree, makeCrown('far', x, height + 0.08, z, width * 0.8, i * 1.3));
    });
    scene.add(others);
  }

  // Distant twinkling fireflies scattered across the dusk canopy and far island grove
  const distantGlows: DistantFirefly[] = [];
  const distantSpecs: ReadonlyArray<[number, number, number, number]> = [
    [-5.4, 1.5, -6.2, 0.28],
    [-4.1, 0.3, -5.5, 0.25],
    [-3.3, -1.2, -6.8, 0.23],
    [-2.4, 2.3, -5.8, 0.27],
    [-1.6, -2.1, -6.4, 0.22],
    [1.9, 2.4, -6.2, 0.26],
    [2.9, 0.9, -5.4, 0.29],
    [3.8, -0.7, -6.5, 0.24],
    [4.9, 1.8, -6.8, 0.27],
    [5.6, -0.4, -7.4, 0.23],
    [-4.8, -2.0, -7.2, 0.22],
    [4.2, -2.2, -7.0, 0.22],
    [-0.9, 2.9, -5.6, 0.24],
    [1.1, -2.5, -5.9, 0.23],
    [-6.1, 0.1, -7.8, 0.23],
    [6.2, 0.8, -7.6, 0.23],
    [-2.7, 0.7, -4.7, 0.27],
    [2.6, -1.4, -4.9, 0.26],
  ];
  for (let i = 0; i < (bare ? 0 : distantSpecs.length); i++) {
    const [x, y, z, baseScale] = distantSpecs[i]!;
    const sp = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: fireflyGlowTex,
        color: i % 3 === 0 ? '#EEF686' : i % 3 === 1 ? '#FBE37A' : '#E2F276',
        transparent: true,
        opacity: 0.78,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    sp.position.set(x, y, z);
    sp.scale.set(baseScale, baseScale, 1);
    scene.add(sp);
    distantGlows.push({
      sprite: sp,
      x,
      y,
      z,
      phase: (i / distantSpecs.length + (i % 5) * 0.13) % 1,
      rate: 0.2 + (i % 6) * 0.036,
      baseScale,
    });
  }

  // Helper to construct a miniature 3D bioluminescent firefly (delicate warm-lit silhouette, fluttering translucent wings, crisp glowing tail)
  const buildFireflyBody = (glowHex: string, baseScale: number) => {
    const group = new THREE.Group();

    const head = new THREE.Mesh(ffHeadGeo, matFireflyBody);
    head.position.set(0, 0.001, 0.017);

    const thorax = new THREE.Mesh(ffThoraxGeo, matFireflyBody);
    thorax.scale.set(0.88, 0.74, 1.15);
    thorax.position.set(0, 0.001, 0.007);

    const abdomen = new THREE.Mesh(ffAbdomenGeo, matFireflyBody);
    abdomen.scale.set(0.82, 0.72, 1.45);
    abdomen.position.set(0, -0.001, -0.006);

    const tailMat = new THREE.MeshBasicMaterial({ color: '#FFFEE2' });
    const tail = new THREE.Mesh(ffTailGeo, tailMat);
    tail.scale.set(0.95, 0.88, 1.4);
    tail.position.set(0, -0.002, -0.017);

    const wingL = new THREE.Group();
    wingL.position.set(-0.005, 0.006, 0.005);
    const wingLMesh = new THREE.Mesh(ffWingGeo, matFireflyWing);
    wingLMesh.scale.set(1.42, 0.42, 1);
    wingLMesh.rotation.x = -Math.PI * 0.5;
    wingLMesh.rotation.z = 0.22;
    wingLMesh.position.set(-0.019, 0, -0.005);
    wingL.add(wingLMesh);

    const wingR = new THREE.Group();
    wingR.position.set(0.005, 0.006, 0.005);
    const wingRMesh = new THREE.Mesh(ffWingGeo, matFireflyWing);
    wingRMesh.scale.set(1.42, 0.42, 1);
    wingRMesh.rotation.x = -Math.PI * 0.5;
    wingRMesh.rotation.z = -0.22;
    wingRMesh.position.set(0.019, 0, -0.005);
    wingR.add(wingRMesh);

    const glow = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: fireflyGlowTex,
        color: glowHex,
        transparent: true,
        opacity: 0.94,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    // Drawn as if a little nearer, so the curve of the shade does not cut a straight edge into its light.
    glow.material.polygonOffset = true;
    glow.material.polygonOffsetUnits = -9000;
    glow.position.set(0, -0.002, -0.019);
    glow.scale.set(baseScale, baseScale, 1);

    group.add(head, thorax, abdomen, tail, wingL, wingR, glow);
    return { group, wingL, wingR, tailMat, glow };
  };

  const rows = opens && !bare ? buildRows({ wood: timber, glow: haloTex, anisotropy: maxAniso }) : null;
  if (rows) {
    rows.prepare();
    scene.add(rows.group);
  }

  // =========================================================================
  // THE CAPIZ LANTERN
  // =========================================================================
  const swing = new THREE.Group();
  const hangY = STRING_TOP * METRE;
  swing.position.set(0, hangY, 0);
  scene.add(swing);

  const ropeLoop = new THREE.Mesh(new THREE.TorusGeometry(0.14, 0.032, 8, 16), matRope);
  ropeLoop.position.y = 0.04;
  const mainCord = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, hangY - 1.05, 8), matRope);
  mainCord.position.y = -(hangY - 1.05) / 2;
  swing.add(ropeLoop, mainCord);
  if (bare) {
    // Longer than the picture is high: whatever it hangs from is drawn by the page.
    mainCord.scale.y = 2;
    mainCord.position.y = 0;
    ropeLoop.visible = false;
  }

  const altar = new THREE.Group();
  altar.position.y = -hangY;
  swing.add(altar);

  // The hardwood ledge under the shade
  const tray = new THREE.Mesh(new THREE.CylinderGeometry(LEDGE_RADIUS, 0.88, 0.14, 40), matNarra);
  tray.position.y = LEDGE_Y - 0.07;
  const trayRim = new THREE.Mesh(new THREE.TorusGeometry(LEDGE_RADIUS, 0.03, 8, 48), matBrass);
  trayRim.rotation.x = Math.PI / 2;
  trayRim.position.y = LEDGE_Y - 0.01;
  altar.add(tray, trayRim);

  // The photo in the front window, the words in the back one, in the same brass frame
  const discGeo = new THREE.CircleGeometry(PHOTO_RADIUS + 0.004, 64);
  const bevelGeo = windowBevel(64);
  const windowGeo = windowRing(12, 72);
  let locket: LanternInside | null = null;
  for (const [turn, material] of [[0, matPhoto], [Math.PI, matWords]] as const) {
    const face = new THREE.Group();
    face.rotation.y = turn;
    altar.add(face);
    if (opens && turn === 0) {
      locket = buildInside(face, matPhoto, {
        wood: matNarra,
        darkWood: matDarkWood,
        brass: matBrass,
        petal: matPetal,
        center: matCenter,
        portrait: portraitTex,
        paper: capizCylTex,
        glow: fireflyGlowTex,
        flyBody: matFireflyBody,
        flyWing: matFireflyWing,
        shade: shadeWithWindows(),
        flash: fireflyFlash,
      });
      continue;
    }
    const bevel = new THREE.Mesh(bevelGeo, matNarra);
    bevel.position.y = SHADE_Y;
    const disc = new THREE.Mesh(discGeo, material);
    disc.position.set(0, PHOTO_Y, PHOTO_Z);
    const edge = new THREE.Mesh(windowGeo, matBrass);
    edge.position.y = SHADE_Y;
    face.add(bevel, disc, edge);
  }

  // Sampaguita resting on the ledge, against the foot of the shade
  const flowers: Flower[] = [];
  const makeFlower = (slot: number, falling: boolean): Flower => {
    const group = new THREE.Group();
    for (let k = 0; k < 5; k++) {
      const ka = (k / 5) * Math.PI * 2;
      const p = new THREE.Mesh(petalGeo, matPetal);
      p.scale.set(1.25, 0.5, 0.85);
      p.position.set(Math.cos(ka) * 0.036, 0, Math.sin(ka) * 0.036);
      p.rotation.y = -ka;
      group.add(p);
    }
    group.add(new THREE.Mesh(centerGeo, matCenter));
    if (slot % 2 === 0) {
      const lf = new THREE.Mesh(smallLeafGeo, matSmallLeaf);
      lf.scale.set(1.4, 0.25, 0.65);
      lf.position.set(0.06, -0.012, 0.02);
      group.add(lf);
    }
    group.scale.setScalar(0.001);
    altar.add(group);
    const flower = { group, slot, falling, age: 0 };
    flowers.push(flower);
    return flower;
  };
  const slotAngle = (slot: number) => (slot / FLOWER_SLOTS) * Math.PI * 2;
  /** The free place nearest to `angle` around the ledge, or the nearest of all when it is full. */
  const placeNear = (angle: number, scatter: boolean): number => {
    const far = (slot: number) => Math.abs(Math.atan2(Math.sin(slotAngle(slot) - angle), Math.cos(slotAngle(slot) - angle)));
    const taken = new Set(flowers.map((f) => f.slot));
    const slots = Array.from({ length: FLOWER_SLOTS }, (_, slot) => slot).sort((a, b) => far(a) - far(b) || a - b);
    const free = slots.filter((slot) => !taken.has(slot));
    // Not all in a row: every other place first.
    return (scatter ? free.find((slot) => slot % 2 === 1) : undefined) ?? free[0] ?? slots[0]!;
  };
  const fading: THREE.Group[] = [];
  const dropFlower = (flower: Flower) => {
    altar.remove(flower.group);
    flowers.splice(flowers.indexOf(flower), 1);
  };

  // Dangling carved wood nameplate + brass tassel
  const plaque = new THREE.Group();
  plaque.position.y = -1.26;
  for (const sx of [-0.36, 0.36]) {
    const pin = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.28, 6), matBrass);
    pin.position.set(sx, 0.22, 0);
    plaque.add(pin);
  }
  const board = new THREE.Mesh(new THREE.BoxGeometry(1.08, 0.3, 0.05), matPlaque);
  const tassel = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.045, 0.24, 8), matBrass);
  tassel.position.y = -0.26;
  plaque.add(board, tassel);
  altar.add(plaque);

  // What today is for the pet, on boards that hang from the name plate, each from the one above
  const dayBoards: DayBoard[] = [];
  const boardGeo = new THREE.BoxGeometry(DAY_BOARD.wide, DAY_BOARD.tall, 0.05);
  const linkGeo = new THREE.TorusGeometry(0.019, 0.0065, 6, 12);
  const dayTextures: THREE.Texture[] = [];
  let hung = 0;
  let fold = FOLDED;
  let foldSpeed = 0;
  let boardSize = 1;
  const dayTexture = (cv: HTMLCanvasElement) => {
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = maxAniso;
    dayTextures.push(tex);
    return tex;
  };
  const makeDayBoard = (): DayBoard => {
    const [face, glow] = [0, 1].map(() => {
      const cv = document.createElement('canvas');
      cv.width = 1024;
      cv.height = Math.round((1024 * DAY_BOARD.tall) / DAY_BOARD.wide);
      return cv;
    }) as [HTMLCanvasElement, HTMLCanvasElement];
    const [map, emissiveMap] = [dayTexture(face), dayTexture(glow)];
    const material = new THREE.MeshStandardMaterial({ map, emissiveMap, emissive: '#FFFFFF', emissiveIntensity: 0, roughness: 0.62, metalness: 0.08 });
    const hinge = new THREE.Group();
    for (const sx of [-0.4, 0.4]) {
      for (let i = 0; i < 3; i++) {
        const link = new THREE.Mesh(linkGeo, matBrass);
        link.position.set(sx, -0.016 - i * 0.034, 0);
        link.rotation.y = i % 2 ? Math.PI / 2 : 0;
        link.scale.y = 1.35;
        hinge.add(link);
      }
    }
    const board = new THREE.Mesh(boardGeo, [matNarra, matNarra, matNarra, matNarra, material, material]);
    board.position.y = -DAY_BOARD.chain - DAY_BOARD.tall / 2;
    hinge.add(board);
    const above = dayBoards[dayBoards.length - 1];
    hinge.position.y = above ? -DAY_BOARD.chain - DAY_BOARD.tall : PLATE_END - plaque.position.y;
    hinge.visible = false;
    (above?.hinge ?? plaque).add(hinge);
    const made: DayBoard = {
      hinge,
      label: '',
      material,
      draw: () => {
        drawDayCanvas(face, made.label, false);
        drawDayCanvas(glow, made.label, true);
        map.needsUpdate = emissiveMap.needsUpdate = true;
      },
    };
    dayBoards.push(made);
    return made;
  };
  // The first one from the start, so its shaders are ready before it is needed.
  if (opens) makeDayBoard();
  const updateDays = (days: readonly string[]) => {
    if (days.length === hung && days.every((label, i) => dayBoards[i]?.label === label)) return;
    days.forEach((label, i) => {
      const day = dayBoards[i] ?? makeDayBoard();
      if (day.label === label) return;
      day.label = label;
      day.draw();
    });
    hung = days.length;
    tassel.visible = hung === 0;
    // They come down from behind the name.
    fold = FOLDED;
    foldSpeed = 0;
  };
  const moveDays = (rising: boolean, glow: number, liveliness: number, time: number, dt: number, calm: boolean) => {
    if (calm) fold = foldSpeed = 0;
    else {
      const [to, pull, drag] = rising ? [0, 46, 5.4] : [FOLDED, 190, 27];
      for (let i = 0; i < 4; i++) {
        foldSpeed += (pull * (to - fold) - drag * foldSpeed) * (dt / 4);
        fold += foldSpeed * (dt / 4);
      }
      fold = Math.min(FOLDED, fold);
    }
    dayBoards.forEach(({ hinge, material }, i) => {
      hinge.visible = i < hung && fold < FOLDED - 0.02;
      if (!hinge.visible) return;
      hinge.rotation.x = i === 0 ? fold : fold * 0.25;
      hinge.rotation.z = calm ? 0 : Math.sin(time * 1.3 - 0.3 - i * 0.7) * 0.022 * liveliness;
      if (i === 0) hinge.scale.setScalar(boardSize * (1 - 0.5 * smooth(0.7, FOLDED, fold)));
      material.emissiveIntensity = 0.12 + 0.72 * glow;
    });
  };

  const shade = new THREE.Group();
  const dome = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 1.06, 0.38, 40), matDarkWood);
  dome.position.y = 0.98;
  const cyl = new THREE.Mesh(shadeWithWindows(), matCapizCyl);
  cyl.position.y = SHADE_Y;
  const botRing = new THREE.Mesh(new THREE.TorusGeometry(1.04, 0.042, 8, 48), matDarkWood);
  botRing.rotation.x = Math.PI / 2;
  botRing.position.y = -0.76;
  const goldBand = new THREE.Mesh(new THREE.TorusGeometry(1.05, 0.02, 8, 48), matBrass);
  goldBand.rotation.x = Math.PI / 2;
  goldBand.position.y = 0.78;
  shade.add(dome, cyl, botRing, goldBand);
  // Its outline, only for the pointer.
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.98, 1.12, 1.95, 20), matDarkWood);
  body.position.y = 0.12;
  body.visible = false;
  altar.add(body);
  altar.add(shade);

  // The light it gives to the air around it
  const halo = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: haloTex, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }),
  );
  // Alone on a page it stays inside its picture; the page adds the wider glow.
  const haloSize = bare ? 4.4 : 6.4;
  halo.scale.set(haloSize, haloSize, 1);
  halo.position.set(0, 0, -1.3);
  scene.add(halo);

  const motes = buildMotes();
  scene.add(motes.points);

  // The fireflies that come to wake it: up out of the grass, round behind it, and in under the eaves
  const comers = Array.from({ length: COMERS }, (_, i) => {
    const rig = buildFireflyBody(i % 2 ? '#FCE076' : '#EDF682', 0.6);
    rig.group.visible = false;
    scene.add(rig.group);
    const side = i % 2 ? 1 : -1;
    return { rig, side, trail: newTrail() };
  });
  const visitors: Visitor[] = [];
  /** Where one that comes through the open door is when it joins the others. */
  const WITHIN = (side: number) => [side * 0.12, 0.16, 0.2] as const;
  /** From where the visitor stands and in at the open door, `k` 0 to 1, in a loose curve. */
  const wayIn = (from: THREE.Vector3, side: number, k: number, out: THREE.Vector3): THREE.Vector3 => {
    const e = smooth(0, 1, k);
    const end = WITHIN(side);
    const loop = Math.sin(e * Math.PI);
    return out.set(
      from.x + (end[0] - from.x) * e + loop * side * 0.45 + Math.sin(k * 11) * 0.09 * (1 - e),
      from.y + (end[1] - from.y) * e + loop * 0.35 + Math.cos(k * 13) * 0.08 * (1 - e),
      from.z + (end[2] - from.z) * e + loop * 0.5,
    );
  };
  const spotNow = new THREE.Vector3();
  const spotSoon = new THREE.Vector3();
  const trailColors = ['#F3F58C', '#FFDF7A'].map((c) => new THREE.Color(c));
  /** It draws a soft tail of light in the air, as close together however fast it flies. */
  const TAIL_GAP = highQuality ? 0.028 : 0.05;
  const leaveTrail = (trail: Trail, now: THREE.Vector3, seen: number) => {
    const last = trail.last ?? now.clone();
    trail.owed += last.distanceTo(now) / TAIL_GAP;
    const n = Math.min(30, Math.floor(trail.owed));
    trail.owed = Math.min(1, trail.owed - n);
    for (let j = 1; j <= n; j++) {
      const at = last.clone().lerp(now, j / n);
      const off = () => (Math.random() - 0.5) * 0.03;
      motes.add({
        at: [at.x + off(), at.y + off(), at.z + off()],
        way: [off() * 2, -0.04 - Math.random() * 0.08, off() * 2],
        size: (0.05 + Math.random() * 0.07) * (0.3 + 0.7 * seen),
        seconds: 0.35 + Math.random() * Math.random() * 1.3,
        color: trailColors[Math.random() < 0.5 ? 0 : 1]!,
      });
    }
    trail.last = last.copy(now);
  };
  const flyIn = (rig: Visitor['rig'], way: (k: number, out: THREE.Vector3) => THREE.Vector3, side: number, k: number, time: number, trail: Trail, inside = false) => {
    way(k, spotNow);
    way(Math.min(1, k + 0.03), spotSoon);
    rig.group.position.copy(spotNow);
    rig.group.rotation.y = Math.atan2(spotSoon.x - spotNow.x, spotSoon.z - spotNow.z);
    const flap = Math.sin(time * 46 + side) * 0.6;
    rig.wingL.rotation.z = 0.2 + flap;
    rig.wingR.rotation.z = -0.2 - flap;
    // Out of the dark, and in behind the paper.
    const seen = smooth(0, 0.18, k) * (inside ? 1 - 0.35 * smooth(0.6, 1, k) : 1 - smooth(0.88, 1, k));
    rig.group.scale.setScalar(0.4 + 0.6 * seen);
    rig.glow.material.opacity = 0.95 * seen;
    leaveTrail(trail, spotNow, seen);
  };

  // Realistic 3D drifting bioluminescent fireflies (delicate insect silhouette + fluttering wings + crisp tail glow + soft flight wake)
  // Nobody has lit it yet: then none fly around it either.
  const fireflyTotal = bare && lightsCount === 0 ? 0 : Math.min(28, (highQuality ? 18 : 11) + Math.min(10, Math.floor(lightsCount / 15)));
  const fireflies: FireflyRig[] = [];
  const fireflyPalette = ['#EDF682', '#FCE076', '#E4F474', '#F8D466'];
  for (let i = 0; i < fireflyTotal; i++) {
    const glowHex = fireflyPalette[i % fireflyPalette.length]!;
    const baseScale = 0.25 + (i % 4) * 0.036;
    const rig = buildFireflyBody(glowHex, baseScale);

    const radiusOrbit = 1.65 + (i % 7) * 0.44;
    const angle = (i / fireflyTotal) * Math.PI * 2 + i * 0.7;
    let x = Math.cos(angle) * radiusOrbit;
    const y = -1.35 + ((i * 37) % 100) / 26;
    let z = Math.sin(angle) * 1.45 - 0.35;
    // Keep fireflies framing the lantern & tree rather than crossing directly over the pet portrait face
    if (Math.abs(x) < 1.25 && z > -0.25 && y > -0.7 && y < 1.35) {
      x = (x < 0 ? -1 : 1) * (1.35 + (i % 3) * 0.28);
      z -= 0.45;
    }
    rig.group.position.set(x, y, z);
    rig.group.rotation.y = angle + Math.PI * 0.5;
    scene.add(rig.group);

    // Subtle 2-mote fading light trail behind the flashing tail during flight
    const trailA = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: fireflyGlowTex,
        color: glowHex,
        transparent: true,
        opacity: 0.3,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    const trailB = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: fireflyGlowTex,
        color: glowHex,
        transparent: true,
        opacity: 0.15,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    trailA.position.set(x, y, z);
    trailB.position.set(x, y, z);
    trailA.scale.set(0.085, 0.085, 1);
    trailB.scale.set(0.048, 0.048, 1);
    scene.add(trailA, trailB);

    fireflies.push({
      group: rig.group,
      wingL: rig.wingL,
      wingR: rig.wingR,
      tailMat: rig.tailMat,
      glow: rig.glow,
      trailA,
      trailB,
      x,
      y,
      z,
      rx: 0.32 + (i % 4) * 0.1,
      ry: 0.22 + (i % 3) * 0.09,
      rz: 0.28 + (i % 5) * 0.08,
      speed: 0.42 + (i % 5) * 0.13,
      phase: (i / fireflyTotal + (i % 3) * 0.17) % 1,
      flashRate: 0.22 + (i % 6) * 0.036,
      flashDuty: 0.54 + (i % 3) * 0.05,
      wingRate: 40 + (i % 5) * 3.4,
      baseScale,
      baseColor: new THREE.Color('#FFFEE4'),
      dimColor: new THREE.Color('#B4A94A'),
    });
  }

  let flareBoost = 0;
  /** Where the flare is going: the light swells up to it, and never jumps. */
  let flareGoal = 0;
  const kick = (strength: number) => {
    flareGoal = Math.max(flareGoal, strength);
  };
  /** Seconds until the gift that is falling inside lies there. */
  let landing: number | null = null;
  let sampPulse = 0;
  /** Flowers whose arrival has been shown. */
  let settledFlowers = 0;
  let innerCount = 3;
  let lastWake = 0;
  let swayAge = 0;
  let disposed = false;

  let lastSpin = 0;
  const door = newDoor();
  const sway = newSway();
  /** 0 to 1 as the camera makes room for the open door. */
  let room = 0;
  let roomRight = 0;
  const isOpen = () => locket !== null && door.angle > DOOR_OPEN * 0.45;

  // Loose petals that come down with a flower. They fall beside the pet's face, never before it.
  const loose = Array.from({ length: LOOSE_PETALS }, () => {
    const petal = new THREE.Mesh(petalGeo, matPetal);
    petal.visible = false;
    scene.add(petal);
    return { petal, age: 0, seconds: 0, angle: 0, out: 0, top: 0, phase: 0 };
  });
  const shower = () => {
    loose.forEach((one, i) => {
      // From just right of the window, round behind, to just left of it.
      const share = (i + Math.random() * 0.7) / LOOSE_PETALS;
      one.angle = Math.PI / 2 + 0.85 + share * (Math.PI * 2 - 1.7);
      one.out = 1.2 + Math.random() * 0.5;
      one.top = 1.5 + Math.random() * 0.9;
      one.seconds = 2.6 + Math.random() * 1.3;
      one.age = -Math.random() * 0.9;
      one.phase = Math.random() * Math.PI * 2;
    });
  };
  const movePetals = (dt: number) => {
    for (const one of loose) {
      if (one.age >= one.seconds) continue;
      one.age += dt;
      const k = one.age / one.seconds;
      one.petal.visible = k > 0 && k < 1;
      if (!one.petal.visible) continue;
      // It swings from side to side on the air, and tips with each swing.
      const swing = Math.sin(one.age * 3.2 + one.phase);
      const angle = one.angle + swing * 0.13;
      one.petal.position.set(Math.cos(angle) * (one.out + k * 0.25), one.top - k * 3.5 + Math.abs(swing) * 0.07, Math.sin(angle) * (one.out + k * 0.25));
      one.petal.rotation.set(swing * 0.9, one.phase + one.age * 1.4, Math.cos(one.age * 3.2 + one.phase) * 0.8);
      const size = 1.7 * smooth(0, 0.12, k) * (1 - smooth(0.82, 1, k));
      one.petal.scale.set(1.25 * size, 0.4 * size, 0.85 * size);
    }
  };

  /** The door is opening for a gift; it waits outside until `letFall`. */
  const holdGift = () => locket?.gifts.drop('favourite', true);
  const letFall = () => {
    if (locket?.gifts.letFall()) landing = LANDS;
  };
  const spawnBurst = (kind: 'firefly' | 'sampaguita' | 'favourite', reducedMotion: boolean) => {
    if (kind !== 'firefly' && isOpen() && !reducedMotion) {
      // One gift falls once: through the door, and not down onto the ledge as well.
      locket!.gifts.drop(kind);
      if (kind === 'favourite') landing = LANDS;
      settledFlowers = flowers.length;
      return;
    }
    if (kind === 'sampaguita') {
      sampPulse = 1.2;
      if (!reducedMotion) shower();
      // The count may have come first and put it there already: let that one fall instead.
      const early = flowers.find((f) => !f.falling && f.age < 0.8 && f === flowers[flowers.length - 1] && settledFlowers < flowers.length);
      // To the left or the right of the window, never down across the pet's face.
      const beside = flowers.length % 2 ? 0.95 : -0.95;
      const flower = early ?? makeFlower(0, true);
      flower.slot = -1;
      flower.slot = placeNear(Math.PI / 2 - CLOSEUP_YAW + lastSpin + beside, false);
      flower.falling = !reducedMotion;
      flower.age = 0;
      settledFlowers = flowers.length;
      return;
    }
    if (kind === 'firefly' && !reducedMotion) {
      // One more firefly, from where the visitor stands. The lantern answers the press with a soft
      // glow, and flares when it is in.
      kick(0.6);
      const rig = buildFireflyBody('#F6F48A', 0.66);
      const side = visitors.length % 2 ? -1 : 1;
      scene.add(rig.group);
      const inside = isOpen();
      if (inside) locket!.gifts.awaitLight();
      visitors.push({ rig, from: new THREE.Vector3(side * 1.1, -1.9, 3.1), side, age: 0, inside, trail: newTrail() });
      return;
    }
    kick(2);
    if (!reducedMotion) sparks(kind, 26);
  };

  const sparkColors = {
    firefly: ['#F1F686', '#FFE37A'].map((c) => new THREE.Color(c)),
    favourite: ['#F6B16A', '#FFD79A'].map((c) => new THREE.Color(c)),
  };
  const sparks = (kind: 'firefly' | 'favourite', count: number) => {
    for (let i = 0; i < count; i++) {
      // From around the shade, but not in front of the photo.
      const a = Math.PI / 2 + 0.75 + ((i + Math.random() * 0.6) / count) * (Math.PI * 2 - 1.5);
      motes.add({
        at: [Math.cos(a) * 1.14, -0.62 + Math.random() * 1.2, Math.sin(a) * 1.14],
        way: [Math.cos(a) * (0.2 + Math.random() * 0.4), 0.45 + Math.random() * 0.75, Math.sin(a) * 0.3],
        size: 0.07 + Math.random() * 0.1,
        seconds: 1.5 + Math.random() * 1.3,
        color: sparkColors[kind][i % 2]!,
      });
    }
  };
  /** A small breath of light where something came in. */
  const puff = (x: number, y: number, z: number, count: number, kind: 'firefly' | 'favourite' = 'firefly') => {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const speed = 0.12 + Math.random() * 0.3;
      motes.add({
        at: [x, y, z],
        way: [Math.cos(a) * speed, Math.sin(a) * speed + 0.12, Math.sin(a * 2) * 0.12],
        size: 0.05 + Math.random() * 0.06,
        seconds: 0.7 + Math.random() * 0.7,
        color: sparkColors[kind][i % 2]!,
      });
    }
  };

  // Portrait loader (direct CanvasImageSource or CORS-safe URL with illustrated fallback)
  let portraitLoadSeq = 0;
  const updatePortrait = async (
    src: string | null,
    fallback: string,
    source?: CanvasImageSource | null,
  ): Promise<void> => {
    const seq = ++portraitLoadSeq;
    if (source) {
      drawPortraitSource(portraitCanvas, source);
      portraitTex.needsUpdate = true;
      return;
    }
    try {
      const img = src ? await loadImage(src, true) : await loadImage(fallback, false);
      if (disposed || seq !== portraitLoadSeq) return;
      drawPortraitSource(portraitCanvas, img);
      portraitTex.needsUpdate = true;
    } catch {
      try {
        const img = await loadImage(fallback, false);
        if (disposed || seq !== portraitLoadSeq) return;
        drawPortraitSource(portraitCanvas, img);
        portraitTex.needsUpdate = true;
      } catch {
        // Keep warm pearlescent placeholder
      }
    }
  };

  let activeName = name;
  let activeSubtitle = subtitle;
  const updatePlaque = (nextName: string, nextSub: string) => {
    activeName = nextName;
    activeSubtitle = nextSub;
    drawPlaqueCanvas(plaqueCanvas, activeName, activeSubtitle);
    plaqueTex.needsUpdate = true;
    if (written.name !== activeName) updateBack({ ...written, name: activeName });
  };
  const updateBack = (next: LanternBack) => {
    if (written === next) return;
    written = next;
    drawBack(wordsCanvas, written);
    wordsTex.needsUpdate = true;
  };

  const setOfferings = (lights: number, sampaguita: number) => {
    // A few always live here; more for a lantern that many have lit.
    innerCount = Math.min(INNER_LIGHTS, 3 + Math.floor(Math.log2(1 + Math.max(0, lights))));
    const total = Math.min(FLOWER_SLOTS, Math.max(0, sampaguita));
    while (flowers.length > total) {
      const last = flowers[flowers.length - 1]!;
      if (last.falling) {
        // Taken back in the air: it fades out where it is.
        flowers.pop();
        fading.push(last.group);
      } else dropFlower(last);
    }
    const more = total - flowers.length;
    for (let i = 0; i < more; i++) makeFlower(placeNear(Math.PI / 2, true), false);
    // A single new one may be the visitor's own, about to be shown falling.
    settledFlowers = more === 1 ? total - 1 : total;
  };
  setOfferings(lightsCount, sampaguitaCount);


  const portraitPromise = updatePortrait(photoUrl, fallbackPortraitUrl, photoSource);
  const fontsPromise = Promise.allSettled([
    document.fonts.load('600 48px "Fraunces Variable"'),
    document.fonts.load('italic 500 48px "Fraunces Variable"'),
    document.fonts.load('600 20px "Plus Jakarta Sans Variable"'),
  ]).then(() => {
    if (disposed) return;
    drawPlaqueCanvas(plaqueCanvas, activeName, activeSubtitle);
    plaqueTex.needsUpdate = true;
    drawBack(wordsCanvas, written);
    wordsTex.needsUpdate = true;
    for (const day of dayBoards) if (day.label) day.draw();
    rows?.redraw();
  });

  const ready = Promise.all([portraitPromise, fontsPromise]).then(() => undefined);

  let viewW = 1;
  let viewH = 1;
  let targetSafeInsets: Insets | undefined = safeInsets;
  let currentSafeInsets: Insets | undefined = safeInsets;
  const framing: Record<keyof Insets, Glide> = { top: { at: 0, speed: 0 }, bottom: { at: 0, speed: 0 }, aside: { at: 0, speed: 0 } };

  const applyCameraProjection = () => {
    camera.aspect = viewW / viewH;
    const offsetX = viewW * viewOffsetX - (currentSafeInsets?.aside ?? 0) - roomRight;
    const offsetY = currentSafeInsets ? closeupOffsetY(currentSafeInsets) : 0;
    if (Math.abs(offsetX) > 0.01 || Math.abs(offsetY) > 0.01) {
      camera.setViewOffset(viewW, viewH, offsetX, offsetY, viewW, viewH);
    } else {
      camera.clearViewOffset();
    }
    camera.updateProjectionMatrix();
  };

  const resize = (width: number, height: number) => {
    viewW = Math.max(1, Math.round(width));
    viewH = Math.max(1, Math.round(height));
    renderer.setSize(viewW, viewH, false);
    applyCameraProjection();
  };

  const setSafeInsets = (insets: Insets | undefined) => {
    if (!insets) {
      targetSafeInsets = undefined;
      currentSafeInsets = undefined;
      applyCameraProjection();
      return;
    }
    targetSafeInsets = insets;
    if (!currentSafeInsets) {
      currentSafeInsets = insets;
      applyCameraProjection();
    }
  };

  const renderFrame = ({ wake, spin = 0, time, dt, orbitYaw, orbitPitch, zoom = 1, calm, door: wish = 'shut', hurry = false }: RisingBellFrameState) => {
    if (disposed) return;
    moveDoor(door, locket ? wish : 'shut', dt, { calm, quick: hurry });
    if (calm) Object.assign(sway, newSway());
    else moveSway(sway, door, dt);
    const share = Math.min(1, door.angle / DOOR_OPEN);

    // Smoothly ease safe-area insets (e.g., when the bottom drawer slides open/closed)
    // so camera framing & vertical offset glide seamlessly without a single-frame snap or flicker.
    if (targetSafeInsets && currentSafeInsets && currentSafeInsets !== targetSafeInsets) {
      const next = { ...currentSafeInsets };
      let left = 0;
      for (const side of ['top', 'bottom', 'aside'] as const) {
        framing[side].at = next[side];
        next[side] = glide(framing[side], targetSafeInsets[side], NEARING, dt);
        left = Math.max(left, Math.abs(targetSafeInsets[side] - next[side]), Math.abs(framing[side].speed) * 0.05);
      }
      const there = calm || left < 0.05;
      if (there) for (const one of Object.values(framing)) one.speed = 0;
      currentSafeInsets = there ? targetSafeInsets : next;
      applyCameraProjection();
    }

    const raw = Math.max(0, Math.min(1, wake));
    const rising = raw >= lastWake;
    if (raw === 0) swayAge = 0;
    else swayAge += dt;
    /** The waking has just come past this moment. */
    const reached = (moment: number) => !calm && lastWake < moment && raw >= moment;
    for (let i = 0; i < COMERS; i++) {
      if (!reached(arrivalOf(i))) continue;
      kick(0.45);
      puff(comers[i]!.side * 1.02, 0.7, 0.55, 8);
    }
    if (reached(ALIGHT)) {
      kick(1.3);
      sparks('firefly', 34);
    }
    if (landing !== null && (landing -= dt) <= 0) {
      landing = null;
      kick(1);
      puff(0, -0.42, 0.95, 16, 'favourite');
    }
    lastWake = raw;
    lastSpin = spin;
    // The light grows with each firefly that comes in, and is steady at the end.
    let come = 0;
    for (let i = 0; i < COMERS; i++) come += smooth(arrivalOf(i) - 0.03, arrivalOf(i) + 0.15, raw) / COMERS;
    const p = smooth(0, 0.5, raw) * 0.22 + come * 0.78;

    flareBoost += (flareGoal - flareBoost) * (1 - Math.exp(-dt * 7));
    flareGoal = Math.max(0, flareGoal - dt * (0.35 + flareGoal * 0.8));
    sampPulse = Math.max(0, sampPulse - dt * 0.6);
    const breath = calm ? 0 : Math.sin(time * 1.6) * 0.03 * p;
    innerLight.intensity = 0.65 + p * 2.4 + flareBoost * 0.9;
    // With the door open, its light also falls on what is inside.
    innerLight.position.set(0, 0.92 - 0.5 * share, 0.28 + 0.1 * share);
    trunkFill.intensity = 2.3 + p * 0.8 + flareBoost * 0.5;
    matCapizCyl.emissiveIntensity = 0.16 + p * (0.98 + breath) + flareBoost * 0.35;
    matPetal.emissiveIntensity = 0.16 + p * 0.12 + sampPulse * 0.45;
    paper.uWake.value = p;
    halo.material.opacity = p * (0.42 + breath) + flareBoost * 0.14;
    halo.scale.setScalar(haloSize * (1 + flareBoost * 0.09));
    // The photo and the words are lit by the same light.
    const lit = 0.8 + 0.2 * p;
    matPhoto.color.setRGB(lit, lit * (0.985 - 0.02 * (1 - p)), lit * (0.95 - 0.05 * (1 - p)));
    matWords.color.setRGB(lit, lit * 0.985, lit * (0.96 - 0.04 * (1 - p)));

    paper.uFireflies.value.forEach((light, i) => {
      const t = calm ? i * 2.1 : time * (0.24 + (i % 3) * 0.07) * (i % 2 ? 1 : -1) + i * 2.1;
      const y = SHADE_Y + 0.42 * Math.sin((calm ? 0 : time) * (0.31 + (i % 4) * 0.06) + i * 1.9);
      const here = i < innerCount ? smooth(arrivalOf(Math.min(i, COMERS - 1)), Math.min(1, arrivalOf(Math.min(i, COMERS - 1)) + 0.12), raw) : 0;
      const pulse = calm ? 0.8 : fireflyFlash(time, 0.2 + (i % 4) * 0.03, i * 0.23, 0.7);
      light.set(Math.sin(t) * 0.96, y, Math.cos(t) * 0.96, here * (0.35 + 0.75 * pulse));
    });

    comers.forEach(({ rig, side, trail }, i) => {
      const k = 1 + (raw - arrivalOf(i)) / ROUND;
      rig.group.visible = !calm && rising && k > 0 && k < 1;
      if (rig.group.visible) flyIn(rig, (at, out) => out.set(...roundIn(side, i, at)), side, k, time, trail);
      else trail.last = null;
    });
    for (let i = visitors.length - 1; i >= 0; i--) {
      const v = visitors[i]!;
      v.age += dt;
      const seconds = v.inside ? VISIT_SECONDS.inside : VISIT_SECONDS.round;
      if (v.age < seconds) {
        const way = (at: number, out: THREE.Vector3) => (v.inside ? wayIn(v.from, v.side, at, out) : out.set(...roundIn(v.side, 0, at)));
        flyIn(v.rig, way, v.side, v.age / seconds, time, v.trail, v.inside);
        continue;
      }
      scene.remove(v.rig.group);
      v.rig.glow.material.dispose();
      visitors.splice(i, 1);
      if (v.inside) {
        locket?.gifts.lightIn(...WITHIN(v.side));
        continue;
      }
      kick(2);
      puff(v.side * 1.02, 0.7, 0.55, 12);
      sparks('firefly', 26);
    }
    if (!calm) movePetals(dt);

    for (let i = fading.length - 1; i >= 0; i--) {
      const group = fading[i]!;
      const size = calm ? 0 : group.scale.x - dt * 4;
      group.scale.setScalar(Math.max(0.001, size));
      if (size > 0) continue;
      altar.remove(group);
      fading.splice(i, 1);
    }
    for (let i = flowers.length - 1; i >= 0; i--) {
      const f = flowers[i]!;
      if (!flowers.includes(f)) continue;
      f.age += dt;
      const angle = slotAngle(f.slot);
      const fall = f.falling ? Math.min(1, f.age / FALL_SECONDS) : 1;
      // Drifts from side to side like a flower does, less and less, and settles.
      const above = Math.pow(1 - fall, 1.4) * 2.6;
      const drift = Math.sin(fall * 9) * 0.22 * (1 - fall);
      const out = 1.13 + (1 - fall) * 0.35;
      f.group.position.set(Math.cos(angle) * out - Math.sin(angle) * drift, LEDGE_Y + 0.034 + above, Math.sin(angle) * out + Math.cos(angle) * drift);
      f.group.rotation.set(Math.sin(fall * 8) * 0.7 * (1 - fall), f.slot * 1.7 + fall * 3, Math.cos(fall * 7) * 0.6 * (1 - fall));
      f.group.scale.setScalar(f.falling || calm ? 1.5 : 1.5 * smooth(0, 0.6, hangStill ? Math.min(f.age, raw * 2) : 1));
      if (f.falling && fall === 1) {
        f.falling = false;
        f.age = 1;
        const under = flowers.find((other) => other !== f && other.slot === f.slot);
        if (under) dropFlower(under);
      }
    }

    locket?.update({ angle: door.angle, latch: door.latch, light: 0.3 + 0.7 * p, time, dt, calm });

    // Before it wakes it hangs still, like the park's lantern it fades from and into.
    const liveliness = hangStill ? p : 1;
    swing.rotation.y = spin + (calm ? 0 : Math.sin(time * 0.5) * 0.045 * liveliness);

    if (!calm) {
      foliage.rotation.z = Math.sin(time * 1.1) * 0.004;
      // The visitor's step and the breeze: a wider swing at first that dies down.
      const step = hangStill ? Math.sin(swayAge * 2.4) * 0.045 * Math.exp(-swayAge * 0.75) : 0;
      swing.rotation.z = Math.sin(time * 0.9) * 0.012 * liveliness + step * smooth(0, 0.12, raw);
      plaque.rotation.z = Math.sin(time * 1.3 + 0.5) * 0.035 * liveliness;
    } else {
      foliage.rotation.z = 0;
      swing.rotation.z = 0;
      plaque.rotation.z = 0;
    }

    // It gives way to the door: a lean, and a small turn against the swing.
    swing.rotation.z += sway.lean * liveliness;
    swing.rotation.y += sway.turn * liveliness;

    moveDays(raw > 0 && rising, p, liveliness, time, dt, calm);
    if (currentSafeInsets) rows?.update(rowFrame(viewW, viewH, currentSafeInsets, ROWS_BACK, lookAtY), raw > 0 && rising, time, dt, calm);

    let dist: number;
    if (currentSafeInsets) {
      // The whole lantern, inside the unobstructed band between the UI overlays.
      dist = closeupDistance(viewW, viewH, currentSafeInsets, distanceScale);
      boardSize = boardScale(viewH / (2 * Math.tan((CLOSEUP_FOV * Math.PI) / 360) * dist));
    } else {
      const aspectPad = Math.max(1, 1.32 / Math.max(0.85, camera.aspect));
      dist = (bare ? 5.5 : 5.5 - 0.3 * p) * aspectPad * distanceScale;
    }
    if (locket && currentSafeInsets) {
      const to = wish === 'open' ? 1 : 0;
      room = calm ? to : room + (to - room) * (1 - Math.exp(-dt * (hurry ? 14 : 3.4)));
      if (Math.abs(to - room) < 0.0005) room = to;
      const need = doorRoom(viewW, viewH, currentSafeInsets, dist);
      dist *= 1 + (need.back - 1) * room;
      if (Math.abs(need.right * room - roomRight) > 0.01) {
        roomRight = need.right * room;
        applyCameraProjection();
      }
    }
    dist = Math.max(2.3, dist / Math.max(0.42, zoom));
    const swayYaw = orbitYaw + (calm ? 0 : Math.sin(time * 0.45) * 0.02 * liveliness);
    // Zooming in goes to the photo, not to the middle of the lantern.
    const lookY = lookAtY + (PHOTO_Y - lookAtY) * smooth(1, 1.6, zoom);
    const pose = closeupPose(dist, swayYaw, orbitPitch, lookY);
    camera.position.set(...pose.position);
    camera.lookAt(...pose.target);

    for (const g of distantGlows) {
      if (!calm) {
        const fl = fireflyFlash(time, g.rate, g.phase, 0.54);
        const dtDrift = time * 0.35 + g.phase * 6.2831;
        g.sprite.position.set(
          g.x + Math.sin(dtDrift) * 0.22,
          g.y + Math.cos(dtDrift * 0.8) * 0.16,
          g.z,
        );
        const sc = g.baseScale * (0.62 + 0.58 * fl);
        g.sprite.scale.set(sc, sc, 1);
        g.sprite.material.opacity = 0.3 + 0.7 * fl;
      } else {
        const staticFl = 0.32 + 0.65 * ((g.phase * 3.7) % 1);
        const sc = g.baseScale * (0.68 + 0.45 * staticFl);
        g.sprite.scale.set(sc, sc, 1);
        g.sprite.material.opacity = 0.34 + 0.62 * staticFl;
      }
    }
    for (const f of fireflies) {
      if (!calm) {
        const t = time * f.speed + f.phase * 6.2831;
        const px = f.x + Math.sin(t) * f.rx + Math.sin(t * 1.73 + f.phase * 9.0) * f.rx * 0.34;
        const py = f.y + Math.cos(t * 0.82 + f.phase * 5.0) * f.ry + Math.sin(t * 1.41) * f.ry * 0.26;
        const pz = f.z + Math.cos(t * 0.67 + f.phase * 3.0) * f.rz;

        const vx = (Math.cos(t) * f.rx + Math.cos(t * 1.73 + f.phase * 9.0) * f.rx * 0.34 * 1.73) * f.speed;
        const vy = (-Math.sin(t * 0.82 + f.phase * 5.0) * f.ry * 0.82 + Math.cos(t * 1.41) * f.ry * 0.26 * 1.41) * f.speed;
        const vz = -Math.sin(t * 0.67 + f.phase * 3.0) * f.rz * 0.67 * f.speed;

        f.group.position.set(px, py, pz);
        f.group.rotation.y = Math.atan2(vx, vz);
        f.group.rotation.x = THREE.MathUtils.clamp(-vy * 0.55, -0.35, 0.35);
        f.group.rotation.z = THREE.MathUtils.clamp(-vx * 0.28, -0.25, 0.25);

        const flap = Math.sin(time * f.wingRate + f.phase * 12.0) * 0.62;
        f.wingL.rotation.z = 0.2 + flap;
        f.wingR.rotation.z = -0.2 - flap;

        const fl = fireflyFlash(time, f.flashRate, f.phase, f.flashDuty);
        const sc = f.baseScale * (0.58 + 0.66 * fl);
        f.glow.scale.set(sc, sc, 1);
        f.glow.material.opacity = 0.34 + 0.66 * fl;
        f.tailMat.color.copy(f.dimColor).lerp(f.baseColor, fl);

        // Position delicate luminous wake behind the firefly along its flight vector
        const vLen = Math.hypot(vx, vy, vz) || 1;
        const dx = vx / vLen;
        const dy = vy / vLen;
        const dz = vz / vLen;
        f.trailA.position.set(px - dx * 0.08, py - dy * 0.08, pz - dz * 0.08);
        f.trailB.position.set(px - dx * 0.165, py - dy * 0.165, pz - dz * 0.165);
        const trA = 0.082 * (0.45 + 0.8 * fl);
        const trB = 0.048 * (0.45 + 0.8 * fl);
        f.trailA.scale.set(trA, trA, 1);
        f.trailB.scale.set(trB, trB, 1);
        f.trailA.material.opacity = fl * 0.38;
        f.trailB.material.opacity = fl * 0.18;
      } else {
        const staticFl = 0.32 + 0.68 * ((f.phase * 5.1) % 1);
        const sc = f.baseScale * (0.65 + 0.5 * staticFl);
        f.wingL.rotation.z = 0.26;
        f.wingR.rotation.z = -0.26;
        f.glow.scale.set(sc, sc, 1);
        f.glow.material.opacity = 0.36 + 0.62 * staticFl;
        f.tailMat.color.copy(f.dimColor).lerp(f.baseColor, staticFl);
        f.trailA.material.opacity = 0;
        f.trailB.material.opacity = 0;
      }
    }
    if (!calm) motes.update(dt, (camera.projectionMatrix.elements[5]! * renderer.domElement.height) / 2);

    renderer.render(scene, camera);
  };

  const caster = new THREE.Raycaster();
  const pointed = new THREE.Vector2();
  const hit = (thing: THREE.Object3D) => caster.intersectObject(thing, false)[0];
  const aimAt = (x: number, y: number): Aim => {
    if (!locket) return null;
    caster.setFromCamera(pointed.set((x / viewW) * 2 - 1, 1 - (y / viewH) * 2), camera);
    if (!isOpen()) return hit(body) ? 'lantern' : null;
    if (hit(locket.leafHit)) return 'door';
    if (hit(locket.opening)) return 'inside';
    return hit(body) ? 'lantern' : null;
  };
  const place = new THREE.Vector3();
  const spotOf = (thing: THREE.Object3D): Spot => {
    thing.getWorldPosition(place).project(camera);
    return [((place.x + 1) / 2) * viewW, ((1 - place.y) / 2) * viewH];
  };

  let warming: Promise<void> | null = null;
  const warmUp = (unseen = false) => {
    warming ??= (async () => {
      await renderer.compileAsync(scene, camera).catch(() => undefined);
      // Little by little, so that whatever else is moving keeps moving.
      let since = performance.now();
      for (const program of renderer.info.programs ?? []) {
        if (disposed) return;
        program.getUniforms();
        program.getAttributes();
        if (performance.now() - since < 4) continue;
        await new Promise(requestAnimationFrame);
        since = performance.now();
      }
      for (const tex of [skyTex, ...barks, woodTex, darkWoodTex, capizCylTex, leafShadowTex, wordsTex, fireflyGlowTex, portraitTex, plaqueTex]) {
        if (disposed) return;
        renderer.initTexture(tex);
        await new Promise(requestAnimationFrame);
      }
      if (!unseen) return;
      const things: THREE.Object3D[] = [];
      scene.traverseVisible((thing) => {
        if (thing instanceof THREE.Mesh || thing instanceof THREE.Points || thing instanceof THREE.Line) things.push(thing);
      });
      // Layers, so that what is inside a thing isn't hidden with it.
      const masks = things.map((thing) => thing.layers.mask);
      for (const thing of things) thing.layers.mask = 0;
      since = performance.now();
      for (const [i, thing] of things.entries()) {
        if (disposed) break;
        thing.layers.mask = masks[i]!;
        renderer.render(scene, camera);
        thing.layers.mask = 0;
        if (performance.now() - since < 4) continue;
        await new Promise(requestAnimationFrame);
        since = performance.now();
      }
      things.forEach((thing, i) => (thing.layers.mask = masks[i]!));
    })();
    return warming;
  };

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    portraitLoadSeq += 1;
    // three.js keeps checking on materials it is still compiling, so they must outlive that.
    if (warming) void warming.then(free);
    else free();
  };

  const free = () => {
    locket?.dispose();
    rows?.dispose();
    const geometries = new Set<THREE.BufferGeometry>();
    const materials = new Set<THREE.Material>();
    scene.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        geometries.add(obj.geometry);
        if (Array.isArray(obj.material)) obj.material.forEach((m) => materials.add(m));
        else materials.add(obj.material);
      } else if (obj instanceof THREE.Points) {
        geometries.add(obj.geometry);
        materials.add(obj.material as THREE.Material);
      } else if (obj instanceof THREE.Sprite) {
        materials.add(obj.material);
      }
    });
    geometries.forEach((g) => g.dispose());
    materials.forEach((m) => m.dispose());
    for (const tex of [
      skyTex,
      ...barks,
      woodTex,
      darkWoodTex,
      capizCylTex,
      leafShadowTex,
      wordsTex,
      fireflyGlowTex,
      haloTex,
      portraitTex,
      plaqueTex,
      ...dayTextures,
    ]) {
      tex.dispose();
    }
    renderer.dispose();
  };

  return {
    ready,
    warmUp,
    resize,
    setSafeInsets,
    renderFrame,
    updatePortrait,
    updatePlaque,
    updateBack,
    updateDays,
    setRows: (next) => rows?.set(next),
    setOfferings,
    setGifts: (lights, sampaguita, favourite, thing) => locket?.gifts.set(lights, sampaguita, favourite, thing),
    doorShare: () => Math.min(1, door.angle / DOOR_OPEN),
    aimAt,
    wordSpot: () => locket && spotOf(isOpen() ? locket.spots.open : locket.spots.shut),
    spawnBurst,
    holdGift,
    letFall,
    dispose,
  };
}
