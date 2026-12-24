'use client';

import { ROLES } from '@witches/game-modes/roles';
import type { DeathCause, GameView } from '@witches/shared-types';
import Link from 'next/link';
import { FACTION, clock, roleArt } from '@/lib/roles';

const CAUSE: Record<DeathCause, string> = {
  WITCH_KILL: 'killed by the coven',
  VILLAGE_VOTE: 'hanged by the village',
  HUNTER_RETALIATION: 'shot by the Hunter',
  ASSASSINATION: 'struck by the Assassin',
  POWDER_BLAST: 'caught in the powder blast',
};

export function Results({ game, practice = false }: { game: GameView; practice?: boolean }) {
  const result = game.result!;
  const witches = result.winner === 'WITCH';
  const won = game.self ? game.self.faction === result.winner : null;
  return (
    <section aria-label="Result" data-guide="result" className="panel paper mx-auto max-h-[calc(100dvh-7rem)] w-full max-w-3xl overflow-y-auto rounded p-6 sm:p-9">
      <h1 className="text-center font-display text-4xl leading-none sm:text-6xl">
        {witches ? 'The coven takes the village' : 'The village survives'}
      </h1>
      <p className="mx-auto mt-3 max-w-prose text-center text-lg leading-snug">
        {won !== null && <strong>{won ? 'You won. ' : 'You lost. '}</strong>}
        {result.reason} It lasted {result.totalNights} {result.totalNights === 1 ? 'night' : 'nights'} and{' '}
        {clock(result.durationSec)} minutes.
      </p>
      <ul className="mt-6 grid gap-x-6 gap-y-3 sm:grid-cols-2">
        {result.allRoles.map((r) => {
          const end = result.eliminationOrder.find((e) => e.playerId === r.playerId);
          return (
            <li key={r.playerId} className="flex items-center gap-3">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={roleArt(r.role)} alt="" className={`h-16 w-14 rounded-sm object-cover object-top ${r.faction === 'WITCH' ? 'bg-[#1b2a1e]' : 'bg-[#33241a]'} ${r.survived ? '' : 'grayscale'}`} />
              <div className="min-w-0 leading-tight">
                <div className="truncate text-lg font-bold">{r.displayName}</div>
                <div className={`font-bold ${FACTION[r.faction].onPaper}`}>{ROLES[r.role].name}</div>
                <div className="text-[15px] text-ink-soft">
                  {end ? `Round ${end.roundNumber}, ${CAUSE[end.cause]}` : 'Survived'}
                </div>
              </div>
            </li>
          );
        })}
      </ul>
      <div className="mt-7 flex flex-wrap justify-center gap-3">
        {practice ? (
          <Link href="/create-room" className="btn btn-ink">Open a real room</Link>
        ) : (
          <Link href={`/lobby/${game.roomCode}`} className="btn btn-ink">Back to the lobby</Link>
        )}
        <Link href="/play" className="btn text-ink underline underline-offset-4">
          Leave the village
        </Link>
      </div>
    </section>
  );
}
