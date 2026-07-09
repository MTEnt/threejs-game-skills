import * as THREE from 'three';
import type { Obstacle } from '../entities/Fighter';
import { ARENA } from '../game/data';
import { disposeObject3D } from '../utils/dispose';

const NEON = ['#35e0ff', '#ff3d9e', '#ffb638', '#58ffc4', '#c026ff'];
const SIGN_TEXT = ['KAIJU', 'ARC', 'CHOIR', 'FLUX', '飛燕', 'EMBER', '九環', 'MERIDIAN'];

export interface CityArena {
  group: THREE.Group;
  obstacles: Obstacle[];
  /** Witness-drone lanterns, bobbed each frame by the game loop. */
  lanterns: THREE.Group[];
  dispose(): void;
}

/**
 * Ember District: a neon canyon block built over the Third Ring's crash
 * canyon. Emissive plaza floor, perimeter towers with lit windows and
 * syndicate signage, market-stall cover in the field, corner spawn pads,
 * Lantern Bureau witness-drones, and the shattered Array arc in the sky.
 */
export function createCityArena(rng: () => number): CityArena {
  const group = new THREE.Group();
  const obstacles: Obstacle[] = [];
  const lanterns: THREE.Group[] = [];
  const half = ARENA.halfSize;

  // --- Floor: one 2K painted district ground (plaza rings, flux cracks,
  // road markings all hand-off from the painting — no tiling seams).
  const textureLoader = new THREE.TextureLoader();
  const floorTexture = textureLoader.load('textures/ground-painting.png');
  floorTexture.colorSpace = THREE.SRGBColorSpace;
  floorTexture.anisotropy = 4;
  const floorMaterial = new THREE.MeshStandardMaterial({
    map: floorTexture,
    emissiveMap: floorTexture,
    emissive: new THREE.Color('#cfeee4'),
    emissiveIntensity: 0.28,
    roughness: 0.55,
    metalness: 0.15,
  });
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(half * 2, half * 2), floorMaterial);
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  group.add(floor);

  // Outer apron so the world doesn't end at the playfield edge.
  const apron = new THREE.Mesh(
    new THREE.PlaneGeometry(half * 6, half * 6),
    new THREE.MeshStandardMaterial({ color: '#07060f', roughness: 0.9 }),
  );
  apron.rotation.x = -Math.PI / 2;
  apron.position.y = -0.02;
  group.add(apron);

  // --- Shared AI-generated facade texture for towers (cloned per tower so
  // each gets its own repeat/offset without duplicating the image).
  const facadeTexture = textureLoader.load('textures/facade-texture.png');
  facadeTexture.colorSpace = THREE.SRGBColorSpace;
  facadeTexture.wrapS = THREE.RepeatWrapping;
  facadeTexture.wrapT = THREE.RepeatWrapping;

  // --- Perimeter towers with signage.
  const towerMaterialBase = new THREE.MeshStandardMaterial({
    color: '#11131f',
    roughness: 0.6,
    metalness: 0.4,
  });
  const signMaterials: THREE.Material[] = [];
  const towerCount = 26;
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

    // Rooftop pagoda lip + antenna on some towers.
    if (rng() > 0.4) {
      const lip = new THREE.Mesh(
        new THREE.BoxGeometry(width * 1.3, 0.5, width * 1.3),
        towerMaterialBase,
      );
      lip.position.copy(tower.position).setY(height + 0.25);
      lip.rotation.y = tower.rotation.y;
      group.add(lip);
    }
    if (rng() > 0.55) {
      const neonColor = NEON[Math.floor(rng() * NEON.length)];
      const antenna = new THREE.Mesh(
        new THREE.CylinderGeometry(0.06, 0.06, 4 + rng() * 4),
        new THREE.MeshBasicMaterial({ color: neonColor }),
      );
      antenna.position.copy(tower.position).setY(height + 2.4);
      group.add(antenna);
      signMaterials.push(antenna.material as THREE.Material);
    }

    // Vertical neon sign facing the arena.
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
      signMaterials.push(signMaterial);
    }
  }

  // --- Market stalls / cover pillars inside the field (circle colliders).
  const stallSpots = [
    { x: -17, z: -10 },
    { x: 18, z: -14 },
    { x: -20, z: 14 },
    { x: 14, z: 18 },
    { x: 0, z: -22 },
    { x: -7, z: 20 },
    { x: 23, z: 4 },
    { x: -25, z: -2 },
    { x: 9, z: -27 },
    { x: -12, z: 27 },
  ];
  // Painted billboard props, screen-aligned to the fixed game camera.
  // Keep in sync with CameraRig's offset (0, 15.5, 9).
  const cameraDir = new THREE.Vector3(0, 15.5, 9).normalize();
  const stallTextures = [
    textureLoader.load('textures/prop-stall-food.png'),
    textureLoader.load('textures/prop-stall-shard.png'),
  ];
  for (const texture of stallTextures) texture.colorSpace = THREE.SRGBColorSpace;
  const stallMaterials = stallTextures.map(
    (texture) =>
      new THREE.MeshBasicMaterial({
        map: texture,
        transparent: true,
        alphaTest: 0.4,
        toneMapped: false,
      }),
  );
  stallSpots.forEach((spot, index) => {
    const size = 3.6 + rng() * 0.5;
    const geometry = new THREE.PlaneGeometry(size, size);
    geometry.translate(0, size * 0.42, 0); // feet near the ground line
    const stall = new THREE.Mesh(geometry, stallMaterials[index % stallMaterials.length]);
    stall.position.set(spot.x, 0, spot.z);
    stall.lookAt(spot.x + cameraDir.x, cameraDir.y, spot.z + cameraDir.z);
    group.add(stall);
    obstacles.push({ x: spot.x, z: spot.z, r: 1.6 });
  });

  // --- Spawn pads.
  for (const pad of ARENA.spawnPads) {
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(1.35, 1.6, 32),
      new THREE.MeshBasicMaterial({
        color: '#35e0ff',
        transparent: true,
        opacity: 0.4,
        side: THREE.DoubleSide,
      }),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(pad.x, 0.06, pad.z);
    group.add(ring);
    const glow = new THREE.PointLight('#35e0ff', 3, 8, 2);
    glow.position.set(pad.x, 1.4, pad.z);
    group.add(glow);
  }

  // --- Ring-core bleed at plaza center: the painting carries the visual;
  // a soft jade light sells the glow. No collider — the plaza stays open.
  const coreLight = new THREE.PointLight('#58ffc4', 5, 16, 2);
  coreLight.position.set(0, 3, 0);
  group.add(coreLight);

  // --- Concord boundary wall: the free-fire zone has a hard legal edge.
  const wallMaterial = new THREE.MeshStandardMaterial({
    color: '#10131f',
    roughness: 0.55,
    metalness: 0.45,
  });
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
      horizontal
        ? new THREE.BoxGeometry(wallLength, 1.4, 1)
        : new THREE.BoxGeometry(1, 1.4, wallLength),
      wallMaterial,
    );
    const offsetOut = half + 1.1;
    wall.position.set(
      horizontal ? 0 : offsetOut * sign,
      0.7,
      horizontal ? offsetOut * sign : 0,
    );
    wall.castShadow = true;
    wall.receiveShadow = true;
    group.add(wall);
    const trim = new THREE.Mesh(
      horizontal
        ? new THREE.BoxGeometry(wallLength, 0.05, 0.28)
        : new THREE.BoxGeometry(0.28, 0.05, wallLength),
      wallTrimMaterial,
    );
    trim.position.copy(wall.position).setY(1.43);
    group.add(trim);
  }

  // --- Lantern Bureau witness-drones.
  const lanternSpots = [
    { x: -10, z: -10 },
    { x: 11, z: -6 },
    { x: -8, z: 11 },
    { x: 9, z: 10 },
    { x: 0, z: -14 },
  ];
  const lanternTexture = textureLoader.load('textures/prop-lantern-drone.png');
  lanternTexture.colorSpace = THREE.SRGBColorSpace;
  const lanternMaterial = new THREE.MeshBasicMaterial({
    map: lanternTexture,
    transparent: true,
    alphaTest: 0.35,
    toneMapped: false,
  });
  for (const spot of lanternSpots) {
    const lantern = new THREE.Group();
    const board = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 2.0), lanternMaterial);
    board.lookAt(cameraDir.x, cameraDir.y, cameraDir.z);
    lantern.add(board);
    const glow = new THREE.PointLight('#ffb638', 4, 9, 2);
    lantern.add(glow);
    lantern.position.set(spot.x, 4.4, spot.z);
    group.add(lantern);
    lanterns.push(lantern);
  }

  // --- The Jade Meridian: an AI-painted skyline cylinder wraps the district,
  // broken Array ring and all. Fog-exempt so it reads at any distance.
  const skylineTexture = textureLoader.load('textures/skyline-backdrop.png');
  skylineTexture.colorSpace = THREE.SRGBColorSpace;
  skylineTexture.wrapS = THREE.RepeatWrapping;
  skylineTexture.repeat.set(3, 1);
  const skyline = new THREE.Mesh(
    new THREE.CylinderGeometry(150, 150, 95, 48, 1, true),
    new THREE.MeshBasicMaterial({
      map: skylineTexture,
      side: THREE.BackSide,
      fog: false,
      toneMapped: false,
    }),
  );
  skyline.position.y = 34;
  group.add(skyline);

  return {
    group,
    obstacles,
    lanterns,
    dispose() {
      disposeObject3D(group);
    },
  };
}
