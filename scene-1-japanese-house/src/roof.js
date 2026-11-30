import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

const E = 2.65;   // eave half-width (0.9 m overhang beyond posts at 1.75)
const R = 1.1;    // ridge half-length
const CL = 0.55;  // corner lift
const OV = 0.12;  // overall eave curve

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function distToSegment(px, pz, ax, az, bx, bz) {
  const abx = bx - ax, abz = bz - az;
  const len2 = abx * abx + abz * abz;
  let t = ((px - ax) * abx + (pz - az) * abz) / len2;
  t = Math.max(0, Math.min(1, t));
  const cx = ax + abx * t, cz = az + abz * t;
  const dx = px - cx, dz = pz - cz;
  return Math.hypot(dx, dz);
}

export function createRoof(ctx, { eaveY }) {
  const y0 = eaveY + 0.25;
  const y1 = eaveY + 2.0;

  function roofY(x, z) {
    const ax = Math.abs(x), az = Math.abs(z);
    const tz = (E - az) / E;
    const tx = (E - ax) / (E - R);
    let t = Math.min(tz, tx);
    t = Math.max(0, Math.min(1, t));
    const base = y0 + (y1 - y0) * Math.pow(t, 1.45);
    const c = Math.pow(ax / E, 6.0) * Math.pow(az / E, 6.0);
    let lift = CL * c;
    lift += OV * Math.pow(Math.max(ax, az) / E, 4.0);
    return base + lift;
  }

  const group = new THREE.Group();

  // ---------- 1. roof surface + fascia skirt ----------
  const surfGeo = new THREE.PlaneGeometry(2 * E, 2 * E, 60, 60);
  surfGeo.rotateX(-Math.PI / 2);
  const pos = surfGeo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    pos.setY(i, roofY(x, z));
  }
  surfGeo.computeVertexNormals();

  // perimeter skirt (vertical strip down 0.08 m)
  const skirtStep = 60;
  const skirtPos = [], skirtIdx = [];
  let vBase = 0;
  const edges = [
    { ax: -E, az: E, bx: E, bz: E },   // front
    { ax: E, az: -E, bx: -E, bz: -E }, // back
    { ax: -E, az: -E, bx: -E, bz: E }, // left
    { ax: E, az: E, bx: E, bz: -E },   // right
  ];
  for (const e of edges) {
    for (let i = 0; i <= skirtStep; i++) {
      const t = i / skirtStep;
      const x = e.ax + (e.bx - e.ax) * t;
      const z = e.az + (e.bz - e.az) * t;
      const y = roofY(x, z);
      skirtPos.push(x, y, z, x, y - 0.08, z);
    }
    for (let i = 0; i < skirtStep; i++) {
      const a = vBase + i * 2, b = a + 1, c = a + 2, d = a + 3;
      skirtIdx.push(a, b, c, b, d, c);
    }
    vBase += (skirtStep + 1) * 2;
  }
  const skirtGeo = new THREE.BufferGeometry();
  skirtGeo.setAttribute('position', new THREE.Float32BufferAttribute(skirtPos, 3));
  skirtGeo.setIndex(skirtIdx);
  skirtGeo.computeVertexNormals();

  const surfMat = new THREE.MeshStandardMaterial({
    color: 0x414B5A, roughness: 0.75, metalness: 0.0, side: THREE.DoubleSide
  });
  surfMat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vLocal;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLocal = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vLocal;
        float rh(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float rn(vec2 p){
          vec2 i = floor(p), f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(mix(rh(i), rh(i + vec2(1.0, 0.0)), u.x),
                     mix(rh(i + vec2(0.0, 1.0)), rh(i + vec2(1.0, 1.0)), u.x), u.y);
        }`)
      .replace('#include <map_fragment>', `#include <map_fragment>
        float eaveDist = min(2.65 - abs(vLocal.x), 2.65 - abs(vLocal.z));
        float gf = fract(eaveDist / 0.30);
        float groove = 1.0 - smoothstep(0.02, 0.12, gf);
        float likn = rn(vLocal.xz * 6.5);
        float lich = groove * smoothstep(0.5, 0.85, likn) * 0.25;
        diffuseColor.rgb *= 1.0 - 0.35 * groove;
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.549, 0.604, 0.416), lich);`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor += (rn(vLocal.xz * 5.0) - 0.5) * 0.2;`);
  };
  surfMat.customProgramCacheKey = () => 'roofSurf';

  const surf = new THREE.Mesh(surfGeo, surfMat);
  const skirt = new THREE.Mesh(skirtGeo, surfMat);
  group.add(surf, skirt);

  // ---------- 2. gables on both ridge ends ----------
  const gableMat = new THREE.MeshStandardMaterial({ color: 0xC8402E, roughness: 0.45, metalness: 0.0 });
  const yBaseG = y0 + 0.55 * (y1 - y0);
  for (const sx of [-1, 1]) {
    const gx = sx * (R + 0.35);
    const yTop = roofY(gx, 0);
    // solve |z| where roofY(gx, z) = yBaseG
    let lo = 0, hi = E;
    for (let i = 0; i < 24; i++) {
      const mid = (lo + hi) / 2;
      if (roofY(gx, mid) > yBaseG) lo = mid; else hi = mid;
    }
    const zSpan = lo;
    const shape = new THREE.Shape();
    shape.moveTo(-zSpan, yBaseG);
    shape.lineTo(zSpan, yBaseG);
    shape.lineTo(0, yTop);
    shape.closePath();
    const gGeo = new THREE.ExtrudeGeometry(shape, { depth: 0.04, bevelEnabled: false });
    gGeo.rotateY(Math.PI / 2); // extrusion now along +x, shape x now along -z
    const gable = new THREE.Mesh(gGeo, gableMat);
    gable.position.set(gx - 0.02, 0, 0);
    group.add(gable);
  }

  // ---------- 3. round tiles (kawara) ----------
  const tileGeo = new THREE.CylinderGeometry(0.055, 0.055, 0.32, 12, 1, true, 0, Math.PI);

  const panGeo = new THREE.CylinderGeometry(0.16, 0.16, 0.32, 10, 1, true, Math.PI * 1.5 - 0.6, 1.2);
  const tileMat = new THREE.MeshStandardMaterial({ color: 0xFFFFFF, roughness: 0.6, metalness: 0.05, side: THREE.DoubleSide });
  const panMat = new THREE.MeshStandardMaterial({ color: 0x3E4757, roughness: 0.55, metalness: 0.05, side: THREE.DoubleSide });

  // collect tile placements
  const placements = [];
  const rng = mulberry32(14014);
  const eps = 0.01;

  // ridge + hip segments for distance checks
  const hipSegs = [];
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    hipSegs.push([sx * R, 0, sx * E, sz * E]);
  }

  const ax = Math.abs(0); // placeholder to avoid unused lint noise
  void ax;

  for (let rowX = -E + 0.14; rowX <= E - 0.05; rowX += 0.28) {
    for (let z = -E + 0.15; z <= E - 0.05; z += 0.30) {
      const x = rowX;
      const tz = (E - Math.abs(z)) / E;
      const tx = (E - Math.abs(x)) / (E - R);
      if (!(tz < tx)) continue; // front/back slopes only
      if (distToSegment(x, z, -R, 0, R, 0) < 0.15) continue;
      let nearHip = false;
      for (const s of hipSegs) if (distToSegment(x, z, s[0], s[1], s[2], s[3]) < 0.15) { nearHip = true; break; }
      if (nearHip) continue;
      placements.push({ x, z, along: 'z' });
    }
  }
  for (let rowZ = -E + 0.14; rowZ <= E - 0.05; rowZ += 0.28) {
    for (let x = -E + 0.15; x <= E - 0.05; x += 0.30) {
      const z = rowZ;
      const tz = (E - Math.abs(z)) / E;
      const tx = (E - Math.abs(x)) / (E - R);
      if (!(tx < tz)) continue; // hip-end slopes only
      if (distToSegment(x, z, -R, 0, R, 0) < 0.15) continue;
      let nearHip = false;
      for (const s of hipSegs) if (distToSegment(x, z, s[0], s[1], s[2], s[3]) < 0.15) { nearHip = true; break; }
      if (nearHip) continue;
      placements.push({ x, z, along: 'x' });
    }
  }

  const tiles = new THREE.InstancedMesh(tileGeo, tileMat, placements.length);
  tiles.castShadow = true; tiles.receiveShadow = true;

  const pans = new THREE.InstancedMesh(panGeo, panMat, placements.length);
  pans.castShadow = true; pans.receiveShadow = true;

  const dummy = new THREE.Object3D();
  const m4 = new THREE.Matrix4();
  const up = new THREE.Vector3(0, 1, 0);
  const uAxis = new THREE.Vector3();
  const upPerp = new THREE.Vector3();
  const zAxis = new THREE.Vector3();
  const p = new THREE.Vector3();
  const baseCol = new THREE.Color(0x4B5668);
  const tmpCol = new THREE.Color();

  for (let i = 0; i < placements.length; i++) {
    const pl = placements[i];
    // finite-difference gradient
    const dydx = (roofY(pl.x + eps, pl.z) - roofY(pl.x - eps, pl.z)) / (2 * eps);
    const dydz = (roofY(pl.x, pl.z + eps) - roofY(pl.x, pl.z - eps)) / (2 * eps);
    // horizontal downhill direction
    let hx = -dydx, hz = -dydz;
    const hl = Math.hypot(hx, hz);
    if (hl < 1e-6) { hz = pl.along === 'z' ? Math.sign(pl.z) || 1 : 0; hx = pl.along === 'x' ? Math.sign(pl.x) || 1 : 0; }
    else { hx /= hl; hz /= hl; }
    // vertical change along this direction
    const L = 0.3;
    const nx = pl.x + hx * L, nz = pl.z + hz * L;
    const ny = roofY(nx, nz);
    uAxis.set(hx * L, ny - roofY(pl.x, pl.z), hz * L).normalize();
    upPerp.copy(up).addScaledVector(uAxis, -up.dot(uAxis)).normalize();
    zAxis.crossVectors(upPerp, uAxis).normalize();

    // store downhill direction + basis for eave-cap placement
    pl.hx = hx; pl.hz = hz;
    pl.uAxis = uAxis.clone();
    pl.upPerp = upPerp.clone();
    pl.zAxis = zAxis.clone();
    pl.tileCenter = new THREE.Vector3(pl.x, roofY(pl.x, pl.z) + 0.02, pl.z);

    m4.makeBasis(upPerp, uAxis, zAxis);
    dummy.quaternion.setFromRotationMatrix(m4);
    dummy.position.copy(pl.tileCenter);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    tiles.setMatrixAt(i, dummy.matrix);
    const bright = 1.0 + (rng() - 0.5) * 0.16;
    tmpCol.copy(baseCol).multiplyScalar(bright);
    tiles.setColorAt(i, tmpCol);

    // pan tile in the trough between cover tiles
    dummy.position.copy(pl.tileCenter).addScaledVector(zAxis, 0.14).addScaledVector(upPerp, 0.145);
    dummy.updateMatrix();
    pans.setMatrixAt(i, dummy.matrix);
    const panBright = 1.0 + (rng() - 0.5) * 0.12;
    tmpCol.setScalar(panBright);
    pans.setColorAt(i, tmpCol);
  }
  tiles.instanceMatrix.needsUpdate = true;
  if (tiles.instanceColor) tiles.instanceColor.needsUpdate = true;
  pans.instanceMatrix.needsUpdate = true;
  if (pans.instanceColor) pans.instanceColor.needsUpdate = true;
  group.add(tiles, pans);

  // end caps at the eave
  const eaveIdx = [];
  for (let i = 0; i < placements.length; i++) {
    const pl = placements[i];
    const ex = pl.x + pl.hx * 0.30;
    const ez = pl.z + pl.hz * 0.30;
    let isEave = true;
    for (let j = 0; j < placements.length; j++) {
      if (i === j) continue;
      const o = placements[j];
      if (o.along !== pl.along) continue;
      const dx = o.x - ex, dz = o.z - ez;
      if (dx * dx + dz * dz < 0.08 * 0.08) { isEave = false; break; }
    }
    if (isEave) eaveIdx.push(i);
  }

  const endGeo = new THREE.CylinderGeometry(0.062, 0.062, 0.025, 16);
  const endMat = new THREE.MeshStandardMaterial({ color: 0x36404E, roughness: 0.45, metalness: 0.15 });
  const endCaps = new THREE.InstancedMesh(endGeo, endMat, eaveIdx.length);
  endCaps.castShadow = true; endCaps.receiveShadow = true;
  for (let k = 0; k < eaveIdx.length; k++) {
    const pl = placements[eaveIdx[k]];
    m4.makeBasis(pl.upPerp, pl.uAxis, pl.zAxis);
    dummy.quaternion.setFromRotationMatrix(m4);
    dummy.position.copy(pl.tileCenter).addScaledVector(pl.uAxis, 0.16);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    endCaps.setMatrixAt(k, dummy.matrix);
  }
  endCaps.instanceMatrix.needsUpdate = true;
  group.add(endCaps);

  // ---------- 4. ridge + hip ridges ----------
  const ridgeMat = new THREE.MeshStandardMaterial({ color: 0x36404E, roughness: 0.55, metalness: 0.1 });

  const ridgeLen = 2 * (R + 0.4);
  const ridge = new THREE.Mesh(new THREE.BoxGeometry(ridgeLen + 0.1, 0.32, 0.26), ridgeMat);
  ridge.position.set(0, y1 + 0.02, 0);
  group.add(ridge);

  const hipGeoParts = [];
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const pAx = sx * R, pAz = 0;
    const pBx = sx * E, pBz = sz * E;
    const segs = 8;
    for (let j = 0; j < segs; j++) {
      const t0 = j / segs, t1 = (j + 1) / segs;
      const ax0 = pAx + (pBx - pAx) * t0, az0 = pAz + (pBz - pAz) * t0;
      const ax1 = pAx + (pBx - pAx) * t1, az1 = pAz + (pBz - pAz) * t1;
      const ay0 = roofY(ax0, az0), ay1 = roofY(ax1, az1);
      const dx = ax1 - ax0, dz = az1 - az0, dy = ay1 - ay0;
      const len = Math.hypot(dx, dz) + 0.05;
      const midX = (ax0 + ax1) / 2, midZ = (az0 + az1) / 2;
      const midY = (ay0 + ay1) / 2 + 0.05;
      const dir = new THREE.Vector3(dx, dy, dz).normalize();
      const side = new THREE.Vector3().crossVectors(up, dir).normalize();
      const upv = new THREE.Vector3().crossVectors(dir, side).normalize();
      const g = new THREE.BoxGeometry(len, 0.18, 0.16);
      const mat4 = new THREE.Matrix4().makeBasis(dir, upv, side);
      mat4.setPosition(midX, midY, midZ);
      g.applyMatrix4(mat4);
      hipGeoParts.push(g);
    }
  }
  const hipRidges = new THREE.Mesh(mergeGeometries(hipGeoParts), ridgeMat);
  group.add(hipRidges);

  // ---------- 5. onigawara end caps ----------
  const capMat = new THREE.MeshStandardMaterial({ color: 0x36404E, roughness: 0.45, metalness: 0.15 });
  const caps = [];
  for (const sx of [-1, 1]) {
    const cap = new THREE.Mesh(new RoundedBoxGeometry(0.14, 0.36, 0.32, 2, 0.05), capMat);
    cap.position.set(sx * (R + 0.4), y1 + 0.2, 0);
    caps.push(cap);
  }
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const cap = new THREE.Mesh(new RoundedBoxGeometry(0.32, 0.36, 0.14, 2, 0.05), capMat);
    const dirX = sx * (E - R), dirZ = sz * E;
    const yaw = Math.atan2(-dirZ, dirX);
    cap.position.set(sx * E, roofY(sx * E, sz * E) + 0.18, sz * E);
    cap.rotation.y = yaw;
    caps.push(cap);
  }
  for (const c of caps) group.add(c);

  // ---------- 6. rafters under the eaves ----------
  const rafterMat = new THREE.MeshStandardMaterial({ color: 0xC8402E, roughness: 0.45, metalness: 0.0 });
  const rafterGeos = [];
  const postLine = 1.75;
  const overLen = E - postLine;

  function addRafter(radial, alongPos, radialSign) {
    // radial: 'x' or 'z'; alongPos: coordinate along the side
    let pI, pO;
    if (radial === 'z') {
      pI = new THREE.Vector3(alongPos, 0, radialSign * postLine);
      pO = new THREE.Vector3(alongPos, 0, radialSign * E);
    } else {
      pI = new THREE.Vector3(radialSign * postLine, 0, alongPos);
      pO = new THREE.Vector3(radialSign * E, 0, alongPos);
    }
    const topOuter = roofY(pO.x, pO.z) - 0.06;
    const topInner = roofY(pI.x, pI.z) - 0.06;
    const dy = topOuter - topInner;
    const dir = new THREE.Vector3(pO.x - pI.x, dy, pO.z - pI.z);
    const len = Math.hypot(dir.x, dir.z) + 0.1;
    dir.normalize();
    const side = new THREE.Vector3().crossVectors(up, dir).normalize();
    const upv = new THREE.Vector3().crossVectors(dir, side).normalize();
    const g = new THREE.BoxGeometry(0.06, 0.09, len);
    const mat4 = new THREE.Matrix4().makeBasis(side, upv, dir);
    const mid = new THREE.Vector3((pI.x + pO.x) / 2, (topOuter + topInner) / 2 - 0.045, (pI.z + pO.z) / 2);
    mat4.setPosition(mid);
    g.applyMatrix4(mat4);
    rafterGeos.push(g);
  }

  for (let x = -postLine; x <= postLine + 0.001; x += 0.3) {
    addRafter('z', x, 1);
    addRafter('z', x, -1);
    if (Math.abs(x) < postLine - 0.01) {
      // also later placed on x sides below
    }
  }
  for (let z = -postLine; z <= postLine + 0.001; z += 0.3) {
    addRafter('x', z, 1);
    addRafter('x', z, -1);
  }

  const rafters = new THREE.Mesh(mergeGeometries(rafterGeos), rafterMat);
  group.add(rafters);

  group.traverse((o) => {
    if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; }
  });

  return { object: group };
}
