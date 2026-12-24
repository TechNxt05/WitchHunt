'use client';

import { useGLTF, useTexture } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import { useMemo } from 'react';
import * as THREE from 'three';
import type { LiveLight } from './Atmosphere';
import { Crows, Fire, Mist } from './Particles';
import type { Mood } from './store';

export const VILLAGE = '/models/village.glb';
const WOOD = { color: '#4a382b', roughness: 0.95 };

function useGround() {
  const maps = useTexture({
    mud: '/textures/mud.webp',
    mudNormal: '/textures/mud-normal.webp',
    cobble: '/textures/cobble.webp',
    cobbleNormal: '/textures/cobble-normal.webp',
  });
  return useMemo(() => {
    for (const [name, t] of Object.entries(maps)) {
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.repeat.setScalar(name.startsWith('mud') ? 22 : 5);
      t.anisotropy = 4;
      t.colorSpace = name.endsWith('Normal') ? THREE.NoColorSpace : THREE.SRGBColorSpace;
      t.needsUpdate = true;
    }
    // The paving breaks up towards its edge instead of ending in a clean circle.
    const c = document.createElement('canvas');
    c.width = c.height = 256;
    const g = c.getContext('2d')!;
    const img = g.createImageData(256, 256);
    for (let i = 0; i < 256 * 256; i++) {
      const x = (i % 256) - 128;
      const y = Math.floor(i / 256) - 128;
      const a = Math.atan2(y, x);
      const edge = 100 + 7 * Math.sin(a * 5) + 5 * Math.sin(a * 11 + 2) + 4 * Math.sin(a * 23);
      const v = Math.max(0, Math.min(1, (edge - Math.hypot(x, y)) / 24)) * 255;
      img.data.set([v, v, v, 255], i * 4);
    }
    g.putImageData(img, 0, 0);
    return { ...maps, mask: new THREE.CanvasTexture(c) };
  }, [maps]);
}

const simple = new WeakMap<THREE.Material, THREE.MeshLambertMaterial>();

/** In light mode, solid scenery uses a much cheaper material without surface relief. */
export function setDetail(scene: THREE.Object3D, full: boolean) {
  scene.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const rich = (mesh.userData.rich ??= mesh.material) as THREE.MeshStandardMaterial;
    if (!simple.has(rich)) {
      simple.set(
        rich,
        new THREE.MeshLambertMaterial({
          name: rich.name,
          color: rich.color,
          map: rich.map,
          alphaTest: rich.alphaTest,
          side: rich.side,
          transparent: rich.transparent,
          vertexColors: rich.vertexColors,
        })
      );
    }
    mesh.material = full ? rich : simple.get(rich)!;
  });
}

/** Makes the windows glow with the hour. */
export function useWindows(scene: THREE.Object3D, live: { current: LiveLight }, shadows: boolean) {
  useMemo(() => setDetail(scene, shadows), [scene, shadows]);
  const glass = useMemo(() => {
    const found = new Set<THREE.MeshStandardMaterial>();
    scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      m.castShadow = shadows;
      m.receiveShadow = shadows;
      const mat = m.material as THREE.MeshStandardMaterial;
      if (/Glass/i.test(mat.name)) {
        mat.emissive = new THREE.Color('#ff9a3c');
        mat.emissiveMap = null;
        mat.color.set('#2a2119');
        found.add(mat);
      }
    });
    return [...found];
  }, [scene, shadows]);
  useFrame(({ clock }) => {
    const flicker = 0.93 + 0.07 * Math.sin(clock.elapsedTime * 3.1) * Math.sin(clock.elapsedTime * 1.7);
    // The cheaper material has no tone rolloff to spare, so the same glow would burn out to white.
    const strength = shadows ? 1 : 0.32;
    for (const m of glass) m.emissiveIntensity = live.current.windows * flicker * strength;
  });
}

function Torch({ at, live, light }: { at: [number, number, number]; live: { current: LiveLight }; light: boolean }) {
  return (
    <group position={at}>
      <mesh position={[0, 0.95, 0]} castShadow>
        <cylinderGeometry args={[0.045, 0.065, 1.9, 7]} />
        <meshStandardMaterial {...WOOD} />
      </mesh>
      <mesh position={[0, 1.95, 0]}>
        <cylinderGeometry args={[0.13, 0.07, 0.2, 8, 1, true]} />
        <meshStandardMaterial color="#1d1b19" metalness={0.6} roughness={0.6} side={THREE.DoubleSide} />
      </mesh>
      <Fire at={[0, 2, 0]} size={0.42} live={live} light={light} strength={1.2} />
    </group>
  );
}

/** The gallows beam above the scaffold platform that ships in the model. */
function Gallows() {
  return (
    <group position={[0, 1.1, -8.8]}>
      {[-1.9, 1.9].map((x) => (
        <mesh key={x} position={[x, 1.75, 0]} castShadow>
          <boxGeometry args={[0.2, 3.5, 0.2]} />
          <meshStandardMaterial {...WOOD} />
        </mesh>
      ))}
      <mesh position={[0, 3.45, 0]} castShadow>
        <boxGeometry args={[4.5, 0.22, 0.22]} />
        <meshStandardMaterial {...WOOD} />
      </mesh>
      {[-1, 1].map((s) => (
        <mesh key={s} position={[s * 1.5, 3.05, 0]} rotation-z={s * 0.78}>
          <boxGeometry args={[0.13, 1.15, 0.13]} />
          <meshStandardMaterial {...WOOD} />
        </mesh>
      ))}
      {[-3, -1, 1, 3].map((x) =>
        [-1.55, 2.35].map((z) => (
          <mesh key={`${x}${z}`} position={[x * 0.97, -0.55, z]} castShadow>
            <boxGeometry args={[0.18, 1.1, 0.18]} />
            <meshStandardMaterial {...WOOD} />
          </mesh>
        ))
      )}
    </group>
  );
}

export function Headstone({ at, yaw = 0, tilt = 0, scale = 1 }: { at: [number, number, number]; yaw?: number; tilt?: number; scale?: number }) {
  const shape = useMemo(() => {
    const s = new THREE.Shape();
    s.moveTo(-0.3, 0);
    s.lineTo(-0.3, 0.62);
    s.absarc(0, 0.62, 0.3, Math.PI, 0, true);
    s.lineTo(0.3, 0);
    return new THREE.ExtrudeGeometry(s, { depth: 0.13, bevelSize: 0.02, bevelThickness: 0.02, bevelSegments: 1, curveSegments: 8 });
  }, []);
  return (
    <mesh geometry={shape} position={at} rotation={[0, yaw, tilt]} scale={scale} castShadow receiveShadow>
      <meshStandardMaterial color="#767a74" roughness={1} />
    </mesh>
  );
}

const GRAVES = Array.from({ length: 17 }, (_, i) => ({
  at: [(i % 2 ? 1 : -1) * (6.4 + ((i * 1.93) % 8)), -0.04, -21 - ((i * 2.7) % 5)] as [number, number, number],
  yaw: ((i * 1.7) % 0.6) - 0.3,
  tilt: ((i * 2.3) % 0.3) - 0.15,
}));

export function Village({
  live,
  mood,
  full,
}: {
  live: { current: LiveLight };
  mood: Mood;
  full: boolean;
}) {
  const { scene } = useGLTF(VILLAGE, false, true);
  const ground = useGround();
  useWindows(scene, live, full);

  return (
    <>
      <primitive object={scene} />
      <mesh rotation-x={-Math.PI / 2} position={[0, -0.03, 0]} receiveShadow>
        <circleGeometry args={[85, 48]} />
        <meshStandardMaterial map={ground.mud} normalMap={full ? ground.mudNormal : null} roughness={0.95} color="#b7ab98" />
      </mesh>
      <mesh rotation-x={-Math.PI / 2} position={[0, 0.006, -0.6]} renderOrder={-1} receiveShadow>
        <circleGeometry args={[9.4, 64]} />
        <meshStandardMaterial
          map={ground.cobble}
          normalMap={ground.cobbleNormal}
          alphaMap={ground.mask}
          transparent
          roughness={0.82}
          color="#b9b4aa"
        />
      </mesh>

      {/* The council fire. */}
      {Array.from({ length: 11 }, (_, i) => {
        const a = (i / 11) * Math.PI * 2;
        return (
          <mesh key={i} position={[Math.cos(a) * 0.86, 0.1, Math.sin(a) * 0.86]} rotation={[i, i * 2, 0]} castShadow receiveShadow>
            <dodecahedronGeometry args={[0.2 + (i % 3) * 0.03]} />
            <meshStandardMaterial color="#5f605b" roughness={1} />
          </mesh>
        );
      })}
      {[0, 1.05, 2.1].map((a) => (
        <mesh key={a} position={[0, 0.2, 0]} rotation={[Math.PI / 2 - 0.18, 0, a]} castShadow>
          <cylinderGeometry args={[0.075, 0.09, 1.25, 7]} />
          <meshStandardMaterial color="#241a14" roughness={1} />
        </mesh>
      ))}
      <Fire at={[0, 0.2, 0]} size={1.05} live={live} />

      <Gallows />
      <Torch at={[-3.2, 0, -6.9]} live={live} light={full} />
      <Torch at={[3.2, 0, -6.9]} live={live} light={full} />
      <Torch at={[-7.6, 0, 1.2]} live={live} light={false} />
      <Torch at={[7.6, 0, 0.4]} live={live} light={false} />

      {GRAVES.map((g, i) => (
        <Headstone key={i} {...g} />
      ))}
      <Mist live={live} count={full ? 18 : 8} />
      <Crows active={mood === 'dawn' || mood === 'execution' || mood === 'dusk'} />
    </>
  );
}
