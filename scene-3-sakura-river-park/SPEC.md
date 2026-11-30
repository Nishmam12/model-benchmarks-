# Scene 3: Sakura River Park (spec)

Derived by the supervisor from `reference.jpg`. The original brief had no per-scene notes. Engineering rules, stack, presets, post chain and budget are the same as scene 5.

**Starting point (logged):** a copy of the worker's own code. It takes `tile.js`, `layout.js`, `main.js`, `ui.js`, `props/lantern.js` and `props/plants.js` from scene 4, and `grass.js`, `water.js`, `blossoms.js`, `bridge.js`, `props/rocks.js` and `props/scatter.js` from scene 5.

**Deliberate deviation:** the reference tile is slightly rectangular. We keep the 20 × 20 square, because every module assumes `TILE_HALF`.

## Reference description
- A grass tile seen from the same isometric 3/4 view, against a warm orange-brown sunset background.
- A **river** runs straight along the back-right side of the tile, from one tile edge to the other. It has rocky banks, and you see a cut face where it meets each tile edge.
- Beyond the river, a narrow far bank holds 4 big cherry trees.
- An **arched wooden bridge** with brown wooden railings crosses the river near the right end.
- On the near side, a **paved promenade** (warm-brown stone pavers) runs parallel to the river, from the back of the park to the front edge.
- **Park benches** (wooden slats on dark metal frames) line both sides of the path.
- **Twin-globe street lamps** (dark green-black poles, two white globes) stand along it.
- 3 big cherry trees on the near side at the back and left.
- Grass with pink petal speckles everywhere. The slab sides are also grassy.
- Warm low sun from the back-left, giving long soft shadows.

## World layout (metres; corner convention as scene 5)
- `SLAB_DEPTH = 0.9`, `WATER_LEVEL = -0.25`. fbm × 0.6.
- **River** (stored in the existing `POND_POINTS` / `pondOutline` / `pondSDF`). The closed outline is the near bank from back to front, then the far bank from front to back:
  `[3.0,-10.6],[3.4,-6.0],[2.7,-2.0],[3.3,2.0],[2.9,6.0],[3.2,10.6],[6.1,10.6],[6.5,6.0],[6.0,2.0],[6.6,-2.0],[6.2,-6.0],[6.4,-10.6]`
  After smoothing, clamp every outline point's z to [−10, 10], so the river ends flush with the tile edges. Depth: `0.9 * smoothstep(0, 1.2, -sdf)`.
- **Bridge:** `{x: 4.6, z: 4.6, yaw: 0, length: 4.6, rise: 0.6, width: 1.3}`. Its long axis is along world x, across the river.
- **Path (promenade):** `{x0: -3.6, x1: -1.2, z0: -8.6, z1: 10}`. An axis-aligned band; pavers about 0.30 × 0.18 m.
- **Benches** `{x, z, yaw}`. The seat faces the path:
  - `{x:-4.6,z:-5.0,yaw:Math.PI/2}`, `{x:-4.6,z:0.5,yaw:Math.PI/2}`, `{x:-4.6,z:6.0,yaw:Math.PI/2}`
  - `{x:-0.2,z:-3.0,yaw:-Math.PI/2}`, `{x:-0.2,z:2.5,yaw:-Math.PI/2}`, `{x:-0.2,z:8.0,yaw:-Math.PI/2}`
  - Here yaw 0 means the seat faces +z.
- **Lamps** `[x, z]`: `[-4.5,-7.2],[-0.3,-5.6],[-4.5,-2.2],[-0.3,0.0],[-4.5,3.2],[-0.3,5.4],[-4.5,8.6]`.
- **Trees** (cherry):
  - near side: `{x:-7.8,z:-7.4,h:6.4,seed:51}`, `{x:-6.0,z:-1.0,h:5.8,seed:52}`, `{x:0.6,z:-8.6,h:6.2,seed:53}`
  - far bank: `{x:8.4,z:-7.6,h:6.6,seed:54}`, `{x:8.5,z:-2.4,h:6.8,seed:55}`, `{x:8.4,z:1.8,h:6.2,seed:56}`, `{x:8.6,z:8.2,h:6.4,seed:57}`
- **Rocks** along both banks, `{x,z,r}` with seeds 1..14:
  - near bank: `[2.4,-8.6,0.45],[2.1,-4.2,0.55],[2.0,-0.6,0.4],[2.5,3.0,0.5],[2.2,7.8,0.45],[2.6,9.4,0.35]`
  - far bank: `[7.0,-9.0,0.5],[7.1,-5.0,0.45],[6.9,-1.0,0.55],[7.2,0.6,0.4],[7.0,6.8,0.5],[7.3,9.2,0.45],[7.0,-3.2,0.35],[6.9,3.4,0.4]`
- No lanterns, shrubs, lily pads or azalea (empty arrays / null).

## Element notes
- **Bridge:** the scene-5 arched bridge, recoloured. Rails, posts and caps in brown oiled wood `#7A5236` (clearcoat 0.25) instead of red lacquer. The deck stays honey wood.
- **Pavers:** individually instanced bevelled stone blocks in a running-bond pattern. Warm brown-tan tones `#9C7A55`–`#C29A6B`, each with slight height and colour jitter. The joints are dark (a dark base plane under them).
- **Benches:** a seat of 4 wooden slats (`#A9753F`), a backrest of 3 slats, and 2 dark metal (`#2A2A2A`) side frames. About 1.6 m long, seat height 0.45 m.
- **Lamps:** a 3.2 m dark-green-black metal pole `#1F2A22` with a small decorative base, a top crossbar, and 2 white opal glass globes (r 0.17) that glow faintly warm (emissive `#FFE7C2`, 0.6).
- **Water:** clear teal-blue like the reference, `#5FB7C4` shallow and `#1D6F86` deep.
- **Ground:** scene-5 grass plus more fallen petals (about 6000).
- **Slab sides:** grassy green (`#61803D`, dark band `#4C6630`, lip `#6E8F45`).
- **Background:** warm sunset brown, default `bg` ≈ `[0.50, 0.27, 0.16]` linear.

## Acceptance criteria (fixed before any worker output)
Per unit: the same 6 criteria.

Per scene:
- The default view is recognisably the reference: the river along the back-right with the far-bank trees, the arched bridge, the paved path with benches and lamps, and cherry trees.
- 0 console errors.
- A screenshot is saved to `bench-results/shots/s3-*.png`.
