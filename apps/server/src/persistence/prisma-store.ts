import { Prisma, PrismaClient } from '@prisma/client';
import type { InternalGameState } from '@witches/game-core';
import type {
  AdminDashboardView,
  ChatChannel,
  ChatMessageView,
  Faction,
  GameModeId,
  PlayerProfileView,
  RoleId,
  RoomSettings,
  RoomView,
} from '@witches/shared-types';
import { countsTowardsRecord, type DataStore, type StoredPlayer } from './store.js';

export class PrismaStore implements DataStore {
  private prisma: PrismaClient;
  private errors: Array<{ id: string; message: string; timestamp: string }> = [];
  private startedAt = Date.now();

  constructor(
    // The defaults (2 s to connect, 5 s to finish) are too short for a database that is waking up or far away.
    prisma = new PrismaClient({ transactionOptions: { maxWait: 10_000, timeout: 20_000 } })
  ) {
    this.prisma = prisma;
  }

  async checkHealth(): Promise<{ ok: boolean; latencyMs: number }> {
    const start = Date.now();
    try {
      await this.prisma.$queryRaw`SELECT 1`;
      return { ok: true, latencyMs: Date.now() - start };
    } catch {
      return { ok: false, latencyMs: Date.now() - start };
    }
  }

  async createOrUpdateGuest(
    userId: string | null,
    displayName: string,
    avatar: string,
    tokenHash: string,
    expiresAt: Date
  ): Promise<StoredPlayer> {
    if (userId) {
      const existing = await this.prisma.user.findUnique({
        where: { id: userId },
        include: { profile: true },
      });
      if (existing && !existing.deletedAt) {
        await this.prisma.$transaction(async (tx) => {
          await tx.playerProfile.upsert({
            where: { userId },
            update: { displayName, avatar },
            create: { userId, displayName, avatar },
          });
          await tx.guestSession.create({
            data: { userId, tokenHash, expiresAt },
          });
        });
        return {
          userId: existing.id,
          displayName,
          avatar,
          role: existing.role === 'ADMIN' ? 'ADMIN' : 'PLAYER',
          isGuest: existing.isGuest,
        };
      }
    }

    const created = await this.prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          isGuest: true,
          role: 'PLAYER',
          profile: {
            create: { displayName, avatar },
          },
          statistics: {
            create: {},
          },
          guestSession: {
            create: { tokenHash, expiresAt },
          },
        },
        include: { profile: true },
      });
      return user;
    });

    return {
      userId: created.id,
      displayName: created.profile?.displayName ?? displayName,
      avatar: created.profile?.avatar ?? avatar,
      role: 'PLAYER',
      isGuest: true,
    };
  }

  async getPlayerById(userId: string): Promise<StoredPlayer | null> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: { profile: true },
    });
    if (!user || user.deletedAt) return null;
    return {
      userId: user.id,
      displayName: user.profile?.displayName ?? 'Villager',
      avatar: user.profile?.avatar ?? 'moon',
      role: user.role === 'ADMIN' ? 'ADMIN' : 'PLAYER',
      isGuest: user.isGuest,
    };
  }

  async updateProfile(
    userId: string,
    displayName: string,
    avatar: string
  ): Promise<StoredPlayer> {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user || user.deletedAt) throw new Error('Player not found');
    await this.prisma.playerProfile.upsert({
      where: { userId },
      update: { displayName, avatar },
      create: { userId, displayName, avatar },
    });
    return {
      userId,
      displayName,
      avatar,
      role: user.role === 'ADMIN' ? 'ADMIN' : 'PLAYER',
      isGuest: user.isGuest,
    };
  }

  async getPlayerProfileView(userId: string): Promise<PlayerProfileView | null> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: { profile: true, statistics: true },
    });
    if (!user || user.deletedAt) return null;

    const games = await this.prisma.gamePlayer.findMany({
      where: { playerId: userId, game: { status: 'FINISHED' } },
      orderBy: { game: { finishedAt: 'desc' } },
      take: 20,
      include: {
        game: {
          include: {
            result: true,
            assignments: { where: { playerId: userId } },
            _count: { select: { players: true } },
          },
        },
      },
    });

    const modeCounts = (user.statistics?.modeCounts ?? {}) as Record<string, number>;
    let favoriteMode: GameModeId | null = null;
    let bestCount = 0;
    for (const [m, c] of Object.entries(modeCounts)) {
      if (c > bestCount) {
        bestCount = c;
        favoriteMode = m as GameModeId;
      }
    }

    const recentMatches = games
      .filter((gp) => gp.game.result && gp.game.assignments[0])
      .map((gp) => {
        const assign = gp.game.assignments[0];
        const res = gp.game.result!;
        return {
          gameId: gp.gameId,
          modeId: gp.game.modeId as GameModeId,
          role: assign.roleId as RoleId,
          faction: assign.faction as Faction,
          winner: res.winner as Faction,
          won: assign.faction === res.winner,
          playedAt: (gp.game.finishedAt ?? gp.game.startedAt).toISOString(),
          playerCount: gp.game._count.players,
        };
      });

    return {
      playerId: user.id,
      displayName: user.profile?.displayName ?? 'Villager',
      avatar: user.profile?.avatar ?? 'moon',
      isGuest: user.isGuest,
      matchesPlayed: user.statistics?.matchesPlayed ?? 0,
      wins: user.statistics?.wins ?? 0,
      losses: user.statistics?.losses ?? 0,
      villageWins: user.statistics?.villageWins ?? 0,
      villageGames: user.statistics?.villageGames ?? 0,
      witchWins: user.statistics?.witchWins ?? 0,
      witchGames: user.statistics?.witchGames ?? 0,
      favoriteMode,
      recentMatches,
    };
  }

  private mapRoom(dbRoom: {
    id: string;
    code: string;
    status: string;
    isLocked: boolean;
    settingsJson: Prisma.JsonValue;
    activeGameId: string | null;
    createdAt: Date;
    members: Array<{
      playerId: string;
      displayName: string;
      avatar: string;
      isHost: boolean;
      isReady: boolean;
      isConnected: boolean;
      isSpectator: boolean;
      joinedAt: Date;
    }>;
  }): RoomView {
    return {
      id: dbRoom.id,
      code: dbRoom.code,
      status: dbRoom.status as RoomView['status'],
      isLocked: dbRoom.isLocked,
      settings: dbRoom.settingsJson as unknown as RoomSettings,
      activeGameId: dbRoom.activeGameId,
      createdAt: dbRoom.createdAt.toISOString(),
      members: dbRoom.members.map((m) => ({
        playerId: m.playerId,
        displayName: m.displayName,
        avatar: m.avatar,
        isHost: m.isHost,
        isReady: m.isReady,
        isConnected: m.isConnected,
        isSpectator: m.isSpectator,
        joinedAt: m.joinedAt.toISOString(),
      })),
    };
  }

  async createRoom(
    host: StoredPlayer,
    code: string,
    settings: RoomSettings
  ): Promise<RoomView> {
    const room = await this.prisma.room.create({
      data: {
        code,
        hostId: host.userId,
        modeId: settings.modeId,
        settingsJson: settings as unknown as Prisma.InputJsonValue,
        members: {
          create: {
            playerId: host.userId,
            displayName: host.displayName,
            avatar: host.avatar,
            isHost: true,
            isReady: true,
            isConnected: true,
            isSpectator: false,
          },
        },
      },
      include: { members: { orderBy: { joinedAt: 'asc' } } },
    });
    return this.mapRoom(room);
  }

  async getRoomByCode(code: string): Promise<RoomView | null> {
    const room = await this.prisma.room.findUnique({
      where: { code },
      include: { members: { orderBy: { joinedAt: 'asc' } } },
    });
    return room ? this.mapRoom(room) : null;
  }

  async listPublicRooms(): Promise<RoomView[]> {
    const rooms = await this.prisma.room.findMany({
      where: { status: 'LOBBY', isLocked: false },
      include: { members: { orderBy: { joinedAt: 'asc' } } },
      orderBy: { createdAt: 'desc' },
      take: 30,
    });
    return rooms
      .map((r) => this.mapRoom(r))
      .filter((r) => r.settings.isPublic);
  }

  async saveRoom(room: RoomView): Promise<void> {
    const host = room.members.find((m) => m.isHost) ?? room.members[0];
    await this.prisma.$transaction(async (tx) => {
      await tx.room.update({
        where: { code: room.code },
        data: {
          status: room.status,
          isLocked: room.isLocked,
          modeId: room.settings.modeId,
          hostId: host?.playerId ?? '',
          activeGameId: room.activeGameId,
          settingsJson: room.settings as unknown as Prisma.InputJsonValue,
        },
      });
      await tx.roomMember.deleteMany({ where: { roomId: room.id } });
      if (room.members.length > 0) {
        await tx.roomMember.createMany({
          data: room.members.map((m) => ({
            roomId: room.id,
            playerId: m.playerId,
            displayName: m.displayName,
            avatar: m.avatar,
            isHost: m.isHost,
            isReady: m.isReady,
            isConnected: m.isConnected,
            isSpectator: m.isSpectator,
            joinedAt: new Date(m.joinedAt),
          })),
        });
      }
    });
  }

  async deleteRoom(code: string): Promise<void> {
    await this.prisma.room.deleteMany({ where: { code } });
  }

  async createGame(room: RoomView, state: InternalGameState): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await tx.game.create({
        data: {
          id: state.gameId,
          roomId: room.id,
          roomCode: room.code,
          modeId: state.modeId,
          modeVersion: state.modeVersion,
          phase: state.phase,
          roundNumber: state.roundNumber,
          phaseEndsAt: state.phaseEndsAt ? new Date(state.phaseEndsAt) : null,
          snapshotJson: state as unknown as Prisma.InputJsonValue,
          status: 'ACTIVE',
          players: {
            create: state.playerOrder.map((pid) => {
              const p = state.players[pid];
              return {
                playerId: p.playerId,
                displayName: p.displayName,
                avatar: p.avatar,
                isAlive: p.isAlive,
                isConnected: p.isConnected,
              };
            }),
          },
          assignments: {
            create: state.playerOrder.map((pid) => {
              const p = state.players[pid];
              return {
                playerId: p.playerId,
                roleId: p.role,
                faction: p.faction,
              };
            }),
          },
          events: {
            create: {
              type: 'GAME_STARTED',
              phase: state.phase,
              roundNumber: state.roundNumber,
              payloadJson: { modeId: state.modeId },
            },
          },
        },
      });
      await tx.room.update({
        where: { code: room.code },
        data: { status: 'IN_GAME', activeGameId: state.gameId },
      });
    });
  }

  async getGameState(gameId: string): Promise<InternalGameState | null> {
    const game = await this.prisma.game.findUnique({ where: { id: gameId } });
    if (!game) return null;
    return game.snapshotJson as unknown as InternalGameState;
  }

  async saveGameSnapshot(
    state: InternalGameState,
    eventType: string,
    eventPayload: Record<string, unknown>
  ): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await tx.game.update({
        where: { id: state.gameId },
        data: {
          phase: state.phase,
          roundNumber: state.roundNumber,
          phaseEndsAt: state.phaseEndsAt ? new Date(state.phaseEndsAt) : null,
          snapshotJson: state as unknown as Prisma.InputJsonValue,
        },
      });
      await tx.gameEvent.create({
        data: {
          gameId: state.gameId,
          type: eventType,
          phase: state.phase,
          roundNumber: state.roundNumber,
          payloadJson: eventPayload as Prisma.InputJsonValue,
        },
      });
    });
  }

  async listActiveGames(): Promise<InternalGameState[]> {
    const games = await this.prisma.game.findMany({
      where: { status: 'ACTIVE' },
    });
    return games.map((g) => g.snapshotJson as unknown as InternalGameState);
  }

  async recordGameAction(
    gameId: string,
    playerId: string,
    roundNumber: number,
    actionType: string,
    targetPlayerId: string | null,
    idempotencyKey: string
  ): Promise<void> {
    await this.prisma.gameAction.upsert({
      where: { idempotencyKey },
      update: {},
      create: {
        gameId,
        playerId,
        roundNumber,
        actionType,
        targetPlayerId,
        idempotencyKey,
      },
    });
  }

  async recordVote(
    gameId: string,
    roundNumber: number,
    voterId: string,
    targetId: string | null,
    idempotencyKey: string
  ): Promise<void> {
    await this.prisma.vote.upsert({
      where: {
        gameId_roundNumber_voterId: {
          gameId,
          roundNumber,
          voterId,
        },
      },
      update: { targetId, idempotencyKey },
      create: {
        gameId,
        roundNumber,
        voterId,
        targetId,
        idempotencyKey,
      },
    });
  }

  async finalizeGame(state: InternalGameState): Promise<void> {
    if (!state.result) return;
    await this.prisma.$transaction(async (tx) => {
      // Claim the finish first so statistics can only ever be counted once.
      const claimed = await tx.game.updateMany({
        where: { id: state.gameId, status: 'ACTIVE' },
        data: {
          phase: 'GAME_OVER',
          phaseEndsAt: null,
          status: 'FINISHED',
          finishedAt: new Date(),
          snapshotJson: state as unknown as Prisma.InputJsonValue,
        },
      });

      if (claimed.count === 0) return;

      await tx.gameResult.upsert({
        where: { gameId: state.gameId },
        update: {},
        create: {
          gameId: state.gameId,
          winner: state.result!.winner,
          reason: state.result!.reason,
          durationSec: state.result!.durationSec,
          totalNights: state.result!.totalNights,
          summaryJson: state.result as unknown as Prisma.InputJsonValue,
        },
      });

      // One statement per side, never one per player: this transaction has a
      // time limit, and a big game over a slow connection would run past it.
      const players = Object.values(state.players);
      const idsOf = (faction: Faction) => players.filter((p) => p.faction === faction).map((p) => p.playerId);
      if (countsTowardsRecord(state)) {
        const one = { increment: 1 };
        const villageWon = state.result!.winner === 'VILLAGE';
        await tx.playerStatistics.updateMany({
          where: { userId: { in: idsOf('VILLAGE') } },
          data: { matchesPlayed: one, villageGames: one, ...(villageWon ? { wins: one, villageWins: one } : { losses: one }) },
        });
        await tx.playerStatistics.updateMany({
          where: { userId: { in: idsOf('WITCH') } },
          data: { matchesPlayed: one, witchGames: one, ...(villageWon ? { losses: one } : { wins: one, witchWins: one }) },
        });
      }
      await tx.$executeRaw`
        UPDATE "player_statistics"
        SET "modeCounts" = jsonb_set(
          CASE WHEN jsonb_typeof("modeCounts") = 'object' THEN "modeCounts" ELSE '{}'::jsonb END,
          ARRAY[${state.modeId}]::text[],
          to_jsonb(COALESCE(("modeCounts" ->> ${state.modeId}::text)::int, 0) + 1)
        )
        WHERE "userId" IN (${Prisma.join(players.map((p) => p.playerId))})`;

      await tx.room.updateMany({
        where: { code: state.roomCode },
        data: { status: 'LOBBY', activeGameId: null },
      });
      await tx.roomMember.updateMany({
        where: { room: { code: state.roomCode }, isHost: false },
        data: { isReady: false },
      });
    });
  }

  async addChatMessage(
    gameId: string,
    channel: ChatChannel,
    senderId: string,
    senderName: string,
    content: string
  ): Promise<ChatMessageView> {
    const msg = await this.prisma.chatMessage.create({
      data: { gameId, channel, senderId, senderName, content },
    });
    return {
      id: msg.id,
      channel,
      senderId: msg.senderId,
      senderName: msg.senderName,
      content: msg.content,
      createdAt: msg.createdAt.toISOString(),
    };
  }

  async getChatMessages(
    gameId: string,
    channels: ChatChannel[]
  ): Promise<ChatMessageView[]> {
    const rows = await this.prisma.chatMessage.findMany({
      where: { gameId, channel: { in: channels } },
      orderBy: { createdAt: 'asc' },
      take: 150,
    });
    return rows.map((r) => ({
      id: r.id,
      channel: r.channel as ChatMessageView['channel'],
      senderId: r.senderId,
      senderName: r.senderName,
      content: r.content,
      createdAt: r.createdAt.toISOString(),
    }));
  }

  async reportPlayer(
    reporterId: string,
    reportedPlayerId: string,
    reason: string,
    gameId?: string
  ): Promise<void> {
    await this.prisma.reportedPlayer.create({
      data: { reporterId, reportedPlayerId, reason, gameId },
    });
  }

  recordServerError(message: string): void {
    console.error(`[WITCHES] ${message}`);
    this.errors.unshift({
      id: `err_${Date.now()}`,
      message,
      timestamp: new Date().toISOString(),
    });
    this.errors = this.errors.slice(0, 50);
  }

  async getAdminDashboard(): Promise<AdminDashboardView> {
    const [
      totalUsers,
      guestSessions,
      activeRooms,
      activeGames,
      completedGames,
      reportedPlayersCount,
      dbHealth,
      gamesByMode,
    ] = await Promise.all([
      this.prisma.user.count({ where: { deletedAt: null } }),
      this.prisma.guestSession.count(),
      this.prisma.room.count({ where: { status: { not: 'CLOSED' } } }),
      this.prisma.game.count({ where: { status: 'ACTIVE' } }),
      this.prisma.game.count({ where: { status: 'FINISHED' } }),
      this.prisma.reportedPlayer.count(),
      this.checkHealth(),
      this.prisma.game.groupBy({ by: ['modeId'], _count: { modeId: true } }),
    ]);

    const modeUsage: Record<string, number> = {};
    for (const g of gamesByMode) {
      modeUsage[g.modeId] = g._count.modeId;
    }

    return {
      totalUsers,
      guestSessions,
      activeRooms,
      activeGames,
      completedGames,
      modeUsage,
      serverHealth: {
        status: 'ok',
        uptimeSec: Math.floor((Date.now() - this.startedAt) / 1000),
        memoryMb: Math.round(process.memoryUsage().rss / 1024 / 1024),
      },
      databaseHealth: {
        status: dbHealth.ok ? 'ok' : 'error',
        latencyMs: dbHealth.latencyMs,
      },
      recentErrors: [...this.errors],
      reportedPlayersCount,
    };
  }
}
