import * as THREE from 'three';

/** Shared by the characters with a skeleton: steps, and legs or arms that bend to reach a place. */

const { clamp } = THREE.MathUtils;
export const TAU = Math.PI * 2;
export const smooth = (x: number): number => {
  const k = clamp(x, 0, 1);
  return k * k * (3 - 2 * k);
};
/** 0 away from the moment, 1 at it. */
export const near = (x: number, at: number, width: number): number => smooth(1 - Math.abs(x - at) / width);

/** How far the eyes are closed: a blink every few seconds. */
export const blink = (t: number): number => Math.max(near(t % 4.3, 0.1, 0.1), near((t + 1.9) % 11.7, 0.1, 0.1));

export interface Step {
  /** Forward of where the foot stands. */
  z: number;
  /** Above the ground. */
  y: number;
  /** Heel up, toes down. */
  tip: number;
}

/** Where a foot is in its step: on the ground, moving back under the body, then lifted forward again. */
export function pawStep(turn: number, onGround: number, reach: number, lift: number): Step {
  const u = turn - Math.floor(turn);
  if (u < onGround) {
    const k = u / onGround;
    return { z: reach * (0.5 - k), y: 0, tip: 0.55 * smooth((k - 0.62) / 0.38) };
  }
  const k = (u - onGround) / (1 - onGround);
  return { z: reach * (smooth(k) - 0.5), y: lift * Math.sin(Math.PI * k) ** 1.2, tip: 0.55 * (1 - smooth(k * 1.25)) + 0.5 * Math.sin(Math.PI * k) * (1 - k) };
}

export interface Limb {
  upper: THREE.Object3D;
  lower: THREE.Object3D;
  /** The foot or hand. */
  end: THREE.Object3D;
  parent: THREE.Object3D;
  /** Which way the middle joint bends: 1 forward, -1 back. */
  bend: number;
  a: number;
  b: number;
  upperRest: number;
  lowerRest: number;
  /** Where its end is when standing still. */
  rest: THREE.Vector3;
}

/** The angle of a limb seen from the side: 0 hangs straight down, and grows as it swings back. */
const hang = (y: number, z: number): number => Math.atan2(-z, -y);
export const near0 = (angle: number): number => Math.atan2(Math.sin(angle), Math.cos(angle));

/** A bone of the model by its name. */
export function boneOf(model: THREE.Object3D, name: string): THREE.Object3D {
  const found = model.getObjectByName(name);
  if (!found) throw new Error(`The character has no "${name}" bone`);
  return found;
}

/** `name` gives the bones `name_1`, `name_2` and `name_3`. The model must be standing as it was made. */
export function makeLimb(model: THREE.Object3D, name: string, bend: number): Limb {
  model.updateMatrixWorld(true);
  const toModel = new THREE.Matrix4().copy(model.matrixWorld).invert();
  const [upper, lower, end] = [1, 2, 3].map((n) => boneOf(model, `${name}_${n}`)) as [THREE.Object3D, THREE.Object3D, THREE.Object3D];
  const [p, q, r] = [upper, lower, end].map((o) => new THREE.Vector3().setFromMatrixPosition(o.matrixWorld).applyMatrix4(toModel)) as [THREE.Vector3, THREE.Vector3, THREE.Vector3];
  return {
    upper, lower, end, parent: upper.parent!, bend,
    a: Math.hypot(q.y - p.y, q.z - p.z), b: Math.hypot(r.y - q.y, r.z - q.z),
    upperRest: hang(q.y - p.y, q.z - p.z), lowerRest: hang(r.y - q.y, r.z - q.z),
    rest: r,
  };
}

const inModel = new THREE.Matrix4();
const top = new THREE.Vector3();

/**
 * Bends the limb so its end is at (y, z) in the model, tipped by `tip`. `toModel` is the inverse of
 * the model's world matrix, and the bones above must be up to date. `shortest` keeps a leg from
 * folding up past the hip.
 */
export function reachTo(limb: Limb, toModel: THREE.Matrix4, y: number, z: number, tip: number, shortest = 0.42): void {
  inModel.multiplyMatrices(toModel, limb.parent.matrixWorld);
  const m = inModel.elements;
  const lean = Math.atan2(m[6]!, m[5]!);
  top.copy(limb.upper.position).applyMatrix4(inModel);
  const long = limb.a + limb.b;
  const dy = shortest > 0 ? Math.min(y - top.y, -shortest * long) : y - top.y;
  const dz = z - top.z;
  // A limb slows down as it nears its full length, so it never snaps straight.
  const far = Math.hypot(dy, dz) / long;
  const reach = Math.max(Math.abs(limb.a - limb.b) + 0.012, long * (far < 0.9 ? far : 0.9 + 0.09 * Math.tanh((far - 0.9) / 0.09)));
  const inner = Math.acos(clamp((limb.a * limb.a + reach * reach - limb.b * limb.b) / (2 * limb.a * reach), -1, 1));
  const outer = Math.acos(clamp((limb.b * limb.b + reach * reach - limb.a * limb.a) / (2 * limb.b * reach), -1, 1));
  const line = hang(dy, dz);
  const upper = near0(line - limb.bend * inner - limb.upperRest);
  const lower = near0(line + limb.bend * outer - limb.lowerRest);
  limb.upper.rotation.x = near0(upper - lean);
  limb.lower.rotation.x = near0(lower - upper);
  limb.end.rotation.x = near0(tip - lower);
}

const turned = new THREE.Quaternion();
const modelTurned = new THREE.Quaternion();

/** Keeps something held or hung upright whatever its parent does, then lets it swing a little. */
export function hangUpright(part: THREE.Object3D, model: THREE.Object3D, swing: THREE.Euler): void {
  part.parent!.getWorldQuaternion(turned);
  model.getWorldQuaternion(modelTurned);
  // Upright in the model: undo the parent's turn, then add the swing.
  part.quaternion.setFromEuler(swing).premultiply(turned.invert().multiply(modelTurned));
}
