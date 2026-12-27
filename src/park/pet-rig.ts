import * as THREE from 'three';
import type { CharacterFrameState } from './character-loader.ts';
import { BENCH_SEAT_HEIGHT } from './layout.ts';
import { blink, boneOf, hangUpright, makeLimb, near, pawStep, reachTo, smooth, TAU, type Limb } from './limbs.ts';

/**
 * Moves a four-legged character that has a skeleton (scripts/characters/sculpt.py). Every paw has
 * its own place to step on the ground, and the legs bend to reach it, so the paws stay planted
 * while the body breathes, dips, leans and sits.
 */

const { lerp, clamp } = THREE.MathUtils;

interface Leg extends Limb {
  front: boolean;
  /** The ball of the paw on the ground, and the ankle from there. */
  ball: THREE.Vector3;
  ankle: { y: number; z: number };
  walkAt: number;
  runAt: number;
}

export interface PetRig {
  animate: (state: CharacterFrameState) => void;
}

/** True when the model has the bones this file moves. */
export const isPet = (model: THREE.Object3D): boolean => model.getObjectByName('hindL_3') !== undefined;

/**
 * `model` is the figure itself, facing +z with its feet at 0; `stand` is the group that carries it
 * up when it jumps or sits on a bench.
 */
export function makePetRig(model: THREE.Object3D, stand: THREE.Object3D, scale: number): PetRig {
  const bone = (name: string) => boneOf(model, name);
  const [body, hips, chest, neck, head] = ['body', 'hips', 'chest', 'neck', 'head'].map(bone) as [THREE.Object3D, THREE.Object3D, THREE.Object3D, THREE.Object3D, THREE.Object3D];
  const scarf = model.getObjectByName('scarf');
  const lantern = model.getObjectByName('lantern');
  const tail = [1, 2, 3, 4, 5, 6].map((n) => bone(`tail${n}`));
  const ears = [bone('earL'), bone('earR')];
  const eyes = [bone('eyeL'), bone('eyeR')];
  const bodyRest = body.position.clone();

  const toModel = new THREE.Matrix4();
  const legs: Leg[] = (['frontL', 'frontR', 'hindL', 'hindR'] as const).map((name) => {
    const front = name.startsWith('front');
    const limb = makeLimb(model, name, front ? -1 : 1);
    const r = limb.rest;
    const ball = new THREE.Vector3(r.x, 0, r.z + (front ? 0.045 : 0.085));
    const left = name.endsWith('L');
    return {
      ...limb, front,
      ball, ankle: { y: r.y, z: r.z - ball.z },
      // Walking: opposite legs together, the hind one a moment earlier. Running: a bounding gallop.
      walkAt: (left === front ? 0.5 : 0) + (front ? 0.06 : 0),
      runAt: (front ? 0.52 : 0) + (left ? 0.1 : 0),
    };
  });

  // A bigger pet takes bigger steps, and sits lower for its size.
  const size = legs[2]!.upper.getWorldPosition(new THREE.Vector3()).applyMatrix4(toModel.copy(model.matrixWorld).invert()).y / 0.395;
  // A dog wags; a cat only sways.
  const wag = scarf ? 1 : 2.2;
  const swing = new THREE.Euler();
  let [turn, lastPhase, sway, aloft, going, pace] = [0, 0, 0, 0, 0, 0];

  return {
    animate({ t, dt = 0, y, vy, stride: walking, run: running, walkPhase, air: height, sit, landDip, reducedMotion }) {
      const still = reducedMotion ? 0 : 1;
      aloft = reducedMotion ? height : aloft + (height - aloft) * Math.min(1, dt * 18);
      const air = aloft;
      // One gait flows into the next, instead of the legs being somewhere else at once.
      const ease = reducedMotion ? 1 : Math.min(1, dt * 9);
      const stride = (going += (walking - going) * ease);
      const run = (pace += (running - pace) * ease);
      const rise = clamp(vy / 5.4, -1, 1);
      // Its own steps, counted on from the walk, so a change of speed never makes a leg skip.
      turn += (Math.max(0, walkPhase - lastPhase) / TAU) * lerp(1.95, 1.2, run);
      lastPhase = walkPhase;
      sway += dt * (1.5 + stride * 2.4 + run * 2.2) * wag;
      const beat = turn * TAU;
      const move = stride * (1 - air) * (1 - sit);
      const walk = move * (1 - run);
      const gallop = move * run;
      const idle = (1 - stride) * (1 - air) * still;
      const breath = Math.sin(t * 1.9) * still;

      stand.position.y = lerp(y, BENCH_SEAT_HEIGHT + 0.01, sit);
      stand.rotation.x = -rise * 0.2 * air * (1 - sit);

      // The body: two small dips a step when walking, one long bound when running.
      const bob = walk * 0.012 * Math.cos(beat * 2 + 0.6) + gallop * 0.03 * Math.sin(beat - 0.5);
      body.position.set(
        bodyRest.x + idle * (1 - sit) * 0.0025 * Math.sin(t * 0.7),
        bodyRest.y + bob * size - gallop * 0.01 - (landDip / scale) * 1.5 + (breath * 0.003 - 0.11 * lerp(1, size, 0.35) * sit),
        bodyRest.z - 0.02 * size * sit,
      );
      const bound = gallop * Math.sin(beat - 1.15);
      body.rotation.set((-0.62 - 0.35 * (size - 1)) * sit - bound * 0.09, 0, walk * 0.035 * Math.sin(beat));
      const flex = gallop * 0.2 * Math.sin(beat + 0.35);
      hips.rotation.set(flex - 0.18 * sit + air * 0.14 * rise, walk * 0.06 * Math.sin(beat), 0);
      chest.rotation.set(-flex * 0.7 - 0.1 * sit, -walk * 0.05 * Math.sin(beat), 0);
      const full = 1 + breath * 0.012 * (1 - gallop);
      chest.scale.set(full, full, 1);

      // The head stays level and looks about when there is nothing to do.
      const look = idle * (0.26 * Math.sin(t * 0.43) * smooth(Math.abs(Math.sin(t * 0.21)) * 1.6) + 0.04 * Math.sin(t * 1.3));
      const level = -(body.rotation.x + chest.rotation.x + stand.rotation.x);
      neck.rotation.set(level * 0.5 + gallop * 0.2, look * 0.4, 0);
      head.rotation.set(level * 0.5 - gallop * 0.12 + idle * 0.03 * Math.sin(t * 0.61) + walk * 0.025 * Math.cos(beat * 2), look * 0.6, idle * 0.07 * Math.sin(t * 0.37 + 1));
      scarf?.rotation.set(walk * 0.1 * Math.sin(beat * 2) - gallop * (0.34 + 0.16 * Math.sin(beat)) - air * 0.3 * rise - 0.1 * sit, 0, 0.03 * still * Math.sin(t * 1.4));

      // A flick of one ear now and then, and ears back when running.
      ears.forEach((ear, i) => {
        const flick = near((t + i * 3.1) % 6.7, 0.12, 0.12) * idle;
        ear.rotation.set(-0.3 * gallop - 0.12 * air, (i ? 1 : -1) * 0.16 * gallop, (i ? -1 : 1) * (0.2 * flick + 0.06 * gallop));
      });
      // Eyes close for a moment every few seconds.
      const shut = still * blink(t);
      for (const eye of eyes) eye.scale.y = 1 - 0.92 * shut;

      // The tail follows itself, each part a little after the one before.
      tail.forEach((part, i) => {
        const late = sway - i * 0.55;
        const side = still * (0.045 + 0.035 * stride) * (wag > 1 ? 1.6 : 1) * Math.sin(late) * (i === 0 ? 0.6 : 1);
        const up = still * 0.02 * Math.sin(late * 0.8 + 1);
        const back = [0, -0.26, -0.3, -0.16, 0.1, 0.12][i]! * gallop;
        part.rotation.set(up + back + (i === 0 ? 0.7 * sit : 0) + (i > 0 && i < 4 ? -0.07 * air * rise : 0), i === 0 ? side : 0, side);
      });

      // Legs last: the body is where it will be, and each paw goes to its own place.
      body.updateWorldMatrix(true, true);
      toModel.copy(model.matrixWorld).invert();
      for (const leg of legs) {
        const w = pawStep(turn + leg.walkAt, 0.54, 0.3 * size, (leg.front ? 0.075 : 0.062) * size);
        const g = pawStep(turn + leg.runAt, 0.36, 0.42 * size, (leg.front ? 0.075 : 0.07) * size);
        let z = leg.ball.z + (w.z * walk + g.z * gallop) + (leg.front ? 0.02 : 0.03) * gallop;
        let up = w.y * walk + g.y * gallop;
        let tip = w.tip * walk + g.tip * gallop * (leg.front ? 0.65 : 1);
        // In the air: pushed off behind on the way up, reaching for the ground on the way down.
        const airZ = leg.front ? 0.06 - 0.05 * rise : -0.07 - 0.09 * rise;
        z = lerp(z, leg.ball.z + airZ, air);
        up = lerp(up, leg.front ? 0.1 + 0.03 * rise : 0.05 - 0.02 * rise, air);
        tip = lerp(tip, leg.front ? 0.75 : 0.6, air);
        // Sitting: front legs straight under the chest, hind feet flat beside them.
        z = lerp(z, leg.front ? leg.ball.z - 0.045 * size : leg.ball.z + 0.145 * size, sit);
        up *= 1 - sit;
        tip = lerp(tip, leg.front ? 0 : -1.05, sit);

        const c = Math.cos(tip);
        const s = Math.sin(tip);
        const flat = leg.front ? 0 : 0.085 * sit;
        reachTo(leg, toModel, up + flat + leg.ankle.y * c - leg.ankle.z * s, z + leg.ankle.y * s + leg.ankle.z * c, tip);
      }
      if (lantern) {
        swing.set(still * (0.05 * Math.sin(t * 1.7) + walk * 0.12 * Math.sin(beat * 2)) + gallop * (0.2 + 0.14 * Math.sin(beat)) - 0.5 * sit, 0, still * 0.05 * Math.sin(t * 1.3 + 1));
        lantern.parent!.updateWorldMatrix(true, false);
        hangUpright(lantern, model, swing);
      }
    },
  };
}
