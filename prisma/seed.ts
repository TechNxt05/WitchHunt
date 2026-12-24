import { PrismaClient } from '@prisma/client';
import { ROLES } from '../packages/game-modes/src/roles';

const prisma = new PrismaClient();

async function main() {
  console.log('Seeding WITCHES database...');

  const modeMapping: Record<string, string> = {
    villager: 'village',
    witch: 'village',
    priest: 'awakening',
    guardian: 'awakening',
    oracle: 'awakening',
    seer: 'coven',
    warden: 'coven',
    hunter: 'coven',
    tracker: 'coven',
    'hex-witch': 'coven',
    'powder-maker': 'enchanted-village',
    'cats-friend': 'enchanted-village',
    banshee: 'enchanted-village',
    hallowed: 'enchanted-village',
    assassin: 'enchanted-village',
  };

  for (const role of Object.values(ROLES)) {
    await prisma.roleDefinitionRecord.upsert({
      where: { id: role.id },
      update: {
        name: role.name,
        faction: role.faction,
        summary: role.summary,
        abilityDescription: role.abilityDescription,
        modeId: modeMapping[role.id] ?? 'village',
      },
      create: {
        id: role.id,
        name: role.name,
        faction: role.faction,
        summary: role.summary,
        abilityDescription: role.abilityDescription,
        modeId: modeMapping[role.id] ?? 'village',
      },
    });
  }

  console.log('Seed completed.');
}

main()
  .catch((err) => {
    console.error('Seed error:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
