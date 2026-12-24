import {
  DAWN_DURATION_SEC,
  EXECUTION_DURATION_SEC,
  addSeconds,
  buildPlayerProjection,
  checkFactionVictory,
  getLivingPlayers,
  makeId,
  resolvePluralityTarget,
  secureRandomInt,
  secureShuffle,
  spiritOf,
  type GameInput,
  type GameMode,
  type InternalGameState,
  type InternalPlayerState,
  type RoleAssignment,
  type ValidationResult,
} from '@witches/game-core';
import type {
  ActionType,
  AvailableAction,
  DeathCause,
  GameModeMetadata,
  GamePhase,
  GameResultView,
  HouseRules,
  PlayableModeId,
  PlayerGameView,
  PrivateInvestigationResult,
  RoleDefinition,
  RoleId,
  RoomSettings,
} from '@witches/shared-types';
import { GAME_MODE_CATALOG } from '../catalog.js';
import { ROLES } from '../roles.js';

export const STANDARD_RULES: HouseRules = {
  revealOnDeath: false,
  spirits: false,
  openVotes: false,
  onTie: 'NOBODY',
  startWith: 'NIGHT',
};

export interface ModeSpec {
  id: PlayableModeId;
  /** The roles to deal, at least one per player once villagers fill the rest. */
  deal(players: number, settings: RoomSettings): RoleId[];
  rules(settings: RoomSettings): HouseRules;
  setupProblem?(settings: RoomSettings, players: number): string | null;
}

interface Power {
  type: ActionType;
  label: string;
  description: string;
  canSkip: boolean;
  limit?: number;
  /** First night it can be used. */
  from?: number;
  /** Whom it can target. Targets are always alive and, unless `self`, never the actor. */
  fits?(target: InternalPlayerState, actor: InternalPlayerState): boolean;
}

const COVEN_KILL: Power = {
  type: 'WITCH_KILL',
  label: 'Select Victim',
  description: 'Vote with your coven to kill one living player. A tie kills nobody.',
  canSkip: false,
  fits: (t) => t.faction !== 'WITCH',
};

const shield = (type: ActionType): Power => ({
  type,
  label: 'Protect Player',
  description:
    'Shield one living player from the coven tonight. Not yourself, and not the same player twice in a row.',
  canSkip: true,
  fits: (t, a) => t.playerId !== a.lastProtectedTargetId,
});

const divine = (type: ActionType): Power => ({
  type,
  label: 'Investigate Player',
  description: 'Learn whether one living player is a Witch.',
  canSkip: true,
});

const POWERS: Partial<Record<RoleId, Power[]>> = {
  witch: [COVEN_KILL],
  'hex-witch': [
    COVEN_KILL,
    {
      type: 'HEX_WITCH_BLOCK',
      label: 'Hex Investigation (1x)',
      description: 'Once per game, spoil one player’s investigation tonight.',
      canSkip: true,
      limit: 1,
      fits: (t) => t.faction !== 'WITCH',
    },
  ],
  assassin: [
    COVEN_KILL,
    {
      type: 'ASSASSIN_STRIKE',
      label: 'Strike Alone (1x)',
      description:
        'Once per game, choose tonight’s victim yourself. This replaces the coven’s attack and gets past the Hallowed and the powder.',
      canSkip: true,
      limit: 1,
      from: 2,
      fits: (t) => t.faction !== 'WITCH',
    },
  ],
  priest: [divine('PRIEST_INVESTIGATE')],
  seer: [divine('SEER_INVESTIGATE')],
  guardian: [shield('GUARDIAN_PROTECT')],
  warden: [shield('WARDEN_PROTECT')],
  tracker: [
    {
      type: 'TRACKER_WATCH',
      label: 'Track Footprints (1x)',
      description: 'Once per game, learn whether one living player acted tonight.',
      canSkip: true,
      limit: 1,
    },
  ],
};

const BLESS: Power = {
  type: 'ANGEL_BLESS',
  label: 'Bless the Living',
  description:
    'Vote with the other Angels. The chosen player survives the coven tonight. Each player can be blessed once per game.',
  canSkip: true,
  fits: (t) => !t.wasBlessed,
};

const HAUNT: Power = {
  type: 'DEMON_HAUNT',
  label: 'Haunt a Ballot',
  description:
    'Vote with the other Demons. The chosen player’s ballot will not count tomorrow. This tells the village a Witch has died.',
  canSkip: true,
};

/**
 * One round's changes in progress. Works on copies, so the state passed in is
 * never touched, and every death goes through `kill` so none can trigger twice.
 */
class Turn {
  readonly players: Record<string, InternalPlayerState>;
  readonly eliminations: InternalGameState['eliminations'];
  readonly events: InternalGameState['publicEvents'];
  private readonly fallen: InternalPlayerState[] = [];

  constructor(
    readonly state: InternalGameState,
    readonly phase: GamePhase,
    readonly now: Date
  ) {
    this.players = { ...state.players };
    this.eliminations = [...state.eliminations];
    this.events = [...state.publicEvents];
  }

  patch(id: string, change: Partial<InternalPlayerState>) {
    this.players[id] = { ...this.players[id], ...change };
  }

  spend(id: string, type: ActionType) {
    const uses = this.players[id].abilityUses;
    this.patch(id, { abilityUses: { ...uses, [type]: (uses[type] ?? 0) + 1 } });
  }

  tell(id: string, note: Omit<PrivateInvestigationResult, 'id' | 'nightNumber' | 'createdAt'>) {
    this.patch(id, {
      privateResults: [
        ...this.players[id].privateResults,
        {
          id: makeId('prv'),
          nightNumber: this.state.roundNumber,
          createdAt: this.now.toISOString(),
          ...note,
        },
      ],
    });
  }

  announce(type: string, message: string, playerId?: string) {
    this.events.push({
      id: makeId('pub'),
      type,
      phase: this.phase,
      roundNumber: this.state.roundNumber,
      message,
      timestamp: this.now.toISOString(),
      ...(playerId ? { metadata: { playerId } } : {}),
    });
  }

  /** False when the Cat's Friend cheats death. */
  kill(id: string, cause: DeathCause): boolean {
    const victim = this.players[id];
    if (victim.role === 'cats-friend' && !victim.spentExtraLife) {
      this.patch(id, { spentExtraLife: true });
      this.tell(id, {
        type: 'LIFE_SPENT',
        message: 'You should have died. The cats are asking for that life back: there is no other.',
      });
      return false;
    }
    this.patch(id, { isAlive: false });
    this.fallen.push(victim);
    this.eliminations.push({
      playerId: id,
      displayName: victim.displayName,
      role: victim.role,
      faction: victim.faction,
      cause,
      roundNumber: this.state.roundNumber,
    });
    return true;
  }

  /** Runs last, so the number she cries is the number that is left. */
  wail() {
    if (!this.fallen.some((p) => p.role === 'banshee')) return;
    const left = Object.values(this.players).filter((p) => p.isAlive && p.faction === 'WITCH').length;
    this.announce(
      'BANSHEE_WAIL',
      left === 0
        ? 'The Banshee wails over the rooftops. No Witch is left alive.'
        : `The Banshee wails over the rooftops. ${left} ${left === 1 ? 'Witch is' : 'Witches are'} still alive.`
    );
  }

  /** The state after these changes, or GAME_OVER if they settled it. */
  finish(patch: Partial<InternalGameState>, settled = true): InternalGameState {
    const next: InternalGameState = {
      ...this.state,
      phase: this.phase,
      players: this.players,
      eliminations: this.eliminations,
      publicEvents: this.events,
      ...patch,
    };
    const result = settled ? victoryIn(next, this.now) : null;
    if (!result) return next;
    return {
      ...next,
      phase: 'GAME_OVER',
      phaseEndsAt: null,
      pendingHunterId: null,
      result,
      publicEvents: [
        ...next.publicEvents,
        {
          id: makeId('pub'),
          type: 'GAME_OVER',
          phase: 'GAME_OVER',
          roundNumber: next.roundNumber,
          message: result.reason,
          timestamp: this.now.toISOString(),
        },
      ],
    };
  }
}

function victoryIn(state: InternalGameState, now: Date): GameResultView | null {
  const result = checkFactionVictory(state, now);
  if (!result) return null;
  // A game that opens by day has seen one night fewer when a vote ends it.
  const byDay = state.rules?.startWith === 'DAY' && state.phase === 'EXECUTION';
  return { ...result, totalNights: byDay ? state.roundNumber - 1 : result.totalNights };
}

/**
 * Every rule of the newer modes. A mode only says which roles to deal and which
 * house rules are on; the order things happen in is the same for all of them.
 */
export class RuledMode implements GameMode {
  readonly id: PlayableModeId;
  readonly name: string;
  readonly version: string;
  readonly metadata: GameModeMetadata;
  readonly roles: Record<RoleId, RoleDefinition>;

  constructor(private readonly spec: ModeSpec) {
    this.id = spec.id;
    this.metadata = GAME_MODE_CATALOG.find((m) => m.id === spec.id)!;
    this.name = this.metadata.name;
    this.version = this.metadata.version;
    this.roles = Object.fromEntries(
      this.metadata.roles.map((id) => [id, ROLES[id]])
    ) as Record<RoleId, RoleDefinition>;
  }

  validatePlayerCount(count: number): boolean {
    return count >= this.metadata.minPlayers && count <= this.metadata.maxPlayers;
  }

  setupProblem(settings: RoomSettings, players: number): string | null {
    return this.spec.setupProblem?.(settings, players) ?? null;
  }

  assignRoles(input: GameInput): RoleAssignment[] {
    const count = input.players.length;
    const { minPlayers, maxPlayers } = this.metadata;
    if (!this.validatePlayerCount(count)) {
      throw new Error(`${this.name} requires ${minPlayers}–${maxPlayers} players (received ${count}).`);
    }
    const problem = this.setupProblem(input.settings, count);
    if (problem) throw new Error(problem);

    const pool = this.spec.deal(count, input.settings);
    while (pool.length < count) pool.push('villager');
    const roles = secureShuffle(pool);
    return input.players.map((p, i) => ({
      playerId: p.playerId,
      role: roles[i],
      faction: ROLES[roles[i]].faction,
    }));
  }

  createInitialState(input: GameInput): InternalGameState {
    const now = input.now ?? new Date();
    const { settings } = input;
    const rules = this.spec.rules(settings);
    const dealt = new Map(this.assignRoles(input).map((a) => [a.playerId, a]));
    const byDay = rules.startWith === 'DAY';

    const players: Record<string, InternalPlayerState> = {};
    for (const p of input.players) {
      const { role, faction } = dealt.get(p.playerId)!;
      players[p.playerId] = {
        ...p,
        isAlive: true,
        role,
        faction,
        privateResults: [],
        abilityUses: {},
        lastProtectedTargetId: null,
        hasUsedHunterShot: false,
      };
    }
    this.giveOmen(players, now);

    const phase = byDay ? 'DISCUSSION' : 'NIGHT';
    return {
      gameId: input.gameId,
      roomCode: input.roomCode,
      modeId: this.id,
      modeVersion: this.version,
      phase,
      roundNumber: 1,
      phaseStartedAt: now.toISOString(),
      phaseEndsAt: addSeconds(now, byDay ? settings.discussionDurationSec : settings.nightDurationSec),
      startedAt: now.toISOString(),
      communicationPreference: settings.communicationPreference,
      settings,
      players,
      playerOrder: input.players.map((p) => p.playerId),
      nightActions: {},
      processedIdempotencyKeys: [],
      votes: {},
      voteHistory: [],
      publicEvents: [
        {
          id: makeId('pub'),
          type: 'GAME_STARTED',
          phase,
          roundNumber: 1,
          message: byDay
            ? 'The village gathers. Somebody here is a Witch, and the first vote comes before the first night.'
            : 'Night 1 falls over the village. Doors are barred and lanterns are lit.',
          timestamp: now.toISOString(),
        },
      ],
      eliminations: [],
      pendingHunterId: null,
      result: null,
      rules,
      hauntedId: null,
      lastHauntedId: null,
      revoteCandidates: null,
    };
  }

  private giveOmen(players: Record<string, InternalPlayerState>, now: Date) {
    const all = Object.values(players);
    const oracle = all.find((p) => p.role === 'oracle');
    if (!oracle) return;
    const pick = (list: InternalPlayerState[]) => list[secureRandomInt(0, list.length)];
    const witches = all.filter((p) => p.faction === 'WITCH');
    const others = all.filter((p) => p.faction === 'VILLAGE' && p !== oracle);
    if (!witches.length || !others.length) return;
    const [a, b] = secureShuffle([pick(witches), pick(others)]);
    oracle.privateResults.push({
      id: makeId('prv'),
      nightNumber: 0,
      type: 'ORACLE_INFO',
      message: `Prophetic Omen: You sense dark magic around either ${a.displayName} or ${b.displayName}. At least one of them is a Witch.`,
      createdAt: now.toISOString(),
    });
  }

  private powersOf(player: InternalPlayerState, state: InternalGameState): Power[] {
    if (player.isAlive) return POWERS[player.role] ?? [];
    const spirit = spiritOf(state, player.playerId);
    return spirit === 'angel' ? [BLESS] : spirit === 'demon' ? [HAUNT] : [];
  }

  getAvailableActions(playerId: string, state: InternalGameState): AvailableAction[] {
    const player = state.players[playerId];
    if (!player) return [];
    const living = getLivingPlayers(state);

    if (state.phase === 'DAWN') {
      if (state.pendingHunterId !== playerId || player.hasUsedHunterShot) return [];
      return [
        {
          actionType: 'HUNTER_RETALIATE',
          label: 'Hunter Retaliation',
          description: 'The coven has killed you. Take one living player with you, or hold your fire.',
          eligibleTargetIds: living.map((p) => p.playerId),
          canSkip: true,
          remainingUses: 1,
          alreadySubmittedTargetId: null,
        },
      ];
    }
    if (state.phase !== 'NIGHT') return [];

    return this.powersOf(player, state).flatMap((power): AvailableAction[] => {
      const left = power.limit === undefined ? null : power.limit - (player.abilityUses[power.type] ?? 0);
      if (left !== null && left < 1) return [];
      if (power.from && state.roundNumber < power.from) return [];
      const targets = living.filter(
        (t) =>
          t.playerId !== playerId &&
          (power.fits?.(t, player) ?? true) &&
          !(power === HAUNT && t.playerId === state.lastHauntedId)
      );
      if (!targets.length) return [];
      return [
        {
          actionType: power.type,
          label: power.label,
          description: power.description,
          eligibleTargetIds: targets.map((t) => t.playerId),
          canSkip: power.canSkip,
          remainingUses: left,
          alreadySubmittedTargetId:
            state.nightActions[`${playerId}:${power.type}`]?.targetPlayerId ?? null,
        },
      ];
    });
  }

  /** Whatever the player is offered is exactly what the server accepts. */
  validateAction(
    playerId: string,
    actionType: ActionType,
    targetPlayerId: string | null,
    state: InternalGameState
  ): ValidationResult {
    if (!state.players[playerId]) {
      return { valid: false, error: 'Player is not part of this game.' };
    }
    if (state.phaseEndsAt && Date.now() > new Date(state.phaseEndsAt).getTime()) {
      return { valid: false, error: 'Time has run out for that.' };
    }
    const offered = this.getAvailableActions(playerId, state).find((a) => a.actionType === actionType);
    if (!offered) return { valid: false, error: 'You cannot do that right now.' };
    if (targetPlayerId === null) {
      return offered.canSkip ? { valid: true } : { valid: false, error: 'You have to choose someone.' };
    }
    return offered.eligibleTargetIds.includes(targetPlayerId)
      ? { valid: true }
      : { valid: false, error: 'That player cannot be chosen.' };
  }

  resolveNight(state: InternalGameState, now: Date = new Date()): InternalGameState {
    const turn = new Turn(state, 'DAWN', now);
    const living = getLivingPlayers(state);
    const choice = (id: string, type: ActionType) =>
      state.nightActions[`${id}:${type}`]?.targetPlayerId ?? null;

    // 1. The hex comes first, because it decides whose investigation is spoiled.
    const hexed = new Set<string>();
    for (const p of living) {
      const target = p.role === 'hex-witch' ? choice(p.playerId, 'HEX_WITCH_BLOCK') : null;
      if (!target) continue;
      hexed.add(target);
      turn.spend(p.playerId, 'HEX_WITCH_BLOCK');
    }

    // 2. Shields and blessings.
    const safe = new Set<string>();
    for (const p of living) {
      if (p.role !== 'guardian' && p.role !== 'warden') continue;
      const target = choice(p.playerId, p.role === 'guardian' ? 'GUARDIAN_PROTECT' : 'WARDEN_PROTECT');
      if (target) safe.add(target);
      turn.patch(p.playerId, { lastProtectedTargetId: target });
    }
    const blessed = this.spiritVote(turn, 'angel');
    const haunted = this.spiritVote(turn, 'demon');
    if (blessed) {
      safe.add(blessed);
      turn.patch(blessed, { wasBlessed: true });
    }

    // 3. One attack a night: the Assassin's if there is one, otherwise the coven's.
    const coven = living.filter((p) => p.faction === 'WITCH');
    const assassin = coven.find((p) => choice(p.playerId, 'ASSASSIN_STRIKE'));
    if (assassin) turn.spend(assassin.playerId, 'ASSASSIN_STRIKE');
    const victimId = assassin
      ? choice(assassin.playerId, 'ASSASSIN_STRIKE')
      : resolvePluralityTarget(
          coven.map((w) => choice(w.playerId, 'WITCH_KILL')).filter((t) => t !== null)
        ).selectedId;
    const victim = victimId ? turn.players[victimId] : null;

    let pendingHunterId: string | null = null;
    const died =
      victim !== null &&
      !safe.has(victim.playerId) &&
      !(victim.role === 'hallowed' && !assassin) &&
      turn.kill(victim.playerId, assassin ? 'ASSASSINATION' : 'WITCH_KILL');

    if (!died) {
      // Worded the same whatever saved them, so it gives nobody away.
      turn.announce('DAWN_PEACEFUL', 'Dawn breaks peacefully. No one was killed during the night.');
    } else {
      turn.announce('DAWN_DEATH', `Dawn breaks. ${victim.displayName} was claimed by the night.`, victim.playerId);
      if (victim.role === 'powder-maker' && !assassin) {
        const choosers = coven.filter((w) => choice(w.playerId, 'WITCH_KILL') === victim.playerId);
        const caught = choosers[secureRandomInt(0, choosers.length)];
        turn.kill(caught.playerId, 'POWDER_BLAST');
        turn.announce(
          'POWDER_BLAST',
          `${victim.displayName} kept powder by the bed. The blast killed ${caught.displayName}, who had come to finish the job.`,
          caught.playerId
        );
      }
      if (victim.role === 'hunter' && !victim.hasUsedHunterShot) {
        pendingHunterId = victim.playerId;
        turn.announce(
          'HUNTER_TRIGGERED',
          `${victim.displayName} was the Hunter and raises their bow for a final shot!`
        );
      }
    }

    // 4. What the survivors learned.
    const acted = new Set(
      Object.values(state.nightActions).filter((a) => a.targetPlayerId !== null).map((a) => a.playerId)
    );
    for (const { playerId: id, role } of living) {
      if (!turn.players[id].isAlive) continue;
      const night = `Night ${state.roundNumber}`;
      if (role === 'priest' || role === 'seer') {
        const targetId = choice(id, role === 'priest' ? 'PRIEST_INVESTIGATE' : 'SEER_INVESTIGATE');
        if (!targetId) continue;
        if (hexed.has(id)) {
          turn.tell(id, { type: 'BLOCKED', message: `${night}: a hex spoiled your investigation.` });
          continue;
        }
        const { displayName, faction } = state.players[targetId];
        const isWitch = faction === 'WITCH';
        turn.tell(id, {
          type: 'INVESTIGATION',
          targetPlayerId: targetId,
          result: isWitch ? 'WITCH' : role === 'priest' ? 'NOT_WITCH' : 'VILLAGE',
          message: `${night}: ${displayName} ${isWitch ? 'is a WITCH' : 'is NOT a Witch'}.`,
        });
      } else if (role === 'tracker') {
        const targetId = choice(id, 'TRACKER_WATCH');
        if (!targetId) continue;
        turn.spend(id, 'TRACKER_WATCH');
        if (hexed.has(id)) {
          turn.tell(id, { type: 'BLOCKED', message: `${night}: a hex covered the tracks.` });
          continue;
        }
        const moved = acted.has(targetId);
        turn.tell(id, {
          type: 'TRACKER_INFO',
          targetPlayerId: targetId,
          result: moved ? 'ACTED' : 'DID_NOT_ACT',
          message: `${night}: ${state.players[targetId].displayName} ${moved ? 'was up and about' : 'never left the house'}.`,
        });
      }
    }
    if (haunted && turn.players[haunted].isAlive) {
      turn.tell(haunted, {
        type: 'HAUNTED',
        message: 'Something cold sat on your chest all night. Your vote will not be counted today.',
      });
    }

    turn.wail();
    return turn.finish(
      {
        phaseStartedAt: now.toISOString(),
        phaseEndsAt: addSeconds(now, pendingHunterId ? 25 : DAWN_DURATION_SEC),
        nightActions: {},
        pendingHunterId,
        hauntedId: haunted,
        lastHauntedId: haunted,
      },
      !pendingHunterId
    );
  }

  /** The dead of one side choose together, and are told how it went. */
  private spiritVote(turn: Turn, side: 'angel' | 'demon'): string | null {
    const { state } = turn;
    const type = side === 'angel' ? 'ANGEL_BLESS' : 'DEMON_HAUNT';
    const group = state.playerOrder.filter((id) => spiritOf(state, id) === side);
    const picks = group
      .map((id) => state.nightActions[`${id}:${type}`]?.targetPlayerId ?? null)
      .filter((t) => t !== null);
    if (!picks.length) return null;
    const { selectedId } = resolvePluralityTarget(picks);
    const name = selectedId ? state.players[selectedId].displayName : null;
    for (const id of group) {
      turn.tell(id, {
        type: side === 'angel' ? 'BLESSING' : 'HAUNTING',
        ...(selectedId ? { targetPlayerId: selectedId } : {}),
        message:
          side === 'angel'
            ? name
              ? `Night ${state.roundNumber}: the Angels stood watch over ${name}.`
              : `Night ${state.roundNumber}: the Angels could not agree, and nobody was blessed.`
            : name
              ? `Night ${state.roundNumber}: the Demons sat on ${name}’s chest. That vote will not count.`
              : `Night ${state.roundNumber}: the Demons could not agree, and nobody was haunted.`,
      });
    }
    return selectedId;
  }

  resolveHunterAction(
    playerId: string,
    targetPlayerId: string | null,
    state: InternalGameState,
    now: Date = new Date()
  ): InternalGameState {
    if (state.pendingHunterId !== playerId) return state;
    const turn = new Turn(state, 'DAWN', now);
    turn.patch(playerId, { hasUsedHunterShot: true });
    const target = targetPlayerId ? turn.players[targetPlayerId] : null;
    if (!target?.isAlive) {
      turn.announce('HUNTER_SKIPPED', 'The Hunter held their fire.');
    } else if (turn.kill(target.playerId, 'HUNTER_RETALIATION')) {
      turn.announce(
        'HUNTER_SHOT',
        `With their dying breath, the Hunter struck down ${target.displayName}!`,
        target.playerId
      );
      turn.wail();
    } else {
      turn.announce('HUNTER_MISSED', `The Hunter’s arrow went straight through ${target.displayName}, who got up again.`);
    }
    return turn.finish({ pendingHunterId: null, phaseEndsAt: addSeconds(now, 4) });
  }

  private resolveVote(state: InternalGameState, now: Date): InternalGameState {
    const living = getLivingPlayers(state);
    const targetOf = (id: string) => state.votes[id]?.targetId ?? null;
    const lost = (id: string) => id === state.hauntedId && targetOf(id) !== null;
    const { selectedId, wasTie, tally } = resolvePluralityTarget(
      living.filter((p) => !lost(p.playerId)).map((p) => targetOf(p.playerId))
    );

    const isRevote = Boolean(state.revoteCandidates);
    const again = wasTie && !isRevote && state.rules?.onTie === 'REVOTE';
    const turn = new Turn(state, again ? 'VOTING' : 'EXECUTION', now);
    const summary: InternalGameState['voteHistory'][number] = {
      roundNumber: state.roundNumber,
      eliminatedPlayerId: null,
      eliminatedPlayerName: null,
      wasTie,
      tally,
      votes: living.map((p) => {
        const targetId = targetOf(p.playerId);
        return {
          roundNumber: state.roundNumber,
          voterId: p.playerId,
          voterName: p.displayName,
          targetId,
          targetName: targetId ? state.players[targetId].displayName : null,
          ...(lost(p.playerId) ? { haunted: true } : {}),
        };
      }),
      ...(isRevote ? { isRevote } : {}),
    };

    const ghosted = living.find((p) => lost(p.playerId));
    if (ghosted) {
      turn.announce(
        'HAUNTED_BALLOT',
        `A dead hand closed over ${ghosted.displayName}’s ballot. It was not counted.`,
        ghosted.playerId
      );
    }

    if (again) {
      const most = Math.max(...Object.entries(tally).filter(([id]) => id !== 'ABSTAIN').map(([, n]) => n));
      const tied = Object.keys(tally).filter((id) => id !== 'ABSTAIN' && tally[id] === most);
      turn.announce(
        'REVOTE',
        `The vote is tied between ${tied.map((id) => state.players[id].displayName).join(' and ')}. Choose again, between them only.`
      );
      return turn.finish(
        {
          phaseStartedAt: now.toISOString(),
          phaseEndsAt: addSeconds(now, state.settings.votingDurationSec),
          votes: {},
          voteHistory: [...state.voteHistory, summary],
          revoteCandidates: tied,
        },
        false
      );
    }

    if (!selectedId) {
      turn.announce(
        'NO_ELIMINATION',
        wasTie ? 'The vote ended in a tie. No one was hanged.' : 'No consensus was reached. No one was hanged.'
      );
    } else {
      const { displayName } = turn.players[selectedId];
      if (turn.kill(selectedId, 'VILLAGE_VOTE')) {
        summary.eliminatedPlayerId = selectedId;
        summary.eliminatedPlayerName = displayName;
        turn.announce('PLAYER_ELIMINATED', `${displayName} was hanged by the village.`, selectedId);
        turn.wail();
      } else {
        summary.sparedPlayerName = displayName;
        turn.announce('ROPE_SNAPPED', `The rope snapped. ${displayName} lands on their feet, very much alive.`, selectedId);
      }
    }

    return turn.finish({
      phaseStartedAt: now.toISOString(),
      phaseEndsAt: addSeconds(now, EXECUTION_DURATION_SEC),
      votes: {},
      voteHistory: [...state.voteHistory, summary],
      revoteCandidates: null,
      hauntedId: null,
    });
  }

  advancePhase(state: InternalGameState, now: Date = new Date()): InternalGameState {
    const byDay = state.rules?.startWith === 'DAY';
    const open = (
      from: InternalGameState,
      phase: GamePhase,
      seconds: number,
      type: string,
      message: string,
      patch: Partial<InternalGameState> = {}
    ): InternalGameState => {
      const roundNumber = patch.roundNumber ?? from.roundNumber;
      return {
        ...from,
        ...patch,
        phase,
        phaseStartedAt: now.toISOString(),
        phaseEndsAt: addSeconds(now, seconds),
        publicEvents: [
          ...from.publicEvents,
          { id: makeId('pub'), type, phase, roundNumber, message, timestamp: now.toISOString() },
        ],
      };
    };
    const { settings } = state;

    switch (state.phase) {
      case 'NIGHT':
        return this.resolveNight(state, now);
      case 'DAWN': {
        // A Hunter who ran out of time holds their fire.
        const base = state.pendingHunterId
          ? this.resolveHunterAction(state.pendingHunterId, null, state, now)
          : state;
        if (base.phase === 'GAME_OVER') return base;
        const day = base.roundNumber + (byDay ? 1 : 0);
        return open(base, 'DISCUSSION', settings.discussionDurationSec, 'DISCUSSION_STARTED', `Day ${day} discussion has begun.`, { roundNumber: day });
      }
      case 'DISCUSSION':
        return open(state, 'VOTING', settings.votingDurationSec, 'VOTING_STARTED', 'Voting is now open.', { votes: {}, revoteCandidates: null });
      case 'VOTING':
        return this.resolveVote(state, now);
      case 'EXECUTION': {
        const night = state.roundNumber + (byDay ? 0 : 1);
        return open(state, 'NIGHT', settings.nightDurationSec, 'NIGHT_STARTED', `Night ${night} falls over the village.`, { roundNumber: night, nightActions: {} });
      }
      default:
        return state;
    }
  }

  checkVictory(state: InternalGameState, now: Date = new Date()): GameResultView | null {
    return victoryIn(state, now);
  }

  projectPlayerState(playerId: string, state: InternalGameState, now: Date = new Date()): PlayerGameView {
    return buildPlayerProjection(playerId, state, this.getAvailableActions(playerId, state), now);
  }
}
