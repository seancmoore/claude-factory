// The kept picture ("still"), 2026-12-24. The factory is a diorama: at rest only the crew, a few machines, water, cars
// and smoke move, yet the whole town used to be lit and drawn again for every frame. Now, once the camera rests, the
// parts that stand still are drawn STILL.samples times with everything that is normally faked moved a little each time:
//   - the camera across a small lens, held on the point it looks at (real depth of field, like a photo of a model);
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
// LIVE_HITS frames within LIVE_WIN s is "live" from then on, until it has kept still for a while. A single change (a note
// pinned up, a texture that arrived) is drawn on top at once and the picture is taken again behind the old one, which
// stays up until the new one is good enough to fade in: no ghost of the old state is left in it.
// Things that only change inside a shader (uTime) say so themselves with `userData.live = true` on the mesh, one of its
// parents or its material. `material.userData.over = true` is for a still thing that only changes its colour in the shader:
// it stays in the picture and is drawn on top as well, so its edges and its neighbours fit.
// Room lamps breathe and brighten with work: their light is kept in a picture of its own (accL), and each frame
// multiplies it by the room's present lamp level, so the rooms stay alive inside the kept picture. The crew's own lamp
// shadows are worked out per pixel on that light (two soft balls a figure against its room's lamp).
// The samples use a shadow map of their own, so the live things on top always read the normal one.
// When the camera moves the last picture is laid over the first frames, each pixel looked up where its point in the
// world used to be, and gone after STILL.leave s: no jump in brightness.

import * as THREE from './vendor/three.module.js';
import { FullScreenQuad } from './vendor/addons/postprocessing/Pass.js';

export const STILL = {
  rest: 0.3, // s the camera must rest before the first sample
  first: 4, // samples before the picture may show; the rest arrive while it is up, over frames that are already cheaper
  samples: 32, // samples of a finished picture
  slow: 0.05, // s: frames longer than this (smoothed) take a sample part only every second frame once a picture is up
  fade: 0.45, // s from the per-frame picture (or the picture before) to the new one
  leave: 0.28, // s the kept picture takes to go once the camera moves
  cool: [0.4, 6], // s between two pictures: the first follows a change at once, a row of them ever more slowly
  grow: [8, 60], // s a mesh that only gets more copies (notes on a board) must rest before a picture is taken for it, and the longest wait
  sunR: 0.055, // the sun's half size (tangent): 3 degrees, a big soft lamp over a model
  lampR: 0.13, // m a room lamp's bulb wanders in its shade
  sky: 0.85, // strength of the sky dome's shadow on everything but lamp light
  lamp: 0.35, // strength of the lamp shadows: bakelight.js already holds the furniture's soft ones, these add the crisp key lamp
  lampGain: 1.03, // lamp light given back for what the shadows take, so a room keeps its level
  skyGain: 1.05,
  lens: 0.045, // m, the lens' radius: what stands well before or behind the point the camera looks at goes softly out of focus
  town: 1.9, // on the open floor the samples' shadow map reaches this much further than the normal one, and the town casts too
  crew: 0.62, // strength of the crew's own lamp shadows
  beat: [3, 90], // s after a picture is finished it is taken once more: soon after a new view, if the haze was still easing in while it was taken (`ease`), then rarely (whatever the watch could not see)
  keep: 4, // s after the last sample its working memory is given back
};
const LIVE_HITS = 3, LIVE_WIN = 4, CALM = 5; // CALM: s a live thing must keep still to go back into the picture (three times longer each time)
const CREW = 24;
// layers: 0 stays on everything. Each mesh gets one of these on top (the per-frame path still draws layer 0)
const L_STILL = 27, L_LIVE = 28, L_CAST = 29, L_NONE = 26, L_SHOW = 25;
const LIT = (1 << L_STILL) | (1 << L_LIVE) | (1 << L_CAST) | (1 << L_NONE);
const TILE = 512, COLS = 5, ROWS = 2, ROOMS = COLS * ROWS;

// Samples are averaged tone-compressed (c / (1 + max c)) and expanded again when shown: an average of a lamp-lit wall
// cap and a dark street in linear light comes out of the tone mapper as a hard stair, whatever the sample count.
const PACK = 'vec3 pack(vec3 c) { return c / (1.0 + max(c.r, max(c.g, c.b))); } vec3 unpack(vec3 c) { return c / max(1.0 - max(c.r, max(c.g, c.b)), 0.01); }';
const WIDE = 1.3; // pixels the sub-pixel offset covers
// Halton sequence: even cover at any sample count
const halton = (i, b) => { let f = 1, r = 0; while (i > 0) { f /= b; r += f * (i % b); i = Math.floor(i / b); } return r; };
export const jitter = (n) => ({
  px: n ? (halton(n, 2) - 0.5) * WIDE : 0, py: n ? (halton(n, 3) - 0.5) * WIDE : 0, // sample 0 is the exact picture: its depth is the kept one
  lens: n ? disc(halton(n, 5), halton(n, 2)) : [0, 0],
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
  constructor() { this.m = new WeakMap(); this.mats = new WeakMap(); this.frame = 0; this.landed = -1; this.changed = this.moved = this.grown = this.was = 0; this.tops = []; this.casts = []; this.seen = null; this.ball = new THREE.Sphere(); }
  // Walks the visible scene once and gives every mesh its layer. changed: still things that changed in any way since the
  // last scan; moved: those that would leave a ghost (they moved, came, went, or turned out to be live). settled: the
  // scene is not easing from one state into another, so a change on every frame does mean "alive".
  // A thing that changed is drawn on top as well as sampled until a picture taken after it is up (`landed`).
  // kept: there is a picture already. What turns up then (a parcel in a pipe, a carried book) starts as live and only
  // joins the picture once it has kept still, so things that come and go never disturb it.
  scan(scene, floor, now, settled = true, kept = false) {
    this.changed = this.moved = this.grown = this.still = this.came = this.left = 0; this.frame++; this.now = now; this.settled = settled; this.kept = kept;
    this.tops.length = this.casts.length = 0;
    this.walk(scene, !!scene.userData.live, false, floor, false);
    // still things of the last scan that were not met again: hidden, removed, or under a hidden parent
    const gone = this.was + this.came - this.left - this.still;
    if (gone > 0) { this.changed += gone; this.moved += gone; }
    this.was = this.still;
    return this.changed;
  }
  // On the way it notes the lights and the topmost live things (tops): all that show() has to give three.js; and the
  // lights and what throws lamp shadows (casts), for the ten small renders of the rooms.
  // held: something above this one is on that list already
  walk(o, live, inFloor, floor, held) {
    if (o.userData.live) {
      live = true;
      // a figure whose room is off the screen (userData.reach: m around its feet): its skeleton can rest too
      if (o.userData.reach && this.seen) { this.ball.center.setFromMatrixPosition(o.matrixWorld); this.ball.radius = o.userData.reach; if (!this.seen.intersectsSphere(this.ball)) return; }
    }
    if (o === floor) inFloor = true;
    let top = false;
    if (o.isLight) { o.layers.mask |= LIT; top = true; this.casts.push(o); }
    else if (o.isMesh || o.isPoints || o.isSprite || o.isLine) {
      if (o.layers.mask & 1) this.sort(o, live, inFloor);
      top = (o.layers.mask & (1 << L_LIVE)) !== 0;
      if (o.layers.mask & (1 << L_CAST)) this.casts.push(o);
    }
    else top = o.isGroup && o.renderOrder !== 0; // such a group sorts what is in it
    if (top && !held) { this.tops.push(o); held = true; }
    const C = o.children;
    for (let i = 0; i < C.length; i++) if (C[i].visible) this.walk(C[i], live, inFloor, floor, held);
  }
  sort(o, flag, inFloor) {
    let s = this.m.get(o);
    if (!s) this.m.set(o, (s = { e: new Float32Array(16), v: NaN, own: NaN, n: 0, pv: 0, skip: 0, f: -9, in: false, ml: false, pend: -1, hits: 0, t0: 0, last: 0, calm: CALM, live: false }));
    const T = o.material, ms = flag ? null : this.mat(T), before = s.in && s.f === this.frame - 1;
    const L = flag || o.isPoints || o.isSprite || o.isSkinnedMesh || (ms && ms.live) || this.look(o, s, before);
    s.f = this.frame; s.in = !L; s.ml = !!(ms && ms.live);
    if (L) { if (before) { this.left++; this.changed++; this.moved++; } }
    else { this.still++; if (!before) this.came++; }
    const clear = !!(T && T.transparent), top = !L && !clear && ((T && T.userData.over) || s.pend > this.landed || (ms && ms.pend > this.landed));
    const cast = !L && inFloor && o.castShadow && !clear;
    o.layers.mask = (o.layers.mask & ~((1 << L_STILL) | (1 << L_LIVE) | (1 << L_CAST))) | (L || top ? 1 << L_LIVE : 0) | (L ? 0 : 1 << L_STILL) | (cast ? 1 << L_CAST : 0);
  }
  // the state of a material (the liveliest of a list)
  mat(m) {
    if (!m) return null;
    if (Array.isArray(m)) { let r = null; for (const x of m) { const s = this.mat(x); if (!r || (s && (s.live || s.pend > r.pend))) r = s; if (r && r.live) break; } return r; }
    let s = this.mats.get(m);
    if (!s) this.mats.set(m, (s = { f: -1, sig: null, pend: -1, hits: 0, t0: 0, last: 0, calm: CALM, live: false, flag: false }));
    if (s.f === this.frame) return s;
    s.f = this.frame;
    if (m.userData.live) { s.live = s.flag = true; return s; }
    const c = m.color, e = m.emissive, em = m.emissiveMap, mp = m.map;
    const sig = (m.opacity ?? 1) * 3.1 + (m.emissiveIntensity ?? 0) * 7.7 + (c ? c.r * 11.3 + c.g * 13.7 + c.b * 17.1 : 0) + (e ? e.r * 19.9 + e.g * 23.3 + e.b * 29.7 : 0)
      + (em ? em.offset.x * 31.1 + em.offset.y * 37.3 + em.version : 0) + (mp ? mp.offset.x * 41.9 + mp.offset.y * 43.7 + mp.version * 3 + mp.id : 0) + m.version * 101;
    if (s.sig === null) s.sig = sig;
    else if (Math.abs(sig - s.sig) > 0.02) { s.sig = sig; this.hit(s); }
    else this.rest(s);
    return s;
  }
  hit(s) {
    s.last = this.now;
    if (s.live) return;
    this.changed++; s.pend = this.frame;
    if (!this.settled) return;
    if (this.now - s.t0 > LIVE_WIN) { s.t0 = this.now; s.hits = 0; }
    if (++s.hits >= LIVE_HITS) { s.live = true; s.hits = 0; }
  }
  rest(s) { if (s.live && !s.flag && this.now - s.last > s.calm) { s.live = false; s.calm = Math.min(600, s.calm * 3); s.pend = this.frame; this.changed++; } }
  look(o, s, before) {
    const e = o.matrixWorld.elements, g = o.geometry, P = g && g.attributes;
    if (P && P.position && P.position.version !== s.pv) {
      // a few vertices of a big mesh rewritten (the wall clocks' hands, once a second): the next regular picture has them
      const A = P.position, R = A.updateRanges; let n = 0;
      for (const x of R || []) n += x.count;
      if (n && n < A.array.length * 0.05 && s.f >= 0) s.skip += A.version - s.pv;
      s.pv = A.version;
    }
    const v = (o.instanceMatrix ? o.instanceMatrix.version + (o.instanceColor ? o.instanceColor.version * 3 : 0) + o.count * 7 : 0) + (P && P.position ? (P.position.version - s.skip) * 5 + (P.color ? P.color.version * 11 : 0) : 0) + (g ? g.id * 13 + (g.drawRange.count === Infinity ? 0 : g.drawRange.count) : 0);
    const fresh = s.f < 0, calm = s.ml && s.f === this.frame - 1, back = !s.live && !before && !calm; // back: hidden until now; calm: its material has come to rest
    // more copies of what stays where it is: drawn on top it covers itself in the picture, so the next one has time. Not for a
    // see-through one (never drawn on top), nor for other colours alone: a set recoloured on every frame (the light pools) is live
    const n = o.isInstancedMesh ? o.count : 0, own = v - n * 7 - (o.instanceColor ? o.instanceColor.version * 3 : 0);
    let d = s.v !== v, more = d && n > 0 && before && !s.live && own === s.own && n > s.n && !(o.material && o.material.transparent);
    s.own = own; s.n = n;
    if (!d || more) for (let i = 0; i < 16; i++) if (Math.abs(s.e[i] - e[i]) > 1e-4) { d = true; more = false; break; }
    if (d) { s.v = v; s.e.set(e); }
    if (more) { this.grown++; s.pend = this.frame; return false; }
    if (d && !fresh && !(back && this.kept)) { if (!s.live) this.moved++; this.hit(s); } // hidden or not: what moves on every frame is live
    else if ((fresh || back) && this.kept) { s.live = true; s.last = this.now; }
    else if (fresh || back || calm) { this.changed++; this.moved++; s.pend = this.frame; s.last = this.now; }
    else this.rest(s);
    return s.live;
  }
}

export class Still {
  // o.town(): what stands round the open floor and may cast in the samples (null in the block view), o.focus(): m from
  // the camera to the point it looks at. o: { sun, floor, lamps: { pos: Vector4[], rect: Vector4[], color: Color, level() } }
  constructor(renderer, scene, camera, o) {
    if (!renderer.extensions.has('EXT_color_buffer_float')) throw new Error('no float pictures on this machine');
    this.r = renderer; this.scene = scene; this.camera = camera; this.o = o;
    this.watch = new Watch(); this.watch.seen = new THREE.Frustum(); this.seenM = new THREE.Matrix4(); this.over = o.over || []; // materials with userData.over
    this.on = true; this.size = [0, 0]; this.beatT = this.beats = this.idleT = 0; this.cool = STILL.cool[0]; this.openT = this.now = this.viewT = this.grewT = 0; this.lean = true;
    const half = (depth) => { const t = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: depth }); if (depth) { t.depthTexture = new THREE.DepthTexture(1, 1); t.depthTexture.type = THREE.UnsignedIntType; } return t; };
    this.sA = half(true); this.sB = half(true); // one sample: all light but the lamps; all light
    this.accA = half(false); this.accL = half(false);
    this.hold = half(false); // the picture before this one while the new one fades in (alpha: the lamps' share of its light)
    this.accO = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, format: THREE.RGFormat, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false });
    this.zRT = new THREE.WebGLRenderTarget(1, 1, { type: THREE.FloatType, format: THREE.RedFormat, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false });
    this.tiny = new THREE.WebGLRenderTarget(1, 1);
    this.none = new THREE.DataTexture(new Uint8Array(4), 1, 1); this.none.needsUpdate = true;
    this.map = null; this.mapM = new THREE.Matrix4(); this.shadowM = new THREE.Matrix4(); // the samples' own sun shadow map
    this.lampRT = new THREE.WebGLRenderTarget(TILE * COLS, TILE * ROWS, { depthTexture: new THREE.DepthTexture(TILE * COLS, TILE * ROWS) });
    this.lampRT.depthTexture.type = THREE.UnsignedIntType;
    this.lampCam = new THREE.PerspectiveCamera();
    this.depthOnly = new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide });
    this.black = new THREE.Color(0, 0, 0);
    this.lampM = Array.from({ length: ROOMS }, () => new THREE.Matrix4());
    this.nominal = new Float32Array(ROOMS).fill(1);
    this.gain = new Float32Array(ROOMS).fill(1);
    this.gain0 = new Float32Array(ROOMS).fill(1); // the rooms' levels baked into `hold`
    this.crewN = 0; this.crew = Array.from({ length: CREW }, () => new THREE.Vector4()); // x, z, radius, height, sorted by room
    this.crewAt = Array.from({ length: ROOMS }, () => new THREE.Vector2()); // each room's part of that list
    this.pace = 0.016; this.leaveK = 0; this.shownInv = new THREE.Matrix4(); this.oldVP = new THREE.Matrix4();
    const v = (value) => ({ value });
    this.addM = mat(`uniform sampler2D tSrc; uniform float uK; uniform float uN; in vec2 vUv; out vec4 o; ${DITHER} ${PACK}
      void main() { vec3 c = min(texelFetch(tSrc, ivec2(gl_FragCoord.xy), 0).rgb, vec3(60.0)); if (!(c.r + c.g + c.b >= 0.0)) c = vec3(0.0);
        o = vec4(pack(c) * (1.0 + dith(gl_FragCoord.xy, uN) / 700.0), uK); }`, { tSrc: v(null), uK: v(1), uN: v(0) }, AVG);
    this.zM = mat('uniform sampler2D tDepth; out vec4 o; void main() { o = vec4(texelFetch(tDepth, ivec2(gl_FragCoord.xy), 0).x); }', { tDepth: v(null) });
    // lamp light of this sample (all light less all light without lamps) times what the room's lamp can see
    this.lampAddM = mat(`precision highp sampler2D; uniform sampler2D tA; uniform sampler2D tB; uniform sampler2D tLamp; uniform float uK; uniform float uN; uniform float uAmt;
      uniform mat4 uLM[${ROOMS}]; uniform vec4 uRect[${ROOMS}]; uniform vec2 uNF; in vec2 vUv; out vec4 o; ${WORLD} ${DITHER} ${PACK}
      float lin(float d) { return uNF.x * uNF.y / (uNF.y - d * (uNF.y - uNF.x)); }
      // does the lamp of p's room see p (1 where its map does not reach)
      float lampSees(vec3 p) {
        for (int i = 0; i < ${ROOMS}; i++) {
          vec2 e = abs(p.xz - uRect[i].xy) - uRect[i].zw;
          if (max(e.x, e.y) > 0.06) continue;
          vec4 s = uLM[i] * vec4(p, 1.0);
          if (s.w <= uNF.x) return 1.0;
          vec2 t = s.xy / s.w * 0.5 + 0.5;
          if (min(t.x, t.y) < 0.004 || max(t.x, t.y) > 0.996) return 1.0;
          t = (t + vec2(float(i % ${COLS}), float(i / ${COLS}))) / vec2(${COLS}.0, ${ROWS}.0);
          return lin(texture(tLamp, t).x) < s.w - 0.012 ? 0.0 : 1.0;
        }
        return 1.0;
      }
      void main() {
        ivec2 q = ivec2(gl_FragCoord.xy);
        vec3 c = clamp(texelFetch(tB, q, 0).rgb - texelFetch(tA, q, 0).rgb, vec3(0.0), vec3(60.0));
        if (c.r + c.g + c.b > 1e-4) { vec3 p = worldAt(vUv); c *= mix(1.0, lampSees(p + normalAt(vUv, p) * 0.012), uAmt); }
        o = vec4(pack(c) * (1.0 + dith(gl_FragCoord.xy, uN) / 700.0), uK);
      }`, { tA: v(null), tB: v(null), tLamp: v(this.lampRT.depthTexture), tDepth: v(null), uInv: v(new THREE.Matrix4()), uLM: v(this.lampM), uRect: v(o.lamps.rect), uNF: v(new THREE.Vector2(0.1, 3)), uK: v(1), uN: v(0), uAmt: v(1) }, AVG);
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
    // flat live things lying on it (soft crew shadows, light pools) win at all four MSAA points.
    // uAmt: sky shadow, sky gain, lamp gain, how far the new picture has faded in; uWas: 1 while `hold` is an older kept
    // picture (its lamps' share still follows the rooms and the crew), 0 while it is the normal frame
    this.showM = mat(`precision highp sampler2D; uniform sampler2D tA; uniform sampler2D tL; uniform sampler2D tO; uniform sampler2D tZ; uniform sampler2D tWas; uniform vec4 uAmt; uniform float uWas; uniform float uCrewK;
      uniform float uGain[${ROOMS}]; uniform float uGain0[${ROOMS}]; uniform vec4 uRect[${ROOMS}]; uniform vec4 uPos[${ROOMS}]; uniform vec4 uCrew[${CREW}]; uniform vec2 uCrewAt[${ROOMS}]; uniform mat4 uInv; uniform float uLamps; uniform vec2 uNF; in vec2 vUv; out vec4 o; ${PACK}
      // the lamp's light left at p by a ball (b, radius r): its edge softens with the distance from the ball
      float ball(vec3 p, vec3 dir, float D, vec3 b, float r) {
        vec3 a = b - p; float t = dot(a, dir);
        if (t <= 0.0 || t >= D) return 1.0;
        float w = 0.03 + ${STILL.lampR.toFixed(3)} * t / max(D - t, 0.12);
        return mix(1.0, smoothstep(r - w, r + w, length(a - dir * t)), smoothstep(0.0, r, t) * min(1.0, r / w));
      }
      float lum(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
      void main() {
        ivec2 q = ivec2(gl_FragCoord.xy);
        vec3 c = unpack(texelFetch(tA, q, 0).rgb), l = vec3(0.0);
        vec2 k = texelFetch(tO, q, 0).rg;
        float z = texelFetch(tZ, q, 0).x, g = 1.0, g0 = 1.0, crew = 1.0;
        bool sky = z >= 0.99999;
        float see = clamp(k.x / max(k.y, 1e-3), 0.0, 1.0);
        float bright = clamp(max(c.r, max(c.g, c.b)) - 0.9, 0.0, 1.0); // lamps and screens are light sources: no shade on them
        if (!sky) c *= mix(1.0, see * uAmt.y, uAmt.x * (1.0 - bright));
        if (uLamps > 0.0 && !sky) {
          vec4 h = uInv * vec4(vec3(vUv, z) * 2.0 - 1.0, 1.0);
          vec3 p = h.xyz / h.w;
          for (int i = 0; i < ${ROOMS}; i++) {
            vec2 e = abs(p.xz - uRect[i].xy) - uRect[i].zw;
            if (max(e.x, e.y) >= 0.12) continue;
            g = uGain[i]; g0 = uGain0[i];
            vec3 d = uPos[i].xyz - p; float D = length(d); d /= D;
            for (int j = int(uCrewAt[i].x); j < int(uCrewAt[i].y); j++) {
              vec4 C = uCrew[j];
              crew *= min(ball(p, d, D, vec3(C.x, C.w * 0.24, C.y), C.z * 0.8), ball(p, d, D, vec3(C.x, C.w * 0.64, C.y), C.z));
            }
            break;
          }
          crew = mix(1.0, crew, uCrewK);
          l = unpack(texelFetch(tL, q, 0).rgb) * g * crew * uAmt.z;
        }
        c += l;
        float share = lum(l) / max(lum(c), 1e-4);
        if (uAmt.w < 1.0) { vec4 w = texelFetch(tWas, q, 0); c = unpack(mix(pack(w.rgb * (1.0 + uWas * w.a * (crew * g / g0 - 1.0))), pack(c), uAmt.w)); }
        o = vec4(c, share);
        float lz = uNF.x * uNF.y / (uNF.y - z * (uNF.y - uNF.x)), push = min(max(abs(dFdx(lz)), abs(dFdy(lz))) * 1.2, 0.03) + 0.0015;
        float l2 = lz + push;
        gl_FragDepth = sky ? 1.0 : min(0.99999, (uNF.y - uNF.x * uNF.y / l2) / (uNF.y - uNF.x));
      }`, { tA: v(this.accA.texture), tL: v(this.accL.texture), tO: v(this.accO.texture), tZ: v(this.zRT.texture), tWas: v(this.none), uAmt: v(new THREE.Vector4()), uWas: v(0), uCrewK: v(0), uGain: v(this.gain), uGain0: v(this.gain0), uRect: v(o.lamps.rect), uPos: v(o.lamps.pos), uCrew: v(this.crew), uCrewAt: v(this.crewAt), uInv: v(new THREE.Matrix4()), uLamps: v(1), uNF: v(new THREE.Vector2()) },
    { depthTest: true, depthWrite: true, depthFunc: THREE.AlwaysDepth });
    this.copyM = mat('uniform sampler2D tSrc; out vec4 o; void main() { o = texelFetch(tSrc, ivec2(gl_FragCoord.xy), 0); }', { tSrc: v(null) });
    // it stands in the scene, first in line, on a layer only show() looks at: the picture and the live things must go
    // down in ONE render, because three.js throws the multisampled image away after each (updateMultisampleRenderTarget)
    this.sheet = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.showM);
    this.sheet.name = 'keptPicture'; this.sheet.frustumCulled = false; this.sheet.renderOrder = -1e6; this.sheet.layers.set(L_SHOW); this.sheet.castShadow = this.sheet.receiveShadow = false;
    scene.add(this.sheet);
    this.quad = new FullScreenQuad(this.addM);
    o.sun.shadow.camera.layers.mask = 1 | (1 << L_STILL) | (1 << L_LIVE); // the normal shadow map holds everything that casts, whichever layers a frame draws
    this.saveP = new THREE.Matrix4(); this.saveI = new THREE.Matrix4(); this.saveW = new THREE.Matrix4(); this.saveV = new THREE.Matrix4(); this.invVP = new THREE.Matrix4();
    this.v = new THREE.Vector3(); this.v2 = new THREE.Vector3(); this.v3 = new THREE.Vector3();
    this.reset();
  }
  setSize(W, H) {
    if (W === this.size[0] && H === this.size[1]) return;
    this.size = [W, H];
    for (const t of this.targets()) if (t !== this.lampRT && t !== this.tiny) t.setSize(W, H);
    this.reset(); this.leaveK = 0;
  }
  targets() { return [this.sA, this.sB, this.accA, this.accL, this.accO, this.zRT, this.hold, this.tiny, this.lampRT]; }
  // No picture: the normal path draws. phase: 'off' (resting or taking the first samples), 'in' (the new picture fades in
  // over the normal frame or over `hold`), 'up' (it is all there is), 'again' (`hold` stays up while a new one is taken).
  reset() { this.phase = 'off'; this.n = this.stage = 0; this.mix = this.restT = 0; this.kept = this.dirty = this.urgent = this.grew = false; }
  // the share of the frame that is a kept picture, old or new
  get cover() { return this.phase === 'off' ? 0 : this.kept ? 1 : this.mix; }
  get showing() { return this.phase !== 'off'; }
  get done() { return this.phase === 'up' && this.n >= STILL.samples && !this.dirty; }
  // something outside the scene's meshes changed (the light, a shadow): take the picture again
  mark() { this.dirty = this.urgent = true; }
  // the picture is taken again behind the old one, which stays up
  again() {
    this.cool = this.now - this.openT < 10 ? Math.min(STILL.cool[1], this.cool * 1.6) : STILL.cool[0];
    this.compose(); this.phase = 'again'; this.mix = 0; this.open();
  }
  open() { this.openT = this.now; this.begin(); }
  begin() { this.n = this.stage = 0; this.dirty = this.urgent = this.grew = false; this.from = this.watch.frame; this.eased = this.ease; }
  // Once per frame before drawing. rest: the camera and the lids stand still. look: anything whose change makes even the
  // last picture worthless (theme, tier, size); view: which part of the world is shown; near: small things that light the
  // scene. paced: the window draws half the frames, so there is room for more samples in each.
  update(dt, rest, look, view, near, paced) {
    const was = this.now, now = (this.now = performance.now() / 1000), c = this.camera;
    if (was) dt = Math.min(0.25, now - was); // the clock's own time: the caller's is capped, and a fade must not drag on a slow machine
    if (!this.on) { if (this.phase !== 'off' || this.n) this.free(); return; }
    // on the frame that leaves for another view the picture is gone already: what turns up then is the new view, not alive
    const stays = rest && look === this.look && view === this.view;
    c.updateMatrixWorld();
    this.watch.seen.setFromProjectionMatrix(this.seenM.multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse));
    this.watch.scan(this.scene, this.o.floor, now, now - this.viewT > 4, stays && this.phase !== 'off');
    this.leaveK = Math.max(0, this.leaveK - dt / STILL.leave);
    let moved = false;
    const e = c.matrixWorld.elements, p = c.projectionMatrix.elements, last = this.last || (this.last = new Float64Array(32));
    for (let i = 0; i < 16; i++) if (Math.abs(last[i] - e[i]) > 2e-5 || Math.abs(last[16 + i] - p[i]) > 1e-6) moved = true;
    const cut = look !== this.look;
    if (!rest || moved || cut || view !== this.view) {
      if (this.phase !== 'off' && !cut) this.part();
      if (cut) this.leaveK = 0;
      if (cut || view !== this.view) this.viewT = now;
      for (let i = 0; i < 16; i++) { last[i] = e[i]; last[16 + i] = p[i]; }
      this.look = look; this.view = view; this.near = near; this.beats = 0;
      this.reset(); return;
    }
    this.restT += dt;
    if (this.restT < STILL.rest) return;
    const w = this.watch;
    if (w.changed) this.dirty = true;
    if (w.grown) { this.grew = true; this.grewT = now; }
    if (this.grew && this.n >= STILL.samples && (now - this.grewT > STILL.grow[0] || now - this.openT > STILL.grow[1])) this.dirty = true;
    if (w.moved || near !== this.near) this.urgent = this.dirty = true;
    this.near = near;
    if (this.phase === 'off' && this.n === 0 && this.stage === 0) { this.open(); this.leaveK = 0; }
    // what changed while the first samples were taken is in some of them only: start over, unless it never stops
    else if (this.dirty && this.phase !== 'up' && this.n < STILL.first && now - this.openT < 1.5) this.begin();
    if (this.phase === 'up') {
      if (this.n >= STILL.samples) { this.beatT += dt; if (this.beatT > STILL.beat[Math.min(this.beats, 1)]) { this.dirty = this.beats > 0 || this.ease !== this.eased; this.beats++; this.beatT = 0; } } else this.beatT = 0;
      if (this.dirty && now - this.openT > (this.urgent ? Math.min(3, this.cool) : this.cool)) this.again();
    }
    if ((this.phase === 'off' || this.phase === 'again') && this.n >= STILL.first) { this.phase = 'in'; if (!this.kept) this.watch.landed = this.from; }
    if (this.phase === 'in') { this.mix = Math.min(1, this.mix + dt / STILL.fade); if (this.mix >= 1) { this.phase = 'up'; this.kept = true; this.watch.landed = this.from; } }
    // one part of a sample a frame, two where the frames are quick; every second frame while change follows on change (the
    // picture will hardly be finished before the next one)
    this.pace += (dt - this.pace) * 0.15;
    const quick = dt < 0.02 || (paced && dt < 0.037), row = this.cool > 1.5 || this.pace > STILL.slow;
    for (let i = this.phase === 'off' ? 1 : row && this.n >= STILL.first ? w.frame % 2 : quick ? 2 : 1; i > 0 && this.n < STILL.samples; i--) this.step();
    if (this.n < STILL.samples) this.idleT = 0; else if ((this.idleT += dt) > STILL.keep && !this.lean) this.slim();
  }
  // the camera moves: the last picture stays a moment as a memory the first normal frames fade out of (post.js)
  part() {
    if (this.cover < 1) return;
    if (this.phase === 'up') this.compose(); // else `hold` still is a picture of this view
    this.oldVP.copy(this.shownInv).invert(); this.leaveK = 1;
  }
  // what the last frame showed (without the live things) into `hold`
  compose() {
    const r = this.r, u = this.showM.uniforms, auto = r.autoClear, prev = r.getRenderTarget();
    this.levels(this.gain0); this.gain.set(this.gain0);
    u.tWas.value = this.none; u.uCrewK.value = 0; u.uAmt.value.w = 1;
    this.draw(this.showM, this.hold); r.autoClear = auto; r.setRenderTarget(prev);
  }
  levels(g) { const P = this.o.lamps.pos; for (let i = 0; i < ROOMS; i++) g[i] = this.nominal[i] > 0 && P[i].w > 0 ? P[i].w / this.nominal[i] : 1; }
  // figures: [{ x, z, r, h }] in the world; each throws a soft shadow from the lamp of the room it stands in
  setCrew(list) {
    const R = this.o.lamps.rect; let n = 0;
    for (let i = 0; i < ROOMS; i++) {
      const a = n;
      if (R[i].z > 0) for (const f of list) if (n < CREW && Math.abs(f.x - R[i].x) < R[i].z + 0.1 && Math.abs(f.z - R[i].y) < R[i].w + 0.1) this.crew[n++].set(f.x, f.z, f.r, f.h);
      this.crewAt[i].set(a, n);
    }
    this.crewN = n;
  }
  // gives back what only sampling needs, and `hold` while the picture is all there is (compose() draws it anew before
  // anybody reads it); three.js makes each again at its next use
  slim() { this.lean = true; for (const t of [this.sA, this.sB, this.lampRT, this.tiny]) t.dispose(); if (this.phase === 'up') this.hold.dispose(); this.dropMap(); }
  dropMap() { if (this.map) { if (this.map.depthTexture) this.map.depthTexture.dispose(); this.map.dispose(); this.map = null; } }
  rest() { if (this.phase !== 'off' || this.n || !this.lean) this.free(); }
  // all of it (hidden tab, blueprint, a lost context): the next rest starts afresh
  free() { this.reset(); this.leaveK = 0; this.lean = true; for (const t of this.targets()) t.dispose(); this.dropMap(); }
  // One part of one sample: the picture without lamps, the lamps, the sky. The sun's shadow map is swapped for one of
  // our own meanwhile, and a redraw of the normal one that is still due is handed on.
  step() {
    const r = this.r, j = jitter(this.n), k = 1 / (this.n + 1), c = this.camera, s = this.o.sun, sh = s.shadow, sm = r.shadowMap;
    const auto = r.autoClear, prev = r.getRenderTarget(), mask = c.layers.mask, bg = this.scene.background;
    const sc = sh.camera, frame = [sc.left, sc.right, sc.top, sc.bottom, sc.near, sc.far], bias = sh.normalBias, px = sh.mapSize.x, town = this.o.town ? this.o.town() : null, lent = [];
    const map = sh.map, due = sh.needsUpdate, due2 = sm.needsUpdate, casts = sc.layers.mask, at = s.position.clone();
    this.shadowM.copy(sh.matrix); sh.matrix.copy(this.mapM); sh.map = this.map; sh.needsUpdate = false;
    this.lean = false; r.autoClear = true;
    this.jitterCam(j);
    if (town && sm.enabled) {
      // the same light from further off, over a wider piece of town
      const k = STILL.town, t = s.target.position;
      for (const m of town) if (m && !m.castShadow) { m.castShadow = true; lent.push(m); }
      sc.left *= k; sc.right *= k; sc.top *= k; sc.bottom *= k; sc.far = sc.far * k + 10; sc.updateProjectionMatrix();
      s.position.sub(t).multiplyScalar(k).add(t); s.updateMatrixWorld();
      sh.mapSize.setScalar(2048); sh.normalBias = 0.03;
    }
    try {
      if (this.stage === 0) { this.sampleA(j, k); this.stage = this.o.floor.visible ? 1 : 2; }
      else if (this.stage === 1) { this.sampleLamps(j, k); this.stage = 2; }
      else { this.sampleSky(j, k); this.stage = 0; this.n++; }
    } finally {
      this.map = sh.map; this.mapM.copy(sh.matrix); sh.map = map; sh.matrix.copy(this.shadowM); sh.needsUpdate = due; sm.needsUpdate = due2;
      sc.layers.mask = casts; s.position.copy(at); s.updateMatrixWorld();
      [sc.left, sc.right, sc.top, sc.bottom, sc.near, sc.far] = frame; sc.updateProjectionMatrix(); sh.mapSize.setScalar(px); sh.normalBias = bias;
      for (const m of lent) m.castShadow = false;
      c.projectionMatrix.copy(this.saveP); c.projectionMatrixInverse.copy(this.saveI); c.matrixWorld.copy(this.saveW); c.matrixWorldInverse.copy(this.saveV); c.matrixWorldAutoUpdate = true;
      c.layers.mask = mask; r.autoClear = auto; this.scene.background = bg; this.scene.overrideMaterial = null; r.setRenderTarget(prev);
    }
  }
  jitterCam(j) {
    const c = this.camera, P = c.projectionMatrix;
    this.saveP.copy(P); this.saveI.copy(c.projectionMatrixInverse); this.saveW.copy(c.matrixWorld); this.saveV.copy(c.matrixWorldInverse);
    P.elements[8] += (2 * j.px) / this.size[0]; P.elements[9] += (2 * j.py) / this.size[1];
    const f = this.o.focus ? this.o.focus() : 0; // m to what is sharp
    if (f > 0 && STILL.lens > 0) {
      const a = j.lens[0] * STILL.lens, b = j.lens[1] * STILL.lens, W = c.matrixWorld.elements;
      for (let i = 0; i < 3; i++) W[12 + i] += W[i] * a + W[4 + i] * b;
      c.matrixWorldInverse.copy(c.matrixWorld).invert(); c.matrixWorldAutoUpdate = false; // three.js would put it back from the camera's position
      P.elements[8] -= (P.elements[0] * a) / f; P.elements[9] -= (P.elements[5] * b) / f;
    }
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
  // where this sample's sun stands
  sunAt(j) {
    const s = this.o.sun, base = s.position, t = s.target.position, d = this.v2.subVectors(base, t).length();
    const p = this.v.copy(base).addScaledVector(this.v3.set(base.z - t.z, 0, t.x - base.x).normalize(), j.sun[0] * STILL.sunR * d);
    p.y += j.sun[1] * STILL.sunR * d;
    return p;
  }
  sampleA(j, k) {
    const L = this.o.lamps, col = L.color.clone(), r = this.r;
    if (r.shadowMap.enabled) this.sunTo(this.sunAt(j));
    this.camera.layers.set(L_STILL);
    L.color.set(0, 0, 0);
    try { r.setRenderTarget(this.sA); r.clear(); r.render(this.scene, this.camera); } finally { L.color.copy(col); }
    this.addM.uniforms.tSrc.value = this.sA.texture; this.addM.uniforms.uK.value = k; this.addM.uniforms.uN.value = this.n;
    this.draw(this.addM, this.accA);
    if (this.n === 0) { this.zM.uniforms.tDepth.value = this.sA.depthTexture; this.draw(this.zM, this.zRT); }
  }
  sampleLamps(j, k) {
    const r = this.r, L = this.o.lamps, near = 0.1, far = 3, cam = this.lampCam, seen = [];
    // every lamp at its plain level: the frame multiplies by the present one
    for (let i = 0; i < ROOMS; i++) { seen.push(L.pos[i].w); if (L.pos[i].w > 0) L.pos[i].w = this.nominal[i] = L.level(); }
    if (r.shadowMap.enabled) { this.o.sun.position.copy(this.sunAt(j)); this.o.sun.updateMatrixWorld(); } // the same sun as in the picture without lamps, its map still holds
    this.camera.layers.set(L_STILL);
    r.setRenderTarget(this.sB); r.clear(); r.render(this.scene, this.camera);
    // each room from its lamp, looking down
    cam.layers.set(L_CAST); this.scene.background = null; this.scene.overrideMaterial = this.depthOnly;
    r.setRenderTarget(this.lampRT); r.clear(); r.autoClear = false;
    const vp = this.lampRT.viewport, sc = this.lampRT.scissor;
    this.lampRT.scissorTest = true;
    const all = this.scene.children;
    this.scene.children = this.watch.casts;
    try { for (let i = 0; i < ROOMS; i++) {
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
    } } finally { this.scene.children = all; }
    this.scene.overrideMaterial = null;
    const u = this.lampAddM.uniforms;
    u.tA.value = this.sA.texture; u.tB.value = this.sB.texture; u.tDepth.value = this.sA.depthTexture; u.uInv.value.copy(this.invVP); u.uNF.value.set(near, far);
    u.uK.value = k; u.uN.value = this.n; u.uAmt.value = STILL.lamp;
    this.draw(this.lampAddM, this.accL);
    for (let i = 0; i < ROOMS; i++) L.pos[i].w = seen[i];
  }
  sampleSky(j, k) {
    const s = this.o.sun, sh = s.shadow, u = this.skyM.uniforms, r = this.r;
    if (!r.shadowMap.enabled) { r.setRenderTarget(this.accO); const c = r.getClearColor(new THREE.Color()), a = r.getClearAlpha(); r.setClearColor('#ffffff', 1); r.clear(); r.setClearColor(c, a); return; }
    const sc = sh.camera, f = [sc.left, sc.right, sc.top, sc.bottom], d = s.position.distanceTo(s.target.position), R = Math.hypot(sc.right, sc.top);
    const dir = u.uDir.value.set(...j.sky).normalize();
    sc.left = sc.bottom = -R; sc.right = sc.top = R; sc.updateProjectionMatrix();
    this.sunTo(this.v.copy(s.target.position).addScaledVector(dir, d));
    this.camera.layers.set(L_NONE); this.scene.background = null;
    try { r.setRenderTarget(this.tiny); r.render(this.scene, this.camera); u.uSM.value.copy(sh.matrix); } finally { [sc.left, sc.right, sc.top, sc.bottom] = f; sc.updateProjectionMatrix(); }
    if (!sh.map) return;
    u.tSky.value = sh.map.depthTexture; u.tDepth.value = this.sA.depthTexture; u.uInv.value.copy(this.invVP); u.uK.value = k; u.uBias.value = Math.max(0.015, (1.1 * R) / sh.mapSize.x);
    this.draw(this.skyM, this.accO);
  }
  // The kept picture into `target` with everything that moves on top. While the first one fades in, `target` holds the
  // still things as the normal path draws them.
  show(target) {
    const r = this.r, u = this.showM.uniforms, c = this.camera, mix = this.phase === 'again' ? 0 : this.mix;
    if (!this.kept) { this.copyM.uniforms.tSrc.value = target.texture; const auto = r.autoClear; this.draw(this.copyM, this.hold); r.autoClear = auto; }
    this.shownInv.multiplyMatrices(c.matrixWorld, c.projectionMatrixInverse);
    this.levels(this.gain);
    u.tWas.value = mix < 1 ? this.hold.texture : this.none; u.uWas.value = this.kept ? 1 : 0; u.uCrewK.value = this.crewN ? STILL.crew : 0;
    u.uAmt.value.set(STILL.sky, STILL.skyGain, STILL.lampGain, mix); u.uInv.value.copy(this.shownInv); u.uNF.value.set(c.near, c.far); u.uLamps.value = this.o.floor.visible ? 1 : 0;
    const mask = c.layers.mask, bg = this.scene.background;
    c.layers.mask = (1 << L_LIVE) | (1 << L_SHOW); this.scene.background = null;
    // the kept depth is pushed back (showM), so a still thing drawn on top of itself must step back as far, or it wins
    // against what stands a millimetre in front of it (the wainscot under a wall cap)
    const z = Math.max(1, this.o.focus ? this.o.focus() : 10), units = (0.0013 * c.near * c.far) / (c.far - c.near) / (z * z) * 2 ** 24;
    for (const m of this.over) { m.polygonOffset = true; m.polygonOffsetFactor = 1; m.polygonOffsetUnits = units; }
    // three.js looks at every node it is given, so for this render the scene holds only the sheet, the lights and what lives.
    // Not when the normal shadow map is due: whatever casts must be there then
    const scene = this.scene, all = scene.children, due = this.o.sun.shadow.needsUpdate;
    if (!due) { this.watch.tops.push(this.sheet); scene.children = this.watch.tops; }
    try { r.setRenderTarget(target); r.clear(); r.render(scene, c); } finally { scene.children = all; if (!due) this.watch.tops.pop(); c.layers.mask = mask; scene.background = bg; for (const m of this.over) m.polygonOffset = false; }
  }
  // the still things alone, drawn the normal way (what the first picture fades in over)
  plain() {
    const c = this.camera, mask = c.layers.mask;
    c.layers.mask = 1 << L_STILL;
    try { this.r.render(this.scene, c); } finally { c.layers.mask = mask; }
  }
  mats() { return [this.addM, this.zM, this.lampAddM, this.skyM, this.copyM, this.showM]; }
  // one of our shaders did not link on this driver (three.js notes it at the first use)
  get broken() { return this.mats().some((m) => { const p = this.r.properties.get(m).currentProgram; return !!(p && p.diagnostics && p.diagnostics.runnable === false); }); }
  dispose() {
    this.free();
    for (const m of [...this.mats(), this.depthOnly]) m.dispose();
    this.none.dispose(); this.scene.remove(this.sheet); this.sheet.geometry.dispose(); this.quad.dispose();
  }
}
const XAX = new THREE.Vector3(1, 0, 0);
