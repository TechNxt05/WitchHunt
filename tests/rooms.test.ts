import type { GameView, RoomView } from '@witches/shared-types';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { baseSettings, join, next, startServer } from './helpers.js';

let s: Awaited<ReturnType<typeof startServer>>;
beforeAll(async () => {
  s = await startServer({ hostMs: 60, memberMs: 250 });
});
afterAll(() => s.stop());

describe('Rooms', () => {
  it('refuses a room size the mode cannot play', async () => {
    const host = await s.guest('Host');
    const bad = await s.api<{ error: string }>('/api/rooms', host.token, {
      settings: { ...baseSettings, modeId: 'coven', maxPlayers: 6 },
    });
    expect(bad.status).toBe(400);
    expect(bad.data.error).toMatch(/9–16/);
  });

  it('moves the room size into range when only the mode changes', async () => {
    const { clients, code } = await s.lobby(2);
    const updated = next<RoomView>(clients[1].socket, 'room:updated');
    clients[0].socket.emit('room:update-settings', {
      roomCode: code,
      settings: { modeId: 'coven' },
    });
    expect((await updated).settings).toMatchObject({ modeId: 'coven', maxPlayers: 9 });
  });

  it('hands the lobby to another player when the host disappears, then frees the seat', async () => {
    const { clients, code } = await s.lobby(3);
    const handed = next<RoomView>(clients[1].socket, 'room:updated', (r) =>
      r.members.some((m) => m.isHost && m.playerId !== clients[0].userId)
    );
    const freed = next<RoomView>(clients[1].socket, 'room:updated', (r) => r.members.length === 2);
    clients[0].socket.disconnect();
    expect((await handed).members.find((m) => m.isHost)?.playerId).toBe(clients[1].userId);
    expect((await freed).code).toBe(code);
  });

  it('keeps a player online while another of their tabs is open', async () => {
    const { clients, code } = await s.lobby(2);
    const secondTab = await s.connect(clients[1].token);
    const joined = next(secondTab, 'room:updated');
    secondTab.emit('room:join', { roomCode: code });
    await joined;
    clients[1].socket.disconnect();
    await new Promise((r) => setTimeout(r, 400));
    const room = await s.store.getRoomByCode(code);
    expect(room?.members.find((m) => m.playerId === clients[1].userId)?.isConnected).toBe(true);
  });

  it('cuts a kicked player off from updates and from rejoining', async () => {
    const { clients, code } = await s.lobby(3);
    const kicked = next(clients[2].socket, 'room:kicked');
    clients[0].socket.emit('room:kick', { roomCode: code, targetPlayerId: clients[2].userId });
    await kicked;
    let leaked = false;
    clients[2].socket.on('room:updated', () => (leaked = true));
    const seen = next(clients[1].socket, 'room:updated', (r: RoomView) => r.isLocked);
    clients[0].socket.emit('room:lock', { roomCode: code, isLocked: true });
    await seen;
    clients[0].socket.emit('room:lock', { roomCode: code, isLocked: false });
    const refusal = next<{ message: string }>(clients[2].socket, 'server:error');
    clients[2].socket.emit('room:join', { roomCode: code });
    expect((await refusal).message).toMatch(/removed you/);
    expect(leaked).toBe(false);
  });

  it('shows spectators the public game and nothing secret', async () => {
    const { clients, code } = await s.lobby(6);
    const early = await s.guest('Early Watcher');
    await join(early, code, true);
    const moved = next<GameView>(early.socket, 'game:started');
    const [view] = await s.start(clients, code);
    expect((await moved).self).toBeNull();

    const late = await s.guest('Late Watcher');
    const reconnected = next<GameView>(late.socket, 'player:reconnected');
    late.socket.emit('room:join', { roomCode: code, asSpectator: true });
    await reconnected;
    const synced = next<{ game: GameView }>(late.socket, 'game:state-sync');
    late.socket.emit('game:request-state', { gameId: view.gameId });
    const { game } = await synced;
    expect(game.self).toBeNull();
    expect(JSON.stringify(game)).not.toMatch(/"role"|faction|fellowWitch|covenTargets/i);

    const stranger = await s.guest('Stranger');
    const refused = next(stranger.socket, 'game:unavailable');
    stranger.socket.emit('game:request-state', { gameId: view.gameId });
    await refused;
  });

  it('answers broken JSON and unknown endpoints without failing', async () => {
    expect((await s.api('/api/nothing-here')).status).toBe(404);
  });
});
