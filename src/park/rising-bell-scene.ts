import * as THREE from 'three';

export interface RisingBellSceneOptions {
  canvas: HTMLCanvasElement;
  name: string;
  subtitle: string;
  photoUrl?: string | null;
  photoSource?: CanvasImageSource | null;
  fallbackPortraitUrl: string;
  lightsCount: number;
  antialias: boolean;
  dpr: number;
  highQuality: boolean;
  /** Keep drawing buffer intact so 2D canvas drawImage / toBlob can read frames directly. */
  preserveDrawingBuffer?: boolean;
  /** Fractional horizontal frustum offset (-0.22 shifts the lantern to ~72% from left). */
  viewOffsetX?: number;
  /** Multiplier on camera distance (>1 zooms slightly out to frame the entire lantern). */
  distanceScale?: number;
  /** Vertical look target override (default 0.02). */
  lookAtY?: number;
  /** Scale multiplier for the park tree (e.g. 1.45 in full-screen clicked park view). */
  treeScale?: number;
  /** Adds subtle dusk island lawn, sea horizon, and distant park trees (for clicked park view). */
  showParkGround?: boolean;
  /** Optional top/bottom UI overlay heights (CSS px) to keep the full lantern framed between them. */
  safeInsets?: { top: number; bottom: number };
}

export interface RisingBellFrameState {
  /** Normalized 0..1 open progress (raw linear; eased inside with easeOutCubic). */
  openProgress: number;
  /** Elapsed time in seconds for gentle sway, firefly drift, and twinkle. */
  time: number;
  /** Frame delta in seconds (used to advance offering burst particles). */
  dt: number;
  orbitYaw: number;
  orbitPitch: number;
  /** Camera zoom factor (1 = default, >1 zooms in, <1 zooms out). */
  zoom?: number;
  calm: boolean;
}

export interface RisingBellSceneController {
  ready: Promise<void>;
  resize: (width: number, height: number) => void;
  setSafeInsets: (insets: { top: number; bottom: number } | undefined) => void;
  renderFrame: (state: RisingBellFrameState) => void;
  updatePortrait: (src: string | null, fallback: string, source?: CanvasImageSource | null) => Promise<void>;
  updatePlaque: (nextName: string, nextSub: string) => void;
  spawnBurst: (kind: 'firefly' | 'sampaguita' | 'favourite', reducedMotion: boolean) => void;
  dispose: () => void;
}

interface BurstParticle {
  sprite: THREE.Sprite;
  vx: number;
  vy: number;
  vz: number;
  wobblePhase: number;
  baseScale: number;
  age: number;
  life: number;
}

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

export const easeOutCubic = (x: number): number => 1 - Math.pow(1 - x, 3);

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

function makeBarkTex(): THREE.CanvasTexture {
  const cv = document.createElement('canvas');
  cv.width = 512;
  cv.height = 512;
  const ctx = cv.getContext('2d')!;
  ctx.fillStyle = '#5B3E2B';
  ctx.fillRect(0, 0, 512, 512);
  // Layered vertical bark plates, deep fissures, and warm sunlit ridges
  for (let i = 0; i < 280; i++) {
    const x = (i / 280) * 512;
    const mod = i % 5;
    ctx.strokeStyle = mod === 0 ? '#27170E' : mod === 1 ? '#3B2518' : mod === 2 ? '#75523B' : '#856046';
    ctx.globalAlpha = mod === 0 ? 0.46 : 0.24 + ((i * 19) % 10) * 0.03;
    ctx.lineWidth = mod === 0 ? 3.5 : 1.8 + (i % 4);
    ctx.beginPath();
    for (let y = 0; y <= 512; y += 18) {
      const w = Math.sin(y * 0.022 + i * 0.73) * 7 + Math.cos(y * 0.055 + i * 0.31) * 2.5;
      if (y === 0) ctx.moveTo(x + w, y);
      else ctx.lineTo(x + w, y);
    }
    ctx.stroke();
  }
  // Subtle horizontal lenticels / knots
  ctx.globalAlpha = 0.16;
  ctx.fillStyle = '#24140B';
  for (let i = 0; i < 45; i++) {
    const kx = (i * 97) % 490;
    const ky = (i * 131) % 500;
    ctx.fillRect(kx, ky, 14 + (i % 18), 2.5);
  }
  ctx.globalAlpha = 1;
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(2, 4);
  return t;
}

function makeFoliageTex(): THREE.CanvasTexture {
  const cv = document.createElement('canvas');
  cv.width = 256;
  cv.height = 256;
  const ctx = cv.getContext('2d')!;
  ctx.fillStyle = '#335E46';
  ctx.fillRect(0, 0, 256, 256);
  const shades = ['#214131', '#2B513D', '#3B6B4F', '#4A7C5C', '#1D392B'];
  for (let i = 0; i < 360; i++) {
    const x = (i * 73) % 256;
    const y = (i * 137) % 256;
    const rx = 8 + (i % 10);
    const ry = 4 + (i % 5);
    const rot = ((i * 29) % 314) / 100;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot);
    ctx.fillStyle = shades[i % shades.length]!;
    ctx.globalAlpha = 0.55;
    ctx.beginPath();
    ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  ctx.globalAlpha = 1;
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(2, 2);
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
  cv.width = 512;
  cv.height = 512;
  const ctx = cv.getContext('2d')!;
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
      ctx.fillRect(x + 3, y + 3, cw - 6, ch - 6);
    }
  }
  ctx.fillStyle = '#6A472C';
  for (let c = 0; c <= cols; c++) ctx.fillRect(c * cw - 2.5, 0, 5, 512);
  for (let r = 0; r <= rows; r++) ctx.fillRect(0, r * ch - 2.5, 512, 5);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

function drawPlaqueCanvas(cv: HTMLCanvasElement, name: string, subtitle: string): void {
  const ctx = cv.getContext('2d')!;
  const w = cv.width;
  const h = cv.height;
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
}

function makePortraitBackTex(): THREE.CanvasTexture {
  const cv = document.createElement('canvas');
  cv.width = 256;
  cv.height = 256;
  const ctx = cv.getContext('2d')!;
  const g = ctx.createRadialGradient(128, 128, 12, 128, 128, 130);
  g.addColorStop(0, '#6B4224');
  g.addColorStop(1, '#442614');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);

  ctx.strokeStyle = 'rgba(244, 201, 93, 0.55)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(128, 128, 96, 0, Math.PI * 2);
  ctx.stroke();

  // Warm carved firefly star on the back of the medallion
  ctx.fillStyle = '#F4C95D';
  ctx.beginPath();
  ctx.arc(128, 128, 16, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(244, 201, 93, 0.72)';
  ctx.lineWidth = 3;
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(128 + Math.cos(a) * 26, 128 + Math.sin(a) * 26);
    ctx.lineTo(128 + Math.cos(a) * 48, 128 + Math.sin(a) * 48);
    ctx.stroke();
  }

  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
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
  const g = ctx.createRadialGradient(256, 230, 30, 256, 256, 280);
  g.addColorStop(0, '#FFF6DF');
  g.addColorStop(0.65, '#E9D6B5');
  g.addColorStop(1, '#C5A57A');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 512, 512);
}

function drawPortraitSource(cv: HTMLCanvasElement, source: CanvasImageSource): void {
  const ctx = cv.getContext('2d')!;
  const w =
    source instanceof HTMLImageElement
      ? source.naturalWidth || source.width || 512
      : source instanceof HTMLCanvasElement
        ? source.width
        : 512;
  const h =
    source instanceof HTMLImageElement
      ? source.naturalHeight || source.height || 512
      : source instanceof HTMLCanvasElement
        ? source.height
        : 512;
  const side = Math.min(w, h);
  const sx = (w - side) / 2;
  const sy = (h - side) / 2;
  ctx.clearRect(0, 0, 512, 512);
  ctx.fillStyle = '#F3EDE2';
  ctx.fillRect(0, 0, 512, 512);
  ctx.drawImage(source, sx, sy, side, side, 0, 0, 512, 512);

  // Gentle warm edge vignette so the photo sits naturally inside the brass bezel
  const vig = ctx.createRadialGradient(256, 256, 175, 256, 256, 260);
  vig.addColorStop(0, 'rgba(58, 46, 40, 0)');
  vig.addColorStop(1, 'rgba(58, 46, 40, 0.22)');
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, 512, 512);
}

function makeBranch(
  points: [number, number, number][],
  rStart: number,
  rEnd: number,
  mat: THREE.Material,
  tubularSegments = 24,
  radialSegments = 12,
): THREE.Mesh {
  const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)));
  const geo = new THREE.TubeGeometry(curve, tubularSegments, rStart, radialSegments, false);
  const pos = geo.attributes.position!;
  const ringVerts = radialSegments + 1;
  for (let i = 0; i < pos.count; i++) {
    const t = Math.min(1, Math.floor(i / ringVerts) / tubularSegments);
    const center = curve.getPointAt(t);
    const f = THREE.MathUtils.lerp(1, rEnd / rStart, t);
    pos.setXYZ(
      i,
      center.x + (pos.getX(i) - center.x) * f,
      center.y + (pos.getY(i) - center.y) * f,
      center.z + (pos.getZ(i) - center.z) * f,
    );
  }
  geo.computeVertexNormals();
  return new THREE.Mesh(geo, mat);
}

/**
 * Shared Three.js Rising Capiz Bell-Lantern scene used by both the interactive
 * MemorialLanternStage and the live / exported 3D Share Card (PNG, GIF, JPEG).
 */
export function createRisingBellScene(options: RisingBellSceneOptions): RisingBellSceneController {
  const {
    canvas,
    name,
    subtitle,
    photoUrl = null,
    photoSource = null,
    fallbackPortraitUrl,
    lightsCount,
    antialias,
    dpr,
    highQuality,
    preserveDrawingBuffer = false,
    viewOffsetX = 0,
    distanceScale = 1,
    lookAtY = 0.02,
    treeScale = 1,
    showParkGround = false,
    safeInsets,
  } = options;

  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias,
    powerPreference: 'high-performance',
    alpha: false,
    preserveDrawingBuffer,
  });

  renderer.setPixelRatio(dpr);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.16;
  if (highQuality) {
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  }

  const scene = new THREE.Scene();
  const skyTex = makeDuskSkyTex();
  scene.background = skyTex;
  scene.fog = new THREE.FogExp2('#133747', 0.04);

  const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 60);
  scene.add(new THREE.HemisphereLight('#94D0E0', '#4A6854', 1.12));

  const duskSun = new THREE.DirectionalLight('#FFD8A6', 1.25);
  duskSun.position.set(4.5, 4.4, 5.2);
  if (highQuality) duskSun.castShadow = true;
  scene.add(duskSun);

  const moonRim = new THREE.DirectionalLight('#7CCCE0', 0.85);
  moonRim.position.set(-5, 3.8, -2.5);
  scene.add(moonRim);

  const innerLight = new THREE.PointLight('#FFCE7A', 0.8, 16, 1.4);
  innerLight.position.set(0, 0.1, 0.5);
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
  const barkTex = makeBarkTex();
  const foliageTex = makeFoliageTex();
  const woodTex = makeWoodTex('#6E4427', '#351C0E');
  const darkWoodTex = makeWoodTex('#4B2D19', '#221107');
  const capizCylTex = makeCapizShellTex(10, 5);
  const portraitBackTex = makePortraitBackTex();
  const fireflyGlowTex = makeFireflyGlowTex();
  const sampGlowTex = makeGlowTex('rgba(255, 255, 250, 1)', 'rgba(248, 240, 220, 0.72)', 'rgba(248, 240, 220, 0)');
  const favGlowTex = makeGlowTex('rgba(255, 245, 210, 1)', 'rgba(232, 131, 58, 0.72)', 'rgba(232, 131, 58, 0)');

  // Dynamic pet portrait canvas texture
  const portraitCanvas = document.createElement('canvas');
  portraitCanvas.width = 512;
  portraitCanvas.height = 512;
  drawPortraitPlaceholder(portraitCanvas);
  const portraitTex = new THREE.CanvasTexture(portraitCanvas);
  portraitTex.colorSpace = THREE.SRGBColorSpace;
  portraitTex.anisotropy = 4;

  // Dynamic dangling narra nameplate canvas texture
  const plaqueCanvas = document.createElement('canvas');
  plaqueCanvas.width = 512;
  plaqueCanvas.height = 144;
  drawPlaqueCanvas(plaqueCanvas, name, subtitle);
  const plaqueTex = new THREE.CanvasTexture(plaqueCanvas);
  plaqueTex.colorSpace = THREE.SRGBColorSpace;
  plaqueTex.anisotropy = 4;

  // Shared materials
  const matBark = new THREE.MeshStandardMaterial({
    color: '#9C7558',
    map: barkTex,
    bumpMap: barkTex,
    bumpScale: 0.08,
    roughness: 0.88,
    metalness: 0.02,
  });
  const matNarra = new THREE.MeshStandardMaterial({ map: woodTex, bumpMap: woodTex, bumpScale: 0.018, roughness: 0.58, metalness: 0.05 });
  const matDarkWood = new THREE.MeshStandardMaterial({ map: darkWoodTex, bumpMap: darkWoodTex, bumpScale: 0.015, roughness: 0.54, metalness: 0.08 });
  const matRope = new THREE.MeshStandardMaterial({ color: '#D4BE94', roughness: 0.88 });
  const matBrass = new THREE.MeshStandardMaterial({ color: '#E3BA60', roughness: 0.26, metalness: 0.8 });
  const matLeafA = new THREE.MeshStandardMaterial({
    color: '#427A58',
    map: foliageTex,
    bumpMap: foliageTex,
    bumpScale: 0.045,
    roughness: 0.8,
  });
  const matLeafB = new THREE.MeshStandardMaterial({
    color: '#538E66',
    map: foliageTex,
    bumpMap: foliageTex,
    bumpScale: 0.04,
    roughness: 0.78,
  });
  const matLeafC = new THREE.MeshStandardMaterial({
    color: '#326147',
    map: foliageTex,
    bumpMap: foliageTex,
    bumpScale: 0.05,
    roughness: 0.84,
  });
  const matBud = new THREE.MeshStandardMaterial({ color: '#FFFDF7', emissive: '#FFF0C4', emissiveIntensity: 0.18, roughness: 0.5 });
  const matPetal = new THREE.MeshStandardMaterial({ color: '#FFFDF8', emissive: '#FFF3D4', emissiveIntensity: 0.16, roughness: 0.48 });
  const matCenter = new THREE.MeshStandardMaterial({ color: '#F4C95D', roughness: 0.4 });
  const matSmallLeaf = new THREE.MeshStandardMaterial({ color: '#466E4F', roughness: 0.72 });
  const matCapizCyl = new THREE.MeshStandardMaterial({
    map: capizCylTex,
    color: '#FFF9EC',
    emissive: new THREE.Color('#F4C95D'),
    emissiveIntensity: 0.28,
    roughness: 0.22,
    metalness: 0.04,
    transparent: true,
    opacity: 0.92,
    side: THREE.DoubleSide,
  });
  const matPlaque = new THREE.MeshStandardMaterial({ map: plaqueTex, roughness: 0.45, metalness: 0.15 });
  const matPhoto = new THREE.MeshStandardMaterial({ map: portraitTex, roughness: 0.36 });
  const matPhotoBack = new THREE.MeshStandardMaterial({ map: portraitBackTex, roughness: 0.5, metalness: 0.12 });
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
  const tuftGeoA = new THREE.IcosahedronGeometry(0.85, 2);
  const tuftGeoB = new THREE.DodecahedronGeometry(0.78, 2);
  const budGeo = new THREE.SphereGeometry(0.036, 7, 7);
  const petalGeo = new THREE.SphereGeometry(0.032, 6, 6);
  const centerGeo = new THREE.SphereGeometry(0.018, 6, 6);
  const smallLeafGeo = new THREE.SphereGeometry(0.048, 6, 6);
  const ffHeadGeo = new THREE.SphereGeometry(0.0062, 6, 6);
  const ffThoraxGeo = new THREE.SphereGeometry(0.008, 7, 7);
  const ffAbdomenGeo = new THREE.SphereGeometry(0.0082, 7, 7);
  const ffTailGeo = new THREE.SphereGeometry(0.0095, 7, 7);
  const ffWingGeo = new THREE.CircleGeometry(0.0155, 8);

  // Ancient Philippine acacia / balete remembrance tree:
  // long sculptural gnarled trunk with creeping buttress & aerial roots,
  // visible multi-tiered spreading boughs, secondary forks & twigs, and airy layered foliage.
  const ts = Math.max(0.85, treeScale);
  const trunkZ = -2.45 - (ts - 1) * 0.95;
  const groundY = showParkGround ? -4.35 : -4.0;
  const bs = 0.92 + (ts - 1) * 0.55;
  const rs = Math.sqrt(ts);

  const canopy = new THREE.Group();

  // Long sculptural gnarled trunk with organic S-curve & wide root-to-crown taper
  canopy.add(
    makeBranch(
      [
        [0.16, groundY - 0.15, trunkZ - 0.16],
        [0.11, groundY + 1.5, trunkZ - 0.09],
        [0.02, -0.8, trunkZ - 0.02],
        [-0.04, 1.35, trunkZ + 0.05],
        [-0.02, 2.75, trunkZ + 0.02],
        [0.08, 4.35 + (ts - 1) * 0.7, trunkZ - 0.14],
      ],
      0.86 * rs,
      0.2 * rs,
      matBark,
      34,
      16,
    ),
  );

  // Sculpted balete-style clinging aerial roots weaving down the long tree body
  const clingingSpecs: ReadonlyArray<[number, number, number, number]> = [
    [-0.44 * rs, 2.55, 0.24, 0.13 * rs],
    [0.42 * rs, 2.45, 0.22, 0.12 * rs],
    [-0.22 * rs, 2.15, 0.42, 0.095 * rs],
    [0.24 * rs, 2.25, 0.4, 0.09 * rs],
  ];
  for (let i = 0; i < clingingSpecs.length; i++) {
    const [ox, topY, zOff, rad] = clingingSpecs[i]!;
    const dir = ox < 0 ? -1 : 1;
    canopy.add(
      makeBranch(
        [
          [ox * 0.6, topY, trunkZ + zOff * 0.5],
          [ox * 1.05, 0.45, trunkZ + zOff],
          [ox * 0.95 + dir * 0.24, groundY + 1.85, trunkZ + zOff * 1.05],
          [ox * 1.65 + dir * 0.72, groundY + 0.45, trunkZ + zOff * 1.65],
          [ox * 2.5 + dir * 1.35, groundY - 0.08, trunkZ + zOff * 2.3],
        ],
        rad,
        rad * 0.48,
        matBark,
        22,
        8,
      ),
    );
  }

  // 8 flaring root buttresses + forked surface roots creeping organically across the dusk lawn
  const rootCount = 8;
  for (let i = 0; i < rootCount; i++) {
    const a = (i / rootCount) * Math.PI * 2 + 0.22;
    const reach = (2.55 + (i % 3) * 0.62) * rs;
    const startH = groundY + 2.05 + (i % 2) * 0.55;
    const cx = Math.cos(a);
    const sz = Math.sin(a);
    const midX = 0.14 + cx * reach * 0.52;
    const midZ = trunkZ - 0.12 + sz * reach * 0.52;
    const endX = 0.14 + cx * reach;
    const endZ = trunkZ - 0.12 + sz * reach;

    canopy.add(
      makeBranch(
        [
          [0.14 + cx * 0.34 * rs, startH, trunkZ - 0.12 + sz * 0.34 * rs],
          [0.14 + cx * reach * 0.3, groundY + 0.98, trunkZ - 0.12 + sz * reach * 0.3],
          [midX, groundY + 0.28, midZ],
          [endX, groundY - 0.08, endZ],
        ],
        0.32 * rs,
        0.08 * rs,
        matBark,
        16,
        9,
      ),
    );

    // Forked secondary root toe branching off every root buttress
    const forkAngle = a + (i % 2 === 0 ? 0.46 : -0.46);
    const forkReach = reach * 0.65;
    canopy.add(
      makeBranch(
        [
          [midX, groundY + 0.28, midZ],
          [midX + Math.cos(forkAngle) * forkReach * 0.5, groundY + 0.14, midZ + Math.sin(forkAngle) * forkReach * 0.5],
          [midX + Math.cos(forkAngle) * forkReach, groundY - 0.08, midZ + Math.sin(forkAngle) * forkReach],
        ],
        0.14 * rs,
        0.045 * rs,
        matBark,
        10,
        7,
      ),
    );
  }

  // Forward-reaching lantern bough + curled upper twig extending naturally from the trunk to (0, 1.98, 0)
  canopy.add(
    makeBranch(
      [
        [0, 2.52, trunkZ + 0.05],
        [0.05, 2.22, trunkZ * 0.52],
        [0, 1.98, 0],
        [0.08, 1.94, 0.42],
        [0.24, 2.08, 0.72],
      ],
      0.24 * rs,
      0.045,
      matBark,
      22,
      12,
    ),
    makeBranch(
      [
        [0.03, 2.18, trunkZ * 0.45],
        [-0.45, 2.48, trunkZ * 0.25],
        [-0.95, 2.86, trunkZ * 0.12],
      ],
      0.11 * rs,
      0.035,
      matBark,
      12,
      8,
    ),
    makeBranch(
      [
        [0.03, 2.16, trunkZ * 0.42],
        [0.52, 2.52, trunkZ * 0.22],
        [1.08, 2.94, trunkZ * 0.1],
      ],
      0.11 * rs,
      0.035,
      matBark,
      12,
      8,
    ),
  );

  // Multi-tiered spreading acacia boughs with visible secondary forks & slender twigs
  const leftBoughPts: [number, number, number][] = [
    [-0.1, 2.38, trunkZ + 0.04],
    [-1.7 * bs, 2.66, trunkZ * 0.56],
    [-3.45 * bs, 2.72, trunkZ * 0.34],
    [-5.1 * bs, 3.12, trunkZ * 0.46],
  ];
  const rightBoughPts: [number, number, number][] = [
    [0.1, 2.46, trunkZ + 0.04],
    [1.75 * bs, 2.74, trunkZ * 0.54],
    [3.55 * bs, 2.78, trunkZ * 0.3],
    [5.2 * bs, 3.18, trunkZ * 0.42],
  ];
  const midLeftPts: [number, number, number][] = [
    [-0.08, 2.95, trunkZ],
    [-1.55 * bs, 3.85, trunkZ - 0.18],
    [-3.25 * bs, 4.45, trunkZ - 0.3],
    [-4.35 * bs, 4.95, trunkZ - 0.45],
  ];
  const midRightPts: [number, number, number][] = [
    [0.08, 3.05, trunkZ],
    [1.6 * bs, 3.92, trunkZ - 0.15],
    [3.35 * bs, 4.52, trunkZ - 0.25],
    [4.45 * bs, 5.02, trunkZ - 0.4],
  ];
  const crownLeftPts: [number, number, number][] = [
    [-0.04, 3.65, trunkZ - 0.06],
    [-0.95 * bs, 4.75, trunkZ - 0.3],
    [-1.95 * bs, 5.45, trunkZ - 0.5],
  ];
  const crownRightPts: [number, number, number][] = [
    [0.06, 3.75, trunkZ - 0.06],
    [1.05 * bs, 4.82, trunkZ - 0.28],
    [2.05 * bs, 5.52, trunkZ - 0.48],
  ];
  const backBoughPts: [number, number, number][] = [
    [0.02, 2.95, trunkZ - 0.08],
    [0.2, 3.9, trunkZ - 1.85 * bs],
    [-0.25, 4.55, trunkZ - 3.45 * bs],
  ];

  // Secondary forks & reaching twigs branching off the main limbs so real wood weaves visibly through the canopy
  const subBranches: ReadonlyArray<{ pts: [number, number, number][]; r0: number; r1: number }> = [
    // Left lower limb forks
    {
      pts: [
        leftBoughPts[1]!,
        [-2.35 * bs, 3.28, trunkZ * 0.36],
        [-3.15 * bs, 3.78, trunkZ * 0.22],
      ],
      r0: 0.14 * rs,
      r1: 0.04,
    },
    {
      pts: [
        leftBoughPts[2]!,
        [-4.15 * bs, 2.48, trunkZ * 0.18],
        [-4.95 * bs, 2.62, trunkZ * 0.08],
      ],
      r0: 0.11 * rs,
      r1: 0.032,
    },
    {
      pts: [
        leftBoughPts[2]!,
        [-4.0 * bs, 3.45, trunkZ * 0.46],
        [-4.65 * bs, 4.02, trunkZ * 0.56],
      ],
      r0: 0.11 * rs,
      r1: 0.032,
    },
    // Right lower limb forks
    {
      pts: [
        rightBoughPts[1]!,
        [2.42 * bs, 3.35, trunkZ * 0.34],
        [3.22 * bs, 3.86, trunkZ * 0.2],
      ],
      r0: 0.14 * rs,
      r1: 0.04,
    },
    {
      pts: [
        rightBoughPts[2]!,
        [4.22 * bs, 2.55, trunkZ * 0.14],
        [5.05 * bs, 2.7, trunkZ * 0.05],
      ],
      r0: 0.11 * rs,
      r1: 0.032,
    },
    {
      pts: [
        rightBoughPts[2]!,
        [4.05 * bs, 3.52, trunkZ * 0.42],
        [4.75 * bs, 4.1, trunkZ * 0.52],
      ],
      r0: 0.11 * rs,
      r1: 0.032,
    },
    // Upper limb forks
    {
      pts: [
        midLeftPts[1]!,
        [-1.85 * bs, 4.55, trunkZ + 0.4],
        [-2.55 * bs, 5.05, trunkZ + 0.72],
      ],
      r0: 0.12 * rs,
      r1: 0.035,
    },
    {
      pts: [
        midRightPts[1]!,
        [1.92 * bs, 4.62, trunkZ + 0.38],
        [2.65 * bs, 5.12, trunkZ + 0.7],
      ],
      r0: 0.12 * rs,
      r1: 0.035,
    },
    // Small gnarled lower-trunk side shoot for natural age character
    {
      pts: [
        [-0.18 * rs, 0.85, trunkZ + 0.02],
        [-0.95 * rs, 1.18, trunkZ + 0.18],
        [-1.55 * rs, 1.52, trunkZ + 0.32],
      ],
      r0: 0.11 * rs,
      r1: 0.03,
    },
    {
      pts: [
        [0.18 * rs, 1.25, trunkZ + 0.02],
        [1.02 * rs, 1.56, trunkZ + 0.22],
        [1.62 * rs, 1.88, trunkZ + 0.36],
      ],
      r0: 0.1 * rs,
      r1: 0.028,
    },
  ];

  canopy.add(
    makeBranch(leftBoughPts, 0.3 * rs, 0.06, matBark, 22, 12),
    makeBranch(rightBoughPts, 0.3 * rs, 0.06, matBark, 22, 12),
    makeBranch(midLeftPts, 0.24 * rs, 0.055, matBark, 18, 10),
    makeBranch(midRightPts, 0.24 * rs, 0.055, matBark, 18, 10),
    makeBranch(crownLeftPts, 0.2 * rs, 0.05, matBark, 14, 10),
    makeBranch(crownRightPts, 0.2 * rs, 0.05, matBark, 14, 10),
    makeBranch(backBoughPts, 0.24 * rs, 0.07, matBark, 16, 10),
  );
  for (const sb of subBranches) {
    canopy.add(makeBranch(sb.pts, sb.r0, sb.r1, matBark, 12, 8));
  }

  // Airy layered foliage puffs perched around the branch tips & upper crown so the gnarled boughs show through clearly
  const foliage = new THREE.Group();
  const leafMats = [matLeafA, matLeafB, matLeafC];
  const makeCanopyCluster = (x: number, y: number, z: number, rx: number, ry: number, rz: number, seed: number) => {
    const g = new THREE.Group();
    g.position.set(x, y, z);
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2 + seed;
      const m = new THREE.Mesh(i % 2 === 0 ? tuftGeoA : tuftGeoB, leafMats[(i + seed) % leafMats.length]!);
      const localS = i === 0 ? 1 : 0.7 + ((i * 7 + seed) % 3) * 0.1;
      m.scale.set(rx * localS, ry * localS, rz * localS);
      if (i > 0) {
        m.position.set(
          Math.cos(a) * rx * 0.56,
          (i % 2 === 0 ? 0.16 : -0.1) * ry,
          Math.sin(a) * rz * 0.52,
        );
      }
      m.rotation.set(0.15 * Math.sin(a), a, 0.12 * Math.cos(a));
      g.add(m);
    }
    return g;
  };

  const cs = 0.84 + (ts - 1) * 0.62;
  const canopySpecs: ReadonlyArray<[number, number, number, number, number, number, number]> = [
    // High sunlit acacia umbrella crown
    [0, 5.45 + (ts - 1) * 0.7, trunkZ - 0.2, 2.05 * cs, 1.05 * cs, 1.85 * cs, 1],
    [-1.95 * bs, 5.35 + (ts - 1) * 0.65, trunkZ - 0.35, 1.65 * cs, 0.88 * cs, 1.45 * cs, 2],
    [2.05 * bs, 5.42 + (ts - 1) * 0.65, trunkZ - 0.3, 1.65 * cs, 0.88 * cs, 1.45 * cs, 3],
    // Forward overhanging leaf tufts well above the lantern (leaving wooden boughs visible underneath!)
    [-1.15 * cs, 3.82 + (ts - 1) * 0.35, trunkZ * 0.32, 1.15 * cs, 0.62 * cs, 1.05 * cs, 4],
    [1.22 * cs, 3.88 + (ts - 1) * 0.35, trunkZ * 0.3, 1.15 * cs, 0.62 * cs, 1.05 * cs, 5],
    // Left sweeping branch-tip clusters
    [-3.15 * bs, 3.85 + (ts - 1) * 0.25, trunkZ * 0.32, 1.42 * cs, 0.72 * cs, 1.25 * cs, 6],
    [-4.95 * bs, 3.45 + (ts - 1) * 0.22, trunkZ * 0.42, 1.32 * cs, 0.65 * cs, 1.15 * cs, 7],
    [-4.25 * bs, 4.95 + (ts - 1) * 0.45, trunkZ - 0.35, 1.45 * cs, 0.78 * cs, 1.3 * cs, 8],
    // Right sweeping branch-tip clusters
    [3.25 * bs, 3.92 + (ts - 1) * 0.25, trunkZ * 0.28, 1.42 * cs, 0.72 * cs, 1.25 * cs, 9],
    [5.05 * bs, 3.52 + (ts - 1) * 0.22, trunkZ * 0.38, 1.32 * cs, 0.65 * cs, 1.15 * cs, 10],
    [4.35 * bs, 5.02 + (ts - 1) * 0.45, trunkZ - 0.3, 1.45 * cs, 0.78 * cs, 1.3 * cs, 11],
    // Small leaf sprigs on the gnarled lower-trunk side shoots
    [-1.58 * rs, 1.66, trunkZ + 0.34, 0.42 * cs, 0.26 * cs, 0.38 * cs, 12],
    [1.66 * rs, 2.02, trunkZ + 0.38, 0.42 * cs, 0.26 * cs, 0.38 * cs, 13],
    // Deep rear canopy fullness
    [0, 4.8 + (ts - 1) * 0.55, trunkZ - 2.6 * bs, 1.95 * cs, 0.98 * cs, 1.65 * cs, 14],
  ];
  for (const [x, y, z, rx, ry, rz, seed] of canopySpecs) {
    foliage.add(makeCanopyCluster(x, y, z, rx, ry, rz, seed));
  }

  // Hanging sampaguita garlands physically attached right to the left & right wooden boughs
  const makeHangingGarland = (x: number, y: number, z: number, len = 0.88): THREE.Group => {
    const g = new THREE.Group();
    g.position.set(x, y, z);
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, len, 5), matLeafB);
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

  foliage.add(
    makeHangingGarland(leftBoughPts[1]![0], leftBoughPts[1]![1] - 0.06, leftBoughPts[1]![2], 0.95),
    makeHangingGarland(rightBoughPts[1]![0], rightBoughPts[1]![1] - 0.06, rightBoughPts[1]![2], 0.88),
    makeHangingGarland(leftBoughPts[2]![0], leftBoughPts[2]![1] - 0.05, leftBoughPts[2]![2], 0.74),
    makeHangingGarland(rightBoughPts[2]![0], rightBoughPts[2]![1] - 0.05, rightBoughPts[2]![2], 0.72),
  );
  canopy.add(foliage);
  scene.add(canopy);

  // In full-screen clicked park view, ground the long tree on the dusk island lawn with tall branching companion trees
  if (showParkGround) {
    const lawn = new THREE.Mesh(
      new THREE.CircleGeometry(34, 40),
      new THREE.MeshStandardMaterial({ color: '#32563F', roughness: 0.96 }),
    );
    lawn.rotation.x = -Math.PI / 2;
    lawn.position.set(0, groundY, -7);
    scene.add(lawn);

    const sea = new THREE.Mesh(
      new THREE.CircleGeometry(90, 40),
      new THREE.MeshStandardMaterial({ color: '#1C4654', roughness: 0.9 }),
    );
    sea.rotation.x = -Math.PI / 2;
    sea.position.set(0, groundY - 0.22, -16);
    scene.add(sea);

    const neighborTrees: ReadonlyArray<{ x: number; z: number; h: number; r: number }> = [
      { x: -10.5, z: -11.5, h: 6.9, r: 2.4 },
      { x: 11.2, z: -12.2, h: 7.3, r: 2.6 },
      { x: -16.0, z: -16.5, h: 6.6, r: 2.3 },
      { x: 16.5, z: -17.0, h: 7.1, r: 2.5 },
    ];
    for (let i = 0; i < neighborTrees.length; i++) {
      const nt = neighborTrees[i]!;
      const nTrunk = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.48, nt.h, 10), matBark);
      nTrunk.position.set(nt.x, groundY + nt.h / 2, nt.z);
      const forkY = groundY + nt.h * 0.74;
      const nLimbL = makeBranch(
        [
          [nt.x, forkY, nt.z],
          [nt.x - nt.r * 0.75, forkY + 1.3, nt.z + 0.2],
        ],
        0.16,
        0.06,
        matBark,
        8,
        6,
      );
      const nLimbR = makeBranch(
        [
          [nt.x, forkY + 0.15, nt.z],
          [nt.x + nt.r * 0.78, forkY + 1.4, nt.z - 0.2],
        ],
        0.16,
        0.06,
        matBark,
        8,
        6,
      );
      const nCrown = makeCanopyCluster(nt.x, groundY + nt.h + nt.r * 0.18, nt.z, nt.r, nt.r * 0.52, nt.r * 0.88, i + 15);
      scene.add(nTrunk, nLimbL, nLimbR, nCrown);
    }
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
  for (let i = 0; i < distantSpecs.length; i++) {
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
    glow.position.set(0, -0.002, -0.019);
    glow.scale.set(baseScale, baseScale, 1);

    group.add(head, thorax, abdomen, tail, wingL, wingR, glow);
    return { group, wingL, wingR, tailMat, glow };
  };

  // =========================================================================
  // RISING CAPIZ BELL-LANTERN
  // =========================================================================
  const swing = new THREE.Group();
  swing.position.set(0, 1.94, 0);
  scene.add(swing);

  const ropeLoop = new THREE.Mesh(new THREE.TorusGeometry(0.14, 0.032, 8, 16), matRope);
  ropeLoop.position.y = 0.04;
  const mainCord = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 2.05, 8), matRope);
  mainCord.position.y = -1.02;
  swing.add(ropeLoop, mainCord);

  // Open-air circular hardwood altar suspended on 3 slender brass chains
  const altar = new THREE.Group();
  altar.position.y = -1.94;
  swing.add(altar);

  const topHub = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, 0.1, 16), matBrass);
  topHub.position.y = 1.05;
  const tray = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 0.82, 0.14, 32), matNarra);
  tray.position.y = -0.82;
  const trayRim = new THREE.Mesh(new THREE.TorusGeometry(0.94, 0.035, 8, 36), matBrass);
  trayRim.rotation.x = Math.PI / 2;
  trayRim.position.y = -0.75;
  altar.add(topHub, tray, trayRim);

  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + Math.PI / 6;
    const start = new THREE.Vector3(Math.cos(a) * 0.18, 1.02, Math.sin(a) * 0.18);
    const end = new THREE.Vector3(Math.cos(a) * 0.9, -0.75, Math.sin(a) * 0.9);
    const mid = start.clone().add(end).multiplyScalar(0.5);
    const len = start.distanceTo(end);
    const chain = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, len, 6), matBrass);
    chain.position.copy(mid);
    chain.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), end.clone().sub(start).normalize());
    altar.add(chain);
  }

  // Round medallion portrait
  const portraitGroup = new THREE.Group();
  portraitGroup.position.set(0, 0.02, 0);
  const radius = 0.56;
  const bezel = new THREE.Mesh(new THREE.TorusGeometry(radius + 0.035, 0.048, 12, 36), matBrass);
  const backDisc = new THREE.Mesh(new THREE.CylinderGeometry(radius + 0.03, radius + 0.03, 0.06, 36), matDarkWood);
  backDisc.rotation.x = Math.PI / 2;
  const photoMesh = new THREE.Mesh(new THREE.CircleGeometry(radius, 36), matPhoto);
  photoMesh.position.z = 0.034;
  const photoBackMesh = new THREE.Mesh(new THREE.CircleGeometry(radius, 36), matPhotoBack);
  photoBackMesh.rotation.y = Math.PI;
  photoBackMesh.position.z = -0.034;
  portraitGroup.add(bezel, backDisc, photoMesh, photoBackMesh);
  altar.add(portraitGroup);

  // Circling sampaguita blossoms around the altar tray
  const sampRing = new THREE.Group();
  sampRing.position.y = -0.75;
  const sampCount = 12;
  for (let i = 0; i < sampCount; i++) {
    const a = (i / sampCount) * Math.PI * 2;
    const x = Math.cos(a) * 0.76;
    const z = Math.sin(a) * 0.76;
    const bl = new THREE.Group();
    bl.position.set(x, 0.03, z);
    for (let k = 0; k < 5; k++) {
      const ka = (k / 5) * Math.PI * 2;
      const p = new THREE.Mesh(petalGeo, matPetal);
      p.scale.set(1.2, 0.5, 0.85);
      p.position.set(Math.cos(ka) * 0.035, 0, Math.sin(ka) * 0.035);
      bl.add(p);
    }
    bl.add(new THREE.Mesh(centerGeo, matCenter));
    if (i % 2 === 0) {
      const lf = new THREE.Mesh(smallLeafGeo, matSmallLeaf);
      lf.scale.set(1.4, 0.25, 0.65);
      lf.position.set(Math.cos(a + 0.2) * 0.06, -0.01, Math.sin(a + 0.2) * 0.06);
      bl.add(lf);
    }
    sampRing.add(bl);
  }
  altar.add(sampRing);

  // Two guardian fireflies hovering gently beside the portrait medallion
  const guardianL = buildFireflyBody('#F4F688', 0.29);
  guardianL.group.position.set(-0.7, -0.36, 0.32);
  guardianL.group.rotation.y = 0.65;
  const guardianR = buildFireflyBody('#FDE278', 0.29);
  guardianR.group.position.set(0.7, -0.36, 0.32);
  guardianR.group.rotation.y = -0.65;
  const guardianTailBright = new THREE.Color('#FFFEE4');
  const guardianTailDim = new THREE.Color('#C4B85A');
  altar.add(guardianL.group, guardianR.group);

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

  // Sculpted translucent capiz bell-shade that glides smoothly UPWARD along the rope
  const shade = new THREE.Group();
  const dome = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 1.06, 0.38, 24), matDarkWood);
  dome.position.y = 0.98;
  const cyl = new THREE.Mesh(new THREE.CylinderGeometry(1.04, 1.04, 1.56, 28, 1, true), matCapizCyl);
  cyl.position.y = 0.02;
  const botRing = new THREE.Mesh(new THREE.TorusGeometry(1.04, 0.042, 8, 32), matDarkWood);
  botRing.rotation.x = Math.PI / 2;
  botRing.position.y = -0.76;
  const goldBand = new THREE.Mesh(new THREE.TorusGeometry(1.05, 0.02, 8, 32), matBrass);
  goldBand.rotation.x = Math.PI / 2;
  goldBand.position.y = 0.78;
  shade.add(dome, cyl, botRing, goldBand);
  altar.add(shade);

  // Realistic 3D drifting bioluminescent fireflies (delicate insect silhouette + fluttering wings + crisp tail glow + soft flight wake)
  const fireflyTotal = Math.min(28, (highQuality ? 18 : 11) + Math.min(10, Math.floor(lightsCount / 15)));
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

  const bursts: BurstParticle[] = [];
  let flareBoost = 0;
  let sampPulse = 0;
  let disposed = false;

  const spawnBurst = (kind: 'firefly' | 'sampaguita' | 'favourite', reducedMotion: boolean) => {
    if (kind === 'firefly') flareBoost = 3.2;
    if (kind === 'sampaguita') sampPulse = 1.2;
    if (kind === 'favourite') flareBoost = Math.max(flareBoost, 2.0);
    const tex = kind === 'sampaguita' ? sampGlowTex : kind === 'favourite' ? favGlowTex : fireflyGlowTex;
    const count = reducedMotion ? 6 : 16;
    for (let i = 0; i < count; i++) {
      const color =
        kind === 'sampaguita'
          ? '#FFFDF7'
          : kind === 'favourite'
            ? '#F6B16A'
            : i % 2 === 0
              ? '#F1F686'
              : '#FFE37A';
      const sp = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: tex,
          color,
          transparent: true,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      );
      const a = (i / count) * Math.PI * 2 + Math.random() * 0.3;
      const spread = kind === 'sampaguita' ? 0.75 : 0.35;
      sp.position.set(Math.cos(a) * spread, kind === 'sampaguita' ? -0.68 : -0.1, Math.sin(a) * spread + 0.15);
      const s = kind === 'sampaguita' ? 0.22 : kind === 'favourite' ? 0.2 : 0.17 + (i % 3) * 0.025;
      sp.scale.set(s, s, 1);
      scene.add(sp);
      bursts.push({
        sprite: sp,
        vx: Math.cos(a) * (0.28 + Math.random() * 0.35),
        vy: 0.52 + Math.random() * 0.62,
        vz: Math.sin(a) * 0.25,
        wobblePhase: Math.random() * Math.PI * 2,
        baseScale: s,
        age: 0,
        life: 1.95,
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
  };

  const portraitPromise = updatePortrait(photoUrl, fallbackPortraitUrl, photoSource);
  const fontsPromise = Promise.allSettled([
    document.fonts.load('600 48px "Fraunces Variable"'),
    document.fonts.load('600 20px "Plus Jakarta Sans Variable"'),
  ]).then(() => {
    if (disposed) return;
    drawPlaqueCanvas(plaqueCanvas, activeName, activeSubtitle);
    plaqueTex.needsUpdate = true;
  });

  const ready = Promise.all([portraitPromise, fontsPromise]).then(() => undefined);

  let viewW = 1;
  let viewH = 1;
  let targetSafeInsets: { top: number; bottom: number } | undefined = safeInsets ? { ...safeInsets } : undefined;
  let currentSafeInsets: { top: number; bottom: number } | undefined = safeInsets ? { ...safeInsets } : undefined;

  const applyCameraProjection = () => {
    camera.aspect = viewW / viewH;
    const offsetX = viewOffsetX !== 0 ? viewW * viewOffsetX : 0;
    const offsetY = currentSafeInsets ? (currentSafeInsets.bottom - currentSafeInsets.top) * 0.5 : 0;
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

  const setSafeInsets = (insets: { top: number; bottom: number } | undefined) => {
    if (!insets) {
      targetSafeInsets = undefined;
      currentSafeInsets = undefined;
      applyCameraProjection();
      return;
    }
    targetSafeInsets = { top: insets.top, bottom: insets.bottom };
    if (!currentSafeInsets) {
      currentSafeInsets = { top: insets.top, bottom: insets.bottom };
      applyCameraProjection();
    }
  };

  const renderFrame = ({ openProgress, time, dt, orbitYaw, orbitPitch, zoom = 1, calm }: RisingBellFrameState) => {
    if (disposed) return;

    // Smoothly ease safe-area insets (e.g., when the bottom drawer slides open/closed)
    // so camera framing & vertical offset glide seamlessly without a single-frame snap or flicker.
    if (targetSafeInsets && currentSafeInsets) {
      const dTop = targetSafeInsets.top - currentSafeInsets.top;
      const dBot = targetSafeInsets.bottom - currentSafeInsets.bottom;
      if (Math.abs(dTop) > 0.05 || Math.abs(dBot) > 0.05) {
        const k = calm ? 1 : 1 - Math.exp(-dt * 11);
        currentSafeInsets.top = Math.abs(dTop) < 0.08 ? targetSafeInsets.top : currentSafeInsets.top + dTop * k;
        currentSafeInsets.bottom = Math.abs(dBot) < 0.08 ? targetSafeInsets.bottom : currentSafeInsets.bottom + dBot * k;
        applyCameraProjection();
      }
    }

    const p = easeOutCubic(Math.max(0, Math.min(1, openProgress)));

    flareBoost = Math.max(0, flareBoost - dt * 2.2);
    sampPulse = Math.max(0, sampPulse - dt * 1.4);
    innerLight.intensity = 0.65 + p * 2.6 + (calm ? 0 : Math.sin(time * 3.0) * 0.15) + flareBoost;
    matPetal.emissiveIntensity = 0.16 + sampPulse * 0.45;

    // Rising capiz bell-shade vertical glide + gentle canopy tuck
    shade.position.y = p * 1.48;
    shade.scale.set(1, THREE.MathUtils.lerp(1, 0.72, p), 1);

    if (!calm) {
      foliage.rotation.z = Math.sin(time * 1.1) * 0.012;
      swing.rotation.z = Math.sin(time * 0.9) * 0.02;
      plaque.rotation.z = Math.sin(time * 1.3 + 0.5) * 0.035;

      // Animate the two hovering guardian fireflies beside the portrait
      const glPulse = 0.56 + 0.44 * fireflyFlash(time, 0.28, 0.12, 0.58);
      const grPulse = 0.56 + 0.44 * fireflyFlash(time, 0.28, 0.62, 0.58);
      guardianL.group.position.set(
        -0.7 + Math.sin(time * 1.7) * 0.045,
        -0.36 + Math.sin(time * 2.2) * 0.065,
        0.32 + Math.cos(time * 1.5) * 0.035,
      );
      guardianL.group.rotation.y = 0.65 + Math.sin(time * 1.1) * 0.22;
      const flapL = Math.sin(time * 44) * 0.55;
      guardianL.wingL.rotation.z = 0.22 + flapL;
      guardianL.wingR.rotation.z = -0.22 - flapL;
      guardianL.glow.scale.setScalar(0.2 + 0.14 * glPulse);
      guardianL.glow.material.opacity = 0.58 + 0.42 * glPulse;
      guardianL.tailMat.color.copy(guardianTailDim).lerp(guardianTailBright, glPulse);

      guardianR.group.position.set(
        0.7 + Math.cos(time * 1.6) * 0.045,
        -0.36 + Math.cos(time * 2.1) * 0.065,
        0.32 + Math.sin(time * 1.4) * 0.035,
      );
      guardianR.group.rotation.y = -0.65 + Math.cos(time * 1.05) * 0.22;
      const flapR = Math.sin(time * 46 + 1.4) * 0.55;
      guardianR.wingL.rotation.z = 0.22 + flapR;
      guardianR.wingR.rotation.z = -0.22 - flapR;
      guardianR.glow.scale.setScalar(0.2 + 0.14 * grPulse);
      guardianR.glow.material.opacity = 0.58 + 0.42 * grPulse;
      guardianR.tailMat.color.copy(guardianTailDim).lerp(guardianTailBright, grPulse);
    } else {
      foliage.rotation.z = 0;
      swing.rotation.z = 0;
      plaque.rotation.z = 0;
      guardianL.group.position.set(-0.7, -0.36, 0.32);
      guardianR.group.position.set(0.7, -0.36, 0.32);
      guardianL.wingL.rotation.z = 0.28;
      guardianL.wingR.rotation.z = -0.28;
      guardianR.wingL.rotation.z = 0.28;
      guardianR.wingR.rotation.z = -0.28;
      guardianL.glow.scale.setScalar(0.29);
      guardianR.glow.scale.setScalar(0.29);
      guardianL.glow.material.opacity = 0.9;
      guardianR.glow.material.opacity = 0.9;
      guardianL.tailMat.color.copy(guardianTailBright);
      guardianR.tailMat.color.copy(guardianTailBright);
    }

    let dist: number;
    if (currentSafeInsets) {
      // Fit the full 3.92-unit lantern height (capiz dome -> carved nameplate -> brass tassel)
      // and 2.75-unit horizontal width cleanly inside the unobstructed safe band between UI overlays.
      const pad = 18;
      const safeH = Math.max(viewH * 0.38, viewH - currentSafeInsets.top - currentSafeInsets.bottom - pad);
      const safeFrac = Math.min(1, safeH / viewH);
      const tanHalfFov = Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5));
      const distVertical = 3.92 / (2 * tanHalfFov * safeFrac);
      const distHorizontal = 2.75 / (2 * tanHalfFov * Math.max(0.35, camera.aspect) * 0.88);
      const openDist = Math.max(5.4, distVertical, distHorizontal) * distanceScale;
      dist = THREE.MathUtils.lerp(openDist * 1.12, openDist, p);
    } else {
      const aspectPad = Math.max(1, 1.32 / Math.max(0.85, camera.aspect));
      dist = THREE.MathUtils.lerp(6.25, 5.28, p) * aspectPad * distanceScale;
    }
    dist = Math.max(2.3, dist / Math.max(0.42, zoom));
    const baseY = THREE.MathUtils.lerp(lookAtY + 0.16, lookAtY, p);
    const swayYaw = orbitYaw + (calm ? 0 : Math.sin(time * 0.45) * 0.03);
    camera.position.set(
      Math.sin(swayYaw) * Math.cos(orbitPitch) * dist,
      baseY + Math.sin(orbitPitch) * dist,
      Math.cos(swayYaw) * Math.cos(orbitPitch) * dist,
    );
    camera.lookAt(0, lookAtY, 0);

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
    for (let i = bursts.length - 1; i >= 0; i--) {
      const b = bursts[i]!;
      b.age += dt;
      const wobble = Math.sin(b.age * 7.5 + b.wobblePhase) * 0.22;
      b.sprite.position.x += (b.vx + wobble) * dt;
      b.sprite.position.y += b.vy * dt;
      b.sprite.position.z += b.vz * dt;
      const tNorm = Math.min(1, b.age / b.life);
      const fade = Math.pow(1 - tNorm, 1.35);
      const pulse = 0.78 + 0.22 * Math.sin(b.age * 16 + b.wobblePhase);
      b.sprite.material.opacity = Math.max(0, fade * pulse);
      const sc = b.baseScale * (0.55 + 0.55 * fade);
      b.sprite.scale.set(sc, sc, 1);
      if (b.age >= b.life) {
        scene.remove(b.sprite);
        b.sprite.material.dispose();
        bursts.splice(i, 1);
      }
    }

    renderer.render(scene, camera);
  };

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    portraitLoadSeq += 1;

    const geometries = new Set<THREE.BufferGeometry>();
    const materials = new Set<THREE.Material>();
    scene.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        geometries.add(obj.geometry);
        if (Array.isArray(obj.material)) obj.material.forEach((m) => materials.add(m));
        else materials.add(obj.material);
      } else if (obj instanceof THREE.Sprite) {
        materials.add(obj.material);
      }
    });
    geometries.forEach((g) => g.dispose());
    materials.forEach((m) => m.dispose());
    for (const tex of [
      skyTex,
      barkTex,
      foliageTex,
      woodTex,
      darkWoodTex,
      capizCylTex,
      portraitBackTex,
      fireflyGlowTex,
      sampGlowTex,
      favGlowTex,
      portraitTex,
      plaqueTex,
    ]) {
      tex.dispose();
    }
    renderer.dispose();
  };

  return {
    ready,
    resize,
    setSafeInsets,
    renderFrame,
    updatePortrait,
    updatePlaque,
    spawnBurst,
    dispose,
  };
}
