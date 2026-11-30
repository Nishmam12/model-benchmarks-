import * as THREE from 'three';
import { WATER_LEVEL, TILE_HALF, pondOutline, terrainHeight } from './layout.js';
import { wind } from './wind.js';

/** Depth-texture resolution (texels across the tile). */
const DEPTH_RES = 256;
const RIPPLE_COUNT = 16;
const RIPPLE_AMPLITUDE = 0.02; // metres of height for the ring

export function createWater(ctx) {
  // ----------------------------------------------------------------
  // A) Depth texture (built once)
  // ----------------------------------------------------------------
  const depthData = new Float32Array(DEPTH_RES * DEPTH_RES);
  for (let j = 0; j < DEPTH_RES; j++) {
    const z = -10 + 20 * (j + 0.5) / DEPTH_RES;
    for (let i = 0; i < DEPTH_RES; i++) {
      const x = -10 + 20 * (i + 0.5) / DEPTH_RES;
      const depth = WATER_LEVEL - terrainHeight(x, z);
      depthData[j * DEPTH_RES + i] = depth > 0 ? depth : 0;
    }
  }
  const depthTex = new THREE.DataTexture(
    depthData, DEPTH_RES, DEPTH_RES, THREE.RedFormat, THREE.FloatType
  );
  depthTex.minFilter = THREE.LinearFilter;
  depthTex.magFilter = THREE.LinearFilter;
  depthTex.wrapS = THREE.ClampToEdgeWrapping;
  depthTex.wrapT = THREE.ClampToEdgeWrapping;
  depthTex.needsUpdate = true;

  // ----------------------------------------------------------------
  // Shared uniforms
  // ----------------------------------------------------------------
  const ripples = Array.from({ length: RIPPLE_COUNT }, () => new THREE.Vector4(0, 0, 0, 0));
  let rippleCursor = 0;

  // ----------------------------------------------------------------
  // B) Water surface
  // ----------------------------------------------------------------
  // Expand outline outward by 0.12 m so the edge tucks into the bank.
  let cx = 0, cz = 0;
  for (const [x, z] of pondOutline) { cx += x; cz += z; }
  cx /= pondOutline.length; cz /= pondOutline.length;
  const outline = pondOutline.map(([x, z]) => {
    const dx = x - cx, dz = z - cz;
    const d = Math.hypot(dx, dz) || 1;
    const ex = x + (dx / d) * 0.12;
    const ez = z + (dz / d) * 0.12;
    return [
      Math.max(-TILE_HALF, Math.min(TILE_HALF, ex)),
      Math.max(-TILE_HALF, Math.min(TILE_HALF, ez)),
    ];
  });

  const shape = new THREE.Shape();
  outline.forEach(([x, z], i) => {
    if (i === 0) shape.moveTo(x, -z);
    else shape.lineTo(x, -z);
  });
  shape.closePath();

  const waterGeo = new THREE.ShapeGeometry(shape, 1);
  waterGeo.rotateX(-Math.PI / 2);

  const material = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    metalness: 0,
    roughness: 0.06,
    transmission: 1.0,
    ior: 1.333,
    thickness: 0.6,
    attenuationColor: new THREE.Color('#38B6E0'),
    attenuationDistance: 8.0,
    specularIntensity: 1.0,
    envMapIntensity: 1.0,
  });

  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = wind.uniforms.uTime;
    shader.uniforms.uWindDir = wind.uniforms.uWindDir;
    shader.uniforms.uWindStrength = wind.uniforms.uWindStrength;
    shader.uniforms.uDepthTex = { value: depthTex };
    shader.uniforms.uShallow = { value: new THREE.Color('#38B6E0') };
    shader.uniforms.uDeep = { value: new THREE.Color('#0F5F8C') };
    shader.uniforms.uRipples = { value: ripples };

    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWaterWorld;')
      .replace('#include <begin_vertex>',
        '#include <begin_vertex>\n' +
        'vWaterWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;');

    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vWaterWorld;
uniform float uTime;
uniform vec2 uWindDir;
uniform float uWindStrength;
uniform sampler2D uDepthTex;
uniform vec3 uShallow;
uniform vec3 uDeep;
uniform vec4 uRipples[16];
`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
{
  vec2 p = vWaterWorld.xz;
  vec2 dirW = uWindDir;
  vec2 dirP = vec2(-dirW.y, dirW.x);
  vec2 dir45 = normalize(vec2(dirW.x + dirW.y, dirW.y - dirW.x));

  // 37° rotation applied to each layer direction (anti-grid interference)
  float c37 = cos(0.645772);
  float s37 = sin(0.645772);
  vec2 dirW37 = vec2(dirW.x * c37 - dirW.y * s37, dirW.x * s37 + dirW.y * c37);
  vec2 dirP37 = vec2(dirP.x * c37 - dirP.y * s37, dirP.x * s37 + dirP.y * c37);
  vec2 dir4537 = vec2(dir45.x * c37 - dir45.y * s37, dir45.x * s37 + dir45.y * c37);

  // Analytic gradient of 3 scrolling layers (each = 2 sines over world xz,
  // plus a 37°-rotated companion pair at wavelength * 1.37, amp * 0.7)
  vec2 grad = vec2(0.0);

  // Layer 1: λ 0.35 m, amp 0.012 m, wind direction
  {
    float k = 6.28318530718 / 0.35;
    grad += 0.012 * k * cos(k * dot(dirW, p) - uTime * 3.0) * dirW;
    float k2 = 6.28318530718 / 0.22;
    grad += 0.012 * 0.6 * k2 * cos(k2 * dot(dirP, p) + uTime * 4.5) * dirP;
    float k3 = 6.28318530718 / (0.35 * 1.37);
    grad += 0.012 * 0.7 * k3 * cos(k3 * dot(dirW37, p) - uTime * 2.6) * dirW37;
    float k4 = 6.28318530718 / (0.22 * 1.37);
    grad += 0.012 * 0.6 * 0.7 * k4 * cos(k4 * dot(dirP37, p) + uTime * 3.8) * dirP37;
  }
  // Layer 2: λ 0.9 m, amp 0.02 m, perpendicular direction
  {
    float k = 6.28318530718 / 0.9;
    grad += 0.02 * k * cos(k * dot(dirP, p) - uTime * 1.7) * dirP;
    float k2 = 6.28318530718 / 0.55;
    grad += 0.02 * 0.6 * k2 * cos(k2 * dot(dirW, p) + uTime * 2.6) * dirW;
    float k3 = 6.28318530718 / (0.9 * 1.37);
    grad += 0.02 * 0.7 * k3 * cos(k3 * dot(dirP37, p) - uTime * 1.5) * dirP37;
    float k4 = 6.28318530718 / (0.55 * 1.37);
    grad += 0.02 * 0.6 * 0.7 * k4 * cos(k4 * dot(dirW37, p) + uTime * 2.2) * dirW37;
  }
  // Layer 3: λ 2.2 m, amp 0.03 m, 45° direction
  {
    float k = 6.28318530718 / 2.2;
    grad += 0.03 * k * cos(k * dot(dir45, p) - uTime * 0.9) * dir45;
    float k2 = 6.28318530718 / 1.4;
    grad += 0.03 * 0.6 * k2 * cos(k2 * dot(dirP, p) + uTime * 1.4) * dirP;
    float k3 = 6.28318530718 / (2.2 * 1.37);
    grad += 0.03 * 0.7 * k3 * cos(k3 * dot(dir4537, p) - uTime * 0.8) * dir4537;
    float k4 = 6.28318530718 / (1.4 * 1.37);
    grad += 0.03 * 0.6 * 0.7 * k4 * cos(k4 * dot(dirP37, p) + uTime * 1.2) * dirP37;
  }

  // Expanding ripple rings (ring height amplitude scaled to keep normals sane)
  for (int i = 0; i < 16; i++) {
    vec4 r = uRipples[i];
    float s = r.w;
    float age = uTime - r.z;
    if (s > 0.0 && age > 0.0 && age < 3.0) {
      vec2 dp = p - r.xy;
      float dist = length(dp);
      float radius = 0.35 * age;
      float x = dist - radius;
      float env = exp(-abs(x) * 18.0) * exp(-age * 1.5) * s;
      float dHeight = 0.02 * (cos(x * 40.0) * 40.0 * env
                           + sin(x * 40.0) * env * (-18.0) * sign(x));
      if (dist > 0.0001) {
        grad += dHeight * (dp / dist);
      }
    }
  }

  vec3 nWorld = normalize(vec3(-grad.x, 1.0, -grad.y));
  normal = normalize((viewMatrix * vec4(nWorld, 0.0)).xyz);
}
`)
      .replace('#include <transmission_fragment>', `#include <transmission_fragment>
{
  float depth = texture(uDepthTex, (vWaterWorld.xz + 10.0) / 20.0).r;
  vec3 absorb = exp(-depth * vec3(1.6, 0.7, 0.5));
  // In-scattered water colour (independent of the bed)
  vec3 scatter = mix(uShallow, uDeep, 1.0 - absorb.g) * 0.85;
  // Refracted bed tinted toward uShallow (mainly where shallow)
  vec3 refracted = totalDiffuse * mix(vec3(1.0), uShallow, 0.5);
  totalDiffuse = mix(scatter, refracted, 0.35 + 0.6 * absorb.g);
  totalDiffuse *= mix(1.0, 0.75, 1.0 - absorb.b);
  float shore = 1.0 - smoothstep(0.0, 0.06, depth);
  totalDiffuse = mix(totalDiffuse, totalDiffuse * 1.08, shore);
}
`);
  };

  const water = new THREE.Mesh(waterGeo, material);
  water.position.y = WATER_LEVEL;
  water.castShadow = false;
  water.receiveShadow = true;

  // ----------------------------------------------------------------
  // C) Caustics layer
  // ----------------------------------------------------------------
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const [x, z] of pondOutline) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  }
  const margin = 0.3;
  const cX = (minX + maxX) / 2;
  const cZ = (minZ + maxZ) / 2;
  const planeW = (maxX - minX) + 2 * margin;
  const planeH = (maxZ - minZ) + 2 * margin;

  const causticsGeo = new THREE.PlaneGeometry(planeW, planeH, 120, 120);
  causticsGeo.rotateX(-Math.PI / 2);
  const pos = causticsGeo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const lx = pos.getX(i), lz = pos.getZ(i);
    const wx = lx + cX, wz = lz + cZ;
    pos.setX(i, wx);
    pos.setZ(i, wz);
    pos.setY(i, terrainHeight(wx, wz) + 0.015);
  }
  pos.needsUpdate = true;
  causticsGeo.computeVertexNormals();

  const causticsUniforms = {
    uTime: wind.uniforms.uTime,
    uDepthTex: { value: depthTex },
    uSunColor: { value: new THREE.Color('#FFF4E0') },
    uCausticsGain: { value: 1.0 },
  };

  const causticsMat = new THREE.ShaderMaterial({
    vertexShader: `
      varying vec3 vWorld;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorld = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform sampler2D uDepthTex;
      uniform vec3 uSunColor;
      uniform float uCausticsGain;
      varying vec3 vWorld;
      void main() {
        float depth = texture(uDepthTex, (vWorld.xz + 10.0) / 20.0).r;
        if (depth < 0.01) discard;

        // Tileable water caustic: 5 iterations of domain warping
        vec2 p = mod(vWorld.xz * 1.6, 6.28318) - 250.0;
        vec2 i = p;
        float c = 0.0;
        float inten = 0.005;
        for (int n = 0; n < 5; n++) {
          float t = uTime * (1.0 - (3.5 / float(n + 1)));
          i = p + vec2(sin(i.x + t) + cos(i.y + t), cos(i.x + t) + sin(i.y + t));
          c += 1.0 / length(vec2(p.x / (sin(i.x + t) / inten), p.y / (cos(i.y + t) / inten)));
        }
        c /= 5.0;
        c = 1.17 - pow(c, 1.4);
        float pattern = clamp(pow(abs(c), 8.0), 0.0, 1.0);

        float intensity = pattern * 0.35 * smoothstep(0.02, 0.15, depth) * exp(-depth * 1.2) * uCausticsGain;
        gl_FragColor = vec4(uSunColor * intensity, 1.0);
      }
    `,
    uniforms: causticsUniforms,
    transparent: false,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });

  const caustics = new THREE.Mesh(causticsGeo, causticsMat);
  caustics.renderOrder = 1;
  caustics.castShadow = false;
  caustics.receiveShadow = false;

  // ----------------------------------------------------------------
  // Group + GUI
  // ----------------------------------------------------------------
  const object = new THREE.Group();
  object.add(caustics);
  object.add(water);

  if (ctx.gui) {
    ctx.gui.add(material, 'attenuationDistance', 0.2, 4, 0.05);
    ctx.gui.add(material, 'roughness', 0, 0.3, 0.01);
    ctx.gui.add(causticsUniforms.uCausticsGain, 'value', 0, 2, 0.05);
  }

  // ----------------------------------------------------------------
  // API
  // ----------------------------------------------------------------
  function update(dt, t) {
    for (let i = 0; i < RIPPLE_COUNT; i++) {
      const r = ripples[i];
      if (r.w > 0 && t - r.z > 3) r.w = 0;
    }
  }

  function addRipple(x, z, strength = 1) {
    const r = ripples[rippleCursor];
    r.set(x, z, wind.uniforms.uTime.value, strength);
    rippleCursor = (rippleCursor + 1) % RIPPLE_COUNT;
  }

  return { object, update, addRipple };
}
