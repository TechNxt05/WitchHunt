import http from 'node:http';
import type { GameView, PlayerGameView, RoomSettings, RoomView } from '@witches/shared-types';
import { Server as SocketIOServer } from 'socket.io';
import { io as createClient, type Socket } from 'socket.io-client';
import { createApp } from '../apps/server/src/app.js';
import { MemoryStore } from '../apps/server/src/persistence/memory-store.js';
import {
  registerSocketHandlers,
  type AbsenceGrace,
} from '../apps/server/src/websocket/socket-handler.js';

export const baseSettings: RoomSettings = {
  modeId: 'village',
  maxPlayers: 8,
  isPublic: false,
  communicationPreference: 'INTEGRATED_TEXT',
  discussionDurationSec: 60,
  votingDurationSec: 60,
  nightDurationSec: 60,
  allowSpectators: true,
};

export interface Client {
  userId: string;
  token: string;
  socket: Socket;
}

export async function startServer(grace?: AbsenceGrace) {
  const store = new MemoryStore();
  const ctx = createApp(store);
  const server = http.createServer(ctx.app);
  const io = new SocketIOServer(server, { cors: { origin: '*' } });
  registerSocketHandlers(io, store, ctx.roomService, ctx.gameService, grace);
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
  const url = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  const sockets: Socket[] = [];

  const api = async <T>(path: string, token?: string, body?: unknown) => {
    const res = await fetch(url + path, {
      method: body ? 'POST' : 'GET',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: res.status, data: (await res.json()) as T };
  };

  const connect = async (token: string) => {
    const socket = createClient(url, { auth: { token }, transports: ['websocket'] });
    sockets.push(socket);
    await new Promise<void>((resolve, reject) => {
      socket.once('connect', () => resolve());
      socket.once('connect_error', reject);
    });
    return socket;
  };

  const guest = async (displayName: string): Promise<Client> => {
    const { data } = await api<{ token: string; player: { userId: string } }>(
      '/api/auth/guest',
      undefined,
      { displayName, avatar: 'moon' }
    );
    return {
      userId: data.player.userId,
      token: data.token,
      socket: await connect(data.token),
    };
  };

  const lobby = async (count: number, settings: Partial<RoomSettings> = {}) => {
    const clients = await Promise.all(
      Array.from({ length: count }, (_, i) => guest(`Player ${i + 1}`))
    );
    const { data } = await api<{ room: RoomView }>('/api/rooms', clients[0].token, {
      settings: { ...baseSettings, ...settings },
    });
    const code = data.room.code;
    for (const c of clients) await join(c, code);
    for (const c of clients.slice(1)) {
      const updated = next(c.socket, 'room:updated');
      c.socket.emit('room:ready', { roomCode: code, isReady: true });
      await updated;
    }
    return { clients, code };
  };

  const start = async (clients: Client[], code: string) => {
    const views = clients.map((c) => next<GameView>(c.socket, 'game:started'));
    clients[0].socket.emit('game:start', { roomCode: code });
    return (await Promise.all(views)) as PlayerGameView[];
  };

  const stop = async () => {
    sockets.forEach((s) => s.disconnect());
    ctx.gameService.clearAllTimers();
    await new Promise<void>((r) => io.close(() => r()));
  };

  return { ...ctx, store, api, connect, guest, lobby, start, stop };
}

export function next<T = unknown>(
  socket: Socket,
  event: string,
  matches: (payload: T) => boolean = () => true,
  timeoutMs = 4000
): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off(event, handler);
      reject(new Error(`Timed out waiting for ${event}`));
    }, timeoutMs);
    const handler = (payload: T) => {
      if (!matches(payload)) return;
      clearTimeout(timer);
      socket.off(event, handler);
      resolve(payload);
    };
    socket.on(event, handler);
  });
}

export async function join(client: Client, roomCode: string, asSpectator?: boolean) {
  const updated = next<RoomView>(client.socket, 'room:updated');
  client.socket.emit('room:join', { roomCode, asSpectator });
  return updated;
}
