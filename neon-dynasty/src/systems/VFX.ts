import * as THREE from 'three';

interface Effect {
  age: number;
  ttl: number;
  object: THREE.Object3D;
  tick(t: number, delta: number): void;
  cleanup(): void;
}

function makeGlowTexture(): THREE.Texture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Could not create glow texture context.');
  const gradient = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
  gradient.addColorStop(0, 'rgba(255,255,255,1)');
  gradient.addColorStop(0.4, 'rgba(255,255,255,0.5)');
  gradient.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, size, size);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/**
 * Pooled, additive-blended combat effects. Every spawn is fire-and-forget;
 * update() ages and reaps. All randomness comes through the injected rng so
 * effects stay deterministic under the seed() test hook.
 */
export class VfxSystem {
  readonly group = new THREE.Group();
  private readonly effects: Effect[] = [];
  private readonly glowTexture = makeGlowTexture();

  constructor(private readonly rng: () => number) {}

  update(delta: number): void {
    for (let i = this.effects.length - 1; i >= 0; i -= 1) {
      const effect = this.effects[i];
      effect.age += delta;
      const t = Math.min(effect.age / effect.ttl, 1);
      effect.tick(t, delta);
      if (effect.age >= effect.ttl) {
        this.group.remove(effect.object);
        effect.cleanup();
        this.effects.splice(i, 1);
      }
    }
  }

  /** Melee swing: an expanding arc sector at the attacker, facing the target. */
  slashArc(position: THREE.Vector3, facing: number, color: string, radius = 2.2): void {
    const geometry = new THREE.RingGeometry(radius * 0.45, radius, 20, 1, -0.9, 1.8);
    const material = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.9,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.copy(position).setY(1.1);
    mesh.rotation.set(-Math.PI / 2, 0, 0);
    mesh.rotation.z = -facing + Math.PI / 2;
    // RingGeometry lies in XY; rotate flat then yaw toward facing.
    const holder = new THREE.Group();
    holder.position.copy(position).setY(1.1);
    holder.rotation.y = facing;
    mesh.position.set(0, 0, 0);
    mesh.rotation.set(-Math.PI / 2, 0, Math.PI / 2 - 0.9);
    holder.add(mesh);
    this.push(holder, 0.22, (t) => {
      holder.scale.setScalar(0.6 + t * 0.9);
      material.opacity = 0.9 * (1 - t);
    }, [geometry], [material]);
  }

  /** Line Cutter: a long glowing blade-wave along a direction. */
  lineWave(from: THREE.Vector3, facing: number, length: number, color: string): void {
    const geometry = new THREE.PlaneGeometry(1.6, length);
    const material = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(geometry, material);
    const holder = new THREE.Group();
    holder.position.copy(from).setY(0.12);
    holder.rotation.y = facing;
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.z = length / 2;
    holder.add(mesh);
    this.push(holder, 0.3, (t) => {
      material.opacity = 0.85 * (1 - t);
      mesh.scale.x = 1 - t * 0.5;
    }, [geometry], [material]);
  }

  /** Ranged auto/skill: a bright bolt streaking from A to B. */
  tracer(from: THREE.Vector3, to: THREE.Vector3, color: string, onArrive?: () => void): void {
    const geometry = new THREE.BoxGeometry(0.09, 0.09, 1.1);
    const material = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 1,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(geometry, material);
    const start = from.clone().setY(1.3);
    const end = to.clone().setY(1.3);
    mesh.position.copy(start);
    mesh.lookAt(end);
    const distance = start.distanceTo(end);
    const ttl = Math.max(distance / 38, 0.06);
    let arrived = false;
    this.push(mesh, ttl, (t) => {
      mesh.position.lerpVectors(start, end, t);
      if (t >= 1 && !arrived) {
        arrived = true;
        onArrive?.();
      }
    }, [geometry], [material]);
  }

  /** Jagged lightning bolt with an impact flash. */
  lightning(from: THREE.Vector3, to: THREE.Vector3, color: string): void {
    const segments = 9;
    const points: THREE.Vector3[] = [];
    const start = from.clone().setY(1.6);
    const end = to.clone().setY(1.2);
    for (let i = 0; i <= segments; i += 1) {
      const t = i / segments;
      const point = start.clone().lerp(end, t);
      if (i > 0 && i < segments) {
        point.x += (this.rng() - 0.5) * 1.3;
        point.y += (this.rng() - 0.5) * 1.1;
        point.z += (this.rng() - 0.5) * 1.3;
      }
      points.push(point);
    }
    const geometry = new THREE.BufferGeometry().setFromPoints(points);
    const material = new THREE.LineBasicMaterial({
      color,
      transparent: true,
      opacity: 1,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const line = new THREE.Line(geometry, material);
    this.push(line, 0.28, (t) => {
      material.opacity = (1 - t) * (0.55 + 0.45 * Math.sin(t * 40));
    }, [geometry], [material]);
    this.flash(end, color, 1.6);
  }

  /** Soft billboard flash (impacts, muzzle, heals). */
  flash(position: THREE.Vector3, color: string, scale = 1): void {
    const material = new THREE.SpriteMaterial({
      map: this.glowTexture,
      color,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const sprite = new THREE.Sprite(material);
    sprite.position.copy(position);
    sprite.scale.setScalar(scale);
    this.push(sprite, 0.24, (t) => {
      material.opacity = 0.95 * (1 - t);
      sprite.scale.setScalar(scale * (1 + t * 1.4));
    }, [], [material]);
  }

  /** Particle burst for hits and deaths. */
  sparks(position: THREE.Vector3, color: string, count = 12, speed = 6): void {
    const positions = new Float32Array(count * 3);
    const velocities: THREE.Vector3[] = [];
    for (let i = 0; i < count; i += 1) {
      positions[i * 3] = position.x;
      positions[i * 3 + 1] = position.y + 1.1;
      positions[i * 3 + 2] = position.z;
      const theta = this.rng() * Math.PI * 2;
      const up = this.rng() * 0.9 + 0.2;
      velocities.push(
        new THREE.Vector3(Math.cos(theta), up, Math.sin(theta)).multiplyScalar(
          speed * (0.5 + this.rng() * 0.5),
        ),
      );
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const material = new THREE.PointsMaterial({
      color,
      size: 0.14,
      transparent: true,
      opacity: 1,
      map: this.glowTexture,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const pointsObject = new THREE.Points(geometry, material);
    const attr = geometry.getAttribute('position') as THREE.BufferAttribute;
    this.push(pointsObject, 0.5, (t, delta) => {
      for (let i = 0; i < count; i += 1) {
        velocities[i].y -= 14 * delta;
        attr.setXYZ(
          i,
          attr.getX(i) + velocities[i].x * delta,
          Math.max(0.05, attr.getY(i) + velocities[i].y * delta),
          attr.getZ(i) + velocities[i].z * delta,
        );
      }
      attr.needsUpdate = true;
      material.opacity = 1 - t;
    }, [geometry], [material]);
  }

  /** Expanding ground ring: slams, spawns, heals, telegraphs. */
  groundRing(position: THREE.Vector3, color: string, maxRadius = 4, duration = 0.45): void {
    const geometry = new THREE.RingGeometry(0.82, 1, 40);
    const material = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.95,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.copy(position).setY(0.08);
    this.push(mesh, duration, (t) => {
      mesh.scale.setScalar(0.4 + t * maxRadius);
      material.opacity = 0.95 * (1 - t);
    }, [geometry], [material]);
  }

  /** Short-lived trail puff used along leap arcs. */
  leapPuff(position: THREE.Vector3, color: string): void {
    this.flash(position, color, 0.9);
  }

  /** Floating combat number — the Conquer-classic damage readout. */
  damageNumber(position: THREE.Vector3, text: string, color: string, big = false): void {
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 64;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.font = `bold ${big ? 44 : 34}px "Segoe UI", system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.strokeStyle = 'rgba(0,0,0,0.9)';
    ctx.lineWidth = 6;
    ctx.strokeText(text, 64, 32);
    ctx.fillStyle = color;
    ctx.fillText(text, 64, 32);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    const material = new THREE.SpriteMaterial({
      map: texture,
      transparent: true,
      depthWrite: false,
    });
    const sprite = new THREE.Sprite(material);
    sprite.position.copy(position).setY(2.1);
    const scale = big ? 2.0 : 1.5;
    sprite.scale.set(scale, scale / 2, 1);
    const driftX = (this.rng() - 0.5) * 0.8;
    this.push(sprite, 0.8, (t) => {
      sprite.position.y = 2.1 + t * 1.6;
      sprite.position.x += driftX * 0.01;
      material.opacity = t < 0.6 ? 1 : 1 - (t - 0.6) / 0.4;
    }, [], [material]);
    // CanvasTextures must go with their material.
    const original = material.dispose.bind(material);
    material.dispose = () => {
      texture.dispose();
      original();
    };
  }

  /** Rotating aura that follows a target while a Surge buff is active. */
  surgeAura(follow: THREE.Object3D, color: string, duration: number): void {
    const geometry = new THREE.TorusGeometry(1.05, 0.045, 8, 40);
    const material = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.8,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.rotation.x = -Math.PI / 2;
    this.push(mesh, duration, (t, delta) => {
      mesh.position.copy(follow.position).setY(0.35 + Math.sin(t * Math.PI) * 0.2);
      mesh.rotation.z += delta * 4;
      material.opacity = t > 0.85 ? 0.8 * (1 - (t - 0.85) / 0.15) : 0.8;
    }, [geometry], [material]);
  }

  dispose(): void {
    for (const effect of this.effects) {
      this.group.remove(effect.object);
      effect.cleanup();
    }
    this.effects.length = 0;
    this.glowTexture.dispose();
  }

  private push(
    object: THREE.Object3D,
    ttl: number,
    tick: (t: number, delta: number) => void,
    geometries: THREE.BufferGeometry[],
    materials: THREE.Material[],
  ): void {
    this.group.add(object);
    this.effects.push({
      age: 0,
      ttl,
      object,
      tick,
      cleanup() {
        for (const geometry of geometries) geometry.dispose();
        for (const material of materials) material.dispose();
      },
    });
  }
}
