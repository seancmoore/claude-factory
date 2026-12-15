# Vendored three.js addons

Copied unchanged from the three.js examples at **r187** (npm `three@0.187.0`, `examples/jsm/`), licence **MIT**
(see `../three.LICENSE`, Copyright 2010-2026 three.js authors). Source: https://github.com/mrdoob/three.js/tree/r187/examples/jsm

The only edits: every bare `from 'three'` import is rewritten to the relative path of `public/vendor/three.module.js`
(no import map, no build step).

| folder | files | used by |
|---|---|---|
| `postprocessing/` | EffectComposer, Pass, RenderPass, ShaderPass, MaskPass, UnrealBloomPass, OutputPass, GTAOPass | `public/post.js` (high quality only) |
| `shaders/` | CopyShader, LuminosityHighPassShader, OutputShader, GTAOShader, PoissonDenoiseShader, SimplexNoise | the passes above |
| `shaders/` | HorizontalTiltShiftShader, VerticalTiltShiftShader (no `three` import, copied as is) | `public/post.js` block view tilt-shift |
| `geometries/` | RoundedBoxGeometry | `public/scene3d.js` (bevelled furniture and walls) |

`shaders/SimplexNoise.js` is `examples/jsm/math/SimplexNoise.js`; it sits in `shaders/` and `GTAOPass.js` imports it
from there (`'../shaders/SimplexNoise.js'` instead of `'../math/SimplexNoise.js'`).

Other folders here (`loaders/`, `utils/`) are vendored the same way by other workstreams.

- `libs/meshopt_decoder.module.js` (visual round 9): three r187 `examples/jsm/libs/meshopt_decoder.module.js`, MIT,
  unchanged (it has no `'three'` import). `interior.js` and `stations.js` pass it to `GLTFLoader.setMeshoptDecoder()`
  because both GLBs now use `EXT_meshopt_compression`.
