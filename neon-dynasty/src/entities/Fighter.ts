import * as THREE from 'three';
import type { ClassId, PkFlag } from '../game/data';
import { CLASSES, COMBAT, pkFlagFor } from '../game/data';
import type { CombatDef } from '../game/world';
import { WORLD } from '../game/world';
import { createCharacterRig, type CharacterRig } from './CharacterMesh';
import type { SpriteRig } from './SpriteCharacters';

export interface Obstacle {
  x: number;
  z: number;
  r: number;
}

/** Callbacks the fighter raises into the game orchestrator. */
export interface FighterEvents {
  requestAuto(attacker: Fighter, target: Fighter): void;
  onLeapStart(fighter: Fighter): void;
  onLeapLand(fighter: Fighter): void;
}

let nextFighterId = 1;

export type FighterKind = 'adept' | 'mob';

export interface MobMeta {
  xpValue: number;
  shardChance: number;
}

export class Fighter {
  readonly id = nextFighterId++;
  readonly def: CombatDef;
  readonly rig: CharacterRig;
  readonly group: THREE.Group;
  readonly hitProxy: THREE.Mesh;
  /** Baked 2.5D sprite body (lives in the game's sprite layer). */
  spriteRig: SpriteRig | null = null;

  alive = true;
  isPlayer = false;
  readonly kind: FighterKind;
  /** Present only on mobs: grind rewards. */
  mobMeta: MobMeta | null = null;
  /** Spawner callback fired on death (mobs). */
  onMobDeath: (() => void) | null = null;
  private movedThisFrame = false;

  // Progression
  level = 1;
  xp = 0;
  shardsAtk = 0;
  shardsHp = 0;

  // Vitals
  hp: number;
  energy: number = COMBAT.energyMax;
  surge = 0;

  // PK ledger
  pkPoints = 0;
  kills = 0;
  deaths = 0;

  // Combat state
  /** Damage dealt to this fighter since spawn, by attacker id (assist XP). */
  readonly damageContributors = new Map<number, number>();
  target: Fighter | null = null;
  attackIntent = false;
  attackTimer = 0;
  attackAnim = 0;
  readonly cooldowns: Record<string, number> = {};
  leapCooldown = 0;
  reacquireTimer = 0;
  inCombatTimer = 0;
  protectTimer = 0;
  respawnTimer = 0;

  // Buffs / debuffs
  slowTimer = 0;
  slowFactor = 1;
  hasteTimer = 0;
  hasteFactor = 1;
  nextHitBonus = 0;
  overloadTicks = 0;
  overloadTimer = 0;

  // Movement
  destination: THREE.Vector3 | null = null;
  airborne = false;
  private leapT = 0;
  private readonly leapFrom = new THREE.Vector3();
  private readonly leapTo = new THREE.Vector3();
  private facing = 0;
  private runPhase = 0;
  private readonly scratch = new THREE.Vector3();

  constructor(
    readonly name: string,
    def: CombatDef,
    kind: FighterKind = 'adept',
  ) {
    this.def = def;
    this.kind = kind;
    this.hp = this.maxHp;
    // Procedural placeholder body: mobs borrow the nearest class silhouette
    // until their sprite sheet attaches.
    const rigClass: ClassId = def.id in CLASSES ? (def.id as ClassId) : 'ronin';
    this.rig = createCharacterRig(rigClass);
    this.group = this.rig.root;

    this.hitProxy = new THREE.Mesh(
      new THREE.CylinderGeometry(0.85, 0.85, 2.3, 8),
      new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }),
    );
    this.hitProxy.position.y = 1.15;
    this.hitProxy.userData.fighterId = this.id;
    this.group.add(this.hitProxy);
  }

  get maxHp(): number {
    return Math.round(
      this.def.baseHp *
        (1 + COMBAT.hpPerLevel * (this.level - 1)) *
        (1 + COMBAT.shardHpBonus * this.shardsHp),
    );
  }

  get autoDamage(): number {
    return (
      this.def.baseDamage *
      (1 + COMBAT.dmgPerLevel * (this.level - 1)) *
      (1 + COMBAT.shardAtkBonus * this.shardsAtk)
    );
  }

  get moveSpeed(): number {
    return this.def.moveSpeed * this.slowFactor;
  }

  get pkFlag(): PkFlag {
    return pkFlagFor(this.pkPoints);
  }

  get inCombat(): boolean {
    return this.inCombatTimer > 0;
  }

  get position(): THREE.Vector3 {
    return this.group.position;
  }

  markCombat(): void {
    this.inCombatTimer = COMBAT.oocSeconds;
  }

  gainSurge(amount: number): void {
    this.surge = THREE.MathUtils.clamp(this.surge + amount, 0, 100);
  }

  spendEnergy(amount: number): boolean {
    if (this.energy < amount) return false;
    this.energy -= amount;
    return true;
  }

  moveTo(point: THREE.Vector3): void {
    if (!this.alive) return;
    this.destination = point.clone();
    this.destination.y = 0;
    this.attackIntent = false;
  }

  setTarget(target: Fighter | null, attack: boolean): void {
    this.target = target;
    this.attackIntent = attack && target !== null;
    if (this.attackIntent) this.destination = null;
  }

  /** Swap visuals to the baked sprite body (procedural rig hides). */
  attachSpriteRig(rig: SpriteRig): void {
    if (this.spriteRig) return;
    this.spriteRig = rig;
    this.rig.body.visible = false;
  }

  get isMoving(): boolean {
    return this.movedThisFrame;
  }

  tryLeap(toward: THREE.Vector3, events: FighterEvents): boolean {
    if (!this.alive || this.airborne || this.leapCooldown > 0) return false;
    this.leapFrom.copy(this.position);
    this.scratch.copy(toward).setY(0).sub(this.leapFrom).setY(0);
    const dist = Math.min(this.scratch.length(), COMBAT.leapRange);
    if (dist < 1) return false;
    this.scratch.normalize().multiplyScalar(dist);
    this.leapTo.copy(this.leapFrom).add(this.scratch);
    const margin = WORLD.halfSize - 1;
    this.leapTo.x = THREE.MathUtils.clamp(this.leapTo.x, -margin, margin);
    this.leapTo.z = THREE.MathUtils.clamp(this.leapTo.z, -margin, margin);
    this.airborne = true;
    this.leapT = 0;
    this.leapCooldown = COMBAT.leapCooldown;
    this.destination = null;
    this.facing = Math.atan2(this.scratch.x, this.scratch.z);
    events.onLeapStart(this);
    return true;
  }

  update(delta: number, events: FighterEvents, obstacles: Obstacle[]): void {
    if (!this.alive) return;
    this.movedThisFrame = false;

    // Timers
    this.leapCooldown = Math.max(0, this.leapCooldown - delta);
    this.reacquireTimer = Math.max(0, this.reacquireTimer - delta);
    this.inCombatTimer = Math.max(0, this.inCombatTimer - delta);
    this.protectTimer = Math.max(0, this.protectTimer - delta);
    this.attackAnim = Math.max(0, this.attackAnim - delta * 3.2);
    for (const key of Object.keys(this.cooldowns)) {
      this.cooldowns[key] = Math.max(0, this.cooldowns[key] - delta);
    }
    if (this.slowTimer > 0) {
      this.slowTimer -= delta;
      if (this.slowTimer <= 0) this.slowFactor = 1;
    }
    if (this.hasteTimer > 0) {
      this.hasteTimer -= delta;
      if (this.hasteTimer <= 0) this.hasteFactor = 1;
    }

    // Resources
    const regen = this.inCombat ? COMBAT.energyRegen : COMBAT.energyRegenOoc;
    this.energy = Math.min(COMBAT.energyMax, this.energy + regen * delta);
    if (!this.inCombat) {
      this.surge = Math.max(0, this.surge - COMBAT.surgeDecayOoc * delta);
    }

    if (this.airborne) {
      this.updateLeap(delta, events);
    } else {
      this.updateGroundMovement(delta, obstacles);
    }

    // Auto-attack: face the target and fire on interval when in range.
    if (this.target && !this.target.alive) this.setTarget(null, false);
    this.attackTimer = Math.max(0, this.attackTimer - delta * this.hasteFactor);
    if (
      this.attackIntent &&
      this.target &&
      !this.airborne &&
      this.reacquireTimer <= 0 &&
      !this.target.airborne
    ) {
      // Bots engage only from (roughly) on-screen range; the player keeps the
      // full spec range. Taking tracer fire from offscreen actors is unfair.
      const range = this.isPlayer
        ? this.def.attackRange
        : Math.min(this.def.attackRange, COMBAT.botMaxAttackRange);
      const dist = this.distanceTo(this.target);
      if (dist <= range) {
        this.destination = null;
        this.facing = this.angleTo(this.target.position);
        if (this.attackTimer <= 0) {
          this.attackTimer = this.def.attackInterval;
          this.attackAnim = 1;
          this.spriteRig?.playAttack(Math.min(this.def.attackInterval / this.hasteFactor, 1.1));
          events.requestAuto(this, this.target);
        }
      } else {
        // Chase into range, Conquer-style.
        this.stepToward(this.target.position, delta, obstacles);
      }
    }

    this.animate(delta);
  }

  distanceTo(other: Fighter): number {
    return this.scratch.copy(other.position).sub(this.position).setY(0).length();
  }

  angleTo(point: THREE.Vector3): number {
    return Math.atan2(point.x - this.position.x, point.z - this.position.z);
  }

  /** Reset transient combat state for (re)spawn. */
  respawn(at: THREE.Vector3): void {
    this.alive = true;
    this.hp = this.maxHp;
    this.energy = COMBAT.energyMax;
    this.surge = Math.min(this.surge, 40);
    this.target = null;
    this.attackIntent = false;
    this.destination = null;
    this.airborne = false;
    this.slowTimer = 0;
    this.slowFactor = 1;
    this.hasteTimer = 0;
    this.hasteFactor = 1;
    this.nextHitBonus = 0;
    this.overloadTicks = 0;
    this.damageContributors.clear();
    this.protectTimer = COMBAT.spawnProtectSeconds;
    this.group.position.copy(at);
    this.group.position.y = 0;
    this.group.visible = true;
  }

  dispose(): void {
    this.spriteRig?.dispose();
    this.rig.dispose();
  }

  private updateLeap(delta: number, events: FighterEvents): void {
    this.leapT += delta / COMBAT.leapAirtime;
    const t = Math.min(this.leapT, 1);
    this.position.lerpVectors(this.leapFrom, this.leapTo, t);
    this.position.y = Math.sin(t * Math.PI) * 2.3;
    if (this.leapT >= 1) {
      this.airborne = false;
      this.position.y = 0;
      events.onLeapLand(this);
    }
  }

  private updateGroundMovement(delta: number, obstacles: Obstacle[]): void {
    if (this.destination) {
      const arrived = this.stepToward(this.destination, delta, obstacles);
      if (arrived) this.destination = null;
    }
  }

  /** Move toward a point; returns true when arrived. */
  private stepToward(point: THREE.Vector3, delta: number, obstacles: Obstacle[]): boolean {
    this.scratch.copy(point).sub(this.position).setY(0);
    const dist = this.scratch.length();
    if (dist < 0.18) return true;
    const step = Math.min(this.moveSpeed * delta, dist);
    this.scratch.normalize();
    this.facing = Math.atan2(this.scratch.x, this.scratch.z);
    this.position.addScaledVector(this.scratch, step);
    this.movedThisFrame = true;
    this.runPhase += delta * this.moveSpeed * 1.6;

    const margin = WORLD.halfSize - 0.8;
    this.position.x = THREE.MathUtils.clamp(this.position.x, -margin, margin);
    this.position.z = THREE.MathUtils.clamp(this.position.z, -margin, margin);

    for (const obstacle of obstacles) {
      const dx = this.position.x - obstacle.x;
      const dz = this.position.z - obstacle.z;
      const rr = obstacle.r + 0.55;
      const distSq = dx * dx + dz * dz;
      if (distSq < rr * rr && distSq > 0.0001) {
        const d = Math.sqrt(distSq);
        this.position.x = obstacle.x + (dx / d) * rr;
        this.position.z = obstacle.z + (dz / d) * rr;
      }
    }
    return false;
  }

  private animate(delta: number): void {
    this.group.rotation.y = this.facing;

    // Sprite bodies are updated by the game's sprite layer (they need the
    // camera quaternion); the procedural rig below only runs as fallback.
    if (this.spriteRig) return;

    const moving = this.destination !== null || (this.attackIntent && this.attackAnim <= 0);
    const swing = moving && !this.airborne ? Math.sin(this.runPhase) * 0.55 : 0;
    this.rig.leftLeg.rotation.x = swing;
    this.rig.rightLeg.rotation.x = -swing;
    this.rig.leftArm.rotation.x = -swing * 0.6;

    // Attack swing on the weapon arm.
    if (this.attackAnim > 0) {
      const t = 1 - this.attackAnim;
      this.rig.rightArm.rotation.x = -2.1 * Math.sin(Math.min(t * 2.4, 1) * Math.PI);
    } else {
      this.rig.rightArm.rotation.x = swing * 0.6;
    }

    // Airborne tuck.
    if (this.airborne) {
      this.rig.leftLeg.rotation.x = 0.9;
      this.rig.rightLeg.rotation.x = 0.7;
    }

    // Seraph drone congregation orbit.
    const drones = this.rig.drones;
    if (drones.length > 0) {
      this.runPhase += delta * 0.4;
      for (let i = 0; i < drones.length; i += 1) {
        const angle = this.runPhase * 1.7 + (i * Math.PI * 2) / drones.length;
        drones[i].position.set(Math.cos(angle) * 0.7, 1.45 + Math.sin(angle * 2.3) * 0.15, Math.sin(angle) * 0.7);
        drones[i].rotation.y += delta * 3;
      }
    }
  }
}
