// Putting the town together (round 11): the ground (raised pads with real kerbs, paving, lawns, gravel walks; the
// asphalt between them) and the Homes, every building of the town as an instance of one of town-kit.js's kinds.
import * as THREE from './vendor/three.module.js';
import { LAYER, townMaterial, leafMaterial } from './town-mat.js';
import { KINDS, SCHEMES, TONE, buildKind } from './town-kit.js';
import { treeKind, hedgeGeometry } from './town-green.js';

// ---------- ground ----------
export const GROUND = {
  road: { layer: LAYER.asphalt, tone: [0.42, 0.42, 0.47] }, kerb: { layer: LAYER.render, tone: [0.84, 0.79, 0.7] }, walk: { layer: LAYER.flags, tone: [0.72, 0.67, 0.59] },
  setts: { layer: LAYER.setts, tone: [0.6, 0.53, 0.46] }, grass: { layer: LAYER.grass, tone: [0.36, 0.53, 0.2] }, lawn: { layer: LAYER.grass, tone: [0.4, 0.58, 0.23] }, path: { layer: LAYER.path, tone: [0.78, 0.67, 0.5] },
  sand: { layer: LAYER.path, tone: [0.86, 0.71, 0.47] }, soil: { layer: LAYER.path, tone: [0.22, 0.14, 0.1] }, deck: { layer: LAYER.planks, tone: TONE.wood }, stone: { layer: LAYER.stone, tone: [0.7, 0.65, 0.56] },
};
export const outline = (x0, z0, x1, z1, r, n = 4) => { // counter-clockwise seen from above (so it faces up)
  const P = [];
  r = Math.min(r, (x1 - x0) / 2 - 1e-3, (z1 - z0) / 2 - 1e-3);
  if (r < 0.02) return [[x0, z1], [x1, z1], [x1, z0], [x0, z0]];
  for (const [cx, cz, a0] of [[x1 - r, z1 - r, Math.PI / 2], [x1 - r, z0 + r, 0], [x0 + r, z0 + r, -Math.PI / 2], [x0 + r, z1 - r, Math.PI]]) for (let k = 0; k <= n; k++) { const a = a0 - (k / n) * (Math.PI / 2); P.push([cx + Math.cos(a) * r, cz + Math.sin(a) * r]); }
  return P;
};
// a flat patch with rounded corners
export function patchOn(p, x0, z0, x1, z1, y, kind, r = 0, n = 4) { if (x1 - x0 > 0.02 && z1 - z0 > 0.02) p.poly(outline(x0, z0, x1, z1, r, n).map(([x, z]) => [x, y, z]), GROUND[kind] || kind); }
// a convex outline moved in by d (its corners stay where the moved edges meet)
function inset(P, d) {
  const n = P.length, E = P.map((a, i) => { const b = P[(i + 1) % n], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(b[1] - a[1]) / l, -(b[0] - a[0]) / l]; });
  return P.map((p, i) => { const a = E[(i + n - 1) % n], b = E[i], k = d / Math.max(0.35, 1 + a[0] * b[0] + a[1] * b[1]); return [p[0] + (a[0] + b[0]) * k, p[1] + (a[1] + b[1]) * k]; });
}
// a raised pad: kerb stones round it (a side, a soft shoulder and a top), its surface inside
export function padPoly(p, A, y, kind, { kerb = 0.09, foot = -0.014 } = {}) {
  A = A.filter((a, i) => { const b = A[(i + 1) % A.length]; return Math.hypot(a[0] - b[0], a[1] - b[1]) > 0.01; });
  if (A.length < 3) return;
  const B = inset(A, 0.025), C = inset(A, kerb), K = GROUND.kerb;
  for (let i = 0; i < A.length; i++) {
    const j = (i + 1) % A.length, a = A[i], b = A[j], a2 = B[i], b2 = B[j], a3 = C[i], b3 = C[j];
    p.poly([[a[0], foot, a[1]], [b[0], foot, b[1]], [b2[0], y, b2[1]], [a2[0], y, a2[1]]], { ...K, ao: [0.6, 0.6, 1, 1] });
    p.poly([[a2[0], y, a2[1]], [b2[0], y, b2[1]], [b3[0], y, b3[1]], [a3[0], y, a3[1]]], K);
  }
  p.poly(C.map(([x, z]) => [x, y, z]), GROUND[kind] || kind);
}
export function pad(p, x0, z0, x1, z1, y, kind, { r = 0.25, n = 4, ...o } = {}) { if (x1 - x0 > 0.25 && z1 - z0 > 0.25) padPoly(p, outline(x0, z0, x1, z1, r, n), y, kind, o); }
// a winding strip z = f(x) of half width h
export function ribbon(p, f, xa, xb, h, y, kind, step = 0.7) {
  const at = (x) => { const d = (f(x + 0.05) - f(x - 0.05)) / 0.1, l = Math.hypot(1, d); return [x, f(x), -d / l, 1 / l]; };
  const n = Math.max(1, Math.round((xb - xa) / step));
  for (let i = 0; i < n; i++) { const [ax, az, au, av] = at(xa + ((xb - xa) * i) / n), [bx, bz, bu, bv] = at(xa + ((xb - xa) * (i + 1)) / n); p.poly([[ax + au * h, y, az + av * h], [bx + bu * h, y, bz + bv * h], [bx - bu * h, y, bz - bv * h], [ax - au * h, y, az - av * h]], GROUND[kind] || kind); }
}
export function disc(p, x, z, rx, rz, y, kind, n = 18) { p.poly(Array.from({ length: n }, (_, k) => { const a = (-k / n) * Math.PI * 2; return [x + Math.cos(a) * rx, y, z + Math.sin(a) * rz]; }), GROUND[kind] || kind); }
// any three.js geometry in a town surface: uv in metres from its own planes
export function geoPart(p, geo, m, o) {
  const g = (geo.index ? geo.toNonIndexed() : geo.clone()).applyMatrix4(m), P = g.attributes.position, N = g.attributes.normal, v = (i) => [P.getX(i), P.getY(i), P.getZ(i)];
  for (let i = 0; i < P.count; i += 3) p.poly([v(i), v(i + 1), v(i + 2)], { ...o, nrm: [0, 1, 2].map((k) => [N.getX(i + k), N.getY(i + k), N.getZ(i + k)]), ao: o.aoY ? [0, 1, 2].map((k) => o.aoY(P.getY(i + k))) : o.ao });
  g.dispose();
}
export const groundMaterial = (u) => townMaterial({ ground: u });

// ---------- buildings ----------
const lin = (() => { const c = new THREE.Color(), M = new Map(); return (h) => { if (!M.has(h)) { c.set(h); M.set(h, [c.r, c.g, c.b]); } return M.get(h); }; })();
const FRONTS = { // which kinds make a street of each sort; party walls stand shoulder to shoulder
  terrace: ['terrace', 'terrace', 'town', 'gabled', 'terrace', 'town'], villas: ['villa', 'gablefront', 'cottage', 'pair', 'gablefront', 'villa'], old: ['gabled', 'town', 'gabled', 'terrace', 'shop', 'gabled'],
  mixed: ['terrace', 'terrace', 'terrace', 'town', 'town', 'gabled'], shops: ['shop', 'cafe', 'shop', 'gabled', 'town'],
};
export class Homes {
  // near: buildings within this many metres of the centre get every detail
  constructor(centre, near = 33) { this.centre = centre; this.near = near; this.list = []; this.last = -1; }
  scheme(rnd, set) { let k = set ? set[(rnd() * set.length) | 0] : (rnd() * SCHEMES.length) | 0; if (k === this.last) k = set ? set[(set.indexOf(k) + 1) % set.length] : (k + 1 + ((rnd() * (SCHEMES.length - 2)) | 0)) % SCHEMES.length; return (this.last = k); }
  add(kind, x, z, ry, rnd, o = {}) {
    const K = KINDS[kind], s = o.s ?? 1, h = { kind, x, y: o.y ?? 0.03, z, ry, sx: (o.sx ?? 1) * s, sy: (o.sy ?? 1) * s, sz: s, scheme: o.scheme ?? this.scheme(rnd, o.set), seed: rnd(), w: K.w * s * (o.sx ?? 1), d: K.d * s, h: K.h * s * (o.sy ?? 1), far: !!o.far, shop: kind === 'shop' || kind === 'cafe' };
    h.lod = Math.hypot(x - this.centre.x, z - this.centre.y) < this.near || o.hero ? 0 : 1;
    this.list.push(h);
    return h;
  }
  // fill a street front `len` metres long with houses; put(kind, u, stretch) places one with its middle at u (0..len)
  front(rnd, len, sort, put, { s = 1, gap = [0.3, 0.8] } = {}) {
    const K = FRONTS[sort], out = [], party = (k) => !!KINDS[k].party;
    let L = 0, prev = null;
    for (let g = 0; g < 60; g++) {
      let k = K[(rnd() * K.length) | 0];
      if (k === prev && rnd() < 0.7) k = K[(K.indexOf(k) + 1 + ((rnd() * (K.length - 1)) | 0)) % K.length];
      const w = KINDS[k].w * s, sp = !prev ? 0 : party(k) && party(prev) ? 0.0 : gap[0] + rnd() * (gap[1] - gap[0]);
      if (L + sp + w > len + (party(k) ? 0.12 : 0)) { if (L > len * 0.6 || out.length) break; const c = K.find((q) => KINDS[q].w * s <= len) || (len > 1 ? 'terrace' : null); if (!c || out.length) break; out.push([c, 0, KINDS[c].w * s]); L = KINDS[c].w * s; break; }
      out.push([k, sp, w]); L += sp + w; prev = k;
    }
    if (!out.length) return;
    const gaps = out.filter(([, sp]) => sp > 0).length, slack = len - L, stretch = gaps ? 1 : Math.min(1.12, Math.max(0.9, len / L)), extra = gaps ? slack / (gaps + 1) : 0;
    let u = gaps ? extra / 2 : (len - L * stretch) / 2;
    for (const [k, sp, w] of out) { u += sp ? sp + extra : 0; put(k, u + (w * stretch) / 2, stretch); u += w * stretch; }
  }
  // one instanced mesh per kind and level of detail
  build(group) {
    const mat = (this.mat = townMaterial({ inst: true })), sets = new Map(), o = new THREE.Object3D();
    for (const h of this.list) { const k = h.kind + h.lod; if (!sets.has(k)) sets.set(k, []); sets.get(k).push(h); }
    this.sets = [];
    for (const [k, hs] of sets) {
      const geo = buildKind(hs[0].kind, hs[0].lod), m = new THREE.InstancedMesh(geo, mat, hs.length), a = [0, 1, 2].map(() => new Float32Array(hs.length * 4));
      hs.forEach((h, i) => {
        o.position.set(h.x, h.y, h.z); o.rotation.set(0, h.ry, 0); o.scale.set(h.sx, h.sy, h.sz); o.updateMatrix(); m.setMatrixAt(i, o.matrix);
        const [w, wl, r, rl, ac] = SCHEMES[h.scheme % SCHEMES.length];
        a[0].set([...lin(w), LAYER[wl]], i * 4); a[1].set([...lin(r), LAYER[rl]], i * 4); a[2].set([...lin(ac), h.seed], i * 4);
      });
      a.forEach((arr, i) => geo.setAttribute(`aI${i}`, new THREE.InstancedBufferAttribute(arr, 4)));
      m.castShadow = m.receiveShadow = true;
      m.name = k; m.userData.lod = hs[0].lod;
      m.computeBoundingSphere();
      group.add(m);
      this.sets.push(m);
    }
    return this.sets;
  }
}

// ---------- trees ----------
const SPECIES = ['oak', 'lime', 'oak', 'plane', 'lime', 'plane', 'fir', 'cherry', 'oak', 'lime', 'maple', 'lime', 'oak', 'plane', 'lime', 'oak'];
// rows [x, y, z, scale, a, b] (a picks the species, b the shade)
export function plant(group, near, far, bushes, hedges) {
  const mat = leafMaterial(), o = new THREE.Object3D(), c = new THREE.Color();
  const set = (geo, rows, name, tint) => {
    const m = new THREE.InstancedMesh(geo, mat, Math.max(1, rows.length));
    m.count = rows.length;
    rows.forEach(([x, y, z, s, a, b = 0.5, sx = s], i) => { o.position.set(x, y, z); o.rotation.set(0, hedges === rows ? 0 : a * 37, 0); o.scale.set(sx, s * (0.92 + b * 0.16), s); o.updateMatrix(); m.setMatrixAt(i, o.matrix); tint(c, a, b); m.setColorAt(i, c); });
    m.castShadow = m.receiveShadow = true;
    m.name = name;
    m.computeBoundingSphere();
    group.add(m);
    return m;
  };
  const leafy = (q, a, b) => q.setRGB(0.88 + 0.3 * ((b * 7.3) % 1), 0.92 + 0.16 * b, 0.84 + 0.24 * ((b * 3.1) % 1)), kind = (t) => SPECIES[Math.floor(t[4] * SPECIES.length) % SPECIES.length], trees = [], sets = [];
  for (const k of new Set(SPECIES)) { const rows = near.filter((t) => kind(t) === k); if (rows.length) trees.push(set(treeKind(k), rows, k, leafy)); }
  const FAR = { oak: ['oak', 'plane'], lime: ['lime', 'cherry', 'maple'], fir: ['fir'] };
  for (const k in FAR) { const rows = far.filter((t) => FAR[k].includes(kind(t))); if (rows.length) sets.push(set(treeKind(k, 1), rows, `${k}Far`, (q, a, b) => { leafy(q, a, b); if (kind([0, 0, 0, 0, a]) === 'maple') q.setRGB(1.9, 0.95, 0.7); })); }
  if (bushes.length) trees.push(set(treeKind('bush'), bushes, 'bush', leafy));
  if (hedges.length) trees.push(set(hedgeGeometry(), hedges, 'hedge', leafy));
  return { trees, far: sets };
}
