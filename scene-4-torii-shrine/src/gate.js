import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { OBJECTS } from './layout.js';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Bend a box geometry along x with the kasagi-style sweep. halfLen = L/2 or RL/2. */
function sweepBend(geo, halfLen, coeff = 0.22) {
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const u = pos.getX(i);
    const s = Math.pow(Math.abs(u) / halfLen, 2.5);
    pos.setY(i, pos.getY(i) + coeff * s);
  }
  geo.computeVertexNormals();
  return geo;
}

/** Paper lantern canvas texture (drawn once). */
function makePaperTexture() {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#FFF6E8';
  g.fillRect(0, 0, 512, 256);
  g.strokeStyle = 'rgba(120,90,60,0.18)';
  g.lineWidth = 2;
  for (let y = 0; y <= 256; y += 16) {
    g.beginPath();
    g.moveTo(0, y + 0.5);
    g.lineTo(512, y + 0.5);
    g.stroke();
  }
  for (const bx of [128, 384]) {
    g.fillStyle = '#C8402E';
    g.fillRect(bx - 45, 0, 90, 256);
    g.fillStyle = '#FFFFFF';
    for (const dy of [70, 128, 186]) {
      g.fillRect(bx - 20, dy - 6, 40, 12);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Barrel-bulge a paper body geometry: scale xz by 1 + 0.12*sin(pi*t), t bottom→top. */
function barrelBulge(geo, height) {
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    const t = (y + height / 2) / height;
    const s = 1 + 0.12 * Math.sin(Math.PI * t);
    pos.setX(i, pos.getX(i) * s);
    pos.setZ(i, pos.getZ(i) * s);
  }
  geo.computeVertexNormals();
  return geo;
}

// ---------------------------------------------------------------------------
// Factory
// ---------------------------------------------------------------------------

export function createGate(ctx) {
  const group = new THREE.Group();

  const PAPER_COLOR = '#FFC27A';
  const PAPER_I = 5;
  const PAPER_DIST = 7;
  const PAPER_GLOW = 1.4;

  const gd = OBJECTS.gate;
  const gx = gd.x, gz = gd.z;
  const [pw, pd, ph] = gd.platform;
  const S = gd.postSpacing / 2;
  const postHeight = gd.postHeight;
  const postRadius = gd.postRadius;
  const steps = gd.steps;
  const yP = ph; // platform top

  // --- Materials ---
  const LACQUER = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#D8432F'),
    roughness: 0.38,
    metalness: 0.0,
    clearcoat: 0.7,
    clearcoatRoughness: 0.15,
  });
  const BLACK = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#26221F'),
    roughness: 0.6,
    metalness: 0.0,
  });
  const stoneMaps = ctx.textures.pbr('rock_surface', 1);
  const STONE = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#FFFFFF'),
    roughness: 0.85,
    metalness: 0.0,
    map: stoneMaps.map,
    normalMap: stoneMaps.normalMap,
    roughnessMap: stoneMaps.roughnessMap,
  });
  STONE.onBeforeCompile = (shader) => {
    shader.uniforms.uStoneTint = { value: new THREE.Color('#DCD6CC') };
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform vec3 uStoneTint;`)
      .replace('#include <map_fragment>', `#include <map_fragment>
        { float sl = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114)); diffuseColor.rgb = uStoneTint * (0.62 + 0.55 * sl); }`);
  };
  STONE.customProgramCacheKey = () => 'gate-stone';
  const TILE = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#36404E'),
    roughness: 0.55,
    metalness: 0.05,
  });
  const paperTex = makePaperTexture();
  const PAPER = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#FFF6E8'),
    roughness: 0.8,
    metalness: 0.0,
    emissive: new THREE.Color('#FFE2B0'),
    emissiveIntensity: 0.4,
    side: THREE.DoubleSide,
    map: paperTex,
  });

  const solid = (mesh) => { mesh.castShadow = true; mesh.receiveShadow = true; return mesh; };

  // --- 1 & 2. Platform + steps (STONE, one merged mesh) ---
  const stone = [];
  const plat = new RoundedBoxGeometry(pw, ph + 0.05, pd, 2, 0.04);
  plat.translate(gx, yP - (ph + 0.05) / 2, gz);
  stone.push(plat);
  for (let i = 0; i < steps.count; i++) {
    const top = yP * (steps.count - i) / (steps.count + 1);
    const sg = new RoundedBoxGeometry(steps.width, top + 0.05, steps.run, 2, 0.02);
    sg.translate(gx, (top - 0.05) / 2, steps.startZ + (i + 0.5) * steps.run);
    stone.push(sg);
  }
  const stoneMesh = solid(new THREE.Mesh(mergeGeometries(stone, false), STONE));
  group.add(stoneMesh);

  // --- 3, 5, 6, 7, 8. Posts / nuki / gakuzuka / shimaki / kasagi (LACQUER) ---
  const lacquer = [];
  const postY = yP + postHeight / 2;
  for (const sx of [1, -1]) {
    const post = new THREE.CylinderGeometry(postRadius * 0.92, postRadius, postHeight, 20);
    post.translate(gx + sx * S, postY, gz);
    lacquer.push(post);
  }
  const nukiY = yP + postHeight - 0.65;
  const nuki = new THREE.BoxGeometry(2 * S + 1.0, 0.18, 0.12);
  nuki.translate(gx, nukiY, gz);
  lacquer.push(nuki);

  const shimakiY0 = yP + postHeight;                 // shimaki bottom
  const gapTop = shimakiY0;                          // bottom of shimaki
  const gapBottom = nukiY + 0.09;                    // top of nuki
  const gap = gapTop - gapBottom;
  const gakuzuka = new THREE.BoxGeometry(0.16, gap, 0.12);
  gakuzuka.translate(gx, gapBottom + gap / 2, gz);
  lacquer.push(gakuzuka);

  const shimaki = new THREE.BoxGeometry(2 * S + 0.9, 0.20, 0.22);
  shimaki.translate(gx, shimakiY0 + 0.10, gz);
  lacquer.push(shimaki);

  const yK0 = shimakiY0 + 0.20;                      // kasagi bottom
  const L = 2 * S + 1.8;                              // 4.4
  const kasagi = new THREE.BoxGeometry(L, 0.24, 0.30, 48, 1, 1);
  sweepBend(kasagi, L / 2);
  kasagi.translate(gx, yK0 + 0.12, gz);
  lacquer.push(kasagi);

  const lacquerMesh = solid(new THREE.Mesh(mergeGeometries(lacquer, false), LACQUER));
  group.add(lacquerMesh);

  // --- 4. Kamaki (BLACK, one merged mesh) ---
  const black = [];
  for (const sx of [1, -1]) {
    const k = new THREE.CylinderGeometry(postRadius + 0.04, postRadius + 0.05, 0.28, 20);
    k.translate(gx + sx * S, yP + 0.14, gz);
    black.push(k);
  }
  const blackMesh = solid(new THREE.Mesh(mergeGeometries(black, false), BLACK));
  group.add(blackMesh);

  // --- 9. Tiled roof cap (TILE) ---
  const RL = L + 0.4;                                 // 4.8
  const y0 = yK0 + 0.24;                              // kasagi top = sheets reference
  const halfRL = RL / 2;
  const slopeA = 28 * Math.PI / 180;
  const cosA = Math.cos(slopeA), sinA = Math.sin(slopeA);

  // Sheet centre geometry: back/ridge edge at local z = -0.21, top face at y = +0.025.
  const sheetCenterY = y0 + 0.17 - (0.025 * cosA + 0.21 * sinA); // ≈ y0 + 0.0491
  const sheetCenterZ = 0.21 * cosA + 0.025 * sinA;            // ≈ 0.1738
  const tile = [];
  for (const dir of [1, -1]) {
    const sheet = new THREE.BoxGeometry(RL, 0.05, 0.42, 48, 1, 1);
    sweepBend(sheet, halfRL);
    sheet.rotateX(dir * slopeA);
    sheet.translate(gx, sheetCenterY, gz + dir * sheetCenterZ);
    tile.push(sheet);
  }
  const ridge = new THREE.BoxGeometry(RL, 0.09, 0.11, 48, 1, 1);
  sweepBend(ridge, halfRL);
  ridge.translate(gx, y0 + 0.17 + 0.045, gz);
  tile.push(ridge);

  const tileMesh = solid(new THREE.Mesh(mergeGeometries(tile, false), TILE));
  group.add(tileMesh);

  // --- Cover-tile ribs (InstancedMesh, TILE) ---
  const ribGeo = new THREE.CylinderGeometry(0.028, 0.028, 0.42, 6);
  const ribX = [];
  for (let u = -(halfRL - 0.08); u <= halfRL - 0.08 + 1e-6; u += 0.15) ribX.push(u);
  const ribCount = ribX.length * 2;
  const ribs = new THREE.InstancedMesh(ribGeo, TILE, ribCount);
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const pos = new THREE.Vector3();
  const one = new THREE.Vector3(1, 1, 1);
  const downFront = new THREE.Vector3(0, -sinA, cosA);
  const downBack = new THREE.Vector3(0, -sinA, -cosA);
  const surfY = y0 + 0.0491 + 0.025 * cosA + 0.03 * cosA;  // surface top center + normal offset (y)
  const surfZ = sheetCenterZ + 0.025 * sinA + 0.03 * sinA; // ≈ 0.1996
  let ri = 0;
  for (const dir of [1, -1]) {
    const down = dir === 1 ? downFront : downBack;
    q.setFromUnitVectors(up, down);
    for (let i = 0; i < ribX.length; i++) {
      const u = ribX[i];
      const sweep = 0.22 * Math.pow(Math.abs(u) / halfRL, 2.5);
      pos.set(
        gx + u,
        surfY + sweep * cosA,
        gz + dir * surfZ
      );
      m4.compose(pos, q, one);
      ribs.setMatrixAt(ri++, m4);
    }
  }
  ribs.instanceMatrix.needsUpdate = true;
  ribs.castShadow = true;
  ribs.receiveShadow = true;
  group.add(ribs);

  // --- 10. Paper lanterns (one pivot each) ---
  const lanternX = [gx - (S + 0.55), gx + (S + 0.55)];
  const pivots = [];
  const lamps = [];
  for (let i = 0; i < 2; i++) {
    const pivot = new THREE.Group();
    pivot.position.set(lanternX[i], yK0, gz);

    const cord = new THREE.CylinderGeometry(0.008, 0.008, 0.30, 4);
    cord.translate(0, -0.15, 0);
    const rimTop = new THREE.CylinderGeometry(0.22, 0.22, 0.06, 20);
    rimTop.translate(0, -0.30, 0);
    const rimBot = new THREE.CylinderGeometry(0.22, 0.22, 0.06, 20);
    rimBot.translate(0, -1.00, 0);
    const rigGeo = mergeGeometries([cord, rimTop, rimBot], false);
    const rigMesh = solid(new THREE.Mesh(rigGeo, BLACK));
    pivot.add(rigMesh);

    const paper = new THREE.CylinderGeometry(0.28, 0.28, 0.70, 24, 8, true);
    barrelBulge(paper, 0.70);
    paper.translate(0, -0.65, 0);
    const paperMat = PAPER.clone();
    paperMat.emissive.set(PAPER_COLOR);
    paperMat.emissiveIntensity = PAPER_GLOW;
    const paperMesh = new THREE.Mesh(paper, paperMat);
    paperMesh.castShadow = true;
    paperMesh.receiveShadow = false;
    pivot.add(paperMesh);

    const light = new THREE.PointLight(PAPER_COLOR, PAPER_I, PAPER_DIST, 2);
    light.position.set(0, -0.65, 0);
    light.castShadow = false;
    pivot.add(light);

    lamps.push({ name: i === 0 ? 'Gate lantern left' : 'Gate lantern right', light, glow: [paperMat], color: PAPER_COLOR, intensity: PAPER_I, emissive: PAPER_GLOW });

    pivots.push(pivot);
    group.add(pivot);
  }

  // --- update ---
  function update(dt, t) {
    for (let i = 0; i < pivots.length; i++) {
      pivots[i].rotation.z = 0.04 * Math.sin(1.3 * t + i * 1.7);
      pivots[i].rotation.x = 0.025 * Math.sin(0.9 * t + i);
    }
  }

  const object = group;
  object.name = 'gate';

  return { object, update, lamps };
}
