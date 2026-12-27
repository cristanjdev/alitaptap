import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { seededRandom, hashString } from '../../shared/random.ts';
import type { ParkLayout } from './layout.ts';
import { LAMP_HEIGHT, LAMP_SECONDS, type ParkTouch } from './touch.ts';

/**
 * Fireflies drifting slowly around the lantern trees, all in one draw call; the motion is
 * computed on the GPU. Tapping the plaza lamp calls the ones nearby in around it for a while. With reduce-motion on they glow in place without drifting.
 */

const vertex = /* glsl */ `
  #define LAMP ${LAMP_HEIGHT.toFixed(2)}
  uniform float uTime;
  uniform float uMotion;
  uniform float uScale;
  uniform float uGather;
  attribute float aPhase;
  attribute float aSize;
  varying float vFlash;
  varying float vTint;

  float fireflyPulse(float t, float rate, float phase) {
    float u = fract(t * rate + phase);
    float duty = 0.54;
    if (u >= duty) {
      return 0.24 + 0.06 * sin(t * 2.0 + phase * 17.0);
    }
    float k = u / duty;
    float rise = pow(sin(clamp(k / 0.24, 0.0, 1.0) * 1.5707963), 1.35);
    float decay = pow(max(0.0, 1.0 - (k - 0.24) / 0.76), 1.85);
    float env = k < 0.24 ? rise : decay;
    return 0.24 + 0.76 * env;
  }

  void main() {
    vec3 p = position;
    float t = uTime * 0.34 + aPhase * 6.2831;
    p.x += (sin(t * 0.9 + aPhase * 12.0) * 1.15 + sin(t * 1.7 + aPhase * 5.0) * 0.35) * uMotion;
    p.y += (sin(t * 1.25 + aPhase * 7.0) * 0.42 + cos(t * 2.1 + aPhase * 3.0) * 0.14) * uMotion;
    p.z += (cos(t * 0.72 + aPhase * 9.0) * 1.15 + cos(t * 1.45 + aPhase * 11.0) * 0.32) * uMotion;
    // In a loose ring around the lamp, each at its own height and pace.
    float come = uGather * smoothstep(22.0, 6.0, length(position.xz)) * step(fract(aPhase * 5.7), 0.7);
    float around = aPhase * 40.0 + uTime * (0.35 + fract(aPhase * 9.1) * 0.4);
    vec3 ring = vec3(cos(around), 0.0, sin(around)) * (0.7 + fract(aPhase * 23.0) * 2.0);
    ring.y = LAMP - 1.1 + fract(aPhase * 31.0) * 1.9 + sin(t * 2.0) * 0.12;
    p = mix(p, ring, come);
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;

    float rate = 0.22 + fract(aPhase * 7.31) * 0.2;
    float staticFlash = 0.32 + 0.65 * fract(aPhase * 3.7);
    float flash = mix(staticFlash, fireflyPulse(uTime, rate, aPhase), uMotion);
    vFlash = flash;
    vTint = fract(aPhase * 13.37);

    float pulseSize = mix(0.68, 1.22, flash);
    gl_PointSize = clamp(aSize * pulseSize * uScale / max(-mv.z, 0.5), 3.5, 48.0);
  }
`;

const fragment = /* glsl */ `
  varying float vFlash;
  varying float vTint;
  void main() {
    float d = length(gl_PointCoord - 0.5);
    if (d > 0.5) discard;
    // Pinpoint hot bioluminescent core + chartreuse-gold inner corona + soft golden dusk bloom
    float core = exp(-d * d * 88.0);
    float corona = exp(-d * d * 20.0);
    float halo = pow(smoothstep(0.5, 0.0, d), 2.3);

    vec3 chartreuse = vec3(0.95, 0.97, 0.48);
    vec3 warmGold = vec3(1.0, 0.85, 0.36);
    vec3 glowHue = mix(chartreuse, warmGold, vTint);
    vec3 hotCore = vec3(1.0, 1.0, 0.94);

    vec3 col = glowHue * (halo * 0.55 + corona * 0.95) + hotCore * core * 1.25;
    float alpha = clamp((core * 1.0 + corona * 0.72 + halo * 0.28) * (0.34 + 0.66 * vFlash), 0.0, 1.0);
    gl_FragColor = vec4(col, alpha);
  }
`;

/** The most fireflies around one tree. */
const PER_TREE = 16;

export function Fireflies({ layout, touch, count, reducedMotion }: { layout: ParkLayout; touch: ParkTouch; count: number; reducedMotion: boolean }) {
  const size = useThree((state) => state.size);
  const dpr = useThree((state) => state.viewport.dpr);

  const points = useMemo(() => {
    const next = seededRandom(hashString('fireflies'));
    const positions = new Float32Array(count * 3);
    const phases = new Float32Array(count);
    const sizes = new Float32Array(count);
    const lanternTrees = layout.trees.filter((t) => t.lanterns);
    // Most gather at the lanterns, but no swarm where there are only a few trees.
    let gathering = lanternTrees.length * PER_TREE;
    for (let i = 0; i < count; i++) {
      let x: number;
      let z: number;
      if (i % 5 < 3 && gathering-- > 0) {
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
      sizes[i] = 0.26 + next() * 0.28;
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
    geometry.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    const material = new THREE.ShaderMaterial({
      vertexShader: vertex,
      fragmentShader: fragment,
      uniforms: { uTime: { value: 0 }, uMotion: { value: 1 }, uScale: { value: 300 }, uGather: { value: 0 } },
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

  useFrame(({ clock }, delta) => {
    const uniforms = (points.material as THREE.ShaderMaterial).uniforms;
    uniforms.uMotion!.value = reducedMotion ? 0 : 1;
    const called = !reducedMotion && performance.now() - touch.lampAt < LAMP_SECONDS * 1000;
    const gather = uniforms.uGather!;
    gather.value += ((called ? 1 : 0) - gather.value) * (1 - Math.exp(-(called ? 1.5 : 0.8) * Math.min(delta, 0.05)));
    if (!reducedMotion) uniforms.uTime!.value = clock.elapsedTime;
    // Point size in pixels for a firefly one metre away; keeps them the same size on every screen.
    uniforms.uScale!.value = (size.height * dpr) / 2.2;
  });

  return <primitive object={points} />;
}
