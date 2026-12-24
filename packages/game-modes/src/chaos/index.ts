import type { RoleId, RoomSettings } from '@witches/shared-types';
import { RuledMode } from '../ruled/index.js';
import { CHAOS_ROLES, DEFAULT_CHAOS, chaosProblems } from './rules.js';

const rulesOf = (settings: RoomSettings) => settings.chaos ?? DEFAULT_CHAOS;

export class ChaosMode extends RuledMode {
  constructor() {
    super({
      id: 'chaos',
      deal: (_players, settings) =>
        CHAOS_ROLES.flatMap((id) => Array<RoleId>(rulesOf(settings).roles[id] ?? 0).fill(id)),
      rules: (settings) => {
        const { roles: _roles, ...house } = rulesOf(settings);
        return house;
      },
      setupProblem: (settings, players) => chaosProblems(rulesOf(settings), players)[0] ?? null,
    });
  }
}
