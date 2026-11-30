import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { OBJECTS, WATER_LEVEL, terrainHeight, mulberry32 } from './layout.js';

/* ---------- deterministic 3D value noise (3 octaves) ---------- */

function _hash3(ix, iy, iz) {
  let h = Math.imul(ix, 374761393) ^ Math.imul(iy, 668265263) ^ Math.imul(iz, 144066263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

function _valueNoise3(x, y, z) {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
  const fx = x - ix, fy = y - iy, fz = z - iz;
  const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy), sz = fz * fz * (3 - 2 * fz);
  const a = _hash3(ix, iy, iz), b = _hash3(ix + 1, iy, iz);
  const c = _hash3(ix, iy + 1, iz), d = _hash3(ix + 1, iy + 1, iz);
  const e = _hash3(ix, iy, iz + 1), f = _hash3(ix + 1, iy, iz + 1);
  const g = _hash3(ix, iy + 1, iz + 1), h = _hash3(ix + 1, iy + 1, iz + 1);
  const x1 = a + (b - a) * sx, x2 = c + (d - c) * sx;
  const x3 = e + (f - e) * sx, x4 = g + (h - g) * sx;
  const y1 = x1 + (x2 - x1) * sy, y2 = x3 + (x4 - x3) * sy;
  return y1 + (y2 - y1) * sz;
}

/** fbm3 → approx [-1, 1]. */
function fbm3(x, y, z) {
  let sum = 0, amp = 1, freq = 1, norm = 0;
  for (let o = 0; o < 3; o++) {
    sum += (_valueNoise3(x * freq, y * freq, z * freq) * 2 - 1) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2.13;
  }
  return sum / norm;
}

export function createWaterfall(ctx) {
  const { x: wx, z: wz, height: H, width: W } = OBJECTS.waterfall;
  const baseY = terrainHeight(wx, wz);

  /* ---------- KEY POINTS ---------- */
  const L = new THREE.Vector3(wx - 0.55, baseY + H, wz);
  const D = 1.8;
  const Hd = L.y - (WATER_LEVEL - 0.05);

  const Cx = (s) => L.x - D * s;
  const Cy = (s) => L.y + 0.02 - Hd * Math.max(s, 0) ** 2;
  const N = (s) => {
    const nx = 2 * Hd * s, ny = -D;
    const len = Math.hypot(nx, ny);
    return [nx / len, ny / len];
  };
  const P = new THREE.Vector3(L.x - D, WATER_LEVEL + 0.02, wz);

  /* ---------- CLIFF ---------- */
  const boulders = [];
  for (let k = 0; k <= 5; k++) {
    const s = k / 5;
    const r = 0.62 - 0.1 * s;
    const [nx, ny] = N(s);
    boulders.push([Cx(s) + nx * (r + 0.06), Cy(s) + ny * (r + 0.06), wz, r, 1]);
  }
  for (let k = 1; k <= 4; k++) {
    const s = k / 5;
    const r = 0.36;
    const half = W * (1 + 0.3 * s) / 2;
    const [nx, ny] = N(s);
    boulders.push([Cx(s) + nx * 0.15, Cy(s) + ny * 0.15, wz - (half + 0.30), r, 1]);
    boulders.push([Cx(s) + nx * 0.15, Cy(s) + ny * 0.15, wz + (half + 0.30), r, 1]);
  }
  boulders.push(
    [L.x + 0.75, L.y - 0.55, wz - 0.7, 0.65, 0.85],
    [L.x + 0.75, L.y - 0.55, wz + 0.7, 0.65, 0.85],
    [L.x + 1.30, L.y - 0.45, wz, 0.75, 0.85],
    [L.x + 0.45, L.y - 0.50, wz, 0.50, 1],
    [L.x + 0.45, baseY + 0.6, wz, 0.85, 0.9],
    [L.x + 0.35, baseY + 1.6, wz, 0.70, 1]
  );

  const boulderGeos = [];
  for (let i = 0; i < boulders.length; i++) {
    const [cx, cy, cz, r, sy] = boulders[i];
    const g = new THREE.IcosahedronGeometry(1, 3);
    const pos = g.attributes.position;
    const nrm = g.attributes.normal;
    const ox = i * 12.34 + 3.7, oy = i * 7.31 + 9.1, oz = i * 5.13 + 1.9;
    for (let v = 0; v < pos.count; v++) {
      const px = pos.getX(v), py = pos.getY(v), pz = pos.getZ(v);
      const d = 0.18 * fbm3(px * 1.7 + ox, py * 1.7 + oy, pz * 1.7 + oz);
      pos.setXYZ(v, px + nrm.getX(v) * d, py + nrm.getY(v) * d, pz + nrm.getZ(v) * d);
    }
    g.computeVertexNormals();
    g.scale(r, r * sy, r);
    g.translate(cx, cy, cz);
    boulderGeos.push(g);
  }
  const cliffGeo = mergeGeometries(boulderGeos, false);
  boulderGeos.forEach(g => g.dispose());

  const rockTex = ctx.textures.pbr('rock_surface', 1);
  const cliffMat = new THREE.MeshStandardMaterial({
    color: 0xA8A49C,
    roughness: 0.9,
    map: rockTex.map,
    normalMap: rockTex.normalMap,
    roughnessMap: rockTex.roughnessMap,
  });
  cliffMat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWorldNormal;')
      .replace('#include <defaultnormal_vertex>',
        '#include <defaultnormal_vertex>\n  vWorldNormal = normalize(mat3(modelMatrix) * objectNormal);');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWorldNormal;')
      .replace('#include <color_fragment>',
        `#include <color_fragment>
        float moss = smoothstep(0.55, 0.9, vWorldNormal.y) * 0.6;
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.20, 0.33, 0.12), moss);`);
  };

  const cliff = new THREE.Mesh(cliffGeo, cliffMat);
  cliff.castShadow = true;
  cliff.receiveShadow = true;

  /* ---------- SOURCE POOL ---------- */
  const poolGeo = new THREE.CircleGeometry(0.45, 24);
  poolGeo.rotateX(-Math.PI / 2);
  const poolMat = new THREE.MeshStandardMaterial({
    color: 0x9FD3D0,
    roughness: 0.1,
    transparent: true,
    opacity: 0.85,
  });
  const pool = new THREE.Mesh(poolGeo, poolMat);
  pool.position.set(L.x + 0.45, L.y + 0.01, wz);
  pool.receiveShadow = true;
  pool.castShadow = false;

  /* ---------- WATER SHEET ---------- */
  const sheetGeo = new THREE.PlaneGeometry(1, 1, 6, 40);
  const sPos = sheetGeo.attributes.position;
  const sUv = sheetGeo.attributes.uv;
  for (let i = 0; i < sPos.count; i++) {
    const u = sUv.getX(i), v = sUv.getY(i);
    const t = 1 - v;
    const s = -0.15 + 1.15 * t;
    sPos.setXYZ(
      i,
      Cx(s),
      Cy(s),
      wz + (u - 0.5) * W * (1 + 0.3 * Math.max(s, 0))
    );
  }
  sheetGeo.computeVertexNormals();

  const sheetMat = new THREE.MeshStandardMaterial({
    color: 0xDDF4F2,
    emissive: 0xBFE8E6,
    emissiveIntensity: 0.25,
    roughness: 0.15,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  sheetMat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = ctx.wind.uniforms.uTime;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vFallUv;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n  vFallUv = uv;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec2 vFallUv;
        uniform float uTime;
        float wfHash(vec2 p) {
          vec3 p3 = fract(vec3(p.xyx) * 0.1031);
          p3 += dot(p3, p3.yzx + 33.33);
          return fract((p3.x + p3.y) * p3.z);
        }
        float wfNoise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          float a = wfHash(i);
          float b = wfHash(i + vec2(1.0, 0.0));
          float c = wfHash(i + vec2(0.0, 1.0));
          float d = wfHash(i + vec2(1.0, 1.0));
          return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
        }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        float streak = wfNoise(vec2(vFallUv.x * 18.0, vFallUv.y * 3.0 + uTime * 2.6));
        float a = 0.45 + 0.4 * streak;
        a *= smoothstep(0.0, 0.08, vFallUv.x) * smoothstep(1.0, 0.92, vFallUv.x);
        diffuseColor.a = a;
        diffuseColor.rgb += vec3(0.25 * streak);`);
  };

  const sheet = new THREE.Mesh(sheetGeo, sheetMat);
  sheet.castShadow = false;
  sheet.receiveShadow = false;

  /* ---------- FOAM ---------- */
  const FOAM_COUNT = 70;
  const rng = mulberry32(1234);
  const foamPhase = new Float32Array(FOAM_COUNT);
  const foamRadius = new Float32Array(FOAM_COUNT);
  for (let i = 0; i < FOAM_COUNT; i++) {
    foamPhase[i] = rng();
    foamRadius[i] = 0.15 + rng() * 0.45;
  }
  const foam = new THREE.InstancedMesh(
    new THREE.IcosahedronGeometry(0.07, 1),
    new THREE.MeshStandardMaterial({ color: 0xFFFFFF, roughness: 1, transparent: true, opacity: 0.9 }),
    FOAM_COUNT
  );
  foam.frustumCulled = false;

  /* ---------- RIPPLE RING ---------- */
  const ringGeo = new THREE.RingGeometry(0.2, 0.26, 40);
  ringGeo.rotateX(-Math.PI / 2);
  const ringMat = new THREE.MeshBasicMaterial({ color: 0xFFFFFF, transparent: true, depthWrite: false });
  const ring = new THREE.Mesh(ringGeo, ringMat);
  ring.position.copy(P);

  /* ---------- UPDATE ---------- */
  const dummy = new THREE.Object3D();

  function update(dt, t) {
    for (let i = 0; i < FOAM_COUNT; i++) {
      const p = foamPhase[i];
      const life = (((t * 0.6 + p) % 1) + 1) % 1;
      const alpha = p * Math.PI * 2;
      const rho = foamRadius[i];
      const spread = rho * (0.4 + 0.6 * life);
      dummy.position.set(
        P.x + Math.cos(alpha) * spread,
        P.y + 0.05 * Math.sin(life * Math.PI),
        P.z + Math.sin(alpha) * spread
      );
      const s = (0.6 + 0.8 * life) * (1 - life) * 2;
      dummy.scale.setScalar(s);
      dummy.rotation.set(0, 0, 0);
      dummy.updateMatrix();
      foam.setMatrixAt(i, dummy.matrix);
    }
    foam.instanceMatrix.needsUpdate = true;

    const k = (((t * 0.5) % 1) + 1) % 1;
    const rs = 1 + 3 * k;
    ring.scale.set(rs, rs, rs);
    ringMat.opacity = 0.5 * (1 - k);
  }
  update(0, 0);

  const group = new THREE.Group();
  group.name = 'waterfall';
  group.add(cliff, pool, sheet, foam, ring);

  return { object: group, update };
}
