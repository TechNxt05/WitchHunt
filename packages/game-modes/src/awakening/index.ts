import {
  DAWN_DURATION_SEC,
  addSeconds,
  buildPlayerProjection,
  checkFactionVictory,
  getLivingPlayers,
  makeId,
  resolvePluralityTarget,
  resolveVotingPhase,
  secureRandomInt,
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

export function getDefaultAwakeningRoles(playerCount: number): RoleId[] {
  const witchCount = playerCount >= 15 ? 4 : playerCount >= 11 ? 3 : 2;
  const roles: RoleId[] = [];
  for (let i = 0; i < witchCount; i++) roles.push('witch');
  roles.push('priest', 'guardian', 'oracle');
  while (roles.length < playerCount) {
    roles.push('villager');
  }
  return roles;
}

export class AwakeningMode implements GameMode {
  readonly id = 'awakening' as const;
  readonly name = 'The Awakening';
  readonly version = '1.0.0';
  readonly metadata = GAME_MODE_CATALOG.find((m) => m.id === 'awakening')!;
  readonly roles = {
    villager: ROLES.villager,
    witch: ROLES.witch,
    priest: ROLES.priest,
    guardian: ROLES.guardian,
    oracle: ROLES.oracle,
  } as Record<RoleId, (typeof ROLES)[RoleId]>;

  validatePlayerCount(count: number): boolean {
    return count >= 7 && count <= 16;
  }

  assignRoles(input: GameInput): RoleAssignment[] {
    const count = input.players.length;
    if (!this.validatePlayerCount(count)) {
      throw new Error(`The Awakening requires 7–16 players (received ${count}).`);
    }

    const rolePool = secureShuffle(getDefaultAwakeningRoles(count));
    const shuffledPlayers = secureShuffle(input.players);

    return shuffledPlayers.map((p, idx) => {
      const role = rolePool[idx];
      return {
        playerId: p.playerId,
        role,
        faction: role === 'witch' ? 'WITCH' : 'VILLAGE',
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
        lastProtectedTargetId: null,
      };
    }

    // Generate Oracle's bounded initial prophecy
    const oraclePlayer = Object.values(players).find((p) => p.role === 'oracle');
    if (oraclePlayer) {
      const witches = Object.values(players).filter((p) => p.faction === 'WITCH');
      const otherVillagers = Object.values(players).filter(
        (p) => p.faction === 'VILLAGE' && p.playerId !== oraclePlayer.playerId
      );
      if (witches.length > 0 && otherVillagers.length > 0) {
        const chosenWitch = witches[secureRandomInt(0, witches.length)];
        const chosenVillager =
          otherVillagers[secureRandomInt(0, otherVillagers.length)];
        const pair = secureShuffle([chosenWitch, chosenVillager]);
        oraclePlayer.privateResults.push({
          id: makeId('ora'),
          nightNumber: 0,
          type: 'ORACLE_INFO',
          message: `Prophetic Omen: You sense dark magic surrounding either ${pair[0].displayName} or ${pair[1].displayName}. At least one of them is a Witch.`,
          createdAt: now.toISOString(),
        });
      }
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
          message:
            'Night 1 falls over the village. Awakened roles prepare their powers.',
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
    if (!player || !player.isAlive) return [];

    const living = getLivingPlayers(state);

    if (player.role === 'witch') {
      const existing = state.nightActions[`${playerId}:WITCH_KILL`];
      return [
        {
          actionType: 'WITCH_KILL',
          label: 'Select Victim',
          description: 'Vote with your fellow Witches to eliminate a living villager.',
          eligibleTargetIds: living
            .filter((p) => p.playerId !== playerId && p.faction !== 'WITCH')
            .map((p) => p.playerId),
          canSkip: false,
          remainingUses: null,
          alreadySubmittedTargetId: existing ? existing.targetPlayerId : null,
        },
      ];
    }

    if (player.role === 'priest') {
      const existing = state.nightActions[`${playerId}:PRIEST_INVESTIGATE`];
      return [
        {
          actionType: 'PRIEST_INVESTIGATE',
          label: 'Investigate Player',
          description: 'Sense whether one living player is a Witch or Not Witch.',
          eligibleTargetIds: living
            .filter((p) => p.playerId !== playerId)
            .map((p) => p.playerId),
          canSkip: true,
          remainingUses: null,
          alreadySubmittedTargetId: existing ? existing.targetPlayerId : null,
        },
      ];
    }

    if (player.role === 'guardian') {
      const existing = state.nightActions[`${playerId}:GUARDIAN_PROTECT`];
      return [
        {
          actionType: 'GUARDIAN_PROTECT',
          label: 'Protect Player',
          description:
            'Shield one living player from the Witch kill. Cannot protect yourself or the same player twice in a row.',
          eligibleTargetIds: living
            .filter(
              (p) =>
                p.playerId !== playerId &&
                p.playerId !== player.lastProtectedTargetId
            )
            .map((p) => p.playerId),
          canSkip: true,
          remainingUses: null,
          alreadySubmittedTargetId: existing ? existing.targetPlayerId : null,
        },
      ];
    }

    return [];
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
    if (state.phaseEndsAt && Date.now() > new Date(state.phaseEndsAt).getTime()) {
      return { valid: false, error: 'Night action deadline has passed.' };
    }
    const player = state.players[playerId];
    if (!player || !player.isAlive) {
      return { valid: false, error: 'Only living players can act.' };
    }

    if (actionType === 'WITCH_KILL') {
      if (player.role !== 'witch') {
        return { valid: false, error: 'Only Witches can perform WITCH_KILL.' };
      }
      if (!targetPlayerId || targetPlayerId === playerId) {
        return { valid: false, error: 'Invalid Witch target.' };
      }
      const target = state.players[targetPlayerId];
      if (!target || !target.isAlive || target.faction === 'WITCH') {
        return { valid: false, error: 'Target must be a living non-Witch.' };
      }
      return { valid: true };
    }

    if (actionType === 'PRIEST_INVESTIGATE') {
      if (player.role !== 'priest') {
        return { valid: false, error: 'Only the Priest can investigate.' };
      }
      if (targetPlayerId === null) return { valid: true };
      if (targetPlayerId === playerId) {
        return { valid: false, error: 'The Priest cannot investigate themselves.' };
      }
      const target = state.players[targetPlayerId];
      if (!target || !target.isAlive) {
        return { valid: false, error: 'Target must be alive.' };
      }
      return { valid: true };
    }

    if (actionType === 'GUARDIAN_PROTECT') {
      if (player.role !== 'guardian') {
        return { valid: false, error: 'Only the Guardian can protect.' };
      }
      if (targetPlayerId === null) return { valid: true };
      if (targetPlayerId === playerId) {
        return { valid: false, error: 'The Guardian cannot protect themselves.' };
      }
      if (targetPlayerId === player.lastProtectedTargetId) {
        return {
          valid: false,
          error: 'Cannot protect the same player on consecutive nights.',
        };
      }
      const target = state.players[targetPlayerId];
      if (!target || !target.isAlive) {
        return { valid: false, error: 'Target must be alive.' };
      }
      return { valid: true };
    }

    return { valid: false, error: 'Unsupported action in The Awakening.' };
  }

  resolveNight(state: InternalGameState, now: Date = new Date()): InternalGameState {
    const nextPlayers: Record<string, InternalPlayerState> = { ...state.players };
    const nextEliminations = [...state.eliminations];
    const nextEvents = [...state.publicEvents];

    // 1. Resolve Guardian protection
    const livingGuardians = getLivingPlayers(state).filter(
      (p) => p.role === 'guardian'
    );
    const protectedIds = new Set<string>();
    for (const g of livingGuardians) {
      const action = state.nightActions[`${g.playerId}:GUARDIAN_PROTECT`];
      const targetId = action?.targetPlayerId ?? null;
      if (targetId && nextPlayers[targetId]?.isAlive) {
        protectedIds.add(targetId);
      }
      nextPlayers[g.playerId] = {
        ...nextPlayers[g.playerId],
        lastProtectedTargetId: targetId,
      };
    }

    // 2. Resolve Witch kill
    const livingWitches = getLivingPlayers(state).filter((p) => p.role === 'witch');
    const witchTargets = livingWitches
      .map((w) => state.nightActions[`${w.playerId}:WITCH_KILL`]?.targetPlayerId ?? null)
      .filter((t): t is string => t !== null);
    const { selectedId } = resolvePluralityTarget(witchTargets);

    // 3. Apply deaths (unless protected)
    if (selectedId && nextPlayers[selectedId]?.isAlive) {
      if (protectedIds.has(selectedId)) {
        nextEvents.push({
          id: makeId('pub'),
          type: 'DAWN_PEACEFUL',
          phase: 'DAWN',
          roundNumber: state.roundNumber,
          message:
            'Dawn breaks. A shadow moved in the night, but no one fell.',
          timestamp: now.toISOString(),
        });
      } else {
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
          message: `Dawn breaks. ${victim.displayName} was claimed by the night.`,
          timestamp: now.toISOString(),
          metadata: { playerId: victim.playerId },
        });
      }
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

    // 4. Generate private investigation results ONLY for living Priests
    for (const p of Object.values(nextPlayers)) {
      if (p.role === 'priest' && p.isAlive) {
        const action = state.nightActions[`${p.playerId}:PRIEST_INVESTIGATE`];
        if (action?.targetPlayerId && nextPlayers[action.targetPlayerId]) {
          const target = nextPlayers[action.targetPlayerId];
          const isWitch = target.faction === 'WITCH';
          nextPlayers[p.playerId] = {
            ...nextPlayers[p.playerId],
            privateResults: [
              ...nextPlayers[p.playerId].privateResults,
              {
                id: makeId('inv'),
                nightNumber: state.roundNumber,
                type: 'INVESTIGATION',
                targetPlayerId: target.playerId,
                result: isWitch ? 'WITCH' : 'NOT_WITCH',
                message: `Night ${state.roundNumber} Investigation: ${target.displayName} is ${
                  isWitch ? 'a WITCH' : 'NOT a Witch'
                }.`,
                createdAt: now.toISOString(),
              },
            ],
          };
        }
      }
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
              message: 'Voting is now open.',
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
              message: `Night ${nextRound} falls over the village.`,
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
