import * as THREE from 'three';
import type { Fighter } from '../entities/Fighter';
import type { LootOrb } from '../entities/LootOrb';
import type { SkillSlot } from '../game/data';
import { COMBAT } from '../game/data';
import { WORLD } from '../game/world';

/** Surface the bot controller needs from the game orchestrator. */
export interface BotGameApi {
  fighters: Fighter[];
  lootOrbs: LootOrb[];
  rng(): number;
  useSkill(fighter: Fighter, slot: SkillSlot): boolean;
  leap(fighter: Fighter, toward: THREE.Vector3): boolean;
  /** 0 disables targeting (used for deterministic screenshots), 1 is full. */
  aggression: number;
}

const AGGRO_RADIUS = 16;

/**
 * FSM adept: roam the district, pick fights (bots fight each other too — the
 * PK ecology), kite or gap-close by class, leap-dodge under melee pressure,
 * heal when hurt, loot when idle, and hunt black names for the bounty.
 */
export class BotController {
  private thinkTimer: number;
  private readonly scratch = new THREE.Vector3();

  constructor(readonly fighter: Fighter, seedOffset: number) {
    this.thinkTimer = 0.1 + seedOffset * 0.07;
  }

  update(delta: number, api: BotGameApi): void {
    const self = this.fighter;
    if (!self.alive || self.airborne) return;

    this.thinkTimer -= delta;
    if (this.thinkTimer > 0) return;
    this.thinkTimer = 0.3 + api.rng() * 0.25;

    if (api.aggression <= 0) {
      self.setTarget(null, false);
      self.destination = null;
      return;
    }

    const hurt = self.hp / self.maxHp;

    // Panic layer: heal, then leap out of melee pressure.
    if (self.def.id === 'seraph' && hurt < 0.55 && (self.cooldowns['mend-protocol'] ?? 0) <= 0) {
      api.useSkill(self, 'skill2');
    }
    const threat = this.nearestThreat(api);
    if (hurt < 0.28 && threat && api.rng() < 0.75) {
      this.scratch.copy(self.position).sub(threat.position).setY(0);
      if (this.scratch.lengthSq() < 0.01) this.scratch.set(1, 0, 0);
      this.scratch.normalize().multiplyScalar(8).add(self.position);
      if (api.leap(self, this.scratch)) return;
    }

    // Leap-dodge: a melee attacker breathing on us is the classic jump cue.
    if (threat && threat.def.attackRange < 4 && threat.distanceTo(self) < 3.2 && api.rng() < 0.35 * api.aggression) {
      const side = api.rng() > 0.5 ? 1 : -1;
      this.scratch.copy(self.position).sub(threat.position).setY(0).normalize();
      const px = -this.scratch.z * side;
      const pz = this.scratch.x * side;
      this.scratch.set(px, 0, pz).multiplyScalar(7).add(self.position);
      if (api.leap(self, this.scratch)) return;
    }

    // Target acquisition.
    let target = self.target;
    if (!target || !target.alive || api.rng() < 0.06) {
      target = this.pickTarget(api);
      self.setTarget(target, target !== null);
    }

    if (target && target.alive) {
      const dist = self.distanceTo(target);

      // Class positioning.
      if (self.def.id === 'ronin' && dist > 3.5 && dist < 11 && api.rng() < 0.5) {
        api.leap(self, target.position); // gap-close onto them
      } else if (self.def.id === 'vector' && dist < 6 && api.rng() < 0.7) {
        // Kite: back off along the threat axis, then re-engage next think.
        this.scratch.copy(self.position).sub(target.position).setY(0).normalize().multiplyScalar(7).add(self.position);
        this.clampToArena(this.scratch);
        self.moveTo(this.scratch);
        return;
      }

      self.setTarget(target, true);

      // Surge only lands with a live target in payoff range — no wasted casts.
      if (self.surge >= 100) {
        const surgeRange = self.def.id === 'ronin' ? 9 : self.def.id === 'seraph' ? 10 : 14;
        if (dist <= surgeRange) api.useSkill(self, 'surge');
      }

      // Skills when in range — capped like autos so nothing arrives from
      // beyond the visible screen edge.
      if (dist <= Math.min(self.def.attackRange, COMBAT.botMaxAttackRange) + 1) {
        if (api.rng() < 0.55) api.useSkill(self, 'skill1');
        else if (self.def.id === 'vector' && api.rng() < 0.4) api.useSkill(self, 'skill2');
        else if (self.def.id === 'ronin' && api.rng() < 0.25) api.useSkill(self, 'skill2');
      }
      return;
    }

    // No fight available: loot, then roam toward the plaza drama.
    const orb = this.nearestOrb(api);
    if (orb) {
      self.moveTo(orb.group.position);
      return;
    }
    if (!self.destination) {
      const toward = api.rng() < 0.55 ? 10 : WORLD.halfSize - 6;
      const angle = api.rng() * Math.PI * 2;
      this.scratch.set(Math.cos(angle) * toward * api.rng(), 0, Math.sin(angle) * toward * api.rng());
      self.moveTo(this.scratch);
    }
  }

  private pickTarget(api: BotGameApi): Fighter | null {
    const self = this.fighter;
    let best: Fighter | null = null;
    let bestScore = -Infinity;
    for (const other of api.fighters) {
      if (other === self || !other.alive || other.protectTimer > 0) continue;
      const dist = self.distanceTo(other);
      if (dist > AGGRO_RADIUS * api.aggression) continue;
      let score = -dist;
      if (other.kind === 'adept') score += 6; // PK is the day job; mobs are chores
      if (other.pkFlag === 'black') score += 14; // bounty hunting
      if (other.pkFlag === 'red') score += 5;
      if (other.hp / other.maxHp < 0.4) score += 2; // finish the wounded (kept mild: assist XP handles the rest)
      if (score > bestScore) {
        bestScore = score;
        best = other;
      }
    }
    return best;
  }

  private nearestThreat(api: BotGameApi): Fighter | null {
    const self = this.fighter;
    let best: Fighter | null = null;
    let bestDist = Infinity;
    for (const other of api.fighters) {
      if (other === self || !other.alive) continue;
      if (other.target !== self || !other.attackIntent) continue;
      const dist = self.distanceTo(other);
      if (dist < bestDist) {
        bestDist = dist;
        best = other;
      }
    }
    return best;
  }

  private nearestOrb(api: BotGameApi): LootOrb | null {
    const self = this.fighter;
    let best: LootOrb | null = null;
    let bestDist = 7;
    for (const orb of api.lootOrbs) {
      if (!orb.active) continue;
      const dist = this.scratch.copy(orb.group.position).sub(self.position).setY(0).length();
      if (dist < bestDist) {
        bestDist = dist;
        best = orb;
      }
    }
    return best;
  }

  private clampToArena(point: THREE.Vector3): void {
    const margin = WORLD.halfSize - 1.5;
    point.x = THREE.MathUtils.clamp(point.x, -margin, margin);
    point.z = THREE.MathUtils.clamp(point.z, -margin, margin);
  }
}
