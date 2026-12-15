// Post stack for high quality: scene (MSAA, depth texture) -> GTAO at half resolution (normals rebuilt from depth, so
// the scene is drawn once) -> soft bloom on emissives only (half resolution and below) -> one full-resolution pass
// that multiplies the AO, adds the bloom, tone maps, grades and writes to the screen. Low quality never builds this: scene3d renders straight to the canvas with the same palette.
// The grade: shadows lifted toward dusk indigo, highlights warmed, a slight vignette, and a little dither so the
// sky gradient never bands.
// Block view adds a tilt-shift (the model-town photo look, docs/ART_BIBLE.md section 4): the scene is blurred at half
// resolution by the vendored three.js tilt-shift shaders (two 9-tap passes, their blur spread re-aimed at a focus
// band instead of a focus line), and the grade mixes the blur in above and below the band. `tilt` (0..1) is set by
// scene3d.js every frame and eases in and out with the camera flight; at 0 the two passes are skipped.

import * as THREE from './vendor/three.module.js';
import { GTAOPass } from './vendor/addons/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from './vendor/addons/postprocessing/UnrealBloomPass.js';
import { FullScreenQuad } from './vendor/addons/postprocessing/Pass.js';
import { HorizontalTiltShiftShader } from './vendor/addons/shaders/HorizontalTiltShiftShader.js';
import { VerticalTiltShiftShader } from './vendor/addons/shaders/VerticalTiltShiftShader.js';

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
    uSat: { value: 1.0 },
    uContrast: { value: 1.0 },
    tBlur: { value: null },
    uTilt: { value: 0 },
    uBand: { value: new THREE.Vector3(0.2, 0.6, 0.25) }, // lo, hi, ramp (vUv.y)
  },
  vertexShader: /* glsl */`
    precision highp float;
    uniform mat4 modelViewMatrix; uniform mat4 projectionMatrix;
    attribute vec3 position; attribute vec2 uv;
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */`
    precision highp float;
    uniform sampler2D tDiffuse; uniform sampler2D tAO; uniform sampler2D tBloom; uniform float uAO;
    uniform sampler2D tDepth; uniform vec2 uAOTexel; uniform vec2 uNearFar;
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
    uniform vec3 uLift; uniform float uLiftAmt; uniform vec3 uWarm; uniform float uWarmAmt; uniform float uVignette; uniform float uSat; uniform float uContrast;
    #include <tonemapping_pars_fragment>
    #include <colorspace_pars_fragment>
    varying vec2 vUv;
    void main() {
      vec4 c = texture2D(tDiffuse, vUv);
      if (uAO > 0.0) c.rgb *= mix(1.0, aoAt(vUv), uAO);
      if (uTilt > 0.0) {
        float tb = clamp(max(uBand.x - vUv.y, vUv.y - uBand.y) / uBand.z, 0.0, 1.0);
        c.rgb = mix(c.rgb, texture2D(tBlur, vUv).rgb, uTilt * smoothstep(0.0, 1.0, tb));
      }
      c.rgb += texture2D(tBloom, vUv).rgb;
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
      c.rgb = clamp((c.rgb - 0.5) * uContrast + 0.5, 0.0, 1.0);
      l = dot(c.rgb, vec3(0.2126, 0.7152, 0.0722));
      // lift the darks toward dusk indigo (never toward grey), warm the lit parts
      float sh = 1.0 - smoothstep(0.0, 0.42, l);
      c.rgb = mix(c.rgb, max(c.rgb, uLift), uLiftAmt * sh) + uLift * 0.06 * sh;
      c.rgb = mix(c.rgb, c.rgb * uWarm, uWarmAmt * smoothstep(0.35, 0.95, l));
      vec2 d = vUv - 0.5;
      c.rgb *= 1.0 - uVignette * smoothstep(0.1, 0.55, dot(d, d) * 2.0);
      // dither (1/255) against banding in the sky and the light pools
      float n = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
      c.rgb += (n - 0.5) / 255.0;
      gl_FragColor = vec4(c.rgb, 1.0);
    }`,
};

// GTAO at half resolution that stops at its denoised AO texture: the grade pass multiplies it in, which saves the
// pass's own full-resolution copy and blend.
class HalfGTAO extends GTAOPass {
  setSize(w, h) { super.setSize(Math.max(1, Math.round(w / 2)), Math.max(1, Math.round(h / 2))); }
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

// Unreal bloom that stops at its composited mip texture (half resolution): the grade pass adds it, instead of the
// pass blending it back over the full-resolution scene.
class SoftBloom extends UnrealBloomPass {
  constructor(...args) {
    super(...args);
    // one NaN or overflowed (half float) pixel anywhere in the scene would smear across the whole frame through the
    // blur mips and black it out: the bright pass drops NaNs and caps the input
    const m = this.materialHighPassFilter, find = 'vec4 texel = texture2D( tDiffuse, vUv );';
    if (m.fragmentShader.includes(find)) {
      m.fragmentShader = m.fragmentShader.replace(find, find + '\n\t\t\ttexel =( texel.r == texel.r && texel.g == texel.g && texel.b == texel.b ) ? min( texel, vec4( 64.0 ) ) : vec4( 0.0 );');
      m.needsUpdate = true;
    }
  }
  renderBloom(renderer, input) {
    renderer.getClearColor(this._oldClearColor);
    this._oldClearAlpha = renderer.getClearAlpha();
    const oldAutoClear = renderer.autoClear;
    renderer.autoClear = false;
    renderer.setClearColor(this.clearColor, 0);
    this.highPassUniforms.tDiffuse.value = input;
    this.highPassUniforms.luminosityThreshold.value = this.threshold;
    this._fsQuad.material = this.materialHighPassFilter;
    renderer.setRenderTarget(this.renderTargetBright);
    renderer.clear();
    this._fsQuad.render(renderer);
    let inp = this.renderTargetBright;
    for (let i = 0; i < this.nMips; i++) {
      const m = this.separableBlurMaterials[i];
      this._fsQuad.material = m;
      m.uniforms.colorTexture.value = inp.texture;
      m.uniforms.direction.value = UnrealBloomPass.BlurDirectionX;
      renderer.setRenderTarget(this.renderTargetsHorizontal[i]); renderer.clear(); this._fsQuad.render(renderer);
      m.uniforms.colorTexture.value = this.renderTargetsHorizontal[i].texture;
      m.uniforms.direction.value = UnrealBloomPass.BlurDirectionY;
      renderer.setRenderTarget(this.renderTargetsVertical[i]); renderer.clear(); this._fsQuad.render(renderer);
      inp = this.renderTargetsVertical[i];
    }
    this._fsQuad.material = this.compositeMaterial;
    this.compositeMaterial.uniforms.bloomStrength.value = this.strength;
    this.compositeMaterial.uniforms.bloomRadius.value = this.radius;
    this.compositeMaterial.uniforms.bloomTintColors.value = this.bloomTintColors;
    renderer.setRenderTarget(this.renderTargetsHorizontal[0]); renderer.clear(); this._fsQuad.render(renderer);
    renderer.setClearColor(this._oldClearColor, this._oldClearAlpha);
    renderer.autoClear = oldAutoClear;
    return this.renderTargetsHorizontal[0].texture;
  }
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
    this.gtao.updateGtaoMaterial({ radius: 0.4, distanceExponent: 1.6, thickness: 1.2, scale: 1.1, samples: 8, distanceFallOff: 1.0, screenSpaceRadius: false });
    this.gtao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 5, radiusExponent: 1.5, rings: 2, samples: 8 });
    this.bloom = new SoftBloom(new THREE.Vector2(256, 256), 0.5, 0.55, 1.0);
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
    this.tiltSpread = 1.2; // half-resolution pixels between taps at full blur (9 taps)
    this.toneMapping = -1;
    this.ao = true;
    this.aoLook = 1;
  }
  setSize(w, h, dpr) {
    const W = Math.max(1, Math.round(w * dpr)), H = Math.max(1, Math.round(h * dpr));
    this.sceneRT.setSize(W, H);
    this.gtao.setSize(W, H);
    this.grade.uniforms.uAOTexel.value.set(1 / Math.max(1, Math.round(W / 2)), 1 / Math.max(1, Math.round(H / 2)));
    this.bloom.setSize(W, H);
    const hw = Math.max(1, Math.round(W / 2)), hh = Math.max(1, Math.round(H / 2));
    this.tiltA.setSize(hw, hh); this.tiltB.setSize(hw, hh);
    this.tiltH.uniforms.h.value = this.tiltSpread / hw;
    this.tiltV.uniforms.v.value = this.tiltSpread / hh;
  }
  // focus band in screen fractions from the bottom (lo, hi) and the ramp to full blur outside it
  setBand(lo, hi, ramp) { this.band.set(lo, hi, ramp); }
  // theme knobs: { bloom: [strength, radius, threshold], lift, warm, ao, sat, contrast, vignette }
  setLook(o) {
    if (o.bloom) { this.bloom.strength = o.bloom[0]; this.bloom.radius = o.bloom[1]; this.bloom.threshold = o.bloom[2]; }
    const u = this.grade.uniforms;
    if (o.lift != null) u.uLiftAmt.value = o.lift;
    if (o.warm != null) u.uWarmAmt.value = o.warm;
    if (o.sat != null) u.uSat.value = o.sat;
    if (o.vignette != null) u.uVignette.value = o.vignette;
    u.uContrast.value = o.contrast ?? 1;
    if (o.ao != null) this.aoLook = o.ao;
  }
  render() {
    const r = this.renderer, u = this.grade.uniforms;
    if (this.toneMapping !== r.toneMapping) {
      this.toneMapping = r.toneMapping;
      const name = { [THREE.AgXToneMapping]: 'AGX', [THREE.NeutralToneMapping]: 'NEUTRAL', [THREE.ACESFilmicToneMapping]: 'ACES_FILMIC' }[r.toneMapping];
      this.grade.defines = name ? { [name + '_TONE_MAPPING']: '' } : {};
      this.grade.needsUpdate = true;
    }
    u.toneMappingExposure.value = r.toneMappingExposure;
    r.setRenderTarget(this.sceneRT);
    r.clear();
    r.render(this.scene, this.camera);
    const ao = this.ao && this.aoLook > 0;
    u.uAO.value = ao ? this.aoLook : 0;
    u.tDepth.value = this.sceneRT.depthTexture;
    u.uNearFar.value.set(this.camera.near, this.camera.far);
    u.tAO.value = ao ? this.gtao.renderAO(r) : this.white;
    u.tBloom.value = this.bloom.strength > 0 ? this.bloom.renderBloom(r, this.sceneRT.texture) : this.black;
    u.tDiffuse.value = this.sceneRT.texture;
    u.uTilt.value = this.tilt;
    if (this.tilt > 0.001) {
      for (const m of [this.tiltH, this.tiltV]) { m.uniforms.uLo.value = this.band.x; m.uniforms.uHi.value = this.band.y; m.uniforms.uRamp.value = this.band.z; }
      u.uBand.value.copy(this.band);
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
    this.sceneRT.dispose(); this.gtao.dispose(); this.bloom.dispose(); this.grade.dispose(); this.quad.dispose(); this.white.dispose(); this.black.dispose();
    this.tiltA.dispose(); this.tiltB.dispose(); this.tiltH.dispose(); this.tiltV.dispose(); this.tiltQuad.dispose();
  }
}
