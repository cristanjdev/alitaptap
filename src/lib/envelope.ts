/** The share card's envelope: where it goes on a screen, and how its paper moves as it opens. */

/** Sizes below are for an envelope this wide; everything scales with it. */
export const ENVELOPE_WIDTH = 760;
const DEPTH = 420;
/** How far the flap's straight sides would reach before its tip is rounded off. */
const FLAP = 130;
const TIP = 22;
const TIP_START = FLAP * (1 - TIP / (ENVELOPE_WIDTH / 2));
/** From the fold to the end of the rounded tip. */
export const FLAP_LENGTH = TIP_START + (FLAP * TIP) / ENVELOPE_WIDTH;
/** The dip in the front's edge, always under the closed flap. */
export const NOTCH = 22;
/** The card's top edge, inside. */
const CARD_INSET = 14;
/** How much of the card stays in the envelope. */
const TUCK = 30;
const CARD_OUTER = 718;
const CARD_RATIO = 630 / 1200;

export interface EnvelopeLayout {
  /** The size of everything, against `ENVELOPE_WIDTH`. */
  scale: number;
  width: number;
  height: number;
  /** The envelope's top edge: closed in the middle of the screen, then lowered to make room for the card. */
  closedTop: number;
  openTop: number;
  cardWidth: number;
  cardBorder: number;
  cardInset: number;
  /** How far the card slides up. */
  rise: number;
  sealY: number;
  sealRadius: number;
  stacked: boolean;
  actionsTop: number;
  close: { left: number; top: number };
}

export function envelopeLayout(screenWidth: number, screenHeight: number): EnvelopeLayout {
  const at = (width: number) => {
    const scale = width / ENVELOPE_WIDTH;
    const stacked = width < 600;
    const cardBorder = Math.max(5, 9 * scale);
    const cardWidth = CARD_OUTER * scale;
    const cardHeight = (cardWidth - 2 * cardBorder) * CARD_RATIO + 2 * cardBorder;
    const sealY = (FLAP_LENGTH - 4) * scale;
    const sealRadius = Math.max(17, 27 * scale);
    const sealEnd = sealY + sealRadius;
    const actionsHeight = stacked ? 92 : 48;
    const actionsTop = sealEnd + (stacked ? 8 : 14);
    const beside = screenWidth >= width + 116;
    const shown = cardHeight - TUCK * scale;
    const needed = shown + actionsTop + actionsHeight + 12;
    return { scale, stacked, cardBorder, cardWidth, cardHeight, sealY, sealRadius, sealEnd, actionsHeight, actionsTop, beside, shown, needed, room: beside ? 16 : 56 };
  };

  let width = Math.min(ENVELOPE_WIDTH, screenWidth - 28);
  let fit = at(width);
  while (width > 250 && fit.needed + fit.room > screenHeight) {
    width -= 4;
    fit = at(width);
  }

  const { scale, stacked, cardHeight, sealEnd, actionsHeight, shown } = fit;
  const height = Math.max(DEPTH * scale, cardHeight + (CARD_INSET + 6) * scale, fit.actionsTop + actionsHeight + 12);
  // Sits a little above the middle; a deep envelope may run past the bottom of the screen.
  const cardTop = Math.max(fit.room, (screenHeight - fit.needed) * 0.42);
  const openTop = cardTop + shown;
  const seen = Math.min(height, screenHeight - openTop);
  const spare = (seen - sealEnd - actionsHeight) / 2;
  const actionsTop = stacked ? fit.actionsTop : sealEnd + Math.min(56, Math.max(14, spare));
  const right = (screenWidth + width) / 2;

  return {
    scale,
    width,
    height,
    // Room above for the flap, which opens before the envelope moves.
    closedTop: Math.max((FLAP_LENGTH + 8) * scale, (screenHeight - height) / 2),
    openTop,
    cardWidth: fit.cardWidth,
    cardBorder: fit.cardBorder,
    cardInset: CARD_INSET * scale,
    rise: shown + CARD_INSET * scale,
    sealY: fit.sealY,
    sealRadius: fit.sealRadius,
    stacked,
    actionsTop,
    close: fit.beside ? { left: right + 8, top: cardTop - 4 } : { left: right - 44, top: cardTop - 50 },
  };
}

// ---------- The opening, in ms ----------

const FLAP_FROM = 60;
const FLAP_TO = 1020;
/** The flap opens by itself; from here on the card has to be ready. */
export const LOWER_FROM = 480;
const LOWER_TO = 1320;
const CARD_FROM = 940;
const CARD_TO = 1820;
/** When the words on the envelope may appear. */
export const ACTIONS_AT = 1360;
export const OPENING_MS = CARD_TO;

const part = (time: number, from: number, to: number): number => Math.min(1, Math.max(0, (time - from) / (to - from)));
const smooth = (t: number): number => t * t * t * (t * (6 * t - 15) + 10);

export interface EnvelopePose {
  /** How far the flap has turned at its fold, in radians: 0 closed, π lying back. */
  turn: number;
  /** How much further the tip has turned than the fold: paper lifted by its tip bends. */
  curl: number;
  /** 0 to 1. */
  lowered: number;
  risen: number;
}

/** `held` is how long the envelope and card waited, with the flap going on without them. */
export function envelopePose(time: number, held = 0): EnvelopePose {
  const p = part(time, FLAP_FROM, FLAP_TO);
  const turn = Math.PI * smooth(part(p, 0.1, 1));
  // The tip comes out from under the wax first, and the rest of the paper follows it.
  const bend = p >= 1 ? 0 : 1.36 * Math.sin(Math.PI * p ** 0.62);
  return {
    turn,
    curl: Math.min(bend, Math.PI + 0.12 - turn),
    lowered: smooth(part(time - held, LOWER_FROM, LOWER_TO)),
    // Quick out of the envelope, slowing as it settles.
    risen: 1 - (1 - smooth(part(time - held, CARD_FROM, CARD_TO))) ** 1.35,
  };
}

// ---------- The flap ----------

const EYE = 1500;
const STEPS = 36;

/** Half the flap's width, this far from the fold. */
function halfWidth(along: number): number {
  if (along <= TIP_START) return (ENVELOPE_WIDTH / 2) * (1 - along / FLAP);
  return TIP * Math.sqrt(Math.max(0, 1 - (along - TIP_START) / (FLAP_LENGTH - TIP_START)));
}

export interface FlapFace {
  /** An SVG path; empty when this side can't be seen. */
  path: string;
  /** Where its shading starts and ends, and how lit it is there, 0 to 1. */
  from: number;
  to: number;
  lit: [number, number];
}

export interface FlapShape {
  outside: FlapFace;
  inside: FlapFace;
  /** The lowest and highest points, below the fold positive. */
  low: number;
  high: number;
  /** How far its tip is off the paper. */
  lift: number;
}

/** Light falls from the front and a little above. */
function lightOn(angle: number, side: 1 | -1): number {
  const facing = side * (0.5 * Math.sin(angle) + 0.866 * Math.cos(angle));
  return Math.min(1, 0.42 + 0.67 * Math.max(0, facing));
}

const round = (n: number): number => Math.round(n * 100) / 100;

/** The bent flap as the eye sees it: up to where the paper turns over its outside, after that its inside. */
export function flapShape(turn: number, curl: number): FlapShape {
  const rows: { x: number; y: number; angle: number }[] = [];
  const step = FLAP_LENGTH / STEPS;
  let y = 0;
  let z = 0;
  let low = 0;
  let high = 0;
  let lift = 0;
  for (let i = 0; i <= STEPS; i++) {
    const angle = turn + (curl * i) / STEPS;
    if (i > 0) {
      const middle = angle - curl / STEPS / 2;
      y += Math.cos(middle) * step;
      z += Math.sin(middle) * step;
    }
    const near = EYE / (EYE - z);
    rows.push({ x: halfWidth(i * step) * near, y: y * near, angle });
    low = Math.max(low, y * near);
    high = Math.min(high, y * near);
    lift = Math.max(lift, z);
  }
  let over = rows.findIndex((row) => row.angle > Math.PI / 2);
  if (over < 0) over = rows.length;

  const face = (from: number, to: number, side: 1 | -1): FlapFace => {
    const run = rows.slice(from, to);
    if (run.length < 2) return { path: '', from: 0, to: 1, lit: [1, 1] };
    const middle = ENVELOPE_WIDTH / 2;
    const down = run.map((row) => `${round(middle + row.x)} ${round(row.y)}`);
    const up = [...run].reverse().map((row) => `${round(middle - row.x)} ${round(row.y)}`);
    const first = run[0]!;
    const last = run[run.length - 1]!;
    return {
      path: `M${down.join('L')}L${up.join('L')}Z`,
      from: round(first.y),
      to: round(last.y === first.y ? first.y + 1 : last.y),
      lit: [lightOn(first.angle, side), lightOn(last.angle, side)],
    };
  };
  // Both sides share the row where the paper turns over, so no gap can show between them.
  return { outside: face(0, Math.min(over + 1, rows.length), 1), inside: face(Math.max(0, over === rows.length ? over : over - (over > 0 ? 1 : 0)), rows.length, -1), low, high, lift };
}
