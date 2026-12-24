/**
 * Plays thousands of games between simple bots and prints how often the village
 * wins. Run it after changing a role or the number of witches:
 *
 *   pnpm --filter @witches/server exec tsx ../../tools/balance/simulate.ts [games] [mode]
 *
 * The bots do not bluff or argue. "Skill" is how much likelier a villager is to
 * suspect a witch than an innocent, and it stands in for a good discussion. Read
 * the new modes against the classic ones in the same column, not as a forecast.
 */
import { applyVoteSubmission, submitNightActionInState, type InternalGameState } from '../../packages/game-core/src/index.js';
import { CHAOS_PRESETS, getGameMode } from '../../packages/game-modes/src/index.js';
import type { PlayableModeId, RoomSettings } from '../../packages/shared-types/src/index.js';

const GAMES = Number(process.argv[2] ?? 500);
const ONLY = process.argv[3];
const SKILLS = [1, 1.6, 2.2];
const base: RoomSettings = {
  modeId: 'village', maxPlayers: 16, isPublic: false, communicationPreference: 'FACE_TO_FACE',
  discussionDurationSec: 60, votingDurationSec: 60, nightDurationSec: 60, allowSpectators: false,
};
const pick = <T>(list: T[]): T => list[Math.floor(Math.random() * list.length)];

function weighted(ids: string[], weight: (id: string) => number): string {
  let roll = Math.random() * ids.reduce((s, id) => s + weight(id), 0);
  for (const id of ids) if ((roll -= weight(id)) <= 0) return id;
  return ids[ids.length - 1];
}

function play(modeId: PlayableModeId, n: number, skill: number, extra: Partial<RoomSettings>): boolean {
  const mode = getGameMode(modeId);
  let s: InternalGameState = mode.createInitialState({
    gameId: 'sim', roomCode: 'WCH-SIMS', settings: { ...base, modeId, ...extra },
    players: Array.from({ length: n }, (_, i) => ({
      playerId: `p${i}`, displayName: `P${i}`, avatar: 'moon', isHost: i === 0, isConnected: true,
    })),
  });
  let key = 0;
  const isWitch = (id: string) => s.players[id].faction === 'WITCH';
  while (s.phase !== 'GAME_OVER') {
    const living = s.playerOrder.filter((id) => s.players[id].isAlive);
    if (s.phase === 'NIGHT' || s.pendingHunterId) {
      // The coven and each side of the dead agree on one name, as real groups do.
      const agreed: Record<string, string> = {};
      for (const id of s.playerOrder) {
        for (const a of mode.getAvailableActions(id, s)) {
          const secret = a.actionType === 'WITCH_KILL' || a.actionType.startsWith('ANGEL') || a.actionType.startsWith('DEMON');
          // One-use powers are saved about two nights in three.
          if (a.canSkip && a.remainingUses === 1 && a.actionType !== 'HUNTER_RETALIATE' && Math.random() < 0.65) continue;
          const pool = a.eligibleTargetIds.filter((t) => a.actionType === 'WITCH_KILL' || !isWitch(id) || !isWitch(t));
          if (!pool.length) continue;
          const guess = isWitch(id) ? pick(pool)
            : a.actionType === 'HUNTER_RETALIATE' ? weighted(pool, (t) => (isWitch(t) ? skill : 1))
            : pick(pool);
          const target = secret ? (agreed[a.actionType] ??= guess) : guess;
          s = submitNightActionInState(mode, id, a.actionType, target, `k${key++}`, s).state;
        }
      }
    } else if (s.phase === 'VOTING') {
      // Suspicion gathers around a few names; anything an investigator learned is shared.
      const known = new Set(living.flatMap((id) => s.players[id].privateResults)
        .filter((r) => r.result === 'WITCH' && r.targetPlayerId && s.players[r.targetPlayerId].isAlive)
        .map((r) => r.targetPlayerId!));
      const cleared = new Set(living.flatMap((id) => s.players[id].privateResults)
        .filter((r) => r.result === 'VILLAGE' || r.result === 'NOT_WITCH').map((r) => r.targetPlayerId!));
      const options = s.revoteCandidates ?? living;
      const talk = Object.fromEntries(options.map((id) => [id, Math.random() ** 2 * (isWitch(id) ? skill : cleared.has(id) ? 0.2 : 1)]));
      for (const id of living) {
        const others = options.filter((t) => t !== id);
        if (!others.length) continue;
        const exposed = others.filter((t) => known.has(t));
        const innocent = others.filter((t) => !isWitch(t));
        const target = isWitch(id)
          ? innocent.length ? weighted(innocent, (t) => talk[t] + 0.01) : null
          : exposed.length && Math.random() < 0.8 ? pick(exposed) : weighted(others, (t) => talk[t] + 0.01);
        s = applyVoteSubmission(id, target, `k${key++}`, s).state;
      }
    }
    s = mode.advancePhase(s);
  }
  return s.result!.winner === 'VILLAGE';
}

const rows: Array<[string, PlayableModeId, number[], (n: number) => Partial<RoomSettings>]> = [
  ['The Village', 'village', [6, 8, 10, 12], () => ({})],
  ['The Awakening', 'awakening', [7, 10, 13, 16], () => ({})],
  ['The Coven', 'coven', [9, 11, 14, 16], () => ({})],
  ['Afterlife', 'afterlife', [8, 9, 10, 11, 12, 13, 14, 15, 16], () => ({})],
  ['Enchanted Village', 'enchanted-village', [8, 9, 10, 11, 12, 13, 14, 15, 16], () => ({})],
  ...CHAOS_PRESETS.map((p): [string, PlayableModeId, number[], (n: number) => Partial<RoomSettings>] =>
    [`Chaos: ${p.name}`, 'chaos', [6, 8, 10, 12, 14, 16], (n) => p.settings(n)]),
];
console.log(`Village wins out of 100, ${GAMES} games each. Columns: skill ${SKILLS.join(', ')}`);
for (const [name, mode, sizes, extra] of rows) {
  if (ONLY && ONLY !== mode) continue;
  console.log(`\n${name}`);
  for (const n of sizes) {
    const cells = SKILLS.map((skill) => {
      let wins = 0;
      for (let i = 0; i < GAMES; i++) if (play(mode, n, skill, extra(n))) wins++;
      return String(Math.round((wins / GAMES) * 100)).padStart(4);
    });
    console.log(`${String(n).padStart(4)} players ${cells.join(' ')}`);
  }
}
