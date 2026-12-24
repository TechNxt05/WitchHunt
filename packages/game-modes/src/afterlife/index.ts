import type { RoleId } from '@witches/shared-types';
import { RuledMode, STANDARD_RULES } from '../ruled/index.js';

/**
 * Sizes come from tools/balance. Without the Priest the coven won four games in
 * five at eight players, because two Witches is the fewest that lets a Demon act.
 */
export function getAfterlifeRoles(players: number): RoleId[] {
  const witches = players >= 13 ? 3 : 2;
  return [...Array<RoleId>(witches).fill('witch'), 'priest'];
}

export class AfterlifeMode extends RuledMode {
  constructor() {
    super({
      id: 'afterlife',
      deal: getAfterlifeRoles,
      rules: () => ({ ...STANDARD_RULES, spirits: true }),
    });
  }
}
