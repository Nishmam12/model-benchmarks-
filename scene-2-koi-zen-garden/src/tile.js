import * as THREE from 'three';
import {
  TILE_HALF,
  SLAB_DEPTH,
  terrainHeight,
  pondSDF,
  sandSDF,
  smoothstep,
} from './layout.js';

const SIDE_SEGMENTS = 200;
const SIDE_ROWS = 24;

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
  const aSand = new Float32Array(count);
  const aPondD = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const sdf = pondSDF(x, z);
    let sand = 1.0 - smoothstep(-0.04, 0.04, sandSDF(x, z));
    if (sdf < 0.05) sand = 0;
    pos.setY(i, terrainHeight(x, z) + 0.02 * sand);
    aBed[i] = smoothstep(0.15, -0.35, sdf);
    aWet[i] = clamp01(1 - smoothstep(0.0, 0.5, sdf));
    aSand[i] = sand;
    aPondD[i] = sdf;
  }
  geometry.setAttribute('aBed', new THREE.BufferAttribute(aBed, 1));
  geometry.setAttribute('aWet', new THREE.BufferAttribute(aWet, 1));
  geometry.setAttribute('aSand', new THREE.BufferAttribute(aSand, 1));
  geometry.setAttribute('aPondD', new THREE.BufferAttribute(aPondD, 1));
  geometry.setAttribute('uv1', geometry.getAttribute('uv').clone());
  geometry.computeVertexNormals();

  const ground = ctx.textures.pbr('forest_ground_04', 5);
  const bed = ctx.textures.pbr('coast_sand_rocks_02', 4);

  const material = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#FFFFFF'),
    map: ground.map,
    normalMap: ground.normalMap,
    roughnessMap: ground.roughnessMap,
    aoMap: ground.aoMap,
    roughness: 1.0,
    metalness: 0.0,
  });

  material.onBeforeCompile = (shader) => {
    shader.uniforms.uGroundTint = { value: new THREE.Color('#6A8F3C') };
    shader.uniforms.uBedMap = { value: bed.map };
    shader.uniforms.uBedTint = { value: new THREE.Color('#E8E2CF') };
    shader.uniforms.uAlgaeTint = { value: new THREE.Color('#3E4A2A') };
    shader.uniforms.uSandCol = { value: new THREE.Color('#EFE7D6') };
    shader.uniforms.uGroove = { value: new THREE.Color('#D3C6A8') };

    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
attribute float aBed;
attribute float aWet;
attribute float aSand;
attribute float aPondD;
varying float vBed;
varying float vWet;
varying float vSand;
varying float vPondD;
varying vec3 vWorldPos;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vBed = aBed;
vWet = aWet;
vSand = aSand;
vPondD = aPondD;
vWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`);

    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
uniform sampler2D uBedMap;
uniform vec3 uGroundTint;
uniform vec3 uBedTint;
uniform vec3 uAlgaeTint;
uniform vec3 uSandCol;
uniform vec3 uGroove;
varying float vBed;
varying float vWet;
varying float vSand;
varying float vPondD;
varying vec3 vWorldPos;
${GLSL_NOISE}`)
      .replace('#include <map_fragment>', `#include <map_fragment>
float gl = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
diffuseColor.rgb = uGroundTint * (0.55 + 0.7 * gl);
vec3 bedColor = texture(uBedMap, vMapUv).rgb * uBedTint;
diffuseColor.rgb = mix(diffuseColor.rgb, bedColor, vBed);
diffuseColor.rgb *= (1.0 - 0.35 * vWet);
float algaePatch = smoothstep(0.5, 0.7, vBed) * smoothstep(0.4, 0.9, vWet);
if (algaePatch > 0.001) {
  float an = vnoise(vWorldPos.xz * 2.3) * 0.6 + vnoise(vWorldPos.xz * 6.5) * 0.4;
  float amt = smoothstep(0.55, 0.85, an) * 0.1 * algaePatch;
  diffuseColor.rgb = mix(diffuseColor.rgb, uAlgaeTint, amt);
}
if (vSand > 0.001) {
  float ring = 0.5 + 0.5 * cos(6.2832 * vPondD / 0.16);
  float straight = 0.5 + 0.5 * cos(6.2832 * vWorldPos.z / 0.16);
  float groove = mix(ring, straight, smoothstep(4.0, 5.5, vPondD));
  float n = vnoise(vWorldPos.xz * 3.0);
  vec3 sandC = mix(uGroove, uSandCol, smoothstep(0.12, 0.88, groove)) * (0.96 + 0.08 * n);
  diffuseColor.rgb = mix(diffuseColor.rgb, sandC, vSand);
}`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
roughnessFactor = mix(roughnessFactor, 1.0, vSand);`);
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
  const inward = edge.inward;
  const outward = edge.outward;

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
        const insetX = edgeX + inward[0] * 0.05;
        const insetZ = edgeZ + inward[1] * 0.05;
        x = insetX;
        z = insetZ;
        y = top;
      } else if (j === 1) {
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
    map: soil.map,
    normalMap: soil.normalMap,
    roughnessMap: soil.roughnessMap,
    roughness: 1.0,
    metalness: 0.0,
  });

  material.onBeforeCompile = (shader) => {
    shader.uniforms.uSand = { value: new THREE.Color('#E6CDA6') };
    shader.uniforms.uSandDark = { value: new THREE.Color('#C9A97F') };
    shader.uniforms.uLip = { value: new THREE.Color('#5E8A3A') };

    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
attribute float aWet;
varying float vAWet;
varying float vWorldY;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vAWet = aWet;
vWorldY = (modelMatrix * vec4(transformed, 1.0)).y;`);

    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
uniform vec3 uSand;
uniform vec3 uSandDark;
uniform vec3 uLip;
varying float vAWet;
varying float vWorldY;`)
      .replace('#include <map_fragment>', `#include <map_fragment>
float sl = dot(diffuseColor.rgb, vec3(0.299,0.587,0.114));
vec3 c = uSand * (0.85 + 0.3 * sl);
c = mix(c, uSandDark, smoothstep(-0.30, -0.42, vWorldY));
c = mix(c, uLip, smoothstep(-0.045, -0.01, vWorldY));
c *= (1.0 - 0.35 * vAWet);
diffuseColor.rgb = c;`);
  };

  return material;
}

function buildBottom() {
  const geometry = new THREE.PlaneGeometry(TILE_HALF * 2, TILE_HALF * 2);
  geometry.rotateX(Math.PI / 2);
  const material = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#C9A97F'),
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
    { axis: 'x', fixed: -TILE_HALF, inward: [0, 1], outward: [0, -1] },
    { axis: 'x', fixed: TILE_HALF, inward: [0, -1], outward: [0, 1] },
    { axis: 'z', fixed: -TILE_HALF, inward: [1, 0], outward: [-1, 0] },
    { axis: 'z', fixed: TILE_HALF, inward: [-1, 0], outward: [1, 0] },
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
