'use client';

import type { ActionType, AvailableAction, GameView } from '@witches/shared-types';
import { ROLES } from '@witches/game-modes/roles';
import { VillagerFace } from '@/components/ui';

export interface Choice {
  action: AvailableAction | null;
  selectable: string[];
  selectedId: string | null;
  onSelect: (id: string) => void;
}

const CONFIRM: Record<ActionType, string> = {
  WITCH_KILL: 'Mark',
  PRIEST_INVESTIGATE: 'Investigate',
  SEER_INVESTIGATE: 'Investigate',
  GUARDIAN_PROTECT: 'Protect',
  WARDEN_PROTECT: 'Protect',
  HUNTER_RETALIATE: 'Shoot',
  TRACKER_WATCH: 'Watch',
  HEX_WITCH_BLOCK: 'Hex',
  ASSASSIN_STRIKE: 'Strike',
  ANGEL_BLESS: 'Bless',
  DEMON_HAUNT: 'Haunt',
};

function waitingLine(game: GameView): string {
  if (!game.self) return 'You are watching. Secrets stay hidden from you too.';
  if (game.phase === 'DAWN') return 'The village counts its people.';
  if (game.phase === 'EXECUTION') return 'The village has made its choice.';
  if (game.self.spirit === 'angel') return game.phase === 'NIGHT' ? 'Nobody is left to bless.' : 'You are an Angel. You can bless someone when night falls.';
  if (game.self.spirit === 'demon') return game.phase === 'NIGHT' ? 'Nobody can be haunted tonight.' : 'You are a Demon. You can haunt someone when night falls.';
  if (!game.self.isAlive) return 'You are dead. Watch on, and talk with the others who fell in Chat.';
  if (game.phase === 'NIGHT') return 'You sleep. Nothing to do until dawn.';
  return 'Talk it over. The vote opens when the timer ends.';
}

export function ActionBar({
  game,
  choice,
  onPickAction,
  onAct,
  onVote,
}: {
  game: GameView;
  choice: Choice;
  onPickAction: (a: ActionType) => void;
  onAct: (action: ActionType, target: string | null) => void;
  onVote: (target: string | null) => void;
}) {
  const { action, selectable, selectedId, onSelect } = choice;
  const nameOf = (id: string | null | undefined) =>
    game.players.find((p) => p.playerId === id)?.displayName ?? 'nobody';
  const self = game.self;
  const voting = Boolean(self?.canVote) && !action;
  const selected = selectedId ? nameOf(selectedId) : null;

  let done: string | null = null;
  if (action?.hasSubmitted) {
    done = action.alreadySubmittedTargetId
      ? `Your choice is ${nameOf(action.alreadySubmittedTargetId)}. You can change it until time runs out.`
      : 'You are doing nothing this time. You can still change your mind.';
  } else if (voting && self!.currentVoteTargetId !== undefined) {
    done =
      self!.currentVoteTargetId === null
        ? 'You abstained. You can still change your mind.'
        : `You voted for ${nameOf(self!.currentVoteTargetId)}. You can change it until time runs out.`;
  }
  const already = action ? action.alreadySubmittedTargetId : self?.currentVoteTargetId;
  const allies =
    action?.actionType === 'WITCH_KILL'
      ? Object.entries(self!.covenTargets)
      : action?.actionType === 'ANGEL_BLESS' || action?.actionType === 'DEMON_HAUNT'
        ? Object.entries(self!.spiritTargets)
        : [];
  // In a revote the two that matter must not be scrolled out of sight on a phone.
  const again = game.revoteCandidates;
  const roster = again
    ? [...game.players].sort((a, b) => Number(again.includes(b.playerId)) - Number(again.includes(a.playerId)))
    : game.players;
  const tied = game.revoteCandidates?.map(nameOf);

  return (
    <section aria-label="Your turn" data-guide="turn" className="panel slab w-full rounded-t p-3 sm:rounded sm:p-4">
      {(action || voting) && (
        <>
          {self!.availableActions.length > 1 && (
            <div className="mb-3 flex flex-wrap gap-2">
              {self!.availableActions.map((a) => (
                <button
                  key={a.actionType}
                  type="button"
                  aria-pressed={a.actionType === action?.actionType}
                  onClick={() => onPickAction(a.actionType)}
                  className="choice min-h-10 px-3 font-bold"
                >
                  {a.label}
                </button>
              ))}
            </div>
          )}
          <div className="mb-2 flex flex-wrap items-baseline gap-x-3">
            <h2 className="font-display text-xl sm:text-2xl">{action ? action.label : tied ? 'A tie. Choose again' : 'Who should hang?'}</h2>
            <p className="hint max-sm:hidden">
              {action ? action.description : tied
                  ? `Only ${tied.join(' or ')} can be chosen. If it ties again, nobody hangs.`
                  : `Pick a villager here or in the scene. ${game.openVotes ? 'Everyone can see your vote.' : 'Votes stay secret until the count.'}`}
            </p>
          </div>
          {voting && self!.isHaunted && (
            <p className="mb-2 font-bold text-witch">You are haunted. You can vote, but it will not be counted.</p>
          )}
        </>
      )}

      {/* The same choices as the scene, reachable by keyboard and screen reader. */}
      <ul className="scroll-x -mx-1 flex gap-2 px-1 py-1" aria-label="Villagers">
        {roster.map((p) => {
          const can = selectable.includes(p.playerId);
          const isSelf = p.playerId === self?.playerId;
          const voted = game.phase === 'VOTING' && game.votedPlayerIds.includes(p.playerId);
          const open = game.openVotes?.[p.playerId];
          const note = !p.isAlive
            ? p.revealedRole && game.phase !== 'GAME_OVER' ? ROLES[p.revealedRole].name : 'Dead'
            : open !== undefined
              ? open === null ? 'Abstained' : `→ ${open === self?.playerId ? 'You' : nameOf(open)}`
              : !p.isConnected ? 'Away' : voted ? 'Voted' : 'Alive';
          return (
            <li key={p.playerId} className="shrink-0">
              <button
                type="button"
                data-seat={p.playerId}
                disabled={!can}
                aria-pressed={can ? selectedId === p.playerId : undefined}
                onClick={() => onSelect(p.playerId)}
                className={`choice flex w-[4.7rem] flex-col items-center px-1 pb-1.5 pt-1 text-center ${can ? '' : 'border-transparent bg-transparent'}`}
              >
                <VillagerFace avatar={p.avatar} gone={!p.isAlive} className="h-12 w-12" />
                <span className="mt-1 w-full truncate text-[14px] font-bold leading-tight">{isSelf ? 'You' : p.displayName}</span>
                <span className={`w-full truncate text-[13px] leading-tight ${voted ? 'text-ember' : 'text-bone-dim'}`}>{note}</span>
              </button>
            </li>
          );
        })}
      </ul>

      {action || voting ? (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-guide="confirm"
            className={`btn ${voting || ['WITCH_KILL', 'HUNTER_RETALIATE', 'ASSASSIN_STRIKE'].includes(action?.actionType ?? '') ? 'btn-blood' : 'btn-ember'} max-sm:flex-1`}
            disabled={!selectedId || selectedId === already}
            onClick={() => (action ? onAct(action.actionType, selectedId) : onVote(selectedId))}
          >
            {!selected
              ? 'Pick someone'
              : `${action ? CONFIRM[action.actionType] : 'Vote for'} ${selected}`}
          </button>
          {(voting || action?.canSkip) && (
            <button type="button" className="btn btn-line" onClick={() => (action ? onAct(action.actionType, null) : onVote(null))}>
              {action ? 'Do nothing' : 'Abstain'}
            </button>
          )}
          <p role="status" className="basis-full text-[15px] text-witch sm:basis-auto sm:pl-2">
            {done}
          </p>
          {allies.length > 0 && (
            <p className="hint basis-full">
              {allies.map(([id, target]) => `${nameOf(id)} ${target ? `wants ${nameOf(target)}` : 'has not chosen'}`).join('. ')}.
            </p>
          )}
        </div>
      ) : (
        <p className="mt-1 text-center text-bone-dim">{waitingLine(game)}</p>
      )}
    </section>
  );
}
