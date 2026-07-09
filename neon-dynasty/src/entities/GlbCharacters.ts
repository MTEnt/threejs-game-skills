import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneSkeleton } from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { ClassId } from '../game/data';
import { CLASSES } from '../game/data';

/**
 * AI-generated character assets: per class, a textured+rigged GLB with a run
 * clip and a second GLB (same skeleton, same bone names) carrying the class
 * attack clip. Loaded once, cloned per fighter via SkeletonUtils.
 *
 * The game starts on the procedural rigs and upgrades fighters in place when
 * these finish loading — and keeps the procedural look as a fallback if
 * loading fails (offline, missing assets, or ?lowfx software-GL mode).
 */

export interface ClassAssets {
  scene: THREE.Group;
  runClip: THREE.AnimationClip;
  attackClip: THREE.AnimationClip;
}

export interface GlbRigState {
  moving: boolean;
  speedRatio: number;
  airborne: boolean;
  /** Fighter.attackAnim value: >0 means an attack swing was just triggered. */
  attackAnim: number;
  dead: boolean;
}

const BASE_SCALE = 1.24;

const loader = new GLTFLoader();

function loadGltf(url: string): Promise<GLTF> {
  return new Promise((resolve, reject) => {
    loader.load(url, resolve, undefined, reject);
  });
}

/** Give the dark PBR bake a subtle self-lit neon-street look. */
function applyNightMaterials(root: THREE.Object3D): void {
  root.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.castShadow = true;
    mesh.receiveShadow = false;
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const material of materials) {
      const standard = material as THREE.MeshStandardMaterial;
      if (standard.isMeshStandardMaterial && standard.map) {
        standard.emissiveMap = standard.map;
        standard.emissive = new THREE.Color('#ffffff');
        standard.emissiveIntensity = 0.45;
        standard.roughness = Math.min(standard.roughness, 0.85);
      }
    }
  });
}

export class GlbCharacterLibrary {
  private readonly assets = new Map<ClassId, ClassAssets>();
  private loadPromise: Promise<void> | null = null;
  failed = false;

  get ready(): boolean {
    return this.assets.size === 3;
  }

  /** Kick off loading of all six files; resolves when every class is usable. */
  load(): Promise<void> {
    this.loadPromise ??= (async () => {
      try {
        const classIds = Object.keys(CLASSES) as ClassId[];
        await Promise.all(
          classIds.map(async (classId) => {
            const [run, attack] = await Promise.all([
              loadGltf(`models/${classId}-run.glb`),
              loadGltf(`models/${classId}-attack.glb`),
            ]);
            applyNightMaterials(run.scene);
            this.assets.set(classId, {
              scene: run.scene,
              runClip: run.animations[0],
              attackClip: attack.animations[0],
            });
          }),
        );
      } catch (error) {
        this.failed = true;
        console.warn('GLB character assets unavailable; procedural rigs stay active.', error);
      }
    })();
    return this.loadPromise;
  }

  /** Instantiate a rig for one fighter; null until assets are ready. */
  createRig(classId: ClassId): GlbRig | null {
    const asset = this.assets.get(classId);
    if (!asset) return null;
    return new GlbRig(asset);
  }
}

export class GlbRig {
  readonly root: THREE.Group;
  private readonly mixer: THREE.AnimationMixer;
  private readonly runAction: THREE.AnimationAction;
  private readonly attackAction: THREE.AnimationAction;
  private attackPlaying = false;
  private breathe = 0;

  constructor(asset: ClassAssets) {
    this.root = cloneSkeleton(asset.scene) as THREE.Group;
    // Concept characters are ~1.7u; scale up for a chunky, readable
    // Conquer-style silhouette under the high camera.
    this.root.scale.setScalar(BASE_SCALE);
    this.mixer = new THREE.AnimationMixer(this.root);
    this.runAction = this.mixer.clipAction(asset.runClip);
    this.runAction.play();
    this.runAction.setEffectiveWeight(0);
    // The attack clip was rigged on an identical skeleton, so it retargets
    // by bone name for free.
    this.attackAction = this.mixer.clipAction(asset.attackClip);
    this.attackAction.setLoop(THREE.LoopOnce, 1);
  }

  /** Trigger the class attack swing, time-scaled to fit the attack cadence. */
  playAttack(maxDuration: number): void {
    const natural = this.attackAction.getClip().duration;
    this.attackAction.reset();
    this.attackAction.setEffectiveTimeScale(Math.max(1, natural / maxDuration));
    this.attackAction.setEffectiveWeight(1);
    this.attackAction.fadeIn(0.05);
    this.attackAction.play();
    this.attackPlaying = true;
  }

  update(delta: number, state: GlbRigState): void {
    if (state.dead) return;

    // Locomotion blend: run weight follows movement, speed scales the cycle.
    const targetWeight = state.moving && !state.airborne ? 1 : 0;
    const current = this.runAction.getEffectiveWeight();
    this.runAction.setEffectiveWeight(THREE.MathUtils.lerp(current, targetWeight, Math.min(1, delta * 10)));
    this.runAction.setEffectiveTimeScale(0.6 + state.speedRatio * 0.7);

    // Attack winds down: fade back to locomotion when the swing completes.
    if (this.attackPlaying && !this.attackAction.isRunning()) {
      this.attackAction.fadeOut(0.12);
      this.attackPlaying = false;
    }

    // Airborne tuck: lean the whole body into the leap.
    this.root.rotation.x = THREE.MathUtils.lerp(
      this.root.rotation.x,
      state.airborne ? 0.35 : 0,
      Math.min(1, delta * 12),
    );

    // Idle breathing so a still fighter never reads as frozen.
    this.breathe += delta;
    const idle = 1 - this.runAction.getEffectiveWeight();
    const puff = 1 + Math.sin(this.breathe * 2.1) * 0.008 * idle;
    this.root.scale.set(BASE_SCALE, BASE_SCALE * puff, BASE_SCALE);

    this.mixer.update(delta);
  }

  dispose(): void {
    this.mixer.stopAllAction();
    this.root.traverse((object) => {
      const mesh = object as THREE.Mesh;
      if (mesh.isMesh) {
        mesh.geometry?.dispose();
        const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const material of materials) material?.dispose();
      }
    });
  }
}
