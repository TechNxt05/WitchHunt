'use client';

import { useFrame } from '@react-three/fiber';
import { useRef, type ReactNode } from 'react';
import * as THREE from 'three';

/** Keeps its children glued to a bone of the body in the same group. */
export function Attach({ bone, children, offset }: { bone: string; children: ReactNode; offset?: [number, number, number] }) {
  const holder = useRef<THREE.Group>(null);
  useFrame(() => {
    const g = holder.current;
    const target = g?.parent?.getObjectByName(bone);
    if (!g?.parent || !target) return;
    target.updateWorldMatrix(true, false);
    g.parent.updateWorldMatrix(true, false);
    const m = new THREE.Matrix4().copy(g.parent.matrixWorld).invert().multiply(target.matrixWorld);
    const s = new THREE.Vector3();
    m.decompose(g.position, g.quaternion, s);
  });
  return (
    <group ref={holder}>
      <group position={offset}>{children}</group>
    </group>
  );
}
