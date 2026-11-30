import * as THREE from 'three';
import { WATER_LEVEL, OBJECTS, mulberry32, terrainHeight, pondSDF } from '../layout.js';
import { wind, windGLSL } from '../wind.js';

/* ---------------------------------------------------------------- lily pads */

function padGradientTexture(size, seed) {
  const rng = mulberry32(seed);
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const cx = size/2, cy = size/2;
  const grad = g.createRadialGradient(cx, cy, size*0.05, cx, cy, size*0.5);
  grad.addColorStop(0, '#3D6629');
  grad.addColorStop(0.55, '#527A30');
  grad.addColorStop(1, '#6B8A3A');
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  // radial veins
  g.strokeStyle = 'rgba(28, 55, 18, 0.35)';
  g.lineWidth = 2;
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2 + (rng() - 0.5) * 0.3;
    g.beginPath();
    g.moveTo(cx + Math.cos(a) * size * 0.04, cy + Math.sin(a) * size * 0.04);
    g.lineTo(cx + Math.cos(a) * size * 0.48, cy + Math.sin(a) * size * 0.48);
    g.stroke();
  }
  // soft mottling blotches
  for (let i = 0; i < 40; i++) {
    const a = rng() * Math.PI * 2;
    const rr = Math.sqrt(rng()) * size * 0.42;
    const bx = cx + Math.cos(a) * rr, by = cy + Math.sin(a) * rr;
    const rad = 4 + rng() * 10;
    const col = i % 2 === 0 ? '95, 115, 45' : '35, 60, 22';
    const rg = g.createRadialGradient(bx, by, 0, bx, by, rad);
    rg.addColorStop(0, `rgba(${col}, 0.22)`);
    rg.addColorStop(1, `rgba(${col}, 0)`);
    g.fillStyle = rg;
    g.beginPath();
    g.arc(bx, by, rad, 0, Math.PI * 2);
    g.fill();
  }
  // reddish rim ring at the very edge
  g.strokeStyle = 'rgba(110, 60, 35, 0.45)';
  g.lineWidth = 3;
  g.beginPath();
  g.arc(cx, cy, size / 2 - 1.5, 0, Math.PI * 2);
  g.stroke();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function padNormalTexture(size, seed) {
  const rng = mulberry32(seed);
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  // height map: flat background with raised ridges
  g.fillStyle = 'rgb(128,128,128)';
  g.fillRect(0, 0, size, size);
  const cx = size/2, cy = size/2;
  const veins = 14;
  g.lineCap = 'round';
  const drawVein = (a, len, w, alpha) => {
    g.strokeStyle = `rgba(255,255,255,${alpha})`;
    g.lineWidth = w;
    g.beginPath();
    g.moveTo(cx, cy);
    const mx = cx + Math.cos(a + (rng()-0.5)*0.2) * len*0.5;
    const my = cy + Math.sin(a + (rng()-0.5)*0.2) * len*0.5;
    g.quadraticCurveTo(mx, my, cx + Math.cos(a)*len, cy + Math.sin(a)*len);
    g.stroke();
  };
  for (let i = 0; i < veins; i++) {
    const a = (i / veins) * Math.PI * 2 + (rng()-0.5)*0.25;
    drawVein(a, size*0.47, 3.5, 0.85);
    // secondary branch
    if (rng() > 0.35) {
      const ba = a + (rng() > 0.5 ? 0.45 : -0.45);
      const start = size*0.22;
      g.strokeStyle = 'rgba(255,255,255,0.6)';
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(cx + Math.cos(a)*start, cy + Math.sin(a)*start);
      g.lineTo(cx + Math.cos(ba)*size*0.44, cy + Math.sin(ba)*size*0.44);
      g.stroke();
    }
  }
  const src = g.getImageData(0, 0, size, size);
  const data = src.data;
  const out = g.createImageData(size, size);
  const o = out.data;
  const lum = (x, y) => {
    const xx = (x + size) % size, yy = (y + size) % size;
    return data[(yy*size + xx)*4];
  };
  const strength = 2.2;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (lum(x+1, y) - lum(x-1, y)) / 255;
      const dy = (lum(x, y+1) - lum(x, y-1)) / 255;
      let nx = -dx * strength, ny = dy * strength, nz = 1;
      const inv = 1 / Math.sqrt(nx*nx + ny*ny + nz*nz);
      const i = (y*size + x)*4;
      o[i]   = (nx*inv * 0.5 + 0.5) * 255;
      o[i+1] = (ny*inv * 0.5 + 0.5) * 255;
      o[i+2] = (nz*inv * 0.5 + 0.5) * 255;
      o[i+3] = 255;
    }
  }
  g.putImageData(out, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.anisotropy = 4;
  return tex;
}

function buildPadGeometry(radius, seed) {
  const shape = new THREE.Shape();
  const a0 = 0.18, a1 = Math.PI * 2 - 0.18;
  const steps = 48;
  const radAt = (a) => radius * (1 + 0.04 * Math.sin(5 * a + seed) + 0.025 * Math.sin(11 * a + 2 * seed));
  shape.moveTo(Math.cos(a0) * radAt(a0), Math.sin(a0) * radAt(a0));
  for (let i = 1; i <= steps; i++) {
    const a = a0 + (a1 - a0) * (i / steps);
    shape.lineTo(Math.cos(a) * radAt(a), Math.sin(a) * radAt(a));
  }
  shape.lineTo(0, 0);
  shape.closePath();
  const geo = new THREE.ShapeGeometry(shape, 48);
  // rewrite UVs from shape coordinates (before rotation) to 0..1 with centre at 0.5
  const prePos = geo.attributes.position;
  const uv = geo.attributes.uv;
  for (let i = 0; i < prePos.count; i++) {
    const px = prePos.getX(i), py = prePos.getY(i);
    uv.setXY(i, px / (2 * radius) + 0.5, py / (2 * radius) + 0.5);
  }
  uv.needsUpdate = true;
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    const d = Math.sqrt(x*x + z*z) / radius;
    pos.setY(i, 0.035 * Math.pow(d, 3.0));
  }
  geo.computeVertexNormals();
  return geo;
}

/* ---------------------------------------------------------------- shrubs */

function leafTexture() {
  const c = document.createElement('canvas');
  c.width = 64; c.height = 96;
  const g = c.getContext('2d');
  g.clearRect(0, 0, 64, 96);
  g.fillStyle = '#2F5A23';
  g.beginPath();
  g.moveTo(32, 2);
  g.quadraticCurveTo(58, 34, 34, 90);
  g.quadraticCurveTo(32, 94, 30, 90);
  g.quadraticCurveTo(6, 34, 32, 2);
  g.fill();
  g.strokeStyle = '#4A7A33';
  g.lineWidth = 2;
  g.beginPath();
  g.moveTo(32, 6);
  g.lineTo(32, 92);
  g.stroke();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function flowerTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  g.clearRect(0, 0, 128, 128);
  const cx = 64, cy = 64;
  // 5 petals
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 - Math.PI / 2;
    g.save();
    g.translate(cx, cy);
    g.rotate(a);
    const grad = g.createLinearGradient(0, 0, 0, -52);
    grad.addColorStop(0, '#C2185B');
    grad.addColorStop(1, '#E8559A');
    g.fillStyle = grad;
    g.beginPath();
    g.ellipse(0, -30, 15, 24, 0, 0, Math.PI * 2);
    g.fill();
    g.restore();
  }
  // darker spots on the upper (top) petal
  g.fillStyle = 'rgba(120,10,50,0.55)';
  for (const [sx, sy] of [[-8, -38], [6, -40], [0, -26]]) {
    g.beginPath();
    g.arc(cx + sx, cy + sy, 3, 0, Math.PI * 2);
    g.fill();
  }
  // stamens
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2;
    g.fillStyle = '#FFF7E8';
    g.beginPath();
    g.arc(cx + Math.cos(a) * 8, cy + Math.sin(a) * 8, 2.4, 0, Math.PI * 2);
    g.fill();
  }
  g.fillStyle = '#F5C04A';
  g.beginPath();
  g.arc(cx, cy, 4, 0, Math.PI * 2);
  g.fill();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function ellipsoidNormal(x, y, z, r, h) {
  const nx = x / (r * r), ny = y / (h * h), nz = z / (r * r);
  const inv = 1 / Math.sqrt(nx*nx + ny*ny + nz*nz);
  return new THREE.Vector3(nx * inv, ny * inv, nz * inv);
}

function makeInstancedMaterial({ map, seed }) {
  const mat = new THREE.MeshStandardMaterial({
    map,
    alphaTest: 0.5,
    side: THREE.DoubleSide,
    roughness: 0.65,
    metalness: 0.0,
  });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = wind.uniforms.uTime;
    shader.uniforms.uWindDir = wind.uniforms.uWindDir;
    shader.uniforms.uWindStrength = wind.uniforms.uWindStrength;
    shader.vertexShader = `
      uniform float uTime;
      uniform vec2 uWindDir;
      uniform float uWindStrength;
      attribute vec3 aNormal;
      attribute float aRand;
      attribute float aHf;
      ${windGLSL}
    ` + shader.vertexShader;
    shader.vertexShader = shader.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
      vec4 _wp = modelMatrix * instanceMatrix * vec4(transformed, 1.0);
      float _hf = aHf;
      vec2 _wind = windAt(_wp.xyz);
      float _flutter = sin(uTime * 5.0 + aRand * 6.2831) * 0.012 * _hf;
      transformed.x += _wind.x * 0.02 * _hf * _hf + _flutter;
      transformed.z += _wind.y * 0.02 * _hf * _hf + _flutter * 0.6;`
    );
    shader.vertexShader = shader.vertexShader.replace(
      '#include <defaultnormal_vertex>',
      `#include <defaultnormal_vertex>
      transformedNormal = normalize(mat3(viewMatrix) * aNormal);`
    );
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <normal_fragment_begin>',
      `#include <normal_fragment_begin>
      #ifdef DOUBLE_SIDED
        normal *= faceDirection;
        nonPerturbedNormal *= faceDirection;
      #endif`
    );
  };
  mat.customProgramCacheKey = () => `shrub-${seed}`;
  return mat;
}

/* ---------------------------------------------------------------- factory */

export function createPlants(ctx) {
  const object = new THREE.Group();
  const updates = [];

  // ---- lily pads
  const padNormalTex = padNormalTexture(256, 1234);
  const padTints = ['#FFFFFF', '#E3EDC2', '#EBDDBB'];
  const pads = [];
  for (let i = 0; i < OBJECTS.lilyPads.length; i++) {
    const [x, z, radius] = OBJECTS.lilyPads[i];
    const clusterRng = mulberry32(77 + i * 31);
    const mainRadius = radius * 0.8;

    const spawnPad = (px, pz, pRadius, indexInCluster) => {
      const texSeed = Math.floor(clusterRng() * 1e9);
      const mat = new THREE.MeshStandardMaterial({
        map: padGradientTexture(256, texSeed),
        normalMap: padNormalTex,
        normalScale: new THREE.Vector2(0.4, 0.4),
        color: padTints[Math.floor(clusterRng() * padTints.length)],
        roughness: 0.5,
        metalness: 0.0,
        side: THREE.DoubleSide,
      });
      const geo = buildPadGeometry(pRadius, clusterRng() * 100);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(px, WATER_LEVEL + 0.012 + 0.002 * indexInCluster, pz);
      mesh.castShadow = false;
      mesh.receiveShadow = true;
      mesh.userData.baseYaw = clusterRng() * Math.PI * 2;
      mesh.userData.offset = 0;
      mesh.rotation.y = mesh.userData.baseYaw;
      object.add(mesh);
      pads.push(mesh);
    };

    spawnPad(x, z, mainRadius, 0);

    const satelliteCount = 3 + Math.floor(clusterRng() * 3); // 3-5
    let idx = 1;
    for (let s = 0; s < satelliteCount; s++) {
      const satRadius = radius * (0.35 + clusterRng() * 0.35);
      const angle = clusterRng() * Math.PI * 2;
      const dist = (mainRadius + satRadius) * (0.85 + clusterRng() * 0.25);
      const sx = x + Math.cos(angle) * dist;
      const sz = z + Math.sin(angle) * dist;
      if (pondSDF(sx, sz) > -(satRadius + 0.1)) continue;
      spawnPad(sx, sz, satRadius, idx);
      idx++;
    }
  }

  // ---- garden shrubs (one InstancedMesh of leaves, one of flowers)
  const shrubs = OBJECTS.shrubs ?? [];
  const LEAVES_PER_SHRUB = 260;
  const FLOWERS_PER_SHRUB = 18;
  const totalLeaves = shrubs.length * LEAVES_PER_SHRUB;
  const totalFlowers = shrubs.length * FLOWERS_PER_SHRUB;

  const leafGeo = new THREE.PlaneGeometry(0.07, 0.11);
  const leafMat = makeInstancedMaterial({ map: leafTexture(), seed: 1 });
  const leafMesh = new THREE.InstancedMesh(leafGeo, leafMat, totalLeaves);
  const leafNormals = new Float32Array(totalLeaves * 3);
  const leafRand = new Float32Array(totalLeaves);
  const leafHf = new Float32Array(totalLeaves);
  const leafColors = new THREE.Color();

  const flowerGeo = new THREE.PlaneGeometry(0.13, 0.13);
  const flowerMat = makeInstancedMaterial({ map: flowerTexture(), seed: 2 });
  const flowerMesh = new THREE.InstancedMesh(flowerGeo, flowerMat, totalFlowers);
  const flowerNormals = new Float32Array(totalFlowers * 3);
  const flowerRand = new Float32Array(totalFlowers);
  const flowerHf = new Float32Array(totalFlowers);

  const leafColA = new THREE.Color('#2E4F27'), leafColB = new THREE.Color('#4A6E36');
  const flowerColA = new THREE.Color('#FFFFFF'), flowerColB = new THREE.Color('#FFE4EC');
  const tmpC = new THREE.Color();

  const dummy = new THREE.Object3D();
  let leafIdx = 0, flowerIdx = 0;
  for (let i = 0; i < shrubs.length; i++) {
    const [sx, sz] = shrubs[i];
    const rng = mulberry32(555 + i * 17);
    const r = 0.20 + rng() * 0.08;
    const h = 0.85 * r;
    const baseY = terrainHeight(sx, sz);

    // leaves
    for (let j = 0; j < LEAVES_PER_SHRUB; j++) {
      const az_ = rng() * Math.PI * 2;
      const el = Math.acos(rng() * 0.95);
      const rad = r * (0.86 + rng() * 0.12);
      const x = Math.cos(az_) * Math.cos(el) * rad;
      const y = Math.sin(el) * h * (0.88 + rng() * 0.14);
      const z = Math.sin(az_) * Math.cos(el) * rad;
      const n = ellipsoidNormal(x, y, z, r, h);
      dummy.position.set(sx + x, baseY + y, sz + z);
      dummy.lookAt(sx + x + n.x, baseY + y + n.y, sz + z + n.z);
      dummy.rotateZ(rng() * Math.PI * 2);
      dummy.scale.setScalar(0.75 + rng() * 0.7);
      dummy.updateMatrix();
      leafMesh.setMatrixAt(leafIdx, dummy.matrix);
      leafNormals[leafIdx*3] = n.x; leafNormals[leafIdx*3+1] = n.y; leafNormals[leafIdx*3+2] = n.z;
      leafRand[leafIdx] = rng();
      tmpC.lerpColors(leafColA, leafColB, rng());
      leafMesh.setColorAt(leafIdx, tmpC);
      leafHf[leafIdx] = Math.max(0, Math.min(1, y / h));
      leafIdx++;
    }

    // flowers
    for (let j = 0; j < FLOWERS_PER_SHRUB; j++) {
      const az_ = rng() * Math.PI * 2;
      const el = Math.acos(rng() * 0.92);
      const rad = r * (0.97 + rng() * 0.08);
      const x = Math.cos(az_) * Math.cos(el) * rad;
      const y = Math.sin(el) * h * (0.95 + rng() * 0.08);
      const z = Math.sin(az_) * Math.cos(el) * rad;
      const n = ellipsoidNormal(x, y, z, r, h);
      dummy.position.set(sx + x, baseY + y, sz + z);
      dummy.lookAt(sx + x + n.x, baseY + y + n.y, sz + z + n.z);
      dummy.rotateZ(rng() * Math.PI * 2);
      dummy.scale.setScalar(0.7 + rng() * 0.7);
      dummy.updateMatrix();
      flowerMesh.setMatrixAt(flowerIdx, dummy.matrix);
      flowerNormals[flowerIdx*3] = n.x; flowerNormals[flowerIdx*3+1] = n.y; flowerNormals[flowerIdx*3+2] = n.z;
      flowerRand[flowerIdx] = rng();
      tmpC.lerpColors(flowerColA, flowerColB, rng());
      flowerMesh.setColorAt(flowerIdx, tmpC);
      flowerHf[flowerIdx] = Math.max(0, Math.min(1, y / h));
      flowerIdx++;
    }
  }
  leafGeo.setAttribute('aNormal', new THREE.InstancedBufferAttribute(leafNormals, 3));
  leafGeo.setAttribute('aRand', new THREE.InstancedBufferAttribute(leafRand, 1));
  leafGeo.setAttribute('aHf', new THREE.InstancedBufferAttribute(leafHf, 1));
  flowerGeo.setAttribute('aNormal', new THREE.InstancedBufferAttribute(flowerNormals, 3));
  flowerGeo.setAttribute('aRand', new THREE.InstancedBufferAttribute(flowerRand, 1));
  flowerGeo.setAttribute('aHf', new THREE.InstancedBufferAttribute(flowerHf, 1));
  leafMesh.castShadow = true;
  leafMesh.receiveShadow = true;
  leafMesh.customDepthMaterial = new THREE.MeshDepthMaterial({
    depthPacking: THREE.RGBADepthPacking,
    map: leafMat.map,
    alphaTest: 0.5,
  });
  flowerMesh.castShadow = true;
  flowerMesh.receiveShadow = true;
  flowerMesh.customDepthMaterial = new THREE.MeshDepthMaterial({
    depthPacking: THREE.RGBADepthPacking,
    map: flowerMat.map,
    alphaTest: 0.5,
  });
  if (totalLeaves === 0) leafMesh.visible = false;
  if (totalFlowers === 0) flowerMesh.visible = false;
  object.add(leafMesh);
  object.add(flowerMesh);

  const update = (dt, t) => {
    for (let i = 0; i < pads.length; i++) {
      const pad = pads[i];
      pad.position.y = WATER_LEVEL + 0.012 + 0.006 * Math.sin(t * 0.8 + i);
      pad.userData.offset += 0.02 * Math.sin(t * 0.25 + i * 2.0) * dt;
      pad.rotation.y = pad.userData.baseYaw + pad.userData.offset;
    }
  };

  return { object, update };
}
