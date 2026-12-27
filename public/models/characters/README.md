# External 3D Character Models (`.glb`) & Dusk HDRI

Drop textured `.glb` meshes generated from `Tencent/Hunyuan3D-2`, `microsoft/TRELLIS`, or Blender right into this folder, then enable each character one by one in `manifest.json`:

```json
{
  "models": {
    "cat": "/models/characters/cat.glb",
    "aspin": "/models/characters/aspin.glb",
    "keeper": "/models/characters/keeper.glb",
    "spirit": "/models/characters/spirit.glb",
    "tala": "/models/characters/tala.glb"
  },
  "hdr": "/env/takipsilim.hdr"
}
```

Any character omitted from `models` (or whose file fails to load) automatically falls back to its upgraded PBR procedural rig in `src/park/Avatar.tsx`.

## Authoring Tips
- **Orientation:** Models facing `+Z` (default for Hunyuan3D-2 / TRELLIS) are automatically rotated `180°` to face `-Z` (Alitaptap's forward direction).
- **Scale & Grounding:** Each `.glb` is automatically centered in X/Z, grounded at `min.y = 0`, and scaled to its character's target height in `CHARACTER_MODELS` (`src/park/character-loader.ts`).
- **Animations:** Rigged `.glb` files with `AnimationClip`s (`idle`, `walk`, `run`, `jump`, `sit`) automatically play via `THREE.AnimationMixer` with smooth cross-fades. Static AI-generated meshes automatically receive gentle procedural breathing, hover, walk/run bounce, and jump tilt.
- **Selective Bloom:** Any sub-mesh named with `lantern`, `glow`, `firefly`, `halo`, `orb`, or `star` automatically receives HDR emissive bloom; meshes named with `wing` receive translucent iridescent `MeshPhysicalMaterial`.

## Sculpted Characters
All five characters, and Tala's kitten, are made in this project, not dropped in here. Each has a script in `scripts/characters/` (`cat`, `aspin`, `keeper`, `diwata`, `tala`). For example, `python scripts/characters/keeper.py` (needs `numpy` and `scipy`) sculpts the Lantern Keeper, adds the skeleton and writes `src/assets/characters/keeper.glb`. `tala.py` also writes the kitten.

`glbUrl` in `CHARACTER_MODELS` points to those files. They have no animation clips: `src/park/pet-rig.ts` moves the four-legged ones and `src/park/person-rig.ts` the others, so feet step on the ground at any speed. `tests/pet-rig.test.ts` and `tests/person-rig.test.ts` check the movement.
