import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { RGBELoader } from 'three/examples/jsm/loaders/RGBELoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { CharacterId } from './characters.ts';
import aspinModel from '../assets/characters/aspin.glb?url';
import catModel from '../assets/characters/cat.glb?url';
import diwataModel from '../assets/characters/diwata.glb?url';
import keeperModel from '../assets/characters/keeper.glb?url';
import kittenModel from '../assets/characters/kitten.glb?url';
import talaModel from '../assets/characters/tala.glb?url';
import { BENCH_SEAT_HEIGHT } from './layout.ts';
import { isPerson, makePersonRig } from './person-rig.ts';
import { isPet, makePetRig } from './pet-rig.ts';
import { glowTexture } from './textures.ts';

/**
 * Modular external `.glb` character loader & dusk HDRI environment builder.
 *
 * - Supports replacing any of the 5 characters one by one via `public/models/characters/manifest.json`
 *   (or direct `glbUrl` overrides in `CHARACTER_MODELS`), while unreplaced characters keep their
 *   upgraded PBR procedural rigs with zero 404 console noise.
 * - Supports skeletal `AnimationMixer` clips (`idle`, `walk`, `run`, `jump`, `sit`) with smooth
 *   cross-fades AND graceful procedural idle breathing / walk / run / jump motion for static AI
 *   Image-to-3D `.glb` meshes from Hunyuan3D-2 or TRELLIS.
 */

export interface CharacterFrameState {
  t: number;
  dt?: number;
  y: number;
  vy: number;
  stride: number;
  run: number;
  walkPhase: number;
  air: number;
  sit: number;
  landDip: number;
  reducedMotion: boolean;
}

export interface CharacterRig {
  root: THREE.Group;
  shadow: THREE.Mesh;
  shadowMat: THREE.MeshBasicMaterial;
  animate: (state: CharacterFrameState) => void;
  dispose: () => void;
  /** True when backed by an external `.glb` model rather than the procedural rig. */
  isGlb?: boolean;
}

export interface CharacterModelSpec {
  id: CharacterId;
  /** Explicit URL override; when omitted, checked dynamically in `/models/characters/manifest.json`. */
  glbUrl?: string;
  /** Target standing height in metres so `.glb` models align on the shared pedestal & park scale. */
  targetHeight: number;
  /** Y-axis rotation applied on import (Math.PI turns +Z-facing AI exports to face -Z forward). */
  yawOffset: number;
  /** Subtle vertical hover offset above the ground (used for the gliding Diwata Spirit). */
  hoverOffset: number;
  /** Optional animation clip name hints for rigged `.glb` exports. */
  clips?: {
    idle?: string;
    walk?: string;
    run?: string;
    jump?: string;
    sit?: string;
  };
}

export const CHARACTER_MODELS: Record<CharacterId, CharacterModelSpec> = {
  cat: { id: 'cat', glbUrl: catModel, targetHeight: 1.06, yawOffset: Math.PI, hoverOffset: 0 },
  aspin: { id: 'aspin', glbUrl: aspinModel, targetHeight: 1.16, yawOffset: Math.PI, hoverOffset: 0 },
  keeper: { id: 'keeper', glbUrl: keeperModel, targetHeight: 1.56, yawOffset: Math.PI, hoverOffset: 0 },
  spirit: { id: 'spirit', glbUrl: diwataModel, targetHeight: 1.5, yawOffset: Math.PI, hoverOffset: 0.08 },
  tala: { id: 'tala', glbUrl: talaModel, targetHeight: 1.24, yawOffset: Math.PI, hoverOffset: 0 },
};

interface ManifestData {
  models: Partial<Record<CharacterId, string>>;
  hdr?: string | null;
  dracoPath?: string | null;
}

let manifestPromise: Promise<ManifestData> | null = null;
let sharedGltfLoader: GLTFLoader | null = null;
let dracoConfigured = false;
const gltfCache = new Map<string, Promise<GLTF | null>>();

async function getGltfLoader(dracoPath?: string | null): Promise<GLTFLoader> {
  if (!sharedGltfLoader) {
    sharedGltfLoader = new GLTFLoader();
  }
  if (dracoPath && !dracoConfigured) {
    dracoConfigured = true;
    const { DRACOLoader } = await import('three/examples/jsm/loaders/DRACOLoader.js');
    const draco = new DRACOLoader();
    draco.setDecoderPath(dracoPath);
    sharedGltfLoader.setDRACOLoader(draco);
  }
  return sharedGltfLoader;
}

export function fetchCharacterManifest(): Promise<ManifestData> {
  if (!manifestPromise) {
    manifestPromise = fetch('/models/characters/manifest.json', { cache: 'no-cache' })
      .then(async (res) => {
        if (!res.ok) return { models: {}, hdr: null, dracoPath: null };
        const json = (await res.json()) as Partial<ManifestData>;
        return {
          models: json.models && typeof json.models === 'object' ? json.models : {},
          hdr: typeof json.hdr === 'string' && json.hdr.trim() ? json.hdr.trim() : null,
          dracoPath: typeof json.dracoPath === 'string' && json.dracoPath.trim() ? json.dracoPath.trim() : null,
        };
      })
      .catch(() => ({ models: {}, hdr: null, dracoPath: null }));
  }
  return manifestPromise;
}

function loadGltfCached(url: string, dracoPath?: string | null): Promise<GLTF | null> {
  let promise = gltfCache.get(url);
  if (!promise) {
    promise = getGltfLoader(dracoPath).then(
      (loader) =>
        new Promise<GLTF | null>((resolve) => {
          loader.load(
            url,
            (gltf) => resolve(gltf),
            undefined,
            () => resolve(null),
          );
        }),
    );
    gltfCache.set(url, promise);
    // A download that failed is tried again the next time, not remembered.
    void promise.then((gltf) => {
      if (!gltf) gltfCache.delete(url);
    });
  }
  return promise;
}

function makeGlbShadow(): { shadow: THREE.Mesh; shadowMat: THREE.MeshBasicMaterial } {
  const geo = new THREE.CircleGeometry(0.42, 24);
  geo.rotateX(-Math.PI / 2);
  const shadowMat = new THREE.MeshBasicMaterial({
    color: '#081820',
    transparent: true,
    opacity: 0.34,
    depthWrite: false,
  });
  const shadow = new THREE.Mesh(geo, shadowMat);
  shadow.position.y = 0.045;
  return { shadow, shadowMat };
}

/** Upgrades imported `.glb` materials for moody dusk PBR shading and selective HDR bloom. */
function enhanceImportedMaterials(root: THREE.Object3D, id: CharacterId): void {
  root.traverse((node) => {
    if (!(node instanceof THREE.Mesh)) return;
    node.castShadow = true;
    node.receiveShadow = true;
    // Its size is worked out standing still, and a jump or a stretched tail goes past that.
    if (node instanceof THREE.SkinnedMesh) node.frustumCulled = false;

    const name = `${node.name} ${node.parent?.name ?? ''}`.toLowerCase();
    const isEmissiveProp = /lantern|glow|firefly|halo|orb|star|lamp|light|tail_tip/.test(name);
    const isWing = /wing/.test(name);
    const mats = Array.isArray(node.material) ? node.material : [node.material];

    const upgraded = mats.map((raw) => {
      const m = raw.clone();
      if (isWing && id === 'spirit') {
        const baseColor = 'color' in m && m.color instanceof THREE.Color ? m.color.clone() : new THREE.Color('#FFE49C');
        const map = 'map' in m ? (m.map as THREE.Texture | null) : null;
        m.dispose();
        return new THREE.MeshPhysicalMaterial({
          color: baseColor,
          map,
          vertexColors: 'vertexColors' in m && m.vertexColors === true,
          roughness: 0.14,
          metalness: 0.05,
          ior: 1.38,
          iridescence: 0.9,
          iridescenceIOR: 1.35,
          emissive: new THREE.Color('#FFD27A'),
          emissiveIntensity: 0.55,
          transparent: true,
          opacity: 0.62,
          side: THREE.DoubleSide,
          envMapIntensity: 1.3,
        });
      }

      if (m instanceof THREE.MeshStandardMaterial) {
        m.envMapIntensity = Math.max(m.envMapIntensity ?? 1, 1.05);
        if (isEmissiveProp) {
          if (m.emissive.getHex() === 0x000000) m.emissive.set('#FFD884');
          m.emissiveIntensity = Math.max(m.emissiveIntensity || 1, 2.2);
          m.roughness = Math.min(m.roughness, 0.35);
        }
        return m;
      }

      return m;
    });

    node.material = Array.isArray(node.material) ? upgraded : upgraded[0]!;
  });
}

/** Finds the best matching AnimationClip for a semantic locomotion state. */
function findClip(clips: THREE.AnimationClip[], hint: string | undefined, pattern: RegExp): THREE.AnimationClip | null {
  if (hint) {
    const exact = clips.find((c) => c.name.toLowerCase() === hint.toLowerCase());
    if (exact) return exact;
  }
  return clips.find((c) => pattern.test(c.name)) ?? null;
}

/**
 * Normalizes an imported 3D object so its bounding box rests at `min.y = 0`, is centered in X/Z,
 * faces `-Z`, and matches `targetHeight`. Pure helper exported for unit testing.
 */
export function normalizeModelTransform(
  model: THREE.Object3D,
  targetHeight: number,
  yawOffset = Math.PI,
): THREE.Group {
  const wrapper = new THREE.Group();
  const pivot = new THREE.Group();
  pivot.rotation.y = yawOffset;
  pivot.add(model);
  wrapper.add(pivot);
  wrapper.updateMatrixWorld(true);

  const box = new THREE.Box3().setFromObject(pivot);
  const size = box.getSize(new THREE.Vector3());
  const scale = size.y > 0.0001 ? targetHeight / size.y : 1;

  pivot.scale.setScalar(scale);
  wrapper.updateMatrixWorld(true);

  const scaledBox = new THREE.Box3().setFromObject(pivot);
  const center = scaledBox.getCenter(new THREE.Vector3());
  pivot.position.set(-center.x, -scaledBox.min.y, -center.z);
  wrapper.updateMatrixWorld(true);
  return wrapper;
}

/**
 * Without this, three.js works out the size of a figure from every one of its points and the bones
 * that move them, which holds the page up. Our own figures are saved in the pose they stand in, so
 * the size in the file is already right.
 */
function useStoredSize(root: THREE.Object3D): void {
  root.traverse((node) => {
    if (!(node instanceof THREE.SkinnedMesh)) return;
    const geometry = node.geometry as THREE.BufferGeometry;
    if (!geometry.boundingBox) geometry.computeBoundingBox();
    if (!geometry.boundingSphere) geometry.computeBoundingSphere();
    node.boundingBox = geometry.boundingBox!.clone();
    node.boundingSphere = geometry.boundingSphere!.clone();
  });
}

/** Starts fetching the characters before they are asked for. */
export function preloadCharacters(): void {
  for (const { glbUrl } of Object.values(CHARACTER_MODELS)) if (glbUrl) void loadGltfCached(glbUrl);
  void loadGltfCached(kittenModel);
}

/**
 * Gets the shaders of `object` ready in the background, for the scene it is about to join, so the
 * page never waits for them. Gives up waiting after a few seconds; it can then be drawn anyway.
 */
export async function prepareToDraw(gl: THREE.WebGLRenderer, object: THREE.Object3D, camera: THREE.Camera, scene: THREE.Scene | null = null): Promise<void> {
  await Promise.race([gl.compileAsync(object, camera, scene), new Promise((done) => setTimeout(done, 4000))]);
}

/** The lamps of a character. */
export function lampsOf(root: THREE.Object3D): THREE.PointLight[] {
  const lamps: THREE.PointLight[] = [];
  root.traverse((node) => {
    if (node instanceof THREE.PointLight) lamps.push(node);
  });
  return lamps;
}

/** Nothing to see yet: stands in for a character while its model is on the way. */
export function emptyRig(): CharacterRig {
  const { shadow, shadowMat } = makeGlbShadow();
  const root = new THREE.Group();
  // An unlit lamp: the park's shaders are made for one, and would all be made again when it arrives.
  root.add(new THREE.PointLight('#FFD9A0', 0, 8, 1.6));
  return {
    root,
    shadow,
    shadowMat,
    animate() {},
    dispose() {
      shadow.geometry.dispose();
      shadowMat.dispose();
    },
  };
}

/** One of our own sculpted characters: its skeleton moves it, and the light it carries shows the way. */
function sculptedCharacter(
  model: THREE.Object3D,
  holder: THREE.Object3D,
  kitten: THREE.Object3D | null,
  { root, stand, shadow, shadowMat }: { root: THREE.Group; stand: THREE.Group; shadow: THREE.Mesh; shadowMat: THREE.MeshBasicMaterial },
): CharacterRig {
  const pivot = holder.children[0]!;
  const scale = pivot.scale.x;
  const pet = isPet(model);
  // People turn about their own middle, whatever they hold out to one side.
  if (!pet) pivot.position.set(0, pivot.position.y, 0);
  holder.updateMatrixWorld(true);
  const glow = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: glowTexture(), color: '#FFDC92', transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }),
  );
  // Above and a little behind, so it lights the ground and their back without burning out their colours.
  const lamp = new THREE.PointLight('#FFD9A0', 1.9, 8, 1.6);
  lamp.position.set(0, pet ? 1.55 : 2.05, 0.85);
  model.getObjectByName('glow')?.add(glow);
  stand.add(lamp);
  const { animate } = pet ? makePetRig(model, stand, scale) : makePersonRig(model, stand, scale);

  // Tala's kitten trots along at her side on its own four paws.
  let beside: ((state: CharacterFrameState) => void) | null = null;
  if (kitten) {
    const place = new THREE.Group();
    const small = normalizeModelTransform(kitten, 0.46);
    place.position.set(-0.4, 0, -0.08);
    place.add(small);
    root.add(place);
    beside = makePetRig(kitten, place, small.children[0]!.scale.x).animate;
  }

  return {
    root,
    shadow,
    shadowMat,
    isGlb: true,
    animate(state) {
      animate(state);
      // Short legs take quicker steps, and a kitten looks about in its own time.
      beside?.({ ...state, t: state.t + 2.3, y: state.y * 0.7, walkPhase: state.walkPhase * 1.35 });
      const size = 0.4 + (state.reducedMotion ? 0 : Math.sin(state.t * 3.2) * 0.04);
      glow.scale.set(size, size, 1);
    },
    dispose() {
      shadow.geometry.dispose();
      shadowMat.dispose();
      glow.material.dispose();
      root.traverse((node) => {
        if (!(node instanceof THREE.SkinnedMesh)) return;
        node.skeleton.dispose();
        for (const m of Array.isArray(node.material) ? node.material : [node.material]) (m as THREE.Material).dispose();
      });
    },
  };
}

/**
 * Loads an external `.glb` character rig if configured in `CHARACTER_MODELS` or
 * `/models/characters/manifest.json`. Returns `null` when no `.glb` is configured or load fails,
 * letting the caller cleanly stay on the procedural PBR rig.
 */
export async function loadCharacterGlbRig(id: CharacterId): Promise<CharacterRig | null> {
  const spec = CHARACTER_MODELS[id];
  const manifest = spec.glbUrl ? null : await fetchCharacterManifest();
  const url = spec.glbUrl ?? manifest?.models[id];
  if (!url) return null;

  const [gltf, kitten] = await Promise.all([loadGltfCached(url, manifest?.dracoPath), id === 'tala' ? loadGltfCached(kittenModel) : null]);
  if (!gltf) return null;

  const cloned = SkeletonUtils.clone(gltf.scene);
  const sculpted = isPet(cloned) || isPerson(cloned);
  if (sculpted) useStoredSize(cloned);
  enhanceImportedMaterials(cloned, id);
  const modelHolder = normalizeModelTransform(cloned, spec.targetHeight, spec.yawOffset);

  const root = new THREE.Group();
  const body = new THREE.Group();
  body.add(modelHolder);
  root.add(body);
  const { shadow, shadowMat } = makeGlbShadow();
  root.add(shadow);

  if (sculpted) {
    const friend = kitten ? SkeletonUtils.clone(kitten.scene) : null;
    if (friend) {
      useStoredSize(friend);
      enhanceImportedMaterials(friend, id);
    }
    return sculptedCharacter(cloned, modelHolder, friend, { root, stand: body, shadow, shadowMat });
  }

  // Set up AnimationMixer if the .glb includes rigged skeletal clips.
  const clips = gltf.animations ?? [];
  const mixer = clips.length > 0 ? new THREE.AnimationMixer(cloned) : null;
  const actions: Partial<Record<'idle' | 'walk' | 'run' | 'jump' | 'sit', THREE.AnimationAction>> = {};
  if (mixer) {
    const idleClip = findClip(clips, spec.clips?.idle, /idle|breath|float|stand/i) ?? clips[0] ?? null;
    const walkClip = findClip(clips, spec.clips?.walk, /walk|trot|stroll/i);
    const runClip = findClip(clips, spec.clips?.run, /run|sprint|gallop|dash/i);
    const jumpClip = findClip(clips, spec.clips?.jump, /jump|hop|air|fall/i);
    const sitClip = findClip(clips, spec.clips?.sit, /sit|loaf|rest/i);
    if (idleClip) actions.idle = mixer.clipAction(idleClip);
    if (walkClip) actions.walk = mixer.clipAction(walkClip);
    if (runClip) actions.run = mixer.clipAction(runClip);
    if (jumpClip) actions.jump = mixer.clipAction(jumpClip);
    if (sitClip) actions.sit = mixer.clipAction(sitClip);
    actions.idle?.play();
  }
  let currentAction: THREE.AnimationAction | null = actions.idle ?? null;
  let lastTime = 0;

  return {
    root,
    shadow,
    shadowMat,
    isGlb: true,
    animate({ t, dt, y, vy, stride, run, walkPhase, air, sit, landDip, reducedMotion }) {
      const stepDt = dt !== undefined ? dt : Math.min(0.05, Math.max(0, t - lastTime));
      lastTime = t;

      if (mixer && !reducedMotion) {
        const nextAction =
          sit > 0.5 && actions.sit
            ? actions.sit
            : air > 0.25 && actions.jump
              ? actions.jump
              : run > 0.45 && actions.run
                ? actions.run
                : stride > 0.15 && actions.walk
                  ? actions.walk
                  : actions.idle ?? currentAction;
        if (nextAction && nextAction !== currentAction) {
          nextAction.reset().fadeIn(0.18).play();
          currentAction?.fadeOut(0.18);
          currentAction = nextAction;
        }
        mixer.update(stepDt);
      }

      // Gentle procedural idle breathing / hover + locomotion bounce (also keeps static AI .glbs lively)
      const hover = reducedMotion ? spec.hoverOffset : spec.hoverOffset + Math.sin(t * 2.2) * (spec.hoverOffset > 0 ? 0.045 : 0.01);
      const bobAmp = THREE.MathUtils.lerp(0.04, 0.1, run);
      const moveBob = !reducedMotion && !actions.walk ? Math.abs(Math.sin(walkPhase)) * bobAmp * stride : 0;
      const standY = y + (hover + moveBob) * (1 - air) - landDip;
      const sitY = BENCH_SEAT_HEIGHT - 0.12;
      body.position.y = THREE.MathUtils.lerp(standY, sitY, sit);

      // Subtle breathing scale pulse on static meshes when idle
      const breatheScale = reducedMotion || mixer ? 1 : 1 + Math.sin(t * 2.1) * 0.012 * (1 - stride);
      body.scale.set(1, breatheScale, 1);

      // Expressive forward sprint lean & jump pitch
      const jumpTilt = THREE.MathUtils.clamp(vy / 5.4, -1, 1);
      const runLean = reducedMotion ? 0 : (-0.16 * run - 0.05 * stride) * (1 - air);
      body.rotation.x = THREE.MathUtils.lerp(runLean - jumpTilt * 0.14 * air, 0, sit);
    },
    dispose() {
      mixer?.stopAllAction();
      const geos = new Set<THREE.BufferGeometry>();
      const mats = new Set<THREE.Material>();
      root.traverse((child) => {
        if (child instanceof THREE.Mesh) {
          if (child.geometry) geos.add(child.geometry);
          const list = Array.isArray(child.material) ? child.material : [child.material];
          for (const m of list) mats.add(m);
        }
      });
      // Dispose cloned materials & our local shadow geometry (cached GLTF geometries stay owned by the cache).
      shadow.geometry.dispose();
      for (const m of mats) m.dispose();
    },
  };
}

/**
 * Generates an HDR dusk/twilight environment cubemap via `PMREMGenerator` so `MeshPhysicalMaterial`
 * wings, brushed brass, silk sheen, and glossy eyes reflect moody sunset warmth & deep twilight teal.
 * Also supports upgrading seamlessly to an external `.hdr` file if `manifest.json` specifies `"hdr"`.
 */
export async function createDuskEnvironment(renderer: THREE.WebGLRenderer): Promise<{
  texture: THREE.Texture;
  dispose: () => void;
}> {
  const pmrem = new THREE.PMREMGenerator(renderer);

  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color('#091D29');

  // Deep twilight sky dome
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(20, 24, 16),
    new THREE.MeshBasicMaterial({ color: '#103142', side: THREE.BackSide }),
  );
  envScene.add(dome);

  // HDR sunset glow panel (west horizon)
  const sunPanel = new THREE.Mesh(
    new THREE.PlaneGeometry(14, 7),
    new THREE.MeshBasicMaterial({ color: new THREE.Color('#FFBE76').multiplyScalar(4.2), side: THREE.DoubleSide }),
  );
  sunPanel.position.set(-12, 3.2, -5);
  sunPanel.lookAt(0, 0, 0);
  envScene.add(sunPanel);

  // Warm golden capiz-lantern key bounce (front-right)
  const warmPanel = new THREE.Mesh(
    new THREE.PlaneGeometry(8, 8),
    new THREE.MeshBasicMaterial({ color: new THREE.Color('#FFD996').multiplyScalar(2.8), side: THREE.DoubleSide }),
  );
  warmPanel.position.set(8, 6.5, 9);
  warmPanel.lookAt(0, 0, 0);
  envScene.add(warmPanel);

  // Cool dusk sea / moonlight rim panel (back-left)
  const coolPanel = new THREE.Mesh(
    new THREE.PlaneGeometry(11, 7),
    new THREE.MeshBasicMaterial({ color: new THREE.Color('#7BD4EC').multiplyScalar(2.1), side: THREE.DoubleSide }),
  );
  coolPanel.position.set(-8, 5.5, 10);
  coolPanel.lookAt(0, 0, 0);
  envScene.add(coolPanel);

  // Soft mossy dusk ground bounce
  const groundBounce = new THREE.Mesh(
    new THREE.CircleGeometry(18, 24),
    new THREE.MeshBasicMaterial({ color: '#1C352B', side: THREE.DoubleSide }),
  );
  groundBounce.rotation.x = -Math.PI / 2;
  groundBounce.position.y = -4;
  envScene.add(groundBounce);

  // A rehearsal first: every step only asks for its shaders, which are then made in the background.
  const draw = renderer.render;
  const steps: Promise<unknown>[] = [];
  renderer.render = (scene, camera) => void steps.push(renderer.compileAsync(scene, camera));
  try {
    pmrem.fromScene(envScene, 0.04).dispose();
  } finally {
    renderer.render = draw;
  }
  await Promise.race([Promise.all(steps), new Promise((done) => setTimeout(done, 4000))]);

  const rt = pmrem.fromScene(envScene, 0.04);

  // Clean up temporary environment builder scene & generator
  envScene.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.geometry.dispose();
      (obj.material as THREE.Material).dispose();
    }
  });
  pmrem.dispose();

  return {
    texture: rt.texture,
    dispose() {
      rt.dispose();
    },
  };
}

/** Optional external `.hdr` loader (only runs when `/models/characters/manifest.json` provides `"hdr"`). */
export async function loadManifestHdrEnvironment(
  renderer: THREE.WebGLRenderer,
): Promise<{ texture: THREE.Texture; dispose: () => void } | null> {
  const manifest = await fetchCharacterManifest();
  if (!manifest.hdr) return null;

  return new Promise((resolve) => {
    const loader = new RGBELoader();
    loader.load(
      manifest.hdr!,
      (hdrTex) => {
        const pmrem = new THREE.PMREMGenerator(renderer);
        pmrem.compileEquirectangularShader();
        const rt = pmrem.fromEquirectangular(hdrTex);
        hdrTex.dispose();
        pmrem.dispose();
        resolve({
          texture: rt.texture,
          dispose() {
            rt.dispose();
          },
        });
      },
      undefined,
      () => resolve(null),
    );
  });
}
