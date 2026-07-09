import * as THREE from 'three';

const TRAUMA_DECAY = 1.4;
const MAX_OFFSET = 0.5;
const MAX_ROLL = 0.08;

function pseudoNoise(t: number, seed: number): number {
  const x = Math.sin(t * 12.9898 + seed * 78.233) * 43758.5453;
  return (x - Math.floor(x)) * 2 - 1;
}

/**
 * Conquer-style high isometric follow camera with trauma-based shake.
 * Shake is applied additively AFTER the base transform each frame, so it
 * never accumulates.
 */
export class CameraRig {
  private readonly desiredPosition = new THREE.Vector3();
  private readonly lookTarget = new THREE.Vector3();
  private trauma = 0;
  private time = 0;

  constructor(
    private readonly camera: THREE.PerspectiveCamera,
    // Higher and steeper than a classic chase cam: balances visibility on
    // the camera side of the player so bots can't fire from below-screen.
    private readonly offset = new THREE.Vector3(0, 15.5, 9),
  ) {}

  addTrauma(amount: number): void {
    this.trauma = Math.min(1, this.trauma + amount);
  }

  snapTo(target: THREE.Vector3): void {
    this.desiredPosition.copy(target).setY(0).add(this.offset);
    this.camera.position.copy(this.desiredPosition);
    this.lookTarget.copy(target).setY(0.8);
    this.camera.lookAt(this.lookTarget);
  }

  update(delta: number, target: THREE.Vector3, lag: number): void {
    this.desiredPosition.copy(target).setY(0).add(this.offset);
    const factor = 1 - Math.exp(-delta / Math.max(0.001, lag));
    this.camera.position.lerp(this.desiredPosition, factor);
    this.lookTarget.copy(target).setY(0.8);
    this.camera.lookAt(this.lookTarget);

    this.time += delta;
    this.trauma = Math.max(0, this.trauma - TRAUMA_DECAY * delta);
    if (this.trauma > 0) {
      const shake = this.trauma * this.trauma;
      const freq = this.time * 32;
      this.camera.position.x += MAX_OFFSET * shake * pseudoNoise(freq, 1);
      this.camera.position.y += MAX_OFFSET * shake * pseudoNoise(freq, 2);
      this.camera.rotation.z += MAX_ROLL * shake * pseudoNoise(freq, 3);
    }
  }
}
