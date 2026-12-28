import * as THREE from 'three';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { FAVOURITES } from '../shared/types.ts';
import { buildGifts, flowerPlaces, FULL, thingPlaces } from '../src/park/lantern-gifts.ts';

const FRAME = 1 / 60;

function lantern() {
  const petal = new THREE.MeshBasicMaterial();
  const flyBody = new THREE.MeshBasicMaterial();
  const gifts = buildGifts(
    { wood: null, petal, center: new THREE.MeshBasicMaterial(), glow: new THREE.Texture(), flyBody, flyWing: new THREE.MeshBasicMaterial(), flash: () => 1 },
    new THREE.Vector3(),
    new THREE.Vector3(),
  );
  const madeOf = (material: THREE.Material): number => {
    let count = -1;
    gifts.group.traverse((o) => {
      if (o instanceof THREE.InstancedMesh && o.material === material) count = o.count;
    });
    return count;
  };
  let time = 0;
  const run = (seconds: number, calm = false) => {
    for (let t = 0; t < seconds; t += FRAME) gifts.update(1, (time += FRAME), FRAME, calm);
  };
  return { gifts, run, fireflies: () => madeOf(flyBody), flowers: () => madeOf(petal) };
}

describe('what people left, inside the lantern', () => {
  beforeAll(() => {
    const context = { createRadialGradient: () => ({ addColorStop: () => undefined }), fillRect: () => undefined };
    vi.stubGlobal('document', { createElement: () => ({ getContext: () => context }) });
  });
  afterAll(() => vi.unstubAllGlobals());

  it('has one firefly for each light and one flower for each sampaguita', () => {
    const { gifts, run, fireflies, flowers } = lantern();
    for (const n of [0, 1, 7, 42, 3]) {
      gifts.set(n, n, n, 'ball');
      run(0.1);
      gifts.settle();
      run(0.1);
      expect(fireflies()).toBe(n);
      expect(flowers()).toBe(n);
    }
  });

  it('stops when it is full', () => {
    const { gifts, run, fireflies, flowers } = lantern();
    gifts.set(5000, 5000, 5000, 'fish');
    run(0.1, true);
    expect(fireflies()).toBe(FULL.lights);
    expect(flowers()).toBe(FULL.sampaguita);
  });

  it('counts a new firefly only once it has come in, and loses none meanwhile', () => {
    const { gifts, run, fireflies } = lantern();
    gifts.set(5, 0, 0, null);
    run(1);
    gifts.set(6, 0, 0, null);
    gifts.awaitLight();
    run(0.5);
    expect(fireflies()).toBe(5);
    gifts.lightIn(0.1, 0.1, 0.2);
    run(FRAME);
    expect(fireflies()).toBe(6);
  });

  it('keeps a gift waiting until the door is open, through a shut door too', () => {
    const { gifts, run } = lantern();
    gifts.set(0, 0, 1, 'ball');
    expect(gifts.letFall()).toBe(false);
    gifts.drop('favourite', true);
    gifts.settle();
    run(2);
    expect(gifts.letFall()).toBe(true);
    expect(gifts.letFall()).toBe(false);
  });

  it('keeps every flower and thing apart and off the floor below', () => {
    expect(flowerPlaces()).toHaveLength(FULL.sampaguita);
    for (const places of [flowerPlaces(), ...FAVOURITES.map(thingPlaces)]) {
      places.forEach((a, i) => {
        expect(a.y).toBeGreaterThanOrEqual(0);
        places.slice(i + 1).forEach((b) => expect(Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)).toBeGreaterThan(0.03));
      });
    }
    for (const kind of FAVOURITES) expect(thingPlaces(kind)).toHaveLength(FULL.favourite);
  });

  it('stacks balls so that none goes into another', () => {
    const balls = thingPlaces('ball');
    balls.forEach((a, i) => balls.slice(i + 1).forEach((b) => expect(Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)).toBeGreaterThan(0.148)));
  });
});
