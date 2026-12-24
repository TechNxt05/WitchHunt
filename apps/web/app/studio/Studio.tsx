'use client';

import type { RoleId, SceneId, SpiritId } from '@witches/shared-types';
import dynamic from 'next/dynamic';
import { useEffect, useMemo, useState } from 'react';
import { useDirectStage, type CastMember, type MomentKind, type Mood, type Pose, type StageState } from '@/components/stage/store';
import { VILLAGERS, type VillagerModel } from '@/lib/villagers';

const StageCanvas = dynamic(() => import('@/components/stage/StageCanvas'), { ssr: false });
const Portrait = dynamic(() => import('@/components/stage/Portrait').then((m) => m.Portrait), { ssr: false });

const NAMES = ['Abigail', 'Tobias', 'Mercy', 'Silas', 'Prudence', 'Ezra', 'Josiah', 'Goodman Hale', 'Constance', 'Rowan', 'Ada', 'Caleb', 'Ruth', 'Micah', 'Hester', 'Amos'];

/** Query: place, mood, view, n, pose, labels, quality — or role / villager. */
export function Studio() {
  const [query, setQuery] = useState<URLSearchParams | null>(null);
  useEffect(() => setQuery(new URLSearchParams(window.location.search)), []);

  const patch = useMemo<Partial<StageState>>(() => {
    const get = (k: string, d: string) => query?.get(k) ?? d;
    const n = Number(get('n', '8'));
    const cast: CastMember[] = Array.from({ length: n }, (_, i) => ({
      id: `p${i}`,
      name: NAMES[i % NAMES.length],
      model: VILLAGERS[i % 8].model,
      pose: (i === 2 && query?.get('dead') ? query.get('dead') : get('pose', 'idle')) as Pose,
      status: i % 3 === 1 && query?.get('voted') ? 'Voted' : undefined,
      spirit: i === 2 && query?.get('dead') === 'spirit' ? (get('spirit', 'angel') as SpiritId) : undefined,
    }));
    return {
      place: get('place', 'VILLAGE') as SceneId,
      mood: get('mood', 'dusk') as Mood,
      view: get('view', 'circle') as StageState['view'],
      cast,
      moments: query?.get('moment') ? [{ key: 'm', kind: query.get('moment') as MomentKind, memberId: 'p3' }] : [],
      selfId: 'p0',
      selectable: query?.get('select') ? cast.map((c) => c.id) : [],
      selectedId: query?.get('select') ? 'p4' : null,
    };
  }, [query]);
  useDirectStage(patch);

  if (!query) return null;
  const role = query.get('role') as RoleId | SpiritId | null;
  const villager = query.get('villager') as VillagerModel | null;
  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 100, background: role || villager ? 'transparent' : '#000' }}>
      {role || villager ? (
        <Portrait role={role ?? undefined} villager={villager ?? undefined} />
      ) : (
        <StageCanvas quality={query.get('quality') === 'light' ? 'light' : 'full'} labels={query.get('labels') !== '0'} still={query.get('still') === '1'} />
      )}
    </div>
  );
}
