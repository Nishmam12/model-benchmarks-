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

## layout.js (single source of truth for positions)
Exports:
- `TILE_HALF = 10`, `SLAB_DEPTH = 1.2`, `WATER_LEVEL = -0.12`.
- `POND_POINTS`: array of [x, z] (closed outline, smoothed by a closed centripetal Catmull-Rom):
  `[-1.2,0.0],[0.4,0.5],[1.8,1.6],[2.6,3.0],[2.6,4.4],[1.6,5.2],[0.0,5.6],[-2.0,5.9],[-4.0,6.0],[-6.0,5.5],[-7.6,5.4],[-8.9,4.9],[-9.5,3.8],[-9.2,2.6],[-8.0,1.6],[-6.9,0.9],[-6.7,-0.6],[-6.6,-1.8],[-6.0,-2.6],[-5.3,-2.5],[-5.0,-1.6],[-4.9,-0.8],[-4.2,-0.1],[-2.4,0.0]`
- `pondOutline`: the smoothed outline as an array of 160 [x, z] points (computed once at import).
- `pondSDF(x, z)`: signed distance in metres to `pondOutline`; NEGATIVE inside the pond.
- `pondDepth(x, z)`: 0 outside; inside, `maxDepth * smoothstep(0, 1.8, -sdf)` with maxDepth = 1.1 (sloping banks, 0.8–1.2 m deep centre).
- `terrainHeight(x, z)`: grass surface height: FBM micro-undulation (±0.08 m, deterministic, no Math.random) minus the pond basin: `h = fbm - (pondDepth(x,z) + bank)` where bank lowers the ground smoothly from 0 at sdf = +0.35 to WATER_LEVEL - 0.05 at sdf = 0, so the bank meets the water. Must be continuous.
- `OBJECTS`: plain data for every placed object (positions [x, z], sizes, rotations in radians, seeds):
  - `pavilion: { x: -1, z: -5.5, deck: 4, deckTop: 0.9, ridge: 5 }` (front faces +z)
  - `path: [[-1,-3.0],[-1.1,-2.3],[-0.9,-1.6],[-1.1,-0.9],[-1.0,-0.3]]` slab centres (size ≈ 0.7 × 0.5 m)
  - `bridge: { x: -5.4, z: -1.6, yaw: -Math.PI/4, length: 3.5, rise: 0.5, width: 1.0 }` (long axis along world (1,0,1))
  - `lilyPads: [[-2.2,2.6,0.45],[-0.6,3.8,0.38],[-3.6,4.4,0.42]]` ([x, z, radius])
  - `lantern: { x: 2.9, z: 5 }`
  - `rocks: [{x:2.3,z:0.2,r:0.95,seed:1},{x:-7.6,z:-1.8,r:0.6,seed:2},{x:1,z:5.6,r:0.55,seed:3},{x:-7,z:6,r:0.6,seed:4},{x:-8,z:-8.4,r:0.6,seed:5}]`
  - `lawnStones: [[-2,7.8],[-9,-3.4]]`
  - `azalea: { x: -5.6, z: 7, r: 0.8 }`
  - `trees: [{x:-6.2,z:-8.4,h:6.8,seed:11},{x:-7,z:-4.8,h:5.2,seed:12},{x:4.4,z:-3.4,h:6.2,seed:13},{x:6.2,z:-6,h:7.5,seed:14},{x:7,z:-1.3,h:6.4,seed:15},{x:6.9,z:2.4,h:6.0,seed:16},{x:4.4,z:7.2,h:5.6,seed:17},{x:8,z:7.6,h:6.0,seed:18}]`
- `grassDensity(x, z)`: 0..1. 0 inside the pond and within 0.1 m of it; ramps to 1 by 0.8 m from the water (sparser near water); 0 on path slabs, lawn stones, under the pavilion deck footprint (+0.3 m), under rocks (r * 0.9), within 0.15 m of the lantern base (0.45 m radius), under the azalea; 0 outside the tile.
- `mulberry32(seed)`: deterministic PRNG returning a function → [0,1).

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
- Camera `PerspectiveCamera(20, aspect, 0.5, 300)`, position (-35.53, 23.77, 35.53), target (0, 1.4, 0). (Fitted to the reference: near-orthographic long lens, about 24° elevation. The spec's fov 30 at (-27.5, 22.5, 27.5) gave too much perspective and too small a tile.) OrbitControls: damping, minPolarAngle 15°, maxPolarAngle 70°, minDistance 25, maxDistance 70.
- Builds ctx, calls each factory, adds `.object`, calls every `update(dt, t)` each frame, then `post.render(dt)` (or renderer.render if post missing).
- lil-gui hidden by default, toggled with the H key.
- `window.__stats = { fps, calls, triangles }` updated twice a second (from `renderer.info.render`; set `renderer.info.autoReset = false` and call `renderer.info.reset()` at frame start so counts include all passes).
- Resize handling.

## Shadows
- Every solid object: `castShadow = true` and `receiveShadow = true`, except grass blades (receive only), water (neither), petals (cast only on high).
