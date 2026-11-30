import * as THREE from 'three';
import {
  TILE_HALF,
  SLAB_DEPTH,
  terrainHeight,
  pondSDF,
  smoothstep,
} from './layout.js';

const SIDE_SEGMENTS = 200;
const SIDE_ROWS = 48;

const GLSL_NOISE = `
float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}
`;

function clamp01(x) {
  return Math.max(0, Math.min(1, x));
}

function normalized(v) {
  const len = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / len, v[1] / len, v[2] / len];
}

function buildTerrain(ctx) {
  const geometry = new THREE.PlaneGeometry(TILE_HALF * 2, TILE_HALF * 2, 220, 220);
  geometry.rotateX(-Math.PI / 2);

  const pos = geometry.attributes.position;
  const count = pos.count;
  const aBed = new Float32Array(count);
  const aWet = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    pos.setY(i, terrainHeight(x, z));
    const sdf = pondSDF(x, z);
    aBed[i] = smoothstep(0.15, -0.35, sdf);
    aWet[i] = clamp01(1 - smoothstep(0.0, 0.5, sdf));
  }
  geometry.setAttribute('aBed', new THREE.BufferAttribute(aBed, 1));
  geometry.setAttribute('aWet', new THREE.BufferAttribute(aWet, 1));
  geometry.setAttribute('uv1', geometry.getAttribute('uv').clone());
  geometry.computeVertexNormals();

  const ground = ctx.textures.pbr('forest_ground_04', 5);
  const bed = ctx.textures.pbr('coast_sand_rocks_02', 4);

  const material = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#4F7A26'),
    map: ground.map,
    normalMap: ground.normalMap,
    roughnessMap: ground.roughnessMap,
    aoMap: ground.aoMap,
    roughness: 1.0,
    metalness: 0.0,
  });

  material.onBeforeCompile = (shader) => {
    shader.uniforms.uBedMap = { value: bed.map };
    shader.uniforms.uBedTint = { value: new THREE.Color('#D9C9A3') };
    shader.uniforms.uAlgaeTint = { value: new THREE.Color('#3E4A2A') };

    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
attribute float aBed;
attribute float aWet;
varying float vBed;
varying float vWet;
varying vec3 vWorldPos;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vBed = aBed;
vWet = aWet;
vWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`);

    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
uniform sampler2D uBedMap;
uniform vec3 uBedTint;
uniform vec3 uAlgaeTint;
varying float vBed;
varying float vWet;
varying vec3 vWorldPos;
${GLSL_NOISE}`)
      .replace('#include <map_fragment>', `#include <map_fragment>
vec3 bedColor = texture(uBedMap, vMapUv).rgb * uBedTint;
diffuseColor.rgb = mix(diffuseColor.rgb, bedColor, vBed);
diffuseColor.rgb *= (1.0 - 0.35 * vWet);
float algaePatch = smoothstep(0.5, 0.7, vBed) * smoothstep(0.4, 0.9, vWet);
if (algaePatch > 0.001) {
  float an = vnoise(vWorldPos.xz * 2.3) * 0.6 + vnoise(vWorldPos.xz * 6.5) * 0.4;
  float amt = smoothstep(0.55, 0.85, an) * 0.4 * algaePatch;
  diffuseColor.rgb = mix(diffuseColor.rgb, uAlgaeTint, amt);
}`);
  };

  const mesh = new THREE.Mesh(geometry, material);
  mesh.receiveShadow = true;
  mesh.castShadow = false;
  return mesh;
}

function buildStrip(edge) {
  const COLS = SIDE_SEGMENTS + 1;
  const ROWS = SIDE_ROWS;
  const count = COLS * ROWS;
  const positions = new Float32Array(count * 3);
  const normals = new Float32Array(count * 3);
  const uvs = new Float32Array(count * 2);
  const aWet = new Float32Array(count);
  const aAlong = new Float32Array(count);

  const fixed = edge.fixed;
  const axis = edge.axis;
  const inward = edge.inward; // [ix, iz] signed unit vector pointing toward tile centre
  const outward = edge.outward; // [ox, oz] signed unit vector pointing away from tile centre

  // Bevel-row normal blends outward with up; vertical rows face straight outward.
  const bevelNormal = normalized([outward[0] * 0.6, 0.8, outward[1] * 0.6]);
  const bevelTopNormal = normalized([outward[0] * 0.94, 0.34, outward[1] * 0.94]);

  for (let k = 0; k < COLS; k++) {
    const s = -TILE_HALF + (2 * TILE_HALF * k) / SIDE_SEGMENTS;
    const edgeX = axis === 'x' ? s : fixed;
    const edgeZ = axis === 'x' ? fixed : s;
    const top = terrainHeight(edgeX, edgeZ);
    const alongDist = (k / SIDE_SEGMENTS) * (TILE_HALF * 2);
    const sdf = pondSDF(edgeX, edgeZ);
    const wet = clamp01(1 - smoothstep(0.0, 1.2, sdf));
    const uvU = alongDist / 2.5;

    for (let j = 0; j < ROWS; j++) {
      const idx = j * COLS + k;
      let x, y, z;
      if (j === 0) {
        // Top row: inset 0.05 m inward, following the terrain height (no gap).
        const insetX = edgeX + inward[0] * 0.05;
        const insetZ = edgeZ + inward[1] * 0.05;
        x = insetX;
        z = insetZ;
        y = top;
      } else if (j === 1) {
        // Second row: at the true edge, 0.05 m below the top (rounded bevel).
        x = edgeX;
        z = edgeZ;
        y = top - 0.05;
      } else {
        x = edgeX;
        z = edgeZ;
        const t = (j - 1) / (ROWS - 2);
        y = (top - 0.05) + (-SLAB_DEPTH - (top - 0.05)) * t;
      }
      positions[idx * 3] = x;
      positions[idx * 3 + 1] = y;
      positions[idx * 3 + 2] = z;

      if (j === 0) {
        normals[idx * 3] = bevelNormal[0];
        normals[idx * 3 + 1] = bevelNormal[1];
        normals[idx * 3 + 2] = bevelNormal[2];
      } else if (j === 1) {
        normals[idx * 3] = bevelTopNormal[0];
        normals[idx * 3 + 1] = bevelTopNormal[1];
        normals[idx * 3 + 2] = bevelTopNormal[2];
      } else {
        normals[idx * 3] = outward[0];
        normals[idx * 3 + 1] = 0;
        normals[idx * 3 + 2] = outward[1];
      }

      uvs[idx * 2] = uvU;
      uvs[idx * 2 + 1] = (top - y) / 2.5;
      aWet[idx] = wet;
      aAlong[idx] = alongDist;
    }
  }

  const index = [];
  for (let j = 0; j < ROWS - 1; j++) {
    for (let i = 0; i < COLS - 1; i++) {
      const a = j * COLS + i;
      const b = j * COLS + i + 1;
      const c = (j + 1) * COLS + i;
      const d = (j + 1) * COLS + i + 1;
      index.push(a, b, c, b, d, c);
    }
  }

  // Ensure faces point outward: check first triangle, flip winding if needed.
  const qA = [positions[0], positions[1], positions[2]];
  const qB = [positions[(1) * 3], positions[(1) * 3 + 1], positions[(1) * 3 + 2]];
  const qC = [positions[COLS * 3], positions[COLS * 3 + 1], positions[COLS * 3 + 2]];
  const ux = qB[0] - qA[0], uy = qB[1] - qA[1], uz = qB[2] - qA[2];
  const vx = qC[0] - qA[0], vy = qC[1] - qA[1], vz = qC[2] - qA[2];
  const n = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
  const outX = outward[0], outZ = outward[1];
  const dot = n[0] * outX + n[2] * outZ;
  if (dot < 0) {
    for (let i = 0; i < index.length; i += 3) {
      const tmp = index[i + 1];
      index[i + 1] = index[i + 2];
      index[i + 2] = tmp;
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geometry.setAttribute('aWet', new THREE.BufferAttribute(aWet, 1));
  geometry.setAttribute('aAlong', new THREE.BufferAttribute(aAlong, 1));
  geometry.setIndex(index);
  return geometry;
}

function buildSideMaterial(ctx) {
  const soil = ctx.textures.pbr('brown_mud_leaves_01', 1);
  const material = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#5A4532'),
    map: soil.map,
    normalMap: soil.normalMap,
    roughnessMap: soil.roughnessMap,
    roughness: 1.0,
    metalness: 0.0,
  });

  material.onBeforeCompile = (shader) => {
    shader.uniforms.uDepthScale = { value: 1.2 / SLAB_DEPTH };
    shader.uniforms.uTopsoil = { value: new THREE.Color('#2E2218') };
    shader.uniforms.uClay = { value: new THREE.Color('#4A3727') };
    shader.uniforms.uPebble = { value: new THREE.Color('#7A6E62') };

    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
attribute float aAlong;
attribute float aWet;
varying float vAlong;
varying float vAWet;
varying float vWorldY;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vAlong = aAlong;
vAWet = aWet;
vWorldY = (modelMatrix * vec4(transformed, 1.0)).y;`);

    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
uniform float uDepthScale;
uniform vec3 uTopsoil;
uniform vec3 uClay;
uniform vec3 uPebble;
varying float vAlong;
varying float vAWet;
varying float vWorldY;
${GLSL_NOISE}`)
      .replace('#include <map_fragment>', `#include <map_fragment>
float wy = vWorldY * uDepthScale;
float topsoilMix = smoothstep(-0.28, -0.18, wy);
float rootFade = smoothstep(-0.35, -0.15, wy);
float alongF = floor(vAlong * 22.0);
float hDark = hash21(vec2(alongF, 1.0));
float hLight = hash21(vec2(alongF, 7.0));
float streakDark = step(0.62, hDark) * rootFade * topsoilMix;
float streakLight = step(0.66, hLight) * rootFade * topsoilMix;
vec3 texColor = diffuseColor.rgb;
texColor = mix(texColor, uTopsoil, topsoilMix);
texColor *= (1.0 - 0.45 * streakDark);
texColor = mix(texColor, uTopsoil * 1.6, 0.35 * streakLight);
float midBand = (1.0 - smoothstep(-0.28, -0.18, wy)) * smoothstep(-0.82, -0.72, wy);
vec2 cell = floor(vec2(vAlong * 9.0, wy * 9.0));
float pr = hash21(cell);
float pebble = step(0.86, pr) * 0.55 * midBand;
texColor = mix(texColor, uPebble, pebble);
float clayMix = (1.0 - smoothstep(-0.85, -0.75, wy)) * 0.6;
texColor = mix(texColor, uClay, clayMix);
texColor *= (1.0 - 0.35 * vAWet);
diffuseColor.rgb = texColor;`);
  };

  return material;
}

function buildBottom() {
  const geometry = new THREE.PlaneGeometry(TILE_HALF * 2, TILE_HALF * 2);
  geometry.rotateX(Math.PI / 2); // face downward
  const material = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#2E2218'),
    roughness: 0.9,
    metalness: 0.0,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.y = -SLAB_DEPTH;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

export function createTile(ctx) {
  const group = new THREE.Group();
  group.name = 'tile';

  const terrain = buildTerrain(ctx);
  group.add(terrain);

  const sideMaterial = buildSideMaterial(ctx);
  const edges = [
    { axis: 'x', fixed: -TILE_HALF, inward: [0, 1], outward: [0, -1] }, // back
    { axis: 'x', fixed: TILE_HALF, inward: [0, -1], outward: [0, 1] },   // front
    { axis: 'z', fixed: -TILE_HALF, inward: [1, 0], outward: [-1, 0] },  // left
    { axis: 'z', fixed: TILE_HALF, inward: [-1, 0], outward: [1, 0] },   // right
  ];
  for (const edge of edges) {
    const geometry = buildStrip(edge);
    const mesh = new THREE.Mesh(geometry, sideMaterial);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  }

  group.add(buildBottom());

  return { object: group };
}
