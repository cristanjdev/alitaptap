import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import type { Lantern } from '../../shared/types.ts';
import { buildAtlas, tileRects, toUv } from './atlas.ts';
import type { ParkLayout } from './layout.ts';
import { capizTexture, glowTexture } from './textures.ts';

/**
 * Every lantern in the grove as instanced meshes: capiz body, wooden caps, string, the pet's
 * photo on the face turned toward the visitor, a name plaque, and a glow. Six draw calls for
 * the whole grove. Photos and plaques come from one atlas texture.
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

const BODY = new THREE.Vector3(0.5, 0.6, 0.5);
const PHOTO_OFFSET = new THREE.Matrix4().makeTranslation(0, 0.02, BODY.z / 2 + 0.006);
const PLAQUE_OFFSET = new THREE.Matrix4().makeTranslation(0, -0.47, 0.013);
const PLAQUE_BACK_OFFSET = new THREE.Matrix4().makeTranslation(0, -0.47, 0);
const TOP_OFFSET = new THREE.Matrix4().makeTranslation(0, BODY.y / 2 + 0.035, 0);
const BOTTOM_OFFSET = new THREE.Matrix4().makeTranslation(0, -BODY.y / 2 - 0.025, 0);
const WARM = new THREE.Color('#FFE2A6');
const HALO = new THREE.Color('#FFD27A');
const FLARE_SECONDS = 3.5;

export interface Flare {
  slug: string;
  at: number;
}

export function Lanterns({
  lanterns,
  layout,
  selected,
  flare,
  reducedMotion,
}: {
  lanterns: readonly Lantern[];
  layout: ParkLayout;
  selected: string | null;
  flare: Flare | null;
  reducedMotion: boolean;
}) {
  const camera = useThree((state) => state.camera);
  const count = lanterns.length;
  const selectedRef = useRef(selected);
  selectedRef.current = selected;
  const flareRef = useRef<{ index: number; start: number } | null>(null);

  const meshes = useMemo(() => {
    const cap = Math.max(1, count);
    const capiz = capizTexture();
    const body = new THREE.InstancedMesh(
      new THREE.BoxGeometry(BODY.x, BODY.y, BODY.z),
      new THREE.MeshBasicMaterial({ map: capiz, color: '#FFFFFF', fog: false }),
      cap,
    );
    const woodMat = new THREE.MeshLambertMaterial({ color: '#7A5536' });
    const caps = new THREE.InstancedMesh(new THREE.BoxGeometry(0.56, 0.07, 0.56), woodMat, cap * 2);
    const plaqueBacks = new THREE.InstancedMesh(new THREE.BoxGeometry(0.475, 0.128, 0.022), woodMat, cap);
    const strings = new THREE.InstancedMesh(new THREE.BoxGeometry(0.014, 1, 0.014), new THREE.MeshBasicMaterial({ color: '#E9D9B5' }), cap);

    const photoMaterial = new THREE.ShaderMaterial({
      vertexShader: photoVertex,
      fragmentShader: photoFragment,
      uniforms: { uAtlas: { value: null }, uReady: { value: 0 } },
    });
    const photoGeometry = new THREE.PlaneGeometry(0.4, 0.4);
    const plaqueGeometry = new THREE.PlaneGeometry(0.46, 0.115);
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
    body.count = count;
    caps.count = count * 2;
    plaqueBacks.count = count;
    strings.count = count;
    photos.count = count;
    plaques.count = count;
    halos.count = count;
    for (let i = 0; i < count; i++) {
      body.setColorAt(i, WARM);
      halos.setColorAt(i, HALO);
    }
    for (const mesh of [body, caps, plaqueBacks, strings, photos, plaques, halos]) {
      mesh.frustumCulled = false;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    }
    return { body, caps, plaqueBacks, strings, photos, plaques, halos, photoMaterial };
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

  useEffect(
    () => () => {
      const disposed = new Set<THREE.Material>();
      for (const mesh of [meshes.body, meshes.caps, meshes.plaqueBacks, meshes.strings, meshes.photos, meshes.plaques, meshes.halos]) {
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

  useFrame(({ clock }) => {
    if (count === 0) return;
    const t = clock.elapsedTime;
    const { dummy, matrix, color } = scratch;
    const selectedSlug = selectedRef.current;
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
      const sway = reducedMotion ? 0 : Math.sin(t * 0.7 + i * 1.7) * 0.035;

      dummy.position.set(spot.x, spot.y, spot.z);
      dummy.rotation.set(0, yaw, sway);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      meshes.body.setMatrixAt(i, dummy.matrix);
      meshes.photos.setMatrixAt(i, matrix.copy(dummy.matrix).multiply(PHOTO_OFFSET));
      meshes.plaques.setMatrixAt(i, matrix.copy(dummy.matrix).multiply(PLAQUE_OFFSET));
      meshes.plaqueBacks.setMatrixAt(i, matrix.copy(dummy.matrix).multiply(PLAQUE_BACK_OFFSET));
      meshes.caps.setMatrixAt(i * 2, matrix.copy(dummy.matrix).multiply(TOP_OFFSET));
      meshes.caps.setMatrixAt(i * 2 + 1, matrix.copy(dummy.matrix).multiply(BOTTOM_OFFSET));

      // The string from the branch down to the lantern's top.
      dummy.position.set(spot.x, spot.y + BODY.y / 2 + 0.42, spot.z);
      dummy.rotation.set(0, yaw, sway);
      dummy.scale.set(1, 0.78, 1);
      dummy.updateMatrix();
      meshes.strings.setMatrixAt(i, dummy.matrix);

      // Glow: brighter when selected, a few seconds' flare after someone lights it.
      let glow = lantern.slug === selectedSlug ? 1.7 : 1;
      if (flaring && flaring.index === i && flareAge < FLARE_SECONDS) {
        const fade = 1 - flareAge / FLARE_SECONDS;
        glow += 2.6 * fade * (reducedMotion ? 1 : 0.8 + 0.2 * Math.sin(flareAge * 9));
      }
      dummy.position.set(spot.x, spot.y, spot.z);
      dummy.quaternion.copy(camera.quaternion);
      const size = 0.85 + 0.25 * glow;
      dummy.scale.set(size, size, 1);
      dummy.updateMatrix();
      meshes.halos.setMatrixAt(i, dummy.matrix);
      meshes.halos.setColorAt(i, color.copy(HALO).multiplyScalar(0.55 * glow));
      meshes.body.setColorAt(i, color.copy(WARM).multiplyScalar(0.92 + 0.12 * glow));
    }
    for (const mesh of [meshes.body, meshes.caps, meshes.plaqueBacks, meshes.strings, meshes.photos, meshes.plaques, meshes.halos]) {
      mesh.instanceMatrix.needsUpdate = true;
    }
    if (meshes.halos.instanceColor) meshes.halos.instanceColor.needsUpdate = true;
    if (meshes.body.instanceColor) meshes.body.instanceColor.needsUpdate = true;
  });

  return (
    <>
      <primitive object={meshes.strings} />
      <primitive object={meshes.caps} />
      <primitive object={meshes.plaqueBacks} />
      <primitive object={meshes.body} />
      <primitive object={meshes.photos} />
      <primitive object={meshes.plaques} />
      <primitive object={meshes.halos} />
    </>
  );
}
