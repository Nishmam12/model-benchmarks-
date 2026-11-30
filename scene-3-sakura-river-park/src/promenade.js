import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { OBJECTS, terrainHeight, mulberry32 } from './layout.js';

export function createPromenade(ctx) {
  const { x0, x1, z0, z1 } = OBJECTS.promenade;
  const cx = (x0 + x1) / 2;
  const cz = (z0 + z1) / 2;

  // --- Joint base -------------------------------------------------------
  const baseGeo = new THREE.PlaneGeometry(x1 - x0, z1 - z0, 24, 160);
  baseGeo.rotateX(-Math.PI / 2);
  baseGeo.translate(cx, 0, cz);
  const bPos = baseGeo.attributes.position;
  for (let i = 0; i < bPos.count; i++) {
    const x = bPos.getX(i), z = bPos.getZ(i);
    bPos.setY(i, terrainHeight(x, z) + 0.018);
  }
  baseGeo.computeVertexNormals();
  const base = new THREE.Mesh(
    baseGeo,
    new THREE.MeshStandardMaterial({ color: 0x3a2e24, roughness: 1 })
  );
  base.receiveShadow = true;

  // --- Paving bricks ----------------------------------------------------
  const bricks = [];
  let row = 0;
  for (let z = z0 + 0.10; z < z1; z += 0.20) {
    const shift = (row % 2) * 0.16;
    for (let x = x0 + 0.16 + shift; x < x1; x += 0.32) {
      if (x - 0.14 < x0 || x + 0.14 > x1) continue;
      bricks.push([x, z]);
    }
    row++;
  }

  const rng = mulberry32(4242);
  const brickGeo = new RoundedBoxGeometry(0.28, 0.06, 0.16, 2, 0.012);
  const brickMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.85,
    normalMap: ctx.textures.pbr('rock_surface', 2).normalMap,
  });
  brickMat.normalScale.set(0.6, 0.6);

  const inst = new THREE.InstancedMesh(brickGeo, brickMat, bricks.length);
  const dummy = new THREE.Object3D();
  const colA = new THREE.Color('#9C7A55');
  const colB = new THREE.Color('#C29A6B');
  const col = new THREE.Color();
  for (let i = 0; i < bricks.length; i++) {
    const [x, z] = bricks[i];
    const y = terrainHeight(x, z) + 0.045 + (rng() - 0.5) * 0.012;
    const yaw = (rng() - 0.5) * 0.035;
    col.copy(colA).lerp(colB, rng()).multiplyScalar(0.92 + 0.16 * rng());
    dummy.position.set(x, y, z);
    dummy.rotation.set(0, yaw, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    inst.setMatrixAt(i, dummy.matrix);
    inst.setColorAt(i, col);
  }
  inst.instanceMatrix.needsUpdate = true;
  if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
  inst.castShadow = true;
  inst.receiveShadow = true;

  // --- Kerbs --------------------------------------------------------------
  const kerbY = terrainHeight(cx, cz) + 0.03;
  const kerbLen = z1 - z0;
  const gL = new THREE.BoxGeometry(0.12, 0.09, kerbLen);
  gL.translate(x0 - 0.06, kerbY, cz);
  const gR = new THREE.BoxGeometry(0.12, 0.09, kerbLen);
  gR.translate(x1 + 0.06, kerbY, cz);
  const kerbMesh = new THREE.Mesh(
    mergeGeometries([gL, gR]),
    new THREE.MeshStandardMaterial({ color: 0x7d6a55, roughness: 0.9 })
  );
  kerbMesh.castShadow = true;
  kerbMesh.receiveShadow = true;

  // --- Group -------------------------------------------------------------
  const group = new THREE.Group();
  group.name = 'promenade';
  group.add(base, inst, kerbMesh);
  return { object: group };
}
