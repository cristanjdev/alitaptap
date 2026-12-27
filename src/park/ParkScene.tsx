import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import type { Lantern } from '../../shared/types.ts';
import { Avatar } from './Avatar.tsx';
import type { CharacterId } from './characters.ts';
import { thirdPersonCamera, type ParkController } from './controller.ts';
import { Fireflies } from './Fireflies.tsx';
import type { ParkLayout } from './layout.ts';
import { Lanterns, type BackWriter, type Flare } from './Lanterns.tsx';
import { NavGrid } from './navgrid.ts';
import { Player } from './Player.tsx';
import type { Quality } from './quality.ts';
import { WalkMarker, World } from './World.tsx';

/** Steps the pixel ratio down when frames run slow, so weaker phones stay smooth. */
function AdaptiveResolution({ start, backdrop }: { start: number; backdrop: boolean }) {
  const setDpr = useThree((state) => state.setDpr);
  const stats = useRef({ frames: 0, time: 0, dpr: start });
  useFrame((_, delta) => {
    const s = stats.current;
    // A single long gap (coming back from a close-up, or building one) says nothing about speed.
    // Nor do frames that are far apart on purpose.
    if (delta > 0.3 || backdrop) return;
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

/** Says once that the park is on screen. The first frame builds everything, so it is the slow one. */
function FirstPicture({ ready, onDrawn }: { ready: { current: boolean }; onDrawn: () => void }) {
  const frames = useRef(0);
  const since = useRef(performance.now());
  useFrame(() => {
    // The visitor's character comes in its own file. On a very slow line, the park opens without it.
    if (!ready.current && performance.now() - since.current < 6000) return;
    // This runs before each frame is drawn: on the third, two are done.
    frames.current += 1;
    if (frames.current === 3) onDrawn();
  });
  return null;
}

/** Draws the park now and then while it is only the backdrop: fireflies still drift. */
function BackdropFrames() {
  const invalidate = useThree((state) => state.invalidate);
  useEffect(() => {
    const timer = window.setInterval(() => invalidate(), 50);
    return () => window.clearInterval(timer);
  }, [invalidate]);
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
  /** Stop drawing while a close-up covers the park, so only one 3D scene runs at a time. */
  paused: boolean;
  /** Draw less often while the character picker, a 3D scene of its own, is in front. */
  backdrop: boolean;
  focusSlug: string | null;
  label: string;
  onSelect: (slug: string | null) => void;
  /** What the backs of the lanterns say. */
  backs: BackWriter;
  /** The park is on screen. */
  onDrawn: () => void;
}

export default function ParkScene(props: ParkSceneProps) {
  const { layout, lanterns, controller, character, quality, reducedMotion, coarse, selected, flare, paused, backdrop, focusSlug, label, onSelect, backs, onDrawn } = props;
  const nav = useMemo(() => new NavGrid(layout), [layout]);
  const initialCamera = thirdPersonCamera(controller.player);
  const characterReady = useRef(false);

  return (
    <div className="park-canvas" role="region" aria-label={label}>
      <Canvas
        dpr={quality.dpr}
        frameloop={paused ? 'never' : backdrop ? 'demand' : 'always'}
        flat
        resize={{ scroll: false, debounce: { scroll: 0, resize: 0 } }}
        gl={{ antialias: quality.antialias, powerPreference: 'high-performance', alpha: false }}
        camera={{ fov: 62, near: 0.1, far: 1300, position: initialCamera.position }}
        onCreated={({ gl, scene, camera }) => {
          gl.setClearColor('#0A2433');
          scene.fog = new THREE.Fog('#1E4454', 55, 380);
          camera.lookAt(...initialCamera.target);
        }}
      >
        {/* First: changing the resolution resets the camera's lens, which Player then sets for the frame. */}
        <AdaptiveResolution start={quality.dpr} backdrop={backdrop} />
        <FirstPicture ready={characterReady} onDrawn={onDrawn} />
        {backdrop && <BackdropFrames />}
        <World layout={layout} lanterns={lanterns} controller={controller} reducedMotion={reducedMotion} />
        <Lanterns lanterns={lanterns} layout={layout} selected={selected} flare={flare} controller={controller} backs={backs} sheetSize={quality.tier === 'high' ? 2048 : 1024} reducedMotion={reducedMotion} />
        <Fireflies layout={layout} touch={controller.touch} count={quality.fireflies} reducedMotion={reducedMotion} />
        <WalkMarker controller={controller} reducedMotion={reducedMotion} />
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
        {/* After Player, so the character is drawn where it is now, not a frame behind the camera. */}
        <Avatar controller={controller} character={character} reducedMotion={reducedMotion} onReady={() => { characterReady.current = true; }} />
      </Canvas>
    </div>
  );
}
