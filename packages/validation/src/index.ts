import { z } from 'zod';

export const playableModeSchema = z.enum([
  'village',
  'awakening',
  'coven',
  'afterlife',
  'enchanted-village',
  'chaos',
]);

export const communicationPreferenceSchema = z.enum([
  'FACE_TO_FACE',
  'EXTERNAL_VOICE',
  'INTEGRATED_TEXT',
]);

export const roleIdSchema = z.enum([
  'villager',
  'witch',
  'priest',
  'guardian',
  'oracle',
  'seer',
  'warden',
  'hunter',
  'tracker',
  'hex-witch',
  'powder-maker',
  'cats-friend',
  'banshee',
  'hallowed',
  'assassin',
]);

export const actionTypeSchema = z.enum([
  'WITCH_KILL',
  'PRIEST_INVESTIGATE',
  'GUARDIAN_PROTECT',
  'SEER_INVESTIGATE',
  'WARDEN_PROTECT',
  'HUNTER_RETALIATE',
  'TRACKER_WATCH',
  'HEX_WITCH_BLOCK',
  'ASSASSIN_STRIKE',
  'ANGEL_BLESS',
  'DEMON_HAUNT',
]);

export const displayNameSchema = z
  .string()
  .trim()
  .min(2, 'Display name must be at least 2 characters')
  .max(24, 'Display name must be at most 24 characters')
  .regex(/^[a-zA-Z0-9 _-]+$/, 'Display name contains invalid characters');

export const avatarSchema = z
  .string()
  .trim()
  .min(1)
  .max(32)
  .default('moon');

export const guestSessionRequestSchema = z.object({
  displayName: displayNameSchema,
  avatar: avatarSchema.optional(),
});

export const chaosRulesSchema = z.object({
  roles: z.record(roleIdSchema, z.number().int().min(0).max(16)),
  revealOnDeath: z.boolean(),
  spirits: z.boolean(),
  openVotes: z.boolean(),
  onTie: z.enum(['NOBODY', 'REVOTE']),
  startWith: z.enum(['NIGHT', 'DAY']),
});

export const roomSettingsSchema = z.object({
  modeId: playableModeSchema,
  maxPlayers: z.number().int().min(6).max(16).default(10),
  isPublic: z.boolean().default(false),
  communicationPreference: communicationPreferenceSchema.default('FACE_TO_FACE'),
  discussionDurationSec: z.number().int().min(30).max(600).default(120),
  votingDurationSec: z.number().int().min(15).max(180).default(45),
  nightDurationSec: z.number().int().min(15).max(180).default(45),
  allowSpectators: z.boolean().default(false),
  scene: z.enum(['VILLAGE', 'TABLE']).default('VILLAGE'),
  customRoleCounts: z.record(roleIdSchema, z.number().int().min(0).max(16)).optional(),
  chaos: chaosRulesSchema.optional(),
});

export const createRoomSchema = z.object({
  settings: roomSettingsSchema,
  displayName: displayNameSchema.optional(),
  avatar: avatarSchema.optional(),
});

export const roomCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^WCH-[A-Z0-9]{4}$/, 'Invalid room code format (e.g. WCH-8K2P)');

export const joinRoomSchema = z.object({
  roomCode: roomCodeSchema,
  displayName: displayNameSchema.optional(),
  avatar: avatarSchema.optional(),
  asSpectator: z.boolean().optional(),
});

export const readyToggleSchema = z.object({
  roomCode: roomCodeSchema,
  isReady: z.boolean(),
});

export const updateRoomSettingsSchema = z.object({
  roomCode: roomCodeSchema,
  settings: roomSettingsSchema.partial(),
});

export const kickPlayerSchema = z.object({
  roomCode: roomCodeSchema,
  targetPlayerId: z.string().min(1),
});

export const transferHostSchema = z.object({
  roomCode: roomCodeSchema,
  targetPlayerId: z.string().min(1),
});

export const lockRoomSchema = z.object({
  roomCode: roomCodeSchema,
  isLocked: z.boolean(),
});

export const startGameSchema = z.object({
  roomCode: roomCodeSchema,
});

export const submitActionSchema = z.object({
  gameId: z.string().min(1),
  actionType: actionTypeSchema,
  targetPlayerId: z.string().min(1).nullable(),
  idempotencyKey: z.string().min(8).max(128),
});

export const submitVoteSchema = z.object({
  gameId: z.string().min(1),
  targetPlayerId: z.string().min(1).nullable(),
  idempotencyKey: z.string().min(8).max(128),
});

export const chatSendSchema = z.object({
  gameId: z.string().min(1),
  channel: z.enum(['PUBLIC', 'WITCH', 'AFTERLIFE', 'ANGEL', 'DEMON']),
  content: z
    .string()
    .trim()
    .min(1, 'Message cannot be empty')
    .max(400, 'Message too long'),
});

export const reportPlayerSchema = z.object({
  gameId: z.string().min(1).optional(),
  reportedPlayerId: z.string().min(1),
  reason: z.string().trim().min(3).max(300),
});
