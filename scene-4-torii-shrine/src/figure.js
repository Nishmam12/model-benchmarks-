import * as THREE from 'three';
import { OBJECTS, WATER_LEVEL, mulberry32 } from './layout.js';

export function createFigure(ctx) {
  const fig = OBJECTS.figure;
  const group = new THREE.Group();
  group.name = 'figure';

  // --- Stone ---
  const stoneGeo = new THREE.CylinderGeometry(fig.stoneR, fig.stoneR * 1.05, 0.5, 28, 1);
  const stonePos = stoneGeo.attributes.position;
  const rand = mulberry32(901);
  for (let i = 0; i < stonePos.count; i++) {
    const x = stonePos.getX(i), y = stonePos.getY(i), z = stonePos.getZ(i);
    const r = Math.hypot(x, z);
    if (r > 0.05) {
      const delta = (rand() * 2 - 1) * 0.05;
      const newR = Math.max(r + delta, 0.01);
      const s = newR / r;
      stonePos.setX(i, x * s);
      stonePos.setZ(i, z * s);
      if (y > 0) stonePos.setY(i, y + (rand() * 2 - 1) * 0.01);
    }
  }
  stoneGeo.computeVertexNormals();
  const rockMaps = ctx.textures.pbr('rock_surface', 1);
  const stoneMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#FFFFFF'),
    roughness: 0.85,
    map: rockMaps.map,
    normalMap: rockMaps.normalMap,
    roughnessMap: rockMaps.roughnessMap,
  });
  stoneMat.onBeforeCompile = (shader) => {
    shader.uniforms.uStoneTint = { value: new THREE.Color('#DAD5CD') };
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform vec3 uStoneTint;`)
      .replace('#include <map_fragment>', `#include <map_fragment>
        { float sl = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114)); diffuseColor.rgb = uStoneTint * (0.62 + 0.55 * sl); }`);
  };
  stoneMat.customProgramCacheKey = () => 'figure-stone';
  const stone = new THREE.Mesh(stoneGeo, stoneMat);
  stone.position.y = -0.25; // geometry centred; top at local y 0
  group.add(stone);

  // --- Materials ---
  const kimonoMat = new THREE.MeshPhysicalMaterial({
    color: 0xc8402e,
    roughness: 0.75,
    sheen: 0.6,
    sheenColor: new THREE.Color(0xff9a8a),
    sheenRoughness: 0.5,
  });
  const obiMat = new THREE.MeshStandardMaterial({ color: 0x5a1e1a, roughness: 0.6 });
  const skinMat = new THREE.MeshStandardMaterial({ color: 0xf1d3bc, roughness: 0.6 });
  const hairMat = new THREE.MeshStandardMaterial({ color: 0x1b1816, roughness: 0.45 });
  const collarMat = new THREE.MeshStandardMaterial({ color: 0xf4efe8, roughness: 0.7 });

  // --- Folded legs / kimono hem ---
  const legsGeo = new THREE.SphereGeometry(1, 32, 20);
  legsGeo.scale(0.24, 0.13, 0.28);
  legsGeo.translate(0, 0.12, -0.02);
  const legsPos = legsGeo.attributes.position;
  for (let i = 0; i < legsPos.count; i++) {
    if (legsPos.getY(i) < 0.005) legsPos.setY(i, 0.005);
  }
  legsGeo.computeVertexNormals();
  const legs = new THREE.Mesh(legsGeo, kimonoMat);
  group.add(legs);

  // --- Torso group, pivot at y 0.16 ---
  const torso = new THREE.Group();
  torso.position.y = 0.16;
  group.add(torso);

  // Torso (lathe)
  const profile = [
    [0.0, 0.16], [0.17, 0.16], [0.16, 0.30], [0.15, 0.46],
    [0.135, 0.56], [0.10, 0.62], [0.05, 0.655], [0.0, 0.66],
  ].map(([r, y]) => new THREE.Vector2(r, y));
  const torsoGeo = new THREE.LatheGeometry(profile, 32);
  torsoGeo.scale(1, 1, 0.8);
  torsoGeo.translate(0, -0.16, 0);
  const torsoMesh = new THREE.Mesh(torsoGeo, kimonoMat);
  torso.add(torsoMesh);

  // Obi + back bow
  const obiGeo = new THREE.CylinderGeometry(0.158, 0.162, 0.10, 32);
  obiGeo.scale(1, 1, 0.8);
  const obi = new THREE.Mesh(obiGeo, obiMat);
  obi.position.y = 0.36 - 0.16;
  torso.add(obi);
  const bow = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.09, 0.05), obiMat);
  bow.position.set(0, 0.37 - 0.16, -0.135);
  torso.add(bow);

  // Collar
  const collarGeo = new THREE.TorusGeometry(0.052, 0.012, 8, 24);
  collarGeo.rotateX(Math.PI / 2);
  const collar = new THREE.Mesh(collarGeo, collarMat);
  collar.position.y = 0.655 - 0.16;
  torso.add(collar);

  // Neck + head
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.038, 0.07, 16), skinMat);
  neck.position.y = 0.685 - 0.16;
  torso.add(neck);
  const headGeo = new THREE.SphereGeometry(0.095, 28, 20);
  headGeo.scale(1, 1.1, 1);
  const head = new THREE.Mesh(headGeo, skinMat);
  head.position.set(0, 0.79 - 0.16, 0.005);
  torso.add(head);

  // Hair
  const hairGeo = new THREE.SphereGeometry(0.103, 28, 16, 0, Math.PI * 2, 0, Math.PI * 0.62);
  hairGeo.rotateX(-0.55);
  hairGeo.scale(1, 1.1, 1);
  const hair = new THREE.Mesh(hairGeo, hairMat);
  hair.position.set(0, 0.79 - 0.16, 0.005);
  torso.add(hair);
  const bun = new THREE.Mesh(new THREE.SphereGeometry(0.055, 20, 14), hairMat);
  bun.position.set(0, 0.87 - 0.16, -0.07);
  torso.add(bun);

  // Sleeves + hands
  const sleeveGeo = new THREE.CapsuleGeometry(0.058, 0.20, 6, 12);
  const handGeo = new THREE.SphereGeometry(0.038, 14, 10);
  const up = new THREE.Vector3(0, 1, 0);
  for (const s of [-1, 1]) {
    const shoulder = new THREE.Vector3(s * 0.13, 0.56 - 0.16, 0.0);
    const wrist = new THREE.Vector3(s * 0.07, 0.30 - 0.16, 0.17);
    const dir = wrist.clone().sub(shoulder);
    const mid = shoulder.clone().add(wrist).multiplyScalar(0.5);
    const sleeve = new THREE.Mesh(sleeveGeo, kimonoMat);
    sleeve.quaternion.setFromUnitVectors(up, dir.normalize());
    sleeve.position.copy(mid);
    torso.add(sleeve);
    const hand = new THREE.Mesh(handGeo, skinMat);
    hand.position.set(s * 0.04, 0.29 - 0.16, 0.19);
    torso.add(hand);
  }

  // Shadows on every mesh
  group.traverse((o) => {
    if (o.isMesh) {
      o.castShadow = true;
      o.receiveShadow = true;
    }
  });

  // Placement: local y = 0 is the stone top
  const yS = WATER_LEVEL + 0.04;
  group.position.set(fig.x, yS, fig.z);
  group.rotation.y = fig.yaw;

  function update(dt, t) {
    torso.scale.y = 1 + 0.008 * Math.sin(t * 1.5708);
  }

  return { object: group, update };
}
