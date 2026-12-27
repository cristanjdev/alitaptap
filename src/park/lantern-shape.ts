import * as THREE from 'three';

/**
 * The parts of the capiz lantern that the park's small lanterns and the close-up must share.
 * The shade has two round windows: the pet's photo in front, the family's words at the back.
 */

/** The shade: its size, and the height of its middle above the lantern's. */
export const SHADE_RADIUS = 1.04;
export const SHADE_HEIGHT = 1.56;
export const SHADE_Y = 0.02;
/** The photo, just inside the shade. */
export const PHOTO_RADIUS = 0.6;
export const PHOTO_Y = 0.02;
export const PHOTO_Z = 0.8;
/** The ledge around the shade's foot, where the sampaguita rest. */
export const LEDGE_RADIUS = 1.17;
export const LEDGE_Y = -0.79;

/** The window's edge, a little wider than the photo. */
export const WINDOW = 0.665;
/** Half the width of the pieces of shade that have a window in them. */
const PANEL = 0.8;

/** How far forward the shade's wall is, `x` to the side of its middle. */
export const onShade = (x: number): number => Math.sqrt(SHADE_RADIUS * SHADE_RADIUS - x * x);

/** The round shade with its windows towards +z and -z, around y = 0. The panes tile as on a cylinder. */
export function shadeWithWindows(aside = 10, perSide = 12): THREE.BufferGeometry {
  const position: number[] = [];
  const normal: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  const add = (angle: number, y: number) => {
    const [x, z] = [Math.sin(angle), Math.cos(angle)];
    position.push(x * SHADE_RADIUS, y, z * SHADE_RADIUS);
    normal.push(x, 0, z);
    uv.push(angle / (2 * Math.PI), y / SHADE_HEIGHT + 0.5);
  };
  const half = SHADE_HEIGHT / 2;

  // The panels in front and at the back: rings of points from the window's edge out to a rectangle.
  const rectangle: [number, number][] = [];
  for (let i = 0; i < perSide; i++) rectangle.push([PANEL, -half + (i / perSide) * SHADE_HEIGHT]);
  for (let i = 0; i < perSide; i++) rectangle.push([PANEL - (i / perSide) * 2 * PANEL, half]);
  for (let i = 0; i < perSide; i++) rectangle.push([-PANEL, half - (i / perSide) * SHADE_HEIGHT]);
  for (let i = 0; i < perSide; i++) rectangle.push([-PANEL + (i / perSide) * 2 * PANEL, -half]);
  const rings = 3;
  const count = rectangle.length;
  for (const turn of [0, Math.PI]) {
    const first = position.length / 3;
    for (let r = 0; r <= rings; r++) {
      for (const [x, y] of rectangle) {
        const k = WINDOW / Math.hypot(x, y);
        const out = k + (1 - k) * (r / rings);
        add(turn + Math.asin((x * out) / SHADE_RADIUS), y * out);
      }
    }
    for (let r = 0; r < rings; r++) {
      for (let i = 0; i < count; i++) {
        const a = first + r * count + i;
        const b = first + r * count + ((i + 1) % count);
        index.push(a, a + count, b, b, a + count, b + count);
      }
    }
  }

  // The two sides between them.
  const edge = Math.asin(PANEL / SHADE_RADIUS);
  for (const turn of [0, Math.PI]) {
    const first = position.length / 3;
    for (let i = 0; i <= aside; i++) {
      const angle = turn + edge + (i / aside) * (Math.PI - 2 * edge);
      add(angle, -half);
      add(angle, half);
    }
    for (let i = 0; i < aside; i++) {
      const a = first + i * 2;
      index.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(index);
  return geometry;
}

/** The brass edge of the window, curved with the shade. */
export function windowRing(tubeSides = 8, around = 44, radius = WINDOW + 0.012, tube = 0.03): THREE.BufferGeometry {
  const ring = new THREE.TorusGeometry(radius, tube, tubeSides, around);
  const position = ring.getAttribute('position');
  for (let i = 0; i < position.count; i++) position.setZ(i, position.getZ(i) + onShade(position.getX(i)));
  return ring;
}

/** The bevel from the window's edge back to the photo, so there is no gap to see through. */
export function windowBevel(around = 48): THREE.BufferGeometry {
  const position: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  for (let i = 0; i <= around; i++) {
    const angle = (i / around) * Math.PI * 2;
    const [x, y] = [Math.cos(angle), Math.sin(angle)];
    position.push(x * WINDOW, y * WINDOW, onShade(x * WINDOW), x * PHOTO_RADIUS, y * PHOTO_RADIUS, PHOTO_Z);
    uv.push((i / around) * 4, 0.12, (i / around) * 4, 0);
    if (i < around) index.push(i * 2, i * 2 + 2, i * 2 + 1, i * 2 + 1, i * 2 + 2, i * 2 + 3);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}
