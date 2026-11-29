import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { OBJECTS, WATER_LEVEL, terrainHeight, mulberry32 } from './layout.js';

export function createBridge(ctx) {
  const B = OBJECTS.bridge;
  const L = B.length;
  const W = B.width;
  const yaw = B.yaw;

  const cosY = Math.cos(yaw), sinY = Math.sin(yaw);
  const localToWorld = (lx, lz) => [B.x + lx * cosY + lz * sinY, B.z - lx * sinY + lz * cosY];

  // Ground height under local points.
  const [wxE1, wzE1] = localToWorld(L / 2, 0);
  const [wxE2, wzE2] = localToWorld(-L / 2, 0);
  const yEnd = Math.max(terrainHeight(wxE1, wzE1), terrainHeight(wxE2, wzE2)) + 0.08;

  const deckY = (x) => yEnd + B.rise * (1 - (2 * x / L) ** 2);
  const slope = (x) => Math.atan(-8 * B.rise * x / (L * L));

  // ---------------- materials ----------------
  const tex = ctx.textures.pbr('weathered_planks', 1);
  const wood = new THREE.MeshStandardMaterial({
    map: tex.map,
    normalMap: tex.normalMap,
    roughnessMap: tex.roughnessMap,
    color: new THREE.Color('#FFFFFF'),
    roughness: 0.55,
    vertexColors: true,
  });
  wood.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWorldPos;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWorldPos;')
      .replace('#include <map_fragment>', `#include <map_fragment>
        {
          float luma = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
          vec3 tone = vec3(0.86, 0.60, 0.36) * (0.45 + 1.0 * luma);
          diffuseColor.rgb = tone;
        }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        float wetT = 1.0 - smoothstep(${(WATER_LEVEL - 0.05).toFixed(3)}, ${(WATER_LEVEL + 0.18).toFixed(3)}, vWorldPos.y);
        diffuseColor.rgb *= mix(1.0, 0.55, wetT);`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor, 0.35, wetT);`);
  };
  const lacquer = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#D8432F'),
    roughness: 0.38,
    metalness: 0,
    vertexColors: true,
    normalMap: tex.normalMap,
    normalScale: new THREE.Vector2(0.35, 0.35),
    clearcoat: 0.7,
    clearcoatRoughness: 0.15,
  });
  lacquer.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWorldPos;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWorldPos;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        float wetT = 1.0 - smoothstep(${(WATER_LEVEL - 0.05).toFixed(3)}, ${(WATER_LEVEL + 0.18).toFixed(3)}, vWorldPos.y);
        diffuseColor.rgb *= mix(1.0, 0.55, wetT);`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor, 0.35, wetT);`);
  };
  const iron = new THREE.MeshStandardMaterial({ color: '#2E2A27', metalness: 0.8, roughness: 0.5 });

  // ---------------- helpers ----------------
  // Paint per-vertex colours (with end-grain darkening) BEFORE any rotation.
  function paintWood(geo, tone, endAxis) {
    const n = geo.attributes.position.count;
    const nor = geo.attributes.normal;
    const colors = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const nx = nor.getX(i), ny = nor.getY(i), nz = nor.getZ(i);
      let end = false;
      if (endAxis === 0) end = Math.abs(nx) > 0.9;
      else if (endAxis === 1) end = Math.abs(ny) > 0.9;
      else end = Math.abs(nz) > 0.9;
      const v = (end ? 0.72 : 1.0) * tone;
      colors[i * 3] = v; colors[i * 3 + 1] = v; colors[i * 3 + 2] = v;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    return geo;
  }

  function woodBox(w, h, d, x, y, z, angleZ, tone, endAxis) {
    const r = Math.min(0.01, 0.25 * Math.min(w, h, d));
    const g = paintWood(new RoundedBoxGeometry(w, h, d, 2, r), tone, endAxis);
    if (angleZ) g.rotateZ(angleZ);
    g.translate(x, y, z);
    return g;
  }

  const rng = mulberry32(42);
  const woodGeos = [];
  const lacquerGeos = [];
  const nailMats = [];

  // ---------------- 1. deck planks ----------------
  const plankStep = 0.148; // 0.14 wide + 0.008 gap
  const x0 = -L / 2 + 0.07;
  const planks = [];
  for (let x = x0; x + 0.07 <= L / 2 + 1e-6; x += plankStep) {
    const tone = 0.9 + rng() * 0.18;
    const dy = deckY(x);
    const ang = slope(x);
    woodGeos.push(woodBox(0.14, 0.05, W + 0.08, x, dy - 0.025, 0, ang, tone, 2));
    planks.push({ x, dy, ang });
  }

  // ---------------- 2. nail heads ----------------
  const nailGeo = new THREE.CylinderGeometry(0.008, 0.008, 0.006, 8);
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const m = new THREE.Matrix4();
  const p = new THREE.Vector3();
  const s = new THREE.Vector3(1, 1, 1);
  for (const pl of planks) {
    for (const dz of [-(W / 2 - 0.06), W / 2 - 0.06]) {
      for (const dx of [-0.035, 0.035]) {
        e.set(0, 0, pl.ang);
        q.setFromEuler(e);
        p.set(pl.x + dx, pl.dy + 0.002, dz);
        m.compose(p, q, s);
        nailMats.push(m.clone());
      }
    }
  }

  // ---------------- 3. stringers ----------------
  const SEG = 16;
  const segLen = L / SEG;
  for (const zz of [-(W / 2 - 0.05), W / 2 - 0.05]) {
    for (let i = 0; i < SEG; i++) {
      const x = -L / 2 + (i + 0.5) * segLen;
      const dy = deckY(x);
      lacquerGeos.push(woodBox(segLen * 1.02, 0.16, 0.08, x, dy - 0.13, zz, slope(x), 0.92 + rng() * 0.1, 0));
    }
  }

  // ---------------- 4. support posts + cross-beams ----------------
  for (const px of [-0.85, 0.85]) {
    for (const pz of [-(W / 2 - 0.05), W / 2 - 0.05]) {
      const [wx, wz] = localToWorld(px, pz);
      const gy = terrainHeight(wx, wz);
      const y = deckY(px);
      const bottomY = gy - 0.1;
      const topY = y - 0.21;
      const h = topY - bottomY;
      if (h > 0.05) {
        lacquerGeos.push(woodBox(0.12, h, 0.12, px, bottomY + h / 2, pz, 0, 0.95, 1));
      }
    }
    // cross-beam just under the deck
    const y = deckY(px);
    lacquerGeos.push(woodBox(0.12, 0.1, W + 0.02, px, y - 0.10, 0, 0, 0.95, 2));
  }

  // ---------------- 5. rails ----------------
  const railXs = [-L / 2 + 0.1, -0.9, 0, 0.9, L / 2 - 0.1];
  for (const zz of [-(W / 2 + 0.02), W / 2 + 0.02]) {
    for (const px of railXs) {
      const y = deckY(px);
      lacquerGeos.push(woodBox(0.08, 0.62, 0.08, px, y + 0.31, zz, 0, 0.95, 1));
      const cap = paintWood(new THREE.ConeGeometry(0.085, 0.06, 4).toNonIndexed(), 1.0, 1);
      cap.rotateY(Math.PI / 4);
      cap.translate(px, y + 0.65, zz);
      lacquerGeos.push(cap);
    }
    // handrail chain
    for (let i = 0; i < SEG; i++) {
      const x = -L / 2 + (i + 0.5) * segLen;
      const y = deckY(x);
      lacquerGeos.push(woodBox(segLen * 1.05, 0.07, 0.06, x, y + 0.56, zz, slope(x), 0.95, 0));
    }
    // mid rail
    for (let i = 0; i < SEG; i++) {
      const x = -L / 2 + (i + 0.5) * segLen;
      const y = deckY(x);
      lacquerGeos.push(woodBox(segLen * 1.05, 0.05, 0.04, x, y + 0.28, zz, slope(x), 0.92, 0));
    }
  }

  // ---------------- assemble ----------------
  const group = new THREE.Group();
  group.position.set(B.x, 0, B.z);
  group.rotation.y = yaw;

  const merged = mergeGeometries(woodGeos, false);
  const woodMesh = new THREE.Mesh(merged, wood);
  woodMesh.castShadow = true;
  woodMesh.receiveShadow = true;
  group.add(woodMesh);

  const lacquerMerged = mergeGeometries(lacquerGeos, false);
  const lacquerMesh = new THREE.Mesh(lacquerMerged, lacquer);
  lacquerMesh.castShadow = true;
  lacquerMesh.receiveShadow = true;
  group.add(lacquerMesh);

  const nails = new THREE.InstancedMesh(nailGeo, iron, nailMats.length);
  for (let i = 0; i < nailMats.length; i++) nails.setMatrixAt(i, nailMats[i]);
  nails.instanceMatrix.needsUpdate = true;
  nails.castShadow = true;
  nails.receiveShadow = true;
  group.add(nails);

  return { object: group };
}
