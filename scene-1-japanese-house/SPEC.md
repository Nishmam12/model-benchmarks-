# Scene 1: Japanese House (spec)

Derived by the supervisor from `reference.jpg`. The original brief had no per-scene notes. Engineering rules, stack, presets, post chain and budget are the same as scene 5.

**Starting point (logged):** a copy of the worker's own code:
- from scene 2 (after its fixes): `koi.js`, `waterfall.js`, `pines.js`, `props/lantern.js`, `props/plants.js`, `props/rocks.js`, `water.js`, `main.js`, `ui.js`
- from scene 5: `tile.js` (soil-section sides), `roof.js`, `grass.js`, `trees.js`, `treeGen.js`, `blossoms.js`, `props/scatter.js`
- from scene 3: `layout.js` (outline clamping)

## Reference description
- A **very deep** diorama block: a grass top over a thick dark soil cross-section (about half as tall as the tile is wide), on a pale gradient background.
- A **two-storey Japanese house** stands back-centre, its long side facing the camera. It has:
  - white plaster walls with dark timber frames, and a dark wooden lower band
  - grey kawara tiled irimoya roofs on both storeys
  - a veranda (engawa) on short stilts at the pond edge
- A large, vivid **blue pond** in front of the house reaches the front-right edge, where it shows a cut face. It holds koi, lily pads, and a line of stepping stones across it.
- At the back right, a **waterfall** falls from a stacked-rock cliff into the pond.
- **Mixed trees:**
  - a dense green forest at the back left
  - red Japanese maples and a yellow ginkgo at the back right
  - a magenta-pink flowering tree and a small red maple at the left, beside the house
- Two **niwaki pines** at the front left.
- Many large, round, clipped green **shrubs** on the right side.
- Two small stone lanterns.
- Grey rocks around the pond.

## World layout (metres; corner convention as scene 5)
- `SLAB_DEPTH = 8.0`, `WATER_LEVEL = -0.15`. fbm × 0.6.
- **Pond** (`POND_POINTS`; clamp the smoothed outline to the tile like scene 3, because the pond reaches z = 10):
  `[-5.5,0.4],[-2.2,-1.8],[0.9,-0.5],[3.0,-0.4],[4.2,0.4],[3.6,1.6],[2.4,3.0],[1.2,4.9],[0.9,7.5],[0.5,10.6],[-3.6,10.6],[-4.2,4.8],[-5.0,2.8]`
  Depth: `0.9 * smoothstep(0, 1.3, -sdf)`.
- **House:** `{x: 0.4, z: -5.6, yaw: -Math.PI/4, w: 8.0, d: 5.0, stilt: 0.7, wall1: 2.6, w2: 4.8, d2: 3.2, wall2: 2.2}`.
  - The long axis runs along local x, which is world (1, 0, 1)/√2 after the yaw. The front faces local +z, toward the camera.
  - `stilt` is the floor height above the ground. The ground floor is w × d. The upper floor (w2 × d2) is centred.
- **Waterfall:** `{x: 5.8, z: 0.6, height: 3.0, width: 1.0}`. It falls toward −x into the pond at about (3.45, 0.6).
- **Trees** `{x, z, h, seed, foliage}`:
  - green forest: `{-8.6,-8.6,6.5,61,'green'}`, `{-6.0,-9.2,7.0,62,'darkgreen'}`, `{-3.2,-9.3,6.5,63,'green'}`, `{-9.2,-5.8,5.5,64,'darkgreen'}`, `{-1.0,-9.4,6.0,65,'green'}`
  - back right: `{5.0,-9.0,5.5,66,'red'}`, `{7.6,-8.4,6.5,67,'red'}`, `{6.6,-9.4,7.2,68,'yellow'}`, `{9.0,-5.6,5.6,69,'red'}`
  - left: `{-7.2,-5.4,4.6,70,'magenta'}`, `{-4.6,-3.6,3.2,71,'red'}`
- **Pines:** `{x:-5.9,z:-3.2,h:2.6,seed:31}` and `{x:-4.6,z:-1.0,h:2.2,seed:32}`. (A tree at (-4.6,-3.6) is close; that is fine.)
- **Shrubs** `[x,z,r]`: `[5.1,2.4,0.9],[6.6,3.8,0.8],[3.4,6.8,0.75],[8.6,2.0,0.8],[6.6,7.4,0.85],[8.4,-1.4,0.7],[-5.0,7.8,0.6],[4.6,4.8,0.6],[8.0,5.4,0.7]`
- **Lanterns:** `{x:7.8,z:6.1,type:'tall'}`, `{x:-7.7,z:-0.9,type:'short'}`.
- **Rocks** `[x,z,r]`, seeds 1..12: `[-2.6,-1.4,0.5],[-0.6,-1.0,0.45],[-4.4,0.0,0.45],[-5.6,1.6,0.4],[-4.6,4.0,0.4],[3.9,1.9,0.55],[2.8,3.6,0.45],[1.5,8.2,0.4],[-4.2,9.2,0.35],[4.6,-1.0,0.6],[1.8,-0.9,0.4],[-3.0,-2.4,0.35]`
- **Water stones** (flat stepping stones across the pond) `[x,z,r]`: `[-3.0,5.2,0.32],[-2.2,5.5,0.3],[-1.4,5.7,0.33],[-0.6,5.85,0.3],[0.3,6.0,0.32],[1.1,6.1,0.3]`. Each top sits 0.06 m above the water.
- **Lily pads** `[x,z,r]`: `[-2.6,1.6,0.3],[-1.0,3.2,0.28],[-3.0,3.4,0.25],[0.4,2.0,0.3]`.
- **Koi:** `{count: 5, minEdge: 0.6}`.
- No path slabs, lawn stones or azalea.

## Element notes
- **House:**
  - Walls are white plaster `#F2EEE6` with a canvas-texture overlay of dark timber `#3A2A20`: vertical posts about every 1.0 m, a horizontal rail at 2/3 height, a lower wooden band 0.5 m tall, and shoji-style lattice windows on the front.
  - Posts, stilts and the veranda are dark wood.
  - The roofs reuse the worker's own scene-5 kawara `roof.js` (square), scaled per storey.
- **Tree foliage:** green, darkgreen, red and yellow trees use **leaf cards** in their own colours; magenta uses flower cards in magenta-pink. No falling petals in this scene.
- **Water:** vivid blue-turquoise like the reference, `#38B6E0` shallow and `#0F5F8C` deep, clear enough to see the koi.
- **Soil sides:** the scene-5 soil cross-section, scaled to the 8 m depth: a dark topsoil band with roots at the top, brown loam with pebbles, and a darker base.
- **Camera:** framed to include the whole deep block (target lowered).
- **Background:** pale cool-to-warm grey, default `bg` ≈ `[0.86, 0.86, 0.86]`.

## Acceptance criteria (fixed before any worker output)
Per unit: the same 6 criteria.

Per scene:
- The default view is recognisably the reference: the deep soil block, the house with two tiled roofs back-centre, the blue pond with stepping stones and koi, the waterfall at the back right, green/red/yellow trees in the right places, round shrubs on the right.
- 0 console errors.
- A screenshot is saved to `bench-results/shots/s1-*.png`.
