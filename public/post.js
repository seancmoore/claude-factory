// Post stack for high quality: scene (MSAA, depth texture) -> GTAO at half resolution (normals rebuilt from depth, so
// the scene is drawn once) -> glow (a dual-filter bloom: soft-knee bright pass at half resolution, five downsamples
// to 1/64, tent upsamples added back level by level, the wide levels tinted toward lamp amber) -> one full-resolution
// pass that multiplies the AO, adds the glow, tone maps, grades and writes to the screen. Low quality never builds
// this: scene3d renders straight to the canvas with the same palette.
// `pulse(hex, strength, seconds)` is a soft event glow (shift complete): a screen-blended edge wash plus a bloom
// boost that rises in 0.2 s and decays; never white, never gold (the caller picks the colour).
// The grade: shadows lifted toward dusk indigo, highlights warmed, a slight vignette, and a little dither so the
// sky gradient never bands.
// Block view adds a tilt-shift (the model-town photo look, docs/ART_BIBLE.md section 4): the scene is blurred at half
// resolution by the vendored three.js tilt-shift shaders (two 9-tap passes, their blur spread re-aimed at a focus
// band instead of a focus line), and the grade mixes the blur in above and below the band. `tilt` (0..1) is set by
// scene3d.js every frame and eases in and out with the camera flight; at 0 the two passes are skipped.
// The painted sky is kept out of it (visual round 8): the grade traces each pixel's view ray to skyline.js's backdrop
// cylinder (`SKY.radius`, `SKY.horizon`) and keeps only `skyBlur` (15 %) of the blur above the painted horizon, so the
// moon and the clouds stay legible instead of smearing into a bright band.
// Tiers and dynamic resolution (visual round 9): `setTier({ aoDiv, levels })` picks the AO resolution (2 = half, the
// High tier; 4 = quarter, Balanced) and the number of glow levels (6 High, 5 Balanced). `setScale(s)` (1, 0.85 or
// 0.72, chosen by scene3d.js from the smoothed frame time) renders the scene, AO, glow and tilt-shift at that share of
// the canvas resolution; the grade pass draws at full canvas resolution, so it upsamples (bilinear) and its dither
// lands on real screen pixels. The canvas and the overlay never change size. `ao` = false skips the AO passes.
// Visual round 10: the grade pass first runs a contrast-adaptive sharpen (CAS, after AMD FidelityFX, MIT) on the
// scene texture at its own texel size, so a 85 % or 72 % render still reads crisp after the upsample; `sharpen`
// (0.3) is the full-resolution strength and `setSharp()` raises it as the scale drops. It skips the painted sky (by
// depth) and runs before the glow is added, so the bloom halo is never sharpened. The floor view's tilt-shift band
// now covers the whole slab (scene3d.js updateTilt), so only the city strip and the street blur there.

import * as THREE from './vendor/three.module.js';
import { GTAOPass } from './vendor/addons/postprocessing/GTAOPass.js';
import { FullScreenQuad } from './vendor/addons/postprocessing/Pass.js';
import { HorizontalTiltShiftShader } from './vendor/addons/shaders/HorizontalTiltShiftShader.js';
import { VerticalTiltShiftShader } from './vendor/addons/shaders/VerticalTiltShiftShader.js';
import { SKY } from './skyline.js';

// The vendored shaders blur by distance from one line (r); here the spread is 0 inside the band [uLo, uHi] (vUv.y,
// 0 = bottom) and ramps to full over uRamp outside it.
const BAND = `uniform float uLo; uniform float uHi; uniform float uRamp;
float tiltRamp( float y ) { return clamp( max( uLo - y, y - uHi ) / uRamp, 0.0, 1.0 ); }`;
function tiltMaterial(shader, k) {
  const m = new THREE.ShaderMaterial({
    uniforms: { ...THREE.UniformsUtils.clone(shader.uniforms), uLo: { value: 0.2 }, uHi: { value: 0.6 }, uRamp: { value: 0.25 } },
    vertexShader: shader.vertexShader,
    fragmentShader: shader.fragmentShader.replace('uniform float r;', 'uniform float r;\n' + BAND)
      .replace(`float ${k}${k} = ${k} * abs( r - vUv.y );`, `float ${k}${k} = ${k} * tiltRamp( vUv.y );`),
    depthTest: false, depthWrite: false,
  });
  if (!m.fragmentShader.includes('tiltRamp( vUv.y )')) throw new Error('tilt-shift shader changed upstream');
  return m;
}

const GradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    tAO: { value: null },
    tBloom: { value: null },
    uBloom: { value: 1 },
    uPulse: { value: new THREE.Vector4(0, 0, 0, 0) }, // display-space rgb, amount
    uAO: { value: 1 },
    tDepth: { value: null },
    uAOTexel: { value: new THREE.Vector2(1, 1) },
    uNearFar: { value: new THREE.Vector2(0.1, 260) },
    toneMappingExposure: { value: 1 },
    uLift: { value: new THREE.Vector3(0.122, 0.102, 0.227) }, // #1f1a3a in display space
    uLiftAmt: { value: 0.32 },
    uWarm: { value: new THREE.Vector3(1.035, 1.0, 0.95) },
    uWarmAmt: { value: 0.6 },
    uVignette: { value: 0.15 },
    // polish round 3: the vignette's tone. Night (w = 0) multiplies toward black as before; day (w = 1) multiplies
    // toward a neutral dusk grey (polish round 4: was a warm grey reached through a min(), which creamed bright edges)
    uVigTone: { value: new THREE.Vector4(0.6, 0.6, 0.66, 0) },
    // polish round 3: FXAA (after Timothy Lottes' FXAA 3.11 console, simplified) on the scene before the sharpen, so
    // thin bright wall caps and parapets stop stair-stepping; 0 = off
    uFxaa: { value: 1 },
    uSat: { value: 1.0 },
    uContrast: { value: 1.0 },
    uPivot: { value: 0.5 }, // polish round 2: the contrast pivot (sRGB); night sets it low so the darks deepen
    tBlur: { value: null },
    uTilt: { value: 0 },
    uBand: { value: new THREE.Vector3(0.2, 0.6, 0.25) }, // lo, hi, ramp (vUv.y)
    // the painted sky (skyline.js): radius and horizon height of the backdrop cylinder, the share of the blur kept
    // above its horizon, and 1 when known. The backdrop is soft already; blurring it smeared the clouds into a band.
    uSky: { value: new THREE.Vector4(62, 1.6, 0.15, 0) },
    uInvProj: { value: new THREE.Matrix4() },
    uCamWorld: { value: new THREE.Matrix4() },
    // contrast-adaptive sharpen (visual round 10): source texel size, strength (0 = off), depth fade (m) for the sky
    uSrcTexel: { value: new THREE.Vector2(1, 1) },
    uSharp: { value: 0.3 },
    uSharpFar: { value: new THREE.Vector2(34, 52) },
    // the camera has just left a kept picture (still.js): that picture, its depth, its view and how much of it is left
    tOld: { value: null }, tOldZ: { value: null }, uOldVP: { value: new THREE.Matrix4() }, uOld: { value: 0 },
  },
  vertexShader: /* glsl */`
    precision highp float;
    uniform mat4 modelViewMatrix; uniform mat4 projectionMatrix;
    attribute vec3 position; attribute vec2 uv;
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */`
    precision highp float;
    uniform sampler2D tDiffuse; uniform sampler2D tAO; uniform sampler2D tBloom; uniform float uAO; uniform float uBloom; uniform vec4 uPulse;
    uniform sampler2D tDepth; uniform vec2 uAOTexel; uniform vec2 uNearFar;
    varying vec2 vUv;
    float linZ(vec2 uv) { float d = texture2D(tDepth, uv).x; float n = uNearFar.x, f = uNearFar.y; return n * f / (f - d * (f - n)); }
    // joint-bilateral upsample of the half-resolution AO: taps across a depth edge do not count, so no halo stairs
    float aoAt(vec2 uv) {
      float z0 = linZ(uv), sum = 0.0, wsum = 0.0;
      for (int i = 0; i < 5; i++) {
        vec2 o = i == 0 ? vec2(0.0) : i == 1 ? vec2(uAOTexel.x, 0.0) : i == 2 ? vec2(-uAOTexel.x, 0.0) : i == 3 ? vec2(0.0, uAOTexel.y) : vec2(0.0, -uAOTexel.y);
        float w = (i == 0 ? 1.5 : 1.0) * exp(-abs(linZ(uv + o) - z0) / (0.02 * z0));
        sum += texture2D(tAO, uv + o).r * w; wsum += w;
      }
      return sum / max(wsum, 1e-4);
    }
    uniform sampler2D tBlur; uniform float uTilt; uniform vec3 uBand;
    uniform vec4 uSky; uniform mat4 uInvProj; uniform mat4 uCamWorld;
    // metres above the painted horizon where this pixel's view ray meets the backdrop cylinder (centred on the origin)
    float skyHeight(vec2 uv) {
      vec4 v = uInvProj * vec4(uv * 2.0 - 1.0, 1.0, 1.0);
      vec3 d = normalize(mat3(uCamWorld) * (v.xyz / v.w)), o = uCamWorld[3].xyz;
      float a = max(dot(d.xz, d.xz), 1e-6), b = dot(o.xz, d.xz), c = dot(o.xz, o.xz) - uSky.x * uSky.x;
      float t = (-b + sqrt(max(b * b - a * c, 0.0))) / a;
      return o.y + t * d.y - uSky.y;
    }
    // Contrast-adaptive sharpen (after AMD FidelityFX CAS, MIT): a 5-tap cross on the scene texture at its own texel
    // size, so a 72 % or 85 % render stays crisp after the bilinear upsample. The amount adapts to local contrast (flat
    // areas and hard edges get little, soft detail the most), is computed on Reinhard-compressed values so lamps and
    // HDR highlights never ring, and fades out with depth so the painted sky is left alone. It runs on the scene only,
    // before the glow is added, so the bloom halo is never sharpened.
    uniform vec2 uSrcTexel; uniform float uSharp; uniform vec2 uSharpFar; uniform float uFxaa;
    // FXAA on tone-compressed luma (HDR lamps never ring): find the local edge direction from the four diagonal
    // neighbours, blend two and four taps along it, keep the four-tap blend unless it overshoots the neighbourhood
    float fxL(vec3 c) { c = c / (1.0 + c); return dot(c, vec3(0.299, 0.587, 0.114)); }
    vec3 fxaa(vec3 cM) {
      vec2 t = uSrcTexel;
      float lNW = fxL(texture2D(tDiffuse, vUv + vec2(-t.x, -t.y)).rgb), lNE = fxL(texture2D(tDiffuse, vUv + vec2(t.x, -t.y)).rgb);
      float lSW = fxL(texture2D(tDiffuse, vUv + vec2(-t.x, t.y)).rgb), lSE = fxL(texture2D(tDiffuse, vUv + vec2(t.x, t.y)).rgb), lM = fxL(cM);
      float lMin = min(lM, min(min(lNW, lNE), min(lSW, lSE))), lMax = max(lM, max(max(lNW, lNE), max(lSW, lSE)));
      if (lMax - lMin < max(0.0312, lMax * 0.125)) return cM;
      vec2 dir = vec2(-((lNW + lNE) - (lSW + lSE)), (lNW + lSW) - (lNE + lSE));
      float red = max((lNW + lNE + lSW + lSE) * 0.03125, 0.0078125), rcp = 1.0 / (min(abs(dir.x), abs(dir.y)) + red);
      dir = clamp(dir * rcp, -8.0, 8.0) * t;
      vec3 a = 0.5 * (texture2D(tDiffuse, vUv + dir * (1.0 / 3.0 - 0.5)).rgb + texture2D(tDiffuse, vUv + dir * (2.0 / 3.0 - 0.5)).rgb);
      vec3 b = a * 0.5 + 0.25 * (texture2D(tDiffuse, vUv - dir * 0.5).rgb + texture2D(tDiffuse, vUv + dir * 0.5).rgb);
      float lB = fxL(b);
      return (lB < lMin || lB > lMax) ? a : b;
    }
    vec3 cas(vec3 c) {
      vec3 a = texture2D(tDiffuse, vUv + vec2(0.0, uSrcTexel.y)).rgb, b = texture2D(tDiffuse, vUv - vec2(uSrcTexel.x, 0.0)).rgb;
      vec3 d = texture2D(tDiffuse, vUv + vec2(uSrcTexel.x, 0.0)).rgb, e = texture2D(tDiffuse, vUv - vec2(0.0, uSrcTexel.y)).rgb;
      vec3 ca = a / (1.0 + a), cb = b / (1.0 + b), cc = c / (1.0 + c), cd = d / (1.0 + d), ce = e / (1.0 + e);
      vec3 mn = min(cc, min(min(ca, cb), min(cd, ce))), mx = max(cc, max(max(ca, cb), max(cd, ce)));
      vec3 amp = sqrt(clamp(min(mn, 1.0 - mx) / max(mx, 1e-4), 0.0, 1.0));
      float far = 1.0 - smoothstep(uSharpFar.x, uSharpFar.y, linZ(vUv));
      vec3 w = -amp * mix(0.125, 0.2, clamp(uSharp, 0.0, 1.0)) * far;
      vec3 o = (w * (a + b + d + e) + c) / (1.0 + 4.0 * w);
      return max(o, vec3(0.0));
    }
    uniform sampler2D tOld; uniform sampler2D tOldZ; uniform mat4 uOldVP; uniform float uOld;
    // the kept picture's colour of the point this pixel shows, looked up where that point stood in it; a: 0 where it was
    // hidden there, outside the frame, or is a thing that moves
    vec4 oldAt(vec2 uv) {
      float d = texture2D(tDepth, uv).x;
      if (d >= 0.99999) return vec4(0.0);
      vec4 v = uInvProj * vec4(vec3(uv, d) * 2.0 - 1.0, 1.0);
      vec4 p = uOldVP * (uCamWorld * vec4(v.xyz / v.w, 1.0));
      vec3 q = p.xyz / p.w * 0.5 + 0.5;
      if (p.w <= 0.0 || min(q.x, q.y) < 0.0 || max(q.x, q.y) > 1.0) return vec4(0.0);
      float n = uNearFar.x, f = uNearFar.y, z = texture2D(tOldZ, q.xy).x;
      return vec4(texture2D(tOld, q.xy).rgb, 1.0 - smoothstep(0.01, 0.03, abs(n * f / (f - z * (f - n)) - p.w) / p.w));
    }
    uniform vec3 uLift; uniform float uLiftAmt; uniform vec3 uWarm; uniform float uWarmAmt; uniform float uVignette; uniform vec4 uVigTone; uniform float uSat; uniform float uContrast; uniform float uPivot;
    #include <tonemapping_pars_fragment>
    #include <colorspace_pars_fragment>
    void main() {
      vec4 c = texture2D(tDiffuse, vUv);
      // FXAA first, then the sharpen scaled down where FXAA found an edge (so it never re-sharpens the stairs)
      vec3 c0 = c.rgb;
      if (uFxaa > 0.0) c.rgb = mix(c.rgb, fxaa(c.rgb), uFxaa);
      if (uSharp > 0.0) { vec3 s = cas(c0); float e = clamp(length(c.rgb - c0) * 6.0, 0.0, 1.0); c.rgb = mix(c.rgb + (s - c0), c.rgb, e); }
      // AO with a slight curve: contact shadows under feet and props read at the default camera, open floor stays clean
      if (uAO > 0.0) c.rgb *= mix(1.0, pow(aoAt(vUv), 1.35), uAO);
      if (uOld > 0.0) { vec4 w = oldAt(vUv); c.rgb = mix(c.rgb, w.rgb, w.a * uOld); }
      if (uTilt > 0.0) {
        // polish round 4: below the band the blur is kept to the frame's bottom 12 % (the near street row stays
        // legible, only its very foot goes soft); above it the band's own ramp
        // above the band it reaches only 45 % until the frame's top 12 % (the far bank stays readable, not milky)
        float tbLo = clamp((min(uBand.x, 0.12) - vUv.y) / min(uBand.z, 0.1), 0.0, 1.0);
        float tb = max(tbLo, clamp((vUv.y - uBand.y) / uBand.z, 0.0, 1.0) * mix(0.45, 1.0, smoothstep(0.86, 0.95, vUv.y)));
        float k = uTilt * smoothstep(0.0, 1.0, tb);
        // the sky above the painted horizon keeps only a touch of the blur (its far city and clouds are painted soft)
        if (uSky.w > 0.0) k *= mix(1.0, uSky.z, smoothstep(0.2, 2.6, skyHeight(vUv)));
        c.rgb = mix(c.rgb, texture2D(tBlur, vUv).rgb, k);
      }
      c.rgb += texture2D(tBloom, vUv).rgb * uBloom;
      #if defined( AGX_TONE_MAPPING )
        c.rgb = AgXToneMapping(c.rgb);
      #elif defined( NEUTRAL_TONE_MAPPING )
        c.rgb = NeutralToneMapping(c.rgb);
      #elif defined( ACES_FILMIC_TONE_MAPPING )
        c.rgb = ACESFilmicToneMapping(c.rgb);
      #endif
      c = sRGBTransferOETF(c);
      float l = dot(c.rgb, vec3(0.2126, 0.7152, 0.0722));
      c.rgb = mix(vec3(l), c.rgb, uSat);
      // contrast about the pivot; under it a power curve with the same slope there, which eases into black instead of
      // cutting to it (polish round 7: the straight line sent everything under 0.12 to zero one channel at a time, so the
      // night streets and pavements all ended as the same near-black navy)
      vec3 hi = (c.rgb - uPivot) * uContrast + uPivot, lo = uPivot * pow(max(c.rgb, vec3(0.0)) / uPivot, vec3(uContrast));
      c.rgb = clamp(mix(lo, hi, step(vec3(uPivot), c.rgb)), 0.0, 1.0);
      l = dot(c.rgb, vec3(0.2126, 0.7152, 0.0722));
      // lift the darks toward dusk indigo (never toward grey), warm the lit parts
      float sh = 1.0 - smoothstep(0.0, 0.42, l);
      c.rgb = mix(c.rgb, max(c.rgb, uLift), uLiftAmt * sh) + uLift * 0.06 * sh;
      c.rgb = mix(c.rgb, c.rgb * uWarm, uWarmAmt * smoothstep(0.35, 0.95, l));
      vec2 d = vUv - 0.5;
      float r2 = dot(d, d) * 2.0;
      // polish round 4: the vignette only ever multiplies (never lifts or creams an edge), is capped at 12 % and starts
      // late, so the outer 8 % of the frame keeps at least about 90 % of its light (the corners lose the most). Night
      // multiplies toward black; day (uVigTone.w = 1) toward a neutral dusk grey (uVigTone.rgb), scaled so the loss in
      // luminance is the same vg either way.
      // by day the ramp starts sooner (a framed print: the edges sit a touch under the centre, never above it); at night
      // it starts late, so the Shipping Dock and the far corners keep their light
      float vg = min(uVignette, 0.12) * mix(smoothstep(0.3, 1.1, r2), smoothstep(0.08, 0.75, r2), uVigTone.w);
      vec3 vt = mix(vec3(1.0), (vec3(1.0) - uVigTone.rgb) / max(1.0 - dot(uVigTone.rgb, vec3(0.2126, 0.7152, 0.0722)), 0.05), uVigTone.w);
      c.rgb *= max(vec3(0.0), vec3(1.0) - vg * vt);
      // event pulse: a screen-blended wash, strongest at the edges (a glow around the frame, never a flat flash)
      if (uPulse.a > 0.0) c.rgb = 1.0 - (1.0 - c.rgb) * (1.0 - uPulse.rgb * uPulse.a * (0.1 + 0.9 * smoothstep(0.04, 0.6, r2)));
      // dither (1/255) against banding in the sky and the light pools
      float n = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
      c.rgb += (n - 0.5) / 255.0;
      gl_FragColor = vec4(c.rgb, 1.0);
    }`,
};

// GTAO at half resolution that stops at its denoised AO texture: the grade pass multiplies it in, which saves the
// pass's own full-resolution copy and blend.
class HalfGTAO extends GTAOPass {
  // div: 2 = half resolution (High), 4 = quarter (Balanced)
  setSize(w, h) { const d = this.div || 2; super.setSize(Math.max(1, Math.round(w / d)), Math.max(1, Math.round(h / d))); }
  renderAO(renderer) {
    const u = this.gtaoMaterial.uniforms, c = this.camera;
    u.cameraNear.value = c.near; u.cameraFar.value = c.far;
    u.cameraProjectionMatrix.value.copy(c.projectionMatrix);
    u.cameraProjectionMatrixInverse.value.copy(c.projectionMatrixInverse);
    u.cameraWorldMatrix.value.copy(c.matrixWorld);
    this._renderPass(renderer, this.gtaoMaterial, this.gtaoRenderTarget, 0xffffff, 1.0);
    this.pdMaterial.uniforms.cameraProjectionMatrixInverse.value.copy(c.projectionMatrixInverse);
    this._renderPass(renderer, this.pdMaterial, this.pdRenderTarget, 0xffffff, 1.0);
    return this.pdRenderTarget.texture;
  }
}

// Glow: a dual-filter bloom (Jimenez / Kawase style). Bright pass at half resolution with a soft knee on luminance
// (4 bilinear taps = a 4x4 box, each tap keyed on its own; NaN dropped, overflow capped). The scene's emissives peak
// near 1.0 linear (lantern glass, lit windows, clerestories) while lit plaster sits near 0.5, so the key is the scene
// times `gain` (1.6) before the 0.9 threshold: lamps clear it, walls do not. Then five 5-tap downsamples (1/4 .. 1/64), then tent
// upsamples added back into each level with additive blending, so the result in level 0 is the sum of blurs at six
// scales: a tight core round every lamp plus a long soft tail. Levels 3 to 5 are tinted toward lamp amber (#ffc98a)
// for a halation feel; screens keep their own colour in the tight levels. About 11 tiny passes, cheaper than the
// UnrealBloomPass it replaces (21 passes, two of them full 9 to 11 tap blurs per level).
const VERT = /* glsl */`varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const BRIGHT = /* glsl */`
  uniform sampler2D tDiffuse; uniform vec2 uTexel; uniform vec4 uKnee; // threshold, knee, cap, gain
  varying vec2 vUv;
  // each tap is keyed on its own, so a lamp two pixels wide is not averaged away before the threshold sees it
  vec3 tap(vec2 uv) {
    vec3 c = texture2D(tDiffuse, uv).rgb;
    if (!(c.r == c.r && c.g == c.g && c.b == c.b)) return vec3(0.0);
    c = min(c * uKnee.w, vec3(uKnee.z));
    float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
    float s = clamp(l - uKnee.x + uKnee.y, 0.0, 2.0 * uKnee.y);
    s = s * s / (4.0 * uKnee.y + 1e-4);
    return c * (max(s, l - uKnee.x) / max(l, 1e-4));
  }
  void main() {
    gl_FragColor = vec4(0.25 * (tap(vUv + uTexel * vec2(-1.0, -1.0)) + tap(vUv + uTexel * vec2(1.0, -1.0)) + tap(vUv + uTexel * vec2(-1.0, 1.0)) + tap(vUv + uTexel * vec2(1.0, 1.0))), 1.0);
  }`;
const DOWN = /* glsl */`
  uniform sampler2D tSrc; uniform vec2 uTexel; varying vec2 vUv;
  void main() {
    vec3 c = texture2D(tSrc, vUv).rgb * 4.0;
    c += texture2D(tSrc, vUv + uTexel * vec2(-1.0, -1.0)).rgb + texture2D(tSrc, vUv + uTexel * vec2(1.0, -1.0)).rgb;
    c += texture2D(tSrc, vUv + uTexel * vec2(-1.0, 1.0)).rgb + texture2D(tSrc, vUv + uTexel * vec2(1.0, 1.0)).rgb;
    gl_FragColor = vec4(c / 8.0, 1.0);
  }`;
const UP = /* glsl */`
  uniform sampler2D tSrc; uniform vec2 uTexel; uniform vec3 uTint; varying vec2 vUv;
  void main() {
    vec4 d = uTexel.xyxy * vec4(1.0, 1.0, -1.0, 0.0);
    vec3 c = texture2D(tSrc, vUv - d.xy).rgb + 2.0 * texture2D(tSrc, vUv - d.wy).rgb + texture2D(tSrc, vUv - d.zy).rgb;
    c += 2.0 * texture2D(tSrc, vUv + d.zw).rgb + 4.0 * texture2D(tSrc, vUv).rgb + 2.0 * texture2D(tSrc, vUv + d.xw).rgb;
    c += texture2D(tSrc, vUv + d.zy).rgb + 2.0 * texture2D(tSrc, vUv + d.wy).rgb + texture2D(tSrc, vUv + d.xy).rgb;
    gl_FragColor = vec4(c * (uTint / 16.0), 1.0);
  }`;
const LEVELS = 6; // half resolution, then 1/4 .. 1/64
const GLOW_GAIN = 5; // maps the UnrealBloom-era strength (0.65 at night) onto the normalised sum of six levels
const HALATION = [1, 0.79, 0.54]; // #ffc98a in display space; applied in linear below, luminance-normalised

class Glow {
  constructor() {
    const rt = () => new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
    this.rts = Array.from({ length: LEVELS }, rt);
    const mat = (fragmentShader, uniforms, o = {}) => new THREE.ShaderMaterial({ uniforms, vertexShader: VERT, fragmentShader, depthTest: false, depthWrite: false, ...o });
    this.bright = mat(BRIGHT, { tDiffuse: { value: null }, uTexel: { value: new THREE.Vector2() }, uKnee: { value: new THREE.Vector4(0.9, 0.2, 48, 1.6) } });
    this.down = mat(DOWN, { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() } });
    this.up = mat(UP, { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() }, uTint: { value: new THREE.Vector3(1, 1, 1) } },
      { transparent: true, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor });
    this.quad = new FullScreenQuad(this.bright);
    this.threshold = 0.9; this.knee = 0.2; this.gain = 1.6; this.radius = 0.5; this.warmth = 0.55;
    this.tints = Array.from({ length: LEVELS }, () => new THREE.Vector3(1, 1, 1));
    this.norm = 1;
    this.levels = LEVELS; // 5 on the Balanced tier: one fewer wide level, two passes less
    this.sizes = [];
    this.setShape();
  }
  // radius 0..1 shapes the tail (how much of each wider level is added back); warmth tints the wide levels
  setShape(radius = this.radius, warmth = this.warmth) {
    this.radius = radius; this.warmth = warmth;
    const warm = HALATION.map((v) => Math.pow(v, 2.2));
    const wl = 0.2126 * warm[0] + 0.7152 * warm[1] + 0.0722 * warm[2];
    let total = 1, chain = 1;
    for (let i = 1; i < this.levels; i++) {
      const w = 0.55 + 0.5 * radius - 0.04 * i; // each wider level a little fainter: core plus a long soft tail
      const k = warmth * Math.min(1, Math.max(0, (i - 1) / 3)); // tight levels keep the source colour
      this.tints[i].set(...warm.map((v) => w * (1 - k + k * v / wl)));
      chain *= w; total += chain;
    }
    this.norm = 1 / total;
  }
  setSize(W, H) {
    let w = Math.max(1, Math.round(W / 2)), h = Math.max(1, Math.round(H / 2));
    this.sizes = [];
    for (const r of this.rts) { r.setSize(w, h); this.sizes.push([w, h]); w = Math.max(1, Math.round(w / 2)); h = Math.max(1, Math.round(h / 2)); }
    this.srcW = W; this.srcH = H;
  }
  render(r, input) {
    const oldAuto = r.autoClear;
    r.autoClear = false;
    const q = this.quad, b = this.bright.uniforms;
    b.tDiffuse.value = input; b.uTexel.value.set(1 / this.srcW, 1 / this.srcH);
    b.uKnee.value.set(this.threshold, this.knee, 48, this.gain);
    q.material = this.bright; r.setRenderTarget(this.rts[0]); q.render(r);
    q.material = this.down;
    for (let i = 1; i < this.levels; i++) {
      const [sw, sh] = this.sizes[i - 1];
      this.down.uniforms.tSrc.value = this.rts[i - 1].texture; this.down.uniforms.uTexel.value.set(1 / sw, 1 / sh);
      r.setRenderTarget(this.rts[i]); q.render(r);
    }
    q.material = this.up;
    for (let i = this.levels - 1; i > 0; i--) {
      const [sw, sh] = this.sizes[i];
      this.up.uniforms.tSrc.value = this.rts[i].texture; this.up.uniforms.uTexel.value.set(1 / sw, 1 / sh);
      this.up.uniforms.uTint.value.copy(this.tints[i]);
      r.setRenderTarget(this.rts[i - 1]); q.render(r);
    }
    r.autoClear = oldAuto;
    return this.rts[0].texture;
  }
  dispose() { for (const t of this.rts) t.dispose(); this.bright.dispose(); this.down.dispose(); this.up.dispose(); }
}

export class Post {
  constructor(renderer, scene, camera) {
    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera;
    const depthTexture = new THREE.DepthTexture(1, 1);
    depthTexture.type = THREE.UnsignedIntType;
    this.sceneRT = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4, depthTexture });
    this.gtao = new HalfGTAO(scene, camera, 1, 1, { depthTexture });
    this.gtao.updateGtaoMaterial({ radius: 0.5, distanceExponent: 1.6, thickness: 1.2, scale: 1.2, samples: 8, distanceFallOff: 1.0, screenSpaceRadius: false });
    this.gtao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 5, radiusExponent: 1.5, rings: 2, samples: 8 });
    this.bloom = new Glow();
    this.bloomStrength = 0.5;
    this.pulseState = null;
    this.white = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
    this.white.needsUpdate = true;
    this.black = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
    this.black.needsUpdate = true;
    this.grade = new THREE.RawShaderMaterial({
      uniforms: THREE.UniformsUtils.clone(GradeShader.uniforms),
      vertexShader: GradeShader.vertexShader, fragmentShader: GradeShader.fragmentShader, depthTest: false, depthWrite: false,
    });
    this.quad = new FullScreenQuad(this.grade);
    // tilt-shift: two half-resolution blur passes, only while tilt > 0
    const rt = () => new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false });
    this.tiltA = rt(); this.tiltB = rt();
    this.tiltH = tiltMaterial(HorizontalTiltShiftShader, 'h');
    this.tiltV = tiltMaterial(VerticalTiltShiftShader, 'v');
    this.tiltQuad = new FullScreenQuad(this.tiltH);
    this.tilt = 0;
    this.band = new THREE.Vector3(0.2, 0.6, 0.25);
    this.tiltSpread = 0.9; // half-resolution pixels between taps at full blur (9 taps; polish round 4: 0.9, was 1.2)
    this.skyBlur = 0.1; // polish round 4: 0.1 (was 0.15); share of the tilt-shift blur kept on the painted sky above its horizon
    this.toneMapping = -1;
    this.ao = true;
    this.aoLook = 1;
    this.scale = 1; // render scale (dynamic resolution): share of the canvas resolution the passes draw at
    this.sharpNow = 0.3;
    this.sharpen = 0.3; // CAS strength at full resolution (see setSharp)
    this.css = [1, 1, 1];
  }
  // { aoDiv: 2 | 4, levels: 5 | 6 }
  setTier(o = {}) {
    const div = o.aoDiv === 4 ? 4 : 2, levels = Math.max(3, Math.min(LEVELS, o.levels || LEVELS));
    if (div === this.gtao.div && levels === this.bloom.levels) return;
    this.gtao.div = div;
    this.bloom.levels = levels;
    this.bloom.setShape();
    this.setSize(...this.css);
  }
  setScale(s) {
    s = Math.max(0.5, Math.min(1, +s || 1));
    if (s === this.scale) return;
    this.scale = s;
    this.setSize(...this.css);
  }
  setSize(w, h, dpr) {
    this.css = [w, h, dpr];
    const k = dpr * this.scale;
    const W = Math.max(1, Math.round(w * k)), H = Math.max(1, Math.round(h * k));
    this.sceneRT.setSize(W, H);
    if (this.still) this.still.setSize(W, H);
    this.grade.uniforms.uSrcTexel.value.set(1 / W, 1 / H);
    this.setSharp();
    this.gtao.setSize(W, H);
    const d = this.gtao.div || 2;
    this.grade.uniforms.uAOTexel.value.set(1 / Math.max(1, Math.round(W / d)), 1 / Math.max(1, Math.round(H / d)));
    this.bloom.setSize(W, H);
    const hw = Math.max(1, Math.round(W / 2)), hh = Math.max(1, Math.round(H / 2));
    this.tiltA.setSize(hw, hh); this.tiltB.setSize(hw, hh);
    this.tiltH.uniforms.h.value = this.tiltSpread / hw;
    this.tiltV.uniforms.v.value = this.tiltSpread / hh;
  }
  // Sharpen strength (visual round 10): `sharpen` at full resolution (0.3), more as the render scale drops (0.5 at
  // 85 %, 0.66 at 72 %), so a dynamic-resolution step reads about as crisp as a full one. 0 turns it off.
  setSharp(base = this.sharpen) {
    this.sharpen = base;
    this.sharpNow = this.grade.uniforms.uSharp.value = base > 0 ? Math.min(0.75, base + (1 - this.scale) * 1.3) : 0;
  }
  // focus band in screen fractions from the bottom (lo, hi) and the ramp to full blur outside it
  setBand(lo, hi, ramp) { this.band.set(lo, hi, ramp); }
  // theme knobs: { bloom: [strength, radius, threshold], lift, warm, ao, sat, contrast, vignette }. The glow keeps
  // the UnrealBloom-era numbers: strength 0.65 / radius 0.45 / threshold 0.9 at night reads as lamps with soft halos;
  // day's threshold 1.7 leaves only the sun glints. Optional extras: glowKnee, glowWarmth.
  setLook(o) {
    if (o.bloom) {
      this.bloomStrength = o.bloom[0];
      this.bloom.threshold = o.bloom[2];
      this.bloom.knee = o.glowKnee ?? 0.2;
      this.bloom.setShape(o.bloom[1], o.glowWarmth ?? (o.bloom[2] < 1.2 ? 0.55 : 0.2));
    }
    const u = this.grade.uniforms;
    if (o.lift != null) u.uLiftAmt.value = o.lift;
    if (o.warm != null) u.uWarmAmt.value = o.warm;
    if (o.sat != null) u.uSat.value = o.sat;
    if (o.vignette != null) u.uVignette.value = o.vignette;
    // polish round 3: day looks (the high bloom threshold of the sunny grade) take the warm grey vignette tone
    if (o.bloom) u.uVigTone.value.w = o.vigTone ?? (o.bloom[2] > 1.4 ? 1 : 0);
    u.uContrast.value = o.contrast ?? 1;
    u.uPivot.value = o.pivot ?? 0.5;
    if (o.ao != null) this.aoLook = o.ao;
  }
  // A soft glow for an event (shift complete): colour as a hex number or '#rrggbb', strength 0..1 (0.25 is
  // plenty), seconds to decay. Bad input is ignored, never thrown.
  pulse(color, strength = 0.25, seconds = 1.6) {
    try {
      const hex = typeof color === 'string' ? parseInt(color.replace('#', ''), 16) : +color;
      if (!Number.isFinite(hex)) return;
      const s = Math.min(1, Math.max(0, +strength || 0)), d = Math.min(8, Math.max(0.2, +seconds || 1.6));
      if (!s) return;
      this.pulseState = { r: ((hex >> 16) & 255) / 255, g: ((hex >> 8) & 255) / 255, b: (hex & 255) / 255, s, d, t0: performance.now() };
    } catch { /* never let a decorative call break the frame */ }
  }
  pulseAmount() {
    const p = this.pulseState;
    if (!p) return 0;
    const t = (performance.now() - p.t0) / 1000;
    if (t >= p.d) { this.pulseState = null; return 0; }
    const rise = Math.min(1, t / 0.2), fall = 1 - Math.max(0, t - 0.2) / Math.max(0.01, p.d - 0.2);
    return p.s * rise * rise * (3 - 2 * rise) * fall * fall;
  }
  // Every full-screen shader the stack draws, linked in parallel ahead of the first frame (round 8). They are in no scene,
  // so compiling the scene missed them: each one then linked inside the first frames and froze the page (1 to 4 s in
  // all on a laptop). Compiled in a scene of their own, without lights or fog, for the targets they are drawn into.
  compileAsync() {
    const r = this.renderer, prev = r.getRenderTarget(), cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.syncTone();
    const geo = new THREE.PlaneGeometry(2, 2);
    geo.deleteAttribute('normal'); // like FullScreenQuad's triangle: three keys a program on having normals, and a twin helps nobody
    const link = (target, mats) => {
      const s = new THREE.Scene();
      for (const m of mats) s.add(new THREE.Mesh(geo, m));
      r.setRenderTarget(target);
      return r.compileAsync(s, cam);
    };
    try {
      const b = this.bloom, g = this.gtao;
      const s = this.still;
      return Promise.all([...(s ? [link(s.accA, s.mats())] : []), link(g.gtaoRenderTarget, [g.gtaoMaterial, g.pdMaterial]), link(b.rts[0], [b.bright, b.down, b.up]), link(this.tiltA, [this.tiltH, this.tiltV]), link(null, [this.grade])]);
    } catch (e) { return Promise.reject(e); } finally { r.setRenderTarget(prev); }
  }
  syncTone() {
    const r = this.renderer;
    const tone = r.sceneTone ?? r.toneMapping; // (scene3d.js setTone: the sign of the exposure is the scene shaders' switch)
    if (this.toneMapping !== tone) {
      this.toneMapping = tone;
      const name = { [THREE.AgXToneMapping]: 'AGX', [THREE.NeutralToneMapping]: 'NEUTRAL', [THREE.ACESFilmicToneMapping]: 'ACES_FILMIC' }[tone];
      this.grade.defines = name ? { [name + '_TONE_MAPPING']: '' } : {};
      this.grade.needsUpdate = true;
    }
  }
  render() {
    const r = this.renderer, u = this.grade.uniforms;
    this.syncTone();
    u.toneMappingExposure.value = Math.abs(r.toneMappingExposure);
    r.setRenderTarget(this.sceneRT);
    r.clear();
    // the kept picture (still.js): all there is behind the live things once it is up, laid over the normal frame while
    // it fades in. It brings its own soft shadows and edges, so AO, FXAA and most of the sharpen step back
    const st = this.still && this.still.showing ? this.still : null, k = st ? st.cover : 0;
    if (!st) r.render(this.scene, this.camera);
    else { if (k < 1) st.plain(); st.show(this.sceneRT); }
    const old = !st && this.still ? this.still.leaveK : 0;
    u.uOld.value = old * old * (3 - 2 * old);
    if (old > 0) { u.tOld.value = this.still.hold.texture; u.tOldZ.value = this.still.zRT.texture; u.uOldVP.value.copy(this.still.oldVP); u.uInvProj.value.copy(this.camera.projectionMatrixInverse); u.uCamWorld.value.copy(this.camera.matrixWorld); }
    else { u.tOld.value = u.tOldZ.value = this.black; }
    const ao = this.ao && this.aoLook > 0 && k < 1;
    u.uAO.value = ao ? this.aoLook * (1 - k) : 0;
    u.uFxaa.value = 1 - k;
    u.uSharp.value = this.sharpNow * (1 - 0.35 * k);
    u.tDepth.value = this.sceneRT.depthTexture;
    u.uNearFar.value.set(this.camera.near, this.camera.far);
    u.tAO.value = ao ? this.gtao.renderAO(r) : this.white;
    const pa = this.pulseAmount(), ps = this.pulseState;
    u.uPulse.value.set(ps ? ps.r : 0, ps ? ps.g : 0, ps ? ps.b : 0, pa);
    const bs = this.bloomStrength * (1 + 1.2 * pa);
    u.uBloom.value = bs * this.bloom.norm * GLOW_GAIN;
    u.tBloom.value = bs > 0 ? this.bloom.render(r, this.sceneRT.texture) : this.black;
    u.tDiffuse.value = this.sceneRT.texture;
    u.uTilt.value = this.tilt;
    if (this.tilt > 0.001) {
      for (const m of [this.tiltH, this.tiltV]) { m.uniforms.uLo.value = this.band.x; m.uniforms.uHi.value = this.band.y; m.uniforms.uRamp.value = this.band.z; }
      u.uBand.value.copy(this.band);
      if (SKY.radius > 0) { u.uSky.value.set(SKY.radius, SKY.horizon, this.skyBlur, 1); u.uInvProj.value.copy(this.camera.projectionMatrixInverse); u.uCamWorld.value.copy(this.camera.matrixWorld); }
      this.tiltH.uniforms.tDiffuse.value = this.sceneRT.texture;
      this.tiltQuad.material = this.tiltH; r.setRenderTarget(this.tiltA); this.tiltQuad.render(r);
      this.tiltV.uniforms.tDiffuse.value = this.tiltA.texture;
      this.tiltQuad.material = this.tiltV; r.setRenderTarget(this.tiltB); this.tiltQuad.render(r);
      u.tBlur.value = this.tiltB.texture;
    } else u.tBlur.value = this.black;
    r.setRenderTarget(null);
    this.quad.render(r);
  }
  dispose() {
    if (this.still) this.still.dispose();
    this.sceneRT.dispose(); this.gtao.dispose(); this.bloom.dispose(); this.grade.dispose(); this.quad.dispose(); this.white.dispose(); this.black.dispose();
    this.tiltA.dispose(); this.tiltB.dispose(); this.tiltH.dispose(); this.tiltV.dispose(); this.tiltQuad.dispose();
  }
}
