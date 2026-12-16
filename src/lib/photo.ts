/**
 * Photos are prepared in the browser (plan: "the browser crops it, makes a small and a large
 * copy without location data"). Drawing onto a canvas and saving as JPEG keeps only the
 * pixels: Exif, location and every other field the phone wrote are left behind.
 */

/** Sizes the Worker accepts (worker/photos.ts). */
export const SMALL_SIZE = 400;
export const LARGE_MAX = 1200;
export const CARD_WIDTH = 1200;
export const CARD_HEIGHT = 630;
const BYTE_LIMITS = { small: 250_000, large: 1_500_000, card: 700_000 } as const;
const PAPER = '#fbf8f2';

export interface Picture {
  image: HTMLImageElement;
  width: number;
  height: number;
  url: string;
}

/** Opens a picked file. Browsers turn phone photos upright as they decode them. */
export async function openPicture(file: Blob): Promise<Picture> {
  const url = URL.createObjectURL(file);
  const image = new Image();
  image.decoding = 'async';
  image.src = url;
  try {
    await image.decode();
  } catch {
    URL.revokeObjectURL(url);
    throw new Error('unreadable');
  }
  if (!image.naturalWidth || !image.naturalHeight) {
    URL.revokeObjectURL(url);
    throw new Error('unreadable');
  }
  return { image, width: image.naturalWidth, height: image.naturalHeight, url };
}

/** The square to keep: its centre in the photo's pixels, and how far it is zoomed in. */
export interface Crop {
  cx: number;
  cy: number;
  zoom: number;
}

export const MAX_ZOOM = 4;

export function centredCrop(picture: Pick<Picture, 'width' | 'height'>): Crop {
  return { cx: picture.width / 2, cy: picture.height / 2, zoom: 1 };
}

/** The side of the kept square, in photo pixels: the short side at zoom 1. */
export const cropSide = (picture: Pick<Picture, 'width' | 'height'>, zoom: number): number =>
  Math.min(picture.width, picture.height) / zoom;

/** Keeps the square inside the photo. */
export function clampCrop(picture: Pick<Picture, 'width' | 'height'>, crop: Crop): Crop {
  const zoom = Math.min(MAX_ZOOM, Math.max(1, crop.zoom));
  const half = cropSide(picture, zoom) / 2;
  return {
    zoom,
    cx: Math.min(picture.width - half, Math.max(half, crop.cx)),
    cy: Math.min(picture.height - half, Math.max(half, crop.cy)),
  };
}

function canvas(width: number, height: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const element = document.createElement('canvas');
  element.width = width;
  element.height = height;
  const context = element.getContext('2d');
  if (!context) throw new Error('no canvas');
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = 'high';
  return [element, context];
}

/**
 * Draws the kept square at `size` px. Big reductions go in halving steps, which keeps fine
 * fur from turning to noise on browsers whose single-step scaling is rough.
 */
function drawSquare(picture: Picture, crop: Crop, size: number): HTMLCanvasElement {
  const side = cropSide(picture, crop.zoom);
  // First draw at size x 2^k, the largest that is no bigger than the square (or 4096 px),
  // so the halvings that follow land exactly on `size`.
  let step = size;
  while (step * 2 <= side && step * 2 <= 4096) step *= 2;
  let [current, context] = canvas(step, step);
  context.fillStyle = PAPER;
  context.fillRect(0, 0, step, step);
  context.drawImage(picture.image, crop.cx - side / 2, crop.cy - side / 2, side, side, 0, 0, step, step);
  while (step > size) {
    const next = Math.max(size, Math.round(step / 2));
    const [smaller, smallerContext] = canvas(next, next);
    smallerContext.drawImage(current, 0, 0, next, next);
    [current, context, step] = [smaller, smallerContext, next];
  }
  return current;
}

function toJpeg(element: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    element.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('encode'))), 'image/jpeg', quality);
  });
}

/** Saves as JPEG, lowering the quality until it fits under the Worker's limit. */
export async function jpegUnder(element: HTMLCanvasElement, limit: number): Promise<Blob> {
  for (const quality of [0.86, 0.78, 0.68, 0.55]) {
    const blob = await toJpeg(element, quality);
    if (blob.size <= limit) return blob;
  }
  throw new Error('too_big');
}

export interface PreparedPhoto {
  small: Blob;
  large: Blob;
  /** The large copy, for drawing the share card. */
  largeCanvas: HTMLCanvasElement;
}

/** The two copies of the kept square: 400 px, and up to 1200 px (never enlarged beyond the photo). */
export async function preparePhoto(picture: Picture, crop: Crop): Promise<PreparedPhoto> {
  const side = cropSide(picture, crop.zoom);
  const largeSize = Math.max(SMALL_SIZE, Math.min(LARGE_MAX, Math.round(side)));
  const largeCanvas = drawSquare(picture, crop, largeSize);
  const smallCanvas = drawSquare(picture, crop, SMALL_SIZE);
  const [large, small] = await Promise.all([
    jpegUnder(largeCanvas, BYTE_LIMITS.large),
    jpegUnder(smallCanvas, BYTE_LIMITS.small),
  ]);
  return { small, large, largeCanvas };
}

export const CARD_LIMIT = BYTE_LIMITS.card;
