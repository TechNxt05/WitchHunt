/** Safe to import in the browser: no engine and no Node modules. */
import type { ChaosRules, RoleId, RoomSettings } from '@witches/shared-types';
import { GAME_MODE_CATALOG } from '../catalog.js';
import { ROLES } from '../roles.js';

const CHAOS = GAME_MODE_CATALOG.find((m) => m.id === 'chaos')!;

/** Roles a host can choose. Villagers are never chosen; they fill what is left. */
export const CHAOS_ROLES = CHAOS.roles.filter((id) => id !== 'villager');
export const COVEN_ROLES = CHAOS_ROLES.filter((id) => ROLES[id].faction === 'WITCH');
/** Most varied first, so a small table gets a mix rather than two of a kind. */
const GIFTED: RoleId[] = ['priest', 'powder-maker', 'cats-friend', 'banshee', 'guardian', 'hunter', 'oracle', 'tracker', 'hallowed', 'warden', 'seer'];

/** Only plain Witches can be dealt more than once. */
export const roleLimit = (id: RoleId) => (id === 'witch' ? 5 : 1);

export const DEFAULT_CHAOS: ChaosRules = {
  roles: { witch: 2, priest: 1, guardian: 1 },
  revealOnDeath: false,
  spirits: false,
  openVotes: false,
  onTie: 'NOBODY',
  startWith: 'NIGHT',
};

const total = (rules: ChaosRules, ids: RoleId[]) =>
  ids.reduce((sum, id) => sum + (rules.roles[id] ?? 0), 0);

export const covenCount = (rules: ChaosRules) => total(rules, COVEN_ROLES);

/** The fewest players this setup can be dealt to. */
export function playersNeeded(rules: ChaosRules): number {
  return Math.max(CHAOS.minPlayers, covenCount(rules) * 3, total(rules, CHAOS_ROLES));
}

/** What has to change before this many people can play. Empty means ready. */
export function chaosProblems(rules: ChaosRules, players: number): string[] {
  const problems: string[] = [];
  const coven = covenCount(rules);
  const chosen = total(rules, CHAOS_ROLES);
  if (coven === 0) problems.push('Add at least one role that sides with the coven.');
  if (coven * 3 > players) {
    problems.push(`A coven of ${coven} needs at least ${coven * 3} players, and there are ${players}. Remove a Witch or find more players.`);
  }
  if (chosen > players) {
    problems.push(`You chose ${chosen} roles for ${players} players. Remove ${chosen - players}.`);
  }
  for (const id of CHAOS_ROLES) {
    if ((rules.roles[id] ?? 0) > roleLimit(id)) {
      problems.push(`${ROLES[id].name} can be dealt ${roleLimit(id) === 1 ? 'only once' : `at most ${roleLimit(id)} times`}.`);
    }
  }
  return problems;
}

export interface ChaosPreset {
  id: string;
  name: string;
  hint: string;
  settings(seats: number): Partial<RoomSettings>;
}

const counts = (coven: RoleId[], gifted: RoleId[] = []) => {
  const roles: Partial<Record<RoleId, number>> = {};
  for (const id of [...coven, ...gifted]) roles[id] = (roles[id] ?? 0) + 1;
  return roles;
};
const covenOf = (size: number, first: RoleId[] = []) =>
  Array.from({ length: size }, (_, i): RoleId => first[i] ?? 'witch');

export const CHAOS_PRESETS: ChaosPreset[] = [
  {
    id: 'quick',
    name: 'Quick Village',
    hint: 'No gifts, short timers, roles shown at death.',
    settings: (seats) => ({
      discussionDurationSec: 60,
      votingDurationSec: 30,
      nightDurationSec: 20,
      chaos: { ...DEFAULT_CHAOS, roles: counts(covenOf(Math.floor(seats / 4))), revealOnDeath: true, onTie: 'REVOTE', startWith: 'DAY' },
    }),
  },
  {
    id: 'everything',
    name: 'Everything At Once',
    hint: 'As many different roles as there are seats.',
    settings: (seats) => {
      const coven = covenOf(Math.floor(seats / 3), ['assassin', 'hex-witch']);
      return { chaos: { ...DEFAULT_CHAOS, roles: counts(coven, GIFTED.slice(0, seats - coven.length)), spirits: true, onTie: 'REVOTE' } };
    },
  },
  {
    id: 'restless',
    name: 'Restless Dead',
    hint: 'Angels and Demons, a Banshee, and open votes.',
    settings: (seats) => ({
      chaos: { ...DEFAULT_CHAOS, roles: counts(covenOf(Math.floor(seats / 4)), ['banshee', 'priest']), spirits: true, openVotes: true },
    }),
  },
];

/** The chosen switches in words, for people about to press Ready. */
export function describeHouseRules(rules: ChaosRules): string[] {
  return [
    rules.startWith === 'DAY' ? 'The game opens by day, with a vote before the first night.' : 'The game opens at night.',
    rules.revealOnDeath ? 'Roles are shown when someone dies.' : 'Roles stay hidden until the end.',
    rules.openVotes ? 'Everyone can see votes as they are cast.' : 'Votes are secret until the count.',
    rules.onTie === 'REVOTE' ? 'A tie is voted on once more, between the tied players.' : 'A tie spares everyone.',
    ...(rules.spirits ? ['The dead act as Angels and Demons.'] : []),
  ];
}
