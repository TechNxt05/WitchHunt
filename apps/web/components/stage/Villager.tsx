'use client';

import { Html, useGLTF } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { SkeletonUtils } from 'three-stdlib';
import type { SpiritId } from '@witches/shared-types';
import type { VillagerModel } from '@/lib/villagers';
import { Attach } from './Attach';
import type { CastMember } from './store';

export const ANIMATIONS = '/models/animations.glb';
export const modelUrl = (m: VillagerModel) => `/models/villager-${m}.glb`;

/** Stable per-player number, so two of the same villager still differ. */
function hash(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  return (h >>> 0) / 2 ** 32;
}

function clipFor(pose: CastMember['pose'], seated: boolean, seed: number): string {
  if (pose === 'dying') return 'death';
  if (seated) return pose === 'talk' ? 'sitTalk' : 'sit';
  if (pose === 'talk') return seed > 0.66 ? 'talk' : seed > 0.33 ? 'idleArms' : 'nod';
  if (pose === 'accuse') return 'point';
  if (pose === 'lantern') return 'lantern';
  if (pose === 'condemned') return 'refuse';
  if (pose === 'reprieved') return 'nod';
  if (pose === 'spirit') return 'spell';
  return seed > 0.6 ? 'idleArms' : 'idle';
}

/** The animated body on its own, also used for portraits. */
export function VillagerBody({
  model,
  clip,
  seed = 0,
  shadows = true,
  once = false,
  frozenAt,
  ghost,
}: {
  model: VillagerModel;
  clip: string;
  seed?: number;
  shadows?: boolean;
  once?: boolean;
  /** Holds a single moment of the clip, for still pictures. */
  frozenAt?: number;
  /** Drawn as a pale Angel or a green-lit Demon. */
  ghost?: SpiritId;
}) {
  const { scene } = useGLTF(modelUrl(model), false, true);
  const { animations } = useGLTF(ANIMATIONS, false, true);
  const body = useMemo(() => {
    const copy = SkeletonUtils.clone(scene);
    copy.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.castShadow = shadows && !ghost;
      mesh.receiveShadow = shadows && !ghost;
      mesh.frustumCulled = false;
      const mat = (mesh.material as THREE.MeshStandardMaterial).clone();
      if (/Peasant|Ranger/.test(mat.name)) {
        mat.color.setHSL((seed * 5.3) % 1, 0.22, 0.82);
      }
      if (ghost) {
        mat.color.set(ghost === 'angel' ? '#f2f6fa' : '#7fae74');
        mat.emissive.set(ghost === 'angel' ? '#8ea6bd' : '#2c7a26');
        mat.emissiveIntensity = ghost === 'angel' ? 0.3 : 0.42;
        mat.transparent = true;
        mat.opacity = 0.78;
      }
      mesh.material = mat;
    });
    return copy;
  }, [ghost, scene, seed, shadows]);

  const mixer = useMemo(() => new THREE.AnimationMixer(body), [body]);
  const current = useRef<THREE.AnimationAction | null>(null);

  useEffect(() => {
    const source = animations.find((a) => a.name === clip);
    if (!source) return;
    const action = mixer.clipAction(source);
    action.reset();
    action.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, Infinity);
    action.clampWhenFinished = once;
    if (frozenAt !== undefined) {
      action.play();
      action.time = frozenAt * source.duration;
      action.paused = true;
      mixer.update(0);
    } else {
      if (!once) action.time = seed * source.duration;
      action.timeScale = once ? 1 : 0.85 + seed * 0.3;
      action.play();
      if (current.current && current.current !== action) current.current.crossFadeTo(action, 0.5, false);
    }
    current.current = action;
  }, [animations, clip, frozenAt, mixer, once, seed]);

  useEffect(() => () => void mixer.stopAllAction(), [mixer]);
  useFrame((_, dt) => {
    if (frozenAt === undefined) mixer.update(Math.min(dt, 0.1));
  });

  return <primitive object={body} />;
}

/**
 * Everyone carries the same lantern at night, so nobody looks busier than another.
 * It glows without a real light: changing the number of lights would make the
 * graphics card rebuild every material each time night falls.
 */
function Lantern() {
  const glow = useMemo(() => {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d')!;
    const r = g.createRadialGradient(32, 32, 2, 32, 32, 32);
    r.addColorStop(0, 'rgba(255,255,255,.9)');
    r.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = r;
    g.fillRect(0, 0, 64, 64);
    return new THREE.CanvasTexture(c);
  }, []);
  return (
    <group position={[0, 0.1, 0]}>
      <mesh>
        <cylinderGeometry args={[0.055, 0.065, 0.16, 6]} />
        <meshBasicMaterial color="#ff9436" toneMapped={false} />
      </mesh>
      <sprite scale={0.62}>
        <spriteMaterial map={glow} color="#ff8a2e" blending={THREE.AdditiveBlending} depthWrite={false} toneMapped={false} />
      </sprite>
      {[-0.095, 0.095].map((y) => (
        <mesh key={y} position={[0, y, 0]}>
          <cylinderGeometry args={[0.07, 0.075, 0.03, 6]} />
          <meshStandardMaterial color="#1a1816" metalness={0.5} roughness={0.6} />
        </mesh>
      ))}
    </group>
  );
}

export function Villager({
  member,
  at,
  yaw,
  seated,
  shadows,
  isSelf,
  selectable,
  selected,
  onSelect,
  showLabel,
}: {
  member: CastMember;
  at: [number, number, number];
  yaw: number;
  seated: boolean;
  shadows: boolean;
  isSelf: boolean;
  selectable: boolean;
  selected: boolean;
  onSelect: ((id: string) => void) | null;
  showLabel: boolean;
}) {
  const seed = useMemo(() => hash(member.id), [member.id]);
  const group = useRef<THREE.Group>(null);
  const ring = useRef<THREE.Mesh>(null);
  const [hovered, setHovered] = useState(false);
  const [fallen, setFallen] = useState(false);
  const placed = useRef(false);

  // The condemned stands a moment on the scaffold before the sentence.
  const condemned = member.pose === 'condemned';
  useEffect(() => {
    setFallen(false);
    if (!condemned) return;
    const timer = setTimeout(() => setFallen(true), 3800);
    return () => clearTimeout(timer);
  }, [condemned]);

  useEffect(() => {
    document.body.style.cursor = hovered && selectable ? 'pointer' : '';
    return () => {
      document.body.style.cursor = '';
    };
  }, [hovered, selectable]);

  const goal = useMemo(() => new THREE.Vector3(...at), [at]);
  useFrame(({ clock }, dt) => {
    const g = group.current;
    if (!g) return;
    if (!placed.current) {
      g.position.copy(goal);
      g.rotation.y = yaw;
      placed.current = true;
    }
    const k = 1 - Math.exp(-Math.min(dt, 0.1) * 4);
    g.position.lerp(goal, k);
    if (member.spirit) g.position.y = goal.y + 0.1 + Math.sin(clock.elapsedTime * 1.1 + seed * 6) * 0.05;
    const turn = Math.atan2(Math.sin(yaw - g.rotation.y), Math.cos(yaw - g.rotation.y));
    g.rotation.y += turn * k;
    if (ring.current) {
      const pulse = selected ? 1 : hovered ? 0.75 : 0.32 + 0.12 * Math.sin(clock.elapsedTime * 2.4);
      (ring.current.material as THREE.MeshBasicMaterial).opacity = pulse;
      ring.current.scale.setScalar(selected ? 1.12 : 1);
    }
  });

  const down = member.pose === 'dying' || fallen;
  const clip = down ? 'death' : clipFor(member.pose, seated, seed);
  const choose = () => selectable && onSelect?.(member.id);

  return (
    <group ref={group}>
      <group
        onClick={(e) => {
          if (!selectable) return;
          e.stopPropagation();
          choose();
        }}
        onPointerOver={() => setHovered(true)}
        onPointerOut={() => setHovered(false)}
      >
        <VillagerBody model={member.model} clip={clip} seed={seed} shadows={shadows} once={down} ghost={member.spirit} />
        {member.pose === 'lantern' && !seated && (
          <Attach bone="hand_r">
            <Lantern />
          </Attach>
        )}
        <mesh position={[0, 0.9, 0]} visible={false}>
          <cylinderGeometry args={[0.45, 0.45, 1.9, 8]} />
        </mesh>
      </group>
      {(selectable || selected) && (
        <mesh ref={ring} rotation-x={-Math.PI / 2} position={[0, 0.045, 0]} renderOrder={3}>
          <ringGeometry args={[0.52, 0.6, 40]} />
          <meshBasicMaterial color={selected ? '#ff7a3a' : '#f3dcae'} transparent depthWrite={false} toneMapped={false} />
        </mesh>
      )}
      {showLabel && (
        <Html position={[0, down ? 0.75 : seated ? 1.62 : 2.08, 0]} center zIndexRange={[8, 0]} wrapperClass="stage-label-wrap">
          <button
            type="button"
            // The roster lists the same choices for keyboard and screen readers.
            tabIndex={-1}
            aria-hidden="true"
            disabled={!selectable}
            onClick={choose}
            onPointerEnter={() => setHovered(true)}
            onPointerLeave={() => setHovered(false)}
            className="stage-label"
            data-selected={selected || undefined}
            data-selectable={selectable || undefined}
            data-away={member.away || undefined}
          >
            <span>{isSelf ? 'You' : member.name}</span>
            {member.status && <small>{member.status}</small>}
          </button>
        </Html>
      )}
    </group>
  );
}
