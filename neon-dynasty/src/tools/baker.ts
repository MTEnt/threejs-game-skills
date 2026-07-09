import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';

/**
 * Offline 2.5D sprite baker — the classic pre-rendered-MMO pipeline.
 *
 * Loads each class's animated GLBs, steps every clip at fixed times, renders
 * the model from 8 yaw directions with an orthographic camera onto a
 * transparent canvas, and packs the frames into one sprite sheet per
 * (class, state). Driven headlessly by scripts/bake-sprites.mjs.
 *
 * Sheet layout: rows = 8 directions (yaw = row * 45deg, where row 0 faces
 * +Z / toward the game camera), cols = animation frames.
 */

const CELL = 224;
// world units captured per cell; death/leap need room for falls and arcs
const FRUSTUM_CENTER_Y = 1.3;
const CAMERA_PITCH = (52 * Math.PI) / 180;
const DIRECTIONS = 8;

interface StateSpec {
  state: string;
  file: (classId: string) => string;
  frames: number;
  fps: number;
  frustum: number;
  centerY?: number;
  /** Fraction window of the clip to sample (skips T-pose tails). */
  sample?: [number, number];
}

const STATES: StateSpec[] = [
  { state: 'idle', file: (c) => `models/${c}-idle.glb`, frames: 6, fps: 8, frustum: 2.7 },
  { state: 'run', file: (c) => `models/${c}-run.glb`, frames: 8, fps: 14, frustum: 2.7 },
  { state: 'attack', file: (c) => `models/${c}-attack.glb`, frames: 8, fps: 16, frustum: 3.1 },
  { state: 'death', file: (c) => `models/${c}-death.glb`, frames: 8, fps: 12, frustum: 3.7, sample: [0.04, 0.82] },
];

const CLASS_IDS = ['ronin', 'vector', 'seraph', 'gutter-imp', 'scrapjack', 'aug-bandit', 'shard-wraith'];

const loader = new GLTFLoader();

function loadGltf(url: string): Promise<GLTF> {
  return new Promise((resolve, reject) => loader.load(url, resolve, undefined, reject));
}

function setStatus(text: string): void {
  const el = document.querySelector('#status');
  if (el) el.textContent = text;
}

function prepareMaterials(root: THREE.Object3D): void {
  root.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.frustumCulled = false;
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const material of materials) {
      const standard = material as THREE.MeshStandardMaterial;
      if (standard.isMeshStandardMaterial && standard.map) {
        standard.emissiveMap = standard.map;
        standard.emissive = new THREE.Color('#ffffff');
        standard.emissiveIntensity = 0.5;
      }
    }
  });
}

interface SheetResult {
  name: string;
  dataUrl: string;
  meta: {
    classId: string;
    state: string;
    frames: number;
    fps: number;
    cell: number;
    directions: number;
    frustum: number;
    frustumCenterY: number;
  };
}

declare global {
  interface Window {
    bakeAll?: () => Promise<{ sheets: Array<SheetResult['meta'] & { name: string }> }>;
    __bakedSheets?: Map<string, SheetResult>;
    getSheet?: (name: string) => string | undefined;
  }
}

async function bakeAll() {
  const renderer = new THREE.WebGLRenderer({
    alpha: true,
    antialias: true,
    preserveDrawingBuffer: true,
  });
  renderer.setSize(CELL, CELL);
  renderer.setPixelRatio(1);
  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  document.body.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  // Neutral studio-night lighting baked into every frame.
  scene.add(new THREE.HemisphereLight('#d8ddff', '#3a3350', 2.7));
  const key = new THREE.DirectionalLight('#ffffff', 3.3);
  key.position.set(-2.5, 4, 3);
  scene.add(key);
  const rim = new THREE.DirectionalLight('#7fd8ff', 2.0);
  rim.position.set(1.5, 3, -3);
  scene.add(rim);

  const distance = 20;
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 60);
  camera.position.set(
    0,
    FRUSTUM_CENTER_Y + Math.sin(CAMERA_PITCH) * distance,
    Math.cos(CAMERA_PITCH) * distance,
  );
  camera.lookAt(0, FRUSTUM_CENTER_Y, 0);
  const setFrustum = (size: number, centerY: number) => {
    camera.left = -size / 2;
    camera.right = size / 2;
    camera.top = size / 2;
    camera.bottom = -size / 2;
    camera.position.set(
      0,
      centerY + Math.sin(CAMERA_PITCH) * distance,
      Math.cos(CAMERA_PITCH) * distance,
    );
    camera.lookAt(0, centerY, 0);
    camera.updateProjectionMatrix();
  };

  const sheets = new Map<string, SheetResult>();

  for (const classId of CLASS_IDS) {
    for (const spec of STATES) {
      setStatus(`baking ${classId}/${spec.state}…`);
      let gltf: GLTF;
      try {
        gltf = await loadGltf(spec.file(classId));
      } catch (error) {
        console.warn(`skip ${classId}/${spec.state}: ${String(error)}`);
        continue;
      }
      const centerY = spec.centerY ?? FRUSTUM_CENTER_Y;
      setFrustum(spec.frustum, centerY);
      const model = gltf.scene;
      prepareMaterials(model);
      const holder = new THREE.Group();
      holder.add(model);
      scene.add(holder);

      const clip = gltf.animations[0];
      const mixer = new THREE.AnimationMixer(model);
      const action = mixer.clipAction(clip);
      action.play();
      action.paused = true;

      const sheetCanvas = document.createElement('canvas');
      sheetCanvas.width = CELL * spec.frames;
      sheetCanvas.height = CELL * DIRECTIONS;
      const ctx = sheetCanvas.getContext('2d');
      if (!ctx) throw new Error('no 2d context');

      for (let dir = 0; dir < DIRECTIONS; dir += 1) {
        holder.rotation.y = (dir * Math.PI * 2) / DIRECTIONS;
        for (let frame = 0; frame < spec.frames; frame += 1) {
          // Sample inside the clip window, avoiding T-pose tails.
          const [s0, s1] = spec.sample ?? [0.02, 0.98];
          const t = clip.duration * (s0 + ((s1 - s0) * (frame + 0.5)) / spec.frames);
          action.time = t;
          mixer.update(0);
          renderer.render(scene, camera);
          ctx.drawImage(renderer.domElement, frame * CELL, dir * CELL);
          // Yield so the tab stays responsive under software GL.
          if (frame % 4 === 3) await new Promise((r) => setTimeout(r, 0));
        }
      }

      scene.remove(holder);
      const name = `${classId}-${spec.state}`;
      sheets.set(name, {
        name,
        dataUrl: sheetCanvas.toDataURL('image/png'),
        meta: {
          classId,
          state: spec.state,
          frames: spec.frames,
          fps: spec.fps,
          cell: CELL,
          directions: DIRECTIONS,
          frustum: spec.frustum,
          frustumCenterY: centerY,
        },
      });
    }
  }

  window.__bakedSheets = sheets;
  setStatus(`done: ${sheets.size} sheets`);
  return { sheets: [...sheets.values()].map((s) => ({ name: s.name, ...s.meta })) };
}

window.bakeAll = bakeAll;
window.getSheet = (name: string) => window.__bakedSheets?.get(name)?.dataUrl;
