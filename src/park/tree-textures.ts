import * as THREE from 'three';
import { seededRandom } from '../../shared/random.ts';

/** The trees' wood and leaves, shared by the park and the close-up. */

const BARK = 512;

/** Smooth noise from 0 to 1 that repeats every `cols` by `rows`. */
function noise(cols: number, rows: number, seed: number): (u: number, v: number) => number {
  const next = seededRandom(seed);
  const grid = Float32Array.from({ length: cols * rows }, next);
  const fade = (x: number) => x * x * (3 - 2 * x);
  return (u, v) => {
    const x = (((u % 1) + 1) % 1) * cols;
    const y = (((v % 1) + 1) % 1) * rows;
    const i = Math.floor(x) % cols;
    const j = Math.floor(y) % rows;
    const fx = fade(x - Math.floor(x));
    const fy = fade(y - Math.floor(y));
    const right = (i + 1) % cols;
    const up = ((j + 1) % rows) * cols;
    const low = grid[j * cols + i]! * (1 - fx) + grid[j * cols + right]! * fx;
    const high = grid[up + i]! * (1 - fx) + grid[up + right]! * fx;
    return low * (1 - fy) + high * fy;
  };
}

const step = (from: number, to: number, x: number): number => {
  const k = Math.max(0, Math.min(1, (x - from) / (to - from)));
  return k * k * (3 - 2 * k);
};

type Pixels = Uint8Array<ArrayBuffer>;
let barkPixels: { colour: Pixels; relief: Pixels } | null = null;

/** Smooth warm wood with a fine upright grain. */
function paintBark(): { colour: Pixels; relief: Pixels } {
  const drift = noise(4, 3, 11);
  const broad = noise(14, 2, 23);
  const grain = noise(46, 3, 37);
  const fine = noise(128, 5, 53);
  const height = new Float32Array(BARK * BARK);
  for (let y = 0; y < BARK; y++) {
    for (let x = 0; x < BARK; x++) {
      const v = y / BARK;
      const u = x / BARK + (drift(x / BARK, v) - 0.5) * 0.05;
      height[y * BARK + x] = 0.3 * broad(u, v) + 0.4 * step(0.18, 0.55, grain(u, v)) + 0.3 * fine(u, v);
    }
  }
  const colour = new Uint8Array(BARK * BARK * 4);
  const relief = new Uint8Array(BARK * BARK * 4);
  const at = (x: number, y: number) => height[((y + BARK) % BARK) * BARK + ((x + BARK) % BARK)]!;
  for (let y = 0; y < BARK; y++) {
    for (let x = 0; x < BARK; x++) {
      const n = (y * BARK + x) * 4;
      const face = step(0.15, 0.85, at(x, y));
      colour[n] = 208 + 40 * face;
      colour[n + 1] = 192 + 48 * face;
      colour[n + 2] = 172 + 56 * face;
      colour[n + 3] = 255;
      const dx = (at(x - 1, y) - at(x + 1, y)) * 0.7;
      const dy = (at(x, y - 1) - at(x, y + 1)) * 0.7;
      const length = Math.sqrt(dx * dx + dy * dy + 1);
      relief[n] = (dx / length) * 127.5 + 127.5;
      relief[n + 1] = (dy / length) * 127.5 + 127.5;
      relief[n + 2] = (1 / length) * 127.5 + 127.5;
      relief[n + 3] = 255;
    }
  }
  return { colour, relief };
}

function pixelTexture(pixels: Pixels, size: number): THREE.DataTexture {
  const texture = new THREE.DataTexture(pixels, size, size);
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

export function barkTextures(): { map: THREE.DataTexture; normalMap: THREE.DataTexture } {
  barkPixels ??= paintBark();
  const map = pixelTexture(barkPixels.colour, BARK);
  map.colorSpace = THREE.SRGBColorSpace;
  const normalMap = pixelTexture(barkPixels.relief, BARK);
  for (const texture of [map, normalMap]) texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  return { map, normalMap };
}

/** What the park's trees answer to, shared by all of them. */
export interface TreeLife {
  uTime: { value: number };
  /** The visitor, who carries a light. */
  uPlayerPos: { value: THREE.Vector3 };
  /** The rustling tree's x and z, and how much it rustles (0 to 1). */
  uRustle: { value: THREE.Vector3 };
  uReducedMotion: { value: number };
}

/** A tree's colour at nightfall: most of its brightness and some of its green gone. */
const DUSK = /* glsl */ `
  vec3 duskShade(vec3 color) {
    float grey = dot(color, vec3(0.2126, 0.7152, 0.0722));
    return mix(vec3(grey), color, 0.72) * vec3(0.2, 0.27, 0.32);
  }
`;

/**
 * Lets the evening's lights play on a tree: the lanterns hanging in it (the `aLit` attribute, 0
 * to 1), the visitor's own light as they come by, and a shimmer when it's tapped. Leaves also
 * stir in the breeze.
 */
export function liveTree<M extends THREE.MeshLambertMaterial>(material: M, life: TreeLife, leaves: boolean): M {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, life);
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uTime;
        uniform vec3 uRustle;
        uniform float uReducedMotion;
        attribute float aLit;
        varying float vLit;
        varying float vRustle;
        varying vec3 vPlace;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vec3 root = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
        vLit = aLit;
        vRustle = uRustle.z * step(distance(root.xz, uRustle.xy), 0.3);
        ${
          leaves
            ? `if (uReducedMotion < 0.5) {
          float gust = uTime * 1.25 + root.x * 0.32 + root.z * 0.27;
          vec3 at = position * 2.1;
          float shake = vRustle * 0.075;
          transformed += vec3(
            sin(gust + at.y) * 0.022 + sin(uTime * 19.0 + at.x * 2.0 + at.z) * shake,
            sin(gust * 1.4 + at.x + at.z) * 0.014 + sin(uTime * 23.0 + at.z * 2.0) * shake * 0.6,
            cos(gust * 0.9 + at.x) * 0.022 + cos(uTime * 17.0 + at.y * 2.0 + at.x) * shake
          );
        }`
            : ''
        }
        vPlace = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        ${DUSK}
        uniform vec3 uPlayerPos;
        varying float vLit;
        varying float vRustle;
        varying vec3 vPlace;`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        float visitor = smoothstep(4.8, 0.8, distance(vPlace, uPlayerPos + vec3(0.0, 1.0, 0.0)));
        float lanterns = vLit * smoothstep(${leaves ? '4.4, 2.3' : '0.2, 2.0'}, vPlace.y)${leaves ? '' : ' * smoothstep(3.8, 2.4, vPlace.y)'};
        vec3 own = diffuseColor.rgb;
        // Evening shade: dark, muted and a little blue, until a light finds it.
        diffuseColor.rgb = duskShade(diffuseColor.rgb);
        totalEmissiveRadiance += own * (0.004 + vec3(1.0, 0.76, 0.4) * (visitor * 0.07 + lanterns * 0.2 + vRustle * 0.16));`,
      );
  };
  return material;
}

/** Leaves are plain colour, light and shape, in the shade of the evening. */
export function leafMaterial(life?: TreeLife): THREE.MeshLambertMaterial {
  const material = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide, vertexColors: true });
  if (life) return liveTree(material, life, true);
  material.onBeforeCompile = (shader) => {
    // The close-up has brighter lights of its own, so it shades its leaves the same way.
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${DUSK}`)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n diffuseColor.rgb = duskShade(diffuseColor.rgb);');
  };
  return material;
}

/** The soft dark patch on the ground around a trunk. */
export function shadeTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  const soft = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  soft.addColorStop(0, 'rgba(8, 18, 14, 0.85)');
  soft.addColorStop(0.35, 'rgba(8, 18, 14, 0.5)');
  soft.addColorStop(1, 'rgba(8, 18, 14, 0)');
  ctx.fillStyle = soft;
  ctx.fillRect(0, 0, 64, 64);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}
