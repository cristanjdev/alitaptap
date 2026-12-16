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
  calm: boolean;
}

export interface RisingBellSceneController {
  ready: Promise<void>;
  resize: (width: number, height: number) => void;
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
  age: number;
  life: number;
}

interface FireflySprite {
  sprite: THREE.Sprite;
  x: number;
  y: number;
  z: number;
  speed: number;
  phase: number;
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
  ctx.fillStyle = '#4B3526';
  ctx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 220; i++) {
    const x = (i / 220) * 512;
    ctx.strokeStyle = i % 3 === 0 ? '#2A1B12' : '#654935';
    ctx.globalAlpha = 0.25 + ((i * 19) % 10) * 0.04;
    ctx.lineWidth = 2 + (i % 5);
    ctx.beginPath();
    for (let y = 0; y <= 512; y += 20) {
      const w = Math.sin(y * 0.025 + i * 0.7) * 8;
      if (y === 0) ctx.moveTo(x + w, y);
      else ctx.lineTo(x + w, y);
    }
    ctx.stroke();
  }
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

function makeBranch(points: [number, number, number][], rStart: number, rEnd: number, mat: THREE.Material): THREE.Mesh {
  const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)));
  const geo = new THREE.TubeGeometry(curve, 24, rStart, 10, false);
  const pos = geo.attributes.position!;
  for (let i = 0; i < pos.count; i++) {
    const t = Math.min(1, Math.floor(i / 11) / 24);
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
  scene.add(new THREE.HemisphereLight('#88C6D6', '#2B3A2C', 0.9));

  const duskSun = new THREE.DirectionalLight('#FFD8A6', 1.2);
  duskSun.position.set(4.5, 4.4, 5.2);
  if (highQuality) duskSun.castShadow = true;
  scene.add(duskSun);

  const moonRim = new THREE.DirectionalLight('#7CCCE0', 0.78);
  moonRim.position.set(-5, 3.8, -2.5);
  scene.add(moonRim);

  const innerLight = new THREE.PointLight('#FFCE7A', 0.8, 10, 1.7);
  innerLight.position.set(0, 0.1, 0.5);
  scene.add(innerLight);

  // Procedural PBR textures
  const barkTex = makeBarkTex();
  const woodTex = makeWoodTex('#6E4427', '#351C0E');
  const darkWoodTex = makeWoodTex('#4B2D19', '#221107');
  const capizCylTex = makeCapizShellTex(10, 5);
  const portraitBackTex = makePortraitBackTex();
  const glowTex = makeGlowTex();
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
  const matBark = new THREE.MeshStandardMaterial({ map: barkTex, bumpMap: barkTex, bumpScale: 0.06, roughness: 0.92 });
  const matNarra = new THREE.MeshStandardMaterial({ map: woodTex, bumpMap: woodTex, bumpScale: 0.018, roughness: 0.58, metalness: 0.05 });
  const matDarkWood = new THREE.MeshStandardMaterial({ map: darkWoodTex, bumpMap: darkWoodTex, bumpScale: 0.015, roughness: 0.54, metalness: 0.08 });
  const matRope = new THREE.MeshStandardMaterial({ color: '#D4BE94', roughness: 0.88 });
  const matBrass = new THREE.MeshStandardMaterial({ color: '#E3BA60', roughness: 0.26, metalness: 0.8 });
  const matLeafA = new THREE.MeshStandardMaterial({ color: '#2F5C42', roughness: 0.78 });
  const matLeafB = new THREE.MeshStandardMaterial({ color: '#3E6E4F', roughness: 0.75 });
  const matLeafC = new THREE.MeshStandardMaterial({ color: '#244A38', roughness: 0.82 });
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
  const matOrbCore = new THREE.MeshBasicMaterial({ color: '#FFF6D0' });

  // Shared small geometries (reused to keep draw/memory footprint lean)
  const leafGeoS = new THREE.DodecahedronGeometry(0.32, 1);
  const leafGeoM = new THREE.DodecahedronGeometry(0.4, 1);
  const leafGeoL = new THREE.DodecahedronGeometry(0.48, 1);
  const budGeo = new THREE.SphereGeometry(0.036, 7, 7);
  const petalGeo = new THREE.SphereGeometry(0.032, 6, 6);
  const centerGeo = new THREE.SphereGeometry(0.018, 6, 6);
  const smallLeafGeo = new THREE.SphereGeometry(0.048, 6, 6);

  // Living tropical tree canopy
  const canopy = new THREE.Group();
  canopy.add(
    makeBranch(
      [
        [-4.8, 1.55, -0.5],
        [-2.1, 1.88, -0.15],
        [0, 1.98, 0],
        [2.4, 1.84, 0.1],
        [4.8, 2.08, -0.35],
      ],
      0.28,
      0.14,
      matBark,
    ),
    makeBranch(
      [
        [-4.1, -3.5, -1.6],
        [-3.85, -0.5, -1.15],
        [-3.4, 1.95, -0.65],
      ],
      0.56,
      0.36,
      matBark,
    ),
    makeBranch(
      [
        [-2.1, 1.86, -0.15],
        [-3.0, 2.45, 0.25],
        [-4.0, 2.8, 0.4],
      ],
      0.14,
      0.06,
      matBark,
    ),
    makeBranch(
      [
        [2.1, 1.85, 0.08],
        [3.0, 2.48, -0.2],
        [4.2, 2.7, -0.4],
      ],
      0.13,
      0.05,
      matBark,
    ),
  );

  const makeLeafCluster = (x: number, y: number, z: number, scale = 1): THREE.Group => {
    const g = new THREE.Group();
    g.position.set(x, y, z);
    const mats = [matLeafA, matLeafB, matLeafC];
    const geos = [leafGeoS, leafGeoM, leafGeoL];
    for (let i = 0; i < 7; i++) {
      const leaf = new THREE.Mesh(geos[i % 3]!, mats[i % 3]!);
      leaf.scale.set(1.25, 0.56, 0.95);
      const a = (i / 7) * Math.PI * 2;
      leaf.position.set(Math.cos(a) * 0.35, (i % 2) * 0.14 - 0.05, Math.sin(a) * 0.28);
      leaf.rotation.set((i % 3) * 0.3, a, (i % 2) * 0.25);
      g.add(leaf);
    }
    g.scale.setScalar(scale);
    return g;
  };

  const makeHangingGarland = (x: number, y: number, z: number, len = 0.85): THREE.Group => {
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

  const foliage = new THREE.Group();
  foliage.add(
    makeLeafCluster(-2.9, 2.22, 0.2, 1.3),
    makeLeafCluster(-1.3, 2.34, -0.2, 1.05),
    makeLeafCluster(1.5, 2.26, 0.15, 1.15),
    makeLeafCluster(3.0, 2.18, -0.1, 1.32),
    makeLeafCluster(-3.8, 1.3, -0.6, 1.35),
    makeLeafCluster(4.0, 1.55, -0.5, 1.25),
    makeHangingGarland(-1.85, 1.86, 0.08, 0.92),
    makeHangingGarland(1.9, 1.82, 0.1, 0.85),
  );
  canopy.add(foliage);
  scene.add(canopy);

  // Distant bokeh park lanterns twinkling across the dusk bay
  const distantGlows: { sprite: THREE.Sprite; phase: number }[] = [];
  for (const [x, y, z] of [
    [-5.2, 1.2, -7.5],
    [-3.1, -0.9, -8.2],
    [4.6, 1.7, -7.2],
    [5.8, -0.6, -8.5],
    [-1.9, 2.5, -9.0],
    [2.5, 2.1, -8.6],
    [3.6, -1.7, -7.8],
  ] as const) {
    const sp = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: glowTex,
        color: '#FFD682',
        transparent: true,
        opacity: 0.55,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    sp.position.set(x, y, z);
    sp.scale.set(0.78, 0.78, 1);
    scene.add(sp);
    distantGlows.push({ sprite: sp, phase: x * 1.7 + y });
  }

  // =========================================================================
  // RISING CAPIZ BELL-LANTERN
  // =========================================================================
  const swing = new THREE.Group();
  swing.position.set(0, 1.94, 0);
  scene.add(swing);

  const ropeLoop = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.036, 8, 16), matRope);
  ropeLoop.rotation.y = Math.PI / 2;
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

  // Floating warm firefly orbs beside the portrait
  const makeGlowingOrb = (x: number, y: number, z: number) => {
    const g = new THREE.Group();
    g.position.set(x, y, z);
    const core = new THREE.Mesh(new THREE.SphereGeometry(0.06, 10, 10), matOrbCore);
    const halo = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: glowTex,
        color: '#FFE48C',
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    halo.scale.set(0.45, 0.45, 1);
    g.add(core, halo);
    return g;
  };
  const orbL = makeGlowingOrb(-0.62, -0.42, 0.35);
  const orbR = makeGlowingOrb(0.62, -0.42, 0.35);
  altar.add(orbL, orbR);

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

  // Ambient drifting 3D fireflies
  const fireflyTotal = Math.min(28, (highQuality ? 18 : 11) + Math.min(10, Math.floor(lightsCount / 15)));
  const fireflies: FireflySprite[] = [];
  for (let i = 0; i < fireflyTotal; i++) {
    const sp = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: glowTex,
        color: i % 3 === 0 ? '#FFF7D6' : '#F4C95D',
        transparent: true,
        opacity: 0.78,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    const radiusOrbit = 1.6 + (i % 7) * 0.42;
    const angle = (i / fireflyTotal) * Math.PI * 2 + i * 0.7;
    const x = Math.cos(angle) * radiusOrbit;
    const y = -1.1 + ((i * 37) % 100) / 31;
    const z = Math.sin(angle) * 1.4 - 0.2;
    const sc = 0.14 + (i % 4) * 0.045;
    sp.scale.set(sc, sc, 1);
    sp.position.set(x, y, z);
    scene.add(sp);
    fireflies.push({
      sprite: sp,
      x,
      y,
      z,
      speed: 0.5 + (i % 5) * 0.22,
      phase: i * 1.37,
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
    const tex = kind === 'sampaguita' ? sampGlowTex : kind === 'favourite' ? favGlowTex : glowTex;
    const color = kind === 'sampaguita' ? '#FFFDF7' : kind === 'favourite' ? '#F6B16A' : '#FFF4C2';
    const count = reducedMotion ? 6 : 16;
    for (let i = 0; i < count; i++) {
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
      const s = kind === 'sampaguita' ? 0.28 : 0.24;
      sp.scale.set(s, s, 1);
      scene.add(sp);
      bursts.push({
        sprite: sp,
        vx: Math.cos(a) * (0.28 + Math.random() * 0.35),
        vy: 0.55 + Math.random() * 0.65,
        vz: Math.sin(a) * 0.25,
        age: 0,
        life: 1.85,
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

  const resize = (width: number, height: number) => {
    const w = Math.max(1, Math.round(width));
    const h = Math.max(1, Math.round(height));
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    if (viewOffsetX !== 0) {
      camera.setViewOffset(w, h, Math.round(w * viewOffsetX), 0, w, h);
    } else {
      camera.clearViewOffset();
    }
    camera.updateProjectionMatrix();
  };

  const renderFrame = ({ openProgress, time, dt, orbitYaw, orbitPitch, calm }: RisingBellFrameState) => {
    if (disposed) return;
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
      orbL.position.y = -0.42 + Math.sin(time * 2.4) * 0.07;
      orbR.position.y = -0.42 + Math.cos(time * 2.4) * 0.07;
      plaque.rotation.z = Math.sin(time * 1.3 + 0.5) * 0.035;
    } else {
      foliage.rotation.z = 0;
      swing.rotation.z = 0;
      orbL.position.y = -0.42;
      orbR.position.y = -0.42;
      plaque.rotation.z = 0;
    }

    const aspectPad = Math.max(1, 1.32 / Math.max(0.85, camera.aspect));
    const dist = THREE.MathUtils.lerp(6.25, 5.28, p) * aspectPad * distanceScale;
    const baseY = THREE.MathUtils.lerp(0.18, 0.02, p);
    const swayYaw = orbitYaw + (calm ? 0 : Math.sin(time * 0.45) * 0.03);
    camera.position.set(
      Math.sin(swayYaw) * Math.cos(orbitPitch) * dist,
      baseY + Math.sin(orbitPitch) * dist,
      Math.cos(swayYaw) * Math.cos(orbitPitch) * dist,
    );
    camera.lookAt(0, lookAtY, 0);

    for (const g of distantGlows) {
      g.sprite.material.opacity = calm ? 0.5 : 0.35 + 0.3 * (0.5 + 0.5 * Math.sin(time * 1.4 + g.phase));
    }
    for (const f of fireflies) {
      if (!calm) {
        f.sprite.position.set(
          f.x + Math.sin(time * f.speed + f.phase) * 0.35,
          f.y + Math.cos(time * f.speed * 0.8 + f.phase) * 0.25,
          f.z + Math.sin(time * f.speed * 0.6 + f.phase) * 0.3,
        );
        f.sprite.material.opacity = 0.35 + 0.55 * (0.5 + 0.5 * Math.sin(time * 2.2 + f.phase));
      } else {
        f.sprite.material.opacity = 0.62;
      }
    }
    for (let i = bursts.length - 1; i >= 0; i--) {
      const b = bursts[i]!;
      b.age += dt;
      b.sprite.position.x += b.vx * dt;
      b.sprite.position.y += b.vy * dt;
      b.sprite.position.z += b.vz * dt;
      b.sprite.material.opacity = Math.max(0, 1 - b.age / b.life);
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
      woodTex,
      darkWoodTex,
      capizCylTex,
      portraitBackTex,
      glowTex,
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
    renderFrame,
    updatePortrait,
    updatePlaque,
    spawnBurst,
    dispose,
  };
}
