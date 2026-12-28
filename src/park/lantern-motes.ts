import * as THREE from 'three';

/**
 * Specks of light around the lantern: what a firefly leaves behind it in the air, and what rises
 * when a gift arrives. All of them are drawn in one go, so hundreds cost no more than one.
 */
export const MOTES = 1400;

export interface Mote {
  at: readonly [number, number, number];
  /** Its way through the air, per second. */
  way: readonly [number, number, number];
  size: number;
  seconds: number;
  color: THREE.Color;
}

export interface Motes {
  points: THREE.Points;
  add: (mote: Mote) => void;
  /** `scale` is how many pixels one unit is, one unit away. */
  update: (dt: number, scale: number) => void;
  alive: () => number;
  clear: () => void;
}

export function buildMotes(): Motes {
  const place = new Float32Array(MOTES * 3);
  const tint = new Float32Array(MOTES * 3);
  const look = new Float32Array(MOTES * 2);
  const way = new Float32Array(MOTES * 3);
  const age = new Float32Array(MOTES);
  const life = new Float32Array(MOTES);
  const size = new Float32Array(MOTES);
  let next = 0;
  let count = 0;

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(place, 3).setUsage(THREE.DynamicDrawUsage));
  geometry.setAttribute('tint', new THREE.BufferAttribute(tint, 3).setUsage(THREE.DynamicDrawUsage));
  geometry.setAttribute('look', new THREE.BufferAttribute(look, 2).setUsage(THREE.DynamicDrawUsage));
  const scaleNow = { value: 1 };
  const material = new THREE.ShaderMaterial({
    uniforms: { uScale: scaleNow },
    vertexShader: `
      attribute vec3 tint;
      attribute vec2 look;
      uniform float uScale;
      varying vec4 vLight;
      void main() {
        vLight = vec4(tint, look.y);
        vec4 seen = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * seen;
        gl_PointSize = look.x * uScale / max(0.1, -seen.z);
      }`,
    fragmentShader: `
      varying vec4 vLight;
      void main() {
        float far = length(gl_PointCoord - 0.5) * 2.0;
        float soft = max(0.0, 1.0 - far);
        float light = soft * soft * 0.55 + smoothstep(0.34, 0.0, far) * 0.75;
        gl_FragColor = vec4(mix(vLight.rgb, vec3(1.0, 0.99, 0.9), smoothstep(0.3, 0.0, far) * 0.6), light * vLight.a);
      }`,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;
  points.visible = false;

  return {
    points,
    add: (mote) => {
      const i = next;
      next = (next + 1) % MOTES;
      if (age[i]! >= life[i]!) count += 1;
      place.set(mote.at, i * 3);
      way.set(mote.way, i * 3);
      tint.set([mote.color.r, mote.color.g, mote.color.b], i * 3);
      age[i] = 0;
      life[i] = mote.seconds;
      size[i] = mote.size;
    },
    update: (dt, scale) => {
      points.visible = count > 0;
      if (!count) return;
      scaleNow.value = scale;
      count = 0;
      for (let i = 0; i < MOTES; i++) {
        if (age[i]! >= life[i]!) continue;
        age[i]! += dt;
        const k = Math.min(1, age[i]! / life[i]!);
        if (k < 1) count += 1;
        // The air slows it, and carries it a little from side to side.
        const slow = Math.exp(-dt * 0.9);
        for (let c = 0; c < 3; c++) {
          way[i * 3 + c]! *= slow;
          place[i * 3 + c]! += way[i * 3 + c]! * dt;
        }
        place[i * 3]! += Math.sin(age[i]! * 3.1 + i) * 0.05 * dt;
        look[i * 2] = size[i]! * (1 - 0.45 * k);
        // Comes up at once, and goes out slowly.
        look[i * 2 + 1] = Math.min(1, k * 14) * (1 - k) * (1 - k);
      }
      for (const name of ['position', 'tint', 'look']) geometry.getAttribute(name).needsUpdate = true;
    },
    alive: () => count,
    clear: () => {
      age.fill(0);
      life.fill(0);
      look.fill(0);
      count = 0;
      points.visible = false;
    },
  };
}

/**
 * A firefly's round on its way in: up out of the grass before the lantern, behind it, and round to
 * the edge of the shade on the other side. It is never in front of the pet's face. `k` is 0 to 1.
 */
export function roundIn(side: number, lane: number, k: number): [number, number, number] {
  const e = k * k * (3 - 2 * k) * 0.45 + k * 0.55;
  const from = Math.PI * (0.68 + (lane % 3) * 0.05);
  const angle = from + (Math.PI * 2 + 0.48 - from) * e;
  const wide = 2.9 + (lane % 4) * 0.22;
  const r = wide + (1.13 - wide) * Math.pow(e, 0.8);
  const bob = Math.sin(k * 9 + lane * 1.7) * 0.07 * (1 - k);
  const y = -2.15 + (0.72 + 2.15) * Math.pow(e, 0.85) + bob;
  return [Math.cos(angle) * r * side, y, Math.sin(angle) * r];
}
