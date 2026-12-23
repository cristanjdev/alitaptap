import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { hashString, seededRandom } from '../../shared/random.ts';
import type { ParkController } from './controller.ts';
import {
  BENCH_SEAT_OFFSETS,
  distanceToSegment,
  hitsBench,
  pointInPolygon,
  type ParkLayout,
  type Vec2,
} from './layout.ts';
import { barkTexture, foliageTexture, glowTexture, grassTexture, sandTexture, stoneTexture } from './textures.ts';

/**
 * The park at takipsilim: a teal sky warming to orange in the west, a gently rippling dusk sea,
 * sculpted tropical acacia/balete remembrance trees with flared roots, spreading forked boughs,
 * hanging sampaguita garlands, and lush multi-layered canopies matching the close-up shrine view,
 * plus textured stone/meadow ground with interactive swaying grass, wildflowers, and footstep petals.
 */

const C = {
  skyTop: '#0F3345',
  skyMid: '#2A5866',
  horizon: '#C98A5A',
  sunGlow: '#EFB26E',
  seaDeep: '#163E4B',
  seaShallow: '#29606D',
  sand: '#D4BC96',
  plazaLine: '#9E8560',
  plazaInner: '#DECBA4',
  bark: '#9E7659',
  canopies: ['#336247', '#3F7353', '#28503B', '#49805C', '#2E5A43'],
  wood: '#6B4A30',
  plank: '#BFA57C',
  mangrove: '#1F4133',
  root: '#473021',
  sun: '#F7CF8A',
};

const skyVertex = /* glsl */ `
  varying vec3 vDirection;
  void main() {
    vDirection = normalize(position);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const skyFragment = /* glsl */ `
  uniform vec3 uTop;
  uniform vec3 uMid;
  uniform vec3 uHorizon;
  uniform vec3 uGlow;
  uniform vec3 uSun;
  varying vec3 vDirection;
  void main() {
    float h = clamp(vDirection.y, -0.2, 1.0);
    vec3 color = mix(uMid, uTop, smoothstep(0.04, 0.55, h));
    vec3 level = normalize(vec3(vDirection.x, 0.0001, vDirection.z));
    float toward = max(dot(level, uSun), 0.0);
    float band = smoothstep(0.28, 0.0, h);
    color = mix(color, uHorizon, band * (0.3 + 0.7 * pow(toward, 3.0)));
    color = mix(color, uGlow, smoothstep(0.1, 0.0, h) * pow(toward, 10.0));
    gl_FragColor = vec4(color, 1.0);
    #include <colorspace_fragment>
  }
`;

const seaVertex = /* glsl */ `
  varying vec3 vWorldPos;
  varying float vFogDepth;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    vec4 mv = viewMatrix * wp;
    vFogDepth = -mv.z;
    gl_Position = projectionMatrix * mv;
  }
`;

const seaFragment = /* glsl */ `
  uniform float uTime;
  uniform vec3 uDeep;
  uniform vec3 uShallow;
  uniform vec3 uSunColor;
  uniform vec3 uSunDir;
  uniform vec3 uFogColor;
  varying vec3 vWorldPos;
  varying float vFogDepth;
  void main() {
    float dist = length(vWorldPos.xz);
    float shallow = smoothstep(78.0, 46.0, dist);
    float w1 = sin(vWorldPos.x * 0.28 + uTime * 0.95 + cos(vWorldPos.z * 0.21) * 1.4);
    float w2 = cos(vWorldPos.z * 0.34 - uTime * 0.78 + sin(vWorldPos.x * 0.19) * 1.2);
    float ripple = (w1 + w2) * 0.5;
    vec3 col = mix(uDeep, uShallow, shallow * 0.75 + ripple * 0.08 + 0.08);

    // Soft sunset shimmer band across the western sea
    vec2 dir = normalize(vWorldPos.xz + vec2(0.0001));
    float sunAlign = max(dot(dir, normalize(uSunDir.xz)), 0.0);
    float glint = pow(sunAlign, 10.0) * smoothstep(45.0, 260.0, dist) * (0.45 + 0.55 * smoothstep(0.25, 0.95, ripple));
    col += uSunColor * glint * 0.34;

    // Gentle shoreline foam hint
    float foam = smoothstep(54.0, 47.0, dist) * (0.4 + 0.6 * sin(dist * 1.2 - uTime * 1.4));
    col = mix(col, vec3(0.76, 0.84, 0.82), clamp(foam, 0.0, 1.0) * 0.16);

    float fogFactor = smoothstep(55.0, 380.0, vFogDepth);
    col = mix(col, uFogColor, fogFactor);
    gl_FragColor = vec4(col, 1.0);
    #include <colorspace_fragment>
  }
`;

const interactiveFoliageVertex = /* glsl */ `
  uniform float uTime;
  uniform vec3 uPlayerPos;
  uniform vec2 uPlayerVel;
  uniform vec4 uRipple;
  uniform float uReducedMotion;
  uniform float uBendStrength;

  varying float vHeight;
  varying vec3 vTint;
  varying float vAvatarGlow;
  varying float vFogDepth;

  void main() {
    vHeight = clamp(uv.y, 0.0, 1.0);
    #ifdef USE_INSTANCING_COLOR
      vTint = instanceColor;
    #else
      vTint = vec3(1.0);
    #endif

    vec4 worldBase4 = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
    vec3 worldBase = worldBase4.xyz;
    vec4 worldPos = modelMatrix * instanceMatrix * vec4(position, 1.0);

    float bend = vHeight * vHeight * uBendStrength;
    if (uReducedMotion < 0.5) {
      // Gentle multi-frequency dusk island breeze
      float phase = worldBase.x * 0.32 + worldBase.z * 0.27;
      float breeze = sin(uTime * 1.65 + phase) * 0.095 + cos(uTime * 2.75 - phase * 1.3) * 0.038;
      worldPos.x += breeze * bend;
      worldPos.z += breeze * 0.65 * bend;

      // Interactive avatar parting: grass & wildflowers bend radially away from footsteps
      vec2 away = worldBase.xz - uPlayerPos.xz;
      float d = length(away);
      float groundWeight = smoothstep(1.35, 0.0, uPlayerPos.y);
      float proximity = smoothstep(1.42, 0.14, d) * groundWeight;
      if (proximity > 0.001) {
        vec2 pushDir = d > 0.001 ? away / d : vec2(1.0, 0.0);
        float speedBoost = 1.0 + clamp(length(uPlayerVel) * 0.16, 0.0, 0.7);
        vec2 push = (pushDir * 0.42 + uPlayerVel * 0.045) * proximity * speedBoost;
        worldPos.x += push.x * bend;
        worldPos.z += push.y * bend;
        worldPos.y -= 0.14 * proximity * vHeight * uBendStrength;
      }

      // Expanding breeze shockwave when landing from a jump
      if (uRipple.w > 0.001) {
        vec2 rAway = worldBase.xz - uRipple.xy;
        float rd = length(rAway);
        float ring = exp(-pow((rd - uRipple.z) * 1.35, 2.0)) * uRipple.w;
        vec2 rDir = rd > 0.001 ? rAway / rd : vec2(1.0, 0.0);
        worldPos.x += rDir.x * ring * 0.36 * bend;
        worldPos.z += rDir.y * ring * 0.36 * bend;
        worldPos.y -= ring * 0.07 * vHeight * uBendStrength;
      }
    }

    float glowDist = length(worldBase.xz - uPlayerPos.xz);
    vAvatarGlow = smoothstep(2.6, 0.2, glowDist) * smoothstep(2.2, 0.0, uPlayerPos.y);

    vec4 mvPos = viewMatrix * worldPos;
    vFogDepth = -mvPos.z;
    gl_Position = projectionMatrix * mvPos;
  }
`;

const interactiveFoliageFragment = /* glsl */ `
  uniform vec3 uRootTint;
  uniform vec3 uTipTint;
  uniform vec3 uFogColor;
  uniform float uEmissiveTip;

  varying float vHeight;
  varying vec3 vTint;
  varying float vAvatarGlow;
  varying float vFogDepth;

  void main() {
    vec3 grad = mix(uRootTint, uTipTint, smoothstep(0.0, 1.0, vHeight));
    vec3 col = grad * vTint;
    // Subtle dusk sheen on flower tips + warm firefly-gold glow near the visitor's lantern
    col += vec3(0.98, 0.86, 0.56) * vAvatarGlow * (0.08 + 0.16 * vHeight);
    col += vTint * uEmissiveTip * smoothstep(0.55, 1.0, vHeight);

    float fogFactor = smoothstep(55.0, 380.0, vFogDepth);
    col = mix(col, uFogColor, fogFactor);
    gl_FragColor = vec4(col, 1.0);
    #include <colorspace_fragment>
  }
`;

/** Shape points are (x, -z): after rotating onto the ground, shape y becomes world -z. */
function shapeOf(points: readonly Vec2[]): THREE.Shape {
  return new THREE.Shape(points.map((p) => new THREE.Vector2(p.x, -p.z)));
}

function flat(geometry: THREE.BufferGeometry, y: number): THREE.BufferGeometry {
  geometry.rotateX(-Math.PI / 2);
  geometry.translate(0, y, 0);
  return geometry;
}

/** Projects flat ground geometry UVs from world XZ coordinates so textures tile evenly in metres. */
function applyWorldXZUVs(geometry: THREE.BufferGeometry, tileSize: number): THREE.BufferGeometry {
  const pos = geometry.getAttribute('position');
  const uvs = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    uvs[i * 2] = pos.getX(i) / tileSize;
    uvs[i * 2 + 1] = pos.getZ(i) / tileSize;
  }
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  return geometry;
}

/** Merges multiple geometries into one non-indexed BufferGeometry and disposes the inputs. */
function mergeGeometries(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const nonIndexed = geos.map((g) => {
    const out = g.index ? g.toNonIndexed() : g;
    if (!out.getAttribute('normal')) out.computeVertexNormals();
    if (!out.getAttribute('uv')) {
      const c = out.getAttribute('position').count;
      out.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(c * 2), 2));
    }
    return out;
  });
  let totalVerts = 0;
  for (const g of nonIndexed) totalVerts += g.getAttribute('position').count;
  const pos = new Float32Array(totalVerts * 3);
  const norm = new Float32Array(totalVerts * 3);
  const uv = new Float32Array(totalVerts * 2);
  let offset = 0;
  for (const g of nonIndexed) {
    const p = g.getAttribute('position');
    const n = g.getAttribute('normal');
    const u = g.getAttribute('uv');
    for (let i = 0; i < p.count; i++) {
      const i3 = (offset + i) * 3;
      const i2 = (offset + i) * 2;
      pos[i3] = p.getX(i);
      pos[i3 + 1] = p.getY(i);
      pos[i3 + 2] = p.getZ(i);
      norm[i3] = n.getX(i);
      norm[i3 + 1] = n.getY(i);
      norm[i3 + 2] = n.getZ(i);
      uv[i2] = u.getX(i);
      uv[i2 + 1] = u.getY(i);
    }
    offset += p.count;
  }
  for (const g of nonIndexed) g.dispose();
  for (const g of geos) g.dispose();
  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(norm, 3));
  merged.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return merged;
}

/** Organic tapered tube along a 3D Catmull-Rom curve for trunks, flared roots, and forked boughs. */
function buildTaperedTube(
  points: THREE.Vector3[],
  rStart: number,
  rEnd: number,
  tubularSegments = 10,
  radialSegments = 7,
  rootFlare = 0,
): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(points);
  const frames = curve.computeFrenetFrames(tubularSegments, false);
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const p = new THREE.Vector3();
  const v = new THREE.Vector3();
  for (let i = 0; i <= tubularSegments; i++) {
    const u = i / tubularSegments;
    curve.getPointAt(u, p);
    const N = frames.normals[i]!;
    const B = frames.binormals[i]!;
    const flare = rootFlare > 0 ? Math.pow(Math.max(0, 1 - u * 4.2), 2) * rootFlare : 0;
    const baseR = rStart + (rEnd - rStart) * u + flare;
    for (let j = 0; j <= radialSegments; j++) {
      const ang = (j / radialSegments) * Math.PI * 2;
      // Subtle organic bark undulation around the circumference
      const ridge = 1 + (rootFlare > 0 ? Math.sin(ang * 5 + u * 3.2) * 0.055 : Math.sin(ang * 3 + u * 2) * 0.03);
      const r = baseR * ridge;
      const cos = Math.cos(ang);
      const sin = Math.sin(ang);
      v.set(
        p.x + r * (cos * N.x + sin * B.x),
        p.y + r * (cos * N.y + sin * B.y),
        p.z + r * (cos * N.z + sin * B.z),
      );
      positions.push(v.x, v.y, v.z);
      uvs.push(j / radialSegments, u * 2.2);
    }
  }
  const stride = radialSegments + 1;
  for (let i = 0; i < tubularSegments; i++) {
    for (let j = 0; j < radialSegments; j++) {
      const a = i * stride + j;
      const b = (i + 1) * stride + j;
      const c = (i + 1) * stride + (j + 1);
      const d = i * stride + (j + 1);
      indices.push(a, b, d, b, c, d);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Sculpted tropical acacia / balete remembrance tree skeleton built at true 3.8m reference scale
 * so roots, spreading primary boughs, and forked twigs keep perfectly round, organic cross-sections
 * without vertical stretching when instanced across the grove.
 */
const TREE_REF_HEIGHT = 3.8;

function buildAcaciaSkeletonGeometry(): THREE.BufferGeometry {
  const H = TREE_REF_HEIGHT;
  const parts: THREE.BufferGeometry[] = [];

  // Main gently curved organic trunk (y = -0.06 .. 3.65m)
  parts.push(
    buildTaperedTube(
      [
        new THREE.Vector3(0, -0.06, 0),
        new THREE.Vector3(0.035, H * 0.24, 0.02),
        new THREE.Vector3(-0.025, H * 0.56, -0.015),
        new THREE.Vector3(0.015, H * 0.84, 0.01),
        new THREE.Vector3(0, H * 0.96, 0),
      ],
      0.34,
      0.185,
      10,
      9,
      0.13,
    ),
  );

  // 6 flaring buttress roots gripping organically into the meadow soil (round cross-sections!)
  const rootConfigs = [
    { ang: 0.15, reach: 0.78, startY: 0.88, r: 0.135 },
    { ang: 1.2, reach: 0.72, startY: 0.82, r: 0.125 },
    { ang: 2.25, reach: 0.8, startY: 0.92, r: 0.14 },
    { ang: 3.3, reach: 0.7, startY: 0.78, r: 0.122 },
    { ang: 4.35, reach: 0.82, startY: 0.9, r: 0.138 },
    { ang: 5.4, reach: 0.74, startY: 0.82, r: 0.126 },
  ];
  for (const rc of rootConfigs) {
    const cx = Math.cos(rc.ang);
    const sz = Math.sin(rc.ang);
    const px = -sz;
    const pz = cx;
    const midR = new THREE.Vector3(cx * rc.reach * 0.5 + px * 0.06, rc.startY * 0.36, sz * rc.reach * 0.5 + pz * 0.06);
    parts.push(
      buildTaperedTube(
        [
          new THREE.Vector3(cx * 0.15, rc.startY, sz * 0.15),
          midR,
          new THREE.Vector3(cx * rc.reach * 0.84 - px * 0.04, 0.07, sz * rc.reach * 0.84 - pz * 0.04),
          new THREE.Vector3(cx * rc.reach, -0.05, sz * rc.reach),
        ],
        rc.r,
        0.028,
        7,
        6,
      ),
    );
    // Short surface root toe forking off every other buttress
    const toeAng = rc.ang + 0.35;
    parts.push(
      buildTaperedTube(
        [
          midR.clone(),
          new THREE.Vector3(Math.cos(toeAng) * rc.reach * 0.82, 0.08, Math.sin(toeAng) * rc.reach * 0.82),
          new THREE.Vector3(Math.cos(toeAng) * (rc.reach + 0.18), -0.04, Math.sin(toeAng) * (rc.reach + 0.18)),
        ],
        rc.r * 0.45,
        0.018,
        5,
        5,
      ),
    );
  }

  // 5 spreading primary boughs splitting into graceful forked secondary limbs
  const boughConfigs = [
    { ang: 0.2, startY: H * 0.76, reach: 1.32, endY: H * 1.07, r: 0.135 },
    { ang: 1.48, startY: H * 0.8, reach: 1.4, endY: H * 1.1, r: 0.14 },
    { ang: 2.72, startY: H * 0.74, reach: 1.24, endY: H * 1.05, r: 0.13 },
    { ang: 3.98, startY: H * 0.81, reach: 1.36, endY: H * 1.12, r: 0.138 },
    { ang: 5.22, startY: H * 0.77, reach: 1.28, endY: H * 1.08, r: 0.132 },
  ];
  for (const bc of boughConfigs) {
    const cx = Math.cos(bc.ang);
    const sz = Math.sin(bc.ang);
    const px = -sz;
    const pz = cx;
    const mid = new THREE.Vector3(cx * bc.reach * 0.56 + px * 0.08, (bc.startY + bc.endY) * 0.52, sz * bc.reach * 0.56 + pz * 0.08);
    const tip = new THREE.Vector3(cx * bc.reach, bc.endY, sz * bc.reach);
    parts.push(
      buildTaperedTube(
        [
          new THREE.Vector3(cx * 0.1, bc.startY, sz * 0.1),
          mid,
          tip,
        ],
        bc.r,
        0.045,
        7,
        6,
      ),
    );
    // Two visible secondary forks per primary bough reaching into the umbrella canopy
    for (const side of [-1, 1] as const) {
      const fAng = bc.ang + side * 0.42;
      const fx = Math.cos(fAng);
      const fz = Math.sin(fAng);
      const fReach = bc.reach * (side === 1 ? 1.42 : 1.28);
      parts.push(
        buildTaperedTube(
          [
            mid.clone().lerp(tip, 0.5),
            new THREE.Vector3(fx * fReach * 0.82 + px * side * 0.06, bc.endY + 0.18, fz * fReach * 0.82 + pz * side * 0.06),
            new THREE.Vector3(fx * fReach, bc.endY + 0.36, fz * fReach),
          ],
          0.054,
          0.018,
          5,
          5,
        ),
      );
    }
  }

  // Two slender gnarled upper-mid shoots for natural tropical acacia silhouette
  parts.push(
    buildTaperedTube(
      [
        new THREE.Vector3(0.16, H * 0.62, 0.05),
        new THREE.Vector3(0.46, H * 0.69, 0.14),
        new THREE.Vector3(0.72, H * 0.74, 0.2),
      ],
      0.042,
      0.012,
      5,
      5,
    ),
    buildTaperedTube(
      [
        new THREE.Vector3(-0.16, H * 0.66, -0.06),
        new THREE.Vector3(-0.44, H * 0.72, -0.15),
        new THREE.Vector3(-0.68, H * 0.78, -0.22),
      ],
      0.04,
      0.012,
      5,
      5,
    ),
  );

  return mergeGeometries(parts);
}

/** Unit-length gracefully arched tapered wooden bough holding a hanging capiz lantern. */
function buildArchedBranchGeometry(): THREE.BufferGeometry {
  return buildTaperedTube(
    [
      new THREE.Vector3(0, -0.14, 0),
      new THREE.Vector3(0.35, 0.04, 0.04),
      new THREE.Vector3(0.75, 0.06, -0.02),
      new THREE.Vector3(1.06, -0.02, 0),
    ],
    0.095,
    0.026,
    7,
    6,
  );
}

/** Organic smooth-shaded leaf cloud geometry (indexed SphereGeometry for silky-smooth botanical normals). */
function buildFoliageTuftGeometry(): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(1, 18, 12);
  const pos = geo.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const bump =
      1 +
      Math.sin(x * 3.1 + y * 2.4) * 0.075 +
      Math.cos(z * 3.4 - y * 2.7) * 0.07 +
      Math.sin((x + z) * 4.2) * 0.04;
    const yShape = y < 0 ? y * 0.78 : y;
    pos.setXYZ(i, x * bump, yShape * bump, z * bump);
  }
  geo.computeVertexNormals();
  return geo;
}

/** Tiny dangling sampaguita blossom garland (4 white beads) hanging off lantern branches. */
function buildSampaguitaGarlandGeometry(): THREE.BufferGeometry {
  const beads: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 4; i++) {
    const s = new THREE.SphereGeometry(0.032 - i * 0.002, 6, 5);
    s.translate(Math.sin(i * 1.1) * 0.01, -0.1 - i * 0.095, Math.cos(i * 1.1) * 0.01);
    beads.push(s);
  }
  return mergeGeometries(beads);
}

/** 5-blade lush curved 3D grass clump with uv.y = 0 at root and 1 at tip for interactive shader bending. */
function buildGrassClumpGeometry(): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const blades = [
    { ang: 0.0, lean: 0.1, h: 0.31, w: 0.046, ox: 0.0, oz: 0.0 },
    { ang: 1.28, lean: 0.12, h: 0.25, w: 0.042, ox: 0.045, oz: -0.02 },
    { ang: 2.54, lean: 0.11, h: 0.28, w: 0.04, ox: -0.035, oz: -0.03 },
    { ang: 3.82, lean: 0.12, h: 0.22, w: 0.038, ox: -0.04, oz: 0.035 },
    { ang: 5.08, lean: 0.1, h: 0.24, w: 0.04, ox: 0.035, oz: 0.04 },
  ];
  let baseVert = 0;
  for (const b of blades) {
    const ca = Math.cos(b.ang);
    const sa = Math.sin(b.ang);
    const tx = -sa;
    const tz = ca;
    // 5 vertices per curved tapered blade: 2 at root, 2 at mid, 1 at pointed tip
    const hw0 = b.w * 0.5;
    const hw1 = b.w * 0.34;
    const mx = b.ox + ca * b.lean * 0.42;
    const mz = b.oz + sa * b.lean * 0.42;
    const tipX = b.ox + ca * b.lean;
    const tipZ = b.oz + sa * b.lean;
    positions.push(
      b.ox - tx * hw0, 0.0, b.oz - tz * hw0,
      b.ox + tx * hw0, 0.0, b.oz + tz * hw0,
      mx - tx * hw1, b.h * 0.55, mz - tz * hw1,
      mx + tx * hw1, b.h * 0.55, mz + tz * hw1,
      tipX, b.h, tipZ,
    );
    uvs.push(0, 0, 1, 0, 0, 0.55, 1, 0.55, 0.5, 1);
    indices.push(
      baseVert, baseVert + 1, baseVert + 2,
      baseVert + 1, baseVert + 3, baseVert + 2,
      baseVert + 2, baseVert + 3, baseVert + 4,
    );
    baseVert += 5;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/** Delicate meadow wildflower / sampaguita blossom sprig with uv.y bend weight for interactive swaying. */
function buildWildflowerGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const stem = new THREE.CylinderGeometry(0.008, 0.012, 0.16, 4);
  stem.translate(0, 0.08, 0);
  parts.push(stem);
  for (let i = 0; i < 4; i++) {
    const ang = (i / 4) * Math.PI * 2;
    const petal = new THREE.SphereGeometry(0.036, 5, 4);
    petal.scale(1.25, 0.38, 0.72);
    petal.rotateY(ang);
    petal.translate(Math.cos(ang) * 0.036, 0.165, Math.sin(ang) * 0.036);
    parts.push(petal);
  }
  const center = new THREE.SphereGeometry(0.024, 5, 4);
  center.scale(1, 0.65, 1);
  center.translate(0, 0.175, 0);
  parts.push(center);

  const merged = mergeGeometries(parts);
  const pos = merged.getAttribute('position');
  const uvs = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    uvs[i * 2] = 0.5;
    uvs[i * 2 + 1] = THREE.MathUtils.clamp(pos.getY(i) / 0.18, 0, 1);
  }
  merged.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  return merged;
}

function instanced(
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  transforms: { position: [number, number, number]; rotation?: [number, number, number]; scale?: [number, number, number]; color?: string }[],
): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(geometry, material, Math.max(1, transforms.length));
  const dummy = new THREE.Object3D();
  transforms.forEach((t, i) => {
    dummy.position.set(...t.position);
    dummy.rotation.set(...(t.rotation ?? [0, 0, 0]));
    dummy.scale.set(...(t.scale ?? [1, 1, 1]));
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
    if (t.color) mesh.setColorAt(i, new THREE.Color(t.color));
  });
  mesh.count = transforms.length;
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  return mesh;
}

interface BuiltWorld {
  group: THREE.Group;
  seaUniforms: { uTime: { value: number } };
  foliageUniforms: {
    uTime: { value: number };
    uPlayerPos: { value: THREE.Vector3 };
    uPlayerVel: { value: THREE.Vector2 };
    uRipple: { value: THREE.Vector4 };
    uReducedMotion: { value: number };
  }[];
  petals: {
    mesh: THREE.Mesh;
    mat: THREE.MeshBasicMaterial;
    age: number;
    life: number;
    vx: number;
    vy: number;
    vz: number;
    spin: number;
  }[];
  landingRing: {
    mesh: THREE.Mesh;
    mat: THREE.MeshBasicMaterial;
  };
}

function buildWorld(layout: ParkLayout): BuiltWorld {
  const group = new THREE.Group();
  const next = seededRandom(hashString(`world-detail:${layout.trees.length}:${layout.coast[0]?.x.toFixed(2) ?? 0}`));
  const lambert = (color: string, extra: THREE.MeshLambertMaterialParameters = {}) =>
    new THREE.MeshLambertMaterial({ color, ...extra });
  const basic = (color: string, extra: THREE.MeshBasicMaterialParameters = {}) => new THREE.MeshBasicMaterial({ color, ...extra });

  // Procedural textures
  const barkTex = barkTexture();
  const leafTex = foliageTexture();
  const grassTex = grassTexture();
  const stoneTex = stoneTexture();
  const sandTex = sandTexture();

  // Shared PBR materials for realistic trees & textured ground
  const matBark = new THREE.MeshStandardMaterial({
    color: C.bark,
    map: barkTex,
    bumpMap: barkTex,
    bumpScale: 0.065,
    roughness: 0.88,
    metalness: 0.02,
  });
  const matCanopy = new THREE.MeshStandardMaterial({
    color: '#FFFFFF',
    map: leafTex,
    bumpMap: leafTex,
    bumpScale: 0.045,
    roughness: 0.82,
    metalness: 0.02,
  });
  const matGrassGround = new THREE.MeshStandardMaterial({
    color: '#A7BFA3',
    map: grassTex,
    bumpMap: grassTex,
    bumpScale: 0.045,
    roughness: 0.92,
    metalness: 0.01,
  });
  const matStone = new THREE.MeshStandardMaterial({
    color: '#DECBAE',
    map: stoneTex,
    bumpMap: stoneTex,
    bumpScale: 0.038,
    roughness: 0.86,
    metalness: 0.02,
  });
  const matSand = new THREE.MeshStandardMaterial({
    color: C.sand,
    map: sandTex,
    bumpMap: sandTex,
    bumpScale: 0.03,
    roughness: 0.92,
    metalness: 0.01,
  });

  // Sky dome, sun and stars.
  const sunDirection = new THREE.Vector3(-1, 0, -0.12).normalize();
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(600, 32, 16),
    new THREE.ShaderMaterial({
      vertexShader: skyVertex,
      fragmentShader: skyFragment,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        uTop: { value: new THREE.Color(C.skyTop) },
        uMid: { value: new THREE.Color(C.skyMid) },
        uHorizon: { value: new THREE.Color(C.horizon) },
        uGlow: { value: new THREE.Color(C.sunGlow) },
        uSun: { value: sunDirection },
      },
    }),
  );
  sky.renderOrder = -2;
  group.add(sky);

  const sun = new THREE.Mesh(new THREE.CircleGeometry(16, 40), basic(C.sun, { fog: false, transparent: true, opacity: 0.9 }));
  sun.position.copy(sunDirection.clone().multiplyScalar(520)).setY(18);
  sun.lookAt(0, 18, 0);
  sun.renderOrder = -1;
  group.add(sun);

  const starPositions: number[] = [];
  for (let i = 0; i < 260; i++) {
    const theta = next() * Math.PI * 2;
    const y = 0.25 + next() * 0.75;
    const r = Math.sqrt(1 - y * y);
    starPositions.push(Math.cos(theta) * r * 560, y * 560, Math.sin(theta) * r * 560);
  }
  const starGeometry = new THREE.BufferGeometry();
  starGeometry.setAttribute('position', new THREE.Float32BufferAttribute(starPositions, 3));
  group.add(
    new THREE.Points(
      starGeometry,
      new THREE.PointsMaterial({ color: '#FFF3C4', size: 1.6, sizeAttenuation: false, fog: false, transparent: true, opacity: 0.75 }),
    ),
  );

  // Shimmering dusk sea, textured rippled beach, and textured meadow island.
  const seaUniforms = {
    uTime: { value: 0 },
    uDeep: { value: new THREE.Color(C.seaDeep) },
    uShallow: { value: new THREE.Color(C.seaShallow) },
    uSunColor: { value: new THREE.Color(C.sunGlow) },
    uSunDir: { value: sunDirection },
    uFogColor: { value: new THREE.Color(C.skyMid) },
  };
  group.add(
    new THREE.Mesh(
      flat(new THREE.CircleGeometry(900, 64), -0.3),
      new THREE.ShaderMaterial({
        vertexShader: seaVertex,
        fragmentShader: seaFragment,
        uniforms: seaUniforms,
      }),
    ),
  );

  const beach = new THREE.ExtrudeGeometry(shapeOf(layout.beach), { depth: 0.9, bevelEnabled: false });
  beach.rotateX(-Math.PI / 2);
  beach.translate(0, -0.9, 0);
  applyWorldXZUVs(beach, 5.5);
  group.add(new THREE.Mesh(beach, matSand));

  const grassGeo = applyWorldXZUVs(flat(new THREE.ShapeGeometry(shapeOf(layout.coast)), 0.015), 5.5);
  group.add(new THREE.Mesh(grassGeo, matGrassGround));

  // Textured flagstone plaza, stone paths, stepping-stone borders, and benches.
  const { plaza } = layout;
  const plazaGeo = applyWorldXZUVs(flat(new THREE.CircleGeometry(plaza.r, 56), 0.03), 4.2);
  group.add(new THREE.Mesh(plazaGeo, matStone));
  group.add(new THREE.Mesh(flat(new THREE.RingGeometry(plaza.r - 0.2, plaza.r + 0.06, 56), 0.034), lambert(C.plazaLine)));
  group.add(new THREE.Mesh(flat(new THREE.RingGeometry(plaza.r * 0.76, plaza.r * 0.8, 56), 0.035), lambert(C.plazaLine)));
  group.add(new THREE.Mesh(flat(new THREE.CircleGeometry(plaza.r * 0.3, 36), 0.036), lambert(C.plazaInner)));

  const borderStones: { position: [number, number, number]; rotation: [number, number, number]; scale: [number, number, number]; color: string }[] = [];
  const stoneColors = ['#9A8A76', '#867B6B', '#A99780', '#7B7769'];

  for (const path of layout.paths) {
    const dx = path.to.x - path.from.x;
    const dz = path.to.z - path.from.z;
    const length = Math.hypot(dx, dz);
    const pGeo = flat(new THREE.PlaneGeometry(length, path.width), 0.025);
    const uvAttr = pGeo.getAttribute('uv');
    for (let i = 0; i < uvAttr.count; i++) {
      uvAttr.setXY(i, uvAttr.getX(i) * (length / 4.2), uvAttr.getY(i) * (path.width / 4.2));
    }
    const mesh = new THREE.Mesh(pGeo, matStone);
    mesh.position.set((path.from.x + path.to.x) / 2, 0, (path.from.z + path.to.z) / 2);
    mesh.rotation.y = -Math.atan2(dz, dx);
    group.add(mesh);

    // Subtle organic river pebbles bordering each garden path
    const ux = dx / (length || 1);
    const uz = dz / (length || 1);
    const px = -uz;
    const pz = ux;
    const steps = Math.floor(length / 2.2);
    for (let s = 1; s < steps; s++) {
      if (next() < 0.32) continue;
      const distAlong = s * 2.2 + (next() - 0.5) * 0.9;
      const side = next() < 0.5 ? -1 : 1;
      const bx = path.from.x + ux * distAlong + px * side * (path.width * 0.52 + next() * 0.22);
      const bz = path.from.z + uz * distAlong + pz * side * (path.width * 0.52 + next() * 0.22);
      if (!pointInPolygon({ x: bx, z: bz }, layout.coast)) continue;
      const sc = 0.14 + next() * 0.14;
      borderStones.push({
        position: [bx, 0.032, bz],
        rotation: [0, next() * Math.PI * 2, 0],
        scale: [sc * (0.9 + next() * 0.5), sc * 0.36, sc * (0.8 + next() * 0.45)],
        color: stoneColors[Math.floor(next() * stoneColors.length)]!,
      });
    }
  }

  // Mossy garden pebbles nestled organically around tree roots
  for (const t of layout.trees) {
    const pebbleCount = t.lanterns ? 2 : 1;
    for (let k = 0; k < pebbleCount; k++) {
      if (next() < 0.35) continue;
      const ang = next() * Math.PI * 2;
      const r = 0.62 + next() * 0.45;
      const sx = t.x + Math.cos(ang) * r;
      const sz = t.z + Math.sin(ang) * r;
      if (layout.paths.some((p) => distanceToSegment({ x: sx, z: sz }, p) < p.width * 0.55)) continue;
      const sc = 0.12 + next() * 0.15;
      borderStones.push({
        position: [sx, 0.032, sz],
        rotation: [0, next() * Math.PI * 2, 0],
        scale: [sc * 1.2, sc * 0.4, sc * 0.9],
        color: stoneColors[Math.floor(next() * stoneColors.length)]!,
      });
    }
  }
  if (borderStones.length > 0) {
    group.add(
      instanced(
        new THREE.DodecahedronGeometry(1, 1),
        new THREE.MeshStandardMaterial({ color: '#FFFFFF', roughness: 0.9, metalness: 0.02 }),
        borderStones,
      ),
    );
  }

  group.add(
    instanced(
      new THREE.BoxGeometry(1.8, 0.1, 0.5),
      lambert(C.wood),
      layout.benches.map((b) => ({ position: [b.x, 0.45, b.z], rotation: [0, -b.angle + Math.PI / 2, 0] })),
    ),
  );
  group.add(
    instanced(
      new THREE.BoxGeometry(1.6, 0.4, 0.4),
      lambert('#5A3F2E'),
      layout.benches.map((b) => ({ position: [b.x, 0.2, b.z], rotation: [0, -b.angle + Math.PI / 2, 0], scale: [1, 1, 0.5] })),
    ),
  );
  // Two subtle woven seat mats per bench so both seats are easy to spot and tap.
  const seatPads = layout.benches.flatMap((b) =>
    BENCH_SEAT_OFFSETS.map((along) => ({
      position: [b.x + along * Math.sin(b.angle), 0.512, b.z - along * Math.cos(b.angle)] as [number, number, number],
      rotation: [0, -b.angle + Math.PI / 2, 0] as [number, number, number],
    })),
  );
  group.add(instanced(new THREE.BoxGeometry(0.68, 0.028, 0.42), lambert('#9A7B56'), seatPads));

  // The plaza lamp: a tall post with a warm capiz lantern and soft ground light pool.
  const post = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.095, 3.4, 10), matBark);
  post.position.set(0, 1.7, 0);
  group.add(post);
  const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.55, 0.45), basic('#FFE9B8', { fog: false }));
  lamp.position.set(0, 3.55, 0);
  group.add(lamp);
  const lampGlow = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: glowTexture(), color: '#FFE08A', blending: THREE.AdditiveBlending, depthWrite: false, fog: false }),
  );
  lampGlow.scale.set(4.4, 4.4, 1);
  lampGlow.position.set(0, 3.55, 0);
  group.add(lampGlow);
  // Subtle warm lantern light pool cast onto the flagstone plaza center
  const plazaGlowPool = new THREE.Mesh(
    flat(new THREE.CircleGeometry(4.6, 36), 0.042),
    new THREE.MeshBasicMaterial({
      map: glowTexture(),
      color: '#FFD786',
      transparent: true,
      opacity: 0.28,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  group.add(plazaGlowPool);

  // Realistic Acacia / Balete Trees: flared roots, organic bark trunks, spreading forked boughs,
  // arched lantern branches, hanging sampaguita strands, and lush multi-layered smooth canopies.
  const skeletonGeo = buildAcaciaSkeletonGeometry();
  group.add(
    instanced(
      skeletonGeo,
      matBark,
      layout.trees.map((t, i) => {
        const sy = t.height / TREE_REF_HEIGHT;
        const sxz = (0.9 + ((i * 17) % 7) * 0.03) * (0.85 + 0.15 * sy);
        return {
          position: [t.x, 0, t.z],
          rotation: [0, t.rotation, 0],
          scale: [sxz, sy, sxz],
        };
      }),
    ),
  );

  // Multi-layered lush tropical canopy clusters perched on the spreading boughs (high above hanging lanterns)
  const canopyTuftGeo = buildFoliageTuftGeometry();
  const canopyTransforms: {
    position: [number, number, number];
    rotation: [number, number, number];
    scale: [number, number, number];
    color: string;
  }[] = [];
  layout.trees.forEach((t, i) => {
    const baseColor = C.canopies[i % C.canopies.length]!;
    const crownY = t.height * 1.08;
    // Central high dome
    canopyTransforms.push({
      position: [t.x, crownY + t.canopy * 0.24, t.z],
      rotation: [0, t.rotation, 0],
      scale: [t.canopy * 0.86, t.canopy * 0.44, t.canopy * 0.86],
      color: baseColor,
    });
    // 5 outer umbrella clusters perched along the 5 primary boughs so gnarled limbs remain visible below
    const boughAngles = [0.2, 1.48, 2.72, 3.98, 5.22];
    boughAngles.forEach((ba, bi) => {
      const worldAng = ba - t.rotation;
      const spread = t.canopy * (0.58 + ((i + bi) % 3) * 0.08);
      const tuftR = t.canopy * (0.48 + ((i * 3 + bi) % 3) * 0.07);
      canopyTransforms.push({
        position: [
          t.x + Math.cos(worldAng) * spread,
          crownY + ((bi % 2) * 0.18 + 0.04) * t.canopy,
          t.z + Math.sin(worldAng) * spread,
        ],
        rotation: [0, t.rotation + bi * 1.1, 0],
        scale: [tuftR * 1.14, tuftR * 0.56, tuftR * 1.05],
        color: C.canopies[(i + bi + 1) % C.canopies.length]!,
      });
    });
  });
  group.add(instanced(canopyTuftGeo, matCanopy, canopyTransforms));

  // Organic arched wooden branches reaching out to each lantern spot + delicate hanging sampaguita garlands
  const archedBranchGeo = buildArchedBranchGeometry();
  const sampaguitaTransforms: { position: [number, number, number]; rotation: [number, number, number]; scale: [number, number, number] }[] = [];
  group.add(
    instanced(
      archedBranchGeo,
      matBark,
      layout.spots.map((spot, idx) => {
        const tree = layout.trees[spot.tree]!;
        const dx = spot.x - tree.x;
        const dz = spot.z - tree.z;
        const length = Math.hypot(dx, dz);
        const yaw = -Math.atan2(dz, dx);
        // Add delicate hanging sampaguita strands on outer lantern branches (every first spot per tree)
        if (idx < 50) {
          const sx = tree.x + dx * 0.72 + Math.sin(yaw) * 0.16;
          const sz = tree.z + dz * 0.72 + Math.cos(yaw) * 0.16;
          sampaguitaTransforms.push({
            position: [sx, spot.y + 0.84, sz],
            rotation: [0, idx * 0.9, 0],
            scale: [1, 1, 1],
          });
        }
        return {
          position: [tree.x, spot.y + 0.78, tree.z] as [number, number, number],
          rotation: [0, yaw, 0] as [number, number, number],
          scale: [length + 0.08, 1, 1] as [number, number, number],
        };
      }),
    ),
  );
  if (sampaguitaTransforms.length > 0) {
    group.add(
      instanced(
        buildSampaguitaGarlandGeometry(),
        new THREE.MeshStandardMaterial({ color: '#FFFDF7', emissive: '#FFF0C4', emissiveIntensity: 0.24, roughness: 0.45 }),
        sampaguitaTransforms,
      ),
    );
  }

  // Interactive 3D Meadow Grass Clumps & Wildflowers / Sampaguita Sprigs
  const sharedTime = { value: 0 };
  const sharedPlayerPos = { value: new THREE.Vector3(0, 0, 10.5) };
  const sharedPlayerVel = { value: new THREE.Vector2(0, 0) };
  const sharedRipple = { value: new THREE.Vector4(0, 0, 0, 0) };
  const sharedReduced = { value: 0 };
  const fogColor = new THREE.Color(C.skyMid);

  const grassMat = new THREE.ShaderMaterial({
    vertexShader: interactiveFoliageVertex,
    fragmentShader: interactiveFoliageFragment,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: sharedTime,
      uPlayerPos: sharedPlayerPos,
      uPlayerVel: sharedPlayerVel,
      uRipple: sharedRipple,
      uReducedMotion: sharedReduced,
      uBendStrength: { value: 1.0 },
      uRootTint: { value: new THREE.Color('#24432F') },
      uTipTint: { value: new THREE.Color('#669564') },
      uFogColor: { value: fogColor },
      uEmissiveTip: { value: 0.0 },
    },
  });

  const flowerMat = new THREE.ShaderMaterial({
    vertexShader: interactiveFoliageVertex,
    fragmentShader: interactiveFoliageFragment,
    uniforms: {
      uTime: sharedTime,
      uPlayerPos: sharedPlayerPos,
      uPlayerVel: sharedPlayerVel,
      uRipple: sharedRipple,
      uReducedMotion: sharedReduced,
      uBendStrength: { value: 0.82 },
      uRootTint: { value: new THREE.Color('#345A3D') },
      uTipTint: { value: new THREE.Color('#FFFFFF') },
      uFogColor: { value: fogColor },
      uEmissiveTip: { value: 0.22 },
    },
  });

  const canGrowMeadow = (x: number, z: number): boolean => {
    const p = { x, z };
    if (Math.hypot(x, z) < plaza.r + 0.55) return false;
    if (!pointInPolygon(p, layout.coast)) return false;
    if (layout.paths.some((s) => distanceToSegment(p, s) < s.width * 0.5 + 0.35)) return false;
    if (hitsBench(layout, p, 0.35)) return false;
    for (const t of layout.trees) {
      if (Math.hypot(x - t.x, z - t.z) < 0.58) return false;
    }
    return true;
  };

  const grassShades = ['#8AB384', '#7AA678', '#98BF8C', '#6D996F', '#A3C492'];
  const grassTransforms: {
    position: [number, number, number];
    rotation: [number, number, number];
    scale: [number, number, number];
    color: string;
  }[] = [];

  // Lush rings around tree roots & across the entire dusk meadow (~4,200 tufts in 1 draw call)
  for (const t of layout.trees) {
    for (let k = 0; k < 10; k++) {
      const ang = next() * Math.PI * 2;
      const r = 0.65 + next() * 1.35;
      const gx = t.x + Math.cos(ang) * r;
      const gz = t.z + Math.sin(ang) * r;
      if (!canGrowMeadow(gx, gz)) continue;
      const s = 0.85 + next() * 0.65;
      grassTransforms.push({
        position: [gx, 0.015, gz],
        rotation: [0, next() * Math.PI * 2, 0],
        scale: [s, s * (0.9 + next() * 0.45), s],
        color: grassShades[Math.floor(next() * grassShades.length)]!,
      });
    }
  }
  for (let attempt = 0; attempt < 6400 && grassTransforms.length < 4200; attempt++) {
    const r = Math.sqrt(next()) * 48;
    const ang = next() * Math.PI * 2;
    const gx = Math.cos(ang) * r;
    const gz = Math.sin(ang) * r;
    if (!canGrowMeadow(gx, gz)) continue;
    const s = 0.72 + next() * 0.68;
    grassTransforms.push({
      position: [gx, 0.015, gz],
      rotation: [0, next() * Math.PI * 2, 0],
      scale: [s, s * (0.85 + next() * 0.5), s],
      color: grassShades[Math.floor(next() * grassShades.length)]!,
    });
  }
  const grassMesh = instanced(buildGrassClumpGeometry(), grassMat, grassTransforms);
  grassMesh.frustumCulled = false;
  group.add(grassMesh);

  // Wildflowers & sampaguita meadow clusters (~240 sprigs in 1 draw call)
  const flowerColors = ['#FFFDF5', '#FFF8DE', '#F6D36B', '#F4C95D', '#EDE2F5'];
  const flowerTransforms: {
    position: [number, number, number];
    rotation: [number, number, number];
    scale: [number, number, number];
    color: string;
  }[] = [];
  for (let cluster = 0; cluster < 68 && flowerTransforms.length < 240; cluster++) {
    const r = 8.2 + Math.sqrt(next()) * 36;
    const ang = next() * Math.PI * 2;
    const cx = Math.cos(ang) * r;
    const cz = Math.sin(ang) * r;
    if (!canGrowMeadow(cx, cz)) continue;
    const color = flowerColors[cluster % flowerColors.length]!;
    const count = 3 + (cluster % 3);
    for (let k = 0; k < count && flowerTransforms.length < 240; k++) {
      const fx = cx + (next() - 0.5) * 1.1;
      const fz = cz + (next() - 0.5) * 1.1;
      if (!canGrowMeadow(fx, fz)) continue;
      const s = 0.85 + next() * 0.55;
      flowerTransforms.push({
        position: [fx, 0.015, fz],
        rotation: [0, next() * Math.PI * 2, 0],
        scale: [s, s, s],
        color,
      });
    }
  }
  const flowerMesh = instanced(buildWildflowerGeometry(), flowerMat, flowerTransforms);
  flowerMesh.frustumCulled = false;
  group.add(flowerMesh);

  // Interactive footstep fluttering petals & meadow sparks + jump-landing ripple ring
  const petalGeo = new THREE.SphereGeometry(0.036, 5, 4);
  petalGeo.scale(1.3, 0.35, 0.8);
  const petals: BuiltWorld['petals'] = [];
  for (let i = 0; i < 16; i++) {
    const mat = new THREE.MeshBasicMaterial({
      color: i % 3 === 0 ? '#FFE291' : '#FFFDF4',
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(petalGeo, mat);
    mesh.visible = false;
    group.add(mesh);
    petals.push({ mesh, mat, age: 1, life: 1, vx: 0, vy: 0, vz: 0, spin: 0 });
  }
  const landingRingMat = new THREE.MeshBasicMaterial({
    color: '#F8D77E',
    transparent: true,
    opacity: 0,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const landingRingMesh = new THREE.Mesh(flat(new THREE.RingGeometry(0.45, 0.56, 36), 0.052), landingRingMat);
  landingRingMesh.visible = false;
  group.add(landingRingMesh);

  // Bamboo boardwalk on posts, into the mangroves.
  const { boardwalk } = layout;
  const planks: { position: [number, number, number] }[] = [];
  for (let x = boardwalk.from.x; x <= boardwalk.to.x; x += 0.34) planks.push({ position: [x, 0.07, boardwalk.from.z] });
  group.add(instanced(new THREE.BoxGeometry(0.28, 0.08, boardwalk.width), lambert(C.plank), planks));
  const posts: { position: [number, number, number] }[] = [];
  for (let x = boardwalk.from.x + 4; x <= boardwalk.to.x; x += 2.4) {
    for (const side of [-1, 1]) posts.push({ position: [x, 0.25, boardwalk.from.z + (side * boardwalk.width) / 2] });
  }
  group.add(instanced(new THREE.CylinderGeometry(0.05, 0.06, 1.3, 6), lambert(C.wood), posts));
  for (const side of [-1, 1]) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(boardwalk.to.x - boardwalk.from.x - 4, 0.05, 0.05), lambert(C.wood));
    rail.position.set((boardwalk.from.x + 4 + boardwalk.to.x) / 2, 0.85, boardwalk.from.z + (side * boardwalk.width) / 2);
    group.add(rail);
  }

  // Mangroves: smooth lush crowns on curved arched stilt roots in the shallows.
  group.add(
    instanced(
      canopyTuftGeo,
      new THREE.MeshStandardMaterial({ color: C.mangrove, map: leafTex, bumpMap: leafTex, bumpScale: 0.04, roughness: 0.86 }),
      layout.mangroves.map((m, i) => ({
        position: [m.x, 1.7 + (i % 3) * 0.2, m.z],
        rotation: [0, i, 0],
        scale: [1.9 + (i % 4) * 0.25, 0.92, 1.9 + (i % 3) * 0.3],
      })),
    ),
  );
  const mangroveRootGeo = buildTaperedTube(
    [
      new THREE.Vector3(0, 1.15, 0),
      new THREE.Vector3(0.45, 0.65, 0),
      new THREE.Vector3(0.75, -0.35, 0),
    ],
    0.05,
    0.028,
    6,
    5,
  );
  const roots: { position: [number, number, number]; rotation: [number, number, number] }[] = [];
  layout.mangroves.forEach((m, mi) => {
    for (let k = 0; k < 5; k++) {
      const angle = (k / 5) * Math.PI * 2 + mi * 0.4;
      roots.push({ position: [m.x, 0, m.z], rotation: [0, angle, 0] });
    }
  });
  group.add(instanced(mangroveRootGeo, matBark, roots));

  return {
    group,
    seaUniforms,
    foliageUniforms: [
      {
        uTime: sharedTime,
        uPlayerPos: sharedPlayerPos,
        uPlayerVel: sharedPlayerVel,
        uRipple: sharedRipple,
        uReducedMotion: sharedReduced,
      },
    ],
    petals,
    landingRing: { mesh: landingRingMesh, mat: landingRingMat },
  };
}

function dispose(object: THREE.Object3D): void {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  const textures = new Set<THREE.Texture>();
  object.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (mesh.geometry) geometries.add(mesh.geometry);
    const material = mesh.material as THREE.Material | THREE.Material[] | undefined;
    for (const m of Array.isArray(material) ? material : material ? [material] : []) {
      materials.add(m);
      for (const value of Object.values(m)) {
        if (value instanceof THREE.Texture) textures.add(value);
      }
    }
  });
  for (const g of geometries) g.dispose();
  for (const t of textures) t.dispose();
  for (const m of materials) m.dispose();
}

export function World({
  layout,
  controller,
  reducedMotion = false,
}: {
  layout: ParkLayout;
  controller?: ParkController;
  reducedMotion?: boolean;
}) {
  const built = useMemo(() => buildWorld(layout), [layout]);
  const prevPos = useRef({ x: layout.spawn.x, z: layout.spawn.z, ready: false });
  const wasAirborne = useRef(false);
  const rippleState = useRef({ active: false, x: 0, z: 0, age: 0 });
  const petalTimer = useRef(0);
  const petalCursor = useRef(0);

  useEffect(() => () => dispose(built.group), [built]);

  useFrame(({ clock }, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);
    const t = clock.elapsedTime;
    built.seaUniforms.uTime.value = reducedMotion ? 0 : t;

    const u = built.foliageUniforms[0]!;
    u.uTime.value = t;
    u.uReducedMotion.value = reducedMotion ? 1 : 0;

    if (!controller) return;
    const p = controller.player;
    if (!prevPos.current.ready) {
      prevPos.current = { x: p.x, z: p.z, ready: true };
    }
    const vx = dt > 0.0001 ? (p.x - prevPos.current.x) / dt : 0;
    const vz = dt > 0.0001 ? (p.z - prevPos.current.z) / dt : 0;
    prevPos.current.x = p.x;
    prevPos.current.z = p.z;

    u.uPlayerPos.value.set(p.x, p.y, p.z);
    const velAlpha = Math.min(1, dt * 10);
    u.uPlayerVel.value.x += (vx - u.uPlayerVel.value.x) * velAlpha;
    u.uPlayerVel.value.y += (vz - u.uPlayerVel.value.y) * velAlpha;

    const spawnPetal = (originX: number, originZ: number, burstSpeed: number, idxOffset: number) => {
      const slot = built.petals[petalCursor.current % built.petals.length]!;
      petalCursor.current += 1;
      const ang = (petalCursor.current * 2.39996 + idxOffset) % (Math.PI * 2);
      slot.age = 0;
      slot.life = 0.72 + (petalCursor.current % 4) * 0.14;
      slot.mesh.visible = true;
      slot.mesh.position.set(originX + Math.cos(ang) * 0.16, 0.09, originZ + Math.sin(ang) * 0.16);
      slot.vx = Math.cos(ang) * burstSpeed;
      slot.vy = 0.62 + (petalCursor.current % 3) * 0.16;
      slot.vz = Math.sin(ang) * burstSpeed;
      slot.spin = (petalCursor.current % 2 === 0 ? 1 : -1) * 4.5;
    };

    const airborne = !p.seated && p.y > 0.05;
    if (!reducedMotion && wasAirborne.current && !airborne && !p.seated) {
      // Jump landing: trigger an expanding breeze shockwave through grass + petal burst + glow ring
      rippleState.current = { active: true, x: p.x, z: p.z, age: 0 };
      for (let i = 0; i < 6; i++) spawnPetal(p.x, p.z, 1.05, i * 1.05);
    }
    wasAirborne.current = airborne;

    // Gentle fluttering petals & meadow motes kicked up when walking or running across the grass
    if (!reducedMotion && p.walking && !airborne && !p.seated && Math.hypot(p.x, p.z) > layout.plaza.r) {
      petalTimer.current -= dt;
      if (petalTimer.current <= 0) {
        petalTimer.current = p.running ? 0.11 : 0.28;
        spawnPetal(p.x, p.z, p.running ? 0.72 : 0.36, t);
      }
    }

    // Update jump-landing breeze ripple & glowing ground ring
    if (rippleState.current.active) {
      rippleState.current.age += dt;
      const k = rippleState.current.age / 0.75;
      if (k >= 1) {
        rippleState.current.active = false;
        u.uRipple.value.set(0, 0, 0, 0);
        built.landingRing.mesh.visible = false;
      } else {
        const radius = 0.4 + k * 4.8;
        const strength = (1 - k) * (1 - k);
        u.uRipple.value.set(rippleState.current.x, rippleState.current.z, radius, strength);
        built.landingRing.mesh.visible = true;
        built.landingRing.mesh.position.set(rippleState.current.x, 0, rippleState.current.z);
        const ringScale = 0.65 + k * 2.6;
        built.landingRing.mesh.scale.set(ringScale, 1, ringScale);
        built.landingRing.mat.opacity = strength * 0.48;
      }
    }

    // Animate fluttering ground petals
    for (const pt of built.petals) {
      if (pt.age >= pt.life) continue;
      pt.age += dt;
      const k = pt.age / pt.life;
      if (k >= 1) {
        pt.mesh.visible = false;
        pt.mat.opacity = 0;
      } else {
        pt.mesh.position.x += (pt.vx + Math.sin(t * 5 + pt.spin) * 0.22) * dt;
        pt.mesh.position.y += pt.vy * (1 - k * 1.15) * dt;
        pt.mesh.position.z += (pt.vz + Math.cos(t * 4.5 + pt.spin) * 0.22) * dt;
        pt.mesh.rotation.x += pt.spin * dt;
        pt.mesh.rotation.z += pt.spin * 0.7 * dt;
        pt.mat.opacity = Math.sin(k * Math.PI) * 0.85;
      }
    }
  });

  return (
    <>
      <hemisphereLight args={['#74A8B8', '#473D32', 1.38]} />
      <directionalLight args={['#FFCA8E', 1.52]} position={[-80, 32, -12]} />
      <directionalLight args={['#78BFD4', 0.52]} position={[55, 28, 45]} />
      <ambientLight args={['#F3EDE2', 0.24]} />
      <primitive object={built.group} />
    </>
  );
}

/** The gold ripple ring where a click or tap sent the visitor. */
export function WalkMarker({ controller, reducedMotion }: { controller: ParkController; reducedMotion: boolean }) {
  const marker = useMemo(() => {
    const group = new THREE.Group();
    const inner = new THREE.Mesh(
      flat(new THREE.RingGeometry(0.36, 0.48, 40), 0.06),
      new THREE.MeshBasicMaterial({ color: '#F4C95D', transparent: true, opacity: 0.9, fog: false }),
    );
    const outer = new THREE.Mesh(
      flat(new THREE.RingGeometry(0.56, 0.62, 40), 0.058),
      new THREE.MeshBasicMaterial({ color: '#FFE599', transparent: true, opacity: 0.45, fog: false }),
    );
    group.add(inner, outer);
    group.visible = false;
    return { group, inner, outer, outerMat: outer.material as THREE.MeshBasicMaterial };
  }, []);
  useEffect(() => () => dispose(marker.group), [marker]);
  useFrame(({ clock }) => {
    const target = controller.player.target;
    marker.group.visible = target !== null;
    if (target) {
      marker.group.position.set(target.x, 0, target.z);
      const pulse = reducedMotion ? 1 : 1 + Math.sin(clock.elapsedTime * 4) * 0.07;
      marker.inner.scale.set(pulse, 1, pulse);
      const wave = reducedMotion ? 0.5 : (clock.elapsedTime * 1.1) % 1;
      const outerScale = 0.85 + wave * 0.75;
      marker.outer.scale.set(outerScale, 1, outerScale);
      marker.outerMat.opacity = (1 - wave) * 0.55;
    }
  });
  return <primitive object={marker.group} />;
}
