import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { OBJECTS, terrainHeight } from '../layout.js';

const LAMP_COLOR = '#FFB45E';
const LIGHT_I = 6;
const LIGHT_DIST = 7;
const GLOW = 2.2;

export function createLantern(ctx) {
  const { textures } = ctx;
  const pos = OBJECTS.lantern;
  const baseY = terrainHeight(pos.x, pos.z) - 0.03;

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
  const merged = mergeGeometries(all, false);

  // --- Stone material with lichen + grime (world-space) ---
  const maps = textures.pbr('rock_surface', 1);
  const stoneMat = new THREE.MeshStandardMaterial({
    map: maps.map,
    normalMap: maps.normalMap,
    roughnessMap: maps.roughnessMap,
    color: new THREE.Color('#CFCBC3'),
    roughness: 0.95,
    metalness: 0.0,
  });
  stoneMat.onBeforeCompile = (shader) => {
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
  stoneMat.customProgramCacheKey = () => 'lantern-stone';

  const stone = new THREE.Mesh(merged, stoneMat);
  stone.castShadow = true;
  stone.receiveShadow = true;

  // --- Inner glowing box (separate, unmerged) ---
  const glow = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#3A2A1A'),
    roughness: 0.9,
    emissive: new THREE.Color(LAMP_COLOR),
    emissiveIntensity: GLOW
  });
  const darkBox = new THREE.Mesh(
    new THREE.BoxGeometry(0.16, 0.16, 0.16),
    glow
  );
  darkBox.position.set(0, 0.56 + 0.13, 0);
  darkBox.castShadow = false;
  darkBox.receiveShadow = true;

  const light = new THREE.PointLight(LAMP_COLOR, LIGHT_I, LIGHT_DIST, 2);
  light.position.set(0, 0.69, 0);
  light.castShadow = false;

  const object = new THREE.Group();
  object.add(stone, darkBox, light);
  object.position.set(pos.x, baseY, pos.z);
  object.rotation.y = 0.3;

  return {
    object,
    lamps: [{ name: 'Lantern', light, glow: [glow], color: LAMP_COLOR, intensity: LIGHT_I, emissive: GLOW }]
  };
}
