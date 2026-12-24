import http from 'node:http';
import type { PlayerGameView, RoomView } from '@witches/shared-types';
import { Server as SocketIOServer } from 'socket.io';
import { io as createClient, type Socket } from 'socket.io-client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../apps/server/src/app.js';
import { GameService } from '../apps/server/src/modules/games/game-service.js';
import { MemoryStore } from '../apps/server/src/persistence/memory-store.js';
import { registerSocketHandlers } from '../apps/server/src/websocket/socket-handler.js';

let httpServer: http.Server;
let ioServer: SocketIOServer;
let baseUrl: string;
let store: MemoryStore;

beforeAll(async () => {
  store = new MemoryStore();
  const { app, roomService, gameService } = createApp(store);
  httpServer = http.createServer(app);
  ioServer = new SocketIOServer(httpServer, { cors: { origin: '*' } });
  registerSocketHandlers(ioServer, store, roomService, gameService);

  await new Promise<void>((resolve) => {
    httpServer.listen(0, '127.0.0.1', () => resolve());
  });
  const addr = httpServer.address() as { port: number };
  baseUrl = `http://127.0.0.1:${addr.port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve) => ioServer.close(() => resolve()));
  await new Promise<void>((resolve) => httpServer.close(() => resolve()));
});

async function createGuestAndSocket(name: string): Promise<{
  userId: string;
  token: string;
  socket: Socket;
}> {
  const res = await fetch(`${baseUrl}/api/auth/guest`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ displayName: name, avatar: 'moon' }),
  });
  const data = (await res.json()) as {
    token: string;
    player: { userId: string };
  };
  const socket = createClient(baseUrl, {
    auth: { token: data.token },
    transports: ['websocket'],
  });
  await new Promise<void>((resolve, reject) => {
    socket.on('connect', () => resolve());
    socket.on('connect_error', (err) => reject(err));
  });
  return { userId: data.player.userId, token: data.token, socket };
}

describe('Multiplayer, Security & Recovery Integration', () => {
  it('rejects unauthenticated sockets and unauthorized admin requests', async () => {
    const unauthed = createClient(baseUrl, { transports: ['websocket'] });
    const err = await new Promise<Error>((resolve) => {
      unauthed.on('connect_error', (e) => resolve(e));
    });
    expect(err.message).toMatch(/Authentication required/i);
    unauthed.disconnect();

    const adminRes = await fetch(`${baseUrl}/api/admin/dashboard`);
    expect(adminRes.status).toBe(403);
  });

  it('plays a complete 6-player Village match while enforcing private information boundaries', async () => {
    const clients = await Promise.all(
      ['Alice', 'Bob', 'Clara', 'David', 'Elena', 'Frank'].map((n) =>
        createGuestAndSocket(n)
      )
    );

    try {
      const host = clients[0];
      const createRes = await fetch(`${baseUrl}/api/rooms`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${host.token}`,
        },
        body: JSON.stringify({
          settings: {
            modeId: 'village',
            maxPlayers: 6,
            isPublic: false,
            communicationPreference: 'INTEGRATED_TEXT',
            discussionDurationSec: 60,
            votingDurationSec: 30,
            nightDurationSec: 30,
            allowSpectators: false,
          },
        }),
      });
      expect(createRes.status).toBe(201);
      const { room } = (await createRes.json()) as { room: RoomView };

      // All 6 join via socket and mark ready
      for (const c of clients) {
        c.socket.emit('room:join', { roomCode: room.code });
      }
      await new Promise((r) => setTimeout(r, 150));

      for (const c of clients.slice(1)) {
        c.socket.emit('room:ready', { roomCode: room.code, isReady: true });
      }
      await new Promise((r) => setTimeout(r, 150));

      // Non-host cannot start game
      const nonHostErr = new Promise<{ message: string }>((resolve) => {
        clients[1].socket.once('server:error', resolve);
      });
      clients[1].socket.emit('game:start', { roomCode: room.code });
      expect((await nonHostErr).message).toMatch(/host/i);

      // Host starts game -> capture each player's private projection
      const views = new Map<string, PlayerGameView>();
      const startedPromises = clients.map(
        (c) =>
          new Promise<void>((resolve) => {
            c.socket.once('game:started', (v: PlayerGameView) => {
              views.set(c.userId, v);
              resolve();
            });
          })
      );
      host.socket.emit('game:start', { roomCode: room.code });
      await Promise.all(startedPromises);

      const witchClient = clients.find(
        (c) => views.get(c.userId)?.self.role === 'witch'
      )!;
      const villagerClients = clients.filter(
        (c) => views.get(c.userId)?.self.role === 'villager'
      );
      expect(villagerClients).toHaveLength(5);

      // Security check: Villagers NEVER see Witch identities
      for (const vc of villagerClients) {
        const vView = views.get(vc.userId)!;
        expect(vView.self.fellowWitchIds).toHaveLength(0);
        for (const p of vView.players) {
          expect(p.revealedRole).toBeUndefined();
          expect(p.revealedFaction).toBeUndefined();
        }
      }

      // Security check: Villager cannot send to WITCH chat
      const chatErr = new Promise<{ message: string }>((resolve) => {
        villagerClients[0].socket.once('server:error', resolve);
      });
      villagerClients[0].socket.emit('chat:send', {
        gameId: views.get(host.userId)!.gameId,
        channel: 'WITCH',
        content: 'Sneaking into witch chat',
      });
      expect((await chatErr).message).toMatch(/Witch/i);

      // Witch kills villager[0] -> auto-advances NIGHT -> DAWN
      const dawnPromise = new Promise<PlayerGameView>((resolve) => {
        host.socket.once('game:phase-changed', resolve);
      });
      witchClient.socket.emit('game:submit-action', {
        gameId: views.get(host.userId)!.gameId,
        actionType: 'WITCH_KILL',
        targetPlayerId: villagerClients[0].userId,
        idempotencyKey: 'night-kill-1',
      });
      const dawnView = await dawnPromise;
      expect(dawnView.phase).toBe('DAWN');
    } finally {
      for (const c of clients) c.socket.disconnect();
    }
  });

  it('recovers active games and advances expired phases after a simulated restart', async () => {
    const recoveryStore = new MemoryStore();
    const svc1 = new GameService(recoveryStore);
    const host = await recoveryStore.createOrUpdateGuest(
      null,
      'Host',
      'moon',
      'h1',
      new Date(Date.now() + 86400000)
    );
    const room = await recoveryStore.createRoom(host, 'WCH-RCVR', {
      modeId: 'village',
      maxPlayers: 6,
      isPublic: false,
      communicationPreference: 'FACE_TO_FACE',
      discussionDurationSec: 60,
      votingDurationSec: 30,
      nightDurationSec: 30,
      allowSpectators: false,
    });
    for (let i = 0; i < 5; i++) {
      const p = await recoveryStore.createOrUpdateGuest(
        null,
        `P${i}`,
        'moon',
        `h-${i}`,
        new Date(Date.now() + 86400000)
      );
      room.members.push({
        playerId: p.userId,
        displayName: p.displayName,
        avatar: 'moon',
        isHost: false,
        isReady: true,
        isConnected: true,
        isSpectator: false,
        joinedAt: new Date().toISOString(),
      });
    }
    await recoveryStore.saveRoom(room);

    const state = await svc1.startGame('WCH-RCVR', host.userId);
    svc1.clearAllTimers();

    // Simulate phase deadline having expired while server was down
    const expiredState = {
      ...state,
      phaseEndsAt: new Date(Date.now() - 5000).toISOString(),
    };
    await recoveryStore.saveGameSnapshot(expiredState, 'SIMULATE_DOWNTIME', {});

    const svc2 = new GameService(recoveryStore);
    const recovered = await svc2.recoverActiveGames();
    svc2.clearAllTimers();

    expect(recovered).toHaveLength(1);
    expect(recovered[0].phase).toBe('DAWN');
  });
});
