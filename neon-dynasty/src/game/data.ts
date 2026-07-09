export type ClassId = 'ronin' | 'vector' | 'seraph';

export type SkillSlot = 'skill1' | 'skill2' | 'surge';

export interface SkillDef {
  id: string;
  name: string;
  energy: number;
  cooldown: number;
  /** Range at which the skill can be triggered (0 = self/cursor). */
  range: number;
  description: string;
}

export interface ClassDef {
  id: ClassId;
  name: string;
  lineage: string;
  tagline: string;
  baseHp: number;
  baseDamage: number;
  attackInterval: number;
  attackRange: number;
  moveSpeed: number;
  critChance: number;
  accent: string;
  accentSecondary: string;
  skill1: SkillDef;
  skill2: SkillDef;
  surge: SkillDef;
}

export const CLASSES: Record<ClassId, ClassDef> = {
  ronin: {
    id: 'ronin',
    name: 'RONIN',
    lineage: 'The Kaiju Line',
    tagline: 'Close in one leap. End it in two cuts.',
    baseHp: 900,
    baseDamage: 120,
    attackInterval: 1.0,
    attackRange: 2.2,
    moveSpeed: 7.2,
    critChance: 0.1,
    accent: '#ff4d6d',
    accentSecondary: '#ff9d7a',
    skill1: {
      id: 'line-cutter',
      name: 'Line Cutter',
      energy: 30,
      cooldown: 2.5,
      range: 9,
      description: 'Blade-arc pierces every fighter along a 9u line (150% dmg).',
    },
    skill2: {
      id: 'rift-step',
      name: 'Rift Step',
      energy: 25,
      cooldown: 6,
      range: 0,
      description: 'Resets Leap. Next hit deals +80% damage.',
    },
    surge: {
      id: 'kaiju-breaker',
      name: 'Kaiju Breaker',
      energy: 0,
      cooldown: 1,
      range: 9,
      description: 'Leap-slam: 300% damage to everything within 5u of impact.',
    },
  },
  vector: {
    id: 'vector',
    name: 'VECTOR',
    lineage: 'The Arc Wardens',
    tagline: 'An enemy you can touch is an enemy you failed to kill.',
    baseHp: 700,
    baseDamage: 95,
    attackInterval: 1.25,
    attackRange: 16,
    moveSpeed: 8.5,
    critChance: 0.15,
    accent: '#35e0ff',
    accentSecondary: '#9df2ff',
    skill1: {
      id: 'scatter-volley',
      name: 'Scatter Volley',
      energy: 30,
      cooldown: 3,
      range: 14,
      description: 'Five flechettes saturate a 40° cone (70% dmg each).',
    },
    skill2: {
      id: 'pin-shot',
      name: 'Pin Shot',
      energy: 25,
      cooldown: 5,
      range: 16,
      description: '130% damage and pins the target (60% slow, 1.2s).',
    },
    surge: {
      id: 'bullet-garden',
      name: 'Bullet Garden',
      energy: 0,
      cooldown: 1,
      range: 0,
      description: 'Empties the rail-bow: 2.5× attack speed for 8s.',
    },
  },
  seraph: {
    id: 'seraph',
    name: 'SERAPH',
    lineage: 'The Choir of the Grid',
    tagline: 'The Array is broken. We are what it prays through now.',
    baseHp: 760,
    baseDamage: 85,
    attackInterval: 1.25,
    attackRange: 13,
    moveSpeed: 7.2,
    critChance: 0.1,
    accent: '#ffd24d',
    accentSecondary: '#fff0b8',
    skill1: {
      id: 'thunderlash',
      name: 'Thunderlash',
      energy: 35,
      cooldown: 2.5,
      range: 13,
      description: '240% lightning; chains to 2 nearby enemies at 65%.',
    },
    skill2: {
      id: 'mend-protocol',
      name: 'Mend Protocol',
      energy: 40,
      cooldown: 8,
      range: 0,
      description: 'The congregation knits flesh: heal 35% max HP.',
    },
    surge: {
      id: 'overload',
      name: 'Overload',
      energy: 0,
      cooldown: 1,
      range: 0,
      description: 'The sky remembers the Array: 5 strikes × 160% over 4s.',
    },
  },
};

export const COMBAT = {
  damageVariance: 0.15,
  critMultiplier: 1.6,
  leapRange: 8,
  leapAirtime: 0.45,
  leapCooldown: 0.9,
  reacquireDelay: 0.6,
  energyMax: 100,
  energyRegen: 8,
  energyRegenOoc: 12,
  surgePerAutoHit: 6,
  surgePerSkillHit: 9,
  surgePerHitTaken: 5,
  surgeDecayOoc: 1,
  oocSeconds: 4,
  hpPerLevel: 0.06,
  dmgPerLevel: 0.05,
  shardAtkBonus: 0.04,
  shardHpBonus: 0.05,
  xpKillBase: 45,
  pkPerKill: 30,
  pkDecayPerSec: 0.5,
  pkRedThreshold: 30,
  pkBlackThreshold: 100,
  blackNameDamageTaken: 1.1,
  blackNameClear: 40,
  respawnSeconds: 3,
  spawnProtectSeconds: 2,
  lootPickupRadius: 1.3,
  /** Fraction of current-level XP progress lost on death. */
  xpDeathPenalty: 0.25,
  /** Dropped shards fade back into the ring-core after this many seconds. */
  orbTtlSeconds: 20,
  /** AI fighters stop hoarding shards past this stack (anti-snowball). */
  botShardCap: 8,
  /** AI fighters only open fire from roughly on-screen distance. */
  botMaxAttackRange: 11.5,
} as const;

export function xpForLevel(level: number): number {
  return Math.round(80 * Math.pow(level, 1.35));
}

export type PkFlag = 'white' | 'red' | 'black';

export function pkFlagFor(points: number): PkFlag {
  if (points >= COMBAT.pkBlackThreshold) return 'black';
  if (points >= COMBAT.pkRedThreshold) return 'red';
  return 'white';
}

export const PK_COLORS: Record<PkFlag, string> = {
  white: '#f2f5ff',
  red: '#ff5252',
  black: '#c026ff',
};

/** Syndicate adept names for AI fighters, drawn from the three lineages. */
export const BOT_NAMES: Array<{ name: string; classId: ClassId }> = [
  { name: 'Ashfall Kite', classId: 'ronin' },
  { name: 'Brakelight Hymn', classId: 'seraph' },
  { name: 'Cold Meridian', classId: 'vector' },
  { name: 'Duskwire', classId: 'ronin' },
  { name: 'Ember Notary', classId: 'seraph' },
  { name: 'Fivepoint Static', classId: 'vector' },
  { name: 'Gutter Saint Yu', classId: 'seraph' },
  { name: 'Halogen Widow', classId: 'vector' },
  { name: 'Iron Pilgrim', classId: 'ronin' },
  { name: 'Jade Recursion', classId: 'seraph' },
  { name: 'Knifebird', classId: 'vector' },
  { name: 'Low Orbit Ghost', classId: 'ronin' },
];

export const ARENA = {
  halfSize: 36,
  plazaRadius: 10,
  spawnPads: [
    { x: -27, z: -27 },
    { x: 27, z: -27 },
    { x: -27, z: 27 },
    { x: 27, z: 27 },
  ],
} as const;

export const BOT_COUNT = 12;
