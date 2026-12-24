import type { SceneId, SpiritId } from '@witches/shared-types';
import { useEffect, useSyncExternalStore } from 'react';
import type { VillagerModel } from '@/lib/villagers';

export type Mood =
  | 'dusk'
  | 'night'
  | 'dawn'
  | 'day'
  | 'vote'
  | 'execution'
  | 'villageWins'
  | 'witchesWin';

export type Pose = 'idle' | 'talk' | 'lantern' | 'accuse' | 'dying' | 'gone' | 'condemned' | 'reprieved' | 'spirit';

export type MomentKind = 'blast' | 'wail' | 'blessing' | 'rope';

/** Something that happens once, at one member's place. */
export interface StageMoment {
  key: string;
  kind: MomentKind;
  memberId: string;
}

export interface CastMember {
  id: string;
  name: string;
  model: VillagerModel;
  pose: Pose;
  /** Short public status under the name, such as "Voted". */
  status?: string;
  away?: boolean;
  /** Turns this figure towards another member. */
  facing?: string | null;
  /** With the `spirit` pose. Only ever set on the screens of that side's dead. */
  spirit?: SpiritId;
  /** This ballot was held back by a Demon. */
  ballotLost?: boolean;
}

export interface StageState {
  place: SceneId;
  mood: Mood;
  /** `vista` looks over the village; `circle` frames the players. */
  view: 'vista' | 'circle';
  cast: CastMember[];
  moments: StageMoment[];
  /** Whose seat is nearest the camera. */
  selfId: string | null;
  selectable: string[];
  selectedId: string | null;
  onSelect: ((id: string) => void) | null;
}

const initial: StageState = {
  place: 'VILLAGE',
  mood: 'dusk',
  view: 'vista',
  cast: [],
  moments: [],
  selfId: null,
  selectable: [],
  selectedId: null,
  onSelect: null,
};

let state = initial;
const listeners = new Set<() => void>();

export function setStage(patch: Partial<StageState>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

export function useStage(): StageState {
  return useSyncExternalStore(subscribe, () => state, () => initial);
}

/** Lets a page direct the shared stage. Pass a memoised patch. */
export function useDirectStage(patch: Partial<StageState>) {
  useEffect(() => {
    setStage({ ...initial, ...patch });
  }, [patch]);
}
