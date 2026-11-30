import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { OBJECTS, terrainHeight } from '../layout.js';

const LAMP_COLOR = '#FFB45E';
const LIGHT_I = 6;
const LIGHT_DIST = 7;
const GLOW = 2.2;

// --- Shared resources (built once, reused across lanterns) ---
let tallGeo = null;
let shortGeo = null;
let windowsGeo = null;
let darkBoxGeo = null;
let stoneMat = null;
let basinBowlGeo = null;
let basinWaterGeo = null;
let basinStonesGeo = null;
let waterMat = null;
let trayGeo = null;
let trayMat = null;

function makeGlowMaterial() {
  return new THREE.MeshStandardMaterial({
    color: new THREE.Color('#3A2A1A'),
    roughness: 0.9,
    emissive: new THREE.Color(LAMP_COLOR),
    emissiveIntensity: GLOW,
  });
}

function buildTallGeometry() {
  // --- 1. BASE (kiso) ---
  const base = new THREE.CylinderGeometry(0.30, 0.34, 0.14, 6);
  base.translate(0, 0.07, 0);

  // --- 2. SHAFT (sao) + ring collar ---
  const shaft = new THREE.CylinderGeometry(0.085, 0.10, 0.32, 16);
  shaft.translate(0, 0.14 + 0.16, 0);
  const collar = new THREE.TorusGeometry(0.095, 0.015, 8, 24);
  collar.rotateX(Math.PI / 2);
  collar.translate(0, 0.30, 0);

  // --- 3. PLATFORM (chudai) ---
  const platform = new THREE.CylinderGeometry(0.22, 0.16, 0.10, 6);
  platform.translate(0, 0.46 + 0.05, 0);

  // --- 4. LIGHT BOX (hibukuro): 4 corner pillars + top/bottom frames ---
  const pieces = [];
  const corner = 0.12; // half of (0.30 - 0.06)
  for (const [cx, cz] of [[-corner, -corner], [corner, -corner], [-corner, corner], [corner, corner]]) {
    const p = new THREE.BoxGeometry(0.06, 0.26, 0.06);
    p.translate(cx, 0.56 + 0.13, cz);
    pieces.push(p);
  }
  const bottomFrame = new THREE.BoxGeometry(0.30, 0.04, 0.30);
  bottomFrame.translate(0, 0.56 + 0.02, 0);
  pieces.push(bottomFrame);
  const topFrame = new THREE.BoxGeometry(0.30, 0.04, 0.30);
  topFrame.translate(0, 0.82 - 0.02, 0);
  pieces.push(topFrame);

  // --- 5. ROOF (kasa): 4-sided frustum, upturned corners + underside slab ---
  const roof = new THREE.ConeGeometry(0.36 * Math.SQRT2, 0.20, 4, 3, false);
  roof.rotateY(Math.PI / 4);
  {
    const p = roof.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), z = p.getZ(i);
      if (Math.hypot(x, z) > 0.45) p.setY(i, p.getY(i) + 0.05);
    }
    roof.computeVertexNormals();
  }
  roof.translate(0, 0.82 + 0.10, 0);
  const underside = new THREE.BoxGeometry(0.62, 0.03, 0.62);
  underside.translate(0, 0.82 + 0.015, 0);

  // --- 6. JEWEL FINIAL (hōju): lathe onion ---
  const profile = [
    new THREE.Vector2(0.02, 0.00),
    new THREE.Vector2(0.05, 0.02),
    new THREE.Vector2(0.075, 0.06),
    new THREE.Vector2(0.07, 0.09),
    new THREE.Vector2(0.04, 0.12),
    new THREE.Vector2(0.015, 0.155),
    new THREE.Vector2(0.0, 0.17),
  ];
  const finial = new THREE.LatheGeometry(profile, 20);
  finial.translate(0, 1.02, 0);

  const all = [base, shaft, collar, platform, ...pieces, roof, underside, finial];
  return mergeGeometries(all, false);
}

function buildShortGeometry() {
  const pieces = [];

  // base: top at y 0.10
  const base = new THREE.BoxGeometry(0.46, 0.10, 0.46).toNonIndexed();
  base.translate(0, 0.05, 0);
  pieces.push(base);

  // pedestal: 0.10 → 0.32
  const pedestal = new THREE.CylinderGeometry(0.11, 0.13, 0.22, 12).toNonIndexed();
  pedestal.translate(0, 0.10 + 0.11, 0);
  pieces.push(pedestal);

  // fire box: 0.32 → 0.58
  const fireBox = new THREE.BoxGeometry(0.40, 0.26, 0.40).toNonIndexed();
  fireBox.translate(0, 0.32 + 0.13, 0);
  pieces.push(fireBox);

  // cap: 0.58 → 0.65
  const cap = new THREE.BoxGeometry(0.66, 0.07, 0.66).toNonIndexed();
  cap.translate(0, 0.58 + 0.035, 0);
  pieces.push(cap);

  // low pyramid: 0.65 → 0.79
  const pyramid = new THREE.ConeGeometry(0.66 * Math.SQRT1_2 * 1.414, 0.14, 4).toNonIndexed();
  pyramid.rotateY(Math.PI / 4);
  pyramid.translate(0, 0.65 + 0.07, 0);
  pieces.push(pyramid);

  // knob finial: centre at 0.84
  const knob = new THREE.SphereGeometry(0.055, 12, 8).toNonIndexed();
  knob.translate(0, 0.84, 0);
  pieces.push(knob);

  return mergeGeometries(pieces, false);
}

function buildWindowsGeometry() {
  const y = 0.45;
  const face = 0.40 / 2; // fire-box side face at ±0.20
  const proud = 0.005;
  const halfThickness = 0.02 / 2;
  const center = face + proud - halfThickness; // outer face 0.005 m proud of the fire box
  const geoZ = new THREE.BoxGeometry(0.18, 0.13, 0.02);
  const front = geoZ.clone();
  front.translate(0, y, center);
  const back = geoZ.clone();
  back.translate(0, y, -center);
  const geoX = new THREE.BoxGeometry(0.02, 0.13, 0.18);
  const right = geoX.clone();
  right.translate(center, y, 0);
  const left = geoX.clone();
  left.translate(-center, y, 0);
  return mergeGeometries([front, back, right, left], false);
}

function buildBasinBowlGeometry() {
  const pts = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.20, 0.0),
    new THREE.Vector2(0.26, 0.06),
    new THREE.Vector2(0.27, 0.22),
    new THREE.Vector2(0.25, 0.33),
    new THREE.Vector2(0.20, 0.355),
    new THREE.Vector2(0.17, 0.33),
    new THREE.Vector2(0.15, 0.27),
    new THREE.Vector2(0.0, 0.25),
  ];
  return new THREE.LatheGeometry(pts, 28);
}

function buildBasinWaterGeometry() {
  const geo = new THREE.CircleGeometry(0.16, 24);
  geo.rotateX(-Math.PI / 2);
  return geo;
}

function buildBasinStonesGeometry() {
  const piece = (x, y, z) => {
    const g = new THREE.SphereGeometry(1, 14, 10);
    g.scale(0.12, 0.06, 0.10);
    g.translate(x, y, z);
    return g.toNonIndexed();
  };
  return mergeGeometries([
    piece(0.42, 0.03, 0.10),
    piece(-0.30, 0.03, 0.35),
    piece(0.10, 0.03, -0.42),
  ], false);
}

function buildTrayMaterial(textures) {
  const maps = textures.pbr('weathered_planks', 1);
  return new THREE.MeshStandardMaterial({
    color: new THREE.Color('#B08A62'),
    map: maps.map,
    normalMap: maps.normalMap,
    roughness: 0.7,
    metalness: 0.0,
  });
}

function buildStoneMaterial(textures) {
  // --- Stone material with lichen + grime (world-space) ---
  const maps = textures.pbr('rock_surface', 1);
  const stone = new THREE.MeshStandardMaterial({
    map: maps.map,
    normalMap: maps.normalMap,
    roughnessMap: maps.roughnessMap,
    color: new THREE.Color('#FFFFFF'),
    roughness: 0.95,
    metalness: 0.0,
  });
  stone.onBeforeCompile = (shader) => {
    shader.uniforms.uStoneTint = { value: new THREE.Color('#D6D1C9') };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        varying vec3 vWorldPos;
        varying vec3 vWorldNormal;
        varying float vLocalY;`)
      .replace('#include <defaultnormal_vertex>', `#include <defaultnormal_vertex>
        vWorldNormal = normalize(mat3(modelMatrix) * objectNormal);`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
        vLocalY = position.y;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vWorldPos;
        varying vec3 vWorldNormal;
        varying float vLocalY;
        uniform vec3 uStoneTint;
        float lanternHash(vec2 p) {
          vec3 p3 = fract(vec3(p.xyx) * 0.1031);
          p3 += dot(p3, p3.yzx + 33.33);
          return fract((p3.x + p3.y) * p3.z);
        }
        float lanternNoise(vec2 p) {
          vec2 i = floor(p), f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          float a = lanternHash(i);
          float b = lanternHash(i + vec2(1.0, 0.0));
          float c = lanternHash(i + vec2(0.0, 1.0));
          float d = lanternHash(i + vec2(1.0, 1.0));
          return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
        }`)
      .replace('#include <map_fragment>', `#include <map_fragment>
        { float sl = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114)); diffuseColor.rgb = uStoneTint * (0.62 + 0.55 * sl); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        {
          float n1 = lanternNoise(vWorldPos.xz * 6.0);
          float n2 = lanternNoise(vWorldPos.xz * 12.0 + vec2(17.3, 9.1));
          float lichenPatch = n1 * 0.65 + n2 * 0.35;
          float thresh = smoothstep(0.55, 0.75, lichenPatch);
          float up = smoothstep(0.1, 0.7, vWorldNormal.y);
          float lichen = thresh * up * 0.4;
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.725, 0.706, 0.541), lichen);

          float sideGrime = 1.0 - smoothstep(0.0, 0.6, vWorldNormal.y);
          float heightGrime = smoothstep(0.3, 0.0, vLocalY);
          float grime = min(0.35 * sideGrime + 0.35 * heightGrime, 0.35);
          diffuseColor.rgb *= (1.0 - grime);
        }`);
  };
  stone.customProgramCacheKey = () => 'lantern-stone';
  return stone;
}

function addLanternParts(group, spec) {
  if (spec.type === 'basin') {
    // --- Bowl ---
    const bowl = new THREE.Mesh(basinBowlGeo, stoneMat);
    bowl.castShadow = true;
    bowl.receiveShadow = true;
    group.add(bowl);
    // --- Water ---
    const water = new THREE.Mesh(basinWaterGeo, waterMat);
    water.position.y = 0.30;
    group.add(water);
    // --- Small stones ---
    const stones = new THREE.Mesh(basinStonesGeo, stoneMat);
    stones.castShadow = true;
    stones.receiveShadow = true;
    group.add(stones);
    return null;
  }

  const stone = new THREE.Mesh(spec.type === 'tall' ? tallGeo : shortGeo, stoneMat);
  stone.castShadow = true;
  stone.receiveShadow = true;
  group.add(stone);

  let glow;
  let light;

  if (spec.type === 'tall') {
    // --- Inner glowing box (separate, unmerged) ---
    glow = makeGlowMaterial();
    const darkBox = new THREE.Mesh(darkBoxGeo, glow);
    darkBox.position.set(0, 0.56 + 0.13, 0);
    darkBox.castShadow = false;
    darkBox.receiveShadow = true;
    group.add(darkBox);

    light = new THREE.PointLight(LAMP_COLOR, LIGHT_I, LIGHT_DIST, 2);
    light.position.set(0, 0.69, 0);
    light.castShadow = false;
    group.add(light);
  } else {
    // --- Glowing windows mesh ---
    glow = makeGlowMaterial();
    const windows = new THREE.Mesh(windowsGeo, glow);
    windows.castShadow = false;
    windows.receiveShadow = true;
    group.add(windows);

    light = new THREE.PointLight(LAMP_COLOR, LIGHT_I, LIGHT_DIST, 2);
    light.position.set(0, 0.45, 0);
    light.castShadow = false;
    group.add(light);
  }

  return { name: '', light, glow: [glow], color: LAMP_COLOR, intensity: LIGHT_I, emissive: GLOW };
}

export function createLantern(ctx) {
  if (!stoneMat) stoneMat = buildStoneMaterial(ctx.textures);
  if (!waterMat) waterMat = new THREE.MeshStandardMaterial({ color: new THREE.Color('#6FA6A0'), roughness: 0.05 });
  if (!trayMat) trayMat = buildTrayMaterial(ctx.textures);
  if (!tallGeo) tallGeo = buildTallGeometry();
  if (!shortGeo) shortGeo = buildShortGeometry();
  if (!windowsGeo) windowsGeo = buildWindowsGeometry();
  if (!darkBoxGeo) darkBoxGeo = new THREE.BoxGeometry(0.16, 0.16, 0.16);
  if (!basinBowlGeo) basinBowlGeo = buildBasinBowlGeometry();
  if (!basinWaterGeo) basinWaterGeo = buildBasinWaterGeometry();
  if (!basinStonesGeo) basinStonesGeo = buildBasinStonesGeometry();
  if (!trayGeo) trayGeo = new THREE.BoxGeometry(1.4, 0.12, 1.0);

  const object = new THREE.Group();
  const lamps = [];

  OBJECTS.lanterns.forEach((spec, index) => {
    const yaw = 0.3 + index * 0.9;
    const groundY = terrainHeight(spec.x, spec.z) - 0.03;

    let lantern;
    if (spec.platform) {
      // Outer group (yaw 0) holds the tray; inner group carries the yaw.
      const outer = new THREE.Group();
      outer.position.set(spec.x, groundY, spec.z);

      const tray = new THREE.Mesh(trayGeo, trayMat);
      tray.position.set(0, 0.06, 0); // top at local y 0.12
      tray.castShadow = true;
      tray.receiveShadow = true;
      outer.add(tray);

      lantern = new THREE.Group();
      lantern.position.set(0, 0.12, 0);
      lantern.rotation.y = yaw;
      outer.add(lantern);

      object.add(outer);
    } else {
      lantern = new THREE.Group();
      lantern.position.set(spec.x, groundY, spec.z);
      lantern.rotation.y = yaw;
      object.add(lantern);
    }

    const lamp = addLanternParts(lantern, spec);
    if (lamp) {
      lamp.name = `Lantern ${lamps.length + 1} (${spec.type})`;
      lamps.push(lamp);
    }
  });

  return { object, lamps };
}
