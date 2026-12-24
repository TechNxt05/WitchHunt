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

export function getDefaultCovenRoles(playerCount: number): RoleId[] {
  const normalWitches = playerCount >= 14 ? 3 : playerCount >= 11 ? 2 : 1;
  const roles: RoleId[] = ['hex-witch'];
  for (let i = 0; i < normalWitches; i++) roles.push('witch');
  roles.push('seer', 'warden', 'hunter', 'tracker');
  while (roles.length < playerCount) {
    roles.push('villager');
  }
  return roles;
}

export class CovenMode implements GameMode {
  readonly id = 'coven' as const;
  readonly name = 'The Coven';
  readonly version = '1.0.0';
  readonly metadata = GAME_MODE_CATALOG.find((m) => m.id === 'coven')!;
  readonly roles = {
    villager: ROLES.villager,
    witch: ROLES.witch,
    'hex-witch': ROLES['hex-witch'],
    seer: ROLES.seer,
    warden: ROLES.warden,
    hunter: ROLES.hunter,
    tracker: ROLES.tracker,
  } as Record<RoleId, (typeof ROLES)[RoleId]>;

  validatePlayerCount(count: number): boolean {
    return count >= 9 && count <= 16;
  }

  assignRoles(input: GameInput): RoleAssignment[] {
    const count = input.players.length;
    if (!this.validatePlayerCount(count)) {
      throw new Error(`The Coven requires 9–16 players (received ${count}).`);
    }

    const rolePool = secureShuffle(getDefaultCovenRoles(count));
    const shuffledPlayers = secureShuffle(input.players);

    return shuffledPlayers.map((p, idx) => {
      const role = rolePool[idx];
      const faction =
        role === 'witch' || role === 'hex-witch' ? 'WITCH' : 'VILLAGE';
      return {
        playerId: p.playerId,
        role,
        faction,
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
        hasUsedHunterShot: false,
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
          message:
            'Night 1 descends upon the Coven. Shadows stir and wards are raised.',
          timestamp: now.toISOString(),
        },
      ],
      eliminations: [],
      pendingHunterId: null,
      result: null,
    };
  }

  getAvailableActions(playerId: string, state: InternalGameState): AvailableAction[] {
    const player = state.players[playerId];
    if (!player) return [];

    // Hunter retaliation during DAWN
    if (
      state.phase === 'DAWN' &&
      state.pendingHunterId === playerId &&
      player.role === 'hunter' &&
      !player.hasUsedHunterShot
    ) {
      return [
        {
          actionType: 'HUNTER_RETALIATE',
          label: 'Hunter Retaliation',
          description:
            'You were slain by the Witches! Choose one living player to take down with you, or skip.',
          eligibleTargetIds: getLivingPlayers(state).map((p) => p.playerId),
          canSkip: true,
          remainingUses: 1,
          alreadySubmittedTargetId: null,
        },
      ];
    }

    if (state.phase !== 'NIGHT' || !player.isAlive) return [];

    const living = getLivingPlayers(state);
    const actions: AvailableAction[] = [];

    if (player.role === 'witch' || player.role === 'hex-witch') {
      const existingKill = state.nightActions[`${playerId}:WITCH_KILL`];
      actions.push({
        actionType: 'WITCH_KILL',
        label: 'Select Victim',
        description: 'Vote with your coven to eliminate one living villager.',
        eligibleTargetIds: living
          .filter((p) => p.playerId !== playerId && p.faction !== 'WITCH')
          .map((p) => p.playerId),
        canSkip: false,
        remainingUses: null,
        alreadySubmittedTargetId: existingKill ? existingKill.targetPlayerId : null,
      });
    }

    if (player.role === 'hex-witch') {
      const used = player.abilityUses.HEX_WITCH_BLOCK ?? 0;
      if (used < 1) {
        const existingHex = state.nightActions[`${playerId}:HEX_WITCH_BLOCK`];
        actions.push({
          actionType: 'HEX_WITCH_BLOCK',
          label: 'Hex Investigation (1x)',
          description:
            'Once per game, block one villager’s investigative ability for tonight.',
          eligibleTargetIds: living
            .filter((p) => p.faction !== 'WITCH')
            .map((p) => p.playerId),
          canSkip: true,
          remainingUses: 1 - used,
          alreadySubmittedTargetId: existingHex ? existingHex.targetPlayerId : null,
        });
      }
    }

    if (player.role === 'seer') {
      const existing = state.nightActions[`${playerId}:SEER_INVESTIGATE`];
      actions.push({
        actionType: 'SEER_INVESTIGATE',
        label: 'Divine Faction',
        description: 'Peer into one living player’s true faction (Village or Witch).',
        eligibleTargetIds: living
          .filter((p) => p.playerId !== playerId)
          .map((p) => p.playerId),
        canSkip: true,
        remainingUses: null,
        alreadySubmittedTargetId: existing ? existing.targetPlayerId : null,
      });
    }

    if (player.role === 'warden') {
      const existing = state.nightActions[`${playerId}:WARDEN_PROTECT`];
      actions.push({
        actionType: 'WARDEN_PROTECT',
        label: 'Ward Player',
        description:
          'Protect one living player from the Witch kill. Cannot protect yourself or the same player twice in a row.',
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
      });
    }

    if (player.role === 'tracker') {
      const used = player.abilityUses.TRACKER_WATCH ?? 0;
      if (used < 1) {
        const existing = state.nightActions[`${playerId}:TRACKER_WATCH`];
        actions.push({
          actionType: 'TRACKER_WATCH',
          label: 'Track Footprints (1x)',
          description:
            'Once per game, watch a living player to see if they performed a night action.',
          eligibleTargetIds: living
            .filter((p) => p.playerId !== playerId)
            .map((p) => p.playerId),
          canSkip: true,
          remainingUses: 1 - used,
          alreadySubmittedTargetId: existing ? existing.targetPlayerId : null,
        });
      }
    }

    return actions;
  }

  validateAction(
    playerId: string,
    actionType: ActionType,
    targetPlayerId: string | null,
    state: InternalGameState
  ): ValidationResult {
    const player = state.players[playerId];
    if (!player) {
      return { valid: false, error: 'Player is not part of this game.' };
    }

    if (actionType === 'HUNTER_RETALIATE') {
      if (state.phase !== 'DAWN' || state.pendingHunterId !== playerId) {
        return { valid: false, error: 'Hunter retaliation is not currently active.' };
      }
      if (player.role !== 'hunter' || player.hasUsedHunterShot) {
        return { valid: false, error: 'Hunter retaliation is unavailable.' };
      }
      if (targetPlayerId === null) return { valid: true };
      const target = state.players[targetPlayerId];
      if (!target || !target.isAlive) {
        return { valid: false, error: 'Target must be a living player.' };
      }
      return { valid: true };
    }

    if (state.phase !== 'NIGHT') {
      return { valid: false, error: 'Night actions require the NIGHT phase.' };
    }
    if (state.phaseEndsAt && Date.now() > new Date(state.phaseEndsAt).getTime()) {
      return { valid: false, error: 'Night action deadline has passed.' };
    }
    if (!player.isAlive) {
      return { valid: false, error: 'Only living players can act.' };
    }

    if (actionType === 'WITCH_KILL') {
      if (player.faction !== 'WITCH') {
        return { valid: false, error: 'Only Witch faction members can vote to kill.' };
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

    if (actionType === 'HEX_WITCH_BLOCK') {
      if (player.role !== 'hex-witch') {
        return { valid: false, error: 'Only the Hex Witch can cast a hex.' };
      }
      if ((player.abilityUses.HEX_WITCH_BLOCK ?? 0) >= 1) {
        return { valid: false, error: 'Hex Witch ability has already been used.' };
      }
      if (targetPlayerId === null) return { valid: true };
      const target = state.players[targetPlayerId];
      if (!target || !target.isAlive) {
        return { valid: false, error: 'Target must be alive.' };
      }
      if (target.faction === 'WITCH') {
        return { valid: false, error: 'Cannot block your own faction’s actions.' };
      }
      return { valid: true };
    }

    if (actionType === 'SEER_INVESTIGATE') {
      if (player.role !== 'seer') {
        return { valid: false, error: 'Only the Seer can investigate.' };
      }
      if (targetPlayerId === null) return { valid: true };
      if (targetPlayerId === playerId) {
        return { valid: false, error: 'Cannot investigate yourself.' };
      }
      const target = state.players[targetPlayerId];
      if (!target || !target.isAlive) {
        return { valid: false, error: 'Target must be alive.' };
      }
      return { valid: true };
    }

    if (actionType === 'WARDEN_PROTECT') {
      if (player.role !== 'warden') {
        return { valid: false, error: 'Only the Warden can protect.' };
      }
      if (targetPlayerId === null) return { valid: true };
      if (targetPlayerId === playerId) {
        return { valid: false, error: 'Cannot protect yourself.' };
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

    if (actionType === 'TRACKER_WATCH') {
      if (player.role !== 'tracker') {
        return { valid: false, error: 'Only the Tracker can watch players.' };
      }
      if ((player.abilityUses.TRACKER_WATCH ?? 0) >= 1) {
        return { valid: false, error: 'Tracker ability has already been used.' };
      }
      if (targetPlayerId === null) return { valid: true };
      if (targetPlayerId === playerId) {
        return { valid: false, error: 'Cannot track yourself.' };
      }
      const target = state.players[targetPlayerId];
      if (!target || !target.isAlive) {
        return { valid: false, error: 'Target must be alive.' };
      }
      return { valid: true };
    }

    return { valid: false, error: 'Unsupported action in The Coven.' };
  }

  resolveNight(state: InternalGameState, now: Date = new Date()): InternalGameState {
    const nextPlayers: Record<string, InternalPlayerState> = { ...state.players };
    const nextEliminations = [...state.eliminations];
    const nextEvents = [...state.publicEvents];

    // 1. Resolve Hex Witch block
    const blockedPlayerIds = new Set<string>();
    for (const p of getLivingPlayers(state)) {
      if (p.role === 'hex-witch') {
        const hex = state.nightActions[`${p.playerId}:HEX_WITCH_BLOCK`];
        if (hex?.targetPlayerId && nextPlayers[hex.targetPlayerId]?.isAlive) {
          blockedPlayerIds.add(hex.targetPlayerId);
          nextPlayers[p.playerId] = {
            ...nextPlayers[p.playerId],
            abilityUses: {
              ...nextPlayers[p.playerId].abilityUses,
              HEX_WITCH_BLOCK: (nextPlayers[p.playerId].abilityUses.HEX_WITCH_BLOCK ?? 0) + 1,
            },
          };
        }
      }
    }

    // 2. Resolve Warden protection
    const protectedIds = new Set<string>();
    for (const p of getLivingPlayers(state)) {
      if (p.role === 'warden') {
        const ward = state.nightActions[`${p.playerId}:WARDEN_PROTECT`];
        const targetId = ward?.targetPlayerId ?? null;
        if (targetId && nextPlayers[targetId]?.isAlive) {
          protectedIds.add(targetId);
        }
        nextPlayers[p.playerId] = {
          ...nextPlayers[p.playerId],
          lastProtectedTargetId: targetId,
        };
      }
    }

    // 3. Resolve collective Witch kill
    const livingWitches = getLivingPlayers(state).filter(
      (p) => p.faction === 'WITCH'
    );
    const witchTargets = livingWitches
      .map((w) => state.nightActions[`${w.playerId}:WITCH_KILL`]?.targetPlayerId ?? null)
      .filter((t): t is string => t !== null);
    const { selectedId } = resolvePluralityTarget(witchTargets);

    let pendingHunterId: string | null = null;

    if (selectedId && nextPlayers[selectedId]?.isAlive) {
      if (protectedIds.has(selectedId)) {
        nextEvents.push({
          id: makeId('pub'),
          type: 'DAWN_PEACEFUL',
          phase: 'DAWN',
          roundNumber: state.roundNumber,
          message: 'Dawn breaks. A dark strike was turned aside by the Warden.',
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
          message: `Dawn breaks. ${victim.displayName} was claimed by the Coven.`,
          timestamp: now.toISOString(),
          metadata: { playerId: victim.playerId },
        });
        if (victim.role === 'hunter' && !victim.hasUsedHunterShot) {
          pendingHunterId = victim.playerId;
          nextEvents.push({
            id: makeId('pub'),
            type: 'HUNTER_TRIGGERED',
            phase: 'DAWN',
            roundNumber: state.roundNumber,
            message: `${victim.displayName} was the Hunter and raises their bow for a final shot!`,
            timestamp: now.toISOString(),
          });
        }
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

    // Track which players performed an eligible night action
    const actorsTonight = new Set<string>();
    for (const act of Object.values(state.nightActions)) {
      if (act.targetPlayerId !== null) {
        actorsTonight.add(act.playerId);
      }
    }

    // 4. Generate private results for living Seer & Tracker (respecting Hex Witch block)
    for (const p of Object.values(nextPlayers)) {
      if (!p.isAlive) continue;

      if (p.role === 'seer') {
        const inv = state.nightActions[`${p.playerId}:SEER_INVESTIGATE`];
        if (inv?.targetPlayerId && nextPlayers[inv.targetPlayerId]) {
          if (blockedPlayerIds.has(p.playerId)) {
            nextPlayers[p.playerId] = {
              ...nextPlayers[p.playerId],
              privateResults: [
                ...nextPlayers[p.playerId].privateResults,
                {
                  id: makeId('blk'),
                  nightNumber: state.roundNumber,
                  type: 'BLOCKED',
                  message: `Night ${state.roundNumber}: Your divination was blocked by dark magic.`,
                  createdAt: now.toISOString(),
                },
              ],
            };
          } else {
            const target = nextPlayers[inv.targetPlayerId];
            nextPlayers[p.playerId] = {
              ...nextPlayers[p.playerId],
              privateResults: [
                ...nextPlayers[p.playerId].privateResults,
                {
                  id: makeId('inv'),
                  nightNumber: state.roundNumber,
                  type: 'INVESTIGATION',
                  targetPlayerId: target.playerId,
                  result: target.faction === 'WITCH' ? 'WITCH' : 'VILLAGE',
                  message: `Night ${state.roundNumber} Divination: ${target.displayName} belongs to the ${
                    target.faction === 'WITCH' ? 'WITCH' : 'VILLAGE'
                  } faction.`,
                  createdAt: now.toISOString(),
                },
              ],
            };
          }
        }
      }

      if (p.role === 'tracker') {
        const watch = state.nightActions[`${p.playerId}:TRACKER_WATCH`];
        if (watch?.targetPlayerId && nextPlayers[watch.targetPlayerId]) {
          const target = nextPlayers[watch.targetPlayerId];
          const nextUses = (nextPlayers[p.playerId].abilityUses.TRACKER_WATCH ?? 0) + 1;

          if (blockedPlayerIds.has(p.playerId)) {
            nextPlayers[p.playerId] = {
              ...nextPlayers[p.playerId],
              abilityUses: {
                ...nextPlayers[p.playerId].abilityUses,
                TRACKER_WATCH: nextUses,
              },
              privateResults: [
                ...nextPlayers[p.playerId].privateResults,
                {
                  id: makeId('blk'),
                  nightNumber: state.roundNumber,
                  type: 'BLOCKED',
                  message: `Night ${state.roundNumber}: Your tracking was disrupted by a dark hex.`,
                  createdAt: now.toISOString(),
                },
              ],
            };
          } else {
            const acted = actorsTonight.has(target.playerId);
            nextPlayers[p.playerId] = {
              ...nextPlayers[p.playerId],
              abilityUses: {
                ...nextPlayers[p.playerId].abilityUses,
                TRACKER_WATCH: nextUses,
              },
              privateResults: [
                ...nextPlayers[p.playerId].privateResults,
                {
                  id: makeId('trk'),
                  nightNumber: state.roundNumber,
                  type: 'TRACKER_INFO',
                  targetPlayerId: target.playerId,
                  result: acted ? 'ACTED' : 'DID_NOT_ACT',
                  message: `Night ${state.roundNumber} Tracking: ${target.displayName} ${
                    acted ? 'performed a nighttime action' : 'stayed inactive all night'
                  }.`,
                  createdAt: now.toISOString(),
                },
              ],
            };
          }
        }
      }
    }

    const nextState: InternalGameState = {
      ...state,
      phase: 'DAWN',
      phaseStartedAt: now.toISOString(),
      phaseEndsAt: addSeconds(now, pendingHunterId ? 25 : DAWN_DURATION_SEC),
      players: nextPlayers,
      eliminations: nextEliminations,
      publicEvents: nextEvents,
      nightActions: {},
      pendingHunterId,
    };

    if (!pendingHunterId) {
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
    }

    return nextState;
  }

  resolveHunterAction(
    playerId: string,
    targetPlayerId: string | null,
    state: InternalGameState,
    now: Date = new Date()
  ): InternalGameState {
    if (state.pendingHunterId !== playerId) return state;

    const nextPlayers = { ...state.players };
    const nextEliminations = [...state.eliminations];
    const nextEvents = [...state.publicEvents];

    nextPlayers[playerId] = {
      ...nextPlayers[playerId],
      hasUsedHunterShot: true,
    };

    if (targetPlayerId && nextPlayers[targetPlayerId]?.isAlive) {
      const victim = nextPlayers[targetPlayerId];
      nextPlayers[targetPlayerId] = { ...victim, isAlive: false };
      nextEliminations.push({
        playerId: victim.playerId,
        displayName: victim.displayName,
        role: victim.role,
        faction: victim.faction,
        cause: 'HUNTER_RETALIATION',
        roundNumber: state.roundNumber,
      });
      nextEvents.push({
        id: makeId('pub'),
        type: 'HUNTER_SHOT',
        phase: 'DAWN',
        roundNumber: state.roundNumber,
        message: `With their dying breath, the Hunter struck down ${victim.displayName}!`,
        timestamp: now.toISOString(),
        metadata: { playerId: victim.playerId },
      });
    } else {
      nextEvents.push({
        id: makeId('pub'),
        type: 'HUNTER_SKIPPED',
        phase: 'DAWN',
        roundNumber: state.roundNumber,
        message: 'The Hunter held their fire.',
        timestamp: now.toISOString(),
      });
    }

    const nextState: InternalGameState = {
      ...state,
      players: nextPlayers,
      eliminations: nextEliminations,
      publicEvents: nextEvents,
      pendingHunterId: null,
      phaseEndsAt: addSeconds(now, 4),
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

  advancePhase(state: InternalGameState, now: Date = new Date()): InternalGameState {
    if (state.phase === 'GAME_OVER') return state;

    switch (state.phase) {
      case 'NIGHT':
        return this.resolveNight(state, now);

      case 'DAWN': {
        // If hunter timed out without shooting, clear pendingHunterId & check victory
        let baseState = state;
        if (state.pendingHunterId) {
          baseState = this.resolveHunterAction(
            state.pendingHunterId,
            null,
            state,
            now
          );
          if (baseState.phase === 'GAME_OVER') return baseState;
        }
        return {
          ...baseState,
          phase: 'DISCUSSION',
          phaseStartedAt: now.toISOString(),
          phaseEndsAt: addSeconds(now, baseState.settings.discussionDurationSec),
          publicEvents: [
            ...baseState.publicEvents,
            {
              id: makeId('pub'),
              type: 'DISCUSSION_STARTED',
              phase: 'DISCUSSION',
              roundNumber: baseState.roundNumber,
              message: `Day ${baseState.roundNumber} discussion has begun.`,
              timestamp: now.toISOString(),
            },
          ],
        };
      }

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
              message: `Night ${nextRound} descends upon the Coven.`,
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
