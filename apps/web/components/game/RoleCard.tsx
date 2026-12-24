'use client';

import { GAME_MODE_CATALOG } from '@witches/game-modes/catalog';
import { ROLES } from '@witches/game-modes/roles';
import type { PlayerGameView } from '@witches/shared-types';
import { useState } from 'react';
import { FACTION, cardFor, roleArt, type CardId } from '@/lib/roles';

/** One role as a printed broadside: portrait, name, and what it does. */
export function RolePaper({ role, children }: { role: CardId; children?: React.ReactNode }) {
  const r = cardFor(role);
  return (
    <div className="paper flex h-full flex-col rounded p-5">
      <div className={`relative overflow-hidden rounded-sm ${r.faction === 'WITCH' ? 'bg-[#1b2a1e]' : 'bg-[#33241a]'}`}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={roleArt(role)} alt="" className="mx-auto aspect-[4/5] max-h-72 w-full object-cover object-top" />
      </div>
      <h3 className="mt-3 text-center font-display text-3xl leading-tight">{r.name}</h3>
      <p className={`text-center font-bold ${FACTION[r.faction].onPaper}`}>
        {r.faction === 'WITCH' ? 'Sides with the coven' : 'Sides with the village'}
      </p>
      <p className="mt-2 leading-snug">{r.abilityDescription}</p>
      {children}
    </div>
  );
}

/** Your own role, face down until you choose to look. */
export function OwnRole({ game, onClose }: { game: PlayerGameView; onClose: () => void }) {
  const [open, setOpen] = useState(false);
  const { self } = game;
  const names = self.fellowWitchIds.map((id) => game.players.find((p) => p.playerId === id)?.displayName);
  const mode = GAME_MODE_CATALOG.find((m) => m.id === game.modeId);

  return (
    <div className="w-[min(92vw,23rem)] space-y-4 p-1">
      <div className="flip" data-open={open}>
        <div className="flip-inner min-h-[34rem]">
          <button
            type="button"
            onClick={() => setOpen(true)}
            tabIndex={open ? -1 : 0}
            aria-hidden={open}
            className="flip-face absolute inset-0 flex w-full flex-col items-center justify-center rounded border-[10px] border-[#3d130f] bg-[#5a1d17] text-[#ecd3a0]"
          >
            <svg viewBox="0 0 120 120" className="w-40" aria-hidden>
              <path d="M78 18a44 44 0 1 0 0 84 36 36 0 1 1 0-84Z" fill="currentColor" />
              <path d="M8 60h22M90 60h22M60 2v10M60 108v10" stroke="currentColor" strokeWidth="1.5" />
            </svg>
            <span className="mt-6 font-display text-2xl">{self.spirit ? 'You are dead. Turn over' : 'Turn over your card'}</span>
            <span className="mt-1 max-w-[16rem] text-center">{self.spirit ? 'You are not finished. See what you have become.' : 'Make sure nobody else can see your screen.'}</span>
          </button>
          <div className="flip-face flip-back" aria-hidden={!open}>
            {open && (
              <RolePaper role={self.spirit ?? self.role}>
                {self.spirit && <p className="mt-2 leading-snug">In life you were the <strong>{ROLES[self.role].name}</strong>.</p>}
                {names.length > 0 && (
                  <p className="mt-2 leading-snug">
                    <strong>Your coven:</strong> {names.join(', ')}
                  </p>
                )}
                {self.privateResults.length > 0 && (
                  <div className="mt-3 border-t border-ink/30 pt-2">
                    <strong>What you have learned</strong>
                    <ul className="mt-1 max-h-32 space-y-1 overflow-y-auto leading-snug">
                      {self.privateResults.map((r) => (
                        <li key={r.id}>{r.message}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </RolePaper>
            )}
          </div>
        </div>
      </div>
      <button type="button" onClick={onClose} className="btn btn-ember w-full">
        {open ? 'Hide my card' : 'Look later'}
      </button>
      {open && mode && (
        <details className="slab rounded p-4 text-bone">
          <summary className="cursor-pointer font-bold">Every role in {mode.name}</summary>
          <dl className="mt-3 space-y-3">
            {[...mode.roles, ...(game.hasSpirits ? (['angel', 'demon'] as const) : [])].map((id) => (
              <div key={id}>
                <dt className={`font-bold ${FACTION[cardFor(id).faction].text}`}>{cardFor(id).name}</dt>
                <dd className="hint">{cardFor(id).abilityDescription}</dd>
              </div>
            ))}
          </dl>
        </details>
      )}
    </div>
  );
}
