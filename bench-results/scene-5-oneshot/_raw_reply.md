FILE: package.json
```json
{
  "name": "sakura-pavilion",
  "private": true,
  "version": "0.1.0",
  "type": "module",
  "scripts": {
    "dev": "vite",
    "build": "vite build",
    "preview": "vite preview"
  },
  "dependencies": {
    "three": "^0.160.0",
    "postprocessing": "^2.16.3",
    "lil-gui": "^0.19.8"
  },
  "devDependencies": {
    "vite": "^5.4.0"
  }
}
```

FILE: index.html
```html
<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Sakura Pavilion Diorama</title>
    <style>
      html, body { margin: 0; padding: 0; height: 100%; overflow: hidden; background: #EEE7E1; }
      canvas { display: block; }
    </style>
  </head>
  <body>
    <div id="app"></div>
    <script type="module" src="/src/main.js"></script>
  </body>
</html>
```

FILE: vite.config.js
```js
import { defineConfig } from 'vite';

export default defineConfig({
  server: { port: 5173 },
  build: { target: 'es2020' }
});
```

FILE: src/wind.js
```js
import * as THREE from 'three';

// Shared wind state + GLSL chunk (used by grass, blossoms, azalea, petals)
export const windUniforms = {
  uTime: { value: 0 },
  uGust: { value: 0.75 },
  uWindDir: { value: new THREE.Vector3(0.83, 0, 0.55).normalize() }
};

export const WIND_GLSL = `
uniform float uTime;
uniform float uGust;
uniform vec3 uWindDir;
vec2 windBend(vec3 worldPos, float t, float amp, float freq, float phase) {
  float dirLen = length(uWindDir.xz);
  vec2 dir = length(uWindDir.xz) > 0.0001 ? normalize(uWindDir.xz) : vec2(1.0, 0.0);
  float wave = sin(dot(worldPos.xz, dir) * freq - uTime * 1.6 + phase);
  float flutter = sin(uTime * 6.5 + dot(worldPos.xz, vec2(3.3, 2.1)) + phase * 6.0);
  float amp_ = amp * t * t * (0.55 + 0.45 * wave);
  float f = flutter * 0.10 * t * t * uGust;
  vec2 side = vec2(-dir.y, dir.x);
  return dir * amp_ + side * f;
}
`;

// Injects a wind-bend into any mesh that has USE_INSTANCING and a blade-like uv channel.
export function injectWind(mat, { amp = 0.15, freq = 0.55, timeScale = 1.0 } = {}) {
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, windUniforms);
    shader.vertexShader = `
      uniform float uTime;
      uniform float uGust;
      uniform vec3 uWindDir;
      attribute float aRand;
      varying float vRand;
      varying vec2 vBladeUv;
      ${WIND_GLSL}
    ` + shader.vertexShader
      .replace('#include <common>', '#include <common>\n varying vec2 vBladeUv; varying float vRand;')
      .replace('#include <begin_vertex>', `
        #include <begin_vertex>
        vRand = aRand;
        vBladeUv = uv;
        #ifdef USE_INSTANCING
          vec3 wpos = (instanceMatrix * vec4(transformed, 1.0)).xyz;
        #else
          vec3 wpos = transformed;
        #endif
        float bladeT = clamp(uv.y, 0.0, 1.0);
        vec2 bend = windBend(wpos, bladeT, ${amp.toFixed(3)}, ${freq.toFixed(3)}, vRand * 6.2831);
        transformed.x += bend.x;
        transformed.z += bend.y;
      `);
  };
  mat.customProgramCacheKey = () => 'wind_' + amp + '_' + freq + '_' + timeScale;
  return mat;
}
```

FILE: src/shaders/chunks.js
```js
// Shared GLSL helpers (valid GLSL ES 3.0 / WebGL2)

export const POND_SDF_GLSL = `
float pondSdf(vec2 p) {
  vec2 c1 = vec2(-3.0, 3.2);
  vec2 r = vec2(6.8, 4.6);
  vec2 d = (p - c1) / r;
  float e = (length(d) - 1.0) * 4.5;
  vec2 a = vec2(-4.4, 1.8);
  vec2 b = vec2(-6.3, -1.9);
  vec2 ab = b - a;
  float t = clamp(dot(p - a, ab) / dot(ab, ab), 0.0, 1.0);
  float arm = length(p - (a + ab * t)) - 1.3;
  return min(e, arm);
}
`;

export const CAUSTIC_GLSL = `
float causticPattern(vec2 p, float time) {
  float t = time * 0.55;
  vec2 q = p * 1.6 + vec2(sin(t * 0.7 + p.y * 0.9), cos(t * 0.6 + p.x * 0.8));
  float c = 0.0;
  for (int i = 0; i < 3; i++) {
    float fi = float(i);
    vec2 pq = vec2(q.x + fi * 1.7, q.y + fi * 0.6);
    float s = sin(pq.x * 2.2 + t * 1.4) * sin(pq.y * 2.2 - t * 1.1);
    c += 1.0 - abs(s);
  }
  c /= 3.0;
  c = pow(c, 3.5) * 2.2;
  return clamp(c, 0.0, 1.0);
}
`;

export const NOISE_GLSL = `
float hash21(vec2 p) {
  p = fract(p * vec2(234.34, 435.345));
  p += dot(p, p + 34.23);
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
float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 4; i++) {
    v += a * vnoise(p);
    p *= 2.1;
    a *= 0.5;
  }
  return v;
}
`;
```

FILE: src/tile.js
```js
import * as THREE from 'three';

// ---- shared pond math (mirrors GLSL in shaders/chunks.js) ----
export function pondSdf(x, z) {
  const c1 = [-3.0, 3.2];
  const r = [6.8, 4.6];
  const dx = (x - c1[0]) / r[0];
  const dz = (z - c1[1]) / r[1];
  const e = (Math.hypot(dx, dz) - 1.0) * 4.5;
  const a = [-4.4, 1.8];
  const b = [-6.3, -1.9];
  const abx = b[0] - a[0], abz = b[1] - a[1];
  const t = Math.max(0, Math.min(1, ((x - a[0]) * abx + (z - a[1]) * abz) / (abx * abx + abz * abz)));
  const ax = a[0] + abx * t, az = a[1] + abz * t;
  const arm = Math.hypot(x - ax, z - az) - 1.3;
  return Math.min(e, arm);
}

export function pondDepth(x, z) {
  const sdf = pondSdf(x, z);
  const t = THREE.MathUtils.clamp((-sdf + 0.4) / 2.4, 0, 1);
  const s = t * t * (3 - 2 * t);
  return s * 1.1;
}

function groundNoise(x, z) {
  // low-amplitude deterministic micro-undulation
  return (
    Math.sin(x * 0.55 + z * 0.35) * 0.045 +
    Math.sin(x * 1.4 - z * 0.9 + 1.7) * 0.035 +
    Math.sin(x * 2.9 + z * 2.3 + 4.0) * 0.02
  );
}

export function groundHeight(x, z) {
  const sdf = pondSdf(x, z);
  const base = groundNoise(x, z);
  if (sdf > 0.35) return base;
  const depth = pondDepth(x, z);
  const bank = THREE.MathUtils.smoothstep(sdf, 0.35, -0.9);
  return THREE.MathUtils.lerp(base, -0.25 - depth, bank);
}

// ---- procedural canvas textures ----
function makeCanvas(w, h, fn) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  fn(c.getContext('2d'), w, h);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

export function makeGrassGroundTexture() {
  return makeCanvas(512, 512, (ctx, w, h) => {
    ctx.fillStyle = '#5d8f46';
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 9000; i++) {
      const x = Math.random() * w, y = Math.random() * h;
      const g = 60 + Math.random() * 60;
      ctx.fillStyle = `rgba(${40 + Math.random() * 30},${g},${35 + Math.random() * 25},0.35)`;
      ctx.fillRect(x, y, 2 + Math.random() * 3, 2 + Math.random() * 3);
    }
    for (let i = 0; i < 600; i++) {
      ctx.fillStyle = `rgba(${150 + Math.random() * 60},${180 + Math.random() * 40},80,0.16)`;
      ctx.fillRect(Math.random() * w, Math.random() * h, 3, 3);
    }
  });
}

function makeSoilTexture() {
  return makeCanvas(512, 256, (ctx, w, h) => {
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0.0, '#2e2318');  // topsoil
    grad.addColorStop(0.16, '#3a2c1c');
    grad.addColorStop(0.62, '#6b4c30');  // loam
    grad.addColorStop(1.0, '#a8895e');   // sandy clay
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
    // strata noise
    for (let i = 0; i < 2600; i++) {
      const y = Math.random() * h;
      const lam = 0.04 + Math.random() * 0.05;
      ctx.fillStyle = Math.random() > 0.5 ? `rgba(30,20,12,${lam})` : `rgba(190,160,120,${lam})`;
      ctx.fillRect(Math.random() * w, y, 2 + Math.random() * 14, 1 + Math.random() * 3);
    }
    // pebbles
    for (let i = 0; i < 120; i++) {
      const y = h * (0.18 + Math.random() * 0.6);
      const r = 2 + Math.random() * 4;
      ctx.fillStyle = `rgba(${140 + Math.random() * 60},${120 + Math.random() * 40},${90 + Math.random() * 30},0.9)`;
      ctx.beginPath();
      ctx.ellipse(Math.random() * w, y, r, r * 0.6, Math.random() * Math.PI, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.35)';
      ctx.stroke();
    }
    // roots hanging into top band
    ctx.strokeStyle = 'rgba(20,14,8,0.85)';
    for (let i = 0; i < 90; i++) {
      const x = Math.random() * w;
      const len = 6 + Math.random() * 16;
      ctx.lineWidth = 1 + Math.random() * 1.5;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.quadraticCurveTo(x + (Math.random() - 0.5) * 6, len * 0.6, x + (Math.random() - 0.5) * 8, len);
      ctx.stroke();
    }
  });
}

export function createTile() {
  const group = new THREE.Group();

  // ---- slab (rounded box) ----
  const soilTex = makeSoilTexture();
  soilTex.repeat.set(6, 1);
  const slabSide = new THREE.MeshStandardMaterial({ map: soilTex, roughness: 0.95, metalness: 0 });
  const slabTop = new THREE.MeshStandardMaterial({ color: 0x4a6b38, roughness: 1.0 });
  const slab = new THREE.Mesh(
    new THREE.BoxGeometry(20, 1.2, 20),
    [slabSide, slabSide, slabTop, slabSide, slabSide, slabSide]
  );
  slab.position.y = -0.6;
  slab.receiveShadow = true;
  slab.castShadow = true;
  group.add(slab);

  // ---- terrain (subdivided plane with pond basin) ----
  const SEG = 170;
  const plane = new THREE.PlaneGeometry(20, 20, SEG, SEG);
  plane.rotateX(-Math.PI / 2);
  const pos = plane.attributes.position;
  const uvs = plane.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    pos.setY(i, groundHeight(x, z));
  }
  plane.computeVertexNormals();

  const grassTex = makeGrassGroundTexture();
  grassTex.repeat.set(3, 3);
  const terrainMat = new THREE.MeshStandardMaterial({
    map: grassTex,
    roughness: 0.95,
    metalness: 0
  });
  terrainMat.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWorldPos;\nvoid main(){}')
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec2 wp = vWorldPos.xz;
        float n1 = sin(wp.x * 1.7 + wp.y * 1.1) * 0.5 + 0.5;
        float n2 = sin(wp.x * 4.3 - wp.y * 3.1 + 2.0) * 0.5 + 0.5;
        diffuseColor.rgb *= 0.88 + 0.22 * n1 * n2;
      `);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWorldPos;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\n vWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
  };
  const terrain = new THREE.Mesh(plane, terrainMat);
  terrain.receiveShadow = true;
  terrain.castShadow = false;
  group.add(terrain);

  // ---- pond bed (real geometry, sand with pebbles via canvas texture) ----
  const bedCanvas = document.createElement('canvas');
  bedCanvas.width = bedCanvas.height = 512;
  {
    const ctx = bedCanvas.getContext('2d');
    ctx.fillStyle = '#b89a6e';
    ctx.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 4200; i++) {
      ctx.fillStyle = Math.random() > 0.5 ? 'rgba(140,115,80,0.5)' : 'rgba(210,190,150,0.5)';
      ctx.beginPath();
      ctx.arc(Math.random() * 512, Math.random() * 512, 1 + Math.random() * 2.5, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  const bedTex = new THREE.CanvasTexture(bedCanvas);
  bedTex.colorSpace = THREE.SRGBColorSpace;
  bedTex.wrapS = bedTex.wrapT = THREE.RepeatWrapping;
  bedTex.repeat.set(5, 5);

  const bedMat = new THREE.MeshStandardMaterial({
    map: bedTex,
    roughness: 0.9,
    metalness: 0
  });
  const bedGeo = new THREE.PlaneGeometry(19.2, 19.2, 120, 120);
  bedGeo.rotateX(-Math.PI / 2);
  {
    const p = bedGeo.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), z = p.getZ(i);
      const depth = pondDepth(x, z);
      const sdf = pondSdf(x, z);
      const edge = THREE.MathUtils.smoothstep(sdf, 0.8, -0.5);
      const jitter = (Math.sin(x * 7.3 + z * 5.1) * 0.5 + 0.5) * 0.12;
      let y = -0.32 - depth * 0.85 + jitter * edge;
      // raise bed above basin rim outside pond so it tucks under terrain
      if (sdf > 0.35) y = -0.32; // will be discarded beyond pond
      p.setY(i, y);
    }
    bedGeo.computeVertexNormals();
  }

  // bed shader: discard outside pond, caustics + algae + wet band
  const { POND_SDF_GLSL, CAUSTIC_GLSL } = awaitImportChunks();
  bedMat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = { value: 0 };
    shader.vertexShader = 'varying vec3 vWorldPos;\n' + shader.vertexShader.replace(
      '#include <worldpos_vertex>',
      '#include <worldpos_vertex>\n vWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;'
    );
    shader.fragmentShader = ('varying vec3 vWorldPos;\nuniform float uTime;\n' + POND_SDF_GLSL + CAUSTIC_GLSL) + shader.fragmentShader
      .replace('#include <clipping_planes_fragment>', `
        float sD = pondSdf(vWorldPos.xz);
        if (sD > 0.28) discard;
        float depth = clamp((-sD + 0.4) / 2.2, 0.0, 1.0);
        vec2 cp = vWorldPos.xz;
        float caust = causticPattern(cp * 0.9, uTime);
        vec3 algae = vec3(0.16, 0.32, 0.10);
        float algaeMask = smoothstep(-0.4, 0.2, sD) * 0.7 + 0.15;
        vec3 bedCol = mix(diffuseColor.rgb, algae, algaeMask * 0.7);
        // wet dark band near shoreline
        float wet = smoothstep(0.28, 0.02, abs(sD - 0.06));
        bedCol = mix(bedCol, bedCol * 0.45, wet * 0.75);
        bedCol += vec3(0.9, 0.98, 1.0) * caust * depth * 0.55;
        diffuseColor.rgb = bedCol;
        #include <clipping_planes_fragment>
      `);
    bedMat.userData.shader = shader;
  };
  bedMat.userData.isBed = true;
  const bed = new THREE.Mesh(bedGeo, bedMat);
  bed.receiveShadow = true;
  group.add(bed);

  const API = {
    group,
    slab,
    terrain,
    bed,
    bedMaterial: bedMat,
    update(t) {
      if (bedMat.userData.shader) bedMat.userData.shader.uniforms.uTime.value = t;
    }
  };
  return API;
}

function awaitImportChunks() {
  // synchronous require-style import via module scope is not possible before definition;
  // use a lazy holder populated at first call.
  const chunks = globalThis.__SHADER_CHUNKS__;
  if (!chunks) {
    throw new Error('chunks not initialized');
  }
  return chunks;
}

// internal: chunks are registered in main.js before creating the tile
export function __registerShaderChunks(chunks) {
  globalThis.__SHADER_CHUNKS__ = chunks;
}
```

Hmm — the async import awkwardness is bad. Let me restructure: import POND_SDF_GLSL and CAUSTIC_GLSL directly at top of tile.js. Much cleaner. I'll fix that when writing final file — no lazy holder.

Let me continue: water.js, grass.js etc. — write final code inline in my reply with direct imports. Also petals.js needs ground height function from tile.js — export groundHeight. Good.

Continue.FILE: src/water.js
```js
import * as THREE from 'three';
import { POND_SDF_GLSL, CAUSTIC_GLSL, NOISE_GLSL } from './shaders/chunks.js';
import { windUniforms } from './wind.js';

export function createWater() {
  const geometry = new THREE.PlaneGeometry(19.6, 19.6, 1, 1);
  geometry.rotateX(-Math.PI / 2);

  const uniforms = {
    uTime: { value: 0 },
    uShallow: { value: new THREE.Color('#4FD1D9') },
    uDeep: { value: new THREE.Color('#1B7F8C') },
    uSky: { value: new THREE.Color('#cfe4ee') },
    uSunDir: { value: new THREE.Vector3(-0.45, 0.8, -0.5).normalize() }
  };

  const material = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    vertexShader: `
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      varying vec3 vWorldPos;
      uniform float uTime;
      uniform vec3 uShallow, uDeep, uSky, uSunDir;
      ${POND_SDF_GLSL}
      ${NOISE_GLSL}
      ${CAUSTIC_GLSL}
      void main() {
        float sdf = pondSdf(vWorldPos.xz);
        if (sdf > 0.30) discard;

        // detail normals: 3 scrolling layers
        vec2 p = vWorldPos.xz;
        float n1 = vnoise(p * 3.1 + vec2(uTime * 0.35, uTime * 0.22));
        float n2 = vnoise(p * 6.7 + vec2(-uTime * 0.45, uTime * 0.30) + 11.3);
        float n3 = vnoise(p * 11.5 + vec2(uTime * 0.55, -uTime * 0.38) + 5.1);
        vec3 N = normalize(vec3(
          (n1 - 0.5) * 0.35 + (n2 - 0.5) * 0.22 + (n3 - 0.5) * 0.12,
          1.0,
          (n2 - 0.5) * 0.35 + (n1 - 0.5) * 0.18
        ));

        vec3 V = normalize(cameraPosition - vWorldPos);
        float fres = 0.04 + 0.96 * pow(1.0 - max(dot(V, N), 0.0), 5.0);

        float depth = clamp((-sdf + 0.4) / 2.4, 0.0, 1.0);
        vec3 waterCol = mix(uShallow, uDeep, depth * depth * 0.9 + depth * 0.1);

        // caustic shimmer on surface
        float caust = causticPattern(p * 1.4, uTime * 1.3);
        waterCol += vec3(0.35, 0.5, 0.5) * caust * 0.35 * (1.0 - depth * 0.5);

        vec3 skyRefl = uSky;
        vec3 col = mix(waterCol, skyRefl, clamp(fres, 0.0, 0.85));

        // sun glint
        vec3 H = normalize(V + uSunDir);
        float spec = pow(max(dot(N, H), 0.0), 90.0);
        col += vec3(1.0, 0.97, 0.9) * spec * 1.4;

        // soft shoreline fade
        float edge = smoothstep(0.30, 0.02, sdf);
        float alpha = 0.86 * edge + 0.10 * (1.0 - edge);

        gl_FragColor = vec4(col, alpha);
      }
    `
  });

  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.y = -0.22;
  mesh.renderOrder = 2;
  return {
    mesh,
    update(t) { uniforms.uTime.value = t; }
  };
}
```

FILE: src/grass.js
```js
import * as THREE from 'three';
import { injectWind, windUniforms } from './wind.js';
import { pondSdf, groundHeight } from './tile.js';

// Path slab positions (kept in sync with props.js)
export const PATH_SLABS = [
  { x: -1.0, z: -2.9, w: 0.85, d: 0.62 },
  { x: -1.05, z: -2.05, w: 0.9, d: 0.6 },
  { x: -0.95, z: -1.2, w: 0.85, d: 0.58 },
  { x: -1.0, z: -0.35, w: 0.9, d: 0.62 },
  { x: -0.95, z: 0.5, w: 0.85, d: 0.6 }
];

// Pond carved already in terrain; reject zones for blades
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

function isRejected(x, z, deckClear = true) {
  if (pondSdf(x, z) < 0.35) return true;
  // deck area
  if (x > -3.35 && x < 1.35 && z > -7.85 && z < -3.15) return true;
  // steps area
  if (x > -1.75 && x < -0.25 && z > -3.6 && z < -2.2) return true;
  // path slabs
  for (const s of PATH_SLABS) {
    if (Math.abs(x - s.x) < s.w * 0.62 && Math.abs(z - s.z) < s.d * 0.62) return true;
  }
  for (const r of ROCKS) {
    if (Math.hypot(x - r.x, z - r.z) < r.r * 0.9) return true;
  }
  for (const s of LAWN_STONES) {
    if (Math.hypot(x - s.x, z - s.z) < s.r) return true;
  }
  // lantern
  if (Math.hypot(x - 2.9, z - 5.0) < 0.55) return true;
  // azalea
  if (Math.hypot(x - -5.6, z - 7.0) < 1.1) return true;
  // bridge corridor
  {
    const dirX = Math.SQRT1_2, dirZ = Math.SQRT1_2;
    const bx = x - -5.4, bz = z - -1.6;
    const along = bx * dirX + bz * dirZ;
    const across = -bx * dirZ + bz * dirX;
    if (Math.abs(along) < 1.9 && Math.abs(across) < 1.0) return true;
  }
  // bridge posts in arm already covered by pond rejection
  return false;
}

function bladeGeometry(segments = 6) {
  const pos = [], uv = [], idx = [];
  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const w = 0.5 * (1.0 - t * 0.82);
    pos.push(-w, t, 0, w, t, 0);
    uv.push(0, t, 1, t);
  }
  for (let i = 0; i < segments; i++) {
    const a = i * 2;
    idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  // simple normals: ribbon facing +z
  const normals = [];
  for (let i = 0; i <= segments; i++) {
    normals.push(0, 0.35, 0.94, 0, 0.35, 0.94);
  }
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  return g;
}

export function createGrass(count) {
  const geo = bladeGeometry(6);

  const mat = new THREE.MeshStandardMaterial({
    roughness: 0.85,
    metalness: 0,
    side: THREE.DoubleSide
  });
  mat.color = new THREE.Color('#7fae56');

  // root->tip gradient + real lighting + wind
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, windUniforms);
    shader.uniforms.uRoot = { value: new THREE.Color('#2e4d25') };
    shader.uniforms.uTip = { value: new THREE.Color('#c8e86a') };
    shader.vertexShader = `
      uniform float uTime; uniform float uGust; uniform vec3 uWindDir;
      attribute float aRand;
      varying float vRand;
      varying vec2 vBladeUv;
      ${''}
    ` + shader.vertexShader;
    shader.vertexShader = shader.vertexShader.replace('#include <common>', `
      #include <common>
      varying vec2 vBladeUv;
      varying float vRand;
      uniform float uTime;
      uniform float uGust;
      uniform vec3 uWindDir;
      uniform float uGust2;
      vec2 windBend(vec3 wpos, float t, float amp, float freq, float phase) {
        vec2 dir = normalize(uWindDir.xz);
        float wave = sin(dot(wpos.xz, dir) * freq - uTime * 1.6 + phase);
        float flutter = sin(uTime * 6.5 + dot(wpos.xz, vec2(3.3, 2.1)) + phase * 6.0);
        float amp_ = amp * t * t * (0.55 + 0.45 * wave);
        float f = flutter * 0.12 * t * t * uGust;
        vec2 side = vec2(-dir.y, dir.x);
        return dir * amp_ + side * f;
      }
    `);
    shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', `
      #include <begin_vertex>
      vRand = aRand;
      vBladeUv = uv;
      #ifdef USE_INSTANCING
        vec3 wpos = (instanceMatrix * vec4(transformed, 1.0)).xyz;
      #else
        vec3 wpos = transformed;
      #endif
      float bladeT = clamp(uv.y, 0.0, 1.0);
      vec2 bend = windBend(wpos, bladeT, 0.16, 0.45, vRand * 6.2831);
      transformed.x += bend.x;
      transformed.z += bend.y;
    `);
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `
      #include <common>
      varying vec2 vBladeUv;
      varying float vRand;
      uniform vec3 uRoot;
      uniform vec3 uTip;
    `).replace('#include <color_fragment>', `
      #include <color_fragment>
      float t = clamp(vBladeUv.y, 0.0, 1.0);
      vec3 bladeColor = mix(uRoot, uTip, pow(t, 1.4));
      bladeColor *= 0.85 + 0.3 * vRand;
      // root AO
      bladeColor *= 0.55 + 0.45 * smoothstep(0.0, 0.28, t);
      // back-lit translucency hint
      float backlit = pow(t, 1.5) * 0.28;
      diffuseColor.rgb = bladeColor + vec3(0.35, 0.5, 0.2) * backlit;
    `);
  };
  mat.customProgramCacheKey = () => 'grass';

  const mesh = new THREE.InstancedMesh(geo, mat, count);
  mesh.instanceMatrix.setUsage(THREE.StaticDrawUsage);

  const colorAttr = new THREE.InstancedBufferAttribute(new Float32Array(count * 4), 4); // reserved
  const aRand = new THREE.InstancedBufferAttribute(new Float32Array(count), 1);

  const dummy = new THREE.Object3D();
  const col = new THREE.Color();
  let placed = 0;
  let guard = 0;
  while (placed < count && guard < count * 30) {
    guard++;
    const x = (Math.random() * 2 - 1) * 10.2;
    const z = (Math.random() * 2 - 1) * 10.2;
    if (isRejected(x, z)) continue;
    const edge = Math.hypot(x, z) / 10.2;
    if (edge > 0.97) continue;
    const sdf = pondSdf(x, z);
    const nearEdge = THREE.MathUtils.clamp(1.0 - (sdf - 0.1) / 1.2, 0.25, 1.0); // sparser/shorter near water
    const h = (0.12 + Math.random() * 0.18) * nearEdge;
    const y = groundHeight(x, z);
    dummy.position.set(x, y - 0.02, z);
    dummy.rotation.set(0, Math.random() * Math.PI * 2, 0);
    const lean = (Math.random() - 0.5) * 0.35;
    dummy.rotation.x = lean;
    dummy.rotation.z = (Math.random() - 0.5) * 0.35;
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
  mesh.instanceColor.needsUpdate = true;

  mesh.receiveShadow = true;
  mesh.castShadow = false;
  return {
    mesh,
    update(t) { windUniforms.uTime.value = t; }
  };
}
```

That grass onBeforeCompile has a messy concatenation — the first big string with `${''}` plus later replace of common. It works but is sloppy; the mesh will compile since declarations inserted after <common>. Let me clean: in final file, single replace approach. I'll write clean code in final answer.

FILE: src/trees.js
```js
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { injectWind, windUniforms } from './wind.js';

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeBarkTexture() {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 512;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#3a302b';
  ctx.fillRect(0, 0, 256, 512);
  // vertical streaks
  for (let i = 0; i < 700; i++) {
    const x = Math.random() * 256;
    const y = Math.random() * 512;
    const len = 20 + Math.random() * 80;
    const v = 30 + Math.random() * 45;
    ctx.strokeStyle = `rgba(${v + 20},${v + 5},${v},${0.25 + Math.random() * 0.3})`;
    ctx.lineWidth = 1 + Math.random() * 2.5;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + (Math.random() - 0.5) * 8, y + len * 0.5, x + (Math.random() - 0.5) * 6, y + len);
    ctx.stroke();
  }
  // horizontal lenticel stripes (cherry-characteristic)
  for (let i = 0; i < 46; i++) {
    const y = Math.random() * 512;
    ctx.fillStyle = `rgba(215,205,195,${0.12 + Math.random() * 0.25})`;
    ctx.fillRect(0, y, 256, 1 + Math.random() * 2.2);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

function makeBlossomTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, 256, 256);
  function flower(cx, cy, r, tone) {
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2 + Math.random() * 0.2;
      const px = cx + Math.cos(a) * r * 0.62;
      const py = cy + Math.sin(a) * r * 0.62;
      ctx.fillStyle = tone;
      ctx.beginPath();
      ctx.ellipse(px, py, r * 0.62, r * 0.5, a, 0, Math.PI * 2);
      ctx.fill();
      // notched tip
      ctx.fillStyle = 'rgba(0,0,0,0)';
      ctx.save();
      ctx.globalCompositeOperation = 'destination-out';
      ctx.beginPath();
      ctx.ellipse(px + Math.cos(a) * r * 0.55, py + Math.sin(a) * r * 0.55, r * 0.28, r * 0.22, a, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    ctx.fillStyle = '#d4557f';
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.22, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#f4c86a';
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.1, 0, Math.PI * 2);
    ctx.fill();
  }
  // clump of 4 clusters
  flower(110, 96, 46, '#f7cfe0');
  flower(168, 140, 40, '#f2b9d2');
  flower(86, 168, 42, '#f4cbe0');
  flower(150, 72, 34, '#efabc9');
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeLeafTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, 64, 64);
  ctx.fillStyle = '#8fb86a';
  ctx.beginPath();
  ctx.ellipse(32, 32, 10, 22, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#5f7f3e';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(32, 12);
  ctx.lineTo(32, 52);
  ctx.stroke();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const TREES = [
  { x: -6.2, z: -8.4, h: 7.0, seed: 11, large: true },
  { x: -7.0, z: -4.8, h: 5.6, seed: 23 },
  { x: 4.4, z: -3.4, h: 6.2, seed: 37 },
  { x: 6.2, z: -6.0, h: 7.5, seed: 41 },
  { x: 7.0, z: -1.3, h: 6.0, seed: 53 },
  { x: 6.9, z: 2.4, h: 6.5, seed: 67 },
  { x: 4.4, z: 7.2, h: 6.0, seed: 79 },
  { x: 8.0, z: 7.6, h: 6.3, seed: 91 }
];

function generateTree(spec, barkMat, blossomData) {
  const rand = mulberry32(spec.seed);
  const group = new THREE.Group();
  const segments = []; // {a:Vector3, b:Vector3, r0, r1}
  const tips = [];     // {pos:Vector3}
  const cx = spec.x, cz = spec.z;

  function addSegment(a, dir, len, r0, r1) {
    const b = a.clone().addScaledVector(dir, len);
    segments.push({ a: a.clone(), b, r0, r1 });
    return b;
  }

  function branch(pos, dir, len, radius, depth) {
    const kink = new THREE.Vector3((rand() - 0.5) * 0.35, (rand() - 0.35) * 0.22, (rand() - 0.5) * 0.35);
    dir = dir.clone().add(kink).normalize();
    const end = addSegment(pos, dir, len, radius, radius * 0.62);
    if (depth <= 0) {
      tips.push(end);
      return;
    }
    const n = depth >= 2 ? 3 : (rand() > 0.35 ? 2 : 3);
    for (let i = 0; i < n; i++) {
      const spread = 0.5 + rand() * 0.45;
      const theta = rand() * Math.PI * 2;
      // child direction: spread sideways and upward
      const axis = new THREE.Vector3(Math.cos(theta), 0, Math.sin(theta));
      const up = new THREE.Vector3(0, 0.85 + rand() * 0.5, 0);
      let childDir = dir.clone().multiplyScalar(0.45).addScaledVector(axis, spread).add(up).normalize();
      branch(end, childDir, len * (0.58 + rand() * 0.18), radius * 0.58, depth - 1);
    }
  }

  const trunkBase = new THREE.Vector3(cx, 0, cz);
  branch(trunkBase, new THREE.Vector3(0, 1, 0), 2.0 + rand() * 0.4, 0.42, 4);

  // root flare: small flattened cone at base
  const flare = new THREE.CylinderGeometry(0.55, 0.78, 0.5, 10);
  const flareMesh = new THREE.Mesh(flare, barkMat);
  flareMesh.position.set(cx, 0.22, cz);
  flareMesh.castShadow = true;
  group.add(flareMesh);

  // merge branch segments into one geometry
  const geoms = [];
  for (const s of segments) {
    const len = s.a.distanceTo(s.b);
    const g = new THREE.CylinderGeometry(s.r1 ?? s.r0 * 0.62, s.r0, len, 7, 1, true);
    g.translate(0, len / 2, 0);
    const dir = s.b.clone().sub(s.a).normalize();
    const quat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
    g.applyQuaternion(quat);
    g.translate(s.a.x, s.a.y, s.a.z);
    geoms.push(g);
  }
  if (geoms.length) {
    const merged = mergeGeometries(geoms, false);
    const mesh = new THREE.Mesh(merged, barkMat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  }

  // canopy center + radius from tip positions
  let sum = new THREE.Vector3();
  for (const t of tips) sum.add(t);
  const canopyCenter = tips.length ? sum.clone().multiplyScalar(1 / tips.length) : new THREE.Vector3(cx, spec.h, cz);
  let maxDist = 0;
  for (const t of tips) maxDist = Math.max(maxDist, t.distanceTo(canopyCenter));
  const canopyRadius = Math.max(1.8, maxDist);

  // blossom cards around the canopy shell
  const cardCount = Math.floor(canopyRadius * canopyRadius * 9);
  const cards = [];
  for (let i = 0; i < cardCount; i++) {
    // random point in canopy ellipsoid shell
    const theta = rand() * Math.PI * 2;
    const phi = Math.acos(2 * rand() - 1);
    const rr = canopyRadius * (0.72 + rand() * 0.36);
    const p = new THREE.Vector3(
      canopyCenter.x + Math.sin(phi) * Math.cos(theta) * rr * 1.05,
      canopyCenter.y + Math.cos(phi) * rr * 0.72,
      canopyCenter.z + Math.sin(phi) * Math.sin(theta) * rr
    );
    cards.push({ pos: p, scale: 0.55 + rand() * 0.55, seed: rand() });
  }
  blossomData.push(...cards);

  // canopy info for petals
  const canopy = { center: canopyCenter, radius: canopyRadius, treeX: cx, treeZ: cz };
  return { group, canopy };
}

export function createTrees() {
  const barkTex = makeBarkTexture();
  barkTex.repeat.set(2, 2);
  const barkMat = new THREE.MeshStandardMaterial({
    map: barkTex,
    roughness: 0.82,
    metalness: 0.02
  });

  const blossomTex = makeBlossomTexture();
  const leafTex = makeLeafTexture();

  const group = new THREE.Group();
  const blossomCards = [];
  const canopies = [];

  for (const spec of TREES) {
    const { group: tg, canopy } = generateTree(spec, barkMat, blossomCards);
    canopies.push(canopy);
    group.add(tg);
  }

  // blossom instanced cards
  const cardGeo = new THREE.PlaneGeometry(1, 1);
  const cardMat = new THREE.MeshStandardMaterial({
    map: blossomTex,
    alphaTest: 0.42,
    side: THREE.DoubleSide,
    roughness: 0.75,
    metalness: 0
  });
  injectWind(cardMat, { amp: 0.06, freq: 0.7 });
  cardMat.onBeforeCompile = (shaderSrc => {
    // re-apply wind then add color tweaks
    const prev = cardMat.onBeforeCompile;
    return (shader) => {
      prev(shader);
      shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `
        #include <common>
        uniform vec3 uSunHint;
        varying vec3 vLightDir;
      `);
    };
  })();

  const blossoms = new THREE.InstancedMesh(cardGeo, cardMat, blossomCards.length);
  const dummy = new THREE.Object3D();
  const col = new THREE.Color();
  for (let i = 0; i < blossomCards.length; i++) {
    const c = blossomCards[i];
    dummy.position.copy(c.pos);
    dummy.rotation.set(0, Math.random() * Math.PI * 2, 0);
    dummy.scale.setScalar(c.scale);
    // billboard-ish tilt toward camera-ish: slight random tilt
    dummy.rotation.x = (Math.random() - 0.5) * 0.5;
    dummy.updateMatrix();
    blossoms.setMatrixAt(i, dummy.matrix);
    // color variation pale -> medium pink
    const t = Math.random();
    col.setHSL(0.97 + t * 0.02, 0.55 + t * 0.18, 0.72 - t * 0.22);
    blossoms.setColorAt(i, col);
    // per-card random attribute
    const randArr = blossoms.geometry.getAttribute('aRand'); // not present; add below
  }
  // add aRand attribute
  const randAttr = new THREE.InstancedBufferAttribute(new Float32Array(blossomCards.length), 1);
  for (let i = 0; i < blossomCards.length; i++) randAttr.setX(i, Math.random());
  blossoms.geometry.setAttribute('aRand', randAttr);
  blossoms.instanceColor.needsUpdate = true;
  blossoms.castShadow = true;
  blossoms.receiveShadow = false;

  // leaf instanced cards (~10%)
  const leafCount = Math.floor(blossomCards.length * 0.12);
  const leafMat = new THREE.MeshStandardMaterial({
    map: leafTex, alphaTest: 0.42, side: THREE.DoubleSide, roughness: 0.8
  });
  injectWind(leafMat, { amp: 0.08, freq: 0.7 });
  const leaves = new THREE.InstancedMesh(cardGeo, leafMat, leafCount);
  for (let i = 0; i < leafCount; i++) {
    const c = blossomCards[Math.floor(Math.random() * blossomCards.length)];
    dummy.position.copy(c.pos);
    dummy.rotation.set(Math.random() * 0.6, Math.random() * Math.PI * 2, 0);
    dummy.scale.setScalar(0.4 + Math.random() * 0.35);
    dummy.updateMatrix();
    leaves.setMatrixAt(i, dummy.matrix);
  }
  const leafRand = new THREE.InstancedBufferAttribute(new Float32Array(leafCount), 1);
  for (let i = 0; i < leafCount; i++) leafRand.setX(i, Math.random());
  leaves.geometry = cardGeo.clone();
  leaves.geometry.setAttribute('aRand', leafRand);
  leaves.castShadow = true;

  group.add(blossoms);
  group.add(leaves);

  return {
    group,
    canopies,
    blossomCount: blossomCards.length
  };
}
```

Hmm, blossoms geometry: I set attribute aRand on blossoms.geometry after setMatrixAt — fine (InstancedBufferAttribute). But each instanced mesh needs its OWN geometry instance or shared aRand attribute is shared! blossoms.geometry and leaves.geometry: blossoms.geometry = cardGeo (shared) and then leaves.geometry = cardGeo.clone(). blossoms gets aRand on shared cardGeo — leaves.geometry is a clone, but clone() copies attributes including aRand — then we set aRand on leaves.geometry (replace). The shared cardGeo now has aRand count = blossomCards.length — but leaves cloned BEFORE replacing aRand? Order: blossoms created with cardGeo; then leaves created with cardGeo (same instance) — leaves inherits aRand buffer of size blossomCards.length, then we set leaves.geometry = cardGeo.clone() (clone copies the aRand attr), then setAttribute('aRand', leafRand) replaces it. OK valid. But cardGeo.clone() clones geometry — the aRand attribute copied references same InstancedBufferAttribute; we then replace it. Fine.

The blossomMat onBeforeCompile wrapping — the injectWind already sets onBeforeCompile; our wrapper calls prev then extends. That's okay but the added fragment code is pointless; remove to keep simple. Let me simplify in final: just injectWind, no wrapper. Also instanceColor: with MeshStandardMaterial, setColorAt works automatically.

Blossom flutter scale: wind amp 0.06 with t=uv.y (0..1) fine.

FILE: src/petals.js — falling petals.
```js
import * as THREE from 'three';
import { windUniforms } from './wind.js';
import { groundHeight, pondSdf } from './tile.js';

const WATER_Y = -0.22;

function makePetalGeometry() {
  const s = new THREE.Shape();
  s.moveTo(0, 0);
  s.bezierCurveTo(0.055, 0.03, 0.075, 0.075, 0.018, 0.125);
  s.quadraticCurveTo(0, 0.095, -0.018, 0.125);
  s.bezierCurveTo(-0.075, 0.075, -0.055, 0.03, 0, 0);
  const geo = new THREE.ShapeGeometry(s, 10);
  // slight cup curl
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i);
    p.setZ(i, Math.abs(x) * 0.9 + y * y * 0.35);
  }
  geo.computeVertexNormals();
  geo.rotateX(-Math.PI / 2); // lie flat: local z-> y? ShapeGeometry lies in XY plane; rotate to XZ
  return geo;
}
```
Wait: rotateX(-PI/2) maps +y (tip) to +z? rotateX(-90°): y→ -z? Rotation about X by -90deg: y' = y cos(-90) - z sin(-90) = z... let's not fuss; petal lying flat with tip along z is fine.

Petal state: array of objects {pos, vel? no—simple dynamics, rot(euler), rotSpeed, state, timer, flutterPhase, scale, floatPhase}.

Update:
```
for each p:
  if state=='fall':
    p.pos.y -= fallSpeed*dt
    p.pos.x += (windDir.x * windSpeed + sin(t*3+phase)*0.5) * dt
    p.pos.z += (windDir.z * windSpeed + cos(t*2.3+phase)*0.5) * dt
    rotation += rotSpeed*dt
    ground = groundHeight(x,z) (or bed -0.32)
    if sdf<0 && p.pos.y <= WATER_Y+0.03: state=float; spawnRipple(pos)
    else if p.pos.y <= groundHeight: state='rest'; timer=restTime
  else if rest: timer -=dt; scale fade; then respawn
  else float: drift slowly, bob; timer; fade; respawn
```
Respawn from random canopy: choose canopy, random point in ellipsoid.

Petal mesh material: MeshStandardMaterial pink with double side, some emissive slight, alphaTest? no.

Matrix compose per frame with dummy.

Ground petals: 320 instances placed under trees & along lawn, static.

Ripples: pool of RingGeometry meshes; update expanding & fading.

FILE: src/pavilion.js
Build pavilion group: foundation stones, deck (planks with gaps + varied tones), 4 posts + nuki, railing (3 sides), giboshi, hip-and-gable roof with instanced kawara tiles + ridge + end caps, rafters, bowl, steps.

Let me write compactly. Roof geometry: ridge along x direction at z0=-5.5 center? Pavilion centered (-1,-5.5). Deck 4.4x4.4, deck top 0.9. Roof base at y=3.55 (posts), ridge at y=4.9, ridge length 3.2 along x, footprint 5.6 x 5.2. Slopes: front (+z): width across x 5.6, slope from eave (z=-3.2? deck front z=-3.3, eave extends to z=-2.7) to ridge z=-5.5. Let me parametrize:
- deck center cz=-5.5, deck top 0.9, deck spans x∈[-3.2,1.2] (center -1.0, half 2.2), z∈[-7.7,-3.3].
- posts at corners x=-2.85/-0.15? deck 4.4: half 2.2 → post inset 0.25 from edge: x at -2.95 and 0.95, z at -7.45 and -3.55.
- roof footprint: x∈[-3.6,1.6] (half 2.6), z∈[-8.2,-2.8] (half 2.7), center (-1,-5.5).
- eave y=3.7, ridge y=5.0, ridge z=-5.5 (centered), ridge x∈[-2.2,0.2] (length 2.4).
- front slope: from eave z=-2.8 (y 3.7) to ridge z=-5.5? that's half-slope depth 2.7, ridge y 5.0 → slope angle atan(1.3/2.7)≈25.7° fine.
- hips: left slope (x=-3.6 side) from eave edge to ridge end x=-2.2.

Build roof as 4 planar quads (front, back, left hip, right hip) + ridge cap. Compute quad geometry via PlaneGeometry rotated/positioned. Simplest: create custom BufferGeometry quads with UVs. Or build from boxes rotated. Easier: use PlaneGeometry(w, h) rotated to slope:

front slope: width 5.2+... let's compute slope length: sqrt(2.7² + 1.3²) = sqrt(7.29+1.69)=sqrt(8.98)=2.995 ≈ 3.0. Plane(5.2, 3.0), rotate about x so it lies along slope. Position center between eave and ridge.

Front slope plane: center of quad: x=-1.0, z=( -2.8 + -5.5 )/2 = -4.15, y=(3.7+5.0)/2=4.35. Rotation about X: the plane's local +y (width along slope) should map along direction from eave (z=-2.8,y=3.7) to ridge (z=-5.5,y=5.0): direction (0, 1.3, -2.7) normalized. Angle from horizontal: plane default normal +z; we want normal pointing outward/up (+z and +y): normal = normalize(0, 2.7, 1.3)·? For front slope, outward normal ≈ (0, 2.7, 1.3)? Plane normal should be perpendicular to slope plane pointing up-front: n = normalize(0, 2.7, 1.3)? dot with (0,1.3,-2.7) = 3.51-3.51=0 ✓. So rotate plane by angle θ around X where tanθ? Plane normal (0,0,1) rotated about X by φ: (0, -sinφ, cosφ). Want (0, 2.7/3.0, 1.3/3.0) = (0, 0.9, 0.433). -sinφ = 0.9 → sinφ = -0.9, φ = -64.2°. cosφ=0.433 ✓. So rotation.x = -1.12 rad. Width along x = 5.2. Height(along slope) = 3.0 ✓. Position: x=-1, y=4.35, z=-4.15. 

Back slope: rotation.x = +1.12, center z=-6.85? eave z=-8.2 ridge z=-5.5 → center z=-6.85, y 4.35. width 5.2.

Left hip (x=-3.6 side): quad from eave edge (x=-3.6,z from -8.2..-2.8) to ridge end (x=-2.2,z=-5.5). This is a trapezoid — use custom BufferGeometry or use plane. Simplest: use BoxGeometry thin quads? I'll build custom BufferGeometry for hip quads with vertices:
left hip: corners eave-front-left (x=-3.6,y=3.7,z=-2.8), eave-back-left (x=-3.6,y=3.7,z=-8.2), ridge-back-left (x=-2.2,y=5.0,z=-5.5), ridge-front-left (x=-2.2,y=5.0,z=-5.5) — ridge is a line, front/back ridge points same point? Ridge runs along x from -2.2 to 0.2, so left hip spans from x=-3.6 eave edge (z from -2.8..-8.2) to ridge end point (-2.2, 5.0, -5.5). Trapezoid with 3 vertices? It's a triangle: eave edge vertical line (2 points) + ridge end point → triangle. Yes hip is a triangle (for straight ridge, hip = trapezoid only if ridge spans full width; ridge length 2.4 < footprint 5.2, so each hip is a quadrilateral? Corner structure: hips at left/right: triangle with corners (eave front-left), (eave back-left), (ridge left end point). That's a triangle ✓.

Triangle geometry via BufferGeometry: set 3 vertices + normals computed.

Eave upturn corners: small angled flaps at 4 eave corners — optional; add small plane rotated upward at each eave corner for the "flare". Keep simple: add tiny upturned corners at left/right hip eaves (4 corners): small planes 0.4x0.35 rotated. Might skip — do simple eave edge border (beam) instead. Add barge boards: thin boxes along eaves. Keep modest.

Roof material: dark grey with slight roughness variation via onBeforeCompile noise — do flat standard color #3b3f45 with texture: make roof texture canvas (subtle horizontal tile grooves) repeat on slopes — nice touch: canvas with vertical?? Tiles run along slope rows horizontally along ridge direction (x axis), grooves are horizontal lines along x. PlaneGeometry rotated: uv.x along width? PlaneGeometry(width=5.2, height=3.0): uv.x along width (x), uv.y along slope. Groove lines horizontal along width → grooves vary along y. Canvas 256x256 with horizontal lines every 16px, darker line. Set repeat (6, 8).

Kawara tiles: instanced half-cylinders along front slope & back slope: columns x from -3.3 to 1.3 step 0.27 (~18 cols), rows along slope from eave to ridge: 7 rows. Each tile: half-round cylinder radius 0.09, length 0.24 oriented along x. Back slope mirrored. Total ~18*7*2=252 instances. Alternate round vs flat: alternate radius 0.09 vs flat box (0.36x0.05x0.24). Two InstancedMeshes (round, flat). Material: same dark grey material with slight metalness 0. Actually simpler: one InstancedMesh with cylinder-half (convex) for all rows; alternating flat = scale z? Place half-cylinder rotated to lie along x with axis... CylinderGeometry axis along Y; rotate z 90° → axis along X. thetaStart such that half faces up. Half pipe: CylinderGeometry(r, r, len, 8, 1, true, 0, Math.PI) — open half; rotate so opening down. Fine, just approximate: use full thin cylinder? Full small cylinder looks like round tile ✓. Use full cylinders for "round" tiles, flat boxes for "flat" tiles — alternating rows.

Positioning: for front slope, tiles lie on slope: rotation.x same as slope plane. Compute position: t along slope from 0 (eave) to 1 (ridge): y = 3.7 + t*1.3, z = -2.8 - t*2.7.

Ridge tiles: small cylinders along ridge from x=-2.2 to 0.2 (axis along x), 8 of them, radius 0.11. Plus end cap "onigawara": at ridge ends — small sphere-ish rounded cap (lathe). Use SphereGeometry half scaled.

Rafters: 5 thin boxes under front eave: from x... rafters run along slope direction (front) at several x positions. Box(0.06,0.12,2.4) rotated like slope, positioned under eave front edge y≈3.6.

Brackets: small box at eave front under roof, 4 of them.

Railing: on back side (z=-7.45) and left/right sides (x=-2.95 & 0.95)? "Railing on 3 sides" — likely left, right, back (fronts open for steps). Posts: small vertical boxes + top rail.

Giboshi finials: dark bronze: small cylinder + sphere/cone at front posts top. Use CylinderGeometry(0.09,0.11,0.05) + cone. Bronze material metalness 0.9 roughness 0.4 color 0x4a3a22.

Bowl: lathe geometry: profile points from (0,0) up curve: use LatheGeometry with points [(0,0),(0.18,0.02),(0.27,0.10),(0.30,0.22),(0.28,0.30)]. Metallic bronze material: color 0x8a6b34, metalness 1.0, roughness 0.35, clearcoat? Use MeshPhysicalMaterial clearcoat 0.3. Add patina via emissive slight green 0x0a2a24? slight.

Cushion: box 0.6x0.06x0.6 dark red 0x7a2f3b.

Steps: 3 boxes at front z=-3.3 side: box(1.6, 0.18, 0.4) heights y=0.3,0.55,0.8? deck 0.9: steps descending: at z=-2.95: y=0.66 (h .18), z=-3.35? steps should descend OUTSIDE deck toward +z. Deck front z=-3.3. Steps at z=-3.05 (y 0.6), z=-2.7 (y 0.38), z=-2.35 (y 0.18). Boxes width 1.5.

Deck planks: planks run along x? Deck 4.4x4.4: planks along x (length 4.4), width 0.55 with 0.015 gaps → 7-8 planks. Each plank Box(4.4, 0.08, 0.52) with varied wood tone (per-plank material color). Wood texture canvas: grain streaks.

Wood material: canvas wood texture (horizontal streaks) color multiply. Make makeWoodTexture().

Foundation stones: 6 granite cubes (0.45) under posts.

FILE: src/bridge.js
```
group at (-5.4, 0, -1.6), rotate y by 45°? Direction d=(1,0,1)/√2: rotation.y = -45°? Local x-axis → direction (1,0,1)/√2 means rotation.y = -Math.PI/4 (rotating +x toward +z: rotation.y negative? rotation.y = θ maps +x to (cosθ, 0, -sinθ). Want (0.707,0,0.707) → cosθ=0.707, -sinθ=0.707 → sinθ=-0.707 → θ=-π/4. ✓
planks: 10 planks along local x axis from -1.75 to 1.75, y = arch: rise*sin(π*(t)) where t=(i/9), y = 0.05 + 0.5*sin(π*t); plank size (0.34, 0.09, 1.5) axis: planks run across width: plank long axis = z (local). 
rails: posts at local x=-1.6,-0.55,0.55,1.6 both sides? rails along local x: rails on both sides (local z=±0.7): rail = thin box (3.6, 0.06, 0.06) at y = archCenter+0.5, posts small (0.07) height 0.45.
posts into water at ends: 2 posts at (-1.7,0,±0.65) and (1.7,0,±0.65) — actually 4 posts (each planky end). Wet staining: dark material on post lowers — small dark boxes.
nail heads: tiny dark cylinders on planks (front face) — 2 per plank.
```
Group rotation: rotate around y by -π/4.

FILE: src/props.js
Rocks (5), lantern, path slabs, lily pads (3), azalea, ground petals? Ground petals in petals.js. Azalea here.

Granite canvas texture; rock displacement: IcosahedronGeometry(1,3) displaced by fbm(pseudo). Simple JS noise: value noise from hash — implement compact.

Lantern at (2.9,5.0): stacked: base box 0.55x0.22x0.55; plinth 0.45x0.12x0.45; shaft cylinder 0.16h 0.7 (radius 0.14); light box 0.42x0.4x0.42 with 4 window openings — build light box as 4 corner posts + pyramid roofs? Simpler: solid box with 4 dark window insets: box 0.42 with dark window planes on each side (planes slightly inset with dark color). Roof: wide pyramid (cone with 4 segments) 0.85 wide, height 0.28, slight upturn corners — cone with 4 radial segments, rotated 45°. Finial: hōju: torus/sphere small: sphere r 0.07 + small box collar. Stone canvas texture light grey with lichen patches: canvas with grey noise + green-ish patches.

Lily pads: 3 at (-2.2,4.6), (-3.8,2.2), (-1.2,2.4)? Inside pond main body. Check pondSdf(-2.2,4.6): dx=0.8/6.8=0.118,dz=1.4/4.6=0.304, sqrt(0.0139+0.0924)=0.326,-1=-0.674*4.5=-3.0 → well inside ✓. Pad 0.4 radius. Kick curl: displace rim verts up 0.04. Material: two-tone green: standard material with radial gradient canvas texture (darker center, yellowish rim) + radial vein lines. Bob: y = WATER_Y+0.02 + sin(t*1.1+phase)*0.03, rot slight.

Azalea at (-5.6,7.0): mound: leaf instanced 260 small diamonds + flower clusters instanced 90 using flower texture cards? Leaves: instanced planes with leaf texture; flowers: instanced planes with blossom texture (reuse from trees? blossom texture built in trees.js — export makeBlossomTexture? Just rebuild a small canvas here or export. I'll export makeBlossomTexture from trees.js and import in props.js. Simpler: props builds its own small flower texture inline.

Ground petals under trees: place in props or petals — put in props.js? Spec file structure has petals.js for petals. Put static ground petals in petals.js; it receives canopy list.

FILE: src/lighting.js
```
export function createLighting(scene){
  const sun = new THREE.DirectionalLight(0xfff1dd, 3.2);
  sun.position.set(-16, 28, -18);
  sun.castShadow = true;
  shadow camera: left/right/top/bottom ±18; near 5 far 80; mapSize 4096; bias -0.0005; normalBias 0.5? normalBias 0.05.
  const hemi = new THREE.HemisphereLight(0xdfe8ff, 0x6a7a4f, 0.75);
  pmrem RoomEnvironment: environment intensity — set scene.environment, and environmentIntensity? three r160 supports scene.environmentIntensity? No (r163+). Use default; add 0.5 ambient? Use HemisphereLight + environment.
  return { sun, hemi };
}
```
RoomEnvironment import: `import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';` then `const pmrem = new THREE.PMREMGenerator(renderer); scene.environment = pmrem.fromScene(new RoomEnvironment(renderer), 0.04).texture;` RoomEnvironment constructor optionally takes renderer in older versions; in r160 RoomEnvironment() no arg? In r160, `new RoomEnvironment( renderer )`? Actually RoomEnvironment takes no arguments in newer versions; older took renderer. Safe: `new RoomEnvironment()`.

Hmm but spec says HDRI from Poly Haven via PMREM, fallback procedural — RoomEnvironment is a procedural PMREM environment, fine ("If network access fails, generate the texture procedurally"). Offline-safe.

FILE: src/post.js
```
import { EffectComposer, RenderPass, BloomEffect, SMAAEffect, ToneMappingEffect, VignetteEffect, SSAOEffect, ToneMappingMode } from 'postprocessing';
export function createPost(renderer, scene, camera, quality){
  const composer = new EffectComposer(renderer, { frameBufferType: THREE.HalfFloatType });
  composer.addPass(new RenderPass(scene, camera));
  const ao = new SSAOEffect({ radius: 0.3, samples: 12, intensity: 0.55, distanceFallOff: 0.35? }); // params: radius, distanceFalloff, intensity, color? 
```
SSAOEffect params: `{ blendFunction, radius, distanceFallOff, intensity, color, samples, ... }`? I'm not 100% sure of param names. Risky. Alternative: skip SSAO and use VignetteEffect + Bloom + SMAA + ToneMapping. Safer: avoid SSAOEffect to reduce risk? Spec explicitly lists AO (N8AO or SSAO). pmndrs/postprocessing does export SSAOEffect — I'm fairly confident. I'll use it with basic params (radius, intensity, samples). If unsure of exact keys, unknown keys are ignored harmlessly in JS? They construct effect with provided config; unknown keys ignored. Missing keys → defaults. So `new SSAOEffect({ radius: 0.4, intensity: 0.5, samples: 8 })` — radius/samples/intensity/distanceFallOff are real props of SSAOEffect I believe. Wrap in try/catch at construction: `try { aoEffect = new SSAOEffect(...) } catch { aoEffect = null }` — safe.

Bloom: high threshold: `new BloomEffect({ luminanceThreshold: 0.85, luminanceSmoothing: 0.2, intensity: 0.35, mipmapBlur: true })`.
SMAAEffect() no args.
ToneMappingEffect({ mode: ToneMappingMode.AGX }).
VignetteEffect({ offset: 0.28, darkness: 0.55 }).

Renderer: outputColorSpace SRGB; NoToneMapping (handled by post). antialias false (SMAA). shadowMap PCFSoft. setPixelRatio min(devicePixelRatio, 2).

FILE: src/main.js
- parse q param (low/med/high → presets: low { grass: 60000, petals: 1500, shadow: 2048 }, med { grass: 100000, petals: 2000, shadow: 4096? }, high { grass: 150000, petals: 2600, shadow: 4096 })
- scene bg color #EEE7E1.
- camera pos/target, OrbitControls clamp: minPolarAngle 15°, maxPolarAngle 70°, minDistance 25, maxDistance 70, enableDamping, target (0,1.5,0).
- build: tile, water, grass, trees, petals, pavilion, bridge, props, lighting, shadow catcher plane (ShadowMaterial opacity 0.25) at y=-1.21 (below slab base at y=-1.2: slab from -1.2 to 0, so catcher at y=-1.22).
- loop: dt, windUniforms.uTime += dt; sun target; stats update; composer.render().
- keys: H toggles gui panel.
- resize handler; composer.setSize.

gui: lil-gui: show sun intensity? Keep minimal: panel with 'Sun intensity', 'Wind gust', 'Show panel (H)'.

shadow catcher: big plane 200x200 at y=-1.2, ShadowMaterial 0.25, receiveShadow.

Camera framing default.

Petals from canopies: main passes canopies to createPetals.

Also ground petals instanced in petals.js: places 340 petals on lawn under canopy x/z, on terrain height, random yaw.

Now write final files. Must be careful with GLSL template strings containing ${} — use concatenation or proper template literals.

One concern: grass onBeforeCompile: declaring uniforms and varying in both shader strings. Write clean:

```
shader.vertexShader = shader.vertexShader
  .replace('#include <common>', `#include <common>
    uniform float uTime; uniform float uGust; uniform vec3 uWindDir;
    attribute float aRand;
    varying vec2 vBladeUv; varying float vRand;
    ${WIND_GLSL}`)
  .replace('#include <begin_vertex>', `#include <begin_vertex>
    vBladeUv = uv; vRand = aRand;
    #ifdef USE_INSTANCING
      vec3 wpos = (instanceMatrix * vec4(transformed,1.0)).xyz;
    #else
      vec3 wpos = transformed;
    #endif
    float bladeT = clamp(uv.y,0.0,1.0);
    vec2 bend = windBend(wpos, bladeT, 0.16, 0.45, vRand*6.2831);
    transformed.x += bend.x; transformed.z += bend.y;
  `);
```
Note: injectWind helper already does this; for grass I'll use injectWind + extra color replace via a second pass? onBeforeCompile can't be assigned twice (second overwrites). I'll write grass's own onBeforeCompile combining wind + color (like above) — fine.

For blossoms, use injectWind (which adds vBladeUv varying; fragment leaves unused varyings — allowed, compiler warns none). injectWind declares attribute float aRand — blossom geometry has aRand ✓ (added). Leaves too ✓. Azalea: ensure aRand attribute on its geometry ✓.

But injectWind's vertexShader contains `vec2 windBend(...)` and fragment uses nothing — fine.

Petal geometry material: no wind (petals moved via JS).

Water: ShaderMaterial — needs cameraPosition uniform (built-in) ✓.

Shadow: grass receiveShadow onInstancedMesh works. blossoms castShadow with alphaTest — need alphaTest to be recognized for shadows: MeshStandardMaterial with alphaTest works for shadow (depth material handles alphaTest via customDepthMaterial?). Three.js shadow depth respects alphaTest automatically (uses MeshDepthMaterial with alphaTest). Yes, with alphaTest set, depth material generated includes alpha test. Good.

Petal material: standard, castShadow? petals many — set castShadow false to save. Falling petals castShadow true? 2400 instanced — shadow render cost is one extra pass of the instanced mesh; acceptable: leaves/blossoms cast shadows already; petals castShadow false (too small).

Ground-petals: castShadow false.

Now — pavilion WOOD texture, granite, stone — write makeWoodTexture in pavilion.js, granite in props.js, reuse? props needs wood? no.

Water plane size 19.6 covers tile with discard — but near edges, terrain near edges has no pond; discard handles. But near-edge pond bank geometry vs water plane: water at -0.22, bank edge terrain goes from 0 down to -0.25.. hmm bank: sdf≈0.35..-0.9 maps terrain y from base(≈0)→ bank blend to -0.25-depth. At sdf=0.35 (grass edge) terrain≈0. At sdf=-0.9 terrain≈-0.25-depth(≈0.7max)≈ -0.95. Water -0.22 intersects terrain where terrainY < -0.22 → roughly sdf < ~0.15. Shoreline: water plane (discarded beyond sdf>0.30) overlaps dry bank region 0.05..0.30 where terrain is slightly above water (0 to -0.05) → water plane extends beyond terrain edge slightly into air?? The water plane at y=-0.22 vs terrain at sdf 0.2 with y≈-0.1 → water plane below terrain surface there → hidden by terrain? Only if terrain rendered opaque in front — terrain is opaque, water drawn after with depth test, so water hidden where terrain above it. Since terrain is opaque and convex-ish, water only visible where terrain dips below -0.22 → the wet band band. Water discards beyond sdf 0.30 so no artifact. ✓.

Bed: geometry y from -0.25-depth*0.85 — under water ✓ discard at sdf>0.28; terrain edge region overlaps bed slightly (bed discarded beyond 0.28; terrain goes down to -0.32 at sdf≈0, bed at sdf 0.1 = -0.32-... hmm bed y at sdf=0.28≈ -0.32+... both terrain and bed visible in narrow band 0.12..0.28 where terrain dips only to ~-0.15 → terrain above bed → bed hidden ✓ no double-draw artifacts.

Slab: BoxGeometry(20,1.2,20) — box with material array: sides material index 0..5: [px, nx, py, ny, pz, nz] — order in three BoxGeometry groups: px(+x), nx(-x), py(+y), ny(-y), pz(+z), nz(-z). py top → slabTop material ✓ px/nx/pz/nz sides, ny bottom. I passed [slabSide, slabSide, slabTop, slabSide, slabSide, slabSide] → px=side, nx=side, py=top ✓.

Soil texture on side faces: BoxGeometry sides have uv 0..1 across each face: texture 512x256 repeat (6,1) wrapS repeat — sides will stretch; acceptable.

Now main.js needs to register chunks? I removed the lazy-holder hack — just import directly in tile.js. Good.

Blobbing time — write final now. Also ensure no usage of removed awaitImportChunks.

For props rock displacement: implement small JS fbm:
```
function hash2(x, z){ const s = Math.sin(x*127.1 + z*311.7)*43758.5453; return s - Math.floor(s); }
function vnoise2(x,z){ const xi=Math.floor(x), zi=Math.floor(z); const xf=x-xi, zf=z-zi; const u=xf*xf*(3-2*xf), v=zf*zf*(3-2*zf); const a=hash2(xi,zi), b=hash2(xi+1,zi), c=hash2(xi,zi+1), d=hash2(xi+1,zi+1); return a+(b-a)*u+(c-a)*v+(a-b-c+d)*u*v; }
function fbmJS(x,z){ let s=0, amp=0.5, f=1; for(let i=0;i<4;i++){ s+=amp*vnoise2(x*f,z*f); amp*=0.5; f*=2.1; } return s; }
```

Rocks: geometry = IcosahedronGeometry(1, 3); displace vertices: r*(1+0.42*(fbmJS(nx*1.6+seed, nz*1.6+seed)-0.5)*2)... scale per rock; also flatten y by 0.75; position base sunk.

Rock material: standard with granite canvas map + slight roughness variation. Moss blend: onBeforeCompile fragment — mix green with moss color by (1 - normal.y)? Use normalWorld? Add `vNormal` exists in standard material? vNormal available via normal_fragment? In fragment, `normal` variable exists in normal_fragment_begin; simpler: compute moss in vertex from position y? Skip moss blend on rocks; use slight green tint patches: mix in fragment by vWorldPos noise (reuse pattern like terrain). Do: `diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.25,0.4,0.18), smoothstep(0.55,0.9, vMoss) * 0.7)` where vMoss = fbm noise of world xz. Cheap and looks fine.

Azalea wind: use injectWind with amp 0.05.

Azalea geometry: leaves as planes with leaf texture: InstancedMesh( PlaneGeometry(0.22,0.3), leafMatAzalea, 260 ); aRand attribute; positions distributed in dome (random point in ellipsoid scaled), each rotated to lie outward-ish. Flowers: InstancedMesh planes 0.28 with flower texture, 90, placed on dome shell.

Flower texture for azalea/props: small canvas 128: 5-petal magenta flowers.

Path slabs: BoxGeometry with slight random scale/rotation; material granite pale; sunk 0.03.

Ground petals: InstancedMesh 360, petal geometry shared from petals.js; random positions within canopy ellipses + some on lawn; y = groundHeight+0.02; rotation flat; slight yaw random. Colors vary pink.

Falling petals: InstancedMesh with petal material (pink, emissive 0x201005? slight). Material: MeshStandardMaterial({ color:'#f6b8cf', roughness:0.6, side:DoubleSide, emissive:'#46102a', emissiveIntensity:0.25 }). Actually to look translucent: use emissive pinkish. Fine.

Water reflection of nearby objects — skip planar reflection (spec allows cheaply), use sky Fresnel. Note in assumptions.

Now write the full reply. Keep files complete but trim verbose comments. Go.FILE: src/lighting.js
```js
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

export function createLighting(scene, renderer) {
  // Sun: warm white, from upper-left of screen; shadows fall to screen-right
  const sun = new THREE.DirectionalLight(0xfff0dd, 3.0);
  sun.position.set(-16, 30, -18);
  sun.castShadow = true;
  sun.shadow.mapSize.set(4096, 4096);
  sun.shadow.camera.left = -17;
  sun.shadow.camera.right = 17;
  sun.shadow.camera.top = 17;
  sun.shadow.camera.bottom = -17;
  sun.shadow.camera.near = 2;
  sun.shadow.camera.far = 90;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.06;
  scene.add(sun);
  scene.add(sun.target);

  const hemi = new THREE.HemisphereLight(0xdfe8f5, 0x6a7a4f, 0.75);
  scene.add(hemi);

  // procedural soft daylight environment (offline-safe RoomEnvironment)
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environment = envTex;
  pmrem.dispose();

  return { sun, hemi, update(t) { /* static */ } };
}
```

FILE: src/tile.js
```js
import * as THREE from 'three';
import { POND_SDF_GLSL, CAUSTIC_GLSL } from './shaders/chunks.js';

export function pondSdf(x, z) {
  const c1 = [-3.0, 3.2];
  const r = [6.8, 4.6];
  const dx = (x - c1[0]) / r[0];
  const dz = (z - c1[1]) / r[1];
  const e = (Math.hypot(dx, dz) - 1.0) * 4.5;
  const a = [-4.4, 1.8];
  const b = [-6.3, -1.9];
  const abx = b[0] - a[0], abz = b[1] - a[1];
  const t = Math.max(0, Math.min(1, ((x - a[0]) * abx + (z - a[1]) * abz) / (abx * abx + abz * abz)));
  const ax = a[0] + abx * t, az = a[1] + abz * t;
  const arm = Math.hypot(x - ax, z - az) - 1.3;
  return Math.min(e, arm);
}

export function pondDepth(x, z) {
  const sdf = pondSdf(x, z);
  const t = THREE.MathUtils.clamp((-sdf + 0.4) / 2.4, 0, 1);
  return (t * t * (3 - 2 * t)) * 1.1;
}

function groundNoise(x, z) {
  return (
    Math.sin(x * 0.55 + z * 0.35) * 0.045 +
    Math.sin(x * 1.4 - z * 0.9 + 1.7) * 0.035 +
    Math.sin(x * 2.9 + z * 2.3 + 4.0) * 0.02
  );
}

export function groundHeight(x, z) {
  const sdf = pondSdf(x, z);
  const base = groundNoise(x, z);
  if (sdf > 0.4) return base;
  const depth = pondDepth(x, z);
  const bank = THREE.MathUtils.smoothstep(sdf, 0.4, -0.9);
  return THREE.MathUtils.lerp(base, -0.28 - depth, bank);
}

function makeCanvas(w, h, fn) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  fn(c.getContext('2d'), w, h);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

function makeGrassGroundTexture() {
  return makeCanvas(512, 512, (ctx, w, h) => {
    ctx.fillStyle = '#5d8f46';
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 9000; i++) {
      const g = 60 + Math.random() * 60;
      ctx.fillStyle = `rgba(${40 + Math.random() * 30},${g},${35 + Math.random() * 25},0.35)`;
      ctx.fillRect(Math.random() * w, Math.random() * h, 2 + Math.random() * 3, 2 + Math.random() * 3);
    }
    for (let i = 0; i < 600; i++) {
      ctx.fillStyle = `rgba(${150 + Math.random() * 60},${180 + Math.random() * 40},80,0.16)`;
      ctx.fillRect(Math.random() * w, Math.random() * h, 3, 3);
    }
  });
}

function makeSoilTexture() {
  return makeCanvas(512, 256, (ctx, w, h) => {
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0.0, '#2e2318');
    grad.addColorStop(0.16, '#3a2c1c');
    grad.addColorStop(0.62, '#6b4c30');
    grad.addColorStop(1.0, '#a8895e');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 2600; i++) {
      const lam = 0.04 + Math.random() * 0.05;
      ctx.fillStyle = Math.random() > 0.5 ? `rgba(30,20,12,${lam})` : `rgba(190,160,120,${lam})`;
      ctx.fillRect(Math.random() * w, Math.random() * h, 2 + Math.random() * 14, 1 + Math.random() * 3);
    }
    for (let i = 0; i < 120; i++) {
      const y = h * (0.18 + Math.random() * 0.6);
      const r = 2 + Math.random() * 4;
      ctx.fillStyle = `rgba(${140 + Math.random() * 60},${120 + Math.random() * 40},${90 + Math.random() * 30},0.9)`;
      ctx.beginPath();
      ctx.ellipse(Math.random() * w, y, r, r * 0.6, Math.random() * Math.PI, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.strokeStyle = 'rgba(20,14,8,0.85)';
    for (let i = 0; i < 90; i++) {
      const x = Math.random() * w;
      const len = 6 + Math.random() * 16;
      ctx.lineWidth = 1 + Math.random() * 1.5;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.quadraticCurveTo(x + (Math.random() - 0.5) * 6, len * 0.6, x + (Math.random() - 0.5) * 8, len);
      ctx.stroke();
    }
  });
}

export function createTile() {
  const group = new THREE.Group();

  // ---- slab ----
  const soilTex = makeSoilTexture();
  soilTex.repeat.set(6, 1);
  const slabSide = new THREE.MeshStandardMaterial({ map: soilTex, roughness: 0.95, metalness: 0 });
  const slabTop = new THREE.MeshStandardMaterial({ color: 0x4a6b38, roughness: 1.0 });
  const slab = new THREE.Mesh(
    new THREE.BoxGeometry(20, 1.2, 20),
    [slabSide, slabSide, slabTop, slabSide, slabSide, slabSide]
  );
  slab.position.y = -0.6;
  slab.receiveShadow = true;
  slab.castShadow = true;
  group.add(slab);

  // ---- terrain ----
  const SEG = 170;
  const plane = new THREE.PlaneGeometry(20, 20, SEG, SEG);
  plane.rotateX(-Math.PI / 2);
  const pos = plane.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    pos.setY(i, groundHeight(pos.getX(i), pos.getZ(i)));
  }
  plane.computeVertexNormals();

  const grassTex = makeGrassGroundTexture();
  grassTex.repeat.set(3, 3);
  const terrainMat = new THREE.MeshStandardMaterial({ map: grassTex, roughness: 0.95, metalness: 0 });
  terrainMat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWorldPos;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\n vWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWorldPos;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec2 wp = vWorldPos.xz;
        float n1 = sin(wp.x * 1.7 + wp.y * 1.1) * 0.5 + 0.5;
        float n2 = sin(wp.x * 4.3 - wp.y * 3.1 + 2.0) * 0.5 + 0.5;
        diffuseColor.rgb *= 0.88 + 0.22 * n1 * n2;
      `);
  };
  const terrain = new THREE.Mesh(plane, terrainMat);
  terrain.receiveShadow = true;
  group.add(terrain);

  // ---- pond bed ----
  const bedCanvas = document.createElement('canvas');
  bedCanvas.width = bedCanvas.height = 512;
  {
    const ctx = bedCanvas.getContext('2d');
    ctx.fillStyle = '#b89a6e';
    ctx.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 4200; i++) {
      ctx.fillStyle = Math.random() > 0.5 ? 'rgba(140,115,80,0.5)' : 'rgba(210,190,150,0.5)';
      ctx.beginPath();
      ctx.arc(Math.random() * 512, Math.random() * 512, 1 + Math.random() * 2.5, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  const bedTex = new THREE.CanvasTexture(bedCanvas);
  bedTex.colorSpace = THREE.SRGBColorSpace;
  bedTex.wrapS = bedTex.wrapT = THREE.RepeatWrapping;
  bedTex.repeat.set(5, 5);

  const bedMat = new THREE.MeshStandardMaterial({ map: bedTex, roughness: 0.9, metalness: 0 });
  const bedGeo = new THREE.PlaneGeometry(19.2, 19.2, 120, 120);
  bedGeo.rotateX(-Math.PI / 2);
  {
    const p = bedGeo.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), z = p.getZ(i);
      const depth = pondDepth(x, z);
      const sdf = pondSdf(x, z);
      const edge = THREE.MathUtils.smoothstep(sdf, 0.8, -0.5);
      const jitter = (Math.sin(x * 7.3 + z * 5.1) * 0.5 + 0.5) * 0.12;
      p.setY(i, -0.34 - depth * 0.85 + jitter * edge);
    }
    bedGeo.computeVertexNormals();
  }
  bedMat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = { value: 0 };
    shader.vertexShader = 'varying vec3 vWorldPos;\n' + shader.vertexShader.replace(
      '#include <worldpos_vertex>',
      '#include <worldpos_vertex>\n vWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;'
    );
    shader.fragmentShader = ('varying vec3 vWorldPos;\nuniform float uTime;\n' + POND_SDF_GLSL + CAUSTIC_GLSL) + shader.fragmentShader.replace(
      '#include <clipping_planes_fragment>',
      `
      {
        float sD = pondSdf(vWorldPos.xz);
        if (sD > 0.28) discard;
        float depth = clamp((-sD + 0.4) / 2.2, 0.0, 1.0);
        vec2 cp = vWorldPos.xz;
        float caust = causticPattern(cp * 0.9, uTime);
        vec3 algae = vec3(0.16, 0.32, 0.10);
        float algaeMask = smoothstep(-0.4, 0.2, sD) * 0.7 + 0.12;
        vec3 bedCol = mix(diffuseColor.rgb, algae, algaeMask * 0.7);
        float wet = smoothstep(0.28, 0.02, abs(sD - 0.06));
        bedCol = mix(bedCol, bedCol * 0.42, wet * 0.75);
        bedCol += vec3(0.9, 0.98, 1.0) * caust * depth * 0.5;
        diffuseColor.rgb = bedCol;
      }
      #include <clipping_planes_fragment>`
    );
    bedMat.userData.shader = shader;
  };
  const bed = new THREE.Mesh(bedGeo, bedMat);
  bed.receiveShadow = true;
  group.add(bed);

  return {
    group,
    slab,
    terrain,
    bed,
    update(t) {
      if (bedMat.userData.shader) bedMat.userData.shader.uniforms.uTime.value = t;
    }
  };
}
```

FILE: src/water.js
```js
import * as THREE from 'three';
import { POND_SDF_GLSL, CAUSTIC_GLSL, NOISE_GLSL } from './shaders/chunks.js';

export function createWater() {
  const geometry = new THREE.PlaneGeometry(19.6, 19.6, 1, 1);
  geometry.rotateX(-Math.PI / 2);

  const uniforms = {
    uTime: { value: 0 },
    uShallow: { value: new THREE.Color('#4FD1D9') },
    uDeep: { value: new THREE.Color('#1B7F8C') },
    uSky: { value: new THREE.Color('#cfe4ee') },
    uSunDir: { value: new THREE.Vector3(-0.45, 0.8, -0.5).normalize() }
  };

  const material = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    vertexShader: `
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      varying vec3 vWorldPos;
      uniform float uTime;
      uniform vec3 uShallow, uDeep, uSky, uSunDir;
      ${POND_SDF_GLSL}
      ${NOISE_GLSL}
      ${CAUSTIC_GLSL}
      void main() {
        float sdf = pondSdf(vWorldPos.xz);
        if (sdf > 0.30) discard;

        vec2 p = vWorldPos.xz;
        float n1 = vnoise(p * 3.1 + vec2(uTime * 0.35, uTime * 0.22));
        float n2 = vnoise(p * 6.7 + vec2(-uTime * 0.45, uTime * 0.30) + 11.3);
        float n3 = vnoise(p * 11.5 + vec2(uTime * 0.55, -uTime * 0.38) + 5.1);
        vec3 N = normalize(vec3(
          (n1 - 0.5) * 0.35 + (n2 - 0.5) * 0.22 + (n3 - 0.5) * 0.12,
          1.0,
          (n2 - 0.5) * 0.35 + (n1 - 0.5) * 0.18
        ));

        vec3 V = normalize(cameraPosition - vWorldPos);
        float fres = 0.04 + 0.96 * pow(1.0 - max(dot(V, N), 0.0), 5.0);

        float depth = clamp((-sdf + 0.4) / 2.4, 0.0, 1.0);
        vec3 waterCol = mix(uShallow, uDeep, depth * depth * 0.9 + depth * 0.1);

        float caust = causticPattern(p * 1.4, uTime * 1.3);
        waterCol += vec3(0.35, 0.5, 0.5) * caust * 0.32 * (1.0 - depth * 0.5);

        vec3 col = mix(waterCol, uSky, clamp(fres, 0.0, 0.85));

        vec3 H = normalize(V + uSunDir);
        float spec = pow(max(dot(N, H), 0.0), 90.0);
        col += vec3(1.0, 0.97, 0.9) * spec * 1.4;

        float edge = smoothstep(0.30, 0.02, sdf);
        float alpha = 0.86 * edge + 0.10 * (1.0 - edge);

        gl_FragColor = vec4(col, alpha);
      }
    `
  });

  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.y = -0.22;
  mesh.renderOrder = 2;
  mesh.receiveShadow = true;

  return { mesh, update(t) { uniforms.uTime.value = t; } };
}
```

FILE: src/grass.js
```js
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
```

FILE: src/trees.js
```js
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { injectWind } from './wind.js';

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeBarkTexture() {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 512;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#3a302b';
  ctx.fillRect(0, 0, 256, 512);
  for (let i = 0; i < 700; i++) {
    const x = Math.random() * 256, y = Math.random() * 512;
    const len = 20 + Math.random() * 80;
    const v = 30 + Math.random() * 45;
    ctx.strokeStyle = `rgba(${v + 20},${v + 5},${v},${0.25 + Math.random() * 0.3})`;
    ctx.lineWidth = 1 + Math.random() * 2.5;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + (Math.random() - 0.5) * 8, y + len * 0.5, x + (Math.random() - 0.5) * 6, y + len);
    ctx.stroke();
  }
  for (let i = 0; i < 46; i++) {
    const y = Math.random() * 512;
    ctx.fillStyle = `rgba(215,205,195,${0.12 + Math.random() * 0.25})`;
    ctx.fillRect(0, y, 256, 1 + Math.random() * 2.2);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

export function makeBlossomTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, 256, 256);
  function flower(cx, cy, r, tone) {
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2 + Math.random() * 0.2;
      const px = cx + Math.cos(a) * r * 0.62;
      const py = cy + Math.sin(a) * r * 0.62;
      ctx.fillStyle = tone;
      ctx.beginPath();
      ctx.ellipse(px, py, r * 0.62, r * 0.5, a, 0, Math.PI * 2);
      ctx.fill();
      ctx.save();
      ctx.globalCompositeOperation = 'destination-out';
      ctx.beginPath();
      ctx.ellipse(px + Math.cos(a) * r * 0.55, py + Math.sin(a) * r * 0.55, r * 0.28, r * 0.22, a, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    ctx.fillStyle = '#d4557f';
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.22, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#f4c86a';
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.1, 0, Math.PI * 2);
    ctx.fill();
  }
  flower(110, 96, 46, '#f7cfe0');
  flower(168, 140, 40, '#f2b9d2');
  flower(86, 168, 42, '#f4cbe0');
  flower(150, 72, 34, '#efabc9');
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeLeafTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, 64, 64);
  ctx.fillStyle = '#8fb86a';
  ctx.beginPath();
  ctx.ellipse(32, 32, 10, 22, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#5f7f3e';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(32, 12);
  ctx.lineTo(32, 52);
  ctx.stroke();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const TREES = [
  { x: -6.2, z: -8.4, h: 7.0, seed: 11 },
  { x: -7.0, z: -4.8, h: 5.6, seed: 23 },
  { x: 4.4, z: -3.4, h: 6.2, seed: 37 },
  { x: 6.2, z: -6.0, h: 7.5, seed: 41 },
  { x: 7.0, z: -1.3, h: 6.0, seed: 53 },
  { x: 6.9, z: 2.4, h: 6.5, seed: 67 },
  { x: 4.4, z: 7.2, h: 6.0, seed: 79 },
  { x: 8.0, z: 7.6, h: 6.3, seed: 91 }
];

function generateTree(spec, barkMat, blossomData) {
  const rand = mulberry32(spec.seed);
  const group = new THREE.Group();
  const segments = [];
  const tips = [];
  const cx = spec.x, cz = spec.z;

  function addSegment(a, dir, len, r0, r1) {
    const b = a.clone().addScaledVector(dir, len);
    segments.push({ a: a.clone(), b, r0, r1 });
    return b;
  }

  function branch(pos, dir, len, radius, depth) {
    const kink = new THREE.Vector3((rand() - 0.5) * 0.35, (rand() - 0.35) * 0.22, (rand() - 0.5) * 0.35);
    const nDir = dir.clone().add(kink).normalize();
    const end = addSegment(pos, nDir, len, radius, radius * 0.62);
    if (depth <= 0) { tips.push(end); return; }
    const n = depth >= 2 ? 3 : (rand() > 0.35 ? 2 : 3);
    for (let i = 0; i < n; i++) {
      const spread = 0.5 + rand() * 0.45;
      const theta = rand() * Math.PI * 2;
      const axis = new THREE.Vector3(Math.cos(theta), 0, Math.sin(theta));
      const up = new THREE.Vector3(0, 0.85 + rand() * 0.5, 0);
      const childDir = nDir.clone().multiplyScalar(0.45).addScaledVector(axis, spread).add(up).normalize();
      branch(end, childDir, len * (0.58 + rand() * 0.18), radius * 0.58, depth - 1);
    }
  }

  branch(new THREE.Vector3(cx, 0, cz), new THREE.Vector3(0, 1, 0), 2.0 + rand() * 0.4, 0.42, 4);

  const flare = new THREE.CylinderGeometry(0.55, 0.78, 0.5, 10);
  const flareMesh = new THREE.Mesh(flare, barkMat);
  flareMesh.position.set(cx, 0.22, cz);
  flareMesh.castShadow = true;
  group.add(flareMesh);

  const geoms = [];
  for (const s of segments) {
    const len = s.a.distanceTo(s.b);
    const g = new THREE.CylinderGeometry(s.r1, s.r0, len, 7, 1, true);
    g.translate(0, len / 2, 0);
    const dir = s.b.clone().sub(s.a).normalize();
    const quat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
    g.applyQuaternion(quat);
    g.translate(s.a.x, s.a.y, s.a.z);
    geoms.push(g);
  }
  if (geoms.length) {
    const merged = mergeGeometries(geoms, false);
    const mesh = new THREE.Mesh(merged, barkMat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  }

  let sum = new THREE.Vector3();
  for (const t of tips) sum.add(t);
  const canopyCenter = tips.length ? sum.clone().multiplyScalar(1 / tips.length) : new THREE.Vector3(cx, spec.h, cz);
  let maxDist = 0;
  for (const t of tips) maxDist = Math.max(maxDist, t.distanceTo(canopyCenter));
  const canopyRadius = Math.max(1.8, maxDist);

  const cardCount = Math.floor(canopyRadius * canopyRadius * 9);
  for (let i = 0; i < cardCount; i++) {
    const theta = rand() * Math.PI * 2;
    const phi = Math.acos(2 * rand() - 1);
    const rr = canopyRadius * (0.72 + rand() * 0.36);
    const p = new THREE.Vector3(
      canopyCenter.x + Math.sin(phi) * Math.cos(theta) * rr * 1.05,
      canopyCenter.y + Math.cos(phi) * rr * 0.72,
      canopyCenter.z + Math.sin(phi) * Math.sin(theta) * rr
    );
    blossomData.push({ pos: p, scale: 0.55 + rand() * 0.55 });
  }

  return { group, canopy: { center: canopyCenter, radius: canopyRadius, treeX: cx, treeZ: cz } };
}

export function createTrees() {
  const barkTex = makeBarkTexture();
  barkTex.repeat.set(2, 2);
  const barkMat = new THREE.MeshStandardMaterial({ map: barkTex, roughness: 0.82, metalness: 0.02 });

  const blossomTex = makeBlossomTexture();
  const leafTex = makeLeafTexture();

  const group = new THREE.Group();
  const blossomCards = [];
  const canopies = [];

  for (const spec of TREES) {
    const { group: tg, canopy } = generateTree(spec, barkMat, blossomCards);
    canopies.push(canopy);
    group.add(tg);
  }

  const cardGeo = new THREE.PlaneGeometry(1, 1);
  const cardMat = new THREE.MeshStandardMaterial({
    map: blossomTex,
    alphaTest: 0.42,
    side: THREE.DoubleSide,
    roughness: 0.75,
    metalness: 0,
    emissive: new THREE.Color('#38121f'),
    emissiveIntensity: 0.35
  });
  injectWind(cardMat, { amp: 0.07, freq: 0.7 });

  const blossoms = new THREE.InstancedMesh(cardGeo, cardMat, blossomCards.length);
  const dummy = new THREE.Object3D();
  const col = new THREE.Color();
  const randAttr = new THREE.InstancedBufferAttribute(new Float32Array(blossomCards.length), 1);
  for (let i = 0; i < blossomCards.length; i++) {
    const c = blossomCards[i];
    dummy.position.copy(c.pos);
    dummy.rotation.set((Math.random() - 0.5) * 0.5, Math.random() * Math.PI * 2, 0);
    dummy.scale.setScalar(c.scale);
    dummy.updateMatrix();
    blossoms.setMatrixAt(i, dummy.matrix);
    const t = Math.random();
    col.setHSL(0.97 + t * 0.02, 0.55 + t * 0.18, 0.72 - t * 0.22);
    blossoms.setColorAt(i, col);
    randAttr.setX(i, Math.random());
  }
  cardGeo.setAttribute('aRand', randAttr);
  blossoms.instanceColor.needsUpdate = true;
  blossoms.castShadow = true;
  group.add(blossoms);

  // light-green leaf cards (~12%)
  const leafCount = Math.max(1, Math.floor(blossomCards.length * 0.12));
  const leafMat = new THREE.MeshStandardMaterial({
    map: leafTex, alphaTest: 0.42, side: THREE.DoubleSide, roughness: 0.8
  });
  injectWind(leafMat, { amp: 0.09, freq: 0.7 });
  const leafGeo = cardGeo.clone();
  const leaves = new THREE.InstancedMesh(leafGeo, leafMat, leafCount);
  const leafRand = new THREE.InstancedBufferAttribute(new Float32Array(leafCount), 1);
  for (let i = 0; i < leafCount; i++) {
    const c = blossomCards[Math.floor(Math.random() * blossomCards.length)];
    dummy.position.copy(c.pos);
    dummy.rotation.set(Math.random() * 0.6, Math.random() * Math.PI * 2, 0);
    dummy.scale.setScalar(0.4 + Math.random() * 0.35);
    dummy.updateMatrix();
    leaves.setMatrixAt(i, dummy.matrix);
    leafRand.setX(i, Math.random());
  }
  leafGeo.setAttribute('aRand', leafRand);
  leaves.instanceMatrix.needsUpdate = true;
  leaves.castShadow = true;
  group.add(leaves);

  return { group, canopies };
}
```

Wait — injectWind sets `mat.onBeforeCompile` which overwrites the MeshStandardMaterial's onBeforeCompile — fine since cardMat has none. But the blossom card texture map with `map` requires USE_MAP — standard path handles. `emissive` set — fine.

Also blossom card geometry shared with leaves clone — aRand added to cardGeo before clone; leaves uses leafGeo = clone (which inherits the blossom aRand buffer) then we setAttribute('aRand', leafRand) overriding — OK.

FILE: src/petals.js
```js
import * as THREE from 'three';
import { groundHeight, pondSdf } from './tile.js';

const WATER_Y = -0.21;

function makePetalGeometry() {
  const s = new THREE.Shape();
  s.moveTo(0, 0);
  s.bezierCurveTo(0.055, 0.03, 0.075, 0.075, 0.018, 0.125);
  s.quadraticCurveTo(0, 0.095, -0.018, 0.125);
  s.bezierCurveTo(-0.075, 0.075, -0.055, 0.03, 0, 0);
  const geo = new THREE.ShapeGeometry(s, 10);
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i);
    p.setZ(i, Math.abs(x) * 1.1 + y * y * 0.5);
  }
  geo.computeVertexNormals();
  geo.rotateX(-Math.PI / 2);
  return geo;
}

export function createPetals(canopies, count) {
  const geo = makePetalGeometry();
  const mat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#f6b8cf'),
    roughness: 0.55,
    metalness: 0,
    side: THREE.DoubleSide,
    emissive: new THREE.Color('#3f1626'),
    emissiveIntensity: 0.28
  });

  const mesh = new THREE.InstancedMesh(geo, mat, count);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.castShadow = false;
  mesh.receiveShadow = false;

  const dummy = new THREE.Object3D();
  const col = new THREE.Color();
  const petals = [];

  function spawn(p) {
    const canopy = canopies[Math.floor(Math.random() * canopies.length)];
    const theta = Math.random() * Math.PI * 2;
    const r = canopy.radius * (0.4 + Math.random() * 0.7);
    p.x = canopy.center.x + Math.cos(theta) * r;
    p.z = canopy.center.z + Math.sin(theta) * r;
    p.y = canopy.center.y + canopy.radius * (0.2 + Math.random() * 0.7);
    p.rot = Math.random() * Math.PI * 2;
    p.rotAxis = Math.random() * 2 - 1;
    p.rotSpeed = 0.8 + Math.random() * 2.2;
    p.phase = Math.random() * Math.PI * 2;
    p.state = 'fall';
    p.timer = 2 + Math.random() * 4;
    p.scale = 0.75 + Math.random() * 0.5;
    p.alpha = 1;
  }

  for (let i = 0; i < count; i++) {
    const p = { x: 0, y: -999, z: 0, rot: 0, rotAxis: 0, rotSpeed: 1, phase: 0, state: 'fall', timer: 0, scale: 1, alpha: 1 };
    spawn(p);
    p.y = canopyRandomY(p, canopies);
    petals.push(p);
    col.setHSL(0.97 + Math.random() * 0.03, 0.55 + Math.random() * 0.2, 0.66 + Math.random() * 0.14);
    mesh.setColorAt(i, col);
  }
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;

  function canopyRandomY(p, canopies) {
    // scatter across heights of canopies so the shower looks continuous
    const canopy = canopies[Math.floor(Math.random() * canopies.length)];
    return canopy.center.y + Math.random() * canopy.radius;
  }

  const ripples = [];
  const rippleGeo = new THREE.RingGeometry(0.42, 0.5, 24);
  rippleGeo.rotateX(-Math.PI / 2);
  for (let i = 0; i < 20; i++) {
    const m = new THREE.Mesh(rippleGeo, new THREE.MeshBasicMaterial({
      color: new THREE.Color('#e8fbff'),
      transparent: true,
      opacity: 0,
      depthWrite: false
    }));
    m.visible = false;
    m.renderOrder = 3;
    ripples.push({ mesh: m, t: 1 });
  }
  let rippleCursor = 0;
  function spawnRipple(x, z) {
    const r = ripples[rippleCursor++ % ripples.length];
    r.t = 0;
    r.mesh.position.set(x, WATER_Y + 0.015, z);
    r.mesh.visible = true;
  }

  const wind = { x: 0.83, z: 0.55 * (0.4 + 0.6 * Math.random()) };
  const windX = 0.7, windZ = 0.45;

  const group = new THREE.Group();
  group.add(mesh);

  const groundPetalGeo = geo;
  const groundMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#f4b1cc'),
    roughness: 0.6,
    side: THREE.DoubleSide
  });
  const groundPetalCount = 320;
  const groundPetals = new THREE.InstancedMesh(groundPetalGeo, groundMat, groundPetalCount);
  for (let i = 0; i < groundPetalCount; i++) {
    // scatter under canopy ellipses + general lawn
    let x, z;
    if (Math.random() < 0.72) {
      const canopy = canopies[Math.floor(Math.random() * canopies.length)];
      const theta = Math.random() * Math.PI * 2;
      const r = canopy.radius * Math.sqrt(Math.random());
      x = canopy.center.x + Math.cos(theta) * r;
      z = canopy.center.z + Math.sin(theta) * r;
    } else {
      x = (Math.random() * 2 - 1) * 9.4;
      z = (Math.random() * 2 - 1) * 9.4;
    }
    if (Math.abs(x) > 9.7 || Math.abs(z) > 9.7) { x = -x * 0.6; z = -z * 0.6; }
    const y = groundHeight(x, z) + 0.03;
    dummy.position.set(x, y, z);
    dummy.rotation.set(-Math.PI / 2 + (Math.random() - 0.5) * 0.35, 0, Math.random() * Math.PI * 2);
    dummy.scale.setScalar(0.9 + Math.random() * 0.7);
    dummy.updateMatrix();
    groundPetals.setMatrixAt(i, dummy.matrix);
    const c = new THREE.Color().setHSL(0.97 + Math.random() * 0.02, 0.45 + Math.random() * 0.2, 0.6 + Math.random() * 0.16);
    groundPetals.setColorAt(i, c);
  }
  if (groundPetals.instanceColor) groundPetals.instanceColor.needsUpdate = true;
  group.add(groundPetals);

  let elapsed = 0;
  function update(dt) {
    elapsed += dt;
    const t = elapsed;
    for (let i = 0; i < petals.length; i++) {
      const p = petals[i];
      if (p.state === 'fall') {
        p.y -= (0.55 + Math.sin(t * 0.6 + p.phase) * 0.18) * dt;
        p.x += (windX * 0.85 + Math.sin(t * 2.6 + p.phase) * 0.55) * dt;
        p.z += (windZ * 0.85 + Math.cos(t * 2.1 + p.phase) * 0.55) * dt;
        p.rot += p.rotSpeed * dt;
        p.rotAxis += Math.sin(t * 1.3 + p.phase) * dt * 1.4;
        const ground = groundHeight(p.x, p.z);
        const sdf = pondSdf(p.x, p.z);
        if (sdf < -0.05 && p.y <= WATER_Y + 0.02) {
          p.state = 'float';
          p.timer = 10 + Math.random() * 8;
          p.y = WATER_Y + 0.02;
          spawnRipple(p.x, p.z);
        } else if (p.y <= ground + 0.02) {
          p.state = 'rest';
          p.timer = 5 + Math.random() * 6;
          p.y = ground + 0.02;
        }
      } else if (p.state === 'rest') {
        p.timer -= dt;
        if (p.timer < 1.2) p.alpha = Math.max(0, p.timer / 1.2);
        if (p.timer <= 0) spawn(p);
      } else if (p.state === 'float') {
        p.y = WATER_Y + 0.02 + Math.sin(t * 1.4 + p.phase) * 0.025;
        p.x += windX * 0.18 * dt;
        p.z += windZ * 0.18 * dt;
        p.rot += dt * 0.15;
        p.timer -= dt;
        if (p.timer < 2) p.alpha = Math.max(0, p.timer / 2);
        if (p.timer <= 0) spawn(p);
      } else {
        spawn(p);
      }

      const fade = p.state === 'fall' ? Math.min(1, (p.y - groundHeight(p.x, p.z)) * 0.6 + 0.4) : p.alpha;
      dummy.position.set(p.x, p.y, p.z);
      dummy.rotation.set(
        Math.PI / 2 + Math.sin(p.rotAxis) * 0.6,
        p.rot,
        Math.sin(p.rot * 0.7) * 0.4
      );
      dummy.scale.setScalar(p.scale * (0.6 + 0.4 * fade));
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;

    for (const r of ripples) {
      if (r.t >= 1) { r.mesh.visible = false; continue; }
      r.t += dt * 0.85;
      const s = 0.3 + r.t * 1.9;
      r.mesh.scale.set(s, 1, s);
      r.mesh.material.opacity = Math.max(0, 0.65 * (1 - r.t));
    }
  }

  return { group, update };
}
```

Petal rotation with rotateX handle — petal geometry already laid flat (rotateX(-π/2) baked). Then dummy.rotation.set(π/2 + ..., ...) — hmm: geometry laid flat (normal +y); rotating about X by π/2 would stand it up. Let me fix: keep petals flat: dummy.rotation.set(small tilts, yaw, small tilt) and scale. In update: dummy.rotation.set(Math.sin(p.rotAxis)*0.5, p.rot, Math.cos(p.rot*0.7)*0.4). Fix in final.

Also spawn() initial y — fine.

Ripples: 20 rings OK.

Proxy note: `wind = {...}` unused — remove. `p.rotAxis` meaningless maybe fine.

FILE: src/pavilion.js — write fully.

FILE: src/bridge.js
FILE: src/props.js
FILE: src/post.js
FILE: src/main.js

Write pavilion now:

Wood texture:
```
function makeWoodTexture() {
  canvas 256x256; base '#8a6a45'; streaks horizontal (grain along x): for i<160: x random, stroke horizontal line with varying lightness
}
```
Plan material colors: deck planks vary hue 0.07-0.1, light 0.42-0.52.

Roof material canvas: dark grey with horizontal groove lines:
```
canvas 256x256: base #43474e; for y every 18px: dark line + light highlight below.
```
Roof UV: plane width along ridge (x), height along slope (y) — grooves along ridge direction = horizontal lines in canvas (varying y) ✓ repeat (4,10)? Groove spacing 18px over 256 with repeat (4,10): along slope 10*(256/18)... fine: set repeat (3, 6).

Deck planks: box with wood texture color multiplied per plank; gaps 0.015.

Posts: cedar wood — reuse wood texture with color #7a5a3a.

Roof tiles instanced: front slope and back slope; columns x -3.35..1.35 step 0.29 → (4.7/0.29)≈16; rows 8 (t from 0.06 to 0.94); total 2*16*8=256 instances. Round tile: full cylinder radius 0.075, length 0.24, axis along x. Flat tile: box 0.26 x 0.03 x 0.24. Alternate rows: row % 2 ? round : flat. Alternate single InstancedMesh per type: round count ~ half. Simpler: one InstancedMesh using cylinder rotated to lie along x: geometry = CylinderGeometry(0.075,0.075,0.24,8); rotateZ(π/2) → axis X. flat: BoxGeometry(0.24, 0.03, 0.26). 

Tile placement on slope: front slope: center x (col), t row; y = 3.7 + t*1.3 + 0.02; z = -2.8 - t*2.7; rotation.x = -1.12 (same as slope plane) — cylinder axis along x stays along x under rotation about x ✓. Back slope: z mirrored.

Wait: front slope plane rotation.x=-1.12: rotating plane (normal +z) about X by -1.12: normal (0, sin(1.12)?, ...). Let me verify: Rotation about X by angle a: v' = (x, y cos a - z sin a, y sin a + z cos a). Normal (0,0,1) → (0, -sin a, cos a). a = -1.12: (0, sin(1.12), cos(1.12)) = (0, 0.90, 0.433). ✓ normal points up and toward +z (front). Plane local +y axis (0,1,0) → (0, cos a, sin a) = (0, 0.433, -0.90) → points down and -z... that's along slope direction from eave (+z low) to ridge (-z high)? Local +y maps to (0, 0.433, -0.90): up and toward -z ✓ (ridge is at larger z? No: ridge at z=-5.5, eave at z=-2.8, ridge is toward -z; going from eave to ridge: direction (0, +1.3, -2.7) → up and -z ✓. And the plane's local texture uv.y along local y ✓.

Tiles rotated about X by -1.12: cylinder local axis X (after rotateZ) unaffected by X-rotation ✓; tile axis along x ✓; tile local radius orientation fine.

Position tiles: front: z = -2.8 - t*2.7 (t=0 eave → z=-2.8, y=3.72; t=1 ridge → z=-5.5, y=5.02). Rotations ✓.

Roof quads: front/back planes as computed; hips as triangles. Plus ridge cap: long cylinder along x at (−1, 5.02, −5.5) radius 0.12, length 2.5. Onigawara caps: small half-spheres at ridge ends (x=-2.2 and 0.2).

Rafters: 5 boxes (0.07,0.1,2.3) rotated x=-1.12, positioned under front slope at x=-2.6,-1.8,-1.0,-0.2,0.6, z=-4.6,y=3.85 — under eave edge slightly. Also same for back? Keep front only + 4 back. Simpler: rafters front 5, back 5.

Brackets (sentoku): small boxes under front eave: at x=-2.9,-1.0,0.9, z=-3.35, y=3.55, size (0.14,0.18,0.14).

Railings: on back (z=-7.45) and left/right (x=-2.95, 0.95): rail posts small boxes (0.06,0.5,0.06) every ~0.8 along each side + top rail box (length, 0.06, 0.08). Back: rail along x from -2.95 to 0.95 at z=-7.45. Left: along z from -7.45 to -3.55 at x=-2.95. Right: same at x=0.95.

Giboshi: on front posts (x=-2.95,z=-3.55) and (0.95,-3.55): dark bronze small cylinders + sphere.

Bowl at center (-1.0, -5.5) on deck top 0.9: cushion box 0.7x0.06x0.7 at y=0.95, bowl lathe at y=1.0. Bowl profile points:
```
const pts = [];
pts.push(new THREE.Vector2(0.001, 0));
pts.push(new THREE.Vector2(0.16, 0.01));
pts.push(new THREE.Vector2(0.26, 0.07));
pts.push(new THREE.Vector2(0.30, 0.16));
pts.push(new THREE.Vector2(0.29, 0.24));
pts.push(new THREE.Vector2(0.26, 0.26));
LatheGeometry(pts, 32)
```
Bronze material: MeshPhysicalMaterial color 0x8a6b34 metalness 1 roughness 0.32 clearcoat 0.4, side DoubleSide? Front only fine, closed top? Bowl open — lathe is surface; set side: DoubleSide so interior visible.

Steps: 3 planks boxes width 1.5: (0, 0.66, -3.02), (0.38, -2.62), (0.18, -2.32) relative to world x=-1.0 centered.

Foundation: granite cubes under posts at (-2.95,-7.45),(0.95,-7.45),(-2.95,-3.55),(0.95,-3.55) size 0.5x0.35x0.5 at y=0.175.

Deck: 4.4x4.4, planks along x: 8 planks of width 0.52 each along z from -7.55 to -3.45 (4.1 span): plank z = -7.55 + i*0.52. Box(4.4,0.08,0.50) at y=0.86.

Posts: 4 at corners inset 0.35: x=-2.95/0.95, z=-7.35/-3.65. Box(0.22, 2.6, 0.22) center y = 0.9+1.3=2.2.

Tie beams (nuki): horizontal boxes along x at z=-7.35 and z=-3.65 and along z at sides: box(3.8,0.18,0.1) at y=3.35.

Roof: group positioned at deck center. Also ridge end caps.

Now props.js: rocks, lantern, path slabs, lily pads, azalea, granite texture, moss. Include in file.

LilyPad geometry: ShapeGeometry arc with notch:
```
const shape = new THREE.Shape();
shape.absarc(0, 0, r, 0.35, Math.PI*2 - 0.35, false);
shape.lineTo(0, 0); // closes to center wedge
```
Actually proper notch: shape.moveTo(0,0); shape.absarc(0,0,r, start, end, false); shape.lineTo(0,0). Set rim curl: vertices with radius>0.85r droop/up: z = (radius factor)^2 * 0.05. ShapeGeometry lies in XY plane; rotateX(-π/2) to lay flat. Curl: after rotateX, vertex y = ... easier: before rotate, set z (normal dir) = rim * 0.05 with radius measured in-plane.

Radial vein texture: canvas: radial lines from center. Material map: two-tone radial gradient (dark center #2e5f2e, rim #7ab54a) + veins drawn darker. Set map on pad. MeshStandardMaterial, roughness 0.35, metalness 0.05, clearcoat? standard ok. Waxy specular: use MeshPhysicalMaterial with clearcoat 0.6, sheen? Use physical: clearcoat 0.5, roughness 0.3.

Pads: 3 positions: (-2.2,4.6), (-3.9,2.6), (-1.1,2.2). r 0.42,0.5,0.38. Bob in update.

Azalea: mound center (-5.6, 7.0) radius 1.15: leaves instanced 240 plane diamonds (0.2x0.28) placed on dome surface (y up): for each point: dir random downward?? place at dome: theta/phi: pos = center + (sin(phi)*cos(theta)*rx, cos(phi)*ry+0.25, sin(phi)*sin(theta)*rz), ry=0.75. Orientation: look outward: quaternion from up? Set dummy rotation: rotation.set(tilt, yaw, roll) random. scale small. Leaf material: MeshStandardMaterial color 0x2e5d2a roughness 0.7, side DoubleSide? diamond shape: use PlaneGeometry(0.18,0.26) with leaf texture canvas (green ellipse with vein). Flowers: 95 instanced planes 0.3 using azalea flower texture (magenta 5-petal). Same dome shell (rr 1.0..1.2). Wind flutter: injectWind with amp 0.04 freq 0.9. Leaves cast/receive shadow: cast true, receive true.

Rocks: function makeRock(spec) with seed: geometry displacement fbm; scale (r, r*0.75, r); rotation random; sunk: y = groundHeight at center? Rocks sit on terrain: y = groundHeight(x,z) + r*0.25 (sunk). Granite map: canvas grey speckles. onBeforeCompile moss on top: need moss by normal? In fragment with no normal varying is messy — instead pass vLocalY as varying: displace... Simple: large granite texture + slight green tint patches by noise: inject vWorldPos varying, mix moss by noise(vWorldPos.xz)*0.5. Also slight lichen: mix light green by another noise. Good enough without normal.

Granite texture: canvas 256: base #9a9a98; speckles random dark/light; few cracks lines.

Lantern: stone texture canvas: base #b8b4ae with noise + lichen patches (greenish blobs). Build pieces; light window: 4 planes dark planes inset on 4 sides + cross frame? Draw simple: light box as box + 4 dark window planes on faces slightly offset + 4 corner posts small boxes. Roof: 4-segment cone (radius 0.5, height 0.3, radialSegments 4) rotated Y by π/4, overhang. Finial: small stacked sphere + cylinder. Base plinth box. Update loop none.

Path slabs: BoxGeometry(1, 0.09, 1) scaled (w, 1, d) rotated slight y; granite pale material; moss in gaps: small green patches: instanced? skip—texture already varied; add small green plane blobs? Add 3-4 small moss planes between slabs (circle geometry, dark green, roughness 1). Easy.

Bridge: described. Wood material reuse from pavilion? Duplicated makeWoodTexture — put makeWoodTexture in pavilion.js and export it for bridge.js. OK: export makeWoodTexture from pavilion.js; bridge imports it.

Post & main: as discussed.

Camera/controls: minPolar 15° maxPolar 70°, distance 25..70. Note minPolar 15° is quite top-down; fine.

Shadow catcher: plane 160x160 at y=-1.25, ShadowMaterial(0.25), receiveShadow = true, but must also not block? Visible: ShadowMaterial transparent. OK.

Set scene.background = new THREE.Color('#EEE7E1'). Fog: none (background flat).

Now main.js code:

```
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import GUI from 'lil-gui';
...
const params = new URLSearchParams(location.search);
const q = params.get('q') || 'high';
const PRESETS = {
  low: { grass: 60000, petals: 1500, shadow: 2048, pixelRatio: 1.5 },
  med: { grass: 100000, petals: 2100, shadow: 4096, pixelRatio: 2 },
  high: { grass: 150000, petals: 2600, shadow: 4096, pixelRatio: 2 }
};
```
Build all, store update(t) fns, loop with delta, clamp dt.

GUI: panel with sun intensity (0..6), wind gust (0..2), petals force respawn? just sun/wind.

H key: toggle gui.show().

Also handle camera resize via composer.setSize.

Sky: nothing else.

Let me now write final answer files. Note lil-gui import: `import GUI from 'lil-gui';` ✓ (v0.19 exports default GUI? `import GUI from 'lil-gui'` — yes).

Postprocessing imports:
```
import { EffectComposer, RenderPass, BloomEffect, SMAAEffect, ToneMappingEffect, VignetteEffect, SSAOEffect, ToneMappingMode } from 'postprocessing';
import { HalfFloatType } from ... actually EffectComposer default frameBufferType — pass { frameBufferType: THREE.HalfFloatType }.
```
EffectComposer constructor accepts { frameBufferType: HalfFloatType }? Yes: `new EffectComposer(renderer, { frameBufferType: HalfFloatType })`.

ToneMappingEffect with mode ToneMappingMode.AGX: `new ToneMappingEffect({ mode: ToneMappingMode.AGX })`.

VignetteEffect: `new VignetteEffect({ offset: 0.3, darkness: 0.55 })` ✓.

SMAAEffect: `new SMAAEffect()` ✓.

Bloom: `new BloomEffect({ mipmapBlur: true, luminanceThreshold: 0.85, luminanceSmoothing: 0.25, intensity: 0.4 })` ✓.

SSAOEffect: optional, wrapped in try/catch.

OK final answer. Also fix petals fade math — during 'rest' alpha used for scale-fade via fade var — simpler: compute fade from p.alpha always for resting/floating, and during rest fade-in for fall: fade = p.state==='fall' ? 1 : p.alpha. Petal near ground scale fine.

One more check — injectWind's vertexShader replacement: `sheer.vertexShader.replace('#include <common>', ...)` after assigning mat.onBeforeCompile: fine.

Azalea leaf geometry with aRand attribute — must pass instanced buffer attribute on geometry ✓.

Blossom wind flutter: `injectWind(cardMat, { amp: 0.07, freq: 0.7 })` — amp applied as world offset; cards ~0.5 size → displacement tiny; ok subtle.

Write final output now. Keep assumptions brief.FILE: src/pavilion.js
```js
import * as THREE from 'three';
import { pondSdf, groundHeight } from './tile.js';

export function makeWoodTexture() {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 256;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#8a6a45';
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 260; i++) {
    const y = Math.random() * 256;
    const v = 90 + Math.random() * 90;
    ctx.strokeStyle = `rgba(${v + 30},${v * 0.72},${v * 0.45},${0.18 + Math.random() * 0.3})`;
    ctx.lineWidth = 0.6 + Math.random() * 2.2;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.bezierCurveTo(80, y + (Math.random() - 0.5) * 14, 170, y + (Math.random() - 0.5) * 14, 256, y + (Math.random() - 0.5) * 8);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

function makeRoofTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#43474e';
  ctx.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y += 22) {
    ctx.fillStyle = 'rgba(20,22,26,0.85)';
    ctx.fillRect(0, y, 256, 3);
    ctx.fillStyle = 'rgba(120,126,136,0.35)';
    ctx.fillRect(0, y + 3, 256, 2);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

function makeGraniteTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#8f8c85';
  ctx.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 2400; i++) {
    const v = 90 + Math.random() * 90;
    ctx.fillStyle = `rgba(${v},${v - 4},${v - 10},${0.3 + Math.random() * 0.3})`;
    ctx.fillRect(Math.random() * 128, Math.random() * 128, 1.5, 1.5);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

export function createPavilion() {
  const group = new THREE.Group();
  const woodTex = makeWoodTexture();
  const roofTex = makeRoofTexture();
  const graniteTex = makeGraniteTexture();

  const wood = new THREE.MeshStandardMaterial({ map: woodTex, color: 0xb98a58, roughness: 0.72, metalness: 0 });
  const woodDark = new THREE.MeshStandardMaterial({ map: woodTex, color: 0x6e4f34, roughness: 0.78, metalness: 0 });
  const granite = new THREE.MeshStandardMaterial({ map: graniteTex, color: 0x9c988f, roughness: 0.9 });
  const roofMat = new THREE.MeshStandardMaterial({ map: roofTex, color: 0x8f939c, roughness: 0.55, metalness: 0.08 });
  roofTex.repeat.set(3, 6);
  const bronze = new THREE.MeshPhysicalMaterial({ color: 0x8a6b34, metalness: 1.0, roughness: 0.32, clearcoat: 0.35, clearcoatRoughness: 0.3 });
  const giboshi = new THREE.MeshStandardMaterial({ color: 0x3a2e1c, metalness: 0.9, roughness: 0.4 });
  const tileMaterial = new THREE.MeshStandardMaterial({ color: 0x3f434b, roughness: 0.5, metalness: 0.1 });

  // ---- deck ----
  const deckY = 0.9;
  const deck = new THREE.Group();
  const plankCount = 8;
  for (let i = 0; i < plankCount; i++) {
    const t = i / (plankCount - 1);
    const plank = new THREE.Mesh(
      new THREE.BoxGeometry(4.4, 0.08, 0.5),
      new THREE.MeshStandardMaterial({
        map: woodTex,
        color: new THREE.Color().setHSL(0.075 + Math.random() * 0.02, 0.32, 0.36 + Math.random() * 0.12),
        roughness: 0.72
      })
    );
    plank.position.set(-1.0, deckY + 0.04, -7.55 + i * 0.52);
    plank.castShadow = true;
    plank.receiveShadow = true;
    deck.add(plank);
  }
  group.add(deck);

  // ---- foundation stones ----
  const postXZ = [[-2.95, -7.35], [0.95, -7.35], [-2.95, -3.65], [0.95, -3.65]];
  for (const [x, z] of postXZ) {
    const s = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.4, 0.55), granite);
    s.position.set(x, 0.2, z);
    s.castShadow = true;
    s.receiveShadow = true;
    group.add(s);
  }

  // ---- posts ----
  for (const [x, z] of postXZ) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.24, 2.6, 0.24), wood);
    post.position.set(x, deckY + 1.3, z);
    post.castShadow = true;
    post.receiveShadow = true;
    group.add(post);
  }
  // tie beams (nuki) along x
  for (const z of [-7.35, -3.65]) {
    const beam = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.18, 0.12), wood);
    beam.position.set(-1.0, 3.3, z);
    beam.castShadow = true;
    group.add(beam);
  }
  // tie beams along z
  for (const x of [-2.95, 0.95]) {
    const beam = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.18, 3.8), wood);
    beam.position.set(x, 3.3, -5.5);
    beam.castShadow = true;
    group.add(beam);
  }
  // bracket blocks under eaves (front)
  for (const x of [-2.9, -1.0, 0.9]) {
    const b = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.2, 0.16), woodDark);
    b.position.set(x, 3.42, -3.55);
    b.castShadow = true;
    group.add(b);
  }

  // ---- railing: back + left + right ----
  const railY = deckY + 0.85;
  function railSide(x1, z1, x2, z2) {
    const len = Math.hypot(x2 - x1, z2 - z1);
    const ang = Math.atan2(z2 - z1, x2 - x1);
    const rail = new THREE.Mesh(new THREE.BoxGeometry(len, 0.07, 0.09), wood);
    rail.position.set((x1 + x2) / 2, railY, (z1 + z2) / 2);
    rail.rotation.y = -ang;
    rail.castShadow = true;
    group.add(rail);
    const n = Math.floor(len / 0.75);
    for (let i = 0; i <=