import type { PlayerGameView } from '@witches/shared-types';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { GameService } from '../apps/server/src/modules/games/game-service.js';
import { next, startServer } from './helpers.js';

let s: Awaited<ReturnType<typeof startServer>>;
beforeAll(async () => {
  s = await startServer();
});
afterAll(() => s.stop());

async function toVoting(gameId: string) {
  for (let i = 0; i < 3; i++) await s.gameService.handlePhaseTimeout(gameId);
  expect((await s.store.getGameState(gameId))?.phase).toBe('VOTING');
}

describe('Game integrity', () => {
  it('keeps every vote when players vote at the same instant', async () => {
    const { clients, code } = await s.lobby(6);
    const [{ gameId }] = await s.start(clients, code);
    await toVoting(gameId);
    await Promise.all(
      clients.slice(0, 5).map((c, i) =>
        s.gameService.submitVote(gameId, c.userId, clients[5].userId, `same-instant-${i}`)
      )
    );
    const state = await s.store.getGameState(gameId);
    expect(Object.keys(state!.votes)).toHaveLength(5);
    expect(s.gameService.projectForSpectator(state!).votedPlayerIds).toHaveLength(5);
  });

  it('ignores a timer whose phase was already resolved', async () => {
    const { clients, code } = await s.lobby(6);
    const [{ gameId, phaseEndsAt }] = await s.start(clients, code);
    await Promise.all([
      s.gameService.handlePhaseTimeout(gameId, phaseEndsAt),
      s.gameService.handlePhaseTimeout(gameId, phaseEndsAt),
    ]);
    expect((await s.store.getGameState(gameId))?.phase).toBe('DAWN');
  });

  it('retries a phase change after a storage failure instead of crashing', async () => {
    const { clients, code } = await s.lobby(6);
    const [{ gameId }] = await s.start(clients, code);
    s.gameService.clearAllTimers();
    const state = (await s.store.getGameState(gameId))!;
    await s.store.saveGameSnapshot({
      ...state,
      phaseEndsAt: new Date(Date.now() + 300).toISOString(),
    });

    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(s.store, 'saveGameSnapshot').mockRejectedValueOnce(new Error('db down'));
    const restarted = new GameService(s.store);
    await restarted.recoverActiveGames();
    await vi.waitFor(
      async () => expect((await s.store.getGameState(gameId))?.phase).toBe('DAWN'),
      6000
    );
    restarted.clearAllTimers();
    expect(logged).toHaveBeenCalledWith(expect.stringContaining('db down'));
    vi.restoreAllMocks();
  });

  it('shares Witch targets with the coven only, and confirms a skip', async () => {
    const { clients, code } = await s.lobby(8);
    const views = await s.start(clients, code);
    const witches = clients.filter((_, i) => views[i].self.faction === 'WITCH');
    const victim = clients.find((_, i) => views[i].self.faction === 'VILLAGE')!;
    let leaked = false;
    victim.socket.on('game:state-updated', () => (leaked = true));
    const told = next<PlayerGameView>(witches[1].socket, 'game:state-updated');
    witches[0].socket.emit('game:submit-action', {
      gameId: views[0].gameId,
      actionType: 'WITCH_KILL',
      targetPlayerId: victim.userId,
      idempotencyKey: 'coven-target-1',
    });
    expect((await told).self.covenTargets).toEqual({ [witches[0].userId]: victim.userId });
    expect(leaked).toBe(false);
    const mine = await s.gameService.getView(views[0].gameId, witches[0].userId);
    expect(mine?.self?.availableActions[0].hasSubmitted).toBe(true);
    const theirs = await s.gameService.getView(views[0].gameId, victim.userId);
    expect(theirs?.self?.covenTargets).toEqual({});
  });

  it('counts a finished match once and resets the room', async () => {
    const { clients, code } = await s.lobby(6);
    const [{ gameId }] = await s.start(clients, code);
    const state = (await s.store.getGameState(gameId))!;
    const done = {
      ...state,
      phase: 'GAME_OVER' as const,
      result: {
        winner: 'VILLAGE' as const,
        reason: '',
        durationSec: 1,
        totalNights: 1,
        eliminationOrder: [],
        allRoles: [],
      },
    };
    await s.store.finalizeGame(done);
    await s.store.finalizeGame(done);
    expect((await s.store.getPlayerProfileView(clients[0].userId))?.matchesPlayed).toBe(1);
    const room = await s.store.getRoomByCode(code);
    expect(room?.status).toBe('LOBBY');
    expect(room?.members.filter((m) => m.isReady)).toHaveLength(1);
  });

  it('slows down a chat flood', async () => {
    const { clients, code } = await s.lobby(6);
    const [{ gameId }] = await s.start(clients, code);
    const warned = next<{ message: string }>(clients[0].socket, 'server:error', (e) =>
      /too quickly/.test(e.message)
    );
    for (let i = 0; i < 8; i++) {
      clients[0].socket.emit('chat:send', { gameId, channel: 'PUBLIC', content: 'hi' });
    }
    await warned;
  });
});
