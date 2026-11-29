import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { OBJECTS, mulberry32, terrainHeight } from '../layout.js';

// ---------- deterministic JS noise (seeded) ----------
function hash3(ix, iy, iz, seed) {
  let h = Math.imul(ix, 374761393) ^ Math.imul(iy, 668265263) ^ Math.imul(iz, 2246822519) ^ Math.imul(seed, 974711);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
function smooth01(t) { return t * t * (3 - 2 * t); }
function noise3(x, y, z, seed) {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
  const fx = x - ix, fy = y - iy, fz = z - iz;
  const sx = smooth01(fx), sy = smooth01(fy), sz = smooth01(fz);
  const lerp = (a, b, t) => a + (b - a) * t;
  const c000 = hash3(ix, iy, iz, seed), c100 = hash3(ix + 1, iy, iz, seed);
  const c010 = hash3(ix, iy + 1, iz, seed), c110 = hash3(ix + 1, iy + 1, iz, seed);
  const c001 = hash3(ix, iy, iz + 1, seed), c101 = hash3(ix + 1, iy, iz + 1, seed);
  const c011 = hash3(ix, iy + 1, iz + 1, seed), c111 = hash3(ix + 1, iy + 1, iz + 1, seed);
  return lerp(
    lerp(lerp(c000, c100, sx), lerp(c010, c110, sx), sy),
    lerp(lerp(c001, c101, sx), lerp(c011, c111, sx), sy),
    sz
  );
}
function fBm3(x, y, z, seed) {
  let sum = 0, amp = 0.28, freq = 1.3;
  for (let i = 0; i < 4; i++) {
    sum += (noise3(x * freq, y * freq, z * freq, seed) - 0.5) * 2 * amp;
    amp *= 0.5;
    freq *= 2.0;
  }
  return sum;
}

// ---------- GLSL ----------
const FRAG_COMMON = `
uniform sampler2D uRockMap;
uniform float uMossGain;
varying vec3 vWorldPosition;
varying vec3 vWorldNormal;
float rocksHash13(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.yzx + 33.33);
  return fract((p.x + p.y) * p.z);
}
float rocksNoise3(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  vec3 u = f * f * (3.0 - 2.0 * f);
  float a = rocksHash13(i);
  float b = rocksHash13(i + vec3(1.0, 0.0, 0.0));
  float c = rocksHash13(i + vec3(0.0, 1.0, 0.0));
  float d = rocksHash13(i + vec3(1.0, 1.0, 0.0));
  float e = rocksHash13(i + vec3(0.0, 0.0, 1.0));
  float f2 = rocksHash13(i + vec3(1.0, 0.0, 1.0));
  float g = rocksHash13(i + vec3(0.0, 1.0, 1.0));
  float h = rocksHash13(i + vec3(1.0, 1.0, 1.0));
  return mix(
    mix(mix(a, b, u.x), mix(c, d, u.x), u.y),
    mix(mix(e, f2, u.x), mix(g, h, u.x), u.y),
    u.z
  );
}
`;

const MAP_FRAG = `
vec3 wN = normalize(vWorldNormal);
vec3 triPos = vWorldPosition * 0.45;
vec3 blend = pow(abs(wN), vec3(4.0));
blend /= (blend.x + blend.y + blend.z);
vec3 triCol = texture2D(uRockMap, triPos.zy).rgb * blend.x
             + texture2D(uRockMap, triPos.xz).rgb * blend.y
             + texture2D(uRockMap, triPos.xy).rgb * blend.z;
if (uMossGain > 0.5) {
  float triLum = dot(triCol, vec3(0.299, 0.587, 0.114));
  triCol = mix(triCol, vec3(triLum), 0.4);
}
diffuseColor.rgb *= (0.35 + 0.85 * triCol);
float mossAmt = smoothstep(0.55, 0.85, wN.y) * (0.55 + 0.45 * rocksNoise3(vWorldPosition * 3.0));
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.16, 0.34, 0.07), mossAmt * 0.8 * uMossGain);
`;

function makeGraniteMaterial(ctx, color, mossGain) {
  const tex = ctx.textures.pbr('rock_surface', 1);
  const mat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(color),
    normalMap: tex.normalMap,
    roughnessMap: tex.roughnessMap,
    roughness: 1.0,
    metalness: 0.0,
  });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uRockMap = { value: tex.map };
    shader.uniforms.uMossGain = { value: mossGain };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
varying vec3 vWorldPosition;
varying vec3 vWorldNormal;`)
      .replace('#include <fog_vertex>', `#include <fog_vertex>
vWorldPosition = (modelMatrix * vec4(transformed, 1.0)).xyz;
vWorldNormal = normalize(mat3(modelMatrix) * objectNormal);`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
${FRAG_COMMON}`)
      .replace('#include <map_fragment>', MAP_FRAG)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
roughnessFactor = mix(roughnessFactor, 1.0, mossAmt * uMossGain);`);
  };
  mat.customProgramCacheKey = () => `granite-${color}-${mossGain}`;
  return mat;
}

// ---------- boulder geometry ----------
function randomUnitNormalWithMinY(rng, minY) {
  const t = new THREE.Vector3();
  for (;;) {
    t.set(rng() * 2 - 1, rng() * 2 - 1, rng() * 2 - 1);
    if (t.lengthSq() < 1e-6) continue;
    t.normalize();
    if (t.y >= minY) return t.clone();
  }
}

function buildBoulderGeometry(seed) {
  let geo = new THREE.IcosahedronGeometry(1, 5);
  geo = mergeVertices(geo);
  const pos = geo.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const n = v.clone().normalize();
    const disp = fBm3(v.x, v.y, v.z, seed * 1013 + 7);
    v.addScaledVector(n, disp);
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  pos.needsUpdate = true;

  // Chiselled planar cuts (before y-squash)
  const rng = mulberry32(seed * 7919 + 101);
  const cutNormal = new THREE.Vector3();
  for (let c = 0; c < 4; c++) {
    cutNormal.copy(randomUnitNormalWithMinY(rng, -0.2));
    const d = 0.55 + rng() * 0.20;
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i);
      const dot = v.dot(cutNormal);
      if (dot > d) {
        const newDot = d + (dot - d) * 0.15;
        v.addScaledVector(cutNormal, newDot - dot);
        pos.setXYZ(i, v.x, v.y, v.z);
      }
    }
  }
  pos.needsUpdate = true;

  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    v.y *= 0.82;
    if (v.y < -0.15) {
      v.y = -0.15 + (v.y + 0.15) * 0.25;
      v.x *= 1.08;
      v.z *= 1.08;
    }
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

function buildBoulder(ctx, spec, graniteMat) {
  const rng = mulberry32(spec.seed * 7919 + 13);
  const geo = buildBoulderGeometry(spec.seed);
  const mesh = new THREE.Mesh(geo, graniteMat);
  const sx = 0.9 + rng() * 0.35;
  const sz = 0.9 + rng() * 0.35;
  mesh.scale.set(spec.r * sx, spec.r, spec.r * sz);
  const off = spec.r * 0.8;
  const ground = Math.min(
    terrainHeight(spec.x, spec.z),
    terrainHeight(spec.x + off, spec.z),
    terrainHeight(spec.x - off, spec.z),
    terrainHeight(spec.x, spec.z + off),
    terrainHeight(spec.x, spec.z - off)
  );
  const y = ground - 0.06 * spec.r;
  mesh.position.set(spec.x, y, spec.z);
  mesh.rotation.y = rng() * Math.PI * 2;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

// ---------- path slabs ----------
function buildSlabGeometry(seed) {
  const geo = new THREE.BoxGeometry(0.7, 0.09, 0.5, 6, 1, 4);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const onX = Math.abs(x) > 0.35 - 0.001;
    const onZ = Math.abs(z) > 0.25 - 0.001;
    if (onX || onZ) {
      const ix = Math.round(x * 100), iz = Math.round(z * 100);
      if (onX) {
        const h = hash3(ix, 0, iz, seed);
        x += Math.sign(x) * h * 0.06;
      }
      if (onZ) {
        const h = hash3(ix, 7, iz, seed);
        z += Math.sign(z) * h * 0.06;
      }
    }
    if (y > 0.0) y -= 0.015;
    pos.setXYZ(i, x, y, z);
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

function buildSlabs(ctx, slabGeoTemplate, ringMat) {
  const group = new THREE.Group();
  const slabMat = makeGraniteMaterial(ctx, '#D8D2C8', 0.0);
  const ringGeos = [];
  OBJECTS.path.forEach(([px, pz], i) => {
    const rng = mulberry32(1000 + i * 37);
    const yaw = (rng() - 0.5) * (Math.PI / 18) * 2; // ±10°
    const geo = buildSlabGeometry(100 + i);
    const mesh = new THREE.Mesh(geo, slabMat);
    const ground = terrainHeight(px, pz);
    mesh.position.set(px, ground + 0.02 - 0.045, pz);
    mesh.rotation.y = yaw;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);

    const ring = new THREE.RingGeometry(0.32, 0.42, 28);
    ring.rotateX(-Math.PI / 2);
    const m = new THREE.Matrix4()
      .makeTranslation(px, ground + 0.005, pz)
      .multiply(new THREE.Matrix4().makeRotationY(yaw))
      .multiply(new THREE.Matrix4().makeScale(1.05, 1, 0.75));
    ring.applyMatrix4(m);
    ringGeos.push(ring);
  });
  if (ringGeos.length) {
    const merged = mergeGeometries(ringGeos);
    const rings = new THREE.Mesh(merged, ringMat);
    rings.receiveShadow = true;
    group.add(rings);
  }
  return group;
}

// ---------- lawn stones ----------
function buildLawnStone(ctx, x, z, seed) {
  const geo = new THREE.CylinderGeometry(0.4, 0.42, 0.08, 20, 1);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const vx = pos.getX(i), vy = pos.getY(i), vz = pos.getZ(i);
    const r = Math.hypot(vx, vz);
    const h = hash3(Math.round(vx * 50), Math.round(vy * 50), Math.round(vz * 50), seed);
    const h2 = hash3(Math.round(vx * 50) + 99, Math.round(vz * 50), Math.round(vy * 50) + 99, seed);
    let nx = vx, ny = vy, nz = vz;
    if (vy > 0.03 && r > 0.05) ny += (h - 0.5) * 0.02;
    if (r > 0.39) {
      const inv = 1 / r;
      nx += vx * inv * (h2 - 0.5) * 0.06;
      nz += vz * inv * (h2 - 0.5) * 0.06;
    }
    pos.setXYZ(i, nx, ny, nz);
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, makeGraniteMaterial(ctx, '#C9B38F', 0.3));
  mesh.position.set(x, terrainHeight(x, z) + 0.03 - 0.04, z);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

export function createRocks(ctx) {
  const group = new THREE.Group();

  // Boulders (one shared material)
  const graniteMatBoulders = makeGraniteMaterial(ctx, '#9E9A90', 1.0);
  for (const spec of OBJECTS.rocks) group.add(buildBoulder(ctx, spec, graniteMatBoulders));

  // Path slabs + moss rings
  const ringMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#2F5A1F'),
    roughness: 1.0,
    metalness: 0.0,
    transparent: true,
    opacity: 0.3,
    depthWrite: false,
  });
  group.add(buildSlabs(ctx, null, ringMat));

  // Lawn stones
  OBJECTS.lawnStones.forEach(([x, z], i) => {
    group.add(buildLawnStone(ctx, x, z, 500 + i * 31));
  });

  return { object: group };
}
