import {
  applyVoteSubmission,
  buildSpectatorProjection,
  submitNightActionInState,
  validateVoteSubmission,
  type GameMode,
  type InternalGameState,
} from '@witches/game-core';
import {
  AwakeningMode,
  CHAOS_PRESETS,
  CovenMode,
  DEFAULT_CHAOS,
  RuledMode,
  STANDARD_RULES,
  VillageMode,
  chaosProblems,
  getDefaultAwakeningRoles,
  getDefaultCovenRoles,
  getDefaultVillageWitchCount,
  getGameMode,
} from '@witches/game-modes';
import type { ActionType, ChaosRules, HouseRules, PlayableModeId, RoleId } from '@witches/shared-types';
import { describe, expect, it } from 'vitest';
import { baseSettings } from './helpers.js';

const names = (n: number) =>
  Array.from({ length: n }, (_, i) => ({
    playerId: `p${i}`,
    displayName: `P${i}`,
    avatar: 'moon',
    isHost: i === 0,
    isConnected: true,
  }));

/** Deals exactly these roles, in seat order: p0 gets the first one. */
function table(modeId: PlayableModeId, roles: RoleId[], rules: Partial<HouseRules> = {}) {
  const mode = new RuledMode({ id: modeId, deal: () => [], rules: () => ({ ...STANDARD_RULES, ...rules }) });
  let state = mode.createInitialState({
    gameId: 'g',
    roomCode: 'WCH-TEST',
    players: names(roles.length),
    settings: { ...baseSettings, modeId, maxPlayers: 16 },
  });
  for (const [i, role] of roles.entries()) {
    const faction = mode.roles[role]?.faction ?? (/witch|assassin/.test(role) ? 'WITCH' : 'VILLAGE');
    state.players[`p${i}`] = { ...state.players[`p${i}`], role, faction, privateResults: [] };
  }
  let key = 0;
  const game = {
    mode,
    get state() {
      return state;
    },
    set state(s: InternalGameState) {
      state = s;
    },
    act(who: number, type: ActionType, target: number | null) {
      const r = submitNightActionInState(mode, `p${who}`, type, target === null ? null : `p${target}`, `k${key++}`, state);
      if (!r.error) state = r.state;
      return r.error;
    },
    next() {
      state = mode.advancePhase(state);
      return state;
    },
    /** Moves on until the wanted phase, with nobody doing anything on the way. */
    until(phase: string) {
      do game.next();
      while (state.phase !== phase && state.phase !== 'GAME_OVER');
      return state;
    },
    vote(ballots: Record<number, number | null>) {
      for (const [from, to] of Object.entries(ballots)) {
        const target = to === null ? null : `p${to}`;
        const check = validateVoteSubmission(`p${from}`, target, state);
        if (!check.valid) throw new Error(check.error);
        state = applyVoteSubmission(`p${from}`, target, `k${key++}`, state).state;
      }
      return game.next();
    },
    alive: (i: number) => state.players[`p${i}`].isAlive,
    events: () => state.publicEvents.filter((e) => e.roundNumber === state.roundNumber).map((e) => e.type),
    notes: (i: number) => state.players[`p${i}`].privateResults.map((r) => r.type),
    offered: (i: number) => mode.getAvailableActions(`p${i}`, state).map((a) => a.actionType),
    view: (i: number) => mode.projectPlayerState(`p${i}`, state),
  };
  return game;
}

const V: RoleId = 'villager';
const W: RoleId = 'witch';

describe('shared rules match the classic modes', () => {
  const covers: Array<[GameMode, (n: number) => RoleId[], number, number]> = [
    [new VillageMode(), (n) => Array<RoleId>(getDefaultVillageWitchCount(n)).fill('witch'), 6, 12],
    [new AwakeningMode(), getDefaultAwakeningRoles, 7, 16],
    [new CovenMode(), getDefaultCovenRoles, 9, 16],
  ];
  const pick = <T>(list: T[]): T => list[Math.floor(Math.random() * list.length)];
  /** Everything that decides a game. Wording and ids may differ. */
  const essence = (s: InternalGameState) => ({
    phase: s.phase,
    round: s.roundNumber,
    pending: s.pendingHunterId,
    winner: s.result?.winner ?? null,
    nights: s.result?.totalNights ?? null,
    deaths: s.eliminations,
    counts: s.voteHistory,
    players: s.playerOrder.map((id) => {
      const p = s.players[id];
      return [
        p.isAlive,
        p.lastProtectedTargetId ?? null,
        Boolean(p.hasUsedHunterShot),
        p.abilityUses,
        p.privateResults.map((r) => [r.type, r.targetPlayerId, r.result, r.nightNumber]),
      ];
    }),
  });

  it.each(covers.map((c) => [c[0].name, ...c] as const))('%s plays out move for move', (_name, old, deal, min, max) => {
    const shared = new RuledMode({ id: old.id, deal, rules: () => STANDARD_RULES });
    for (let run = 0; run < 120; run++) {
      const n = min + (run % (max - min + 1));
      let a = old.createInitialState({
        gameId: 'g', roomCode: 'WCH-TEST', players: names(n), settings: { ...baseSettings, modeId: old.id, maxPlayers: 16 },
      });
      let b: InternalGameState = { ...structuredClone(a), rules: STANDARD_RULES };
      for (let step = 0; step < 200 && a.phase !== 'GAME_OVER'; step++) {
        for (const id of a.playerOrder) {
          const offers = old.getAvailableActions(id, a);
          const strip = (m: typeof offers) => m.map((o) => [o.actionType, o.eligibleTargetIds, o.canSkip, o.remainingUses]);
          expect(strip(shared.getAvailableActions(id, b))).toEqual(strip(offers));
          for (const o of offers) {
            if (Math.random() < 0.15 || !o.eligibleTargetIds.length) continue;
            const target = o.canSkip && Math.random() < 0.15 ? null : pick(o.eligibleTargetIds);
            const key = `${step}-${id}-${o.actionType}`;
            a = submitNightActionInState(old, id, o.actionType, target, key, a).state;
            b = submitNightActionInState(shared, id, o.actionType, target, key, b).state;
          }
          if (a.phase === 'VOTING' && a.players[id].isAlive) {
            const target = Math.random() < 0.15 ? null : pick(a.playerOrder.filter((x) => a.players[x].isAlive));
            a = applyVoteSubmission(id, target, `v${step}-${id}`, a).state;
            b = applyVoteSubmission(id, target, `v${step}-${id}`, b).state;
          }
        }
        const now = new Date();
        a = old.advancePhase(a, now);
        b = shared.advancePhase(b, now);
        expect(essence(b)).toEqual(essence(a));
      }
      expect(a.phase).toBe('GAME_OVER');
    }
  });
});

describe('Afterlife', () => {
  const start = () => table('afterlife', [W, W, W, V, V, V, V, V, V, V], { spirits: true });

  it.each([[8, 2], [12, 2], [13, 3], [16, 3]])('deals %i players %i witches', (n, witches) => {
    const roles = getGameMode('afterlife').assignRoles({
      gameId: 'g', roomCode: 'WCH-TEST', players: names(n), settings: { ...baseSettings, modeId: 'afterlife' },
    });
    expect(roles).toHaveLength(n);
    expect(roles.filter((r) => r.role === 'witch')).toHaveLength(witches);
    expect(roles.filter((r) => r.role === 'priest')).toHaveLength(1);
  });

  it('lets Angels save someone once, and never the same person again', () => {
    const g = start();
    expect(g.offered(3)).toEqual([]);
    g.act(0, 'WITCH_KILL', 3);
    g.until('NIGHT');
    expect(g.offered(3)).toEqual(['ANGEL_BLESS']);
    expect(g.act(3, 'ANGEL_BLESS', 4)).toBeUndefined();
    g.act(0, 'WITCH_KILL', 4);
    g.next();
    expect(g.alive(4)).toBe(true);
    expect(g.state.publicEvents.at(-1)!.message).toBe('Dawn breaks peacefully. No one was killed during the night.');
    expect(g.notes(4)).toEqual([]);
    expect(g.notes(3)).toEqual(['BLESSING']);
    g.until('NIGHT');
    expect(g.act(3, 'ANGEL_BLESS', 4)).toBeDefined();
    g.act(0, 'WITCH_KILL', 4);
    g.next();
    expect(g.alive(4)).toBe(false);
  });

  it('blesses nobody when the Angels tie', () => {
    const g = start();
    g.act(0, 'WITCH_KILL', 3);
    g.until('NIGHT');
    g.act(0, 'WITCH_KILL', 4);
    g.until('NIGHT');
    g.act(3, 'ANGEL_BLESS', 5);
    g.act(4, 'ANGEL_BLESS', 6);
    g.act(0, 'WITCH_KILL', 5);
    g.next();
    expect(g.alive(5)).toBe(false);
    expect(g.state.players.p5.wasBlessed).toBeFalsy();
    expect(g.state.players.p6.wasBlessed).toBeFalsy();
  });

  it('takes a haunted ballot out of the count and shows it afterwards', () => {
    const g = start();
    g.until('VOTING');
    g.vote({ 3: 0, 4: 0 });
    expect(g.alive(0)).toBe(false);
    g.until('NIGHT');
    expect(g.offered(0)).toEqual(['DEMON_HAUNT']);
    g.act(0, 'DEMON_HAUNT', 3);
    g.until('VOTING');
    expect(g.view(3).self.isHaunted).toBe(true);
    expect(g.notes(3)).toEqual(['HAUNTED']);
    const { self: other, ...open } = g.view(4);
    expect([other.isHaunted, other.privateResults]).toEqual([false, []]);
    expect(JSON.stringify(open)).not.toMatch(/haunt|cold/i);
    expect(JSON.stringify(buildSpectatorProjection(g.state))).not.toMatch(/haunt|cold/i);
    g.vote({ 3: 1, 4: 5 });
    expect(g.alive(1)).toBe(true);
    expect(g.alive(5)).toBe(false);
    expect(g.state.voteHistory.at(-1)!.votes.filter((v) => v.haunted).map((v) => v.voterId)).toEqual(['p3']);
    expect(g.events()).toContain('HAUNTED_BALLOT');
    g.until('NIGHT');
    expect(g.act(0, 'DEMON_HAUNT', 3)).toBeDefined();
    expect(g.act(0, 'DEMON_HAUNT', 4)).toBeUndefined();
    g.until('NIGHT');
    expect(g.act(0, 'DEMON_HAUNT', 3)).toBeUndefined();
  });

  it('keeps the two sides of the dead apart, and both from the living', () => {
    const g = start();
    g.act(1, 'WITCH_KILL', 3);
    g.until('VOTING');
    g.vote({ 4: 0, 5: 0 });
    g.until('NIGHT');
    g.act(0, 'DEMON_HAUNT', 6);
    expect(g.view(0).self.spirit).toBe('demon');
    expect(g.view(3).self.spirit).toBe('angel');
    expect(g.view(4).self.spirit).toBeNull();
    expect(g.view(3).self.spiritTargets).toEqual({});
    const secrets = (i: number) => {
      const { players, publicEvents, voteHistory } = g.view(i);
      return JSON.stringify([players, publicEvents, voteHistory]);
    };
    expect(secrets(4)).toBe(secrets(3));
    expect(secrets(4)).not.toMatch(/WITCH"|"witch"|angel|demon/);
  });
});

describe('The Enchanted Village', () => {
  // 0 Assassin, 1-2 Witches, 3 Powder-Maker, 4 Cat's Friend, 5 Banshee, 6 Hallowed, 7+ Villagers
  const start = () => table('enchanted-village', ['assassin', W, W, 'powder-maker', 'cats-friend', 'banshee', 'hallowed', V, V, V, V, V]);

  it('sets off the powder on a Witch who chose the Powder-Maker', () => {
    for (let i = 0; i < 20; i++) {
      const g = start();
      g.act(0, 'WITCH_KILL', 7);
      g.act(1, 'WITCH_KILL', 3);
      g.act(2, 'WITCH_KILL', 3);
      g.next();
      expect(g.alive(3)).toBe(false);
      expect(g.alive(0)).toBe(true);
      expect([g.alive(1), g.alive(2)].filter(Boolean)).toHaveLength(1);
      expect(g.state.eliminations.map((e) => e.cause)).toEqual(['WITCH_KILL', 'POWDER_BLAST']);
    }
  });

  it('gives the village the win when the powder takes the last Witch', () => {
    const g = table('enchanted-village', [W, 'powder-maker', V, V, V, V, V, V]);
    g.act(0, 'WITCH_KILL', 1);
    expect(g.next().phase).toBe('GAME_OVER');
    expect(g.state.result!.winner).toBe('VILLAGE');
  });

  it('leaves the powder quiet for the rope and the Assassin', () => {
    const rope = start();
    rope.until('VOTING');
    rope.vote({ 7: 3, 8: 3 });
    expect(rope.state.eliminations).toHaveLength(1);
    const blade = start();
    blade.until('NIGHT');
    blade.act(0, 'ASSASSIN_STRIKE', 3);
    blade.act(1, 'WITCH_KILL', 7);
    blade.next();
    expect(blade.state.eliminations.map((e) => [e.playerId, e.cause])).toEqual([['p3', 'ASSASSINATION']]);
  });

  it('saves the Cat’s Friend once by night, in secret', () => {
    const g = start();
    g.act(1, 'WITCH_KILL', 4);
    g.next();
    expect(g.alive(4)).toBe(true);
    expect(g.notes(4)).toEqual(['LIFE_SPENT']);
    expect(g.state.publicEvents.at(-1)!.type).toBe('DAWN_PEACEFUL');
    g.until('NIGHT');
    g.act(1, 'WITCH_KILL', 4);
    g.next();
    expect(g.alive(4)).toBe(false);
  });

  it('snaps the rope in public', () => {
    const g = start();
    g.until('VOTING');
    g.vote({ 7: 4 });
    expect(g.alive(4)).toBe(true);
    expect(g.events()).toContain('ROPE_SNAPPED');
    expect(g.state.voteHistory[0]).toMatchObject({ eliminatedPlayerId: null, sparedPlayerName: 'P4' });
  });

  it('counts the Witches left when the Banshee dies', () => {
    const g = start();
    g.until('VOTING');
    g.vote({ 7: 5 });
    expect(g.state.publicEvents.at(-1)!.message).toContain('3 Witches are still alive');
  });

  it('protects the Hallowed from the coven, not from the blade or the rope', () => {
    const coven = start();
    coven.act(1, 'WITCH_KILL', 6);
    coven.next();
    expect(coven.alive(6)).toBe(true);
    const blade = start();
    expect(blade.act(0, 'ASSASSIN_STRIKE', 6)).toBeDefined(); // not on the first night
    blade.until('NIGHT');
    blade.act(0, 'ASSASSIN_STRIKE', 6);
    blade.next();
    expect(blade.alive(6)).toBe(false);
    blade.until('NIGHT');
    expect(blade.offered(0)).toEqual(['WITCH_KILL']);
    const rope = start();
    rope.until('VOTING');
    rope.vote({ 7: 6 });
    expect(rope.alive(6)).toBe(false);
  });
});

describe('Chaos', () => {
  it('breaks a tie with one revote between the tied players only', () => {
    const g = table('chaos', [W, V, V, V, V, V, V], { onTie: 'REVOTE' });
    g.until('VOTING');
    g.vote({ 1: 2, 2: 3 });
    expect(g.state.phase).toBe('VOTING');
    expect(g.view(1).revoteCandidates).toEqual(['p2', 'p3']);
    expect(() => g.vote({ 1: 4 })).toThrow(/tied/);
    g.vote({ 1: 2, 2: 3 });
    expect(g.state.phase).toBe('EXECUTION');
    expect(g.state.eliminations).toEqual([]);
    expect(g.state.voteHistory).toHaveLength(2);
  });

  it('opens by day and counts nights honestly', () => {
    const g = table('chaos', [W, V, V, V, V, V], { startWith: 'DAY' });
    expect([g.state.phase, g.state.roundNumber]).toEqual(['DISCUSSION', 1]);
    g.until('NIGHT');
    expect(g.state.roundNumber).toBe(1);
    g.until('VOTING');
    expect(g.state.roundNumber).toBe(2);
    g.vote({ 1: 0 });
    expect(g.state.result).toMatchObject({ winner: 'VILLAGE', totalNights: 1 });
  });

  it('shows roles at death and open votes only when asked', () => {
    for (const on of [true, false]) {
      const g = table('chaos', [W, V, V, V, V, V, V], { revealOnDeath: on, openVotes: on });
      g.act(0, 'WITCH_KILL', 1);
      g.until('VOTING');
      g.state = applyVoteSubmission('p2', 'p3', 'open', g.state).state;
      const seen = buildSpectatorProjection(g.state);
      expect(seen.players.filter((p) => p.revealedRole).map((p) => p.playerId)).toEqual(on ? ['p1'] : []);
      expect(seen.openVotes).toEqual(on ? { p2: 'p3' } : null);
    }
  });

  it('chains the Hunter, the Cat’s Friend and the Banshee', () => {
    const roles: RoleId[] = [W, W, 'hunter', 'cats-friend', 'banshee', V, V, V, V, V];
    const cat = table('chaos', roles);
    cat.act(0, 'WITCH_KILL', 2);
    cat.next();
    cat.act(2, 'HUNTER_RETALIATE', 3);
    expect(cat.alive(3)).toBe(true);
    const wail = table('chaos', roles);
    wail.act(0, 'WITCH_KILL', 2);
    wail.next();
    wail.act(2, 'HUNTER_RETALIATE', 4);
    expect(wail.state.publicEvents.at(-1)!.type).toBe('BANSHEE_WAIL');
  });

  it('explains what is wrong with a setup', () => {
    const rules = (roles: ChaosRules['roles']): ChaosRules => ({ ...DEFAULT_CHAOS, roles });
    expect(chaosProblems(rules({}), 8)[0]).toMatch(/at least one/);
    expect(chaosProblems(rules({ witch: 3 }), 8)[0]).toMatch(/needs at least 9/);
    expect(chaosProblems(rules({ witch: 1, priest: 2 }), 8)[0]).toMatch(/only once/);
    expect(chaosProblems(rules({ witch: 2, priest: 1, guardian: 1, oracle: 1, seer: 1, hunter: 1 }), 6)[0]).toMatch(/Remove 1/);
    expect(chaosProblems(DEFAULT_CHAOS, 6)).toEqual([]);
  });

  it('offers presets that fit every table', () => {
    for (const preset of CHAOS_PRESETS) {
      for (let n = 6; n <= 16; n++) {
        const settings = { ...baseSettings, modeId: 'chaos' as const, maxPlayers: n, ...preset.settings(n) };
        expect(chaosProblems(settings.chaos!, n), `${preset.id} at ${n}`).toEqual([]);
        expect(getGameMode('chaos').assignRoles({ gameId: 'g', roomCode: 'WCH-TEST', players: names(n), settings })).toHaveLength(n);
      }
    }
  });
});
