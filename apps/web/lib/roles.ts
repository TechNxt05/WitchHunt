import { ROLES, SPIRITS } from '@witches/game-modes/roles';
import type { Faction, RoleId, SpiritId } from '@witches/shared-types';

export type CardId = RoleId | SpiritId;
export const cardFor = (id: CardId): { name: string; faction: Faction; abilityDescription: string } =>
  id === 'angel' || id === 'demon' ? SPIRITS[id] : ROLES[id];
export const roleArt = (role: CardId) => `/art/role-${role}.webp`;
export const villagerArt = (model: string) => `/art/villager-${model}.webp`;

export const FACTION: Record<Faction, { name: string; text: string; onPaper: string }> = {
  VILLAGE: { name: 'Village', text: 'text-ember', onPaper: 'text-ember-deep' },
  WITCH: { name: 'Coven', text: 'text-witch', onPaper: 'text-witch-deep' },
};

export function clock(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}
