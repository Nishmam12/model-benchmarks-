# Scene 2: Koi Zen Garden (spec)

Derived by the supervisor from `reference.webp`. The original brief had no per-scene notes. Engineering rules, stack, presets, post chain and budget are the same as scene 5 (`../scene-5-sakura-pavilion/SPEC.md`).

**Starting point (logged):** the folder is a copy of the worker's own code. It takes `tile.js`, `layout.js`, `main.js`, `ui.js`, `props/lantern.js`, `props/plants.js` and `props/rocks.js` from scene 4, and `grass.js`, `water.js`, `blossoms.js` and `props/scatter.js` from scene 5. The scene-4 gate and figure and the scene-5 pavilion, roof and bridge are not used.

## Reference description
- A square grass tile on a thin pale-tan slab, seen from the same isometric 3/4 view on a white background.
- A **raked white-sand (karesansui) area** fills the front-left half of the tile and wraps around the left and bottom of a **round koi pond** in the centre. The sand shows concentric raked rings that follow the pond edge.
- The pond holds **5 red-and-white koi** and **6 lily pads**, and is ringed by grey rounded rocks.
- At the right of the pond, a **waterfall** falls from a stacked-rock cliff into the pond, with white foam where it lands.
- Two big cherry trees: one at the back right, one at the back left.
- Two **niwaki/bonsai-style pines**: small, with cloud-pruned flat foliage pads.
- Stone lanterns:
  - tall: left, back and right
  - short: right
  - a small one on a **low wooden platform** at the back right
- A **stone water basin (tsukubai)** at the front-left.
- A **stepping-stone path** from the back-left toward the pond.
- Several round green **shrubs**.
- Soft light. Shadows fall to the front-right.

## World layout (metres; corner convention as scene 5)
- `SLAB_DEPTH = 0.6`, `WATER_LEVEL = -0.10`. Ground micro-undulation ±0.04 m (fbm × 0.5).
- **Pond outline** (closed, centripetal Catmull-Rom): `[-2.2,-1.65],[0.6,-2.3],[3.3,-1.1],[5.8,0.8],[6.0,3.4],[3.9,5.0],[0.0,5.7],[-3.1,4.9],[-4.3,1.9],[-3.6,-0.2]`. Depth: `0.8 * smoothstep(0, 1.4, -sdf)`.
- **Sand area outline** (raw polygon, NOT smoothed, because its corners sit on the tile edges):
  `[-10,-1.0],[-7.6,-3.6],[-4.8,-3.8],[-2.6,-2.6],[-1.0,-0.6],[0.5,3.0],[1.5,6.4],[3.2,7.0],[2.6,8.8],[1.2,10],[-10,10]`
  `sandSDF(x,z)` is the signed distance to this polygon, negative inside. The pond takes precedence over the sand. The sand surface is 0.02 m above the terrain fbm and has no grass.
- **Trees** (cherry): `{x:8.0,z:-6.6,h:6.0,seed:21}`, `{x:-3.2,z:-8.2,h:5.2,seed:22}`.
- **Pines** (niwaki): `{x:4.4,z:-6.8,h:1.8,seed:31}`, `{x:8.2,z:5.6,h:2.4,seed:32}`.
- **Waterfall:** `{x:8.0, z:2.4, height:2.3, width:1.1}`. The cliff is a cluster of stacked boulders centred there, about 2.6 m across. The water sheet falls toward −x into the pond at about (6.0, 2.4).
- **Lanterns:**
  - `{x:-8.6,z:-6.8,type:'tall'}`, `{x:4.8,z:-9.0,type:'tall'}`, `{x:8.8,z:7.8,type:'tall'}`
  - `{x:6.4,z:7.6,type:'short'}`
  - `{x:7.6,z:-3.2,type:'short',platform:true}`: a wooden tray 1.4 × 1.0 × 0.12 under it
  - `{x:-8.4,z:-3.2,type:'basin'}`: a tsukubai
- **Rocks** `[x,z,r]`: `[-1.3,-2.6,0.45],[1.6,-2.4,0.4],[3.6,-1.7,0.5],[5.1,-0.4,0.55],[4.6,5.3,0.45],[2.2,6.1,0.4],[-2.6,-2.0,0.35],[-4.2,3.4,0.35],[-3.6,5.6,0.3],[3.0,-4.4,0.7],[-8.0,-5.4,0.5],[0.8,-7.0,0.45]`, seeds 1..12. Grey `#B9B6B0`, smooth.
- **Path slabs:** `[[-3.6,-8.0],[-2.9,-7.1],[-2.2,-6.3],[-1.4,-5.6],[-0.6,-4.9],[0.2,-4.2],[0.9,-3.4]]`.
- **Lily pads** `[x,z,r]`: `[-1.8,1.0,0.32],[-0.8,3.6,0.3],[1.2,4.4,0.34],[-2.6,3.4,0.28],[0.4,0.2,0.3],[2.6,3.0,0.26]`.
- **Shrubs** `[x,z,r]`: `[-5.8,-6.6,0.55],[-6.8,-2.6,0.5],[0.2,-8.0,0.45],[2.4,-5.8,0.5],[6.8,-1.6,0.45],[5.0,7.6,0.45]`.
- **Koi:** 5 fish swimming on smooth closed loops inside the pond, keeping at least 0.6 m from the edge.

## Element notes
- **Sand:** colour `#ECDDBF`, matte (roughness 1). Raked grooves are concentric with the pond edge, with spacing 0.16 m and groove colour `#CDB98F`. They fade to straight lines parallel to the world x axis where the pond is more than 5 m away. A light bump comes from the groove pattern.
- **Slab sides:** pale tan sand, as in scene 4, with a green lip (`#5E8A3A`).
- **Ground:** green lawn as in scene 5.
- **Koi:** 0.45–0.6 m long, with a smooth tapered body, tail fin and pectoral fins. They are white (`#F4F1EA`) with irregular red-orange (`#D9452B`) patches from a per-fish procedural mask. They swim about 0.12 m below the surface with a body-wave wiggle.
- **Waterfall:** an animated, scrolling, semi-transparent white-aqua sheet with streaks; foam particles or cards where it lands; a ripple disc on the pond.
- **Pines:** a short, curved, dark trunk; 4–6 flat, cloud-shaped dark-green foliage pads on short branches.
- **Tsukubai:** a round stone bowl (lathe), about 0.5 m wide and 0.35 m tall, holding a water disc, with 3 small stones around it.

## Acceptance criteria (fixed before any worker output)
Per unit: the same 6 criteria as before.

Per scene:
- The default view is recognisably the reference: sand wrapping the round pond with visible rake rings, koi visible in the pond, waterfall at the right, two big cherry trees at the back, lanterns at the corners.
- 0 console errors.
- Draw calls < 200.
- A screenshot is saved to `bench-results/shots/s2-*.png`.
