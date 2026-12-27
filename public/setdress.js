// The factory floor as a film set (visual round 12, "inside"): the laid tile floor of the corridors and the machine
// rooms, one hero object per room, the wall lanterns, the four corridor alcoves and the little stories in them.
// Everything is code-made and baked into a few merged meshes (see build() at the end); the light it seems to give comes
// from the baked floor light (bakelight.js, plan in roomlook.js), so a new lamp needs a row there too.
//
// Where things may stand: inside a footprint of PROPS (sim.js), on a wall, or in the four alcoves nobody walks through
// (between Archive, Office and Radio Room, and between Test Lab, Assembly Line and Engine Room).

import * as THREE from './vendor/three.module.js';
import { W, H, UA, LA, CORRIDORS, ROOMS, PROPS, doorOf } from './sim.js';
import { assetMaps } from './textures.js';
import { flat } from './flat.js';
import { LOOK, LANTERNS } from './roomlook.js';

const S = 0.01, X = (x) => (x - W / 2) * S, Z = (y) => (y - H / 2) * S;
const FL = 0.07, HALL = 0.052; // room floor and corridor floor
const DOOR_HALF = 36;

const cache = new Map();
const once = (key, make) => { let g = cache.get(key); if (!g) { g = make(); cache.set(key, g); } return g; };
// A box with bevelled edges in 44 triangles. Every corner keeps the normal of its flat side, so the light rolls round the
// bevel as if it were round (three's RoundedBoxGeometry needs 108 to 300 for the same look at this size).
export function bevelBox(w, h, d, r) {
  const H3 = [w / 2, h / 2, d / 2], pos = [], nor = [], n = [0, 0, 0];
  const at = (a, s) => { const q = H3.map((v, i) => s[i] * (i === a ? v : v - r)), m = [0, 0, 0]; m[a] = s[a]; return [q, m]; };
  const tri = (A, B, C) => {
    const [a, b, c] = [A[0], B[0], C[0]], u = b.map((v, i) => v - a[i]), v = c.map((k, i) => k - a[i]);
    n[0] = u[1] * v[2] - u[2] * v[1]; n[1] = u[2] * v[0] - u[0] * v[2]; n[2] = u[0] * v[1] - u[1] * v[0];
    const out = n[0] * (a[0] + b[0] + c[0]) + n[1] * (a[1] + b[1] + c[1]) + n[2] * (a[2] + b[2] + c[2]) > 0;
    for (const q of out ? [A, B, C] : [A, C, B]) { pos.push(...q[0]); nor.push(...q[1]); }
  };
  const quad = (A, B, C, D) => { tri(A, B, C); tri(A, C, D); }, sg = (a, va, b, vb, c, vc) => { const s = []; s[a] = va; s[b] = vb; s[c] = vc; return s; };
  for (let a = 0; a < 3; a++) {
    const b = (a + 1) % 3, c = (a + 2) % 3;
    for (const s of [-1, 1]) quad(...[[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => at(a, sg(a, s, b, x, c, y))));
    for (const x of [-1, 1]) for (const y of [-1, 1]) { const e = (v) => sg(a, v, b, x, c, y); quad(at(b, e(-1)), at(b, e(1)), at(c, e(1)), at(c, e(-1))); } // the edges along a
  }
  for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) tri(at(0, [x, y, z]), at(1, [x, y, z]), at(2, [x, y, z]));
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  return g;
}
const rbox = (w, h, d, r) => once(`b${[w, h, d, r].map((v) => v.toFixed(3))}`, () => bevelBox(w, h, d, Math.min(r, w / 2 - 1e-4, h / 2 - 1e-4, d / 2 - 1e-4)));
// round things get the segments their size on screen deserves (r in metres); a caller's seg is only an upper bound
const segs = (want, r, lo, k) => Math.min(want, Math.round(lo + r * k));
const BOX = new THREE.BoxGeometry(1, 1, 1), FLAT = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), FACE = new THREE.PlaneGeometry(1, 1);
const cylG = (top, seg, open) => once(`c${top},${seg},${open}`, () => new THREE.CylinderGeometry(top, 1, 1, seg, 1, open));
const ballG = (seg) => once('s' + seg, () => new THREE.SphereGeometry(1, seg, Math.max(4, Math.round(seg * 0.66))));
const torusG = (t, seg) => once(`t${t.toFixed(3)},${seg}`, () => new THREE.TorusGeometry(1, t, 5, seg));
const discG = (seg) => once('d' + seg, () => new THREE.CircleGeometry(1, seg));
const rand = (seed) => () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const mix = (a, b, k) => '#' + new THREE.Color(a).lerpColors(new THREE.Color(a), new THREE.Color(b), k).getHexString();

const mtx = new THREE.Matrix4(), quat = new THREE.Quaternion(), eul = new THREE.Euler(), pv = new THREE.Vector3(), sv = new THREE.Vector3();
const M = (x, y, z, sx = 1, sy = 1, sz = 1, rx = 0, ry = 0, rz = 0) => mtx.clone().compose(pv.set(x, y, z), quat.setFromEuler(eul.set(rx, ry, rz)), sv.set(sx, sy, sz));

// Moves a part into place and drops the triangles that look straight down: the camera's flattest tilt is 13 degrees above
// the floor (cam.phi 1.35), so nobody ever sees them. The props cast from both sides of their skin to make up for it.
export function upper(g, m) {
  if (m) g.applyMatrix4(m);
  const P = g.attributes.position.array, A = Object.values(g.attributes); let o = 0;
  for (let i = 0; i < P.length; i += 9) {
    const ax = P[i + 3] - P[i], ay = P[i + 4] - P[i + 1], az = P[i + 5] - P[i + 2], bx = P[i + 6] - P[i], by = P[i + 7] - P[i + 1], bz = P[i + 8] - P[i + 2];
    const nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx, l = Math.hypot(nx, ny, nz);
    if (l < 1e-12 || ny < -0.975 * l) continue;
    if (o !== i) for (const a of A) { const k = a.itemSize; a.array.copyWithin((o / 3) * k, (i / 3) * k, (i / 3 + 3) * k); }
    o += 9;
  }
  if (o < P.length) for (const [name, a] of Object.entries(g.attributes)) g.setAttribute(name, new THREE.BufferAttribute(a.array.slice(0, (o / 3) * a.itemSize), a.itemSize));
  return g;
}

// A pen that draws into one merged mesh. World metres; y is the bottom of cylinders and lathes, the centre of boxes and
// balls. A colour is '#rrggbb' or [night, day]; k multiplies it (over 1 = a light that blooms).
class Pen {
  constructor(o = {}) { this.parts = []; this.ao = !!o.ao; this.base = null; this.alpha = null; }
  in(x, y, z, ry = 0) { this.base = M(x, y, z, 1, 1, 1, 0, ry, 0); return this; }
  out() { this.base = null; return this; }
  add(geo, m, c, k = 1, a = 1) {
    const g = upper(flat(geo), this.base ? this.base.clone().multiply(m) : m);
    const [n, d] = Array.isArray(c) ? c : [c, c];
    this.parts.push({ g, n: new THREE.Color(n).multiplyScalar(k), d: new THREE.Color(d).multiplyScalar(k), a });
    return this;
  }
  box(x, y, z, w, h, d, c, o = {}) { const g = o.r === 0 || Math.min(w, h, d) < 0.03 ? null : rbox(w, h, d, o.r ?? 0.012); return this.add(g || BOX, M(x, y, z, g ? 1 : w, g ? 1 : h, g ? 1 : d, o.rx || 0, o.ry || 0, o.rz || 0), c, o.k, o.a); }
  cyl(x, y, z, r, h, c, o = {}) { return this.add(cylG(o.top ?? 1, segs(o.seg || 18, Math.max(r, r * (o.top ?? 1)), 7, 60), !!o.open), M(x, y + (o.mid ? 0 : h / 2), z, r, h, o.rz2 ?? r, o.rx || 0, o.ry || 0, o.rz || 0), c, o.k, o.a); }
  ball(x, y, z, r, c, o = {}) { const [a, b, d] = Array.isArray(r) ? r : [r, r, r]; return this.add(ballG(segs(o.seg || 14, Math.max(a, b, d), 5, 65)), M(x, y, z, a, b, d, o.rx || 0, o.ry || 0, o.rz || 0), c, o.k, o.a); }
  torus(x, y, z, R, t, c, o = {}) { return this.add(torusG(t / R, segs(o.seg || 28, R, 10, 60)), M(x, y, z, R, R, R, o.rx ?? Math.PI / 2, o.ry || 0, o.rz || 0), c, o.k, o.a); }
  lathe(x, y, z, pts, c, o = {}) { return this.add(new THREE.LatheGeometry(pts.map(([a, b]) => new THREE.Vector2(a, b)), segs(o.seg || 24, Math.max(...pts.map((q) => q[0])), 8, 60)), M(x, y, z, 1, 1, 1, o.rx || 0, o.ry || 0, o.rz || 0), c, o.k, o.a); }
  tube(pts, r, c, o = {}) { return this.add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p))), Math.round((o.seg || 16) * 0.8), r, Math.min(o.rad || 6, r < 0.016 ? 4 : 6), false), M(0, 0, 0), c, o.k, o.a); }
  flat(x, y, z, w, d, c, o = {}) { return this.add(FLAT, M(x, y, z, w, 1, d, 0, o.ry || 0, 0), c, o.k, o.a); }
  disc(x, y, z, r, c, o = {}) { return this.add(discG(o.seg || 32), M(x, y, z, r, r, 1, o.rx ?? -Math.PI / 2, o.ry || 0, 0), c, o.k, o.a); }
  face(x, y, z, w, h, c, o = {}) { return this.add(FACE, M(x, y, z, w, h, 1, o.rx || 0, o.ry || 0, o.rz || 0), c, o.k, o.a); }
  // a soft round glow (for the beam pen): brightest in its middle, gone at its rim; rx/ry its half sizes, turn about y
  halo(x, y, z, rx, ry, c, k = 1, o = {}) { const co = Math.cos(o.ry || 0), si = Math.sin(o.ry || 0); return this.add(once('halo' + (o.lo ? 1 : 0), () => new THREE.RingGeometry(0.001, 1, o.lo ? 12 : 16, o.lo ? 2 : 3)), M(x, y, z, rx, ry, 1, o.rx || 0, o.ry || 0, 0), c, k, (vx, vy, vz) => { const u = o.rx ? Math.hypot((vx - x) / rx, (vz - z) / ry) : Math.hypot(((vx - x) * co - (vz - z) * si) / rx, (vy - y) / ry); return Math.max(0, 1 - u) ** 2; }); }
  // -> a mesh with position, normal, uv (metres) and colour; mesh.userData.day / .night are its two colour sets
  mesh(material) {
    let n = 0;
    for (const p of this.parts) n += p.g.attributes.position.count;
    if (!n) return null;
    const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), uv = new Float32Array(n * 2), sets = [new Float32Array(n * 4), new Float32Array(n * 4)];
    let o = 0;
    for (const p of this.parts) {
      const P = p.g.attributes.position.array, N = p.g.attributes.normal.array, c = P.length / 3;
      pos.set(P, o * 3); nor.set(N, o * 3);
      for (let i = 0; i < c; i++) {
        const x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2], ax = Math.abs(N[i * 3]), ay = Math.abs(N[i * 3 + 1]), az = Math.abs(N[i * 3 + 2]);
        uv[(o + i) * 2] = ax > ay && ax > az ? z : x; uv[(o + i) * 2 + 1] = ay >= ax && ay >= az ? z : y;
        const h = Math.min(1, Math.max(0, (y - FL) / 0.2)), k = this.ao ? (0.55 + 0.45 * h * (2 - h)) * (N[i * 3 + 1] < -0.5 ? 0.7 : 1) : 1, a = typeof p.a === 'function' ? p.a(x, y, z) : p.a;
        [p.n, p.d].forEach((q, s) => { const t = sets[s], j = (o + i) * 4; t[j] = q.r * k; t[j + 1] = q.g * k; t[j + 2] = q.b * k; t[j + 3] = a; });
      }
      o += c;
      p.g.dispose();
    }
    this.parts = [];
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setAttribute('color', new THREE.BufferAttribute(sets[0].slice(), 4));
    const m = new THREE.Mesh(g, material);
    m.userData.sets = sets;
    return m;
  }
}

// soft, a little dusty, never gold (docs/ART_BIBLE.md)
const C = {
  wood: '#9c6a48', woodDk: '#6b4534', woodLt: '#c29468', cream: '#efe3cf', paper: '#f6efe2', ink: '#2b2438', iron: '#4a4560', steel: '#8f8ba6', steelLt: '#bdb9cc',
  copper: '#c07a5a', rust: '#a8573f', leaf: '#4f8a66', leaf2: '#6da276', leafDk: '#356a52', soil: '#4c3930', clay: '#c4714f', teal: '#3f9c97', tealDk: '#22585c', rose: '#c46a72', plum: '#6d4a78', night: '#1d1a2c', card: '#c59a70', card2: '#b08158', tape: '#ead9bd',
};
const GLOW = { warm: '#ffc27a', amber: '#ff9d4a', cream: '#ffe2b4', teal: '#6ff5d6', cyan: '#7fdcff', pink: '#ff8fc4', violet: '#b79bff', red: '#ff6a4f', green: '#8dffb4' };

const fp = (room, name, i = 0) => { const p = PROPS.filter((q) => q.room === room && q.name === name && q.view !== '2d')[i]; return p && { x: X((p.x0 + p.x1) / 2), z: Z((p.y0 + p.y1) / 2), x0: X(p.x0), x1: X(p.x1), z0: Z(p.y0), z1: Z(p.y1), w: (p.x1 - p.x0) * S, d: (p.y1 - p.y0) * S }; };

// ---------- floors ----------
const HALL_C = { a: ['#7c6a7c', '#dccbb7'], b: ['#665668', '#cab4a0'], dot: ['#94808c', '#b0917f'], band: ['#4f4157', '#a98d7f'], line: ['#b59f9a', '#f4e8d4'] };

function hallFloor(t) {
  const y = HALL, P = 30, q = Math.SQRT1_2, r = rand(5);
  const rooms = Object.values(ROOMS), hidden = (x, z, m) => rooms.some((o) => x > o.x + m && x < o.x + o.w - m && z > o.y + m && z < o.y + o.h - m);
  // diamond tiles with a small dark key tile where four corners meet
  // nothing is laid where a runner covers it whole (runners(): the same rectangles, in floor px)
  const runs = [[50, UA - 30, 1750, UA + 30], [50, LA - 33, 1750, LA + 33], ...CORRIDORS.map((c) => [c - 21, UA + 35, c + 21, LA - 38])];
  const under = (x, z, m) => runs.some(([a, b, c, d]) => x - m > a + 5 && x + m < c - 5 && z - m > b && z + m < d);
  for (let j = 0, z = -20; z <= H + 20; j++, z += P / 2) for (let x = -20 + (j % 2) * (P / 2); x <= W + 20; x += P) {
    if (x < -14 || x > W + 14 || z < -14 || z > H + 14 || hidden(x, z, 14)) continue;
    const v = 0.93 + r() * 0.14, c = j % 2 ? HALL_C.a : HALL_C.b;
    if (!under(x, z, P / 2)) t.flat(X(x), y, Z(z), P * q * S - 0.009, P * q * S - 0.009, c, { ry: Math.PI / 4, k: v });
    if (j % 2 === 0 && !hidden(x + P / 2, z, 4) && !under(x + P / 2, z, 3)) t.flat(X(x + P / 2), y + 0.0006, Z(z), 0.042, 0.042, HALL_C.dot, { ry: Math.PI / 4 });
  }
  // a dark band and a pale inlaid line follow every wall, open at the doors
  const line = (x0, z0, x1, z1, w, c, dy) => t.flat(X((x0 + x1) / 2), y + dy, Z((z0 + z1) / 2), Math.max(Math.abs(x1 - x0), w) * S, Math.max(Math.abs(z1 - z0), w) * S, c);
  const frame = (x0, z0, x1, z1, s, gaps) => {
    for (const [off, w, c, dy] of [[5, 10, HALL_C.band, 0.0011], [12.5, 1.6, HALL_C.line, 0.0016]]) {
      const a = x0 - s * off, b = x1 + s * off, p = z0 - s * off, u = z1 + s * off, e = (w / 2);
      const seg = (f, from, to, list, horiz) => { let cur = from; for (const [g0, g1] of [...list, [to, to]]) { if (g0 > cur + 1) horiz ? line(cur, f, g0, f, w, c, dy) : line(f, cur, f, g0, w, c, dy); cur = Math.max(cur, g1); } };
      seg(p, a - e, b + e, gaps.n || [], true); seg(u, a - e, b + e, gaps.s || [], true); seg(a, p, u, gaps.w || [], false); seg(b, p, u, gaps.e || [], false);
    }
  };
  for (const [key, o] of Object.entries(ROOMS)) {
    const d = doorOf(key), g = [[d.x - DOOR_HALF, d.x + DOOR_HALF]], south = d.y !== o.y;
    frame(o.x - 1, o.y - 1, o.x + o.w + 1, o.y + o.h + 1, 1, { [south ? 's' : 'n']: g, w: key === 'lobby' ? [[474, 576]] : [], e: key === 'dock' ? [[462, 604]] : [] });
    // the threshold: a worn timber sill in the room's own colour with a pale edge
    const sy = south ? o.y + o.h + 6 : o.y - 6, L = LOOK[key];
    t.flat(X(d.x), y + 0.0014, Z(sy), 0.7, 0.13, [mix(L.dado, C.woodDk, 0.35), mix(L.paper, C.woodLt, 0.4)]);
    for (const s of [-1, 1]) t.flat(X(d.x), y + 0.002, Z(sy + s * 5.6), 0.7, 0.012, HALL_C.line);
  }
  frame(-11, -11, W + 11, H + 11, -1, { w: [[474, 576]], e: [[462, 604]] });
}

// A painted walkway arrow lying on the floor, pointing +x: a short shaft into a broad head, every corner rounded
// (visual round 9). About 0.2 m long, 0.15 m wide.
let arrowG = null;
function arrowGeo() {
  if (arrowG) return arrowG;
  const s = new THREE.Shape(), r = 0.012;
  const pts = [[-0.11, -0.024], [-0.005, -0.024], [-0.005, -0.072], [0.09, 0], [-0.005, 0.072], [-0.005, 0.024], [-0.11, 0.024]];
  // rounded polygon: cut each corner by r and bend through it
  const n = pts.length, P = pts.map(([x, y]) => new THREE.Vector2(x, y));
  for (let i = 0; i < n; i++) {
    const a = P[(i + n - 1) % n], b = P[i], c = P[(i + 1) % n];
    const ka = Math.min(r, a.distanceTo(b) / 2), kc = Math.min(r, c.distanceTo(b) / 2);
    const p0 = b.clone().add(a.clone().sub(b).setLength(ka)), p1 = b.clone().add(c.clone().sub(b).setLength(kc));
    if (i === 0) s.moveTo(p0.x, p0.y); else s.lineTo(p0.x, p0.y);
    s.quadraticCurveTo(b.x, b.y, p1.x, p1.y);
  }
  s.closePath();
  arrowG = new THREE.ShapeGeometry(s, 3).rotateX(-Math.PI / 2); // shape y becomes -z; the arrow lies face up
  return arrowG;
}
// The corridors' runners: quiet mulberry wool, tone on tone, so crew, tags and labels read against it. A few lane arrows
// are woven in (keep right: eastbound walks the south lane, southbound the west lane).
const RUN = { field: ['#93666f', '#d9b1a8'], edge: ['#634a5f', '#b08688'], pale: ['#b98f86', '#f3dfca'] };
function runners(t) {
  const slab = (w, d, r) => { const s = new THREE.Shape(), a = w / 2, b = d / 2; s.moveTo(-a + r, -b); s.lineTo(a - r, -b); s.quadraticCurveTo(a, -b, a, -b + r); s.lineTo(a, b - r); s.quadraticCurveTo(a, b, a - r, b); s.lineTo(-a + r, b); s.quadraticCurveTo(-a, b, -a, b - r); s.lineTo(-a, -b + r); s.quadraticCurveTo(-a, -b, -a + r, -b); return new THREE.ShapeGeometry(s, 4).rotateX(-Math.PI / 2); };
  const Y = HALL + 0.0026;
  const run = (x, y, w, d) => [[0, RUN.edge, 0.06], [0.07, RUN.pale, 0.04], [0.095, RUN.field, 0.03]].forEach(([cut, c, r], i) => t.add(slab(w - cut, d - cut, r), M(X(x), Y + i * 0.0007, Z(y)), c));
  run(W / 2, UA, 17.0, 0.6); run(W / 2, LA, 17.0, 0.66);
  for (const cx of CORRIDORS) run(cx, (UA + LA) / 2 - 1.5, 0.42, (LA - UA) * S - 0.73);
  const top = Y + 0.0022, arrow = (x, y, a) => t.add(arrowGeo(), M(X(x), top, Z(y), 0.8, 1, 0.8, 0, a, 0), RUN.pale);
  const lozenge = (x, y) => { t.flat(X(x), top, Z(y), 0.1, 0.1, RUN.pale, { ry: Math.PI / 4 }); t.flat(X(x), top + 0.0006, Z(y), 0.07, 0.07, RUN.edge, { ry: Math.PI / 4 }); };
  for (const ay of [UA, LA]) for (let i = 0, x = 90; x < W - 80; i++, x += 90) { if (i % 4 === 2) { arrow(x, ay + 15, 0); arrow(x, ay - 15, Math.PI); } else lozenge(x, ay); }
  for (const cx of CORRIDORS) for (const [k, y] of [468, 522, 576].entries()) { if (k % 2) { arrow(cx - 11, y, -Math.PI / 2); arrow(cx + 11, y, Math.PI / 2); } else lozenge(cx, y); }
}

function roomFloors(t) {
  const Y = FL + 0.0007;
  const checker = (key, size, a, b, inset = 9) => {
    const o = ROOMS[key], x0 = o.x + inset, z0 = o.y + inset, nx = Math.round((o.w - 2 * inset) / size), nz = Math.round((o.h - 2 * inset) / size), tw = (o.w - 2 * inset) / nx, td = (o.h - 2 * inset) / nz, r = rand(o.x + 7);
    for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) t.flat(X(x0 + (i + 0.5) * tw), Y, Z(z0 + (j + 0.5) * td), tw * S - 0.008, td * S - 0.008, (i + j) % 2 ? a : b, { k: 0.92 + r() * 0.16 });
  };
  const ring = (x, z, R, w, c, dy = 0) => t.add(once(`ring${R},${w}`, () => new THREE.RingGeometry(R - w, R, 44).rotateX(-Math.PI / 2)), M(X(x), Y + dy, Z(z)), c);
  const border = (key, off, w, c, dy = 0.0004) => { const o = ROOMS[key], a = o.x + off, b = o.x + o.w - off, p = o.y + off, u = o.y + o.h - off; for (const z of [p, u]) t.flat(X((a + b) / 2), Y + dy, Z(z), (b - a + w) * S, w * S, c); for (const x of [a, b]) t.flat(X(x), Y + dy, Z((p + u) / 2), w * S, (u - p) * S, c); };
  checker('engine', 36, ['#a9c0b0', '#dcebdf'], ['#73998a', '#a9cbb9']);
  border('engine', 17, 16, ['#3e5348', '#3d6b57']); border('engine', 27, 2.4, ['#d6cdb0', '#f4eed4'], 0.0008);
  checker('workbench', 40, ['#d0b6a6', '#f4dece'], ['#b08579', '#dfb3a1']);
  border('workbench', 17, 16, ['#6a4244', '#8d4a42']); border('workbench', 27, 2.4, ['#dfc2a6', '#fbeedc'], 0.0008);
  checker('switchboard', 30, ['#9cbfc2', '#c4dedd'], ['#5e93a0', '#8fbdc2']);
  border('switchboard', 15, 12, ['#3b5860', '#3f7e8b']); border('switchboard', 23, 2, ['#cedad3', '#f2f6ee'], 0.0008);
  checker('antenna', 34, ['#a59ab8', '#ddd4e8'], ['#867a9f', '#c0b4d3']);
  border('antenna', 17, 16, ['#50466a', '#8a7bab']); border('antenna', 27, 2.4, ['#cbb8e1', '#f1eafc'], 0.0008);
  // the dish stands in rings of its own waves
  for (const [R, w, c] of [[1.12, 0.05, ['#c8a1ef', '#a48fd0']], [0.94, 0.05, ['#ab8ae3', '#b3a0da']], [0.76, 0.05, ['#e097c9', '#d193c4']]]) ring(1530, 155, R, w, c, 0.0012);
  border('archive', 17, 14, ['#4c403c', '#6d4a38']); border('archive', 26, 2, ['#c8a079', '#efd3ae'], 0.0006);
  border('planning', 17, 14, ['#7d5243', '#a9674c']); border('planning', 26, 2, ['#ebcaa8', '#fff0dc'], 0.0006);
  border('dock', 15, 10, ['#715748', '#94694c']);
  border('pods', 15, 10, ['#574e41', '#77684a']);
  // the test chamber stands on a target
  t.disc(X(270), Y + 0.0006, Z(888), 0.98, ['#9b6451', '#c98363'], { seg: 56 });
  ring(270, 888, 0.98, 0.05, ['#edd5b6', '#fff3e0'], 0.0012); ring(270, 888, 0.8, 0.13, ['#579791', '#6fb9b1'], 0.0012); ring(270, 888, 0.56, 0.05, ['#edd5b6', '#fff3e0'], 0.0012);
  // three try-out pads round the chamber
  for (const [i, [px, pz]] of [[112, 824], [428, 824], [112, 908]].entries()) {
    const cx = X(px), cz = Z(pz + 4);
    ring(px, pz + 4, 0.37, 0.035, ['#edd5b6', '#fff3e0'], 0.0012); t.disc(cx, Y + 0.0006, cz, 0.335, [['#5c8f8a', '#7cc0b8'], ['#a2604f', '#d58c6e'], ['#6b6391', '#a79ccc']][i], { seg: 40 });
    ring(px, pz + 4, 0.27, 0.014, ['#edd5b6', '#fff3e0'], 0.0012);
  }
  // painted loading marks at the dock door
  { const x = 1724, d = (x0, z0, w, h, c, ry) => t.flat(X(x0), Y + 0.0006, Z(z0), w, h, c, { ry }); for (let z = 470; z < 600; z += 13) d(x, z, 0.3, 0.05, ['#e2ceb0', '#fff3df'], -0.6); }
}

// ---------- heroes ----------
function lantern(p, g, b, x, wallY) { // a paper lantern on an iron hook on the corridor side of a wall
  const px = X(x), z = Z(wallY - 4) + 0.05, y = 0.33;
  p.box(px, 0.405, z + 0.02, 0.012, 0.012, 0.06, C.iron, { r: 0 });
  g.lathe(px, y - 0.045, z + 0.045, [[0.018, 0], [0.041, 0.014], [0.05, 0.045], [0.041, 0.078], [0.018, 0.092]], GLOW.warm, { seg: 14, k: 1.35 });
  for (const yy of [y - 0.05, y + 0.044]) p.cyl(px, yy, z + 0.045, 0.021, 0.008, C.ink, { seg: 10 });
  b.halo(px, 0.3, z + 0.052, 0.2, 0.17, '#ffb46a', 0.5, { lo: 1 }); b.halo(px, 0.25, z + 0.004, 0.72, 0.34, '#ff9f5a', 0.22, { lo: 1 });
}
const parcel = (p, x, y, z, w, h, d, ry = 0, c = C.card) => { p.box(x, y + h / 2, z, w, h, d, c, { r: 0.01, ry }); p.box(x, y + h + 0.001, z, w * 0.99, 0.003, 0.03, C.tape, { ry, r: 0 }); };
function pot(p, x, y, z, s, c, kind, seed = 3) {
  const r = rand(seed);
  p.lathe(x, y, z, [[0, 0], [0.07 * s, 0], [0.095 * s, 0.12 * s], [0.105 * s, 0.125 * s], [0.105 * s, 0.145 * s], [0.088 * s, 0.145 * s], [0.08 * s, 0.125 * s], [0, 0.125 * s]], c, { seg: 14 });
  p.disc(x, y + 0.128 * s, z, 0.085 * s, C.soil, { seg: 14 });
  if (kind === 'cat') return;
  for (let i = 0; i < 11; i++) {
    const a = i * 2.4 + r(), L = (0.2 + r() * 0.16) * s, tilt = 0.25 + r() * 0.75;
    p.ball(x + Math.cos(a) * Math.sin(tilt) * L * 0.6, y + 0.13 * s + Math.cos(tilt) * L * 0.62, z + Math.sin(a) * Math.sin(tilt) * L * 0.6, [0.034 * s, L * 0.55, 0.012 * s], [C.leaf, C.leaf2, C.leafDk][i % 3], { seg: 6, ry: Math.PI / 2 - a, rx: tilt });
  }
}
function cat(p, x, y, z, s, c = '#d6a481') { // asleep, curled up
  p.ball(x, y + 0.036 * s, z, [0.1 * s, 0.05 * s, 0.078 * s], c, { seg: 18 });
  p.ball(x + 0.062 * s, y + 0.05 * s, z + 0.042 * s, [0.045 * s, 0.038 * s, 0.04 * s], c);
  for (const e of [-1, 1]) p.cyl(x + 0.062 * s + e * 0.024 * s, y + 0.078 * s, z + 0.036 * s, 0.014 * s, 0.026 * s, mix(c, '#8a5f50', 0.25), { top: 0.1, seg: 6 });
  p.tube([[x - 0.08 * s, y + 0.02 * s, z + 0.02 * s], [x - 0.06 * s, y + 0.022 * s, z + 0.075 * s], [x + 0.0 * s, y + 0.022 * s, z + 0.092 * s], [x + 0.045 * s, y + 0.024 * s, z + 0.086 * s]], 0.014 * s, mix(c, '#fff3e2', 0.35), { seg: 12 });
  for (const dx of [-0.03, 0, 0.03]) p.ball(x + dx * s, y + 0.078 * s, z - 0.012 * s, [0.007 * s, 0.01 * s, 0.045 * s], mix(c, '#8a5f50', 0.4), { seg: 8 });
}
const mug = (p, x, y, z, c) => { p.cyl(x, y, z, 0.019, 0.034, c, { top: 1.05, seg: 12 }); p.disc(x, y + 0.0345, z, 0.016, '#4a2d22', { seg: 10 }); p.torus(x + 0.022, y + 0.018, z, 0.01, 0.003, c, { rx: 0, seg: 8 }); };

function archive(p, g, b) {
  // shelf lights: a warm strip under every bookcase's cornice, and its light on the spines
  for (const x of [137.5, 270, 402.5]) {
    b.halo(X(x), 1.12, Z(108), 0.62, 0.34, '#ffc27a', 0.55); p.box(X(x), 1.335, Z(107), 1.06, 0.028, 0.05, C.woodDk); g.box(X(x), 1.318, Z(108), 0.98, 0.01, 0.022, GLOW.warm, { r: 0, k: 1.9 });
  }
  // books piled on top, a trunk, a model ship's hull of a box: a silhouette over the back wall
  const r = rand(12), cols = ['#667eb7', '#ba6858', '#d7c19c', '#5b7c84', '#976c8d', '#6f8f63'];
  for (const [x, n] of [[98, 4], [168, 6], [232, 3], [312, 5], [372, 7], [440, 4]]) { let y = 1.372; for (let i = 0; i < n; i++) { const h = 0.026 + r() * 0.022; p.box(X(x) + (r() - 0.5) * 0.02, y + h / 2, Z(86), 0.17 + r() * 0.06, h, 0.13, cols[(i + n) % 6], { r: 0.006, ry: (r() - 0.5) * 0.5 }); y += h; } }
  // the globe on the low case, lit from inside (it turns: live(), below)
  const f = fp('archive', 'low bookcase'), gx = f.x + 0.12, y0 = 0.86;
  p.lathe(gx, y0, f.z, [[0, 0], [0.12, 0], [0.12, 0.014], [0.05, 0.03], [0.022, 0.06], [0.022, 0.075], [0, 0.075]], C.woodDk);
  p.add(new THREE.TorusGeometry(0.235, 0.011, 8, 30, Math.PI * 1.15), M(gx, y0 + 0.3, f.z, 1, 1, 1, 0, 0, -Math.PI * 0.62), C.copper);
  p.box(f.x - 0.27, y0 + 0.02, f.z + 0.02, 0.2, 0.035, 0.15, '#ba6858', { ry: 0.2 }); p.box(f.x - 0.27, y0 + 0.052, f.z + 0.02, 0.17, 0.028, 0.13, C.cream, { ry: -0.1 });
  mug(p, f.x - 0.13, y0, f.z + 0.09, '#667eb7');
  // slippers by the armchair, a book left open on its arm
  for (const [dx, a] of [[0, 0.3], [0.085, 0.1]]) { p.ball(X(136) + dx, FL + 0.016, Z(270) + dx * 0.2, [0.028, 0.018, 0.055], '#ba6858', { ry: a }); p.ball(X(136) + dx, FL + 0.026, Z(270) + dx * 0.2 + 0.012, [0.02, 0.012, 0.03], '#efe3cf', { ry: a }); }
}

function radio(p, g, b) {
  b.halo(X(1530), 0.72, Z(57), 0.95, 0.3, GLOW.violet, 0.45); b.halo(X(1530), FL + 0.012, Z(155), 0.75, 0.75, GLOW.violet, 0.5, { rx: -Math.PI / 2 });
  // the dish pad glows, two racks of tape reels and meters stand against the back wall
  g.torus(X(1530), FL + 0.03, Z(155), 0.345, 0.011, GLOW.violet, { k: 1.7, seg: 48 });
  for (const [i, hue] of [[0, GLOW.pink], [1, GLOW.cyan]]) {
    const q = fp('antenna', 'console', i + 2) || fp('antenna', 'console', i), x = X(i ? 1675 : 1385), z = Z(71); void q;
    p.box(x, FL + 0.5, z, 0.62, 1.0, 0.16, ['#6f6484', '#a89bbd'], { r: 0.03 }); p.box(x, FL + 0.5, z + 0.075, 0.56, 0.93, 0.03, ['#4d4460', '#6e6283'], { r: 0.012 });
    for (const s of [-1, 1]) {
      const cx = x + s * 0.13, cy = FL + 0.78;
      p.cyl(cx, cy, z + 0.1, 0.112, 0.022, '#d9cfe8', { rx: Math.PI / 2, mid: 1, seg: 26 }); p.cyl(cx, cy, z + 0.114, 0.094, 0.006, '#6b4f43', { rx: Math.PI / 2, mid: 1, seg: 26 }); p.cyl(cx, cy, z + 0.12, 0.035, 0.012, '#d9cfe8', { rx: Math.PI / 2, mid: 1 });
      for (let k = 0; k < 3; k++) p.box(cx, cy, z + 0.119, 0.19, 0.014, 0.006, '#d9cfe8', { r: 0, rz: (k * Math.PI) / 3 + 0.3 });
    }
    for (const s of [-1, 0, 1]) { g.box(x + s * 0.16, FL + 0.585, z + 0.094, 0.115, 0.05, 0.004, hue, { r: 0, k: 1.1 }); p.box(x + s * 0.16 + 0.012, FL + 0.578, z + 0.098, 0.004, 0.04, 0.003, C.ink, { r: 0, rz: -0.5 + s * 0.4 }); }
  }
  // a hanging sign of a wave over the back wall would need a ceiling: instead a neon wave stands on it
  const pts = []; for (let i = 0; i <= 40; i++) { const u = i / 40; pts.push([X(1452 + u * 156), 0.72 + Math.sin(u * Math.PI * 6) * 0.13 * Math.sin(u * Math.PI), Z(56)]); }
  g.tube(pts, 0.011, GLOW.violet, { seg: 90, k: 1.8 });
  for (const x of [1452, 1608]) p.cyl(X(x), 0.44, Z(56), 0.009, 0.28, C.iron, { seg: 8 });
}

function switchboard(p, g) {
  // the wall of patch cords: a header beam between the two boards, over the door, and cables swagged under it
  const z = Z(452), x0 = 1190, x1 = 1330, cols = ['#d66e62', '#e5b181', '#6ab7ad', '#e9dcc4', '#907ec5', '#d78ea5'];
  p.box(X(1260), 1.2, z, 1.5, 0.09, 0.1, C.woodDk, { r: 0.02 }); p.box(X(1260), 1.2, z + 0.052, 1.38, 0.05, 0.006, '#3b565f', { r: 0 });
  for (let i = 0; i < 14; i++) g.ball(X(1200 + i * 9.2), 1.2, z + 0.058, 0.0115, i % 4 === 1 ? GLOW.amber : i % 3 ? GLOW.cream : GLOW.cyan, { k: 1.7, seg: 8 });
  cols.forEach((c, i) => { const a = X(x0 - 48 + i * 11), e = X(x1 + 48 - i * 9), dip = 1.13 - 0.03 - i * 0.022, zz = z + 0.03 + i * 0.012; p.tube([[a, 1.0, zz + 0.05], [a + 0.05, 1.12, zz + 0.02], [X(1225), dip - 0.02, zz], [X(1260), dip - 0.04, zz], [X(1295), dip - 0.02, zz], [e - 0.05, 1.12, zz + 0.02], [e, 1.0, zz + 0.05]], 0.0095, c, { seg: 26, rad: 5 }); });
  // a big bell-shaped lamp says a call is in; coils hang on the east wall
  for (const [y, c] of [[505, '#d66e62'], [535, '#6ab7ad'], [562, '#e5b181']]) for (let k = 0; k < 3; k++) p.torus(X(1400) - k * 0.008, 0.3 - k * 0.012, Z(y), 0.07, 0.009, c, { rx: 0, ry: Math.PI / 2, seg: 20 });
}

function dock(p, g) {
  // the dial scale in place of the west crate: a round face on a column, a parcel on its plate
  const f = fp('dock', 'crates');
  p.box(f.x, FL + 0.025, f.z + 0.02, 0.32, 0.05, 0.24, '#8a5f4c', { r: 0.02 }); p.box(f.x, FL + 0.06, f.z + 0.03, 0.29, 0.018, 0.2, C.steelLt, { r: 0.008 });
  p.box(f.x, FL + 0.3, f.z - 0.09, 0.07, 0.5, 0.05, '#8a5f4c', { r: 0.02 });
  p.cyl(f.x, FL + 0.62, f.z - 0.08, 0.17, 0.07, '#ab6349', { rx: Math.PI / 2, mid: 1, seg: 32 }); g.disc(f.x, FL + 0.62, f.z - 0.043, 0.143, '#fae6c8', { rx: 0, k: 0.92 });
  for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2; p.box(f.x + Math.sin(a) * 0.12, FL + 0.62 + Math.cos(a) * 0.12, f.z - 0.04, 0.006, i % 3 ? 0.016 : 0.03, 0.003, C.ink, { r: 0, rz: -a }); }
  p.box(f.x + 0.03, FL + 0.645, f.z - 0.036, 0.009, 0.11, 0.004, '#c8503b', { r: 0, rz: -0.85 }); p.cyl(f.x, FL + 0.62, f.z - 0.036, 0.013, 0.012, C.ink, { rx: Math.PI / 2, mid: 1, seg: 10 });
  parcel(p, f.x, FL + 0.07, f.z + 0.04, 0.2, 0.13, 0.15, 0.15, C.card2);
}

function lab(p, g, b, glass) {
  // the test chamber: a glass drum on a heavy base, a rubber duck on trial inside, a scanning ring (live(), below)
  const x = X(270), z = Z(888), y = FL;
  p.lathe(x, y, z, [[0, 0], [0.4, 0], [0.41, 0.02], [0.41, 0.07], [0.36, 0.1], [0.35, 0.13], [0, 0.13]], '#4b7c7c', { seg: 44 });
  g.torus(x, y + 0.108, z, 0.362, 0.012, GLOW.teal, { k: 1.6, seg: 48 });
  p.lathe(x, y + 0.13, z, [[0, 0], [0.15, 0], [0.14, 0.05], [0, 0.05]], C.cream, { seg: 28 });
  p.lathe(x, y + 0.9, z, [[0, 0], [0.35, 0], [0.38, 0.03], [0.36, 0.08], [0.2, 0.13], [0.06, 0.15], [0, 0.15]], '#4b7c7c', { seg: 44 });
  g.torus(x, y + 0.905, z, 0.33, 0.012, GLOW.teal, { k: 1.6, seg: 48 });
  p.cyl(x, y + 1.05, z, 0.035, 0.05, C.copper); g.ball(x, y + 1.13, z, 0.042, GLOW.red, { k: 1.5 });
  for (let i = 0; i < 4; i++) { const a = Math.PI / 4 + (i * Math.PI) / 2; p.cyl(x + Math.cos(a) * 0.345, y + 0.12, z + Math.sin(a) * 0.345, 0.014, 0.8, C.copper, { seg: 10 }); }
  glass.cyl(x, y + 0.13, z, 0.335, 0.78, '#a3eadc', { open: true, seg: 48 });
  // the duck (coral, gold is not for props)
  const d = y + 0.18, dk = '#ec8e62';
  p.ball(x, d + 0.075, z, [0.12, 0.08, 0.095], dk, { seg: 22 }); p.ball(x + 0.07, d + 0.19, z + 0.015, 0.066, dk, { seg: 20 }); p.ball(x + 0.135, d + 0.182, z + 0.03, [0.034, 0.014, 0.03], '#c4533b'); p.ball(x - 0.11, d + 0.11, z, [0.045, 0.03, 0.035], dk, { rz: -0.6 });
  p.ball(x + 0.105, d + 0.212, z + 0.056, 0.0115, C.night, { seg: 8 }); p.ball(x + 0.0, d + 0.088, z + 0.085, [0.07, 0.045, 0.022], mix(dk, '#fad5bb', 0.3));
  // the bench in front of it: walnut top, teal drawers, flasks, a laptop, a microscope, a mug and a stack of notes
  const f = fp('planning', 'lab bench'), bx = f.x, bz = Z(966), bw = 1.44, bd = 0.6, top = FL + 0.42;
  p.box(bx, FL + 0.2, bz, bw - 0.12, 0.38, bd - 0.1, '#975f4f', { r: 0.02 }); p.box(bx, top, bz, bw, 0.045, bd, '#e5ccae', { r: 0.018 });
  for (let i = 0; i < 4; i++) for (const yy of [0.12, 0.29]) { const dx = bx - 0.48 + i * 0.32; p.box(dx, FL + yy, bz + bd / 2 - 0.045, 0.29, 0.145, 0.02, i % 2 ? '#5b9690' : '#d7926f', { r: 0.009 }); p.box(dx, FL + yy + 0.03, bz + bd / 2 - 0.03, 0.09, 0.012, 0.014, C.cream, { r: 0 }); }
  const t = top + 0.022, flask = (fx, fz, c, s) => { g.lathe(fx, t + 0.004, fz, [[0, 0], [0.036 * s, 0], [0.04 * s, 0.02 * s], [0.016 * s, 0.062 * s], [0, 0.062 * s]], c, { seg: 14, k: 0.95 }); glass.lathe(fx, t, fz, [[0.042 * s, 0], [0.046 * s, 0.022 * s], [0.018 * s, 0.075 * s], [0.018 * s, 0.11 * s], [0.024 * s, 0.114 * s]], '#e8fff8', { seg: 14 }); };
  flask(bx - 0.6, bz - 0.14, GLOW.teal, 1.2); flask(bx - 0.48, bz - 0.19, GLOW.pink, 1); flask(bx - 0.58, bz + 0.0, GLOW.amber, 0.9);
  p.box(bx - 0.2, t + 0.008, bz + 0.06, 0.24, 0.012, 0.16, C.iron, { r: 0 }); p.box(bx - 0.2, t + 0.085, bz - 0.035, 0.24, 0.15, 0.012, C.iron, { r: 0, rx: -0.25 }); g.face(bx - 0.2, t + 0.086, bz - 0.027, 0.215, 0.125, '#78e3d3', { rx: -0.25, k: 0.75 });
  for (let i = 0; i < 5; i++) p.box(bx - 0.235 - (i % 2) * 0.02, t + 0.125 - i * 0.02, bz - 0.0375 + 0.0215 - i * 0.004, 0.09 + ((i * 7) % 3) * 0.03, 0.006, 0.002, '#386461', { r: 0, rx: -0.25 });
  { const mx = bx + 0.2, mz = bz - 0.02; p.box(mx, t + 0.012, mz, 0.1, 0.024, 0.13, C.iron, { r: 0.008 }); p.tube([[mx, t + 0.02, mz - 0.045], [mx, t + 0.12, mz - 0.06], [mx, t + 0.17, mz - 0.01]], 0.013, C.cream, { seg: 10 }); p.cyl(mx, t + 0.135, mz + 0.01, 0.018, 0.11, C.steel, { rx: 0.35, mid: 1 }); p.cyl(mx, t + 0.055, mz + 0.02, 0.032, 0.008, C.steelLt); }
  for (let i = 0; i < 5; i++) p.box(bx + 0.42 + (i % 2) * 0.006, t + 0.004 + i * 0.006, bz - 0.06, 0.15, 0.006, 0.19, i % 2 ? C.paper : '#eeccae', { r: 0, ry: 0.1 * i - 0.2 });
  mug(p, bx + 0.6, t, bz + 0.12, '#5b9690'); p.box(bx + 0.34, t + 0.007, bz + 0.15, 0.16, 0.012, 0.018, '#d66e62', { r: 0, ry: 0.5 });
  // a rack of test tubes and a clipboard
  p.box(bx + 0.06, t + 0.035, bz - 0.2, 0.26, 0.012, 0.05, C.woodLt, { r: 0 }); for (let i = 0; i < 6; i++) g.cyl(bx - 0.04 + i * 0.04, t + 0.012, bz - 0.2, 0.0115, 0.05 + (i % 3) * 0.012, [GLOW.teal, GLOW.amber, GLOW.pink][i % 3], { seg: 8, k: 0.95 });
  b.cyl(x, y + 0.13, z, 0.3, 0.76, '#5fe8cf', { open: true, seg: 32, k: 0.4, a: (vx, vy) => (vy < y + 0.2 ? 0.9 : 0.15) });
}

function assembly(p, g, b) {
  // each belt gets an inspection arch: a rounded gate with a glowing curtain the parcels ride through
  for (const [x, s] of [[700, 1], [1100, -1]]) {
    const cx = X(x), z = Z(800), w = 0.72;
    for (const e of [-1, 1]) p.box(cx, FL + 0.36, z + e * w / 2, 0.15, 0.72, 0.08, '#99564f', { r: 0.03 });
    p.box(cx, FL + 0.76, z, 0.19, 0.17, w + 0.13, '#c66355', { r: 0.055 });
    p.box(cx, FL + 0.76, z + w / 2 + 0.067, 0.13, 0.07, 0.008, '#3a1c22', { r: 0 }); g.box(cx, FL + 0.76, z + w / 2 + 0.073, 0.1, 0.035, 0.004, GLOW.cyan, { r: 0, k: 1.2 });
    g.box(cx, FL + 0.667, z, 0.09, 0.012, w - 0.1, GLOW.cyan, { r: 0, k: 1.9 });
    b.halo(cx, FL + 0.56, z, 0.34, 0.3, '#7fdcff', 0.8, { ry: Math.PI / 2 }); b.halo(cx, FL + 0.88, z + s * 0.12, 0.16, 0.16, GLOW.amber, 0.7);
    g.ball(cx, FL + 0.88, z + s * 0.12, 0.035, GLOW.amber, { k: 1.8 }); p.cyl(cx, FL + 0.84, z + s * 0.12, 0.045, 0.02, C.iron);
  }
}

function engine(p, g, b) {
  // the firebox: a round iron door on the south face of the block, its grate glowing, gauges over it, and a stack
  const f = fp('engine', 'engine block'), z = f.z1 + 0.005, x = f.x - 0.05;
  p.box(x, FL + 0.26, z - 0.07, 0.56, 0.52, 0.16, '#456d5c', { r: 0.05 });
  p.cyl(x, FL + 0.24, z + 0.02, 0.185, 0.05, '#1c2a2a', { rx: Math.PI / 2, mid: 1, seg: 36 }); p.torus(x, FL + 0.24, z + 0.045, 0.172, 0.018, C.copper, { rx: 0, seg: 36 });
  g.disc(x, FL + 0.24, z + 0.047, 0.152, '#fa803a', { rx: 0, k: 1.9 }); g.disc(x, FL + 0.215, z + 0.0485, 0.1, '#facf7f', { rx: 0, k: 1.9 });
  b.halo(x, FL + 0.24, z + 0.12, 0.5, 0.42, '#ff8a3c', 0.75); b.halo(x, FL + 0.012, z + 0.32, 0.55, 0.42, '#ff8a3c', 0.8, { rx: -Math.PI / 2 });
  for (let i = -3; i <= 3; i++) { const h = Math.sqrt(0.152 ** 2 - (i * 0.042) ** 2) * 2; p.box(x + i * 0.042, FL + 0.24, z + 0.053, 0.011, h, 0.008, '#1c1a1e', { r: 0 }); }
  for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2; p.ball(x + Math.cos(a) * 0.205, FL + 0.24 + Math.sin(a) * 0.205, z + 0.018, 0.0105, C.copper, { seg: 8 }); }
  [[-0.33, 0.62, 0.075, 0.7], [0.32, 0.56, 0.09, -0.5], [0.5, 0.36, 0.06, 1.4]].forEach(([dx, dy, r, a]) => {
    p.cyl(x + dx, FL + dy, z - 0.02, r, 0.05, C.copper, { rx: Math.PI / 2, mid: 1, seg: 26 }); g.disc(x + dx, FL + dy, z + 0.0065, r * 0.84, '#fae4c1', { rx: 0, k: 1.0, seg: 26 });
    p.box(x + dx + Math.sin(a) * r * 0.3, FL + dy + Math.cos(a) * r * 0.3, z + 0.009, 0.006, r * 0.75, 0.003, '#c8503b', { r: 0, rz: -a });
    for (let i = -3; i <= 3; i++) p.box(x + dx + Math.sin(i * 0.7) * r * 0.66, FL + dy + Math.cos(i * 0.7) * r * 0.66, z + 0.008, 0.004, r * 0.2, 0.002, C.ink, { r: 0, rz: -i * 0.7 });
    p.tube([[x + dx, FL + dy, z - 0.04], [x + dx * 0.8, FL + dy + 0.02, z - 0.09], [x + dx * 0.6, FL + dy, z - 0.16]], 0.012, C.copper, { seg: 8 });
  });
  // the stack at the back corner of the block
  const sx = f.x0 + 0.16, sz = f.z0 + 0.14;
  p.lathe(sx, FL + 0.6, sz, [[0.1, 0], [0.085, 0.06], [0.085, 0.7], [0.12, 0.74], [0.12, 0.79], [0.09, 0.82], [0.07, 0.82], [0.07, 0.6]], '#4e856d', { seg: 24 });
  for (const h of [0.12, 0.42]) p.torus(sx, FL + 0.6 + h, sz, 0.09, 0.011, C.copper, { seg: 24 });
  // a coal scuttle and a shovel in front, a mug on the block
  p.lathe(X(1346), FL, Z(812), [[0, 0], [0.05, 0], [0.075, 0.1], [0.066, 0.1], [0, 0.075]], C.iron, { seg: 16 });
}

function office(p) { // the three tall windows: posts, glazing bars, and drapes drawn back on a rail
  const z = Z(ROOMS.office.y + 10);
  for (const wx of [700, 900, 1100]) {
    const x = X(wx);
    for (const s of [-1, 1]) {
      p.box(x + s * 0.755, 0.835, z, 0.045, 0.62, 0.06, ['#c9b9ac', '#fbf3e6'], { r: 0.012 });
      for (let i = 0; i < 4; i++) { const q = i / 3; p.cyl(x + s * (0.72 - i * 0.05), 0.575, z + 0.042, 0.034 - q * 0.005, 0.55 , i % 2 ? '#a9606c' : '#b9707a', { seg: 9, top: 0.94 }); }
      p.torus(x + s * 0.645, 0.76, z + 0.045, 0.082, 0.011, C.woodLt, { rx: Math.PI / 2, seg: 14 });
      p.ball(x + s * 0.83, 1.145, z + 0.045, 0.026, C.woodDk, { seg: 10 });
    }
    p.box(x, 0.835, z + 0.014, 0.018, 0.52, 0.016, ['#c9b9ac', '#fbf3e6'], { r: 0 }); p.box(x, 0.94, z + 0.014, 1.48, 0.016, 0.016, ['#c9b9ac', '#fbf3e6'], { r: 0 });
    p.cyl(x, 1.145, z + 0.045, 0.012, 1.66, C.woodDk, { mid: 1, rz: Math.PI / 2, seg: 8 });
  }
}

function corks(p) { // what the lab has pinned up: plans, photos, a red thread; the crew's green and pink notes land over it
  const z = Z(ROOMS.planning.y + 16.1), r = rand(31), pins = [];
  for (const [i, wx] of [[0, 150], [1, 390]]) {
    const at = [[-0.55, 0.98, 0.3, 0.22, 0], [-0.12, 1.0, 0.24, 0.17, 1], [0.24, 0.98, 0.2, 0.24, 2], [0.56, 0.99, 0.24, 0.18, 0], [-0.6, 0.62, 0.17, 0.21, 2], [-0.28, 0.6, 0.22, 0.16, 1], [0.1, 0.63, 0.26, 0.2, 0], [0.5, 0.62, 0.19, 0.2, 2]];
    for (const [dx, y, w, h, k] of i ? at.map((q) => [-q[0], q[1], q[2], q[3], (q[4] + 1) % 3]) : at) {
      const x = X(wx) + dx, a = (r() - 0.5) * 0.16;
      p.box(x, y, z, w, h, 0.004, ['#5f86b4', '#f1e6d2', '#e9c9b2'][k], { r: 0, rz: a });
      const c = ['#d9e6f2', '#8a7688', '#7d5f6a'][k];
      if (k === 0) { p.torus(x - w * 0.18, y, z + 0.004, h * 0.26, 0.004, c, { rx: 0, seg: 16 }); for (let j = 0; j < 3; j++) p.box(x + w * 0.22, y + (j - 1) * h * 0.22, z + 0.003, w * 0.3, 0.007, 0.002, c, { r: 0, rz: a }); }
      if (k === 1) for (let j = 0; j < 4; j++) p.box(x - w * 0.05 * (j % 2), y + (1.5 - j) * h * 0.2, z + 0.003, w * (0.7 - (j % 3) * 0.12), 0.009, 0.002, c, { r: 0, rz: a });
      if (k === 2) { p.box(x, y + h * 0.06, z + 0.003, w * 0.84, h * 0.66, 0.002, '#4b7c7c', { r: 0, rz: a }); p.ball(x, y - h * 0.02, z + 0.004, [w * 0.2, h * 0.17, 0.003], '#ec8e62', { seg: 12 }); p.ball(x + w * 0.1, y + h * 0.15, z + 0.005, [w * 0.11, w * 0.11, 0.003], '#ec8e62', { seg: 10 }); }
      p.box(x, y + h / 2 - 0.018, z + 0.008, 0.017, 0.017, 0.012, '#c8503b', { r: 0 }); pins.push([x, y + h / 2 - 0.018, z + 0.01, i]);
    }
  }
  for (const i of [0, 1]) { const q = pins.filter((v) => v[3] === i), o = [0, 5, 2, 7]; for (let j = 0; j < 3; j++) p.tube([q[o[j]].slice(0, 3), [(q[o[j]][0] + q[o[j + 1]][0]) / 2, (q[o[j]][1] + q[o[j + 1]][1]) / 2 - 0.03, z + 0.012], q[o[j + 1]].slice(0, 3)], 0.004, '#c8503b', { seg: 6, rad: 4 }); }
}

function pods(p, g) { // a string of bulbs swags along the back wall
  const z = Z(436), y0 = 0.6;
  for (const [a, e, n] of [[430, 690, 4], [770, 1030, 4]]) {
    for (let i = 0; i <= n; i++) { const x = a + ((e - a) * i) / n; p.cyl(X(x), 0.44, z, 0.007, y0 - 0.43, C.iron, { seg: 6 }); }
    for (let i = 0; i < n; i++) {
      const x0 = a + ((e - a) * i) / n, x1 = a + ((e - a) * (i + 1)) / n, at = (u) => [X(x0 + (x1 - x0) * u), y0 - Math.sin(u * Math.PI) * 0.09, z];
      p.tube([at(0), at(0.25), at(0.5), at(0.75), at(1)], 0.0035, C.ink, { seg: 8, rad: 3 });
      for (let k = 0; k < 4; k++) { const q = at((k + 0.5) / 4); g.ball(q[0], q[1] - 0.02, q[2], [0.0135, 0.018, 0.0135], [GLOW.amber, GLOW.cream, GLOW.pink, GLOW.cyan][(k + i) % 4], { k: 1.8, seg: 6 }); }
    }
  }
}

// ---------- the four alcoves ----------
function alcoves(p, g, b) {
  { // between Archive and Office: a drinks machine humming in the dark, a bench under a plant, a cat in the other pot
    const x = X(556), z = Z(48);
    p.box(x, HALL + 0.5, z, 0.5, 1.0, 0.34, '#3e769d', { r: 0.045 }); p.box(x, HALL + 0.93, z + 0.172, 0.42, 0.1, 0.008, '#e9f2f4', { r: 0 }); g.box(x, HALL + 0.93, z + 0.177, 0.4, 0.085, 0.004, '#dff4ff', { r: 0, k: 1.15 });
    g.box(x - 0.055, HALL + 0.58, z + 0.171, 0.32, 0.54, 0.006, '#a3d8f6', { r: 0, k: 1.1 });
    const cs = ['#d66e62', '#e5b181', '#6ab7ad', '#907ec5', '#f1e4cc'];
    for (let r = 0; r < 4; r++) { p.box(x - 0.055, HALL + 0.345 + r * 0.13, z + 0.18, 0.32, 0.01, 0.012, '#41607a', { r: 0 }); for (let i = 0; i < 6; i++) p.cyl(x - 0.185 + i * 0.052, HALL + 0.35 + r * 0.13, z + 0.182, 0.018, 0.078, cs[(i + r * 2) % 5], { seg: 10 }); }
    p.box(x + 0.17, HALL + 0.6, z + 0.172, 0.08, 0.3, 0.01, '#41607a', { r: 0 }); for (let i = 0; i < 5; i++) g.box(x + 0.17, HALL + 0.7 - i * 0.05, z + 0.179, 0.045, 0.02, 0.004, i ? GLOW.cream : GLOW.red, { r: 0, k: 1.2 });
    p.box(x - 0.02, HALL + 0.17, z + 0.172, 0.36, 0.13, 0.01, '#3b5266', { r: 0 });
    b.halo(x, HALL + 0.6, z + 0.2, 0.42, 0.62, '#8fd8ff', 0.4); b.halo(x, HALL + 0.012, z + 0.36, 0.5, 0.4, '#8fd8ff', 0.7, { rx: -Math.PI / 2 });
    bench(p, X(512), Z(212), Math.PI / 2, '#667eb7'); pot(p, X(512), HALL, Z(292), 1.25, C.clay, 'leaf', 21); pot(p, X(596), HALL, Z(76), 1.05, '#667eb7', 'leaf', 8);
    const px = X(560), pz = Z(276); pot(p, px, HALL, pz, 1.5, '#d7a481', 'cat'); cat(p, px, HALL + 0.18, pz, 1.12);
  }
  { // between Office and Radio Room: a jukebox and a pair of stools
    const x = X(1244), z = Z(50), w = 0.5;
    p.box(x, HALL + 0.32, z, w, 0.64, 0.32, '#8c525f', { r: 0.03 }); p.cyl(x, HALL + 0.64, z, w / 2, 0.32, '#8c525f', { rx: Math.PI / 2, mid: 1, seg: 36 });
    p.box(x, HALL + 0.05, z + 0.01, w + 0.04, 0.1, 0.34, '#4c2534', { r: 0.02 });
    const arch = (R, yb) => { const q = [[x - R, HALL + yb, z + 0.168]]; for (let i = 0; i <= 14; i++) { const a = Math.PI - (i / 14) * Math.PI; q.push([x + Math.cos(a) * R, HALL + 0.64 + Math.sin(a) * R, z + 0.168]); } q.push([x + R, HALL + yb, z + 0.168]); return q; };
    g.tube(arch(0.222, 0.14), 0.013, GLOW.amber, { seg: 60, k: 1.7 }); g.tube(arch(0.186, 0.14), 0.011, GLOW.pink, { seg: 60, k: 1.7 }); g.tube(arch(0.153, 0.44), 0.009, GLOW.cyan, { seg: 60, k: 1.6 });
    p.disc(x, HALL + 0.65, z + 0.163, 0.13, '#2a1524', { rx: 0 }); p.cyl(x, HALL + 0.67, z + 0.166, 0.085, 0.008, C.night, { rx: Math.PI / 2, mid: 1, seg: 28 }); p.cyl(x, HALL + 0.67, z + 0.172, 0.03, 0.006, '#d66e62', { rx: Math.PI / 2, mid: 1 });
    p.box(x, HALL + 0.25, z + 0.162, 0.28, 0.24, 0.01, '#3a1c2c', { r: 0 }); for (let i = 0; i < 6; i++) p.box(x - 0.1 + i * 0.04, HALL + 0.25, z + 0.169, 0.01, 0.21, 0.006, C.copper, { r: 0 }); for (let i = 0; i < 7; i++) g.box(x - 0.096 + i * 0.032, HALL + 0.42, z + 0.17, 0.02, 0.022, 0.005, i % 2 ? GLOW.cream : GLOW.cyan, { r: 0, k: 1.1 });
    b.halo(x, HALL + 0.6, z + 0.19, 0.46, 0.6, '#ff9a86', 0.45); b.halo(x, HALL + 0.012, z + 0.38, 0.5, 0.42, '#ffa890', 0.7, { rx: -Math.PI / 2 });
    bench(p, X(1202), Z(236), Math.PI / 2, '#ba6170'); pot(p, X(1202), HALL, Z(306), 1.2, ['#857a9c', '#a497b8'], 'leaf', 33); pot(p, X(1286), HALL, Z(58), 1.1, C.clay, 'leaf', 40);
  }
  { // between Test Lab and Assembly Line: a coffee cart under a striped awning, two stools
    const x = X(555), z = Z(836), cw = 0.62, cd = 0.4;
    p.box(x, HALL + 0.3, z, cw, 0.36, cd, '#975f4f', { r: 0.03 }); p.box(x, HALL + 0.49, z, cw + 0.06, 0.035, cd + 0.06, '#e5ccae', { r: 0.014 });
    for (let i = 0; i < 5; i++) p.box(x - 0.24 + i * 0.12, HALL + 0.3, z + cd / 2 + 0.003, 0.105, 0.28, 0.01, i % 2 ? '#ab634e' : '#ba6f58', { r: 0 });
    for (const e of [-1, 1]) { p.cyl(x + e * 0.2, HALL + 0.09, z + cd / 2 + 0.03, 0.09, 0.025, C.iron, { rx: Math.PI / 2, mid: 1, seg: 24 }); p.cyl(x + e * 0.2, HALL + 0.09, z + cd / 2 + 0.045, 0.03, 0.012, C.copper, { rx: Math.PI / 2, mid: 1 }); for (const s of [-1, 1]) p.cyl(x + e * (cw / 2 - 0.01), HALL + 0.5, z + s * (cd / 2 - 0.02), 0.011, 0.58, C.woodDk, { seg: 8 }); }
    for (let i = 0; i < 8; i++) { const sx = x - 0.35 + 0.05 + i * 0.0857; p.box(sx, HALL + 1.1, z - 0.13, 0.086, 0.02, 0.3, i % 2 ? '#f3e6d0' : '#c66355', { r: 0, rx: -0.3 }); p.box(sx, HALL + 1.1, z + 0.13, 0.086, 0.02, 0.3, i % 2 ? '#f3e6d0' : '#c66355', { r: 0, rx: 0.3 }); p.ball(sx, HALL + 1.05, z + 0.275, [0.042, 0.035, 0.008], i % 2 ? '#f3e6d0' : '#c66355', { seg: 10 }); }
    g.ball(x, HALL + 0.96, z + 0.02, 0.034, GLOW.warm, { k: 2 }); p.box(x - 0.13, HALL + 0.6, z - 0.03, 0.2, 0.19, 0.18, C.steelLt, { r: 0.03 }); p.box(x - 0.13, HALL + 0.66, z + 0.064, 0.15, 0.03, 0.01, C.ink, { r: 0 }); g.ball(x - 0.17, HALL + 0.66, z + 0.071, 0.007, GLOW.red, { k: 1.8, seg: 6 });
    for (let i = 0; i < 4; i++) mug(p, x + 0.07 + (i % 2) * 0.055, HALL + 0.508 + (i > 1 ? 0.035 : 0), z - 0.08 + (i % 2) * 0.01, ['#6ab7ad', C.cream, '#d66e62', C.cream][i]);
    p.lathe(x + 0.2, HALL + 0.508, z + 0.05, [[0, 0], [0.055, 0], [0.062, 0.012], [0, 0.012]], C.paper); for (let i = 0; i < 3; i++) p.torus(x + 0.185 + i * 0.022, HALL + 0.53, z + 0.05, 0.018, 0.009, ['#c98e62', '#d78ea5', '#976c54'][i], { seg: 12 });
    for (const sx of [522, 590]) stool(p, X(sx), Z(902), '#c66355');
    pot(p, X(512), HALL, Z(752), 1.35, '#5b9690', 'leaf', 50); pot(p, X(602), HALL, Z(980), 1.2, C.clay, 'leaf', 51);
    b.cyl(x, HALL + 0.5, z + 0.02, 0.32, 0.46, '#ffb066', { open: true, top: 0.15, seg: 28, k: 0.5, a: (vx, vy) => (vy > HALL + 0.7 ? 1 : 0) }); b.halo(x, HALL + 0.96, z + 0.06, 0.2, 0.2, '#ffb066', 0.6);
  }
  { // between Assembly Line and Engine Room: an arcade cabinet, a beanbag, a skateboard against the wall
    const x = X(1246), z = Z(752);
    p.box(x, HALL + 0.27, z, 0.42, 0.54, 0.4, ['#776a8c', '#a294b3'], { r: 0.03 }); p.box(x, HALL + 0.78, z - 0.06, 0.42, 0.52, 0.28, ['#776a8c', '#a294b3'], { r: 0.03 });
    p.box(x, HALL + 0.56, z + 0.08, 0.4, 0.035, 0.26, '#4a3e62', { r: 0.012, rx: 0.14 }); p.box(x, HALL + 0.77, z + 0.075, 0.34, 0.3, 0.02, C.night, { r: 0.008, rx: -0.12 });
    g.face(x, HALL + 0.77, z + 0.0885, 0.29, 0.245, '#654acc', { rx: -0.12, k: 0.9 }); for (let i = 0; i < 12; i++) g.box(x - 0.1 + (i % 4) * 0.066, HALL + 0.84 - Math.floor(i / 4) * 0.045, z + 0.0965 - Math.floor(i / 4) * -0.0055, 0.034, 0.022, 0.004, [GLOW.pink, GLOW.cyan, GLOW.green][Math.floor(i / 4)], { r: 0, k: 1.4 });
    g.box(x, HALL + 0.985, z + 0.085, 0.36, 0.075, 0.008, GLOW.pink, { r: 0, k: 1.5 }); p.ball(x - 0.1, HALL + 0.625, z + 0.1, 0.02, '#d66e62'); p.cyl(x - 0.1, HALL + 0.58, z + 0.1, 0.006, 0.04, C.steelLt, { seg: 6 }); for (let i = 0; i < 3; i++) g.ball(x + 0.02 + i * 0.045, HALL + 0.588, z + 0.1 + (i % 2) * 0.02, 0.0125, [GLOW.red, GLOW.amber, GLOW.cyan][i], { k: 1.1, seg: 8 });
    b.halo(x, HALL + 0.8, z + 0.16, 0.4, 0.4, '#b48cff', 0.5);
    p.ball(X(1216), HALL + 0.09, Z(866), [0.19, 0.11, 0.18], '#c4718a', { seg: 22 }); p.ball(X(1210), HALL + 0.16, Z(858), [0.13, 0.08, 0.12], '#cf8198', { seg: 18 });
    p.box(X(1294), HALL + 0.24, Z(930), 0.016, 0.46, 0.13, '#6ab7ad', { rz: 0.18, r: 0.007 }); for (const s of [-1, 1]) for (const e of [-1, 1]) p.ball(X(1291) + s * -0.028, HALL + 0.24 + s * 0.15, Z(930) + e * 0.045, 0.018, '#e5b181', { seg: 8 });
    bench(p, X(1202), Z(960), Math.PI / 2, ['#857a9c', '#a497b8']); pot(p, X(1288), HALL, Z(746), 1.2, '#c47178', 'leaf', 60);
  }
}
function bench(p, x, z, ry, c) {
  p.in(x, HALL, z, ry);
  p.box(0, 0.17, 0, 0.74, 0.035, 0.24, C.woodLt, { r: 0.014 }); p.box(0, 0.21, 0.005, 0.68, 0.055, 0.21, c, { r: 0.025 }); p.box(0, 0.33, -0.1, 0.72, 0.13, 0.03, C.wood, { r: 0.012, rx: -0.12 });
  for (const s of [-1, 1]) { p.box(s * 0.32, 0.08, 0, 0.035, 0.16, 0.2, C.woodDk, { r: 0.01 }); p.box(s * 0.3, 0.25, -0.095, 0.03, 0.17, 0.025, C.woodDk, { r: 0.008 }); }
  p.box(0.22, 0.265, -0.045, 0.15, 0.13, 0.055, mix(c, '#fff0dc', 0.55), { r: 0.026, rx: -0.3, rz: 0.12 });
  p.out();
}
function stool(p, x, z, c) { p.lathe(x, HALL + 0.24, z, [[0, 0], [0.08, 0], [0.09, 0.02], [0.085, 0.045], [0, 0.052]], c, { seg: 20 }); for (let i = 0; i < 4; i++) { const a = Math.PI / 4 + (i * Math.PI) / 2; p.cyl(x + Math.cos(a) * 0.065, HALL + 0.12, z + Math.sin(a) * 0.065, 0.009, 0.24, C.woodDk, { mid: 1, seg: 7, rx: Math.sin(a) * 0.16, rz: -Math.cos(a) * 0.16 }); } }

// ---------- build ----------
// scene: the Floor3D scene object (scene3d.js), after decor. Adds its meshes to scene.world before the room light is
// patched in, so they take it like everything else.
export function* setSteps(scene) { // a generator: each yield is a place to pause (slices.js)
  const world = scene.world, tiles = new Pen(), props = new Pen({ ao: true }), glow = new Pen(), beam = new Pen(), glass = new Pen(), wool = new Pen();
  hallFloor(tiles); runners(wool); roomFloors(tiles);
  yield;
  archive(props, glow, beam); radio(props, glow, beam); switchboard(props, glow); dock(props, glow); lab(props, glow, beam, glass); assembly(props, glow, beam); engine(props, glow, beam); pods(props, glow); office(props); corks(props);
  alcoves(props, glow, beam);
  for (const [x, y] of LANTERNS) lantern(props, glow, beam, x, y);
  yield;

  const tileMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62 });
  const propMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.66, shadowSide: THREE.DoubleSide });
  const glowMat = new THREE.MeshBasicMaterial({ vertexColors: true });
  const beamMat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, forceSinglePass: true }); // light adds up in any order: one draw
  // back faces first, then front ones: three.js does that for one two-sided mesh too, but looks its shader up twice a frame for it
  const glassMat = (side) => new THREE.MeshStandardMaterial({ vertexColors: true, transparent: true, opacity: 0.16, roughness: 0.12, depthWrite: false, side });
  const fab = assetMaps('fabric', 3), woolMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, map: fab.map || null, normalMap: fab.normalMap || null, roughnessMap: fab.roughnessMap || null });
  const all = [];
  const put = (pen, mat, o = {}) => { const m = pen.mesh(mat); if (!m) return null; m.castShadow = !!o.cast; m.receiveShadow = o.receive !== false; m.renderOrder = o.order || 0; m.userData.dyn = true; world.add(m); all.push(m); return m; };
  put(tiles, tileMat); yield; put(wool, woolMat); yield; put(props, propMat, { cast: true }); yield; put(glow, glowMat, { receive: false }); 
  // light shafts and glass are drawn over the crew, so they go down after them on every frame (still.js)
  const shafts = put(beam, beamMat, { receive: false, order: 3 }), drum = put(glass, glassMat(THREE.BackSide), { receive: false, order: 4 });
  shafts.userData.live = drum.userData.live = true;
  const front = new THREE.Mesh(drum.geometry, glassMat(THREE.FrontSide));
  front.receiveShadow = false; front.renderOrder = 4; front.userData.dyn = front.userData.live = true; world.add(front);

  // what moves by itself: the globe and the chamber's scanning ring (userData.live: post.js accumulates still frames)
  const live = [];
  const liveMesh = (geo, mat, x, y, z) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.userData.live = true; m.userData.dyn = true; world.add(m); live.push(m); return m; };
  const f = fp('archive', 'low bookcase');
  const globe = liveMesh(new THREE.SphereGeometry(0.205, 28, 18), new THREE.MeshStandardMaterial({ map: globeTex(), emissiveMap: globeTex(), emissive: '#ffffff', emissiveIntensity: 0.9, roughness: 0.5 }), f.x + 0.12, 1.16, f.z);
  globe.castShadow = true; globe.rotation.z = -0.41;
  const ring = liveMesh(new THREE.TorusGeometry(0.31, 0.009, 5, 40).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: new THREE.Color(GLOW.teal).multiplyScalar(1.9) }), X(270), 0.6, Z(888));

  const set = {
    meshes: [...all, ...live],
    update(dt, t) { globe.rotation.y += dt * 0.16; ring.position.y = FL + 0.52 + Math.sin(t * 0.9) * 0.3; },
    applyTheme(name) {
      const day = name === 'day';
      for (const m of all) { const a = m.geometry.attributes.color; a.array.set(m.userData.sets[day ? 1 : 0]); a.needsUpdate = true; }
      glowMat.color.setScalar(day ? 0.72 : 1); beamMat.color.setScalar(day ? 0.1 : 0.55); propMat.color.setScalar(day ? 1.12 : 1);
      globe.material.emissiveIntensity = day ? 0.25 : 0.95;
    },
  };
  set.applyTheme(scene.themeName);
  return set;
}

// a paper globe: deep sea, a few made-up continents
let globeT = null;
function globeTex() {
  if (globeT) return globeT;
  const c = document.createElement('canvas'); c.width = 512; c.height = 256;
  const q = c.getContext('2d'), r = rand(77);
  q.fillStyle = '#4f86c9'; q.fillRect(0, 0, 512, 256);
  q.strokeStyle = 'rgba(255,244,220,.28)'; q.lineWidth = 1.5; for (let i = 0; i < 12; i++) { q.beginPath(); q.moveTo(i * 42.7, 0); q.lineTo(i * 42.7, 256); q.stroke(); } for (let i = 1; i < 6; i++) { q.beginPath(); q.moveTo(0, i * 42.7); q.lineTo(512, i * 42.7); q.stroke(); }
  for (const [x, y, s] of [[80, 90, 34], [130, 170, 26], [250, 80, 30], [285, 150, 36], [390, 85, 44], [440, 180, 22]]) {
    q.fillStyle = r() < 0.5 ? '#f0d6a2' : '#e9bf8c';
    for (let i = 0; i < 9; i++) { const a = r() * 7, d = r() * s * 0.8; q.beginPath(); q.ellipse(x + Math.cos(a) * d * 1.2, y + Math.sin(a) * d * 0.7, s * (0.3 + r() * 0.35), s * (0.22 + r() * 0.25), r() * 3, 0, 7); q.fill(); }
  }
  globeT = new THREE.CanvasTexture(c); globeT.colorSpace = THREE.SRGBColorSpace; globeT.wrapS = THREE.RepeatWrapping;
  return globeT;
}
