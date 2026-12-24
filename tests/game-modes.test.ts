import {
  applyVoteSubmission,
  submitNightActionInState,
  validateVoteSubmission,
  type GameInput,
  type InternalGameState,
} from '@witches/game-core';
import { AwakeningMode, CovenMode, VillageMode } from '@witches/game-modes';
import type { RoomSettings } from '@witches/shared-types';
import { describe, expect, it } from 'vitest';

function makePlayers(count: number) {
  return Array.from({ length: count }, (_, i) => ({
    playerId: `p${i + 1}`,
    displayName: `Player ${i + 1}`,
    avatar: 'moon',
    isHost: i === 0,
    isConnected: true,
  }));
}

function makeSettings(modeId: 'village' | 'awakening' | 'coven'): RoomSettings {
  return {
    modeId,
    maxPlayers: 16,
    isPublic: false,
    communicationPreference: 'INTEGRATED_TEXT',
    discussionDurationSec: 120,
    votingDurationSec: 45,
    nightDurationSec: 45,
    allowSpectators: false,
  };
}

describe('Mode 01: The Village', () => {
  const mode = new VillageMode();

  it.each([
    [6, 1],
    [8, 2],
    [12, 3],
  ])('assigns expected witch count for %i players (%i witches)', (total, expectedWitches) => {
    const input: GameInput = {
      gameId: 'g1',
      roomCode: 'WCH-TEST',
      players: makePlayers(total),
      settings: makeSettings('village'),
    };
    const assignments = mode.assignRoles(input);
    expect(assignments).toHaveLength(total);
    expect(assignments.filter((a) => a.role === 'witch')).toHaveLength(expectedWitches);
    expect(assignments.filter((a) => a.role === 'villager')).toHaveLength(
      total - expectedWitches
    );
  });

  it('resolves witch kill, tie no-kill, voting, and victory conditions', () => {
    const input: GameInput = {
      gameId: 'g_vil',
      roomCode: 'WCH-1111',
      players: makePlayers(6),
      settings: makeSettings('village'),
    };
    let state = mode.createInitialState(input);
    const witch = Object.values(state.players).find((p) => p.role === 'witch')!;
    const villagers = Object.values(state.players).filter((p) => p.role === 'villager');

    // Villager cannot submit WITCH_KILL
    const badAct = submitNightActionInState(
      mode,
      villagers[0].playerId,
      'WITCH_KILL',
      villagers[1].playerId,
      'k1',
      state
    );
    expect(badAct.error).toBeDefined();

    // Witch cannot target self
    const selfAct = submitNightActionInState(
      mode,
      witch.playerId,
      'WITCH_KILL',
      witch.playerId,
      'k2',
      state
    );
    expect(selfAct.error).toBeDefined();

    // Valid Witch kill
    const goodAct = submitNightActionInState(
      mode,
      witch.playerId,
      'WITCH_KILL',
      villagers[0].playerId,
      'k3',
      state
    );
    expect(goodAct.error).toBeUndefined();
    state = mode.advancePhase(goodAct.state); // NIGHT -> DAWN
    expect(state.phase).toBe('DAWN');
    expect(state.players[villagers[0].playerId].isAlive).toBe(false);

    // Advance to DISCUSSION -> VOTING
    state = mode.advancePhase(state);
    expect(state.phase).toBe('DISCUSSION');
    state = mode.advancePhase(state);
    expect(state.phase).toBe('VOTING');

    // Dead player cannot vote
    const deadVote = validateVoteSubmission(villagers[0].playerId, witch.playerId, state);
    expect(deadVote.valid).toBe(false);

    // Living villagers vote out the Witch -> Village wins
    for (const v of villagers.slice(1)) {
      state = applyVoteSubmission(v.playerId, witch.playerId, `v-${v.playerId}`, state).state;
    }
    state = mode.advancePhase(state); // VOTING -> GAME_OVER
    expect(state.phase).toBe('GAME_OVER');
    expect(state.result?.winner).toBe('VILLAGE');
  });

  it('produces no kill when two witches tie their night votes', () => {
    const input: GameInput = {
      gameId: 'g_tie',
      roomCode: 'WCH-2222',
      players: makePlayers(8),
      settings: makeSettings('village'),
    };
    let state = mode.createInitialState(input);
    const witches = Object.values(state.players).filter((p) => p.role === 'witch');
    const villagers = Object.values(state.players).filter((p) => p.role === 'villager');

    state = submitNightActionInState(
      mode,
      witches[0].playerId,
      'WITCH_KILL',
      villagers[0].playerId,
      't1',
      state
    ).state;
    state = submitNightActionInState(
      mode,
      witches[1].playerId,
      'WITCH_KILL',
      villagers[1].playerId,
      't2',
      state
    ).state;

    state = mode.advancePhase(state); // NIGHT -> DAWN
    expect(villagers.every((v) => state.players[v.playerId].isAlive)).toBe(true);
  });
});

describe('Mode 02: The Awakening', () => {
  const mode = new AwakeningMode();

  it('grants Oracle bounded omen, Guardian blocks kill & consecutive protection, and dead Priest gets no result', () => {
    const input: GameInput = {
      gameId: 'g_awk',
      roomCode: 'WCH-3333',
      players: makePlayers(8),
      settings: makeSettings('awakening'),
    };
    let state = mode.createInitialState(input);

    const oracle = Object.values(state.players).find((p) => p.role === 'oracle')!;
    const guardian = Object.values(state.players).find((p) => p.role === 'guardian')!;
    const priest = Object.values(state.players).find((p) => p.role === 'priest')!;
    const witches = Object.values(state.players).filter((p) => p.role === 'witch');
    const villager = Object.values(state.players).find((p) => p.role === 'villager')!;

    // Oracle has exactly 1 initial omen
    expect(oracle.privateResults).toHaveLength(1);
    expect(oracle.privateResults[0].type).toBe('ORACLE_INFO');

    // Night 1: Guardian protects villager, Witches target villager -> villager survives
    state = submitNightActionInState(
      mode,
      guardian.playerId,
      'GUARDIAN_PROTECT',
      villager.playerId,
      'awk1',
      state
    ).state;
    state = submitNightActionInState(
      mode,
      witches[0].playerId,
      'WITCH_KILL',
      villager.playerId,
      'awk2',
      state
    ).state;
    state = submitNightActionInState(
      mode,
      priest.playerId,
      'PRIEST_INVESTIGATE',
      witches[0].playerId,
      'awk3',
      state
    ).state;

    state = mode.advancePhase(state); // NIGHT -> DAWN
    expect(state.players[villager.playerId].isAlive).toBe(true);
    expect(state.players[priest.playerId].privateResults).toHaveLength(1);
    expect(state.players[priest.playerId].privateResults[0].result).toBe('WITCH');

    // Advance to Night 2
    state = mode.advancePhase(state); // DAWN -> DISCUSSION
    state = mode.advancePhase(state); // DISCUSSION -> VOTING
    state = mode.advancePhase(state); // VOTING -> EXECUTION
    state = mode.advancePhase(state); // EXECUTION -> NIGHT 2

    // Guardian cannot protect same player consecutively
    const consec = submitNightActionInState(
      mode,
      guardian.playerId,
      'GUARDIAN_PROTECT',
      villager.playerId,
      'awk4',
      state
    );
    expect(consec.error).toContain('consecutive');

    // Night 2: Witches kill Priest; Priest tries to investigate -> dead Priest must NOT get a Night 2 result
    state = submitNightActionInState(
      mode,
      witches[0].playerId,
      'WITCH_KILL',
      priest.playerId,
      'awk5',
      state
    ).state;
    state = submitNightActionInState(
      mode,
      priest.playerId,
      'PRIEST_INVESTIGATE',
      witches[1].playerId,
      'awk6',
      state
    ).state;

    state = mode.advancePhase(state); // NIGHT 2 -> DAWN
    expect(state.players[priest.playerId].isAlive).toBe(false);
    // Still only 1 result (from Night 1), no Night 2 result!
    expect(state.players[priest.playerId].privateResults).toHaveLength(1);
  });
});

describe('Mode 03: The Coven', () => {
  const mode = new CovenMode();

  it('handles Hex Witch block, Tracker, Seer, and Hunter retaliation', () => {
    const input: GameInput = {
      gameId: 'g_cov',
      roomCode: 'WCH-4444',
      players: makePlayers(10),
      settings: makeSettings('coven'),
    };
    let state: InternalGameState = mode.createInitialState(input);

    const hexWitch = Object.values(state.players).find((p) => p.role === 'hex-witch')!;
    const witch = Object.values(state.players).find((p) => p.role === 'witch')!;
    const seer = Object.values(state.players).find((p) => p.role === 'seer')!;
    const tracker = Object.values(state.players).find((p) => p.role === 'tracker')!;
    const hunter = Object.values(state.players).find((p) => p.role === 'hunter')!;

    // Hex Witch blocks Seer, Tracker watches Witch, Witches kill Hunter
    state = submitNightActionInState(
      mode,
      hexWitch.playerId,
      'HEX_WITCH_BLOCK',
      seer.playerId,
      'cov1',
      state
    ).state;
    state = submitNightActionInState(
      mode,
      seer.playerId,
      'SEER_INVESTIGATE',
      witch.playerId,
      'cov2',
      state
    ).state;
    state = submitNightActionInState(
      mode,
      tracker.playerId,
      'TRACKER_WATCH',
      witch.playerId,
      'cov3',
      state
    ).state;
    state = submitNightActionInState(
      mode,
      witch.playerId,
      'WITCH_KILL',
      hunter.playerId,
      'cov4',
      state
    ).state;

    state = mode.advancePhase(state); // NIGHT -> DAWN
    expect(state.phase).toBe('DAWN');
    expect(state.players[hunter.playerId].isAlive).toBe(false);
    expect(state.pendingHunterId).toBe(hunter.playerId);

    // Seer was blocked -> receives BLOCKED, not faction result
    expect(state.players[seer.playerId].privateResults[0].type).toBe('BLOCKED');

    // Tracker watched Witch -> ACTED
    expect(state.players[tracker.playerId].privateResults[0].result).toBe('ACTED');

    // Hunter retaliates against Witch
    state = submitNightActionInState(
      mode,
      hunter.playerId,
      'HUNTER_RETALIATE',
      witch.playerId,
      'cov5',
      state
    ).state;
    expect(state.players[witch.playerId].isAlive).toBe(false);
    expect(state.pendingHunterId).toBeNull();
  });
});
