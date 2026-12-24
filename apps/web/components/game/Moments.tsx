'use client';

import type { GameView, PublicGameEvent } from '@witches/shared-types';
import { useEffect, useRef } from 'react';
import { roleArt } from '@/lib/roles';
import { boom, soundWanted, wail } from '@/lib/sound';

/** Events worth a picture as well as a line. The still version of each 3D effect. */
const PICTURED: Record<string, string> = {
  POWDER_BLAST: roleArt('powder-maker'),
  BANSHEE_WAIL: roleArt('banshee'),
  ROPE_SNAPPED: roleArt('cats-friend'),
  HAUNTED_BALLOT: roleArt('demon'),
};

/** What to say about the phase on screen: every outcome, but only the latest notice. */
export function phaseNews(game: GameView): { lines: string[]; pictured: PublicGameEvent[] } {
  const now = game.publicEvents.filter((e) => e.phase === game.phase && e.roundNumber === game.roundNumber);
  const plain = now.filter((e) => !PICTURED[e.type]);
  const outcome = game.phase === 'DAWN' || game.phase === 'EXECUTION';
  return {
    lines: (outcome ? plain : plain.slice(-1)).map((e) => e.message),
    pictured: now.filter((e) => PICTURED[e.type]),
  };
}

export function Pictured({ events }: { events: PublicGameEvent[] }) {
  const heard = useRef(new Set<string>());
  useEffect(() => {
    for (const e of events) {
      if (heard.current.has(e.id)) continue;
      heard.current.add(e.id);
      if (!soundWanted()) continue;
      if (e.type === 'POWDER_BLAST') boom();
      if (e.type === 'BANSHEE_WAIL') wail();
    }
  }, [events]);
  return (
    <>
      {events.map((e) => (
        <div key={e.id} className="panel slab rise flex items-center gap-3 rounded p-2 pr-4" role="status">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={PICTURED[e.type]} alt="" className="h-20 w-16 shrink-0 rounded-sm bg-[#2b2019] object-cover object-top" />
          <p className="leading-snug">{e.message}</p>
        </div>
      ))}
    </>
  );
}
