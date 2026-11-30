import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { OBJECTS, terrainHeight } from './layout.js';

const LAMP_COLOR = '#FFE2B8';
const LAMP_I = 14;
const LAMP_DIST = 10;
const LAMP_GLOW = 2.0;

/**
 * Benches and twin-globe street lamps for the Sakura River Park.
 * @param {object} ctx
 * @returns {{ object: THREE.Group, lamps: object[] }}
 */
export function createFurniture(ctx) {
  const group = new THREE.Group();
  group.name = 'furniture';

  // ---------------------------------------------------------------- benches
  // Wood geometry (merged)
  const woodParts = [];
  // Seat slats
  for (const z of [0.06, -0.05, -0.16, -0.27]) {
    const g = new THREE.BoxGeometry(1.6, 0.035, 0.09);
    g.translate(0, 0.45, z);
    woodParts.push(g.toNonIndexed());
  }
  // Back slats (slight backward lean, rotated -0.2 rad about x)
  for (let k = 0; k < 3; k++) {
    const g = new THREE.BoxGeometry(1.6, 0.09, 0.03);
    g.rotateX(-0.2);
    g.translate(0, 0.62 + 0.12 * k, -0.36 - 0.025 * k);
    woodParts.push(g.toNonIndexed());
  }
  const benchWoodGeo = mergeGeometries(woodParts, false);

  // Metal geometry (merged)
  const metalParts = [];
  for (const s of [-0.72, 0.72]) {
    const frontLeg = new THREE.BoxGeometry(0.05, 0.45, 0.05);
    frontLeg.translate(s, 0.225, 0.06);
    metalParts.push(frontLeg.toNonIndexed());

    const backLeg = new THREE.BoxGeometry(0.05, 0.92, 0.05);
    backLeg.translate(s, 0.46, -0.36);
    metalParts.push(backLeg.toNonIndexed());

    const seatRail = new THREE.BoxGeometry(0.05, 0.05, 0.46);
    seatRail.translate(s, 0.42, -0.15);
    metalParts.push(seatRail.toNonIndexed());

    const armrest = new THREE.BoxGeometry(0.05, 0.04, 0.44);
    armrest.translate(s, 0.66, -0.14);
    metalParts.push(armrest.toNonIndexed());
  }
  const benchMetalGeo = mergeGeometries(metalParts, false);

  const benchWoodMat = new THREE.MeshStandardMaterial({
    color: 0xA9753F,
    roughness: 0.6,
    map: ctx.textures.pbr('weathered_planks', 1).map,
  });
  const benchMetalMat = new THREE.MeshStandardMaterial({
    color: 0x2A2A2A,
    metalness: 0.6,
    roughness: 0.45,
  });

  const benches = OBJECTS.benches;
  const benchWood = new THREE.InstancedMesh(benchWoodGeo, benchWoodMat, benches.length);
  const benchMetal = new THREE.InstancedMesh(benchMetalGeo, benchMetalMat, benches.length);
  benchWood.castShadow = true;
  benchWood.receiveShadow = true;
  benchMetal.castShadow = true;
  benchMetal.receiveShadow = true;

  {
    const mat = new THREE.Matrix4();
    const rot = new THREE.Matrix4();
    for (let i = 0; i < benches.length; i++) {
      const b = benches[i];
      rot.makeRotationY(b.yaw);
      mat.makeTranslation(b.x, terrainHeight(b.x, b.z), b.z).multiply(rot);
      benchWood.setMatrixAt(i, mat);
      benchMetal.setMatrixAt(i, mat);
    }
    benchWood.instanceMatrix.needsUpdate = true;
    benchMetal.instanceMatrix.needsUpdate = true;
  }
  group.add(benchWood, benchMetal);

  // ---------------------------------------------------------------- lamps
  // Metal geometry (merged)
  const lampMetalParts = [];
  const base = new THREE.CylinderGeometry(0.14, 0.18, 0.35, 14);
  base.translate(0, 0.175, 0); // 0 -> 0.35
  lampMetalParts.push(base.toNonIndexed());

  const collar = new THREE.CylinderGeometry(0.08, 0.08, 0.06, 14);
  collar.translate(0, 0.38, 0);
  lampMetalParts.push(collar.toNonIndexed());

  const pole = new THREE.CylinderGeometry(0.045, 0.06, 2.85, 12);
  pole.translate(0, (0.35 + 3.2) / 2, 0); // 0.35 -> 3.2
  lampMetalParts.push(pole.toNonIndexed());

  const crossbar = new THREE.BoxGeometry(0.9, 0.04, 0.04);
  crossbar.translate(0, 3.05, 0);
  lampMetalParts.push(crossbar.toNonIndexed());

  for (const s of [-0.4, 0.4]) {
    const holder = new THREE.CylinderGeometry(0.03, 0.04, 0.06, 10);
    holder.translate(s, 3.08, 0);
    lampMetalParts.push(holder.toNonIndexed());
  }

  const finial = new THREE.CylinderGeometry(0.0, 0.05, 0.16, 10);
  finial.translate(0, 3.28, 0);
  lampMetalParts.push(finial.toNonIndexed());

  const lampMetalGeo = mergeGeometries(lampMetalParts, false);

  // Globe geometry (merged)
  const globeParts = [];
  for (const s of [-0.4, 0.4]) {
    const g = new THREE.SphereGeometry(0.17, 20, 14);
    g.translate(s, 3.26, 0);
    globeParts.push(g.toNonIndexed());
  }
  const lampGlobeGeo = mergeGeometries(globeParts, false);

  const lampMetalMat = new THREE.MeshStandardMaterial({
    color: 0x1F2A22,
    metalness: 0.55,
    roughness: 0.4,
  });
  const lampGlobeMat = new THREE.MeshStandardMaterial({
    color: 0xFFF8EE,
    roughness: 0.3,
    emissive: 0xFFE7C2,
    emissiveIntensity: 0.6,
  });

  const lampPositions = OBJECTS.lamps;
  const lampMetal = new THREE.InstancedMesh(lampMetalGeo, lampMetalMat, lampPositions.length);
  lampMetal.castShadow = true;
  lampMetal.receiveShadow = true;

  const lamps = [];

  {
    const mat = new THREE.Matrix4();
    const rot = new THREE.Matrix4();
    for (let i = 0; i < lampPositions.length; i++) {
      const [x, z] = lampPositions[i];
      rot.makeRotationY(Math.PI / 2);
      mat.makeTranslation(x, terrainHeight(x, z), z).multiply(rot);
      lampMetal.setMatrixAt(i, mat);

      const glow = lampGlobeMat.clone();
      glow.emissive.set(LAMP_COLOR);
      glow.emissiveIntensity = LAMP_GLOW;

      const globes = new THREE.Mesh(lampGlobeGeo, glow);
      globes.matrix.copy(mat);
      globes.matrixAutoUpdate = false;
      globes.castShadow = false;
      globes.receiveShadow = false;
      group.add(globes);

      const light = new THREE.PointLight(LAMP_COLOR, LAMP_I, LAMP_DIST, 2);
      light.position.set(x, terrainHeight(x, z) + 3.2, z);
      light.castShadow = false;
      group.add(light);

      lamps.push({
        name: `Lamp ${i + 1}`,
        light,
        glow: [glow],
        color: LAMP_COLOR,
        intensity: LAMP_I,
        emissive: LAMP_GLOW,
      });
    }
    lampMetal.instanceMatrix.needsUpdate = true;
  }
  group.add(lampMetal);

  return { object: group, lamps };
}
