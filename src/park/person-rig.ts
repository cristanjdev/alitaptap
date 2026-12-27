import * as THREE from 'three';
import type { CharacterFrameState } from './character-loader.ts';
import { BENCH_SEAT_HEIGHT } from './layout.ts';
import { blink, boneOf, hangUpright, makeLimb, pawStep, reachTo, smooth, TAU } from './limbs.ts';

/**
 * Moves the characters that stand upright (scripts/characters/props.py). The Lantern Keeper and Tala
 * walk: their feet stay planted and their knees bend to follow. The Diwata has no feet to see, so
 * she glides, with her gown, hair and wings following after.
 */

const { lerp, clamp } = THREE.MathUtils;

/** True when the model has the bones this file moves. */
export const isPerson = (model: THREE.Object3D): boolean => Boolean(model.getObjectByName('armL_3'));

/** `model` faces +z with its feet at 0; `stand` carries it up when it jumps or sits on a bench. */
export function makePersonRig(model: THREE.Object3D, stand: THREE.Object3D, scale: number): { animate: (state: CharacterFrameState) => void } {
  const [body, chest, neck, head] = ['body', 'chest', 'neck', 'head'].map((name) => boneOf(model, name)) as [THREE.Object3D, THREE.Object3D, THREE.Object3D, THREE.Object3D];
  const eyes = [boneOf(model, 'eyeL'), boneOf(model, 'eyeR')];
  const some = (name: string) => model.getObjectByName(name);
  const [cape, scarf, staff, lantern, bag, buddy] = [some('cape'), some('scarf'), some('staff'), some('lantern'), some('bag'), some('buddy')];
  const gown = [some('gown1'), some('gown2'), some('gown3')].filter((o) => o !== undefined);
  const hair = [some('hair1'), some('hair2'), some('hair3')].filter((o) => o !== undefined);
  const wings = ['U', 'D'].flatMap((row) => ['L', 'R'].map((side) => ({ bone: some(`wing${row}${side}`), side: side === 'L' ? 1 : -1, late: row === 'U' ? 0 : 0.9 })));
  const glides = gown.length > 0;

  const legs = glides ? [] : (['L', 'R'] as const).map((side) => ({ ...makeLimb(model, `leg${side}`, 1), left: side === 'L' }));
  const arms = (['L', 'R'] as const).map((side) => ({ ...makeLimb(model, `arm${side}`, -1), side: side === 'L' ? 1 : -1 }));
  const bodyRest = body.position.clone();
  const hipHeight = bodyRest.y;
  const size = legs[0] ? (legs[0].a + legs[0].b) / 0.46 : 1;
  // Where the ball of the foot is from the ankle.
  const toe = 0.062 * lerp(1, size, 0.5);
  // How high it all moves up for the seat of a bench: sitting on it, not in it.
  const seat = BENCH_SEAT_HEIGHT + (glides ? 0.1 : 0.075 * lerp(1, size, 0.5)) - hipHeight * scale;

  const toModel = new THREE.Matrix4();
  const swing = new THREE.Euler();
  let [turn, lastPhase, aloft, going, pace, drift, flutter] = [0, 0, 0, 0, 0, 0, 0];

  return {
    animate({ t, dt = 0, y, vy, stride: walking, run: running, walkPhase, air: height, sit, landDip, reducedMotion }) {
      const still = reducedMotion ? 0 : 1;
      aloft = reducedMotion ? height : aloft + (height - aloft) * Math.min(1, dt * 18);
      const ease = reducedMotion ? 1 : Math.min(1, dt * 9);
      const stride = (going += (walking - going) * ease);
      const run = (pace += (running - pace) * ease);
      const air = aloft * (1 - sit);
      const rise = clamp(vy / 5.4, -1, 1);
      turn += (Math.max(0, walkPhase - lastPhase) / TAU) * lerp(1.35, 1.25, run);
      lastPhase = walkPhase;
      drift += dt * (1.3 + stride * 2 + run * 2.4);
      flutter += dt * (4.5 + stride * 5 + run * 5 + air * 8);
      const beat = turn * TAU;
      const move = stride * (1 - air) * (1 - sit);
      const walk = move * (1 - run);
      const jog = move * run;
      const idle = (1 - stride) * (1 - air) * still;
      const breath = Math.sin(t * 1.7) * still;
      const step = Math.cos(beat);

      const hover = glides ? 0.09 + 0.022 * Math.sin(t * 1.5) * still : 0;
      stand.position.y = lerp(y + hover, seat + hover * 0.15, sit);
      stand.rotation.x = -rise * 0.07 * air;

      // The body dips as each foot lands, leans into a run, and turns a little with every step.
      const bob = walk * 0.013 * Math.cos(beat * 2 + 2.6) + jog * 0.028 * Math.sin(beat * 2 - 1.9);
      const lean = glides ? (0.13 * walk + 0.3 * jog) : (0.03 * walk + 0.17 * jog) - 0.05 * sit;
      const twist = glides ? 0 : walk * 0.09 + jog * 0.15;
      body.position.set(
        bodyRest.x + (glides ? 0 : idle * (1 - sit) * 0.004 * Math.sin(t * 0.6)),
        bodyRest.y + (glides ? 0 : bob * size - (0.012 * walk + 0.028 * jog) * size) + breath * 0.002 - (landDip / scale) * (glides ? 0.6 : 1.3),
        bodyRest.z,
      );
      body.rotation.set(lean, -twist * step, glides ? 0 : walk * 0.022 * Math.sin(beat));
      chest.rotation.set(0.012 * breath + 0.05 * jog + air * 0.06 * rise, twist * 1.7 * step, 0);

      // The head stays level and looks about when there is nothing to do.
      const look = idle * (0.3 * Math.sin(t * 0.41) * smooth(Math.abs(Math.sin(t * 0.19)) * 1.6) + 0.03 * Math.sin(t * 1.1));
      const level = -(body.rotation.x + chest.rotation.x) * 0.85;
      const ahead = -(body.rotation.y + chest.rotation.y);
      neck.rotation.set(level * 0.5, look * 0.35 + ahead * 0.5, 0);
      head.rotation.set(level * 0.5 + idle * 0.03 * Math.sin(t * 0.57) + walk * 0.015 * Math.cos(beat * 2), look * 0.65 + ahead * 0.5, idle * 0.035 * Math.sin(t * 0.33 + 1));
      const shut = still * blink(t);
      for (const eye of eyes) eye.scale.y = 1 - 0.92 * shut;

      body.updateWorldMatrix(true, true);
      toModel.copy(model.matrixWorld).invert();

      for (const leg of legs) {
        const from = turn + (leg.left ? 0 : 0.5);
        const w = pawStep(from + 0.3, 0.6, 0.36 * size, 0.055 * size);
        const g = pawStep(from + 0.19, 0.38, 0.5 * size, 0.15 * size);
        const forward = leg.left ? 1 : -1;
        let z = leg.rest.z + toe + w.z * walk + (g.z - 0.03 * size) * jog;
        let up = w.y * walk + g.y * jog;
        let tip = w.tip * walk + g.tip * 1.35 * jog;
        // In the air: one knee up in front, the other leg trailing.
        z = lerp(z, leg.rest.z + toe + (leg.left ? 0.12 : -0.1) * size, air);
        up = lerp(up, (leg.left ? 0.13 : 0.05) * size + forward * 0.02 * rise, air);
        tip = lerp(tip, leg.left ? 0.35 : 0.7, air);
        const c = Math.cos(tip);
        const s = Math.sin(tip);
        reachTo(leg, toModel, up + leg.rest.y * c + toe * s, z + leg.rest.y * s - toe * c, tip, 0.5);
        // Sitting: thighs along the seat, feet hanging in front and swinging a little.
        const dangle = still * 0.07 * Math.sin(t * 1.25 + forward * 0.8) * (size < 0.8 ? 2 : 1);
        leg.upper.rotation.x = lerp(leg.upper.rotation.x, -1.44, sit);
        leg.lower.rotation.x = lerp(leg.lower.rotation.x, 1.4 + dangle, sit);
        leg.end.rotation.x = lerp(leg.end.rotation.x, 0.1, sit);
      }

      for (const arm of arms) {
        if (glides) continue; // The Diwata holds her light in both hands.
        const right = arm.side < 0;
        if (right && staff) {
          // The staff is planted like a third foot, and carried when running.
          const s = pawStep(turn + 0.8, 0.6, 0.24, 0.05);
          reachTo(arm, toModel,
            arm.rest.y + s.y * walk + (0.06 + 0.02 * Math.sin(beat * 2)) * jog + 0.1 * air,
            arm.rest.z + s.z * walk + 0.05 * step * jog + 0.05 * sit, 0, 0);
          continue;
        }
        // The other arm swings against the leg on its side.
        const carries = right && lantern !== undefined;
        const loose = carries ? 0.45 : cape ? 0.6 : 1;
        const back = arm.side * step * loose;
        const hang = still * 0.02 * Math.sin(t * 1.1 + arm.side);
        arm.upper.rotation.set(
          lerp(hang + back * (0.42 * walk + 0.75 * jog) - (carries ? 0.25 * jog : 0) - 0.35 * air, carries ? -0.85 : -0.5, sit),
          0,
          arm.side * ((cape ? 0.02 : 0.06) * jog + 0.3 * air * (cape ? 0.4 : 1)),
        );
        arm.lower.rotation.x = lerp(-0.16 * walk * (1 - back) - (cape ? 0.5 : 0.95) * jog * (carries ? 0.5 : 1) - 0.25 * air, carries ? -0.35 : -0.6, sit);
      }

      // Cloth and what they carry follow after.
      cape?.rotation.set(walk * (0.05 + 0.02 * Math.sin(beat * 2)) + jog * (0.17 + 0.05 * Math.sin(beat * 2)) - air * rise * 0.1 - lean * 0.3, 0, still * 0.012 * Math.sin(t * 0.9) + walk * 0.02 * Math.sin(beat));
      cape?.scale.set(1 + 0.09 * sit + 0.05 * air, 1 - 0.27 * sit, 1 + 0.09 * sit + 0.05 * air);
      scarf?.rotation.set(-walk * 0.06 * (1 + Math.sin(beat * 2)) - jog * (0.25 + 0.14 * Math.sin(beat * 2)) + still * 0.02 * Math.sin(t * 1.4) + air * 0.25 * Math.min(0, rise), 0, walk * 0.05 * Math.sin(beat));
      bag?.rotation.set(walk * 0.1 * Math.sin(beat * 2 - 0.6) + jog * 0.2 * Math.sin(beat * 2 - 0.6), 0, 0.04 * walk + 0.1 * jog);
      buddy?.rotation.set(-lean * 0.7 + jog * 0.03 * Math.sin(beat * 2), 0, still * 0.03 * Math.sin(t * 0.8));

      // The gown, the hair and the wings of the one who glides.
      gown.forEach((part, i) => {
        const wave = still * Math.sin(drift - i * 0.8);
        const trail = [0.1, 0.16, 0.2][i]! * walk + [0.2, 0.26, 0.3][i]! * jog + (i ? 0.1 : 0) * air * rise;
        part.rotation.set(lerp(trail + wave * (0.02 + 0.03 * stride), [-1.4, 1.36, 0.02][i]! + wave * 0.02, sit), 0, still * (0.02 + 0.012 * i) * Math.sin(drift * 0.8 - i * 0.9) * (1 - sit));
        // Folded over the seat, the wide skirt takes less room.
        const slim = 1 - [0.25, 0.1, 0][i]! * sit;
        part.scale.set(1, 1, slim);
      });
      hair.forEach((part, i) => {
        const wave = still * Math.sin(drift * 0.9 - i * 0.8 + 1);
        part.rotation.set(0.1 * walk + 0.22 * jog - 0.12 * air * rise + wave * (0.02 + 0.03 * stride), 0, still * 0.03 * Math.sin(drift * 0.7 - i * 0.7));
      });
      for (const { bone, side, late } of wings) {
        const beatWing = still * Math.sin(flutter - late);
        bone?.rotation.set(0, side * ((0.1 + 0.1 * stride + 0.12 * air) * beatWing + 0.1 * stride), side * 0.04 * beatWing);
      }

      if (staff) {
        staff.parent!.updateWorldMatrix(true, false);
        swing.set(walk * 0.05 * Math.sin(beat) + jog * 0.16 + air * 0.08, 0, 0);
        hangUpright(staff, model, swing);
      }
      if (lantern) {
        lantern.parent!.updateWorldMatrix(true, false);
        swing.set(still * 0.05 * Math.sin(t * 1.7) + walk * 0.13 * Math.sin(beat * 2 + 0.5) + jog * (0.2 + 0.13 * Math.sin(beat * 2)), 0, still * 0.04 * Math.sin(t * 1.3 + 1));
        hangUpright(lantern, model, swing);
      }
    },
  };
}
