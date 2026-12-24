'use client';

import { useFrame, useThree } from '@react-three/fiber';
import { useMemo, useRef } from 'react';
import * as THREE from 'three';
import { MOODS, type Light } from './moods';
import type { Mood } from './store';

/** The light as it is right now, easing towards the current mood. */
export type LiveLight = {
  [K in keyof Light]: Light[K] extends string
    ? THREE.Color
    : Light[K] extends number
      ? number
      : THREE.Vector3;
};

function toLive(light: Light): LiveLight {
  return Object.fromEntries(
    Object.entries(light).map(([k, v]) => [
      k,
      typeof v === 'string'
        ? new THREE.Color(v)
        : Array.isArray(v)
          ? new THREE.Vector3(...(v as [number, number, number]))
          : v,
    ])
  ) as unknown as LiveLight;
}

const SKY_VERTEX = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = normalize(position);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }`;

const SKY_FRAGMENT = /* glsl */ `
  uniform vec3 top; uniform vec3 low; uniform vec3 haze; uniform vec3 disc; uniform vec3 discDir;
  uniform float stars; uniform float discPower; uniform float time;
  varying vec3 vDir;
  float hash(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(vec3(i, 0.0)), hash(vec3(i + vec2(1, 0), 0.0)), f.x),
               mix(hash(vec3(i + vec2(0, 1), 0.0)), hash(vec3(i + vec2(1, 1), 0.0)), f.x), f.y);
  }
  void main() {
    vec3 d = normalize(vDir);
    float h = clamp(d.y, 0.0, 1.0);
    vec3 col = mix(low, top, smoothstep(0.0, 0.62, h));
    vec2 uv = d.xz / (h + 0.18);
    float cloud = noise(uv * 1.6 + time * 0.012) * 0.6 + noise(uv * 4.1 - time * 0.02) * 0.3;
    cloud = smoothstep(0.38, 0.8, cloud) * smoothstep(0.02, 0.25, h);
    float facing = max(dot(d, normalize(discDir)), 0.0);
    float core = smoothstep(0.9982, 0.9987, facing);
    vec3 cell = floor(d * 170.0);
    float star = step(0.9975, hash(cell)) * (0.5 + 0.5 * sin(time * 2.0 + hash(cell + 3.0) * 40.0));
    col += star * stars * h * 1.4 * (1.0 - cloud);
    col += disc * discPower * (core * 1.6 + pow(facing, 220.0) * 0.55 + pow(facing, 14.0) * 0.16);
    col = mix(col, mix(low, top, 0.35) * 0.75 + disc * pow(facing, 10.0) * 0.12 * discPower, cloud * 0.7);
    // Melt the horizon into the fog so the ground has no visible edge.
    col = mix(haze, col, smoothstep(-0.01, 0.16, d.y));
    gl_FragColor = vec4(col, 1.0);
    #include <colorspace_fragment>
  }`;

export function Atmosphere({
  mood,
  live,
  shadows,
  indoors,
}: {
  mood: Mood;
  live: { current: LiveLight };
  shadows: boolean;
  indoors: boolean;
}) {
  const { scene, gl } = useThree();
  const key = useRef<THREE.DirectionalLight>(null);
  const fill = useRef<THREE.HemisphereLight>(null);
  const front = useRef<THREE.DirectionalLight>(null);
  const goals = useMemo(
    () => Object.fromEntries(Object.entries(MOODS).map(([m, l]) => [m, toLive(l)])) as Record<Mood, LiveLight>,
    []
  );
  const sky = useMemo(
    () => ({
      top: { value: new THREE.Color() },
      low: { value: new THREE.Color() },
      haze: { value: new THREE.Color() },
      disc: { value: new THREE.Color() },
      // Framed beside the chapel spire, whatever direction the light comes from.
      discDir: { value: new THREE.Vector3(1.6, 7.9, -22) },
      stars: { value: 0 },
      discPower: { value: 0 },
      time: { value: 0 },
    }),
    []
  );
  const flash = useRef(0);

  useFrame((_, dt) => {
    const goal = goals[mood];
    const now = live.current;
    const k = 1 - Math.exp(-Math.min(dt, 0.1) * 1.6);
    for (const name of Object.keys(goal) as Array<keyof LiveLight>) {
      const to = goal[name];
      const from = now[name];
      if (to instanceof THREE.Color) (from as THREE.Color).lerp(to, k);
      else if (to instanceof THREE.Vector3) (from as THREE.Vector3).lerp(to, k);
      else (now as Record<string, unknown>)[name] = THREE.MathUtils.lerp(from as number, to as number, k);
    }

    // Distant lightning while the village carries out its sentence.
    flash.current = Math.max(0, flash.current - dt * 3.2);
    if (mood === 'execution' && Math.random() < dt * 0.35) flash.current = 1;

    const fog = scene.fog as THREE.Fog | null;
    if (fog) {
      fog.color.copy(now.fog);
      fog.near = now.fogNear;
      fog.far = now.fogFar;
    }
    if (key.current) {
      key.current.color.copy(now.key);
      key.current.intensity = now.keyPower * (indoors ? 0.5 : 1) + flash.current * 5;
      key.current.position.copy(now.keyAt);
    }
    if (fill.current) {
      fill.current.color.copy(now.ambient);
      fill.current.groundColor.copy(now.ground);
      fill.current.intensity = now.ambientPower * (indoors ? 0.55 : 1) + flash.current;
    }
    if (front.current) {
      // The key light often comes from behind the cast; keep faces readable.
      front.current.color.copy(now.ambient);
      front.current.intensity = now.ambientPower * (indoors ? 0.35 : 0.75);
    }
    gl.toneMappingExposure = now.exposure;
    sky.top.value.copy(now.skyTop).lerp(now.key, flash.current * 0.3);
    sky.low.value.copy(now.skyLow);
    sky.haze.value.copy(now.fog);
    sky.disc.value.copy(now.key);
    sky.stars.value = now.stars;
    sky.discPower.value = now.disc;
    sky.time.value += dt;
  });

  return (
    <>
      <fog attach="fog" args={['#54463f', 16, 72]} />
      <hemisphereLight ref={fill} />
      <directionalLight ref={front} position={[3, 6, 14]} />
      <directionalLight
        ref={key}
        castShadow={shadows}
        shadow-mapSize={[1536, 1536]}
        shadow-bias={-0.0006}
        shadow-normalBias={0.05}
        shadow-camera-left={-17}
        shadow-camera-right={17}
        shadow-camera-top={17}
        shadow-camera-bottom={-17}
        shadow-camera-near={1}
        shadow-camera-far={70}
      />
      {/* Drawn after everything solid, so only visible sky is shaded. */}
      <mesh scale={150} frustumCulled={false} renderOrder={1}>
        <sphereGeometry args={[1, 32, 20]} />
        <shaderMaterial
          side={THREE.BackSide}
          depthWrite={false}
          fog={false}
          toneMapped={false}
          uniforms={sky}
          vertexShader={SKY_VERTEX}
          fragmentShader={SKY_FRAGMENT}
        />
      </mesh>
    </>
  );
}

export function startLight(mood: Mood): LiveLight {
  return toLive(MOODS[mood]);
}
