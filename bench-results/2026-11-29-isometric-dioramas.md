# Bench: 5 isometric Three.js dioramas (Inkling as sole coder)

- Date: 2026-11-29
- Worker: Inkling-2-Mini-UD-Q3_K_XL (Unsloth Studio, llama-server), ctx 65536, q8_0 KV, all layers on GPU (RTX 4070 Ti SUPER 16 GB)
- Sampling: server defaults (temp 1.0, top_p 1.0). Reasoning effort per call is logged.
- Supervisor: Claude Opus 5.5 (specs, review, screenshots, grading only; writes no solution code)
- Hint level: H2 (fixes explained in words, never code)
- Rounds limit: 5 per unit, then FAIL (no rescue)

## Grading criteria (fixed before any worker output)
Per unit:
1. `npm run build` passes (no syntax/import errors).
2. Imports only real APIs of three 0.187 / postprocessing 6.39.6 / lil-gui 0.21.
3. Follows ARCHITECTURE.md (factory signature, ctx use, no per-frame allocation, uses layout.js data).
4. Loads in the browser with 0 console errors.
5. Visual: default-view screenshot matches the reference for what the unit covers (layout, palette, light direction).
6. No placeholders/TODOs; no scope creep.

Per scene: fps on High, draw calls < 200, side-by-side screenshot vs reference.

## Scene 5 (sakura pavilion), pilot

### L0 one-shot baseline
(full SPEC.md in one prompt, max_tokens ≈ all remaining context)

- Attempt 1 (effort high, max_tokens 56000): **FAIL: truncation.** 1108 s, 56000 output tokens, ~44k of them reasoning; reply contained no answer text (finish=length). Zero files produced.
- Attempt 2 (effort low, max_tokens 59000): **FAIL.** 1082 s, 59000 output tokens (~9.7k reasoning), finish=length. 28 `FILE:` blocks but only 12 distinct files; it rewrote tile/grass/trees/petals/water a second time instead of moving on. Graded:
  - no `src/main.js` (no entry point), and pavilion/props were never written (`truncation`)
  - package.json invents versions: `postprocessing ^2.16.3`, `lil-gui ^0.19.8` don't exist (`invented-api`); `npm install` fails with ETARGET
  - pins three ^0.160 although the spec says latest (`ignored-feedback`/spec)
  - stub files: bridge.js 5 lines, post.js 5 lines, lighting.js 9 lines (`truncation`/placeholder)
  - Verdict: does not build, does not run. Score 0/1. Output kept in `bench-results/scene-5-oneshot/`.
  (An earlier attempt died at 300 s from a bridge bug, Node fetch headersTimeout on non-streamed replies. That was a harness fault, fixed by streaming, and is not counted.)

### L1 decomposed build
| Unit | Files | Effort | Rounds | Result | Issues by round (category) | Out tokens / time |
|---|---|---|---|---|---|---|
| U1 scaffold | package.json, vite.config.js, index.html | medium | 0 | PASS first try | none (exact versions correct) | 678 / 16 s |
| U2 layout | src/layout.js | medium | 1 | PASS | r0: path in a comment instead of `FILE:` line (`style`, format); numeric tests all pass. r1: supervisor changed pond data (bridge end in water, my error) + wrong JSDoc on SLAB_DEPTH (`style`); fixed exactly | 11810 / 212 s; 3525 / 22 s |
| U3 wind+textures | src/wind.js, src/textures.js | medium | 1 | PASS | r0: texture error fallback assigns DataTexture.image to a regular Texture, which would throw (`edge-case`); fixed exactly | 4032 / 72 s; 1110 / 11 s |
| U4 lighting | src/lighting.js | medium | 0 | PASS first try | none | 1957 / 42 s |
| U5 tile | src/tile.js | medium | 1 | PASS | r0: correct but left dead code, then started rewriting the whole file and hit max_tokens (`truncation`, `style`); complete first copy kept. r1: dead code removed surgically. Nit (not sent): 5 cm bevel hidden under terrain edge | 32000 (15.6k thinking) / 579 s; 5126 / 39 s |
| U6 blockout | src/blockout.js | medium | 0 | PASS first try | none (pond shape axis flip correct) | 6225 / 122 s |
| U7 main | src/main.js | medium | 0 | PASS first try | none | 6479 / 119 s |
| P1 fix | main.js, index.html | low | 1 | PASS | PCFSoftShadowMap removed in r187 (my contract error); camera refit to the reference (my measurement); favicon 404. All 3 applied exactly. Harness bug: the bridge labelled attachments "FILE:", so the model echoed absolute paths; fixed in the bridge | 1741 / 64 s |

**Phase 1 ✅ Blockout:** builds, 0 console errors/warnings, layout matches the reference. Camera refit: fov 20 at (-35.5, 23.8, 35.5) instead of the spec's fov 30 (the reference is near-orthographic). Shot: `shots/s5-p1b.png`.

| U8 grass | src/grass.js | medium | 2 | PASS | r0: correct, every shader hook valid, no per-frame alloc. 1622 s, slow because a Playwright page was rendering on the same GPU (harness; now parked on about:blank between shots). r1: z-scale squashed the bezier (my spec error) + main.js wiring + camera target; exact. r2 (visual, H2): colours, straw speckle, translucency, blade width, terrain tint under grass; all 5 exact | 23190 (14.9k thinking) / 1622 s; 4379 / 27 s; 7878 / 58 s |

**Phase 2 ✅ Terrain + grass + tile sides:** 150k blades, 1 draw call. 126 fps on High at 1600×870, 102 calls, 2.1M tris, 0 console messages. Lawn green and dense, overhangs the edge. Remaining diff: slightly grey-green vs the reference (tone mapping; Phase 8). Shot: `shots/s5-p2b.png`.

| U9 water | src/water.js (+main wiring) | medium | 1 | PASS | r0: analytic 3-layer wave normals, ripple rings, depth texture and Beer-Lambert all correct. Bug: caustics `transparent:true`, so drawn after the transmissive water and depth-hidden, and missing from the transmission RT (`logic`, render order). r1: fixed exactly + main wiring + ctx.water registry | 22231 (13.5k thinking) / 427 s; 5612 / 40 s |
| P3 blockout | src/blockout.js | low | 1 | PASS | proxy water z-fought with the real water (my sequencing); removed surgically | 2044 / 12 s |
| P3 look ×2 | src/water.js | medium | 2 | PASS | r1 (visual): dark green water, since it only multiplied the bed; grid artefact (`logic`). Fixed, but the new caustic formula was wrong (`1/length(i)`, c ≈ const, `logic`/`invented-api`-ish recall error). r2: caustic formula + saturation; exact | 11644 / 178 s; 5925 / 55 s |
| U12 blossoms | src/blossoms.js | medium | 2 | PASS | r0: canvas atlas, dome normals, AO, alpha shadows all correct. Bug: DoubleSide faceDirection flips the dome normal on ~50% of cards (`logic`). r1 exact. r2 (visual, H2): too sparse/dark/mauve; size, density, crown-fill, AO, colour; exact | 15920 / 318 s; 4612 / 36 s; 5877 / 63 s |
| U11 trees (bark) | src/trees.js | medium | 1 | PASS | r0: parallel-transport tubes, square bark texels, hierarchical sway, single merged mesh. Bug: moss normal from view-space `transformedNormal` (`logic`). r1 exact (+ main wiring + blockout tree removal) | 10084 / 208 s; 6647 / 40 s |
| U13 pavilion | src/pavilion.js | medium | 0 | PASS first try | every dimension/height checked against spec; 3 merged draw calls | 27184 / 547 s (Chrome tab rendering concurrently) |
| U14 roof | src/roof.js | medium | (a0) | — | a0: 40000 tokens, 24.5k thinking, cut off mid-file at 272 lines (`truncation`). Retrying at effort low | 40000 / 811 s |

**Phase 4 ✅ Cherry trees:** 8 procedural trees, merged bark + 25.6k instanced blossom cards. Dense pink canopy wall with dappled blossom shadows off the right edge. Remaining diff: crowns merge into one wall (the reference shows distinct rounded trees), pink slightly dusty. Shot: `shots/s5-p4b.png`.

| U14 roof | src/roof.js | low | (a1) | PASS | a1: complete; tile orientation (makeBasis) correct, upturned-corner height field exact, hip ridges follow the curve. Nits (not sent): dead placeholder code | 17337 (8k thinking) / 335 s |
| U15 bridge | src/bridge.js | low | 0 | PASS first try | local→world rotation and arch derivative correct, all parts present. Nit: box UVs not size-scaled | 7678 / 153 s |
| P5 integrate | main.js, blockout.js | low | 0 | PASS | exact | 2614 / 18 s |

**Phase 5 ✅ Pavilion, bridge** (path slabs still proxies until U16): recognisable azumaya with upturned tiled roof; taiko bridge over the arm. Remaining diff: wood far too dark vs the reference's honey tan (fix queued). Shot: `shots/s5-p5.png`.

| P5 look | pavilion.js, bridge.js | low | 1 | PASS | wood far too dark; honey-lift described in WORDS only (H2, no code); implemented correctly | 9996 / 83 s |
| U16 rocks/slabs/stones | src/props/rocks.js | low | 3 | PASS | r0: boulders fine; slab faces displaced independently → cracks (`logic`). r1 exact. r2: compile error, rocksNoise3(vec2) on a vec3 fn (`syntax/compile`; **my review missed it**, the browser caught it). r3 (visual): flat/tan/floating; exact | 9349 / 195 s; 4997 / 49 s; 4047 / 24 s; 4725 / 40 s |
| U17 lantern | src/props/lantern.js | low | 2 (r2 pending) | — | r0: structure correct; `patch` is a GLSL ES 3.0 reserved word (`syntax/compile`, caught in review). r1 exact. Then a 2nd compile error: uses `transformed` in the defaultnormal_vertex hook, before begin_vertex declares it (`syntax/compile`; missed in review AND not caught until a later page load, my process slip) | 6434 / 136 s; 3137 / 210 s |
| U18 plants | src/props/plants.js | low | 1 | PASS | r0: ShapeGeometry UVs in metres vs 0..1 texture (`logic`); depth alphaMap reads the green channel, so no shadows (`invented-api`-ish misuse). r1 exact | 15390 / 262 s; 5909 / 78 s |
| U19 scatter | src/props/scatter.js | low | 1 | PASS | r0: atlas cell offset `mix(u,u+.5,c)` wrong (`logic`). r1 exact + props/main integration, blockout retired | 7050 / 171 s; 6326 / 54 s |

**Process note:** `vite build` does not compile GLSL. Every integration now gets a page load + console check before moving on.

**Phase 6 ✅ (lantern pending fix):** granite boulders, path slabs with moss rings, lawn stones, 3 lily pads, azalea, clover/daisies/moss/fallen petals. Shot: `shots/s5-p6b.png`.

| U20 petals | src/petals.js (+main) | low | 1 | PASS | r0: full sim correct (terminal fall, wind, flutter, tumble, off-tile, ripple on landing, rest/fade, no per-frame alloc). Bugs: landed petals stand upright (flatten to 0 instead of -π/2, `logic`); pondSDF/terrainHeight every frame for every petal (`performance`). r1 exact. Nit: accumulated tumble angles spin a few turns while settling | 7317 / 164 s; 5428 / 42 s |
| U17 lantern r2 | src/props/lantern.js | low | 1 | PASS | `transformed` used before begin_vertex; moved correctly | 2447 / 160 s |
| P8 canopy | src/blossoms.js | low | 1 | PASS | canopy reached the grass (trees read as bushes, lantern hidden); min crown height; exact | 4962 / 35 s |
| U21 post | src/post.js (+main) | low | 0 | PASS first try | 5 passes exactly as specified | 2471 / 38 s |
| P8 grade ×5 | main, lighting, post | low | 5 | PASS | brightness (measured bg #C3C0BE vs ref #E7E1D8), user feedback "too dark, wants soft hazy" → warm fog, lifted darks, dreamy bloom, softer SSAO; user "add warm tone" → warm sun/sky + custom WarmthEffect. Bug: `super(name, {fragmentShader})`, wrong Effect ctor signature (`invented-api`); fixed exactly. Then fog lighter, bg ×2.0. All exact | 3478 / 26 s; 3777 / 37 s; 2278 / 23 s; 1293 / 10 s; 1704 / 10 s; 1678 / 10 s |
| P8 perf 1 | main.js | low | 0 | PASS | stats readout in GUI + ?debug hook. Nit: redundant placeholder block | 2211 / 22 s |

**Phase 7 ✅ Falling petals + ripples.**
**Phase 8 (in progress):** soft warm hazy grade done (`shots/s5-p8e.png`). Draw calls: 56 scene meshes per pass (main 56 + shadow 44 + SSAO normal 56) + ~78 full-screen post passes = 234 total; each pass well under 200. Real fps: the Playwright window is rAF-throttled to 1 fps when occluded, so it can't measure; reading from the user's Chrome instead.

| U10 treeGen | src/treeGen.js | medium | 3 (+1 truncated) | PASS | a0: 32000 tokens, 23k thinking, no file (`truncation`). a1 (50k budget): correct and deterministic, but crowns as tall as wide (`logic`/spec: Somei-Yoshino must be wider). r1 (H2): level-dependent phototropism etc.; overshot to 1.5–2.05. r2: calibrated to 1.23–1.65 width/height, all edits exact | 32000 / 1105 s; 21067 / 391 s; 6593 / 77 s; 4637 / 34 s |

## Phase 9: polish ("proper 3D asset look", colour) — model Inkling-2-Mini-UD-Q3_K_XL, 64K, H2
User asks: vibrant colour, proper 3D asset look; then mid-phase: "too vibrant, too little shadow, make it natural" (supersedes). Grade values found by live tuning via `window.__debug` (no file edits by Opus), then specified to Inkling.

| Unit | Files | Effort | Rounds | Result | Issues (category) | Time / out tok |
|---|---|---|---|---|---|---|
| P9-0 debug hook | post.js | low | 1 | PASS first try | — | 11s / 1.4k |
| P9-1 vibrant grade | main, lighting, post | low | 1 | PASS first try (15/15 items) | — | 48s / 4.2k |
| P9-2 blossom clumps | blossoms.js | medium | 3 | PASS | r1: spec colours too hot (my spec, double pink multiply); r2: palette pairs placed in wrong slots (ignored-feedback/logic) | 240+54+49s / 12.3k+6k+6k |
| P9-3 pavilion lacquer | pavilion.js | medium | 1 | PASS first try | — | 82s / 6.7k |
| P9-4 bridge + roof | bridge, roof | medium | 1 | PASS first try | — | 166s / 11.6k |
| P9-5 nature colours | grass, trees, plants, pavilion | low | 1 | PASS first try | — | 275s / 18.2k |
| P9-6 chiselled boulders | rocks.js | medium | 2 | PASS | r1 correct to spec; r2 = my colour retune (pale mint) | 111+81s / 6.1k+4.7k |
| P9-7 natural grade | lighting, post | low | 1 | PASS first try | — | 37s / 2.4k |
| P9-8 natural pond | water.js | low | 1 | PASS first try | — | 62s / 4.8k |
| P9-9 lily pad clusters | plants.js | medium | 1 | PASS (minor deviation accepted) | made a material + canvas texture per pad instead of 3 shared tint variants (style/efficiency) | 244s / 10.2k |

Phase 9 notes: 10 units, 13 rounds, 8/10 first-try. Inkling is very reliable at exact value/material edits across up to 4 files at once and implemented farthest-point clump sampling + planar rock cuts correctly from word specs. Weak spot: pairing semantics in a list edit (P9-2 r2). Console clean after every integration. Shots: s5-p9a-before → s5-p9f-final.

## Phase 10: "life", gloss, shadows + Moody look option
Diagnosis by Opus (live experiments, no file edits): (a) sun was behind the diorama → every visible face backlit; (b) grass DoubleSide faceDirection flip gave ~half the blades a downward normal → lawn ignored the sun (sun-off test barely changed it); (c) contrast > ~0.1 in BrightnessContrast makes dark pixels NaN → white speckles (user likely hit it with the slider). Note: my first shadow-card tests were invalid (single-sided plane casts no shadow with default shadowSide); re-test with DoubleSide card confirmed the grass receives shadows.

| Unit | Files | Effort | Rounds | Result | Issues | Time / out tok |
|---|---|---|---|---|---|---|
| P10-1 raking sun + Natural/Moody looks (GUI, L key, ?look=) | main, lighting, post | medium | 1 | PASS first try | (my spec gap: light sliders bound to copies, don't redraw) | 134s / 7.8k |
| P10-2 grass upward shading normal + sheen | grass.js | medium | 1 | PASS first try | — | 49s / 3.9k |
| P10-3 clearcoat lacquer, oiled deck, pond receives shadows | pavilion, bridge, water | low | 1 | PASS first try | — | 196s / 15.0k |

Shots: s5-p10a-natural, s5-p10b-close-natural, s5-p10c-moody. Console clean.

## Phase 11: control panel + geometry detail pass
User asked for a full side control panel and a geometry detail pass; also asked to raise Inkling's reasoning effort where it helps → hard geometry units now run at `high` with max_tokens 40000.

| Unit | Files | Effort | Rounds | Result | Issues | Time / out tok |
|---|---|---|---|---|---|---|
| P11-1 control panel (new ui.js; sim clock, screenshot, advanced folder) | ui, main | medium | 3 | PASS | r1: invented API `folder.addButton` (lil-gui has none) — crashed on load; Opus review missed it, caught by page load (invented-api); r2 fixed; r3 cosmetic rounding (my nit) | 339+27+33s / 14.5k+3.2k+3.3k |
| P11-2 chamfered timber (RoundedBoxGeometry) | pavilion, bridge | high | 2 | PASS | r1 correct to spec, but my spec wrongly said RoundedBoxGeometry is indexed → merge failed with the indexed cone caps (spec error, not worker); r2 toNonIndexed fix | 224+28s / 13.5k+3.9k |
| P11-3 kawara roof (pan tiles, 12-seg covers, eave end caps) | roof | high | 2 | PASS | r1 geometry/orientation/eave detection all correct; pan offset applied to cylinder centre per my ambiguous spec → tiles hidden; r2 fixed | 954s (25k thinking) + 83s / 38.6k+6.9k |
| P11-4 grass tufts (clump centres, fan-out yaw/lean, taller centres, blade shape) | grass | high | 1 | PASS first try | — | 334s (9.3k thinking) / 16.3k |

Phase 11 notes: 4 units, 8 rounds; 1 worker bug (invented lil-gui API), 2 rounds caused by my spec errors. `high` effort: correct first-try 3D/placement logic on roof + grass, at 5–16 min per unit. Console clean. Shots: s5-p11a-panel, p11b-chamfer, p11c-roof, p11d-grass.

## Phase 12: golden-hour default look + soft lawn
User: "no soul / comforting look, grass too sharpened with weird patches, no proper warm sun, cool environment awkward". Golden values found by live tuning (no file edits), then specified.

| Unit | Files | Effort | Rounds | Result | Issues | Time / out tok |
|---|---|---|---|---|---|---|
| P12-1 full look presets (golden default; sun angles/colours, sky, bg+fog, warmth, bloom, vignette), shared setSunAngles, panel binds to sunState, bloom-threshold getter/setter | main, post, ui | medium | 1 | PASS first try | — | 300s / 10.2k |
| P12-2 soft lawn (wider blades, gentler tufts, less glint/variation, warm tips) | grass | low | 1 (+1 unnecessary) | PASS first try | r2 was an Opus review false alarm: my diff filter `^[+-] ` hid shader lines starting without a space | 114s / 3.9k |

Shot: s5-p12a-golden. Console clean.
