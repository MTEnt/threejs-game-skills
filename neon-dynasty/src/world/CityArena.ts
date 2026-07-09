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

  // --- Floor: asphalt + flux-bleed grid + plaza rings, glowing via emissiveMap.
  const floorCanvas = document.createElement('canvas');
  floorCanvas.width = 1024;
  floorCanvas.height = 1024;
  const ctx = floorCanvas.getContext('2d');
  if (!ctx) throw new Error('Could not create floor texture context.');
  ctx.fillStyle = '#181a2c';
  ctx.fillRect(0, 0, 1024, 1024);
  // Patchy asphalt
  for (let i = 0; i < 700; i += 1) {
    ctx.fillStyle = `rgba(255,255,255,${rng() * 0.05})`;
    ctx.fillRect(rng() * 1024, rng() * 1024, 2 + rng() * 26, 2 + rng() * 26);
  }
  for (let i = 0; i < 250; i += 1) {
    ctx.fillStyle = `rgba(8,8,20,${0.2 + rng() * 0.4})`;
    ctx.fillRect(rng() * 1024, rng() * 1024, 2 + rng() * 18, 2 + rng() * 18);
  }
  // Flux grid seams
  ctx.strokeStyle = 'rgba(53, 224, 255, 0.30)';
  ctx.lineWidth = 2;
  const cell = 1024 / 15;
  for (let i = 0; i <= 15; i += 1) {
    ctx.beginPath();
    ctx.moveTo(i * cell, 0);
    ctx.lineTo(i * cell, 1024);
    ctx.moveTo(0, i * cell);
    ctx.lineTo(1024, i * cell);
    ctx.stroke();
  }
  // Plaza: concentric rings over the ring-core
  ctx.strokeStyle = 'rgba(88, 255, 196, 0.85)';
  for (const [radius, width] of [
    [170, 6],
    [120, 3],
    [64, 3],
    [28, 8],
  ] as const) {
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.arc(512, 512, radius, 0, Math.PI * 2);
    ctx.stroke();
  }
  // Radial cracks bleeding flux out of the buried core
  ctx.strokeStyle = 'rgba(88, 255, 196, 0.4)';
  ctx.lineWidth = 3;
  for (let i = 0; i < 9; i += 1) {
    const angle = (i / 9) * Math.PI * 2 + rng() * 0.4;
    ctx.beginPath();
    ctx.moveTo(512 + Math.cos(angle) * 30, 512 + Math.sin(angle) * 30);
    let radius = 30;
    let a = angle;
    while (radius < 170 + rng() * 260) {
      radius += 26 + rng() * 30;
      a += (rng() - 0.5) * 0.5;
      ctx.lineTo(512 + Math.cos(a) * radius, 512 + Math.sin(a) * radius);
    }
    ctx.stroke();
  }

  const floorTexture = new THREE.CanvasTexture(floorCanvas);
  floorTexture.colorSpace = THREE.SRGBColorSpace;
  const floorMaterial = new THREE.MeshStandardMaterial({
    map: floorTexture,
    emissiveMap: floorTexture,
    emissive: new THREE.Color('#7dffd9'),
    emissiveIntensity: 0.38,
    roughness: 0.42,
    metalness: 0.25,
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

  // --- Shared window texture for towers.
  const windowCanvas = document.createElement('canvas');
  windowCanvas.width = 128;
  windowCanvas.height = 256;
  const wctx = windowCanvas.getContext('2d');
  if (!wctx) throw new Error('Could not create window texture context.');
  wctx.fillStyle = '#05060c';
  wctx.fillRect(0, 0, 128, 256);
  for (let y = 8; y < 248; y += 14) {
    for (let x = 8; x < 120; x += 12) {
      const lit = rng();
      if (lit > 0.55) {
        const color = lit > 0.92 ? NEON[Math.floor(rng() * NEON.length)] : '#ffd9a0';
        wctx.fillStyle = color;
        wctx.globalAlpha = 0.35 + rng() * 0.65;
        wctx.fillRect(x, y, 7, 9);
      }
    }
  }
  wctx.globalAlpha = 1;
  const windowTexture = new THREE.CanvasTexture(windowCanvas);
  windowTexture.colorSpace = THREE.SRGBColorSpace;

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
    const windowMaterial = new THREE.MeshStandardMaterial({
      color: '#0a0c16',
      emissiveMap: windowTexture,
      emissive: new THREE.Color('#ffffff'),
      emissiveIntensity: 1.0,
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
  for (const spot of stallSpots) {
    const stall = new THREE.Group();
    const neonColor = NEON[Math.floor(rng() * NEON.length)];
    const base = new THREE.Mesh(
      new THREE.BoxGeometry(2.4, 1.5, 2.0),
      new THREE.MeshStandardMaterial({ color: '#181b2c', roughness: 0.7, metalness: 0.2 }),
    );
    base.position.y = 0.75;
    base.castShadow = true;
    base.receiveShadow = true;
    const roof = new THREE.Mesh(
      new THREE.BoxGeometry(3.0, 0.14, 2.6),
      new THREE.MeshStandardMaterial({
        color: '#141628',
        roughness: 0.55,
        metalness: 0.3,
      }),
    );
    roof.position.y = 2.1;
    // Neon trim strip under the awning instead of a glowing slab.
    const trim = new THREE.Mesh(
      new THREE.BoxGeometry(3.05, 0.05, 2.65),
      new THREE.MeshStandardMaterial({
        color: neonColor,
        emissive: new THREE.Color(neonColor),
        emissiveIntensity: 1.4,
      }),
    );
    trim.position.y = 2.0;
    stall.add(trim);
    const posts = new THREE.Mesh(
      new THREE.BoxGeometry(0.1, 2.1, 0.1),
      new THREE.MeshStandardMaterial({ color: '#2a2f4a', roughness: 0.6 }),
    );
    posts.position.set(1.3, 1.05, 1.1);
    const posts2 = posts.clone();
    posts2.position.set(-1.3, 1.05, 1.1);
    stall.add(base, roof, posts, posts2);
    stall.position.set(spot.x, 0, spot.z);
    stall.rotation.y = rng() * Math.PI;
    group.add(stall);
    obstacles.push({ x: spot.x, z: spot.z, r: 1.7 });
  }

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

  // --- Ring-core beacon at plaza center.
  const core = new THREE.Mesh(
    new THREE.CylinderGeometry(0.9, 1.4, 0.5, 9),
    new THREE.MeshStandardMaterial({
      color: '#0f2b22',
      emissive: new THREE.Color('#58ffc4'),
      emissiveIntensity: 1.6,
      roughness: 0.3,
      metalness: 0.5,
    }),
  );
  core.position.y = 0.25;
  group.add(core);
  obstacles.push({ x: 0, z: 0, r: 1.6 });
  const coreLight = new THREE.PointLight('#58ffc4', 7, 18, 2);
  coreLight.position.set(0, 3, 0);
  group.add(coreLight);

  // --- Concord boundary wall: the free-fire zone has a hard legal edge.
  const wallMaterial = new THREE.MeshStandardMaterial({
    color: '#10131f',
    roughness: 0.55,
    metalness: 0.45,
  });
  const wallTrimMaterial = new THREE.MeshStandardMaterial({
    color: '#35e0ff',
    emissive: new THREE.Color('#35e0ff'),
    emissiveIntensity: 1.2,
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
        ? new THREE.BoxGeometry(wallLength, 0.08, 0.5)
        : new THREE.BoxGeometry(0.5, 0.08, wallLength),
      wallTrimMaterial,
    );
    trim.position.copy(wall.position).setY(1.44);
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
  for (const spot of lanternSpots) {
    const lantern = new THREE.Group();
    const shell = new THREE.Mesh(
      new THREE.SphereGeometry(0.32, 12, 10),
      new THREE.MeshStandardMaterial({
        color: '#ffb638',
        emissive: new THREE.Color('#ffb638'),
        emissiveIntensity: 2.4,
        roughness: 0.3,
      }),
    );
    const fins = new THREE.Mesh(
      new THREE.TorusGeometry(0.44, 0.03, 6, 18),
      new THREE.MeshStandardMaterial({ color: '#3a2c12', roughness: 0.5, metalness: 0.6 }),
    );
    fins.rotation.x = Math.PI / 2;
    lantern.add(shell, fins);
    lantern.position.set(spot.x, 4.4, spot.z);
    group.add(lantern);
    lanterns.push(lantern);
  }

  // --- The shattered Array: a broken jade ring arcing across the night sky.
  const arc = new THREE.Mesh(
    new THREE.TorusGeometry(85, 2.2, 8, 64, Math.PI * 0.75),
    new THREE.MeshBasicMaterial({
      color: '#2b8f6f',
      transparent: true,
      opacity: 0.55,
      fog: false,
    }),
  );
  arc.position.set(-20, -18, -95);
  arc.rotation.set(0.35, 0.15, 0.5);
  group.add(arc);
  // Debris chunks trailing off the break.
  const debrisMaterial = new THREE.MeshBasicMaterial({
    color: '#2b8f6f',
    transparent: true,
    opacity: 0.4,
    fog: false,
  });
  for (let i = 0; i < 14; i += 1) {
    const chunk = new THREE.Mesh(new THREE.OctahedronGeometry(0.8 + rng() * 2.2), debrisMaterial);
    chunk.position.set(-70 + rng() * 60, 38 + rng() * 26, -95 + rng() * 24);
    chunk.rotation.set(rng() * 3, rng() * 3, rng() * 3);
    group.add(chunk);
  }

  // --- Starfield.
  const starCount = 260;
  const starPositions = new Float32Array(starCount * 3);
  for (let i = 0; i < starCount; i += 1) {
    const theta = rng() * Math.PI * 2;
    const y = 30 + rng() * 90;
    const radius = 60 + rng() * 120;
    starPositions[i * 3] = Math.cos(theta) * radius;
    starPositions[i * 3 + 1] = y;
    starPositions[i * 3 + 2] = Math.sin(theta) * radius;
  }
  const starGeometry = new THREE.BufferGeometry();
  starGeometry.setAttribute('position', new THREE.BufferAttribute(starPositions, 3));
  const stars = new THREE.Points(
    starGeometry,
    new THREE.PointsMaterial({ color: '#8ea4ff', size: 0.5, fog: false }),
  );
  group.add(stars);

  return {
    group,
    obstacles,
    lanterns,
    dispose() {
      disposeObject3D(group);
    },
  };
}
