// The town's buildings (round 11): real massing instead of boxes. A Pen writes quads with uv in metres, a layer, a role
// and baked occlusion (town-mat.js); on top of it stand the parts of a street (walls with a shaded foot and eaves,
// flared pitched roofs with verges and ridge tiles, dormers, bay windows, porches, chimneys, cornices, shop fronts with
// striped awnings, balconies) and from those the KINDS: about a dozen houses, shops, flats, works and civic buildings.
// Each kind is built twice (lod 0 with every sill and gutter, lod 1 the same silhouette from a tenth of the parts) and
// instanced; wall, roof and accent colours, the wall and roof material and the lit windows differ per instance.
//
// Local frame: x along the street, z toward the street (+z is the front), y up, metres. The origin is the middle of the
// footprint at ground level.
import * as THREE from './vendor/three.module.js';
import { LAYER, SPR } from './town-mat.js';

const TAU = Math.PI * 2;
export const ROLE = { fixed: 0, wall: 1, roof: 2, accent: 3, trim: 4 };
// fixed colours (day values: the material's uAlb dims them at night)
export const TONE = { cream: [0.93, 0.89, 0.81], white: [0.98, 0.96, 0.92], stone: [0.66, 0.61, 0.53], stoneDk: [0.42, 0.39, 0.36], brick: [0.53, 0.28, 0.20], brickDk: [0.38, 0.21, 0.17], pot: [0.59, 0.31, 0.21], iron: [0.2, 0.2, 0.24], wood: [0.46, 0.28, 0.18], woodDk: [0.30, 0.18, 0.13], lead: [0.55, 0.58, 0.63], green: [0.42, 0.58, 0.3], greenDk: [0.27, 0.42, 0.24], deck: [0.62, 0.6, 0.58], glassR: [0.6, 0.72, 0.8], red: [0.85, 0.42, 0.4], yellow: [0.95, 0.8, 0.45], pink: [0.92, 0.62, 0.68], soil: [0.36, 0.27, 0.21], verdigris: [0.47, 0.68, 0.6], sand: [0.88, 0.76, 0.55], asphalt: [0.5, 0.5, 0.53] };

function bytes(N) { const n = N.length / 3, a = new Int8Array(n * 4); for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) a[i * 4 + k] = Math.round(N[i * 3 + k] * 127); return new THREE.BufferAttribute(a, 4, true); }
function halves(V, size) { const n = V.length / size, a = new Uint16Array(n * 4); for (let i = 0; i < n; i++) for (let k = 0; k < size; k++) a[i * 4 + k] = THREE.DataUtils.toHalfFloat(V[i * size + k]); return new THREE.Float16BufferAttribute(a, 4); }
export class Pen {
  constructor() { this.p = []; this.n = []; this.u = []; this.m = []; this.t = []; this.i = []; this.st = []; this.f = [1, 0, 0, 0, 0]; this.lod = 0; this.wid = 0; }
  // a frame: x' axis turned ry about y, then moved; nested frames compose
  push(x, y, z, ry = 0) { const [c, s, ox, oy, oz] = this.f; this.st.push(this.f); const c2 = Math.cos(ry), s2 = Math.sin(ry); this.f = [c * c2 - s * s2, s * c2 + c * s2, ox + c * x + s * z, oy + y, oz - s * x + c * z]; return this; }
  pop() { this.f = this.st.pop(); return this; }
  get count() { return this.p.length / 3; }
  // a flat polygon (3 or more points, counter-clockwise seen from outside). o: layer, role, tone, ao (number or one per
  // point), win (0..1 window id), uv (one per point) or none (metres in its own plane, y down), nrm (one per point)
  poly(pts, o = {}) {
    const [c, s, ox, oy, oz] = this.f, b = this.count, k = pts.length, W = (q) => [ox + c * q[0] + s * q[2], oy + q[1], oz - s * q[0] + c * q[2]];
    let nx = 0, ny = 0, nz = 0; // Newell's sum: right for any outline, however short its first edges
    for (let i = 0; i < k; i++) { const A = pts[i], B = pts[(i + 1) % k]; nx += (A[1] - B[1]) * (A[2] + B[2]); ny += (A[2] - B[2]) * (A[0] + B[0]); nz += (A[0] - B[0]) * (A[1] + B[1]); }
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l; ny /= l; nz /= l;
    const lay = o.layer ?? 0, role = o.role ?? 0, tone = o.tone || TONE.white, win = o.win || 0;
    pts.forEach((q, i) => {
      const w = W(q), N = o.nrm ? o.nrm[i] : [nx, ny, nz];
      this.p.push(w[0], w[1], w[2]);
      this.n.push(c * N[0] + s * N[2], N[1], -s * N[0] + c * N[2]);
      const uv = o.uv ? o.uv[i] : Math.abs(ny) > 0.9 ? [q[0], q[2]] : Math.abs(nx) > Math.abs(nz) ? [-Math.sign(nx) * q[2] + 0.37, -q[1]] : [Math.sign(nz) * q[0], -q[1]];
      this.u.push(uv[0], uv[1]);
      this.m.push(lay, role, Array.isArray(o.ao) ? o.ao[i] : o.ao ?? 1, win);
      this.t.push(tone[0], tone[1], tone[2]);
    });
    for (let i = 1; i < k - 1; i++) this.i.push(b, b + i, b + i + 1);
    return this;
  }
  // a box standing on y; top, bottom optional. ao: [foot, head]
  box(x, y, z, w, h, d, o = {}) {
    const a = x - w / 2, b = x + w / 2, e = z - d / 2, f = z + d / 2, t = y + h, [lo, hi] = o.sh || [0.86, 1], ao = [lo, lo, hi, hi], q = (p1, p2, p3, p4) => this.poly([p1, p2, p3, p4], { ...o, ao });
    q([a, y, f], [b, y, f], [b, t, f], [a, t, f]);
    q([b, y, f], [b, y, e], [b, t, e], [b, t, f]);
    q([a, y, e], [a, y, f], [a, t, f], [a, t, e]);
    if (!o.noBack) q([b, y, e], [a, y, e], [a, t, e], [b, t, e]);
    if (!o.noTop) this.poly([[a, t, f], [b, t, f], [b, t, e], [a, t, e]], { ...o, ao: 1 });
    if (o.bottom) this.poly([[a, y, e], [b, y, e], [b, y, f], [a, y, f]], { ...o, ao: 0.6 });
    return this;
  }
  // an upright cylinder or cone (r0 at the foot, r1 at the top), smooth sides
  tube(x, y, z, r0, r1, h, n = 8, o = {}) {
    for (let k = 0; k < n; k++) {
      const a = (k / n) * TAU, b = ((k + 1) / n) * TAU, ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b), sl = (r0 - r1) / Math.max(1e-6, Math.hypot(h, r0 - r1)), cl = Math.sqrt(1 - sl * sl), u0 = a * Math.max(r0, r1), u1 = b * Math.max(r0, r1), sh = o.sh || [0.9, 1];
      this.poly([[x + cb * r0, y, z + sb * r0], [x + ca * r0, y, z + sa * r0], [x + ca * r1, y + h, z + sa * r1], [x + cb * r1, y + h, z + sb * r1]], { ...o, ao: [sh[0], sh[0], sh[1], sh[1]], uv: [[u1, -y], [u0, -y], [u0, -y - h], [u1, -y - h]], nrm: [[cb * cl, sl, sb * cl], [ca * cl, sl, sa * cl], [ca * cl, sl, sa * cl], [cb * cl, sl, sb * cl]] });
    }
    if (r1 > 1e-3 && !o.noTop) this.poly(Array.from({ length: n }, (_, k) => { const a = (-k / n) * TAU; return [x + Math.cos(a) * r1, y + h, z + Math.sin(a) * r1]; }), { ...o, ao: 1 });
    return this;
  }
  // a low blob (bushes in boxes, finials): an octahedron-ish ball with smooth normals
  blob(x, y, z, rx, ry, rz, o = {}, n = 6) {
    const ring = (t) => Array.from({ length: n + 1 }, (_, k) => { const a = (k / n) * TAU, c = Math.cos(t), v = [Math.cos(a) * c, Math.sin(t), Math.sin(a) * c]; return v; }), R = [ring(-0.5), ring(0.35)], P = (v) => [x + v[0] * rx, y + v[1] * ry, z + v[2] * rz], top = [0, 1, 0];
    for (let k = 0; k < n; k++) {
      const a = R[0][k], b = R[0][k + 1], c = R[1][k + 1], d = R[1][k];
      this.poly([P(b), P(a), P(d), P(c)], { ...o, ao: [0.72, 0.72, 0.95, 0.95], nrm: [b, a, d, c], uv: [[k + 1, 0], [k, 0], [k, -1], [k + 1, -1]].map(([u, v]) => [u * rx, v * ry]) });
      this.poly([P(c), P(d), P(top)], { ...o, ao: [0.95, 0.95, 1.06], nrm: [c, d, top], uv: [[k + 1, -1], [k, -1], [k + 0.5, -2]].map(([u, v]) => [u * rx, v * ry]) });
    }
    return this;
  }
  // 40 bytes a vertex, not 60: normals in bytes, layer / role / shade / window id and tint in half floats
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', bytes(this.n));
    g.setAttribute('aUv', new THREE.Float32BufferAttribute(this.u, 2));
    g.setAttribute('aMat', halves(this.m, 4));
    g.setAttribute('aTone', halves(this.t, 3));
    g.setIndex(this.count > 65535 ? new THREE.Uint32BufferAttribute(this.i, 1) : new THREE.Uint16BufferAttribute(this.i, 1));
    g.computeBoundingSphere();
    return g;
  }
}

// ---------- parts ----------
const wallO = { role: ROLE.wall, layer: 0 };
// one wall in the pen's frame: from x = a to b at z, y0 to y1, facing +z; a darker foot and a shaded strip under the
// eaves (top: how dark), so every wall sits on the ground and under its roof
function wall(p, a, b, z, y0, y1, o = {}) {
  const q = { ...wallO, ...o }, foot = o.foot ?? 0.62, top = o.top ?? 0.6, f = Math.min(0.2, (y1 - y0) * 0.3), t = Math.min(0.16, (y1 - y0) * 0.25), rows = [];
  if (foot < 1) rows.push([y0, y0 + f, foot, 0.98]); else rows.push([y0, y0 + f, 1, 1]);
  rows.push([y0 + f, y1 - t, 0.98, 1], [y1 - t, y1, 1, top]);
  for (const [u, v, s0, s1] of rows) p.poly([[a, u, z], [b, u, z], [b, v, z], [a, v, z]], { ...q, ao: [s0, s0, s1, s1] });
}
// the four walls of a w x d box, each in its own frame; fn(side, width) draws that side's openings
export const SIDES = [['S', 0, 0, 1], ['E', Math.PI / 2, 1, 0], ['N', Math.PI, 0, -1], ['W', -Math.PI / 2, -1, 0]];
function sides(p, w, d, fn) {
  for (const [k, ry, sx, sz] of SIDES) { const across = sx ? d : w, out = sx ? w / 2 : d / 2; p.push(sx * out, 0, sz * out, ry); fn(k, across); p.pop(); }
}
// a sprite of the window sheet: w x h with its foot at y, a little proud of the wall
function sprite(p, x, y, w, h, [c, r], o = {}) {
  const e = 0.004, u0 = c / 4 + e, u1 = (c + 1) / 4 - e, v0 = r / 4 + e, v1 = (r + 1) / 4 - e, z = o.z ?? 0.02;
  p.poly([[x - w / 2, y, z], [x + w / 2, y, z], [x + w / 2, y + h, z], [x - w / 2, y + h, z]], { layer: LAYER.spr, role: o.role ?? 0, tone: o.tone || TONE.white, ao: o.ao ?? 1, win: o.win ?? (o.role ? 0 : (p.wid = (p.wid + 0.6180339) % 1) || 0.5), uv: [[u0, v1], [u1, v1], [u1, v0], [u0, v0]] });
}
// a window with a stone sill, and now and then a flower box, shutters or a little hood
export function windowAt(p, x, y, w, h, kind = 'sashA', o = {}) {
  sprite(p, x, y, w, h, SPR[kind], o);
  if (o.shutters) for (const s of [-1, 1]) sprite(p, x + s * (w * 0.75), y + h * 0.04, w * 0.46, h * 0.92, SPR.shutter, { role: ROLE.accent, z: 0.028 });
  if (p.lod) return;
  if (!o.bare) p.box(x, y - 0.03, 0.03, w * 1.12, 0.035, 0.07, { layer: LAYER.render, role: 0, tone: TONE.cream, noBack: true });
  if (o.hood) p.box(x, y + h, 0.025, w * 1.14, 0.04, 0.07, { role: 0, tone: TONE.cream, noBack: true });
  if (o.flowers) { p.box(x, y - 0.06, 0.06, w * 0.96, 0.07, 0.09, { layer: LAYER.planks, role: 0, tone: TONE.woodDk, noBack: true }); for (let k = 0; k < 4; k++) p.blob(x - w * 0.36 + k * w * 0.24, y + 0.03, 0.07, 0.05, 0.05, 0.05, { layer: LAYER.grass, role: 0, tone: [TONE.pink, TONE.green, TONE.red, TONE.green][(k + (o.flowers | 0)) % 4] }, 4); }
}
export function doorAt(p, x, w, h, kind = 'door', o = {}) {
  if (!p.lod && !o.flush) p.box(x, 0, 0.07, w * 1.3, 0.05, 0.16, { layer: LAYER.stone, role: 0, tone: TONE.stone, noBack: true });
  sprite(p, x, 0.04, w, h, SPR[kind], { role: ROLE.accent, z: 0.022, win: kind === 'door' ? 0.02 : 0.5 * (0.2 + ((x * 7.7 + 40) % 1)) });
  if (o.hood && !p.lod) { p.box(x, h + 0.06, 0.09, w * 1.35, 0.035, 0.2, { role: 0, tone: TONE.lead, noBack: true }); }
}
// a band of trim round a w x d box
function band(p, w, d, y, h, out = 0.04, o = {}) {
  const q = { role: 0, tone: TONE.cream, ...o };
  sides(p, w, d, (k, s) => { const a = -s / 2 - out, b = s / 2 + out; p.poly([[a, y, out], [b, y, out], [b, y + h, out], [a, y + h, out]], { ...q, ao: [0.8, 0.8, 1, 1] }); p.poly([[a, y + h, out], [b, y + h, out], [b - out, y + h, 0], [a + out, y + h, 0]], q); });
}
// a roof of nested rectangles: rings = [[inset, y], ...] from the eaves in; a ring whose inset passes half the depth
// closes into a ridge. L along x, D along z (both measured at the eaves). Hips, mansards, spires, all flared.
export function ringRoof(p, L, D, rings, o = {}) {
  const q = { role: ROLE.roof, layer: 0, ...o }, R = rings.map(([ins, y]) => [Math.max(0, L / 2 - ins), Math.max(0, D / 2 - ins), y]);
  const e = o.edge ?? 0.05;
  // the eaves board and gutter
  if (e) sides(p, L, D, (k, s) => p.poly([[-s / 2, R[0][2] - e, 0], [s / 2, R[0][2] - e, 0], [s / 2, R[0][2], 0], [-s / 2, R[0][2], 0]], { role: 0, tone: o.edgeTone || TONE.cream, ao: [0.75, 0.75, 1, 1] }));
  let run = 0;
  const tot = R.reduce((t, r, i) => (i ? t + Math.hypot(rings[i][0] - rings[i - 1][0], r[2] - R[i - 1][2]) : 0), 0);
  for (let i = 0; i < R.length - 1; i++) {
    const [x0, z0, y0] = R[i], [x1, z1, y1] = R[i + 1], st = Math.hypot(rings[i + 1][0] - rings[i][0], y1 - y0), v0 = tot - run, v1 = tot - run - st, a0 = 0.84 + 0.16 * (run / tot), a1 = 0.84 + 0.16 * ((run + st) / tot);
    run += st;
    const f = (P, U) => { const pts = [], uv = [], ao = []; P.forEach((pt, k) => { if (pts.length && Math.hypot(pt[0] - pts[pts.length - 1][0], pt[2] - pts[pts.length - 1][2]) < 1e-4 && Math.abs(pt[1] - pts[pts.length - 1][1]) < 1e-4) return; pts.push(pt); uv.push([U[k], k < 2 ? v0 : v1]); ao.push(k < 2 ? a0 : a1); }); if (pts.length > 2) p.poly(pts, { ...q, uv, ao }); };
    f([[-x0, y0, z0], [x0, y0, z0], [x1, y1, z1], [-x1, y1, z1]], [-x0, x0, x1, -x1]);
    f([[x0, y0, -z0], [-x0, y0, -z0], [-x1, y1, -z1], [x1, y1, -z1]], [x0, -x0, -x1, x1].map((u) => u + 0.3));
    f([[x0, y0, z0], [x0, y0, -z0], [x1, y1, -z1], [x1, y1, z1]], [-z0, z0, z1, -z1].map((u) => u + 0.17));
    f([[-x0, y0, -z0], [-x0, y0, z0], [-x1, y1, z1], [-x1, y1, -z1]], [-z0, z0, z1, -z1].map((u) => u + 0.61));
  }
  const [xt, zt, yt] = R[R.length - 1];
  if (zt > 0.02 && xt > 0.02) p.poly([[-xt, yt, zt], [xt, yt, zt], [xt, yt, -zt], [-xt, yt, -zt]], { layer: LAYER.deck, role: 0, tone: TONE.lead });
  else if (!p.lod || o.ridge) {
    if (xt > 0.03) p.box(0, yt - 0.025, 0, 2 * xt + 0.06, 0.06, 0.075, { role: ROLE.roof, layer: LAYER.render, tone: [0.86, 0.82, 0.8] });
    // hip tiles down each corner
    if (o.hips !== false && !p.lod) for (const sx of [-1, 1]) for (const sz of [-1, 1]) for (let i = 0; i < R.length - 1; i++) { const A = R[i], B = R[i + 1], w = 0.032, ax = sx * A[0], az = sz * A[1], bx = sx * B[0], bz = sz * B[1], up = 0.022, P4 = [[ax + sz * w * 1, A[2] + up, az - sx * w], [ax - sz * w, A[2] + up, az + sx * w], [bx - sz * w, B[2] + up, bz + sx * w], [bx + sz * w, B[2] + up, bz - sx * w]]; p.poly(P4, { role: ROLE.roof, layer: LAYER.render, tone: [0.86, 0.82, 0.8] }); }
  }
}
// hip roof shorthand: walls w x d, eaves at y, rise h, overhang ov; the slope is a little hollow, kicked out at the eaves
export function hipRoof(p, w, d, y, h, ov = 0.14, o = {}) {
  const D = Math.min(w, d) + 2 * ov, half = D / 2;
  ringRoof(p, w + 2 * ov, d + 2 * ov, p.lod ? [[0, y - 0.05], [half * 0.42, y + h * 0.34], [half, y + h]] : [[0, y - 0.05], [half * 0.2, y + h * 0.13], [half * 0.52, y + h * 0.44], [half, y + h]], o);
}
// gable roof: ridge along x over a w x d box (eaves front and back), verge boards on the ends, gable walls filled in
export function gableRoof(p, w, d, y, h, o = {}) {
  const ov = o.ov ?? 0.14, vg = o.verge ?? 0.1, q = { role: ROLE.roof, layer: 0 }, zE = d / 2 + ov, yE = y - 0.05, half = w / 2 + vg;
  const T = p.lod ? [[0, 1], [0.6, 0.36], [1, 0]] : [[0, 1], [0.45, 0.52], [0.8, 0.16], [1, 0]]; // [out, up] shares, ridge to eaves
  const prof = T.map(([t, k]) => [t * zE, yE + (y + h - yE) * k]);
  for (const s of [1, -1]) {
    let v = 0;
    for (let i = 0; i < prof.length - 1; i++) {
      const [z0, y0] = prof[i], [z1, y1] = prof[i + 1], st = Math.hypot(z1 - z0, y1 - y0), a0 = 1 - 0.14 * T[i][0], a1 = 1 - 0.14 * T[i + 1][0];
      const P = s > 0 ? [[-half, y1, z1], [half, y1, z1], [half, y0, z0], [-half, y0, z0]] : [[half, y1, -z1], [-half, y1, -z1], [-half, y0, -z0], [half, y0, -z0]];
      const u = s > 0 ? [-half, half, half, -half] : [half, -half, -half, half];
      p.poly(P, { ...q, uv: [[u[0], v + st], [u[1], v + st], [u[2], v], [u[3], v]], ao: [a1, a1, a0, a0] });
      // verge boards on both ends
      for (const e of o.ends ?? [-1, 1]) { const x = e * half, b = o.vergeH ?? 0.075, A = [x, y1 - b, s * z1], B = [x, y0 - b, s * z0], C = [x, y0 + 0.012, s * z0], D = [x, y1 + 0.012, s * z1]; p.poly(e * s > 0 ? [A, B, C, D] : [B, A, D, C], { role: 0, tone: o.vergeTone || TONE.cream, ao: 0.95 }); }
      v += st;
    }
    // eaves: a board and a dark gutter line
    const a = [-half, half], b = 0.055;
    p.poly(s > 0 ? [[a[0], yE - b, zE], [a[1], yE - b, zE], [a[1], yE, zE], [a[0], yE, zE]] : [[a[1], yE - b, -zE], [a[0], yE - b, -zE], [a[0], yE, -zE], [a[1], yE, -zE]], { role: 0, tone: TONE.cream, ao: [0.72, 0.72, 1, 1] });
  }
  // gable walls
  for (const e of o.ends ?? [-1, 1]) { const x = (e * w) / 2, P = [[x, y - 0.01, (e * d) / 2], [x, y - 0.01, (-e * d) / 2], [x, y + h - (h * ov) / zE * 0.4, 0]]; p.poly(P, { ...wallO, ao: [0.86, 0.86, 0.66] }); }
  if (!p.lod) p.box(0, y + h - 0.02, 0, 2 * half, 0.055, 0.085, { role: ROLE.roof, layer: LAYER.render, tone: [0.86, 0.82, 0.8] });
}
// a flat roof behind a parapet with a coping; clutter is drawn by the kinds
export function flatRoof(p, w, d, y, o = {}) {
  const h = o.par ?? 0.12, t = 0.07;
  p.poly([[-w / 2 + t, y, d / 2 - t], [w / 2 - t, y, d / 2 - t], [w / 2 - t, y, -d / 2 + t], [-w / 2 + t, y, -d / 2 + t]], { layer: LAYER.deck, role: 0, tone: o.deck || [0.5, 0.46, 0.42], ao: 0.92 });
  sides(p, w, d, (k, s) => {
    const a = s / 2, b = s / 2 - t;
    p.poly([[-a, y - 0.02, 0], [a, y - 0.02, 0], [a, y + h, 0], [-a, y + h, 0]], { ...wallO });
    p.poly([[b, y, -t], [-b, y, -t], [-b, y + h, -t], [b, y + h, -t]], { ...wallO, ao: [0.55, 0.55, 0.9, 0.9] });
    // the coping, a little proud
    p.poly([[-a - 0.03, y + h, 0.03], [a + 0.03, y + h, 0.03], [a + 0.03, y + h + 0.05, 0.03], [-a - 0.03, y + h + 0.05, 0.03]], { role: 0, tone: o.cap || TONE.cream, ao: [0.8, 0.8, 1, 1] });
    p.poly([[-a - 0.03, y + h + 0.05, 0.03], [a + 0.03, y + h + 0.05, 0.03], [b - 0.02, y + h + 0.05, -t - 0.02], [-b + 0.02, y + h + 0.05, -t - 0.02]], { role: 0, tone: o.cap || TONE.cream });
  });
}
export function chimney(p, x, y, z, h, o = {}) {
  const w = o.w ?? 0.2, d = o.d ?? 0.16, B = { layer: LAYER.brick, role: 0, tone: o.tone || TONE.brick };
  p.box(x, y, z, w, h, d, { ...B, sh: [0.7, 1] });
  p.box(x, y + h, z, w + 0.05, 0.05, d + 0.05, { role: 0, tone: TONE.stone });
  const n = o.pots ?? 2;
  if (!p.lod) for (let k = 0; k < n; k++) p.tube(x + (k - (n - 1) / 2) * (w / n), y + h + 0.05, z, 0.032, 0.026, 0.09, 6, { role: 0, tone: TONE.pot });
}
// a gabled dormer standing on a roof slope, facing +z in the current frame (its front at z = 0, sunk into the roof behind)
export function dormer(p, x, y, z, w, h, deep, kind = 'sashA', o = {}) {
  p.push(x, y, z);
  p.poly([[-w / 2, -0.12, 0], [w / 2, -0.12, 0], [w / 2, h, 0], [-w / 2, h, 0]], { ...wallO, role: ROLE.trim, ao: [0.7, 0.7, 0.9, 0.9] });
  for (const s of [-1, 1]) p.poly(s > 0 ? [[w / 2, -0.12, 0], [w / 2, -0.12, -deep], [w / 2, h, -deep], [w / 2, h, 0]] : [[-w / 2, -0.12, -deep], [-w / 2, -0.12, 0], [-w / 2, h, 0], [-w / 2, h, -deep]], { layer: LAYER.slate, role: ROLE.roof, ao: 0.8 });
  sprite(p, 0, 0.0, w * 0.78, h * 0.95, SPR[kind], { z: 0.015 });
  if (o.flat) { p.box(0, h, -deep / 2 + 0.02, w + 0.1, 0.045, deep + 0.08, { role: 0, tone: TONE.lead }); p.pop(); return; }
  // its own little gable, ridge running back into the roof
  const rh = w * 0.5, hw = w / 2 + 0.05;
  for (const s of [-1, 1]) p.poly(s > 0 ? [[hw, h - 0.03, 0.05], [hw, h - 0.03, -deep], [0, h + rh, -deep - rh * 0.8], [0, h + rh, 0.05]] : [[-hw, h - 0.03, -deep], [-hw, h - 0.03, 0.05], [0, h + rh, 0.05], [0, h + rh, -deep - rh * 0.8]], { role: ROLE.roof, layer: 0, uv: s > 0 ? [[0, 0.3], [deep, 0.3], [deep, 0], [0, 0]] : [[deep, 0.3], [0, 0.3], [0, 0], [deep, 0]] });
  p.poly([[-w / 2, h, 0], [w / 2, h, 0], [0, h + rh * 0.94, 0]], { ...wallO, role: ROLE.trim, ao: 0.85 });
  for (const s of [-1, 1]) { const A = [s * hw, h - 0.09, 0.055], B = [0, h + rh - 0.07, 0.055], C = [0, h + rh + 0.01, 0.055], D = [s * hw, h - 0.02, 0.055]; p.poly(s > 0 ? [A, D, C, B] : [A, B, C, D], { role: 0, tone: TONE.cream }); }
  p.pop();
}
// a canted bay: three glazed faces under a small lead or tiled roof. From y0 up n storeys of sh metres
export function bay(p, x, y0, w, sh, n, out = 0.24, o = {}) {
  const c = out * 0.62, a = [-w / 2, 0], b = [-w / 2 + c, out], P = [[-w / 2, 0], [-w / 2 + c, out], [w / 2 - c, out], [w / 2, 0]], H = sh * n;
  p.push(x, y0, 0);
  for (let i = 0; i < 3; i++) {
    const [x0, z0] = P[i], [x1, z1] = P[i + 1], L = Math.hypot(x1 - x0, z1 - z0), ry = -Math.atan2(z1 - z0, x1 - x0);
    p.push((x0 + x1) / 2, 0, (z0 + z1) / 2, ry);
    wall(p, -L / 2, L / 2, 0, 0, H, { role: o.role ?? ROLE.trim, foot: y0 > 0.1 ? 0.8 : 0.62, top: 0.75 });
    for (let k = 0; k < n; k++) sprite(p, 0, k * sh + sh * 0.27, L * 0.86, sh * 0.6, i === 1 ? SPR.sashC : SPR.tallA, { z: 0.012 });
    p.pop();
  }
  // roof: from the bay's outline (a little proud) up to the wall
  const e = 0.05, top = H + (o.rise ?? 0.16), Q = [[-w / 2 - e, 0], [-w / 2 + c - e * 0.4, out + e], [w / 2 - c + e * 0.4, out + e], [w / 2 + e, 0]], R = [[-w / 2 + c * 1.2, 0], [-w / 2 + c * 1.3, 0.005], [w / 2 - c * 1.3, 0.005], [w / 2 - c * 1.2, 0]];
  for (let i = 0; i < 3; i++) { p.poly([[Q[i][0], H, Q[i][1]], [Q[i + 1][0], H, Q[i + 1][1]], [R[i + 1][0], top, R[i + 1][1]], [R[i][0], top, R[i][1]]], { role: o.lead ? 0 : ROLE.roof, tone: o.lead ? TONE.lead : TONE.white, layer: o.lead ? LAYER.seam : 0, uv: [[0, 0.2], [0.3, 0.2], [0.25, 0], [0.05, 0]] }); p.poly([[Q[i][0], H - 0.05, Q[i][1]], [Q[i + 1][0], H - 0.05, Q[i + 1][1]], [Q[i + 1][0], H, Q[i + 1][1]], [Q[i][0], H, Q[i][1]]], { role: 0, tone: TONE.cream }); }
  p.pop();
}
// a striped canvas awning over a shop front: stripes in the accent colour and cream, a scalloped valance
export function awning(p, x, y, w, out = 0.34, drop = 0.2) {
  const n = Math.max(4, Math.round(w / (p.lod ? 0.3 : 0.13))), s = w / n;
  for (let k = 0; k < n; k++) {
    const a = x - w / 2 + k * s, b = a + s, o = k % 2 ? { role: 0, tone: TONE.white } : { role: ROLE.accent, tone: TONE.white };
    p.poly([[a, y - drop, out], [b, y - drop, out], [b, y, 0.02], [a, y, 0.02]], { ...o, layer: LAYER.render });
    p.poly(p.lod ? [[a, y - drop - 0.06, out], [b, y - drop - 0.06, out], [b, y - drop, out], [a, y - drop, out]] : [[a, y - drop - 0.045, out], [(a + b) / 2, y - drop - 0.07, out], [b, y - drop - 0.045, out], [b, y - drop, out], [a, y - drop, out]], { ...o, layer: LAYER.render, ao: 0.86 });
  }
}
// a shop front: one of the six painted fronts (cell 0..5) with pilasters, a fascia and a sign board
export function shopFront(p, x, w, h, cell = 0, o = {}) {
  const c = cell % 2, r = cell >> 1, e = 0.003;
  p.poly([[x - w / 2, 0, 0.03], [x + w / 2, 0, 0.03], [x + w / 2, h, 0.03], [x - w / 2, h, 0.03]], { layer: LAYER.shop, role: ROLE.accent, win: 0.02 + 0.13 * cell, uv: [[c / 2 + e, (r + 1) / 4 - e], [(c + 1) / 2 - e, (r + 1) / 4 - e], [(c + 1) / 2 - e, r / 4 + e], [c / 2 + e, r / 4 + e]] });
  const sg = o.sign ?? cell, su = (sg % 2) / 2, sv = 0.75 + (sg >> 1) / 16;
  p.poly([[x - w / 2, h, 0.05], [x + w / 2, h, 0.05], [x + w / 2, h + 0.13, 0.06], [x - w / 2, h + 0.13, 0.06]], { layer: LAYER.shop, role: ROLE.accent, uv: [[su + e, sv + 1 / 16 - e], [su + 0.5 - e, sv + 1 / 16 - e], [su + 0.5 - e, sv + e], [su + e, sv + e]] });
  p.box(x, h + 0.13, 0.05, w + 0.08, 0.04, 0.12, { role: 0, tone: TONE.cream, noBack: true });
  for (const s of [-1, 1]) p.box(x + s * (w / 2 + 0.02), 0, 0.03, 0.07, h + 0.13, 0.08, { role: ROLE.trim, noBack: true });
}
function balcony(p, x, y, w, out = 0.22) {
  p.box(x, y - 0.04, out / 2, w, 0.045, out, { role: 0, tone: TONE.stone, bottom: true, noBack: true });
  const o = { layer: LAYER.planks, role: ROLE.accent };
  p.poly([[x - w / 2, y, out], [x + w / 2, y, out], [x + w / 2, y + 0.17, out], [x - w / 2, y + 0.17, out]], o);
  for (const s of [-1, 1]) p.poly(s > 0 ? [[x + w / 2, y, out], [x + w / 2, y, 0], [x + w / 2, y + 0.17, 0], [x + w / 2, y + 0.17, out]] : [[x - w / 2, y, 0], [x - w / 2, y, out], [x - w / 2, y + 0.17, out], [x - w / 2, y + 0.17, 0]], o);
  if (!p.lod) { p.box(x, y + 0.17, out - 0.012, w + 0.02, 0.022, 0.035, { role: 0, tone: TONE.cream, noBack: true }); p.poly([[x + w / 2, y + 0.17, 0.02], [x - w / 2, y + 0.17, 0.02], [x - w / 2, y + 0.17, out - 0.03], [x + w / 2, y + 0.17, out - 0.03]].reverse(), { ...o, ao: 0.35 }); }
}
function porch(p, x, w, h, out = 0.34, o = {}) {
  p.box(x, 0, out / 2, w + 0.06, 0.05, out + 0.06, { layer: LAYER.stone, role: 0, tone: TONE.stone, noBack: true });
  if (!p.lod) for (const s of [-1, 1]) p.box(x + s * (w / 2 - 0.03), 0.05, out - 0.03, 0.045, h - 0.05, 0.045, { role: 0, tone: TONE.white });
  p.push(x, 0, 0);
  const rh = o.rise ?? w * 0.36, hw = w / 2 + 0.07;
  for (const s of [-1, 1]) { p.poly(s > 0 ? [[hw, h, out + 0.06], [hw, h, 0], [0, h + rh, 0], [0, h + rh, out + 0.06]] : [[-hw, h, 0], [-hw, h, out + 0.06], [0, h + rh, out + 0.06], [0, h + rh, 0]], { role: ROLE.roof, layer: 0, uv: [[0, 0.35], [0.35, 0.35], [0.35, 0], [0, 0]] }); }
  p.poly([[-hw + 0.03, h, out + 0.03], [hw - 0.03, h, out + 0.03], [0, h + rh - 0.02, out + 0.03]], { ...wallO, role: ROLE.trim, layer: LAYER.board, ao: 0.9 });
  for (const s of [-1, 1]) { const z = out + 0.065, A = [s * hw, h - 0.05, z], B = [0, h + rh - 0.05, z], C = [0, h + rh + 0.02, z], D = [s * hw, h + 0.02, z]; p.poly(s > 0 ? [A, D, C, B] : [A, B, C, D], { role: 0, tone: TONE.cream }); }
  p.pop();
}
// a row of windows centred on a wall `s` metres wide
function row(p, s, n, y, w, h, kinds, o = {}) { const g = s / n; for (let k = 0; k < n; k++) { if (o.skip && o.skip.includes(k)) continue; windowAt(p, -s / 2 + g * (k + 0.5), y, w, h, kinds[k % kinds.length], typeof o.each === 'function' ? o.each(k) : o); } }
const acUnit = (p, x, y, z) => { p.box(x, y, z, 0.24, 0.17, 0.2, { role: 0, tone: TONE.lead, sh: [0.6, 1] }); if (!p.lod) p.tube(x, y + 0.17, z, 0.075, 0.07, 0.015, 8, { role: 0, tone: TONE.iron }); };
const SH = 0.52; // a storey

// ---------- kinds ----------
// Each: { w, d (footprint), h (to the ridge, for the camera), build(p) }. The front stands at z = +d/2.
export const KINDS = {
  // a storybook cottage: one storey and a steep roof with two dormers, a porch, a side chimney
  cottage: { w: 1.9, d: 1.45, h: 1.5, build(p) {
    const w = 1.8, d = 1.3, H = 0.62;
    sides(p, w, d, (k, s) => { wall(p, -s / 2, s / 2, 0, 0, H); if (k === 'S') { doorAt(p, 0, 0.27, 0.46, 'door'); for (const x of [-0.58, 0.58]) windowAt(p, x, 0.17, 0.34, 0.32, 'sashC', { shutters: true, flowers: x > 0 ? 1 : 2 }); } else if (k === 'N') row(p, s, 3, 0.18, 0.28, 0.3, ['sashA', 'sashB'], {}); else windowAt(p, 0.2, 0.18, 0.26, 0.3, 'sashA'); });
    gableRoof(p, w, d, H, 0.86, { ov: 0.17 });
    for (const e of [1, -1]) { p.push(e * w / 2, 0, 0, e * Math.PI / 2); windowAt(p, 0, 0.78, 0.24, 0.3, 'sashA', { bare: true }); p.pop(); }
    for (const x of [-0.5, 0.5]) dormer(p, x, H + 0.2, d / 2 - 0.12, 0.34, 0.27, 0.34, 'sashA');
    p.push(0, 0, -0, 0); p.pop();
    p.push(0, 0, d / 2); porch(p, 0, 0.5, 0.52, 0.3); p.pop();
    chimney(p, -w / 2 + 0.22, H + 0.35, -0.14, 0.66);
  } },
  // a narrow Victorian terrace house: a two-storey bay under its own gable, a slim door, a tall party-wall stack
  terrace: { w: 1.18, d: 1.5, h: 1.95, party: true, build(p) {
    const w = 1.18, d = 1.4, H = 2 * SH + 0.06;
    sides(p, w, d, (k, s) => { wall(p, -s / 2, s / 2, 0, 0, H); if (k === 'S') { bay(p, -0.2, 0, 0.66, SH, 2, 0.22, { rise: 0.02, lead: true }); doorAt(p, 0.4, 0.25, 0.47, 'door', { hood: true }); windowAt(p, 0.4, SH + 0.16, 0.22, 0.32, 'sashA', { hood: true }); } else if (k === 'N') { row(p, s, 2, SH + 0.14, 0.26, 0.32, ['sashA', 'sashB']); row(p, s, 2, 0.14, 0.3, 0.32, ['sashC', 'sashA']); } });
    p.box(0, SH - 0.015, d / 2 + 0.01, w, 0.035, 0.03, { role: 0, tone: TONE.cream, noBack: true });
    gableRoof(p, w, d, H, 0.62, { ov: 0.12, verge: 0.0 });
    // the front gable over the bay
    p.push(-0.2, H - 0.02, d / 2 + 0.05, Math.PI / 2);
    { const gw = 0.8, gh = 0.5; p.pop(); p.push(-0.2, H - 0.02, d / 2 + 0.06); const hw = gw / 2 + 0.04; for (const s of [-1, 1]) p.poly(s > 0 ? [[hw, -0.02, 0.05], [hw, -0.02, -0.12], [0, gh, -0.62], [0, gh, 0.05]] : [[-hw, -0.02, -0.12], [-hw, -0.02, 0.05], [0, gh, 0.05], [0, gh, -0.62]], { role: ROLE.roof, layer: 0, uv: s > 0 ? [[0, 0.6], [0.2, 0.6], [0.65, 0], [0, 0]] : [[0.2, 0.6], [0, 0.6], [0, 0], [0.65, 0]] }); p.poly([[-gw / 2, 0, 0], [gw / 2, 0, 0], [0, gh * 0.95, 0]], { role: ROLE.trim, layer: LAYER.render, ao: [0.8, 0.8, 0.9] }); sprite(p, 0, 0.08, 0.2, 0.22, SPR.arch, { z: 0.012 }); for (const s of [-1, 1]) { const A = [s * hw, -0.09, 0.055], B = [0, gh - 0.07, 0.055], C = [0, gh + 0.02, 0.055], D = [s * hw, 0, 0.055]; p.poly(s > 0 ? [A, D, C, B] : [A, B, C, D], { role: 0, tone: TONE.cream }); } p.pop(); }
    chimney(p, w / 2 - 0.1, H + 0.3, -0.1, 0.56, { w: 0.18, d: 0.34, pots: 3 });
  } },
  // a three-storey town house: rusticated stone foot, tall windows, a cornice, a slate mansard with dormers
  town: { w: 1.32, d: 1.5, h: 2.35, party: true, build(p) {
    const w = 1.32, d = 1.42, H = 3 * SH + 0.02;
    sides(p, w, d, (k, s) => {
      wall(p, -s / 2, s / 2, 0, 0, H);
      if (k === 'S') { p.poly([[-s / 2, 0, 0.014], [s / 2, 0, 0.014], [s / 2, SH, 0.014], [-s / 2, SH, 0.014]], { layer: LAYER.stone, role: ROLE.trim, ao: [0.66, 0.66, 1, 1] }); doorAt(p, -0.38, 0.28, 0.46, 'doorGlass', { hood: true }); for (const x of [0.08, 0.44]) windowAt(p, x, 0.13, 0.25, 0.33, 'arch', { z: 0.03 }); row(p, s, 3, SH + 0.1, 0.25, 0.4, ['tallA', 'tallB'], { hood: true }); if (!p.lod) for (const x of [-0.44, 0, 0.44]) p.box(x, SH + 0.1, 0.07, 0.3, 0.12, 0.09, { role: 0, tone: TONE.iron, noBack: true, noTop: true }); row(p, s, 3, 2 * SH + 0.1, 0.23, 0.32, ['sashA', 'sashB', 'sashA']); }
      else if (k === 'N') for (let y = 0; y < 3; y++) row(p, s, 2, y * SH + 0.13, 0.26, 0.32, ['sashA', 'sashB', 'shelf']);
    });
    band(p, w, d, SH - 0.01, 0.05, 0.035); band(p, w, d, H - 0.05, 0.09, 0.08);
    ringRoof(p, w + 0.04, d + 0.04, [[0, H + 0.04], [0.12, H + 0.3], [0.2, H + 0.5], [0.52, H + 0.62]], { edge: 0, layer: LAYER.slate });
    for (const x of [-0.34, 0.34]) dormer(p, x, H + 0.13, d / 2 - 0.06, 0.28, 0.27, 0.24, 'arch', { flat: false });
    chimney(p, w / 2 - 0.1, H + 0.3, 0, 0.52, { w: 0.16, d: 0.5, pots: 4 });
  } },
  // a gable-fronted villa: a big front gable with a bay below, a lower wing with the door and porch, garage door beside
  gablefront: { w: 2.2, d: 1.75, h: 1.95, build(p) {
    const H = 2 * SH, gw = 1.16, d = 1.55;
    p.push(-0.42, 0, 0.0);
    sides(p, gw, d, (k, s) => { wall(p, -s / 2, s / 2, 0, 0, H, k === 'S' || k === 'N' ? { top: 0.95 } : {}); if (k === 'S') { bay(p, 0, 0, 0.8, SH, 1, 0.24, { rise: 0.13 }); row(p, s * 0.86, 2, SH + 0.15, 0.27, 0.33, ['sashA', 'sashB'], { shutters: true }); } else if (k === 'N') { row(p, s, 2, SH + 0.14, 0.27, 0.32, ['sashB', 'sashA']); windowAt(p, 0, 0.1, 0.5, 0.38, 'sashC'); } else if (k === 'W') { row(p, s, 3, SH + 0.14, 0.24, 0.32, ['sashA', 'sashB', 'sashA']); row(p, s, 2, 0.14, 0.26, 0.32, ['sashB', 'shelf']); } });
    p.push(0, 0, 0, Math.PI / 2); gableRoof(p, d, gw, H, 0.74, { ov: 0.14, verge: 0.13 }); p.pop();
    p.push(0, 0, d / 2); p.poly([[-gw * 0.34, H + 0.0, 0.012], [gw * 0.34, H, 0.012], [0, H + 0.5, 0.012]], { layer: LAYER.board, role: ROLE.trim, ao: 0.95 }); windowAt(p, 0, H + 0.08, 0.2, 0.24, 'arch', { bare: true }); p.pop();
    p.pop();
    p.push(0.63, 0, -0.12);
    const w2 = 0.98, d2 = 1.2, H2 = SH + 0.3;
    sides(p, w2, d2, (k, s) => { if (k === 'W') return; wall(p, -s / 2, s / 2, 0, 0, H2); if (k === 'S') { doorAt(p, -0.24, 0.26, 0.46, 'doorGlass'); windowAt(p, 0.24, 0.15, 0.32, 0.32, 'sashC', { flowers: 1 }); } else if (k === 'E') row(p, s, 2, 0.16, 0.26, 0.32, ['sashA', 'sashB']); else windowAt(p, 0, 0.16, 0.4, 0.32, 'sashC'); });
    p.push(-0.14, 0, 0); gableRoof(p, w2 + 0.28, d2, H2, 0.58, { ov: 0.15, ends: [1] }); p.pop();
    dormer(p, 0.12, H2 + 0.13, d2 / 2 - 0.1, 0.32, 0.24, 0.3, 'sashA');
    p.push(-0.24, 0, d2 / 2); porch(p, 0, 0.46, 0.5, 0.3); p.pop();
    p.pop();
    chimney(p, 0.14, H + 0.1, -0.3, 0.72, { w: 0.2, d: 0.2 });
  } },
  // a hipped villa: symmetrical, two storeys, two stacks, a columned porch with a balcony over it
  villa: { w: 2.1, d: 1.75, h: 1.85, build(p) {
    const w = 1.86, d = 1.5, H = 2 * SH + 0.03;
    sides(p, w, d, (k, s) => { wall(p, -s / 2, s / 2, 0, 0, H); if (k === 'S') { row(p, s, 3, 0.13, 0.32, 0.36, ['sashC'], { skip: [1], shutters: true }); row(p, s, 3, SH + 0.13, 0.27, 0.34, ['sashA', 'tallA', 'sashB'], { each: (q) => ({ shutters: q !== 1, flowers: q === 2 ? 2 : 0 }) }); doorAt(p, 0, 0.32, 0.47, 'doorDouble'); } else if (k === 'N') { row(p, s, 3, SH + 0.13, 0.26, 0.33, ['sashB', 'sashA']); row(p, s, 3, 0.13, 0.28, 0.34, ['sashC', 'doorGlass', 'sashA']); } else { row(p, s, 2, SH + 0.13, 0.26, 0.33, ['sashA', 'sashB']); row(p, s, 2, 0.13, 0.26, 0.33, ['sashB', 'shelf']); } });
    band(p, w, d, SH - 0.005, 0.035, 0.02);
    hipRoof(p, w, d, H, 0.72, 0.17);
    p.push(0, 0, d / 2);
    p.box(0, 0, 0.16, 0.66, 0.045, 0.36, { layer: LAYER.stone, role: 0, tone: TONE.stone, noBack: true });
    for (const x of [-0.27, 0.27]) p.tube(x, 0.045, 0.27, 0.032, 0.028, 0.46, 6, { role: 0, tone: TONE.white });
    p.box(0, 0.5, 0.15, 0.66, 0.05, 0.34, { role: 0, tone: TONE.cream, noBack: true, bottom: true });
    if (!p.lod) { for (const x of [-0.3, -0.18, -0.06, 0.06, 0.18, 0.3]) p.box(x, 0.55, 0.3, 0.022, 0.11, 0.022, { role: 0, tone: TONE.white }); p.box(0, 0.66, 0.3, 0.66, 0.022, 0.03, { role: 0, tone: TONE.white }); }
    p.pop();
    for (const x of [-1, 1]) chimney(p, x * (w / 2 - 0.42), H + 0.42, -0.1, 0.5, { w: 0.2, d: 0.18 });
    dormer(p, 0, H + 0.17, d / 2 - 0.12, 0.34, 0.25, 0.34, 'round');
  } },
  // a corner shop: a painted front with a striped awning, a flat above with a parapet and a stepped Dutch gable
  shop: { w: 1.72, d: 1.6, h: 2.1, build(p) {
    const w = 1.62, d = 1.5, H = 2 * SH + 0.2;
    sides(p, w, d, (k, s) => { wall(p, -s / 2, s / 2, 0, 0, H); if (k === 'S') { shopFront(p, 0, s * 0.92, 0.5, 0); awning(p, 0, 0.72, s * 0.94, 0.36, 0.17); row(p, s, 3, 0.8, 0.26, 0.34, ['sashA', 'sashB', 'sashA'], { hood: true, each: (q) => ({ hood: true, flowers: q === 1 ? 1 : 0 }) }); } else if (k === 'E' || k === 'W') { row(p, s, 2, 0.8, 0.26, 0.34, ['sashB', 'sashA']); windowAt(p, 0.3, 0.14, 0.4, 0.36, 'shelf'); doorAt(p, -0.4, 0.26, 0.46, 'door'); } else { row(p, s, 3, 0.8, 0.24, 0.32, ['sashA', 'sashB']); doorAt(p, 0.4, 0.26, 0.46, 'door'); windowAt(p, -0.3, 0.16, 0.3, 0.3, 'sashA'); } });
    flatRoof(p, w, d, H, { par: 0.13 });
    p.push(0, H + 0.13, d / 2 - 0.03);
    for (const [gw, y, gh] of [[0.92, 0, 0.17], [0.62, 0.17, 0.15], [0.32, 0.32, 0.13]]) { p.box(0, y, 0, gw, gh, 0.1, { ...wallO }); p.box(0, y + gh, 0, gw + 0.05, 0.035, 0.14, { role: 0, tone: TONE.cream }); }
    sprite(p, 0, 0.1, 0.22, 0.22, SPR.round, { z: 0.065 });
    p.pop();
    acUnit(p, -0.4, H, -0.3); p.box(0.36, H, -0.36, 0.4, 0.26, 0.36, { layer: LAYER.board, role: ROLE.trim }); p.box(0.36, H + 0.26, -0.36, 0.46, 0.04, 0.42, { role: 0, tone: TONE.lead });
    chimney(p, -w / 2 + 0.14, H, 0.1, 0.42, { pots: 2 });
  } },
  // the cafe on the corner: a long shop front with two awnings under a hipped, dormered tile roof
  cafe: { w: 2.45, d: 1.7, h: 2.0, build(p) {
    const w = 2.3, d = 1.5, H = 2 * SH + 0.16;
    sides(p, w, d, (k, s) => { wall(p, -s / 2, s / 2, 0, 0, H); if (k === 'S') { shopFront(p, -s / 4 - 0.01, s * 0.46, 0.5, 4); shopFront(p, s / 4 + 0.01, s * 0.46, 0.5, 1, { sign: 6 }); awning(p, -s / 4 - 0.01, 0.72, s * 0.47, 0.38, 0.17); awning(p, s / 4 + 0.01, 0.72, s * 0.47, 0.38, 0.17); row(p, s, 5, 0.79, 0.25, 0.34, ['sashA', 'sashB', 'sashC'], { each: (q) => ({ shutters: true, flowers: q % 2 ? 0 : 1 + q / 2 }) }); } else if (k === 'N') { row(p, s, 4, 0.79, 0.25, 0.33, ['sashB', 'sashA']); row(p, s, 3, 0.14, 0.3, 0.34, ['shelf', 'doorGlass', 'sashC']); } else { row(p, s, 2, 0.79, 0.25, 0.34, ['sashA', 'sashB'], { shutters: true }); windowAt(p, 0.2, 0.12, 0.6, 0.4, 'shelf'); } });
    hipRoof(p, w, d, H, 0.68, 0.16);
    for (const x of [-0.6, 0, 0.6]) dormer(p, x, H + 0.13, d / 2 - 0.08, 0.32, 0.25, 0.3, 'sashA');
    chimney(p, -w / 2 + 0.5, H + 0.3, -0.2, 0.56, { w: 0.24 }); chimney(p, w / 2 - 0.5, H + 0.3, -0.2, 0.56, { w: 0.24 });
  } },
  // a tall merchant's house with a stepped gable to the street and a hoist beam
  gabled: { w: 1.14, d: 1.6, h: 2.45, party: true, build(p) {
    const w = 1.12, d = 1.5, H = 3 * SH + 0.05;
    sides(p, w, d, (k, s) => { wall(p, -s / 2, s / 2, 0, 0, H, k === 'S' || k === 'N' ? { top: 1 } : {}); if (k === 'S') { doorAt(p, -0.28, 0.27, 0.47, 'doorGlass'); windowAt(p, 0.2, 0.13, 0.42, 0.36, 'shelf'); row(p, s, 2, SH + 0.12, 0.3, 0.36, ['sashA', 'sashB'], { hood: true }); row(p, s, 2, 2 * SH + 0.12, 0.3, 0.35, ['sashB', 'sashA'], { hood: true }); } else if (k === 'N') for (let y = 0; y < 3; y++) row(p, s, 2, y * SH + 0.13, 0.27, 0.32, ['sashA', 'sashB']); });
    band(p, w, d, SH, 0.035, 0.02);
    p.push(0, 0, 0, Math.PI / 2); gableRoof(p, d - 0.12, w, H, 0.72, { ov: 0.08, verge: -0.02, vergeH: 0.02 }); p.pop();
    for (const f of [1, -1]) { p.push(0, H - 0.02, f * (d / 2 - 0.05), f > 0 ? 0 : Math.PI); for (const [gw, y, gh] of [[1.12, 0, 0.17], [0.86, 0.17, 0.2], [0.6, 0.37, 0.2], [0.34, 0.57, 0.24]]) { p.box(0, y, 0, gw, gh, 0.1, { ...wallO, sh: [1, 1] }); p.box(0, y + gh, 0, gw + 0.05, 0.03, 0.14, { role: 0, tone: TONE.cream }); } sprite(p, 0, 0.12, 0.26, 0.32, SPR.arch, { z: 0.065 }); if (f > 0 && !p.lod) p.box(0, 0.6, 0.16, 0.05, 0.05, 0.28, { role: 0, tone: TONE.woodDk }); p.pop(); }
    chimney(p, w / 2 - 0.12, H + 0.3, -0.36, 0.56, { w: 0.16, d: 0.2 });
  } },
  // a semi-detached pair: twin front gables, a shared roof, two doors in the middle
  pair: { w: 2.6, d: 1.65, h: 1.85, build(p) {
    const w = 2.44, d = 1.4, H = 2 * SH + 0.02;
    sides(p, w, d, (k, s) => { wall(p, -s / 2, s / 2, 0, 0, H); if (k === 'S') { for (const q of [-1, 1]) { doorAt(p, q * 0.18, 0.25, 0.46, 'door', { hood: true }); windowAt(p, q * 0.2, SH + 0.14, 0.24, 0.3, 'sashA'); } } else if (k === 'N') { row(p, s, 4, SH + 0.13, 0.26, 0.32, ['sashA', 'sashB']); row(p, s, 4, 0.13, 0.3, 0.34, ['sashC', 'doorGlass', 'doorGlass', 'sashC']); } else { windowAt(p, 0, SH + 0.13, 0.26, 0.32, 'sashB'); windowAt(p, 0.2, 0.13, 0.26, 0.32, 'sashA'); } });
    gableRoof(p, w, d, H, 0.7, { ov: 0.14, verge: 0.1 });
    for (const q of [-1, 1]) {
      const gw = 0.8, out = 0.16, gh = 0.52; p.push(q * 0.76, 0, d / 2 + out);
      wall(p, -gw / 2, gw / 2, 0, 0, H, { top: 1 });
      for (const s of [-1, 1]) p.poly(s > 0 ? [[gw / 2, 0, 0], [gw / 2, 0, -out], [gw / 2, H, -out], [gw / 2, H, 0]] : [[-gw / 2, 0, -out], [-gw / 2, 0, 0], [-gw / 2, H, 0], [-gw / 2, H, -out]], { ...wallO, ao: 0.9 });
      bay(p, 0, 0, 0.62, SH, 1, 0.16, { rise: 0.1 }); windowAt(p, 0, SH + 0.13, 0.4, 0.34, 'sashC', { flowers: q > 0 ? 1 : 0 });
      p.poly([[-gw / 2, H, 0], [gw / 2, H, 0], [0, H + gh, 0]], { layer: LAYER.clay, role: ROLE.roof, tone: [0.95, 0.9, 0.88], ao: [0.9, 0.9, 0.8] });
      const hw = gw / 2 + 0.09; for (const s of [-1, 1]) { p.poly(s > 0 ? [[hw, H - 0.05, 0.09], [hw, H - 0.05, -0.3], [0, H + gh + 0.04, -0.72], [0, H + gh + 0.04, 0.09]] : [[-hw, H - 0.05, -0.3], [-hw, H - 0.05, 0.09], [0, H + gh + 0.04, 0.09], [0, H + gh + 0.04, -0.72]], { role: ROLE.roof, layer: 0, uv: s > 0 ? [[0, 0.7], [0.4, 0.7], [0.8, 0], [0, 0]] : [[0.4, 0.7], [0, 0.7], [0, 0], [0.8, 0]] }); const A = [s * hw, H - 0.13, 0.095], B = [0, H + gh - 0.05, 0.095], C = [0, H + gh + 0.05, 0.095], D = [s * hw, H - 0.04, 0.095]; p.poly(s > 0 ? [A, D, C, B] : [A, B, C, D], { role: 0, tone: TONE.cream }); }
      p.pop();
    }
    chimney(p, 0, H + 0.42, -0.06, 0.52, { w: 0.42, d: 0.2, pots: 4 });
  } },
  // flats: four storeys of render over a brick foot, balconies, a stair tower, a roof terrace with a pergola and plants
  flats: { w: 2.9, d: 2.0, h: 2.6, build(p) {
    const w = 2.7, d = 1.8, n = 4, H = n * SH + 0.06;
    sides(p, w, d, (k, s) => {
      wall(p, -s / 2, s / 2, 0, 0, H);
      if (k === 'S' || k === 'N') {
        p.poly([[-s / 2, 0, 0.012], [s / 2, 0, 0.012], [s / 2, SH * 0.98, 0.012], [-s / 2, SH * 0.98, 0.012]], { layer: LAYER.brick, role: 0, tone: TONE.brick, ao: [0.66, 0.66, 1, 1] });
        for (let y = 0; y < n; y++) for (let q = 0; q < 5; q++) { const x = -s / 2 + (s / 5) * (q + 0.5); if (q === 2) continue; const bal = y > 0 && (q === 0 || q === 4); if (y === 0 && k === 'S') windowAt(p, x, 0.12, 0.34, 0.34, q % 2 ? 'shelf' : 'sashC', { z: 0.026 }); else windowAt(p, x, y * SH + (bal ? 0.05 : 0.13), bal ? 0.34 : 0.27, bal ? 0.42 : 0.33, bal ? 'doorDouble' : (y + q) % 2 ? 'sashA' : 'sashB', { bare: bal, z: 0.026 }); if (bal) balcony(p, x, y * SH + 0.04, 0.48, 0.22); }
        // the glazed stair with its canopy
        p.poly([[-0.24, 0.5, 0.05], [0.24, 0.5, 0.05], [0.24, H - 0.1, 0.05], [-0.24, H - 0.1, 0.05]], { role: ROLE.trim, ao: 0.95 });
        for (let y = 1; y < n; y++) sprite(p, 0, y * SH + 0.03, 0.36, SH * 0.88, SPR.lattice, { z: 0.06 });
        doorAt(p, 0, 0.42, 0.46, 'doorDouble', {}); p.box(0, 0.5, 0.14, 0.66, 0.045, 0.3, { role: 0, tone: TONE.cream, noBack: true, bottom: true });
      } else for (let y = 0; y < n; y++) row(p, s, 3, y * SH + 0.13, 0.26, 0.33, ['sashA', 'sashB', 'shelf']);
    });
    band(p, w, d, SH - 0.02, 0.05, 0.03); band(p, w, d, H - 0.02, 0.06, 0.05);
    flatRoof(p, w, d, H, { par: 0.14 });
    p.push(0, H, 0); p.box(0, 0, -0.35, 0.72, 0.4, 0.6, { ...wallO }); p.box(0, 0.4, -0.35, 0.82, 0.05, 0.7, { role: 0, tone: TONE.cream }); acUnit(p, -0.7, 0, -0.45); acUnit(p, -1.02, 0, -0.45);
    p.box(0.78, 0, 0.1, 0.9, 0.02, 1.1, { layer: LAYER.planks, role: 0, tone: TONE.wood });
    for (const [x, z, L, D] of [[0.36, 0.1, 0.1, 1.0], [0.8, 0.68, 0.8, 0.1]]) { p.box(x, 0, z, L, 0.12, D, { layer: LAYER.planks, role: 0, tone: TONE.woodDk }); const m = 5; for (let q = 0; q < m; q++) p.blob(x + (L > D ? (q / (m - 1) - 0.5) * L * 0.9 : 0), 0.15, z + (D > L ? (q / (m - 1) - 0.5) * D * 0.9 : 0), 0.09, 0.09, 0.09, { layer: LAYER.grass, tone: q % 2 ? TONE.green : TONE.greenDk }, 5); }
    if (!p.lod) { for (const x of [0.5, 1.12]) for (const z of [-0.3, 0.4]) p.box(x, 0, z, 0.03, 0.36, 0.03, { tone: TONE.wood }); for (let q = 0; q < 6; q++) p.box(0.81, 0.36, -0.32 + q * 0.145, 0.76, 0.025, 0.03, { tone: TONE.wood }); }
    p.pop();
  } },
  // an office of the thirties: brick piers, stacked windows, two set-backs with copings, a copper lantern
  office: { w: 2.3, d: 2.0, h: 3.6, build(p) {
    const tier = (w, d, y, n, c, cd) => { p.push(0, y, 0); const H = n * SH; sides(p, w, d, (k, s) => { wall(p, -s / 2, s / 2, 0, 0, H, { foot: y ? 0.75 : 0.6, top: 0.85 }); const m = k === 'E' || k === 'W' ? cd : c, g = s / m; for (let q = 0; q < m; q++) for (let r = 0; r < n; r++) if (!(y === 0 && r === 0)) windowAt(p, -s / 2 + g * (q + 0.5), r * SH + 0.1, g * 0.6, 0.38, (q * 3 + r) % 4 ? 'tallB' : 'tallA', { bare: true, z: 0.012 }); for (let q = 0; q <= m; q++) p.box(-s / 2 + g * q, 0, 0.02, 0.09, H + 0.02, 0.07, { role: ROLE.trim, noBack: true }); }); flatRoof(p, w, d, H, { par: 0.1 }); p.pop(); };
    tier(2.1, 1.8, 0, 4, 5, 4); 
    p.push(0, 0, 0.9); shopFront(p, -0.62, 0.72, 0.44, 5, { sign: 7 }); shopFront(p, 0.62, 0.72, 0.44, 1, { sign: 1 }); doorAt(p, 0, 0.42, 0.46, 'doorDouble'); p.box(0, 0.52, 0.14, 0.62, 0.05, 0.3, { tone: TONE.cream, noBack: true, bottom: true }); p.pop();
    tier(1.5, 1.24, 4 * SH, 1.0 | 0 || 1, 4, 3);
    p.push(0, 5 * SH + 0.02, 0); p.box(0, 0, 0, 0.78, 0.36, 0.66, { role: ROLE.trim }); for (const [, ry, sx, sz] of SIDES) { p.push(sx * 0.39, 0, sz * 0.33, ry); sprite(p, 0, 0.05, 0.4, 0.28, SPR.lattice, { z: 0.012 }); p.pop(); } p.push(0, 0.36, 0); ringRoof(p, 0.9, 0.78, [[0, 0], [0.16, 0.16], [0.3, 0.24], [0.39, 0.52]], { role: 0, tone: TONE.verdigris, layer: LAYER.seam }); p.pop(); p.pop();
    acUnit(p, -0.86, 4 * SH, 0.3); acUnit(p, 0.86, 4 * SH, -0.4);
  } },
  // a works: three sawtooth bays with north lights, a brick front with a roller door, a round stack
  works: { w: 3.3, d: 2.7, h: 2.4, build(p) {
    const w = 3.1, d = 2.4, H = 0.86, n = 3, bw = w / n;
    sides(p, w, d, (k, s) => { wall(p, -s / 2, s / 2, 0, 0, H, { top: 0.85 }); if (k === 'S') { windowAt(p, -1.05, 0.2, 0.66, 0.44, 'lattice'); sprite(p, 0, 0, 0.7, 0.62, SPR.garage, { role: ROLE.accent }); windowAt(p, 1.0, 0.2, 0.44, 0.4, 'shelf'); doorAt(p, 0.6, 0.26, 0.48, 'door'); } else row(p, s, 3, 0.24, 0.6, 0.42, ['lattice']); for (let q = 0; q <= 3; q++) p.box(-s / 2 + (s / 3) * q, 0, 0.02, 0.12, H + 0.04, 0.08, { role: ROLE.wall, noBack: true }); });
    band(p, w, d, H - 0.02, 0.07, 0.04);
    for (let q = 0; q < n; q++) { const x0 = -w / 2 + q * bw, x1 = x0 + bw, xr = x0 + 0.2, y = H + 0.05, r = 0.54, z = d / 2 - 0.03;
      p.poly([[xr, y + r, z], [xr, y + r, -z], [x1, y, -z], [x1, y, z]].reverse(), { role: ROLE.roof, layer: LAYER.seam, uv: [[z, 1], [-z, 1], [-z, 0], [z, 0]], ao: [0.8, 0.8, 1, 1] });
      p.poly([[x0, y, -z], [x0, y, z], [xr, y + r, z], [xr, y + r, -z]], { role: 0, tone: TONE.cream });
      for (let g = 0; g < 4; g++) { const a = -z + 0.06 + g * ((2 * z - 0.12) / 4), b = a + (2 * z - 0.12) / 4 - 0.05, m = 0.012; p.poly([[x0 + 0.03 - m, y + 0.08, a], [x0 + 0.03 - m, y + 0.08, b], [xr - 0.03 - m, y + r - 0.07, b], [xr - 0.03 - m, y + r - 0.07, a]], { layer: LAYER.spr, win: 0.13 + ((g * 0.37 + q * 0.21) % 0.8), uv: [[0.755, 0.995], [0.995, 0.995], [0.995, 0.755], [0.755, 0.755]] }); }
      for (const s of [-1, 1]) p.poly(s > 0 ? [[x0, y, z], [x1, y, z], [xr, y + r, z]] : [[x1, y, -z], [x0, y, -z], [xr, y + r, -z]], { ...wallO, ao: 0.9 });
      p.box(xr, y + r - 0.02, 0, 0.08, 0.05, 2 * z + 0.06, { tone: TONE.cream }); }
    p.push(w / 2 - 0.3, 0, -d / 2 - 0.0); p.box(0, 0, 0, 0.44, 0.5, 0.44, { layer: LAYER.brick, tone: TONE.brickDk }); p.tube(0, 0.5, 0, 0.17, 0.115, 1.7, 10, { layer: LAYER.brick, tone: TONE.brick, noTop: true }); p.tube(0, 2.1, 0, 0.145, 0.145, 0.07, 10, { tone: TONE.cream }); p.pop();
  } },
  // the church: nave, aisles' buttresses, a square tower with a slate broach spire
  church: { w: 3.2, d: 1.9, h: 4.3, build(p) {
    const w = 2.2, d = 1.2, H = 1.0; p.push(0.45, 0, 0);
    sides(p, w, d, (k, s) => { wall(p, -s / 2, s / 2, 0, 0, H, { layer: LAYER.stone, role: 0, tone: TONE.stone }); if (k === 'S' || k === 'N') { row(p, s, 4, 0.26, 0.26, 0.5, ['arch'], { bare: true }); for (let q = 0; q <= 4; q++) p.box(-s / 2 + (s / 4) * q, 0, 0.06, 0.1, 0.72, 0.14, { layer: LAYER.stone, tone: TONE.stone, noBack: true }); } else sprite(p, 0, 0.36, 0.5, 0.62, SPR.arch, {}); });
    gableRoof(p, w, d, H, 0.98, { ov: 0.12, verge: 0.06 }); p.pop();
    p.push(-1.02, 0, 0); const T = 0.8, th = 2.05;
    sides(p, T, T, (k, s) => { wall(p, -s / 2, s / 2, 0, 0, th, { layer: LAYER.stone, role: 0, tone: TONE.stone }); if (k !== 'E') doorAt(p, 0, 0.36, 0.58, k === 'S' ? 'doorDouble' : 'door'); sprite(p, 0, 0.86, 0.22, 0.36, SPR.arch, {}); sprite(p, 0, 1.52, 0.3, 0.38, SPR.vent, { win: 0 }); if (k === 'S') sprite(p, 0, 1.24, 0.26, 0.26, SPR.clock, { win: 0.1 }); for (const e of [-1, 1]) p.box(e * (s / 2 - 0.02), 0, 0.03, 0.13, th * 0.86, 0.1, { layer: LAYER.stone, tone: TONE.stone, noBack: true }); });
    band(p, T, T, 1.46, 0.045, 0.04); band(p, T, T, th - 0.03, 0.09, 0.07);
    for (const x of [-1, 1]) for (const z of [-1, 1]) { p.push(x * (T / 2 - 0.02), th + 0.05, z * (T / 2 - 0.02)); ringRoof(p, 0.13, 0.13, [[0, 0.12], [0.065, 0.34]], { role: 0, tone: TONE.stone, layer: LAYER.render, edge: 0.12, edgeTone: TONE.stone, hips: false }); p.pop(); }
    p.push(0, th + 0.05, 0); ringRoof(p, T - 0.04, T - 0.04, [[0, 0], [0.1, 0.12], [0.2, 0.5], [0.38, 1.85]], { layer: LAYER.slate, edge: 0 }); p.blob(0, 1.88, 0, 0.035, 0.05, 0.035, { tone: TONE.yellow }); p.box(0, 1.9, 0, 0.018, 0.2, 0.018, { tone: TONE.iron }); p.box(0, 2.02, 0, 0.1, 0.018, 0.018, { tone: TONE.iron }); p.pop();
    p.pop();
  } },
  // the town hall: a stone front with a portico, hipped roof with a lantern, a 4 m clock tower with a copper cap
  hall: { w: 4.2, d: 2.4, h: 5.0, build(p) {
    const w = 3.2, d = 1.9, H = 1.34, S0 = { layer: LAYER.stone, role: 0, tone: [0.9, 0.85, 0.76] };
    p.push(0.45, 0, -0.1);
    sides(p, w, d, (k, s) => { wall(p, -s / 2, s / 2, 0, 0, H, S0); const n = k === 'S' || k === 'N' ? 7 : 4; row(p, s, n, 0.12, 0.26, 0.42, ['arch'], { bare: true, skip: k === 'S' ? [3] : [] }); row(p, s, n, 0.76, 0.26, 0.42, ['tallA', 'tallB'], { hood: true }); });
    band(p, w, d, 0.62, 0.05, 0.035); band(p, w, d, H - 0.06, 0.11, 0.08); hipRoof(p, w, d, H + 0.05, 0.78, 0.12, {});
    p.push(0, 0, d / 2); p.box(0, 0, 0.26, 1.2, 0.09, 0.6, { ...S0, noBack: true }); doorAt(p, 0, 0.42, 0.6, 'doorDouble', { flush: true }); for (const x of [-0.48, -0.17, 0.17, 0.48]) p.tube(x, 0.09, 0.42, 0.042, 0.036, 0.84, 8, { tone: TONE.white }); p.box(0, 0.93, 0.24, 1.16, 0.1, 0.5, { tone: TONE.cream, noBack: true, bottom: true });
    { const y = 1.03, g = 0.3, hw = 0.6; p.poly([[-hw, y, 0.49], [hw, y, 0.49], [0, y + g, 0.49]], { tone: TONE.cream, ao: 0.92 }); for (const s of [-1, 1]) p.poly(s > 0 ? [[hw + 0.03, y, 0.52], [hw + 0.03, y, -0.05], [0, y + g + 0.03, -0.05], [0, y + g + 0.03, 0.52]] : [[-hw - 0.03, y, -0.05], [-hw - 0.03, y, 0.52], [0, y + g + 0.03, 0.52], [0, y + g + 0.03, -0.05]], { layer: LAYER.seam, tone: TONE.verdigris }); }
    p.pop(); p.pop();
    p.push(-1.55, 0, 0.32); const T = 0.92, th = 3.1;
    sides(p, T, T, (k, s) => { wall(p, -s / 2, s / 2, 0, 0, th, S0); for (const y of [0.3, 0.95, 1.6]) sprite(p, 0, y, 0.24, 0.42, SPR.arch, {}); sprite(p, 0, 2.3, 0.6, 0.6, SPR.clock, { win: 0.1, z: 0.03 }); for (const e of [-1, 1]) p.box(e * (s / 2 - 0.05), 0, 0.02, 0.12, th, 0.06, { ...S0, noBack: true }); });
    band(p, T, T, 2.16, 0.07, 0.07); band(p, T, T, th - 0.03, 0.1, 0.1);
    p.push(0, th + 0.07, 0); p.box(0, 0, 0, 0.66, 0.36, 0.66, { ...S0 }); for (const [, ry, sx, sz] of SIDES) { p.push(sx * 0.33, 0, sz * 0.33, ry); sprite(p, 0, 0.03, 0.34, 0.3, SPR.arch, { z: 0.012 }); p.pop(); } p.push(0, 0.36, 0); ringRoof(p, 0.86, 0.86, [[0, 0], [0.08, 0.16], [0.2, 0.32], [0.3, 0.5], [0.42, 1.05]], { role: 0, tone: TONE.verdigris, layer: LAYER.seam, edge: 0.05 }); p.blob(0, 1.1, 0, 0.05, 0.06, 0.05, { tone: TONE.yellow }); p.box(0, 1.14, 0, 0.02, 0.26, 0.02, { tone: TONE.iron }); p.pop(); p.pop(); p.pop();
  } },
};
// a market stall: a striped canopy on four posts over a counter of produce
KINDS.stall = { w: 0.7, d: 0.6, h: 0.5, build(p) {
  p.box(0, 0, 0, 0.52, 0.2, 0.3, { layer: LAYER.planks, tone: TONE.wood });
  for (let k = 0; k < 6; k++) p.blob(-0.2 + (k % 3) * 0.2, 0.21, k < 3 ? 0.07 : -0.07, 0.07, 0.04, 0.05, { tone: [TONE.red, TONE.yellow, TONE.green][k % 3] }, 4);
  for (const x of [-0.3, 0.3]) for (const z of [-0.2, 0.2]) p.box(x, 0, z, 0.025, 0.44, 0.025, { tone: TONE.cream, noTop: true });
  for (const r of [0, Math.PI]) { p.push(0, 0, 0, r); awning(p, 0, 0.56, 0.72, 0.3, 0.13); p.pop(); }
} };

// Colour schemes: [wall, its surface, roof, its surface, accent]. Soft plaster pastels, warm brick and painted boards
// under terracotta, slate and moss roofs: day values, the material dims and cools them at night.
export const SCHEMES = [
  ['#f0d6b8', 'render', '#dc8a68', 'clay', '#5d8a92'], ['#d99c84', 'brick', '#8d9cb8', 'slate', '#466380'], ['#f7ead0', 'render', '#cf7f69', 'clay', '#9c6470'],
  ['#c3d6c8', 'board', '#b58a72', 'clay', '#b0605a'], ['#e9d8c2', 'stone', '#8494ad', 'slate', '#5d7d66'], ['#dea58c', 'brick', '#c97a62', 'clay', '#f0e4cc'],
  ['#cbd8e8', 'render', '#8f8499', 'slate', '#d6965a'], ['#f3dba4', 'render', '#c9785e', 'clay', '#5d7d9a'], ['#f4efe6', 'board', '#7f91ae', 'slate', '#c2705f'],
  ['#ecc4b4', 'render', '#a07a86', 'slate', '#6a8a7c'], ['#c98a78', 'brick', '#97a88a', 'slate', '#e6d3b0'], ['#dccfe0', 'render', '#d18b70', 'clay', '#7a6a98'],
];
export function buildKind(name, lod = 0) {
  const p = new Pen();
  p.lod = lod;
  KINDS[name].build(p);
  return p.geometry();
}
