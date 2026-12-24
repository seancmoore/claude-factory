// The kept picture ("still"), 2026-12-24. The factory is a diorama: at rest only the crew, a few machines, water, cars
// and smoke move, yet the whole town used to be lit and drawn again for every frame. Now, once the camera rests, the
// parts that stand still are drawn STILL.samples times with everything that is normally faked moved a little each time:
//   - the pixel grid by a sub-pixel (perfect edges, no MSAA, no FXAA);
//   - the sun across a small disc (its shadow gets a real soft edge);
//   - every room lamp inside its shade, with a shadow map of its room (furniture, shelves and walls throw soft lamp
//     shadows; the per-frame path has none);
//   - a second light direction anywhere in the sky dome (true soft sky shadow in corners, under tables and between
//     houses, instead of the screen-space guess).
// The average is kept. From then on a frame is: the kept picture (one quad that also writes depth), then only what moves.
// While the camera moves nothing here runs and the normal path (post.js) draws everything.
//
// Who moves is found out, not listed: Watch compares every mesh and material with its last frame. What changes on
// LIVE_HITS frames within LIVE_WIN s is "live" from then on; a single change (a note pinned up, a texture that arrived)
// blends into the picture over the next samples. Things that only change inside a shader (uTime) say so themselves with
// `userData.live = true` on the mesh, one of its parents or its material.
// Room lamps breathe and brighten with work: their light is kept in a picture of its own (accL), and each frame
// multiplies it by the room's present lamp level, so the rooms stay alive inside the kept picture.

import * as THREE from './vendor/three.module.js';
import { FullScreenQuad } from './vendor/addons/postprocessing/Pass.js';

export const STILL = {
  rest: 0.3, // s the camera must rest before the first sample
  first: 8, // samples before the picture may show
  samples: 40, // samples of a finished picture
  soft: 10, // a small change continues the running average as if this many samples had been taken
  fade: 0.45, // s from the per-frame picture to the kept one
  sunR: 0.055, // the sun's half size (tangent): 3 degrees, a big soft lamp over a model
  lampR: 0.13, // m a room lamp's bulb wanders in its shade
  sky: 0.85, // strength of the sky dome's shadow on everything but lamp light
  lamp: 0.8, // strength of the lamp shadows (the rest stands for light bounced off the walls)
  lampGain: 1.16, // lamp light given back for what the shadows take, so a room keeps its level
  skyGain: 1.1,
  air: 0.05, // how much lamp light the air in a room catches (soft shafts under the shades, cut by furniture)
  beat: 25, // s between quiet refreshes of a finished picture (whatever the watch could not see)
};
const LIVE_HITS = 3, LIVE_WIN = 4;
// layers: 0 stays on everything. Each mesh gets one of these on top (the per-frame path still draws layer 0)
const L_STILL = 27, L_LIVE = 28, L_CAST = 29, L_NONE = 26, L_SHOW = 25;
const TILE = 512, COLS = 5, ROWS = 2, ROOMS = COLS * ROWS;

// Samples are averaged tone-compressed (c / (1 + max c)) and expanded again when shown: an average of a lamp-lit wall
// cap and a dark street in linear light comes out of the tone mapper as a hard stair, whatever the sample count.
const PACK = 'vec3 pack(vec3 c) { return c / (1.0 + max(c.r, max(c.g, c.b))); } vec3 unpack(vec3 c) { return c / max(1.0 - max(c.r, max(c.g, c.b)), 0.01); }';
const WIDE = 1.3; // pixels the sub-pixel offset covers
// Halton sequence: even cover at any sample count
const halton = (i, b) => { let f = 1, r = 0; while (i > 0) { f /= b; r += f * (i % b); i = Math.floor(i / b); } return r; };
export const jitter = (n) => ({
  px: n ? (halton(n, 2) - 0.5) * WIDE : 0, py: n ? (halton(n, 3) - 0.5) * WIDE : 0, // sample 0 is the exact picture: its depth is the kept one
  sun: disc(halton(n + 1, 5), halton(n + 1, 7)), lamp: [halton(n + 1, 2) - 0.5, halton(n + 1, 3) - 0.5, halton(n + 1, 5) - 0.5],
  sky: dome(halton(n + 1, 2), halton(n + 1, 3)),
});
function disc(u, v) { const r = Math.sqrt(u), a = v * Math.PI * 2; return [r * Math.cos(a), r * Math.sin(a)]; }
// cosine weighted, kept 9 degrees off the horizon (a grazing map shadows with half the town and says nothing)
function dome(u, v) { const r = Math.sqrt(u) * 0.985, a = v * Math.PI * 2; return [r * Math.cos(a), Math.sqrt(1 - r * r), r * Math.sin(a)]; }

const VERT = 'out vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
const WORLD = `
  uniform sampler2D tDepth; uniform mat4 uInv;
  vec3 worldAt(vec2 uv) { vec4 p = uInv * vec4(vec3(uv, texture(tDepth, uv).x) * 2.0 - 1.0, 1.0); return p.xyz / p.w; }
  // the surface's normal from depth: of the two neighbours on each axis the one on the same surface (nearer in depth)
  vec3 normalAt(vec2 uv, vec3 p) {
    vec2 t = 1.0 / vec2(textureSize(tDepth, 0));
    vec3 a = worldAt(uv + vec2(t.x, 0.0)) - p, b = p - worldAt(uv - vec2(t.x, 0.0)), c = worldAt(uv + vec2(0.0, t.y)) - p, d = p - worldAt(uv - vec2(0.0, t.y));
    vec3 x = dot(a, a) < dot(b, b) ? a : b, y = dot(c, c) < dot(d, d) ? c : d;
    return normalize(cross(x, y));
  }`;
const DITHER = 'float dith(vec2 p, float s) { return fract(52.9829189 * fract(dot(p + s * 5.588238, vec2(0.06711056, 0.00583715)))) - 0.5; }';

function mat(fragmentShader, uniforms, o = {}) {
  const m = new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: VERT, fragmentShader, uniforms, depthTest: false, depthWrite: false, toneMapped: false, ...o });
  return m;
}
// a running average: new = old * (1 - uK) + sample * uK
const AVG = { transparent: true, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor };

// ---------- who moves ----------
export class Watch {
  constructor() { this.m = new WeakMap(); this.mats = new WeakMap(); this.t = 0; this.changed = 0; this.frame = 0; }
  // walks the visible scene once: gives every mesh its layer, returns how many still things changed since last time
  scan(scene, floor, now) {
    this.changed = 0; this.frame++; this.now = now;
    this.walk(scene, !!scene.userData.live, false, floor);
    return this.changed;
  }
  walk(o, live, inFloor, floor) {
    if (o.userData.live) live = true;
    if (o === floor) inFloor = true;
    if (o.isLight) { for (const l of [L_STILL, L_LIVE, L_CAST, L_NONE]) o.layers.enable(l); }
    else if ((o.isMesh || o.isPoints || o.isSprite || o.isLine) && (o.layers.mask & 1)) {
      let L = live || o.isPoints || o.isSprite || o.isSkinnedMesh || this.matLive(o.material);
      const s = this.m.get(o);
      if (!L) L = this.look(o, s);
      const cast = !L && inFloor && o.castShadow && !(o.material && o.material.transparent);
      o.layers.mask = (o.layers.mask & ~((1 << L_STILL) | (1 << L_LIVE) | (1 << L_CAST))) | (1 << (L ? L_LIVE : L_STILL)) | (cast ? 1 << L_CAST : 0);
    }
    const vis = o.visible;
    for (const c of o.children) if (vis) this.walk(c, live, inFloor, floor); else this.gone(c);
  }
  gone(o) { const s = this.m.get(o); if (s && s.seen) { s.seen = false; if (!s.live) this.changed++; } }
  matLive(m) {
    if (!m) return false;
    if (Array.isArray(m)) return m.some((x) => this.matLive(x));
    if (m.userData.live) return true;
    let s = this.mats.get(m);
    if (!s) { this.mats.set(m, (s = { f: -1, sig: null, hits: 0, t0: 0, live: false, dirty: false })); }
    if (s.f === this.frame || s.live) return s.live;
    s.f = this.frame;
    const c = m.color, e = m.emissive, em = m.emissiveMap, mp = m.map;
    const sig = (m.opacity ?? 1) * 3.1 + (m.emissiveIntensity ?? 0) * 7.7 + (c ? c.r * 11.3 + c.g * 13.7 + c.b * 17.1 : 0) + (e ? e.r * 19.9 + e.g * 23.3 + e.b * 29.7 : 0)
      + (em ? em.offset.x * 31.1 + em.offset.y * 37.3 + em.version : 0) + (mp ? mp.offset.x * 41.9 + mp.offset.y * 43.7 + mp.version * 3 + mp.id : 0) + m.version * 101;
    if (s.sig === null) { s.sig = sig; return false; }
    if (Math.abs(sig - s.sig) > 1e-5) { s.sig = sig; this.changed++; this.hit(s); }
    return s.live;
  }
  hit(s) {
    if (this.now - s.t0 > LIVE_WIN) { s.t0 = this.now; s.hits = 0; }
    if (++s.hits >= LIVE_HITS) s.live = true;
  }
  look(o, s) {
    const e = o.matrixWorld.elements, g = o.geometry, P = g && g.attributes;
    const v = (o.instanceMatrix ? o.instanceMatrix.version + (o.instanceColor ? o.instanceColor.version * 3 : 0) + o.count * 7 : 0) + (P && P.position ? P.position.version * 5 + (P.color ? P.color.version * 11 : 0) : 0) + (g ? g.id * 13 : 0);
    if (!s) { this.m.set(o, { e: Float32Array.from(e), v, seen: true, hits: 0, t0: 0, live: false }); this.changed++; return false; }
    if (s.live) { s.seen = true; return true; }
    let d = s.v !== v || !s.seen;
    if (!d) for (let i = 0; i < 16; i++) if (Math.abs(s.e[i] - e[i]) > 1e-4) { d = true; break; }
    if (d) { s.v = v; s.seen = true; s.e.set(e); this.changed++; this.hit(s); }
    return s.live;
  }
}

export class Still {
  // o: { sun, floor, post, lamps: { pos: Vector4[], rect: Vector4[], color: Color } }
  constructor(renderer, scene, camera, o) {
    this.r = renderer; this.scene = scene; this.camera = camera; this.o = o;
    this.watch = new Watch();
    this.on = true; this.n = 0; this.stage = 0; this.mix = 0; this.restT = 0; this.key = ''; this.extra = 0; this.beatT = 0;
    const half = (depth) => { const t = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: depth }); if (depth) { t.depthTexture = new THREE.DepthTexture(1, 1); t.depthTexture.type = THREE.UnsignedIntType; } return t; };
    this.sA = half(true); this.sB = half(true); // one sample: all light but the lamps; all light
    this.accA = half(false); this.accL = half(false);
    this.accO = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, format: THREE.RGFormat, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false });
    this.zRT = new THREE.WebGLRenderTarget(1, 1, { type: THREE.FloatType, format: THREE.RedFormat, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false });
    this.tiny = new THREE.WebGLRenderTarget(1, 1);
    this.lampRT = new THREE.WebGLRenderTarget(TILE * COLS, TILE * ROWS, { depthTexture: new THREE.DepthTexture(TILE * COLS, TILE * ROWS) });
    this.lampRT.depthTexture.type = THREE.UnsignedIntType;
    this.lampCam = new THREE.PerspectiveCamera();
    this.depthOnly = new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide });
    this.black = new THREE.Color(0, 0, 0);
    this.lampM = Array.from({ length: ROOMS }, () => new THREE.Matrix4());
    this.nominal = new Float32Array(ROOMS).fill(1);
    this.gain = new Float32Array(ROOMS).fill(1);
    const v = (value) => ({ value });
    this.addM = mat(`uniform sampler2D tSrc; uniform float uK; uniform float uN; in vec2 vUv; out vec4 o; ${DITHER} ${PACK}
      void main() { vec3 c = min(texelFetch(tSrc, ivec2(gl_FragCoord.xy), 0).rgb, vec3(60.0)); if (!(c.r + c.g + c.b >= 0.0)) c = vec3(0.0);
        o = vec4(pack(c) * (1.0 + dith(gl_FragCoord.xy, uN) / 700.0), uK); }`, { tSrc: v(null), uK: v(1), uN: v(0) }, AVG);
    this.zM = mat('uniform sampler2D tDepth; out vec4 o; void main() { o = vec4(texelFetch(tDepth, ivec2(gl_FragCoord.xy), 0).x); }', { tDepth: v(null) });
    // lamp light of this sample (all light less all light without lamps) times what the room's lamp can see
    this.lampAddM = mat(`precision highp sampler2D; uniform sampler2D tA; uniform sampler2D tB; uniform sampler2D tLamp; uniform float uK; uniform float uN; uniform float uAmt;
      uniform mat4 uLM[${ROOMS}]; uniform vec4 uRect[${ROOMS}]; uniform vec2 uNF; uniform vec4 uPos[${ROOMS}]; uniform vec3 uCol; uniform vec3 uCam; uniform float uAir; in vec2 vUv; out vec4 o; ${WORLD} ${DITHER} ${PACK}
      float lin(float d) { return uNF.x * uNF.y / (uNF.y - d * (uNF.y - uNF.x)); }
      // x: does the lamp of p's room see p (1 or 0; 1 where its map does not reach), y: which room, -1 outside
      vec2 lampSees(vec3 p) {
        for (int i = 0; i < ${ROOMS}; i++) {
          vec2 e = abs(p.xz - uRect[i].xy) - uRect[i].zw;
          if (max(e.x, e.y) > 0.06) continue;
          vec4 s = uLM[i] * vec4(p, 1.0);
          if (s.w <= uNF.x) return vec2(1.0, float(i));
          vec2 t = s.xy / s.w * 0.5 + 0.5;
          if (min(t.x, t.y) < 0.004 || max(t.x, t.y) > 0.996) return vec2(1.0, float(i));
          t = (t + vec2(float(i % ${COLS}), float(i / ${COLS}))) / vec2(${COLS}.0, ${ROWS}.0);
          return vec2(lin(texture(tLamp, t).x) < s.w - 0.012 ? 0.0 : 1.0, float(i));
        }
        return vec2(1.0, -1.0);
      }
      void main() {
        ivec2 q = ivec2(gl_FragCoord.xy);
        vec3 c = clamp(texelFetch(tB, q, 0).rgb - texelFetch(tA, q, 0).rgb, vec3(0.0), vec3(60.0));
        vec3 p = worldAt(vUv);
        float see = c.r + c.g + c.b > 1e-4 ? lampSees(p + normalAt(vUv, p) * 0.012).x : 1.0;
        c *= mix(1.0, see, uAmt);
        // one point of the view ray inside the room's air a sample, another each time: lit if the lamp sees it
        vec3 d = p - uCam;
        if (uAir > 0.0 && d.y < 0.0 && p.y < 1.2) {
          float t0 = clamp((1.2 - uCam.y) / d.y, 0.0, 1.0);
          vec3 q3 = uCam + d * mix(t0, 1.0, fract(dith(gl_FragCoord.xy, 0.0) + 0.5 + uN * 0.618034));
          vec2 s = lampSees(q3);
          if (s.y >= 0.0) {
            vec3 l = uPos[int(s.y)].xyz - q3;
            c += s.x * step(0.0, l.y) * uAir * length(d) * (1.0 - t0) * uPos[int(s.y)].w * uCol / (0.25 + dot(l, l));
          }
        }
        o = vec4(pack(c) * (1.0 + dith(gl_FragCoord.xy, uN) / 700.0), uK);
      }`, { tA: v(null), tB: v(null), tLamp: v(this.lampRT.depthTexture), tDepth: v(null), uInv: v(new THREE.Matrix4()), uLM: v(this.lampM), uRect: v(o.lamps.rect), uPos: v(o.lamps.pos), uCol: v(new THREE.Color()), uCam: v(new THREE.Vector3()), uAir: v(0), uNF: v(new THREE.Vector2(0.1, 3)), uK: v(1), uN: v(0), uAmt: v(1) }, AVG);
    // sky: r = seen x facing, g = facing (their ratio is the share of the dome this point sees)
    this.skyM = mat(`precision highp sampler2D; precision highp sampler2DShadow; uniform sampler2DShadow tSky; uniform mat4 uSM; uniform vec3 uDir; uniform float uK; uniform float uBias; in vec2 vUv; out vec4 o; ${WORLD}
      void main() {
        if (texture(tDepth, vUv).x >= 0.99999) { o = vec4(1.0, 1.0, 0.0, uK); return; }
        vec3 p = worldAt(vUv), n = normalAt(vUv, p);
        float f = max(dot(n, uDir), 0.0);
        vec4 s = uSM * vec4(p + n * uBias + uDir * uBias, 1.0);
        s.xyz /= s.w;
        float see = any(greaterThan(abs(s.xyz - 0.5), vec3(0.499))) ? 1.0 : texture(tSky, s.xyz);
        o = vec4(see * f, f, 0.0, uK);
      }`, { tSky: v(null), tDepth: v(null), uInv: v(new THREE.Matrix4()), uSM: v(new THREE.Matrix4()), uDir: v(new THREE.Vector3()), uK: v(1), uBias: v(0.02) }, AVG);
    // what every frame draws: the kept picture and its depth. The depth is pushed back by the pixel's own slope, so
    // flat live things lying on it (soft crew shadows, light pools) win at all four MSAA points
    this.showM = mat(`precision highp sampler2D; uniform sampler2D tA; uniform sampler2D tL; uniform sampler2D tO; uniform sampler2D tZ; uniform sampler2D tWas; uniform vec4 uAmt; uniform float uGain[${ROOMS}]; uniform vec4 uRect[${ROOMS}]; uniform mat4 uInv; uniform float uLamps; uniform vec2 uNF; in vec2 vUv; out vec4 o; ${PACK}
      void main() {
        ivec2 q = ivec2(gl_FragCoord.xy);
        vec3 c = unpack(texelFetch(tA, q, 0).rgb);
        vec2 k = texelFetch(tO, q, 0).rg;
        float z = texelFetch(tZ, q, 0).x;
        float see = z >= 0.99999 ? 1.0 : clamp(k.x / max(k.y, 1e-3), 0.0, 1.0);
        float bright = clamp(max(c.r, max(c.g, c.b)) - 0.9, 0.0, 1.0); // lamps and screens are light sources: no shade on them
        c *= mix(1.0, see * uAmt.y, uAmt.x * (1.0 - bright) * (z >= 0.99999 ? 0.0 : 1.0));
        if (uLamps > 0.0) {
          vec4 p = uInv * vec4(vec3(vUv, z) * 2.0 - 1.0, 1.0);
          vec2 w = (p.xyz / p.w).xz;
          float g = 1.0;
          for (int i = 0; i < ${ROOMS}; i++) { vec2 e = abs(w - uRect[i].xy) - uRect[i].zw; if (max(e.x, e.y) < 0.12) { g = uGain[i]; break; } }
          c += unpack(texelFetch(tL, q, 0).rgb) * g * uAmt.z;
        }
        if (uAmt.w < 1.0) c = unpack(mix(pack(texelFetch(tWas, q, 0).rgb), pack(c), uAmt.w));
        o = vec4(c, 1.0);
        float lz = uNF.x * uNF.y / (uNF.y - z * (uNF.y - uNF.x)), push = min(fwidth(lz), 0.03) + 0.0015;
        float l2 = lz + push;
        gl_FragDepth = z >= 0.99999 ? 1.0 : min(0.99999, (uNF.y - uNF.x * uNF.y / l2) / (uNF.y - uNF.x));
      }`, { tA: v(this.accA.texture), tL: v(this.accL.texture), tO: v(this.accO.texture), tZ: v(this.zRT.texture), tWas: v(this.sB.texture), uAmt: v(new THREE.Vector4()), uGain: v(this.gain), uRect: v(o.lamps.rect), uInv: v(new THREE.Matrix4()), uLamps: v(1), uNF: v(new THREE.Vector2()) },
    { depthTest: true, depthWrite: true, depthFunc: THREE.AlwaysDepth });
    this.copyM = mat('uniform sampler2D tSrc; out vec4 o; void main() { o = texelFetch(tSrc, ivec2(gl_FragCoord.xy), 0); }', { tSrc: v(null) });
    // it stands in the scene, first in line, on a layer only show() looks at: the picture and the live things must go
    // down in ONE render, because three.js throws the multisampled image away after each (updateMultisampleRenderTarget)
    this.sheet = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.showM);
    this.sheet.name = 'keptPicture'; this.sheet.frustumCulled = false; this.sheet.renderOrder = -1e6; this.sheet.layers.set(L_SHOW); this.sheet.castShadow = this.sheet.receiveShadow = false;
    scene.add(this.sheet);
    this.quad = new FullScreenQuad(this.addM);
    this.saveP = new THREE.Matrix4(); this.saveI = new THREE.Matrix4(); this.invVP = new THREE.Matrix4(); this.size = [0, 0];
    this.v = new THREE.Vector3(); this.v2 = new THREE.Vector3(); this.v3 = new THREE.Vector3();
  }
  setSize(W, H) {
    if (W === this.size[0] && H === this.size[1]) return;
    this.size = [W, H];
    for (const t of [this.sA, this.sB, this.accA, this.accL, this.accO, this.zRT]) t.setSize(W, H);
    this.reset();
  }
  reset() { this.n = 0; this.stage = 0; this.mix = 0; this.restT = 0; this.goal = STILL.samples; }
  // a small change: keep showing the picture and let it run into the new state
  soften() { if (this.n > STILL.soft) this.n = STILL.soft; this.goal = STILL.samples; this.reZ = true; }
  get showing() { return this.mix > 0; }
  get done() { return this.n >= this.goal; }
  // Once per frame before drawing. rest: the camera and the lids stand still. key: anything whose change makes the
  // picture worthless (view, theme, tier). near: small numbers whose change softens it. Returns true while the kept
  // picture is all there is to draw behind the live things.
  update(dt, rest, key, near) {
    const now = performance.now() / 1000, c = this.camera;
    const changed = this.watch.scan(this.scene, this.o.floor, now);
    if (!this.on) { if (this.n || this.mix) this.reset(); return false; }
    c.updateMatrixWorld();
    let moved = false;
    const e = c.matrixWorld.elements, p = c.projectionMatrix.elements, last = this.last || (this.last = new Float64Array(32));
    for (let i = 0; i < 16; i++) { if (Math.abs(last[i] - e[i]) > 2e-5 || Math.abs(last[16 + i] - p[i]) > 1e-6) moved = true; last[i] = e[i]; last[16 + i] = p[i]; }
    if (!rest || moved || key !== this.key) { this.key = key; this.near = near; this.reset(); return false; }
    this.restT += dt;
    if (this.restT < STILL.rest) return false;
    if (this.n && (changed || near !== this.near)) this.soften();
    this.near = near;
    this.beatT += dt;
    if (this.done && this.beatT > STILL.beat) { this.beatT = 0; this.soften(); }
    // the fade blends from a copy of the last normal frame, which borrows sB: no samples meanwhile. A finished frame
    // costs little, so once the picture shows it is refined twice as fast
    const ready = this.stage === 0 && (this.n >= STILL.first || this.mix > 0);
    if (ready && this.mix < 1) this.mix = Math.min(1, this.mix + dt / STILL.fade);
    else for (let i = this.mix >= 1 ? 2 : 1; i > 0 && !this.done; i--) this.step();
    return this.mix >= 1;
  }
  // one part of one sample: the picture without lamps, the lamps, the sky
  step() {
    const r = this.r, j = jitter(this.reZ && this.stage === 0 ? 0 : this.stage === 0 ? this.n : this.jn), k = 1 / (this.n + 1);
    const auto = r.autoClear, prev = r.getRenderTarget(), mask = this.camera.layers.mask, bg = this.scene.background;
    r.autoClear = true;
    this.jitterCam(j);
    try {
      if (this.stage === 0) { this.jn = this.reZ ? 0 : this.n; this.sampleA(j, k); this.stage = this.o.floor.visible ? 1 : 2; }
      else if (this.stage === 1) { this.sampleLamps(j, k); this.stage = 2; }
      else { this.sampleSky(j, k); this.stage = 0; this.n++; }
    } finally {
      this.camera.projectionMatrix.copy(this.saveP); this.camera.projectionMatrixInverse.copy(this.saveI);
      this.camera.layers.mask = mask; r.autoClear = auto; this.scene.background = bg; this.scene.overrideMaterial = null; r.setRenderTarget(prev);
    }
  }
  jitterCam(j) {
    const c = this.camera, P = c.projectionMatrix;
    this.saveP.copy(P); this.saveI.copy(c.projectionMatrixInverse);
    P.elements[8] += (2 * j.px) / this.size[0]; P.elements[9] += (2 * j.py) / this.size[1];
    c.projectionMatrixInverse.copy(P).invert();
    this.invVP.multiplyMatrices(c.matrixWorld, c.projectionMatrixInverse);
  }
  draw(m, target, clear) { const r = this.r; this.quad.material = m; r.autoClear = !!clear; r.setRenderTarget(target); this.quad.render(r); }
  // the sun moved aside by (a, b) of its distance, its shadow map redrawn with the still things only
  sunTo(pos) {
    const s = this.o.sun;
    s.position.copy(pos); s.updateMatrixWorld();
    s.shadow.camera.layers.mask = 1 << L_STILL;
    s.shadow.needsUpdate = true; this.r.shadowMap.needsUpdate = true;
  }
  sampleA(j, k) {
    const s = this.o.sun, base = this.v.copy(s.position), t = s.target.position, d = this.v2.subVectors(base, t).length();
    const L = this.o.lamps, col = L.color.clone();
    const side = this.v3.set(base.z - t.z, 0, t.x - base.x).normalize(), p = base.clone().addScaledVector(side, j.sun[0] * STILL.sunR * d);
    p.y += j.sun[1] * STILL.sunR * d;
    const keep = base.clone();
    if (this.r.shadowMap.enabled) this.sunTo(p);
    this.camera.layers.set(L_STILL);
    L.color.set(0, 0, 0);
    try { this.r.setRenderTarget(this.sA); this.r.clear(); this.r.render(this.scene, this.camera); } finally { L.color.copy(col); s.position.copy(keep); s.updateMatrixWorld(); }
    this.addM.uniforms.tSrc.value = this.sA.texture; this.addM.uniforms.uK.value = k; this.addM.uniforms.uN.value = this.n;
    this.draw(this.addM, this.accA);
    if (this.jn === 0) { this.zM.uniforms.tDepth.value = this.sA.depthTexture; this.draw(this.zM, this.zRT); this.reZ = false; }
  }
  sampleLamps(j, k) {
    const r = this.r, L = this.o.lamps, near = 0.1, far = 3, cam = this.lampCam, seen = [];
    // every lamp at its plain level: the frame multiplies by the present one
    for (let i = 0; i < ROOMS; i++) { seen.push(L.pos[i].w); if (L.pos[i].w > 0) L.pos[i].w = this.nominal[i] = L.level(); }
    this.camera.layers.set(L_STILL);
    r.setRenderTarget(this.sB); r.clear(); r.render(this.scene, this.camera);
    // each room from its lamp, looking down
    cam.layers.set(L_CAST); this.scene.background = null; this.scene.overrideMaterial = this.depthOnly;
    r.setRenderTarget(this.lampRT); r.clear(); r.autoClear = false;
    const vp = this.lampRT.viewport, sc = this.lampRT.scissor;
    this.lampRT.scissorTest = true;
    for (let i = 0; i < ROOMS; i++) {
      const P = L.pos[i], R = L.rect[i];
      if (!(R.z > 0)) { this.lampM[i].identity(); continue; }
      const x = P.x + j.lamp[0] * 2 * STILL.lampR, y = P.y + j.lamp[2] * STILL.lampR * 0.6, z = P.z + j.lamp[1] * 2 * STILL.lampR;
      const s = near / Math.max(0.3, y - 0.02), m = 0.1;
      cam.position.set(x, y, z); cam.quaternion.setFromAxisAngle(XAX, -Math.PI / 2); cam.updateMatrixWorld();
      // looking down: right is +x, up is -z
      cam.projectionMatrix.makePerspective((R.x - R.z - m - x) * s, (R.x + R.z + m - x) * s, -(R.y - R.w - m - z) * s, -(R.y + R.w + m - z) * s, near, far);
      cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
      this.lampM[i].multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
      const tx = (i % COLS) * TILE, ty = Math.floor(i / COLS) * TILE;
      vp.set(tx, ty, TILE, TILE); sc.set(tx, ty, TILE, TILE);
      r.setRenderTarget(this.lampRT); r.render(this.scene, cam);
    }
    this.scene.overrideMaterial = null;
    const u = this.lampAddM.uniforms;
    u.uCol.value.copy(L.color); u.uCam.value.setFromMatrixPosition(this.camera.matrixWorld); u.uAir.value = STILL.air;
    u.tA.value = this.sA.texture; u.tB.value = this.sB.texture; u.tDepth.value = this.sA.depthTexture; u.uInv.value.copy(this.invVP); u.uNF.value.set(near, far);
    u.uK.value = k; u.uN.value = this.n; u.uAmt.value = STILL.lamp;
    this.draw(this.lampAddM, this.accL);
    for (let i = 0; i < ROOMS; i++) L.pos[i].w = seen[i];
  }
  sampleSky(j, k) {
    const s = this.o.sun, sh = s.shadow, u = this.skyM.uniforms, r = this.r;
    if (!r.shadowMap.enabled) { r.setRenderTarget(this.accO); const c = r.getClearColor(new THREE.Color()), a = r.getClearAlpha(); r.setClearColor('#ffffff', 1); r.clear(); r.setClearColor(c, a); return; }
    const keep = s.position.clone(), sc = sh.camera, f = [sc.left, sc.right, sc.top, sc.bottom], d = keep.distanceTo(s.target.position), R = Math.hypot(sc.right, sc.top);
    const dir = u.uDir.value.set(...j.sky).normalize();
    sc.left = sc.bottom = -R; sc.right = sc.top = R; sc.updateProjectionMatrix();
    this.sunTo(this.v.copy(s.target.position).addScaledVector(dir, d));
    this.camera.layers.set(L_NONE); this.scene.background = null;
    try { r.setRenderTarget(this.tiny); r.render(this.scene, this.camera); u.uSM.value.copy(sh.matrix); } finally { s.position.copy(keep); s.updateMatrixWorld(); [sc.left, sc.right, sc.top, sc.bottom] = f; sc.updateProjectionMatrix(); }
    if (!sh.map) return;
    u.tSky.value = sh.map.depthTexture; u.tDepth.value = this.sA.depthTexture; u.uInv.value.copy(this.invVP); u.uK.value = k; u.uBias.value = Math.max(0.015, (1.1 * R) / sh.mapSize.x);
    this.draw(this.skyM, this.accO);
    this.dirtyShadow = true; // the map now holds a sky direction: the per-frame path needs its own again
  }
  // The kept picture into `target` with everything that moves on top. While it fades in, `target` holds the normal frame.
  show(target) {
    const r = this.r, u = this.showM.uniforms, c = this.camera, L = this.o.lamps, inv = this.invVP.multiplyMatrices(c.matrixWorld, c.projectionMatrixInverse);
    if (this.mix < 1) { this.copyM.uniforms.tSrc.value = target.texture; const auto = r.autoClear; this.draw(this.copyM, this.sB); r.autoClear = auto; }
    for (let i = 0; i < ROOMS; i++) this.gain[i] = this.nominal[i] > 0 ? L.pos[i].w / this.nominal[i] : 1;
    u.uAmt.value.set(STILL.sky, STILL.skyGain, STILL.lampGain, this.mix); u.uInv.value.copy(inv); u.uNF.value.set(c.near, c.far); u.uLamps.value = this.o.floor.visible ? 1 : 0;
    const mask = c.layers.mask, bg = this.scene.background;
    c.layers.mask = (1 << L_LIVE) | (1 << L_SHOW); this.scene.background = null;
    try { r.setRenderTarget(target); r.clear(); r.render(this.scene, c); } finally { c.layers.mask = mask; this.scene.background = bg; }
  }
  dispose() {
    for (const t of [this.sA, this.sB, this.accA, this.accL, this.accO, this.zRT, this.tiny, this.lampRT]) { if (t.depthTexture) t.depthTexture.dispose(); t.dispose(); }
    for (const m of [this.addM, this.zM, this.lampAddM, this.skyM, this.showM, this.depthOnly]) m.dispose();
    this.copyM.dispose(); this.scene.remove(this.sheet); this.sheet.geometry.dispose();
    this.quad.dispose();
  }
}
const XAX = new THREE.Vector3(1, 0, 0);
