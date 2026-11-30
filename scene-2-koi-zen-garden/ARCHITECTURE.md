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

## layout.js (single source of truth for positions) — SCENE 2 VALUES
Exports (names and signatures identical to before; other modules import them):
- `TILE_HALF = 10`, `SLAB_DEPTH = 0.6`, `WATER_LEVEL = -0.10`.
- `POND_POINTS`, `pondOutline` (160 pts), `pondSDF(x,z)` (negative inside), `smoothstep`, `fbm`, `mulberry32`: unchanged algorithms (scene-2 outline in SPEC.md).
- `pondDepth(x, z)`: 0 outside; inside `0.8 * smoothstep(0, 1.4, -sdf)`.
- `terrainHeight(x, z)`: fbm × 0.5, minus pond basin + bank (same continuous bank rule).
- NEW `SAND_POINTS` (raw polygon from SPEC.md) and `sandSDF(x, z)`: signed distance to the raw polygon (no smoothing), negative inside.
- `OBJECTS` (scene 2):
  - `trees`, `pines` (`{x,z,h,seed}`), `waterfall: {x,z,height,width}`
  - `lanterns`: `{x,z,type}` with type 'tall' | 'short' | 'basin', optional `platform: true`
  - `rocks` `{x,z,r,seed}` (seeds 1..12), `path` `[[x,z],...]`, `lilyPads` `[[x,z,r],...]`, `shrubs` `[[x,z,r],...]`
  - `koi: { count: 5, minEdge: 0.6 }`
  - `lawnStones: []`, `azalea: null`
- `grassDensity(x, z)`: 0..1. 0 outside tile; 0 if pondSDF < 0.1, ramp `smoothstep(0.1, 0.6, sdf)`; 0 where `sandSDF < 0.08`; 0 on path slabs (0.45 m), under rocks (r*0.9), within 0.5 m of a lantern (1.0 m if it has a platform), within shrub r, within 1.6 m of the waterfall centre.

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
