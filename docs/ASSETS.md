# Third-party assets

Every file in this repo that was not written for Claude Factory, where it came from, and what was changed. Rules for
adding more are in `docs/ART_BIBLE.md` section 8 (CC0, MIT, OFL, or CC-BY with attribution here; files under
`public/assets/<area>/`; addons under `public/vendor/addons/`). Everything else in `public/` (the axolotls, their skin,
hats and portraits, the canvas textures in `textures.js`, the sounds, the lab cyclorama) is generated in code.

Last updated: visual round 2 (2026-12-14). The round 2 crew re-model (`public/axo3d.js`, `public/lab.html`) added no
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
| `public/assets/env/day_kiara_1_dawn.jpg` (62 KB) | Poly Haven, Kiara 1 Dawn, 1k `.hdr` (https://polyhaven.com/a/kiara_1_dawn) | Greg Zaal | CC0 | same |

## Textures

All from ambientCG 1K-JPG sets, converted by `cf-tools/scripts/acg.cjs` to 512 px webp: `_c` is the colour map made
near-greyscale (detail only, the material colour tints it), `_n` the OpenGL normal map, `_r` roughness squeezed into
0.55 to 0.9.

| local path | source | author | licence |
|---|---|---|---|
| `public/assets/tex/fabric_c.webp`, `fabric_n.webp`, `fabric_r.webp` (73 KB) | ambientCG Fabric026 (https://ambientcg.com/view?id=Fabric026) | ambientCG (Lennart Demes) | CC0 |
| `public/assets/tex/plaster_c.webp`, `plaster_n.webp`, `plaster_r.webp` (50 KB) | ambientCG Plaster001 (https://ambientcg.com/view?id=Plaster001) | ambientCG (Lennart Demes) | CC0 |
| `public/assets/tex/wood_c.webp`, `wood_r.webp` (25 KB) | ambientCG WoodFloor051 (https://ambientcg.com/view?id=WoodFloor051) | ambientCG (Lennart Demes) | CC0 |

## Models

| local path | source | author | licence | what changed |
|---|---|---|---|---|
| `public/assets/models/city.glb` (364 KB) | Kenney City Kit Commercial 2.1, City Kit Suburban 2.0, Nature Kit 2.1, Car Kit 3.1 (https://kenney.nl/assets) | Kenney (www.kenney.nl) | CC0 | 18 models (low-detail buildings, houses, trees, bushes, taxi) baked by `cf-tools/bake-city.mjs` into one quantised GLB: one mesh each, texture palette baked to vertex colours, plus a `_GLOW` attribute marking windows |

## three.js addons (code)

Vendored unchanged from three.js **r187** (`examples/jsm/`, https://github.com/mrdoob/three.js/tree/r187/examples/jsm),
MIT, Copyright 2010-2026 three.js authors (see `public/vendor/three.LICENSE`). Only edit: the bare `'three'` import is
rewritten to a relative path to `public/vendor/three.module.js`. Details in `public/vendor/addons/README.md`.

| local path | files |
|---|---|
| `public/vendor/addons/postprocessing/` | EffectComposer, Pass, RenderPass, ShaderPass, MaskPass, UnrealBloomPass, OutputPass, GTAOPass |
| `public/vendor/addons/shaders/` | CopyShader, LuminosityHighPassShader, OutputShader, GTAOShader, PoissonDenoiseShader, SimplexNoise (from `math/`) |
| `public/vendor/addons/geometries/` | RoundedBoxGeometry |
| `public/vendor/addons/loaders/` | GLTFLoader |
| `public/vendor/addons/utils/` | BufferGeometryUtils, SkeletonUtils |
| `public/vendor/three.core.js`, `three.module.js` | three.js r187 itself (MIT, `public/vendor/three.LICENSE`) |
