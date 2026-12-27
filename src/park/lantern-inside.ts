import * as THREE from 'three';
import { buildGifts, type GiftParts, type LanternGifts } from './lantern-gifts.ts';
import { onShade, PHOTO_RADIUS, PHOTO_Y, PHOTO_Z, SHADE_HEIGHT, SHADE_RADIUS, SHADE_Y, WINDOW, windowBevel, windowRing } from './lantern-shape.ts';

/**
 * The photo's frame as a door, and the space behind it. What people left there is in
 * lantern-gifts.ts.
 */

/**
 * The hinge: upright, left of the frame. The frame curves forward with the wall, so the hinge has
 * to stand out from it, or the frame would scrape along the wall as it starts to turn.
 */
const HINGE_X = -0.74;
const HINGE_Z = 0.875;
/** And the little it lifts off as it leaves its seat. */
const LIFT = 0.03;
const FLOOR_Y = -0.49;
/** The door's inner side, behind the photo. */
const DOOR_BACK = PHOTO_Z - 0.055;

const DISH = new THREE.Vector3(-0.27, FLOOR_Y, 0.3);
const THING = new THREE.Vector3(0.24, FLOOR_Y, 0.3);

export interface InsideParts extends Omit<GiftParts, 'wood'> {
  wood: THREE.MeshStandardMaterial;
  darkWood: THREE.Material;
  brass: THREE.MeshStandardMaterial;
  portrait: THREE.Texture;
  paper: THREE.Texture;
  shade: THREE.BufferGeometry;
}

export interface LanternInside {
  gifts: LanternGifts;
  /** `angle` and `latch` of the door, `light` 0 to 1. */
  update: (now: { angle: number; latch: number; light: number; time: number; dt: number; calm: boolean }) => void;
  /** Where the word for the door goes. */
  spots: { shut: THREE.Object3D; open: THREE.Object3D };
  /** What can be pointed at: the opening, and the open door. */
  opening: THREE.Object3D;
  leafHit: THREE.Object3D;
  dispose: () => void;
}

const eased = (k: number): number => k * k * (3 - 2 * k);
const mark = (parent: THREE.Object3D, x: number, y: number, z: number): THREE.Object3D => {
  const spot = new THREE.Object3D();
  spot.position.set(x, y, z);
  parent.add(spot);
  return spot;
};

/** The edge of the opening in the shade: a short way in, so the wall has a thickness. */
function jamb(around = 56): THREE.BufferGeometry {
  const position: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  for (let i = 0; i <= around; i++) {
    const angle = (i / around) * Math.PI * 2;
    const [x, y] = [Math.cos(angle) * WINDOW, Math.sin(angle) * WINDOW];
    position.push(x, y, onShade(x), x, y, onShade(x) - 0.09);
    uv.push((i / around) * 4, 0, (i / around) * 4, 0.12);
    if (i < around) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 2, i * 2 + 1, i * 2 + 3);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}

/** Closes the inside where the round of words is, with the wall's own panes carried on across it. */
function backWall(): THREE.BufferGeometry {
  const flat = new THREE.PlaneGeometry(1.436, SHADE_HEIGHT, 24, 1);
  const position = flat.getAttribute('position');
  const uv = flat.getAttribute('uv');
  for (let i = 0; i < position.count; i++) {
    const [x, y] = [position.getX(i), position.getY(i)];
    position.setZ(i, -0.73);
    uv.setXY(i, (Math.atan2(x, -0.73) / (2 * Math.PI) + 1) % 1, y / SHADE_HEIGHT + 0.5);
  }
  return flat;
}

/** Takes the photo's own parts into a door. `front` is the lantern's front, without photo or frame. */
export function buildInside(front: THREE.Group, photo: THREE.MeshBasicMaterial, parts: InsideParts): LanternInside {
  // The door, around its hinge.
  const door = new THREE.Group();
  door.position.set(HINGE_X, 0, HINGE_Z);
  const leaf = new THREE.Group();
  leaf.position.set(-HINGE_X, 0, -HINGE_Z);
  door.add(leaf);
  const bothSides = parts.wood.clone();
  bothSides.side = THREE.DoubleSide;
  const bevel = new THREE.Mesh(windowBevel(64), bothSides);
  bevel.position.y = SHADE_Y;
  const frame = new THREE.Mesh(windowRing(12, 72), parts.brass);
  frame.position.y = SHADE_Y;
  const picture = new THREE.Mesh(new THREE.CircleGeometry(PHOTO_RADIUS + 0.004, 64), photo);
  picture.position.set(0, PHOTO_Y, PHOTO_Z);
  // Its inner side, like a locket's: the photo again, in a brass edge.
  const rim = new THREE.Mesh(new THREE.CylinderGeometry(PHOTO_RADIUS + 0.004, PHOTO_RADIUS + 0.004, PHOTO_Z - DOOR_BACK, 56, 1, true), bothSides);
  rim.rotation.x = Math.PI / 2;
  rim.position.set(0, PHOTO_Y, (PHOTO_Z + DOOR_BACK) / 2);
  const innerPhoto = new THREE.MeshBasicMaterial({ map: parts.portrait, toneMapped: false });
  const inner = new THREE.Mesh(new THREE.CircleGeometry(0.558, 64), innerPhoto);
  inner.rotation.y = Math.PI;
  inner.position.set(0, PHOTO_Y, DOOR_BACK - 0.004);
  const innerRing = new THREE.Mesh(new THREE.TorusGeometry(0.58, 0.03, 10, 72), parts.brass);
  innerRing.position.set(0, PHOTO_Y, DOOR_BACK);
  leaf.add(bevel, frame, picture, rim, inner, innerRing);

  // Small flat fittings have little to mirror here, so theirs is a duller brass, or they turn black.
  const fitting = parts.brass.clone();
  fitting.metalness = 0.35;
  fitting.roughness = 0.42;
  fitting.color.set('#C08F3E');
  const pin = new THREE.CylinderGeometry(0.023, 0.023, 0.05, 14);
  const strap = new THREE.BoxGeometry(0.1, 0.075, 0.018);
  const plate = new THREE.BoxGeometry(0.075, 0.14, 0.014);
  const bracket = new THREE.BoxGeometry(0.1, 0.03, 0.016);
  const plateAt = Math.asin(-HINGE_X / SHADE_RADIUS) + 0.05;
  const plateX = -Math.sin(plateAt) * (SHADE_RADIUS + 0.008);
  const plateZ = Math.cos(plateAt) * (SHADE_RADIUS + 0.008);
  for (const y of [SHADE_Y - 0.25, SHADE_Y + 0.25]) {
    for (const [part, k] of [[front, -1], [door, 0], [front, 1]] as const) {
      const knuckle = new THREE.Mesh(pin, fitting);
      if (part === front) knuckle.position.set(HINGE_X, y + k * 0.053, HINGE_Z);
      else knuckle.position.y = y;
      part.add(knuckle);
    }
    const arm = new THREE.Mesh(strap, fitting);
    arm.position.set(0.045, y, -0.022);
    arm.rotation.y = 0.46;
    door.add(arm);
    const fixed = new THREE.Mesh(plate, fitting);
    fixed.position.set(plateX, y, plateZ);
    fixed.rotation.y = -plateAt;
    front.add(fixed);
    for (const k of [-1, 1]) {
      const out = new THREE.Mesh(bracket, fitting);
      out.position.set((plateX + HINGE_X) / 2, y + k * 0.053, (plateZ + HINGE_Z) / 2);
      out.rotation.y = -Math.atan2(HINGE_Z - plateZ, HINGE_X - plateX);
      front.add(out);
    }
  }
  front.add(door);

  // The latch: a small brass bar on the wall that lies across the frame.
  const latch = new THREE.Group();
  const latchAt = Math.asin(0.775 / SHADE_RADIUS);
  latch.position.set(Math.sin(latchAt) * (SHADE_RADIUS + 0.052), SHADE_Y, Math.cos(latchAt) * (SHADE_RADIUS + 0.052));
  latch.rotation.y = latchAt;
  const turning = new THREE.Group();
  const bar = new THREE.Mesh(new THREE.CapsuleGeometry(0.021, 0.15, 5, 12), fitting);
  bar.rotation.z = Math.PI / 2;
  bar.scale.z = 0.6;
  bar.position.x = -0.052;
  const knob = new THREE.Mesh(new THREE.SphereGeometry(0.032, 16, 12), fitting);
  knob.position.z = 0.012;
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.017, 0.022, 0.06, 12), fitting);
  stem.rotation.x = Math.PI / 2;
  stem.position.z = -0.03;
  turning.add(bar, knob);
  latch.add(turning, stem);
  front.add(latch);

  // Behind it. Drawn only while the door is not quite shut.
  const inside = new THREE.Group();
  inside.visible = false;
  front.add(inside);
  const edge = new THREE.Mesh(windowRing(8, 72, WINDOW + 0.004, 0.018), parts.brass);
  const thickness = new THREE.Mesh(jamb(), bothSides);
  edge.position.set(0, SHADE_Y, -0.045);
  thickness.position.set(0, SHADE_Y, -0.03);
  const wallLight = { value: 0 };
  const wallPaper = new THREE.MeshBasicMaterial({ map: parts.paper, color: '#C98A3E', side: THREE.DoubleSide, fog: false, toneMapped: false });
  wallPaper.onBeforeCompile = (shader) => {
    shader.uniforms.uLight = wallLight;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\n varying vec3 vWithin;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n vWithin = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n varying vec3 vWithin;\n uniform float uLight;')
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        // Warm around the middle, dim towards the floor, the roof and the sides.
        vec2 off = vec2(vWithin.x * 1.05, (vWithin.y - 0.1) * 1.3);
        diffuseColor.rgb *= uLight * mix(0.16, 0.92, exp(-dot(off, off) * 1.7));`,
      );
  };
  const wall = new THREE.Mesh(parts.shade, wallPaper);
  wall.scale.set(0.985, 1, 0.985);
  wall.position.y = SHADE_Y;
  const far = new THREE.Mesh(backWall(), wallPaper);
  far.position.y = SHADE_Y;
  const ground = new THREE.CircleGeometry(0.99, 48);
  const at = ground.getAttribute('position');
  for (let i = 0; i < at.count; i++) at.setY(i, Math.max(-0.71, at.getY(i)));
  const floor = new THREE.Mesh(ground, parts.wood);
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = FLOOR_Y;
  const step = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.24, 0.03), parts.darkWood);
  step.position.set(0, FLOOR_Y - 0.115, 0.7);
  const roof = new THREE.Mesh(new THREE.CircleGeometry(1, 32), parts.darkWood);
  roof.rotation.x = Math.PI / 2;
  roof.position.y = 0.78;
  inside.add(edge, thickness, wall, far, floor, step, roof);

  const gifts = buildGifts({ ...parts, wood: parts.wood.map }, DISH, THING);
  inside.add(gifts.group);

  // Through the gap, while the door is only a little open.
  const leak = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: parts.glow, color: '#FFC566', transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }),
  );
  leak.position.set(0.68, SHADE_Y, 0.88);
  leak.scale.set(0.62, 1.5, 1);
  inside.add(leak);

  const opening = new THREE.Mesh(new THREE.CircleGeometry(WINDOW, 24), wallPaper);
  opening.position.set(0, SHADE_Y, 0.82);
  opening.visible = false;
  const leafHit = new THREE.Mesh(new THREE.CylinderGeometry(WINDOW, WINDOW, 0.2, 24), wallPaper);
  leafHit.rotation.x = Math.PI / 2;
  leafHit.position.set(0, SHADE_Y, 0.85);
  leafHit.visible = false;
  front.add(opening);
  leaf.add(leafHit);

  const spots = {
    shut: mark(front, 0, -0.71, 1.06),
    open: mark(leaf, 0, -0.8, 0.8),
  };

  const update: LanternInside['update'] = ({ angle, latch: turned, light, time, dt, calm }) => {
    door.rotation.y = -angle;
    door.position.z = HINGE_Z + LIFT * eased(Math.min(1, angle / 0.12));
    turning.rotation.z = eased(turned) * (Math.PI / 2);
    inside.visible = angle > 0.0005;
    innerPhoto.color.copy(photo.color).multiplyScalar(0.94);
    if (!inside.visible) {
      gifts.settle();
      return;
    }
    // The more fireflies, the brighter the inside.
    wallLight.value = light * (0.72 + 0.38 * gifts.glow());
    leak.material.opacity = light * 0.75 * Math.min(1, angle / 0.2) * Math.max(0, 1 - Math.max(0, angle - 0.3) / 0.9);

    gifts.update(light, time, dt, calm);
  };

  return {
    gifts,
    update,
    spots,
    opening,
    leafHit,
    dispose: gifts.dispose,
  };
}
