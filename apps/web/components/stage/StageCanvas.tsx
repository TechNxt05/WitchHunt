'use client';

import { PerformanceMonitor } from '@react-three/drei';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { Atmosphere, startLight, type LiveLight } from './Atmosphere';
import { Moment } from './Moments';
import { useStage, type CastMember, type StageState } from './store';
import { Tavern } from './Tavern';
import { Headstone, Village } from './Village';
import { Villager } from './Villager';

interface Spot {
  member: CastMember;
  at: [number, number, number];
  yaw: number;
  angle: number;
}

/**
 * In the square, players stand in a horseshoe that opens towards the camera. On
 * a tall screen it becomes long and narrow so nobody stands out of view.
 */
function standing(cast: CastMember[], tall: boolean): Spot[] {
  const n = cast.length;
  const reach = tall ? Math.min(2.65, 0.9 + n * 0.19) : Math.min(2.25, 0.75 + n * 0.14);
  const r = 3.3 + Math.max(0, n - 7) * 0.24;
  const spots = cast.map((member, i) => {
    const angle = n === 1 ? 0 : -reach + (2 * reach * i) / (n - 1);
    return {
      member,
      angle,
      at: (tall
        ? [Math.sin(angle) * Math.min(r, 2.35), 0, -Math.cos(angle) * r * 1.2]
        : [Math.sin(angle) * r * 1.22, 0, -Math.cos(angle) * r * 0.92]) as [number, number, number],
      yaw: -angle,
    };
  });
  return spots.map((s) => {
    if (s.member.pose === 'condemned' || s.member.pose === 'reprieved') return { ...s, at: [0, 1.11, -8.3], yaw: 0 };
    const target = s.member.facing && spots.find((o) => o.member.id === s.member.facing);
    if (!target || target === s) return s;
    return { ...s, yaw: Math.atan2(target.at[0] - s.at[0], target.at[2] - s.at[2]) };
  });
}

const tableRadius = (n: number) => Math.max(1.5, 0.75 + n * 0.135);

/** At the table, your own seat is always the one nearest you. */
function sitting(cast: CastMember[], selfId: string | null): Spot[] {
  const n = Math.max(cast.length, 1);
  const own = Math.max(0, cast.findIndex((c) => c.id === selfId));
  const r = tableRadius(n) + 0.5;
  return cast.map((member, i) => {
    const angle = Math.PI + ((i - own) / n) * Math.PI * 2;
    return { member, angle, at: [Math.sin(angle) * r, 0, -Math.cos(angle) * r], yaw: -angle };
  });
}

function CameraRig({ place, view, count, still }: Pick<StageState, 'place' | 'view'> & { count: number; still: boolean }) {
  const { camera, size } = useThree();
  const look = useRef(new THREE.Vector3(0, 3, -10));
  const first = useRef(true);
  const goal = useMemo(() => {
    // Tall screens see less to each side, so step back.
    const narrow = Math.max(0, 1.35 - size.width / size.height);
    const crowd = Math.max(0, count - 8) * 0.22;
    if (place === 'TABLE') {
      return view === 'vista'
        ? { at: [-2.4, 2.7, 6 + narrow * 2], to: [0.6, 1.3, -1.4] }
        : { at: [0, 4.7 + crowd * 0.8 + narrow * 2.8, 5.9 + crowd + narrow * 3.6], to: [0, 0.75, -0.35 + narrow] };
    }
    return view === 'vista'
      ? { at: [1.6, 2.3, 14.5 + narrow * 4], to: [-1.2, 4.7, -14] }
      : { at: [0, 4.4 + crowd * 0.7 + narrow * 2.4, 9.6 + crowd + narrow * 7.5], to: [0, 1.35 + narrow * 0.2, -2.6] };
  }, [count, place, size.height, size.width, view]);

  // Lift the picture so the panel along the bottom does not cover anyone's feet.
  useEffect(() => {
    const cam = camera as THREE.PerspectiveCamera;
    const lift = view === 'circle' && !still ? size.height * 0.12 : 0;
    cam.setViewOffset(size.width, size.height, 0, lift, size.width, size.height);
    return () => cam.clearViewOffset();
  }, [camera, size.height, size.width, still, view]);

  useFrame(({ pointer, clock }, dt) => {
    const k = first.current || still ? 1 : 1 - Math.exp(-Math.min(dt, 0.1) * 1.9);
    first.current = false;
    const sway = still ? 0 : 1;
    const t = clock.elapsedTime;
    const x = goal.at[0] + sway * (pointer.x * 0.5 + Math.sin(t * 0.19) * 0.16);
    const y = goal.at[1] + sway * (pointer.y * 0.2 + Math.sin(t * 0.27) * 0.07);
    camera.position.x = THREE.MathUtils.lerp(camera.position.x, x, k);
    camera.position.y = THREE.MathUtils.lerp(camera.position.y, y, k);
    camera.position.z = THREE.MathUtils.lerp(camera.position.z, goal.at[2], k);
    look.current.lerp(new THREE.Vector3(...(goal.to as [number, number, number])), k);
    camera.lookAt(look.current);
  });
  return null;
}

/** Shadows move slowly here, so redrawing them every third frame is enough. */
function SlowShadows() {
  const { gl } = useThree();
  const frame = useRef(0);
  useEffect(() => {
    gl.shadowMap.autoUpdate = false;
    return () => void (gl.shadowMap.autoUpdate = true);
  }, [gl]);
  useFrame(() => {
    if (frame.current++ % 3 === 0) gl.shadowMap.needsUpdate = true;
  });
  return null;
}

function World({
  full,
  labels,
  still,
  onReady,
}: {
  full: boolean;
  labels: boolean;
  still: boolean;
  onReady?: () => void;
}) {
  const stage = useStage();
  const live = useRef<LiveLight>(startLight(stage.mood));
  const { place, cast, moments, mood, selfId, selectable, selectedId, onSelect, view } = stage;
  const atTable = place === 'TABLE';
  const tall = useThree((s) => s.size.width / s.size.height < 0.8);
  const spots = useMemo(() => (atTable ? sitting(cast, selfId) : standing(cast, tall)), [atTable, cast, selfId, tall]);
  const radius = tableRadius(cast.length);

  return (
    <>
      <CameraRig place={place} view={view} count={cast.length} still={still} />
      <Atmosphere mood={mood} live={live} shadows={full && !atTable} indoors={atTable} />
      <Suspense fallback={null}>
        {atTable ? (
          <Tavern
            live={live}
            radius={radius}
            full={full}
            seats={spots.map((s) => ({
              id: s.member.id,
              angle: s.angle,
              present: s.member.pose !== 'gone',
              voted: s.member.status === 'Voted' || Boolean(s.member.ballotLost),
              lost: Boolean(s.member.ballotLost),
              selected: s.member.id === selectedId,
            }))}
          />
        ) : (
          <Village live={live} mood={mood} full={full} />
        )}
        <Ready onReady={onReady} />
      </Suspense>
      {spots.map((s) =>
        s.member.pose === 'gone' ? (
          atTable ? null : <Headstone key={s.member.id} at={s.at} yaw={s.yaw} scale={0.9} />
        ) : (
          <Suspense key={`${place}-${s.member.id}`} fallback={null}>
            <Villager
              member={atTable && (s.member.pose === 'condemned' || s.member.pose === 'reprieved') ? { ...s.member, pose: 'idle' } : s.member}
              at={s.at}
              yaw={s.yaw}
              seated={atTable && s.member.pose !== 'dying'}
              shadows={full}
              isSelf={s.member.id === selfId}
              selectable={selectable.includes(s.member.id)}
              selected={s.member.id === selectedId}
              onSelect={onSelect}
              showLabel={labels && view === 'circle' && !(atTable && s.member.id === selfId)}
            />
            {s.member.pose === 'spirit' && !atTable && (
              <Headstone at={[s.at[0] * 1.2, 0, s.at[2] * 1.2 - 0.25]} yaw={s.yaw} scale={0.9} />
            )}
          </Suspense>
        )
      )}
      {moments.map((m) => {
        const spot = spots.find((s) => s.member.id === m.memberId);
        return spot && !(m.kind === 'rope' && atTable) ? <Moment key={m.key} kind={m.kind} at={spot.at} /> : null;
      })}
    </>
  );
}

export default function StageCanvas({
  quality,
  labels = true,
  still = false,
  onReady,
  onFail,
}: {
  quality: 'full' | 'light';
  labels?: boolean;
  still?: boolean;
  onReady?: () => void;
  onFail?: () => void;
}) {
  const full = quality === 'full';
  const [dpr, setDpr] = useState(full ? 1.5 : 1);

  return (
    <Canvas
      shadows={full ? 'percentage' : false}
      dpr={still ? 1 : [0.75, dpr]}
      camera={{ fov: 42, near: 0.1, far: 220, position: [1.6, 2.3, 14.5] }}
      gl={{ antialias: true, powerPreference: 'high-performance', preserveDrawingBuffer: still }}
      onCreated={({ gl }) => {
        gl.domElement.addEventListener('webglcontextlost', () => onFail?.(), { once: true });
      }}
    >
      {!still && <PerformanceMonitor onDecline={() => setDpr(0.8)} onIncline={() => setDpr(full ? 1.5 : 1.1)} flipflops={2} />}
      {full && <SlowShadows />}
      <World full={full} labels={labels} still={still} onReady={onReady} />
    </Canvas>
  );
}

/** Mounts only once everything beside it has loaded. */
function Ready({ onReady }: { onReady?: () => void }) {
  useEffect(() => {
    document.documentElement.dataset.stageReady = 'true';
    onReady?.();
  }, [onReady]);
  return null;
}
