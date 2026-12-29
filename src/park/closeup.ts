import type { Favourite } from '../../shared/types.ts';
import { CLOSEUP_LOOK_Y, CLOSEUP_PITCH, CLOSEUP_YAW } from './lantern-flight.ts';
import type { LanternBack } from './lantern-words.ts';
import type { Quality } from './quality.ts';
import { createRisingBellScene, type RisingBellSceneController } from './rising-bell-scene.ts';

/**
 * The park's one close-up scene, kept for as long as the visitor is in the park. Building it
 * and drawing it the first time takes a few tenths of a second, which would stop the flight to
 * the lantern, so the park builds it ahead in a quiet moment and every lantern then reuses it.
 */
export interface Closeup {
  canvas: HTMLCanvasElement;
  controller: RisingBellSceneController;
}

/** Holds the scene, or null before it is built and after its graphics context was lost. */
export interface CloseupHolder {
  current: Closeup | null;
}

export interface CloseupPet {
  key: string;
  photoUrl: string | null;
  fallback: string;
  name: string;
  subtitle: string;
  /** What is written on the back of the lantern. */
  back: LanternBack;
  lights: number;
  sampaguita: number;
  favourite: number;
  /** The pet's favourite thing, as the family chose it. */
  thing: Favourite | null;
  /** What today is for the pet, on boards under the name. */
  days?: readonly string[];
}

/** The scene, built now if need be. Throws when the device gives no WebGL. */
export function openCloseup(holder: CloseupHolder, pet: CloseupPet, quality: Quality): Closeup {
  if (holder.current) return holder.current;
  const canvas = document.createElement('canvas');
  canvas.className = 'lantern-stage-canvas';
  const controller = createRisingBellScene({
    canvas,
    name: pet.name,
    subtitle: pet.subtitle,
    back: pet.back,
    photoUrl: pet.photoUrl,
    fallbackPortraitUrl: pet.fallback,
    lightsCount: Math.max(12, pet.lights),
    sampaguitaCount: pet.sampaguita,
    antialias: quality.antialias,
    dpr: quality.dpr,
    highQuality: quality.tier === 'high',
    lookAtY: CLOSEUP_LOOK_Y,
    showParkGround: true,
    hangStill: true,
    opens: true,
    safeInsets: { top: 120, bottom: 144, aside: 0 },
  });
  holder.current = { canvas, controller };
  return holder.current;
}

/** Builds the scene and draws it once, off the page. */
export async function prepareCloseup(holder: CloseupHolder, pet: CloseupPet, quality: Quality): Promise<void> {
  const built = holder.current !== null;
  const mine = openCloseup(holder, pet, quality);
  if (built) return;
  await mine.controller.warmUp();
  // Already shown, or closed with the park, meanwhile.
  if (holder.current !== mine || mine.canvas.isConnected) return;
  mine.controller.resize(window.innerWidth, window.innerHeight);
  mine.controller.renderFrame({ wake: 0, time: 0, dt: 0, orbitYaw: CLOSEUP_YAW, orbitPitch: CLOSEUP_PITCH, calm: true });
}

export function dropCloseup(holder: CloseupHolder): void {
  holder.current?.controller.dispose();
  holder.current = null;
}
