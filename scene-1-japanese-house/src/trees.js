import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { OBJECTS, terrainHeight } from './layout.js';
import { generateTree } from './treeGen.js';
import { windGLSL } from './wind.js';
import { createBlossoms } from './blossoms.js';

const BARK_TEX_REPEAT = 0.35;   // horizontal texel size target (m)
const BARK_V_SCALE = 0.6;       // vertical texel size target (m)

function radialSegmentsForLevel(level) {
  if (level === 0) return 12;
  if (level === 1) return 8;
  return 6;
}

/** Sweep a tube along a branch polyline with a parallel-transport frame. */
function buildBranchGeometry(branch, rootPos) {
  const pts = branch.points;
  const n = pts.length;
  const m = radialSegmentsForLevel(branch.level);
  const segs = m + 1; // duplicate seam vertex so u wraps cleanly

  // Tangents.
  const tangents = new Array(n);
  for (let i = 0; i < n; i++) {
    const dir = new THREE.Vector3();
    if (i === 0) dir.subVectors(pts[1], pts[0]);
    else if (i === n - 1) dir.subVectors(pts[n - 1], pts[n - 2]);
    else dir.subVectors(pts[i + 1], pts[i - 1]);
    if (dir.lengthSq() < 1e-12) dir.set(0, 1, 0);
    dir.normalize();
    tangents[i] = dir;
  }

  // Arc length along the branch.
  const arc = new Array(n);
  arc[0] = 0;
  for (let i = 1; i < n; i++) arc[i] = arc[i - 1] + pts[i].distanceTo(pts[i - 1]);
  const totalLen = arc[n - 1] || 1;

  // Parallel-transported frames.
  const ringNormals = new Array(n);
  const ringBitangents = new Array(n);
  let normal = new THREE.Vector3(0, 0, 1);
  normal.addScaledVector(tangents[0], -normal.dot(tangents[0]));
  if (normal.lengthSq() < 1e-8) {
    normal.set(Math.abs(tangents[0].x) < 0.9 ? 1 : 0, Math.abs(tangents[0].x) < 0.9 ? 0 : 1, 0);
    normal.addScaledVector(tangents[0], -normal.dot(tangents[0]));
  }
  normal.normalize();
  for (let i = 0; i < n; i++) {
    if (i > 0) {
      const axis = new THREE.Vector3().crossVectors(tangents[i - 1], tangents[i]);
      const dot = Math.max(-1, Math.min(1, tangents[i - 1].dot(tangents[i])));
      const ang = Math.acos(dot);
      if (axis.lengthSq() > 1e-12 && ang > 1e-6) {
        axis.normalize();
        normal.applyAxisAngle(axis, ang);
      }
      normal.addScaledVector(tangents[i], -normal.dot(tangents[i]));
      if (normal.lengthSq() < 1e-10) {
        normal.set(1, 0, 0);
        if (Math.abs(normal.dot(tangents[i])) > 0.9) normal.set(0, 1, 0);
        normal.addScaledVector(tangents[i], -normal.dot(tangents[i]));
      }
      normal.normalize();
    }
    ringNormals[i] = normal.clone();
    ringBitangents[i] = new THREE.Vector3().crossVectors(tangents[i], normal).normalize();
  }

  const swayStart = branch.swayStart ?? 0;
  const swayEnd = branch.swayEnd ?? 0;

  const vertexPos = [];
  const vertexNormal = [];
  const vertexUv = [];
  const vertexSway = [];
  const vertexRoot = [];

  for (let i = 0; i < n; i++) {
    const radius = Math.max(0.0001, branch.radii[i]);
    const rep = Math.max(1, Math.round((2 * Math.PI * radius) / BARK_TEX_REPEAT));
    const arcT = arc[i] / totalLen;
    const sway = swayStart + (swayEnd - swayStart) * arcT;
    const v = arc[i] / BARK_V_SCALE;
    const c = pts[i];
    const nrm = ringNormals[i];
    const bta = ringBitangents[i];
    for (let j = 0; j <= m; j++) {
      const f = j / m;
      const theta = f * Math.PI * 2;
      const cos = Math.cos(theta), sin = Math.sin(theta);
      const nx = nrm.x * cos + bta.x * sin;
      const ny = nrm.y * cos + bta.y * sin;
      const nz = nrm.z * cos + bta.z * sin;
      vertexPos.push(c.x + nx * radius, c.y + ny * radius, c.z + nz * radius);
      vertexNormal.push(nx, ny, nz);
      vertexUv.push(f * rep, v);
      vertexSway.push(sway);
      vertexRoot.push(rootPos.x, rootPos.y, rootPos.z);
    }
  }

  const indices = [];
  for (let i = 0; i < n - 1; i++) {
    for (let j = 0; j < m; j++) {
      const a = i * segs + j;
      const b = i * segs + j + 1;
      const c = (i + 1) * segs + j;
      const d = (i + 1) * segs + j + 1;
      indices.push(a, c, b, b, c, d);
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertexPos, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(vertexNormal, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(vertexUv, 2));
  geometry.setAttribute('aSway', new THREE.Float32BufferAttribute(vertexSway, 1));
  geometry.setAttribute('aRoot', new THREE.Float32BufferAttribute(vertexRoot, 3));
  geometry.setIndex(indices);
  return geometry;
}

function buildBarkGeometry(trees) {
  const parts = [];
  for (const tr of trees) {
    const root = tr.branches[0].points[0].clone();
    for (const branch of tr.branches) {
      parts.push(buildBranchGeometry(branch, root));
    }
  }
  const merged = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  return merged;
}

function makeBarkMaterial(ctx) {
  const pbr = ctx.textures.pbr('bark_brown_02', 1);
  const material = new ctx.THREE.MeshStandardMaterial({
    map: pbr.map,
    normalMap: pbr.normalMap,
    roughnessMap: pbr.roughnessMap,
    color: new ctx.THREE.Color('#8B6F5E'),
    roughness: 0.9,
  });

  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = ctx.wind.uniforms.uTime;
    shader.uniforms.uWindDir = ctx.wind.uniforms.uWindDir;
    shader.uniforms.uWindStrength = ctx.wind.uniforms.uWindStrength;

    shader.vertexShader = `
      attribute float aSway;
      attribute vec3 aRoot;
      uniform float uTime;
      uniform vec2 uWindDir;
      uniform float uWindStrength;
      varying vec3 vBarkWorld;
      varying vec3 vBarkNormal;
      varying float vBarkU;
      varying float vBarkV;
      ${windGLSL}
    ` + shader.vertexShader
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vec2 w = windAt(aRoot);
        float sway = aSway * aSway;
        transformed.xz += w * 0.10 * sway + vec2(sin(uTime * 1.3 + aRoot.x), cos(uTime * 1.1 + aRoot.z)) * 0.05 * sway;
        transformed.y -= 0.03 * sway * length(w);
        vBarkWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;
        vBarkNormal = normalize(mat3(modelMatrix) * objectNormal);
        vBarkU = uv.x;
        vBarkV = uv.y;
      `);

    shader.fragmentShader = `
      varying vec3 vBarkWorld;
      varying vec3 vBarkNormal;
      varying float vBarkU;
      varying float vBarkV;
      float barkHash21(vec2 p) {
        p = fract(p * vec2(234.34, 435.345));
        p += dot(p, p + 34.23);
        return fract(p.x * p.y);
      }
    ` + shader.fragmentShader
      .replace('#include <map_fragment>', `#include <map_fragment>
        float barkNoise = barkHash21(vec2(vBarkU * 4.0, vBarkV * 6.0));
        float barkNoise2 = barkHash21(vec2(vBarkU * 4.0 + 17.13, vBarkV * 6.0 + 9.71));
        float barkStripe = smoothstep(0.82, 0.95, sin(vBarkV * 38.0 + barkNoise * 2.0) * 0.5 + 0.5) * step(0.35, barkNoise2);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.659, 0.588, 0.541), barkStripe * 0.18);
        float barkMoss = smoothstep(0.1, 0.6, -vBarkNormal.z) * (1.0 - smoothstep(0.4, 1.4, vBarkWorld.y)) * barkNoise;
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.361, 0.420, 0.180), barkMoss * 0.7);
      `);
  };

  return material;
}

export function createTrees(ctx) {
  const THREE = ctx.THREE;
  const group = new THREE.Group();

  // ---- Skeletons -----------------------------------------------------------
  const trees = OBJECTS.trees.map((t) =>
    generateTree({ x: t.x, y: terrainHeight(t.x, t.z) - 0.05, z: t.z, h: t.h, seed: t.seed })
  );

  // ---- Bark -----------------------------------------------------------------
  const barkGeometry = buildBarkGeometry(trees);
  const barkMaterial = makeBarkMaterial(ctx);
  const bark = new THREE.Mesh(barkGeometry, barkMaterial);
  bark.castShadow = true;
  bark.receiveShadow = true;
  group.add(bark);

  // ---- Blossoms -------------------------------------------------------------
  const blossoms = createBlossoms(ctx, trees);
  group.add(blossoms.object);

  const crowns = trees.map((tr) => tr.crown);

  const update = (dt, t) => {
    blossoms.update(dt, t);
  };

  return { object: group, update, crowns };
}
