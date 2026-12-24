'use client';

import { useFrame } from '@react-three/fiber';
import { useMemo, useRef } from 'react';
import * as THREE from 'three';
import type { LiveLight } from './Atmosphere';

function softDisc(inner = 0.0): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(64, 64, inner * 64, 64, 64, 64);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.35, 'rgba(255,255,255,0.45)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}

/** Banks of low mist drifting across the ground. */
export function Mist({ live, count = 16 }: { live: { current: LiveLight }; count?: number }) {
  const group = useRef<THREE.Group>(null);
  const map = useMemo(() => softDisc(), []);
  const banks = useMemo(
    () =>
      Array.from({ length: count }, (_, i) => ({
        x: ((i * 7.3) % 44) - 22,
        z: -4 - ((i * 5.1) % 26),
        y: 0.5 + (i % 3) * 0.35,
        w: 9 + (i % 4) * 3,
        speed: 0.16 + (i % 5) * 0.05,
      })),
    [count]
  );
  useFrame((_, dt) => {
    group.current?.children.forEach((m, i) => {
      m.position.x += banks[i].speed * dt;
      if (m.position.x > 24) m.position.x = -24;
      const mat = (m as THREE.Mesh).material as THREE.MeshBasicMaterial;
      mat.color.copy(live.current.fog).multiplyScalar(1.35);
      mat.opacity = 0.3 * (1 - Math.abs(m.position.x) / 26);
    });
  });
  return (
    <group ref={group}>
      {banks.map((b, i) => (
        <mesh key={i} position={[b.x, b.y, b.z]} scale={[b.w, 2.1, 1]}>
          <planeGeometry />
          <meshBasicMaterial map={map} transparent depthWrite={false} fog={false} />
        </mesh>
      ))}
    </group>
  );
}

/** A flame made of additive sprites, with embers and a flickering light. */
export function Fire({
  at,
  size = 1,
  live,
  strength = 1,
  light = true,
}: {
  at: [number, number, number];
  size?: number;
  live: { current: LiveLight };
  strength?: number;
  light?: boolean;
}) {
  const N = size > 0.6 ? 26 : 7;
  const points = useRef<THREE.Group>(null);
  const lamp = useRef<THREE.PointLight>(null);
  const map = useMemo(() => softDisc(), []);
  const seeds = useMemo(() => Array.from({ length: N }, (_, i) => (i * 0.618) % 1), [N]);
  const heart = useMemo(() => new THREE.Color('#ffc861'), []);

  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    const power = live.current.fire * strength;
    points.current?.children.forEach((s, i) => {
      const life = (t * (0.7 + seeds[i] * 0.6) + seeds[i] * 7) % 1;
      const ember = i % 5 === 0 && size > 0.6;
      const spread = size * 0.42 * (1 - life * (ember ? -1.4 : 0.75));
      const angle = seeds[i] * 40 + t * (ember ? 1.4 : 0.5);
      s.position.set(
        Math.cos(angle) * spread * seeds[i],
        life * size * (ember ? 3.8 : 2),
        Math.sin(angle) * spread * seeds[i]
      );
      const scale = ember ? 0.05 : size * (1.05 - life * 0.75) * Math.min(1, 0.45 + power * 0.45);
      s.scale.setScalar(Math.max(0.001, scale));
      const mat = (s as THREE.Sprite).material;
      mat.color.copy(heart).lerp(live.current.fireColor, Math.min(1, 0.2 + life * 1.8));
      mat.opacity = Math.min(1, power) * (1 - life) * (ember ? 1 : 0.8);
    });
    if (lamp.current) {
      lamp.current.color.copy(live.current.fireColor);
      lamp.current.intensity =
        power * size * size * 26 * (0.86 + 0.1 * Math.sin(t * 11 + at[0]) + 0.08 * Math.sin(t * 23 + at[2]));
    }
  });

  return (
    <group position={at}>
      <group ref={points}>
        {seeds.map((_, i) => (
          <sprite key={i}>
            <spriteMaterial map={map} transparent depthWrite={false} blending={THREE.AdditiveBlending} fog={false} toneMapped={false} />
          </sprite>
        ))}
      </group>
      {light && <pointLight ref={lamp} position={[0, size * 1.3, 0]} distance={11 * Math.max(size, 0.5)} decay={1.7} />}
    </group>
  );
}

/** A few crows circling the chapel. */
export function Crows({ active }: { active: boolean }) {
  const group = useRef<THREE.Group>(null);
  const wing = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, -0.16, 0, 0, 0.2, 0.75, 0.04, 0.06], 3));
    return g;
  }, []);
  useFrame(({ clock }) => {
    if (!group.current) return;
    group.current.visible = active;
    const t = clock.elapsedTime;
    group.current.children.forEach((bird, i) => {
      const a = t * (0.22 + i * 0.012) + i * 1.3;
      const r = 8 + (i % 3) * 3.4;
      bird.position.set(-3 + Math.cos(a) * r, 13 + (i % 4) * 1.6 + Math.sin(t + i), -21 + Math.sin(a) * r * 0.6);
      bird.rotation.y = -a;
      const flap = Math.sin(t * (7 + (i % 3)) + i) * 0.75;
      bird.children[0].rotation.z = flap;
      bird.children[1].rotation.z = Math.PI - flap;
    });
  });
  return (
    <group ref={group}>
      {Array.from({ length: 9 }, (_, i) => (
        <group key={i}>
          <mesh geometry={wing}>
            <meshBasicMaterial color="#0b0d0d" side={THREE.DoubleSide} />
          </mesh>
          <mesh geometry={wing}>
            <meshBasicMaterial color="#0b0d0d" side={THREE.DoubleSide} />
          </mesh>
        </group>
      ))}
    </group>
  );
}
