import type { Faction, RoleDefinition, RoleId, SpiritId } from '@witches/shared-types';

export const ROLES: Record<RoleId, RoleDefinition> = {
  villager: {
    id: 'villager',
    name: 'Villager',
    faction: 'VILLAGE',
    summary: 'An ordinary citizen of the village.',
    abilityDescription:
      'You have no special nighttime ability. Observe closely, debate during the day, and vote to unmask the Witches.',
  },
  witch: {
    id: 'witch',
    name: 'Witch',
    faction: 'WITCH',
    summary: 'A secret member of the coven who hunts under cover of night.',
    abilityDescription:
      'Each night, vote with your fellow Witches to eliminate one living non-Witch player.',
    nightAction: 'WITCH_KILL',
  },
  priest: {
    id: 'priest',
    name: 'Priest',
    faction: 'VILLAGE',
    summary: 'A spiritual investigator who senses dark magic.',
    abilityDescription:
      'Each night, investigate one living player to learn whether they are a Witch or Not Witch. Cannot investigate yourself.',
    nightAction: 'PRIEST_INVESTIGATE',
  },
  guardian: {
    id: 'guardian',
    name: 'Guardian',
    faction: 'VILLAGE',
    summary: 'A sworn protector of the village.',
    abilityDescription:
      'Each night, choose one living player to shield from a Witch attack. Cannot protect yourself or the same player two nights in a row.',
    nightAction: 'GUARDIAN_PROTECT',
  },
  oracle: {
    id: 'oracle',
    name: 'Oracle',
    faction: 'VILLAGE',
    summary: 'Blessed with a single prophetic vision at the start of the game.',
    abilityDescription:
      'At game start, you receive one secret omen naming two players—at least one of whom is a Witch.',
  },
  seer: {
    id: 'seer',
    name: 'Seer',
    faction: 'VILLAGE',
    summary: 'An arcane scholar who peers into true allegiances.',
    abilityDescription:
      'Each night, investigate one living player to learn their true faction (Village or Witch). Cannot investigate yourself.',
    nightAction: 'SEER_INVESTIGATE',
  },
  warden: {
    id: 'warden',
    name: 'Warden',
    faction: 'VILLAGE',
    summary: 'A vigilant sentinel guarding the village gates.',
    abilityDescription:
      'Each night, protect one living player from the Witch kill. Cannot protect yourself or the same player on consecutive nights.',
    nightAction: 'WARDEN_PROTECT',
  },
  hunter: {
    id: 'hunter',
    name: 'Hunter',
    faction: 'VILLAGE',
    summary: 'A seasoned tracker who refuses to fall alone.',
    abilityDescription:
      'Once per game, if you are killed by the Witch faction at night, you may immediately take one living player down with you. Everyone then learns that you were the Hunter.',
    nightAction: 'HUNTER_RETALIATE',
    usesPerGame: 1,
  },
  tracker: {
    id: 'tracker',
    name: 'Tracker',
    faction: 'VILLAGE',
    summary: 'Follows footprints in the dark.',
    abilityDescription:
      'Once per game at night, watch a living player to learn whether they performed an eligible nighttime action (without revealing their target or role).',
    nightAction: 'TRACKER_WATCH',
    usesPerGame: 1,
  },
  'hex-witch': {
    id: 'hex-witch',
    name: 'Hex Witch',
    faction: 'WITCH',
    summary: 'A cunning witch who disrupts village investigations.',
    abilityDescription:
      'Participates in the nightly Witch kill. Once per game, may also hex one player to block their investigative ability for that night.',
    nightAction: 'HEX_WITCH_BLOCK',
    usesPerGame: 1,
  },
  'powder-maker': {
    id: 'powder-maker',
    name: 'Powder-Maker',
    faction: 'VILLAGE',
    summary: 'Keeps a keg by the bed and one eye open.',
    abilityDescription:
      'If the coven kills you at night, the powder goes off and takes one of the Witches who chose you, picked at random. It does nothing if you are hanged or struck by the Assassin.',
  },
  'cats-friend': {
    id: 'cats-friend',
    name: 'Cat’s Friend',
    faction: 'VILLAGE',
    summary: 'The cats have lent them a life.',
    abilityDescription:
      'You survive the first time you would die, by night or by rope. If the rope snaps, everyone sees it. If you survive a night, only you know.',
  },
  banshee: {
    id: 'banshee',
    name: 'Banshee',
    faction: 'VILLAGE',
    summary: 'Her last cry tells the truth.',
    abilityDescription:
      'When you die, however it happens, the whole village learns how many Witches are still alive.',
  },
  hallowed: {
    id: 'hallowed',
    name: 'Hallowed',
    faction: 'VILLAGE',
    summary: 'Born at midnight in the chapel. Dark magic slides off.',
    abilityDescription:
      'The coven’s nightly attack cannot kill you. The rope can, and so can the Assassin.',
  },
  assassin: {
    id: 'assassin',
    name: 'Assassin',
    faction: 'WITCH',
    summary: 'The coven’s quiet blade.',
    abilityDescription:
      'You vote with the coven each night. Once per game, from the second night, you may choose the victim alone. Your blade replaces the coven’s attack. It cuts through the Hallowed and never sets off the powder.',
    nightAction: 'ASSASSIN_STRIKE',
    usesPerGame: 1,
  },
};

/** What the dead become. Never dealt; decided by the side you were on. */
export const SPIRITS: Record<
  SpiritId,
  { id: SpiritId; name: string; faction: Faction; abilityDescription: string }
> = {
  angel: {
    id: 'angel',
    name: 'Angel',
    faction: 'VILLAGE',
    abilityDescription:
      'Each night the Angels vote together to bless one living player, who survives a Witch attack that night. Each player can be blessed only once per game. A tie blesses nobody.',
  },
  demon: {
    id: 'demon',
    name: 'Demon',
    faction: 'WITCH',
    abilityDescription:
      'Each night the Demons vote together to haunt one living player, whose ballot is not counted the next day. Nobody can be haunted two nights in a row. A tie haunts nobody.',
  },
};
