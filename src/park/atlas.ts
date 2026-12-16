import type { Lantern } from '../../shared/types.ts';
import { portraitUrl } from '../lib/portrait.ts';

/**
 * One grove's photos and name plaques packed into a single 2048 x 2048 texture, so all 150
 * lanterns draw together. Each tile is a 128 px photo with a 32 px wooden plaque below it,
 * with a 2 px gutter so mipmaps don't bleed between neighbours.
 */
export const ATLAS_SIZE = 2048;
export const TILE = 128;
export const PLAQUE = 32;
export const GUTTER = 2;
export const COLUMNS = ATLAS_SIZE / TILE;

export interface PixelRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** [u, v, width, height] in texture space, for a texture uploaded with flipY (three's default). */
export type UvRect = [number, number, number, number];

export function tileRects(index: number): { photo: PixelRect; plaque: PixelRect } {
  const col = index % COLUMNS;
  const row = Math.floor(index / COLUMNS);
  const x = col * TILE;
  const y = row * (TILE + PLAQUE);
  return {
    photo: { x: x + GUTTER, y: y + GUTTER, w: TILE - 2 * GUTTER, h: TILE - 2 * GUTTER },
    plaque: { x: x + GUTTER, y: y + TILE + GUTTER, w: TILE - 2 * GUTTER, h: PLAQUE - 2 * GUTTER },
  };
}

export function toUv(rect: PixelRect, size = ATLAS_SIZE): UvRect {
  return [rect.x / size, 1 - (rect.y + rect.h) / size, rect.w / size, rect.h / size];
}

export const atlasCapacity = (): number => COLUMNS * Math.floor(ATLAS_SIZE / (TILE + PLAQUE));

function loadImage(src: string, crossOrigin: boolean): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    if (crossOrigin) image.crossOrigin = 'anonymous';
    image.decoding = 'async';
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(`image ${src}`));
    image.src = src;
  });
}

function drawPlaque(ctx: CanvasRenderingContext2D, rect: PixelRect, name: string): void {
  ctx.fillStyle = '#6B4A30';
  ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
  ctx.fillStyle = '#7A5536';
  ctx.fillRect(rect.x, rect.y, rect.w, 3);
  let size = 19;
  ctx.font = `700 ${size}px "Plus Jakarta Sans Variable", system-ui, sans-serif`;
  while (ctx.measureText(name).width > rect.w - 10 && size > 11) {
    size -= 1;
    ctx.font = `700 ${size}px "Plus Jakarta Sans Variable", system-ui, sans-serif`;
  }
  ctx.fillStyle = '#FBF8F2';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(name, rect.x + rect.w / 2, rect.y + rect.h / 2 + 1, rect.w - 8);
}

/** Draws every lantern's tile. Photos that fail to load (or lack CORS) fall back to portraits. */
export async function buildAtlas(lanterns: readonly Lantern[]): Promise<HTMLCanvasElement> {
  const canvas = document.createElement('canvas');
  canvas.width = ATLAS_SIZE;
  canvas.height = ATLAS_SIZE;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#F3EDE2';
  ctx.fillRect(0, 0, ATLAS_SIZE, ATLAS_SIZE);
  try {
    await document.fonts.load('700 19px "Plus Jakarta Sans Variable"');
  } catch {
    // Fall back to the system font.
  }

  await Promise.all(
    lanterns.slice(0, atlasCapacity()).map(async (lantern, index) => {
      const { photo, plaque } = tileRects(index);
      let image: HTMLImageElement;
      try {
        image = lantern.photo
          ? await loadImage(lantern.photo, true)
          : await loadImage(portraitUrl(lantern.species, lantern.slug), false);
      } catch {
        image = await loadImage(portraitUrl(lantern.species, lantern.slug), false);
      }
      // Centre-crop to a square.
      const side = Math.min(image.naturalWidth || 100, image.naturalHeight || 100);
      const sx = ((image.naturalWidth || 100) - side) / 2;
      const sy = ((image.naturalHeight || 100) - side) / 2;
      ctx.drawImage(image, sx, sy, side, side, photo.x, photo.y, photo.w, photo.h);
      drawPlaque(ctx, plaque, lantern.name);
    }),
  );
  return canvas;
}
