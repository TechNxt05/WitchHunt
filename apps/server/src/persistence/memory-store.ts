import crypto from 'node:crypto';
import type { InternalGameState } from '@witches/game-core';
import type {
  AdminDashboardView,
  ChatChannel,
  ChatMessageView,
  GameModeId,
  PlayerProfileView,
  RoomSettings,
  RoomView,
} from '@witches/shared-types';
import { countsTowardsRecord, type DataStore, type StoredPlayer } from './store.js';

export class MemoryStore implements DataStore {
  private players = new Map<string, StoredPlayer>();
  private rooms = new Map<string, RoomView>();
  private games = new Map<string, InternalGameState>();
  private chats = new Map<string, ChatMessageView[]>();
  private stats = new Map<
    string,
    {
      matchesPlayed: number;
      wins: number;
      losses: number;
      villageWins: number;
      villageGames: number;
      witchWins: number;
      witchGames: number;
      modeCounts: Record<string, number>;
      recentMatches: PlayerProfileView['recentMatches'];
    }
  >();
  private reports: Array<{ id: string; reason: string; createdAt: string }> = [];
  private errors: Array<{ id: string; message: string; timestamp: string }> = [];
  private finalized = new Set<string>();
  private startedAt = Date.now();

  async checkHealth(): Promise<{ ok: boolean; latencyMs: number }> {
    return { ok: true, latencyMs: 1 };
  }

  async createOrUpdateGuest(
    userId: string | null,
    displayName: string,
    avatar: string
  ): Promise<StoredPlayer> {
    const id = userId && this.players.has(userId) ? userId : `usr_${crypto.randomUUID()}`;
    const existing = this.players.get(id);
    const player: StoredPlayer = {
      userId: id,
      displayName,
      avatar,
      role: existing?.role ?? 'PLAYER',
      isGuest: true,
    };
    this.players.set(id, player);
    if (!this.stats.has(id)) {
      this.stats.set(id, {
        matchesPlayed: 0,
        wins: 0,
        losses: 0,
        villageWins: 0,
        villageGames: 0,
        witchWins: 0,
        witchGames: 0,
        modeCounts: {},
        recentMatches: [],
      });
    }
    return player;
  }

  async getPlayerById(userId: string): Promise<StoredPlayer | null> {
    return this.players.get(userId) ?? null;
  }

  async updateProfile(
    userId: string,
    displayName: string,
    avatar: string
  ): Promise<StoredPlayer> {
    const existing = this.players.get(userId);
    if (!existing) {
      throw new Error('Player not found');
    }
    const updated = { ...existing, displayName, avatar };
    this.players.set(userId, updated);
    return updated;
  }

  async getPlayerProfileView(userId: string): Promise<PlayerProfileView | null> {
    const player = this.players.get(userId);
    if (!player) return null;
    const s = this.stats.get(userId) ?? {
      matchesPlayed: 0,
      wins: 0,
      losses: 0,
      villageWins: 0,
      villageGames: 0,
      witchWins: 0,
      witchGames: 0,
      modeCounts: {},
      recentMatches: [],
    };
    let favoriteMode: GameModeId | null = null;
    let bestCount = 0;
    for (const [m, c] of Object.entries(s.modeCounts)) {
      if (c > bestCount) {
        bestCount = c;
        favoriteMode = m as GameModeId;
      }
    }
    return {
      playerId: player.userId,
      displayName: player.displayName,
      avatar: player.avatar,
      isGuest: player.isGuest,
      matchesPlayed: s.matchesPlayed,
      wins: s.wins,
      losses: s.losses,
      villageWins: s.villageWins,
      villageGames: s.villageGames,
      witchWins: s.witchWins,
      witchGames: s.witchGames,
      favoriteMode,
      recentMatches: [...s.recentMatches],
    };
  }

  async createRoom(
    host: StoredPlayer,
    code: string,
    settings: RoomSettings
  ): Promise<RoomView> {
    const now = new Date().toISOString();
    const room: RoomView = {
      id: `rm_${crypto.randomUUID()}`,
      code,
      status: 'LOBBY',
      isLocked: false,
      settings,
      members: [
        {
          playerId: host.userId,
          displayName: host.displayName,
          avatar: host.avatar,
          isHost: true,
          isReady: true,
          isConnected: true,
          isSpectator: false,
          joinedAt: now,
        },
      ],
      activeGameId: null,
      createdAt: now,
    };
    this.rooms.set(code, structuredClone(room));
    return structuredClone(room);
  }

  async getRoomByCode(code: string): Promise<RoomView | null> {
    const r = this.rooms.get(code);
    return r ? structuredClone(r) : null;
  }

  async listPublicRooms(): Promise<RoomView[]> {
    return Array.from(this.rooms.values())
      .filter((r) => r.settings.isPublic && r.status === 'LOBBY' && !r.isLocked)
      .map((r) => structuredClone(r));
  }

  async saveRoom(room: RoomView): Promise<void> {
    this.rooms.set(room.code, structuredClone(room));
  }

  async deleteRoom(code: string): Promise<void> {
    this.rooms.delete(code);
  }

  async createGame(room: RoomView, state: InternalGameState): Promise<void> {
    this.games.set(state.gameId, structuredClone(state));
    this.rooms.set(room.code, structuredClone(room));
  }

  async getGameState(gameId: string): Promise<InternalGameState | null> {
    const g = this.games.get(gameId);
    return g ? structuredClone(g) : null;
  }

  async saveGameSnapshot(state: InternalGameState): Promise<void> {
    this.games.set(state.gameId, structuredClone(state));
  }

  async listActiveGames(): Promise<InternalGameState[]> {
    return Array.from(this.games.values())
      .filter((g) => g.phase !== 'GAME_OVER')
      .map((g) => structuredClone(g));
  }

  async recordGameAction(): Promise<void> {
    // Snapshot already captures nightActions & idempotency keys in MemoryStore
  }

  async recordVote(): Promise<void> {
    // Snapshot already captures votes in MemoryStore
  }

  async finalizeGame(state: InternalGameState): Promise<void> {
    this.games.set(state.gameId, structuredClone(state));
    if (!state.result || this.finalized.has(state.gameId)) return;
    this.finalized.add(state.gameId);

    const now = new Date().toISOString();
    for (const p of Object.values(state.players)) {
      const s = this.stats.get(p.playerId);
      if (!s) continue;
      const won = p.faction === state.result.winner;
      if (countsTowardsRecord(state)) {
        s.matchesPlayed += 1;
        if (won) s.wins += 1;
        else s.losses += 1;

        if (p.faction === 'VILLAGE') {
          s.villageGames += 1;
          if (won) s.villageWins += 1;
        } else {
          s.witchGames += 1;
          if (won) s.witchWins += 1;
        }
      }
      s.modeCounts[state.modeId] = (s.modeCounts[state.modeId] ?? 0) + 1;
      s.recentMatches.unshift({
        gameId: state.gameId,
        modeId: state.modeId,
        role: p.role,
        faction: p.faction,
        winner: state.result.winner,
        won,
        playedAt: now,
        playerCount: state.playerOrder.length,
      });
      s.recentMatches = s.recentMatches.slice(0, 20);
    }

    const room = this.rooms.get(state.roomCode);
    if (room) {
      room.status = 'LOBBY';
      room.activeGameId = null;
      room.members = room.members.map((m) => ({
        ...m,
        isReady: m.isHost,
      }));
      this.rooms.set(room.code, room);
    }
  }

  async addChatMessage(
    gameId: string,
    channel: ChatChannel,
    senderId: string,
    senderName: string,
    content: string
  ): Promise<ChatMessageView> {
    const msg: ChatMessageView = {
      id: `msg_${crypto.randomUUID()}`,
      channel,
      senderId,
      senderName,
      content,
      createdAt: new Date().toISOString(),
    };
    const list = this.chats.get(gameId) ?? [];
    list.push(msg);
    this.chats.set(gameId, list.slice(-200));
    return msg;
  }

  async getChatMessages(
    gameId: string,
    channels: ChatChannel[]
  ): Promise<ChatMessageView[]> {
    const list = this.chats.get(gameId) ?? [];
    return list.filter((m) => channels.includes(m.channel));
  }

  async reportPlayer(
    _reporterId: string,
    _reportedPlayerId: string,
    reason: string
  ): Promise<void> {
    this.reports.push({
      id: `rep_${crypto.randomUUID()}`,
      reason,
      createdAt: new Date().toISOString(),
    });
  }

  recordServerError(message: string): void {
    console.error(`[WITCHES] ${message}`);
    this.errors.unshift({
      id: `err_${crypto.randomUUID()}`,
      message,
      timestamp: new Date().toISOString(),
    });
    this.errors = this.errors.slice(0, 50);
  }

  async getAdminDashboard(): Promise<AdminDashboardView> {
    const modeUsage: Record<string, number> = {};
    let activeGames = 0;
    let completedGames = 0;

    for (const g of this.games.values()) {
      modeUsage[g.modeId] = (modeUsage[g.modeId] ?? 0) + 1;
      if (g.phase === 'GAME_OVER') completedGames++;
      else activeGames++;
    }

    return {
      totalUsers: this.players.size,
      guestSessions: this.players.size,
      activeRooms: Array.from(this.rooms.values()).filter((r) => r.status !== 'CLOSED')
        .length,
      activeGames,
      completedGames,
      modeUsage,
      serverHealth: {
        status: 'ok',
        uptimeSec: Math.floor((Date.now() - this.startedAt) / 1000),
        memoryMb: Math.round(process.memoryUsage().rss / 1024 / 1024),
      },
      databaseHealth: {
        status: 'ok',
        latencyMs: 1,
      },
      recentErrors: [...this.errors],
      reportedPlayersCount: this.reports.length,
    };
  }
}
