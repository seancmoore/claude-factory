# Asset credits

Every third-party file shipped in `public/`. All art is CC0, code is MIT, the font is SIL OFL 1.1. Paths are relative to `public/`. See also `docs/ASSETS.md`.

## Interior lighting, post, materials

| file | source | author | licence | what changed |
|---|---|---|---|---|
| `assets/env/night_kloppenheim_02.jpg` | https://polyhaven.com/a/kloppenheim_02 (1k .hdr) | Greg Zaal, Poly Haven | CC0 1.0 | RGBE decoded, exposure x2, soft roll-off, sRGB 1024x512 jpg |
| `assets/env/day_kiara_1_dawn.jpg` | https://polyhaven.com/a/kiara_1_dawn (1k .hdr) | Greg Zaal, Poly Haven | CC0 1.0 | RGBE decoded, exposure x0.9, soft roll-off, sRGB 1024x512 jpg |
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
| `assets/models/city.glb` (293 KB) | Kenney City Kit (Commercial) https://kenney.nl/assets/city-kit-commercial | Kenney | CC0 1.0 | 8 low-detail buildings baked to vertex colours, merged, quantised |
| (same file) | Kenney City Kit (Suburban) https://kenney.nl/assets/city-kit-suburban | Kenney | CC0 1.0 | 3 houses, same bake |
| (same file) | Kenney Nature Kit https://kenney.nl/assets/nature-kit | Kenney | CC0 1.0 | 4 trees and 2 bushes, same bake (smooth normals at load) |
| (same file) | Kenney Car Kit https://kenney.nl/assets/car-kit | Kenney | CC0 1.0 | taxi, same bake |
| `vendor/addons/loaders/GLTFLoader.js` | three.js r187 examples/jsm https://github.com/mrdoob/three.js | three.js authors | MIT | bare 'three' import rewritten to ../../three.module.js |
| `vendor/addons/utils/BufferGeometryUtils.js` | three.js r187 examples/jsm | three.js authors | MIT | same import rewrite |
| `vendor/addons/utils/SkeletonUtils.js` | three.js r187 examples/jsm (GLTFLoader dependency) | three.js authors | MIT | same import rewrite |

Tools used outside the repo (a local cf-tools folder): @gltf-transform/cli 4 (MIT), pngjs (MIT).

## Characters, lab, docs

| local path | source | author | licence | size | what changed |
|---|---|---|---|---|---|
| `assets/fonts/inter-latin-var.woff2` | https://fonts.google.com/specimen/Inter (file served by fonts.gstatic.com, Inter v21, latin subset, variable weight 400 to 700) | The Inter Project Authors (Rasmus Andersson), https://github.com/rsms/inter | SIL OFL 1.1 | 48 KB | renamed only |
| `assets/fonts/OFL.txt` | https://github.com/google/fonts/blob/main/ofl/inter/OFL.txt | The Inter Project Authors | SIL OFL 1.1 (the licence text) | 4 KB | none |

No other third-party files: the axolotl model (sculpted head and body, skinned limbs and tail, gills, overalls,
the Foreman's suit and crown), its skin texture, hats, headset and contact shadow in `public/axo3d.js`, and the lab
cyclorama and close-up strip in `public/lab.html` are generated in code (visual round 2 added no asset files).

