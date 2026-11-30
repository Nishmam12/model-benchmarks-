# Scene 4: Torii Shrine (spec)

Derived by the supervisor from `reference.webp`. The original brief had no per-scene notes; it said to apply the scene-5 spec's engineering rules to each reference. Engineering rules, stack, quality presets, file pattern, post chain and performance budget are the same as scene 5 (`../scene-5-sakura-pavilion/SPEC.md`). Only the content differs.

**Starting point (logged):** the folder starts as a copy of the worker's own finished scene-5 code (all written by Inkling). This scene measures **adapting and extending an existing codebase**, not building from scratch.

## Reference description
A square, fairly flat diorama tile on a thin pale-tan slab, seen from the same isometric 3/4 view, on a pale pink-cream background.
- The ground is almost completely covered in fallen pink cherry petals, so it reads as pink with darker pink speckles.
- A large, very pale mint-turquoise shallow pond takes up the centre and front-centre of the tile. A narrow arm runs to the front-left, with a small low red-railed bridge across it, and another arm runs right to the right edge.
- A vermilion torii gate with a curved black tiled roof stands back-centre on a pale stone platform. Two white paper lanterns hang from it, and three stone steps lead down toward the pond.
- A small kneeling figure in a red kimono sits on a flat stone in the middle of the pond, facing the gate.
- Pale grey-white smooth boulders sit around the banks. There is one tall stone lantern on the right bank and two short, squat stone lanterns (left-back and right-back).
- There are small dark-green shrubs scattered around.
- Eight round-crowned cherry trees (smaller than scene 5) sit around the edges.
- The light is soft, from the back-left, and shadows fall to the front-right.

## World layout (metres; same axes and corner convention as scene 5: front corner (-10, 10), left (-10, -10), right (10, 10), back (10, -10))
- Tile 20 × 20, `SLAB_DEPTH = 0.45`, `WATER_LEVEL = -0.06`. Ground micro-undulation ±0.03 m (the reference is very flat).
- **Pond outline** (closed, centripetal Catmull-Rom like scene 5):
  `[-3.5,-1.8],[-1.0,-1.6],[1.5,-1.2],[3.0,0.4],[5.5,1.2],[9.3,1.3],[9.3,4.0],[6.0,4.3],[4.0,4.6],[3.2,6.0],[1.5,7.6],[-1.0,8.2],[-3.0,7.4],[-4.6,5.6],[-5.4,3.6],[-6.2,3.4],[-6.4,5.6],[-6.6,7.6],[-8.2,7.6],[-8.4,5.0],[-8.4,2.4],[-7.6,0.8],[-5.8,-0.6]`
  The narrow front-left arm is x ∈ [-8.4, -6.3], z ∈ [3.4, 7.6]. Pond depth: max 0.35 m, `0.35 * smoothstep(0, 1.0, -sdf)`.
- **Gate (torii)** at (0.3, -6.0), crossbeam along world x, opening facing +z.
  - Stone platform 4.2 (x) × 3.0 (z) × 0.30 high, centred at (0.3, -6.0).
  - 3 steps down toward +z: width 1.8, each 0.10 high and 0.40 deep, starting at the platform front edge z = -4.5.
  - Posts 2.6 m apart (centre to centre), 3.4 m tall, radius 0.14, standing on the platform top.
  - Hanging lanterns: one at each post, on the outer side, hung from the kasagi.
- **Figure** kneeling (seiza) at (0.4, 2.4), facing -z (toward the gate), on a flat stepping stone of radius 0.7 whose top is 0.04 above the water.
- **Bridge** at (-7.4, 5.2), long axis along world x (yaw 0), length 3.0, rise 0.18, width 0.9. Vermilion rails, as in the scene-5 bridge.
- **Approach slabs** (path): `[[0.3,-2.85],[0.05,-2.2]]`.
- **Stone lanterns:**
  - `{x:5.5, z:6.1, type:'tall'}` (the scene-5 tōrō)
  - `{x:-4.8, z:-4.3, type:'short'}` and `{x:7.9, z:0.1, type:'short'}`
  - A short lantern is a squat kotoji/yukimi-style lantern about 0.9 m tall: wide square base, short thick body with window openings, wide flat square cap, and a small knob finial.
- **Rocks** (smooth, rounded, pale grey-white `#E4E1DC`, NO moss, NO facet cuts):
  `[-8.2,-3.4,0.75],[-4.1,-1.3,0.55],[4.5,-2.65,0.7],[3.8,1.0,0.6],[-4.6,8.1,0.55],[2.6,7.6,0.5],[-6.4,-7.6,0.45]` ([x, z, r])
- **Shrubs** (small dark-green rosettes 0.35–0.55 m across):
  `[-2.8,-3.0],[2.8,-3.4],[-6.0,-2.6],[4.6,-5.0],[-5.8,6.8],[6.2,6.6],[-9.0,-5.0],[1.4,9.2],[8.6,-4.0]`
- **Trees** (h = 3.8–5.2 m): `{x:-1.9,z:-8.6,h:5.0},{x:6.4,z:-6.4,h:5.2},{x:7.4,z:-2.0,h:4.4},{x:-7.8,z:-6.7,h:4.8},{x:-9.0,z:-0.5,h:3.8},{x:-8.6,z:8.6,h:4.0},{x:-2.2,z:9.2,h:4.0},{x:7.0,z:8.6,h:4.6}`, seeds 41..48.
- No lily pads, no azalea.

## Element notes
- **Ground:** a dense carpet of fallen petals over short, sparse moss-grass.
  - The grass is a lower count (0.4× the preset), 0.05–0.12 m tall, with muted moss greens.
  - The top surface between blades is tinted petal pink (`#E7A3B0`).
  - Plus tens of thousands of instanced ground petals in pink shades `#F2B8C6`–`#D8788F`, denser under the canopies and sparse but present everywhere else.
- **Slab sides:** uniform pale tan sand, `#E6CDA6`, with a slightly darker bottom band. No dark soil.
- **Water:** very pale, clear and bright. Shallow `#CDEFE6`, deep `#93D6C8`, with soft reflections. Floating petals stay.
- **Torii:**
  - Vermilion lacquer (the scene-5 LACQUER material) on the posts, the nuki tie beam (with protruding ends), the gakuzuka centre strut and the shimaki.
  - The kasagi is a beam whose ends sweep upward, topped by a dark slate kawara tiled cap (`0x36404E`) that overhangs ~0.2 m.
  - Black kamaki/nemaki bands at the post feet.
  - Paper lanterns are white elongated cylinders (≈ 0.28 r × 0.7 h) with dark top and bottom rims, a red vertical text band, emissive warm white about 0.4, and a slow sway.
- **Figure:** stylized, smooth and simple, not realistic.
  - Kneeling body made of rounded shapes, in a red kimono (`#C8402E`) with a darker obi sash.
  - Black hair bun, skin `#F1D3BC`, hands in lap.
  - About 0.9 m tall when kneeling. Cast and receive shadows. No animation, or a very slight breathing scale.
- **Trees:** rounder, more compact crowns than scene 5 (slightly taller than wide), with deeper, more saturated pink blossoms.
- **Background:** pale pink-cream (the default look's `bg` ≈ `[0.96, 0.89, 0.87]` linear).
- **Light:** soft sun from the back-left, so shadows fall to the front-right.

## Acceptance criteria (fixed before any worker output)
Per unit: the same 6 criteria as the scene-5 log (build passes; real APIs only; architecture contract; 0 console errors on load; visual matches the reference for what the unit covers; no placeholders or scope creep).

Per scene:
- The default view is recognisably the reference: pink ground, mint pond with figure, torii back-centre, trees around the edges, bridge front-left.
- 0 console errors.
- Draw calls < 200 per pass.
- A side-by-side screenshot is saved to `bench-results/shots/s4-*.png`.
