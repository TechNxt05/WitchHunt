import type { RoleId } from '@witches/shared-types';
import { RuledMode, STANDARD_RULES } from '../ruled/index.js';

/** Sizes come from tools/balance. */
export function getEnchantedRoles(players: number): RoleId[] {
  const coven = players >= 16 ? 4 : players >= 11 ? 3 : 2;
  const roles: RoleId[] = ['assassin'];
  while (roles.length < coven) roles.push('witch');
  roles.push('powder-maker', 'cats-friend', 'banshee');
  if (players >= 11) roles.push('hallowed');
  return roles;
}

export class EnchantedVillageMode extends RuledMode {
  constructor() {
    super({
      id: 'enchanted-village',
      deal: getEnchantedRoles,
      rules: () => STANDARD_RULES,
    });
  }
}
