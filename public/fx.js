// fx.js (visual round 7, WS1): the floor's juice. Sprite particles, hand-off arcs (comet ribbons with a parcel
// riding them) and the small story-moment recipes (spawn pop, finish star, error cloud, clock-out glow, shift
// confetti). scene3d.js owns the when and where; this module owns the how. Everything is pooled: nothing here
// allocates per frame once built. Random draws come from a private generator and only ever drive looks.
//
// Particles: one THREE.Points draw per system (scene3d makes two: additive glow and normal paper), sprites from
// one 256 px atlas (assets/fx/fx-atlas.webp, 4 x 4 cells of 64 px, white sprites tinted per particle; built by a
// script in the local cf-tools folder, scripts/fx/build-atlas.mjs). Per particle: colour + alpha, size, rotation
// and spin, an atlas frame, a size/alpha-over-life curve, gravity, drag, flutter, and optional alignment to its
// screen-space velocity (spark streaks).

import * as THREE from './vendor/three.module.js';
import { RoundedBoxGeometry } from './vendor/addons/geometries/RoundedBoxGeometry.js';

// atlas cells (row-major, 4 per row); must match scripts/fx/build-atlas.mjs
export const FRAME = { glow: 0, star: 1, page: 2, puff: 3, streak: 4, ring: 5, confetti: 6, cloud: 7, check: 8, dot: 9, disc: 10, sparkle: 11, sweep: 12 };
// size and alpha over life
export const CURVE = { fade: 0, puff: 1, pop: 2, ring: 3, twinkle: 4, hold: 5 };

const TAU = Math.PI * 2;
export function mulberry(seed) {
  return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
export const rnd = mulberry(0x5eed7);

// Colours are parsed once and kept (Color.set(string) runs a regex: never per frame).
const colorCache = new Map();
export function col(c) {
  if (c && c.isColor) return c;
  let k = colorCache.get(c);
  if (!k) { k = new THREE.Color(c); colorCache.set(c, k); }
  return k;
}
// the morph pastels, for confetti (never gold-dominant: the gold morph is one of twelve)
export const PASTELS = ['#f28ba8', '#6cb4ff', '#9bc27a', '#b59cff', '#5fd4a6', '#ffa77a', '#ff9fb8', '#ff7f6e', '#5fb8ff', '#ffd6a0', '#c9b8ff', '#a8e6cf'].map((c) => new THREE.Color(c));

let atlasT = null;
export function atlasTexture() {
  if (atlasT) return atlasT;
  atlasT = new THREE.TextureLoader().load('assets/fx/fx-atlas.webp');
  atlasT.colorSpace = THREE.SRGBColorSpace;
  atlasT.generateMipmaps = true;
  atlasT.minFilter = THREE.LinearMipmapLinearFilter;
  return atlasT;
}

const VERT = `attribute vec4 rgba; attribute vec4 aux; attribute vec3 vel;
uniform float scale; uniform float aspect;
varying vec4 vC; varying float vRot; varying float vFrame;
void main() {
  vC = rgba;
  vec4 mv = modelViewMatrix * vec4( position, 1.0 );
  gl_Position = projectionMatrix * mv;
  gl_PointSize = aux.x * scale / -mv.z;
  float rot = aux.y;
  if ( aux.w > 0.5 ) {
    // a streak lies along its own motion on screen
    vec4 p2 = projectionMatrix * ( modelViewMatrix * vec4( position + vel * 0.06, 1.0 ) );
    vec2 d = p2.xy / p2.w - gl_Position.xy / gl_Position.w;
    rot = atan( d.y, d.x * aspect );
  }
  vRot = rot; vFrame = aux.z;
}`;
const FRAG = `uniform sampler2D map;
varying vec4 vC; varying float vRot; varying float vFrame;
void main() {
  vec2 c = gl_PointCoord - 0.5; c.y = -c.y;
  float cs = cos( vRot ), sn = sin( vRot );
  vec2 q = vec2( cs * c.x + sn * c.y, -sn * c.x + cs * c.y );
  if ( abs( q.x ) > 0.5 || abs( q.y ) > 0.5 ) discard;
  float cx = mod( vFrame, 4.0 ), cy = floor( vFrame / 4.0 + 0.01 );
  vec4 t = texture2D( map, vec2( ( cx + 0.5 + q.x * 0.97 ) / 4.0, 1.0 - ( cy + 0.5 - q.y * 0.97 ) / 4.0 ) );
  float a = vC.a * t.a;
  if ( a < 0.004 ) discard;
  gl_FragColor = vec4( vC.rgb * t.rgb, a );
  #include <colorspace_fragment>
}`;

// One particle system: a fixed pool in typed arrays (struct of arrays). spawn() returns the slot index so callers can
// set the optional fields (grav, drag, spin, wob, align, curve, floor) right after; with the pool full the oldest
// slot is reused. Low quality keeps every other spawn (keep = 0.5); a skipped spawn returns the scratch slot `max`.
export class Particles {
  constructor(max, additive) {
    this.max = max;
    this.n = 0;
    this.keep = 1;
    this.rr = 0;
    const F = (k = 1) => new Float32Array((max + 1) * k);
    Object.assign(this, {
      x: F(), y: F(), z: F(), vx: F(), vy: F(), vz: F(), age: F(), life: F(), size: F(), alpha: F(),
      r: F(), g: F(), b: F(), rot: F(), spin: F(), frame: F(), curve: F(), grav: F(), drag: F(), wob: F(), wobF: F(), ph: F(), align: F(), floorY: F(),
    });
    const geo = new THREE.BufferGeometry();
    this.aPos = new Float32Array(max * 3); this.aCol = new Float32Array(max * 4); this.aAux = new Float32Array(max * 4); this.aVel = new Float32Array(max * 3);
    geo.setAttribute('position', new THREE.BufferAttribute(this.aPos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('rgba', new THREE.BufferAttribute(this.aCol, 4).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aux', new THREE.BufferAttribute(this.aAux, 4).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('vel', new THREE.BufferAttribute(this.aVel, 3).setUsage(THREE.DynamicDrawUsage));
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e4);
    geo.setDrawRange(0, 0);
    this.geo = geo;
    this.material = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      uniforms: { scale: { value: 600 }, aspect: { value: 1 }, map: { value: atlasTexture() } },
      vertexShader: VERT, fragmentShader: FRAG,
    });
    this.points = new THREE.Points(geo, this.material);
    this.points.frustumCulled = false;
    this.points.renderOrder = additive ? 6 : 5;
    this.points.visible = false; // nothing is drawn (no draw call, no program bind) while the pool is empty
    this.points.userData.linkEarly = true; // ... but it is linked with the first frame (scene3d.js linkFirst): the first spark froze the page for 2 s
  }
  get count() { return this.n; }
  clear() { this.n = 0; this.geo.setDrawRange(0, 0); this.points.visible = false; }
  // frame, position (floor-local m), velocity (m/s), size (m), life (s), colour (Color or css string), alpha
  spawn(frame, x, y, z, vx, vy, vz, size, life, color, alpha = 1) {
    if (this.keep < 1 && rnd() > this.keep) return this.max;
    let i;
    if (this.n < this.max) i = this.n++;
    else { i = this.rr; this.rr = (this.rr + 1) % this.max; }
    const c = col(color);
    this.x[i] = x; this.y[i] = y; this.z[i] = z; this.vx[i] = vx; this.vy[i] = vy; this.vz[i] = vz;
    this.age[i] = 0; this.life[i] = life; this.size[i] = size; this.alpha[i] = alpha;
    this.r[i] = c.r; this.g[i] = c.g; this.b[i] = c.b;
    this.rot[i] = rnd() * TAU; this.spin[i] = 0; this.frame[i] = frame; this.curve[i] = CURVE.fade;
    this.grav[i] = 0; this.drag[i] = 0; this.wob[i] = 0; this.wobF[i] = 0; this.ph[i] = rnd() * TAU; this.align[i] = 0; this.floorY[i] = -1;
    return i;
  }
  update(dt) {
    let i = 0;
    const P = this.aPos, C = this.aCol, A = this.aAux, V = this.aVel;
    while (i < this.n) {
      const age = (this.age[i] += dt), life = this.life[i];
      if (age >= life) { this.kill(i); continue; } // the last one moved into slot i: look at it next
      const k = age / life;
      this.vy[i] -= this.grav[i] * dt;
      const d = this.drag[i];
      if (d) { const f = Math.max(0, 1 - d * dt); this.vx[i] *= f; this.vz[i] *= f; if (!this.grav[i]) this.vy[i] *= f; }
      let wx = 0;
      if (this.wob[i]) wx = Math.sin(age * this.wobF[i] + this.ph[i]) * this.wob[i];
      this.x[i] += (this.vx[i] + wx) * dt; this.y[i] += this.vy[i] * dt; this.z[i] += this.vz[i] * dt;
      if (this.floorY[i] >= 0 && this.y[i] < this.floorY[i]) { this.y[i] = this.floorY[i]; this.vy[i] *= -0.25; this.vx[i] *= 0.5; this.vz[i] *= 0.5; this.spin[i] *= 0.4; this.wob[i] = 0; }
      this.rot[i] += this.spin[i] * dt;
      // size and alpha over life
      let s = 1, a = 1;
      switch (this.curve[i]) {
        case CURVE.puff: s = 0.45 + 0.85 * (1 - (1 - k) * (1 - k)); a = Math.min(1, k / 0.15) * (k > 0.35 ? Math.max(0, (1 - k) / 0.65) : 1); break;
        case CURVE.pop: s = k < 0.14 ? 0.3 + (k / 0.14) * 0.95 : 1.25 - Math.min(1, (k - 0.14) / 0.3) * 0.25; a = k > 0.65 ? (1 - k) / 0.35 : 1; break;
        case CURVE.ring: s = 0.25 + 0.75 * (1 - (1 - k) * (1 - k) * (1 - k)); a = (1 - k) * (1 - k); break;
        case CURVE.twinkle: s = Math.sin(k * Math.PI); a = 1; break;
        case CURVE.hold: s = k < 0.12 ? k / 0.12 : 1; a = k > 0.75 ? (1 - k) / 0.25 : Math.min(1, k / 0.08); break;
        default: a = (k > 0.6 ? (1 - k) / 0.4 : 1) * Math.min(1, k / 0.06);
      }
      const o3 = i * 3, o4 = i * 4;
      P[o3] = this.x[i]; P[o3 + 1] = this.y[i]; P[o3 + 2] = this.z[i];
      V[o3] = this.vx[i]; V[o3 + 1] = this.vy[i]; V[o3 + 2] = this.vz[i];
      C[o4] = this.r[i]; C[o4 + 1] = this.g[i]; C[o4 + 2] = this.b[i]; C[o4 + 3] = this.alpha[i] * a;
      A[o4] = this.size[i] * s; A[o4 + 1] = this.rot[i]; A[o4 + 2] = this.frame[i]; A[o4 + 3] = this.align[i];
      i++;
    }
    this.geo.setDrawRange(0, this.n);
    this.points.visible = this.n > 0;
    const at = this.geo.attributes;
    // upload only the live slots (the buffers hold max slots, almost all stale); ranges are cleared first so they
    // never pile up on frames the points are not drawn
    for (const a of [at.position, at.rgba, at.aux, at.vel]) {
      a.clearUpdateRanges();
      if (this.n) { a.addUpdateRange(0, this.n * a.itemSize); a.needsUpdate = true; }
    }
  }
  // swap-remove: the last live particle takes slot i
  kill(i) {
    const j = --this.n;
    if (i === j) return;
    for (let f = 0; f < FIELDS.length; f++) { const a = this[FIELDS[f]]; a[i] = a[j]; } // indexed: no iterator per kill
  }
}
const FIELDS = ['x', 'y', 'z', 'vx', 'vy', 'vz', 'age', 'life', 'size', 'alpha', 'r', 'g', 'b', 'rot', 'spin', 'frame', 'curve', 'grav', 'drag', 'wob', 'wobF', 'ph', 'align', 'floorY'];

// ---------- story-moment recipes (sizes in meters, positions floor-local) ----------
// A soft pop of paper confetti plus a ring: a worker steps in.
export function popConfetti(paper, glow, x, y, z, n = 8, ringColor = '#fff3dc', ringAlpha = 0.9) {
  for (let k = 0; k < n; k++) {
    const a = (k / n) * TAU + rnd() * 0.6, sp = 0.5 + rnd() * 0.7;
    const i = paper.spawn(rnd() < 0.7 ? FRAME.confetti : FRAME.disc, x, y, z, Math.cos(a) * sp, 1.3 + rnd() * 1.1, Math.sin(a) * sp, 0.11 + rnd() * 0.04, 1.2 + rnd() * 0.5, PASTELS[(rnd() * PASTELS.length) | 0]);
    paper.grav[i] = 4.2; paper.drag[i] = 1.6; paper.spin[i] = (rnd() - 0.5) * 14; paper.wob[i] = 0.35; paper.wobF[i] = 9 + rnd() * 5; paper.floorY[i] = 0.07;
  }
  ring(glow, x, y, z, ringColor, 0.95, 0.6, ringAlpha);
}
export function ring(glow, x, y, z, color, size = 0.6, life = 0.6, alpha = 0.9) {
  const i = glow.spawn(FRAME.ring, x, y, z, 0, 0, 0, size, life, color, alpha);
  glow.curve[i] = CURVE.ring; glow.rot[i] = 0;
  return i;
}
// A burst of small twinkles round a point (arrivals, finishes).
export function sparkles(glow, x, y, z, n, color, spread = 0.25, up = 0.6) {
  for (let k = 0; k < n; k++) {
    const a = rnd() * TAU, sp = spread * (0.6 + rnd() * 0.8);
    const i = glow.spawn(rnd() < 0.55 ? FRAME.star : FRAME.sparkle, x, y, z, Math.cos(a) * sp * 2.2, up * (0.5 + rnd()), Math.sin(a) * sp * 2.2, 0.13 + rnd() * 0.08, 0.6 + rnd() * 0.4, color, 0.95);
    glow.curve[i] = CURVE.twinkle; glow.drag[i] = 3; glow.spin[i] = (rnd() - 0.5) * 3; glow.grav[i] = 0.6;
  }
}
// Done: a little four-point star and a check that hold above the head for about 0.8 s.
export function finishFlourish(paper, glow, x, y, z, color) {
  let i = glow.spawn(FRAME.star, x - 0.1, y + 0.06, z, 0, 0.12, 0, 0.38, 0.95, '#fff3dc', 1);
  glow.curve[i] = CURVE.pop; glow.rot[i] = 0; glow.spin[i] = 1.2;
  i = paper.spawn(FRAME.check, x + 0.07, y, z, 0, 0.1, 0, 0.32, 0.9, color);
  paper.curve[i] = CURVE.pop; paper.rot[i] = 0;
  sparkles(glow, x, y, z, 5, '#fff3dc', 0.18, 0.4);
}
// Error: a brief red-peach puff and a small storm cloud over the head.
export function errorCloud(paper, x, y, z) {
  for (let k = 0; k < 5; k++) {
    const a = rnd() * TAU;
    const i = paper.spawn(FRAME.puff, x + Math.cos(a) * 0.06, y - 0.2 + rnd() * 0.1, z + Math.sin(a) * 0.06, Math.cos(a) * 0.25, 0.35 + rnd() * 0.2, Math.sin(a) * 0.25, 0.28 + rnd() * 0.1, 0.9 + rnd() * 0.3, '#ffb3a0', 0.6);
    paper.curve[i] = CURVE.puff; paper.drag[i] = 1.5; paper.spin[i] = (rnd() - 0.5) * 1.5;
  }
  const i = paper.spawn(FRAME.cloud, x, y + 0.08, z, 0, 0.05, 0, 0.5, 1.7, '#d4cde6', 1);
  paper.curve[i] = CURVE.hold; paper.rot[i] = 0; paper.wob[i] = 0.05; paper.wobF[i] = 5;
}
// Clock out: a warm glow at the street door sweeping like a door swinging open, plus a soft ring.
export function doorGlow(glow, x, y, z) {
  let i = glow.spawn(FRAME.glow, x, y, z, 0, 0, 0, 1.1, 0.95, '#ffc98a', 0.6);
  glow.curve[i] = CURVE.puff;
  i = glow.spawn(FRAME.sweep, x, y + 0.1, z, 0, 0.05, 0, 0.8, 0.85, '#ffe2b8', 0.8);
  glow.curve[i] = CURVE.hold; glow.rot[i] = 0.8; glow.spin[i] = -2.4;
  ring(glow, x, 0.12, z, '#ffd9a8', 0.55, 0.7, 0.6);
}
// Spawn (visual round 10): the street door spills warm light across the lobby floor as a worker steps in, a soft
// pool that swells and fades with a faint sweep, never white or gold.
// Polish round 3: in rush hour the hires stepped in 0.3 s apart and their stacked additive spills blew out into a white
// bloom blob. Now it is one small warm amber pool on the floor (never white), 0.6 s, and at most one alive at a time
// (DOOR_GAP), so the peak stays well under the bloom threshold however many arrive at once.
const DOOR_GAP = 0.6;
let doorLast = -1e9;
export function doorSpill(glow, x, y, z) {
  const now = performance.now() / 1000;
  if (now - doorLast < DOOR_GAP) return;
  doorLast = now;
  const i = glow.spawn(FRAME.glow, x, 0.09, z, 0, 0, 0, 0.95, 0.6, '#f2a868', 0.2);
  glow.curve[i] = CURVE.puff;
}
// The pop ring for a worker stepping in at the street door (polish round 3): warm and dim, so rings of hires that
// arrive close together never add up past the bloom threshold.
export const DOOR_RING = { color: '#e9b585', alpha: 0.32 };
// Shift complete (visual round 10): the Foreman's cheer, a gentle puff of pastel paper over his desk with a few warm
// twinkles; the shower below keeps it going.
export function cheerBurst(paper, glow, x, y, z) {
  for (let k = 0; k < 28; k++) {
    const a = (k / 28) * TAU + rnd() * 0.4, sp = 0.4 + rnd() * 0.6;
    const i = paper.spawn(rnd() < 0.7 ? FRAME.confetti : FRAME.disc, x, y, z, Math.cos(a) * sp, 1.6 + rnd() * 1.0, Math.sin(a) * sp, 0.15 + rnd() * 0.05, 2.2 + rnd() * 0.6, PASTELS[(rnd() * PASTELS.length) | 0]);
    paper.grav[i] = 2.6; paper.drag[i] = 1.4; paper.spin[i] = (rnd() - 0.5) * 12; paper.wob[i] = 0.35; paper.wobF[i] = 6 + rnd() * 5; paper.floorY[i] = 0.07;
  }
  sparkles(glow, x, y + 0.1, z, 6, '#fff3dc', 0.3, 0.7);
}
// Idle life (visual round 10): one dust mote drifting in a lamp's light (a tiny warm dot that rises and wanders for
// about 7 s). The caller keeps the count under MOTE_MAX and spawns none on the Low tier.
export const MOTE_MAX = 16;
export function dustMote(glow, x, y, z) {
  const i = glow.spawn(FRAME.dot, x, y, z, (rnd() - 0.5) * 0.04, 0.012 + rnd() * 0.02, (rnd() - 0.5) * 0.04, 0.022 + rnd() * 0.014, 6 + rnd() * 3, '#ffe2bf', 0.38 + rnd() * 0.2);
  glow.curve[i] = CURVE.hold; glow.wob[i] = 0.025; glow.wobF[i] = 0.6 + rnd() * 0.5;
  return i;
}
// Shift complete: confetti drifting down over the Foreman's office (rect in floor-local m), one call per frame.
export function confettiShower(paper, x0, x1, z0, z1, y, rate, dt) {
  let n = rate * dt;
  while (n > 0) {
    if (n < 1 && rnd() > n) break;
    n -= 1;
    const i = paper.spawn(rnd() < 0.75 ? FRAME.confetti : FRAME.disc, x0 + rnd() * (x1 - x0), y + rnd() * 0.3, z0 + rnd() * (z1 - z0), (rnd() - 0.5) * 0.2, -0.35 - rnd() * 0.25, (rnd() - 0.5) * 0.2, 0.1 + rnd() * 0.04, 2.6 + rnd() * 0.8, PASTELS[(rnd() * PASTELS.length) | 0]);
    paper.spin[i] = (rnd() - 0.5) * 9; paper.wob[i] = 0.4; paper.wobF[i] = 4 + rnd() * 4; paper.floorY[i] = 0.07; paper.grav[i] = 0.05;
  }
}

// ---------- hand-off arcs ----------
// A comet ribbon (camera-facing quad strip, additive, soft edges, bright head and a fading tail) along a parabola,
// a small parcel riding its head (a rounded envelope for reports, a paper plane for sub-hire tickets) with a sparkle
// stream behind it. All arcs share ONE ribbon mesh (one draw) and one instanced mesh per parcel shape.
const SEGS = 36;
const RIBBON_W = 0.21; // m at the head
const RV = (SEGS + 1) * 2;
const RIB_VERT = `attribute vec4 rgba; attribute float side; varying vec4 vC; varying float vS;
void main() { vC = rgba; vS = side; gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); }`;
const RIB_FRAG = `varying vec4 vC; varying float vS;
void main() {
  float e = 1.0 - abs( vS );
  float a = vC.a * smoothstep( 0.0, 0.85, e );
  vec3 c = mix( vC.rgb, vec3( 1.0, 0.97, 0.9 ), smoothstep( 0.6, 1.0, e ) * 0.3 );
  gl_FragColor = vec4( c * a, a );
  #include <colorspace_fragment>
}`;

function planeGeometry() {
  // a folded paper plane, nose toward +x, about 0.28 m long
  const p = [
    0.11, 0, 0, -0.09, 0.012, -0.075, -0.07, 0.004, 0, // left wing
    0.11, 0, 0, -0.07, 0.004, 0, -0.09, 0.012, 0.075, // right wing
    0.11, 0, 0, -0.07, 0.004, 0, -0.08, -0.03, 0, // keel
  ];
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.scale(1.4, 1.4, 1.4);
  g.computeVertexNormals();
  return g;
}

export class Arcs {
  // parent: the floor group; glow: the additive Particles (sparkle stream); onLand(arc): called when a parcel lands
  constructor(parent, glow, onLand, n = 8) {
    this.glow = glow;
    this.onLand = onLand;
    this.list = [];
    const geo = new THREE.BufferGeometry();
    this.pos = new Float32Array(n * RV * 3);
    this.rgba = new Float32Array(n * RV * 4);
    const side = new Float32Array(n * RV), idx = [];
    for (let a = 0; a < n; a++) {
      const o = a * RV;
      for (let s = 0; s <= SEGS; s++) { side[o + s * 2] = -1; side[o + s * 2 + 1] = 1; }
      for (let s = 0; s < SEGS; s++) { const v = o + s * 2; idx.push(v, v + 1, v + 2, v + 1, v + 3, v + 2); }
    }
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('rgba', new THREE.BufferAttribute(this.rgba, 4).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('side', new THREE.BufferAttribute(side, 1));
    geo.setIndex(idx);
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e4);
    this.geo = geo;
    this.ribbon = new THREE.Mesh(geo, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, vertexShader: RIB_VERT, fragmentShader: RIB_FRAG }));
    this.ribbon.frustumCulled = false;
    this.ribbon.renderOrder = 4;
    this.ribbon.visible = false;
    parent.add(this.ribbon);
    // parcels: an envelope (rounded, with a cream flap stripe through instance colour) and a paper plane
    const paper = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.6, emissive: '#3a3226', emissiveIntensity: 1, side: THREE.DoubleSide }); // a closed box: two-sided only to share the plane's shader
    this.env = new THREE.InstancedMesh(new RoundedBoxGeometry(0.23, 0.05, 0.16, 2, 0.018), paper, n);
    this.plane = new THREE.InstancedMesh(planeGeometry(), new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.55, side: THREE.DoubleSide, emissive: '#3a3446', emissiveIntensity: 1 }), n);
    for (const m of [this.env, this.plane]) { m.count = 0; m.visible = false; m.frustumCulled = false; m.renderOrder = 4; m.castShadow = false; parent.add(m); m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); m.setColorAt(0, new THREE.Color()); }
    for (let i = 0; i < n; i++) this.list.push({ on: false, age: 0, life: 1, fx: 0, fz: 0, tx: 0, tz: 0, y0: 0, y1: 0, peak: 0, kind: 'report', color: new THREE.Color(), parcel: new THREE.Color(), landed: false, trail: 0, dirty: false, ref: null });
    this.o = new THREE.Object3D();
    this.v = new THREE.Vector3(); this.tg = new THREE.Vector3(); this.sd = new THREE.Vector3(); this.vd = new THREE.Vector3();
    this.tmpC = new THREE.Color();
  }
  clear() { for (const a of this.list) { a.on = false; a.dirty = true; } this.flush(); }
  // How many report arcs are still in the air (the inbox pile waits for them).
  pending(kind) { let n = 0; for (const a of this.list) if (a.on && !a.landed && a.kind === kind) n++; return n; }
  // o: { fx, fz, tx, tz, y0, y1, peak, life, color, warm, kind, ref }
  launch(o) {
    let a = null;
    for (const x of this.list) if (!x.on) { a = x; break; }
    if (!a) { a = this.list[0]; for (const x of this.list) if (x.age / x.life > a.age / a.life) a = x; }
    a.on = true; a.age = 0; a.landed = false; a.trail = 0;
    a.fx = o.fx; a.fz = o.fz; a.tx = o.tx; a.tz = o.tz; a.y0 = o.y0; a.y1 = o.y1; a.peak = o.peak; a.life = o.life; a.kind = o.kind; a.ref = o.ref || null;
    a.color.copy(col(o.color)).lerp(col(o.warm), 0.3);
    a.parcel.copy(col('#fff6e6')).lerp(col(o.color), o.kind === 'hire' ? 0.18 : 0.12);
    return a;
  }
  // point on arc a at parameter p (0..1) into v; its tangent into tg
  at(a, p, v, tg) {
    const h = a.peak - Math.max(a.y0, a.y1);
    // a parabola through both ends that peaks at `peak`
    const y = a.y0 + (a.y1 - a.y0) * p + 4 * (h + Math.abs(a.y1 - a.y0) / 2) * p * (1 - p);
    v.set(a.fx + (a.tx - a.fx) * p, y, a.fz + (a.tz - a.fz) * p);
    if (tg) tg.set(a.tx - a.fx, (a.y1 - a.y0) + 4 * (h + Math.abs(a.y1 - a.y0) / 2) * (1 - 2 * p), a.tz - a.fz);
    return v;
  }
  // dt: seconds; cam: the camera position in the parent's (floor) space; t: time for flutter
  update(dt, cam, t) {
    const O = this.o, v = this.v, tg = this.tg, sd = this.sd, vd = this.vd;
    let ne = 0, np = 0, any = false;
    for (let ai = 0; ai < this.list.length; ai++) {
      const a = this.list[ai];
      if (!a.on) { if (a.dirty) this.zero(ai); continue; }
      a.age += dt;
      const n = a.age / a.life;
      if (n >= 1) { a.on = false; this.zero(ai); continue; }
      any = true;
      // the parcel flies over the first 70 %, then the comet's tail catches up and fades
      const fly = Math.min(1, n / 0.7);
      const u = fly < 1 ? fly * fly * (3 - 2 * fly) * 0.35 + fly * 0.65 : 1; // gentle start, steady glide in
      if (!a.landed && fly >= 1) { a.landed = true; this.onLand && this.onLand(a); }
      const head = u, tail = Math.max(0, n < 0.7 ? u - 0.55 : u - 0.55 * (1 - (n - 0.7) / 0.3) - 0.45 * ((n - 0.7) / 0.3));
      const fade = n < 0.7 ? Math.min(1, n / 0.08) : 1 - (n - 0.7) / 0.3;
      // ribbon
      const o = ai * RV;
      for (let s = 0; s <= SEGS; s++) {
        const q = s / SEGS, p = tail + (head - tail) * q;
        this.at(a, p, v, tg);
        vd.set(v.x - cam.x, v.y - cam.y, v.z - cam.z);
        sd.crossVectors(tg, vd).normalize();
        const w = RIBBON_W * (0.25 + 0.75 * q) * 0.5;
        const k1 = (o + s * 2) * 3, k2 = k1 + 3;
        this.pos[k1] = v.x - sd.x * w; this.pos[k1 + 1] = v.y - sd.y * w; this.pos[k1 + 2] = v.z - sd.z * w;
        this.pos[k2] = v.x + sd.x * w; this.pos[k2 + 1] = v.y + sd.y * w; this.pos[k2 + 2] = v.z + sd.z * w;
        const al = Math.pow(q, 1.3) * fade;
        const c1 = (o + s * 2) * 4, c2 = c1 + 4;
        this.rgba[c1] = this.rgba[c2] = a.color.r; this.rgba[c1 + 1] = this.rgba[c2 + 1] = a.color.g; this.rgba[c1 + 2] = this.rgba[c2 + 2] = a.color.b;
        this.rgba[c1 + 3] = this.rgba[c2 + 3] = al;
      }
      a.dirty = true;
      // parcel + sparkle stream
      if (!a.landed) {
        this.at(a, u, v, tg);
        const m = a.kind === 'hire' ? this.plane : this.env;
        const yaw = Math.atan2(-(a.tz - a.fz), a.tx - a.fx);
        const pitch = Math.atan2(tg.y, Math.hypot(tg.x, tg.z));
        if (a.kind === 'hire') O.rotation.set(Math.sin(t * 13 + ai) * 0.45, yaw, pitch * 0.8, 'YXZ');
        else O.rotation.set(Math.sin(a.age * 9) * 0.25, yaw + a.age * 2.2, pitch * 0.5 + Math.sin(a.age * 7) * 0.15, 'YXZ');
        const sq = 1 + Math.sin(a.age * 16) * 0.06;
        O.position.copy(v); O.scale.set(sq, 1 / sq, sq);
        O.updateMatrix(); // YXZ: yaw toward the target first, then roll and pitch about the travel axis
        const j = a.kind === 'hire' ? np++ : ne++;
        m.setMatrixAt(j, O.matrix); m.setColorAt(j, a.parcel);
        a.trail += dt * 46;
        while (a.trail >= 1) {
          a.trail -= 1;
          const i = this.glow.spawn(rnd() < 0.5 ? FRAME.dot : FRAME.star, v.x + (rnd() - 0.5) * 0.05, v.y + (rnd() - 0.5) * 0.05, v.z + (rnd() - 0.5) * 0.05, (rnd() - 0.5) * 0.15, -0.12 - rnd() * 0.1, (rnd() - 0.5) * 0.15, 0.08 + rnd() * 0.06, 0.45 + rnd() * 0.35, a.color, 0.95);
          this.glow.curve[i] = CURVE.twinkle; this.glow.spin[i] = (rnd() - 0.5) * 4;
        }
      }
    }
    this.flush(ne, np, any);
  }
  zero(ai) {
    const a = this.list[ai];
    a.dirty = false;
    const o = ai * RV;
    this.rgba.fill(0, o * 4, (o + RV) * 4);
    this.pos.fill(0, o * 3, (o + RV) * 3);
    this.zeroed = true;
  }
  flush(ne = 0, np = 0, any = false) {
    this.ribbon.visible = any;
    if (any || this.zeroed) { this.geo.attributes.position.needsUpdate = true; this.geo.attributes.rgba.needsUpdate = true; }
    this.zeroed = false;
    this.env.count = ne; this.plane.count = np;
    this.env.visible = ne > 0; this.plane.visible = np > 0; // empty pools draw nothing
    if (ne) { this.env.instanceMatrix.needsUpdate = true; this.env.instanceColor.needsUpdate = true; }
    if (np) { this.plane.instanceMatrix.needsUpdate = true; this.plane.instanceColor.needsUpdate = true; }
  }
}
