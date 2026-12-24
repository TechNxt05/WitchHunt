'use client';

import type { RoleId, SpiritId } from '@witches/shared-types';
import { Canvas } from '@react-three/fiber';
import { Suspense, useEffect, useMemo, useRef, type ReactNode } from 'react';
import * as THREE from 'three';
import type { VillagerModel } from '@/lib/villagers';
import { startLight } from './Atmosphere';
import { Fire } from './Particles';
import { Attach } from './Attach';
import { Prop } from './Tavern';
import { VillagerBody } from './Villager';

interface Sitting {
  model: VillagerModel;
  clip: string;
  at?: number;
  seed?: number;
  yaw?: number;
  rim: string;
  key?: string;
  hat?: string;
  /** Items fixed to a hand bone. */
  hold?: Array<{ bone: string; node: ReactNode }>;
  beside?: ReactNode;
  ghost?: SpiritId;
  /** Worn on the head bone, like the hat. */
  wear?: ReactNode;
}

const ROLE_SITTINGS: Record<RoleId | SpiritId, Sitting> = {
  villager: { model: 'lamplighter', clip: 'idleArms', at: 0.3, rim: '#ff9a55' },
  witch: { model: 'widow', clip: 'spell', at: 0.4, rim: '#8fe07f', key: '#f0ead2', hat: '#1c1a1d', beside: <group position={[0.42, 0.42, 0.25]}><Prop name="Cauldron" scale={0.7} /><Glow at={[0, 0.72, 0]} color="#8dff7a" size={0.75} /></group> },
  'hex-witch': { model: 'herbalist', clip: 'spell', at: 0.75, yaw: -0.25, rim: '#ff6a4a', key: '#f3ddd0', hat: '#3c1512', beside: <Glow at={[0.1, 1.25, 0.62]} color="#ff4c3a" size={0.5} /> },
  priest: { model: 'elder', clip: 'talk', at: 0.35, rim: '#ffd28a', hold: [{ bone: 'hand_l', node: <Prop name="Book_7" scale={1.25} position={[0.02, 0.1, 0.05]} rotation={[0.4, 0, 0.6]} /> }] },
  guardian: { model: 'blacksmith', clip: 'shield', at: 0.4, yaw: 0.2, rim: '#ffb066', beside: <Prop name="Shield_Wooden" scale={1.1} position={[0.12, 1.08, 0.36]} rotation={[0, 0.25, 0]} /> },
  oracle: { model: 'midwife', clip: 'spell', at: 0.1, yaw: 0.2, rim: '#b9a5ff', key: '#d8cdea', beside: <><Glow at={[0.02, 1.3, 0.55]} color="#c9b8ff" size={0.42} /></> },
  seer: { model: 'herbalist', clip: 'nod', at: 0.4, seed: 0.35, yaw: -0.2, rim: '#7cc6ff', key: '#c8dbe8', beside: <Glow at={[-0.36, 1.35, 0.2]} color="#7cc6ff" size={0.6} /> },
  warden: { model: 'gravedigger', clip: 'torch', at: 0.3, rim: '#ff8a3d', beside: <group position={[-0.36, 1.18, 0.12]}><Prop name="Torch_Metal" /></group> },
  hunter: { model: 'woodcutter', clip: 'idleArms', at: 0.6, yaw: 0.35, rim: '#ff9a4a', beside: <Prop name="Axe_Bronze" position={[-0.16, 1.5, -0.24]} rotation={[0, 0.3, 0.5]} scale={0.95} /> },
  tracker: { model: 'woodcutter', clip: 'lantern', at: 0.5, seed: 0.62, yaw: -0.35, rim: '#8fb7c9', key: '#c6d3d6' },
  'powder-maker': { model: 'blacksmith', clip: 'idleArms', at: 0.2, yaw: -0.2, rim: '#ff8a3a', beside: <group position={[0.27, 0.94, 0.42]} rotation-z={-0.1}><Keg /></group> },
  'cats-friend': { model: 'midwife', clip: 'idleArms', at: 0.5, yaw: 0.15, rim: '#9fb8d8', key: '#e6dccb', beside: <group position={[-0.36, 1, 0.34]} rotation-y={0.35} scale={1.15}><Cat /></group> },
  banshee: { model: 'widow', clip: 'spell', at: 0.55, rim: '#a8e4f2', key: '#b9d8e2', beside: <><Glow at={[0, 1.5, -0.55]} color="#8fd3e6" size={2.1} /><Glow at={[-0.42, 1.05, 0.2]} color="#bfeaf5" size={0.35} /></> },
  hallowed: { model: 'elder', clip: 'spell', at: 0.2, rim: '#ffe2a0', key: '#fff0d2', wear: <Halo />, beside: <Glow at={[0, 1.55, -0.6]} color="#ffd98a" size={1.9} /> },
  assassin: { model: 'gravedigger', clip: 'idleArms', at: 0.4, yaw: -0.3, rim: '#ff5a40', key: '#ffe6d2', beside: <Prop name="Sword_Bronze" scale={0.85} position={[-0.2, 1.0, 0.42]} rotation={[0, 0.5, -0.12]} /> },
  angel: { model: 'midwife', clip: 'spell', at: 0.15, rim: '#d5e8ff', key: '#eef4ff', ghost: 'angel', wear: <Halo />, beside: <><Wings /><Glow at={[0, 1.4, -0.7]} color="#bcd6ee" size={2.4} /></> },
  demon: { model: 'gravedigger', clip: 'spell', at: 0.6, yaw: 0.2, rim: '#7dff5a', key: '#a9c79a', ghost: 'demon', wear: <Horns />, beside: <><Glow at={[0, 1.35, -0.6]} color="#4fd23a" size={2.2} /><Glow at={[0.36, 1.1, 0.4]} color="#8dff7a" size={0.4} /></> },
};

/** A small keg with a lit fuse. Modelled here, like the hat. */
function Keg() {
  return (
    <group>
      <mesh castShadow>
        <cylinderGeometry args={[0.13, 0.13, 0.32, 18]} />
        <meshStandardMaterial color="#4a2d18" roughness={0.95} />
      </mesh>
      <mesh scale={[1.12, 0.55, 1.12]}>
        <cylinderGeometry args={[0.13, 0.13, 0.32, 18]} />
        <meshStandardMaterial color="#57361e" roughness={0.95} />
      </mesh>
      {[-0.12, 0.12].map((y) => (
        <mesh key={y} position={[0, y, 0]}>
          <cylinderGeometry args={[0.139, 0.139, 0.03, 18]} />
          <meshStandardMaterial color="#33302d" metalness={0.7} roughness={0.5} />
        </mesh>
      ))}
      <mesh position={[0.03, 0.22, 0]} rotation-z={-0.4}>
        <cylinderGeometry args={[0.008, 0.008, 0.14, 5]} />
        <meshStandardMaterial color="#d8c69a" />
      </mesh>
      <Glow at={[0.06, 0.3, 0.02]} color="#ffb03a" size={0.42} />
    </group>
  );
}

/** A black cat sitting upright, seen mostly as a shape and two eyes. */
function Cat() {
  const fur = <meshStandardMaterial color="#17151a" roughness={0.85} />;
  const tail = useMemo(
    () =>
      new THREE.TubeGeometry(
        new THREE.CatmullRomCurve3([[0, 0.03, -0.09], [0.13, 0, -0.1], [0.19, 0.06, -0.02], [0.16, 0.17, 0.02]].map(([x, y, z]) => new THREE.Vector3(x, y, z))),
        20, 0.018, 7
      ),
    []
  );
  const body = useMemo(
    () => new THREE.LatheGeometry([[0, 0], [0.1, 0], [0.112, 0.05], [0.1, 0.13], [0.07, 0.21], [0.05, 0.27], [0, 0.3]].map(([x, y]) => new THREE.Vector2(x, y)), 20),
    []
  );
  return (
    <group>
      <mesh geometry={body} castShadow>{fur}</mesh>
      <mesh geometry={tail}>{fur}</mesh>
      {[-0.04, 0.04].map((x) => (
        <mesh key={x} position={[x, 0.08, 0.075]} scale={[1, 4, 1.2]}>
          <sphereGeometry args={[0.022, 10, 8]} />
          {fur}
        </mesh>
      ))}
      <group position={[0, 0.33, 0.025]}>
        <mesh scale={[1.08, 0.92, 0.95]}>
          <sphereGeometry args={[0.075, 18, 14]} />
          {fur}
        </mesh>
        <mesh position={[0, -0.022, 0.058]} scale={[1.2, 0.8, 1]}>
          <sphereGeometry args={[0.028, 10, 8]} />
          {fur}
        </mesh>
        {[-1, 1].map((s) => (
          <group key={s}>
            <mesh position={[s * 0.045, 0.075, 0]} rotation-z={-s * 0.25}>
              <coneGeometry args={[0.032, 0.075, 4]} />
              {fur}
            </mesh>
            <mesh position={[s * 0.028, 0.01, 0.066]} scale={[1, 1.15, 0.5]}>
              <sphereGeometry args={[0.0135, 10, 8]} />
              <meshBasicMaterial color="#e9d24a" toneMapped={false} />
            </mesh>
            <mesh position={[s * 0.028, 0.01, 0.074]} scale={[0.3, 1, 0.3]}>
              <sphereGeometry args={[0.0125, 8, 6]} />
              <meshBasicMaterial color="#0a0a0a" />
            </mesh>
          </group>
        ))}
      </group>
    </group>
  );
}

/** Two fans of long feathers. */
function Wings() {
  const feather = useMemo(() => {
    const s = new THREE.Shape();
    s.moveTo(0, 0);
    s.quadraticCurveTo(0.09, 0.35, 0.02, 1);
    s.quadraticCurveTo(-0.08, 0.4, 0, 0);
    return new THREE.ShapeGeometry(s, 10);
  }, []);
  return (
    <group position={[0, 1.22, -0.14]}>
      {[-1, 1].map((side) => (
        <group key={side} scale={[side, 1, 1]} rotation-y={side * 0.35}>
          {Array.from({ length: 11 }, (_, i) => (
            <mesh key={i} geometry={feather} position={[0.06 + i * 0.022, 0.06 - i * 0.012, -i * 0.008]} rotation-z={-0.55 - i * 0.175} scale={[1.5, 0.78 - Math.abs(i - 3) * 0.05, 1]}>
              <meshStandardMaterial color="#eef1f3" emissive="#8fa6b8" emissiveIntensity={0.3} side={THREE.DoubleSide} roughness={1} transparent opacity={0.92} />
            </mesh>
          ))}
        </group>
      ))}
    </group>
  );
}

function Horns() {
  const horn = useMemo(() => {
    const curve = new THREE.CatmullRomCurve3([[0, 0, 0], [0.05, 0.07, -0.01], [0.065, 0.15, -0.02], [0.03, 0.23, 0.01]].map(([x, y, z]) => new THREE.Vector3(x, y, z)));
    const g = new THREE.TubeGeometry(curve, 24, 0.024, 10);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const u = Math.floor(i / 11) / 24;
      const c = curve.getPointAt(Math.min(1, u));
      const k = 1 - u * 0.92;
      p.setXYZ(i, c.x + (p.getX(i) - c.x) * k, c.y + (p.getY(i) - c.y) * k, c.z + (p.getZ(i) - c.z) * k);
    }
    g.computeVertexNormals();
    return g;
  }, []);
  return (
    <>
      {[-1, 1].map((s) => (
        <mesh key={s} geometry={horn} position={[s * 0.055, -0.02, 0.05]} scale={[s * 0.75, 0.72, 0.75]}>
          <meshStandardMaterial color="#2a241d" roughness={0.5} side={THREE.DoubleSide} />
        </mesh>
      ))}
    </>
  );
}

function Halo() {
  return (
    <mesh position={[0, 0.035, -0.03]} rotation-x={Math.PI / 2 - 0.28}>
      <torusGeometry args={[0.13, 0.007, 8, 48]} />
      <meshBasicMaterial color="#ffe9b0" toneMapped={false} />
    </mesh>
  );
}

function Glow({ at, color = '#ffb25a', size = 0.35 }: { at: [number, number, number]; color?: string; size?: number }) {
  const map = useMemo(() => {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d')!;
    const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    r.addColorStop(0, '#fff');
    r.addColorStop(0.2, 'rgba(255,255,255,.55)');
    r.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = r;
    g.fillRect(0, 0, 64, 64);
    return new THREE.CanvasTexture(c);
  }, []);
  return (
    <group position={at}>
      <sprite scale={size}>
        <spriteMaterial map={map} color={color} blending={THREE.AdditiveBlending} depthWrite={false} toneMapped={false} />
      </sprite>
      <pointLight color={color} intensity={0.55} distance={2.5} />
    </group>
  );
}

/** A crooked felt hat. None of the source packs has one, so it is modelled here. */
function Hat({ color }: { color: string }) {
  const geometry = useMemo(() => {
    const g = new THREE.LatheGeometry(
      [[0.4, 0.012], [0.3, -0.005], [0.17, 0.03], [0.145, 0.12], [0.105, 0.24], [0.06, 0.37], [0.022, 0.48], [0, 0.51]].map(([x, y]) => new THREE.Vector2(x, y)),
      28
    );
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i);
      const bend = Math.max(0, y - 0.16);
      p.setX(i, p.getX(i) + bend * bend * 0.9);
      p.setZ(i, p.getZ(i) - bend * bend * 0.8);
      if (y < 0.05) p.setY(i, y + Math.sin(Math.atan2(p.getZ(i), p.getX(i)) * 3) * 0.022);
    }
    g.computeVertexNormals();
    return g;
  }, []);
  return (
    <group>
      <mesh geometry={geometry} castShadow>
        <meshStandardMaterial color={color} roughness={1} side={THREE.DoubleSide} />
      </mesh>
      <mesh position={[0, 0.06, 0]}>
        <cylinderGeometry args={[0.162, 0.17, 0.05, 28, 1, true]} />
        <meshStandardMaterial color="#8a6a35" roughness={0.6} side={THREE.DoubleSide} />
      </mesh>
    </group>
  );
}

function Ready() {
  useEffect(() => {
    document.documentElement.dataset.stageReady = 'true';
  }, []);
  return null;
}

export function Portrait({ role, villager }: { role?: RoleId | SpiritId; villager?: VillagerModel }) {
  const live = useRef(startLight('vote'));
  const s: Sitting = role
    ? ROLE_SITTINGS[role]
    : { model: villager ?? 'elder', clip: 'idle', at: 0.2, rim: '#ff9a55', yaw: 0.12 };
  const bust = !role;
  return (
    <Canvas
      shadows
      dpr={1}
      gl={{ preserveDrawingBuffer: true, antialias: true, alpha: true }}
      camera={{ fov: 24, position: bust ? [0, 1.6, 1.4] : [0, 1.45, s.hat ? 3.5 : 2.9] }}
      onCreated={({ camera, gl }) => {
        camera.lookAt(0, bust ? 1.55 : s.hat ? 1.5 : 1.26, 0);
        gl.toneMappingExposure = 1.15;
      }}
    >
      <hemisphereLight args={['#8fa0ac', '#4a382c', 1.5]} />
      <directionalLight castShadow position={[1.5, 1.9, 3.4]} intensity={3.4} color={s.key ?? '#ffe2bd'} shadow-normalBias={0.03} />
      <directionalLight position={[-2.5, 2.4, -2.2]} intensity={4} color={s.rim} />
      <directionalLight position={[2.8, 1.5, -2]} intensity={2} color={s.rim} />
      <Suspense fallback={null}>
        <Ready />
        <group rotation-y={s.yaw ?? 0}>
          <VillagerBody model={s.model} clip={s.clip} seed={s.seed ?? 0} frozenAt={s.at ?? 0} ghost={s.ghost} />
          {s.wear && (
            <Attach bone="Head" offset={[0, 0.205, -0.015]}>
              {s.wear}
            </Attach>
          )}
          {s.hat && (
            <Attach bone="Head" offset={[0, 0.205, -0.015]}>
              <group rotation-x={-0.2} scale={0.82}>
                <Hat color={s.hat} />
              </group>
            </Attach>
          )}
          {s.hold?.map((h) => (
            <Attach key={h.bone} bone={h.bone}>
              {h.node}
            </Attach>
          ))}
          {s.beside}
        </group>
        {role === 'warden' && <Fire at={[-0.36, 1.54, 0.48]} size={0.26} live={live} />}
      </Suspense>
    </Canvas>
  );
}
