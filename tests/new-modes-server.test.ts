import type { ChatMessageView, GameView, PlayerGameView, RoomView } from '@witches/shared-types';
import { DEFAULT_CHAOS } from '@witches/game-modes';
import { afterEach, describe, expect, it } from 'vitest';
import { baseSettings, next, startServer, type Client } from './helpers.js';

let server: Awaited<ReturnType<typeof startServer>>;
afterEach(() => server?.stop());

let key = 0;
const fresh = () => `idempotent-${key++}`;
const phase = (c: Client, p: string) => next<GameView>(c.socket, 'game:phase-changed', (v) => v.phase === p);

describe('new modes over the network', () => {
  it('waits for the dead at night and keeps Angels, Demons and the living apart', async () => {
    server = await startServer();
    const { clients, code } = await server.lobby(8, { modeId: 'afterlife', maxPlayers: 8 });
    const views = await server.start(clients, code);
    const { gameId } = views[0];
    const act = (c: Client, actionType: string, targetPlayerId: string | null) =>
      c.socket.emit('game:submit-action', { gameId, actionType, targetPlayerId, idempotencyKey: fresh() });
    const vote = (c: Client, targetPlayerId: string | null) =>
      c.socket.emit('game:submit-vote', { gameId, targetPlayerId, idempotencyKey: fresh() });
    const witches = clients.filter((_, i) => views[i].self.role === 'witch');
    const priest = clients[views.findIndex((v) => v.self.role === 'priest')];
    const folk = [...clients.filter((c) => !witches.includes(c) && c !== priest), priest];

    let dawn = phase(clients[0], 'DAWN');
    witches.forEach((w) => act(w, 'WITCH_KILL', folk[0].userId));
    act(priest, 'PRIEST_INVESTIGATE', null);
    await dawn;
    await server.gameService.handlePhaseTimeout(gameId);
    const voting = phase(clients[0], 'VOTING');
    await server.gameService.handlePhaseTimeout(gameId);
    await voting;
    const hanged = phase(clients[0], 'EXECUTION');
    [...witches, ...folk.slice(1)].forEach((c) => vote(c, witches[0].userId));
    await hanged;

    const heard: Record<string, string[]> = {};
    for (const c of clients) {
      heard[c.userId] = [];
      c.socket.on('chat:message', (m: ChatMessageView) => heard[c.userId].push(m.channel));
    }
    folk[0].socket.emit('chat:send', { gameId, channel: 'ANGEL', content: 'watch them' });
    witches[0].socket.emit('chat:send', { gameId, channel: 'DEMON', content: 'found one' });
    for (const [who, channel] of [[folk[0], 'DEMON'], [witches[0], 'AFTERLIFE'], [folk[1], 'ANGEL']] as const) {
      const refused = next(who.socket, 'server:error');
      who.socket.emit('chat:send', { gameId, channel, content: 'let me in' });
      await refused;
    }
    expect(heard[folk[0].userId]).toEqual(['ANGEL']);
    expect(heard[witches[0].userId]).toEqual(['DEMON']);
    expect([...folk.slice(1), witches[1]].flatMap((c) => heard[c.userId])).toEqual([]);

    const night = phase(clients[0], 'NIGHT');
    await server.gameService.handlePhaseTimeout(gameId);
    await night;
    act(priest, 'PRIEST_INVESTIGATE', null);
    act(witches[1], 'WITCH_KILL', folk[1].userId);
    act(witches[0], 'DEMON_HAUNT', folk[2].userId);
    await next(witches[0].socket, 'game:action-result');
    expect((await server.store.getGameState(gameId))!.phase).toBe('NIGHT');
    dawn = phase(clients[0], 'DAWN');
    act(folk[0], 'ANGEL_BLESS', folk[1].userId);
    await dawn;
    expect((await server.store.getGameState(gameId))!.players[folk[1].userId].isAlive).toBe(true);
  });

  it('refuses an impossible Chaos setup, resets Ready when it changes, and leaves win rates alone', async () => {
    server = await startServer();
    const host = await server.guest('Host');
    const create = (chaos?: typeof DEFAULT_CHAOS) =>
      server.api<{ room: RoomView; error?: string }>('/api/rooms', host.token, {
        settings: { ...baseSettings, modeId: 'chaos', maxPlayers: 6, chaos },
      });
    const bad = await create({ ...DEFAULT_CHAOS, roles: { witch: 3 } });
    expect(bad.status).toBe(400);
    expect(bad.data.error).toMatch(/needs at least 9/);
    expect((await create()).data.room.settings.chaos).toEqual(DEFAULT_CHAOS);

    const { clients, code } = await server.lobby(6, { modeId: 'chaos', maxPlayers: 9 });
    const changed = next<RoomView>(clients[0].socket, 'room:updated', (r) => r.settings.chaos?.roles.witch === 3);
    clients[0].socket.emit('room:update-settings', {
      roomCode: code,
      settings: { chaos: { ...DEFAULT_CHAOS, roles: { witch: 3 }, startWith: 'DAY' } },
    });
    expect((await changed).members.filter((m) => m.isReady)).toHaveLength(1);
    const refused = next<{ message: string }>(clients[0].socket, 'server:error');
    clients[0].socket.emit('game:start', { roomCode: code });
    expect((await refused).message).toMatch(/needs at least 9/);

    clients[0].socket.emit('room:update-settings', {
      roomCode: code,
      settings: { chaos: { ...DEFAULT_CHAOS, roles: { witch: 1 }, startWith: 'DAY' } },
    });
    await next<RoomView>(clients[0].socket, 'room:updated', (r) => r.settings.chaos?.roles.witch === 1);
    for (const c of clients.slice(1)) {
      const seen = next(c.socket, 'room:updated');
      c.socket.emit('room:ready', { roomCode: code, isReady: true });
      await seen;
    }
    const views = await server.start(clients, code);
    expect(views[0].phase).toBe('DISCUSSION');
    const { gameId } = views[0] as PlayerGameView;
    const witch = clients[views.findIndex((v) => v.self.role === 'witch')];
    const voting = phase(clients[0], 'VOTING');
    await server.gameService.handlePhaseTimeout(gameId);
    await voting;
    const over = next(clients[0].socket, 'game:finished');
    clients.forEach((c) =>
      c.socket.emit('game:submit-vote', { gameId, targetPlayerId: witch.userId, idempotencyKey: fresh() })
    );
    await over;
    const profile = await server.store.getPlayerProfileView(clients[0].userId);
    expect(profile).toMatchObject({ matchesPlayed: 0, wins: 0, losses: 0 });
    expect(profile!.recentMatches).toHaveLength(1);
  });
});
