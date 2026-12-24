import type { Favourite } from '../../shared/types.ts';

/**
 * What is written in the round window at the back of a lantern: the pet's life as a ring. A gold
 * line runs over the top from the day they were born to a firefly on the day they passed, with a
 * dot for each birthday and a sampaguita on adoption day. Breed, dates and place follow the edge;
 * the middle holds the name, the family's words and a favourite thing. What isn't known is left out.
 */

export interface LanternBack {
  name: string;
  /** The family's words, if they wrote any. */
  words: string | null;
  /** "Aspin · Girl" */
  kind: string;
  place: string | null;
  /** A day or only a year; empty when not known. */
  born: string;
  passed: string;
  favourite: { kind: Favourite; label: string } | null;
  /** Along the line, from 0 (born) to 1 (passed). */
  birthdays: number[];
  adopted: number | null;
}

/** The back before anything but the name is known. */
export const plainBack = (name: string): LanternBack => ({
  name, words: null, kind: '', place: null, born: '', passed: '', favourite: null, birthdays: [], adopted: null,
});

const SERIF = '"Fraunces Variable", Georgia, serif';
const SANS = '"Plus Jakarta Sans Variable", system-ui, sans-serif';

/**
 * Breaks a text into centred lines, `widthOf(i, count)` wide each. A word too long for its
 * line is cut where it reaches the edge. Null when it does not fit in `count` lines.
 */
export function breakLines(
  text: string,
  count: number,
  widthOf: (line: number, count: number) => number,
  measure: (text: string) => number,
): string[] | null {
  const lines: string[] = [];
  let line = '';
  const room = () => widthOf(lines.length, count);
  for (let word of text.split(/\s+/).filter(Boolean)) {
    if (line && measure(`${line} ${word}`) <= room()) {
      line = `${line} ${word}`;
      continue;
    }
    if (line) {
      lines.push(line);
      line = '';
    }
    while (lines.length < count && measure(word) > room()) {
      const letters = Array.from(word);
      let fits = letters.length - 1;
      while (fits > 1 && measure(letters.slice(0, fits).join('')) > room()) fits--;
      lines.push(letters.slice(0, Math.max(1, fits)).join(''));
      word = letters.slice(Math.max(1, fits)).join('');
    }
    if (lines.length >= count) return null;
    line = word;
  }
  if (line) lines.push(line);
  return lines.length <= count ? lines : null;
}

/** The biggest letters that fit; a very long text is cut short with an ellipsis. */
export function fitWords(
  text: string,
  sizes: readonly number[],
  layoutAt: (size: number) => { most: number; widthOf: (line: number, count: number) => number; measure: (text: string) => number },
): { size: number; lines: string[] } {
  for (const size of sizes) {
    const { most, widthOf, measure } = layoutAt(size);
    for (let count = 1; count <= most; count++) {
      const lines = breakLines(text, count, widthOf, measure);
      if (lines) return { size, lines };
    }
  }
  const size = sizes[sizes.length - 1]!;
  const { most, widthOf, measure } = layoutAt(size);
  const letters = Array.from(text.trim());
  let [fits, over] = [0, letters.length];
  let lines = ['…'];
  while (over - fits > 1) {
    const middle = (fits + over) >> 1;
    const shorter = breakLines(`${letters.slice(0, middle).join('').trimEnd()}…`, most, widthOf, measure);
    if (shorter) [fits, lines] = [middle, shorter];
    else over = middle;
  }
  return { size, lines };
}

function drawFirefly(ctx: CanvasRenderingContext2D, x: number, y: number, s: number): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(0.14);
  ctx.scale(s, s);
  const glow = ctx.createRadialGradient(0, 34, 2, 0, 34, 84);
  glow.addColorStop(0, 'rgba(255, 214, 92, 0.95)');
  glow.addColorStop(0.35, 'rgba(250, 196, 72, 0.42)');
  glow.addColorStop(1, 'rgba(250, 196, 72, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(-90, -60, 180, 180);
  ctx.fillStyle = 'rgba(122, 82, 44, 0.3)';
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.ellipse(side * 32, -4, 34, 13, side * -0.42, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = '#5B3A20';
  ctx.beginPath();
  ctx.ellipse(0, 4, 10, 24, 0, 0, Math.PI * 2);
  ctx.arc(0, -26, 8, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#FFF3B8';
  ctx.beginPath();
  ctx.ellipse(0, 31, 10, 13, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#5B3A20';
  ctx.lineWidth = 2.5;
  ctx.lineCap = 'round';
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(side * 3, -32);
    ctx.quadraticCurveTo(side * 6, -46, side * 15, -50);
    ctx.stroke();
  }
  ctx.restore();
}

const MIDDLE = 512;
const INK = '#4A2D18';
const BROWN = '#6E4724';
const GOLD = '#A8722A';
/** The gold line, the writing under it, and the writing along the bottom edge. */
const LINE_RADIUS = 432;
const TOP_RADIUS = 360;
const EDGE_RADIUS = 456;
/** Where the two dates sit, in radians from the bottom. */
const DATE_ANGLE = (58 * Math.PI) / 180;
/** The middle's writing keeps inside this circle, and this much to each side of the centre. */
const MIDDLE_RADIUS = 388;
const MIDDLE_HALF = 338;

/** A place along the line, from 0 at the left to 1 at the right, over the top. */
const alongLine = (share: number): [number, number] => [
  MIDDLE - Math.cos(share * Math.PI) * LINE_RADIUS,
  MIDDLE - Math.sin(share * Math.PI) * LINE_RADIUS,
];

/** How wide writing in the middle can be, at a height on the paper. */
export function middleWidth(y: number, size: number): number {
  const reach = Math.abs(y - MIDDLE) + size * 0.4;
  return 2 * Math.min(MIDDLE_HALF, Math.sqrt(Math.max(0, MIDDLE_RADIUS ** 2 - reach ** 2)));
}

/** Sets the biggest letters, from `size` down to `least`, that keep a line within `width`; after that it is cut, but not its `tail`. */
function fitLine(ctx: CanvasRenderingContext2D, text: string, width: number, size: number, least: number, tail = ''): { text: string; width: number } {
  let s = size;
  const set = () => (ctx.font = `600 ${s}px ${SANS}`);
  set();
  while (ctx.measureText(text).width > width && s > least) {
    s -= 1;
    set();
  }
  let letters = Array.from(text.slice(0, text.length - tail.length));
  let shown = text;
  while (ctx.measureText(shown).width > width && letters.length > 1) {
    letters = letters.slice(0, -1);
    shown = `${letters.join('').trimEnd()}…${tail}`;
  }
  return { text: shown, width: ctx.measureText(shown).width };
}

/** Writes along the edge, around `angle` radians clockwise from the top (or from the bottom, leftwards, with `below`). */
function writeAround(ctx: CanvasRenderingContext2D, text: string, radius: number, angle: number, below: boolean): void {
  const letters = Array.from(text);
  const whole = ctx.measureText(text).width;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  let before = 0;
  letters.forEach((letter, i) => {
    const after = ctx.measureText(letters.slice(0, i + 1).join('')).width;
    const turn = ((before + after) / 2 - whole / 2) / radius;
    before = after;
    ctx.save();
    ctx.translate(MIDDLE, MIDDLE);
    ctx.rotate(below ? angle - turn : angle + turn);
    ctx.fillText(letter, 0, below ? radius : -radius);
    ctx.restore();
  });
}

function drawSampaguita(ctx: CanvasRenderingContext2D, x: number, y: number, s: number): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(s, s);
  ctx.fillStyle = '#FFFDF6';
  ctx.strokeStyle = '#C49A55';
  ctx.lineWidth = 2;
  for (let i = 0; i < 6; i++) {
    ctx.beginPath();
    ctx.ellipse(0, -15, 9, 15, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.rotate(Math.PI / 3);
  }
  ctx.fillStyle = '#E2A93B';
  ctx.beginPath();
  ctx.arc(0, 0, 6, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/** A small picture of the favourite thing, about 76 wide and 70 high around its middle. */
function drawFavourite(ctx: CanvasRenderingContext2D, kind: Favourite, x: number, y: number): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = '#C98A3C';
  ctx.strokeStyle = BROWN;
  ctx.lineWidth = 3.5;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const shape = (path: string, fill = true) => {
    const outline = new Path2D(path);
    if (fill) ctx.fill(outline);
    ctx.stroke(outline);
  };
  if (kind === 'tsinelas') {
    for (const side of [-1, 1]) {
      ctx.save();
      ctx.translate(side * 19, 0);
      ctx.rotate(side * 0.12);
      ctx.lineWidth = 3.5;
      shape('M0 -34C17 -34 19 -14 14 3C11 16 15 34 0 34C-15 34 -11 16 -14 3C-19 -14 -17 -34 0 -34Z');
      ctx.lineWidth = 6;
      shape('M0 -21C-3 -10 -9 -4 -14 3M0 -21C3 -10 9 -4 14 3', false);
      ctx.restore();
    }
  } else if (kind === 'fish') {
    shape('M-36 0C-22 -26 8 -26 22 -4L38 -20C35 -6 35 6 38 20L22 4C8 26 -22 26 -36 0Z');
    shape('M-12 -14C-6 -5 -6 5 -12 14', false);
    ctx.fillStyle = BROWN;
    ctx.beginPath();
    ctx.arc(-22, -4, 3.5, 0, Math.PI * 2);
    ctx.fill();
  } else if (kind === 'ball') {
    shape('M-30 0A30 30 0 1 1 30 0A30 30 0 1 1 -30 0Z');
    shape('M-20 -22C-4 -10 -4 10 -20 22M20 -22C4 -10 4 10 20 22', false);
  } else if (kind === 'biscuit') {
    ctx.rotate(-0.35);
    shape('M-18 -10C-18 -26 -40 -24 -36 -8C-42 -4 -42 4 -36 8C-40 24 -18 26 -18 10H18C18 26 40 24 36 8C42 4 42 -4 36 -8C40 -24 18 -26 18 -10Z');
  } else {
    shape('M0 28C-46 0 -32 -32 -12 -28C-4 -26 0 -18 0 -14C0 -18 4 -26 12 -28C32 -32 46 0 0 28Z');
  }
  ctx.restore();
}

/** The line of a life, with its marks, and what is written around the edge. Gives the height where the middle can start. */
function drawRing(ctx: CanvasRenderingContext2D, { kind, place, born, passed, birthdays, adopted }: LanternBack): number {
  // Without a first day the line comes out of nowhere, instead of claiming one.
  const line = ctx.createLinearGradient(MIDDLE - LINE_RADIUS, 0, MIDDLE - LINE_RADIUS * 0.4, 0);
  line.addColorStop(0, born ? GOLD : 'rgba(168, 114, 42, 0)');
  line.addColorStop(1, GOLD);
  ctx.strokeStyle = line;
  ctx.lineWidth = 5;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(MIDDLE, MIDDLE, LINE_RADIUS, Math.PI, Math.PI * 1.98);
  ctx.stroke();

  ctx.fillStyle = GOLD;
  for (const day of birthdays) {
    ctx.beginPath();
    ctx.arc(...alongLine(day), birthdays.length > 20 ? 6.5 : 8.5, 0, Math.PI * 2);
    ctx.fill();
  }
  if (born) {
    ctx.fillStyle = '#FFF6DC';
    ctx.strokeStyle = GOLD;
    ctx.beginPath();
    ctx.arc(...alongLine(0), 15, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
  // Clear of the first day's circle and of the firefly, even when it was the very same day.
  if (adopted !== null) drawSampaguita(ctx, ...alongLine(Math.min(0.93, Math.max(0.05, adopted))), 1.15);
  const [x, y] = alongLine(1);
  drawFirefly(ctx, x, y - 14, 0.86);

  ctx.fillStyle = BROWN;
  let middleTop = 196;
  if (kind) {
    // A long breed is cut before the "Girl" or "Boy" after it.
    const split = kind.lastIndexOf(' · ');
    const fitted = fitLine(ctx, kind, TOP_RADIUS * 1.5, 45, 34, split < 0 ? '' : kind.slice(split));
    // Its ends hang lower the longer it is; the name stays below them.
    middleTop = Math.max(middleTop, MIDDLE - TOP_RADIUS * Math.cos(fitted.width / 2 / TOP_RADIUS) + 14);
    writeAround(ctx, fitted.text, TOP_RADIUS, 0, false);
  }
  let taken = 0;
  for (const [text, angle] of [[born, DATE_ANGLE], [passed, -DATE_ANGLE]] as const) {
    if (!text) continue;
    const fitted = fitLine(ctx, text, 340, 45, 34);
    taken = Math.max(taken, fitted.width / 2 / EDGE_RADIUS);
    writeAround(ctx, fitted.text, EDGE_RADIUS, angle, true);
  }
  if (place) {
    const fitted = fitLine(ctx, place, 2 * EDGE_RADIUS * (DATE_ANGLE - taken - 0.09), 45, 32);
    writeAround(ctx, fitted.text, EDGE_RADIUS, 0, true);
  }
  return middleTop;
}

/** The name, the family's words and the favourite thing, together in the middle of the ring. */
function drawMiddle(ctx: CanvasRenderingContext2D, { name, words, favourite }: LanternBack, top: number): void {
  const alone = !words && !favourite;
  const nameFont = (size: number) => `600 ${size}px ${SERIF}`;
  const wordsFont = (size: number) => `italic 500 ${size}px ${SERIF}`;
  const NAME_LEADING = 1.08;
  const LEADING = 1.27;
  const GAP = 26;
  const favouriteHeight = favourite ? 104 : 0;
  const bottom = favourite ? 806 : 780;

  // A short message leaves room for a big name.
  const short = (words?.length ?? 0) < 60;
  const called = fitWords(name, alone ? [150, 132, 116, 100, 86, 74, 64] : short ? [122, 108, 94, 82, 70, 60] : [96, 86, 76, 66, 58], (size) => {
    ctx.font = nameFont(size);
    return { most: size > 90 ? 1 : 2, widthOf: () => 620, measure: (value) => ctx.measureText(value).width };
  });
  const nameHeight = called.lines.length * called.size * NAME_LEADING;
  const topFor = (wordsHeight: number) => {
    const height = nameHeight + (wordsHeight ? GAP + wordsHeight : 0) + favouriteHeight;
    return Math.max(top, (alone ? MIDDLE : 500) - height / 2);
  };

  const said = words
    ? fitWords(`“${words}”`, [60, 56, 52, 48, 45], (size) => {
        ctx.font = wordsFont(size);
        const step = size * LEADING;
        return {
          most: Math.max(1, Math.floor((bottom - top - nameHeight - GAP - favouriteHeight) / step)),
          widthOf: (line, count) => middleWidth(topFor(count * step) + nameHeight + GAP + (line + 0.5) * step, size),
          measure: (value) => ctx.measureText(value).width,
        };
      })
    : null;

  const wordsHeight = said ? said.lines.length * said.size * LEADING : 0;
  let y = topFor(wordsHeight);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = INK;
  ctx.font = nameFont(called.size);
  for (const line of called.lines) {
    ctx.fillText(line, MIDDLE, y + (called.size * NAME_LEADING) / 2);
    y += called.size * NAME_LEADING;
  }
  if (said) {
    const last = said.lines.length - 1;
    if (said.lines[last]!.endsWith('…')) said.lines[last] += '”';
    y += GAP;
    ctx.font = wordsFont(said.size);
    for (const line of said.lines) {
      ctx.fillText(line, MIDDLE, y + (said.size * LEADING) / 2);
      y += said.size * LEADING;
    }
  }
  if (favourite) {
    const at = y + favouriteHeight - 38;
    const picture = 96;
    const fitted = fitLine(ctx, favourite.label, middleWidth(at, 70) - picture, 43, 34);
    const left = MIDDLE - (fitted.width + picture) / 2;
    drawFavourite(ctx, favourite.kind, left + 38, at);
    ctx.fillStyle = BROWN;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(fitted.text, left + picture, at + 2);
  }
}

/** Paints the round paper; the corners outside the circle are never seen. */
export function drawBack(canvas: HTMLCanvasElement, back: LanternBack): void {
  const ctx = canvas.getContext('2d')!;
  ctx.save();
  ctx.setTransform(canvas.width / 1024, 0, 0, canvas.height / 1024, 0, 0);
  const paper = ctx.createRadialGradient(512, 480, 60, 512, 512, 520);
  paper.addColorStop(0, '#FFF6DC');
  paper.addColorStop(0.6, '#FCE7BB');
  paper.addColorStop(1, '#EDC987');
  ctx.fillStyle = paper;
  ctx.fillRect(0, 0, 1024, 1024);
  // Fibres in the paper.
  ctx.strokeStyle = 'rgba(150, 104, 52, 0.09)';
  ctx.lineWidth = 2;
  for (let i = 0; i < 90; i++) {
    const x = (i * 397) % 1024;
    const y = (i * 611) % 1024;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + 40 + (i % 5) * 9, y + ((i * 13) % 44) - 22, x + 90 + (i % 7) * 12, y + ((i * 29) % 60) - 30);
    ctx.stroke();
  }
  drawMiddle(ctx, back, drawRing(ctx, back));
  ctx.restore();
}
