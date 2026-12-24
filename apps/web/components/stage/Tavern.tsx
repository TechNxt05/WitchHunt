'use client';

import { useGLTF, useTexture } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import { useMemo, useRef } from 'react';
import * as THREE from 'three';
import type { LiveLight } from './Atmosphere';
import { Fire } from './Particles';
import { setDetail } from './Village';

export const TAVERN = '/models/tavern.glb';
export const PROPS = '/models/props.glb';

/** A single item from the props file. */
export function Prop({ name, ...rest }: { name: string } & Record<string, unknown>) {
  const { scene } = useGLTF(PROPS, false, true);
  const item = useMemo(() => {
    const g = new THREE.Group();
    scene.children.filter((c) => c.name.replace(/_\d+$/, '') === name || c.name === name).forEach((c) => g.add(c.clone()));
    g.traverse((o) => {
      o.castShadow = true;
      o.receiveShadow = true;
    });
    return g;
  }, [name, scene]);
  return <primitive object={item} {...rest} />;
}

/** Printed back of a role card: a waning moon over crossed branches. */
function useCardBack() {
  return useMemo(() => {
    const c = document.createElement('canvas');
    c.width = 180;
    c.height = 256;
    const g = c.getContext('2d')!;
    g.fillStyle = '#5a1d17';
    g.fillRect(0, 0, 180, 256);
    g.strokeStyle = '#d9b978';
    g.lineWidth = 4;
    g.strokeRect(12, 12, 156, 232);
    g.lineWidth = 1.5;
    g.strokeRect(20, 20, 140, 216);
    g.fillStyle = '#d9b978';
    g.beginPath();
    g.arc(90, 128, 38, 0, 7);
    g.fill();
    g.fillStyle = '#5a1d17';
    g.beginPath();
    g.arc(106, 120, 33, 0, 7);
    g.fill();
    for (const y of [52, 204]) for (const x of [55, 90, 125]) {
      g.fillStyle = '#d9b978';
      g.beginPath();
      g.ellipse(x, y, 3, 9, 0, 0, 7);
      g.fill();
    }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }, []);
}

export interface Seat {
  id: string;
  angle: number;
  present: boolean;
  voted: boolean;
  /** A Demon's mark: the token turns the green of witch-fire. */
  lost?: boolean;
  selected: boolean;
}

export function Tavern({
  live,
  seats,
  radius,
  full,
}: {
  live: { current: LiveLight };
  seats: Seat[];
  radius: number;
  full: boolean;
}) {
  const { scene } = useGLTF(TAVERN, false, true);
  const wood = useTexture('/textures/table.webp', (t) => {
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(1.4, 1.4);
  });
  const card = useCardBack();
  const chandelier = useRef<THREE.PointLight>(null);

  // Indoors the panes show the sky outside rather than candlelight.
  const glass = useMemo(() => {
    setDetail(scene, full);
    const found = new Set<THREE.MeshStandardMaterial>();
    scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      m.receiveShadow = full;
      const mat = m.material as THREE.MeshStandardMaterial;
      if (/Glass/i.test(mat.name)) found.add(mat);
    });
    return [...found];
  }, [scene, full]);

  useFrame(({ clock }) => {
    const l = live.current;
    for (const m of glass) {
      m.emissive.copy(l.skyLow).lerp(l.skyTop, 0.25);
      m.emissiveIntensity = 1.5;
    }
    if (chandelier.current) {
      const t = clock.elapsedTime;
      chandelier.current.intensity = (17 + l.windows * 5) * (0.95 + 0.05 * Math.sin(t * 7) * Math.sin(t * 3.3));
    }
  });

  return (
    <>
      <primitive object={scene} />
      {/* Plaster above the wall panels and a boarded ceiling. One-sided, so a
          high camera on a tall phone screen can still look in. */}
      {([[0, -7.05, 0], [-7.05, 0, Math.PI / 2], [7.05, 0, -Math.PI / 2]] as const).map(([x, z, turn]) => (
        <mesh key={turn} position={[x, 3.75, z]} rotation-y={turn}>
          <planeGeometry args={[14.4, 1.7]} />
          <meshStandardMaterial color="#6e5a41" roughness={1} />
        </mesh>
      ))}
      <mesh position={[0, 4.5, 0]} rotation-x={Math.PI / 2}>
        <planeGeometry args={[14.4, 14.4]} />
        <meshStandardMaterial map={wood} color="#5b4433" roughness={1} />
      </mesh>
      <pointLight ref={chandelier} position={[0, 3.3, 0]} color="#ffb869" distance={15} decay={1.5} castShadow={full} shadow-mapSize={[1024, 1024]} shadow-bias={-0.004} shadow-radius={5} />
      <mesh position={[0, 0.79, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[radius, radius - 0.04, 0.09, 56]} />
        <meshStandardMaterial map={wood} color="#8d6a4c" roughness={0.62} />
      </mesh>
      <mesh position={[0, 0.4, 0]} castShadow>
        <cylinderGeometry args={[0.24, 0.55, 0.78, 10]} />
        <meshStandardMaterial map={wood} color="#59402d" />
      </mesh>

      <Prop name="CandleStick_Triple" position={[0, 0.835, 0]} scale={1.25} />
      {[-0.24, 0, 0.24].map((x, i) => (
        <Fire key={x} at={[x, i === 1 ? 1.27 : 1.17, 0]} size={0.1} live={live} strength={3} light={false} />
      ))}
      <Prop name="Mug" position={[0.7, 0.835, -0.5]} />
      <Prop name="Potion_2" position={[-0.6, 0.835, 0.3]} />
      <Prop name="Book_7" position={[-0.45, 0.865, -0.55]} rotation-y={0.7} scale={1.3} />

      {seats.map((s) => {
        const at = (r: number, y: number): [number, number, number] => [Math.sin(s.angle) * r, y, -Math.cos(s.angle) * r];
        const turn = -s.angle;
        return (
          <group key={s.id}>
            <Prop name="Chair_1" position={at(radius + 0.52, 0)} rotation-y={turn} />
            {s.present ? (
              <group position={at(radius - 0.36, 0.842)} rotation-y={turn}>
                <mesh rotation-x={-Math.PI / 2} receiveShadow>
                  <planeGeometry args={[0.26, 0.37]} />
                  <meshStandardMaterial map={card} roughness={0.75} emissive="#ff7a3a" emissiveIntensity={s.selected ? 0.35 : 0} />
                </mesh>
                {s.voted && (
                  <mesh position={[0.26, 0.016, 0]}>
                    <cylinderGeometry args={[0.062, 0.066, 0.03, 20]} />
                    <meshStandardMaterial color={s.lost ? '#4f8f3a' : '#b3261c'} emissive="#7dff5a" emissiveIntensity={s.lost ? 0.6 : 0} roughness={0.45} />
                  </mesh>
                )}
              </group>
            ) : (
              <Prop name="Mug" position={at(radius - 0.36, 0.9)} rotation={[0, turn, Math.PI / 2]} />
            )}
          </group>
        );
      })}
    </>
  );
}
