import crypto from 'node:crypto';
import {
  applyVoteSubmission,
  buildSpectatorProjection,
  getLivingPlayers,
  spiritOf,
  submitNightActionInState,
  validateVoteSubmission,
  type InternalGameState,
} from '@witches/game-core';
import { getGameMode } from '@witches/game-modes';
import type {
  ActionType,
  ChatChannel,
  ChatMessageView,
  GameView,
  PlayerGameView,
  SpectatorGameView,
} from '@witches/shared-types';
import { KeyedMutex } from '../../lib/keyed-mutex.js';
import type { DataStore } from '../../persistence/store.js';

function deadChannel(state: InternalGameState, playerId: string): ChatChannel {
  const spirit = spiritOf(state, playerId);
  return spirit === 'angel' ? 'ANGEL' : spirit === 'demon' ? 'DEMON' : 'AFTERLIFE';
}

export type PhaseUpdateCallback = (state: InternalGameState) => void;

export class GameService {
  private activeTimers = new Map<string, NodeJS.Timeout>();
  private onPhaseUpdate?: PhaseUpdateCallback;

  constructor(
    private store: DataStore,
    private locks: KeyedMutex = new KeyedMutex()
  ) {}

  /** Finalizing also resets the room, so it needs the room's lock too. */
  private finalize(state: InternalGameState): Promise<void> {
    return this.locks.run(`room:${state.roomCode}`, () => this.store.finalizeGame(state));
  }

  private stopTimer(gameId: string) {
    clearTimeout(this.activeTimers.get(gameId));
    this.activeTimers.delete(gameId);
  }

  setPhaseUpdateCallback(cb: PhaseUpdateCallback) {
    this.onPhaseUpdate = cb;
  }

  async recoverActiveGames(): Promise<InternalGameState[]> {
    const activeGames = await this.store.listActiveGames();
    const recovered: InternalGameState[] = [];
    const now = new Date();

    for (let state of activeGames) {
      const mode = getGameMode(state.modeId);
      // Safely advance any phases whose deadlines expired while server was down
      let safety = 0;
      while (
        state.phase !== 'GAME_OVER' &&
        state.phaseEndsAt &&
        now.getTime() >= new Date(state.phaseEndsAt).getTime() &&
        safety < 10
      ) {
        safety++;
        state = mode.advancePhase(state, new Date(state.phaseEndsAt));
        await this.store.saveGameSnapshot(state, 'RECOVERED_PHASE_ADVANCE', {
          phase: state.phase,
          roundNumber: state.roundNumber,
        });
      }

      if (state.phase === 'GAME_OVER') {
        await this.finalize(state);
      } else {
        this.schedulePhaseTimer(state);
      }
      recovered.push(state);
    }

    return recovered;
  }

  clearAllTimers() {
    for (const timer of this.activeTimers.values()) {
      clearTimeout(timer);
    }
    this.activeTimers.clear();
  }

  private schedulePhaseTimer(state: InternalGameState, retryMs = 0) {
    this.stopTimer(state.gameId);

    if (state.phase === 'GAME_OVER' || !state.phaseEndsAt) {
      return;
    }

    const delayMs = Math.max(
      retryMs || 250,
      new Date(state.phaseEndsAt).getTime() - Date.now()
    );

    const timer = setTimeout(() => {
      this.handlePhaseTimeout(state.gameId, state.phaseEndsAt).catch((err) => {
        // A brief database outage must not freeze or crash the match: try again.
        this.store.recordServerError(
          `Phase timer for ${state.gameId}: ${err instanceof Error ? err.message : err}`
        );
        this.schedulePhaseTimer(state, Math.min(30_000, (retryMs || 1_000) * 2));
      });
    }, delayMs);
    timer.unref?.();
    this.activeTimers.set(state.gameId, timer);
  }

  /**
   * `expectedDeadline` lets a timer that lost the race against a final vote or
   * action recognise that its phase is already over.
   */
  handlePhaseTimeout(
    gameId: string,
    expectedDeadline?: string | null
  ): Promise<InternalGameState | null> {
    return this.locks.run(`game:${gameId}`, () =>
      this.advanceExpiredPhase(gameId, expectedDeadline)
    );
  }

  private async advanceExpiredPhase(
    gameId: string,
    expectedDeadline?: string | null
  ): Promise<InternalGameState | null> {
    const state = await this.store.getGameState(gameId);
    if (!state || state.phase === 'GAME_OVER') return state;
    if (expectedDeadline !== undefined && state.phaseEndsAt !== expectedDeadline) {
      return state;
    }

    const mode = getGameMode(state.modeId);
    const nextState = mode.advancePhase(state, new Date());

    if (nextState.phase === 'GAME_OVER') {
      await this.finalize(nextState);
    } else {
      await this.store.saveGameSnapshot(nextState, 'PHASE_CHANGED', {
        phase: nextState.phase,
        roundNumber: nextState.roundNumber,
      });
      this.schedulePhaseTimer(nextState);
    }

    this.onPhaseUpdate?.(nextState);
    return nextState;
  }

  startGame(roomCode: string, actorId: string): Promise<InternalGameState> {
    return this.locks.run(`room:${roomCode.toUpperCase()}`, () =>
      this.startGameInRoom(roomCode, actorId)
    );
  }

  private async startGameInRoom(
    roomCode: string,
    actorId: string
  ): Promise<InternalGameState> {
    const room = await this.store.getRoomByCode(roomCode.toUpperCase());
    if (!room) throw new Error('Room not found.');
    if (room.status !== 'LOBBY') {
      throw new Error('Room is already in a game.');
    }

    const actor = room.members.find((m) => m.playerId === actorId);
    if (!actor || !actor.isHost) {
      throw new Error('Only the host can start the game.');
    }

    const players = room.members.filter((m) => !m.isSpectator);
    const mode = getGameMode(room.settings.modeId);
    if (!mode.validatePlayerCount(players.length)) {
      throw new Error(
        `${mode.name} requires ${mode.metadata.minPlayers}–${mode.metadata.maxPlayers} players (currently ${players.length}).`
      );
    }

    const problem = mode.setupProblem?.(room.settings, players.length);
    if (problem) throw new Error(problem);

    const unready = players.filter((p) => !p.isHost && !p.isReady);
    if (unready.length > 0) {
      throw new Error('All players must be ready before starting.');
    }

    const gameId = `gm_${crypto.randomUUID()}`;
    const state = mode.createInitialState({
      gameId,
      roomCode: room.code,
      players: players.map((p) => ({
        playerId: p.playerId,
        displayName: p.displayName,
        avatar: p.avatar,
        isHost: p.isHost,
        isConnected: p.isConnected,
      })),
      settings: room.settings,
      now: new Date(),
    });

    room.status = 'IN_GAME';
    room.activeGameId = gameId;

    await this.store.createGame(room, state);
    this.schedulePhaseTimer(state);
    return state;
  }

  submitAction(
    gameId: string,
    playerId: string,
    actionType: ActionType,
    targetPlayerId: string | null,
    idempotencyKey: string
  ): Promise<{ state: InternalGameState; duplicate: boolean; advanced: boolean }> {
    return this.locks.run(`game:${gameId}`, () =>
      this.applyAction(gameId, playerId, actionType, targetPlayerId, idempotencyKey)
    );
  }

  private async applyAction(
    gameId: string,
    playerId: string,
    actionType: ActionType,
    targetPlayerId: string | null,
    idempotencyKey: string
  ): Promise<{ state: InternalGameState; duplicate: boolean; advanced: boolean }> {
    const state = await this.store.getGameState(gameId);
    if (!state) throw new Error('Game not found.');

    const mode = getGameMode(state.modeId);
    const res = submitNightActionInState(
      mode,
      playerId,
      actionType,
      targetPlayerId,
      idempotencyKey,
      state,
      new Date()
    );

    if (res.error) {
      throw new Error(res.error);
    }
    if (res.duplicate) {
      return { state: res.state, duplicate: true, advanced: false };
    }

    await this.store.recordGameAction(
      gameId,
      playerId,
      state.roundNumber,
      actionType,
      targetPlayerId,
      idempotencyKey
    );

    let finalState = res.state;

    // If Hunter just resolved retaliation and game is over, finalize immediately
    if (finalState.phase === 'GAME_OVER') {
      await this.finalize(finalState);
      this.stopTimer(gameId);
      this.onPhaseUpdate?.(finalState);
      return { state: finalState, duplicate: false, advanced: true };
    }

    // Check if everyone, alive or dead, with available night actions have submitted
    if (finalState.phase === 'NIGHT' && this.areAllNightActionsSubmitted(finalState)) {
      finalState = mode.advancePhase(finalState, new Date());
      if (finalState.phase === 'GAME_OVER') {
        await this.finalize(finalState);
        this.stopTimer(gameId);
      } else {
        await this.store.saveGameSnapshot(finalState, 'NIGHT_RESOLVED', {
          roundNumber: finalState.roundNumber,
        });
        this.schedulePhaseTimer(finalState);
      }
      this.onPhaseUpdate?.(finalState);
      return { state: finalState, duplicate: false, advanced: true };
    }

    await this.store.saveGameSnapshot(finalState, 'ACTION_SUBMITTED', {
      playerId,
      actionType,
      roundNumber: finalState.roundNumber,
    });
    const hunterResolved = actionType === 'HUNTER_RETALIATE';
    if (hunterResolved) {
      this.schedulePhaseTimer(finalState);
      this.onPhaseUpdate?.(finalState);
    }
    return { state: finalState, duplicate: false, advanced: hunterResolved };
  }

  private areAllNightActionsSubmitted(state: InternalGameState): boolean {
    const mode = getGameMode(state.modeId);
    for (const id of state.playerOrder) {
      const actions = mode.getAvailableActions(id, state);
      for (const act of actions) {
        const key = `${id}:${act.actionType}`;
        if (!state.nightActions[key]) {
          return false;
        }
      }
    }
    return true;
  }

  submitVote(
    gameId: string,
    voterId: string,
    targetPlayerId: string | null,
    idempotencyKey: string
  ): Promise<{ state: InternalGameState; duplicate: boolean; advanced: boolean }> {
    return this.locks.run(`game:${gameId}`, () =>
      this.applyVote(gameId, voterId, targetPlayerId, idempotencyKey)
    );
  }

  private async applyVote(
    gameId: string,
    voterId: string,
    targetPlayerId: string | null,
    idempotencyKey: string
  ): Promise<{ state: InternalGameState; duplicate: boolean; advanced: boolean }> {
    const state = await this.store.getGameState(gameId);
    if (!state) throw new Error('Game not found.');

    const validation = validateVoteSubmission(voterId, targetPlayerId, state);
    if (!validation.valid) {
      throw new Error(validation.error);
    }

    const res = applyVoteSubmission(
      voterId,
      targetPlayerId,
      idempotencyKey,
      state,
      new Date()
    );
    if (res.duplicate) {
      return { state: res.state, duplicate: true, advanced: false };
    }

    await this.store.recordVote(
      gameId,
      state.roundNumber,
      voterId,
      targetPlayerId,
      idempotencyKey
    );

    let finalState = res.state;
    const livingCount = getLivingPlayers(finalState).length;
    const voteCount = Object.keys(finalState.votes).length;

    if (voteCount >= livingCount) {
      const mode = getGameMode(finalState.modeId);
      finalState = mode.advancePhase(finalState, new Date());
      if (finalState.phase === 'GAME_OVER') {
        await this.finalize(finalState);
        this.stopTimer(gameId);
      } else {
        await this.store.saveGameSnapshot(finalState, 'VOTE_RESOLVED', {
          roundNumber: finalState.roundNumber,
        });
        this.schedulePhaseTimer(finalState);
      }
      this.onPhaseUpdate?.(finalState);
      return { state: finalState, duplicate: false, advanced: true };
    }

    await this.store.saveGameSnapshot(finalState, 'VOTE_SUBMITTED', {
      voterId,
      roundNumber: finalState.roundNumber,
    });
    return { state: finalState, duplicate: false, advanced: false };
  }

  setPlayerConnection(
    gameId: string,
    playerId: string,
    isConnected: boolean
  ): Promise<{ state: InternalGameState; changed: boolean } | null> {
    return this.locks.run(`game:${gameId}`, () =>
      this.applyConnection(gameId, playerId, isConnected)
    );
  }

  private async applyConnection(
    gameId: string,
    playerId: string,
    isConnected: boolean
  ): Promise<{ state: InternalGameState; changed: boolean } | null> {
    const state = await this.store.getGameState(gameId);
    if (!state || !state.players[playerId]) return null;
    if (
      state.phase === 'GAME_OVER' ||
      state.players[playerId].isConnected === isConnected
    ) {
      return { state, changed: false };
    }

    const nextState: InternalGameState = {
      ...state,
      players: {
        ...state.players,
        [playerId]: {
          ...state.players[playerId],
          isConnected,
        },
      },
    };
    await this.store.saveGameSnapshot(nextState, 'PLAYER_CONNECTION', {
      playerId,
      isConnected,
    });
    return { state: nextState, changed: true };
  }

  async sendChatMessage(
    gameId: string,
    playerId: string,
    channel: ChatChannel,
    content: string
  ): Promise<{ message: ChatMessageView; recipientIds: string[] }> {
    const state = await this.store.getGameState(gameId);
    if (!state) throw new Error('Game not found.');

    const player = state.players[playerId];
    if (!player) throw new Error('You are not a player in this game.');

    if (channel === 'PUBLIC') {
      if (state.communicationPreference !== 'INTEGRATED_TEXT') {
        throw new Error('Public text chat is disabled for this room.');
      }
      if (!player.isAlive) {
        throw new Error('Eliminated players cannot speak in public chat.');
      }
      if (state.phase !== 'DISCUSSION' && state.phase !== 'VOTING' && state.phase !== 'DAWN') {
        throw new Error('Public chat is only open during the day.');
      }
      const message = await this.store.addChatMessage(
        gameId,
        'PUBLIC',
        playerId,
        player.displayName,
        content
      );
      return { message, recipientIds: state.playerOrder };
    }

    if (channel === 'WITCH') {
      if (player.faction !== 'WITCH' || !player.isAlive) {
        throw new Error('Only living Witches may use Witch chat.');
      }
      if (state.phase !== 'NIGHT') {
        throw new Error('Witch chat is only open during the night.');
      }
      const message = await this.store.addChatMessage(
        gameId,
        'WITCH',
        playerId,
        player.displayName,
        content
      );
      const witchIds = state.playerOrder.filter(
        (id) => state.players[id]?.faction === 'WITCH'
      );
      return { message, recipientIds: witchIds };
    }

    // The dead. With spirits each side has its own room, because Demons know who
    // the Witches are; otherwise everyone who fell shares one.
    if (player.isAlive) {
      throw new Error('Only eliminated players can write to the dead.');
    }
    if (channel !== deadChannel(state, playerId)) {
      throw new Error('That is not your side of the grave.');
    }
    const message = await this.store.addChatMessage(
      gameId,
      channel,
      playerId,
      player.displayName,
      content
    );
    const recipientIds = state.playerOrder.filter(
      (id) => !state.players[id].isAlive && deadChannel(state, id) === channel
    );
    return { message, recipientIds };
  }

  async getAuthorizedChatHistory(
    gameId: string,
    playerId: string
  ): Promise<ChatMessageView[]> {
    const state = await this.store.getGameState(gameId);
    if (!state) return [];
    const player = state.players[playerId];
    // Callers have already established that a non-player is a seated spectator.
    if (!player) return this.store.getChatMessages(gameId, ['PUBLIC']);

    const channels: ChatChannel[] = ['PUBLIC'];
    if (player.faction === 'WITCH') channels.push('WITCH');
    if (!player.isAlive) channels.push(deadChannel(state, playerId));

    return this.store.getChatMessages(gameId, channels);
  }

  projectForPlayer(state: InternalGameState, playerId: string): PlayerGameView {
    const mode = getGameMode(state.modeId);
    return mode.projectPlayerState(playerId, state, new Date());
  }

  projectForSpectator(state: InternalGameState): SpectatorGameView {
    return buildSpectatorProjection(state, new Date());
  }

  /** Players get their own view; seated spectators the public one; others nothing. */
  async getView(gameId: string, userId: string): Promise<GameView | null> {
    const state = await this.store.getGameState(gameId);
    if (!state) return null;
    if (state.players[userId]) return this.projectForPlayer(state, userId);
    const room = await this.store.getRoomByCode(state.roomCode);
    const isSpectator = room?.members.some(
      (m) => m.playerId === userId && m.isSpectator
    );
    return isSpectator ? this.projectForSpectator(state) : null;
  }
}
