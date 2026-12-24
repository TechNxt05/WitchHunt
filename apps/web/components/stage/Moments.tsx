'use client';

import { useFrame } from '@react-three/fiber';
import { useMemo, useRef } from 'react';
import * as THREE from 'three';
import type { MomentKind } from './store';

/** Each lasts a few seconds, plays once, and adds no real light (see Lantern). */
export function Moment({ kind, at }: { kind: MomentKind; at: [number, number, number] }) {
  if (kind === 'blast') return <Blast at={at} />;
  if (kind === 'wail') return <Wail at={at} />;
  if (kind === 'blessing') return <Blessing at={at} />;
  return <SnappedRope />;
}

function useDisc() {
  return useMemo(() => {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d')!;
    const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    r.addColorStop(0, 'rgba(255,255,255,1)');
    r.addColorStop(0.4, 'rgba(255,255,255,.5)');
    r.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = r;
    g.fillRect(0, 0, 64, 64);
    return new THREE.CanvasTexture(c);
  }, []);
}

/** Seconds since this effect first drew. */
function useAge() {
  const age = useRef(0);
  return (dt: number) => (age.current += Math.min(dt, 0.1));
}

function Blast({ at }: { at: [number, number, number] }) {
  const map = useDisc();
  const puffs = useRef<THREE.Group>(null);
  const age = useAge();
  const seeds = useMemo(
    () =>
      Array.from({ length: 30 }, (_, i) => {
        const a = i * 2.4;
        const up = ((i * 0.37) % 1) * 1.3;
        return { dir: new THREE.Vector3(Math.cos(a), up, Math.sin(a)).normalize(), speed: 0.7 + ((i * 0.61) % 1) * 1.5, smoke: i % 3 === 0 };
      }),
    []
  );
  useFrame((_, dt) => {
    const t = age(dt);
    puffs.current?.children.forEach((o, i) => {
      const { dir, speed, smoke } = seeds[i];
      const life = smoke ? 4.5 : 1.3;
      const k = Math.min(1, t / life);
      const reach = speed * (1 - Math.exp(-t * 3.2));
      o.position.copy(dir).multiplyScalar(reach);
      o.position.y += 0.7 + (smoke ? t * 0.35 : 0);
      o.scale.setScalar((smoke ? 0.7 : 0.55) + reach * (smoke ? 1 : 0.6));
      (o as THREE.Sprite).material.opacity = (1 - k) * (smoke ? 0.45 : 1);
    });
  });
  return (
    <group position={at}>
      <group ref={puffs}>
        {seeds.map((s, i) => (
          <sprite key={i}>
            <spriteMaterial
              map={map}
              color={s.smoke ? '#39332e' : i % 2 ? '#ff7a24' : '#ffd27a'}
              blending={s.smoke ? THREE.NormalBlending : THREE.AdditiveBlending}
              transparent
              depthWrite={false}
              toneMapped={false}
            />
          </sprite>
        ))}
      </group>
    </group>
  );
}

function Wail({ at }: { at: [number, number, number] }) {
  const rings = useRef<THREE.Group>(null);
  const age = useAge();
  useFrame((_, dt) => {
    const t = age(dt);
    rings.current?.children.forEach((o, i) => {
      const k = Math.max(0, Math.min(1, (t - i * 0.45) / 2.8));
      o.scale.setScalar(0.3 + k * 9);
      ((o as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = k === 0 ? 0 : (1 - k) * 0.6;
    });
  });
  return (
    <group ref={rings} position={[at[0], at[1] + 0.5, at[2]]}>
      {[0, 1, 2, 3].map((i) => (
        <mesh key={i} rotation-x={-Math.PI / 2} position={[0, i * 0.22, 0]}>
          <ringGeometry args={[0.93, 1, 72]} />
          <meshBasicMaterial color="#cfe6ee" transparent side={THREE.DoubleSide} depthWrite={false} blending={THREE.AdditiveBlending} toneMapped={false} />
        </mesh>
      ))}
    </group>
  );
}

function Blessing({ at }: { at: [number, number, number] }) {
  const beam = useRef<THREE.Group>(null);
  const map = useDisc();
  useFrame(({ clock }) => {
    beam.current?.children.forEach((o, i) => {
      const k = (clock.elapsedTime * 0.28 + i / 12) % 1;
      const a = i * 2.4 + k * 2;
      o.position.set(Math.cos(a) * 0.5, k * 2.4, Math.sin(a) * 0.5);
      (o as THREE.Sprite).material.opacity = Math.sin(k * Math.PI) * 0.9;
    });
  });
  return (
    <group position={at}>
      <group ref={beam}>
        {Array.from({ length: 12 }, (_, i) => (
          <sprite key={i} scale={0.3}>
            <spriteMaterial map={map} color="#ffe6a8" transparent blending={THREE.AdditiveBlending} depthWrite={false} toneMapped={false} />
          </sprite>
        ))}
      </group>
      <sprite position={[0, 1.1, 0]} scale={[1.7, 2.9, 1]}>
        <spriteMaterial map={map} color="#ffdf9a" opacity={0.55} transparent blending={THREE.AdditiveBlending} depthWrite={false} toneMapped={false} />
      </sprite>
    </group>
  );
}

/** What is left of the rope, still swinging from the beam. */
function SnappedRope() {
  const rope = useRef<THREE.Group>(null);
  const age = useAge();
  useFrame((_, dt) => {
    const t = age(dt);
    if (rope.current) rope.current.rotation.z = Math.sin(t * 4.2) * 0.5 * Math.exp(-t * 0.35);
  });
  return (
    <group ref={rope} position={[0, 4.45, -8.68]}>
      <mesh position={[0, -0.42, 0]}>
        <cylinderGeometry args={[0.035, 0.035, 0.84, 6]} />
        <meshStandardMaterial color="#a88d5e" roughness={1} />
      </mesh>
      {[-0.05, 0, 0.05].map((x) => (
        <mesh key={x} position={[x, -0.9, 0]} rotation-z={x * 6}>
          <cylinderGeometry args={[0.009, 0.004, 0.18, 4]} />
          <meshStandardMaterial color="#c2a875" roughness={1} />
        </mesh>
      ))}
    </group>
  );
}
