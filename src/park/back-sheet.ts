import * as THREE from 'three';
import { toUv, type UvRect } from './atlas.ts';
import { drawBack, plainBack, type LanternBack } from './lantern-words.ts';

/**
 * What is written on the backs of the park's lanterns, in one texture. Its writing can only be read
 * from a few steps away, so only the lanterns nearest the visitor have a tile of their own; the
 * rest share the first tile, a ring with no name. A tile is painted at a time, as they come near.
 */
export const BACK_TILES = 6 * 6;
/** Lanterns that can have a tile of their own. */
export const NEAR_BACKS = BACK_TILES - 1;

/**
 * Gives the lanterns in `near` (nearest first, at most NEAR_BACKS) a tile, taking tiles only from
 * those that are no longer near. `owners` holds the lantern of each tile, or -1; tile 0 is shared.
 * Returns the tiles that changed hands.
 */
export function shareTiles(near: readonly number[], owners: Int16Array): number[] {
  const wanted = new Set(near);
  const spare: number[] = [];
  for (let tile = owners.length - 1; tile > 0; tile--) {
    if (!wanted.delete(owners[tile]!)) spare.push(tile);
  }
  // Empty tiles first, so a lantern keeps its writing for as long as it can.
  spare.sort((a, b) => Number(owners[a] === -1) - Number(owners[b] === -1));
  const changed: number[] = [];
  for (const lantern of wanted) {
    const tile = spare.pop();
    if (tile === undefined) break;
    owners[tile] = lantern;
    changed.push(tile);
  }
  return changed;
}

export interface BackSheet {
  texture: THREE.Texture;
  /** Where a tile is in the texture. */
  rect: (tile: number) => UvRect;
  paint: (gl: THREE.WebGLRenderer, tile: number, back: LanternBack) => void;
  dispose: () => void;
}

export function createBackSheet(size: number): BackSheet {
  const across = Math.sqrt(BACK_TILES);
  const side = Math.floor(size / across);
  const sheet = document.createElement('canvas');
  sheet.width = size;
  sheet.height = size;
  const tile = document.createElement('canvas');
  tile.width = side;
  tile.height = side;
  drawBack(tile, plainBack(''));
  sheet.getContext('2d')!.drawImage(tile, 0, 0);

  const texture = new THREE.CanvasTexture(sheet);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  const tileTexture = new THREE.CanvasTexture(tile);
  tileTexture.colorSpace = THREE.SRGBColorSpace;
  const place = new THREE.Vector2();
  const corner = (index: number) => ({ x: (index % across) * side, y: Math.floor(index / across) * side });

  return {
    texture,
    // A little inside the tile, so its neighbours never show at the edge.
    rect: (index) => {
      const { x, y } = corner(index);
      return toUv({ x: x + 2, y: y + 2, w: side - 4, h: side - 4 }, size);
    },
    paint: (gl, index, back) => {
      const { x, y } = corner(index);
      drawBack(tile, back);
      gl.copyTextureToTexture(tileTexture, texture, null, place.set(x, size - y - side));
    },
    dispose: () => {
      texture.dispose();
      tileTexture.dispose();
    },
  };
}
