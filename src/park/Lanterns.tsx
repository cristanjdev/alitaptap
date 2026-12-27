import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Lantern } from '../../shared/types.ts';
import { buildAtlas, tileRects, toUv } from './atlas.ts';
import { BACK_TILES, createBackSheet, NEAR_BACKS, shareTiles } from './back-sheet.ts';
import type { ParkController } from './controller.ts';
import { isLit, lanternSize } from './growing.ts';
import { easeInOut, LANTERN_SCALE, STRING_TOP } from './lantern-flight.ts';
import { LEDGE_RADIUS, LEDGE_Y, PHOTO_RADIUS, PHOTO_Y, PHOTO_Z, SHADE_Y, shadeWithWindows, windowBevel, windowRing } from './lantern-shape.ts';
import type { LanternBack } from './lantern-words.ts';
import type { ParkLayout } from './layout.ts';
import { capizTexture, glowTexture } from './textures.ts';
import { answerMouse, CHOSEN_PUSH, createAnswer } from './touch.ts';

/**
 * Every lantern in the grove as instanced meshes: a round capiz shade with two
 * windows, its wooden dome and ledge, brass trim, string, the pet's photo in the front window,
 * its life at the back, a name plaque, a glow, and its light on the grass. Ten draw calls for the
 * whole grove. Photos and plaques come from one atlas texture, the backs from another (back-sheet.ts).
 *
 * It is the close-up's lantern (rising-bell-scene.ts) before its light wakes, in fewer polygons
 * and at LANTERN_SCALE, so the camera can fly up to one and the close-up take over unseen.
 */

const photoVertex = /* glsl */ `
  attribute vec4 aRect;
  varying vec2 vUv;
  void main() {
    vUv = aRect.xy + uv * aRect.zw;
    gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
  }
`;

const photoFragment = /* glsl */ `
  uniform sampler2D uAtlas;
  uniform float uReady;
  varying vec2 vUv;
  void main() {
    vec3 color = mix(vec3(0.86, 0.80, 0.70), texture2D(uAtlas, vUv).rgb, uReady);
    gl_FragColor = vec4(color, 1.0);
    #include <colorspace_fragment>
  }
`;

// Measured in the close-up's units, like the parts of its lantern.
const DOME_TOP = 1.17;
const PLAQUE_Y = -1.26;
const at = (y: number, z = 0) => new THREE.Matrix4().makeTranslation(0, y * LANTERN_SCALE, z * LANTERN_SCALE);
const PHOTO_OFFSET = at(PHOTO_Y, PHOTO_Z);
const PLAQUE_OFFSET = at(PLAQUE_Y, 0.034);
const PLAQUE_BACK_OFFSET = at(PLAQUE_Y);
/** The string runs from the dome up to the bough. */
const STRING_LENGTH = STRING_TOP - DOME_TOP * LANTERN_SCALE;

/** Parts that share a colour, as one shape: one draw call each. */
function merged(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const shape = mergeGeometries(parts)!;
  parts.forEach((part) => part.dispose());
  shape.scale(LANTERN_SCALE, LANTERN_SCALE, LANTERN_SCALE);
  return shape;
}

const ring = (radius: number, tube: number, y: number) =>
  new THREE.TorusGeometry(radius, tube, 4, 24).rotateX(Math.PI / 2).translate(0, y, 0);

const woodShape = () =>
  merged([
    new THREE.CylinderGeometry(0.32, 1.06, 0.38, 20).translate(0, 0.98, 0),
    ring(1.04, 0.042, -0.76),
    new THREE.CylinderGeometry(LEDGE_RADIUS, 0.88, 0.14, 24).translate(0, LEDGE_Y - 0.07, 0),
    ...[0, Math.PI].map((turn) => windowBevel(28).translate(0, SHADE_Y, 0).rotateY(turn)),
  ]);

const brassShape = () =>
  merged([
    ring(1.05, 0.024, 0.78),
    ring(LEDGE_RADIUS, 0.03, LEDGE_Y - 0.01),
    ...[0, Math.PI].map((turn) => windowRing(4, 32).translate(0, SHADE_Y, 0).rotateY(turn)),
    new THREE.BoxGeometry(0.02, 0.28, 0.02).translate(-0.36, PLAQUE_Y + 0.22, 0),
    new THREE.BoxGeometry(0.02, 0.28, 0.02).translate(0.36, PLAQUE_Y + 0.22, 0),
    new THREE.CylinderGeometry(0.018, 0.045, 0.24, 6).translate(0, PLAQUE_Y - 0.28, 0),
  ]);

const WARM = new THREE.Color('#FFE2A6');
const HALO = new THREE.Color('#FFD27A');
const FLARE_SECONDS = 3.5;
/** A lantern's glow as the close-up takes over, before the fireflies come. */
const ASLEEP = -1.2;

/** How often, in seconds, the lanterns near enough to read are looked up. */
const LOOK_EVERY = 0.25;
/** From this close, the back of a lantern facing the visitor gets everything the family wrote. */
const READING_DISTANCE = 8;

/** What the backs of the lanterns say: what the park's list knows, and later the whole memorial. */
export interface BackWriter {
  first: (lantern: Lantern) => LanternBack;
  whole: (lantern: Lantern) => Promise<LanternBack>;
}

export interface Flare {
  slug: string;
  at: number;
}

export function Lanterns({
  lanterns,
  layout,
  selected,
  flare,
  controller,
  backs: writer,
  sheetSize,
  reducedMotion,
}: {
  lanterns: readonly Lantern[];
  layout: ParkLayout;
  selected: string | null;
  flare: Flare | null;
  controller: ParkController;
  backs: BackWriter;
  /** The width of the texture with the backs' writing, in pixels. */
  sheetSize: number;
  reducedMotion: boolean;
}) {
  const { flight, player, touch } = controller;
  const camera = useThree((state) => state.camera);
  const gl = useThree((state) => state.gl);
  const count = lanterns.length;
  const selectedRef = useRef(selected);
  selectedRef.current = selected;
  const flareRef = useRef<{ index: number; start: number } | null>(null);
  const chosen = useRef(selected);
  /** The new pet whose lantern has been lit, so that it flares once. */
  const litFor = useRef<string | null>(null);
  const answers = useMemo(() => lanterns.map(createAnswer), [lanterns]);

  const meshes = useMemo(() => {
    const cap = Math.max(1, count);
    // Ten panes round and five up, as on the close-up's shade; the texture holds four by four.
    const capiz = capizTexture();
    capiz.wrapS = THREE.RepeatWrapping;
    capiz.wrapT = THREE.RepeatWrapping;
    capiz.repeat.set(10 / 4, 5 / 4);
    const body = new THREE.InstancedMesh(
      merged([shadeWithWindows(6, 8).translate(0, SHADE_Y, 0)]),
      new THREE.MeshBasicMaterial({ map: capiz, color: '#FFFFFF', fog: false, side: THREE.DoubleSide }),
      cap,
    );
    const woodMat = new THREE.MeshLambertMaterial({ color: '#6B452B' });
    const wood = new THREE.InstancedMesh(woodShape(), woodMat, cap);
    const brass = new THREE.InstancedMesh(brassShape(), new THREE.MeshLambertMaterial({ color: '#D9A441', emissive: '#6B4A12' }), cap);
    const plaqueBacks = new THREE.InstancedMesh(new THREE.BoxGeometry(0.435, 0.118, 0.02), woodMat, cap);
    const strings = new THREE.InstancedMesh(new THREE.BoxGeometry(0.014, 1, 0.014), new THREE.MeshBasicMaterial({ color: '#E9D9B5' }), cap);

    const photoMaterial = new THREE.ShaderMaterial({
      vertexShader: photoVertex,
      fragmentShader: photoFragment,
      uniforms: { uAtlas: { value: null }, uReady: { value: 0 } },
    });
    const photoGeometry = new THREE.CircleGeometry(PHOTO_RADIUS * LANTERN_SCALE, 28);
    const plaqueGeometry = new THREE.PlaneGeometry(0.42, 0.105);
    const photoRects = new Float32Array(cap * 4);
    const plaqueRects = new Float32Array(cap * 4);
    lanterns.forEach((_, i) => {
      const rects = tileRects(i);
      photoRects.set(toUv(rects.photo), i * 4);
      plaqueRects.set(toUv(rects.plaque), i * 4);
    });
    photoGeometry.setAttribute('aRect', new THREE.InstancedBufferAttribute(photoRects, 4));
    plaqueGeometry.setAttribute('aRect', new THREE.InstancedBufferAttribute(plaqueRects, 4));
    const photos = new THREE.InstancedMesh(photoGeometry, photoMaterial, cap);
    const plaques = new THREE.InstancedMesh(plaqueGeometry, photoMaterial, cap);

    const backMaterial = photoMaterial.clone();
    const backGeometry = merged([new THREE.CircleGeometry(PHOTO_RADIUS, 28).translate(0, PHOTO_Y, PHOTO_Z).rotateY(Math.PI)]);
    const backRects = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4);
    backRects.setUsage(THREE.DynamicDrawUsage);
    backGeometry.setAttribute('aRect', backRects);
    const backs = new THREE.InstancedMesh(backGeometry, backMaterial, cap);

    const halos = new THREE.InstancedMesh(
      new THREE.PlaneGeometry(1.7, 1.7),
      new THREE.MeshBasicMaterial({
        map: glowTexture(),
        color: '#FFFFFF',
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        fog: false,
      }),
      cap,
    );
    halos.renderOrder = 2;
    const pools = new THREE.InstancedMesh(
      new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ map: glowTexture(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }),
      cap,
    );
    pools.renderOrder = 1;
    body.count = count;
    wood.count = count;
    brass.count = count;
    plaqueBacks.count = count;
    strings.count = count;
    photos.count = count;
    backs.count = count;
    plaques.count = count;
    halos.count = count;
    pools.count = count;
    for (let i = 0; i < count; i++) {
      body.setColorAt(i, WARM);
      halos.setColorAt(i, HALO);
      pools.setColorAt(i, HALO);
    }
    for (const mesh of [body, wood, brass, plaqueBacks, strings, photos, backs, plaques, halos, pools]) {
      mesh.frustumCulled = false;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    }
    return { body, wood, brass, plaqueBacks, strings, photos, backs, plaques, halos, pools, photoMaterial, backMaterial, backRects };
  }, [lanterns, count]);

  // Draw the atlas in the background; photos show plain capiz until it's ready.
  useEffect(() => {
    if (count === 0) return;
    let live = true;
    let texture: THREE.CanvasTexture | null = null;
    void buildAtlas(lanterns).then((canvas) => {
      if (!live) return;
      texture = new THREE.CanvasTexture(canvas);
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.anisotropy = 4;
      meshes.photoMaterial.uniforms.uAtlas!.value = texture;
      meshes.photoMaterial.uniforms.uReady!.value = 1;
    });
    return () => {
      live = false;
      texture?.dispose();
    };
  }, [lanterns, count, meshes]);

  // The writing on the backs: who has which tile, what is still to paint, and what is known.
  const writing = useRef<{
    sheet: ReturnType<typeof createBackSheet>;
    owners: Int16Array;
    unpainted: number[];
    known: Map<number, LanternBack>;
    asked: Set<number>;
    asking: boolean;
    nextLook: number;
  } | null>(null);
  useEffect(() => {
    if (count === 0) return;
    let live = true;
    let sheet: ReturnType<typeof createBackSheet> | null = null;
    void Promise.allSettled(['600 48px "Fraunces Variable"', 'italic 500 48px "Fraunces Variable"', '600 20px "Plus Jakarta Sans Variable"'].map((font) => document.fonts.load(font))).then(() => {
      if (!live) return;
      sheet = createBackSheet(sheetSize);
      const shared = sheet.rect(0);
      for (let i = 0; i < count; i++) meshes.backRects.setXYZW(i, ...shared);
      meshes.backRects.needsUpdate = true;
      meshes.backMaterial.uniforms.uAtlas!.value = sheet.texture;
      meshes.backMaterial.uniforms.uReady!.value = 1;
      writing.current = { sheet, owners: new Int16Array(BACK_TILES).fill(-1), unpainted: [], known: new Map(), asked: new Set(), asking: false, nextLook: 0 };
    });
    return () => {
      live = false;
      writing.current = null;
      sheet?.dispose();
    };
  }, [count, meshes, sheetSize, writer]);

  /** Keeps the backs near the visitor written, a tile a frame. */
  const writeBacks = (t: number) => {
    const now = writing.current;
    if (!now) return;
    const { sheet, owners, unpainted, known, asked } = now;
    if (t >= now.nextLook) {
      now.nextLook = t + LOOK_EVERY;
      const near: { index: number; far: number; faces: boolean }[] = [];
      lanterns.forEach((lantern, index) => {
        const spot = layout.spots[lantern.slot];
        const tree = spot && layout.trees[spot.tree];
        if (!spot || !tree) return;
        const [dx, dz] = [camera.position.x - spot.x, camera.position.z - spot.z];
        // The back looks towards the lantern's own tree.
        near.push({ index, far: Math.hypot(dx, dz), faces: dx * (tree.x - spot.x) + dz * (tree.z - spot.z) > 0 });
      });
      near.sort((a, b) => a.far - b.far);
      near.length = Math.min(near.length, NEAR_BACKS);
      const changed = shareTiles(near.map(({ index }) => index), owners);
      if (changed.length > 0) {
        for (const tile of changed) if (!unpainted.includes(tile)) unpainted.push(tile);
        // Those that gave up their tile go back to the shared one.
        const held = new Set(owners);
        for (let i = 0; i < count; i++) if (!held.has(i)) meshes.backRects.setXYZW(i, ...sheet.rect(0));
        meshes.backRects.needsUpdate = true;
      }

      const reading = now.asking ? undefined : near.find(({ index, far, faces }) => faces && far < READING_DISTANCE && !asked.has(index));
      if (reading) {
        const { index } = reading;
        now.asking = true;
        asked.add(index);
        writer
          .whole(lanterns[index]!)
          .then((back) => {
            known.set(index, back);
            const tile = owners.indexOf(index);
            if (tile > 0 && !unpainted.includes(tile)) unpainted.unshift(tile);
          })
          // It keeps what the park's list knows.
          .catch(() => undefined)
          .finally(() => {
            now.asking = false;
          });
      }
    }
    const tile = unpainted.shift();
    if (tile === undefined) return;
    const index = owners[tile]!;
    sheet.paint(gl, tile, known.get(index) ?? writer.first(lanterns[index]!));
    meshes.backRects.setXYZW(index, ...sheet.rect(tile));
    meshes.backRects.needsUpdate = true;
  };

  useEffect(
    () => () => {
      const disposed = new Set<THREE.Material>();
      for (const mesh of [meshes.body, meshes.wood, meshes.brass, meshes.plaqueBacks, meshes.strings, meshes.photos, meshes.backs, meshes.plaques, meshes.halos, meshes.pools]) {
        mesh.geometry.dispose();
        const material = mesh.material as THREE.Material & { map?: THREE.Texture | null };
        if (disposed.has(material)) continue;
        disposed.add(material);
        material.map?.dispose();
        material.dispose();
      }
    },
    [meshes],
  );

  useEffect(() => {
    if (!flare) return;
    const index = lanterns.findIndex((l) => l.slug === flare.slug);
    if (index >= 0) flareRef.current = { index, start: performance.now() };
  }, [flare, lanterns]);

  const scratch = useMemo(
    () => ({ dummy: new THREE.Object3D(), matrix: new THREE.Matrix4(), color: new THREE.Color() }),
    [],
  );

  useFrame(({ clock }, delta) => {
    if (count === 0) return;
    const t = clock.elapsedTime;
    writeBacks(t);
    const { dummy, matrix, color } = scratch;
    const selectedSlug = selectedRef.current;
    const dt = Math.min(delta, 0.05);
    // A nudge when it is chosen, so a tap is felt before the camera moves.
    if (chosen.current !== selectedSlug) {
      chosen.current = selectedSlug;
      const answer = answers[lanterns.findIndex((lantern) => lantern.slug === selectedSlug)];
      if (answer) Object.assign(answer, { speed: CHOSEN_PUSH, sincePush: 0 });
    }
    // A new pet's lantern comes out dark on its tree, and is lit.
    const { growth } = controller;
    if (growth && litFor.current !== growth.slug && isLit(growth)) {
      litFor.current = growth.slug;
      flareRef.current = { index: lanterns.findIndex((l) => l.slug === growth.slug), start: performance.now() };
    }
    const flaring = flareRef.current;
    const flareAge = flaring ? (performance.now() - flaring.start) / 1000 : Infinity;
    if (flareAge > FLARE_SECONDS) flareRef.current = null;

    for (let i = 0; i < count; i++) {
      const lantern = lanterns[i]!;
      const spot = layout.spots[lantern.slot];
      if (!spot) continue;
      // Fixed outward orientation away from the lantern's tree (facing the plaza / approach path),
      // so lanterns stay anchored naturally in 3D space instead of rotating to follow the camera.
      const tree = layout.trees[spot.tree];
      const yaw = tree ? Math.atan2(spot.x - tree.x, spot.z - tree.z) : 0;
      let sway = reducedMotion ? 0 : Math.sin(t * 0.7 + i * 1.7) * 0.035;
      // Still by the time the camera is there: the close-up's lantern starts out hanging straight.
      const near = lantern.slug === flight.slug ? easeInOut(flight.progress) : 0;
      // Brighter as the visitor comes near, when pointed at or selected.
      const close = 1 - THREE.MathUtils.smoothstep(Math.hypot(spot.x - player.x, spot.z - player.z), 1.5, 7);
      const answer = answers[i]!;
      answerMouse(answer, lantern.slug === touch.lantern, dt, (pointed) => (lantern.slug === selectedSlug ? 1.7 : pointed ? 1.6 : 0.8 + 0.5 * close));
      if (!reducedMotion) sway += answer.angle;
      sway *= 1 - near;

      const isNew = growth?.slug === lantern.slug;
      const full = isNew ? Math.max(0.001, lanternSize(growth)) : 1;
      const dark = isNew && !isLit(growth);

      // Lantern and string swing together from the branch.
      const swing = Math.sin(sway);
      const drop = Math.cos(sway);
      const hang = (length: number) =>
        dummy.position.set(
          spot.x + full * length * swing * Math.cos(yaw),
          spot.y + STRING_TOP - full * length * drop,
          spot.z - full * length * swing * Math.sin(yaw),
        );
      hang(STRING_TOP);
      dummy.rotation.set(0, yaw, sway);
      dummy.scale.set(full, full, full);
      dummy.updateMatrix();
      meshes.body.setMatrixAt(i, dummy.matrix);
      meshes.backs.setMatrixAt(i, dummy.matrix);
      meshes.photos.setMatrixAt(i, matrix.copy(dummy.matrix).multiply(PHOTO_OFFSET));
      meshes.plaques.setMatrixAt(i, matrix.copy(dummy.matrix).multiply(PLAQUE_OFFSET));
      meshes.plaqueBacks.setMatrixAt(i, matrix.copy(dummy.matrix).multiply(PLAQUE_BACK_OFFSET));
      meshes.wood.setMatrixAt(i, dummy.matrix);
      meshes.brass.setMatrixAt(i, dummy.matrix);

      // The string from the branch down to the lantern's top.
      hang(STRING_LENGTH / 2);
      dummy.scale.set(full, full * STRING_LENGTH, full);
      dummy.updateMatrix();
      meshes.strings.setMatrixAt(i, dummy.matrix);

      // Its glow, with a few seconds' flare after someone lights it.
      let glow = answer.glow;
      if (flaring && flaring.index === i && flareAge < FLARE_SECONDS) {
        const fade = 1 - flareAge / FLARE_SECONDS;
        glow += 2.6 * fade * (reducedMotion ? 1 : 0.8 + 0.2 * Math.sin(flareAge * 9));
      }
      if (dark) glow = 0;
      // Its light sinks as the camera comes close, and wakes again in the close-up.
      glow += (ASLEEP - glow) * near;
      hang(STRING_TOP);
      dummy.quaternion.copy(camera.quaternion);
      const size = 0.85 + 0.25 * glow;
      dummy.scale.set(size, size, 1);
      dummy.updateMatrix();
      meshes.halos.setMatrixAt(i, dummy.matrix);
      meshes.halos.setColorAt(i, color.copy(HALO).multiplyScalar(0.55 * glow * (1 - near)));
      dummy.position.set(spot.x, 0.056, spot.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(4.6, 1, 4.6);
      dummy.updateMatrix();
      meshes.pools.setMatrixAt(i, dummy.matrix);
      meshes.pools.setColorAt(i, color.copy(HALO).multiplyScalar(dark ? 0 : 0.15 * Math.max(0.5, glow)));
      meshes.body.setColorAt(i, color.copy(WARM).multiplyScalar(dark ? 0.34 : 0.92 + 0.12 * glow));
    }
    for (const mesh of [meshes.body, meshes.wood, meshes.brass, meshes.plaqueBacks, meshes.strings, meshes.photos, meshes.backs, meshes.plaques, meshes.halos, meshes.pools]) {
      mesh.instanceMatrix.needsUpdate = true;
    }
    if (meshes.halos.instanceColor) meshes.halos.instanceColor.needsUpdate = true;
    if (meshes.pools.instanceColor) meshes.pools.instanceColor.needsUpdate = true;
    if (meshes.body.instanceColor) meshes.body.instanceColor.needsUpdate = true;
  });

  return (
    <>
      <primitive object={meshes.strings} />
      <primitive object={meshes.wood} />
      <primitive object={meshes.brass} />
      <primitive object={meshes.plaqueBacks} />
      <primitive object={meshes.body} />
      <primitive object={meshes.photos} />
      <primitive object={meshes.backs} />
      <primitive object={meshes.plaques} />
      <primitive object={meshes.halos} />
      <primitive object={meshes.pools} />
    </>
  );
}
