import type { GameMode } from '@witches/game-core';
import type { PlayableModeId } from '@witches/shared-types';
import { AwakeningMode } from './awakening/index.js';
import { AfterlifeMode } from './afterlife/index.js';
import { ChaosMode } from './chaos/index.js';
import { CovenMode } from './coven/index.js';
import { EnchantedVillageMode } from './enchanted-village/index.js';
import { VillageMode } from './village/index.js';

export * from './roles.js';
export * from './catalog.js';
export * from './village/index.js';
export * from './awakening/index.js';
export * from './coven/index.js';
export * from './ruled/index.js';
export * from './afterlife/index.js';
export * from './enchanted-village/index.js';
export * from './chaos/index.js';
export * from './chaos/rules.js';

const modeRegistry: Record<PlayableModeId, GameMode> = {
  village: new VillageMode(),
  awakening: new AwakeningMode(),
  coven: new CovenMode(),
  afterlife: new AfterlifeMode(),
  'enchanted-village': new EnchantedVillageMode(),
  chaos: new ChaosMode(),
};

export function getGameMode(modeId: PlayableModeId): GameMode {
  const mode = modeRegistry[modeId];
  if (!mode) {
    throw new Error(`Unsupported or unplayable game mode: ${modeId}`);
  }
  return mode;
}

export function getAllPlayableModes(): GameMode[] {
  return Object.values(modeRegistry);
}
