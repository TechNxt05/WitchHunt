export type Faction = 'VILLAGE' | 'WITCH';

export type GameModeId =
  | 'village'
  | 'awakening'
  | 'coven'
  | 'afterlife'
  | 'enchanted-village'
  | 'chaos';

export type PlayableModeId = GameModeId;

export type RoleId =
  | 'villager'
  | 'witch'
  | 'priest'
  | 'guardian'
  | 'oracle'
  | 'seer'
  | 'warden'
  | 'hunter'
  | 'tracker'
  | 'hex-witch'
  | 'powder-maker'
  | 'cats-friend'
  | 'banshee'
  | 'hallowed'
  | 'assassin';

/** What the dead become when a game lets them act. */
export type SpiritId = 'angel' | 'demon';

export type GamePhase =
  | 'WAITING'
  | 'STARTING'
  | 'ROLE_ASSIGNMENT'
  | 'NIGHT'
  | 'DAWN'
  | 'DISCUSSION'
  | 'NOMINATION'
  | 'VOTING'
  | 'EXECUTION'
  | 'GAME_OVER';

export type CommunicationPreference =
  | 'FACE_TO_FACE'
  | 'EXTERNAL_VOICE'
  | 'INTEGRATED_TEXT';

export type SceneId = 'VILLAGE' | 'TABLE';

export type ActionType =
  | 'WITCH_KILL'
  | 'PRIEST_INVESTIGATE'
  | 'GUARDIAN_PROTECT'
  | 'SEER_INVESTIGATE'
  | 'WARDEN_PROTECT'
  | 'HUNTER_RETALIATE'
  | 'TRACKER_WATCH'
  | 'HEX_WITCH_BLOCK'
  | 'ASSASSIN_STRIKE'
  | 'ANGEL_BLESS'
  | 'DEMON_HAUNT';

export type ChatChannel = 'PUBLIC' | 'WITCH' | 'AFTERLIFE' | 'ANGEL' | 'DEMON';

export type DeathCause =
  | 'WITCH_KILL'
  | 'VILLAGE_VOTE'
  | 'HUNTER_RETALIATION'
  | 'ASSASSINATION'
  | 'POWDER_BLAST';

/** The switches a host can flip in Chaos. Every other mode has them fixed. */
export interface HouseRules {
  /** Show a player's role to everyone the moment they die. */
  revealOnDeath: boolean;
  /** Dead villagers act as Angels and dead witches as Demons. */
  spirits: boolean;
  /** Show who votes for whom while the vote is still open. */
  openVotes: boolean;
  onTie: 'NOBODY' | 'REVOTE';
  startWith: 'NIGHT' | 'DAY';
}

export interface ChaosRules extends HouseRules {
  /** How many of each role to deal. Villagers fill whatever is left. */
  roles: Partial<Record<RoleId, number>>;
}

export interface RoleDefinition {
  id: RoleId;
  name: string;
  faction: Faction;
  summary: string;
  abilityDescription: string;
  nightAction?: ActionType;
  usesPerGame?: number | null; // null/undefined = unlimited
}

export interface GameModeMetadata {
  id: GameModeId;
  name: string;
  version: string;
  tagline: string;
  description: string;
  playable: boolean;
  comingSoon: boolean;
  minPlayers: number;
  maxPlayers: number;
  estimatedDuration: string;
  keyFeatures: string[];
  roles: RoleId[];
  accentColor: string;
}

export interface RoomSettings {
  modeId: PlayableModeId;
  maxPlayers: number;
  isPublic: boolean;
  communicationPreference: CommunicationPreference;
  discussionDurationSec: number;
  votingDurationSec: number;
  nightDurationSec: number;
  allowSpectators: boolean;
  /** Setting the host chose for the match. Players may override it locally. */
  scene?: SceneId;
  customRoleCounts?: Partial<Record<RoleId, number>>;
  /** Only read in Chaos. */
  chaos?: ChaosRules;
}

export interface RoomMemberView {
  playerId: string;
  displayName: string;
  avatar: string;
  isHost: boolean;
  isReady: boolean;
  isConnected: boolean;
  isSpectator: boolean;
  joinedAt: string;
}

export interface RoomView {
  id: string;
  code: string;
  status: 'LOBBY' | 'IN_GAME' | 'CLOSED';
  isLocked: boolean;
  settings: RoomSettings;
  members: RoomMemberView[];
  activeGameId: string | null;
  createdAt: string;
}

export interface PublicPlayerView {
  playerId: string;
  displayName: string;
  avatar: string;
  isAlive: boolean;
  isConnected: boolean;
  isHost: boolean;
  // Only after GAME_OVER, or at death when the house rules reveal roles.
  revealedRole?: RoleId;
  revealedFaction?: Faction;
}

export interface AvailableAction {
  actionType: ActionType;
  label: string;
  description: string;
  eligibleTargetIds: string[];
  canSkip: boolean;
  remainingUses: number | null;
  alreadySubmittedTargetId: string | null;
  /** True once submitted this phase, including an explicit skip (null target). */
  hasSubmitted?: boolean;
}

export interface PrivateInvestigationResult {
  id: string;
  nightNumber: number;
  type:
    | 'INVESTIGATION'
    | 'ORACLE_INFO'
    | 'TRACKER_INFO'
    | 'BLOCKED'
    | 'HUNTER_TRIGGER'
    | 'LIFE_SPENT'
    | 'HAUNTED'
    | 'BLESSING'
    | 'HAUNTING';
  message: string;
  targetPlayerId?: string;
  result?: 'WITCH' | 'NOT_WITCH' | 'VILLAGE' | 'ACTED' | 'DID_NOT_ACT';
  createdAt: string;
}

export interface PublicGameEvent {
  id: string;
  type: string;
  phase: GamePhase;
  roundNumber: number;
  message: string;
  timestamp: string;
  metadata?: Record<string, unknown>;
}

export interface VoteRecord {
  roundNumber: number;
  voterId: string;
  voterName: string;
  targetId: string | null; // null = abstain
  targetName: string | null;
  /** A Demon held this ballot back, so it was not counted. */
  haunted?: boolean;
}

export interface VoteRoundSummary {
  roundNumber: number;
  eliminatedPlayerId: string | null;
  eliminatedPlayerName: string | null;
  wasTie: boolean;
  tally: Record<string, number>; // targetId or 'ABSTAIN' -> count
  votes: VoteRecord[];
  /** Hanged, but it did not hold. */
  sparedPlayerName?: string;
  /** The count that broke, or failed to break, an earlier tie. */
  isRevote?: boolean;
}

export interface ChatMessageView {
  id: string;
  channel: ChatChannel;
  senderId: string;
  senderName: string;
  content: string;
  createdAt: string;
}

export interface GameResultView {
  winner: Faction;
  reason: string;
  durationSec: number;
  totalNights: number;
  eliminationOrder: Array<{
    playerId: string;
    displayName: string;
    role: RoleId;
    faction: Faction;
    cause: DeathCause;
    roundNumber: number;
  }>;
  allRoles: Array<{
    playerId: string;
    displayName: string;
    role: RoleId;
    faction: Faction;
    survived: boolean;
  }>;
}

export interface PlayerGameView {
  gameId: string;
  roomCode: string;
  modeId: PlayableModeId;
  modeVersion: string;
  phase: GamePhase;
  roundNumber: number;
  phaseEndsAt: string | null;
  serverTime: string;
  communicationPreference: CommunicationPreference;
  scene: SceneId;
  /** During VOTING only: who has cast a ballot. Never whom they chose. */
  votedPlayerIds: string[];
  /** Open votes only, during VOTING: voter to target, null for an abstention. */
  openVotes: Record<string, string | null> | null;
  /** During a revote: the only players who can be chosen. */
  revoteCandidates: string[] | null;
  /** True when the dead of this game act as Angels and Demons. */
  hasSpirits: boolean;
  players: PublicPlayerView[];
  self: {
    playerId: string;
    displayName: string;
    isAlive: boolean;
    role: RoleId;
    faction: Faction;
    fellowWitchIds: string[];
    /** Witches only, during NIGHT: each living fellow Witch's current target. */
    covenTargets: Record<string, string | null>;
    privateResults: PrivateInvestigationResult[];
    availableActions: AvailableAction[];
    canVote: boolean;
    currentVoteTargetId: string | null | undefined; // undefined = not voted yet, null = abstained
    hasSubmittedHunterShot?: boolean;
    /** Set once you are dead in a game with spirits. */
    spirit: SpiritId | null;
    /** The other dead on your side, and during NIGHT whom each has picked. */
    spiritTargets: Record<string, string | null>;
    /** Your ballot will not count today. */
    isHaunted: boolean;
  };
  publicEvents: PublicGameEvent[];
  voteHistory: VoteRoundSummary[];
  result: GameResultView | null;
}

/** What an onlooker may see: public information only, no self and no secrets. */
export type SpectatorGameView = Omit<PlayerGameView, 'self'> & { self: null };

export type GameView = PlayerGameView | SpectatorGameView;

export interface PlayerProfileView {
  playerId: string;
  displayName: string;
  avatar: string;
  isGuest: boolean;
  matchesPlayed: number;
  wins: number;
  losses: number;
  villageWins: number;
  villageGames: number;
  witchWins: number;
  witchGames: number;
  favoriteMode: GameModeId | null;
  recentMatches: Array<{
    gameId: string;
    modeId: GameModeId;
    role: RoleId;
    faction: Faction;
    winner: Faction;
    won: boolean;
    playedAt: string;
    playerCount: number;
  }>;
}

export interface AdminDashboardView {
  totalUsers: number;
  guestSessions: number;
  activeRooms: number;
  activeGames: number;
  completedGames: number;
  modeUsage: Record<string, number>;
  serverHealth: {
    status: 'ok' | 'degraded';
    uptimeSec: number;
    memoryMb: number;
  };
  databaseHealth: {
    status: 'ok' | 'error';
    latencyMs: number;
  };
  recentErrors: Array<{
    id: string;
    message: string;
    timestamp: string;
  }>;
  reportedPlayersCount: number;
}
