import * as THREE from 'three';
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

  update(delta: number, elapsed: number): void {
    if (!this.active) return;
    this.group.rotation.y += delta * 2.2;
    this.group.position.y = 0.7 + Math.sin(elapsed * 2.4 + this.bobOffset) * 0.14;
  }

  collect(): void {
    this.active = false;
    this.group.visible = false;
  }

  dispose(): void {
    disposeObject3D(this.group);
  }
}
