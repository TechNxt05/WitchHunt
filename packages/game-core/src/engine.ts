import type {
  ActionType,
  AvailableAction,
  Faction,
  GameResultView,
  PlayerGameView,
  PublicPlayerView,
  SpectatorGameView,
  SpiritId,
  VoteRecord,
  VoteRoundSummary,
} from '@witches/shared-types';
import {
  type GameMode,
  type InternalGameState,
  type InternalVote,
  type SubmittedAction,
  type ValidationResult,
  makeId,
} from './types.js';

export function addSeconds(date: Date, seconds: number): string {
  return new Date(date.getTime() + seconds * 1000).toISOString();
}

export function getLivingPlayers(state: InternalGameState) {
  return state.playerOrder
    .map((id) => state.players[id])
    .filter((p) => p && p.isAlive);
}

export function checkFactionVictory(
  state: InternalGameState,
  now: Date = new Date()
): GameResultView | null {
  const living = getLivingPlayers(state);
  const livingWitches = living.filter((p) => p.faction === 'WITCH');
  const livingVillage = living.filter((p) => p.faction === 'VILLAGE');

  let winner: Faction | null = null;
  let reason = '';

  if (livingWitches.length === 0) {
    winner = 'VILLAGE';
    reason = 'All Witches have been eliminated. The Village is safe once more.';
  } else if (livingWitches.length >= livingVillage.length) {
    winner = 'WITCH';
    reason =
      'The Witches have reached parity with the Village and seized control after dark.';
  }

  if (!winner) return null;

  const durationSec = Math.max(
    1,
    Math.floor((now.getTime() - new Date(state.startedAt).getTime()) / 1000)
  );

  return {
    winner,
    reason,
    durationSec,
    totalNights: state.roundNumber,
    eliminationOrder: [...state.eliminations],
    allRoles: state.playerOrder.map((id) => {
      const p = state.players[id];
      return {
        playerId: p.playerId,
        displayName: p.displayName,
        role: p.role,
        faction: p.faction,
        survived: p.isAlive,
      };
    }),
  };
}

/**
 * Resolves a plurality vote from a map of voterId -> targetId (or null for abstain).
 * Ties or zero valid target votes result in null (no target selected).
 */
export function resolvePluralityTarget(
  targets: Array<string | null>
): { selectedId: string | null; wasTie: boolean; tally: Record<string, number> } {
  const tally: Record<string, number> = {};
  for (const t of targets) {
    const key = t ?? 'ABSTAIN';
    tally[key] = (tally[key] ?? 0) + 1;
  }

  const candidateEntries = Object.entries(tally).filter(
    ([key]) => key !== 'ABSTAIN'
  );
  if (candidateEntries.length === 0) {
    return { selectedId: null, wasTie: false, tally };
  }

  candidateEntries.sort((a, b) => b[1] - a[1]);
  const topCount = candidateEntries[0][1];
  const topCandidates = candidateEntries.filter(([, count]) => count === topCount);

  if (topCandidates.length > 1) {
    return { selectedId: null, wasTie: true, tally };
  }

  return { selectedId: topCandidates[0][0], wasTie: false, tally };
}

export function validateVoteSubmission(
  voterId: string,
  targetPlayerId: string | null,
  state: InternalGameState
): ValidationResult {
  if (state.phase !== 'VOTING') {
    return { valid: false, error: 'Voting is only allowed during the VOTING phase.' };
  }
  const voter = state.players[voterId];
  if (!voter) {
    return { valid: false, error: 'Player is not part of this game.' };
  }
  if (!voter.isAlive) {
    return { valid: false, error: 'Eliminated players cannot vote.' };
  }
  if (state.phaseEndsAt && Date.now() > new Date(state.phaseEndsAt).getTime()) {
    return { valid: false, error: 'Voting deadline has passed.' };
  }
  if (targetPlayerId !== null) {
    const target = state.players[targetPlayerId];
    if (!target) {
      return { valid: false, error: 'Selected vote target does not exist.' };
    }
    if (!target.isAlive) {
      return { valid: false, error: 'Cannot vote for an eliminated player.' };
    }
    if (state.revoteCandidates && !state.revoteCandidates.includes(targetPlayerId)) {
      return { valid: false, error: 'Only the tied players can be chosen now.' };
    }
  }
  return { valid: true };
}

export function applyVoteSubmission(
  voterId: string,
  targetPlayerId: string | null,
  idempotencyKey: string,
  state: InternalGameState,
  now: Date = new Date()
): { state: InternalGameState; duplicate: boolean } {
  if (state.processedIdempotencyKeys.includes(idempotencyKey)) {
    return { state, duplicate: true };
  }

  const vote: InternalVote = {
    voterId,
    targetId: targetPlayerId,
    idempotencyKey,
    submittedAt: now.toISOString(),
  };

  return {
    duplicate: false,
    state: {
      ...state,
      votes: {
        ...state.votes,
        [voterId]: vote,
      },
      processedIdempotencyKeys: [
        ...state.processedIdempotencyKeys.slice(-200),
        idempotencyKey,
      ],
    },
  };
}

export function resolveVotingPhase(
  state: InternalGameState,
  now: Date = new Date()
): InternalGameState {
  const living = getLivingPlayers(state);
  const voteTargets = living.map((p) => {
    const v = state.votes[p.playerId];
    return v ? v.targetId : null;
  });

  const { selectedId, wasTie, tally } = resolvePluralityTarget(voteTargets);

  const voteRecords: VoteRecord[] = living.map((p) => {
    const v = state.votes[p.playerId];
    const targetId = v ? v.targetId : null;
    return {
      roundNumber: state.roundNumber,
      voterId: p.playerId,
      voterName: p.displayName,
      targetId,
      targetName: targetId ? state.players[targetId]?.displayName ?? null : null,
    };
  });

  const nextPlayers = { ...state.players };
  const nextEliminations = [...state.eliminations];
  const nextEvents = [...state.publicEvents];

  let eliminatedName: string | null = null;
  if (selectedId && nextPlayers[selectedId]?.isAlive) {
    const victim = nextPlayers[selectedId];
    eliminatedName = victim.displayName;
    nextPlayers[selectedId] = {
      ...victim,
      isAlive: false,
    };
    nextEliminations.push({
      playerId: victim.playerId,
      displayName: victim.displayName,
      role: victim.role,
      faction: victim.faction,
      cause: 'VILLAGE_VOTE',
      roundNumber: state.roundNumber,
    });
    nextEvents.push({
      id: makeId('pub'),
      type: 'PLAYER_ELIMINATED',
      phase: 'EXECUTION',
      roundNumber: state.roundNumber,
      message: `${victim.displayName} was eliminated by the Village vote.`,
      timestamp: now.toISOString(),
      metadata: { playerId: victim.playerId, cause: 'VILLAGE_VOTE' },
    });
  } else {
    nextEvents.push({
      id: makeId('pub'),
      type: 'NO_ELIMINATION',
      phase: 'EXECUTION',
      roundNumber: state.roundNumber,
      message: wasTie
        ? 'The vote ended in a tie. No one was eliminated.'
        : 'No consensus was reached. No one was eliminated.',
      timestamp: now.toISOString(),
    });
  }

  const summary: VoteRoundSummary = {
    roundNumber: state.roundNumber,
    eliminatedPlayerId: selectedId,
    eliminatedPlayerName: eliminatedName,
    wasTie,
    tally,
    votes: voteRecords,
  };

  return {
    ...state,
    phase: 'EXECUTION',
    phaseStartedAt: now.toISOString(),
    phaseEndsAt: addSeconds(now, EXECUTION_DURATION_SEC),
    players: nextPlayers,
    eliminations: nextEliminations,
    publicEvents: nextEvents,
    votes: {},
    voteHistory: [...state.voteHistory, summary],
  };
}

export function submitNightActionInState(
  mode: GameMode,
  playerId: string,
  actionType: ActionType,
  targetPlayerId: string | null,
  idempotencyKey: string,
  state: InternalGameState,
  now: Date = new Date()
): { state: InternalGameState; duplicate: boolean; error?: string } {
  if (state.processedIdempotencyKeys.includes(idempotencyKey)) {
    return { state, duplicate: true };
  }

  if (
    state.phase === 'DAWN' &&
    actionType === 'HUNTER_RETALIATE' &&
    state.pendingHunterId === playerId
  ) {
    const validation = mode.validateAction(playerId, actionType, targetPlayerId, state);
    if (!validation.valid) {
      return { state, duplicate: false, error: validation.error };
    }
    const nextState = mode.resolveHunterAction(playerId, targetPlayerId, state, now);
    return {
      duplicate: false,
      state: {
        ...nextState,
        processedIdempotencyKeys: [
          ...nextState.processedIdempotencyKeys.slice(-200),
          idempotencyKey,
        ],
      },
    };
  }

  const validation = mode.validateAction(playerId, actionType, targetPlayerId, state);
  if (!validation.valid) {
    return { state, duplicate: false, error: validation.error };
  }

  const actionKey = `${playerId}:${actionType}`;
  const submitted: SubmittedAction = {
    id: makeId('act'),
    playerId,
    actionType,
    targetPlayerId,
    roundNumber: state.roundNumber,
    idempotencyKey,
    submittedAt: now.toISOString(),
  };

  return {
    duplicate: false,
    state: {
      ...state,
      nightActions: {
        ...state.nightActions,
        [actionKey]: submitted,
      },
      processedIdempotencyKeys: [
        ...state.processedIdempotencyKeys.slice(-200),
        idempotencyKey,
      ],
    },
  };
}

/** Seconds the village lingers on the outcome of a night or a vote. */
export const DAWN_DURATION_SEC = 9;
export const EXECUTION_DURATION_SEC = 9;

/** What a dead player has become, or null while spirits have no part to play. */
export function spiritOf(
  state: InternalGameState,
  playerId: string
): SpiritId | null {
  const p = state.players[playerId];
  if (!state.rules?.spirits || !p || p.isAlive) return null;
  return p.faction === 'WITCH' ? 'demon' : 'angel';
}

/** Everything in a game that is safe to show to anybody. */
export function buildSpectatorProjection(
  state: InternalGameState,
  now: Date = new Date()
): SpectatorGameView {
  const isGameOver = state.phase === 'GAME_OVER';
  const players: PublicPlayerView[] = state.playerOrder.map((id) => {
    const p = state.players[id];
    const pub: PublicPlayerView = {
      playerId: p.playerId,
      displayName: p.displayName,
      avatar: p.avatar,
      isAlive: p.isAlive,
      isConnected: p.isConnected,
      isHost: p.isHost,
    };
    if (isGameOver || (state.rules?.revealOnDeath && !p.isAlive)) {
      pub.revealedRole = p.role;
      pub.revealedFaction = p.faction;
    }
    return pub;
  });

  return {
    gameId: state.gameId,
    roomCode: state.roomCode,
    modeId: state.modeId,
    modeVersion: state.modeVersion,
    phase: state.phase,
    roundNumber: state.roundNumber,
    phaseEndsAt: state.phaseEndsAt,
    serverTime: now.toISOString(),
    communicationPreference: state.communicationPreference,
    scene: state.settings.scene ?? 'VILLAGE',
    votedPlayerIds: state.phase === 'VOTING' ? Object.keys(state.votes) : [],
    openVotes:
      state.phase === 'VOTING' && state.rules?.openVotes
        ? Object.fromEntries(Object.values(state.votes).map((v) => [v.voterId, v.targetId]))
        : null,
    revoteCandidates: state.phase === 'VOTING' ? (state.revoteCandidates ?? null) : null,
    hasSpirits: Boolean(state.rules?.spirits),
    players,
    self: null,
    publicEvents: [...state.publicEvents],
    voteHistory: [...state.voteHistory],
    result: isGameOver ? state.result : null,
  };
}

export function buildPlayerProjection(
  playerId: string,
  state: InternalGameState,
  availableActions: AvailableAction[],
  now: Date = new Date()
): PlayerGameView {
  const self = state.players[playerId];
  if (!self) {
    throw new Error(`Player ${playerId} not found in game ${state.gameId}`);
  }

  // Witches know their fellow Witches. Villagers NEVER learn Witch identities until GAME_OVER.
  const fellowWitchIds =
    self.faction === 'WITCH'
      ? state.playerOrder.filter(
          (id) => id !== playerId && state.players[id]?.faction === 'WITCH'
        )
      : [];

  const currentVote = state.votes[playerId];

  // Coven members see one another's current choice so they can agree on a victim.
  const covenTargets: Record<string, string | null> = {};
  if (state.phase === 'NIGHT') {
    for (const id of fellowWitchIds) {
      if (!state.players[id].isAlive) continue;
      covenTargets[id] = state.nightActions[`${id}:WITCH_KILL`]?.targetPlayerId ?? null;
    }
  }

  // The dead see only the dead of their own side.
  const spirit = spiritOf(state, playerId);
  const spiritTargets: Record<string, string | null> = {};
  if (spirit) {
    const act = spirit === 'angel' ? 'ANGEL_BLESS' : 'DEMON_HAUNT';
    for (const id of state.playerOrder) {
      if (id === playerId || spiritOf(state, id) !== spirit) continue;
      spiritTargets[id] = state.nightActions[`${id}:${act}`]?.targetPlayerId ?? null;
    }
  }

  return {
    ...buildSpectatorProjection(state, now),
    self: {
      playerId: self.playerId,
      displayName: self.displayName,
      isAlive: self.isAlive,
      role: self.role,
      faction: self.faction,
      fellowWitchIds,
      covenTargets,
      privateResults: [...self.privateResults],
      availableActions: availableActions.map((a) => ({
        ...a,
        hasSubmitted: Boolean(state.nightActions[`${playerId}:${a.actionType}`]),
      })),
      canVote: state.phase === 'VOTING' && self.isAlive,
      currentVoteTargetId: currentVote ? currentVote.targetId : undefined,
      hasSubmittedHunterShot: self.hasUsedHunterShot,
      spirit,
      spiritTargets,
      isHaunted: self.isAlive && state.hauntedId === playerId,
    },
  };
}
