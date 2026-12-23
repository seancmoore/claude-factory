// The town's trees, bushes and hedges (round 11). A crown is a dark core with clumps of leaf cut-outs standing out of it
// in every direction, so its outline is leaves and not a ball; all its normals point out of the crown, so it still
// lights as one soft volume. Species differ in outline, leaf and colour; every tree is an instance.
import * as THREE from './vendor/three.module.js';

const TAU = Math.PI * 2;
const rng = (s) => () => { s |= 0; s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const CELL = { broad: [0, 0], fine: [0.5, 0], needle: [0, 0.5], bloom: [0.5, 0.5] };
const mixc = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

// blobs [x, y, z, r, flatten]; o: leaf cell, n cards per metre of radius, lo / hi colours (inside and foot, top)
export function crownGeometry(o) {
  const P = [], Nn = [], Uv = [], C = [], I = [], r = rng(o.seed || 1), blobs = o.blobs;
  let y0 = 1e9, y1 = -1e9, cx = 0, cy = 0, cz = 0, W = 0;
  for (const [x, y, z, R, f = 1] of blobs) { y0 = Math.min(y0, y - R * f); y1 = Math.max(y1, y + R * f); const w = R ** 3; cx += x * w; cy += y * w; cz += z * w; W += w; }
  cx /= W; cy /= W; cz /= W;
  const lo = o.lo, hi = o.hi, put = (x, y, z, n, u, v, c) => { P.push(x, y, z); Nn.push(n[0], n[1], n[2]); Uv.push(u, v); C.push(c[0], c[1], c[2]); };
  const solid = [0.2, 0.27]; // an opaque spot of the leaf sheet, for trunks and cores
  if (o.trunk) { // a flared trunk
    const [rt, h] = o.trunk, k = 5, rows = [[rt * 1.7, 0], [rt, h * 0.22], [rt * 0.7, h]];
    for (let j = 0; j < 2; j++) for (let i = 0; i < k; i++) { const b = P.length / 3; for (const [q, w] of [[0, 0], [1, 0], [1, 1], [0, 1]]) { const a = ((i + q) / k) * TAU, R = rows[j + w]; put(Math.cos(a) * R[0], R[1], Math.sin(a) * R[0], [Math.cos(a), 0.1, Math.sin(a)], ...solid, mixc([0.2, 0.14, 0.11], [0.42, 0.31, 0.25], (j + w) / 2)); } I.push(b, b + 2, b + 1, b, b + 3, b + 2); }
  }
  for (const [x, y, z, R, f = 1] of blobs) {
    { // the core: a rough ball, dark, so no sky shows through the leaves
      const g = new THREE.IcosahedronGeometry(R * 0.7, o.core ?? 0), q = g.attributes.position, b = P.length / 3;
      for (let i = 0; i < q.count; i++) { const v = [q.getX(i), q.getY(i) * f, q.getZ(i)], l = Math.hypot(...v), t = (y + v[1] - y0) / (y1 - y0); put(x + v[0], y + v[1], z + v[2], v.map((a) => a / l), ...solid, mixc(lo, hi, t * 0.45).map((c) => c * 0.8)); I.push(b + i); }
    }
    const n = Math.max(5, Math.round((o.n ?? 34) * R * R * (o.dens ?? 6)));
    for (let i = 0; i < n; i++) {
      const a = i * 2.399963 + r() * 0.7, uy = 1 - (2 * (i + 0.5)) / n, s = Math.sqrt(1 - uy * uy), d = [Math.cos(a) * s, uy, Math.sin(a) * s];
      const px = x + d[0] * R * 0.74, py = y + d[1] * R * 0.74 * f, pz = z + d[2] * R * 0.74;
      if (blobs.some(([X, Y, Z, Q, F = 1]) => (X !== x || Y !== y || Z !== z) && Math.hypot(px - X, (py - Y) / F, pz - Z) < Q * 0.5)) continue; // buried in a neighbour
      // the card faces outward, tipped a little, turned at random
      const nn = [d[0] + (r() - 0.5) * 0.9, d[1] + (r() - 0.35) * 0.9, d[2] + (r() - 0.5) * 0.9], nl = Math.hypot(...nn), F = nn.map((q) => q / nl);
      const up = Math.abs(F[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0], T = [up[1] * F[2] - up[2] * F[1], up[2] * F[0] - up[0] * F[2], up[0] * F[1] - up[1] * F[0]], tl = Math.hypot(...T); for (let k = 0; k < 3; k++) T[k] /= tl;
      const B = [F[1] * T[2] - F[2] * T[1], F[2] * T[0] - F[0] * T[2], F[0] * T[1] - F[1] * T[0]], an = o.leaf === 'needle' ? (r() - 0.5) * 0.7 : r() * TAU, ca = Math.cos(an), sa = Math.sin(an);
      const h = R * (o.size ?? 0.62) * (0.82 + 0.4 * r()), cell = CELL[Array.isArray(o.leaf) ? o.leaf[(r() * o.leaf.length) | 0] : o.leaf || 'broad'], b = P.length / 3, sh = 0.86 + 0.28 * r();
      for (const [qx, qy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        const ex = (qx * ca - qy * sa) * h, ey = (qx * sa + qy * ca) * h, bend = -0.3 * h * 0.5, X = px + T[0] * ex + B[0] * ey + F[0] * bend, Y = py + T[1] * ex + B[1] * ey + F[1] * bend, Z = pz + T[2] * ex + B[2] * ey + F[2] * bend;
        const m = [(X - cx) * 0.9 + d[0] * R * 0.8, (Y - cy) * 0.8 + d[1] * R * 0.8 + 0.12 * R, (Z - cz) * 0.9 + d[2] * R * 0.8], ml = Math.hypot(...m), t = Math.min(1, Math.max(0, (Y - y0) / (y1 - y0)));
        put(X, Y, Z, m.map((q) => q / ml), cell[0] + 0.25 + qx * 0.244, cell[1] + 0.25 - qy * 0.244, mixc(lo, hi, 0.18 + 0.82 * t * (0.75 + 0.25 * d[1])).map((c) => c * sh));
      }
      I.push(b, b + 1, b + 2, b, b + 2, b + 3);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(Nn, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(Uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
  g.setIndex(I);
  g.computeBoundingSphere();
  return g;
}
// every species is about 1.6 m tall at scale 1 (the street's houses have a ridge near 2)
export const TREES = {
  oak: { seed: 3, trunk: [0.06, 0.72], leaf: ['broad', 'fine'], lo: [0.14, 0.28, 0.13], hi: [0.44, 0.58, 0.2], blobs: [[0, 1.02, 0, 0.42, 0.85], [0.3, 0.86, 0.1, 0.29, 0.85], [-0.28, 0.88, 0.14, 0.3, 0.85], [0.02, 0.86, -0.3, 0.28, 0.85], [0.06, 1.28, 0.02, 0.29, 0.85]] },
  lime: { seed: 8, trunk: [0.045, 0.66], leaf: 'fine', lo: [0.17, 0.33, 0.12], hi: [0.55, 0.66, 0.22], blobs: [[0, 0.86, 0, 0.35, 1.05], [0.03, 1.22, 0, 0.31, 1.1], [-0.02, 1.55, 0.02, 0.2, 1.15]] },
  plane: { seed: 13, trunk: [0.055, 0.7], leaf: 'broad', lo: [0.14, 0.30, 0.19], hi: [0.36, 0.56, 0.28], blobs: [[0.12, 0.98, 0.05, 0.37, 0.8], [-0.22, 1.04, -0.08, 0.32, 0.8], [0.02, 1.26, -0.04, 0.3, 0.8]] },
  maple: { seed: 21, trunk: [0.05, 0.62], leaf: ['broad', 'fine'], lo: [0.58, 0.29, 0.13], hi: [0.86, 0.56, 0.24], blobs: [[0, 0.94, 0, 0.38, 0.9], [0.18, 1.18, 0.05, 0.26, 0.9], [-0.18, 1.12, -0.08, 0.27, 0.9]] },
  cherry: { seed: 34, trunk: [0.045, 0.6], leaf: ['bloom', 'bloom', 'fine'], lo: [0.49, 0.29, 0.33], hi: [0.78, 0.6, 0.5], blobs: [[0, 0.88, 0, 0.36, 0.75], [0.24, 0.8, 0.12, 0.24, 0.75], [-0.23, 0.84, -0.06, 0.25, 0.75], [0, 1.1, 0, 0.22, 0.8]] },
  fir: { seed: 55, trunk: [0.05, 0.5], leaf: 'needle', core: 0, size: 0.74, lo: [0.09, 0.22, 0.17], hi: [0.27, 0.45, 0.29], blobs: [[0, 0.42, 0, 0.36, 0.6], [0, 0.76, 0, 0.3, 0.7], [0, 1.08, 0, 0.23, 0.8], [0, 1.38, 0, 0.16, 1], [0, 1.62, 0, 0.09, 1.3]] },
  bush: { seed: 89, leaf: ['fine', 'bloom'], core: 0, lo: [0.14, 0.29, 0.13], hi: [0.42, 0.58, 0.24], blobs: [[0, 0.12, 0, 0.17, 0.85], [0.15, 0.09, 0.03, 0.12, 0.85]] },
};
// lod 1: the same outline from about a third of the leaves, each clump larger (the far bank, the outer streets)
export const treeKind = (name, lod = 0) => { const t = TREES[name]; return crownGeometry(lod ? { ...t, n: (t.n ?? 34) * 0.34, size: (t.size ?? 0.62) * 1.5, blobs: t.blobs.length > 3 && t.leaf !== 'needle' ? t.blobs.slice(0, 3).map(([x, y, z, r, f]) => [x, y, z, r * 1.12, f]) : t.blobs } : t); };
// one metre of clipped hedge along x: a soft-edged leafy wall
export function hedgeGeometry() {
  const blobs = [];
  for (let k = 0; k < 6; k++) blobs.push([-0.42 + k * 0.168, 0.13, 0, 0.13, 1.05]);
  return crownGeometry({ seed: 7, leaf: 'fine', core: 0, size: 0.8, n: 30, dens: 10, lo: [0.13, 0.28, 0.13], hi: [0.36, 0.52, 0.22], blobs });
}
