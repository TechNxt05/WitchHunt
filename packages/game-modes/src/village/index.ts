import {
  DAWN_DURATION_SEC,
  addSeconds,
  buildPlayerProjection,
  checkFactionVictory,
  getLivingPlayers,
  makeId,
  resolvePluralityTarget,
  resolveVotingPhase,
  secureShuffle,
  type GameInput,
  type GameMode,
  type InternalGameState,
  type InternalPlayerState,
  type RoleAssignment,
  type ValidationResult,
} from '@witches/game-core';
import type {
  ActionType,
  AvailableAction,
  PlayerGameView,
  RoleId,
} from '@witches/shared-types';
import { GAME_MODE_CATALOG } from '../catalog.js';
import { ROLES } from '../roles.js';

export function getDefaultVillageWitchCount(playerCount: number): number {
  if (playerCount <= 7) return 1;
  if (playerCount <= 10) return 2;
  return 3;
}

export class VillageMode implements GameMode {
  readonly id = 'village' as const;
  readonly name = 'The Village';
  readonly version = '1.0.0';
  readonly metadata = GAME_MODE_CATALOG.find((m) => m.id === 'village')!;
  readonly roles = {
    villager: ROLES.villager,
    witch: ROLES.witch,
  } as Record<RoleId, (typeof ROLES)[RoleId]>;

  validatePlayerCount(count: number): boolean {
    return count >= 6 && count <= 12;
  }

  assignRoles(input: GameInput): RoleAssignment[] {
    const count = input.players.length;
    if (!this.validatePlayerCount(count)) {
      throw new Error(`The Village requires 6–12 players (received ${count}).`);
    }

    const customWitches = input.settings.customRoleCounts?.witch;
    let witchCount =
      typeof customWitches === 'number' &&
      customWitches >= 1 &&
      customWitches < Math.ceil(count / 2)
        ? customWitches
        : getDefaultVillageWitchCount(count);

    if (witchCount >= count - witchCount) {
      witchCount = getDefaultVillageWitchCount(count);
    }

    const shuffledPlayers = secureShuffle(input.players);
    return shuffledPlayers.map((p, idx) => {
      const isWitch = idx < witchCount;
      return {
        playerId: p.playerId,
        role: isWitch ? 'witch' : 'villager',
        faction: isWitch ? 'WITCH' : 'VILLAGE',
      };
    });
  }

  createInitialState(input: GameInput): InternalGameState {
    const now = input.now ?? new Date();
    const assignments = this.assignRoles(input);
    const assignmentMap = new Map(assignments.map((a) => [a.playerId, a]));

    const players: Record<string, InternalPlayerState> = {};
    const playerOrder: string[] = [];

    for (const p of input.players) {
      const assigned = assignmentMap.get(p.playerId)!;
      playerOrder.push(p.playerId);
      players[p.playerId] = {
        playerId: p.playerId,
        displayName: p.displayName,
        avatar: p.avatar,
        isHost: p.isHost,
        isConnected: p.isConnected,
        isAlive: true,
        role: assigned.role,
        faction: assigned.faction,
        privateResults: [],
        abilityUses: {},
      };
    }

    return {
      gameId: input.gameId,
      roomCode: input.roomCode,
      modeId: this.id,
      modeVersion: this.version,
      phase: 'NIGHT',
      roundNumber: 1,
      phaseStartedAt: now.toISOString(),
      phaseEndsAt: addSeconds(now, input.settings.nightDurationSec),
      startedAt: now.toISOString(),
      communicationPreference: input.settings.communicationPreference,
      settings: input.settings,
      players,
      playerOrder,
      nightActions: {},
      processedIdempotencyKeys: [],
      votes: {},
      voteHistory: [],
      publicEvents: [
        {
          id: makeId('pub'),
          type: 'GAME_STARTED',
          phase: 'NIGHT',
          roundNumber: 1,
          message: 'Night 1 falls over the village. Everyone closes their eyes.',
          timestamp: now.toISOString(),
        },
      ],
      eliminations: [],
      pendingHunterId: null,
      result: null,
    };
  }

  getAvailableActions(playerId: string, state: InternalGameState): AvailableAction[] {
    if (state.phase !== 'NIGHT') return [];
    const player = state.players[playerId];
    if (!player || !player.isAlive || player.role !== 'witch') return [];

    const existing = state.nightActions[`${playerId}:WITCH_KILL`];
    const eligibleTargetIds = getLivingPlayers(state)
      .filter((p) => p.playerId !== playerId && p.faction !== 'WITCH')
      .map((p) => p.playerId);

    return [
      {
        actionType: 'WITCH_KILL',
        label: 'Select Victim',
        description:
          'Choose a living villager to eliminate tonight. Majority/plurality of Witch votes decides.',
        eligibleTargetIds,
        canSkip: false,
        remainingUses: null,
        alreadySubmittedTargetId: existing ? existing.targetPlayerId : null,
      },
    ];
  }

  validateAction(
    playerId: string,
    actionType: ActionType,
    targetPlayerId: string | null,
    state: InternalGameState
  ): ValidationResult {
    if (state.phase !== 'NIGHT') {
      return { valid: false, error: 'Actions can only be submitted during NIGHT.' };
    }
    if (actionType !== 'WITCH_KILL') {
      return { valid: false, error: 'Action not supported in The Village.' };
    }
    const player = state.players[playerId];
    if (!player || !player.isAlive) {
      return { valid: false, error: 'Only living players can act.' };
    }
    if (player.role !== 'witch') {
      return { valid: false, error: 'Only Witches can perform a night kill.' };
    }
    if (!targetPlayerId) {
      return { valid: false, error: 'You must select a living target.' };
    }
    if (targetPlayerId === playerId) {
      return { valid: false, error: 'Witches cannot target themselves.' };
    }
    const target = state.players[targetPlayerId];
    if (!target || !target.isAlive) {
      return { valid: false, error: 'Target must be alive.' };
    }
    if (target.faction === 'WITCH') {
      return { valid: false, error: 'Witches cannot target fellow Witches.' };
    }
    if (state.phaseEndsAt && Date.now() > new Date(state.phaseEndsAt).getTime()) {
      return { valid: false, error: 'Night action deadline has passed.' };
    }
    return { valid: true };
  }

  resolveNight(state: InternalGameState, now: Date = new Date()): InternalGameState {
    const livingWitches = getLivingPlayers(state).filter((p) => p.role === 'witch');
    const witchTargets = livingWitches
      .map((w) => state.nightActions[`${w.playerId}:WITCH_KILL`]?.targetPlayerId ?? null)
      .filter((t): t is string => t !== null);

    const { selectedId } = resolvePluralityTarget(witchTargets);

    const nextPlayers = { ...state.players };
    const nextEliminations = [...state.eliminations];
    const nextEvents = [...state.publicEvents];

    if (selectedId && nextPlayers[selectedId]?.isAlive) {
      const victim = nextPlayers[selectedId];
      nextPlayers[selectedId] = { ...victim, isAlive: false };
      nextEliminations.push({
        playerId: victim.playerId,
        displayName: victim.displayName,
        role: victim.role,
        faction: victim.faction,
        cause: 'WITCH_KILL',
        roundNumber: state.roundNumber,
      });
      nextEvents.push({
        id: makeId('pub'),
        type: 'DAWN_DEATH',
        phase: 'DAWN',
        roundNumber: state.roundNumber,
        message: `Dawn breaks. ${victim.displayName} was found lifeless in the village square.`,
        timestamp: now.toISOString(),
        metadata: { playerId: victim.playerId },
      });
    } else {
      nextEvents.push({
        id: makeId('pub'),
        type: 'DAWN_PEACEFUL',
        phase: 'DAWN',
        roundNumber: state.roundNumber,
        message: 'Dawn breaks peacefully. No one was killed during the night.',
        timestamp: now.toISOString(),
      });
    }

    const nextState: InternalGameState = {
      ...state,
      phase: 'DAWN',
      phaseStartedAt: now.toISOString(),
      phaseEndsAt: addSeconds(now, DAWN_DURATION_SEC),
      players: nextPlayers,
      eliminations: nextEliminations,
      publicEvents: nextEvents,
      nightActions: {},
    };

    const victory = this.checkVictory(nextState, now);
    if (victory) {
      return {
        ...nextState,
        phase: 'GAME_OVER',
        phaseEndsAt: null,
        result: victory,
        publicEvents: [
          ...nextState.publicEvents,
          {
            id: makeId('pub'),
            type: 'GAME_OVER',
            phase: 'GAME_OVER',
            roundNumber: nextState.roundNumber,
            message: victory.reason,
            timestamp: now.toISOString(),
          },
        ],
      };
    }

    return nextState;
  }

  resolveHunterAction(
    _playerId: string,
    _targetPlayerId: string | null,
    state: InternalGameState
  ): InternalGameState {
    return state;
  }

  advancePhase(state: InternalGameState, now: Date = new Date()): InternalGameState {
    if (state.phase === 'GAME_OVER') return state;

    switch (state.phase) {
      case 'NIGHT':
        return this.resolveNight(state, now);

      case 'DAWN':
        return {
          ...state,
          phase: 'DISCUSSION',
          phaseStartedAt: now.toISOString(),
          phaseEndsAt: addSeconds(now, state.settings.discussionDurationSec),
          publicEvents: [
            ...state.publicEvents,
            {
              id: makeId('pub'),
              type: 'DISCUSSION_STARTED',
              phase: 'DISCUSSION',
              roundNumber: state.roundNumber,
              message: `Day ${state.roundNumber} discussion has begun.`,
              timestamp: now.toISOString(),
            },
          ],
        };

      case 'DISCUSSION':
        return {
          ...state,
          phase: 'VOTING',
          phaseStartedAt: now.toISOString(),
          phaseEndsAt: addSeconds(now, state.settings.votingDurationSec),
          votes: {},
          publicEvents: [
            ...state.publicEvents,
            {
              id: makeId('pub'),
              type: 'VOTING_STARTED',
              phase: 'VOTING',
              roundNumber: state.roundNumber,
              message: 'Voting is now open. Choose wisely.',
              timestamp: now.toISOString(),
            },
          ],
        };

      case 'VOTING': {
        const afterVote = resolveVotingPhase(state, now);
        const victory = this.checkVictory(afterVote, now);
        if (victory) {
          return {
            ...afterVote,
            phase: 'GAME_OVER',
            phaseEndsAt: null,
            result: victory,
            publicEvents: [
              ...afterVote.publicEvents,
              {
                id: makeId('pub'),
                type: 'GAME_OVER',
                phase: 'GAME_OVER',
                roundNumber: afterVote.roundNumber,
                message: victory.reason,
                timestamp: now.toISOString(),
              },
            ],
          };
        }
        return afterVote;
      }

      case 'EXECUTION': {
        const nextRound = state.roundNumber + 1;
        return {
          ...state,
          phase: 'NIGHT',
          roundNumber: nextRound,
          phaseStartedAt: now.toISOString(),
          phaseEndsAt: addSeconds(now, state.settings.nightDurationSec),
          nightActions: {},
          publicEvents: [
            ...state.publicEvents,
            {
              id: makeId('pub'),
              type: 'NIGHT_STARTED',
              phase: 'NIGHT',
              roundNumber: nextRound,
              message: `Night ${nextRound} descends on the village.`,
              timestamp: now.toISOString(),
            },
          ],
        };
      }

      default:
        return state;
    }
  }

  checkVictory(state: InternalGameState, now: Date = new Date()) {
    return checkFactionVictory(state, now);
  }

  projectPlayerState(
    playerId: string,
    state: InternalGameState,
    now: Date = new Date()
  ): PlayerGameView {
    return buildPlayerProjection(
      playerId,
      state,
      this.getAvailableActions(playerId, state),
      now
    );
  }
}
