import * as THREE from 'three';
import type { Obstacle } from '../entities/Fighter';
import type { ZoneDef } from '../game/world';
import { disposeObject3D } from '../utils/dispose';

const NEON = ['#35e0ff', '#ff3d9e', '#ffb638', '#58ffc4', '#c026ff'];
const SIGN_TEXT = ['KAIJU', 'ARC', 'CHOIR', 'FLUX', '飛燕', 'EMBER', '九環', 'MERIDIAN'];

export interface BuiltZone {
  group: THREE.Group;
  obstacles: Obstacle[];
  lanterns: THREE.Group[];
  /** Animated portal rings (spun by the game loop). */
  portalRings: THREE.Mesh[];
  dispose(): void;
}

/**
 * Builds a zone from its definition: painted ground plate, Concord boundary
 * wall, wrap-around skyline, optional tower ring / market stalls / lantern
 * drones, spawn pads, and glowing portal gates.
 */
export function buildZone(def: ZoneDef, rng: () => number): BuiltZone {
  const group = new THREE.Group();
  const obstacles: Obstacle[] = [];
  const lanterns: THREE.Group[] = [];
  const portalRings: THREE.Mesh[] = [];
  const half = def.halfSize;
  const textureLoader = new THREE.TextureLoader();

  // --- Painted ground plate.
  const floorTexture = textureLoader.load(def.ground);
  floorTexture.colorSpace = THREE.SRGBColorSpace;
  floorTexture.anisotropy = 4;
  const repeat = def.groundRepeat ?? 1;
  if (repeat > 1) {
    // Mirrored repeat hides seams on organic terrain while keeping texel
    // density sane on Conquer-scale field maps.
    floorTexture.wrapS = THREE.MirroredRepeatWrapping;
    floorTexture.wrapT = THREE.MirroredRepeatWrapping;
    floorTexture.repeat.set(repeat, repeat);
  }
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(half * 2, half * 2),
    new THREE.MeshStandardMaterial({
      map: floorTexture,
      emissiveMap: floorTexture,
      emissive: new THREE.Color(def.groundEmissive),
      emissiveIntensity: def.groundEmissiveIntensity,
      roughness: 0.55,
      metalness: 0.15,
    }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  group.add(floor);

  const apron = new THREE.Mesh(
    new THREE.PlaneGeometry(half * 6, half * 6),
    new THREE.MeshStandardMaterial({ color: '#07060f', roughness: 0.9 }),
  );
  apron.rotation.x = -Math.PI / 2;
  apron.position.y = -0.02;
  group.add(apron);

  // --- Optional tower ring (city zones).
  if (def.towers) {
    const facadeTexture = textureLoader.load('textures/facade-texture.png');
    facadeTexture.colorSpace = THREE.SRGBColorSpace;
    facadeTexture.wrapS = THREE.RepeatWrapping;
    facadeTexture.wrapT = THREE.RepeatWrapping;
    const towerMaterialBase = new THREE.MeshStandardMaterial({
      color: '#11131f',
      roughness: 0.6,
      metalness: 0.4,
    });
    const towerCount = Math.round(half * 0.72);
    for (let i = 0; i < towerCount; i += 1) {
      const angle = (i / towerCount) * Math.PI * 2 + (rng() - 0.5) * 0.1;
      const radius = half + 7 + rng() * 14;
      const width = 5 + rng() * 6;
      const height = 14 + rng() * 24;
      const towerFacade = facadeTexture.clone();
      towerFacade.needsUpdate = true;
      towerFacade.repeat.set(Math.max(1, Math.round(width / 6)), Math.max(1, Math.round(height / 11)));
      towerFacade.offset.set(rng(), rng());
      const windowMaterial = new THREE.MeshStandardMaterial({
        color: '#3a3f55',
        map: towerFacade,
        emissiveMap: towerFacade,
        emissive: new THREE.Color('#ffffff'),
        emissiveIntensity: 0.85,
        roughness: 0.5,
        metalness: 0.3,
      });
      const tower = new THREE.Mesh(new THREE.BoxGeometry(width, height, width), [
        windowMaterial,
        windowMaterial,
        towerMaterialBase,
        towerMaterialBase,
        windowMaterial,
        windowMaterial,
      ]);
      tower.position.set(Math.cos(angle) * radius, height / 2, Math.sin(angle) * radius);
      tower.rotation.y = -angle + Math.PI / 2;
      group.add(tower);

      if (rng() > 0.55) {
        const neonColor = NEON[Math.floor(rng() * NEON.length)];
        const antenna = new THREE.Mesh(
          new THREE.CylinderGeometry(0.06, 0.06, 4 + rng() * 4),
          new THREE.MeshBasicMaterial({ color: neonColor }),
        );
        antenna.position.copy(tower.position).setY(height + 2.4);
        group.add(antenna);
      }
      if (rng() > 0.35) {
        const text = SIGN_TEXT[Math.floor(rng() * SIGN_TEXT.length)];
        const neonColor = NEON[Math.floor(rng() * NEON.length)];
        const signCanvas = document.createElement('canvas');
        signCanvas.width = 64;
        signCanvas.height = 256;
        const sctx = signCanvas.getContext('2d');
        if (sctx) {
          sctx.fillStyle = 'rgba(4,5,12,0.9)';
          sctx.fillRect(0, 0, 64, 256);
          sctx.fillStyle = neonColor;
          sctx.font = 'bold 38px "Segoe UI", system-ui, sans-serif';
          sctx.textAlign = 'center';
          const chars = text.split('');
          chars.forEach((char, idx) => {
            sctx.fillText(char, 32, 46 + idx * (200 / Math.max(chars.length, 1)));
          });
        }
        const signTexture = new THREE.CanvasTexture(signCanvas);
        signTexture.colorSpace = THREE.SRGBColorSpace;
        const signMaterial = new THREE.MeshBasicMaterial({ map: signTexture, transparent: true });
        const signHeight = Math.min(height * 0.7, 12);
        const sign = new THREE.Mesh(new THREE.PlaneGeometry(signHeight / 4, signHeight), signMaterial);
        const inward = radius - width / 2 - 0.2;
        sign.position.set(Math.cos(angle) * inward, height * 0.55, Math.sin(angle) * inward);
        sign.lookAt(0, height * 0.55, 0);
        group.add(sign);
      }
    }
  }

  // Screen alignment for billboards; keep in sync with CameraRig offset.
  const cameraDir = new THREE.Vector3(0, 15.5, 9).normalize();

  // --- Market stall billboards (city zones).
  if (def.stalls > 0) {
    const stallTextures = [
      textureLoader.load('textures/prop-stall-food.png'),
      textureLoader.load('textures/prop-stall-shard.png'),
    ];
    for (const texture of stallTextures) texture.colorSpace = THREE.SRGBColorSpace;
    const stallMaterials = stallTextures.map(
      (texture) =>
        new THREE.MeshBasicMaterial({ map: texture, transparent: true, alphaTest: 0.4, toneMapped: false }),
    );
    for (let i = 0; i < def.stalls; i += 1) {
      const angle = (i / def.stalls) * Math.PI * 2 + rng() * 0.5;
      const radius = half * (0.35 + rng() * 0.45);
      const x = Math.cos(angle) * radius;
      const z = Math.sin(angle) * radius;
      // Keep gates clear.
      if (def.portals.some((p) => Math.hypot(p.x - x, p.z - z) < 7)) continue;
      const size = 3.6 + rng() * 0.5;
      const geometry = new THREE.PlaneGeometry(size, size);
      geometry.translate(0, size * 0.42, 0);
      const stall = new THREE.Mesh(geometry, stallMaterials[i % stallMaterials.length]);
      stall.position.set(x, 0, z);
      stall.lookAt(x + cameraDir.x, cameraDir.y, z + cameraDir.z);
      group.add(stall);
      obstacles.push({ x, z, r: 1.6 });
    }
  }

  // --- Concord boundary wall.
  const wallMaterial = new THREE.MeshStandardMaterial({ color: '#10131f', roughness: 0.55, metalness: 0.45 });
  const wallTrimMaterial = new THREE.MeshStandardMaterial({
    color: '#0c2830',
    emissive: new THREE.Color('#35e0ff'),
    emissiveIntensity: 0.15,
  });
  const wallLength = half * 2 + 3;
  for (let side = 0; side < 4; side += 1) {
    const horizontal = side < 2;
    const sign = side % 2 === 0 ? -1 : 1;
    const wall = new THREE.Mesh(
      horizontal ? new THREE.BoxGeometry(wallLength, 1.4, 1) : new THREE.BoxGeometry(1, 1.4, wallLength),
      wallMaterial,
    );
    const offsetOut = half + 1.1;
    wall.position.set(horizontal ? 0 : offsetOut * sign, 0.7, horizontal ? offsetOut * sign : 0);
    group.add(wall);
    const trim = new THREE.Mesh(
      horizontal ? new THREE.BoxGeometry(wallLength, 0.05, 0.28) : new THREE.BoxGeometry(0.28, 0.05, wallLength),
      wallTrimMaterial,
    );
    trim.position.copy(wall.position).setY(1.43);
    group.add(trim);
  }

  // --- Spawn pads.
  for (const pad of def.spawnPads) {
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(1.35, 1.6, 32),
      new THREE.MeshBasicMaterial({ color: '#35e0ff', transparent: true, opacity: 0.4, side: THREE.DoubleSide }),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(pad.x, 0.06, pad.z);
    group.add(ring);
  }

  // --- Portal gates: jade double ring + light pillar + floating label.
  for (const portal of def.portals) {
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(1.7, 0.09, 8, 40),
      new THREE.MeshBasicMaterial({ color: '#58ffc4', transparent: true, opacity: 0.9 }),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(portal.x, 0.15, portal.z);
    group.add(ring);
    portalRings.push(ring);

    const pillar = new THREE.Mesh(
      new THREE.CylinderGeometry(1.25, 1.45, 7, 20, 1, true),
      new THREE.MeshBasicMaterial({
        color: '#58ffc4',
        transparent: true,
        opacity: 0.14,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    pillar.position.set(portal.x, 3.5, portal.z);
    group.add(pillar);

    const light = new THREE.PointLight('#58ffc4', 6, 12, 2);
    light.position.set(portal.x, 2.5, portal.z);
    group.add(light);

    const labelCanvas = document.createElement('canvas');
    labelCanvas.width = 512;
    labelCanvas.height = 96;
    const lctx = labelCanvas.getContext('2d');
    if (lctx) {
      lctx.font = 'bold 40px "Segoe UI", system-ui, sans-serif';
      lctx.textAlign = 'center';
      lctx.textBaseline = 'middle';
      lctx.strokeStyle = 'rgba(0,0,0,0.9)';
      lctx.lineWidth = 8;
      lctx.strokeText(portal.label, 256, 48);
      lctx.fillStyle = '#8fffd9';
      lctx.fillText(portal.label, 256, 48);
    }
    const labelTexture = new THREE.CanvasTexture(labelCanvas);
    labelTexture.colorSpace = THREE.SRGBColorSpace;
    const label = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: labelTexture, transparent: true, depthWrite: false }),
    );
    label.scale.set(7.4, 1.4, 1);
    label.position.set(portal.x, 5.6, portal.z);
    group.add(label);
  }

  // --- Lantern Bureau witness-drones.
  const lanternTexture = textureLoader.load('textures/prop-lantern-drone.png');
  lanternTexture.colorSpace = THREE.SRGBColorSpace;
  const lanternMaterial = new THREE.MeshBasicMaterial({
    map: lanternTexture,
    transparent: true,
    alphaTest: 0.35,
    toneMapped: false,
  });
  for (let i = 0; i < def.lanterns; i += 1) {
    const angle = (i / Math.max(def.lanterns, 1)) * Math.PI * 2 + rng();
    const radius = half * (0.25 + rng() * 0.5);
    const lantern = new THREE.Group();
    const board = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 2.0), lanternMaterial);
    board.lookAt(cameraDir.x, cameraDir.y, cameraDir.z);
    lantern.add(board);
    const glow = new THREE.PointLight('#ffb638', 4, 9, 2);
    lantern.add(glow);
    lantern.position.set(Math.cos(angle) * radius, 4.4, Math.sin(angle) * radius);
    group.add(lantern);
    lanterns.push(lantern);
  }

  // --- Skyline wrap.
  const skylineTexture = textureLoader.load('textures/skyline-backdrop.png');
  skylineTexture.colorSpace = THREE.SRGBColorSpace;
  skylineTexture.wrapS = THREE.RepeatWrapping;
  skylineTexture.repeat.set(3, 1);
  const skyRadius = Math.min(half * 2 + 80, 230);
  const skyline = new THREE.Mesh(
    new THREE.CylinderGeometry(skyRadius, skyRadius, 95, 48, 1, true),
    new THREE.MeshBasicMaterial({ map: skylineTexture, side: THREE.BackSide, fog: false, toneMapped: false }),
  );
  skyline.position.y = 34;
  group.add(skyline);

  return {
    group,
    obstacles,
    lanterns,
    portalRings,
    dispose() {
      disposeObject3D(group);
    },
  };
}
