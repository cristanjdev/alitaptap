import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { emptyRig, lampsOf, loadCharacterGlbRig, prepareToDraw, type CharacterFrameState, type CharacterRig } from './character-loader.ts';
import type { CharacterId } from './characters.ts';
import type { ParkController } from './controller.ts';
import { BENCH_SEAT_HEIGHT } from './layout.ts';
import { capizTexture, glowTexture } from './textures.ts';

export type { CharacterFrameState, CharacterRig };

/**
 * Third-person park avatars: 5 stylized Filipino dusk characters built with PBR
 * `MeshPhysicalMaterial` (velvet fur sheen, woven cloth & rattan bump textures, translucent
 * iridescent firefly wings, and HDR emissive capiz lanterns), facing -z so rotation.y matches
 * `player.facing`. Automatically upgrades any character to an external `.glb` model when
 * configured in `/models/characters/manifest.json`.
 */

function makeCanvasTex(size: number, draw: (ctx: CanvasRenderingContext2D, s: number) => void, repeat = 2): THREE.CanvasTexture {
  const cv = document.createElement('canvas');
  cv.width = size;
  cv.height = size;
  draw(cv.getContext('2d')!, size);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeat, repeat);
  return tex;
}

/** Subtle woven cloth / abaca bump texture for cloaks, bandannas, and tunics. */
function makeWeaveBumpTex(): THREE.CanvasTexture {
  return makeCanvasTex(128, (ctx, s) => {
    ctx.fillStyle = '#808080';
    ctx.fillRect(0, 0, s, s);
    for (let y = 0; y < s; y += 8) {
      for (let x = 0; x < s; x += 8) {
        const alt = ((x + y) / 8) % 2 === 0;
        ctx.fillStyle = alt ? '#A8A8A8' : '#5E5E5E';
        ctx.fillRect(x + 1, y + 1, 6, 3);
        ctx.fillStyle = alt ? '#666666' : '#9C9C9C';
        ctx.fillRect(x + 1, y + 4, 6, 3);
      }
    }
  }, 4);
}

/** Woven rattan diagonal pattern for the Philippine salakot conical hat. */
function makeRattanTex(): THREE.CanvasTexture {
  return makeCanvasTex(128, (ctx, s) => {
    ctx.fillStyle = '#D7B780';
    ctx.fillRect(0, 0, s, s);
    ctx.strokeStyle = '#9D7B47';
    ctx.lineWidth = 2.5;
    for (let i = -s; i < s * 2; i += 10) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i + s, s);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(i + s, 0);
      ctx.lineTo(i, s);
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(255, 244, 214, 0.25)';
    ctx.lineWidth = 1;
    for (let i = 0; i < s; i += 10) {
      ctx.beginPath();
      ctx.moveTo(0, i);
      ctx.lineTo(s, i);
      ctx.stroke();
    }
  }, 3);
}

/** Delicate golden-veined translucent firefly wing texture for the Diwata Firefly Spirit. */
function makeWingVeinTex(): THREE.CanvasTexture {
  const cv = document.createElement('canvas');
  cv.width = 256;
  cv.height = 256;
  const ctx = cv.getContext('2d')!;
  const grad = ctx.createRadialGradient(128, 128, 12, 128, 128, 124);
  grad.addColorStop(0, 'rgba(255, 244, 200, 0.92)');
  grad.addColorStop(0.55, 'rgba(255, 224, 138, 0.56)');
  grad.addColorStop(1, 'rgba(244, 198, 92, 0.22)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);

  ctx.strokeStyle = 'rgba(255, 232, 152, 0.82)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(128, 240);
  ctx.quadraticCurveTo(124, 120, 128, 14);
  ctx.stroke();

  ctx.lineWidth = 1.8;
  for (let i = 0; i < 6; i++) {
    const y = 45 + i * 32;
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(128, y);
      ctx.quadraticCurveTo(128 + s * 46, y - 16, 128 + s * (75 + (i % 2) * 18), y - 28);
      ctx.stroke();
    }
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Natural banana-leaf rib texture for Little Tala's tropical leaf hat. */
function makeLeafHatTex(): THREE.CanvasTexture {
  return makeCanvasTex(128, (ctx, s) => {
    ctx.fillStyle = '#4B7855';
    ctx.fillRect(0, 0, s, s);
    for (let x = 0; x < s; x += 16) {
      ctx.fillStyle = x % 32 === 0 ? 'rgba(98, 148, 96, 0.34)' : 'rgba(38, 66, 46, 0.28)';
      ctx.fillRect(x, 0, 7, s);
    }
    ctx.strokeStyle = 'rgba(130, 178, 118, 0.35)';
    ctx.lineWidth = 1.5;
    for (let y = 0; y < s; y += 8) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(s, y + 5);
      ctx.stroke();
    }
  }, 2);
}

const pbr = (color: string, extra: THREE.MeshPhysicalMaterialParameters = {}) =>
  new THREE.MeshPhysicalMaterial({
    color,
    roughness: 0.78,
    metalness: 0.02,
    envMapIntensity: 1.0,
    ...extra,
  });

const furMat = (color: string, sheenColor = '#FFF3DC') =>
  pbr(color, {
    roughness: 0.84,
    sheen: 0.48,
    sheenRoughness: 0.72,
    sheenColor: new THREE.Color(sheenColor),
  });

const clothMat = (color: string, bumpMap: THREE.Texture, sheenColor = '#FFF5E0') =>
  pbr(color, {
    roughness: 0.86,
    sheen: 0.62,
    sheenRoughness: 0.78,
    sheenColor: new THREE.Color(sheenColor),
    bumpMap,
    bumpScale: 0.014,
  });

const glossEyeMat = (color = '#201712') =>
  pbr(color, {
    roughness: 0.1,
    metalness: 0.05,
    clearcoat: 1.0,
    clearcoatRoughness: 0.08,
    envMapIntensity: 1.4,
  });

const brassMat = (color = '#F4C95D', emissiveIntensity = 0.28) =>
  pbr(color, {
    roughness: 0.24,
    metalness: 0.88,
    clearcoat: 0.35,
    emissive: new THREE.Color('#FFD27A'),
    emissiveIntensity,
    envMapIntensity: 1.35,
  });

/**
 * The place in a swing whose speed changes, such as a tail that wags faster on the run. It moves on
 * a little each frame; time × speed would leap through many swings whenever the speed changes.
 */
function makeSwing(): (dt: number | undefined, speed: number) => number {
  let phase = 0;
  return (dt = 0, speed) => (phase += dt * speed);
}

function enableShadows(root: THREE.Object3D, skip?: THREE.Object3D): void {
  root.traverse((child) => {
    if (child === skip) return;
    if (child instanceof THREE.Mesh) {
      child.castShadow = true;
      child.receiveShadow = true;
    }
  });
}

function makeShadow(): { shadow: THREE.Mesh; shadowMat: THREE.MeshBasicMaterial } {
  const geo = new THREE.CircleGeometry(0.42, 24);
  geo.rotateX(-Math.PI / 2);
  const shadowMat = new THREE.MeshBasicMaterial({ color: '#0B222B', transparent: true, opacity: 0.34, depthWrite: false });
  const shadow = new THREE.Mesh(geo, shadowMat);
  shadow.position.y = 0.045;
  return { shadow, shadowMat };
}

function makeGlowSprite(glowMap: THREE.Texture, color: string, scale: number, opacity = 0.9): THREE.Sprite {
  const sp = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: glowMap,
      color,
      transparent: true,
      opacity,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
    }),
  );
  sp.scale.set(scale, scale, 1);
  return sp;
}

function makeMiniLantern(glowMap: THREE.Texture, s = 1, withLight = true): { group: THREE.Group; glow: THREE.Sprite } {
  const group = new THREE.Group();
  const cord = new THREE.Mesh(
    new THREE.CylinderGeometry(0.008 * s, 0.008 * s, 0.13 * s, 6),
    pbr('#E9D9B5', { roughness: 0.88 }),
  );
  cord.position.y = -0.065 * s;
  const capMat = pbr('#5E3E26', { roughness: 0.62, metalness: 0.06 });
  const capGeo = new THREE.BoxGeometry(0.175 * s, 0.03 * s, 0.175 * s);
  const topCap = new THREE.Mesh(capGeo, capMat);
  topCap.position.y = -0.13 * s;
  const bottomCap = new THREE.Mesh(capGeo, capMat);
  bottomCap.position.y = -0.32 * s;
  // Warm glowing capiz panes. No `transmission`: it makes three.js draw the whole park twice.
  const body = new THREE.Mesh(
    new THREE.BoxGeometry(0.15 * s, 0.18 * s, 0.15 * s),
    new THREE.MeshPhysicalMaterial({
      map: capizTexture(),
      color: '#FFF2CC',
      emissive: new THREE.Color('#FFD27A'),
      emissiveIntensity: 2.35,
      roughness: 0.25,
      metalness: 0.02,
      fog: false,
    }),
  );
  body.position.y = -0.225 * s;
  const glow = makeGlowSprite(glowMap, '#FFD27A', 0.78 * s, 0.65);
  glow.position.y = -0.225 * s;
  group.add(cord, topCap, bottomCap, body, glow);
  if (withLight) {
    const light = new THREE.PointLight('#FFD27A', 2.6, 7.5, 2);
    light.position.set(0, -0.22 * s, -0.04);
    group.add(light);
  }
  return { group, glow };
}

function makeDispose(root: THREE.Group): () => void {
  return () => {
    const geometries = new Set<THREE.BufferGeometry>();
    const materials = new Set<THREE.Material>();
    const textures = new Set<THREE.Texture>();
    root.traverse((child) => {
      const obj = child as THREE.Mesh | THREE.Sprite;
      if ('geometry' in obj && obj.geometry) geometries.add(obj.geometry);
      const material = obj.material as THREE.Material | THREE.Material[] | undefined;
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
  };
}

/** 01 · Alitaptap Spirit Cat: Puspin matching the 4B logo, curling into a loaf on benches. */
function buildSpiritCat(): CharacterRig {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  const { shadow, shadowMat } = makeShadow();
  root.add(shadow);

  const glowMap = glowTexture();
  const weaveBump = makeWeaveBumpTex();
  const fur = furMat('#F3EDE2', '#FFF7E8');
  const furShade = furMat('#E4D7C0', '#F7EAD2');
  const innerEar = pbr('#E8A690', { roughness: 0.72 });
  const scarfMat = clothMat('#D96F2C', weaveBump, '#FFBE86');
  const eyeMat = glossEyeMat('#221814');

  const torso = new THREE.Mesh(new THREE.SphereGeometry(0.24, 22, 16), fur);
  torso.scale.set(1.02, 0.86, 1.38);
  torso.position.set(0, 0.36, 0.02);
  body.add(torso);

  const chest = new THREE.Mesh(new THREE.SphereGeometry(0.17, 18, 14), furShade);
  chest.position.set(0, 0.35, -0.2);
  body.add(chest);

  const scarf = new THREE.Mesh(new THREE.TorusGeometry(0.165, 0.044, 12, 24), scarfMat);
  scarf.rotation.x = Math.PI / 2 + 0.25;
  scarf.position.set(0, 0.47, -0.18);
  body.add(scarf);
  const bell = new THREE.Mesh(new THREE.SphereGeometry(0.042, 14, 12), brassMat('#F4C95D', 0.35));
  bell.position.set(0, 0.42, -0.34);
  body.add(bell);

  const head = new THREE.Group();
  head.position.set(0, 0.6, -0.26);
  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.21, 22, 18), fur);
  skull.scale.set(1.08, 0.94, 0.96);
  head.add(skull);

  const ears: THREE.Group[] = [];
  for (const s of [-1, 1]) {
    const earPivot = new THREE.Group();
    earPivot.position.set(s * 0.13, 0.14, -0.01);
    const ear = new THREE.Mesh(new THREE.ConeGeometry(0.082, 0.17, 12), fur);
    ear.position.set(0, 0.05, 0);
    ear.rotation.z = -s * 0.22;
    const earIn = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.1, 10), innerEar);
    earIn.position.set(0, 0.035, -0.022);
    earIn.rotation.z = -s * 0.22;
    earPivot.add(ear, earIn);
    ears.push(earPivot);
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.028, 12, 12), eyeMat);
    eye.position.set(s * 0.085, 0.02, -0.185);
    const blush = new THREE.Mesh(new THREE.SphereGeometry(0.028, 10, 8), innerEar);
    blush.scale.set(1.1, 0.55, 0.4);
    blush.position.set(s * 0.125, -0.03, -0.16);
    head.add(earPivot, eye, blush);
  }
  const nose = new THREE.Mesh(new THREE.SphereGeometry(0.022, 10, 8), innerEar);
  nose.position.set(0, -0.025, -0.205);
  head.add(nose);
  body.add(head);

  const paws: THREE.Group[] = [];
  const pawGeo = new THREE.CylinderGeometry(0.055, 0.048, 0.2, 12);
  const footGeo = new THREE.SphereGeometry(0.056, 12, 10);
  for (const [x, y, z] of [[-0.12, 0.2, -0.18], [0.12, 0.2, -0.18], [-0.13, 0.2, 0.18], [0.13, 0.2, 0.18]] as const) {
    const p = new THREE.Group();
    p.position.set(x, y, z);
    const leg = new THREE.Mesh(pawGeo, fur);
    leg.position.y = -0.1;
    const foot = new THREE.Mesh(footGeo, furShade);
    foot.scale.set(1, 0.65, 1.25);
    foot.position.set(0, -0.19, -0.02);
    p.add(leg, foot);
    body.add(p);
    paws.push(p);
  }

  // Signature 4B curled-up tail with HDR luminous firefly tip.
  const tailPivot = new THREE.Group();
  tailPivot.position.set(0, 0.36, 0.31);
  const tailCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(0, 0.06, 0.22),
    new THREE.Vector3(0, 0.28, 0.3),
    new THREE.Vector3(0, 0.44, 0.18),
    new THREE.Vector3(0, 0.41, 0.08),
  ]);
  const tailMesh = new THREE.Mesh(new THREE.TubeGeometry(tailCurve, 20, 0.046, 10, false), fur);
  const tailTip = new THREE.Mesh(
    new THREE.SphereGeometry(0.048, 12, 10),
    pbr('#FFF6D6', { emissive: new THREE.Color('#FFD97A'), emissiveIntensity: 2.5, roughness: 0.2, fog: false }),
  );
  tailTip.position.set(0, 0.41, 0.08);
  const tailGlow = makeGlowSprite(glowMap, '#FFD27A', 0.36, 0.72);
  tailGlow.position.set(0, 0.41, 0.08);
  tailPivot.add(tailMesh, tailTip, tailGlow);
  body.add(tailPivot);

  // Floating 4B golden firefly star + warm dusk light above the cat.
  const starCore = new THREE.Mesh(
    new THREE.SphereGeometry(0.032, 10, 8),
    pbr('#FFF8DE', { emissive: new THREE.Color('#FFE082'), emissiveIntensity: 3.0, roughness: 0.15, fog: false }),
  );
  const star = makeGlowSprite(glowMap, '#FFF3C4', 0.4, 0.82);
  star.position.set(0, 1.02, -0.05);
  starCore.position.copy(star.position);
  const light = new THREE.PointLight('#FFD27A', 2.6, 8, 2);
  light.position.set(0, 0.95, -0.15);
  root.add(starCore, star, light);
  enableShadows(body);

  const wag = makeSwing();

  return {
    root,
    shadow,
    shadowMat,
    animate({ t, dt, y, vy, stride, run, walkPhase, air, sit, landDip, reducedMotion }) {
      const jumpTilt = THREE.MathUtils.clamp(vy / 5.4, -1, 1);
      const bobAmp = THREE.MathUtils.lerp(0.045, 0.115, run);
      const bob = reducedMotion ? 0 : Math.abs(Math.sin(walkPhase)) * bobAmp * stride;
      const breathe = reducedMotion ? 0 : Math.sin(t * 2.1) * 0.012 * (1 - stride);

      // Stand on ground, or curl into the 4B loaf right on top of the bench!
      const standY = y + (bob + breathe) * (1 - air) - landDip;
      const sitY = BENCH_SEAT_HEIGHT - 0.15 + breathe * 0.5;
      body.position.y = THREE.MathUtils.lerp(standY, sitY, sit);

      // Feline bounding pitch while sprinting: lean forward and rock rhythmically with each bound.
      const gallopPitch = reducedMotion ? 0 : (-0.11 + Math.cos(walkPhase) * 0.18) * run * stride;
      const groundPitch = gallopPitch * (1 - air);
      body.rotation.x = THREE.MathUtils.lerp(groundPitch - jumpTilt * 0.16 * air, 0, sit);

      const stretch = reducedMotion ? 0 : Math.sin(walkPhase) * 0.07 * run * stride;
      torso.scale.set(
        THREE.MathUtils.lerp(1.02 - 0.04 * run, 1.16, sit),
        THREE.MathUtils.lerp(0.86 - 0.06 * run, 0.78, sit),
        THREE.MathUtils.lerp(1.38 + 0.14 * run + stretch, 1.46, sit),
      );
      head.position.y = THREE.MathUtils.lerp(0.6 - 0.045 * run, 0.51, sit);
      head.position.z = THREE.MathUtils.lerp(-0.26 - 0.06 * run, -0.26, sit);
      head.rotation.x = THREE.MathUtils.lerp(-body.rotation.x * 0.75 - jumpTilt * 0.12 * air, 0.14, sit);
      head.rotation.y = reducedMotion ? 0 : Math.sin(t * 1.3) * 0.09 * (1 - stride);
      for (const ear of ears) {
        ear.rotation.x = reducedMotion ? 0 : (0.32 + Math.sin(walkPhase) * 0.08) * run * (1 - sit);
      }

      paws.forEach((p, idx) => {
        // Walk uses a diagonal trot; running blends into a feline bounding gallop (front pair vs hind pair).
        const walkP = idx === 0 || idx === 3 ? walkPhase : walkPhase + Math.PI;
        const gallopP = (idx < 2 ? walkPhase : walkPhase + Math.PI) + (idx % 2 === 1 ? 0.28 : 0);
        const walkRot = reducedMotion ? 0 : Math.sin(walkP) * 0.55 * stride;
        const gallopRot = reducedMotion ? 0 : Math.sin(gallopP) * 1.08 * stride;
        const moveRot = THREE.MathUtils.lerp(walkRot, gallopRot, run);
        const airRot = idx < 2 ? -0.52 - jumpTilt * 0.12 : 0.52 + jumpTilt * 0.12;
        const standRot = THREE.MathUtils.lerp(moveRot, airRot, air);
        p.rotation.x = THREE.MathUtils.lerp(standRot, idx < 2 ? 1.35 : -1.35, sit);
        p.scale.y = THREE.MathUtils.lerp(1, 0.32, sit);
      });

      tailPivot.rotation.z = reducedMotion ? 0 : Math.sin(wag(dt, 2.2 + stride * 2.4 + run * 2.4)) * (0.1 + 0.16 * stride);
      tailPivot.rotation.x = THREE.MathUtils.lerp(-0.48 * run * (1 - air * 0.4), -0.16, sit);

      const starY = THREE.MathUtils.lerp(1.02 + y * 0.88 - 0.08 * run, BENCH_SEAT_HEIGHT + 0.72, sit);
      star.position.set(
        reducedMotion ? 0 : Math.sin(t * 1.2) * 0.08,
        starY + (reducedMotion ? 0 : Math.sin(t * 2.3) * 0.06),
        -0.05 + 0.24 * run * (1 - sit),
      );
      starCore.position.copy(star.position);
      light.position.copy(star.position);
      const sc = reducedMotion ? 0.42 : 0.38 + 0.07 * run + Math.sin(t * 3.2) * 0.06;
      star.scale.set(sc, sc, 1);
    },
    dispose: makeDispose(root),
  };
}

/** 02 · Bantay the Lantern Aspin: loyal island dog with teal bandanna and collar capiz lantern. */
function buildAspin(): CharacterRig {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  const { shadow, shadowMat } = makeShadow();
  root.add(shadow);

  const glowMap = glowTexture();
  const weaveBump = makeWeaveBumpTex();
  const coat = furMat('#DCAA72', '#F8DFC0');
  const earDark = furMat('#B57F4B', '#E3BA91');
  const cream = furMat('#F5ECDC', '#FFF9EE');
  const teal = clothMat('#154759', weaveBump, '#63A8BD');
  const noseMat = glossEyeMat('#201712');

  const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.2, 0.56, 18), coat);
  torso.rotation.x = Math.PI / 2;
  torso.position.set(0, 0.44, 0.02);
  body.add(torso);
  const chest = new THREE.Mesh(new THREE.SphereGeometry(0.2, 18, 14), cream);
  chest.position.set(0, 0.44, -0.22);
  body.add(chest);
  const rump = new THREE.Mesh(new THREE.SphereGeometry(0.19, 18, 14), coat);
  rump.position.set(0, 0.45, 0.26);
  body.add(rump);

  const bandanna = new THREE.Mesh(new THREE.ConeGeometry(0.21, 0.24, 14), teal);
  bandanna.rotation.x = Math.PI + 0.35;
  bandanna.position.set(0, 0.48, -0.28);
  body.add(bandanna);

  const lanternPivot = new THREE.Group();
  lanternPivot.position.set(0, 0.42, -0.38);
  const { group: miniLantern, glow: lanternGlow } = makeMiniLantern(glowMap, 0.68, true);
  lanternPivot.add(miniLantern);
  body.add(lanternPivot);

  const head = new THREE.Group();
  head.position.set(0, 0.72, -0.3);
  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.185, 22, 18), coat);
  const snout = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.11, 0.2), cream);
  snout.position.set(0, -0.04, -0.18);
  const nose = new THREE.Mesh(new THREE.SphereGeometry(0.034, 12, 10), noseMat);
  nose.position.set(0, -0.005, -0.28);
  head.add(skull, snout, nose);

  const ears: THREE.Group[] = [];
  for (const s of [-1, 1]) {
    const earBase = new THREE.Group();
    earBase.position.set(s * 0.13, 0.14, -0.02);
    const earUp = new THREE.Mesh(new THREE.ConeGeometry(0.068, 0.16, 10), coat);
    earUp.rotation.z = -s * 0.28;
    const earTip = new THREE.Mesh(new THREE.ConeGeometry(0.052, 0.11, 10), earDark);
    earTip.position.set(s * 0.04, 0.06, -0.04);
    earTip.rotation.set(-0.95, 0, -s * 0.45);
    earBase.add(earUp, earTip);
    ears.push(earBase);
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.026, 12, 10), noseMat);
    eye.position.set(s * 0.075, 0.035, -0.165);
    head.add(earBase, eye);
  }
  body.add(head);

  const legs: THREE.Group[] = [];
  const legGeo = new THREE.CylinderGeometry(0.054, 0.045, 0.34, 12);
  const pawGeo = new THREE.SphereGeometry(0.052, 12, 10);
  for (const [x, z] of [[-0.11, -0.19], [0.11, -0.19], [-0.11, 0.22], [0.11, 0.22]] as const) {
    const l = new THREE.Group();
    l.position.set(x, 0.36, z);
    const limb = new THREE.Mesh(legGeo, coat);
    limb.position.y = -0.17;
    const paw = new THREE.Mesh(pawGeo, cream);
    paw.scale.set(1, 0.65, 1.3);
    paw.position.set(0, -0.33, -0.025);
    l.add(limb, paw);
    body.add(l);
    legs.push(l);
  }

  const tailPivot = new THREE.Group();
  tailPivot.position.set(0, 0.5, 0.38);
  const tCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(0, 0.14, 0.18),
    new THREE.Vector3(0, 0.34, 0.16),
  ]);
  tailPivot.add(new THREE.Mesh(new THREE.TubeGeometry(tCurve, 16, 0.04, 10, false), coat));
  body.add(tailPivot);

  const firefly = makeGlowSprite(glowMap, '#FFF3C4', 0.28, 0.9);
  root.add(firefly);
  enableShadows(body);

  const wag = makeSwing();

  return {
    root,
    shadow,
    shadowMat,
    animate({ t, dt, y, vy, stride, run, walkPhase, air, sit, landDip, reducedMotion }) {
      const jumpTilt = THREE.MathUtils.clamp(vy / 5.4, -1, 1);
      const bobAmp = THREE.MathUtils.lerp(0.048, 0.125, run);
      const bob = reducedMotion ? 0 : Math.abs(Math.sin(walkPhase)) * bobAmp * stride;
      const breathe = reducedMotion ? 0 : Math.sin(t * 2.1) * 0.01 * (1 - stride);

      const standY = y + (bob + breathe) * (1 - air) - landDip;
      const sitY = BENCH_SEAT_HEIGHT - 0.1 + breathe * 0.5;
      body.position.y = THREE.MathUtils.lerp(standY, sitY, sit);

      const gallopPitch = reducedMotion ? 0 : (-0.09 + Math.cos(walkPhase) * 0.19) * run * stride;
      body.rotation.x = THREE.MathUtils.lerp(gallopPitch * (1 - air) - jumpTilt * 0.18 * air, 0.42, sit);
      head.position.z = THREE.MathUtils.lerp(-0.3 - 0.05 * run, -0.3, sit);
      head.rotation.x = THREE.MathUtils.lerp(-body.rotation.x * 0.72, -0.4, sit);
      head.rotation.y = reducedMotion ? 0 : Math.sin(t * 1.4) * 0.1 * (1 - stride);
      for (const ear of ears) {
        ear.rotation.x = reducedMotion ? 0 : (0.34 + Math.sin(walkPhase - 0.4) * 0.16) * run * (1 - sit);
      }

      legs.forEach((l, idx) => {
        const walkP = idx === 0 || idx === 3 ? walkPhase : walkPhase + Math.PI;
        const gallopP = (idx < 2 ? walkPhase : walkPhase + Math.PI) + (idx % 2 === 1 ? 0.25 : 0);
        const walkRot = reducedMotion ? 0 : Math.sin(walkP) * 0.58 * stride;
        const gallopRot = reducedMotion ? 0 : Math.sin(gallopP) * 1.12 * stride;
        const moveRot = THREE.MathUtils.lerp(walkRot, gallopRot, run);
        const airRot = idx < 2 ? -0.58 : 0.58;
        const standRot = THREE.MathUtils.lerp(moveRot, airRot, air);
        l.rotation.x = THREE.MathUtils.lerp(standRot, idx < 2 ? -0.4 : 1.0, sit);
      });

      tailPivot.rotation.z = reducedMotion ? 0 : Math.sin(wag(dt, 6.2 + stride * 2.4 + run * 2.6)) * (0.38 + 0.14 * run);
      tailPivot.rotation.x = THREE.MathUtils.lerp(-0.42 * run, 0, sit);
      const sway = reducedMotion ? 0 : Math.sin(t * 3.6 + walkPhase * 0.5) * (0.04 + 0.1 * stride + 0.14 * run);
      lanternPivot.rotation.x = -body.rotation.x + sway + 0.22 * run * (1 - sit);
      const pulse = reducedMotion ? 0.54 : 0.52 + 0.06 * Math.sin(t * 3.1);
      lanternGlow.scale.set(pulse, pulse, 1);

      firefly.position.set(
        0.34 + (reducedMotion ? 0 : Math.sin(t * 1.3) * 0.09),
        THREE.MathUtils.lerp(1.02 + y * 0.85, BENCH_SEAT_HEIGHT + 0.88, sit) + (reducedMotion ? 0 : Math.sin(t * 1.9) * 0.07),
        -0.18 + 0.28 * run * (1 - sit) + (reducedMotion ? 0 : Math.cos(t * 1.1) * 0.09),
      );
    },
    dispose: makeDispose(root),
  };
}

/** 03 · Lantern Keeper & Shoulder Puspin: cloaked dusk traveler with bamboo lantern staff. */
function buildLanternKeeper(): CharacterRig {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  const { shadow, shadowMat } = makeShadow();
  root.add(shadow);

  const glowMap = glowTexture();
  const weaveBump = makeWeaveBumpTex();
  const rattanTex = makeRattanTex();
  const capeMat = clothMat('#1C586C', weaveBump, '#7CC4D6');
  const trimMat = brassMat('#F4C95D', 0.22);
  const scarfMat = clothMat('#D96F2C', weaveBump, '#FFBE86');
  const tunicMat = furMat('#F3EDE2', '#FFF9EE');
  const skinMat = pbr('#D9A782', { roughness: 0.64, sheen: 0.22, sheenColor: new THREE.Color('#FFE0C8') });
  const pantMat = clothMat('#3E3028', weaveBump, '#6E5A4C');
  const bootMat = pbr('#523B2D', { roughness: 0.52, clearcoat: 0.18 });
  const hairMat = pbr('#261C17', { roughness: 0.58, sheen: 0.25, sheenColor: new THREE.Color('#6A5448') });
  const eyeMat = glossEyeMat('#201712');
  const cheekMat = pbr('#E69B84', { roughness: 0.72 });
  const hatMat = pbr('#DFC28C', { map: rattanTex, bumpMap: rattanTex, bumpScale: 0.022, roughness: 0.88 });
  const staffMat = pbr('#9A7548', { roughness: 0.66, clearcoat: 0.12 });

  const thighGeo = new THREE.CylinderGeometry(0.072, 0.064, 0.21, 12);
  const shinGeo = new THREE.CylinderGeometry(0.062, 0.054, 0.2, 12);
  const bootGeo = new THREE.BoxGeometry(0.115, 0.08, 0.19);
  const makeLeg = (x: number) => {
    const hip = new THREE.Group();
    hip.position.set(x, 0.44, 0);
    const thigh = new THREE.Mesh(thighGeo, pantMat);
    thigh.position.y = -0.105;
    const knee = new THREE.Group();
    knee.position.y = -0.21;
    const shin = new THREE.Mesh(shinGeo, pantMat);
    shin.position.y = -0.1;
    const boot = new THREE.Mesh(bootGeo, bootMat);
    boot.position.set(0, -0.185, -0.03);
    knee.add(shin, boot);
    hip.add(thigh, knee);
    body.add(hip);
    return { hip, knee };
  };
  const left = makeLeg(-0.1);
  const right = makeLeg(0.1);

  const poncho = new THREE.Mesh(new THREE.ConeGeometry(0.36, 0.62, 24), capeMat);
  poncho.position.y = 0.74;
  body.add(poncho);
  const hem = new THREE.Mesh(new THREE.TorusGeometry(0.35, 0.022, 10, 28), trimMat);
  hem.rotation.x = Math.PI / 2;
  hem.position.y = 0.44;
  body.add(hem);
  const scarf = new THREE.Mesh(new THREE.TorusGeometry(0.155, 0.044, 12, 22), scarfMat);
  scarf.rotation.x = Math.PI / 2;
  scarf.position.y = 1.01;
  body.add(scarf);

  // Tiny loafing Puspin cat perched on the left shoulder.
  const shoulderCat = new THREE.Group();
  shoulderCat.position.set(-0.24, 0.99, 0.02);
  const sBody = new THREE.Mesh(new THREE.SphereGeometry(0.085, 14, 12), tunicMat);
  sBody.scale.set(0.95, 0.78, 1.3);
  const sHead = new THREE.Mesh(new THREE.SphereGeometry(0.068, 14, 12), tunicMat);
  sHead.position.set(0, 0.075, -0.075);
  for (const s of [-1, 1]) {
    const e = new THREE.Mesh(new THREE.ConeGeometry(0.026, 0.055, 8), tunicMat);
    e.position.set(s * 0.04, 0.13, -0.075);
    shoulderCat.add(e);
  }
  shoulderCat.add(sBody, sHead);
  body.add(shoulderCat);

  // Head + face (hair tilted back so face stays clearly visible) + wide woven salakot.
  const head = new THREE.Group();
  head.position.y = 1.17;
  head.add(new THREE.Mesh(new THREE.SphereGeometry(0.17, 22, 18), skinMat));
  const hair = new THREE.Mesh(new THREE.SphereGeometry(0.18, 18, 14, 0, Math.PI * 2, 0, Math.PI * 0.58), hairMat);
  hair.rotation.x = 0.48;
  head.add(hair);
  for (const s of [-1, 1]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.022, 10, 10), eyeMat);
    eye.position.set(s * 0.058, 0.006, -0.158);
    const cheek = new THREE.Mesh(new THREE.SphereGeometry(0.023, 10, 8), cheekMat);
    cheek.scale.set(1.1, 0.6, 0.4);
    cheek.position.set(s * 0.095, -0.032, -0.14);
    head.add(eye, cheek);
  }
  const hat = new THREE.Group();
  hat.position.set(0, 0.12, 0.01);
  hat.rotation.x = -0.08;
  hat.add(new THREE.Mesh(new THREE.ConeGeometry(0.42, 0.15, 28), hatMat));
  const hatPin = new THREE.Mesh(new THREE.SphereGeometry(0.034, 12, 10), brassMat('#F4C95D', 0.42));
  hatPin.position.y = 0.09;
  hat.add(hatPin);
  head.add(hat);
  body.add(head);

  // Bamboo lantern staff held in right hand.
  const staffArm = new THREE.Group();
  staffArm.position.set(0.32, 0.9, -0.08);
  const staff = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.024, 1.38, 12), staffMat);
  staff.position.y = -0.12;
  const crook = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.035, 0.24), staffMat);
  crook.position.set(0, 0.56, -0.11);
  const lanternPivot = new THREE.Group();
  lanternPivot.position.set(0, 0.54, -0.22);
  const { group: miniLantern, glow: lanternGlow } = makeMiniLantern(glowMap, 0.95, true);
  lanternPivot.add(miniLantern);
  staffArm.add(staff, crook, lanternPivot);
  body.add(staffArm);

  const firefly = makeGlowSprite(glowMap, '#FFF3C4', 0.26, 0.9);
  root.add(firefly);
  enableShadows(body);

  return {
    root,
    shadow,
    shadowMat,
    animate({ t, y, vy, stride, run, walkPhase, air, sit, landDip, reducedMotion }) {
      const jumpTilt = THREE.MathUtils.clamp(vy / 5.4, -1, 1);
      const swingAmp = THREE.MathUtils.lerp(0.46, 0.96, run);
      const swing = reducedMotion ? 0 : Math.sin(walkPhase) * swingAmp * stride;
      const bobAmp = THREE.MathUtils.lerp(0.042, 0.095, run);
      const bob = reducedMotion ? 0 : Math.abs(Math.sin(walkPhase)) * bobAmp * stride;
      const breathe = reducedMotion ? 0 : Math.sin(t * 2.1) * 0.012 * (1 - stride);

      const standY = y + (bob + breathe) * (1 - air) - landDip;
      const sitY = 0.13 + breathe * 0.6;
      body.position.y = THREE.MathUtils.lerp(standY, sitY, sit);
      body.rotation.x = THREE.MathUtils.lerp(-0.22 * run * stride * (1 - air), 0, sit);
      head.rotation.x = THREE.MathUtils.lerp(-body.rotation.x * 0.65, 0, sit);

      // Bend knees dynamically on the recovery phase when running.
      const leftKneeRun = reducedMotion ? 0 : Math.max(0, -Math.cos(walkPhase)) * -0.95 * run * stride;
      const rightKneeRun = reducedMotion ? 0 : Math.max(0, Math.cos(walkPhase)) * -0.95 * run * stride;
      left.hip.rotation.x = THREE.MathUtils.lerp(THREE.MathUtils.lerp(swing, 0.3 + jumpTilt * 0.14, air), 1.48, sit);
      right.hip.rotation.x = THREE.MathUtils.lerp(THREE.MathUtils.lerp(-swing, -0.24 - jumpTilt * 0.12, air), 1.48, sit);
      left.knee.rotation.x = THREE.MathUtils.lerp(THREE.MathUtils.lerp(leftKneeRun, -0.34, air), -1.42, sit);
      right.knee.rotation.x = THREE.MathUtils.lerp(THREE.MathUtils.lerp(rightKneeRun, -0.22, air), -1.42, sit);

      poncho.rotation.z = reducedMotion ? 0 : Math.sin(walkPhase) * (0.035 + 0.04 * run) * stride;
      poncho.rotation.x = THREE.MathUtils.lerp(0.14 * run * stride, 0, sit);
      staffArm.rotation.x = THREE.MathUtils.lerp(0.1 + 0.22 * run + swing * (0.18 + 0.16 * run), 0.18, sit);
      const sway = reducedMotion ? 0 : Math.sin(t * 2.5 + walkPhase * 0.5) * (0.035 + 0.09 * stride + 0.12 * run) * (1 - sit * 0.5) + jumpTilt * 0.08 * air;
      lanternPivot.rotation.set(-staffArm.rotation.x - body.rotation.x + sway + 0.16 * run * (1 - sit), 0, sway * 0.4);
      const pulse = reducedMotion ? 0.74 : 0.72 + 0.08 * Math.sin(t * 3.1);
      lanternGlow.scale.set(pulse, pulse, 1);
      shoulderCat.position.y = 0.99 - 0.025 * run + (reducedMotion ? 0 : Math.sin(t * 2.5 + walkPhase * 0.5) * (0.012 + 0.014 * run));
      shoulderCat.rotation.x = THREE.MathUtils.lerp(-0.14 * run, 0, sit);

      firefly.position.set(
        -0.46 + (reducedMotion ? 0 : Math.sin(t * 1.1) * 0.12),
        THREE.MathUtils.lerp(1.44 + y * 0.85, 1.36, sit) + (reducedMotion ? 0 : Math.sin(t * 1.7 + 0.8) * 0.08),
        0.1 + 0.28 * run * (1 - sit) + (reducedMotion ? 0 : Math.cos(t * 0.9) * 0.12),
      );
    },
    dispose: makeDispose(root),
  };
}

/** 04 · Diwata Firefly Spirit: poetic gliding dusk spirit with fluttering firefly wings and halo. */
function buildFireflySpirit(): CharacterRig {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  const { shadow, shadowMat } = makeShadow();
  root.add(shadow);

  const glowMap = glowTexture();
  const wingTex = makeWingVeinTex();
  const cloakMat = pbr('#FBF8F2', {
    roughness: 0.46,
    sheen: 0.72,
    sheenRoughness: 0.45,
    sheenColor: new THREE.Color('#FFF4D6'),
    side: THREE.DoubleSide,
  });
  const innerMat = pbr('#123D4E', { roughness: 0.65, sheen: 0.4, sheenColor: new THREE.Color('#4A9AB0') });
  const maskMat = pbr('#123B4D', { roughness: 0.28, metalness: 0.18, clearcoat: 0.65, clearcoatRoughness: 0.22 });
  const goldMat = brassMat('#F4C95D', 1.45);
  const eyeGlowMat = pbr('#FFF6CC', { emissive: new THREE.Color('#FFDA75'), emissiveIntensity: 2.9, roughness: 0.12, fog: false });

  const cloak = new THREE.Mesh(new THREE.ConeGeometry(0.32, 0.88, 28, 1, true), cloakMat);
  cloak.position.y = 0.62;
  body.add(cloak);
  const innerCore = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.72, 22), innerMat);
  innerCore.position.y = 0.56;
  body.add(innerCore);
  const goldTrim = new THREE.Mesh(new THREE.TorusGeometry(0.315, 0.018, 10, 32), goldMat);
  goldTrim.rotation.x = Math.PI / 2;
  goldTrim.position.y = 0.19;
  body.add(goldTrim);

  const head = new THREE.Group();
  head.position.y = 1.12;
  head.add(new THREE.Mesh(new THREE.SphereGeometry(0.19, 22, 18), cloakMat));
  const face = new THREE.Mesh(new THREE.SphereGeometry(0.145, 20, 16), maskMat);
  face.position.z = -0.055;
  head.add(face);
  for (const s of [-1, 1]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.026, 12, 10), eyeGlowMat);
    eye.position.set(s * 0.055, 0.01, -0.18);
    head.add(eye);
  }
  const halo = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.019, 12, 32), goldMat);
  halo.rotation.x = Math.PI / 2 + 0.18;
  halo.position.set(0, 0.2, 0.03);
  head.add(halo);
  body.add(head);

  // Translucent veined iridescent firefly wings. See-through by opacity, not `transmission`,
  // which makes three.js draw the whole park twice.
  const wingMat = new THREE.MeshPhysicalMaterial({
    color: '#FFE8A8',
    map: wingTex,
    roughness: 0.14,
    metalness: 0.05,
    ior: 1.38,
    iridescence: 0.92,
    iridescenceIOR: 1.36,
    emissive: new THREE.Color('#FFD27A'),
    emissiveIntensity: 0.55,
    transparent: true,
    opacity: 0.62,
    side: THREE.DoubleSide,
    depthWrite: false,
    fog: false,
  });
  const wings: THREE.Group[] = [];
  for (const s of [-1, 1]) {
    const wp = new THREE.Group();
    wp.position.set(s * 0.08, 0.88, 0.16);
    const wing = new THREE.Mesh(new THREE.CircleGeometry(0.29, 20), wingMat);
    wing.scale.set(0.56, 1.38, 1);
    wing.position.set(s * 0.16, 0.06, 0.05);
    wing.rotation.z = -s * 0.35;
    wp.add(wing);
    body.add(wp);
    wings.push(wp);
  }

  const orbCore = new THREE.Mesh(
    new THREE.SphereGeometry(0.068, 16, 14),
    pbr('#FFF9E0', { emissive: new THREE.Color('#FFDC80'), emissiveIntensity: 2.75, roughness: 0.12, fog: false }),
  );
  orbCore.position.set(0, 0.78, -0.34);
  const orb = makeGlowSprite(glowMap, '#FFE8A3', 0.44, 0.78);
  orb.position.set(0, 0.78, -0.34);
  const light = new THREE.PointLight('#FFD27A', 2.8, 8, 2);
  light.position.set(0, 0.78, -0.34);
  body.add(orbCore, orb, light);
  enableShadows(body);

  const [hovering, haloTurn, flapping, orbPulse] = [makeSwing(), makeSwing(), makeSwing(), makeSwing()];

  return {
    root,
    shadow,
    shadowMat,
    animate({ dt, y, stride, run, air, sit, landDip, reducedMotion }) {
      const hover = reducedMotion ? 0 : Math.sin(hovering(dt, 2.5 + run * 4.5)) * (0.05 + 0.03 * run);
      const standY = y + 0.06 + 0.09 * run + hover * (1 - air) - landDip * 0.5;
      const sitY = BENCH_SEAT_HEIGHT - 0.16 + hover * 0.4;
      body.position.y = THREE.MathUtils.lerp(standY, sitY, sit);
      // Swoop smoothly forward when gliding fast.
      body.rotation.x = THREE.MathUtils.lerp(-stride * (0.12 + 0.28 * run), 0.04, sit);
      head.rotation.x = THREE.MathUtils.lerp(-body.rotation.x * 0.65, 0, sit);
      if (!reducedMotion) halo.rotation.z = haloTurn(dt, 0.7 + run * 2.8);

      const flapSpeed = THREE.MathUtils.lerp(2.8 + stride * 4.5 + run * 9, 15, air);
      const flapAmp = reducedMotion ? 0 : THREE.MathUtils.lerp(0.1 + stride * 0.16 + run * 0.34, 0.52, air);
      const flap = Math.sin(flapping(dt, flapSpeed)) * flapAmp;
      wings[0]!.rotation.y = 0.42 + 0.18 * run + flap;
      wings[1]!.rotation.y = -0.42 - 0.18 * run - flap;
      const osc = reducedMotion ? 0.46 : 0.44 + 0.12 * run + Math.sin(orbPulse(dt, 3.1 + run * 4)) * 0.07;
      orb.scale.set(osc, osc, 1);
      orb.position.z = -0.34 - 0.08 * run;
      orbCore.position.z = orb.position.z;
    },
    dispose: makeDispose(root),
  };
}

/** 05 · Little Tala & Spirit Pup: storybook chibi islander with leaf hat and glowing heel buddy. */
function buildLittleTala(): CharacterRig {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  const { shadow, shadowMat } = makeShadow();
  root.add(shadow);

  const glowMap = glowTexture();
  const weaveBump = makeWeaveBumpTex();
  const leafTex = makeLeafHatTex();
  const rattanTex = makeRattanTex();
  const skin = pbr('#D9A782', { roughness: 0.62, sheen: 0.24, sheenColor: new THREE.Color('#FFE0C8') });
  const tunic = clothMat('#E47E35', weaveBump, '#FFC796');
  const cream = clothMat('#FBF8F2', weaveBump, '#FFFFFF');
  const leafHat = pbr('#53855D', { map: leafTex, bumpMap: leafTex, bumpScale: 0.02, roughness: 0.64, sheen: 0.35, sheenColor: new THREE.Color('#9ED49E') });
  const stemMat = pbr('#3B5E44', { roughness: 0.78 });
  const hairMat = pbr('#261C17', { roughness: 0.56, sheen: 0.26, sheenColor: new THREE.Color('#6A5448') });
  const eyeMat = glossEyeMat('#201712');
  const cheekMat = pbr('#E69B84', { roughness: 0.7 });
  const pantMat = clothMat('#43342C', weaveBump, '#786254');
  const shoeMat = pbr('#6E4C32', { roughness: 0.5, clearcoat: 0.2 });
  const bagMat = pbr('#D4B176', { map: rattanTex, bumpMap: rattanTex, bumpScale: 0.018, roughness: 0.86 });
  const buddyBodyMat = pbr('#FFF4CC', { emissive: new THREE.Color('#FFE08A'), emissiveIntensity: 0.6, roughness: 0.35, fog: false });
  const buddyEarMat = pbr('#F4C95D', { emissive: new THREE.Color('#FFD266'), emissiveIntensity: 0.9, roughness: 0.35, fog: false });

  const legs: THREE.Group[] = [];
  for (const x of [-0.09, 0.09]) {
    const l = new THREE.Group();
    l.position.set(x, 0.3, 0);
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.062, 0.055, 0.25, 12), pantMat);
    leg.position.y = -0.12;
    const shoe = new THREE.Mesh(new THREE.SphereGeometry(0.065, 12, 10), shoeMat);
    shoe.scale.set(1, 0.65, 1.3);
    shoe.position.set(0, -0.25, -0.02);
    l.add(leg, shoe);
    body.add(l);
    legs.push(l);
  }

  const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.25, 0.42, 20), tunic);
  torso.position.y = 0.5;
  body.add(torso);
  const stripe = new THREE.Mesh(new THREE.CylinderGeometry(0.228, 0.244, 0.07, 20), cream);
  stripe.position.y = 0.36;
  body.add(stripe);

  const bag = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.16, 0.18), bagMat);
  bag.position.set(-0.24, 0.44, 0.04);
  bag.rotation.z = 0.18;
  body.add(bag);

  const head = new THREE.Group();
  head.position.y = 0.92;
  head.add(new THREE.Mesh(new THREE.SphereGeometry(0.24, 24, 20), skin));
  const hair = new THREE.Mesh(new THREE.SphereGeometry(0.252, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.56), hairMat);
  hair.rotation.x = 0.46;
  head.add(hair);
  for (const s of [-1, 1]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.029, 12, 10), eyeMat);
    eye.position.set(s * 0.082, 0.01, -0.218);
    const cheek = new THREE.Mesh(new THREE.SphereGeometry(0.032, 10, 8), cheekMat);
    cheek.scale.set(1.1, 0.6, 0.4);
    cheek.position.set(s * 0.13, -0.04, -0.19);
    head.add(eye, cheek);
  }
  const hat = new THREE.Group();
  hat.position.set(0, 0.18, 0.02);
  hat.rotation.x = -0.12;
  const leaf = new THREE.Mesh(new THREE.ConeGeometry(0.35, 0.16, 22), leafHat);
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.02, 0.12, 8), stemMat);
  stem.position.set(0, 0.1, 0);
  stem.rotation.z = 0.25;
  hat.add(leaf, stem);
  head.add(hat);
  body.add(head);

  const rightArm = new THREE.Group();
  rightArm.position.set(0.23, 0.64, -0.04);
  rightArm.rotation.x = 0.48;
  const armMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.044, 0.28, 12), tunic);
  armMesh.position.y = -0.14;
  const jarPivot = new THREE.Group();
  jarPivot.position.set(0, -0.28, -0.02);
  const { group: miniLantern, glow: lanternGlow } = makeMiniLantern(glowMap, 0.76, true);
  jarPivot.add(miniLantern);
  rightArm.add(armMesh, jarPivot);
  body.add(rightArm);

  // Tiny glowing spirit companion pup/cat hopping at Tala's heels.
  const buddy = new THREE.Group();
  buddy.position.set(-0.36, 0.14, 0.24);
  const bBody = new THREE.Mesh(new THREE.SphereGeometry(0.11, 16, 12), buddyBodyMat);
  bBody.scale.set(0.95, 0.85, 1.25);
  const bHead = new THREE.Mesh(new THREE.SphereGeometry(0.09, 16, 12), buddyBodyMat);
  bHead.position.set(0, 0.09, -0.09);
  for (const s of [-1, 1]) {
    const be = new THREE.Mesh(new THREE.ConeGeometry(0.032, 0.075, 8), buddyEarMat);
    be.position.set(s * 0.05, 0.16, -0.08);
    buddy.add(be);
  }
  const bGlow = makeGlowSprite(glowMap, '#FFD27A', 0.44, 0.74);
  bGlow.position.y = 0.05;
  buddy.add(bBody, bHead, bGlow);
  root.add(buddy);
  enableShadows(body);
  enableShadows(buddy);

  const buddyTurn = makeSwing();
  return {
    root,
    shadow,
    shadowMat,
    animate({ t, dt, y, vy, stride, run, walkPhase, air, sit, landDip, reducedMotion }) {
      const jumpTilt = THREE.MathUtils.clamp(vy / 5.4, -1, 1);
      const swingAmp = THREE.MathUtils.lerp(0.54, 1.04, run);
      const swing = reducedMotion ? 0 : Math.sin(walkPhase) * swingAmp * stride;
      const bobAmp = THREE.MathUtils.lerp(0.05, 0.1, run);
      const bob = reducedMotion ? 0 : Math.abs(Math.sin(walkPhase)) * bobAmp * stride;
      const breathe = reducedMotion ? 0 : Math.sin(t * 2.2) * 0.01 * (1 - stride);

      const standY = y + (bob + breathe) * (1 - air) - landDip;
      const sitY = BENCH_SEAT_HEIGHT - 0.26 + breathe * 0.5;
      body.position.y = THREE.MathUtils.lerp(standY, sitY, sit);
      body.rotation.x = THREE.MathUtils.lerp(-0.2 * run * stride * (1 - air), 0, sit);
      head.rotation.x = THREE.MathUtils.lerp(-body.rotation.x * 0.65, 0, sit);

      legs[0]!.rotation.x = THREE.MathUtils.lerp(THREE.MathUtils.lerp(swing, 0.36 + jumpTilt * 0.14, air), 1.45, sit);
      legs[1]!.rotation.x = THREE.MathUtils.lerp(THREE.MathUtils.lerp(-swing, -0.28 - jumpTilt * 0.12, air), 1.45, sit);
      head.rotation.z = reducedMotion ? 0 : Math.sin(walkPhase * 0.5) * (0.045 + 0.05 * run) * stride;
      bag.rotation.z = 0.18 + (reducedMotion ? 0 : Math.sin(walkPhase) * 0.18 * run * stride);
      rightArm.rotation.x = THREE.MathUtils.lerp(0.48 + 0.24 * run - swing * 0.32 * run, 0.48, sit);

      const sway = reducedMotion ? 0 : Math.sin(t * 3 + walkPhase * 0.5) * (0.04 + 0.11 * stride + 0.16 * run) * (1 - sit * 0.5);
      jarPivot.rotation.set(-rightArm.rotation.x - body.rotation.x + sway + 0.18 * run * (1 - sit), 0, sway * 0.4);
      const pulse = reducedMotion ? 0.6 : 0.58 + 0.06 * Math.sin(t * 3.1);
      lanternGlow.scale.set(pulse, pulse, 1);

      const hopAmp = THREE.MathUtils.lerp(0.12, 0.23, run);
      const hop = reducedMotion ? 0 : Math.abs(Math.sin(walkPhase + 0.6)) * hopAmp * stride + Math.sin(t * 2.4) * 0.025;
      buddy.position.set(
        THREE.MathUtils.lerp(-0.36, -0.34, sit),
        THREE.MathUtils.lerp(0.14 + y * 0.72 + hop, BENCH_SEAT_HEIGHT + 0.08, sit),
        THREE.MathUtils.lerp(0.24 + 0.18 * run, -0.02, sit),
      );
      buddy.rotation.x = reducedMotion ? 0 : -0.18 * run * (1 - sit);
      buddy.rotation.y = reducedMotion ? 0 : Math.sin(buddyTurn(dt, 2 + run * 3)) * 0.16;
    },
    dispose: makeDispose(root),
  };
}

export function buildCharacter(character: CharacterId): CharacterRig {
  switch (character) {
    case 'cat':
      return buildSpiritCat();
    case 'aspin':
      return buildAspin();
    case 'keeper':
      return buildLanternKeeper();
    case 'spirit':
      return buildFireflySpirit();
    case 'tala':
      return buildLittleTala();
  }
}

const DUST_COUNT = 6;
const DUST_LIFE = 0.42;

interface DustPuff {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  age: number;
  vx: number;
  vy: number;
  vz: number;
}

export function Avatar({
  controller,
  character,
  reducedMotion,
  onReady,
}: {
  controller: ParkController;
  character: CharacterId;
  reducedMotion: boolean;
  /** The character is there to be seen. */
  onReady: () => void;
}) {
  const [rig, setRig] = useState<CharacterRig>(emptyRig);
  const { gl, scene, camera } = useThree();
  const ready = useRef(onReady);
  ready.current = onReady;

  // The character before stays until the new one is here, so the visitor never sees one turn into another.
  useEffect(() => {
    let live = true;
    void loadCharacterGlbRig(character).then(async (loaded) => {
      const next = loaded ?? buildCharacter(character);
      if (live) {
        // The lamp of the character before is still there, and this one takes its place.
        const lamps = lampsOf(next.root);
        for (const lamp of lamps) lamp.visible = false;
        const prepared = prepareToDraw(gl, next.root, camera, scene as THREE.Scene);
        for (const lamp of lamps) lamp.visible = true;
        await prepared;
      }
      if (!live) {
        next.dispose();
        return;
      }
      setRig(next);
      ready.current();
    });
    return () => {
      live = false;
    };
  }, [character, gl, scene, camera]);

  useEffect(() => () => rig.dispose(), [rig]);

  const dust = useMemo(() => {
    const group = new THREE.Group();
    const geo = new THREE.SphereGeometry(0.065, 6, 6);
    const puffs: DustPuff[] = [];
    for (let i = 0; i < DUST_COUNT; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: '#F3EDE2',
        transparent: true,
        opacity: 0,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.visible = false;
      group.add(mesh);
      puffs.push({ mesh, mat, age: DUST_LIFE, vx: 0, vy: 0, vz: 0 });
    }
    return {
      group,
      puffs,
      dispose() {
        geo.dispose();
        for (const p of puffs) p.mat.dispose();
      },
    };
  }, []);

  const walkPhase = useRef(0);
  const stride = useRef(0);
  const runBlend = useRef(0);
  const sitBlend = useRef(0);
  const wasAirborne = useRef(false);
  const landDip = useRef(0);
  const dustTimer = useRef(0);
  const dustCursor = useRef(0);

  useEffect(() => () => dust.dispose(), [dust]);

  useFrame(({ clock }, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);
    const p = controller.player;
    const t = clock.elapsedTime;

    rig.root.position.set(p.x, 0, p.z);
    rig.root.rotation.y = p.facing;

    const targetSit = p.seated ? 1 : 0;
    sitBlend.current = reducedMotion ? targetSit : sitBlend.current + (targetSit - sitBlend.current) * Math.min(1, dt * 12);
    const sit = sitBlend.current;

    const shadowScale = Math.max(0.52, 1 - p.y * 0.42) * (1 - sit * 0.16);
    rig.shadow.scale.set(shadowScale, 1, shadowScale);
    rig.shadowMat.opacity = Math.max(0.1, (0.34 - p.y * 0.18) * (1 - sit * 0.55));

    const airborne = !p.seated && p.y > 0.01;
    if (!reducedMotion) {
      if (wasAirborne.current && !airborne) landDip.current = 0.065;
      wasAirborne.current = airborne;
      landDip.current = Math.max(0, landDip.current - dt * 0.42);
    } else {
      landDip.current = 0;
    }

    const air = p.seated ? 0 : Math.min(1, p.y / 0.32);
    const targetStride = p.walking && !airborne && !p.seated ? 1 : 0;
    const targetRun = p.running && !airborne && !p.seated ? 1 : 0;
    stride.current = reducedMotion ? 0 : stride.current + (targetStride - stride.current) * Math.min(1, dt * 10);
    runBlend.current = reducedMotion ? 0 : runBlend.current + (targetRun - runBlend.current) * Math.min(1, dt * 10);
    if (!reducedMotion && p.walking && !airborne && !p.seated) {
      walkPhase.current += dt * (7.2 + runBlend.current * 6.8);
    }

    // World-space soft footstep dust puffs trailing behind the character while running.
    if (!reducedMotion) {
      if (runBlend.current > 0.35 && !airborne && !p.seated) {
        dustTimer.current -= dt;
        if (dustTimer.current <= 0) {
          dustTimer.current = 0.085;
          const slot = dust.puffs[dustCursor.current % DUST_COUNT]!;
          const side = dustCursor.current % 2 === 0 ? -1 : 1;
          dustCursor.current += 1;
          const backX = Math.sin(p.facing);
          const backZ = Math.cos(p.facing);
          const rightX = Math.cos(p.facing);
          const rightZ = -Math.sin(p.facing);
          slot.age = 0;
          slot.mesh.visible = true;
          slot.mesh.position.set(
            p.x + backX * 0.22 + rightX * side * 0.11,
            0.09,
            p.z + backZ * 0.22 + rightZ * side * 0.11,
          );
          slot.vx = backX * 0.55 + rightX * side * 0.22;
          slot.vy = 0.42;
          slot.vz = backZ * 0.55 + rightZ * side * 0.22;
        }
      }
      for (const puff of dust.puffs) {
        if (puff.age >= DUST_LIFE) continue;
        puff.age += dt;
        const k = Math.min(1, puff.age / DUST_LIFE);
        if (k >= 1) {
          puff.mesh.visible = false;
          puff.mat.opacity = 0;
        } else {
          puff.mesh.position.x += puff.vx * dt;
          puff.mesh.position.y += puff.vy * dt * (1 - k * 0.6);
          puff.mesh.position.z += puff.vz * dt;
          const sc = 0.65 + k * 1.25;
          puff.mesh.scale.set(sc, sc * 0.72, sc);
          puff.mat.opacity = (1 - k) * (1 - k) * 0.44;
        }
      }
    }

    rig.animate({
      t,
      dt,
      y: p.y,
      vy: p.vy,
      stride: stride.current,
      run: runBlend.current,
      walkPhase: walkPhase.current,
      air,
      sit,
      landDip: landDip.current,
      reducedMotion,
    });
  });

  return (
    <>
      <primitive object={rig.root} />
      <primitive object={dust.group} />
    </>
  );
}
