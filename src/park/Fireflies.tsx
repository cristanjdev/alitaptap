import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { seededRandom, hashString } from '../../shared/random.ts';
import type { ParkLayout } from './layout.ts';

/**
 * Fireflies drifting slowly around the lantern trees, all in one draw call; the motion is
 * computed on the GPU. With reduce-motion on they glow in place without drifting.
 */

const vertex = /* glsl */ `
  uniform float uTime;
  uniform float uMotion;
  uniform float uScale;
  attribute float aPhase;
  attribute float aSize;
  varying float vAlpha;
  void main() {
    vec3 p = position;
    float t = uTime * 0.32 + aPhase * 6.2831;
    p.x += sin(t * 0.9 + aPhase * 12.0) * 1.3 * uMotion;
    p.y += sin(t * 1.3 + aPhase * 7.0) * 0.45 * uMotion;
    p.z += cos(t * 0.7 + aPhase * 9.0) * 1.3 * uMotion;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = aSize * uScale / max(-mv.z, 0.5);
    vAlpha = 0.6 + 0.4 * sin(uTime * 1.7 * uMotion + aPhase * 40.0);
  }
`;

const fragment = /* glsl */ `
  varying float vAlpha;
  void main() {
    float d = length(gl_PointCoord - 0.5);
    float a = smoothstep(0.5, 0.0, d);
    a *= a;
    gl_FragColor = vec4(vec3(1.0, 0.88, 0.5) * (0.7 + 0.6 * a), a * vAlpha);
  }
`;

export function Fireflies({ layout, count, reducedMotion }: { layout: ParkLayout; count: number; reducedMotion: boolean }) {
  const size = useThree((state) => state.size);
  const dpr = useThree((state) => state.viewport.dpr);

  const points = useMemo(() => {
    const next = seededRandom(hashString('fireflies'));
    const positions = new Float32Array(count * 3);
    const phases = new Float32Array(count);
    const sizes = new Float32Array(count);
    const lanternTrees = layout.trees.filter((t) => t.lanterns);
    for (let i = 0; i < count; i++) {
      let x: number;
      let z: number;
      if (i % 5 < 3 && lanternTrees.length) {
        const tree = lanternTrees[Math.floor(next() * lanternTrees.length)]!;
        const angle = next() * Math.PI * 2;
        const r = 1 + next() * 4;
        x = tree.x + Math.cos(angle) * r;
        z = tree.z + Math.sin(angle) * r;
      } else {
        const point = layout.beach[Math.floor(next() * layout.beach.length)]!;
        const f = Math.sqrt(next());
        x = point.x * f;
        z = point.z * f;
      }
      positions.set([x, 0.5 + next() * 3.8, z], i * 3);
      phases[i] = next();
      sizes[i] = 0.18 + next() * 0.22;
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
    geometry.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    const material = new THREE.ShaderMaterial({
      vertexShader: vertex,
      fragmentShader: fragment,
      uniforms: { uTime: { value: 0 }, uMotion: { value: 1 }, uScale: { value: 300 } },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const mesh = new THREE.Points(geometry, material);
    mesh.frustumCulled = false;
    return mesh;
  }, [layout, count]);

  useEffect(
    () => () => {
      points.geometry.dispose();
      (points.material as THREE.Material).dispose();
    },
    [points],
  );

  useFrame(({ clock }) => {
    const uniforms = (points.material as THREE.ShaderMaterial).uniforms;
    uniforms.uMotion!.value = reducedMotion ? 0 : 1;
    if (!reducedMotion) uniforms.uTime!.value = clock.elapsedTime;
    // Point size in pixels for a firefly one metre away; keeps them the same size on every screen.
    uniforms.uScale!.value = (size.height * dpr) / 2.2;
  });

  return <primitive object={points} />;
}
