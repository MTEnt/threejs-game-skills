import * as THREE from 'three';
import { COMBAT } from '../game/data';
import { disposeObject3D } from '../utils/dispose';

export type ShardType = 'atk' | 'hp';

const SHARD_COLORS: Record<ShardType, string> = {
  atk: '#ff3d9e',
  hp: '#58ffc4',
};

/** A dropped Flux shard: attack-pattern (magenta) or vessel-pattern (jade). */
export class LootOrb {
  readonly group = new THREE.Group();
  readonly radius = 0.6;
  active = true;

  /** Unclaimed shards fade back into the ring-core (anti-litter). */
  ttl: number = COMBAT.orbTtlSeconds;
  private readonly bobOffset: number;

  constructor(
    readonly shardType: ShardType,
    position: THREE.Vector3,
    bobOffset = 0,
  ) {
    this.bobOffset = bobOffset;
    const color = new THREE.Color(SHARD_COLORS[shardType]);
    const core = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.28),
      new THREE.MeshStandardMaterial({
        color,
        emissive: color,
        emissiveIntensity: 2.2,
        roughness: 0.2,
        metalness: 0.1,
      }),
    );
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.44, 0.02, 6, 24),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.7 }),
    );
    ring.rotation.x = Math.PI / 2;
    this.group.add(core, ring);
    this.group.position.copy(position);
    this.group.position.y = 0.7;
  }

  update(delta: number, elapsed: number, lifeDelta = 0): void {
    if (!this.active) return;
    this.ttl -= lifeDelta;
    if (this.ttl <= 0) {
      this.collect();
      return;
    }
    this.group.rotation.y += delta * 2.2;
    this.group.position.y = 0.7 + Math.sin(elapsed * 2.4 + this.bobOffset) * 0.14;
    // Blink in the last three seconds so the despawn reads as fair.
    this.group.visible = this.ttl > 3 || Math.sin(this.ttl * 12) > -0.3;
  }

  collect(): void {
    this.active = false;
    this.group.visible = false;
  }

  dispose(): void {
    disposeObject3D(this.group);
  }
}
