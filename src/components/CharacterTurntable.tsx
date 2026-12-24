import { useEffect, useRef, type RefObject } from 'react';
import * as THREE from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { buildCharacter, type CharacterRig } from '../park/Avatar.tsx';
import {
  createDuskEnvironment,
  loadCharacterGlbRig,
  loadManifestHdrEnvironment,
} from '../park/character-loader.ts';
import { CHARACTERS, type CharacterId } from '../park/characters.ts';
import type { Quality } from '../park/quality.ts';

export interface TurntableSpinState {
  yaw: number;
  velocity: number;
  dragging: boolean;
}

interface FireflyMote {
  mesh: THREE.Mesh;
  radius: number;
  height: number;
  speed: number;
  phase: number;
}

interface SlotScene {
  id: CharacterId;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  holder: THREE.Group;
  rig: CharacterRig;
  ringMat: THREE.MeshStandardMaterial;
  rimMat: THREE.MeshStandardMaterial;
  key: THREE.DirectionalLight;
  rim: THREE.DirectionalLight;
  coolRim: THREE.DirectionalLight;
  hemi: THREE.HemisphereLight;
  pedestal: THREE.Group;
  motes: FireflyMote[];
  boxMinY: number;
  boxSize: THREE.Vector3;
  boxCenter: THREE.Vector3;
  dispose: () => void;
}

/** Alpha-preserving ACES Filmic + selective Bloom composite shader for transparent overlay canvases. */
const compositeVertex = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const compositeFragment = /* glsl */ `
  uniform sampler2D tScene;
  uniform sampler2D tBloom;
  uniform float uExposure;
  varying vec2 vUv;

  vec3 duskToneFit(vec3 v) {
    vec3 a = v * (v + 0.0245786) - 0.000090537;
    vec3 b = v * (0.983729 * v + 0.4329510) + 0.238081;
    return a / b;
  }

  vec3 duskAcesFilmic(vec3 color) {
    mat3 ACESInputMat = mat3(
      0.59719, 0.07600, 0.02840,
      0.35458, 0.90834, 0.13383,
      0.04823, 0.01566, 0.83777
    );
    mat3 ACESOutputMat = mat3(
       1.60475, -0.10208, -0.00327,
      -0.53108,  1.10813, -0.07276,
      -0.07367, -0.00605,  1.07602
    );
    color *= 0.6;
    color = ACESInputMat * color;
    color = duskToneFit(color);
    color = ACESOutputMat * color;
    return clamp(color, 0.0, 1.0);
  }

  vec3 duskLinearToSrgb(vec3 c) {
    return mix(
      c * 12.92,
      1.055 * pow(max(c, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055,
      step(vec3(0.0031308), c)
    );
  }

  void main() {
    vec4 sc = texture2D(tScene, vUv);
    vec3 bloom = max(texture2D(tBloom, vUv).rgb, vec3(0.0));

    float a = clamp(sc.a, 0.0, 1.0);
    vec3 scStraight = a > 0.0005 ? sc.rgb / a : vec3(0.0);
    vec3 scSrgb = duskLinearToSrgb(duskAcesFilmic(scStraight * uExposure));
    vec3 blSrgb = duskLinearToSrgb(duskAcesFilmic(bloom * uExposure));

    // Premultiplied alpha output: opaque/MSAA character geometry stays razor sharp while
    // selective bloom halos float softly over the live dusk backdrop with zero dark box.
    float blLuma = max(blSrgb.r, max(blSrgb.g, blSrgb.b));
    float blAlpha = clamp(blLuma * 0.72, 0.0, 1.0);
    float outA = clamp(a + (1.0 - a) * blAlpha, 0.0, 1.0);
    vec3 outRGB = scSrgb * a + blSrgb * (1.0 - a * 0.22);
    gl_FragColor = vec4(clamp(outRGB, 0.0, 1.0), outA);
  }
`;

/** Soft radial ground contact shadow decal placed on each pedestal under the character's feet. */
function makeContactShadowTexture(): THREE.CanvasTexture {
  const cv = document.createElement('canvas');
  cv.width = 128;
  cv.height = 128;
  const ctx = cv.getContext('2d')!;
  const grad = ctx.createRadialGradient(64, 64, 6, 64, 64, 60);
  grad.addColorStop(0, 'rgba(3, 12, 18, 0.72)');
  grad.addColorStop(0.48, 'rgba(4, 15, 22, 0.36)');
  grad.addColorStop(1, 'rgba(4, 15, 22, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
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

/**
 * The characters carry a lamp strong enough to light the park's ground. Up close it burns white
 * fur and cloaks out, and the glow then spreads from them, so here it is only a soft warmth.
 */
function softenLamps(rig: CharacterRig): void {
  rig.root.traverse((node) => {
    if (!(node instanceof THREE.PointLight)) return;
    node.intensity = 0.35;
    node.decay = 1;
  });
}

function createSlotScene(
  id: CharacterId,
  initialYaw: number,
  envTexture: THREE.Texture,
  contactShadowTex: THREE.CanvasTexture,
  moteGeo: THREE.BufferGeometry,
  moteMat: THREE.Material,
): SlotScene {
  const scene = new THREE.Scene();
  scene.environment = envTexture;
  scene.environmentIntensity = 0.88;
  const camera = new THREE.PerspectiveCamera(30, 0.65, 0.1, 40);

  // Moody twilight 3-point + soft shadow-casting key + warm golden pedestal rim lighting
  const hemi = new THREE.HemisphereLight('#A8D8EC', '#1D332B', 0.92);
  const key = new THREE.DirectionalLight('#FFEAD0', 1.65);
  key.position.set(2.3, 4.1, 3.4);
  key.castShadow = true;
  key.shadow.mapSize.set(512, 512);
  key.shadow.camera.near = 0.5;
  key.shadow.camera.far = 11;
  key.shadow.camera.left = -1.35;
  key.shadow.camera.right = 1.35;
  key.shadow.camera.top = 2.0;
  key.shadow.camera.bottom = -0.6;
  key.shadow.bias = -0.0005;
  key.shadow.normalBias = 0.022;
  key.shadow.radius = 3.2;

  // Warm golden back-rim so every character pops cleanly against the dark forest/sea backdrop
  const rim = new THREE.DirectionalLight('#F6CA62', 1.75);
  rim.position.set(-2.4, 2.5, -2.9);

  // Subtle cool sea-teal opposite rim fill
  const coolRim = new THREE.DirectionalLight('#74C7E0', 0.72);
  coolRim.position.set(2.2, 1.8, -2.5);

  scene.add(hemi, key, rim, coolRim);

  const rig = buildCharacter(id);
  softenLamps(rig);
  rig.shadow.visible = false;
  rig.animate({
    t: 0,
    dt: 0,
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

  // Sculpted dark dusk basalt pedestal with brushed-brass collar, HDR bloom ring & soft contact shadow
  const pedestal = new THREE.Group();
  const discGeo = new THREE.CylinderGeometry(0.98, 1.08, 0.065, 44);
  const discMat = new THREE.MeshPhysicalMaterial({
    color: '#102D3A',
    roughness: 0.58,
    metalness: 0.12,
    clearcoat: 0.14,
    clearcoatRoughness: 0.52,
    transparent: true,
    opacity: 0.88,
  });
  const disc = new THREE.Mesh(discGeo, discMat);
  disc.position.y = -0.032;
  disc.receiveShadow = true;

  const rimBevelGeo = new THREE.TorusGeometry(0.99, 0.014, 10, 48);
  rimBevelGeo.rotateX(Math.PI / 2);
  const rimMat = new THREE.MeshStandardMaterial({
    color: '#C8A252',
    metalness: 0.85,
    roughness: 0.28,
    emissive: new THREE.Color('#F4C95D'),
    emissiveIntensity: 0.22,
  });
  const rimBevel = new THREE.Mesh(rimBevelGeo, rimMat);
  rimBevel.position.y = 0.001;

  // HDR glowing ring on top surface — triggers selective Bloom when active/hovered
  const ringGeo = new THREE.RingGeometry(0.9, 0.96, 56);
  ringGeo.rotateX(-Math.PI / 2);
  const ringMat = new THREE.MeshStandardMaterial({
    color: '#FFE08A',
    emissive: new THREE.Color('#FFD266'),
    emissiveIntensity: 0.6,
    roughness: 0.25,
    metalness: 0.4,
    transparent: true,
    opacity: 0.65,
    depthWrite: false,
  });
  const ring = new THREE.Mesh(ringGeo, ringMat);
  ring.position.y = 0.004;

  // Soft ground contact shadow directly beneath the character's feet
  const contactGeo = new THREE.PlaneGeometry(1.38, 1.38);
  contactGeo.rotateX(-Math.PI / 2);
  const contactMat = new THREE.MeshBasicMaterial({
    map: contactShadowTex,
    transparent: true,
    opacity: 0.82,
    depthWrite: false,
  });
  const contact = new THREE.Mesh(contactGeo, contactMat);
  contact.position.y = 0.003;

  pedestal.add(disc, rimBevel, ring, contact);
  scene.add(pedestal);

  // 3 tiny HDR firefly motes orbiting each character for soft dusk bloom atmosphere
  const motes: FireflyMote[] = [];
  for (let m = 0; m < 3; m++) {
    const mesh = new THREE.Mesh(moteGeo, moteMat);
    scene.add(mesh);
    motes.push({
      mesh,
      radius: 0.48 + m * 0.14,
      height: 0.42 + m * 0.38,
      speed: 0.55 + m * 0.22,
      phase: m * 2.1 + initialYaw * 3.1,
    });
  }

  return {
    id,
    scene,
    camera,
    holder,
    rig,
    ringMat,
    rimMat,
    key,
    rim,
    coolRim,
    hemi,
    pedestal,
    motes,
    boxMinY,
    boxSize,
    boxCenter,
    dispose() {
      this.rig.dispose();
      discGeo.dispose();
      discMat.dispose();
      rimBevelGeo.dispose();
      rimMat.dispose();
      ringGeo.dispose();
      ringMat.dispose();
      contactGeo.dispose();
      contactMat.dispose();
    },
  };
}

/**
 * Single WebGL-context multi-viewport renderer that renders all 5 playable 3D characters
 * simultaneously inside their matching full-height vertical showcase columns using:
 * - Procedural/RGBE dusk HDRI reflections (`PMREMGenerator`)
 * - Soft PCF shadows + soft radial ground contact shadows + golden rim lights
 * - Progressive external `.glb` model loading with `AnimationMixer` & procedural PBR fallback
 * - Alpha-preserving selective `UnrealBloomPass` + ACES Filmic tone mapping so only HDR
 *   lanterns, fireflies, wings, and active pedestal rings cast a warm glow over the live backdrop.
 */
export default function CharacterGalleryCanvas({
  slotRefs,
  spinRef,
  activeId,
  hoveredId,
  quality,
  reducedMotion = false,
  onFallback,
}: {
  slotRefs: RefObject<(HTMLDivElement | null)[]>;
  spinRef: RefObject<Record<CharacterId, TurntableSpinState>>;
  activeId: CharacterId;
  hoveredId: CharacterId | null;
  quality: Quality;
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
      renderer = new THREE.WebGLRenderer({
        // The picture is smoothed in sceneRT, before it gets here.
        antialias: false,
        alpha: true,
        premultipliedAlpha: true,
        powerPreference: 'high-performance',
      });
    } catch {
      onFallback?.();
      return;
    }

    const high = quality.tier === 'high';
    // Steps down on its own while frames run slow (see tick).
    let dpr = Math.min(quality.dpr, 1.5);
    const minDpr = Math.min(dpr, high ? 1 : 0.75);
    renderer.setPixelRatio(dpr);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.autoClear = false;
    renderer.domElement.className = 'char-gallery-canvas';
    host.appendChild(renderer.domElement);

    // Build immediate zero-latency dusk HDRI environment (upgraded if manifest specifies an external .hdr)
    let activeEnv = createDuskEnvironment(renderer);
    const contactShadowTex = makeContactShadowTexture();
    const moteGeo = new THREE.SphereGeometry(0.017, 8, 6);
    const moteMat = new THREE.MeshStandardMaterial({
      color: '#FFF9DE',
      emissive: new THREE.Color('#FFDC78'),
      emissiveIntensity: 2.9,
      roughness: 0.15,
    });

    const slots: SlotScene[] = CHARACTERS.map((id, i) =>
      createSlotScene(
        id,
        spinRef.current[id]?.yaw ?? 0.35 + i * 0.2,
        activeEnv.texture,
        contactShadowTex,
        moteGeo,
        moteMat,
      ),
    );

    // Unify ground plane, pedestal size, and camera framing across all 5 characters
    let sharedGroundY = 0;
    let sharedMaxH = 1.5;
    let sharedMaxW = 1.0;
    const recomputeSharedFraming = () => {
      sharedGroundY = Math.min(0, ...slots.map((s) => s.boxMinY)) - 0.015;
      sharedMaxH = Math.max(1.0, ...slots.map((s) => s.boxMinY + s.boxSize.y - sharedGroundY));
      sharedMaxW = Math.max(0.9, ...slots.map((s) => Math.max(s.boxSize.x, s.boxSize.z)));
      const sharedPedRadius = THREE.MathUtils.clamp(sharedMaxW * 0.64, 0.58, 0.84);
      for (const slot of slots) {
        slot.pedestal.position.y = sharedGroundY;
        slot.pedestal.scale.set(sharedPedRadius, 1, sharedPedRadius);
      }
    };
    recomputeSharedFraming();

    // Progressive external .glb loading + optional external .hdr environment
    let live = true;
    void loadManifestHdrEnvironment(renderer).then((externalEnv) => {
      if (!live) {
        externalEnv?.dispose();
        return;
      }
      if (externalEnv) {
        const prev = activeEnv;
        activeEnv = externalEnv;
        for (const slot of slots) slot.scene.environment = activeEnv.texture;
        prev.dispose();
      }
    });

    for (const slot of slots) {
      void loadCharacterGlbRig(slot.id).then((glbRig) => {
        if (!live) {
          glbRig?.dispose();
          return;
        }
        if (!glbRig) return;
        softenLamps(glbRig);
        glbRig.shadow.visible = false;
        glbRig.animate({
          t: 0,
          dt: 0,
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
        const oldRig = slot.rig;
        slot.holder.remove(oldRig.root);
        slot.holder.add(glbRig.root);
        slot.rig = glbRig;
        oldRig.dispose();

        const box = measureRigMeshes(glbRig);
        slot.boxMinY = box.min.y;
        slot.boxSize.copy(box.getSize(new THREE.Vector3()));
        slot.boxCenter.copy(box.getCenter(new THREE.Vector3()));
        recomputeSharedFraming();
      });
    }

    // Shared HDR render target + selective UnrealBloomPass + alpha-preserving ACES Filmic composite quad
    const initW = Math.max(2, Math.round(host.clientWidth * dpr));
    const initH = Math.max(2, Math.round(host.clientHeight * dpr));
    const sceneRT = new THREE.WebGLRenderTarget(initW, initH, {
      type: THREE.HalfFloatType,
      format: THREE.RGBAFormat,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      samples: high ? 4 : 2,
      // Nothing reads the depth afterwards, and copying it once per character halved the speed.
      resolveDepthBuffer: false,
    });
    // Glow is soft, so it is worked out at half size.
    const bloomPass = new UnrealBloomPass(new THREE.Vector2(initW / 2, initH / 2), 0.4, 0.4, 1.32);
    bloomPass.renderToScreen = false;
    // Keep sceneRT untouched during bloomPass's final blend step so we can composite RGB + alpha cleanly
    bloomPass.blendMaterial.colorWrite = false;

    const compositeMat = new THREE.ShaderMaterial({
      vertexShader: compositeVertex,
      fragmentShader: compositeFragment,
      uniforms: {
        tScene: { value: sceneRT.texture },
        tBloom: { value: bloomPass.renderTargetsHorizontal[0]!.texture },
        uExposure: { value: 1.08 },
      },
      depthTest: false,
      depthWrite: false,
      transparent: false,
    });
    const compositeQuad = new FullScreenQuad(compositeMat);

    const resize = () => {
      const w = Math.max(1, host.clientWidth);
      const h = Math.max(1, host.clientHeight);
      const pw = Math.max(2, Math.round(w * dpr));
      const ph = Math.max(2, Math.round(h * dpr));
      renderer.setPixelRatio(dpr);
      renderer.setSize(w, h, false);
      sceneRT.setSize(pw, ph);
      bloomPass.setSize(Math.round(pw / 2), Math.round(ph / 2));
      compositeMat.uniforms.tBloom!.value = bloomPass.renderTargetsHorizontal[0]!.texture;
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(host);

    let raf = 0;
    let last = performance.now();
    const start = last;
    let slowFor = 0;

    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      const gap = (now - last) / 1000;
      const dt = Math.min(0.05, gap);
      last = now;
      // A second under 28 frames a second: draw fewer pixels. One long gap says nothing about speed.
      if (gap < 0.3) slowFor = gap > 1 / 28 ? slowFor + gap : Math.max(0, slowFor - gap);
      if (slowFor > 1 && dpr > minDpr) {
        slowFor = 0;
        dpr = Math.max(minDpr, dpr * 0.8);
        resize();
      }
      const t = (now - start) / 1000;
      const { activeId: curActive, hoveredId: curHover, reducedMotion: rm } = stateRef.current;

      const hostRect = host.getBoundingClientRect();
      const hostW = hostRect.width;
      const hostH = hostRect.height;
      if (hostW <= 0 || hostH <= 0) return;

      // 1. Render all 5 scissored character viewports into the shared linear HDR sceneRT
      const rtW = sceneRT.width;
      const rtH = sceneRT.height;
      const sx = rtW / hostW;
      const sy = rtH / hostH;
      sceneRT.scissorTest = false;
      sceneRT.viewport.set(0, 0, rtW, rtH);
      renderer.setRenderTarget(sceneRT);
      renderer.setClearColor(0x000000, 0);
      renderer.clear();
      sceneRT.scissorTest = true;

      for (let i = 0; i < slots.length; i++) {
        const slot = slots[i]!;
        const el = slotRefs.current[i];
        if (!el) continue;

        const rect = el.getBoundingClientRect();
        if (rect.width <= 4 || rect.height <= 4) continue;
        // Skip columns scrolled off-screen on narrow mobile carousels.
        if (
          rect.right <= hostRect.left ||
          rect.left >= hostRect.right ||
          rect.bottom <= hostRect.top ||
          rect.top >= hostRect.bottom
        ) {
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

        // Emphasize selected/hovered hero with warmer key + bright golden rim + HDR blooming pedestal ring
        const boost = isActive ? 1 : isHover ? 0.82 : 0.56;
        slot.hemi.intensity = THREE.MathUtils.lerp(0.72, 1.0, boost);
        slot.key.intensity = THREE.MathUtils.lerp(1.12, 1.62, boost);
        slot.rim.intensity = THREE.MathUtils.lerp(1.0, 2.05, boost);
        slot.coolRim.intensity = THREE.MathUtils.lerp(0.48, 0.82, boost);
        slot.ringMat.emissiveIntensity = isActive ? 2.6 : isHover ? 1.55 : 0.45;
        slot.ringMat.opacity = isActive ? 0.94 : isHover ? 0.72 : 0.36;
        slot.rimMat.emissiveIntensity = isActive ? 0.55 : isHover ? 0.32 : 0.14;

        // Orbit subtle glowing dusk firefly motes around each showcase hero
        for (const m of slot.motes) {
          const ang = (rm ? 0 : t * m.speed) + m.phase;
          const bob = rm ? 0 : Math.sin(t * 1.9 + m.phase) * 0.08;
          m.mesh.position.set(Math.cos(ang) * m.radius, sharedGroundY + m.height + bob, Math.sin(ang) * m.radius);
          const pulse = rm ? 0.9 : 0.72 + 0.38 * Math.sin(t * 3.1 + m.phase * 2.0);
          m.mesh.scale.setScalar(pulse * (isActive ? 1.12 : 0.85));
        }

        slot.rig.animate({
          t: t + i * 0.7,
          dt,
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

        sceneRT.viewport.set(vx * sx, vy * sy, rect.width * sx, rect.height * sy);
        sceneRT.scissor.set(vx * sx, vy * sy, rect.width * sx, rect.height * sy);
        renderer.setRenderTarget(sceneRT);
        renderer.render(slot.scene, slot.camera);
      }

      // 2. Run selective HDR Bloom pass (threshold 1.32 isolates lanterns, fireflies, wings & active pedestal rings)
      sceneRT.scissorTest = false;
      sceneRT.viewport.set(0, 0, rtW, rtH);
      renderer.setScissorTest(false);
      bloomPass.render(renderer, sceneRT, sceneRT, dt, false);

      // 3. Composite linear HDR scene + selective bloom onto the transparent canvas with ACES Filmic tone mapping
      renderer.setRenderTarget(null);
      renderer.setViewport(0, 0, hostW, hostH);
      renderer.setClearColor(0x000000, 0);
      renderer.clear();
      compositeQuad.render(renderer);
    };
    raf = requestAnimationFrame(tick);

    return () => {
      live = false;
      cancelAnimationFrame(raf);
      observer.disconnect();
      for (const slot of slots) slot.dispose();
      activeEnv.dispose();
      contactShadowTex.dispose();
      moteGeo.dispose();
      moteMat.dispose();
      sceneRT.dispose();
      bloomPass.dispose();
      compositeMat.dispose();
      compositeQuad.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return <div ref={hostRef} className="char-gallery-canvas-host" aria-hidden="true" />;
}
