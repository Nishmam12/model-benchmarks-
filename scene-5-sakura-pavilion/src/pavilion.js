import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { OBJECTS, terrainHeight, mulberry32 } from './layout.js';
import { createRoof } from './roof.js';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Deterministic hash → [0, 1). */
function hash3(x, y, z, seed) {
  const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7 + seed * 20.19) * 43758.5453123;
  return s - Math.floor(s);
}

/**
 * BoxGeometry with:
 *  - per-vertex colours: 1.0 normal, 0.72 end-grain, ~15% cool-grey weathering on up-faces
 *  - uv scaled so the texture repeats ~1 m
 */
function woodBox(w, h, d, longAxis, weatherTop = true) {
  const r = Math.min(0.012, 0.25 * Math.min(w, h, d));
  const geo = new RoundedBoxGeometry(w, h, d, 2, r);
  const uv = geo.attributes.uv;
  const normal = geo.attributes.normal;
  for (let i = 0; i < uv.count; i++) {
    const nx = normal.getX(i), ny = normal.getY(i), nz = normal.getZ(i);
    let su, sv;
    if (Math.abs(nx) > 0.5) { su = d; sv = h; }
    else if (Math.abs(ny) > 0.5) { su = w; sv = d; }
    else { su = w; sv = h; }
    uv.setXY(i, uv.getX(i) * su, uv.getY(i) * sv);
  }
  const count = uv.count;
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const nx = normal.getX(i), ny = normal.getY(i), nz = normal.getZ(i);
    let endGrain = false;
    if (longAxis === 'x') endGrain = Math.abs(nx) > 0.5;
    else if (longAxis === 'y') endGrain = Math.abs(ny) > 0.5;
    else endGrain = Math.abs(nz) > 0.5;
    let r, g, b;
    if (endGrain) { r = g = b = 0.72; }
    else if (ny > 0.5 && weatherTop) {
      // 15% toward cool grey #B8B4AC
      r = 0.85 + 0.15 * 0.7216;
      g = 0.85 + 0.15 * 0.7059;
      b = 0.85 + 0.15 * 0.6745;
    } else { r = g = b = 1.0; }
    colors[i * 3] = r; colors[i * 3 + 1] = g; colors[i * 3 + 2] = b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geo;
}

/** Translate a geometry in place. */
function place(geo, x, y, z) {
  geo.translate(x, y, z);
  return geo;
}

/** Per-vertex helper: 1 at bottom of the part, 0 at top. */
function addBottomAttr(geo, height) {
  const pos = geo.attributes.position;
  const arr = new Float32Array(pos.count);
  for (let i = 0; i < pos.count; i++) {
    arr[i] = THREE.MathUtils.clamp(1 - pos.getY(i) / height, 0, 1);
  }
  geo.setAttribute('aBottom', new THREE.BufferAttribute(arr, 1));
}

/** Multiply a wood geometry's vertex colours by a tone factor. */
function tintGeo(geo, tone) {
  const col = geo.attributes.color;
  for (let i = 0; i < col.count; i++) {
    col.setXYZ(i, col.getX(i) * tone, col.getY(i) * tone, col.getZ(i) * tone);
  }
  return geo;
}

// ---------------------------------------------------------------------------
// Factory
// ---------------------------------------------------------------------------

export function createPavilion(ctx) {
  const group = new THREE.Group();
  const rng = mulberry32(1337);

  // --- Materials (created once, reused) ---
  const WOOD = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#FFFFFF'),
    roughness: 0.55,
    metalness: 0.0,
    vertexColors: true,
  });
  const woodMaps = ctx.textures.pbr('weathered_planks', 1);
  WOOD.map = woodMaps.map;
  WOOD.normalMap = woodMaps.normalMap;
  WOOD.roughnessMap = woodMaps.roughnessMap;
  WOOD.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <map_fragment>',
      `#include <map_fragment>
      {
        float luma = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
        vec3 honey = vec3(0.86, 0.60, 0.36) * (0.45 + 1.0 * luma);
        diffuseColor.rgb = honey;
      }`
    );
  };

  const LACQUER = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#D8432F'),
    roughness: 0.38,
    metalness: 0.0,
    vertexColors: true,
    normalMap: woodMaps.normalMap,
    clearcoat: 0.7,
    clearcoatRoughness: 0.15,
  });
  LACQUER.normalScale = new THREE.Vector2(0.35, 0.35);

  const STONE = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#CFCBC4'),
    roughness: 0.9,
    metalness: 0.0,
  });
  const stoneMaps = ctx.textures.pbr('rock_surface', 1);
  STONE.map = stoneMaps.map;
  STONE.normalMap = stoneMaps.normalMap;
  STONE.roughnessMap = stoneMaps.roughnessMap;
  STONE.aoMap = stoneMaps.aoMap;

  const BRONZE = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#8C5A2B'),
    metalness: 1.0,
    roughness: 0.38,
    side: THREE.DoubleSide,
  });

  // Bronze patina: mix toward #5E8C7A (linear) by up to 35%, more near the
  // bottom of each part, using cheap world-space noise.
  const patinaColor = new THREE.Color('#5E8C7A');
  const patinaStr = `vec3(${patinaColor.r.toFixed(4)}, ${patinaColor.g.toFixed(4)}, ${patinaColor.b.toFixed(4)})`;
  BRONZE.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
attribute float aBottom;
varying float vBottom;
varying vec3 vWorldPos;`)
      .replace('#include <project_vertex>', `#include <project_vertex>
vWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
vBottom = aBottom;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
varying float vBottom;
varying vec3 vWorldPos;
float patHash(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.zyx + 31.32);
  return fract((p.x + p.y) * p.z);
}
float patNoise(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  vec3 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(patHash(i + vec3(0,0,0)), patHash(i + vec3(1,0,0)), u.x),
                 mix(patHash(i + vec3(0,1,0)), patHash(i + vec3(1,1,0)), u.x), u.y),
             mix(mix(patHash(i + vec3(0,0,1)), patHash(i + vec3(1,0,1)), u.x),
                 mix(patHash(i + vec3(0,1,1)), patHash(i + vec3(1,1,1)), u.x), u.y), u.z);
}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
{
  float pat = patNoise(vWorldPos * 6.0) * 0.65 + patNoise(vWorldPos * 22.0) * 0.35;
  float patinaAmt = smoothstep(0.42, 0.78, pat) * vBottom * 0.35;
  diffuseColor.rgb = mix(diffuseColor.rgb, ${patinaStr}, patinaAmt);
}`);
  };

  const wood = [];
  const lacquer = [];
  const stone = [];
  const bronze = [];

  const px = OBJECTS.pavilion.x, pz = OBJECTS.pavilion.z;
  const g = terrainHeight(px, pz);
  group.position.set(px, g, pz);

  // --- 1. Foundation stones (8) ---
  const foundationPositions = [
    [1.75, 1.75], [1.75, -1.75], [-1.75, 1.75], [-1.75, -1.75],
    [0, 1.75], [0, -1.75], [1.75, 0], [-1.75, 0],
  ];
  for (let i = 0; i < foundationPositions.length; i++) {
    const [fx, fz] = foundationPositions[i];
    const sg = new RoundedBoxGeometry(0.5, 0.35, 0.5, 3, 0.05);
    const pos = sg.attributes.position;
    for (let v = 0; v < pos.count; v++) {
      const x = pos.getX(v), y = pos.getY(v), z = pos.getZ(v);
      const n1 = hash3(x + 9.7 * i, y, z, 3.7) - 0.5;
      const n2 = hash3(x, y + 5.1 * i, z, 11.3) - 0.5;
      const n3 = hash3(x, y, z + 7.3 * i, 7.9) - 0.5;
      pos.setXYZ(v, x + n1 * 0.08, y + n2 * 0.08, z + n3 * 0.08);
    }
    sg.computeVertexNormals();
    sg.translate(fx, 0.075, fz); // bottom ≈ -0.1, top ≈ 0.25
    stone.push(sg);
  }

  // --- 2. Deck frame: perimeter beams + 2 joists + support posts ---
  wood.push(place(woodBox(4.0, 0.22, 0.15, 'x', false), 0, 0.74, 1.925));
  wood.push(place(woodBox(4.0, 0.22, 0.15, 'x', false), 0, 0.74, -1.925));
  wood.push(place(woodBox(0.15, 0.22, 3.7, 'z', false), 1.925, 0.74, 0));
  wood.push(place(woodBox(0.15, 0.22, 3.7, 'z', false), -1.925, 0.74, 0));
  wood.push(place(woodBox(0.15, 0.22, 3.7, 'z'), 1.0, 0.74, 0));
  wood.push(place(woodBox(0.15, 0.22, 3.7, 'z'), -1.0, 0.74, 0));
  for (const [fx, fz] of foundationPositions) {
    wood.push(place(woodBox(0.16, 0.38, 0.16, 'y', false), fx, 0.44, fz));
  }

  // --- 3. Deck floor: planks along x, 0.18 wide, 0.05 thick, top 0.9 ---
  const plankPitch = 0.185, planks = 21, plankTotal = (planks - 1) * plankPitch;
  for (let i = 0; i < planks; i++) {
    const z = -plankTotal / 2 + i * plankPitch;
    const pg = woodBox(4.0, 0.05, 0.18, 'x');
    tintGeo(pg, 0.9 + rng() * 0.18);
    pg.translate(0, 0.875, z);
    wood.push(pg);
  }

  // --- 4. Main posts (±1.75, ±1.75) from 0.9 to 3.0 ---
  for (const sx of [1, -1]) {
    for (const sz of [1, -1]) {
      lacquer.push(place(woodBox(0.18, 2.1, 0.18, 'y', false), sx * 1.75, 1.95, sz * 1.75));
    }
  }

  // --- 5. Nuki tie beams: 0.09 × 0.16, heights 2.25 and 2.8, 0.15 beyond posts ---
  for (const ny of [2.25, 2.8]) {
    lacquer.push(place(woodBox(3.8, 0.16, 0.09, 'x'), 0, ny, 1.75));
    lacquer.push(place(woodBox(3.8, 0.16, 0.09, 'x'), 0, ny, -1.75));
    lacquer.push(place(woodBox(0.09, 0.16, 3.8, 'z'), 1.75, ny, 0));
    lacquer.push(place(woodBox(0.09, 0.16, 3.8, 'z'), -1.75, ny, 0));
  }

  // --- 6. Bracket blocks (masu) + diagonal arms ---
  for (const sx of [1, -1]) {
    for (const sz of [1, -1]) {
      const cx = sx * 1.75, cz = sz * 1.75;
      lacquer.push(place(woodBox(0.28, 0.18, 0.28, 'y'), cx, 3.09, cz));
      const yaw = Math.atan2(sx, sz); // diagonal outward direction
      const arm = woodBox(0.12, 0.12, 0.5, 'z');
      arm.rotateY(yaw);
      const dirX = Math.sin(yaw), dirZ = Math.cos(yaw);
      arm.translate(cx + dirX * 0.28, 3.09, cz + dirZ * 0.28);
      lacquer.push(arm);
    }
  }

  // --- 7. Railing (back, left, right, front except 1.6 m opening) ---
  const railZ = 1.95;
  const runs = [
    // [x1, z1, x2, z2]
    [-1.95, -railZ, 1.95, -railZ],   // back
    [-1.95, -railZ, -1.95, railZ],   // left
    [1.95, -railZ, 1.95, railZ],     // right
    [-1.95, railZ, -0.8, railZ],     // front left (opening at x = -0.8..0.8)
    [0.8, railZ, 1.95, railZ],       // front right
  ];
  for (const [x1, z1, x2, z2] of runs) {
    const dx = x2 - x1, dz = z2 - z1;
    const len = Math.hypot(dx, dz);
    const horiz = Math.abs(dx) > Math.abs(dz);
    const cx = (x1 + x2) / 2, cz = (z1 + z2) / 2;
    const topRail = woodBox(horiz ? len : 0.07, 0.09, horiz ? 0.07 : len, horiz ? 'x' : 'z');
    topRail.translate(cx, 1.68, cz);
    lacquer.push(topRail);
    const botRail = woodBox(horiz ? len : 0.05, 0.06, horiz ? 0.05 : len, horiz ? 'x' : 'z');
    botRail.translate(cx, 1.02, cz);
    lacquer.push(botRail);
    const n = Math.max(0, Math.floor((len - 0.15) / 0.25));
    for (let i = 1; i <= n; i++) {
      const t = i / (n + 1);
      const bx = x1 + dx * t, bz = z1 + dz * t;
      lacquer.push(place(woodBox(0.04, 0.6, 0.04, 'y', false), bx, 1.34, bz));
    }
  }
  // Newel posts (corners + front opening edges)
  const newelPositions = [
    [-1.95, -1.95], [1.95, -1.95], [-1.95, 1.95], [1.95, 1.95],
    [-0.8, 1.95], [0.8, 1.95],
  ];
  for (const [nx, nz] of newelPositions) {
    lacquer.push(place(woodBox(0.1, 0.8, 0.1, 'y'), nx, 1.3, nz));
  }

  // --- 8. Giboshi finials (bronze) on the two front opening newels ---
  const giboshiPoints = [
    new THREE.Vector2(0.055, 0.0),
    new THREE.Vector2(0.075, 0.03),
    new THREE.Vector2(0.085, 0.09),
    new THREE.Vector2(0.065, 0.14),
    new THREE.Vector2(0.022, 0.185),
    new THREE.Vector2(0.0, 0.2),
  ];
  for (const nx of [-0.8, 0.8]) {
    const gg = new THREE.LatheGeometry(giboshiPoints, 20);
    addBottomAttr(gg, 0.2);
    gg.translate(nx, 1.7, 1.95);
    bronze.push(gg);
  }

  // --- 9. Steps (+z side), width 1.6, tread 0.38, 0.3 high blocks ---
  const stepDefs = [
    { top: 0.6, zCenter: 2.19 },
    { top: 0.3, zCenter: 2.57 },
    { top: 0.0, zCenter: 2.95 },
  ];
  for (const s of stepDefs) {
    const sg = woodBox(1.6, 0.3, 0.38, 'x');
    sg.translate(0, s.top - 0.15, s.zCenter);
    wood.push(sg);
  }
  // Side stringers (diagonal, deck edge → ground)
  const slopeLen = Math.hypot(0.9, 1.2);
  const slopeAngle = Math.atan2(0.9, 1.2);
  for (const sx of [0.83, -0.83]) {
    const st = woodBox(0.06, 0.28, slopeLen, 'z');
    st.rotateX(slopeAngle);
    st.translate(sx, 0.45, 2.6);
    wood.push(st);
  }

  // --- 10. Singing bowl on a cushion at deck centre ---
  const cushion = new THREE.Mesh(
    new RoundedBoxGeometry(0.6, 0.12, 0.6, 4, 0.05),
    new THREE.MeshStandardMaterial({
      color: new THREE.Color('#2F4F8F'),
      roughness: 0.95,
      metalness: 0.0,
    })
  );
  cushion.position.set(0, 0.96, 0);
  cushion.castShadow = true;
  cushion.receiveShadow = true;
  group.add(cushion);

  const bowlPoints = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.115, 0.0),
    new THREE.Vector2(0.13, 0.02),
    new THREE.Vector2(0.19, 0.07),
    new THREE.Vector2(0.245, 0.15),
    new THREE.Vector2(0.26, 0.2),
    new THREE.Vector2(0.262, 0.218),
    new THREE.Vector2(0.252, 0.225),
    new THREE.Vector2(0.243, 0.208),
    new THREE.Vector2(0.238, 0.165),
    new THREE.Vector2(0.19, 0.095),
    new THREE.Vector2(0.115, 0.055),
    new THREE.Vector2(0.0, 0.05),
  ];
  const bowl = new THREE.LatheGeometry(bowlPoints, 36);
  addBottomAttr(bowl, 0.225);
  bowl.translate(0, 1.02, 0);
  bronze.push(bowl);

  // --- Merge & add ---
  const woodMesh = new THREE.Mesh(mergeGeometries(wood, false), WOOD);
  woodMesh.castShadow = true;
  woodMesh.receiveShadow = true;
  group.add(woodMesh);

  const lacquerMesh = new THREE.Mesh(mergeGeometries(lacquer, false), LACQUER);
  lacquerMesh.castShadow = true;
  lacquerMesh.receiveShadow = true;
  group.add(lacquerMesh);

  const stoneMesh = new THREE.Mesh(mergeGeometries(stone, false), STONE);
  stoneMesh.castShadow = true;
  stoneMesh.receiveShadow = true;
  group.add(stoneMesh);

  const bronzeMesh = new THREE.Mesh(mergeGeometries(bronze, false), BRONZE);
  bronzeMesh.castShadow = true;
  bronzeMesh.receiveShadow = true;
  group.add(bronzeMesh);

  // --- Roof (built by its own module) ---
  const roof = createRoof(ctx, { eaveY: 3.0 });
  group.add(roof.object);

  return { object: group };
}
