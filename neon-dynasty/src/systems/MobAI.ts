import * as THREE from 'three';
import type { Fighter } from '../entities/Fighter';
import type { MobDef } from '../game/world';

/** Surface the mob controller needs from the game orchestrator. */
export interface MobGameApi {
  fighters: Fighter[];
  rng(): number;
}

/**
 * Field monster brain, Conquer-style: wander the spawn cluster; aggressive
 * types hunt any adept in radius; every type retaliates when struck; leash
 * home (and heal) when kited too far from the cluster.
 */
export class MobController {
  private thinkTimer: number;
  private readonly scratch = new THREE.Vector3();

  constructor(
    readonly fighter: Fighter,
    readonly def: MobDef,
    readonly home: { x: number; z: number; radius: number },
    seedOffset: number,
  ) {
    this.thinkTimer = 0.2 + seedOffset * 0.09;
  }

  update(delta: number, api: MobGameApi): void {
    const self = this.fighter;
    if (!self.alive) return;

    this.thinkTimer -= delta;
    if (this.thinkTimer > 0) return;
    this.thinkTimer = 0.4 + api.rng() * 0.3;

    const homeDist = Math.hypot(self.position.x - this.home.x, self.position.z - this.home.z);

    // Leash: kited too far — drop everything, walk home, shrug off wounds.
    if (homeDist > this.home.radius + 16) {
      self.setTarget(null, false);
      self.damageContributors.clear();
      self.hp = Math.min(self.maxHp, self.hp + self.maxHp * 0.5);
      this.scratch.set(this.home.x, 0, this.home.z);
      self.moveTo(this.scratch);
      return;
    }

    // Keep an existing fight going (retaliation targets are set by the game
    // when the mob takes damage).
    if (self.target?.alive) {
      self.setTarget(self.target, true);
      return;
    }

    // Aggressive tempers hunt adepts that stray into the cluster.
    if (this.def.temper === 'aggressive') {
      let best: Fighter | null = null;
      let bestDist = this.def.aggroRadius;
      for (const other of api.fighters) {
        if (other === self || !other.alive || other.kind === 'mob') continue;
        if (other.protectTimer > 0) continue;
        const dist = self.distanceTo(other);
        if (dist < bestDist) {
          bestDist = dist;
          best = other;
        }
      }
      if (best) {
        self.setTarget(best, true);
        return;
      }
    }

    // Wander the cluster.
    if (!self.destination && api.rng() < 0.5) {
      const angle = api.rng() * Math.PI * 2;
      const radius = api.rng() * this.home.radius;
      this.scratch.set(this.home.x + Math.cos(angle) * radius, 0, this.home.z + Math.sin(angle) * radius);
      self.moveTo(this.scratch);
    }
  }
}
