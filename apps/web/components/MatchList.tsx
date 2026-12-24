import { GAME_MODE_CATALOG } from '@witches/game-modes/catalog';
import { ROLES } from '@witches/game-modes/roles';
import type { PlayerProfileView } from '@witches/shared-types';
import { roleArt } from '@/lib/roles';

export function MatchList({ matches }: { matches: PlayerProfileView['recentMatches'] }) {
  if (matches.length === 0) return <p className="mt-2 text-bone-dim">Finished games are listed here with the role you played.</p>;
  return (
    <ul className="mt-3 divide-y divide-bone/15 border-y border-bone/15">
      {matches.map((m) => (
        <li key={m.gameId} className="flex items-center gap-4 py-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={roleArt(m.role)} alt="" className={`h-14 w-12 rounded-sm object-cover object-top ${m.faction === 'WITCH' ? 'bg-[#1b2a1e]' : 'bg-[#33241a]'}`} />
          <div className="min-w-0 flex-1 leading-tight">
            <div className="text-lg font-bold">{ROLES[m.role].name}</div>
            <div className="text-bone-dim">
              {GAME_MODE_CATALOG.find((g) => g.id === m.modeId)?.name}, {m.playerCount} players, {new Date(m.playedAt).toLocaleDateString()}
            </div>
          </div>
          <span className={`font-display text-2xl ${m.won ? 'text-witch' : 'text-bone-dim'}`}>{m.won ? 'Won' : 'Lost'}</span>
        </li>
      ))}
    </ul>
  );
}
