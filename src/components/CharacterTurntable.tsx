import { useEffect, useRef, type RefObject } from 'react';
import * as THREE from 'three';
import { buildCharacter, type CharacterRig } from '../park/Avatar.tsx';
import { CHARACTERS, type CharacterId } from '../park/characters.ts';

export interface TurntableSpinState {
  yaw: number;
  velocity: number;
  dragging: boolean;
}

interface SlotScene {
  id: CharacterId;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  holder: THREE.Group;
  rig: CharacterRig;
  ringMat: THREE.MeshBasicMaterial;
  key: THREE.DirectionalLight;
  rim: THREE.DirectionalLight;
  hemi: THREE.HemisphereLight;
  pedestal: THREE.Group;
  boxMinY: number;
  boxSize: THREE.Vector3;
  boxCenter: THREE.Vector3;
  dispose: () => void;
}

/** Computes bounding box strictly across body meshes (skipping ground shadow & glow sprites). */
function measureRigMeshes(rig: CharacterRig): THREE.Box3 {
  rig.root.updateMatrixWorld(true);
  const box = new THREE.Box3();
  const meshBox = new THREE.Box3();
  rig.root.traverse((node) => {
    if (node === rig.shadow) return;
    if (node instanceof THREE.Mesh && node.geometry) {
      meshBox.setFromObject(node);
      if (!meshBox.isEmpty()) box.union(meshBox);
    }
  });
  return box;
}

function createSlotScene(id: CharacterId, initialYaw: number): SlotScene {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(30, 0.65, 0.1, 40);

  const hemi = new THREE.HemisphereLight('#cde6f2', '#24362e', 1.25);
  const key = new THREE.DirectionalLight('#fff2d6', 1.6);
  key.position.set(2.4, 3.8, 3.6);
  const rim = new THREE.DirectionalLight('#f4c95d', 1.35);
  rim.position.set(-2.5, 2.2, -2.8);
  const fill = new THREE.DirectionalLight('#86bfd6', 0.45);
  fill.position.set(-2.2, 1.4, 2.2);
  scene.add(hemi, key, rim, fill);

  const rig = buildCharacter(id);
  rig.shadow.visible = false;
  rig.animate({
    t: 0,
    y: 0,
    vy: 0,
    stride: 0,
    run: 0,
    walkPhase: 0,
    air: 0,
    sit: 0,
    landDip: 0,
    reducedMotion: true,
  });

  const holder = new THREE.Group();
  holder.rotation.y = initialYaw;
  holder.add(rig.root);
  scene.add(holder);

  const box = measureRigMeshes(rig);
  const boxMinY = box.min.y;
  const boxSize = box.getSize(new THREE.Vector3());
  const boxCenter = box.getCenter(new THREE.Vector3());

  const pedestal = new THREE.Group();
  const discGeo = new THREE.CylinderGeometry(1, 1.07, 0.045, 36);
  const discMat = new THREE.MeshLambertMaterial({ color: '#133b49', transparent: true, opacity: 0.78 });
  const disc = new THREE.Mesh(discGeo, discMat);
  disc.position.y = -0.022;
  const ringGeo = new THREE.RingGeometry(0.92, 0.99, 48);
  ringGeo.rotateX(-Math.PI / 2);
  const ringMat = new THREE.MeshBasicMaterial({
    color: '#f4c95d',
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
  });
  const ring = new THREE.Mesh(ringGeo, ringMat);
  ring.position.y = 0.004;
  pedestal.add(disc, ring);
  scene.add(pedestal);

  return {
    id,
    scene,
    camera,
    holder,
    rig,
    ringMat,
    key,
    rim,
    hemi,
    pedestal,
    boxMinY,
    boxSize,
    boxCenter,
    dispose() {
      rig.dispose();
      discGeo.dispose();
      discMat.dispose();
      ringGeo.dispose();
      ringMat.dispose();
    },
  };
}

/**
 * Single WebGL-context multi-viewport renderer that renders all 5 playable 3D characters
 * simultaneously inside their matching full-height vertical showcase columns using
 * `setViewport` + `setScissor`. Zero extra WebGL contexts, full 360° auto-rotation,
 * per-column drag-to-spin, and head-to-toe auto framing.
 */
export default function CharacterGalleryCanvas({
  slotRefs,
  spinRef,
  activeId,
  hoveredId,
  reducedMotion = false,
  onFallback,
}: {
  slotRefs: RefObject<(HTMLDivElement | null)[]>;
  spinRef: RefObject<Record<CharacterId, TurntableSpinState>>;
  activeId: CharacterId;
  hoveredId: CharacterId | null;
  reducedMotion?: boolean;
  onFallback?: () => void;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const stateRef = useRef({ activeId, hoveredId, reducedMotion });
  stateRef.current = { activeId, hoveredId, reducedMotion };

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' });
    } catch {
      onFallback?.();
      return;
    }

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.setScissorTest(true);
    renderer.domElement.className = 'char-gallery-canvas';
    host.appendChild(renderer.domElement);

    const slots: SlotScene[] = CHARACTERS.map((id, i) =>
      createSlotScene(id, spinRef.current[id]?.yaw ?? 0.35 + i * 0.2),
    );

    // Unify ground plane, pedestal size, and camera framing across all 5 characters
    // so every pedestal sits on the exact same horizontal baseline.
    const sharedGroundY = Math.min(0, ...slots.map((s) => s.boxMinY)) - 0.015;
    const sharedMaxH = Math.max(1.0, ...slots.map((s) => s.boxMinY + s.boxSize.y - sharedGroundY));
    const sharedMaxW = Math.max(0.9, ...slots.map((s) => Math.max(s.boxSize.x, s.boxSize.z)));
    const sharedPedRadius = THREE.MathUtils.clamp(sharedMaxW * 0.64, 0.58, 0.84);
    for (const slot of slots) {
      slot.pedestal.position.y = sharedGroundY;
      slot.pedestal.scale.set(sharedPedRadius, 1, sharedPedRadius);
    }

    const resize = () => {
      const w = Math.max(1, host.clientWidth);
      const h = Math.max(1, host.clientHeight);
      renderer.setSize(w, h, false);
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(host);

    let raf = 0;
    let last = performance.now();
    const start = last;

    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const t = (now - start) / 1000;
      const { activeId: curActive, hoveredId: curHover, reducedMotion: rm } = stateRef.current;

      const hostRect = host.getBoundingClientRect();
      const hostW = hostRect.width;
      const hostH = hostRect.height;
      if (hostW <= 0 || hostH <= 0) return;

      renderer.setScissorTest(false);
      renderer.setClearColor(0x000000, 0);
      renderer.clear();
      renderer.setScissorTest(true);

      for (let i = 0; i < slots.length; i++) {
        const slot = slots[i]!;
        const el = slotRefs.current[i];
        if (!el) continue;

        const rect = el.getBoundingClientRect();
        if (rect.width <= 4 || rect.height <= 4) continue;
        // Skip columns scrolled off-screen on narrow mobile carousels.
        if (rect.right <= hostRect.left || rect.left >= hostRect.right || rect.bottom <= hostRect.top || rect.top >= hostRect.bottom) {
          continue;
        }

        const spin = spinRef.current[slot.id];
        const isActive = slot.id === curActive;
        const isHover = slot.id === curHover;

        if (spin && !spin.dragging) {
          if (Math.abs(spin.velocity) > 0.01) {
            spin.yaw += spin.velocity * dt;
            spin.velocity *= Math.pow(0.08, dt);
          } else if (!rm) {
            const speed = isActive ? 0.68 : isHover ? 0.85 : 0.42;
            spin.yaw += dt * speed;
          }
        }
        slot.holder.rotation.y = spin ? spin.yaw : 0.4;

        // Emphasize selected/hovered hero with warmer key + gold rim + glowing pedestal ring.
        const boost = isActive ? 1 : isHover ? 0.85 : 0.6;
        slot.hemi.intensity = THREE.MathUtils.lerp(0.95, 1.38, boost);
        slot.key.intensity = THREE.MathUtils.lerp(1.1, 1.72, boost);
        slot.rim.intensity = THREE.MathUtils.lerp(0.7, 1.55, boost);
        slot.ringMat.opacity = isActive ? 0.85 : isHover ? 0.58 : 0.28;

        slot.rig.animate({
          t: t + i * 0.7,
          y: 0,
          vy: 0,
          stride: 0,
          run: 0,
          walkPhase: 0,
          air: 0,
          sit: 0,
          landDip: 0,
          reducedMotion: rm,
        });

        // Map DOM rect into bottom-up WebGL viewport/scissor coordinates.
        const vx = rect.left - hostRect.left;
        const vy = hostRect.bottom - rect.bottom;
        const aspect = Math.max(0.35, rect.width / rect.height);
        slot.camera.aspect = aspect;
        slot.camera.updateProjectionMatrix();

        const fovRad = THREE.MathUtils.degToRad(slot.camera.fov);
        const fitH = (sharedMaxH * 0.62) / Math.tan(fovRad / 2);
        const fitW = (sharedMaxW * 0.72) / (Math.tan(fovRad / 2) * aspect);
        const dist = Math.max(fitH, fitW) + 0.52;
        const targetY = sharedGroundY + sharedMaxH * 0.44;
        slot.camera.position.set(0, targetY + dist * 0.21, dist * 0.98);
        slot.camera.lookAt(0, targetY - sharedMaxH * 0.04, 0);

        renderer.setViewport(vx, vy, rect.width, rect.height);
        renderer.setScissor(vx, vy, rect.width, rect.height);
        renderer.render(slot.scene, slot.camera);
      }
    };
    raf = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(raf);
      observer.disconnect();
      for (const slot of slots) slot.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return <div ref={hostRef} className="char-gallery-canvas-host" aria-hidden="true" />;
}
