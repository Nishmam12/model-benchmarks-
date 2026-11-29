# ROLE
You are a senior real-time graphics engineer specializing in Three.js, GLSL shaders, procedural vegetation, and physically based rendering. You care about accuracy to the reference first, then realism, then performance.

# GOAL
Recreate the reference image (reference.png), an isometric "floating diorama tile" of a Japanese cherry-blossom garden, as a real-time Three.js scene. Keep the reference's EXACT composition, layout, camera angle, and color mood. Raise the realism of EVERY element: true geometry instead of blobs, PBR materials, real vegetation, real water optics, soft natural lighting.

Reference description (for readers who cannot see the image): square grass tile on a thin brown soil slab, seen from an isometric 3/4 view on a warm off-white background. Back-left: an open wooden pavilion with a dark grey tiled hip-and-gable roof on a raised deck with a bronze bowl, wooden steps down to pale stone slabs. Front-centre: an L-shaped turquoise pond with 3 lily pads and floating petals; a small arched wooden bridge crosses its left arm. A stone lantern on the right bank. Grey granite boulders around the pond. A magenta azalea bush on the front bank. Eight big rounded pink cherry trees form a wall along the back and right; two more at the left corner. Pink petals fall through the air. Soft light from the upper-left, soft shadows fall to the right off the tile.

# HARD RULES (read first)
- The composition MUST match the reference: same object positions, same camera framing, same light direction, same pastel spring palette. Realism upgrades MUST NOT change the layout.
- IGNORE the solid blue bar at the bottom of the reference image. It is not part of the scene.
- Stack: Vite + vanilla JS (ES modules) + latest `three` (WebGL2 `WebGLRenderer`). Allowed extra dependencies: `postprocessing` (pmndrs), `lil-gui`, and optionally `@dgreenheck/ez-tree`. Nothing else.
- Use only CC0 assets (Poly Haven, ambientCG) for textures and HDRIs. If network access fails, generate the texture procedurally in a shader or on a canvas. Never stall on a missing asset.
- NEVER use placeholder spheres or cones for trees, or flat green planes for grass, in the final result.
- Inject custom shader code into `MeshStandardMaterial` / `MeshPhysicalMaterial` via `onBeforeCompile` wherever possible, so custom surfaces still receive real lights, shadows, and fog.
- Performance budget: 60 fps at 1080p on a mid-range desktop GPU (RTX 3060 / Apple M1 class). Draw calls under 200. Use instancing for anything repeated.
- Only build what is described here. No gameplay, characters, sound, or extra UI. The only UI allowed is a lil-gui debug panel, hidden by default and toggled with the H key.

# WORLD UNITS, TILE AND CAMERA
- 1 unit = 1 metre. The tile is a square 20 × 20 m, centred at the origin, spanning x ∈ [-10, 10] and z ∈ [-10, 10]. The grass top surface is at y = 0.
- Corners as seen on screen:
  - FRONT corner (bottom of image, nearest camera) = (-10, 10)
  - LEFT corner = (-10, -10)
  - RIGHT corner = (10, 10)
  - BACK corner (top, hidden behind trees) = (10, -10)
- Camera: `PerspectiveCamera` with fov ≈ 30°, looking down the tile diagonal from the front corner, about 30° elevation.
  - Start values: position ≈ (-27.5, 22.5, 27.5), target ≈ (0, 1.5, 0). Tune until the tile fills the frame exactly as in the reference.
  - `OrbitControls` with damping. Clamp polar angle to 15°–70° and distance to 25–70. The default view MUST be the reference view.
- Background: flat warm off-white (≈ #EEE7E1). Below the tile, a large invisible shadow-catcher plane (`ShadowMaterial`, opacity ≈ 0.25) catches the soft tree shadows that fall off the right side of the tile, as in the reference.

# LAYOUT (approximate ground positions; refine by eye against the reference)
- **Pavilion** (open wooden pavilion on a raised deck), centred ≈ (-1, -5.5). Deck ≈ 4 × 4 m, deck top ≈ 0.9 m, roof ridge ≈ 5 m. Its open front faces +z.
- **Steps**: wooden steps descend from the deck front. A stepping-stone path of 5–6 rectangular pale granite slabs runs from the steps toward +z, ending at the pond edge at ≈ (-1, 0).
- **Pond**: irregular, organic L-shape covering the front-centre of the tile.
  - Main body is centred ≈ (-2.5, 3). It reaches ≈ (2.5, 4.5) on the right (near the lantern) and ≈ (-8.5, 6) at the front.
  - A narrower arm extends left/back to ≈ (-6.5, -1).
  - The pond comes within ≈ 0.5 m of the lower-left tile edge (x = -10), leaving a thin grassy bank there.
  - Depth: 0.8–1.2 m at the centre, sloping banks.
- **Arched wooden bridge**: spans the narrow left arm at ≈ (-5.4, -1.6). Its long axis runs left-to-right on screen, along the world (1, 0, 1) direction. Length ≈ 3.5 m, arch rise ≈ 0.5 m.
- **Lily pads**: exactly 3, in the main pond body, plus a few floating pink petals.
- **Stone lantern (tōrō)**: small, at ≈ (2.9, 5) on the right bank.
- **Granite boulders**:
  - large: ≈ (2.3, 0.2), behind the pond, right of the path end
  - medium: ≈ (-7.6, -1.8), under the left end of the bridge
  - medium: ≈ (1, 5.6), beside the lantern at the water's edge
  - medium: ≈ (-7, 6), front bank
  - medium: ≈ (-8, -8.4), near the left corner, under the trees
- **Flat stepping stones in the lawn**: one tan stone at ≈ (-2, 7.8) on the front-right lawn, one at ≈ (-9, -3.4) on the left lawn.
- **Flowering azalea bush** (deep pink / magenta): ≈ (-5.6, 7), right next to the front boulder.
- **Cherry trees** (Somei-Yoshino style), 8 in total. Trunk bases:
  - left-corner group: (-6.2, -8.4) large; (-7, -4.8) smaller, in front of it
  - back-corner group: (4.4, -3.4); (6.2, -6) the largest, tallest at the back; (7, -1.3)
  - right-side group: (6.9, 2.4); (4.4, 7.2); (8, 7.6)
  - Heights 5–7.5 m. Wide, rounded, overlapping canopies that form a pink wall along the back and right of the tile, as in the reference.

# ELEMENT-BY-ELEMENT REALISM SPEC

## 1. Tile body (soil slab)
- Slab thickness ≈ 1.2 m, with slightly rounded top edges (bevel radius ≈ 0.05).
- The side faces show a realistic soil cross-section:
  - top: thin dark topsoil band with grass roots hanging into it
  - middle: brown loam with embedded pebbles
  - bottom: lighter sandy clay
- Build the sides from a PBR soil set (ambientCG Ground-series) with a vertical gradient blend.
- Grass blades overhang the top edge slightly. Under the pond, the side face shows a darker, wet soil tint.

## 2. Terrain and grass
- The ground is a subdivided plane with gentle micro-undulation (low-amplitude FBM noise, max ±0.08 m). The pond basin is carved into it as real geometry with smooth banks.
- Grass is GPU-instanced blades in one `InstancedMesh`, one draw call:
  - 150k blades on High, 60k on Low.
  - Each blade has 5–7 segments, a tapered, curved (bezier) profile, height 0.12–0.3 m, and random yaw, lean, and width.
- Build a density mask texture so there is NO grass in the pond, on the path slabs, under the deck, under rocks, or within 0.15 m of the lantern base. Blades fade to sparse, shorter blades near the water edge.
- Grass shading:
  - root-to-tip gradient (dark olive at the root, bright yellow-green at the tip)
  - per-clump hue variation using low-frequency noise
  - fake root ambient occlusion
  - back-lit translucency when the sun is behind
  - subtle specular sheen
- Wind: a coherent world-space gust wave plus per-blade high-frequency flutter. Displacement scales with (height along blade)², so roots stay fixed.
- Ground detail scattered as instances:
  - tiny white clover / daisy flowers
  - small moss patches near rocks and in the shade under trees
  - hundreds of fallen pink petals on the lawn, denser under each tree canopy

## 3. Pond water
Write a custom water shader with:
- **Depth colour**: depth-based colour absorption (Beer–Lambert). Bright clear turquoise in the shallows (≈ #4FD1D9) fading to deeper teal (≈ #1B7F8C), matching the reference's vivid aqua.
- **Refraction**: refraction of the pond bed, using a render target of the scene below the water plus depth.
- **Pond bed**: real geometry with sand, pebbles, a few submerged stones, and some dark algae near the banks.
- **Reflection**: Schlick Fresnel reflection of the sky/environment and of nearby objects. Use planar reflection or screen-space reflection, whichever is cheaper. Reflections are subtle at this camera angle.
- **Surface normals**: 2–3 layers of scrolling detail normal maps at different scales and directions, so small ripples move gently.
- **Caustics**: animated caustics projected onto the pond bed and the submerged parts of rocks and the bridge posts.
- **Shoreline**: soft wet-edge darkening on the banks and a faint contact line where the water meets rocks.
- **Interaction**: tiny expanding ripple rings wherever a falling petal lands on the water.
- **Cut face**: where the pond comes close to the tile edge, keep the soil bank. Do not show a cross-section of water.

## 4. Lily pads (exactly 3)
- Thin round discs (≈ 0.35–0.5 m) with a V-notch cut.
- Slight upward curl at the rim.
- Radial vein normal map.
- Waxy wet specular, two-tone green (darker centre, yellowish rim).
- Slow bobbing and rotation.

## 5. Cherry trees (most important for realism)
**Branch structure**
- Procedural recursive branching, using `@dgreenheck/ez-tree` or a custom generator with the same approach.
- Short thick trunk with root flare at the ground.
- 3–4 branch levels spreading wide and upward (Somei-Yoshino silhouette: wider than tall, rounded crown).
- Gnarled, slightly kinked branches.
- Every tree gets a unique seed.

**Bark**
- Dark brown-grey PBR bark with horizontal lenticel stripes, which are characteristic of cherry bark.
- Normal and roughness maps, with slight moss on the north-facing lower trunk.

**Blossoms**
- Instanced alpha-tested cards placed at branch tips.
- Each card is a cluster of 3–5 five-petal flowers with notched petal tips.
- Colour varies per instance from pale white-pink (#F8D7E3) to medium pink (#EFA3BF), with a deeper pink/red centre.
- Add a small fraction (≈ 10%) of fresh light-green leaf cards.
- Back-lit translucency (subsurface-scattering approximation).
- Use "dome" / spherical canopy normals so each crown shades as one soft volume, with a lighter top and a darker, ambient-occluded underside and interior.
- Canopy density must hide the branches the way the reference does, while still letting gaps show at the edges.

**Wind**
- Hierarchical motion: slow trunk sway, branch sway, and fast blossom flutter, all driven by the same wind field as the grass.

## 6. Falling petals
- 2,000–3,000 instanced petals.
- Each petal is a small curved, notched single-petal mesh, double-sided, pink with slight translucency.
- They spawn from the canopy volumes and fall with: tumbling rotation; side-to-side flutter (sinusoidal drift); wind drift in the global wind direction.
- Some petals drift beyond the tile edges into the air around the diorama, as in the reference.
- On landing: on grass they rest briefly, then fade and recycle; on water they float, drift slowly, and spawn a ripple ring.
- Recycle the instance buffer with no allocations per frame.

## 7. Pavilion (Japanese azumaya style, true architectural detail)
- **Foundation**: granite foundation stones under each post.
- **Deck**: plank floor with 4–6 mm gaps, visible wood grain, and slightly varied plank tones.
- **Structure**: 4 square cedar posts with tie beams (nuki) and simple bracket blocks under the eaves.
- **Railing**: wooden railing on 3 sides. Dark bronze giboshi finial caps on the front corner posts.
- **Roof**: hip-and-gable (irimoya) form with gracefully upturned eave corners. Built from: individual instanced dark grey ceramic kawara tiles in alternating round and flat rows; ridge tiles with onigawara end caps; an exposed rafter grid under the eaves; weathering: slight roughness variation and soft lichen in the tile grooves.
- **Bowl**: a large bronze singing bowl (temple bowl) on a small cushion in the centre of the deck. Metallic PBR, warm bronze tone and patina.
- **Steps**: chunky wooden steps down to the stone path.
- **Wood finish**: warm honey-brown, weathered, roughness ≈ 0.7. Darker end grain. Subtle grey weathering on surfaces exposed to rain.

## 8. Arched bridge
- Low taiko-style arch with plank decking (visible nail heads) and two side rails on short posts with caps.
- Same weathered wood as the pavilion, with darker wet staining where the posts enter the water.

## 9. Stone path and steps
- Individual beveled granite slabs with irregular edges, rotated slightly and sunk 2–3 cm into the ground.
- Moss and grass growing in the gaps.
- Pale warm-grey granite PBR material.

## 10. Rocks
- Each rock starts as a unique displaced icosphere (multi-octave noise plus slight flattening). No two rocks are identical.
- Granite PBR applied with triplanar mapping.
- Moss blended on upward-facing normals.
- Partly buried in the ground, with grass and petals around the base.

## 11. Stone lantern
Small tōrō as separate stacked pieces: base; short shaft; light box with square window openings; wide umbrella roof with slightly upturned corners; jewel finial (hōju) on top.
Material: light grey weathered stone with lichen patches and darker grime in the crevices.

## 12. Azalea bush
- A dense rounded mound built from instanced small dark-green leaves, mostly covered by magenta-pink 5-petal flower clusters.
- Gentle wind motion.

# LIGHTING, RENDERING, POST
**Renderer**: `outputColorSpace = SRGBColorSpace`; pixel ratio capped at 2; shadows on with `PCFSoftShadowMap` (or VSM if cleaner).

**Lights**
- **Sun**: a warm white `DirectionalLight` (~5500 K tint) from the upper-left so shadows fall toward screen-right and slightly toward the camera, as in the reference. Start position ≈ (-8, 14, -14) × 2, then tune. Shadow map 4096; orthographic shadow camera fitted tightly to the tile plus the overhang where shadows fall off the right side; tuned `normalBias` / `bias` with no shadow acne on the grass.
- **Fill**: a soft `HemisphereLight` (sky pale blue-white, ground warm green-brown).
- **Image-based lighting**: a soft daylight HDRI from Poly Haven via PMREM, used for lighting only. The visible background stays plain off-white.

**Post-processing** (pmndrs `postprocessing`, HalfFloat buffers), in this order:
1. Render pass
2. Ambient occlusion (N8AO or SSAO), subtle, for contact shadows under rocks, deck, bridge, and canopies
3. Very subtle bloom on bright petal and water highlights only (high threshold)
4. SMAA
5. Tone mapping (AgX or ACES; choose whichever keeps the pinks soft and not oversaturated)
6. Gentle vignette

**Overall look**: bright, soft, airy spring morning. Pastel pinks, vivid aqua water, fresh greens, warm off-white background. No harsh contrast and no crushed blacks.

# FILE STRUCTURE
- `index.html`, `package.json`, `vite.config.js`
- `src/main.js`: renderer, camera, controls, render loop, quality presets
- `src/lighting.js`
- `src/post.js`
- `src/tile.js`: slab and terrain with the pond basin
- `src/grass.js`
- `src/water.js`
- `src/trees.js`
- `src/petals.js`
- `src/pavilion.js`
- `src/bridge.js`
- `src/props.js`: rocks, lantern, path, lily pads, azalea
- `src/wind.js`: a shared wind uniform used by grass, trees, bushes, and petals
- `src/shaders/`: GLSL chunks
- `public/textures/`, `public/hdri/`

# QUALITY PRESETS
Low/Medium/High presets via `?q=low|med|high` URL param.

# DONE WHEN
- The default view is recognisably the same diorama as the reference, with the same layout, palette, and light direction.
- Every element listed above is implemented with real geometry and PBR shading.
- The scene runs at ≥ 60 fps on High on a mid-range desktop GPU with no console errors.
