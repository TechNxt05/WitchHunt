import type { GameView, SceneId } from '@witches/shared-types';
import type { CastMember, Mood, MomentKind, Pose, StageMoment, StageState } from '@/components/stage/store';
import { villagerFor } from '@/lib/villagers';

export function moodFor(game: GameView): Mood {
  switch (game.phase) {
    case 'DAWN':
      return 'dawn';
    case 'DISCUSSION':
    case 'NOMINATION':
      return 'day';
    case 'VOTING':
      return 'vote';
    case 'EXECUTION':
      return 'execution';
    case 'GAME_OVER':
      return game.result?.winner === 'WITCH' ? 'witchesWin' : 'villageWins';
    default:
      return 'night';
  }
}

/** Who fell in the phase on screen, so the scene can show it happen. */
function fallenNow(game: GameView): Set<string> {
  if (game.phase === 'EXECUTION') {
    const last = game.voteHistory.at(-1);
    return new Set(last?.eliminatedPlayerId ? [last.eliminatedPlayerId] : []);
  }
  if (game.phase !== 'DAWN') return new Set();
  return new Set(
    game.publicEvents
      .filter((e) => e.roundNumber === game.roundNumber && ['DAWN_DEATH', 'HUNTER_SHOT', 'POWDER_BLAST'].includes(e.type))
      .flatMap((e) => [e.metadata?.playerId, e.metadata?.targetPlayerId])
      .filter((id): id is string => typeof id === 'string')
  );
}

const EFFECT: Record<string, MomentKind> = { POWDER_BLAST: 'blast', BANSHEE_WAIL: 'wail', ROPE_SNAPPED: 'rope' };

/** One-off effects for the phase on screen. */
function momentsNow(game: GameView): StageMoment[] {
  if (game.phase !== 'DAWN' && game.phase !== 'EXECUTION') return [];
  const now = game.publicEvents.filter((e) => e.phase === game.phase && e.roundNumber === game.roundNumber);
  const moments = now.flatMap((e): StageMoment[] => {
    const kind = EFFECT[e.type];
    // The wail comes from whoever has just fallen.
    const memberId = e.metadata?.playerId ?? now.find((x) => x.metadata?.playerId)?.metadata?.playerId;
    return kind && typeof memberId === 'string' ? [{ key: e.id, kind, memberId }] : [];
  });
  const blessing = game.self?.privateResults.find((r) => r.type === 'BLESSING' && r.nightNumber === game.roundNumber);
  if (game.phase === 'DAWN' && blessing?.targetPlayerId) {
    moments.push({ key: blessing.id, kind: 'blessing', memberId: blessing.targetPlayerId });
  }
  return moments;
}

/**
 * Turns the public state into a scene. Nothing here may depend on a role: night
 * looks identical for everyone, and only your own pick makes you point, unless
 * the house plays with open votes. Spirits come from `self`, so only the dead of
 * the same side are sent them.
 */
export function direct(
  game: GameView,
  place: SceneId,
  picks: { selectable: string[]; selectedId: string | null; onSelect: (id: string) => void }
): Partial<StageState> {
  const selfId = game.self?.playerId ?? null;
  const fallen = fallenNow(game);
  const voting = game.phase === 'VOTING';

  const spared =
    game.phase === 'EXECUTION'
      ? game.publicEvents.find((e) => e.type === 'ROPE_SNAPPED' && e.roundNumber === game.roundNumber)?.metadata?.playerId
      : null;
  const lost = new Set(
    game.phase === 'EXECUTION' ? game.voteHistory.at(-1)?.votes.filter((v) => v.haunted).map((v) => v.voterId) : []
  );
  const kin = new Set(game.self?.spirit ? [selfId, ...Object.keys(game.self.spiritTargets)] : []);

  const cast = game.players.map((p): CastMember => {
    const open = voting ? game.openVotes?.[p.playerId] : undefined;
    const spirit = kin.has(p.playerId) && !fallen.has(p.playerId) ? game.self!.spirit! : undefined;
    let pose: Pose = 'idle';
    if (spirit) pose = 'spirit';
    else if (p.playerId === spared) pose = 'reprieved';
    else if (!p.isAlive) pose = !fallen.has(p.playerId) ? 'gone' : game.phase === 'EXECUTION' ? 'condemned' : 'dying';
    else if (game.phase === 'NIGHT') pose = 'lantern';
    else if (game.phase === 'DISCUSSION') pose = 'talk';
    const target = open ?? (p.playerId === selfId ? picks.selectedId : null);
    const pointing = voting && p.isAlive && target !== null && target !== p.playerId;
    return {
      id: p.playerId,
      name: p.displayName,
      model: villagerFor(p.avatar).model,
      pose: pointing ? 'accuse' : pose,
      facing: pointing ? target : null,
      spirit,
      ballotLost: lost.has(p.playerId),
      away: !p.isConnected && p.isAlive,
      status: spirit
        ? spirit === 'angel' ? 'Angel' : 'Demon'
        : lost.has(p.playerId)
          ? 'Not counted'
          : voting && game.votedPlayerIds.includes(p.playerId)
            ? 'Voted'
            : undefined,
    };
  });

  return { place, mood: moodFor(game), view: 'circle', cast, moments: momentsNow(game), selfId, ...picks };
}
