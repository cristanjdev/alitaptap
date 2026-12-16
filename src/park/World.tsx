import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import type { ParkController } from './controller.ts';
import { BENCH_SEAT_OFFSETS, type ParkLayout, type Vec2 } from './layout.ts';
import { glowTexture } from './textures.ts';

/**
 * The park at takipsilim: a teal sky warming to orange in the west, a calm sea, the island
 * with its beach, a plaza with a lamp, paths, benches, lantern trees, and a bamboo boardwalk
 * into the mangroves. Matte, flat-shaded and procedural until the 3D artist's models arrive.
 */

const C = {
  skyTop: '#0F3345',
  skyMid: '#2A5866',
  horizon: '#C98A5A',
  sunGlow: '#EFB26E',
  sea: '#21505D',
  sand: '#CDB38A',
  grass: '#4A7552',
  plaza: '#CDB894',
  plazaInner: '#E1CFA8',
  plazaLine: '#B39C74',
  path: '#BFA57C',
  trunk: '#5A3F2E',
  canopies: ['#2F5A44', '#3E6B50', '#24483A'],
  wood: '#6B4A30',
  plank: '#BFA57C',
  mangrove: '#1C3A2F',
  root: '#3B2A20',
  sun: '#F7CF8A',
};

const skyVertex = /* glsl */ `
  varying vec3 vDirection;
  void main() {
    vDirection = normalize(position);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const skyFragment = /* glsl */ `
  uniform vec3 uTop;
  uniform vec3 uMid;
  uniform vec3 uHorizon;
  uniform vec3 uGlow;
  uniform vec3 uSun;
  varying vec3 vDirection;
  void main() {
    float h = clamp(vDirection.y, -0.2, 1.0);
    vec3 color = mix(uMid, uTop, smoothstep(0.04, 0.55, h));
    vec3 level = normalize(vec3(vDirection.x, 0.0001, vDirection.z));
    float toward = max(dot(level, uSun), 0.0);
    float band = smoothstep(0.28, 0.0, h);
    color = mix(color, uHorizon, band * (0.3 + 0.7 * pow(toward, 3.0)));
    color = mix(color, uGlow, smoothstep(0.1, 0.0, h) * pow(toward, 10.0));
    gl_FragColor = vec4(color, 1.0);
    #include <colorspace_fragment>
  }
`;

/** Shape points are (x, -z): after rotating onto the ground, shape y becomes world -z. */
function shapeOf(points: readonly Vec2[]): THREE.Shape {
  return new THREE.Shape(points.map((p) => new THREE.Vector2(p.x, -p.z)));
}

function flat(geometry: THREE.BufferGeometry, y: number): THREE.BufferGeometry {
  geometry.rotateX(-Math.PI / 2);
  geometry.translate(0, y, 0);
  return geometry;
}

function instanced(
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  transforms: { position: [number, number, number]; rotation?: [number, number, number]; scale?: [number, number, number]; color?: string }[],
): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(geometry, material, Math.max(1, transforms.length));
  const dummy = new THREE.Object3D();
  transforms.forEach((t, i) => {
    dummy.position.set(...t.position);
    dummy.rotation.set(...(t.rotation ?? [0, 0, 0]));
    dummy.scale.set(...(t.scale ?? [1, 1, 1]));
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
    if (t.color) mesh.setColorAt(i, new THREE.Color(t.color));
  });
  mesh.count = transforms.length;
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  return mesh;
}

function buildWorld(layout: ParkLayout): THREE.Group {
  const group = new THREE.Group();
  const lambert = (color: string, extra: THREE.MeshLambertMaterialParameters = {}) =>
    new THREE.MeshLambertMaterial({ color, ...extra });
  const basic = (color: string, extra: THREE.MeshBasicMaterialParameters = {}) => new THREE.MeshBasicMaterial({ color, ...extra });

  // Sky dome, sun and stars.
  const sunDirection = new THREE.Vector3(-1, 0, -0.12).normalize();
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(600, 32, 16),
    new THREE.ShaderMaterial({
      vertexShader: skyVertex,
      fragmentShader: skyFragment,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        uTop: { value: new THREE.Color(C.skyTop) },
        uMid: { value: new THREE.Color(C.skyMid) },
        uHorizon: { value: new THREE.Color(C.horizon) },
        uGlow: { value: new THREE.Color(C.sunGlow) },
        uSun: { value: sunDirection },
      },
    }),
  );
  sky.renderOrder = -2;
  group.add(sky);

  const sun = new THREE.Mesh(new THREE.CircleGeometry(16, 40), basic(C.sun, { fog: false, transparent: true, opacity: 0.9 }));
  sun.position.copy(sunDirection.clone().multiplyScalar(520)).setY(18);
  sun.lookAt(0, 18, 0);
  sun.renderOrder = -1;
  group.add(sun);

  const starPositions: number[] = [];
  for (let i = 0; i < 260; i++) {
    const theta = Math.random() * Math.PI * 2;
    const y = 0.25 + Math.random() * 0.75;
    const r = Math.sqrt(1 - y * y);
    starPositions.push(Math.cos(theta) * r * 560, y * 560, Math.sin(theta) * r * 560);
  }
  const starGeometry = new THREE.BufferGeometry();
  starGeometry.setAttribute('position', new THREE.Float32BufferAttribute(starPositions, 3));
  group.add(
    new THREE.Points(
      starGeometry,
      new THREE.PointsMaterial({ color: '#FFF3C4', size: 1.6, sizeAttenuation: false, fog: false, transparent: true, opacity: 0.75 }),
    ),
  );

  // Sea, beach and grass.
  group.add(new THREE.Mesh(flat(new THREE.CircleGeometry(900, 48), -0.3), lambert(C.sea)));
  const beach = new THREE.ExtrudeGeometry(shapeOf(layout.beach), { depth: 0.9, bevelEnabled: false });
  beach.rotateX(-Math.PI / 2);
  beach.translate(0, -0.9, 0);
  group.add(new THREE.Mesh(beach, lambert(C.sand)));
  group.add(new THREE.Mesh(flat(new THREE.ShapeGeometry(shapeOf(layout.coast)), 0.015), lambert(C.grass)));

  // Plaza, paths and benches.
  const { plaza } = layout;
  group.add(new THREE.Mesh(flat(new THREE.CircleGeometry(plaza.r, 48), 0.03), lambert(C.plaza)));
  group.add(new THREE.Mesh(flat(new THREE.RingGeometry(plaza.r * 0.78, plaza.r * 0.8, 48), 0.035), lambert(C.plazaLine)));
  group.add(new THREE.Mesh(flat(new THREE.CircleGeometry(plaza.r * 0.3, 32), 0.036), lambert(C.plazaInner)));
  for (const path of layout.paths) {
    const length = Math.hypot(path.to.x - path.from.x, path.to.z - path.from.z);
    const mesh = new THREE.Mesh(flat(new THREE.PlaneGeometry(length, path.width), 0.025), lambert(C.path));
    mesh.position.set((path.from.x + path.to.x) / 2, 0, (path.from.z + path.to.z) / 2);
    mesh.rotation.y = -Math.atan2(path.to.z - path.from.z, path.to.x - path.from.x);
    group.add(mesh);
  }
  group.add(
    instanced(
      new THREE.BoxGeometry(1.8, 0.1, 0.5),
      lambert(C.wood),
      layout.benches.map((b) => ({ position: [b.x, 0.45, b.z], rotation: [0, -b.angle + Math.PI / 2, 0] })),
    ),
  );
  group.add(
    instanced(
      new THREE.BoxGeometry(1.6, 0.4, 0.4),
      lambert('#5A3F2E'),
      layout.benches.map((b) => ({ position: [b.x, 0.2, b.z], rotation: [0, -b.angle + Math.PI / 2, 0], scale: [1, 1, 0.5] })),
    ),
  );
  // Two subtle woven seat mats per bench so both seats are easy to spot and tap.
  const seatPads = layout.benches.flatMap((b) =>
    BENCH_SEAT_OFFSETS.map((along) => ({
      position: [b.x + along * Math.sin(b.angle), 0.512, b.z - along * Math.cos(b.angle)] as [number, number, number],
      rotation: [0, -b.angle + Math.PI / 2, 0] as [number, number, number],
    })),
  );
  group.add(instanced(new THREE.BoxGeometry(0.68, 0.028, 0.42), lambert('#9A7B56'), seatPads));

  // The plaza lamp: a tall post with a big capiz lantern.
  const post = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 3.4, 8), lambert('#7A5536'));
  post.position.set(0, 1.7, 0);
  group.add(post);
  const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.55, 0.45), basic('#FFE9B8', { fog: false }));
  lamp.position.set(0, 3.55, 0);
  group.add(lamp);
  const lampGlow = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: glowTexture(), color: '#FFE08A', blending: THREE.AdditiveBlending, depthWrite: false, fog: false }),
  );
  lampGlow.scale.set(4, 4, 1);
  lampGlow.position.set(0, 3.55, 0);
  group.add(lampGlow);

  // Trees: trunks and flat-shaded canopies.
  group.add(
    instanced(
      new THREE.CylinderGeometry(0.2, 0.32, 1, 7),
      lambert(C.trunk),
      layout.trees.map((t) => ({ position: [t.x, t.height / 2, t.z], scale: [1, t.height, 1] })),
    ),
  );
  const canopy = new THREE.IcosahedronGeometry(1, 1);
  group.add(
    instanced(
      canopy,
      lambert('#FFFFFF', { flatShading: true }),
      layout.trees.map((t, i) => ({
        position: [t.x, t.height + t.canopy * 0.25, t.z],
        rotation: [0, t.rotation, 0],
        scale: [t.canopy, t.canopy * 0.72, t.canopy],
        color: C.canopies[i % C.canopies.length]!,
      })),
    ),
  );
  // A branch reaching out to each lantern spot the grove can use.
  group.add(
    instanced(
      new THREE.BoxGeometry(1, 0.07, 0.07),
      lambert(C.trunk),
      layout.spots.map((spot) => {
        const tree = layout.trees[spot.tree]!;
        const dx = spot.x - tree.x;
        const dz = spot.z - tree.z;
        const length = Math.hypot(dx, dz);
        return {
          position: [tree.x + dx / 2, spot.y + 0.78, tree.z + dz / 2] as [number, number, number],
          rotation: [0, -Math.atan2(dz, dx), 0.12] as [number, number, number],
          scale: [length + 0.2, 1, 1] as [number, number, number],
        };
      }),
    ),
  );

  // Bamboo boardwalk on posts, into the mangroves.
  const { boardwalk } = layout;
  const planks: { position: [number, number, number] }[] = [];
  for (let x = boardwalk.from.x; x <= boardwalk.to.x; x += 0.34) planks.push({ position: [x, 0.07, boardwalk.from.z] });
  group.add(instanced(new THREE.BoxGeometry(0.28, 0.08, boardwalk.width), lambert(C.plank), planks));
  const posts: { position: [number, number, number] }[] = [];
  for (let x = boardwalk.from.x + 4; x <= boardwalk.to.x; x += 2.4) {
    for (const side of [-1, 1]) posts.push({ position: [x, 0.25, boardwalk.from.z + (side * boardwalk.width) / 2] });
  }
  group.add(instanced(new THREE.CylinderGeometry(0.05, 0.06, 1.3, 6), lambert(C.wood), posts));
  for (const side of [-1, 1]) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(boardwalk.to.x - boardwalk.from.x - 4, 0.05, 0.05), lambert(C.wood));
    rail.position.set((boardwalk.from.x + 4 + boardwalk.to.x) / 2, 0.85, boardwalk.from.z + (side * boardwalk.width) / 2);
    group.add(rail);
  }

  // Mangroves: dark canopies on stilt roots in the shallows.
  group.add(
    instanced(
      new THREE.IcosahedronGeometry(1, 0),
      lambert(C.mangrove, { flatShading: true }),
      layout.mangroves.map((m, i) => ({
        position: [m.x, 1.7 + (i % 3) * 0.2, m.z],
        rotation: [0, i, 0],
        scale: [1.9 + (i % 4) * 0.25, 1.1, 1.9 + (i % 3) * 0.3],
      })),
    ),
  );
  const roots: { position: [number, number, number]; rotation: [number, number, number] }[] = [];
  layout.mangroves.forEach((m) => {
    for (let k = 0; k < 4; k++) {
      const angle = (k / 4) * Math.PI * 2;
      roots.push({ position: [m.x + Math.cos(angle) * 0.6, 0.45, m.z + Math.sin(angle) * 0.6], rotation: [Math.sin(angle) * 0.5, 0, -Math.cos(angle) * 0.5] });
    }
  });
  group.add(instanced(new THREE.CylinderGeometry(0.04, 0.06, 1.7, 5), lambert(C.root), roots));

  return group;
}

function dispose(object: THREE.Object3D): void {
  object.traverse((child) => {
    const mesh = child as THREE.Mesh;
    mesh.geometry?.dispose();
    const material = mesh.material as THREE.Material | THREE.Material[] | undefined;
    for (const m of Array.isArray(material) ? material : material ? [material] : []) {
      for (const value of Object.values(m)) if (value instanceof THREE.Texture) value.dispose();
      m.dispose();
    }
  });
}

export function World({ layout }: { layout: ParkLayout }) {
  const world = useMemo(() => buildWorld(layout), [layout]);
  useEffect(() => () => dispose(world), [world]);
  return (
    <>
      <hemisphereLight args={['#5D8C96', '#3A2E28', 1.15]} />
      <directionalLight args={['#F7B26E', 1.25]} position={[-80, 30, -12]} />
      <ambientLight args={['#F3EDE2', 0.18]} />
      <primitive object={world} />
    </>
  );
}

/** The gold ring where a click or tap sent the visitor. */
export function WalkMarker({ controller, reducedMotion }: { controller: ParkController; reducedMotion: boolean }) {
  const marker = useMemo(() => {
    const mesh = new THREE.Mesh(
      flat(new THREE.RingGeometry(0.42, 0.58, 40), 0.06),
      new THREE.MeshBasicMaterial({ color: '#F4C95D', transparent: true, opacity: 0.9, fog: false }),
    );
    mesh.visible = false;
    return mesh;
  }, []);
  useEffect(() => () => dispose(marker), [marker]);
  useFrame(({ clock }) => {
    const target = controller.player.target;
    marker.visible = target !== null;
    if (target) {
      marker.position.set(target.x, 0, target.z);
      const pulse = reducedMotion ? 1 : 1 + Math.sin(clock.elapsedTime * 4) * 0.08;
      marker.scale.set(pulse, 1, pulse);
    }
  });
  return <primitive object={marker} />;
}
