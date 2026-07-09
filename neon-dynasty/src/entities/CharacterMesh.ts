import * as THREE from 'three';
import type { ClassId } from '../game/data';
import { CLASSES } from '../game/data';
import { disposeObject3D } from '../utils/dispose';

export interface CharacterRig {
  root: THREE.Group;
  /** Body group used for squash/stretch (scaled around the feet). */
  body: THREE.Group;
  rightArm: THREE.Group;
  leftArm: THREE.Group;
  leftLeg: THREE.Mesh;
  rightLeg: THREE.Mesh;
  accentMaterial: THREE.MeshStandardMaterial;
  bodyMaterial: THREE.MeshStandardMaterial;
  /** Seraph drone halo (empty for other classes) for orbit animation. */
  drones: THREE.Mesh[];
  dispose(): void;
}

/**
 * Stylized procedural adept: shared humanoid frame with a class-specific
 * silhouette (twin blades / rail-bow / drone halo) and emissive lineage trims.
 */
export function createCharacterRig(classId: ClassId): CharacterRig {
  const def = CLASSES[classId];
  const accent = new THREE.Color(def.accent);

  const bodyMaterial = new THREE.MeshStandardMaterial({
    color: '#1b1e2e',
    roughness: 0.55,
    metalness: 0.35,
  });
  const clothMaterial = new THREE.MeshStandardMaterial({
    color: '#252a42',
    roughness: 0.8,
    metalness: 0.05,
  });
  const accentMaterial = new THREE.MeshStandardMaterial({
    color: def.accent,
    emissive: accent,
    emissiveIntensity: 1.6,
    roughness: 0.35,
    metalness: 0.2,
  });
  const skinMaterial = new THREE.MeshStandardMaterial({
    color: '#c7a184',
    roughness: 0.7,
    metalness: 0,
  });

  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.68, 0.38), bodyMaterial);
  torso.position.y = 1.05;
  torso.castShadow = true;
  body.add(torso);

  const chestTrim = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.09, 0.42), accentMaterial);
  chestTrim.position.y = 1.28;
  body.add(chestTrim);

  const beltTrim = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.07, 0.34), accentMaterial);
  beltTrim.position.y = 0.72;
  body.add(beltTrim);

  const head = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.34, 0.34), skinMaterial);
  head.position.y = 1.62;
  head.castShadow = true;
  body.add(head);

  const visor = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.09, 0.1), accentMaterial);
  visor.position.set(0, 1.64, -0.16);
  body.add(visor);

  const makeLeg = (side: number): THREE.Mesh => {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.66, 0.24), clothMaterial);
    leg.geometry.translate(0, -0.33, 0);
    leg.position.set(0.16 * side, 0.7, 0);
    leg.castShadow = true;
    body.add(leg);
    return leg;
  };
  const leftLeg = makeLeg(-1);
  const rightLeg = makeLeg(1);

  const makeArm = (side: number): THREE.Group => {
    const arm = new THREE.Group();
    arm.position.set(0.4 * side, 1.3, 0);
    const upper = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.56, 0.2), bodyMaterial);
    upper.geometry.translate(0, -0.28, 0);
    upper.castShadow = true;
    arm.add(upper);
    const pad = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.14, 0.28), accentMaterial);
    pad.position.y = 0.02;
    arm.add(pad);
    body.add(arm);
    return arm;
  };
  const leftArm = makeArm(-1);
  const rightArm = makeArm(1);

  const drones: THREE.Mesh[] = [];

  if (classId === 'ronin') {
    // Twin mono-blades: one per hand, edges glowing.
    for (const arm of [leftArm, rightArm]) {
      const blade = new THREE.Group();
      const edge = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.04, 1.15), accentMaterial);
      edge.position.set(0, -0.56, -0.5);
      const spine = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.08, 1.0), bodyMaterial);
      spine.position.set(0, -0.52, -0.42);
      blade.add(spine, edge);
      arm.add(blade);
    }
    const horns = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.07, 0.07), accentMaterial);
    horns.position.set(0, 1.82, 0);
    horns.rotation.z = 0.12;
    body.add(horns);
  } else if (classId === 'vector') {
    // Rail-bow: a glowing arc held in the left hand, plus a back quiver.
    const bow = new THREE.Group();
    const arc = new THREE.Mesh(
      new THREE.TorusGeometry(0.55, 0.035, 6, 24, Math.PI * 1.25),
      accentMaterial,
    );
    arc.rotation.z = Math.PI * 0.38;
    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.3, 0.07), bodyMaterial);
    bow.add(arc, grip);
    bow.position.set(0, -0.6, -0.1);
    leftArm.add(bow);
    const quiver = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.6, 6), clothMaterial);
    quiver.position.set(0.18, 1.2, 0.3);
    quiver.rotation.z = 0.35;
    body.add(quiver);
    const hoodBrim = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.08, 0.44), clothMaterial);
    hoodBrim.position.set(0, 1.8, -0.02);
    body.add(hoodBrim);
  } else {
    // Seraph: halo ring, robe skirt, and an orbiting drone congregation.
    const halo = new THREE.Mesh(new THREE.TorusGeometry(0.26, 0.03, 6, 24), accentMaterial);
    halo.position.y = 1.92;
    halo.rotation.x = Math.PI / 2;
    body.add(halo);
    const robe = new THREE.Mesh(new THREE.ConeGeometry(0.42, 0.85, 8), clothMaterial);
    robe.position.y = 0.62;
    robe.castShadow = true;
    body.add(robe);
    const droneGeometry = new THREE.OctahedronGeometry(0.09);
    for (let i = 0; i < 3; i += 1) {
      const drone = new THREE.Mesh(droneGeometry, accentMaterial);
      drone.castShadow = false;
      body.add(drone);
      drones.push(drone);
    }
  }

  return {
    root,
    body,
    rightArm,
    leftArm,
    leftLeg,
    rightLeg,
    accentMaterial,
    bodyMaterial,
    drones,
    dispose() {
      disposeObject3D(root);
    },
  };
}
