import type { Species } from '../../shared/types.ts';
import { CARD_HEIGHT, CARD_LIMIT, CARD_WIDTH, jpegUnder } from './photo.ts';
import { portraitUrl } from './portrait.ts';

/**
 * The share card (plan: "Share image sized for Facebook and Messenger, drawn in the browser
 * when the memorial is saved"): 1200 x 630, the pet's rising capiz bell-lantern hanging
 * peacefully from a dusk tree bough beside its name and the Alitaptap 4B brand mark.
 * Saved with the memorial, it becomes the picture Messenger and Facebook show for the link;
 * the owner can also share or download it as a picture.
 */

export interface CardContent {
  name: string;
  /** Natural warm bio sentence, e.g. "A Pug from Abra, remembered in 2026." */
  line: string;
  eyebrow: string;
  invite: string;
  /** The square photo, or null to draw the illustrated portrait. */
  photo: CanvasImageSource | null;
  species: Species;
  /** Seeds the illustrated portrait, so the card looks the same each time. */
  seed: string;
  host: string;
}

/** Builds a warm, natural single-sentence memorial line for the share card. */
export function shareCardBio({ kind, place, years }: { kind: string; place: string | null; years: string }): string {
  const cleanKind = kind.trim();
  const article = /^[aeiou]/i.test(cleanKind) ? 'An' : 'A';
  const subject = cleanKind ? `${article} ${cleanKind}` : 'A beloved companion';
  const where = place ? ` from ${place}` : '';
  if (years) {
    const isRange = /[–-]/.test(years);
    return `${subject}${where}, remembered ${isRange ? years : `in ${years}`}.`;
  }
  return `${subject}${where}, forever loved and remembered.`;
}

const SERIF = '"Fraunces Variable", Fraunces, Georgia, serif';
const SANS = '"Plus Jakarta Sans Variable", "Plus Jakarta Sans", system-ui, sans-serif';

export async function fontsReady(): Promise<void> {
  try {
    await Promise.all([
      document.fonts.load(`600 92px ${SERIF}`),
      document.fonts.load(`600 26px ${SERIF}`),
      document.fonts.load(`700 26px ${SANS}`),
      document.fonts.load(`500 28px ${SANS}`),
    ]);
  } catch {
    // The fallback fonts draw a perfectly good card.
  }
}

function loadPortrait(species: Species, seed: string): Promise<HTMLImageElement> {
  const image = new Image();
  image.src = portraitUrl(species, seed);
  return image.decode().then(() => image);
}

/** The biggest size, from `max` down to `min`, at which the text fits; past `min`, shortened with "…". */
function fitText(
  context: CanvasRenderingContext2D,
  text: string,
  font: (size: number) => string,
  width: number,
  max: number,
  min: number,
): { text: string; size: number } {
  for (let size = max; size >= min; size -= 2) {
    context.font = font(size);
    if (context.measureText(text).width <= width) return { text, size };
  }
  context.font = font(min);
  const chars = [...text];
  while (chars.length > 1 && context.measureText(`${chars.join('')}…`).width > width) chars.pop();
  return { text: `${chars.join('').trimEnd()}…`, size: min };
}

/** Wraps text cleanly across up to `maxLines` lines within `maxWidth`, ellipsizing overflow. */
function wrapLines(context: CanvasRenderingContext2D, text: string, maxWidth: number, maxLines: number): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let current = '';
  for (let i = 0; i < words.length; i++) {
    const word = words[i]!;
    const candidate = current ? `${current} ${word}` : word;
    if (context.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else if (lines.length + 1 < maxLines && current) {
      lines.push(current);
      current = word;
    } else {
      const rest = candidate;
      const chars = [...rest];
      while (chars.length > 1 && context.measureText(`${chars.join('').trimEnd()}…`).width > maxWidth) chars.pop();
      lines.push(`${chars.join('').trimEnd()}…`);
      return lines;
    }
  }
  if (current) lines.push(current);
  return lines;
}

function drawFirefly(context: CanvasRenderingContext2D, x: number, y: number, r: number, alpha: number): void {
  const glow = context.createRadialGradient(x, y, 0, x, y, r * 4.8);
  glow.addColorStop(0, `rgba(255, 244, 200, ${alpha * 0.72})`);
  glow.addColorStop(0.4, `rgba(244, 201, 93, ${alpha * 0.32})`);
  glow.addColorStop(1, 'rgba(244, 201, 93, 0)');
  context.fillStyle = glow;
  context.beginPath();
  context.arc(x, y, r * 4.8, 0, Math.PI * 2);
  context.fill();

  context.fillStyle = `rgba(255, 246, 212, ${alpha})`;
  context.beginPath();
  context.arc(x, y, r, 0, Math.PI * 2);
  context.fill();
}

/** Draws the 4B Curled-Up Tail Loafing Cat + Firefly brand mark for dark dusk surfaces. */
function drawBrandMark4B(context: CanvasRenderingContext2D, x: number, y: number, size: number): void {
  context.save();
  context.translate(x, y);
  context.scale(size / 64, size / 64);

  const glow = context.createRadialGradient(21, 14, 1, 21, 14, 13);
  glow.addColorStop(0, 'rgba(244, 201, 93, 0.95)');
  glow.addColorStop(0.45, 'rgba(244, 201, 93, 0.35)');
  glow.addColorStop(1, 'rgba(244, 201, 93, 0)');
  context.fillStyle = glow;
  context.beginPath();
  context.arc(21, 14, 13, 0, Math.PI * 2);
  context.fill();

  context.fillStyle = '#f4c95d';
  context.beginPath();
  context.arc(21, 14, 4.2, 0, Math.PI * 2);
  context.fill();

  context.fillStyle = '#fbf8f2';
  context.beginPath();
  context.moveTo(15, 45);
  context.bezierCurveTo(10, 45, 9, 32, 16, 26);
  context.bezierCurveTo(22, 21, 31, 22, 37, 26);
  context.lineTo(40, 18);
  context.lineTo(45, 24);
  context.lineTo(50, 18);
  context.lineTo(52, 28);
  context.bezierCurveTo(56, 33, 55, 45, 47, 45);
  context.closePath();
  context.fill();

  // Signature curled-up tail
  context.strokeStyle = '#fbf8f2';
  context.lineWidth = 4.6;
  context.lineCap = 'round';
  context.beginPath();
  context.moveTo(14, 43);
  context.bezierCurveTo(4, 42, 4, 27, 13, 25);
  context.stroke();

  // Peaceful sleeping eye arc
  context.strokeStyle = '#143d4c';
  context.lineWidth = 2.6;
  context.beginPath();
  context.arc(44, 34, 3.6, 0.15 * Math.PI, 0.85 * Math.PI);
  context.stroke();

  context.restore();
}

function drawCoverCircle(context: CanvasRenderingContext2D, source: CanvasImageSource, cx: number, cy: number, radius: number): void {
  const sw =
    source instanceof HTMLImageElement
      ? source.naturalWidth || source.width || 512
      : source instanceof HTMLCanvasElement
        ? source.width
        : 512;
  const sh =
    source instanceof HTMLImageElement
      ? source.naturalHeight || source.height || 512
      : source instanceof HTMLCanvasElement
        ? source.height
        : 512;
  const side = Math.min(sw, sh);
  const sx = (sw - side) / 2;
  const sy = (sh - side) / 2;

  context.save();
  context.beginPath();
  context.arc(cx, cy, radius, 0, Math.PI * 2);
  context.clip();
  context.fillStyle = '#f3ede2';
  context.fillRect(cx - radius, cy - radius, radius * 2, radius * 2);
  context.drawImage(source, sx, sy, side, side, cx - radius, cy - radius, radius * 2, radius * 2);

  // Subtle warm edge vignette so the portrait rests naturally inside the brass bezel.
  const vig = context.createRadialGradient(cx, cy, radius * 0.68, cx, cy, radius);
  vig.addColorStop(0, 'rgba(58, 46, 40, 0)');
  vig.addColorStop(1, 'rgba(58, 46, 40, 0.2)');
  context.fillStyle = vig;
  context.fillRect(cx - radius, cy - radius, radius * 2, radius * 2);
  context.restore();
}

function drawRisingBellLantern(context: CanvasRenderingContext2D, cx: number, topY: number, scale: number, photo: CanvasImageSource): void {
  context.save();
  context.translate(cx, topY);
  context.scale(scale, scale);

  // Warm radial lantern aura.
  const glow = context.createRadialGradient(0, 225, 16, 0, 225, 255);
  glow.addColorStop(0, 'rgba(244, 201, 93, 0.44)');
  glow.addColorStop(0.5, 'rgba(244, 201, 93, 0.12)');
  glow.addColorStop(1, 'rgba(244, 201, 93, 0)');
  context.fillStyle = glow;
  context.beginPath();
  context.arc(0, 225, 255, 0, Math.PI * 2);
  context.fill();

  // Abaca hanging cord from overhead tree bough.
  const cord = context.createLinearGradient(0, 0, 0, 56);
  cord.addColorStop(0, 'rgba(227, 208, 170, 0.5)');
  cord.addColorStop(1, '#e3d0aa');
  context.strokeStyle = cord;
  context.lineWidth = 4;
  context.beginPath();
  context.moveTo(0, 0);
  context.lineTo(0, 54);
  context.stroke();

  // Lifted pagoda dome cap.
  context.fillStyle = '#4b2d19';
  context.beginPath();
  context.moveTo(-42, 46);
  context.lineTo(42, 46);
  context.lineTo(146, 76);
  context.lineTo(-146, 76);
  context.closePath();
  context.fill();

  // Translucent cylindrical mother-of-pearl capiz shade hovering above the altar.
  const shadeGrad = context.createLinearGradient(-136, 76, 136, 76);
  shadeGrad.addColorStop(0, 'rgba(232, 212, 168, 0.9)');
  shadeGrad.addColorStop(0.45, 'rgba(255, 248, 228, 0.96)');
  shadeGrad.addColorStop(1, 'rgba(222, 198, 150, 0.9)');
  context.fillStyle = shadeGrad;
  context.fillRect(-138, 76, 276, 66);

  // Capiz lattice mullions.
  context.strokeStyle = 'rgba(106, 71, 44, 0.45)';
  context.lineWidth = 2;
  for (let x = -92; x <= 92; x += 46) {
    context.beginPath();
    context.moveTo(x, 76);
    context.lineTo(x, 142);
    context.stroke();
  }
  context.beginPath();
  context.moveTo(-138, 109);
  context.lineTo(138, 109);
  context.stroke();

  // Brass collar band & dark wood lower rim of the lifted bell-shade.
  context.fillStyle = '#dfb65d';
  context.fillRect(-141, 74, 282, 5);
  context.strokeStyle = '#3d2312';
  context.lineWidth = 6;
  context.beginPath();
  context.ellipse(0, 142, 138, 16, 0, 0, Math.PI * 2);
  context.stroke();

  // Three slender brass suspension chains descending to the circular altar tray.
  context.strokeStyle = '#e5be66';
  context.lineWidth = 3;
  context.beginPath();
  context.moveTo(-16, 142);
  context.lineTo(-116, 360);
  context.moveTo(16, 142);
  context.lineTo(116, 360);
  context.moveTo(0, 142);
  context.lineTo(0, 166);
  context.stroke();

  // Circular narra hardwood altar tray with polished brass rim.
  context.fillStyle = '#6b4224';
  context.beginPath();
  context.ellipse(0, 368, 134, 24, 0, 0, Math.PI * 2);
  context.fill();
  context.fillStyle = '#855532';
  context.beginPath();
  context.ellipse(0, 361, 130, 20, 0, 0, Math.PI * 2);
  context.fill();
  context.strokeStyle = '#e5be66';
  context.lineWidth = 4;
  context.beginPath();
  context.ellipse(0, 361, 132, 21, 0, 0, Math.PI * 2);
  context.stroke();

  // White sampaguita blossoms circling the altar tray.
  for (let i = 0; i < 9; i++) {
    const a = (i / 8) * Math.PI;
    const bx = Math.cos(a) * 104;
    const by = 362 + Math.sin(a) * 13;
    context.fillStyle = '#fffdf7';
    context.beginPath();
    context.arc(bx, by, 7, 0, Math.PI * 2);
    context.fill();
    context.fillStyle = '#f4c95d';
    context.beginPath();
    context.arc(bx, by, 2.5, 0, Math.PI * 2);
    context.fill();
  }

  // Round brass medallion housing the pet's portrait.
  context.save();
  context.shadowColor = 'rgba(244, 201, 93, 0.55)';
  context.shadowBlur = 26;
  context.fillStyle = '#dfb65d';
  context.beginPath();
  context.arc(0, 250, 96, 0, Math.PI * 2);
  context.fill();
  context.restore();

  drawCoverCircle(context, photo, 0, 250, 88);

  context.strokeStyle = '#f7da88';
  context.lineWidth = 3;
  context.beginPath();
  context.arc(0, 250, 91, 0, Math.PI * 2);
  context.stroke();

  // Dangling turned brass tassel beneath the circular altar.
  context.strokeStyle = '#e5be66';
  context.lineWidth = 3;
  context.beginPath();
  context.moveTo(0, 392);
  context.lineTo(0, 412);
  context.stroke();
  context.fillStyle = '#dfb65d';
  context.beginPath();
  context.moveTo(-4, 410);
  context.lineTo(4, 410);
  context.lineTo(10, 444);
  context.lineTo(-10, 444);
  context.closePath();
  context.fill();

  context.restore();
}

function cleanDisplayHost(host: string): string {
  const trimmed = host.trim();
  if (!trimmed || /^localhost(?::\d+)?$/i.test(trimmed) || /^127\.0\.0\.1(?::\d+)?$/.test(trimmed)) {
    return '';
  }
  return trimmed;
}

export type CardTypography = Pick<CardContent, 'name' | 'line' | 'eyebrow' | 'host'>;

/**
 * Draws the shared 1200x630 left-aligned Alitaptap editorial typography layer
 * (used by both the 2D fallback share card and the live/exported 3D lantern card).
 * Pass `scrim: true` when compositing over the 3D dusk scene for crisp readability.
 */
export function drawShareCardTypography(
  context: CanvasRenderingContext2D,
  content: CardTypography,
  options?: { scrim?: boolean },
): void {
  context.save();
  if (options?.scrim) {
    const scrim = context.createLinearGradient(0, 0, CARD_WIDTH * 0.74, 0);
    scrim.addColorStop(0, 'rgba(8, 27, 41, 0.82)');
    scrim.addColorStop(0.54, 'rgba(8, 27, 41, 0.62)');
    scrim.addColorStop(0.78, 'rgba(8, 27, 41, 0.22)');
    scrim.addColorStop(1, 'rgba(8, 27, 41, 0)');
    context.fillStyle = scrim;
    context.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);
  }

  // Left-aligned editorial typography with balanced, dynamic vertical spacing.
  const left = 78;
  const width = 520;
  context.textAlign = 'left';
  context.textBaseline = 'alphabetic';

  // Top-left: quiet 4B brand lockup + optional clean public domain, anchored cleanly at top.
  drawBrandMark4B(context, left - 4, 54, 40);
  context.fillStyle = 'rgba(251, 248, 242, 0.94)';
  context.font = `600 25px ${SERIF}`;
  context.fillText('Alitaptap', left + 45, 82);

  const displayHost = cleanDisplayHost(content.host);
  if (displayHost) {
    const wordWidth = context.measureText('Alitaptap').width;
    context.fillStyle = 'rgba(251, 248, 242, 0.58)';
    context.font = `500 18px ${SANS}`;
    context.fillText(`· ${displayHost}`, left + 45 + wordWidth + 10, 81);
  }

  // Measure name and wrapped bio so the middle identity block breathes evenly between
  // the top brand lockup and the bottom-anchored bio sentence.
  const fittedName = fitText(context, content.name, (size) => `600 ${size}px ${SERIF}`, width, 96, 52);
  const bioFontSize = 24;
  const bioLineStep = 36;
  let bioLines: string[] = [];
  if (content.line) {
    context.font = `400 ${bioFontSize}px ${SANS}`;
    bioLines = wrapLines(context, content.line, width, 2);
  }

  const eyebrowH = 14;
  const gapEyebrowToName = 30;
  const nameCapH = Math.round(fittedName.size * 0.72);
  const bioLastBaseline = 560;
  const bioFirstBaseline = bioLines.length > 0 ? bioLastBaseline - (bioLines.length - 1) * bioLineStep : bioLastBaseline;
  const bioTop = bioLines.length > 0 ? bioFirstBaseline - Math.round(bioFontSize * 0.85) : 540;

  // Center the identity stack generously in the open zone between the top brand (y=112)
  // and the bottom bio sentence.
  const identityH = eyebrowH + gapEyebrowToName + nameCapH;
  const identityTop = Math.round(112 + (bioTop - 112 - identityH) / 2);

  const eyebrowBaseline = identityTop + eyebrowH;
  const nameBaseline = eyebrowBaseline + gapEyebrowToName + nameCapH;

  // Eyebrow
  context.fillStyle = 'rgba(244, 201, 93, 0.94)';
  context.font = `700 16px ${SANS}`;
  if ('letterSpacing' in context) context.letterSpacing = '3.2px';
  context.fillText(content.eyebrow.toUpperCase(), left, eyebrowBaseline);
  if ('letterSpacing' in context) context.letterSpacing = '0px';

  // Pet name
  context.font = `600 ${fittedName.size}px ${SERIF}`;
  context.fillStyle = '#fffdf9';
  context.fillText(fittedName.text, left - 2, nameBaseline);

  // Natural bio sentence anchored cleanly in the bottom slot (1–2 lines)
  if (bioLines.length > 0) {
    context.font = `400 ${bioFontSize}px ${SANS}`;
    context.fillStyle = 'rgba(255, 253, 249, 0.86)';
    bioLines.forEach((lineText, idx) => {
      context.fillText(lineText, left, bioFirstBaseline + idx * bioLineStep);
    });
  }

  context.restore();
}

export async function drawShareCard(content: CardContent): Promise<HTMLCanvasElement> {
  await fontsReady();
  const photo = content.photo ?? (await loadPortrait(content.species, content.seed));
  const element = document.createElement('canvas');
  element.width = CARD_WIDTH;
  element.height = CARD_HEIGHT;
  const context = element.getContext('2d');
  if (!context) throw new Error('no canvas');

  // Warm Takipsilim dusk sky gradient (matches the 3D Rising Capiz Bell-Lantern stage).
  const sky = context.createLinearGradient(0, 0, 0, CARD_HEIGHT);
  sky.addColorStop(0, '#081b29');
  sky.addColorStop(0.5, '#123647');
  sky.addColorStop(0.82, '#1e4c5b');
  sky.addColorStop(1, '#584840');
  context.fillStyle = sky;
  context.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);

  // Botanical tropical foliage clusters along the overhead tree bough.
  const leaves: Array<{ x: number; y: number; rx: number; ry: number; rot: number; fill: string }> = [
    { x: 1090, y: 42, rx: 56, ry: 22, rot: -0.3, fill: 'rgba(42, 92, 68, 0.72)' },
    { x: 1140, y: 78, rx: 52, ry: 20, rot: 0.22, fill: 'rgba(28, 70, 56, 0.78)' },
    { x: 720, y: 78, rx: 46, ry: 18, rot: -0.2, fill: 'rgba(42, 92, 68, 0.68)' },
    { x: 615, y: 96, rx: 38, ry: 15, rot: 0.25, fill: 'rgba(28, 70, 56, 0.68)' },
  ];
  for (const leaf of leaves) {
    context.save();
    context.translate(leaf.x, leaf.y);
    context.rotate(leaf.rot);
    context.fillStyle = leaf.fill;
    context.beginPath();
    context.ellipse(0, 0, leaf.rx, leaf.ry, 0, 0, Math.PI * 2);
    context.fill();
    context.restore();
  }

  // Overhead tree bough arching gracefully from the upper-right canopy.
  context.save();
  context.strokeStyle = '#081a24';
  context.lineCap = 'round';
  context.lineWidth = 20;
  context.beginPath();
  context.moveTo(CARD_WIDTH + 10, 20);
  context.quadraticCurveTo(960, 82, 740, 86);
  context.quadraticCurveTo(600, 88, 495, 118);
  context.stroke();

  context.lineWidth = 10;
  context.beginPath();
  context.moveTo(968, 76);
  context.quadraticCurveTo(1022, 36, 1084, 22);
  context.stroke();

  // Delicate hanging sampaguita vine flanking the lantern.
  const vx = 668;
  const vy = 92;
  context.strokeStyle = 'rgba(92, 146, 112, 0.65)';
  context.lineWidth = 2.5;
  context.beginPath();
  context.moveTo(vx, vy);
  context.lineTo(vx, vy + 96);
  context.stroke();
  for (let i = 0; i < 6; i++) {
    context.fillStyle = '#fffdf7';
    context.beginPath();
    context.arc(vx + Math.sin(i * 1.4) * 5, vy + 14 + i * 16, 4.5, 0, Math.PI * 2);
    context.fill();
  }
  context.restore();

  // Drifting golden fireflies around the canopy and lantern.
  for (const [fx, fy, fr, fa] of [
    [615, 195, 5, 0.82],
    [1108, 225, 4.5, 0.72],
    [648, 495, 4, 0.65],
    [1072, 468, 5, 0.78],
    [730, 158, 3.5, 0.6],
    [1040, 142, 3.5, 0.55],
  ] as const) {
    drawFirefly(context, fx, fy, fr, fa);
  }

  // Rising Capiz Bell-Lantern centered on the right half.
  drawRisingBellLantern(context, 888, 84, 1.08, photo);

  drawShareCardTypography(context, content);

  return element;
}

export const cardJpeg = (element: HTMLCanvasElement): Promise<Blob> => jpegUnder(element, CARD_LIMIT);

export const cardPng = (element: HTMLCanvasElement): Promise<Blob> =>
  new Promise((resolve, reject) => {
    element.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('encode'))), 'image/png');
  });

/**
 * Renders the 1200x630 share card JPEG for OG link previews: prefers the real 3D Rising
 * Capiz Bell-Lantern when WebGL2 is available, falling back cleanly to the 2D card.
 */
export async function renderBestShareCardJpeg(
  content: CardContent,
  options?: { subtitle?: string },
): Promise<Blob> {
  try {
    const probe = document.createElement('canvas');
    const gl = probe.getContext('webgl2');
    const hasWebgl2 = gl !== null;
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
    if (hasWebgl2) {
      const { renderShareCardJpeg3D } = await import('./share-card-3d.ts');
      return await renderShareCardJpeg3D({
        name: content.name,
        line: content.line,
        eyebrow: content.eyebrow,
        host: content.host,
        subtitle: options?.subtitle ?? '',
        photoSource: content.photo,
        fallbackPortraitUrl: portraitUrl(content.species, content.seed),
      });
    }
  } catch {
    // Fall back to the 2D share card.
  }
  return cardJpeg(await drawShareCard(content));
}

/** Cards drawn while saving, kept for the "ready" panel on the new memorial's page. */
const drawn = new Map<string, Blob>();
export const keepCard = (slug: string, card: Blob): void => void drawn.set(slug, card);
export const keptCard = (slug: string): Blob | null => drawn.get(slug) ?? null;
