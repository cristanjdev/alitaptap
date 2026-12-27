import { LANTERN_TREES, type Lantern } from '../../shared/types.ts';

/**
 * A new pet's tree: it grows out of the ground, the pet's lantern comes out on it, and the
 * lantern is lit. When other lanterns already hang on the tree, only the lantern comes.
 * Plain mutable state on the controller, read by the 3D scene every frame.
 */
export interface Growth {
  slug: string;
  /** False when the tree already stands there for another pet. */
  grows: boolean;
  /** Seconds since it began; below 0 while it waits for the park to be on screen. */
  age: number;
  onLit: () => void;
}

export const GROW_SECONDS = 3.4;
const LANTERN_SECONDS = 0.9;
/** The lantern's light takes this long to spread over the tree. */
const GLOW_SECONDS = 1.2;

/** When the lantern starts to come out: as the tree has nearly its full size. */
const lanternAt = (growth: Growth) => (growth.grows ? GROW_SECONDS * 0.88 : 0.5);
const litAt = (growth: Growth) => lanternAt(growth) + LANTERN_SECONDS + 0.25;

const clamp = (k: number) => Math.max(0, Math.min(1, k));
const smooth = (k: number) => Math.min(1, k * k * k * (k * (k * 6 - 15) + 10));

/** How much of its height and width the tree has. A young tree is tall before it is wide. */
export function treeSize(growth: Growth): { tall: number; wide: number } {
  if (!growth.grows) return { tall: 1, wide: 1 };
  const k = clamp(growth.age / GROW_SECONDS);
  // Never quite nothing: a shape without any size has no light on it.
  return { tall: 0.004 + 0.996 * smooth(clamp(k * 1.12)), wide: 0.002 + 0.998 * smooth(k) };
}

/** How much of its size the lantern has. */
export const lanternSize = (growth: Growth): number => smooth(clamp((growth.age - lanternAt(growth)) / LANTERN_SECONDS));

export const isLit = (growth: Growth): boolean => growth.age >= litAt(growth);

/** How much of the lantern's light is on its tree. */
export const treeGlow = (growth: Growth): number => (growth.grows ? smooth(clamp((growth.age - litAt(growth)) / GLOW_SECONDS)) : 1);

/** One step of `dt` seconds. True on the step that lights the lantern. */
export function grow(growth: Growth, dt: number): boolean {
  if (growth.age < 0) return false;
  const before = isLit(growth);
  growth.age += dt;
  if (before || !isLit(growth)) return false;
  growth.onLit();
  return true;
}

/** Does this pet have its tree to itself? */
export function aloneOnTree(slug: string, lanterns: readonly Pick<Lantern, 'slug' | 'slot'>[]): boolean {
  const own = lanterns.find((l) => l.slug === slug);
  return own !== undefined && !lanterns.some((l) => l !== own && l.slot % LANTERN_TREES === own.slot % LANTERN_TREES);
}
