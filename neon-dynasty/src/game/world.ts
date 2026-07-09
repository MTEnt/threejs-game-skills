import type { SkillDef } from './data';

/**
 * The Jade Meridian world: a hub town and three field zones, Conquer-style.
 * Meridian Gate is the safe hub; the Ashfields are the low-level grind
 * fields; the Drowned Ring is the high-level field with open PK; the Ember
 * District is the free-fire PvP arena.
 */

export type ZoneId = 'meridian-gate' | 'ashfields' | 'drowned-ring' | 'ember-district';

export type MobTypeId = 'gutter-imp' | 'scrapjack' | 'aug-bandit' | 'shard-wraith';

/** Common combat stat block shared by adept classes and mobs. */
export interface CombatDef {
  id: string;
  name: string;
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

export interface MobDef {
  id: MobTypeId;
  name: string;
  level: number;
  hp: number;
  damage: number;
  attackInterval: number;
  attackRange: number;
  moveSpeed: number;
  /** passive: never initiates; defensive: retaliates; aggressive: hunts. */
  temper: 'passive' | 'defensive' | 'aggressive';
  aggroRadius: number;
  xpValue: number;
  shardChance: number;
  accent: string;
  /** Sprite sheet key prefix and world scale. */
  spriteKey: string;
  spriteScale: number;
}

export const MOBS: Record<MobTypeId, MobDef> = {
  'gutter-imp': {
    id: 'gutter-imp',
    name: 'Gutter Imp',
    level: 2,
    hp: 170,
    damage: 16,
    attackInterval: 1.4,
    attackRange: 1.8,
    moveSpeed: 4.6,
    temper: 'defensive',
    aggroRadius: 0,
    xpValue: 15,
    shardChance: 0.04,
    accent: '#7dd66b',
    spriteKey: 'gutter-imp',
    spriteScale: 0.95,
  },
  scrapjack: {
    id: 'scrapjack',
    name: 'Scrapjack',
    level: 9,
    hp: 430,
    damage: 44,
    attackInterval: 1.5,
    attackRange: 2.1,
    moveSpeed: 5.2,
    temper: 'defensive',
    aggroRadius: 0,
    xpValue: 34,
    shardChance: 0.08,
    accent: '#ffb638',
    spriteKey: 'scrapjack',
    spriteScale: 1.35,
  },
  'aug-bandit': {
    id: 'aug-bandit',
    name: 'Aug Bandit',
    level: 17,
    hp: 820,
    damage: 90,
    attackInterval: 1.15,
    attackRange: 2.2,
    moveSpeed: 6.6,
    temper: 'aggressive',
    aggroRadius: 9,
    xpValue: 75,
    shardChance: 0.16,
    accent: '#ff6b4d',
    spriteKey: 'aug-bandit',
    spriteScale: 1.42,
  },
  'shard-wraith': {
    id: 'shard-wraith',
    name: 'Shard Wraith',
    level: 27,
    hp: 1450,
    damage: 155,
    attackInterval: 1.7,
    attackRange: 9.5,
    moveSpeed: 5.4,
    temper: 'aggressive',
    aggroRadius: 11,
    xpValue: 165,
    shardChance: 0.35,
    accent: '#58ffc4',
    spriteKey: 'shard-wraith',
    spriteScale: 1.65,
  },
};

export interface PortalDef {
  x: number;
  z: number;
  toZone: ZoneId;
  toX: number;
  toZ: number;
  label: string;
}

export interface MobSpawnDef {
  type: MobTypeId;
  count: number;
  cx: number;
  cz: number;
  radius: number;
  respawnSeconds: number;
}

export interface ZoneDef {
  id: ZoneId;
  name: string;
  subtitle: string;
  halfSize: number;
  /** Safe zones forbid ALL damage (town). */
  safe: boolean;
  ground: string;
  /** Mirrored-repeat count for big organic fields (1 = single painting). */
  groundRepeat?: number;
  groundEmissive: string;
  groundEmissiveIntensity: number;
  fog: string;
  hemisphere: [sky: string, ground: string, intensity: number];
  towers: boolean;
  stalls: number;
  lanterns: number;
  /** Roaming adept AI (PvP ecology). 0 = mobs only. */
  adepts: number;
  spawnPads: Array<{ x: number; z: number }>;
  playerSpawn: { x: number; z: number };
  portals: PortalDef[];
  mobSpawns: MobSpawnDef[];
}

export const ZONES: Record<ZoneId, ZoneDef> = {
  'meridian-gate': {
    id: 'meridian-gate',
    name: 'Meridian Gate',
    subtitle: 'PROTECTED TOWN · THE CONCORD KEEPS THE PEACE',
    halfSize: 34,
    safe: true,
    ground: 'textures/ground-town.png',
    groundEmissive: '#ffe9c4',
    groundEmissiveIntensity: 0.3,
    fog: '#1c1424',
    hemisphere: ['#ffd9a0', '#2a1d30', 1.5],
    towers: true,
    stalls: 8,
    lanterns: 6,
    adepts: 0,
    spawnPads: [{ x: 0, z: 8 }],
    playerSpawn: { x: 0, z: 8 },
    portals: [
      { x: -29, z: 0, toZone: 'ashfields', toX: 152, toZ: 0, label: 'THE ASHFIELDS' },
      { x: 29, z: 0, toZone: 'drowned-ring', toX: -152, toZ: 0, label: 'THE DROWNED RING' },
      { x: 0, z: -29, toZone: 'ember-district', toX: 0, toZ: 29, label: 'EMBER DISTRICT · FREE-FIRE' },
    ],
    mobSpawns: [],
  },
  ashfields: {
    id: 'ashfields',
    name: 'The Ashfields',
    subtitle: 'SCAV FIELDS · LOW FLUX SATURATION',
    halfSize: 170,
    safe: false,
    ground: 'textures/ground-ashfields.png',
    groundRepeat: 3,
    groundEmissive: '#b8ffd9',
    groundEmissiveIntensity: 0.16,
    fog: '#241a12',
    hemisphere: ['#c9a37d', '#241812', 1.2],
    towers: false,
    stalls: 0,
    lanterns: 6,
    adepts: 0,
    spawnPads: [{ x: 156, z: 0 }],
    playerSpawn: { x: 156, z: 0 },
    portals: [{ x: 163, z: 0, toZone: 'meridian-gate', toX: -19, toZ: 0, label: 'MERIDIAN GATE' }],
    mobSpawns: [
      { type: 'gutter-imp', count: 9, cx: 110, cz: -50, radius: 22, respawnSeconds: 9 },
      { type: 'gutter-imp', count: 9, cx: 95, cz: 60, radius: 24, respawnSeconds: 9 },
      { type: 'gutter-imp', count: 9, cx: 40, cz: -95, radius: 24, respawnSeconds: 9 },
      { type: 'gutter-imp', count: 8, cx: 30, cz: 15, radius: 26, respawnSeconds: 9 },
      { type: 'scrapjack', count: 7, cx: -40, cz: -70, radius: 26, respawnSeconds: 14 },
      { type: 'scrapjack', count: 7, cx: -55, cz: 55, radius: 26, respawnSeconds: 14 },
      { type: 'scrapjack', count: 6, cx: -10, cz: 120, radius: 22, respawnSeconds: 14 },
      { type: 'aug-bandit', count: 6, cx: -120, cz: -35, radius: 24, respawnSeconds: 20 },
      { type: 'aug-bandit', count: 6, cx: -125, cz: 60, radius: 24, respawnSeconds: 20 },
    ],
  },
  'drowned-ring': {
    id: 'drowned-ring',
    name: 'The Drowned Ring',
    subtitle: 'THIRD RING CRASH SITE · OPEN PK · HIGH FLUX',
    halfSize: 170,
    safe: false,
    ground: 'textures/ground-drowned.png',
    groundRepeat: 3,
    groundEmissive: '#9ffce4',
    groundEmissiveIntensity: 0.24,
    fog: '#0c1a1c',
    hemisphere: ['#5f8f9f', '#0c1a20', 1.15],
    towers: false,
    stalls: 0,
    lanterns: 7,
    adepts: 6,
    spawnPads: [
      { x: -156, z: 0 },
      { x: 120, z: -110 },
      { x: 120, z: 110 },
    ],
    playerSpawn: { x: -156, z: 0 },
    portals: [{ x: -163, z: 0, toZone: 'meridian-gate', toX: 19, toZ: 0, label: 'MERIDIAN GATE' }],
    mobSpawns: [
      { type: 'aug-bandit', count: 7, cx: -70, cz: -60, radius: 26, respawnSeconds: 16 },
      { type: 'aug-bandit', count: 7, cx: -55, cz: 75, radius: 26, respawnSeconds: 16 },
      { type: 'aug-bandit', count: 6, cx: 10, cz: -110, radius: 24, respawnSeconds: 16 },
      { type: 'shard-wraith', count: 6, cx: 60, cz: 10, radius: 30, respawnSeconds: 26 },
      { type: 'shard-wraith', count: 5, cx: 130, cz: -20, radius: 24, respawnSeconds: 30 },
      { type: 'shard-wraith', count: 5, cx: 90, cz: 95, radius: 24, respawnSeconds: 30 },
    ],
  },
  'ember-district': {
    id: 'ember-district',
    name: 'Ember District',
    subtitle: 'FREE-FIRE ZONE 03 · EVERY KILL IS WITNESSED',
    halfSize: 36,
    safe: false,
    ground: 'textures/ground-painting.png',
    groundEmissive: '#cfeee4',
    groundEmissiveIntensity: 0.28,
    fog: '#140b26',
    hemisphere: ['#7d8cff', '#241535', 1.45],
    towers: true,
    stalls: 10,
    lanterns: 5,
    adepts: 12,
    spawnPads: [
      { x: -27, z: -27 },
      { x: 27, z: -27 },
      { x: -27, z: 27 },
      { x: 27, z: 27 },
    ],
    playerSpawn: { x: 0, z: 26 },
    portals: [{ x: 0, z: 33, toZone: 'meridian-gate', toX: 0, toZ: -19, label: 'MERIDIAN GATE' }],
    mobSpawns: [],
  },
};

/** Mutable world state read by movement clamps, minimap, and spawn logic. */
export const WORLD = {
  halfSize: ZONES['meridian-gate'].halfSize,
};

export const STARTING_ZONE: ZoneId = 'meridian-gate';

export interface SaveData {
  classId: string;
  level: number;
  xp: number;
  shardsAtk: number;
  shardsHp: number;
  zone: ZoneId;
  kills: number;
  deaths: number;
}

const SAVE_KEY = 'neon-dynasty-save-v1';

export function loadSave(): SaveData | null {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return null;
    const data = JSON.parse(raw) as SaveData;
    if (!data.classId || !ZONES[data.zone]) return null;
    return data;
  } catch {
    return null;
  }
}

export function writeSave(data: SaveData): void {
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify(data));
  } catch {
    // Storage may be unavailable (private mode); the grind just won't persist.
  }
}

export function clearSave(): void {
  try {
    localStorage.removeItem(SAVE_KEY);
  } catch {
    // ignore
  }
}
