import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import type { CharacterId } from './characters.ts';
import type { ParkController } from './controller.ts';
import { BENCH_SEAT_HEIGHT } from './layout.ts';
import { capizTexture, glowTexture } from './textures.ts';

/**
 * Third-person park avatars: 5 matte paper-craft Filipino dusk characters built procedurally
 * in Three.js, facing -z so rotation.y matches `player.facing`. Visitors can switch between
 * all 5 live inside any 3D park.
 */

interface FrameState {
  t: number;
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
  animate: (state: FrameState) => void;
  dispose: () => void;
}

const lam = (color: string, extra: THREE.MeshLambertMaterialParameters = {}) =>
  new THREE.MeshLambertMaterial({ color, flatShading: true, ...extra });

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
  const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.008 * s, 0.008 * s, 0.13 * s, 6), new THREE.MeshBasicMaterial({ color: '#E9D9B5' }));
  cord.position.y = -0.065 * s;
  const capMat = lam('#6B4A30');
  const capGeo = new THREE.BoxGeometry(0.17 * s, 0.028 * s, 0.17 * s);
  const topCap = new THREE.Mesh(capGeo, capMat);
  topCap.position.y = -0.13 * s;
  const bottomCap = new THREE.Mesh(capGeo, capMat);
  bottomCap.position.y = -0.32 * s;
  const body = new THREE.Mesh(
    new THREE.BoxGeometry(0.15 * s, 0.18 * s, 0.15 * s),
    new THREE.MeshBasicMaterial({ map: capizTexture(), color: '#FFE8B0', fog: false }),
  );
  body.position.y = -0.225 * s;
  const glow = makeGlowSprite(glowMap, '#FFD27A', 0.78 * s, 0.72);
  glow.position.y = -0.225 * s;
  group.add(cord, topCap, bottomCap, body, glow);
  if (withLight) {
    const light = new THREE.PointLight('#FFD27A', 3.0, 8, 2);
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
  const fur = lam('#F3EDE2');
  const furShade = lam('#E4D7C0');
  const innerEar = lam('#E8A690');
  const scarfMat = lam('#E8833A');
  const eyeMat = lam('#2B201A');

  const torso = new THREE.Mesh(new THREE.SphereGeometry(0.24, 14, 12), fur);
  torso.scale.set(1.02, 0.86, 1.38);
  torso.position.set(0, 0.36, 0.02);
  body.add(torso);

  const chest = new THREE.Mesh(new THREE.SphereGeometry(0.17, 12, 10), furShade);
  chest.position.set(0, 0.35, -0.2);
  body.add(chest);

  const scarf = new THREE.Mesh(new THREE.TorusGeometry(0.165, 0.042, 8, 16), scarfMat);
  scarf.rotation.x = Math.PI / 2 + 0.25;
  scarf.position.set(0, 0.47, -0.18);
  body.add(scarf);
  const bell = new THREE.Mesh(new THREE.SphereGeometry(0.042, 10, 8), new THREE.MeshBasicMaterial({ color: '#F4C95D', fog: false }));
  bell.position.set(0, 0.42, -0.34);
  body.add(bell);

  const head = new THREE.Group();
  head.position.set(0, 0.6, -0.26);
  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.21, 14, 12), fur);
  skull.scale.set(1.08, 0.94, 0.96);
  head.add(skull);

  const ears: THREE.Group[] = [];
  for (const s of [-1, 1]) {
    const earPivot = new THREE.Group();
    earPivot.position.set(s * 0.13, 0.14, -0.01);
    const ear = new THREE.Mesh(new THREE.ConeGeometry(0.082, 0.17, 6), fur);
    ear.position.set(0, 0.05, 0);
    ear.rotation.z = -s * 0.22;
    const earIn = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.1, 5), innerEar);
    earIn.position.set(0, 0.035, -0.022);
    earIn.rotation.z = -s * 0.22;
    earPivot.add(ear, earIn);
    ears.push(earPivot);
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.026, 8, 8), eyeMat);
    eye.position.set(s * 0.085, 0.02, -0.185);
    const blush = new THREE.Mesh(new THREE.SphereGeometry(0.028, 8, 6), innerEar);
    blush.scale.set(1.1, 0.55, 0.4);
    blush.position.set(s * 0.125, -0.03, -0.16);
    head.add(earPivot, eye, blush);
  }
  const nose = new THREE.Mesh(new THREE.SphereGeometry(0.022, 8, 6), innerEar);
  nose.position.set(0, -0.025, -0.205);
  head.add(nose);
  body.add(head);

  const paws: THREE.Group[] = [];
  const pawGeo = new THREE.CylinderGeometry(0.055, 0.048, 0.2, 8);
  const footGeo = new THREE.SphereGeometry(0.056, 8, 8);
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

  // Signature 4B curled-up tail with glowing firefly tip.
  const tailPivot = new THREE.Group();
  tailPivot.position.set(0, 0.36, 0.31);
  const tailCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(0, 0.06, 0.22),
    new THREE.Vector3(0, 0.28, 0.3),
    new THREE.Vector3(0, 0.44, 0.18),
    new THREE.Vector3(0, 0.41, 0.08),
  ]);
  const tailMesh = new THREE.Mesh(new THREE.TubeGeometry(tailCurve, 16, 0.046, 8, false), fur);
  const tailTip = new THREE.Mesh(new THREE.SphereGeometry(0.048, 8, 8), new THREE.MeshBasicMaterial({ color: '#FFF3C4', fog: false }));
  tailTip.position.set(0, 0.41, 0.08);
  const tailGlow = makeGlowSprite(glowMap, '#FFD27A', 0.38, 0.85);
  tailGlow.position.set(0, 0.41, 0.08);
  tailPivot.add(tailMesh, tailTip, tailGlow);
  body.add(tailPivot);

  // Floating 4B golden firefly star + warm dusk light above the cat.
  const star = makeGlowSprite(glowMap, '#FFF3C4', 0.44, 0.95);
  star.position.set(0, 1.02, -0.05);
  const light = new THREE.PointLight('#FFD27A', 2.8, 8, 2);
  light.position.set(0, 0.95, -0.15);
  root.add(star, light);

  return {
    root,
    shadow,
    shadowMat,
    animate({ t, y, vy, stride, run, walkPhase, air, sit, landDip, reducedMotion }) {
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

      tailPivot.rotation.z = reducedMotion ? 0 : Math.sin(t * (2.2 + stride * 3.2 + run * 4.5)) * (0.1 + 0.16 * stride);
      tailPivot.rotation.x = THREE.MathUtils.lerp(-0.48 * run * (1 - air * 0.4), -0.16, sit);

      const starY = THREE.MathUtils.lerp(1.02 + y * 0.88 - 0.08 * run, BENCH_SEAT_HEIGHT + 0.72, sit);
      star.position.set(
        reducedMotion ? 0 : Math.sin(t * 1.2) * 0.08,
        starY + (reducedMotion ? 0 : Math.sin(t * 2.3) * 0.06),
        -0.05 + 0.24 * run * (1 - sit),
      );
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
  const coat = lam('#DCAA72');
  const cream = lam('#F5ECDC');
  const teal = lam('#143D4C');
  const noseMat = lam('#2B201A');

  const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.2, 0.56, 12), coat);
  torso.rotation.x = Math.PI / 2;
  torso.position.set(0, 0.44, 0.02);
  body.add(torso);
  const chest = new THREE.Mesh(new THREE.SphereGeometry(0.2, 12, 10), cream);
  chest.position.set(0, 0.44, -0.22);
  body.add(chest);
  const rump = new THREE.Mesh(new THREE.SphereGeometry(0.19, 12, 10), coat);
  rump.position.set(0, 0.45, 0.26);
  body.add(rump);

  const bandanna = new THREE.Mesh(new THREE.ConeGeometry(0.21, 0.24, 6), teal);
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
  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.185, 14, 12), coat);
  const snout = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.11, 0.2), cream);
  snout.position.set(0, -0.04, -0.18);
  const nose = new THREE.Mesh(new THREE.SphereGeometry(0.034, 8, 8), noseMat);
  nose.position.set(0, -0.005, -0.28);
  head.add(skull, snout, nose);

  const ears: THREE.Group[] = [];
  for (const s of [-1, 1]) {
    const earBase = new THREE.Group();
    earBase.position.set(s * 0.13, 0.14, -0.02);
    const earUp = new THREE.Mesh(new THREE.ConeGeometry(0.068, 0.16, 6), coat);
    earUp.rotation.z = -s * 0.28;
    const earTip = new THREE.Mesh(new THREE.ConeGeometry(0.052, 0.11, 5), lam('#B8844F'));
    earTip.position.set(s * 0.04, 0.06, -0.04);
    earTip.rotation.set(-0.95, 0, -s * 0.45);
    earBase.add(earUp, earTip);
    ears.push(earBase);
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.025, 8, 8), noseMat);
    eye.position.set(s * 0.075, 0.035, -0.165);
    head.add(earBase, eye);
  }
  body.add(head);

  const legs: THREE.Group[] = [];
  const legGeo = new THREE.CylinderGeometry(0.054, 0.045, 0.34, 8);
  const pawGeo = new THREE.SphereGeometry(0.052, 8, 8);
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
  tailPivot.add(new THREE.Mesh(new THREE.TubeGeometry(tCurve, 12, 0.04, 7, false), coat));
  body.add(tailPivot);

  const firefly = makeGlowSprite(glowMap, '#FFF3C4', 0.28, 0.9);
  root.add(firefly);

  return {
    root,
    shadow,
    shadowMat,
    animate({ t, y, vy, stride, run, walkPhase, air, sit, landDip, reducedMotion }) {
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

      tailPivot.rotation.z = reducedMotion ? 0 : Math.sin(t * (6.2 + stride * 5 + run * 6)) * (0.38 + 0.14 * run);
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
  const capeMat = lam('#1A5366');
  const trimMat = lam('#F4C95D');
  const tunicMat = lam('#F3EDE2');
  const skinMat = lam('#D9A782');
  const pantMat = lam('#3A2E28');
  const bootMat = lam('#4A362B');

  const thighGeo = new THREE.CylinderGeometry(0.072, 0.064, 0.21, 8);
  const shinGeo = new THREE.CylinderGeometry(0.062, 0.054, 0.2, 8);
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

  const poncho = new THREE.Mesh(new THREE.ConeGeometry(0.36, 0.62, 16), capeMat);
  poncho.position.y = 0.74;
  body.add(poncho);
  const hem = new THREE.Mesh(new THREE.TorusGeometry(0.35, 0.022, 6, 20), trimMat);
  hem.rotation.x = Math.PI / 2;
  hem.position.y = 0.44;
  body.add(hem);
  const scarf = new THREE.Mesh(new THREE.TorusGeometry(0.155, 0.042, 8, 16), lam('#E8833A'));
  scarf.rotation.x = Math.PI / 2;
  scarf.position.y = 1.01;
  body.add(scarf);

  // Tiny loafing Puspin cat perched on the left shoulder.
  const shoulderCat = new THREE.Group();
  shoulderCat.position.set(-0.24, 0.99, 0.02);
  const sBody = new THREE.Mesh(new THREE.SphereGeometry(0.085, 10, 8), tunicMat);
  sBody.scale.set(0.95, 0.78, 1.3);
  const sHead = new THREE.Mesh(new THREE.SphereGeometry(0.068, 10, 8), tunicMat);
  sHead.position.set(0, 0.075, -0.075);
  for (const s of [-1, 1]) {
    const e = new THREE.Mesh(new THREE.ConeGeometry(0.026, 0.055, 5), tunicMat);
    e.position.set(s * 0.04, 0.13, -0.075);
    shoulderCat.add(e);
  }
  shoulderCat.add(sBody, sHead);
  body.add(shoulderCat);

  // Head + face (hair tilted back so face stays clearly visible) + wide woven salakot.
  const head = new THREE.Group();
  head.position.y = 1.17;
  head.add(new THREE.Mesh(new THREE.SphereGeometry(0.17, 14, 12), skinMat));
  const hair = new THREE.Mesh(new THREE.SphereGeometry(0.18, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.58), lam('#2B201A'));
  hair.rotation.x = 0.48;
  head.add(hair);
  for (const s of [-1, 1]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.021, 8, 8), lam('#2B201A'));
    eye.position.set(s * 0.058, 0.006, -0.158);
    const cheek = new THREE.Mesh(new THREE.SphereGeometry(0.023, 8, 6), lam('#E69B84'));
    cheek.scale.set(1.1, 0.6, 0.4);
    cheek.position.set(s * 0.095, -0.032, -0.14);
    head.add(eye, cheek);
  }
  const hat = new THREE.Group();
  hat.position.set(0, 0.12, 0.01);
  hat.rotation.x = -0.08;
  hat.add(new THREE.Mesh(new THREE.ConeGeometry(0.42, 0.15, 18), lam('#D9BA82')));
  const hatPin = new THREE.Mesh(new THREE.SphereGeometry(0.032, 8, 8), new THREE.MeshBasicMaterial({ color: '#F4C95D', fog: false }));
  hatPin.position.y = 0.09;
  hat.add(hatPin);
  head.add(hat);
  body.add(head);

  // Bamboo lantern staff held in right hand.
  const staffArm = new THREE.Group();
  staffArm.position.set(0.32, 0.9, -0.08);
  const staff = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.024, 1.38, 8), lam('#8E6B42'));
  staff.position.y = -0.12;
  const crook = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.035, 0.24), lam('#8E6B42'));
  crook.position.set(0, 0.56, -0.11);
  const lanternPivot = new THREE.Group();
  lanternPivot.position.set(0, 0.54, -0.22);
  const { group: miniLantern, glow: lanternGlow } = makeMiniLantern(glowMap, 0.95, true);
  lanternPivot.add(miniLantern);
  staffArm.add(staff, crook, lanternPivot);
  body.add(staffArm);

  const firefly = makeGlowSprite(glowMap, '#FFF3C4', 0.26, 0.9);
  root.add(firefly);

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
  const cloakMat = lam('#FBF8F2', { side: THREE.DoubleSide });
  const innerMat = lam('#174859');
  const goldMat = new THREE.MeshBasicMaterial({ color: '#F4C95D', fog: false });

  const cloak = new THREE.Mesh(new THREE.ConeGeometry(0.32, 0.88, 18, 1, true), cloakMat);
  cloak.position.y = 0.62;
  body.add(cloak);
  const innerCore = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.72, 14), innerMat);
  innerCore.position.y = 0.56;
  body.add(innerCore);
  const goldTrim = new THREE.Mesh(new THREE.TorusGeometry(0.315, 0.018, 6, 22), goldMat);
  goldTrim.rotation.x = Math.PI / 2;
  goldTrim.position.y = 0.19;
  body.add(goldTrim);

  const head = new THREE.Group();
  head.position.y = 1.12;
  head.add(new THREE.Mesh(new THREE.SphereGeometry(0.19, 14, 12), lam('#FBF8F2')));
  const face = new THREE.Mesh(new THREE.SphereGeometry(0.145, 12, 10), lam('#103546'));
  face.position.z = -0.055;
  head.add(face);
  for (const s of [-1, 1]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.026, 8, 8), goldMat);
    eye.position.set(s * 0.055, 0.01, -0.18);
    head.add(eye);
  }
  const halo = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.018, 8, 24), goldMat);
  halo.rotation.x = Math.PI / 2 + 0.18;
  halo.position.set(0, 0.2, 0.03);
  head.add(halo);
  body.add(head);

  const wingMat = new THREE.MeshBasicMaterial({ color: '#FFE699', transparent: true, opacity: 0.46, side: THREE.DoubleSide, fog: false });
  const wings: THREE.Group[] = [];
  for (const s of [-1, 1]) {
    const wp = new THREE.Group();
    wp.position.set(s * 0.08, 0.88, 0.16);
    const wing = new THREE.Mesh(new THREE.CircleGeometry(0.28, 14), wingMat);
    wing.scale.set(0.55, 1.35, 1);
    wing.position.set(s * 0.16, 0.06, 0.05);
    wing.rotation.z = -s * 0.35;
    wp.add(wing);
    body.add(wp);
    wings.push(wp);
  }

  const orb = makeGlowSprite(glowMap, '#FFE8A3', 0.48, 0.92);
  orb.position.set(0, 0.78, -0.34);
  const light = new THREE.PointLight('#FFD27A', 3.0, 8, 2);
  light.position.set(0, 0.78, -0.34);
  body.add(orb, light);

  return {
    root,
    shadow,
    shadowMat,
    animate({ t, y, stride, run, air, sit, landDip, reducedMotion }) {
      const hover = reducedMotion ? 0 : Math.sin(t * (2.5 + run * 4.5)) * (0.05 + 0.03 * run);
      const standY = y + 0.06 + 0.09 * run + hover * (1 - air) - landDip * 0.5;
      const sitY = BENCH_SEAT_HEIGHT - 0.16 + hover * 0.4;
      body.position.y = THREE.MathUtils.lerp(standY, sitY, sit);
      // Swoop smoothly forward when gliding fast.
      body.rotation.x = THREE.MathUtils.lerp(-stride * (0.12 + 0.28 * run), 0.04, sit);
      head.rotation.x = THREE.MathUtils.lerp(-body.rotation.x * 0.65, 0, sit);
      if (!reducedMotion) halo.rotation.z = t * (0.7 + run * 2.8);

      const flapSpeed = air > 0.1 ? 15 : 2.8 + stride * 4.5 + run * 14.5;
      const flapAmp = reducedMotion ? 0 : air > 0.1 ? 0.52 : 0.1 + stride * 0.16 + run * 0.34;
      const flap = Math.sin(t * flapSpeed) * flapAmp;
      wings[0]!.rotation.y = 0.42 + 0.18 * run + flap;
      wings[1]!.rotation.y = -0.42 - 0.18 * run - flap;
      const osc = reducedMotion ? 0.46 : 0.44 + 0.12 * run + Math.sin(t * (3.1 + run * 4)) * 0.07;
      orb.scale.set(osc, osc, 1);
      orb.position.z = -0.34 - 0.08 * run;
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
  const skin = lam('#D9A782');
  const tunic = lam('#E8833A');
  const cream = lam('#FBF8F2');
  const leafHat = lam('#4F7A5A');
  const hairMat = lam('#2B201A');
  const pantMat = lam('#3A2E28');
  const shoeMat = lam('#7A5536');

  const legs: THREE.Group[] = [];
  for (const x of [-0.09, 0.09]) {
    const l = new THREE.Group();
    l.position.set(x, 0.3, 0);
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.062, 0.055, 0.25, 8), pantMat);
    leg.position.y = -0.12;
    const shoe = new THREE.Mesh(new THREE.SphereGeometry(0.065, 8, 8), shoeMat);
    shoe.scale.set(1, 0.65, 1.3);
    shoe.position.set(0, -0.25, -0.02);
    l.add(leg, shoe);
    body.add(l);
    legs.push(l);
  }

  const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.25, 0.42, 12), tunic);
  torso.position.y = 0.5;
  body.add(torso);
  const stripe = new THREE.Mesh(new THREE.CylinderGeometry(0.228, 0.244, 0.07, 12), cream);
  stripe.position.y = 0.36;
  body.add(stripe);

  const bag = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.16, 0.18), lam('#CFA96B'));
  bag.position.set(-0.24, 0.44, 0.04);
  bag.rotation.z = 0.18;
  body.add(bag);

  const head = new THREE.Group();
  head.position.y = 0.92;
  head.add(new THREE.Mesh(new THREE.SphereGeometry(0.24, 16, 14), skin));
  const hair = new THREE.Mesh(new THREE.SphereGeometry(0.252, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.56), hairMat);
  hair.rotation.x = 0.46;
  head.add(hair);
  for (const s of [-1, 1]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.028, 8, 8), hairMat);
    eye.position.set(s * 0.082, 0.01, -0.218);
    const cheek = new THREE.Mesh(new THREE.SphereGeometry(0.032, 8, 6), lam('#E69B84'));
    cheek.scale.set(1.1, 0.6, 0.4);
    cheek.position.set(s * 0.13, -0.04, -0.19);
    head.add(eye, cheek);
  }
  const hat = new THREE.Group();
  hat.position.set(0, 0.18, 0.02);
  hat.rotation.x = -0.12;
  const leaf = new THREE.Mesh(new THREE.ConeGeometry(0.35, 0.16, 12), leafHat);
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.02, 0.12, 6), lam('#3B5E44'));
  stem.position.set(0, 0.1, 0);
  stem.rotation.z = 0.25;
  hat.add(leaf, stem);
  head.add(hat);
  body.add(head);

  const rightArm = new THREE.Group();
  rightArm.position.set(0.23, 0.64, -0.04);
  rightArm.rotation.x = 0.48;
  const armMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.044, 0.28, 8), tunic);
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
  const bBody = new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 8), new THREE.MeshBasicMaterial({ color: '#FFF3C4', fog: false }));
  bBody.scale.set(0.95, 0.85, 1.25);
  const bHead = new THREE.Mesh(new THREE.SphereGeometry(0.09, 10, 8), new THREE.MeshBasicMaterial({ color: '#FFF8DE', fog: false }));
  bHead.position.set(0, 0.09, -0.09);
  for (const s of [-1, 1]) {
    const be = new THREE.Mesh(new THREE.ConeGeometry(0.032, 0.075, 5), new THREE.MeshBasicMaterial({ color: '#F4C95D', fog: false }));
    be.position.set(s * 0.05, 0.16, -0.08);
    buddy.add(be);
  }
  const bGlow = makeGlowSprite(glowMap, '#FFD27A', 0.46, 0.85);
  bGlow.position.y = 0.05;
  buddy.add(bBody, bHead, bGlow);
  root.add(buddy);

  return {
    root,
    shadow,
    shadowMat,
    animate({ t, y, vy, stride, run, walkPhase, air, sit, landDip, reducedMotion }) {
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
      buddy.rotation.y = reducedMotion ? 0 : Math.sin(t * (2 + run * 3)) * 0.16;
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
}: {
  controller: ParkController;
  character: CharacterId;
  reducedMotion: boolean;
}) {
  const rig = useMemo(() => buildCharacter(character), [character]);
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

  useEffect(() => () => rig.dispose(), [rig]);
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
