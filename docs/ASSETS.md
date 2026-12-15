# Third-party assets

Every file in this repo that was not written for Claude Factory, where it came from, and what was changed. Rules for
adding more are in `docs/ART_BIBLE.md` section 8 (CC0, MIT, OFL, or CC-BY with attribution here; files under
`public/assets/<area>/`; addons under `public/vendor/addons/`). Everything else in `public/` (the axolotls, their skin,
hats and portraits, the canvas textures in `textures.js`, the sounds, the lab cyclorama) is generated in code.

Last updated: visual round 4 (2026-12-15). Round 4 added the sunny day sky (env map and the backdrop's sky strip,
WS3), vendored the three.js tilt-shift shaders (WS3), and re-baked `city.glb` smaller (WS2: the far city, trees and
street furniture are now code; the closed factory shells in `shell.js`, WS1, are code with no asset files). Before that, visual round 3 (2026-12-15). Round 3 added the real-size floor and furniture-wood textures (WS3, below),
`assets/models/interior.glb` (the warm rooms' furniture: original, generated in code, no third-party geometry) and
`assets/models/stations.glb` (the machine rooms, WS2). Earlier: visual round 2 (2026-12-14). The round 2 crew re-model (`public/axo3d.js`, `public/lab.html`) added no
files: head, body, limbs, gills, outfits, hats, skin texture and face are all generated in code, and no third-party
model, texture or reference image was downloaded for it.

## Fonts

| local path | source | author | licence | what changed |
|---|---|---|---|---|
| `public/assets/fonts/inter-latin-var.woff2` (48 KB) | Google Fonts, Inter v21, latin subset, variable weight 400 to 700 (https://fonts.google.com/specimen/Inter) | The Inter Project Authors (Rasmus Andersson), https://github.com/rsms/inter | SIL OFL 1.1 | renamed only |
| `public/assets/fonts/OFL.txt` | https://github.com/google/fonts/blob/main/ofl/inter/OFL.txt | The Inter Project Authors | SIL OFL 1.1 text | none |

Wiring: `public/lab.html` uses it now. For the app, add to `public/style.css`:
`@font-face { font-family: 'Inter'; font-style: normal; font-weight: 400 700; font-display: swap; src: url(assets/fonts/inter-latin-var.woff2) format('woff2'); }`

## Environment maps

| local path | source | author | licence | what changed |
|---|---|---|---|---|
| `public/assets/env/night_kloppenheim_02.jpg` (62 KB) | Poly Haven, Kloppenheim 02, 1k `.hdr` (https://polyhaven.com/a/kloppenheim_02) | Greg Zaal | CC0 | tone-mapped to a small sRGB equirect jpg (`cf-tools/scripts/hdr2jpg.cjs`) |
| `public/assets/env/day_kloofendal_48d.jpg` (32 KB) | Poly Haven, Kloofendal 48d Partly Cloudy (Pure Sky), 1k `.hdr` (https://polyhaven.com/a/kloofendal_48d_partly_cloudy_puresky) | Greg Zaal | CC0 | same; replaces Kiara 1 Dawn as the day fill (round 4) |
| `public/assets/env/sky_day_kloofendal_48d.jpg` (19 KB) | the same HDRI | Greg Zaal | CC0 | only the band from the horizon to 55 degrees, exposure x0.75, 1024x256 jpg (`cf-tools/scripts/sky-ws3.cjs`): the day sky of the painted backdrop in `skyline.js`; at night only its cloud shapes are used, relit warm from below |

## Textures

All from ambientCG 1K-JPG sets, converted by `cf-tools/scripts/acg.cjs` to 512 px webp: `_c` is the colour map made
near-greyscale (detail only, the material colour tints it), `_n` the OpenGL normal map, `_r` roughness squeezed into
0.55 to 0.9.

| local path | source | author | licence |
|---|---|---|---|
| `public/assets/tex/fabric_c.webp`, `fabric_n.webp`, `fabric_r.webp` (73 KB) | ambientCG Fabric026 (https://ambientcg.com/view?id=Fabric026) | ambientCG (Lennart Demes) | CC0 |
| `public/assets/tex/plaster_c.webp`, `plaster_n.webp`, `plaster_r.webp` (50 KB) | ambientCG Plaster001 (https://ambientcg.com/view?id=Plaster001) | ambientCG (Lennart Demes) | CC0 |
| `public/assets/tex/wood_c.webp`, `wood_r.webp` (25 KB) | ambientCG WoodFloor051 (https://ambientcg.com/view?id=WoodFloor051) | ambientCG (Lennart Demes) | CC0 |
| `public/assets/tex/herringbone_c.webp`, `_n`, `_r` (1024 px, 185 KB) | ambientCG WoodFloor012 (https://ambientcg.com/view?id=WoodFloor012) | ambientCG (Lennart Demes) | CC0 |
| `public/assets/tex/terrazzo_c.webp`, `_n`, `_r` (1024 px, 69 KB) | ambientCG Terrazzo013 (https://ambientcg.com/view?id=Terrazzo013) | ambientCG (Lennart Demes) | CC0 |
| `public/assets/tex/tile_c.webp`, `_n`, `_r` (13 KB) | ambientCG Tiles107 (https://ambientcg.com/view?id=Tiles107) | ambientCG (Lennart Demes) | CC0 |
| `public/assets/tex/concrete_c.webp`, `_n`, `_r` (12 KB) | ambientCG Concrete034 (https://ambientcg.com/view?id=Concrete034) | ambientCG (Lennart Demes) | CC0 |
| `public/assets/tex/woodfine_c.webp`, `_n`, `_r` (35 KB) | ambientCG Wood058 (https://ambientcg.com/view?id=Wood058) | ambientCG (Lennart Demes) | CC0 |

Round 3 maps (WS3) were prepared the same way with a local cf-tools script: colour maps turned to luminance (terrazzo
keeps 30 % chroma) and re-centred on a light mean so the room tint sets the hue, normal maps flattened toward neutral,
roughness squeezed into a matte range. `textures.js` `floorMaps()` lays the floors at real size; `woodfine` (alias
`woodFine`) is the straight close grain on furniture tops, never the floor planks.

## Models

| local path | source | author | licence | what changed |
|---|---|---|---|---|
| `public/assets/models/interior.glb` (about 1 MB) | original, made for Claude Factory | Claude Factory contributors | MIT (the project licence) | not third-party: 37 props for the Office, Archive, Lobby, Crew Desks and Planning, modelled in code with three.js geometry (rounded boxes, lathes, extrusions, bent leaf planes) by a local cf-tools script, ambient occlusion and palette tints baked into COLOR_0, welded and quantised with glTF-Transform. KayKit Furniture Bits (CC0) was looked at for reference and not used. |
| `public/assets/models/stations.glb` (about 1.6 MB) | original, made for Claude Factory | Claude Factory contributors | MIT (the project licence) | not third-party: the five machine rooms (Engine, Radio, Switchboard, Assembly, Dock) modelled in code with three.js r187 by a local cf-tools script, moving parts as separate nodes, compressed with glTF-Transform. |
| `public/assets/models/city.glb` (89 KB) | Kenney City Kit Suburban 2.0 (building-type-a, c, f, j, m) and Car Kit 3.1 (taxi, sedan, van) (https://kenney.nl/assets) | Kenney (www.kenney.nl) | CC0 | re-baked in visual round 4 by `cf-tools/bake-city-r4.mjs`: one mesh each, palette baked to vertex colours, window panes tagged in `_GLOW`, welded, simplified with meshoptimizer (MIT) to about 30 % (houses 330 to 650 triangles, cars about 620), shipped without normals (flat facets made at load), quantised with glTF-Transform (MIT). The round 1 to 3 version also held City Kit Commercial buildings and Nature Kit trees; those are no longer used. |

## three.js addons (code)

Vendored unchanged from three.js **r187** (`examples/jsm/`, https://github.com/mrdoob/three.js/tree/r187/examples/jsm),
MIT, Copyright 2010-2026 three.js authors (see `public/vendor/three.LICENSE`). Only edit: the bare `'three'` import is
rewritten to a relative path to `public/vendor/three.module.js`. Details in `public/vendor/addons/README.md`.

| local path | files |
|---|---|
| `public/vendor/addons/postprocessing/` | EffectComposer, Pass, RenderPass, ShaderPass, MaskPass, UnrealBloomPass, OutputPass, GTAOPass |
| `public/vendor/addons/shaders/` | CopyShader, LuminosityHighPassShader, OutputShader, GTAOShader, PoissonDenoiseShader, SimplexNoise (from `math/`), HorizontalTiltShiftShader and VerticalTiltShiftShader (round 4, no `three` import; `post.js` re-aims their spread at a focus band at runtime) |
| `public/vendor/addons/geometries/` | RoundedBoxGeometry |
| `public/vendor/addons/loaders/` | GLTFLoader |
| `public/vendor/addons/utils/` | BufferGeometryUtils, SkeletonUtils |
| `public/vendor/three.core.js`, `three.module.js` | three.js r187 itself (MIT, `public/vendor/three.LICENSE`) |
