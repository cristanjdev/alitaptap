import { createRisingBellScene } from '../park/rising-bell-scene.ts';
import { encodeGif } from './gif-encoder.ts';
import { CARD_HEIGHT, CARD_WIDTH } from './photo.ts';
import { cardJpeg, cardPng, drawShareCardTypography, fontsReady, type CardTypography } from './share-card.ts';

export const CARD_VIEW_OFFSET_X = -0.22;
export const CARD_DISTANCE_SCALE = 1.16;
export const CARD_LOOK_AT_Y = 0.14;
export const CARD_DEFAULT_YAW = 0.14;
export const CARD_DEFAULT_PITCH = 0.05;

export interface ShareCard3DInput extends CardTypography {
  subtitle: string;
  photoUrl?: string | null;
  photoSource?: CanvasImageSource | null;
  fallbackPortraitUrl: string;
  lightsCount?: number;
}

const GIF_WIDTH = 560;
const GIF_HEIGHT = 294;

const yieldTick = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

function releaseWebglCanvas(glCanvas: HTMLCanvasElement): void {
  try {
    const gl = glCanvas.getContext('webgl2') ?? glCanvas.getContext('webgl');
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
  } catch {
    // Best-effort cleanup for offscreen export canvases.
  }
}

/** Pre-renders the left scrim + crisp Alitaptap editorial typography at target size. */
function makeTypographyLayer(content: CardTypography, width: number, height: number): HTMLCanvasElement {
  const overlay = document.createElement('canvas');
  overlay.width = width;
  overlay.height = height;
  const ctx = overlay.getContext('2d');
  if (!ctx) throw new Error('no canvas');
  ctx.save();
  ctx.scale(width / CARD_WIDTH, height / CARD_HEIGHT);
  drawShareCardTypography(ctx, content, { scrim: true });
  ctx.restore();
  return overlay;
}

/** Renders a full-resolution 1200x630 still of the 3D Rising Capiz Bell-Lantern share card. */
export async function renderShareCard3DCanvas(
  input: ShareCard3DInput,
  size: { width: number; height: number } = { width: CARD_WIDTH, height: CARD_HEIGHT },
): Promise<HTMLCanvasElement> {
  await fontsReady();

  const glCanvas = document.createElement('canvas');
  glCanvas.width = size.width;
  glCanvas.height = size.height;

  const controller = createRisingBellScene({
    canvas: glCanvas,
    name: input.name,
    subtitle: input.subtitle,
    photoUrl: input.photoUrl ?? null,
    photoSource: input.photoSource ?? null,
    fallbackPortraitUrl: input.fallbackPortraitUrl,
    lightsCount: input.lightsCount ?? 12,
    antialias: true,
    dpr: 1,
    highQuality: true,
    preserveDrawingBuffer: true,
    viewOffsetX: CARD_VIEW_OFFSET_X,
    distanceScale: CARD_DISTANCE_SCALE,
    lookAtY: CARD_LOOK_AT_Y,
  });

  try {
    controller.resize(size.width, size.height);
    await controller.ready;
    controller.renderFrame({
      openProgress: 1,
      time: 1.4,
      dt: 0,
      orbitYaw: CARD_DEFAULT_YAW,
      orbitPitch: CARD_DEFAULT_PITCH,
      calm: false,
    });

    const out = document.createElement('canvas');
    out.width = size.width;
    out.height = size.height;
    const ctx = out.getContext('2d');
    if (!ctx) throw new Error('no canvas');
    ctx.drawImage(glCanvas, 0, 0, size.width, size.height);

    const overlay = makeTypographyLayer(input, size.width, size.height);
    ctx.drawImage(overlay, 0, 0, size.width, size.height);
    return out;
  } finally {
    controller.dispose();
    releaseWebglCanvas(glCanvas);
  }
}

export async function renderShareCardPng(input: ShareCard3DInput): Promise<Blob> {
  const canvas = await renderShareCard3DCanvas(input);
  return cardPng(canvas);
}

export async function renderShareCardJpeg3D(input: ShareCard3DInput): Promise<Blob> {
  const canvas = await renderShareCard3DCanvas(input);
  return cardJpeg(canvas);
}

/**
 * Captures the live 3D Rising Capiz Bell-Lantern opening animation (closed -> rising shade ->
 * glowing portrait reveal with drifting fireflies) and encodes a looping GIF89a animation.
 */
export async function renderShareCardGif(
  input: ShareCard3DInput,
  options?: { onProgress?: (progress: number) => void },
): Promise<Blob> {
  const onProgress = options?.onProgress;
  onProgress?.(0.02);
  await fontsReady();

  const glCanvas = document.createElement('canvas');
  glCanvas.width = GIF_WIDTH;
  glCanvas.height = GIF_HEIGHT;

  const controller = createRisingBellScene({
    canvas: glCanvas,
    name: input.name,
    subtitle: input.subtitle,
    photoUrl: input.photoUrl ?? null,
    photoSource: input.photoSource ?? null,
    fallbackPortraitUrl: input.fallbackPortraitUrl,
    lightsCount: input.lightsCount ?? 12,
    antialias: true,
    dpr: 1,
    highQuality: false,
    preserveDrawingBuffer: true,
    viewOffsetX: CARD_VIEW_OFFSET_X,
    distanceScale: CARD_DISTANCE_SCALE,
    lookAtY: CARD_LOOK_AT_Y,
  });

  const frames: ImageData[] = [];
  const delays: number[] = [];

  try {
    controller.resize(GIF_WIDTH, GIF_HEIGHT);
    await controller.ready;
    onProgress?.(0.08);

    const overlay = makeTypographyLayer(input, GIF_WIDTH, GIF_HEIGHT);
    const work = document.createElement('canvas');
    work.width = GIF_WIDTH;
    work.height = GIF_HEIGHT;
    const ctx = work.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('no canvas');

    // 30-frame choreography (~2.9s smooth loop):
    // 0..3: gentle closed lantern swaying in dusk breeze
    // 4..16: capiz bell-shade glides upward revealing portrait
    // 17..29: open lantern glowing with drifting fireflies + subtle orbit breath
    const totalFrames = 30;
    for (let i = 0; i < totalFrames; i++) {
      let openProgress = 1;
      let delayCs = 9;
      if (i < 4) {
        openProgress = 0;
        delayCs = 9;
      } else if (i < 17) {
        openProgress = (i - 3) / 13;
        delayCs = 8;
      } else if (i === totalFrames - 1) {
        openProgress = 1;
        delayCs = 18;
      } else {
        openProgress = 1;
        delayCs = 9;
      }

      const time = i * 0.12;
      const gentleYaw = CARD_DEFAULT_YAW + Math.sin((i / totalFrames) * Math.PI * 2) * 0.09;

      controller.renderFrame({
        openProgress,
        time,
        dt: 0.12,
        orbitYaw: gentleYaw,
        orbitPitch: CARD_DEFAULT_PITCH,
        calm: false,
      });

      ctx.drawImage(glCanvas, 0, 0, GIF_WIDTH, GIF_HEIGHT);
      ctx.drawImage(overlay, 0, 0, GIF_WIDTH, GIF_HEIGHT);
      frames.push(ctx.getImageData(0, 0, GIF_WIDTH, GIF_HEIGHT));
      delays.push(delayCs);

      onProgress?.(0.08 + ((i + 1) / totalFrames) * 0.24);
      if (i % 6 === 5) await yieldTick();
    }
  } finally {
    controller.dispose();
    releaseWebglCanvas(glCanvas);
  }

  return encodeGif(frames, {
    width: GIF_WIDTH,
    height: GIF_HEIGHT,
    delayCs: delays,
    onProgress: (p) => onProgress?.(0.32 + p * 0.68),
  });
}
