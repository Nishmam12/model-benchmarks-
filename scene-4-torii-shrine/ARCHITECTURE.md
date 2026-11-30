# Architecture contract (all modules MUST follow this)

## Versions (exact)
- three 0.187.0: import addons from `three/addons/...` (e.g. `three/addons/controls/OrbitControls.js`, `three/addons/loaders/HDRLoader.js` (NOT RGBELoader, deprecated), `three/addons/utils/BufferGeometryUtils.js` → `mergeGeometries`, `three/addons/geometries/RoundedBoxGeometry.js`).
- postprocessing 6.39.6: `EffectComposer, RenderPass, EffectPass, NormalPass, SSAOEffect, BloomEffect, SMAAEffect, SMAAPreset, ToneMappingEffect, ToneMappingMode (has AGX), VignetteEffect` all exist. When post is on, `renderer.toneMapping = THREE.NoToneMapping` (tone mapping happens in ToneMappingEffect).
- lil-gui 0.21.0 (`import GUI from 'lil-gui'`), vite 8.
- No other dependencies.

## Module pattern
Every feature module exports ONE factory:
```js
export function createX(ctx) { /* build */ return { object, update }; }
// object: THREE.Object3D added to ctx.scene by main.js
// update(dt, t): optional per-frame function (dt, t in seconds). Must not allocate (no `new` per frame).
```
`ctx` (built in main.js) = `{ THREE, scene, renderer, camera, quality, wind, gui, textures, sunDir }`
- `quality`: preset object, see main.js section.
- `wind`: from `wind.js`.
- `gui`: a lil-gui folder for this module (may be ignored).
- `textures`: from `textures.js`.
- `sunDir`: THREE.Vector3 normalized, direction FROM scene TO the sun.

Shared, no factory:
- `src/layout.js`: all coordinates + terrain/pond math (pure functions, no THREE objects except imports of math types).
- `src/wind.js`: shared wind.
- `src/textures.js`: texture loading.

## layout.js (single source of truth for positions) — SCENE 4 VALUES
Exports (names and signatures identical to scene 5; other modules import them):
- `TILE_HALF = 10`, `SLAB_DEPTH = 0.45`, `WATER_LEVEL = -0.06`.
- `POND_POINTS`, `pondOutline` (160 pts), `pondSDF(x,z)` (negative inside), `smoothstep`, `fbm`, `mulberry32`: as scene 5 (see SPEC.md for the scene-4 outline).
- `pondDepth(x, z)`: 0 outside; inside `0.35 * smoothstep(0, 1.0, -sdf)`.
- `terrainHeight(x, z)`: fbm micro-undulation scaled to ±0.03 m, minus pond basin + bank (same bank rule as scene 5, continuous).
- `OBJECTS` (scene 4):
  - `gate: { x: 0.3, z: -6.0, platform: [4.2, 3.0, 0.30], postSpacing: 2.6, postHeight: 3.4, postRadius: 0.14, steps: { count: 3, width: 1.8, rise: 0.10, run: 0.40, startZ: -4.5 } }` (opening faces +z)
  - `figure: { x: 0.4, z: 2.4, yaw: Math.PI, stoneR: 0.7 }` (faces -z)
  - `path: [[0.3,-2.85],[0.05,-2.2]]`
  - `bridge: { x: -7.4, z: 5.2, yaw: 0, length: 3.0, rise: 0.18, width: 0.9 }`
  - `lanterns: [{x:5.5,z:6.1,type:'tall'},{x:-4.8,z:-4.3,type:'short'},{x:7.9,z:0.1,type:'short'}]`
  - `rocks`: from SPEC, as `{x,z,r,seed}` with seeds 1..7
  - `shrubs`: from SPEC, as `[x, z]`
  - `trees`: from SPEC (seeds 41..48)
  - `lilyPads: []`, `lawnStones: []`, `azalea: null` (kept so old readers do not crash)
- `grassDensity(x, z)`: 0..1. 0 inside pond and within 0.1 m; ramps to 1 by 0.6 m; 0 on path slabs (0.45 m), under the gate platform + steps footprint (+0.2 m), under rocks (r*0.9), within 0.5 m of any lantern, within 0.3 m of any shrub; 0 outside the tile.

## wind.js
```js
export const wind = {
  uniforms: { uTime: {value:0}, uWindDir: {value: new THREE.Vector2(0.8, 0.6).normalize()}, uWindStrength: {value: 1.0} },
  update(t) {},            // sets uTime
  sample(x, z, t, out) {}, // JS mirror of the GLSL gust: writes a THREE.Vector2 into `out` (no allocation)
};
export const windGLSL = `...`; // GLSL source defining: vec2 windAt(vec3 worldPos) using uTime, uWindDir, uWindStrength
                               // = coherent travelling gust wave (low freq along uWindDir) + small turbulence. Units m/s-ish, |w| ≲ 1.5.
```
Every shader that uses wind declares the three uniforms itself and includes `windGLSL`, and shares the SAME uniform objects (`material.uniforms.uTime = wind.uniforms.uTime` inside onBeforeCompile).

## textures.js
```js
export function createTextures(renderer) -> {
  pbr(name, repeat = 1) -> { map, normalMap, roughnessMap, aoMap }, // loads /textures/<name>/{diff,nor,rough,ao}.jpg; map is SRGBColorSpace; RepeatWrapping; anisotropy = renderer max; cached per name+repeat
  hdr(url) -> Promise<THREE.Texture>                                   // HDRLoader + PMREMGenerator → env texture
}
```
On load error: log one console.warn and keep a neutral 1×1 DataTexture so nothing stalls.
Available sets (in public/textures/): `bark_brown_02`, `brown_mud_leaves_01` (soil), `rock_surface` (granite), `weathered_planks` (wood), `coast_sand_rocks_02` (pond bed), `forest_ground_04`. HDRI: `/hdri/sky_1k.hdr`.

## main.js responsibilities
- Quality from `?q=low|med|high` (default high):
  `low: {grass:60000, petals:1000, shadow:2048, pixelRatio:1, ssao:false, blossomsPerTree:900}`
  `med: {grass:100000, petals:2000, shadow:2048, pixelRatio:1.5, ssao:true, blossomsPerTree:1400}`
  `high:{grass:150000, petals:3000, shadow:4096, pixelRatio:2, ssao:true, blossomsPerTree:2000}`
- Renderer: WebGL2 `WebGLRenderer({antialias:false, powerPreference:'high-performance'})`, `outputColorSpace = SRGBColorSpace`, pixel ratio `min(devicePixelRatio, quality.pixelRatio)`, `shadowMap.enabled = true`, `PCFShadowMap` (PCFSoftShadowMap was REMOVED in three r187 and logs a warning). Background color `#EEE7E1` (scene.background).
- Camera: as scene 5 (see main.js).
- Builds ctx, calls each factory, adds `.object`, calls every `update(dt, t)` each frame, then `post.render(dt)` (or renderer.render if post missing).
- lil-gui hidden by default, toggled with the H key.
- `window.__stats = { fps, calls, triangles }` updated twice a second (from `renderer.info.render`; set `renderer.info.autoReset = false` and call `renderer.info.reset()` at frame start so counts include all passes).
- Resize handling.

## Shadows
- Every solid object: `castShadow = true` and `receiveShadow = true`, except grass blades (receive only), water (neither), petals (cast only on high).
