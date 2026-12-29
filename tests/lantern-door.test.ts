import { describe, expect, it } from 'vitest';
import { DOOR_AJAR, DOOR_OPEN, moveDoor, moveSway, newDoor, newSway, type DoorWish } from '../src/park/lantern-door.ts';
import { boardRoom, boardScale, ASIDE, closeupDistance, closeupPose, ropeOf, rowFrame, doorRoom, glide, NEARING } from '../src/park/lantern-flight.ts';

const FRAME = 1 / 60;
const run = (door: ReturnType<typeof newDoor>, wish: DoorWish, seconds: number, how = {}) => {
  const angles: number[] = [];
  for (let t = 0; t < seconds; t += FRAME) {
    moveDoor(door, wish, FRAME, how);
    angles.push(door.angle);
  }
  return angles;
};

describe("the lantern's door", () => {
  it('turns its latch before it moves, and only latches again once shut', () => {
    const door = newDoor();
    run(door, 'open', 0.2);
    expect(door.latch).toBeGreaterThan(0.5);
    expect(door.angle).toBe(0);
    run(door, 'open', 3);
    expect(door.latch).toBe(1);
    for (let t = 0; t < 5 && door.angle > 0; t += FRAME) {
      moveDoor(door, 'shut', FRAME);
      if (door.angle > 0) expect(door.latch).toBe(1);
    }
    run(door, 'shut', 1.5);
    expect(door).toMatchObject({ latch: 0, angle: 0, speed: 0 });
  });

  it('starts slowly, swings, and slows to a stop without going past', () => {
    const angles = run(newDoor(), 'open', 3.5);
    const steps = angles.map((a, i) => a - (angles[i - 1] ?? 0));
    const fastest = steps.indexOf(Math.max(...steps));
    expect(angles[fastest]!).toBeGreaterThan(DOOR_OPEN * 0.15);
    expect(angles[fastest]!).toBeLessThan(DOOR_OPEN * 0.7);
    expect(angles.at(-1)!).toBeCloseTo(DOOR_OPEN, 2);
    expect(Math.max(...angles)).toBeLessThan(DOOR_OPEN * 1.02);
  });

  it('never goes through its frame, at any frame rate', () => {
    for (const dt of [1 / 144, 1 / 30, 0.05]) {
      const door = newDoor();
      for (let t = 0; t < 3; t += dt) moveDoor(door, 'open', dt);
      for (let t = 0; t < 4; t += dt) {
        moveDoor(door, 'shut', dt);
        expect(door.angle).toBeGreaterThanOrEqual(0);
      }
      expect(door.angle).toBe(0);
    }
  });

  it('opens a little while pointed at, and comes to rest however fast the pointer comes and goes', () => {
    const door = newDoor();
    run(door, 'ajar', 2.5);
    expect(door.angle).toBeCloseTo(DOOR_AJAR, 2);
    for (let i = 0; i < 30; i++) run(door, i % 2 ? 'ajar' : 'shut', 0.05);
    expect(door.angle).toBeLessThan(DOOR_AJAR * 1.1);
    run(door, 'shut', 2);
    expect(door).toMatchObject({ latch: 0, angle: 0 });
  });

  it('is shut in time when the visitor leaves, and at once without motion', () => {
    const door = newDoor();
    run(door, 'open', 3);
    run(door, 'shut', 0.42, { quick: true });
    expect(door.angle).toBeLessThan(0.02);
    moveDoor(door, 'open', FRAME, { calm: true });
    expect(door.angle).toBe(DOOR_OPEN);
    moveDoor(door, 'shut', FRAME, { calm: true });
    expect(door).toMatchObject({ latch: 0, angle: 0 });
  });

  it('makes the lantern lean and turn a little, then hang quietly', () => {
    const [door, sway] = [newDoor(), newSway()];
    let most = 0;
    for (let t = 0; t < 12; t += FRAME) {
      moveDoor(door, 'open', FRAME);
      moveSway(sway, door, FRAME);
      most = Math.max(most, Math.abs(sway.lean), Math.abs(sway.turn));
    }
    expect(most).toBeGreaterThan(0.02);
    expect(most).toBeLessThan(0.09);
    expect(Math.abs(sway.turn)).toBeLessThan(0.002);
    expect(sway.lean).toBeGreaterThan(0.015);
  });
});

describe('room for the open door', () => {
  const FOV = Math.tan((38 * Math.PI) / 360);
  const sizes: [number, number, boolean][] = [[1536, 763, true], [1366, 650, true], [1180, 600, true], [2560, 1200, true], [1024, 768, false], [820, 1100, false], [390, 780, false], [320, 640, false], [740, 360, false]];
  it.each(sizes)('keeps the door and the lantern in view at %i × %i', (width, height, beside) => {
    const insets = { top: beside ? 60 : 130, bottom: 100, aside: beside ? Math.round(width * ASIDE) : 0 };
    const distance = closeupDistance(width, height, insets);
    const { back, right } = doorRoom(width, height, insets, distance);
    const unit = height / (2 * FOV * distance * back);
    const middle = width / 2 + insets.aside + right;
    // Clear of the words on the left, which end before 46.6% of the width.
    expect(middle - 2.36 * unit).toBeGreaterThanOrEqual((beside ? width * 0.466 : 12) - 0.01);
    expect(middle + 1.3 * unit).toBeLessThanOrEqual(width - 11.99);
  });

  it('comes closer on a sideways phone, so the inside can be seen', () => {
    const insets = { top: 90, bottom: 100, aside: 0 };
    expect(doorRoom(740, 360, insets, closeupDistance(740, 360, insets)).back).toBeLessThan(0.8);
  });

  it.each([[1536, 763], [1251, 620], [2560, 1200]])('slides between its two places at %i × %i, without a jump', (width, height) => {
    const place = (aside: number) => {
      const insets = { top: 60, bottom: 100, aside };
      return width / 2 + aside + doorRoom(width, height, insets, closeupDistance(width, height, insets)).right;
    };
    const aside = Math.round(width * ASIDE);
    for (let a = 1; a <= aside; a++) {
      expect(place(a)).toBeGreaterThan(place(a - 1));
      expect(place(a) - place(a - 1)).toBeLessThan(4);
    }
  });
});

describe('coming close and going back', () => {
  it('sets off softly, does not go past, and keeps its speed when it is sent back halfway', () => {
    const it = { at: 0, speed: 0 };
    const steps: number[] = [];
    let last = 0;
    const move = (to: number, seconds: number) => {
      for (let t = 0; t < seconds; t += FRAME) {
        steps.push(glide(it, to, NEARING, FRAME) - last);
        last = it.at;
      }
    };
    move(300, 1.5);
    expect(it.at).toBeCloseTo(300, 0);
    expect(it.at).toBeLessThanOrEqual(300);
    expect(steps[0]!).toBeLessThan(Math.max(...steps) * 0.6);
    move(0, 0.12);
    move(300, 1.5);
    const changes = steps.slice(1).map((s, i) => Math.abs(s - steps[i]!));
    expect(Math.max(...changes)).toBeLessThan(9);
  });
});

describe('the boards for today', () => {
  it('need no more room for one, and a little more for each after it', () => {
    expect(boardRoom(0, 560)).toBe(0);
    expect(boardRoom(1, 560)).toBe(0);
    const [two, three] = [boardRoom(2, 560), boardRoom(3, 560)];
    expect(two).toBeGreaterThan(30);
    expect(three).toBeGreaterThan(two);
    expect(three).toBeLessThan(140);
  });

  it('are larger where the lantern is small, so they can be read', () => {
    expect(boardScale(165)).toBe(1);
    expect(boardScale(50)).toBeGreaterThan(1.4);
    expect(boardScale(10)).toBe(1.6);
    expect(boardRoom(1, 180)).toBeGreaterThan(0);
  });
});

describe('the little lanterns beside the big one', () => {
  const row = { letters: [100, 160, 220, 280].map((x) => ({ letter: 'A', x })), top: 200, pitch: 60 };

  it('hang from a rope that is lowest in the middle and goes on up past the last', () => {
    const { at, first, last } = ropeOf(row);
    expect(at(190)).toBeGreaterThan(at(100));
    expect(at(100)).toBeCloseTo(at(280));
    expect(at(last)).toBeCloseTo(200);
    expect(at(last + 100)).toBeLessThan(200);
    // No corner where the lanterns end.
    expect(at(first) - at(first - 1)).toBeCloseTo(at(first + 1) - at(first), 1);
  });

  it('are where the page has their place, seen by the camera at rest', () => {
    const [w, h, insets] = [1536, 763, { top: 60, bottom: 100, aside: 270 }] as const;
    const at = rowFrame(w, h, insets, 1.1);
    const { target } = closeupPose(closeupDistance(w, h, { ...insets, aside: w * ASIDE }));
    // The middle of the picture, on the plane, lies on the line from the camera through its target.
    const [x, y] = [at.centre * at.scale, -(h / 2 - 20) * at.scale];
    const spot = [at.position[0] + Math.cos(at.turn) * x, at.position[1] + y, at.position[2] - Math.sin(at.turn) * x];
    const way = (to: readonly number[]) => {
      const d = to.map((n, i) => n - at.eye[i]!);
      return d.map((n) => n / Math.hypot(...d));
    };
    way(spot).forEach((n, i) => expect(n).toBeCloseTo(way(target)[i]!, 6));
  });
});
