import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { ropeOf, type LanternRow, type RowFrame } from './lantern-flight.ts';

/**
 * What today is for the pet, spelled by little paper lanterns on a rope that is tied to the tree.
 * They hang in the park like the big lantern does, so they come closer and go back with it. Where
 * they hang is given in CSS px, for the camera at rest: beside the lantern, over the pet's name.
 */

/** Seconds to come and go, and between one light and the next. */
const FADE = 0.32;
const LIGHT_EVERY = 0.11;
const LIGHT_SECONDS = 0.7;

const TILE = { w: 512, h: 176, across: 2 };

/** A place on the rope, in CSS px: y counts down. */
type Point = [x: number, y: number];

/** Each letter as the paper around a lantern, with the letter in front. */
function paperTexture(letters: readonly string[], anisotropy: number): THREE.CanvasTexture {
  const cv = document.createElement('canvas');
  cv.width = TILE.w * TILE.across;
  cv.height = TILE.h * Math.ceil(letters.length / TILE.across);
  const ctx = cv.getContext('2d')!;
  letters.forEach((letter, i) => {
    const { w, h } = TILE;
    ctx.save();
    ctx.translate((i % TILE.across) * w, Math.floor(i / TILE.across) * h);
    ctx.beginPath();
    ctx.rect(0, 0, w, h);
    ctx.clip();
    // Brightest where the light is behind it, darker round the sides and at both ends.
    const light = ctx.createRadialGradient(w / 2, h * 0.54, 6, w / 2, h * 0.54, w * 0.29);
    light.addColorStop(0, '#FFEFC2');
    light.addColorStop(0.42, '#F8D68E');
    light.addColorStop(0.75, '#E0A653');
    light.addColorStop(1, '#A8662A');
    ctx.fillStyle = light;
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(134, 78, 26, 0.3)';
    ctx.lineWidth = 2;
    for (let k = 1; k < 7; k++) {
      ctx.beginPath();
      ctx.moveTo(0, (h * k) / 7);
      ctx.lineTo(w, (h * k) / 7);
      ctx.stroke();
    }
    ctx.fillStyle = '#3A1A0A';
    ctx.font = '650 118px "Fraunces Variable", Georgia, serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.fillText(letter, w / 2, h / 2 + 42);
    ctx.restore();
  });
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
  return tex;
}

/** Everything below is a letter's width across, and hangs from 0. */
const PAPER = { top: -0.2, bottom: -1.12 };

function paperGeometry(tile: number, tiles: number): THREE.LatheGeometry {
  const outline = Array.from({ length: 13 }, (_, i) => {
    const t = i / 12;
    return new THREE.Vector2(0.24 + 0.125 * Math.sin(Math.PI * t) ** 0.75, PAPER.bottom + (PAPER.top - PAPER.bottom) * t);
  });
  // Half round to start with, so the seam is behind and the letter in front.
  const geometry = new THREE.LatheGeometry(outline, 24, -Math.PI, 2 * Math.PI);
  const rows = Math.ceil(tiles / TILE.across);
  const uv = geometry.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, ((tile % TILE.across) + uv.getX(i)) / TILE.across, 1 - (Math.floor(tile / TILE.across) + 1 - uv.getY(i)) / rows);
  }
  return geometry;
}

function fittings(): THREE.BufferGeometry {
  const piece = (top: number, bottom: number, height: number, y: number) => new THREE.CylinderGeometry(top, bottom, height, 16).translate(0, y, 0);
  return mergeGeometries([piece(0.013, 0.013, 0.19, -0.085), piece(0.19, 0.27, 0.07, -0.19), piece(0.26, 0.2, 0.06, -1.13), piece(0.012, 0.012, 0.1, -1.19)]);
}

interface Little {
  hang: THREE.Group;
  paper: THREE.MeshStandardMaterial;
  glow: THREE.SpriteMaterial;
  x: number;
  /** Its letter is turned to the camera. */
  facing: number;
}

interface Hung {
  row: LanternRow;
  littles: Little[];
  rope: THREE.Mesh;
  knot: THREE.Mesh;
  /** Where the rope is tied, in the world, and how thick the wood is there (CSS px). */
  tie: THREE.Vector3;
  thick: number;
}

export interface LanternRowsParts {
  /** The trunk and branches the ropes are tied to. */
  wood: THREE.Object3D[];
  glow: THREE.Texture;
  anisotropy: number;
}

export function buildRows({ wood, glow, anisotropy }: LanternRowsParts) {
  const group = new THREE.Group();
  group.visible = false;
  const matFitting = new THREE.MeshStandardMaterial({ color: '#4A2C18', roughness: 0.7, transparent: true });
  const matRope = new THREE.MeshStandardMaterial({ color: '#C7A872', emissive: '#6B4A1C', emissiveIntensity: 0.4, roughness: 0.9, transparent: true });
  const fitting = fittings();
  let papers: THREE.CanvasTexture | null = null;
  let hung: Hung[] = [];
  let frame: RowFrame | null = null;
  /** Where the rows are to be: the ones that hang, others that wait until those are gone, or none. */
  let wanted: LanternRow[] | null = null;
  let shown = 0;
  let age = 0;
  const wordOf = (rows: readonly LanternRow[]) => rows.map((row) => row.letters.map((one) => one.letter).join('')).join(' ');

  const clear = () => {
    for (const { littles, rope, knot } of hung) {
      rope.geometry.dispose();
      knot.geometry.dispose();
      for (const { hang, paper, glow: halo } of littles) {
        hang.traverse((one) => one instanceof THREE.Mesh && one.geometry !== fitting && one.geometry.dispose());
        paper.dispose();
        halo.dispose();
      }
    }
    group.clear();
    papers?.dispose();
    papers = null;
    hung = [];
  };

  const hang = (rows: readonly LanternRow[]) => {
    clear();
    const letters = [...new Set(rows.flatMap((row) => row.letters.map((one) => one.letter)))];
    papers = paperTexture(letters, anisotropy);
    hung = rows.map((row) => {
      const littles = row.letters.map(({ letter, x }): Little => {
        const paper = new THREE.MeshStandardMaterial({ map: papers, emissiveMap: papers, color: '#E8BE80', emissive: '#FFD894', emissiveIntensity: 0, roughness: 0.75, transparent: true });
        const halo = new THREE.SpriteMaterial({ map: glow, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
        const sprite = new THREE.Sprite(halo);
        sprite.position.set(0, -0.66, -0.2);
        sprite.scale.setScalar(2.7);
        // Behind all the paper, not over the lantern next to it.
        sprite.renderOrder = -1;
        const one = new THREE.Group();
        one.add(new THREE.Mesh(fitting, matFitting), new THREE.Mesh(paperGeometry(letters.indexOf(letter), letters.length), paper), sprite);
        group.add(one);
        return { hang: one, paper, glow: halo, x, facing: 0 };
      });
      const rope = new THREE.Mesh(new THREE.BufferGeometry(), matRope);
      const knot = new THREE.Mesh(new THREE.BufferGeometry(), matRope);
      group.add(rope, knot);
      return { row, littles, rope, knot, tie: new THREE.Vector3(), thick: 0 };
    });
  };

  const caster = new THREE.Raycaster();
  const eye = new THREE.Vector3();
  const spot = new THREE.Vector3();
  /** The first wood that the rope comes to as it goes on past its last lantern. */
  const findTie = (one: Hung, at: RowFrame) => {
    const { at: ropeAt, last } = ropeOf(one.row);
    const seen = (x: number, level = ropeAt(x)) => {
      spot.set(x, -level, 0).applyMatrix4(group.matrixWorld);
      caster.set(eye.set(...at.eye), spot.sub(eye).normalize());
      return caster.intersectObjects(wood, false)[0]?.point ?? null;
    };
    // The tree may not have been drawn yet.
    for (const branch of wood) branch.updateWorldMatrix(true, false);
    one.knot.visible = true;
    const step = one.row.pitch * 0.2;
    const from = Math.max(last + one.row.pitch * 0.5, at.centre - at.unit * 1.5);
    const to = at.centre + at.unit * 1.2;
    for (let x = from; x < to; x += step) {
      const near = seen(x);
      if (!near) continue;
      let far = x;
      // Straight across the wood from there, however it leans.
      const level = ropeAt(x);
      const fine = step / 3;
      while (far + fine < x + at.unit * 0.8 && seen(far + fine, level)) far += fine;
      one.thick = Math.max(step, far - x);
      one.tie.copy(seen((x + far) / 2, level) ?? near);
      return;
    }
    // No wood there: it goes on behind the lantern, out of sight.
    one.knot.visible = false;
    one.thick = at.unit * 0.3;
    one.tie.set(at.centre, -Math.max(ropeAt(at.centre), one.row.top), -at.unit).applyMatrix4(group.matrixWorld);
  };

  const inverse = new THREE.Matrix4();
  const lay = (one: Hung, at: RowFrame) => {
    const { row, littles, rope, knot, tie, thick } = one;
    const { at: ropeAt, first, last } = ropeOf(row);
    for (const little of littles) {
      little.hang.position.set(little.x, -ropeAt(little.x), 0);
      little.hang.scale.setScalar(row.pitch);
      little.facing = Math.atan2(at.centre - little.x, at.distance);
    }
    const end = tie.clone().applyMatrix4(inverse.copy(group.matrixWorld).invert());
    const points: Point[] = [];
    // It comes from far outside the picture, also when the camera goes back.
    const outside = -at.width * 2;
    for (let i = 0; i < 6; i++) points.push([outside + ((first - outside) * i) / 6, 0]);
    points.push([first, 0]);
    row.letters.forEach(({ x }, i) => {
      points.push([x, 0]);
      const next = row.letters[i + 1];
      // Between two weights it is a little higher.
      if (next) points.push([(x + next.x) / 2, -0.025 * row.pitch]);
    });
    points.push([last, 0]);
    const line = points.map(([x, lift]) => new THREE.Vector3(x, -(ropeAt(x) + lift), 0));
    // From the last lantern it goes to the tree, further back.
    const bend = last + (end.x - last) * 0.45;
    const way = new THREE.QuadraticBezierCurve3(line[line.length - 1]!, new THREE.Vector3(bend, -ropeAt(bend), end.z * 0.2), end);
    line.push(...way.getPoints(5).slice(1));
    rope.geometry.dispose();
    rope.geometry = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(line, false, 'centripetal'), 150, row.pitch * 0.021, 6);

    // Twice round the wood.
    const depth = 1 - end.z / at.distance;
    const radius = Math.max(row.pitch * 0.12, (thick / 2) * depth + row.pitch * 0.03);
    const turn = (dy: number) => new THREE.TorusGeometry(radius, row.pitch * 0.026, 6, 28).rotateX(Math.PI / 2 - 0.16).translate(0, dy, 0);
    knot.geometry.dispose();
    knot.geometry = mergeGeometries([turn(0), turn(-row.pitch * 0.055)]);
    knot.position.set(end.x, end.y, end.z - radius);
  };

  const place = (at: RowFrame) => {
    group.position.set(...at.position);
    group.rotation.y = at.turn;
    group.scale.setScalar(at.scale);
    group.updateMatrixWorld(true);
  };
  const same = (a: RowFrame, b: RowFrame) => Math.abs(a.scale / b.scale - 1) < 1e-5 && a.position.every((n, i) => Math.abs(n - b.position[i]!) < 1e-4);

  return {
    group,
    set(rows: LanternRow[] | null) {
      wanted = rows && rows.length > 0 ? rows : null;
      if (!wanted || hung.length === 0 || wordOf(wanted) !== wordOf(hung.map((one) => one.row))) return;
      // The same words, at another place.
      wanted.forEach((row, i) => {
        const one = hung[i]!;
        one.row = row;
        one.littles.forEach((little, k) => (little.x = row.letters[k]!.x));
      });
      frame = null;
    },
    /** `at` is where the camera at rest sees them; `awake` whether the big lantern shines. */
    update(at: RowFrame, awake: boolean, time: number, dt: number, calm: boolean) {
      const right = wanted !== null && hung.length > 0 && wordOf(wanted) === wordOf(hung.map((one) => one.row));
      const to = awake && right ? 1 : 0;
      shown = calm ? to : Math.max(0, Math.min(1, shown + (Math.sign(to - shown) * dt) / FADE));
      if (Math.abs(to - shown) < 0.001) shown = to;
      if (shown === 0) {
        group.visible = false;
        age = 0;
        if (awake && wanted && !right) {
          hang(wanted);
          frame = null;
        }
        if (!awake || !wanted) return;
      }
      if (!frame || !same(frame, at)) {
        place(at);
        if (!frame) for (const one of hung) findTie(one, at);
        frame = at;
        for (const one of hung) lay(one, at);
      }
      group.visible = shown > 0;
      age += dt;
      matFitting.opacity = matRope.opacity = shown;
      let nth = 0;
      for (const { littles } of hung) {
        for (const { hang: one, paper, glow: halo, facing } of littles) {
          const k = calm ? 1 : Math.max(0, Math.min(1, (age - 0.35 - nth * LIGHT_EVERY) / LIGHT_SECONDS));
          const lit = k * k * (3 - 2 * k);
          paper.opacity = shown;
          paper.emissiveIntensity = 0.1 + 1 * lit;
          halo.opacity = 0.2 * lit * shown;
          // Each on its own in the breeze.
          one.rotation.z = calm ? 0 : Math.sin(time * 1.15 + nth * 0.8) * 0.032 + Math.sin(time * 2.3 + nth * 2.1) * 0.012;
          one.rotation.x = calm ? 0 : Math.sin(time * 0.9 + nth * 1.7) * 0.04;
          one.rotation.y = facing + (calm ? 0 : Math.sin(time * 0.5 + nth * 2.4) * 0.09);
          nth += 1;
        }
      }
    },
    /** The letters again, once their font is here. */
    redraw() {
      if (!papers) return;
      const rows = hung.map((one) => one.row);
      hang(rows);
      frame = null;
    },
    /** One lantern, unseen, so that its shaders are ready before it is needed. */
    prepare() {
      hang([{ letters: [{ letter: 'A', x: 0 }, { letter: 'B', x: 1 }], top: 0, pitch: 1 }]);
      for (const { rope, knot } of hung) rope.geometry = knot.geometry = new THREE.TorusGeometry(1, 0.1, 3, 6);
    },
    dispose() {
      clear();
      fitting.dispose();
      matFitting.dispose();
      matRope.dispose();
    },
  };
}
