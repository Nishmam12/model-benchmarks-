import * as THREE from 'three';
import { TILE_HALF, OBJECTS, terrainHeight, grassDensity, mulberry32 } from '../layout.js';

/* Canvas texture: two cells — daisy (left) and clover (right). */
function makeFlowerTexture() {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 128;
  const g = c.getContext('2d');
  g.clearRect(0, 0, 256, 128);

  // --- left cell: daisy ---
  const cx = 64, cy = 64;
  g.save();
  g.translate(cx, cy);
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2;
    g.save();
    g.rotate(a);
    g.beginPath();
    g.ellipse(0, -20, 6, 20, 0, 0, Math.PI * 2);
    g.fillStyle = '#FDFDF8';
    g.fill();
    g.restore();
  }
  g.beginPath();
  g.arc(0, 0, 9, 0, Math.PI * 2);
  g.fillStyle = '#F2C94C';
  g.fill();
  g.beginPath();
  g.arc(0, 0, 4.5, 0, Math.PI * 2);
  g.fillStyle = '#D9A53A';
  g.fill();
  g.restore();

  // --- right cell: clover head (cluster of white-pink dots) ---
  g.save();
  g.translate(192, 64);
  const rr = mulberry32(77);
  for (let i = 0; i < 14; i++) {
    const a = rr() * Math.PI * 2;
    const d = Math.sqrt(rr()) * 20;
    const r = 3.5 + rr() * 3.5;
    g.beginPath();
    g.arc(Math.cos(a) * d, Math.sin(a) * d, r, 0, Math.PI * 2);
    g.fillStyle = rr() < 0.5 ? '#FDF9F2' : '#F6D7E0';
    g.fill();
  }
  g.beginPath();
  g.arc(0, 0, 5, 0, Math.PI * 2);
  g.fillStyle = '#F8ECF0';
  g.fill();
  g.restore();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/* Single rounded petal with a small notch at the tip, pink gradient. */
function makePetalTexture() {
  const c = document.createElement('canvas');
  c.width = 64; c.height = 96;
  const g = c.getContext('2d');
  const grad = g.createLinearGradient(0, 96, 0, 0);
  grad.addColorStop(0, '#EFA3BF');
  grad.addColorStop(1, '#F8D7E3');
  g.beginPath();
  // rounded body with notched tip at top
  g.moveTo(32, 6);
  g.quadraticCurveTo(44, 2, 46, 16);   // right tip lobe
  g.quadraticCurveTo(42, 12, 32, 22);  // notch
  g.quadraticCurveTo(22, 12, 18, 16);  // left tip lobe
  g.quadraticCurveTo(20, 2, 32, 6);
  g.quadraticCurveTo(58, 34, 54, 58);  // right body
  g.quadraticCurveTo(50, 88, 32, 92);  // rounded base
  g.quadraticCurveTo(14, 88, 10, 58);  // left body
  g.quadraticCurveTo(6, 34, 18, 16);
  g.closePath();
  g.fillStyle = grad;
  g.fill();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

export function createScatter(ctx, crowns) {
  const object = new THREE.Group();

  const _m = new THREE.Matrix4();
  const _q = new THREE.Quaternion();
  const _e = new THREE.Euler();
  const _p = new THREE.Vector3();
  const _s = new THREE.Vector3(1, 1, 1);
  const _c = new THREE.Color();

  const valid = (x, z) =>
    Math.abs(x) <= TILE_HALF && Math.abs(z) <= TILE_HALF && grassDensity(x, z) > 0.3;

  /* ============ 1. Clover / daisy flowers (1800) ============ */
  const FLOWER_COUNT = 1800;
  const CLUSTER_COUNT = 90;
  const PER_CLUSTER = 20;

  const flowerGeo = new THREE.PlaneGeometry(0.06, 0.06);
  const flowerCells = new Float32Array(FLOWER_COUNT);
  flowerGeo.setAttribute('aCell', new THREE.InstancedBufferAttribute(flowerCells, 1));

  const flowerMat = new THREE.MeshStandardMaterial({
    map: makeFlowerTexture(),
    alphaTest: 0.5,
    side: THREE.DoubleSide,
    roughness: 0.9,
    metalness: 0,
  });
  flowerMat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aCell;\nvarying float vCell;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvCell = aCell;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vCell;')
      .replace('#include <map_fragment>', `
        vec2 uu = vMapUv;
        uu.x = uu.x * 0.5 + vCell * 0.5;
        vec4 sampledDiffuseColor = texture2D( map, uu );
        diffuseColor *= sampledDiffuseColor;
      `);
  };

  const flowers = new THREE.InstancedMesh(flowerGeo, flowerMat, FLOWER_COUNT);
  flowers.frustumCulled = false;
  flowers.receiveShadow = true;
  flowers.castShadow = false;

  {
    const rand = mulberry32(1901);
    let placed = 0;
    // Pick 90 valid cluster centres.
    const clusters = [];
    let guard = 0;
    while (clusters.length < CLUSTER_COUNT && guard++ < 5000) {
      const x = (rand() * 2 - 1) * (TILE_HALF - 0.5);
      const z = (rand() * 2 - 1) * (TILE_HALF - 0.5);
      if (valid(x, z)) clusters.push([x, z]);
    }
    for (const [cx, cz] of clusters) {
      let n = 0, g2 = 0;
      while (n < PER_CLUSTER && g2++ < 200 && placed < FLOWER_COUNT) {
        const a = rand() * Math.PI * 2;
        const d = Math.sqrt(rand()) * 0.6;
        const x = cx + Math.cos(a) * d;
        const z = cz + Math.sin(a) * d;
        if (!valid(x, z)) continue;
        const tilt = (rand() * 2 - 1) * (25 * Math.PI / 180);
        const yaw = rand() * Math.PI * 2;
        _e.set(-Math.PI / 2 + tilt, yaw, (rand() * 2 - 1) * (25 * Math.PI / 180));
        _q.setFromEuler(_e);
        _p.set(x, terrainHeight(x, z) + 0.10 + rand() * 0.12, z);
        _m.compose(_p, _q, _s);
        flowers.setMatrixAt(placed, _m);
        flowers.setColorAt(placed, _c.setHSL(0.08 + rand() * 0.03, 0.25 + rand() * 0.2, 0.92 + rand() * 0.06));
        flowerCells[placed] = rand() < 0.5 ? 0 : 1;
        placed++;
        n++;
      }
    }
    flowers.count = placed;
    flowers.instanceMatrix.needsUpdate = true;
    if (flowers.instanceColor) flowers.instanceColor.needsUpdate = true;
    flowers.geometry.getAttribute('aCell').needsUpdate = true;
  }
  object.add(flowers);

  /* ============ 2. Moss patches (220) ============ */
  const MOSS_COUNT = 220;
  const mossGeo = new THREE.CircleGeometry(0.25, 10);
  {
    const rand = mulberry32(2207);
    const pos = mossGeo.getAttribute('position');
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i);
      const r = Math.hypot(x, y);
      if (r > 0.01) {
        const k = 1 + (rand() - 0.5) * 0.6;
        pos.setXY(i, x * k, y * k);
      }
    }
    mossGeo.computeVertexNormals();
    mossGeo.rotateX(-Math.PI / 2);
  }
  const mossMat = new THREE.MeshStandardMaterial({
    roughness: 1,
    metalness: 0,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const moss = new THREE.InstancedMesh(mossGeo, mossMat, MOSS_COUNT);
  moss.frustumCulled = false;
  moss.receiveShadow = true;
  moss.castShadow = false;

  {
    const rand = mulberry32(3359);
    const rockColA = new THREE.Color('#4C6B26');
    const rockColB = new THREE.Color('#6B8A33');
    let placed = 0;
    const rocks = OBJECTS.rocks;
    let guard = 0;
    while (placed < MOSS_COUNT && guard++ < 8000) {
      let x, z;
      if (rand() < 0.6) {
        // near a rock (within 1.2 m)
        const rock = rocks[Math.floor(rand() * rocks.length)];
        const a = rand() * Math.PI * 2;
        const d = Math.sqrt(rand()) * 1.2;
        x = rock.x + Math.cos(a) * d;
        z = rock.z + Math.sin(a) * d;
      } else {
        // under a tree crown (within 0.7 * radius)
        const crown = crowns[Math.floor(rand() * crowns.length)];
        const a = rand() * Math.PI * 2;
        const d = Math.sqrt(rand()) * crown.radius * 0.7;
        x = crown.center.x + Math.cos(a) * d;
        z = crown.center.z + Math.sin(a) * d;
      }
      if (!valid(x, z)) continue;
      _e.set(0, rand() * Math.PI * 2, 0);
      _q.setFromEuler(_e);
      const sc = 0.6 + rand() * 1.1;
      _s.set(sc, 1, sc);
      _p.set(x, terrainHeight(x, z) + 0.01, z);
      _m.compose(_p, _q, _s);
      moss.setMatrixAt(placed, _m);
      _c.copy(rockColA).lerp(rockColB, rand());
      moss.setColorAt(placed, _c);
      placed++;
    }
    moss.count = placed;
    moss.instanceMatrix.needsUpdate = true;
    if (moss.instanceColor) moss.instanceColor.needsUpdate = true;
  }
  object.add(moss);

  /* ============ 3. Fallen petals (6000) ============ */
  const PETAL_COUNT = 6000;
  const petalGeo = new THREE.PlaneGeometry(0.035, 0.045);
  const petalMat = new THREE.MeshStandardMaterial({
    map: makePetalTexture(),
    alphaTest: 0.5,
    side: THREE.DoubleSide,
    roughness: 0.9,
    metalness: 0,
  });
  const petals = new THREE.InstancedMesh(petalGeo, petalMat, PETAL_COUNT);
  petals.frustumCulled = false;
  petals.receiveShadow = true;
  petals.castShadow = false;

  {
    const rand = mulberry32(4411);
    let placed = 0, guard = 0;
    while (placed < PETAL_COUNT && guard++ < PETAL_COUNT * 8) {
      let x, z;
      if (rand() < 0.5) {
        const crown = crowns[Math.floor(rand() * crowns.length)];
        const a = rand() * Math.PI * 2;
        const d = Math.sqrt(rand()) * crown.radius * 1.1;
        x = crown.center.x + Math.cos(a) * d;
        z = crown.center.z + Math.sin(a) * d;
        if (Math.abs(x) > TILE_HALF || Math.abs(z) > TILE_HALF) continue;
      } else {
        x = (rand() * 2 - 1) * (TILE_HALF - 0.3);
        z = (rand() * 2 - 1) * (TILE_HALF - 0.3);
      }
      if (!valid(x, z)) continue;
      const tilt = (rand() * 2 - 1) * (20 * Math.PI / 180);
      const yaw = rand() * Math.PI * 2;
      _e.set(-Math.PI / 2 + tilt, yaw, (rand() * 2 - 1) * (20 * Math.PI / 180));
      _q.setFromEuler(_e);
      _p.set(x, terrainHeight(x, z) + 0.03 + rand() * 0.17, z);
      _m.compose(_p, _q, _s.set(1, 1, 1));
      petals.setMatrixAt(placed, _m);
      _c.setHSL(0.96 + rand() * 0.03, 0.55 + rand() * 0.2, 0.78 + rand() * 0.12);
      petals.setColorAt(placed, _c);
      placed++;
    }
    petals.count = placed;
    petals.instanceMatrix.needsUpdate = true;
    if (petals.instanceColor) petals.instanceColor.needsUpdate = true;
  }
  object.add(petals);

  return { object };
}
