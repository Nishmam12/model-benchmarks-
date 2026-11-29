# Scene 5: Sakura Pavilion

An interactive isometric Three.js diorama: a tile of lawn and soil with a refractive pond, eight procedural cherry trees, a lacquered pavilion with a tiled roof, an arched bridge, rocks, lily pads and falling petals, rendered with a full post-processing chain.

**Every file in `src/` was written by a locally hosted model (Inkling-2-Mini), supervised by Claude Opus 5.5.** See the [repo README](../README.md) for the method and [`../bench-results/2026-11-29-isometric-dioramas.md`](../bench-results/2026-11-29-isometric-dioramas.md) for the log. `SPEC.md` is the brief; `ARCHITECTURE.md` is the module contract the worker was held to; `reference.png` is the reference image.

![Golden look](../bench-results/shots/s5-p12a-golden.png)

## Run it

```bash
npm install
npm run dev        # Vite prints the local URL
npm run build      # production build into dist/
```

Stack: three 0.187, postprocessing 6.39.6, lil-gui 0.21, Vite 8. Needs a WebGL2 browser.

## URL options

| Option | Values | Default |
|---|---|---|
| `?q=` | `low`, `med`, `high` (grass count, petals, shadow size, pixel ratio, SSAO) | `high` |
| `?look=` | `golden`, `natural`, `moody` | `golden` |
| `?debug` | exposes `window.__debug = { scene, renderer, camera, post }` for console tuning | off |

## Controls

- **Mouse:** orbit / zoom (limited to keep the diorama framed).
- **Side panel** (docked right, visible by default): look presets, sun azimuth/elevation/colour/intensity, sky and ambient light, fog, bloom/vignette/SSAO/brightness/contrast/saturation, wind, pause and time scale, auto-rotate, FOV, per-object visibility, PNG screenshot, quality. Stats (fps, draw calls, triangles) and per-module settings are at the bottom of the panel.
- **`H`** shows or hides the panel. **`L`** cycles the looks.

## Layout

```
src/
  main.js          renderer, camera, looks, module loop, render loop
  ui.js            side control panel
  layout.js        shared scene data (pond outline, object positions, terrain)
  lighting.js  tile.js  grass.js  water.js  trees.js  blossoms.js  treeGen.js
  pavilion.js  roof.js  bridge.js  props.js  props/*  petals.js  wind.js
  textures.js  post.js
public/            PBR texture sets + sky HDRI (CC0-style assets, see repo README)
```

Each module exports `createX(ctx)` returning `{ object, update }`; see `ARCHITECTURE.md`.
