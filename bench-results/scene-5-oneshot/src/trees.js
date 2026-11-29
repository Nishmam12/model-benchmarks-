import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { injectWind } from './wind.js';

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeBarkTexture() {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 512;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#3a302b';
  ctx.fillRect(0, 0, 256, 512);
  for (let i = 0; i < 700; i++) {
    const x = Math.random() * 256, y = Math.random() * 512;
    const len = 20 + Math.random() * 80;
    const v = 30 + Math.random() * 45;
    ctx.strokeStyle = `rgba(${v + 20},${v + 5},${v},${0.25 + Math.random() * 0.3})`;
    ctx.lineWidth = 1 + Math.random() * 2.5;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + (Math.random() - 0.5) * 8, y + len * 0.5, x + (Math.random() - 0.5) * 6, y + len);
    ctx.stroke();
  }
  for (let i = 0; i < 46; i++) {
    const y = Math.random() * 512;
    ctx.fillStyle = `rgba(215,205,195,${0.12 + Math.random() * 0.25})`;
    ctx.fillRect(0, y, 256, 1 + Math.random() * 2.2);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

export function makeBlossomTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, 256, 256);
  function flower(cx, cy, r, tone) {
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2 + Math.random() * 0.2;
      const px = cx + Math.cos(a) * r * 0.62;
      const py = cy + Math.sin(a) * r * 0.62;
      ctx.fillStyle = tone;
      ctx.beginPath();
      ctx.ellipse(px, py, r * 0.62, r * 0.5, a, 0, Math.PI * 2);
      ctx.fill();
      ctx.save();
      ctx.globalCompositeOperation = 'destination-out';
      ctx.beginPath();
      ctx.ellipse(px + Math.cos(a) * r * 0.55, py + Math.sin(a) * r * 0.55, r * 0.28, r * 0.22, a, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    ctx.fillStyle = '#d4557f';
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.22, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#f4c86a';
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.1, 0, Math.PI * 2);
    ctx.fill();
  }
  flower(110, 96, 46, '#f7cfe0');
  flower(168, 140, 40, '#f2b9d2');
  flower(86, 168, 42, '#f4cbe0');
  flower(150, 72, 34, '#efabc9');
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeLeafTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, 64, 64);
  ctx.fillStyle = '#8fb86a';
  ctx.beginPath();
  ctx.ellipse(32, 32, 10, 22, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#5f7f3e';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(32, 12);
  ctx.lineTo(32, 52);
  ctx.stroke();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const TREES = [
  { x: -6.2, z: -8.4, h: 7.0, seed: 11 },
  { x: -7.0, z: -4.8, h: 5.6, seed: 23 },
  { x: 4.4, z: -3.4, h: 6.2, seed: 37 },
  { x: 6.2, z: -6.0, h: 7.5, seed: 41 },
  { x: 7.0, z: -1.3, h: 6.0, seed: 53 },
  { x: 6.9, z: 2.4, h: 6.5, seed: 67 },
  { x: 4.4, z: 7.2, h: 6.0, seed: 79 },
  { x: 8.0, z: 7.6, h: 6.3, seed: 91 }
];

function generateTree(spec, barkMat, blossomData) {
  const rand = mulberry32(spec.seed);
  const group = new THREE.Group();
  const segments = [];
  const tips = [];
  const cx = spec.x, cz = spec.z;

  function addSegment(a, dir, len, r0, r1) {
    const b = a.clone().addScaledVector(dir, len);
    segments.push({ a: a.clone(), b, r0, r1 });
    return b;
  }

  function branch(pos, dir, len, radius, depth) {
    const kink = new THREE.Vector3((rand() - 0.5) * 0.35, (rand() - 0.35) * 0.22, (rand() - 0.5) * 0.35);
    const nDir = dir.clone().add(kink).normalize();
    const end = addSegment(pos, nDir, len, radius, radius * 0.62);
    if (depth <= 0) { tips.push(end); return; }
    const n = depth >= 2 ? 3 : (rand() > 0.35 ? 2 : 3);
    for (let i = 0; i < n; i++) {
      const spread = 0.5 + rand() * 0.45;
      const theta = rand() * Math.PI * 2;
      const axis = new THREE.Vector3(Math.cos(theta), 0, Math.sin(theta));
      const up = new THREE.Vector3(0, 0.85 + rand() * 0.5, 0);
      const childDir = nDir.clone().multiplyScalar(0.45).addScaledVector(axis, spread).add(up).normalize();
      branch(end, childDir, len * (0.58 + rand() * 0.18), radius * 0.58, depth - 1);
    }
  }

  branch(new THREE.Vector3(cx, 0, cz), new THREE.Vector3(0, 1, 0), 2.0 + rand() * 0.4, 0.42, 4);

  const flare = new THREE.CylinderGeometry(0.55, 0.78, 0.5, 10);
  const flareMesh = new THREE.Mesh(flare, barkMat);
  flareMesh.position.set(cx, 0.22, cz);
  flareMesh.castShadow = true;
  group.add(flareMesh);

  const geoms = [];
  for (const s of segments) {
    const len = s.a.distanceTo(s.b);
    const g = new THREE.CylinderGeometry(s.r1, s.r0, len, 7, 1, true);
    g.translate(0, len / 2, 0);
    const dir = s.b.clone().sub(s.a).normalize();
    const quat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
    g.applyQuaternion(quat);
    g.translate(s.a.x, s.a.y, s.a.z);
    geoms.push(g);
  }
  if (geoms.length) {
    const merged = mergeGeometries(geoms, false);
    const mesh = new THREE.Mesh(merged, barkMat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  }

  let sum = new THREE.Vector3();
  for (const t of tips) sum.add(t);
  const canopyCenter = tips.length ? sum.clone().multiplyScalar(1 / tips.length) : new THREE.Vector3(cx, spec.h, cz);
  let maxDist = 0;
  for (const t of tips) maxDist = Math.max(maxDist, t.distanceTo(canopyCenter));
  const canopyRadius = Math.max(1.8, maxDist);

  const cardCount = Math.floor(canopyRadius * canopyRadius * 9);
  for (let i = 0; i < cardCount; i++) {
    const theta = rand() * Math.PI * 2;
    const phi = Math.acos(2 * rand() - 1);
    const rr = canopyRadius * (0.72 + rand() * 0.36);
    const p = new THREE.Vector3(
      canopyCenter.x + Math.sin(phi) * Math.cos(theta) * rr * 1.05,
      canopyCenter.y + Math.cos(phi) * rr * 0.72,
      canopyCenter.z + Math.sin(phi) * Math.sin(theta) * rr
    );
    blossomData.push({ pos: p, scale: 0.55 + rand() * 0.55 });
  }

  return { group, canopy: { center: canopyCenter, radius: canopyRadius, treeX: cx, treeZ: cz } };
}

export function createTrees() {
  const barkTex = makeBarkTexture();
  barkTex.repeat.set(2, 2);
  const barkMat = new THREE.MeshStandardMaterial({ map: barkTex, roughness: 0.82, metalness: 0.02 });

  const blossomTex = makeBlossomTexture();
  const leafTex = makeLeafTexture();

  const group = new THREE.Group();
  const blossomCards = [];
  const canopies = [];

  for (const spec of TREES) {
    const { group: tg, canopy } = generateTree(spec, barkMat, blossomCards);
    canopies.push(canopy);
    group.add(tg);
  }

  const cardGeo = new THREE.PlaneGeometry(1, 1);
  const cardMat = new THREE.MeshStandardMaterial({
    map: blossomTex,
    alphaTest: 0.42,
    side: THREE.DoubleSide,
    roughness: 0.75,
    metalness: 0,
    emissive: new THREE.Color('#38121f'),
    emissiveIntensity: 0.35
  });
  injectWind(cardMat, { amp: 0.07, freq: 0.7 });

  const blossoms = new THREE.InstancedMesh(cardGeo, cardMat, blossomCards.length);
  const dummy = new THREE.Object3D();
  const col = new THREE.Color();
  const randAttr = new THREE.InstancedBufferAttribute(new Float32Array(blossomCards.length), 1);
  for (let i = 0; i < blossomCards.length; i++) {
    const c = blossomCards[i];
    dummy.position.copy(c.pos);
    dummy.rotation.set((Math.random() - 0.5) * 0.5, Math.random() * Math.PI * 2, 0);
    dummy.scale.setScalar(c.scale);
    dummy.updateMatrix();
    blossoms.setMatrixAt(i, dummy.matrix);
    const t = Math.random();
    col.setHSL(0.97 + t * 0.02, 0.55 + t * 0.18, 0.72 - t * 0.22);
    blossoms.setColorAt(i, col);
    randAttr.setX(i, Math.random());
  }
  cardGeo.setAttribute('aRand', randAttr);
  blossoms.instanceColor.needsUpdate = true;
  blossoms.castShadow = true;
  group.add(blossoms);

  // light-green leaf cards (~12%)
  const leafCount = Math.max(1, Math.floor(blossomCards.length * 0.12));
  const leafMat = new THREE.MeshStandardMaterial({
    map: leafTex, alphaTest: 0.42, side: THREE.DoubleSide, roughness: 0.8
  });
  injectWind(leafMat, { amp: 0.09, freq: 0.7 });
  const leafGeo = cardGeo.clone();
  const leaves = new THREE.InstancedMesh(leafGeo, leafMat, leafCount);
  const leafRand = new THREE.InstancedBufferAttribute(new Float32Array(leafCount), 1);
  for (let i = 0; i < leafCount; i++) {
    const c = blossomCards[Math.floor(Math.random() * blossomCards.length)];
    dummy.position.copy(c.pos);
    dummy.rotation.set(Math.random() * 0.6, Math.random() * Math.PI * 2, 0);
    dummy.scale.setScalar(0.4 + Math.random() * 0.35);
    dummy.updateMatrix();
    leaves.setMatrixAt(i, dummy.matrix);
    leafRand.setX(i, Math.random());
  }
  leafGeo.setAttribute('aRand', leafRand);
  leaves.instanceMatrix.needsUpdate = true;
  leaves.castShadow = true;
  group.add(leaves);

  return { group, canopies };
}
