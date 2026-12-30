import { describe, expect, it } from 'vitest';
import { envelopeLayout, envelopePose, FLAP_LENGTH, flapShape, NOTCH, OPENING_MS } from '../src/lib/envelope.ts';

describe('where the envelope goes', () => {
  const screens = [[320, 568], [320, 640], [360, 740], [390, 844], [820, 1180], [844, 390], [1000, 700], [1366, 620], [1536, 763], [1920, 1080]] as const;
  it.each(screens)('%i by %i: the card, the buttons and the close button all fit', (w, h) => {
    const at = envelopeLayout(w, h);
    const cardTop = at.openTop + at.cardInset - at.rise;
    expect(at.width).toBeLessThanOrEqual(w);
    expect(cardTop).toBeGreaterThanOrEqual(0);
    expect(at.openTop + at.actionsTop + (at.stacked ? 92 : 48)).toBeLessThanOrEqual(h);
    expect(at.actionsTop).toBeGreaterThan(at.sealY + at.sealRadius);
    expect(at.close.top).toBeGreaterThanOrEqual(0);
    expect(at.close.left + 44).toBeLessThanOrEqual(w);
  });
  it.each(screens)('%i by %i: the envelope is big enough to hold the card', (w, h) => {
    const at = envelopeLayout(w, h);
    const cardHeight = (at.cardWidth - 2 * at.cardBorder) * (630 / 1200) + 2 * at.cardBorder;
    expect(at.cardWidth).toBeLessThan(at.width);
    expect(at.cardInset + cardHeight).toBeLessThan(at.height);
  });
});

describe('the opening', () => {
  const frames = Array.from({ length: Math.ceil(OPENING_MS / 8) + 1 }, (_, i) => envelopePose(i * 8));
  it('starts closed and ends with the flap back and the card out', () => {
    expect(envelopePose(0)).toEqual({ turn: 0, curl: 0, lowered: 0, risen: 0 });
    const end = envelopePose(OPENING_MS);
    expect(end.turn).toBeCloseTo(Math.PI);
    expect(end.curl).toBe(0);
    expect(end.lowered).toBe(1);
    expect(end.risen).toBe(1);
  });
  it('never jumps between two frames', () => {
    let last = flapShape(0, 0);
    for (const pose of frames) {
      const now = flapShape(pose.turn, pose.curl);
      expect(Math.abs(now.low - last.low)).toBeLessThan(9);
      expect(Math.abs(now.high - last.high)).toBeLessThan(9);
      last = now;
    }
  });
  it('the card only leaves once the flap is out of its way', () => {
    for (const pose of frames) if (pose.risen > 0.02) expect(flapShape(pose.turn, pose.curl).low).toBeLessThan(6);
  });
  it('the tip lifts before the fold turns, and slides out from under the seal', () => {
    const early = frames.find((pose) => pose.curl > 0.9)!;
    expect(early.turn).toBeLessThan(0.35);
    expect(flapShape(early.turn, early.curl).low).toBeLessThan(FLAP_LENGTH - 4);
  });
});

it('while the card is late the flap still opens, and nothing else moves', () => {
  const late = envelopePose(2000, 2000 - 480);
  expect(late.turn).toBeCloseTo(Math.PI);
  expect(late.lowered).toBe(0);
  expect(late.risen).toBe(0);
});

describe('the flap', () => {
  it('closed shows only its outside, and covers the dip in the front', () => {
    const shape = flapShape(0, 0);
    expect(shape.inside.path).toBe('');
    expect(shape.low).toBeCloseTo(FLAP_LENGTH);
    expect(shape.low).toBeGreaterThan(NOTCH);
  });
  it('bent shows both sides, and lying back only its inside', () => {
    const bent = flapShape(0.6, 1.3);
    expect(bent.outside.path).not.toBe('');
    expect(bent.inside.path).not.toBe('');
    const back = flapShape(Math.PI, 0);
    expect(back.outside.path).toBe('');
    expect(back.high).toBeCloseTo(-FLAP_LENGTH);
  });
});
