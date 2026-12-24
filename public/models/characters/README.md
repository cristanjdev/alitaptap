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
