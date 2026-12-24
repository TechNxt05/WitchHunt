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

export interface StoredPlayer {
  userId: string;
  displayName: string;
  avatar: string;
  role: 'PLAYER' | 'ADMIN';
  isGuest: boolean;
}

/** Chaos rules can be as lopsided as the host likes, so they prove nothing. */
export const countsTowardsRecord = (state: InternalGameState) => state.modeId !== 'chaos';

export interface DataStore {
  // Health
  checkHealth(): Promise<{ ok: boolean; latencyMs: number }>;

  // Auth & Profile
  createOrUpdateGuest(
    userId: string | null,
    displayName: string,
    avatar: string,
    tokenHash: string,
    expiresAt: Date
  ): Promise<StoredPlayer>;
  getPlayerById(userId: string): Promise<StoredPlayer | null>;
  updateProfile(
    userId: string,
    displayName: string,
    avatar: string
  ): Promise<StoredPlayer>;
  getPlayerProfileView(userId: string): Promise<PlayerProfileView | null>;

  // Rooms
  createRoom(
    host: StoredPlayer,
    code: string,
    settings: RoomSettings
  ): Promise<RoomView>;
  getRoomByCode(code: string): Promise<RoomView | null>;
  listPublicRooms(): Promise<RoomView[]>;
  saveRoom(room: RoomView): Promise<void>;
  deleteRoom(code: string): Promise<void>;

  // Games & Event Sourcing
  createGame(room: RoomView, state: InternalGameState): Promise<void>;
  getGameState(gameId: string): Promise<InternalGameState | null>;
  saveGameSnapshot(
    state: InternalGameState,
    eventType: string,
    eventPayload: Record<string, unknown>
  ): Promise<void>;
  listActiveGames(): Promise<InternalGameState[]>;
  recordGameAction(
    gameId: string,
    playerId: string,
    roundNumber: number,
    actionType: string,
    targetPlayerId: string | null,
    idempotencyKey: string
  ): Promise<void>;
  recordVote(
    gameId: string,
    roundNumber: number,
    voterId: string,
    targetId: string | null,
    idempotencyKey: string
  ): Promise<void>;
  finalizeGame(state: InternalGameState): Promise<void>;

  // Chat
  addChatMessage(
    gameId: string,
    channel: ChatChannel,
    senderId: string,
    senderName: string,
    content: string
  ): Promise<ChatMessageView>;
  getChatMessages(
    gameId: string,
    channels: ChatChannel[]
  ): Promise<ChatMessageView[]>;

  // Reports & Admin
  reportPlayer(
    reporterId: string,
    reportedPlayerId: string,
    reason: string,
    gameId?: string
  ): Promise<void>;
  recordServerError(message: string): void;
  getAdminDashboard(): Promise<AdminDashboardView>;
}
