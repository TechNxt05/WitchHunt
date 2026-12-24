import type { ChatMessageView, GamePhase, PlayerGameView, PublicGameEvent, RoleId } from '@witches/shared-types';

/** A scripted match that runs in the browser, so it works while the server sleeps. */
export type PracticePhase = 'NIGHT' | 'DAWN' | 'DISCUSSION' | 'VOTING' | 'EXECUTION' | 'GAME_OVER';

export const YOU = 'you';
export const WITCH = 'silas';
const VICTIM = 'hester';
const START = '2026-01-01T00:00:00.000Z';

const FOLK: Array<[string, string, string, RoleId]> = [
  [YOU, 'You', 'moon', 'priest'],
  ['mercy', 'Mercy', 'crystal', 'villager'],
  ['tobias', 'Tobias', 'flame', 'villager'],
  [WITCH, 'Silas', 'eye', 'witch'],
  [VICTIM, 'Hester', 'shield', 'guardian'],
  ['josiah', 'Josiah', 'crown', 'villager'],
];
export const nameOf = (id: string) => FOLK.find((f) => f[0] === id)![1];

const ORDER: PracticePhase[] = ['NIGHT', 'DAWN', 'DISCUSSION', 'VOTING', 'EXECUTION', 'GAME_OVER'];

export interface PracticeState {
  phase: PracticePhase;
  investigated: string | null;
  /** undefined until you vote; null when you abstained. */
  vote: string | null | undefined;
}

export function practiceView({ phase, investigated, vote }: PracticeState): PlayerGameView {
  const at = ORDER.indexOf(phase);
  const reached = (p: PracticePhase) => at >= ORDER.indexOf(p);
  const event = (type: string, p: GamePhase, message: string, playerId?: string): PublicGameEvent => ({
    id: `practice-${type}`,
    type,
    phase: p,
    roundNumber: 1,
    message,
    timestamp: START,
    metadata: playerId ? { playerId } : undefined,
  });
  const dead = [...(reached('DAWN') ? [VICTIM] : []), ...(reached('EXECUTION') ? [WITCH] : [])];
  const living = FOLK.map((f) => f[0]).filter((id) => !dead.includes(id));
  const voters = FOLK.map((f) => f[0]).filter((id) => id !== VICTIM);
  const ballots = voters.map((id) => ({
    voterId: id,
    targetId: id === YOU ? (vote ?? null) : id === WITCH ? 'mercy' : WITCH,
  }));
  const tally: Record<string, number> = {};
  for (const b of ballots) tally[b.targetId ?? 'ABSTAIN'] = (tally[b.targetId ?? 'ABSTAIN'] ?? 0) + 1;
  const guilty = investigated === WITCH;

  return {
    gameId: 'practice',
    roomCode: 'PRACTICE',
    modeId: 'awakening',
    modeVersion: '1.0.0',
    phase,
    roundNumber: 1,
    phaseEndsAt: null,
    serverTime: START,
    communicationPreference: 'INTEGRATED_TEXT',
    scene: 'VILLAGE',
    votedPlayerIds: phase === 'VOTING' ? voters.filter((id) => id !== YOU || vote !== undefined) : [],
    openVotes: null,
    revoteCandidates: null,
    hasSpirits: false,
    players: FOLK.map(([playerId, displayName, avatar]) => ({
      playerId,
      displayName,
      avatar,
      isAlive: !dead.includes(playerId),
      isConnected: true,
      isHost: playerId === YOU,
    })),
    self: {
      playerId: YOU,
      displayName: 'You',
      isAlive: true,
      role: 'priest',
      faction: 'VILLAGE',
      fellowWitchIds: [],
      covenTargets: {},
      privateResults:
        reached('DAWN') && investigated
          ? [{
              id: 'practice-vision',
              nightNumber: 1,
              type: 'INVESTIGATION',
              message: `Night 1: ${nameOf(investigated)} is ${guilty ? 'a Witch' : 'not a Witch'}.`,
              targetPlayerId: investigated,
              result: guilty ? 'WITCH' : 'NOT_WITCH',
              createdAt: START,
            }]
          : [],
      availableActions:
        phase === 'NIGHT'
          ? [{
              actionType: 'PRIEST_INVESTIGATE',
              label: 'Investigate',
              description: 'Learn whether one living player is a Witch.',
              eligibleTargetIds: living.filter((id) => id !== YOU),
              canSkip: false,
              remainingUses: null,
              alreadySubmittedTargetId: investigated,
              hasSubmitted: investigated !== null,
            }]
          : [],
      canVote: phase === 'VOTING',
      currentVoteTargetId: vote,
      spirit: null,
      spiritTargets: {},
      isHaunted: false,
    },
    publicEvents: [
      event('NIGHT_STARTED', 'NIGHT', 'Night 1 falls over the village. Doors are barred and lanterns are lit.'),
      ...(reached('DAWN') ? [event('DAWN_DEATH', 'DAWN', `Dawn breaks. ${nameOf(VICTIM)} was claimed by the night.`, VICTIM)] : []),
      ...(reached('DISCUSSION') ? [event('DISCUSSION_STARTED', 'DISCUSSION', 'Day 1 discussion has begun.')] : []),
      ...(reached('VOTING') ? [event('VOTING_STARTED', 'VOTING', 'Voting is now open.')] : []),
      ...(reached('EXECUTION') ? [event('PLAYER_ELIMINATED', 'EXECUTION', `${nameOf(WITCH)} was hanged by the village.`, WITCH)] : []),
    ],
    voteHistory: reached('EXECUTION')
      ? [{
          roundNumber: 1,
          eliminatedPlayerId: WITCH,
          eliminatedPlayerName: nameOf(WITCH),
          wasTie: false,
          tally,
          votes: ballots.map((b) => ({
            roundNumber: 1,
            voterId: b.voterId,
            voterName: nameOf(b.voterId),
            targetId: b.targetId,
            targetName: b.targetId && nameOf(b.targetId),
          })),
        }]
      : [],
    result:
      phase === 'GAME_OVER'
        ? {
            winner: 'VILLAGE',
            reason: 'All Witches have been eliminated. The Village is safe once more.',
            durationSec: 120,
            totalNights: 1,
            eliminationOrder: [
              { playerId: VICTIM, displayName: nameOf(VICTIM), role: 'guardian', faction: 'VILLAGE', cause: 'WITCH_KILL', roundNumber: 1 },
              { playerId: WITCH, displayName: nameOf(WITCH), role: 'witch', faction: 'WITCH', cause: 'VILLAGE_VOTE', roundNumber: 1 },
            ],
            allRoles: FOLK.map(([playerId, displayName, , role]) => ({
              playerId,
              displayName,
              role,
              faction: role === 'witch' ? 'WITCH' : 'VILLAGE',
              survived: !dead.includes(playerId),
            })),
          }
        : null,
  };
}

const line = (id: string, senderId: string, content: string): ChatMessageView => ({
  id: `practice-${id}`,
  channel: 'PUBLIC',
  senderId,
  senderName: nameOf(senderId),
  content,
  createdAt: START,
});

export const TALK: ChatMessageView[] = [
  line('a', 'mercy', 'Poor Hester. Silas, you were out by her door last night.'),
  line('b', WITCH, 'I was feeding the goats. Why are you so quick to point, Mercy?'),
  line('c', 'josiah', 'There are no goats in this village, Silas.'),
];
export const yourLine = (n: number, content: string) => line(`you-${n}`, YOU, content);
