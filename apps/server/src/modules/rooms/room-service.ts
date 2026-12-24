import crypto from 'node:crypto';
import { DEFAULT_CHAOS, getGameMode } from '@witches/game-modes';
import type { RoomSettings, RoomView } from '@witches/shared-types';
import { KeyedMutex } from '../../lib/keyed-mutex.js';
import type { DataStore, StoredPlayer } from '../../persistence/store.js';

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function generateRoomCode(): string {
  let suffix = '';
  for (let i = 0; i < 4; i++) {
    suffix += CODE_ALPHABET[crypto.randomInt(0, CODE_ALPHABET.length)];
  }
  return `WCH-${suffix}`;
}

/** Refuses settings that no number of players in this room could ever start. */
function assertPlayable(settings: RoomSettings) {
  const mode = getGameMode(settings.modeId);
  const { name, metadata } = mode;
  if (
    settings.maxPlayers < metadata.minPlayers ||
    settings.maxPlayers > metadata.maxPlayers
  ) {
    throw new Error(
      `${name} seats ${metadata.minPlayers}–${metadata.maxPlayers} players. Choose a room size in that range.`
    );
  }
  const problem = mode.setupProblem?.(settings, settings.maxPlayers);
  if (problem) throw new Error(problem);
}

/** Everyone in the lobby reads these, so they must be there from the start. */
function withChaosRules(settings: RoomSettings): RoomSettings {
  return settings.modeId === 'chaos' && !settings.chaos
    ? { ...settings, chaos: DEFAULT_CHAOS }
    : settings;
}

/** Hands the room to the longest-seated player, preferring one who is online. */
function promoteNewHost(room: RoomView) {
  const seated = room.members.filter((m) => !m.isSpectator);
  const next =
    seated.find((m) => m.isConnected) ??
    seated[0] ??
    room.members.find((m) => m.isConnected) ??
    room.members[0];
  if (!next) return;
  room.members = room.members.map((m) =>
    m.playerId === next.playerId
      ? { ...m, isHost: true, isReady: true, isSpectator: false }
      : { ...m, isHost: false }
  );
}

export class RoomService {
  /** Players removed by a host, per room. Cleared when the room closes. */
  private removed = new Map<string, Set<string>>();

  constructor(
    private store: DataStore,
    private locks: KeyedMutex = new KeyedMutex()
  ) {}

  private withRoom<T>(
    roomCode: string,
    work: (room: RoomView | null, code: string) => Promise<T>
  ): Promise<T> {
    const code = roomCode.toUpperCase();
    return this.locks.run(`room:${code}`, async () =>
      work(await this.store.getRoomByCode(code), code)
    );
  }

  /** Loads the room under its lock, applies the change, and saves it. */
  private change(
    roomCode: string,
    apply: (room: RoomView) => void
  ): Promise<RoomView> {
    return this.withRoom(roomCode, async (room) => {
      if (!room) throw new Error('Room not found.');
      apply(room);
      await this.store.saveRoom(room);
      return room;
    });
  }

  private assertHost(room: RoomView, actorId: string) {
    if (!room.members.find((m) => m.playerId === actorId)?.isHost) {
      throw new Error('Only the room host can perform this action.');
    }
  }

  async createRoom(host: StoredPlayer, wanted: RoomSettings): Promise<RoomView> {
    const settings = withChaosRules(wanted);
    assertPlayable(settings);
    let code = generateRoomCode();
    for (let i = 0; i < 5; i++) {
      if (!(await this.store.getRoomByCode(code))) break;
      code = generateRoomCode();
    }
    return this.store.createRoom(host, code, settings);
  }

  /**
   * `asSpectator` undefined means "keep whatever seat I already have", which is
   * what a reconnecting socket sends.
   */
  joinRoom(
    roomCode: string,
    player: StoredPlayer,
    asSpectator?: boolean
  ): Promise<RoomView> {
    return this.change(roomCode, (room) => {
      if (room.status === 'CLOSED') throw new Error('This room has been closed.');
      if (this.removed.get(room.code)?.has(player.userId)) {
        throw new Error('The host removed you from this room.');
      }

      const seatsTaken = room.members.filter(
        (m) => !m.isSpectator && m.playerId !== player.userId
      ).length;
      const assertSeatFree = () => {
        if (seatsTaken >= room.settings.maxPlayers) throw new Error('Room is full.');
      };
      const assertSpectatorsAllowed = () => {
        if (!room.settings.allowSpectators) {
          throw new Error('Spectators are not allowed in this room.');
        }
      };

      const existing = room.members.find((m) => m.playerId === player.userId);
      if (existing) {
        existing.displayName = player.displayName;
        existing.avatar = player.avatar;
        existing.isConnected = true;
        const wantsSwitch =
          asSpectator !== undefined && asSpectator !== existing.isSpectator;
        if (wantsSwitch && room.status === 'LOBBY' && !existing.isHost) {
          if (asSpectator) assertSpectatorsAllowed();
          else assertSeatFree();
          existing.isSpectator = asSpectator;
          existing.isReady = false;
        }
        return;
      }

      if (room.isLocked) throw new Error('This room is locked by the host.');
      if (asSpectator) {
        assertSpectatorsAllowed();
      } else {
        if (room.status === 'IN_GAME') throw new Error('Game is already in progress.');
        assertSeatFree();
      }

      room.members.push({
        playerId: player.userId,
        displayName: player.displayName,
        avatar: player.avatar,
        isHost: false,
        isReady: false,
        isConnected: true,
        isSpectator: asSpectator ?? false,
        joinedAt: new Date().toISOString(),
      });
    });
  }

  private async removeMember(
    room: RoomView,
    playerId: string
  ): Promise<RoomView | null> {
    const leaving = room.members.find((m) => m.playerId === playerId);
    room.members = room.members.filter((m) => m.playerId !== playerId);
    if (room.members.length === 0) {
      await this.store.deleteRoom(room.code);
      this.removed.delete(room.code);
      return null;
    }
    if (leaving?.isHost) promoteNewHost(room);
    await this.store.saveRoom(room);
    return room;
  }

  leaveRoom(roomCode: string, playerId: string): Promise<RoomView | null> {
    return this.withRoom(roomCode, async (room) => {
      const member = room?.members.find((m) => m.playerId === playerId);
      if (!room || !member) return room;
      if (room.status === 'IN_GAME' && !member.isSpectator) {
        // A seat in a running game is kept; the player is only marked away.
        member.isConnected = false;
        await this.store.saveRoom(room);
        return room;
      }
      return this.removeMember(room, playerId);
    });
  }

  setConnectionStatus(
    roomCode: string,
    playerId: string,
    isConnected: boolean
  ): Promise<RoomView | null> {
    return this.withRoom(roomCode, async (room) => {
      const member = room?.members.find((m) => m.playerId === playerId);
      if (!room || !member || member.isConnected === isConnected) return room;
      member.isConnected = isConnected;
      await this.store.saveRoom(room);
      return room;
    });
  }

  /** After a grace period: an absent host gives up the role. */
  replaceAbsentHost(roomCode: string, playerId: string): Promise<RoomView | null> {
    return this.withRoom(roomCode, async (room) => {
      const host = room?.members.find((m) => m.playerId === playerId);
      if (!room || room.status !== 'LOBBY' || !host?.isHost || host.isConnected) {
        return null;
      }
      if (!room.members.some((m) => m.isConnected)) return null;
      promoteNewHost(room);
      await this.store.saveRoom(room);
      return room;
    });
  }

  /** After a longer grace period: an absent lobby member gives up their seat. */
  dropAbsentMember(roomCode: string, playerId: string): Promise<RoomView | null> {
    return this.withRoom(roomCode, async (room) => {
      const member = room?.members.find((m) => m.playerId === playerId);
      if (!room || room.status !== 'LOBBY' || !member || member.isConnected) {
        return null;
      }
      return this.removeMember(room, playerId);
    });
  }

  toggleReady(
    roomCode: string,
    playerId: string,
    isReady: boolean
  ): Promise<RoomView> {
    return this.change(roomCode, (room) => {
      if (room.status !== 'LOBBY') throw new Error('Room is not in lobby.');
      const member = room.members.find((m) => m.playerId === playerId);
      if (!member) throw new Error('Not a member of this room.');
      if (member.isSpectator) throw new Error('Take a seat before marking ready.');
      member.isReady = isReady;
    });
  }

  updateSettings(
    roomCode: string,
    actorId: string,
    patch: Partial<RoomSettings>
  ): Promise<RoomView> {
    return this.change(roomCode, (room) => {
      if (room.status !== 'LOBBY') {
        throw new Error('Cannot change settings after the game has started.');
      }
      this.assertHost(room, actorId);

      const next = withChaosRules({ ...room.settings, ...patch });
      if (patch.modeId && patch.maxPlayers === undefined) {
        // Switching mode alone keeps the room usable by moving the cap into range.
        const { minPlayers, maxPlayers } = getGameMode(patch.modeId).metadata;
        next.maxPlayers = Math.min(maxPlayers, Math.max(minPlayers, next.maxPlayers));
      }
      assertPlayable(next);
      const seated = room.members.filter((m) => !m.isSpectator).length;
      if (seated > next.maxPlayers) {
        throw new Error(
          `${seated} players are already seated, which is more than ${next.maxPlayers}.`
        );
      }
      // Nobody should be held to a "ready" they gave to a different game.
      const rulesOf = (s: RoomSettings) =>
        JSON.stringify([s.modeId, s.modeId === 'chaos' ? s.chaos : null]);
      if (rulesOf(next) !== rulesOf(room.settings)) {
        room.members = room.members.map((m) => ({ ...m, isReady: m.isHost }));
      }
      room.settings = next;
    });
  }

  kickPlayer(
    roomCode: string,
    actorId: string,
    targetPlayerId: string
  ): Promise<RoomView> {
    return this.change(roomCode, (room) => {
      if (room.status !== 'LOBBY') {
        throw new Error('Cannot kick players once the game has started.');
      }
      this.assertHost(room, actorId);
      if (actorId === targetPlayerId) throw new Error('Host cannot kick themselves.');
      room.members = room.members.filter((m) => m.playerId !== targetPlayerId);
      const removed = this.removed.get(room.code) ?? new Set<string>();
      removed.add(targetPlayerId);
      this.removed.set(room.code, removed);
    });
  }

  transferHost(
    roomCode: string,
    actorId: string,
    targetPlayerId: string
  ): Promise<RoomView> {
    return this.change(roomCode, (room) => {
      this.assertHost(room, actorId);
      const target = room.members.find((m) => m.playerId === targetPlayerId);
      if (!target) throw new Error('Target player is not in the room.');
      if (target.isSpectator) throw new Error('A spectator cannot host the room.');
      room.members = room.members.map((m) => ({
        ...m,
        isHost: m.playerId === targetPlayerId,
        isReady: m.playerId === targetPlayerId ? true : m.isReady,
      }));
    });
  }

  lockRoom(roomCode: string, actorId: string, isLocked: boolean): Promise<RoomView> {
    return this.change(roomCode, (room) => {
      this.assertHost(room, actorId);
      room.isLocked = isLocked;
    });
  }
}
