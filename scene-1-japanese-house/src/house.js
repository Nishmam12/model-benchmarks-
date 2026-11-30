import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createRoof } from './roof.js';
import { OBJECTS, terrainHeight } from './layout.js';

/** Canvas texture showing ONE 1 m wide wall bay (256 x 512 px). */
function makeWallTexture(shoji) {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 512;
  const g = c.getContext('2d');
  // plaster background
  g.fillStyle = '#F2EEE6';
  g.fillRect(0, 0, 256, 512);
  // shoji paper area between rail (y 182) and lower band (y 414)
  if (shoji) {
    g.fillStyle = '#F7F3EA';
    g.fillRect(0, 182, 256, 414 - 182);
  }
  // lower wooden band filling the bottom 98 px
  g.fillStyle = '#4A3526';
  g.fillRect(0, 414, 256, 512 - 414);
  // thin vertical board lines every 32 px in the band
  g.fillStyle = '#3A2A20';
  for (let x = 0; x < 256; x += 32) g.fillRect(x, 414, 2, 98);
  // top beam
  g.fillRect(0, 0, 256, 16);
  // horizontal rail
  g.fillRect(0, 170, 256, 12);
  // shoji lattice
  if (shoji) {
    for (let x = 0; x < 256; x += 32) g.fillRect(x, 182, 2, 414 - 182);
    for (let y = 182; y <= 414; y += 46) g.fillRect(0, y, 256, 2);
  }
  // dark timber post at the left edge
  g.fillRect(0, 0, 16, 512);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  return tex;
}

export function createHouse(ctx) {
  const house = OBJECTS.house;
  const { x, z, yaw, w, d, stilt, wall1, w2, d2, wall2 } = house;
  const F = stilt;
  const U0 = F + wall1 + 0.2;

  const planks = ctx.textures.pbr('weathered_planks', 1).map;

  const WOOD = new THREE.MeshStandardMaterial({ color: 0x3A2A20, roughness: 0.7, map: planks });
  const FLOOR = new THREE.MeshStandardMaterial({ color: 0x8A6440, roughness: 0.6, map: planks });
  const STONE = new THREE.MeshStandardMaterial({ color: 0xBDB8AE, roughness: 0.9 });
  const WALL = new THREE.MeshStandardMaterial({ roughness: 0.85, map: makeWallTexture(false) });
  const SHOJI = new THREE.MeshStandardMaterial({
    roughness: 0.8, emissive: 0xFFF3DC, emissiveIntensity: 0.15, map: makeWallTexture(true),
  });

  const group = new THREE.Group();

  // 1. Stilts: 15 posts (5 x positions x 3 z values) merged into one WOOD mesh
  const postXs = [];
  for (let k = 0; k < 5; k++) postXs.push(-w / 2 + 0.2 + (k * (w - 0.4)) / 4);
  const postZs = [-d / 2 + 0.2, d / 2 - 0.2, d / 2 + 1.0];

  const woodGeos = [];
  for (const px of postXs) {
    for (const pz of postZs) {
      const g = new THREE.BoxGeometry(0.16, F, 0.16);
      g.translate(px, F / 2, pz);
      woodGeos.push(g);
    }
  }
  // 5. corner posts (ground + upper) merged into the same WOOD mesh
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const g = new THREE.BoxGeometry(0.18, wall1, 0.18);
      g.translate(sx * w / 2, F + wall1 / 2, sz * d / 2);
      woodGeos.push(g);
      const g2 = new THREE.BoxGeometry(0.16, wall2, 0.16);
      g2.translate(sx * w2 / 2, U0 + wall2 / 2, sz * d2 / 2);
      woodGeos.push(g2);
    }
  }
  group.add(new THREE.Mesh(mergeGeometries(woodGeos), WOOD));

  // Stone pads under each post
  const padGeos = [];
  for (const px of postXs) {
    for (const pz of postZs) {
      const g = new THREE.BoxGeometry(0.34, 0.12, 0.34);
      g.translate(px, 0.03, pz);
      padGeos.push(g);
    }
  }
  group.add(new THREE.Mesh(mergeGeometries(padGeos), STONE));

  // 2. Floor including the 1.2 m veranda at +z
  const floor = new THREE.Mesh(new THREE.BoxGeometry(w + 0.2, 0.18, d + 1.2), FLOOR);
  floor.position.set(0, F - 0.09, 0.6);
  group.add(floor);

  // wall panels: uv.x multiplied by the panel width so the texture repeats every metre
  function panel(width, height, px, py, pz, rotY, mat) {
    const geo = new THREE.PlaneGeometry(width, height);
    const uv = geo.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * width);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(px, py, pz);
    mesh.rotation.y = rotY;
    group.add(mesh);
  }

  // 3. Ground-floor walls (w x d) from y F to F + wall1
  const fy = F + wall1 / 2;
  panel(w, wall1, 0, fy, d / 2, 0, SHOJI);          // front (+z)
  panel(w, wall1, 0, fy, -d / 2, Math.PI, WALL);    // back
  panel(d, wall1, w / 2, fy, 0, Math.PI / 2, WALL); // right (+x)
  panel(d, wall1, -w / 2, fy, 0, -Math.PI / 2, WALL); // left (-x)

  // 4. Upper-floor walls (w2 x d2) from U0 to U0 + wall2
  const uy = U0 + wall2 / 2;
  panel(w2, wall2, 0, uy, d2 / 2, 0, SHOJI);        // front (+z)
  panel(w2, wall2, 0, uy, -d2 / 2, Math.PI, WALL);  // back
  panel(d2, wall2, w2 / 2, uy, 0, Math.PI / 2, WALL);  // right (+x)
  panel(d2, wall2, -w2 / 2, uy, 0, -Math.PI / 2, WALL); // left (-x)

  // 6 & 7 & 8: roofs + gable whitener + shadow flags
  function finishRoof(r) {
    r.traverse((o) => {
      if (o.isMesh && o.material && o.material.color && o.material.color.getHex() === 0xC8402E) {
        o.material.color.setHex(0xE8E2D6);
      }
    });
    r.traverse((o) => {
      if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; }
    });
  }

  const rA = createRoof(ctx, { eaveY: 0 }).object;
  rA.position.set(0, F + wall1, 0.3);
  rA.scale.set((w / 2 + 0.9) / 2.65, 0.55, (d / 2 + 1.3) / 2.65);
  finishRoof(rA);
  group.add(rA);

  const rB = createRoof(ctx, { eaveY: 0 }).object;
  rB.position.set(0, U0 + wall2, 0);
  rB.scale.set((w2 / 2 + 0.8) / 2.65, 0.75, (d2 / 2 + 0.8) / 2.65);
  finishRoof(rB);
  group.add(rB);

  group.traverse((o) => {
    if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; }
  });

  group.name = 'house';
  group.position.set(house.x, terrainHeight(house.x, house.z), house.z);
  group.rotation.y = house.yaw;

  return { object: group };
}
