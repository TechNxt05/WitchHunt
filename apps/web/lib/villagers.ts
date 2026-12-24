/**
 * The eight villagers a player can appear as. Ids are the original avatar ids,
 * so profiles saved before the redesign keep working. A villager says nothing
 * about a player's secret role.
 */
export const VILLAGERS = [
  { id: 'moon', model: 'midwife', name: 'Midwife' },
  { id: 'flame', model: 'lamplighter', name: 'Lamplighter' },
  { id: 'crystal', model: 'herbalist', name: 'Herbalist' },
  { id: 'shield', model: 'blacksmith', name: 'Blacksmith' },
  { id: 'eye', model: 'widow', name: 'Widow' },
  { id: 'sword', model: 'woodcutter', name: 'Woodcutter' },
  { id: 'ghost', model: 'gravedigger', name: 'Gravedigger' },
  { id: 'crown', model: 'elder', name: 'Elder' },
] as const;

export type Villager = (typeof VILLAGERS)[number];
export type VillagerModel = Villager['model'];

export function villagerFor(avatar: string): Villager {
  return VILLAGERS.find((v) => v.id === avatar) ?? VILLAGERS[0];
}
