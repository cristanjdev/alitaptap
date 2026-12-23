import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { useMemo, useRef } from 'react';
import * as THREE from 'three';
import type { Lantern } from '../../shared/types.ts';
import { Avatar } from './Avatar.tsx';
import type { CharacterId } from './characters.ts';
import { thirdPersonCamera, type ParkController } from './controller.ts';
import { Fireflies } from './Fireflies.tsx';
import type { ParkLayout } from './layout.ts';
import { Lanterns, type Flare } from './Lanterns.tsx';
import { NavGrid } from './navgrid.ts';
import { Player } from './Player.tsx';
import type { Quality } from './quality.ts';
import { WalkMarker, World } from './World.tsx';

/** Steps the pixel ratio down when frames run slow, so weaker phones stay smooth. */
function AdaptiveResolution({ start }: { start: number }) {
  const setDpr = useThree((state) => state.setDpr);
  const stats = useRef({ frames: 0, time: 0, dpr: start });
  useFrame((_, delta) => {
    const s = stats.current;
    s.frames += 1;
    s.time += delta;
    if (s.time < 2) return;
    const average = s.time / s.frames;
    if (average > 1 / 28 && s.dpr > 0.75) {
      s.dpr = Math.max(0.75, s.dpr - 0.25);
      setDpr(s.dpr);
    }
    s.frames = 0;
    s.time = 0;
  });
  return null;
}

export interface ParkSceneProps {
  layout: ParkLayout;
  lanterns: readonly Lantern[];
  controller: ParkController;
  character: CharacterId;
  quality: Quality;
  reducedMotion: boolean;
  coarse: boolean;
  selected: string | null;
  flare: Flare | null;
  focusSlug: string | null;
  label: string;
  onSelect: (slug: string | null) => void;
}

export default function ParkScene(props: ParkSceneProps) {
  const { layout, lanterns, controller, character, quality, reducedMotion, coarse, selected, flare, focusSlug, label, onSelect } = props;
  const nav = useMemo(() => new NavGrid(layout), [layout]);
  const initialCamera = thirdPersonCamera(controller.player);

  return (
    <div className="park-canvas" role="region" aria-label={label}>
      <Canvas
        dpr={quality.dpr}
        flat
        resize={{ scroll: false, debounce: { scroll: 0, resize: 0 } }}
        gl={{ antialias: quality.antialias, powerPreference: 'high-performance', alpha: false }}
        camera={{ fov: 62, near: 0.1, far: 1300, position: initialCamera.position }}
        onCreated={({ gl, scene, camera }) => {
          gl.setClearColor('#143D4C');
          scene.fog = new THREE.Fog('#2A5866', 55, 380);
          camera.lookAt(...initialCamera.target);
        }}
      >
        <World layout={layout} controller={controller} reducedMotion={reducedMotion} />
        <Lanterns lanterns={lanterns} layout={layout} selected={selected} flare={flare} reducedMotion={reducedMotion} />
        <Fireflies layout={layout} count={quality.fireflies} reducedMotion={reducedMotion} />
        <WalkMarker controller={controller} reducedMotion={reducedMotion} />
        <Avatar controller={controller} character={character} reducedMotion={reducedMotion} />
        <Player
          controller={controller}
          layout={layout}
          nav={nav}
          lanterns={lanterns}
          focusSlug={focusSlug}
          reducedMotion={reducedMotion}
          coarse={coarse}
          onSelect={onSelect}
        />
        <AdaptiveResolution start={quality.dpr} />
      </Canvas>
    </div>
  );
}
