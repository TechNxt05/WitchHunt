import type { InternalGameState } from '@witches/game-core';
import type { RoomView } from '@witches/shared-types';
import {
  chatSendSchema,
  joinRoomSchema,
  kickPlayerSchema,
  lockRoomSchema,
  readyToggleSchema,
  roomCodeSchema,
  startGameSchema,
  submitActionSchema,
  submitVoteSchema,
  transferHostSchema,
  updateRoomSettingsSchema,
} from '@witches/validation';
import type { Server, Socket } from 'socket.io';
import { verifySessionToken } from '../modules/auth/session.js';
import { RateWindow } from '../lib/rate-window.js';
import type { GameService } from '../modules/games/game-service.js';
import type { RoomService } from '../modules/rooms/room-service.js';
import type { DataStore } from '../persistence/store.js';

interface AuthedSocket extends Socket {
  data: {
    userId: string;
    roomCode?: string;
    gameId?: string;
  };
}

function parseCookies(cookieHeader?: string): Record<string, string> {
  if (!cookieHeader) return {};
  const result: Record<string, string> = {};
  for (const part of cookieHeader.split(';')) {
    const [k, ...rest] = part.trim().split('=');
    if (k) result[k] = decodeURIComponent(rest.join('='));
  }
  return result;
}

export interface AbsenceGrace {
  /** How long a lobby waits for a missing host before choosing another. */
  hostMs: number;
  /** How long a lobby keeps the seat of a member who went away. */
  memberMs: number;
}

export function registerSocketHandlers(
  io: Server,
  store: DataStore,
  roomService: RoomService,
  gameService: GameService,
  grace: AbsenceGrace = { hostMs: 20_000, memberMs: 90_000 }
) {
  const emitRoomUpdated = (room: RoomView) => {
    io.to(`room:${room.code}`).emit('room:updated', room);
  };

  /** Sends everyone their own projection: players privately, spectators the public one. */
  const emitGameState = (
    state: InternalGameState,
    event: 'game:started' | 'game:phase-changed' | 'game:state-updated'
  ) => {
    const spectators = io.to(`spectators:${state.gameId}`);
    spectators.emit(event, gameService.projectForSpectator(state));
    for (const pid of state.playerOrder) {
      const view = gameService.projectForPlayer(state, pid);
      io.to(`player:${pid}`).emit(event, view);
      if (event === 'game:phase-changed' && state.phase === 'GAME_OVER') {
        io.to(`player:${pid}`).emit('game:finished', view);
      }
    }
  };

  const absenceTimers = new Map<string, NodeJS.Timeout[]>();
  const absenceKey = (code: string, userId: string) => `${code}:${userId}`;

  const cancelAbsence = (code: string, userId: string) => {
    for (const t of absenceTimers.get(absenceKey(code, userId)) ?? []) clearTimeout(t);
    absenceTimers.delete(absenceKey(code, userId));
  };

  const watchAbsence = (code: string, userId: string) => {
    cancelAbsence(code, userId);
    const after = (ms: number, act: () => Promise<RoomView | null>) => {
      const timer = setTimeout(() => {
        act()
          .then((room) => room && emitRoomUpdated(room))
          .catch((err) => store.recordServerError(`Absence check: ${err}`));
      }, ms);
      timer.unref?.();
      return timer;
    };
    absenceTimers.set(absenceKey(code, userId), [
      after(grace.hostMs, () => roomService.replaceAbsentHost(code, userId)),
      after(grace.memberMs, () => {
        absenceTimers.delete(absenceKey(code, userId));
        return roomService.dropAbsentMember(code, userId);
      }),
    ]);
  };

  gameService.setPhaseUpdateCallback((state) => {
    emitGameState(state, 'game:phase-changed');
    if (state.phase !== 'GAME_OVER') return;
    // The room is a lobby again. Refresh it, and start the clock on anyone who left.
    store
      .getRoomByCode(state.roomCode)
      .then((room) => {
        if (!room) return;
        emitRoomUpdated(room);
        for (const m of room.members) {
          if (!m.isConnected) watchAbsence(room.code, m.playerId);
        }
      })
      .catch((err) => store.recordServerError(`Room refresh: ${err}`));
  });

  const socketsOf = (userId: string) =>
    [...(io.sockets.adapter.rooms.get(`player:${userId}`) ?? [])]
      .map((id) => io.sockets.sockets.get(id) as AuthedSocket | undefined)
      .filter((s): s is AuthedSocket => Boolean(s));

  io.use(async (socket, next) => {
    try {
      const cookies = parseCookies(socket.handshake.headers.cookie);
      const token =
        (typeof socket.handshake.auth?.token === 'string'
          ? socket.handshake.auth.token
          : null) ?? cookies['witches_session'];

      if (!token) {
        return next(new Error('Authentication required'));
      }
      const payload = verifySessionToken(token);
      if (!payload) {
        return next(new Error('Invalid session token'));
      }
      const player = await store.getPlayerById(payload.userId);
      if (!player) {
        return next(new Error('Session user not found'));
      }
      socket.data.userId = player.userId;
      return next();
    } catch {
      return next(new Error('Socket authentication failed'));
    }
  });

  io.on('connection', (rawSocket) => {
    const socket = rawSocket as AuthedSocket;
    const userId = socket.data.userId;
    socket.join(`player:${userId}`);

    const sendError = (message: string) => {
      socket.emit('server:error', { message });
    };

    const chatLimit = new RateWindow(6, 8_000);
    const eventLimit = new RateWindow(60, 10_000);
    socket.use((_packet, next) => {
      if (eventLimit.allow()) return next();
      sendError('Too many requests. Wait a moment and try again.');
    });

    const enterRoom = (code: string) => {
      const previous = socket.data.roomCode;
      if (previous && previous !== code) {
        socket.leave(`room:${previous}`);
        roomService
          .setConnectionStatus(previous, userId, false)
          .then((room) => {
            if (!room) return;
            emitRoomUpdated(room);
            if (room.status === 'LOBBY') watchAbsence(previous, userId);
          })
          .catch((err) => store.recordServerError(`Leaving ${previous}: ${err}`));
      }
      socket.data.roomCode = code;
      socket.join(`room:${code}`);
      cancelAbsence(code, userId);
    };

    /** Marks a player present, or seats this socket among a game's spectators. */
    const enterGame = async (gameId: string) => {
      socket.data.gameId = gameId;
      const res = await gameService.setPlayerConnection(gameId, userId, true);
      if (!res) socket.join(`spectators:${gameId}`);
      else if (res.changed) emitGameState(res.state, 'game:state-updated');
    };

    socket.on('player:heartbeat', () => {
      socket.emit('player:heartbeat-ack', { serverTime: new Date().toISOString() });
    });

    socket.on('room:join', async (raw) => {
      try {
        const parsed = joinRoomSchema.safeParse(raw);
        if (!parsed.success) {
          return sendError(parsed.error.issues[0]?.message ?? 'Invalid join payload');
        }
        const player = await store.getPlayerById(userId);
        if (!player) return sendError('Player not found.');

        const room = await roomService.joinRoom(
          parsed.data.roomCode,
          player,
          parsed.data.asSpectator
        );
        enterRoom(room.code);

        if (room.activeGameId) {
          const view = await gameService.getView(room.activeGameId, userId);
          if (view) {
            await enterGame(room.activeGameId);
            socket.emit('player:reconnected', view);
          }
        }

        emitRoomUpdated(room);
      } catch (err) {
        sendError(err instanceof Error ? err.message : 'Failed to join room.');
      }
    });

    socket.on('room:leave', async (raw) => {
      try {
        const parsed = roomCodeSchema.safeParse(raw?.roomCode);
        if (!parsed.success) return sendError('Invalid room code.');
        const room = await roomService.leaveRoom(parsed.data, userId);
        cancelAbsence(parsed.data, userId);
        for (const s of socketsOf(userId)) {
          s.leave(`room:${parsed.data}`);
          if (s.data.roomCode === parsed.data) s.data.roomCode = undefined;
          if (s.data.gameId) s.leave(`spectators:${s.data.gameId}`);
        }
        if (room) emitRoomUpdated(room);
        if (socket.data.gameId) {
          const res = await gameService.setPlayerConnection(
            socket.data.gameId,
            userId,
            false
          );
          socket.data.gameId = undefined;
          if (res?.changed) emitGameState(res.state, 'game:state-updated');
        }
      } catch (err) {
        sendError(err instanceof Error ? err.message : 'Failed to leave room.');
      }
    });

    socket.on('room:ready', async (raw) => {
      try {
        const parsed = readyToggleSchema.safeParse(raw);
        if (!parsed.success) return sendError('Invalid ready payload.');
        const room = await roomService.toggleReady(
          parsed.data.roomCode,
          userId,
          parsed.data.isReady
        );
        emitRoomUpdated(room);
      } catch (err) {
        sendError(err instanceof Error ? err.message : 'Failed to update ready state.');
      }
    });

    socket.on('room:update-settings', async (raw) => {
      try {
        const parsed = updateRoomSettingsSchema.safeParse(raw);
        if (!parsed.success) {
          return sendError(parsed.error.issues[0]?.message ?? 'Invalid settings.');
        }
        const room = await roomService.updateSettings(
          parsed.data.roomCode,
          userId,
          parsed.data.settings
        );
        emitRoomUpdated(room);
      } catch (err) {
        sendError(err instanceof Error ? err.message : 'Failed to update settings.');
      }
    });

    socket.on('room:kick', async (raw) => {
      try {
        const parsed = kickPlayerSchema.safeParse(raw);
        if (!parsed.success) return sendError('Invalid kick payload.');
        const room = await roomService.kickPlayer(
          parsed.data.roomCode,
          userId,
          parsed.data.targetPlayerId
        );
        cancelAbsence(room.code, parsed.data.targetPlayerId);
        for (const s of socketsOf(parsed.data.targetPlayerId)) {
          if (s.data.roomCode !== room.code) continue;
          s.emit('room:kicked', { roomCode: room.code });
          s.leave(`room:${room.code}`);
          s.data.roomCode = undefined;
        }
        emitRoomUpdated(room);
      } catch (err) {
        sendError(err instanceof Error ? err.message : 'Failed to kick player.');
      }
    });

    socket.on('room:transfer-host', async (raw) => {
      try {
        const parsed = transferHostSchema.safeParse(raw);
        if (!parsed.success) return sendError('Invalid transfer host payload.');
        const room = await roomService.transferHost(
          parsed.data.roomCode,
          userId,
          parsed.data.targetPlayerId
        );
        emitRoomUpdated(room);
      } catch (err) {
        sendError(err instanceof Error ? err.message : 'Failed to transfer host.');
      }
    });

    socket.on('room:lock', async (raw) => {
      try {
        const parsed = lockRoomSchema.safeParse(raw);
        if (!parsed.success) return sendError('Invalid lock payload.');
        const room = await roomService.lockRoom(
          parsed.data.roomCode,
          userId,
          parsed.data.isLocked
        );
        emitRoomUpdated(room);
      } catch (err) {
        sendError(err instanceof Error ? err.message : 'Failed to lock room.');
      }
    });

    socket.on('game:start', async (raw) => {
      try {
        const parsed = startGameSchema.safeParse(raw);
        if (!parsed.success) return sendError('Invalid start game payload.');
        const state = await gameService.startGame(parsed.data.roomCode, userId);

        const room = await store.getRoomByCode(parsed.data.roomCode);
        if (room) emitRoomUpdated(room);

        // Lobby spectators move to the game with everyone else.
        for (const m of room?.members ?? []) {
          for (const s of socketsOf(m.playerId)) {
            if (s.data.roomCode !== state.roomCode) continue;
            s.data.gameId = state.gameId;
            if (m.isSpectator) s.join(`spectators:${state.gameId}`);
          }
        }
        emitGameState(state, 'game:started');
      } catch (err) {
        sendError(err instanceof Error ? err.message : 'Failed to start game.');
      }
    });

    socket.on('game:request-state', async (raw) => {
      try {
        const gameId = typeof raw?.gameId === 'string' ? raw.gameId : '';
        if (!gameId) return sendError('gameId is required.');
        const view = await gameService.getView(gameId, userId);
        if (!view) {
          socket.emit('game:unavailable', { gameId });
          return;
        }
        enterRoom(view.roomCode);
        await enterGame(gameId);
        const room = await roomService.setConnectionStatus(view.roomCode, userId, true);
        if (room) emitRoomUpdated(room);
        const chatHistory = await gameService.getAuthorizedChatHistory(gameId, userId);
        socket.emit('game:state-sync', { game: view, chatHistory });
      } catch (err) {
        sendError(err instanceof Error ? err.message : 'Failed to load game state.');
      }
    });

    socket.on('game:submit-action', async (raw) => {
      try {
        const parsed = submitActionSchema.safeParse(raw);
        if (!parsed.success) {
          return sendError(parsed.error.issues[0]?.message ?? 'Invalid action.');
        }
        const { state, duplicate, advanced } = await gameService.submitAction(
          parsed.data.gameId,
          userId,
          parsed.data.actionType,
          parsed.data.targetPlayerId,
          parsed.data.idempotencyKey
        );
        if (!duplicate) {
          const view = gameService.projectForPlayer(state, userId);
          socket.emit('game:action-result', {
            ok: true,
            actionType: parsed.data.actionType,
            targetPlayerId: parsed.data.targetPlayerId,
            game: view,
          });
          if (parsed.data.actionType === 'WITCH_KILL' && !advanced) {
            // Only the coven hears about it; a wider update would out the Witches.
            for (const id of view.self.fellowWitchIds) {
              io.to(`player:${id}`).emit(
                'game:state-updated',
                gameService.projectForPlayer(state, id)
              );
            }
          }
        }
      } catch (err) {
        sendError(err instanceof Error ? err.message : 'Failed to submit action.');
      }
    });

    socket.on('game:submit-vote', async (raw) => {
      try {
        const parsed = submitVoteSchema.safeParse(raw);
        if (!parsed.success) {
          return sendError(parsed.error.issues[0]?.message ?? 'Invalid vote.');
        }
        const { state, duplicate, advanced } = await gameService.submitVote(
          parsed.data.gameId,
          userId,
          parsed.data.targetPlayerId,
          parsed.data.idempotencyKey
        );
        if (!duplicate) {
          const view = gameService.projectForPlayer(state, userId);
          socket.emit('game:vote-update', {
            ok: true,
            targetPlayerId: parsed.data.targetPlayerId,
            game: view,
          });
          if (!advanced) emitGameState(state, 'game:state-updated');
        }
      } catch (err) {
        sendError(err instanceof Error ? err.message : 'Failed to submit vote.');
      }
    });

    socket.on('chat:send', async (raw) => {
      if (!chatLimit.allow()) {
        return sendError('You are sending messages too quickly. Wait a few seconds.');
      }
      try {
        const parsed = chatSendSchema.safeParse(raw);
        if (!parsed.success) {
          return sendError(parsed.error.issues[0]?.message ?? 'Invalid chat message.');
        }
        const { message, recipientIds } = await gameService.sendChatMessage(
          parsed.data.gameId,
          userId,
          parsed.data.channel,
          parsed.data.content
        );
        for (const rid of recipientIds) {
          io.to(`player:${rid}`).emit('chat:message', message);
        }
        if (message.channel === 'PUBLIC') {
          io.to(`spectators:${parsed.data.gameId}`).emit('chat:message', message);
        }
      } catch (err) {
        sendError(err instanceof Error ? err.message : 'Failed to send chat message.');
      }
    });

    socket.on('disconnect', async () => {
      const { roomCode, gameId } = socket.data;
      // Another open tab in the same place keeps the player present.
      const others = socketsOf(userId).filter((s) => s.id !== socket.id);
      try {
        if (roomCode && !others.some((s) => s.data.roomCode === roomCode)) {
          const room = await roomService.setConnectionStatus(roomCode, userId, false);
          if (room) {
            emitRoomUpdated(room);
            if (room.status === 'LOBBY') watchAbsence(roomCode, userId);
          }
        }
        if (gameId && !others.some((s) => s.data.gameId === gameId)) {
          const res = await gameService.setPlayerConnection(gameId, userId, false);
          if (res?.changed) emitGameState(res.state, 'game:state-updated');
        }
      } catch (err) {
        store.recordServerError(`Disconnect cleanup: ${err}`);
      }
    });
  });
}
