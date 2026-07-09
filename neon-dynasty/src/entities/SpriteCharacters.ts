import * as THREE from 'three';

/**
 * 2.5D pre-rendered character system — the authentic classic-MMO renderer.
 *
 * Characters are camera-aligned quads sampling baked 8-direction sprite
 * sheets (public/sprites, produced by the baker from the rigged 3D models).
 * The camera never yaws, so the direction row is picked straight from the
 * fighter's world facing. Unlit materials: all lighting is baked into the
 * sheets, which keeps every fighter visually consistent and renders an order
 * of magnitude cheaper than skinned meshes.
 */

export type SpriteState = 'idle' | 'run' | 'attack' | 'leap' | 'death';

interface SheetMeta {
  classId: string;
  state: SpriteState;
  frames: number;
  fps: number;
  cell: number;
  directions: number;
  frustum: number;
  frustumCenterY: number;
}

interface SheetAsset {
  meta: SheetMeta;
  texture: THREE.Texture;
}

/** Default world scale: bake used a 1.7u model; adepts render chunky. */
export const DEFAULT_SPRITE_SCALE = 1.42;

const STATES: SpriteState[] = ['idle', 'run', 'attack', 'leap', 'death'];

function makeBlobTexture(): THREE.Texture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('no 2d context for blob shadow');
  const gradient = ctx.createRadialGradient(64, 64, 8, 64, 64, 60);
  gradient.addColorStop(0, 'rgba(0,0,0,0.55)');
  gradient.addColorStop(0.7, 'rgba(0,0,0,0.35)');
  gradient.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, size, size);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

export class SpriteCharacterLibrary {
  private readonly sheets = new Map<string, SheetAsset>();
  private blobTexture: THREE.Texture | null = null;
  private loadPromise: Promise<void> | null = null;
  failed = false;

  get ready(): boolean {
    // Usable once every class has at least run + attack.
    for (const classId of ['ronin', 'vector', 'seraph']) {
      if (!this.sheets.has(`${classId}-run`) || !this.sheets.has(`${classId}-attack`)) {
        return false;
      }
    }
    return true;
  }

  load(): Promise<void> {
    this.loadPromise ??= (async () => {
      try {
        const response = await fetch('sprites/manifest.json');
        if (!response.ok) throw new Error(`manifest ${response.status}`);
        const manifest = (await response.json()) as Record<string, SheetMeta>;
        const loader = new THREE.TextureLoader();
        await Promise.all(
          Object.entries(manifest).map(async ([name, meta]) => {
            const texture = await loader.loadAsync(`sprites/${name}.png`);
            texture.colorSpace = THREE.SRGBColorSpace;
            texture.magFilter = THREE.LinearFilter;
            texture.minFilter = THREE.LinearFilter;
            texture.generateMipmaps = false;
            this.sheets.set(name, { meta, texture });
          }),
        );
        this.blobTexture = makeBlobTexture();
      } catch (error) {
        this.failed = true;
        console.warn('Sprite sheets unavailable; procedural rigs stay active.', error);
      }
    })();
    return this.loadPromise;
  }

  /** True when a given sheet key prefix (class or mob) has usable sheets. */
  hasKey(key: string): boolean {
    return this.sheets.has(`${key}-run`) && this.sheets.has(`${key}-attack`);
  }

  createRig(key: string, scale = DEFAULT_SPRITE_SCALE): SpriteRig | null {
    if (!this.blobTexture || !this.hasKey(key)) return null;
    const states = new Map<SpriteState, SheetAsset>();
    for (const state of STATES) {
      const asset = this.sheets.get(`${key}-${state}`);
      if (asset) states.set(state, asset);
    }
    return new SpriteRig(states, this.blobTexture, scale);
  }
}

export interface SpriteRigState {
  facing: number;
  moving: boolean;
  speedRatio: number;
  airborne: boolean;
  dead: boolean;
}

export class SpriteRig {
  readonly root = new THREE.Group();
  private readonly quads = new Map<SpriteState, THREE.Mesh>();
  private readonly textures = new Map<SpriteState, THREE.Texture>();
  private readonly metas = new Map<SpriteState, SheetMeta>();
  private readonly blob: THREE.Mesh;

  private state: SpriteState = 'idle';
  private frameTime = 0;
  private oneShotUntil = 0;
  private oneShotState: SpriteState | null = null;
  private oneShotSpeed = 1;
  private deathHold = false;
  private deathTime = 0;
  private readonly rollQuat = new THREE.Quaternion();
  private readonly zAxis = new THREE.Vector3(0, 0, 1);

  constructor(
    states: Map<SpriteState, SheetAsset>,
    blobTexture: THREE.Texture,
    scale = DEFAULT_SPRITE_SCALE,
  ) {
    for (const [state, asset] of states) {
      const { meta } = asset;
      // Per-rig texture clone: shares the image, owns offset/repeat.
      const texture = asset.texture.clone();
      texture.needsUpdate = true;
      texture.repeat.set(1 / meta.frames, 1 / meta.directions);
      const size = meta.frustum * scale;
      const geometry = new THREE.PlaneGeometry(size, size);
      // Shift so the baked feet row sits at the rig origin (ground).
      const feetFrac = (meta.frustum / 2 - meta.frustumCenterY) / meta.frustum;
      geometry.translate(0, (0.5 - feetFrac) * size, 0);
      const material = new THREE.MeshBasicMaterial({
        map: texture,
        transparent: true,
        alphaTest: 0.32,
        depthWrite: true,
        toneMapped: false,
      });
      const quad = new THREE.Mesh(geometry, material);
      quad.visible = false;
      this.root.add(quad);
      this.quads.set(state, quad);
      this.textures.set(state, texture);
      this.metas.set(state, meta);
    }

    this.blob = new THREE.Mesh(
      new THREE.PlaneGeometry(1.5, 1.5),
      new THREE.MeshBasicMaterial({
        map: blobTexture,
        transparent: true,
        depthWrite: false,
      }),
    );
    this.blob.rotation.x = -Math.PI / 2;
    this.blob.position.y = 0.03;
    this.root.add(this.blob);

    this.setState('idle');
  }

  /** One-shot attack swing, time-scaled to finish within maxDuration. */
  playAttack(maxDuration: number): void {
    if (this.deathHold) return;
    const meta = this.metas.get('attack');
    if (!meta) return;
    const natural = meta.frames / meta.fps;
    this.oneShotSpeed = Math.max(1, natural / maxDuration);
    this.oneShotState = 'attack';
    this.oneShotUntil = natural / this.oneShotSpeed;
    this.frameTime = 0;
    this.setState('attack');
  }

  playDeath(): void {
    if (!this.metas.has('death')) {
      this.root.visible = false;
      return;
    }
    this.deathHold = true;
    this.deathTime = 0;
    this.frameTime = 0;
    this.setState('death');
  }

  revive(): void {
    this.deathHold = false;
    this.deathTime = 0;
    this.root.visible = true;
    const deathQuad = this.quads.get('death');
    if (deathQuad) (deathQuad.material as THREE.MeshBasicMaterial).opacity = 1;
    this.setState('idle');
  }

  update(delta: number, state: SpriteRigState, cameraQuaternion: THREE.Quaternion): void {
    // Screen-align every visible quad (camera orientation is fixed-yaw).
    for (const quad of this.quads.values()) {
      quad.quaternion.copy(cameraQuaternion);
    }

    if (this.deathHold) {
      // The dying clips lose their root-motion fall in retargeting, so the
      // collapse is procedural: roll the sprite to the ground and fade out.
      this.deathTime += delta;
      const roll = Math.min(this.deathTime / 0.75, 1);
      const quad = this.quads.get('death');
      if (quad) {
        this.rollQuat.setFromAxisAngle(this.zAxis, roll * roll * 1.35);
        quad.quaternion.multiply(this.rollQuat);
        const material = quad.material as THREE.MeshBasicMaterial;
        material.transparent = true;
        material.opacity = this.deathTime < 0.9 ? 1 : Math.max(0, 1 - (this.deathTime - 0.9) / 0.5);
        if (this.deathTime > 1.5) this.root.visible = false;
      }
      this.blob.visible = false;
      this.advance(delta, false);
      this.applyFrame(state.facing);
      return;
    }

    // One-shot attack window.
    if (this.oneShotState) {
      this.oneShotUntil -= delta;
      if (this.oneShotUntil <= 0) {
        this.oneShotState = null;
        this.oneShotSpeed = 1;
      }
    }

    const next: SpriteState = this.oneShotState
      ? this.oneShotState
      : state.airborne && this.metas.has('leap')
        ? 'leap'
        : state.moving
          ? 'run'
          : this.metas.has('idle')
            ? 'idle'
            : 'run';
    if (next !== this.state) {
      this.frameTime = 0;
      this.setState(next);
    }

    // Airborne without a leap sheet: freeze the stride mid-air (classic).
    const frozen = state.airborne && !this.metas.has('leap');
    const speedScale = frozen
      ? 0
      : this.state === 'run'
        ? 0.6 + state.speedRatio * 0.7
        : this.state === 'attack'
          ? this.oneShotSpeed
          : 1;
    this.advance(delta * speedScale, this.state !== 'death' && this.state !== 'leap');
    this.applyFrame(state.facing);

    this.blob.visible = !state.dead;
    // Shrink the contact shadow while airborne.
    const blobScale = state.airborne ? 0.6 : 1;
    this.blob.scale.set(blobScale, blobScale, 1);
  }

  dispose(): void {
    for (const quad of this.quads.values()) {
      quad.geometry.dispose();
      (quad.material as THREE.Material).dispose();
    }
    for (const texture of this.textures.values()) texture.dispose();
    this.blob.geometry.dispose();
    (this.blob.material as THREE.Material).dispose();
  }

  private setState(state: SpriteState): void {
    this.state = this.metas.has(state) ? state : 'run';
    for (const [key, quad] of this.quads) {
      quad.visible = key === this.state;
    }
  }

  private advance(delta: number, loop: boolean): void {
    const meta = this.metas.get(this.state);
    if (!meta) return;
    const duration = meta.frames / meta.fps;
    this.frameTime += delta;
    if (loop) {
      this.frameTime %= duration;
    } else {
      this.frameTime = Math.min(this.frameTime, duration - 0.0001);
    }
  }

  private applyFrame(facing: number): void {
    const meta = this.metas.get(this.state);
    const texture = this.textures.get(this.state);
    if (!meta || !texture) return;
    const frame = Math.min(Math.floor(this.frameTime * meta.fps), meta.frames - 1);
    // Row 0 was baked facing +Z; positive yaw rows follow the same convention
    // as fighter facing (atan2(dx, dz)), so this is a direct bucket.
    const twoPi = Math.PI * 2;
    const normalized = ((facing % twoPi) + twoPi) % twoPi;
    const row = Math.round(normalized / (twoPi / meta.directions)) % meta.directions;
    texture.offset.set(frame / meta.frames, 1 - (row + 1) / meta.directions);
  }
}
