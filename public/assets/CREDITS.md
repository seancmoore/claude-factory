# Asset credits

Every third-party file shipped in `public/`. All art is CC0, code is MIT, the font is SIL OFL 1.1. Paths are relative to `public/`. See also `docs/ASSETS.md`.

## Interior lighting, post, materials

| file | source | author | licence | what changed |
|---|---|---|---|---|
| `assets/env/night_kloppenheim_02.jpg` | https://polyhaven.com/a/kloppenheim_02 (1k .hdr) | Greg Zaal, Poly Haven | CC0 1.0 | RGBE decoded, exposure x2, soft roll-off, sRGB 1024x512 jpg |
| `assets/tex/wood_c.webp`, `wood_r.webp` | https://ambientcg.com/view?id=WoodFloor051 | ambientCG (Lennart Demes) | CC0 1.0 | 512 px webp, colour greyed and flattened, roughness squeezed to ~0.55..0.9 |
| `assets/tex/plaster_n.webp` | https://ambientcg.com/view?id=Plaster001 | ambientCG (Lennart Demes) | CC0 1.0 | normal map only, 512 px webp |
| `assets/tex/fabric_c.webp`, `fabric_n.webp`, `fabric_r.webp` | https://ambientcg.com/view?id=Fabric026 | ambientCG (Lennart Demes) | CC0 1.0 | 512 px webp, colour greyed, roughness squeezed |
| `vendor/addons/postprocessing/*` (EffectComposer, Pass, RenderPass, ShaderPass, MaskPass, UnrealBloomPass, OutputPass, GTAOPass) | three.js r187 `examples/jsm/postprocessing` | three.js authors | MIT | `'three'` import made relative; GTAOPass imports SimplexNoise from `../shaders/` |
| `vendor/addons/shaders/*` (CopyShader, LuminosityHighPassShader, OutputShader, GTAOShader, PoissonDenoiseShader, SimplexNoise) | three.js r187 `examples/jsm/shaders` (+ `math/SimplexNoise.js`) | three.js authors | MIT | `'three'` import made relative |
| `vendor/addons/geometries/RoundedBoxGeometry.js` | three.js r187 `examples/jsm/geometries` | three.js authors | MIT | `'three'` import made relative |

Per-folder licence notes: `assets/env/LICENSE.txt`, `assets/tex/LICENSE.txt`, `vendor/addons/README.md`.
Conversion scripts live outside the repo: `cf-tools/scripts/hdr2jpg.cjs`, `acg.cjs`.

## City, parks, river, block view

| file | source | author | licence | what changed |
|---|---|---|---|---|
| `assets/models/city.glb` (89 KB, re-baked in visual round 4) | Kenney City Kit (Suburban) https://kenney.nl/assets/city-kit-suburban (building-type-a, c, f, j, m) | Kenney | CC0 1.0 | baked to vertex colours, window panes tagged in `_GLOW`, welded, simplified with meshoptimizer (MIT) to about 30 %, shipped without normals (flat facets made at load), quantised with glTF-Transform (MIT) |
| (same file) | Kenney Car Kit https://kenney.nl/assets/car-kit (taxi, sedan, van) | Kenney | CC0 1.0 | same bake |
| `assets/p8-2/far.glb` (157 KB, polish round 3) | Kenney City Kit (Commercial and Suburban) https://kenney.nl/assets (eight buildings, nodes `heroA`, `heroC`, `heroE`, `heroH`, `heroK`, `heroSb`, `heroSd`, `heroSg`) | Kenney | CC0 1.0 | the far bank's hero buildings (city.js `useFarHeroes`): one mesh each, quantised with glTF-Transform 4.5 (MIT); merged at load into the landmark mesh with vertex colours; polish round 4: all eight placed (up to nine hero lots, centre and old town only), `heroH`'s glass repainted a pale sky blue-grey (dusk blue at night) so it no longer reads as a black slab; no new files |
| `vendor/addons/loaders/GLTFLoader.js` | three.js r187 examples/jsm https://github.com/mrdoob/three.js | three.js authors | MIT | bare 'three' import rewritten to ../../three.module.js |
| `vendor/addons/utils/BufferGeometryUtils.js` | three.js r187 examples/jsm | three.js authors | MIT | same import rewrite |
| `vendor/addons/utils/SkeletonUtils.js` | three.js r187 examples/jsm (GLTFLoader dependency) | three.js authors | MIT | same import rewrite |

Tools used outside the repo (a local cf-tools folder): @gltf-transform/cli 4 (MIT), pngjs (MIT).

## Characters, lab, docs

| local path | source | author | licence | size | what changed |
|---|---|---|---|---|---|
| `assets/fonts/inter-latin-var.woff2` | https://fonts.google.com/specimen/Inter (file served by fonts.gstatic.com, Inter v21, latin subset, variable weight 400 to 700) | The Inter Project Authors (Rasmus Andersson), https://github.com/rsms/inter | SIL OFL 1.1 | 48 KB | renamed only |
| `assets/fonts/OFL.txt` | https://github.com/google/fonts/blob/main/ofl/inter/OFL.txt | The Inter Project Authors | SIL OFL 1.1 (the licence text) | 4 KB | none |
| `assets/fonts/fraunces-latin.woff2` | https://github.com/google/fonts/tree/main/ofl/fraunces (upstream https://github.com/undercasetype/Fraunces) | The Fraunces Project Authors (Undercase Type) | SIL OFL 1.1 | 21 KB | instanced (SOFT 100, WONK 0, opsz 48, wght 400 to 700), Basic Latin subset, woff2; wordmark only |
| `assets/fonts/OFL-Fraunces.txt` | https://github.com/google/fonts/blob/main/ofl/fraunces/OFL.txt | The Fraunces Project Authors | SIL OFL 1.1 (the licence text) | 4 KB | none |
| `assets/icons/icons.svg`, `assets/icons/css/*.svg` | Phosphor Icons core 2.1.1, regular weight, https://github.com/phosphor-icons/core | Phosphor Icons (Helena Zhang, Tobias Fried) | MIT | 32 KB + 1 KB | paths wrapped as `<symbol id="i-<name>">` in one sprite; four single copies for CSS masks |
| `assets/icons/LICENSE.txt` | https://github.com/phosphor-icons/core/blob/main/LICENSE | Phosphor Icons | MIT (the licence text) | 1 KB | none |

No other third-party files: the axolotl model (sculpted head and body, skinned limbs and tail, gills, overalls,
the Foreman's suit and crown), its skin texture, hats, headset and contact shadow in `public/axo3d.js`, and the lab
cyclorama and close-up strip in `public/lab.html` are generated in code (visual round 2 added no asset files).

## Room floors, furniture wood, signage (visual round 3)

| file | source | author | licence | what changed |
|---|---|---|---|---|
| `assets/tex/herringbone_c/_n/_r.webp` (1024 px, 185 KB) | https://ambientcg.com/view?id=WoodFloor012 | ambientCG (Lennart Demes) | CC0 1.0 | grey, contrast x1.25, normal flattened 20 %, roughness 0.59 to 0.84 |
| `assets/tex/terrazzo_c/_n/_r.webp` (1024 px, 69 KB) | https://ambientcg.com/view?id=Terrazzo013 | ambientCG (Lennart Demes) | CC0 1.0 | contrast x0.36 with 30 % chroma, normal flattened 50 %, roughness 0.47 to 0.75 |
| `assets/tex/tile_c/_n/_r.webp` (512 px, 13 KB) | https://ambientcg.com/view?id=Tiles107 | ambientCG (Lennart Demes) | CC0 1.0 | grey, contrast x0.5, normal flattened 30 %, roughness 0.47 to 0.78 |
| `assets/tex/concrete_c/_n/_r.webp` (512 px, 12 KB) | https://ambientcg.com/view?id=Concrete034 | ambientCG (Lennart Demes) | CC0 1.0 | grey, contrast x0.45, normal flattened 55 %, roughness 0.65 to 0.86 |
| `assets/tex/woodfine_c/_n/_r.webp` (512 px, 35 KB) | https://ambientcg.com/view?id=Wood058 | ambientCG (Lennart Demes) | CC0 1.0 | grey, contrast x1.1, normal flattened 30 %, roughness 0.55 to 0.8 |

`decor.js` draws all its art (plaques, line icons, prints, map, clock faces, pegboard, corkboard, notice) in code on
one canvas atlas; its text uses the Inter woff2 above.

## Warm rooms furniture (visual round 3)

| file | source | author | licence | what changed |
|---|---|---|---|---|
| `assets/models/interior.glb` (about 480 KB) | original, made for Claude Factory | Claude Factory contributors | MIT (the project licence) | not third-party. 37 props modelled in code (three.js geometry) by a local cf-tools script, AO and palette baked into vertex colours, quantised with glTF-Transform (MIT); since round 9 simplified and meshopt-compressed (glTF-Transform and meshoptimizer, both MIT). At runtime it uses the CC0 fabric and woodfine maps listed above. |

## Machine rooms (visual round 3)

| file | source | author | licence | what changed |
|---|---|---|---|---|
| `assets/models/stations.glb` (about 320 KB) | original, made for Claude Factory | Claude Factory contributors | MIT (the project licence) | not third-party. The Engine, Radio, Switchboard, Assembly and Dock machines modelled in code with three.js r187 by a local cf-tools script, moving parts as separate nodes, 8 material roles, compressed with glTF-Transform (MIT); since round 9 simplified and meshopt-compressed (meshoptimizer, MIT). The page decodes it with `vendor/addons/libs/meshopt_decoder.module.js` (meshoptimizer 1.1, MIT, Arseny Kapoulkine, from three.js r187). |

Visual round 4 removed the City Kit (Commercial) buildings and the Nature Kit trees from `city.glb`: the far city,
trees, street furniture, bridge and boats are built in code (`city.js`), and the closed factory shells (`shell.js`)
are built in code too, with no asset files.

## Sky, horizon and block view tilt-shift (visual round 4)

| file | source | author | licence | what changed |
|---|---|---|---|---|
| `assets/env/day_kloofendal_48d.jpg` (32 KB) | https://polyhaven.com/a/kloofendal_48d_partly_cloudy_puresky (1k .hdr) | Greg Zaal, Poly Haven | CC0 1.0 | RGBE decoded, exposure x1, soft roll-off, sRGB 1024x512 jpg (day fill and reflections, replaces Kiara 1 Dawn) |
| `assets/env/sky_day_kloofendal_48d.jpg` (19 KB) | the same HDRI | Greg Zaal, Poly Haven | CC0 1.0 | the band from the horizon up to 55 degrees, exposure x0.75, soft roll-off, sRGB 1024x256 jpg: the day sky of the painted backdrop (`skyline.js`), and at night the shape of its cloud band |
| `vendor/addons/shaders/HorizontalTiltShiftShader.js`, `VerticalTiltShiftShader.js` | three.js r187 `examples/jsm/shaders` | three.js authors | MIT | copied unchanged (no `three` import to rewrite); `post.js` re-aims their blur spread at a focus band at runtime |

Prepared outside the repo with local cf-tools scripts (`scripts/hdr2jpg.cjs`, `scripts/sky-ws3.cjs`). Also looked at
and not shipped: Poly Haven `qwantani_dusk_2_puresky` and `belfast_sunset_puresky` (CC0).


## Floor effects atlas (visual round 7)

| file | source | author | licence | what changed |
|---|---|---|---|---|
| `assets/fx/fx-atlas.webp` (256 x 256, 4 x 4 cells of 64 px, 13 KB) | original, made for Claude Factory | Claude Factory contributors | MIT (the project licence) | not third-party. Soft glow, four-point star, paper page, steam puff, spark streak, ring, confetti rectangle, storm cloud, check mark, dot, confetti disc, eight-ray sparkle, door-glow sweep, drawn in code in a headless Chrome canvas by a local cf-tools script. Used by `fx.js`. |

Visual round 7 block view beacons, smoke and window life, and the new bloom are drawn in code, with no asset files.

## Meshopt decoder (visual round 9)

| file | source | author | licence | what changed |
|---|---|---|---|---|
| `vendor/addons/libs/meshopt_decoder.module.js` (29 KB) | https://unpkg.com/three@0.187.0/examples/jsm/libs/meshopt_decoder.module.js | Arseny Kapoulkine (meshoptimizer), shipped with three.js r187 | MIT | copied unchanged; `interior.js` and `stations.js` hand it to GLTFLoader to decode the `EXT_meshopt_compression` GLBs |

Visual round 9 re-encoded `interior.glb` and `stations.glb` with gltf-transform 4.5.1 and meshoptimizer 1.2 (both MIT,
tools only, not shipped): weld, attribute-aware simplify (normals and baked AO colour, parts under 5 cm locked),
quantize, `EXT_meshopt_compression`. The far city, sky seam, moon and LOD changes are drawn in code, with no asset files.

## Logo, favicon and README media (visual round 10)

| file | source | author | licence | what changed |
|---|---|---|---|---|
| `logo.svg` (1.7 KB) | original, made for Claude Factory | Claude Factory contributors | MIT (the project licence) | not third-party: new five-shape mark (dusk squircle, front-on axolotl head, round gill stalks, gold crown), replaces the round 5 drawing |
| `claude-factory.ico` (37 KB) | rendered from `logo.svg` | Claude Factory contributors | MIT (the project licence) | 16, 24, 32, 48, 64, 128 and 256 px PNG entries, rendered with headless Chrome |
| `docs/*.jpg`, `docs/*.gif` | screenshots and recordings of the app itself | Claude Factory contributors | MIT (the project licence) | demo shifts only, no personal paths |

No fonts, models, textures, icons or HDRIs were added in visual round 10; the empty states reuse the Phosphor sprite and
the crew portraits. The far bank street grid, painted ground and roof dioramas are drawn in code. Tools used outside the
repo (nothing from them ships): gifski 1.34.0 (AGPL-3.0, tool only) for the README GIFs, FFmpeg (GPL-3.0 build, tool
only) for frame cutting, playwright-core (Apache-2.0) for screenshots, screencasts and the .ico render.

## First paint and chrome (polish round 1)

| file | source | author | licence | what changed |
|---|---|---|---|---|
| `ui/por-*.webp` (6 files, 33 KB) | rendered from the app's own crew model (`portrait.js` `renderArt()`) | Claude Factory contributors | MIT (the project licence) | not third-party: transparent stills of the first-load portraits, painted before the live render is ready |
| `ui/floor-veil-night.webp`, `ui/floor-veil-day.webp` | screenshots of the app's own idle floor | Claude Factory contributors | MIT (the project licence) | not third-party: blurred, 640 px, webp; the floor panel's veil until the 3D canvas drew. Unused since polish round 3 (the veil is now pure CSS) |
| `icons/icons.svg` (16 new `i-<name>-fill` symbols) | Phosphor Icons core 2.1.1, fill weight (https://github.com/phosphor-icons/core) | Phosphor Icons (Helena Zhang, Tobias Fried) | MIT | wrapped as sprite symbols by `cf-tools/scripts/icons/build-sprite.mjs`; the regular symbols are unchanged |

Tools used outside the repo (nothing from them ships): playwright-core (Apache-2.0) and sharp (Apache-2.0) for the stills.
