import crypto from 'node:crypto';
import type {
  ActionType,
  AvailableAction,
  CommunicationPreference,
  DeathCause,
  Faction,
  GameModeMetadata,
  GamePhase,
  GameResultView,
  HouseRules,
  PlayableModeId,
  PlayerGameView,
  PrivateInvestigationResult,
  PublicGameEvent,
  RoleDefinition,
  RoleId,
  RoomSettings,
  VoteRecord,
  VoteRoundSummary,
} from '@witches/shared-types';

export interface GameInputPlayer {
  playerId: string;
  displayName: string;
  avatar: string;
  isHost: boolean;
  isConnected: boolean;
}

export interface GameInput {
  gameId: string;
  roomCode: string;
  players: GameInputPlayer[];
  settings: RoomSettings;
  now?: Date;
}

export interface RoleAssignment {
  playerId: string;
  role: RoleId;
  faction: Faction;
}

export interface InternalPlayerState {
  playerId: string;
  displayName: string;
  avatar: string;
  isHost: boolean;
  isConnected: boolean;
  isAlive: boolean;
  role: RoleId;
  faction: Faction;
  privateResults: PrivateInvestigationResult[];
  abilityUses: Partial<Record<ActionType, number>>;
  lastProtectedTargetId?: string | null;
  hasUsedHunterShot?: boolean;
  /** Angels may bless each player only once per game. */
  wasBlessed?: boolean;
  /** The Cat's Friend has already cheated death. */
  spentExtraLife?: boolean;
}

export interface SubmittedAction {
  id: string;
  playerId: string;
  actionType: ActionType;
  targetPlayerId: string | null;
  roundNumber: number;
  idempotencyKey: string;
  submittedAt: string;
}

export interface InternalVote {
  voterId: string;
  targetId: string | null;
  idempotencyKey: string;
  submittedAt: string;
}

export interface EliminationRecord {
  playerId: string;
  displayName: string;
  role: RoleId;
  faction: Faction;
  cause: DeathCause;
  roundNumber: number;
}

export interface InternalGameState {
  gameId: string;
  roomCode: string;
  modeId: PlayableModeId;
  modeVersion: string;
  phase: GamePhase;
  roundNumber: number; // Night 1 = 1, Day 1 = 1, etc.
  phaseStartedAt: string;
  phaseEndsAt: string | null;
  startedAt: string;
  communicationPreference: CommunicationPreference;
  settings: RoomSettings;
  players: Record<string, InternalPlayerState>;
  playerOrder: string[];
  nightActions: Record<string, SubmittedAction>; // keyed by `${playerId}:${actionType}`
  processedIdempotencyKeys: string[];
  votes: Record<string, InternalVote>; // keyed by voterId
  voteHistory: VoteRoundSummary[];
  publicEvents: PublicGameEvent[];
  eliminations: EliminationRecord[];
  pendingHunterId: string | null;
  /** Absent in the three classic modes, which have no switches. */
  rules?: HouseRules;
  /** Secret until the count: whose ballot will not be counted today. */
  hauntedId?: string | null;
  lastHauntedId?: string | null;
  revoteCandidates?: string[] | null;
  result: GameResultView | null;
}

export interface ValidationResult {
  valid: boolean;
  error?: string;
}

export interface GameMode {
  id: PlayableModeId;
  name: string;
  version: string;
  metadata: GameModeMetadata;
  roles: Record<RoleId, RoleDefinition>;

  validatePlayerCount(count: number): boolean;
  /** Why these settings cannot be played by this many people, or null. */
  setupProblem?(settings: RoomSettings, players: number): string | null;
  assignRoles(input: GameInput): RoleAssignment[];
  createInitialState(input: GameInput): InternalGameState;
  getAvailableActions(playerId: string, state: InternalGameState): AvailableAction[];
  validateAction(
    playerId: string,
    actionType: ActionType,
    targetPlayerId: string | null,
    state: InternalGameState
  ): ValidationResult;
  resolveNight(state: InternalGameState, now?: Date): InternalGameState;
  resolveHunterAction(
    playerId: string,
    targetPlayerId: string | null,
    state: InternalGameState,
    now?: Date
  ): InternalGameState;
  advancePhase(state: InternalGameState, now?: Date): InternalGameState;
  checkVictory(state: InternalGameState, now?: Date): GameResultView | null;
  projectPlayerState(
    playerId: string,
    state: InternalGameState,
    now?: Date
  ): PlayerGameView;
}

/**
 * Cryptographically secure Fisher-Yates shuffle using crypto.randomInt.
 */
export function secureShuffle<T>(items: readonly T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = crypto.randomInt(0, i + 1);
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

export function secureRandomInt(minInclusive: number, maxExclusive: number): number {
  return crypto.randomInt(minInclusive, maxExclusive);
}

export function makeId(prefix = 'evt'): string {
  return `${prefix}_${crypto.randomUUID()}`;
}
