import type { SceneId } from '@witches/shared-types';
import { useEffect, useState } from 'react';

const KEY = 'witches_scene';

/** The host picks a setting; each player may look at the other one instead. */
export function useScenePreference(hostChoice: SceneId): [SceneId, (s: SceneId) => void] {
  const [own, setOwn] = useState<SceneId | null>(null);
  useEffect(() => {
    const saved = sessionStorage.getItem(KEY);
    if (saved === 'VILLAGE' || saved === 'TABLE') setOwn(saved);
  }, []);
  return [
    own ?? hostChoice,
    (s) => {
      sessionStorage.setItem(KEY, s);
      setOwn(s);
    },
  ];
}
