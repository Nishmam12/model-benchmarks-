import * as THREE from 'three';
import { windUniforms, WIND_GLSL } from './wind.js';
import { pondSdf, groundHeight } from './tile.js';

export const PATH_SLABS = [
  { x: -1.0, z: -2.9, w: 0.85, d: 0.62 },
  { x: -1.05, z: -2.05, w: 0.9, d: 0.6 },
  { x: -0.95, z: -1.2, w: 0.85, d: 0.58 },
  { x: -1.0, z: -0.35, w: 0.9, d: 0.62 },
  { x: -0.95, z: 0.5, w: 0.85, d: 0.6 }
];

const ROCKS = [
  { x: 2.3, z: 0.2, r: 1.5 },
  { x: -7.6, z: -1.8, r: 1.0 },
  { x: 1.0, z: 5.6, r: 0.95 },
  { x: -7.0, z: 6.0, r: 1.0 },
  { x: -8.0, z: -8.4, r: 1.1 }
];
const LAWN_STONES = [
  { x: -2.0, z: 7.8, r: 0.7 },
  { x: -9.0, z: -3.4, r: 0.65 }
];

function isRejected(x, z) {
  if (pondSdf(x, z) < 0.4) return true;
  if (x > -3.35 && x < 1.35 && z > -7.85 && z < -3.1) return true; // deck
  if (x > -1.75 && x < -0.25 && z > -3.6 && z < -2.2) return true; // steps
  for (const s of PATH_SLABS)
    if (Math.abs(x - s.x) < s.w * 0.66 && Math.abs(z - s.z) < s.d * 0.66) return true;
  for (const r of ROCKS)
    if (Math.hypot(x - r.x, z - r.z) < r.r * 0.9) return true;
  for (const s of LAWN_STONES)
    if (Math.hypot(x - s.x, z - s.z) < s.r) return true;
  if (Math.hypot(x - 2.9, z - 5.0) < 0.55) return true; // lantern
  if (Math.hypot(x - -5.6, z - 7.0) < 1.15) return true; // azalea
  { // bridge corridor
    const dX = Math.SQRT1_2, dZ = Math.SQRT1_2;
    const bx = x - -5.4, bz = z - -1.6;
    const along = bx * dX + bz * dZ;
    const across = -bx * dZ + bz * dX;
    if (Math.abs(along) < 1.95 && Math.abs(across) < 1.0) return true;
  }
  return false;
}

function bladeGeometry(segments = 6) {
  const pos = [], uv = [], idx = [], nrm = [];
  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const w = 0.5 * (1.0 - t * 0.82);
    pos.push(-w, t, 0, w, t, 0);
    uv.push(0, t, 1, t);
    nrm.push(0, 0.35, 0.94, 0, 0.35, 0.94);
  }
  for (let i = 0; i < segments; i++) {
    const a = i * 2;
    idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setIndex(idx);
  return g;
}

export function createGrass(count) {
  const geo = bladeGeometry(6);

  const mat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#7fae56'),
    roughness: 0.85,
    metalness: 0,
    side: THREE.DoubleSide
  });
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, windUniforms);
    shader.uniforms.uRoot = { value: new THREE.Color('#2e4d25') };
    shader.uniforms.uTip = { value: new THREE.Color('#c8e86a') };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        uniform float uTime; uniform float uGust; uniform vec3 uWindDir;
        attribute float aRand;
        varying vec2 vBladeUv; varying float vRand;
        ${WIND_GLSL}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vBladeUv = uv; vRand = aRand;
        #ifdef USE_INSTANCING
          vec3 wpos = (instanceMatrix * vec4(transformed, 1.0)).xyz;
        #else
          vec3 wpos = transformed;
        #endif
        float bladeT = clamp(uv.y, 0.0, 1.0);
        vec2 bend = windBend(wpos, bladeT, 0.16, 0.45, vRand * 6.2831);
        transformed.x += bend.x; transformed.z += bend.y;
      `);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec2 vBladeUv; varying float vRand;
        uniform vec3 uRoot; uniform vec3 uTip;
      `)
      .replace('#include <color_fragment>', `#include <color_fragment>
        float t = clamp(vBladeUv.y, 0.0, 1.0);
        vec3 bladeColor = mix(uRoot, uTip, pow(t, 1.4));
        bladeColor *= 0.85 + 0.3 * vRand;
        bladeColor *= 0.55 + 0.45 * smoothstep(0.0, 0.28, t);
        float backlit = pow(t, 1.5) * 0.28;
        diffuseColor.rgb = bladeColor + vec3(0.35, 0.5, 0.2) * backlit;
      `);
  };
  mat.customProgramCacheKey = () => 'grass_v1';

  const mesh = new THREE.InstancedMesh(geo, mat, count);
  const aRand = new THREE.InstancedBufferAttribute(new Float32Array(count), 1);
  const dummy = new THREE.Object3D();
  const col = new THREE.Color();
  let placed = 0;
  let guard = 0;
  while (placed < count && guard < count * 40) {
    guard++;
    const x = (Math.random() * 2 - 1) * 10.2;
    const z = (Math.random() * 2 - 1) * 10.2;
    if (isRejected(x, z)) continue;
    if (Math.hypot(x, z) > 9.9) continue;
    const sdf = pondSdf(x, z);
    const nearEdge = THREE.MathUtils.clamp(1.0 - (sdf - 0.1) / 1.2, 0.25, 1.0);
    const h = (0.12 + Math.random() * 0.18) * nearEdge;
    const y = groundHeight(x, z);
    dummy.position.set(x, y - 0.02, z);
    dummy.rotation.set((Math.random() - 0.5) * 0.35, Math.random() * Math.PI * 2, (Math.random() - 0.5) * 0.35);
    dummy.scale.set(0.28 + Math.random() * 0.22, h * (0.85 + Math.random() * 0.3), 1);
    dummy.updateMatrix();
    mesh.setMatrixAt(placed, dummy.matrix);
    col.setHSL(0.25 + Math.random() * 0.045, 0.5 + Math.random() * 0.25, 0.45 + Math.random() * 0.2);
    mesh.setColorAt(placed, col);
    aRand.setX(placed, Math.random());
    placed++;
  }
  mesh.count = placed;
  geo.setAttribute('aRand', aRand);
  mesh.instanceMatrix.needsUpdate = true;
  mesh.instanceColor.needsUpdate = true;

  mesh.receiveShadow = true;
  mesh.castShadow = false;

  return { mesh, update(t) { windUniforms.uTime.value = t; } };
}
