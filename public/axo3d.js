// The axolotl crew in 3D: a vinyl-collectible axolotl (wide flat-topped head, wide-set glossy eyes, three feathery
// gill stalks a side, soft pear body in overalls, mitten feet) shared by the factory floor and the crew portraits.
// Everything is generated in code from smooth implicit forms (no stacked spheres, no asset files); renderPortrait()
// draws the same model into a 2D canvas.
//
// ---------- JOINT CONTRACT (scene3d.js, axoanim.js and portrait.js animate against this; keep it exact) ----------
//   parts.root           Group. Floor position and facing. Origin on the floor between the feet.
//   parts.bob            Group under root. Bounce and lean (position.y, rotation.x/z).
//   parts.body           Group under bob, origin at the feet: squash and stretch through scale. Holds the overalls,
//                        and head, arms and tail hang under it (so a squash carries them).
//   parts.head           Group under body (rest y = HEAD_Y, about 0.40). Rotate for looks and nods. Holds face, gills,
//                        hat, headset. The head skin is a plain mesh child (portrait framing boxes this subtree).
//   parts.face           Mesh under head (one draw). Swapped between cached geometries, never rebuilt per frame.
//   parts.arms[i]        { piv, hand, side } for side -1 (left, i = 0) and +1 (right, i = 1). piv is the shoulder
//                        pivot (rotate x to swing, z to raise); hand is a Group at the mitten.
//   parts.carry          Group on the right hand (setCarry fills it).
//   parts.legs           4 hip pivot Groups under root, in order [frontLeft, frontRight, backLeft, backRight]. Rotate x
//                        for a step (positive = foot swings forward). The feet are skinned to them (no child meshes).
//   parts.tail           Group under body at the tail root: rotation.y wags, rotation.x lifts.
//   parts.tailTip        Group under tail at the tail's middle: a second wag segment (skin blends across the joint).
//   parts.gills          [left, right] pivot Groups under head; each has userData { base, i, side }. Rotate z to
//                        flare (scene: base + sin * side), x to ripple (setGills).
//   parts.hat            Group under head (tilted back 12 degrees); userData.blink is the antenna light, if any.
//   parts.blob, ring     Contact shadow and selection ring on the floor (under root). parts.beam: explorer lamp.
//   parts.cast           true when built with { cast: true } (real shadow maps, the lab).
//   parts.setEyes(open)  false = happy closed arcs (^ ^), true = open eyes.
//   parts.setMood(sad)   true = the sad face whatever setFace says; false = back to the setFace face.
//   parts.setFace(name)  'neutral' | 'happy' (closed arcs, wide smile) | 'focus' (narrowed eyes, small mouth) |
//                        'sad' (droopy brows, frown) | 'surprised' (round mouth). Cached geometries, no allocation.
//   parts.setGills(t, a) gill ripple helper.
//   parts.skeleton       the skin's THREE.Skeleton (dispose() it when a throwaway model is dropped).
//   Exports: buildAxo(morph, hat, opts), setCarry(parts, kind), measureAxo(parts), studioEnvironment(renderer, warm,
//   cool), renderPortrait(canvas, morph, hat, opts), axoReady (a resolved promise: the model is code-built, ready at
//   import), CARRY_BUILDERS. opts: { vest, accent, tie, headset, boss, clipboard, cast, dress, pirate }. The Foreman is built
//   with { headset: true } (or boss: true): a 1.3x volume body, waistcoat, shirt and flat tie, clipboard, velvet crown.
//   The Secretary (front desk) is a crew build with { dress: { trim, sash } } (a dress in the vest colour instead of the
//   overalls) and the 'tiara' hat (silver, pearls, rose and sky stones; gold stays the Foreman's).
//   The pirate look is a crew build with { pirate: true } or { pirate: { trim, sash } }: an open coat (vest is its colour,
//   PIRATE.coat without one), striped shirt, sash, and a steel hook for the left hand. The 'pirate' hat is a normal hat.
//   Rest sizes at scale 1: about 0.56 m to the head top (0.62 with gills, more with a hat); floor footprint within
//   FOOT in sim.js (half 30, front 30, back 26 px at 100 px a metre); see measureAxo / lab.html.
// -----------------------------------------------------------------------------------------------------------------

import * as THREE from './vendor/three.module.js';
import { morphOf, mix } from './sim.js';
import { surface } from './textures.js';
import { white } from './programs.js';

const TAU = Math.PI * 2;
const DARK = new Set(['melanoid', 'black']); // dark skins: a stronger rim and paler eye rings, so the face still reads
const SPOTTED = new Set(['wild', 'copper', 'melanoid']);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const lerp = (a, b, t) => a + (b - a) * t;
const V = (x, y, z) => new THREE.Vector3(x, y, z);

export const axoReady = Promise.resolve(true);

// ---------- layout (metres, at scale 1) ----------
// Two builds: the crew, and the Foreman ("boss": about 1.3x the body volume, same head).
function layout(boss) {
  const k = boss ? 1.13 : 1;
  return {
    boss,
    body: { cy: boss ? 0.178 : 0.172, h: boss ? 0.146 : 0.138, rb: 0.146 * k, rt: 0.106 * k },
    headY: boss ? 0.412 : 0.4,
    arm: [0.112 * k, boss ? 0.252 : 0.244, 0.028],
    legs: [[-0.078 * k, 0.052], [0.078 * k, 0.052], [-0.084 * k, -0.058], [0.084 * k, -0.058]],
    hipY: 0.078,
    tail: [0, 0.1, boss ? -0.108 : -0.098],
  };
}
const LAY = { 0: layout(false), 1: layout(true) };

// ---------- implicit forms ----------
// Each form is F(x, y, z) <= 1 inside. sculpt() shoots a ray from the centre for every vertex of a sphere grid and
// bisects to the surface, so every form is one smooth closed mesh with exact, seamless (gradient) normals.
function headF(x, y, z) {
  const a = 0.218;
  const b = lerp(0.168, 0.152, sstep(-0.03, 0.03, y)); // a deeper jaw, a flatter crown
  const c = lerp(0.184, 0.166, sstep(-0.05, 0.05, z)); // a flatter face
  const pe = 2.6, py = lerp(2.4, 3.3, sstep(-0.02, 0.07, y)); // flat top
  const h = Math.pow(Math.pow(Math.abs(x / a), pe) + Math.pow(Math.abs(z / c), pe), 1 / pe);
  return Math.pow(h, py) + Math.pow(Math.abs(y / b), py);
}
function bodyF(B) {
  return (x, y, z) => {
    const t = (y - B.cy) / B.h;
    const rx = lerp(B.rb, B.rt, sstep(-1.1, 1.1, t)); // a pear: full at the bottom, narrow at the shoulders
    const rz = rx * lerp(0.86, 0.96, sstep(-0.03, 0.03, z)); // a rounder belly than back
    return (x / rx) ** 2 + (z / rz) ** 2 + Math.pow(Math.abs(t), 2.7);
  };
}
function solve(F, cx, cy, cz, dx, dy, dz) {
  let lo = 0, hi = 0.6;
  for (let i = 0; i < 28; i++) { const m = (lo + hi) / 2; if (F(cx + dx * m, cy + dy * m, cz + dz * m) <= 1) lo = m; else hi = m; }
  return lo;
}
function gradN(F, x, y, z, out) {
  const e = 1e-4;
  out.set(F(x + e, y, z) - F(x - e, y, z), F(x, y + e, z) - F(x, y - e, z), F(x, y, z + e) - F(x, y, z - e));
  if (out.lengthSq() < 1e-20) out.set(0, 1, 0);
  return out.normalize();
}
// A point on a form along a direction from its centre, with its outward normal.
function surfAt(F, c, d, off = 0) {
  const r = solve(F, c.x, c.y, c.z, d.x, d.y, d.z);
  const p = c.clone().addScaledVector(d, r), n = gradN(F, p.x, p.y, p.z, new THREE.Vector3());
  return { p: p.addScaledVector(n, off), n };
}
const dirYP = (yaw, pitch) => V(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));
const HC = V(0, 0, 0);
const headAt = (yaw, pitch, off = 0) => surfAt(headF, HC, dirYP(yaw, pitch), off);

// Sphere-grid sculpt. UVs follow THREE.SphereGeometry (u = 0.25 faces +z, v = 1 at the top), so the skin texture
// wraps the same way. o.keep(ixc, iy, yc) filters cells (for cut cloth); o.offset pushes the surface out along the
// normal. Returns the geometry and a per-vertex `edge` flag (on the border of a cut).
function sculpt(F, c, ws, hs, o = {}) {
  if (!o.fixedW) ws = lq(ws, 12);
  hs = lq(hs, 8);
  const off = o.offset || 0, n = (ws + 1) * (hs + 1);
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), uv = new Float32Array(n * 2);
  const nn = new THREE.Vector3();
  for (let iy = 0; iy <= hs; iy++) {
    const th = (iy / hs) * Math.PI;
    for (let ix = 0; ix <= ws; ix++) {
      const ph = (ix / ws) * TAU, k = iy * (ws + 1) + ix;
      const dx = -Math.cos(ph) * Math.sin(th), dy = Math.cos(th), dz = Math.sin(ph) * Math.sin(th);
      const r = solve(F, c.x, c.y, c.z, dx, dy, dz);
      const x = c.x + dx * r, y = c.y + dy * r, z = c.z + dz * r;
      gradN(F, x, y, z, nn);
      pos[k * 3] = x + nn.x * off; pos[k * 3 + 1] = y + nn.y * off; pos[k * 3 + 2] = z + nn.z * off;
      nor[k * 3] = nn.x; nor[k * 3 + 1] = nn.y; nor[k * 3 + 2] = nn.z;
      uv[k * 2] = ix / ws; uv[k * 2 + 1] = 1 - iy / hs;
    }
  }
  const idx = [], kept = new Uint8Array(n), cut = new Uint8Array(n);
  for (let iy = 0; iy < hs; iy++) for (let ix = 0; ix < ws; ix++) {
    const a = iy * (ws + 1) + ix + 1, b = iy * (ws + 1) + ix, cc = (iy + 1) * (ws + 1) + ix, d = (iy + 1) * (ws + 1) + ix + 1;
    const yc = (pos[a * 3 + 1] + pos[b * 3 + 1] + pos[cc * 3 + 1] + pos[d * 3 + 1]) / 4;
    const keep = !o.keep || o.keep(ix + 0.5, iy, yc);
    for (const v of [a, b, cc, d]) (keep ? kept : cut)[v] = 1;
    if (!keep) continue;
    if (iy !== 0) idx.push(a, b, d);
    if (iy !== hs - 1) idx.push(b, cc, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.userData.edge = kept.map((v, i) => (v && cut[i] ? 1 : 0));
  return g;
}

// ---------- geometry helpers ----------
// A tube along a curve whose radius tapers from r0 to r1 (flat < 1 squashes it into a ribbon).
function taperTube(points, r0, r1, o = {}) {
  const segs = lq(o.segs || 14, 4), radial = lq(o.radial || 8, 4), flat = o.flat ?? 1, prof = o.profile || ((t) => r0 + (r1 - r0) * t);
  const curve = new THREE.CatmullRomCurve3(points);
  const fr = curve.computeFrenetFrames(segs, false);
  const pos = [], nor = [], uv = [], idx = [];
  const p = new THREE.Vector3(), n = new THREE.Vector3();
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    curve.getPointAt(t, p);
    const r = prof(t);
    for (let j = 0; j <= radial; j++) {
      const a = (j / radial) * TAU;
      n.copy(fr.normals[i]).multiplyScalar(Math.cos(a)).addScaledVector(fr.binormals[i], Math.sin(a) * flat);
      pos.push(p.x + n.x * r, p.y + n.y * r, p.z + n.z * r);
      n.normalize();
      nor.push(n.x, n.y, n.z);
      uv.push(t, j / radial);
    }
  }
  for (let i = 0; i < segs; i++) for (let j = 0; j < radial; j++) {
    const a = i * (radial + 1) + j, b = a + radial + 1;
    idx.push(a, b, a + 1, b, b + 1, a + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

// A thin two-sided ribbon standing out from a spine curve that lies in the y-z plane: tail and dorsal fins.
// up(t) is the width on the outer side of the curve, down(t) on the inner side.
function finRibbon(points, up, down, segs = 12) {
  const curve = new THREE.CatmullRomCurve3(points);
  const pos = [], nor = [], uv = [], idx = [];
  const p = new THREE.Vector3(), tg = new THREE.Vector3();
  for (const face of [1, -1]) {
    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      curve.getPointAt(t, p);
      curve.getTangentAt(t, tg);
      const ny = -tg.z, nz = tg.y, u = up(t), d = down(t);
      pos.push(p.x, p.y + ny * u, p.z + nz * u, p.x, p.y - ny * d, p.z - nz * d);
      nor.push(face, 0, 0, face, 0, 0);
      uv.push(t, 1, t, 0);
    }
  }
  for (let i = 0; i < segs; i++) {
    const a = i * 2, b = (segs + 1) * 2 + i * 2;
    idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2, b, b + 2, b + 1, b + 1, b + 2, b + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

// A lathe from a profile listed top to bottom as [radius, y] pairs (LatheGeometry wants bottom to top).
function lathe(prof, seg = 10) {
  return new THREE.LatheGeometry(prof.slice().reverse().map(([r, y]) => new THREE.Vector2(r, y)), lq(seg, 6));
}

// Merge indexed geometries (each optionally transformed) into one. Every merged geometry carries an RGBA vertex
// color (linear). An item's `c` is a hex string, an [r,g,b,a] array, or a function (i, P, N) => [r,g,b,a] over the
// source position and normal attributes. `uv: [u, v]` pins every vertex to one texel of the skin. For skinned
// meshes `b` binds the whole item to one bone, or `w: (i, g) => [boneA, boneB, weightB]` blends two.
const lin = (c) => { const k = new THREE.Color(c); return [k.r, k.g, k.b, 1]; };
function merge(list) {
  const pos = [], nor = [], uv = [], col = [], idx = [], si = [], sw = [];
  let base = 0, skinned = false;
  for (const item of list) if (item.b != null || item.w || (item.geo || item).attributes.skinIndex) skinned = true;
  for (const item of list) {
    let g = item.geo || item;
    const src = g;
    if (item.m) { g = g.clone(); g.applyMatrix4(item.m); }
    const P = g.attributes.position, N = g.attributes.normal, U = g.attributes.uv, C = g.attributes.color;
    const fn = typeof item.c === 'function' ? item.c : null;
    const flat = fn || !item.c ? null : Array.isArray(item.c) ? item.c : lin(item.c);
    for (let i = 0; i < P.count; i++) {
      pos.push(P.getX(i), P.getY(i), P.getZ(i)); nor.push(N.getX(i), N.getY(i), N.getZ(i));
      if (item.uv) uv.push(item.uv[0], item.uv[1]); else uv.push(U ? U.getX(i) : 0, U ? U.getY(i) : 0);
      const k = fn ? fn(i, src.attributes.position, N) : flat || (C ? [C.getX(i), C.getY(i), C.getZ(i), C.itemSize > 3 ? C.getW(i) : 1] : null);
      if (k) col.push(k[0], k[1], k[2], k[3] ?? 1); else col.push(1, 1, 1, 1);
      if (skinned) {
        const SI = item.b == null && !item.w && g.attributes.skinIndex;
        if (SI) { const SW = g.attributes.skinWeight; si.push(SI.getX(i), SI.getY(i), SI.getZ(i), SI.getW(i)); sw.push(SW.getX(i), SW.getY(i), SW.getZ(i), SW.getW(i)); } // an already skinned piece keeps its bones
        else if (item.w) { const [a, b, t] = item.w(i, src); si.push(a, b, 0, 0); sw.push(1 - t, t, 0, 0); }
        else { si.push(item.b || 0, 0, 0, 0); sw.push(1, 0, 0, 0); }
      }
    }
    if (g.index) for (let i = 0; i < g.index.count; i++) idx.push(g.index.getX(i) + base);
    else for (let i = 0; i < P.count; i++) idx.push(i + base);
    base += P.count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  out.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  out.setAttribute('color', new THREE.Float32BufferAttribute(col, 4));
  if (skinned) {
    // as floats, like the shader reads them: whole numbers made Direct3D build each of these shaders again inside its first draw
    out.setAttribute('skinIndex', new THREE.Float32BufferAttribute(si, 4));
    out.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
  }
  out.setIndex(idx);
  return out;
}
// A surface round the y axis: rows from top to bottom of the outside, columns from yaw a0 to a1 (0 faces +z), each point
// at(row, column, yaw) => [out from the axis, y, linear colour, y for the cloth's weave]. Two rows at one place make a crisp colour edge.
function revolve(rows, cols, at, a0 = 0, a1 = TAU) {
  const pos = [], uv = [], col = [], idx = [], n = cols + 1;
  for (let i = 0; i < rows; i++) for (let j = 0; j <= cols; j++) {
    const a = a0 + (j / cols) * (a1 - a0), [rad, y, c, v = y] = at(i, j, a);
    pos.push(Math.sin(a) * rad, y, Math.cos(a) * rad);
    uv.push(j / cols, v / 0.3);
    col.push(...c);
  }
  for (let i = 0; i < rows - 1; i++) for (let j = 0; j < cols; j++) {
    const a = i * n + j, b = a + n;
    idx.push(a, b, a + 1, b, b + 1, a + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 4));
  g.setIndex(idx);
  g.computeVertexNormals();
  // weld the seam's normals (the first and the last column of a full turn are the same place)
  const N = g.attributes.normal;
  if (a1 - a0 === TAU) for (let i = 0; i < rows; i++) {
    const a = i * n, b = a + cols, x = N.getX(a) + N.getX(b), y = N.getY(a) + N.getY(b), z = N.getZ(a) + N.getZ(b), l = Math.hypot(x, y, z) || 1;
    N.setXYZ(a, x / l, y / l, z / l); N.setXYZ(b, x / l, y / l, z / l);
  }
  return g;
}
// Split every triangle of a non-indexed geometry into n * n (positions only), so a flat piece can be bent onto a
// curved surface without its long edges cutting through it.
function subdivide(g, n) {
  const P = g.attributes.position, out = [], a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  const pt = (i, j) => { const u = i / n, v = j / n; return [a.x + (b.x - a.x) * u + (c.x - a.x) * v, a.y + (b.y - a.y) * u + (c.y - a.y) * v, a.z + (b.z - a.z) * u + (c.z - a.z) * v]; };
  for (let t = 0; t < P.count; t += 3) {
    a.fromBufferAttribute(P, t); b.fromBufferAttribute(P, t + 1); c.fromBufferAttribute(P, t + 2);
    for (let i = 0; i < n; i++) for (let j = 0; j < n - i; j++) {
      out.push(...pt(i, j), ...pt(i + 1, j), ...pt(i, j + 1));
      if (j < n - i - 1) out.push(...pt(i + 1, j), ...pt(i + 1, j + 1), ...pt(i, j + 1));
    }
  }
  const r = new THREE.BufferGeometry();
  r.setAttribute('position', new THREE.Float32BufferAttribute(out, 3));
  return r;
}
// Mirror a geometry across x (and keep its faces pointing out).
function mirrorX(g) {
  const m = g.clone();
  m.applyMatrix4(new THREE.Matrix4().makeScale(-1, 1, 1));
  const I = m.index;
  for (let i = 0; i < I.count; i += 3) { const b = I.getX(i + 1); I.setX(i + 1, I.getX(i + 2)); I.setX(i + 2, b); }
  return m;
}
const M4 = (x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx) =>
  new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz));
// A matrix that puts local +z along a surface normal n at point p (local +y stays as close to world up as it can).
function onSurface(p, n, sx, sy = sx, sz = sx, up = V(0, 1, 0)) {
  const z = n.clone().normalize(), y = up.clone().addScaledVector(z, -up.dot(z)).normalize(), x = new THREE.Vector3().crossVectors(y, z);
  return new THREE.Matrix4().makeBasis(x, y, z).scale(V(sx, sy, sz)).setPosition(p);
}

// A closed cylinder with rounded (bevelled) top and bottom edges, centred on the origin, in real units (no scaling,
// so the bevel stays round). b is the edge radius; b = h / 2 gives a fully rounded puck.
function roundedCyl(r, h, b, seg = 20) {
  return geoOnce(`rcyl:${r}:${h}:${b}:${seg}`, () => {
    const pts = [new THREE.Vector2(0, -h / 2)], steps = 3;
    for (let i = 0; i <= steps; i++) { const a = -Math.PI / 2 + (i / steps) * (Math.PI / 2); pts.push(new THREE.Vector2(r - b + Math.cos(a) * b, -h / 2 + b + Math.sin(a) * b)); }
    for (let i = 0; i <= steps; i++) { const a = (i / steps) * (Math.PI / 2); pts.push(new THREE.Vector2(r - b + Math.cos(a) * b, h / 2 - b + Math.sin(a) * b)); }
    pts.push(new THREE.Vector2(0, h / 2));
    return new THREE.LatheGeometry(pts, lq(seg, 8));
  });
}

// ---------- level of detail (visual round 9) ----------
// buildAxo(morph, hat, { detail }) builds one of two meshes with the same joints, groups and materials:
//   'floor' (default; what the factory floor gets): every sculpt grid, lathe, tube and small sphere cut by LOD_K
//            (rings keep their full round); a worker at most 5.5k triangles, the Foreman about 7.5k
//   'high'  (portraits, lab.html, animlab.html): the full mesh
// LOD is the detail of the build in progress; every shared geometry cache is keyed by it, so both sets live side by side.
let LOD = 'high';
const LOD_K = 0.5; // polish round 1: was 0.62 (the floor's triangle budget; the outline hides the coarser rim)
// polish round 3: floor-detail brimmed hats (scale, and extra tilt back in radians), see buildAxoAt
// polish round 4 (WS1): 0.62 (was 0.78) and 0.24 back (was 0.14), so the face, not the hat, is the biggest shape; floor
// hat cloth is also toned down (`tone`: saturation and value x 0.9) so the pale head stays the brightest shape. Hats
// listed in `keep` (the Foreman's crown, the tiara) keep their colours.
// Polish round 5 (WS1): a floor hat is seated on the scalp (`seat`: buildAxoAt lifts it until no part of it is inside
// the head, then lets it sink `seat` m), so the head never cuts through it (from behind it read as an open bowl, the
// top of the head sliced off); the extra tilt drops to 0.06 (a hat that leans back 0.43 rad would float at the front),
// 0.66 of the size (still narrower than the head), and open crowns get a closing disc (`shut` in HATS). The tiara is
// built on the head and is never scaled or tilted here; its points are `tiara` x taller on the floor.
export const FLOOR_HAT = { scale: 0.66, tilt: 0.06, tone: 0.9, keep: ['crown', 'tiara'], seat: 0.006, tiara: 1.85, dome: 1.35 };
const lq = (n, lo = 3) => (LOD === 'high' ? n : Math.max(lo, Math.round(n * LOD_K)));
function withLod(d, fn) { const prev = LOD; LOD = d; try { return fn(); } finally { LOD = prev; } }

// ---------- shared geometry (built once) ----------
// The crew is drawn many times a frame: about 10k triangles and 7 to 8 draw calls a worker. Body, limbs, tail and
// fins are one skinned mesh; small differently coloured details share meshes through vertex colours.
const GEOS = {};
const GC = new Map();
function geoOnce(key, make) { if (LOD !== 'high') key = LOD + ':' + key; let g = GC.get(key); if (!g) { g = make(); GC.set(key, g); } return g; }
function geo() {
  const GEO = GEOS[LOD] || (GEOS[LOD] = {});
  if (GEO.ready) return GEO;
  const hi = LOD === 'high';
  GEO.sphere = new THREE.SphereGeometry(1, lq(24), lq(16));
  GEO.mid = new THREE.SphereGeometry(1, lq(16), lq(10));
  GEO.ball = new THREE.SphereGeometry(1, lq(12), lq(8));
  GEO.tip = new THREE.SphereGeometry(1, hi ? 6 : 5, hi ? 4 : 3);
  GEO.fil = new THREE.SphereGeometry(1, hi ? 5 : 4, hi ? 4 : 3); // gill filaments
  GEO.nub = new THREE.SphereGeometry(1, hi ? 5 : 4, 3); // toes and fingers
  GEO.hi = new THREE.SphereGeometry(1, hi ? 7 : 6, hi ? 5 : 4); // eye catch-lights, gill tips
  GEO.cyl = new THREE.CylinderGeometry(1, 1, 1, lq(16));
  GEO.dome = new THREE.SphereGeometry(1, lq(20), lq(9), 0, TAU, 0, Math.PI / 2);
  GEO.box = new THREE.BoxGeometry(1, 1, 1);
  GEO.ring = new THREE.RingGeometry(0.82, 1, 40).rotateX(-Math.PI / 2);
  GEO.disc = new THREE.CircleGeometry(1, 24).rotateX(-Math.PI / 2);
  GEO.blush = new THREE.CircleGeometry(1, lq(16));
  GEO.eye = new THREE.SphereGeometry(1, lq(14), lq(9)).rotateX(Math.PI / 2); // pole forward: iris rings are latitude rings
  // head: one sculpted form, 1.38:1 wide to tall
  GEO.head = sculpt(headF, HC, 36, 22);
  // arm: shoulder, slim wrist and a soft mitten in one lathe, with three tiny nub fingers; hangs along -y
  GEO.arm = merge([
    { geo: lathe([[0, 0.022], [0.022, 0.018], [0.03, 0.004], [0.029, -0.024], [0.026, -0.044], [0.03, -0.062], [0.033, -0.078], [0.029, -0.094], [0.018, -0.104], [0, -0.107]], 10) },
    ...[-1, 0, 1].map((k) => ({ geo: GEO.nub, m: M4(k * 0.014, -0.098, 0.018, 0, 0, 0, 0.0095, 0.0085, 0.0105) })),
  ]);
  // the pirate's left arm ends at the wrist, inside the hook's socket
  GEO.stump = merge([{ geo: lathe([[0, 0.022], [0.022, 0.018], [0.03, 0.004], [0.029, -0.024], [0.026, -0.044], [0, -0.05]], 10) }]);
  // leg: a short thigh into a rounded mitten foot with four nub toes; the hip pivot is at the origin
  GEO.leg = merge([
    { geo: lathe([[0, 0.02], [0.027, 0.015], [0.035, -0.004], [0.033, -0.034], [0.028, -0.052], [0, -0.058]], 7) },
    { geo: new THREE.SphereGeometry(1, lq(10), lq(6, 4)), m: M4(0, -0.055, 0.016, 0, 0, 0, 0.042, 0.023, 0.054) },
    ...[-1.5, -0.5, 0.5, 1.5].map((k) => ({ geo: GEO.nub, m: M4(k * 0.0175, -0.063, 0.062 - Math.abs(k) * 0.006, 0, 0, 0, 0.0105, 0.009, 0.011) })),
  ]);
  // tail: a laterally flat paddle that curls up behind the body (inside 0.26 m of the centre), with a fin ridge
  GEO.tailPts = [V(0, 0, 0.03), V(0, -0.004, -0.04), V(0, 0.018, -0.095), V(0, 0.07, -0.13), V(0, 0.13, -0.122)];
  GEO.tailMid = new THREE.CatmullRomCurve3(GEO.tailPts).getPointAt(0.5);
  GEO.tail = taperTube(GEO.tailPts, 0.07, 0.006, { segs: 12, radial: 8, flat: 0.48, profile: (t) => 0.066 * Math.pow(1 - t, 0.75) + 0.006 });
  GEO.tailFin = finRibbon(GEO.tailPts, (t) => 0.014 + Math.sin(Math.min(1, t * 1.15) * Math.PI) * 0.04, (t) => 0.026 * Math.sin(t * Math.PI) * (1 - t), 14);
  GEO.ready = true;
  return GEO;
}

// ---------- materials ----------
const MC = new Map();
function cached(key, make) { let m = MC.get(key); if (!m) { m = make(); MC.set(key, m); } return m; }
const phys = (o) => new THREE.MeshPhysicalMaterial(o);
const std = (o) => new THREE.MeshStandardMaterial(o);

// Clean clay skin: a soft back-to-belly gradient with a light belly patch across the front (u = 0.25). Spotted morphs
// get fine speckles on the back half only; every other morph is clean pastel. The top of the canvas is the top of the
// head and back. Limbs sample fixed texels (see SKIN_UV), so they never pick up a speckle.
const SKIN = new Map();
const SKIN_UV = { arm: [0.5, 0.42], leg: [0.25, 0.24], fin: [0.25, 0.2] };
function clayTexture(body, belly, gill, spots) {
  const key = `${body}:${belly}:${spots}`;
  let t = SKIN.get(key);
  if (t) return t;
  const n = 512, c = document.createElement('canvas'); c.width = c.height = n;
  const g = c.getContext('2d');
  const back = mix(mix(body, gill, 0.08), '#000000', 0.04);
  const gr = g.createLinearGradient(0, 0, 0, n);
  gr.addColorStop(0, back); gr.addColorStop(0.35, mix(back, body, 0.7)); gr.addColorStop(0.55, body);
  gr.addColorStop(0.8, mix(body, belly, 0.45)); gr.addColorStop(1, mix(body, belly, 0.7));
  g.fillStyle = gr; g.fillRect(0, 0, n, n);
  // the belly: a soft lighter oval over the front, lower half
  for (const ox of [-n, 0, n]) {
    g.save(); g.translate(n * 0.25 + ox, n * 0.8); g.scale(1, 1.7);
    const rg = g.createRadialGradient(0, 0, 0, 0, 0, n * 0.2);
    const bl = new THREE.Color(belly), rgba = (a) => `rgba(${(bl.r * 255) | 0},${(bl.g * 255) | 0},${(bl.b * 255) | 0},${a})`;
    rg.addColorStop(0, rgba(0.95)); rg.addColorStop(0.55, rgba(0.7)); rg.addColorStop(1, rgba(0));
    g.fillStyle = rg; g.fillRect(-n * 0.2, -n * 0.2, n * 0.4, n * 0.4);
    g.restore();
  }
  if (spots) {
    // fine speckles: small, soft, sparse, back half only (seeded, so every build matches)
    let s = 4321;
    const r = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
    const dk = new THREE.Color(mix(body, '#2a2026', 0.5));
    const rgba = (a) => `rgba(${(dk.r * 255) | 0},${(dk.g * 255) | 0},${(dk.b * 255) | 0},${a})`;
    for (let i = 0; i < 120; i++) {
      const x = r() * n, y = n * (0.04 + r() * 0.46), rad = 1.3 + r() * 2.2, a = 0.16 + r() * 0.16;
      for (const ox of [-n, 0, n]) {
        const rg = g.createRadialGradient(x + ox, y, 0, x + ox, y, rad);
        rg.addColorStop(0, rgba(a)); rg.addColorStop(0.6, rgba(a * 0.7)); rg.addColorStop(1, rgba(0));
        g.fillStyle = rg; g.fillRect(x + ox - rad, y - rad, rad * 2, rad * 2);
      }
    }
  }
  t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.anisotropy = 4;
  SKIN.set(key, t);
  return t;
}

// A fresnel rim (tinted from the skin), a faint warm self-lift and a warm subsurface tint on the shadow side, added
// as emissive so they show under any light and in both themes: every worker keeps a soft bright outline against the
// floor, and the shadow side reads as soft translucent clay instead of flat plastic.
function addRim(mat, color, strength = 0.25, lift = 0.05, warm = '#ff9a8a') {
  mat.userData.rim = [color, strength, lift, warm];
  const rimColor = new THREE.Color(color), warmColor = new THREE.Color(warm);
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.rimColor = { value: rimColor };
    sh.uniforms.warmColor = { value: warmColor };
    sh.uniforms.rimK = { value: new THREE.Vector2(strength, lift) };
    sh.fragmentShader = sh.fragmentShader
      .replace('void main() {', 'uniform vec3 rimColor;\nuniform vec3 warmColor;\nuniform vec2 rimK;\nvoid main() {')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      {
        vec3 rn = normalize( normal );
        float fr = pow( 1.0 - saturate( dot( rn, normalize( vViewPosition ) ) ), 2.2 );
        float up = 0.55 + 0.45 * saturate( rn.y * 0.5 + 0.5 );
        totalEmissiveRadiance += rimColor * fr * up * rimK.x + diffuseColor.rgb * rimK.y + warmColor * diffuseColor.rgb * ( 0.035 * ( 1.0 - up ) + 0.02 * fr );
      }`);
  };
  mat.customProgramCacheKey = () => 'axoRim2';
  return mat;
}

// One shader for every material of a studio figure (portrait.js). The dozen clay, cloth, gloss and gold finishes were a
// dozen of the heaviest shaders on the page, each built by the graphics driver on every visit (two thirds as much work as
// the whole town). The twin has every feature switched on, and those the original lacks set to nothing: a white map, a flat
// bump, no sheen, no coat, no rim. Same picture, one program (a second for the two-sided gold).
const TWIN = new WeakMap();
export function studioTwin(m) {
  if (!m || !m.isMeshStandardMaterial) return m;
  let t = TWIN.get(m);
  if (t) return t;
  t = new THREE.MeshPhysicalMaterial();
  (m.isMeshPhysicalMaterial ? t : THREE.MeshStandardMaterial.prototype).copy.call(t, m);
  t.defines = { STANDARD: '', PHYSICAL: '' };
  t.map = t.map || white(); t.bumpMap = t.bumpMap || white();
  t.vertexColors = true; // portrait.js whitens a mesh that has none
  if (!(t.sheen > 0)) { t.sheen = 1e-6; t.sheenColor.set(0, 0, 0); }
  if (!(t.clearcoat > 0)) t.clearcoat = 1e-6;
  // solid ones as "replace what is there" instead of no blending: three.js builds another shader for the latter
  if (!t.transparent) { t.blending = THREE.CustomBlending; t.blendSrc = THREE.OneFactor; t.blendDst = THREE.ZeroFactor; }
  if (m.userData.rim) addRim(t, ...m.userData.rim); else addRim(t, '#000000', 0, 0, '#000000');
  TWIN.set(m, t);
  return t;
}

// The floor crew's soft outline (polish round 1): the silhouette band of the floor-detail skin and cloth (only
// those; portraits and the lab use the 'high' materials, which never get it) eases toward AXO_LOOK.outline (rgb, a)
// so a pastel worker never melts into the warm floor. scene3d.js sets it per theme; a = 0 turns it off.
// AXO_LOOK.edge = [start, end] of the band in 1 - n.v.
export const AXO_LOOK = { outline: { value: new THREE.Vector4(0.106, 0.09, 0.188, 0) }, edge: { value: new THREE.Vector2(0.5, 0.86) } };
function addOutline(mat) {
  const prev = mat.onBeforeCompile, prevKey = mat.customProgramCacheKey;
  mat.onBeforeCompile = function (sh, r) {
    prev.call(this, sh, r);
    sh.uniforms.axoOutline = AXO_LOOK.outline;
    sh.uniforms.axoEdge = AXO_LOOK.edge;
    sh.fragmentShader = sh.fragmentShader
      .replace('void main() {', 'uniform vec4 axoOutline;\nuniform vec2 axoEdge;\nvoid main() {')
      .replace('#include <opaque_fragment>', `{
        float ol = 1.0 - saturate( dot( normalize( normal ), normalize( vViewPosition ) ) );
        outgoingLight = mix( outgoingLight, axoOutline.rgb, axoOutline.a * smoothstep( axoEdge.x, axoEdge.y, ol ) );
      }
      #include <opaque_fragment>`);
  };
  mat.customProgramCacheKey = function () { return (prevKey ? prevKey.call(this) : '') + ':axoOutline'; };
  return mat;
}

// Polish round 5 (WS1): a soft fresnel rim on the floor skin only, added before the outline band darkens the very
// edge, so a back seen from above separates from the floor: AXO_LOOK.rim = [night, day] strength, picked from the
// outline colour scene3d sets per theme (dusk ink at night, warm umber by day).
AXO_LOOK.rim = { value: new THREE.Vector2(0.25, 0.1) };
function addBackRim(mat) {
  const prev = mat.onBeforeCompile, prevKey = mat.customProgramCacheKey;
  mat.onBeforeCompile = function (sh, r) {
    prev.call(this, sh, r);
    sh.uniforms.axoRim = AXO_LOOK.rim;
    sh.fragmentShader = sh.fragmentShader
      .replace('void main() {', 'uniform vec2 axoRim;\nvoid main() {')
      .replace('outgoingLight = mix( outgoingLight, axoOutline.rgb,', `{
          float dayK = smoothstep( 0.03, 0.08, dot( axoOutline.rgb, vec3( 0.2126, 0.7152, 0.0722 ) ) );
          outgoingLight += rimColor * mix( axoRim.x, axoRim.y, dayK ) * smoothstep( 0.3, 0.72, ol );
        }
        outgoingLight = mix( outgoingLight, axoOutline.rgb,`);
  };
  mat.customProgramCacheKey = function () { return (prevKey ? prevKey.call(this) : '') + ':axoRim5'; };
  return mat;
}

// Skin colours per morph. Copper and wild are lifted toward clean pastels (they read as muddy brown otherwise);
// melanoid is lifted a touch so the face still reads.
function morphColors(key) {
  const M = morphOf(key);
  let body = M.body, belly = M.belly, gill = M.gill;
  if (key === 'melanoid') body = mix(M.body, '#aab4dc', 0.2);
  if (key === 'copper') { body = mix(M.body, '#f7d6bd', 0.5); belly = mix(M.belly, '#fff1e4', 0.5); gill = mix(M.gill, '#e2785a', 0.55); }
  if (key === 'wild') { body = mix(M.body, '#cfe0b0', 0.42); belly = mix(M.belly, '#eef5dc', 0.45); gill = mix(M.gill, '#8fb07a', 0.4); }
  return { M, body, belly, gill };
}

function morphMats(key) {
  return cached('morph:' + key, () => {
    const { M, body, belly, gill } = morphColors(key);
    const spots = SPOTTED.has(key) ? 1 : 0;
    // one skin material for head, body, tail and limbs; vertex colours carry baked occlusion and the fin tint
    const mkSkin = () => addRim(phys({
      map: clayTexture(body, belly, gill, spots), vertexColors: true, roughness: 0.58,
      clearcoat: 0.12, clearcoatRoughness: 0.5, sheen: 0.45, sheenColor: new THREE.Color(mix(belly, '#ff9fb4', 0.35)), sheenRoughness: 0.5,
    }), mix(belly, '#ffffff', 0.35), DARK.has(key) ? 0.34 : 0.24, 0.05);
    const skin = mkSkin();
    // the floor's skin: same look plus the outline; head and gills ride in its one skinned draw (see floorMerge)
    const floorSkin = addBackRim(addOutline(mkSkin()));
    // gills: the base-to-tip gradient lives in vertex colours; a faint emissive glow in the tip colour
    const tip = DARK.has(key) ? mix(gill, '#8d96b8', 0.35) : mix(gill, '#ff8fa3', 0.12);
    const gillMat = addRim(phys({ color: '#ffffff', vertexColors: true, roughness: 0.5, emissive: tip, emissiveIntensity: 0.32, sheen: 0.7, sheenColor: new THREE.Color(mix(tip, '#ffffff', 0.5)), sheenRoughness: 0.4 }), mix(tip, '#ffffff', 0.5), 0.22, 0.05);
    return { M, body, belly, gill, skin, floorSkin, gillMat, gillBase: mix(body, tip, 0.3), gillTip: tip, fin: mix('#ffffff', tip, 0.32) };
  });
}

// Shared vertex-coloured materials.
const VC = {
  get torso() { return cached('vc:torso', () => phys({ vertexColors: true, bumpMap: surface('fabric').bumpMap, bumpScale: 0.35, roughness: 0.78, sheen: 0.35, sheenColor: new THREE.Color('#ffffff'), sheenRoughness: 0.6 })); },
  // floor detail: overalls, hat, headset and clipboard in one skinned draw (the torso's cloth plus the outline)
  get floorMatte() { return cached('vc:floorMatte', () => addOutline(phys({ vertexColors: true, bumpMap: surface('fabric').bumpMap, bumpScale: 0.35, roughness: 0.74, sheen: 0.35, sheenColor: new THREE.Color('#ffffff'), sheenRoughness: 0.6 }))); },
  // glossy eye beads; the ink (mouth, arcs, brows, blush) is matte and transparent only so the blush fades at its edge
  get face() { return cached('vc:face', () => phys({ vertexColors: true, roughness: 0.16, clearcoat: 1, clearcoatRoughness: 0.08, side: THREE.DoubleSide })); }, // closed beads: two-sided only to share the crown's shader
  get ink() { return cached('vc:ink', () => std({ vertexColors: true, transparent: true, roughness: 0.75, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })); },
  get carry() { return cached('vc:carry', () => std({ vertexColors: true, roughness: 0.6, metalness: 0.05 })); },
  // hats are matte (no hot specular dot from above)
  get matte() { return cached('vc:matte', () => phys({ vertexColors: true, roughness: 0.64, sheen: 0.3, sheenColor: new THREE.Color('#ffffff'), sheenRoughness: 0.6 })); },
  // the Foreman's gold: warm, satin, never mirror-dark (gold belongs to him alone, ART_BIBLE rule 5)
  get gold() { return cached('vc:gold', () => phys({ vertexColors: true, metalness: 0.45, roughness: 0.42, clearcoat: 0.35, clearcoatRoughness: 0.45, side: THREE.DoubleSide })); },
  // The Secretary's tiara: satin silver (a touch rougher than the Foreman's gold, never mirror-bright)
  get silver() { return cached('vc:silver', () => phys({ vertexColors: true, metalness: 0.2, roughness: 0.44, clearcoat: 0.3, clearcoatRoughness: 0.45, emissive: '#dfe4ff', emissiveIntensity: 0.16 })); },
  get velvet() { return cached('vc:velvet', () => phys({ vertexColors: true, roughness: 0.92, sheen: 1, sheenColor: new THREE.Color('#ff9fb0'), sheenRoughness: 0.35 })); },
  get silk() { return cached('vc:silk', () => phys({ vertexColors: true, roughness: 0.6, sheen: 0.9, sheenColor: new THREE.Color('#7a7f98'), sheenRoughness: 0.4 })); },
  fabric(kind = 'fabric', o = {}) { return fabricMat('#ffffff', kind, { ...o, extra: { vertexColors: true, ...(o.extra || {}) } }); },
};
function partyTex() {
  const c = document.createElement('canvas'); c.width = 128; c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = '#ff9fbf'; g.fillRect(0, 0, 128, 128);
  g.strokeStyle = '#fff1c4'; g.lineWidth = 11;
  for (let i = -2; i < 6; i++) { g.beginPath(); g.moveTo(i * 32, 128); g.lineTo(i * 32 + 64, 0); g.stroke(); }
  g.fillStyle = '#86d6e8';
  for (let i = 0; i < 8; i++) { g.beginPath(); g.arc(8 + i * 32 % 128, 30 + (i % 3) * 36, 4.5, 0, 7); g.fill(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(2, 1); return t;
}
function fabricMat(color, kind = 'fabric', o = {}) {
  return cached(`fab:${color}:${kind}:${JSON.stringify(o)}`, () => {
    const s = surface(kind);
    return phys({ color, map: s.map, bumpMap: s.bumpMap, bumpScale: o.bump ?? 0.6, roughness: o.rough ?? 0.9, sheen: o.sheen ?? 0.5, sheenColor: new THREE.Color(mix(color, '#ffffff', 0.4)), ...(o.extra || {}) });
  });
}

function add(parent, geometry, material, x, y, z, s, r) {
  const m = new THREE.Mesh(geometry, material);
  m.position.set(x, y, z);
  if (s != null) Array.isArray(s) ? m.scale.set(s[0], s[1], s[2]) : m.scale.setScalar(s);
  if (r) m.rotation.set(r[0], r[1], r[2]);
  parent.add(m);
  return m;
}

// ---------- hats ----------
// Each hat is a list of [material, pieces]: the pieces of one material are merged into a single mesh (built once and
// shared by every wearer), with vertex colours for the cloths and trims. Every hat has a contrasting band or brim
// edge so it reads from above. The hat group is scaled 0.9 and tilted back 12 degrees so the eyes stay visible from
// the floor camera; every hat stays within 0.23 m of the head's centre line sideways and 0.26 m forward.
const S3 = (x, y, z, sx, sy = sx, sz = sx, rx = 0, ry = 0, rz = 0) => M4(x, y, z, rx, ry, rz, sx, sy, sz);
const torus = (r, t, a, b, arc) => geoOnce(`torus:${r}:${t}:${a}:${b}:${arc || 0}`, () => new THREE.TorusGeometry(r, t, lq(a, 4), b, arc || TAU)); // rings keep their full round on the floor (a coarser ring dips into the head)
// The tiara's plate (polish round 5): a thin curved sheet that stands on the head surface from yaw -1.08 to 1.08 at the
// band's pitch, hAt(yaw) tall (soft scallops), thickness 0.006, front, back and top edge in one indexed geometry.
function tiaraPlate(at, up, hAt, fl) {
  return geoOnce('tiaraPlate:' + hAt(0).toFixed(4), () => {
    const N = fl ? 36 : 64, T = 0.003, pos = [], idx = [];
    const ring = [];
    for (let i = 0; i <= N; i++) {
      const a = -1.08 + (2.16 * i) / N, s = at(a, 0.004), u = up(s), h = hAt(a);
      const top = s.p.clone().addScaledVector(u, h), bot = s.p.clone().addScaledVector(u, -0.004);
      for (const k of [1, -1]) { const o = s.n.clone().multiplyScalar(T * k); ring.push(bot.clone().add(o), top.clone().add(o)); }
    }
    for (const p of ring) pos.push(p.x, p.y, p.z);
    // per column i: 4 vertices [front bot, front top, back bot, back top]
    for (let i = 0; i < N; i++) {
      const a = i * 4, b = a + 4;
      idx.push(a, b, a + 1, b, b + 1, a + 1); // front
      idx.push(a + 2, a + 3, b + 2, b + 2, a + 3, b + 3); // back
      idx.push(a + 1, b + 1, a + 3, b + 1, b + 3, a + 3); // top edge
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  });
}
// polish round 5: floor domes stand taller (a flat dome seen from behind, lit from the front, read as the inside of a bowl)
const domeK = () => (LOD === 'floor' ? FLOOR_HAT.dome : 1);
// polish round 5: a bright rim round a same-colour dome is what read as an open bowl, so on the floor a brim edge is a
// shade of the hat itself ('high' keeps its cream edge)
const rimC = (hi, floor) => (LOD === 'floor' ? floor : hi);
// a disc that closes an open crown from below (floor detail only; 'high' is unchanged): r, y in hat space, colour
const shut = (G, y, rx, rz, c) => (LOD === 'floor' ? [{ geo: G.disc, m: S3(0, y, 0, rx, 1, rz, Math.PI), c }] : []);
const HATS = {
  hardhat: (G) => [[VC.matte, [
    { geo: G.dome, m: S3(0, 0, 0, 0.158, 0.125 * domeK(), 0.158), c: rimC('#f4c65a', '#ffd873') },
    { geo: roundedCyl(0.19, 0.012, 0.006, 20), m: S3(0, 0.004, 0.018, 1, 1, 1.05), c: '#f4c65a' },
    { geo: torus(1, 0.06, 6, 24), m: S3(0, 0.005, 0.018, 0.192, 0.2, 0.2, Math.PI / 2), c: rimC('#fff2cf', '#dc9c35') }, // cream brim edge
    { geo: torus(1, 0.07, 6, 16, Math.PI), m: S3(0, 0, 0, 0.158, 0.126 * domeK(), 0.158, 0, Math.PI / 2, 0), c: '#f0b54a' },
    { geo: roundedCyl(0.024, 0.008, 0.003, 14), m: S3(0, 0.07 * domeK(), 0.132, 1, 1, 1, Math.PI / 2 - 0.62), c: '#ff9152' },
  ]]],
  explorer: (G) => [[VC.fabric('fabric', { bump: 0.5, rough: 0.85 }), [
    { geo: G.dome, m: S3(0, 0, 0, 0.142, 0.12 * domeK(), 0.142), c: '#b2cc92' },
    { geo: roundedCyl(0.225, 0.012, 0.006, 20), m: S3(0, 0.008, 0, 1), c: '#b2cc92' },
    { geo: torus(1, 0.04, 5, 24), m: S3(0, 0.008, 0, 0.222, 0.222, 0.3, Math.PI / 2), c: rimC('#eef3dd', '#86a266') },
    { geo: roundedCyl(0.146, 0.03, 0.01), m: S3(0, 0.03, 0, 1), c: '#5f7a48' },
    { geo: G.cyl, m: S3(0, 0.062 * domeK(), 0.128, 0.03, 0.028, 0.03, Math.PI / 2 - 0.3), c: '#8f96ab' },
    { geo: G.cyl, m: S3(0, 0.066 * domeK(), 0.143, 0.022, 0.004, 0.022, Math.PI / 2 - 0.3), c: [3, 2.8, 2, 1] },
  ]]],
  beret: (G) => [[VC.fabric('fabric', { bump: 0.35, sheen: 0.8 }), [
    { geo: G.sphere, m: S3(-0.02, 0.032, -0.01, 0.172, 0.05, 0.162, 0, 0, 0.18), c: '#de6f76' },
    { geo: roundedCyl(0.152, 0.022, 0.009), m: S3(0, -0.004, 0, 1, 1, 0.93), c: '#9c3d48' },
    { geo: G.cyl, m: S3(0.02, 0.085, 0, 0.008, 0.03, 0.008), c: '#de6f76' },
  ]]],
  antenna: (G) => [[VC.matte, [
    { geo: roundedCyl(0.12, 0.024, 0.011), m: S3(0, 0, 0, 1), c: rimC('#3d4364', '#8f97c9') },
    { geo: torus(1, 0.08, 6, 22), m: S3(0, 0.002, 0, 0.12, 0.12, 0.15, Math.PI / 2), c: rimC('#d9ddef', '#7780b4') },
    // on the floor a rounded cap, not a flat dark plate (it read as a hole in the head)
    ...(LOD === 'floor' ? [{ geo: G.dome, m: S3(0, 0.006, 0, 0.112, 0.085, 0.112), c: '#a4abd8' }] : []),
    { geo: G.cyl, m: S3(0, 0.1, 0, 0.006, 0.19, 0.006), c: '#c7cbe0' },
    { geo: G.ball, m: S3(0, 0.014, 0, 0.024), c: '#c7cbe0' },
  ]]],
  beanie: (G) => [[VC.fabric('knit', { bump: 1.2, rough: 0.95, sheen: 0.7 }), [
    { geo: G.dome, m: S3(0, -0.03, 0, 0.178, 0.155, 0.168), c: '#e87373' },
    { geo: torus(1, 0.2, 8, 24), m: S3(0, -0.025, 0, 0.168, 0.16, 0.12, Math.PI / 2), c: '#f6f1e6' },
    { geo: G.mid, m: S3(0, 0.135, 0, 0.042), c: '#f6f1e6' },
    ...shut(G, -0.03, 0.178, 0.168, '#b85a5a'),
  ]]],
  cap: (G) => [[VC.fabric('fabric'), [
    { geo: G.dome, m: S3(0, 0, 0, 0.158, 0.115 * domeK(), 0.158), c: '#5a8eea' },
    { geo: G.mid, m: S3(0, 0.008, 0.15, 0.105, 0.012, 0.085, 0.08), c: '#2f4f9a' },
    { geo: torus(1, 0.05, 5, 22), m: S3(0, 0.006, 0, 0.158, 0.158, 0.2, Math.PI / 2), c: '#f4f1ea' },
    { geo: G.ball, m: S3(0, 0.115 * domeK(), 0, 0.017), c: '#f4f1ea' },
    ...shut(G, 0, 0.158, 0.158, '#3d64b4'),
  ]]],
  tophat: (G) => [[VC.silk, [
    { geo: roundedCyl(0.1, 0.18, 0.02), m: S3(0, 0.095, 0, 1), c: '#2a2c36' },
    { geo: roundedCyl(0.17, 0.014, 0.007, 20), m: S3(0, 0.005, 0, 1), c: '#2a2c36' },
    { geo: roundedCyl(0.106, 0.036, 0.014), m: S3(0, 0.036, 0, 1), c: '#c23a4c' },
  ]]],
  chef: (G) => [[VC.fabric('fabric', { bump: 0.4, sheen: 0.3 }), [
    { geo: roundedCyl(0.115, 0.085, 0.014), m: S3(0, 0.04, 0, 1), c: '#fbfaf6' },
    { geo: roundedCyl(0.118, 0.024, 0.01), m: S3(0, 0.012, 0, 1), c: '#a9bde0' },
    ...[0, 1, 2, 3, 4, 5].map((i) => ({ geo: G.ball, m: S3(Math.cos(i * 1.047) * 0.065, 0.11, Math.sin(i * 1.047) * 0.065, 0.07, 0.06, 0.07), c: '#fbfaf6' })),
    { geo: G.mid, m: S3(0, 0.14, 0, 0.08, 0.065, 0.08), c: '#fbfaf6' },
  ]]],
  // a sun visor: a slim white band and a flat green peak tipped down over the eyes; the open top of the head shows
  visor: (G) => [[VC.fabric('fabric', { bump: 0.4, extra: { side: THREE.DoubleSide } }), [
    { geo: torus(1, 0.05, 6, 24), m: S3(0, 0.08, -0.006, 0.226, 0.184, 0.24, Math.PI / 2 + 0.05), c: '#f4f1ea' },
    { geo: geoOnce('visorPeak', () => new THREE.CylinderGeometry(1, 1, 1, 16, 1, false, -Math.PI / 2, Math.PI)), m: S3(0, 0.074, 0.12, 0.17, 0.008, 0.1, 0.14), c: '#62c48e' },
  ]]],
  // soft denim bucket hat: a tapered crown, a drooping brim, a cream band
  // (it wraps the head, so it is built to fit it: head space, not shrunk)
  bucket: (G) => [[VC.fabric('fabric', { bump: 0.5, extra: { side: THREE.DoubleSide } }), [
    { geo: geoOnce('bucketCrown', () => new THREE.CylinderGeometry(0.15, 0.205, 0.1, 24)), m: S3(0, 0.16, -0.008, 1, 1, 0.86), c: '#93bbdb' },
    { geo: G.mid, m: S3(0, 0.208, -0.008, 0.15, 0.03, 0.129), c: '#93bbdb' },
    { geo: geoOnce('bucketBrim', () => new THREE.CylinderGeometry(0.205, 0.262, 0.045, 28, 1, true)), m: S3(0, 0.095, -0.008, 1, 1, 0.86), c: '#7aa5c9' },
    { geo: geoOnce('bucketBand', () => new THREE.CylinderGeometry(0.192, 0.2, 0.026, 24)), m: S3(0, 0.128, -0.008, 1, 1, 0.86), c: '#f6f2ea' },
  ]]],
  // a flower crown: a green vine around the head with five blooms across the front
  flower: (G) => {
    const items = [{ geo: torus(1, 0.05, 6, 24), m: S3(0, 0.084, -0.006, 0.226, 0.184, 0.24, Math.PI / 2 + 0.05), c: '#6cae78' }];
    [-1.5, -0.75, 0, 0.75, 1.5].forEach((a, i) => {
      const cx = Math.sin(a) * 0.232, cz = Math.cos(a) * 0.19 - 0.006, cy = 0.09 + Math.cos(a) * 0.008;
      items.push({ geo: G.tip, m: S3(cx + Math.sin(a) * 0.014, cy, cz + Math.cos(a) * 0.014, 0.013), c: '#fff3c4' });
      for (let p = 0; p < 5; p++) {
        const b = (p / 5) * TAU + i, u = Math.cos(b) * 0.024, v = Math.sin(b) * 0.024;
        items.push({ geo: G.tip, m: S3(cx + Math.cos(a) * u, cy + v, cz - Math.sin(a) * u, 0.018, 0.018, 0.009, 0, a, 0), c: ['#ffa3bb', '#ffd585', '#bba3ff'][i % 3] });
      }
    });
    return [[VC.fabric('fabric', { bump: 0.3, rough: 0.7 }), items]];
  },
  // The Secretary's tiara (polish round 5): one scalloped silver plate set back on the crown, above the brow line (never
  // across the forehead), over the top front of the head only (never a full ring, unlike the Foreman's gold crown): a
  // raised front peak of three soft rounded points (the middle one tallest) and two small ones further round, pearl
  // tips, a deeper silver rim along its foot and one white centre gem. One solid shape, so it reads as a tiara at
  // floor scale and in portraits (separate blades read as stitches). Built in head space, on the head's own surface,
  // never scaled with the floor hats; on the floor it is FLOOR_HAT.tiara x taller with bigger pearls.
  tiara: (G) => {
    // on the floor it is part of the matte cloth draw, where plain silver lit by the night lamps turned grey on her pale
    // blue head: its vertex colours go past white there (linear rgb; polish round 7)
    const fl = LOD === 'floor', silver = fl ? [2.1, 2.15, 2.4] : '#f3f5fb', deep = fl ? [1.1, 1.16, 1.5] : '#aab2ca', pitch = fl ? 0.88 : 0.98, hk = fl ? FLOOR_HAT.tiara : 1;
    const at = (a, off = 0.004) => surfAt(headF, HC, dirYP(a, pitch), off);
    const up = (s) => s.n.clone().multiplyScalar(0.2).add(V(0, 0.9, 0)).normalize();
    const PEAKS = [[0, 0.074, 0.12], [-0.44, 0.046, 0.1], [0.44, 0.046, 0.1], [-0.82, 0.018, 0.08], [0.82, 0.018, 0.08]];
    const hAt = (a) => (0.014 + PEAKS.reduce((m, [c, h, w]) => m + h * Math.exp(-(((a - c) / w) ** 2)), 0)) * hk;
    const metal = [{ geo: tiaraPlate(at, up, hAt, fl), c: silver }];
    const band = [];
    for (let k = 0; k <= 12; k++) band.push(at(-1.08 + k * 0.18, 0.006).p);
    metal.push({ geo: taperTube(band, fl ? 0.0075 : 0.006, fl ? 0.0075 : 0.006, { segs: 18, radial: 6 }), c: deep });
    const gems = [];
    for (const [c, , , ] of PEAKS) {
      const s = at(c, 0.006), tip = s.p.clone().addScaledVector(up(s), hAt(c) + 0.004);
      gems.push({ geo: G.hi, m: S3(tip.x, tip.y, tip.z, (c ? (Math.abs(c) > 0.6 ? 0.0075 : 0.0095) : 0.012) * (fl ? 1.25 : 1)), c: '#fbf8ff' });
    }
    // the centre gem: one white teardrop on the front of the middle point, low down
    const s0 = at(0, 0.006), g0 = s0.p.clone().addScaledVector(up(s0), hAt(0) * 0.38).addScaledVector(s0.n, 0.006);
    gems.push({ geo: G.hi, m: onSurface(g0, s0.n, 0.013 * (fl ? 1.2 : 1), 0.018 * (fl ? 1.2 : 1), 0.007), c: '#ffffff' });
    return [[VC.silver, metal], [VC.face, gems]];
  },
  // a paper party cone with a pompom, worn at a jaunty tilt
  party: (G) => {
    const tilt = M4(-0.012, 0, 0, -0.08, 0, 0.16);
    const at = (m) => tilt.clone().multiply(m);
    return [
      [cached('partyPaper', () => phys({ map: partyTex(), roughness: 0.66, sheen: 0.3 })), [{ geo: geoOnce('partyCone', () => new THREE.ConeGeometry(0.088, 0.21, 20)), m: at(S3(0, 0.118, 0, 1)) }]],
      [VC.fabric('knit', { bump: 0.8 }), [
        { geo: torus(0.088, 0.013, 6, 20), m: at(S3(0, 0.016, 0, 1, 1, 1, Math.PI / 2)), c: '#7ad3e8' },
        { geo: G.ball, m: at(S3(0, 0.232, 0, 0.026)), c: '#ffd27a' },
      ]],
    ];
  },
  // the Foreman's crown: a flared gold band with rolled rims, five soft rounded points with pearl tips, gem studs,
  // and a ruby velvet cap filling the inside, so from above it is never an empty ring
  crown: (G) => {
    const gold = '#ffd36a', deep = '#e8ae45';
    const point = geoOnce('crownPoint', () => lathe([[0, 0.056], [0.014, 0.053], [0.022, 0.044], [0.024, 0.032], [0.025, 0.019], [0.031, 0.007], [0.035, 0]], 12));
    const items = [
      { geo: geoOnce('crownBand', () => lathe([[0.128, 0.074], [0.124, 0.05], [0.118, 0.02], [0.114, 0]], 32)), c: gold },
      { geo: torus(1, 0.075, 6, 24), m: S3(0, 0.002, 0, 0.116, 0.116, 0.13, Math.PI / 2), c: deep },
      { geo: torus(1, 0.06, 6, 24), m: S3(0, 0.074, 0, 0.128, 0.128, 0.13, Math.PI / 2), c: deep },
    ];
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * TAU + Math.PI / 2, x = Math.cos(a), z = Math.sin(a);
      items.push({ geo: point, m: M4(x * 0.124, 0.07, z * 0.124, z * 0.18, 0, -x * 0.18), c: gold });
      items.push({ geo: G.hi, m: S3(x * 0.134, 0.128, z * 0.134, 0.0135), c: '#fff4dc' });
      const b = a + Math.PI / 5, gx = Math.cos(b) * 0.124, gz = Math.sin(b) * 0.124;
      items.push({ geo: G.ball, m: S3(gx, 0.038, gz, 0.017, 0.017, 0.009, 0, Math.atan2(gx, gz), 0), c: i % 2 ? '#4f86ff' : '#ff4f78' });
    }
    return [
      [VC.gold, items],
      [VC.velvet, [{ geo: G.sphere, m: S3(0, 0.05, 0, 0.116, 0.07, 0.116), c: '#b8283f' }, { geo: G.tip, m: S3(0, 0.12, 0, 0.016), c: '#fff4dc' }]],
    ];
  },
  // a pirate captain's cocked hat: the brim is folded up on three sides, the front one a flat face with a small round
  // skull and crossbones (friendly: big eyes, no teeth), a cream edge all round, corners left, right and at the back
  pirate: (G) => {
    const fl = LOD === 'floor', felt = lin('#33344a'), dark = lin('#262738'), edge = lin(fl ? '#d9c8a4' : '#f3e6cc'), cream = '#fbf3e2', k = fl ? 1.3 : 1;
    // the brim's section at yaw a, t from the crown (0) to the edge (1): [out, up]; inner lifts the side facing the crown
    const at = (a, t, inner = 0) => {
      const f = Math.pow(0.5 + 0.5 * Math.cos(3 * a), 0.75), q = (p0, p1, p2) => (1 - t) * (1 - t) * p0 + 2 * t * (1 - t) * p1 + t * t * p2;
      return [q(0.11, lerp(0.17, 0.2, f), lerp(0.235, 0.158, f)) - inner * f, q(0, 0, lerp(0.034, 0.128, f)) + inner * (1 - f)];
    };
    const rows = [[0, 0.007, dark], [0.5, 0.007, dark], [0.86, 0.007, dark], [0.861, 0.0075, edge], [1, 0.004, edge], [1, 0, edge], [0.87, -0.0005, edge], [0.869, 0, felt], ...(fl ? [] : [[0.6, 0, felt], [0.3, 0, felt]]), [0, 0, felt]];
    const brim = revolve(rows.length + 1, fl ? 27 : 72, (i, j, a) => (rows[i] ? [...at(a, rows[i][0], rows[i][1]), rows[i][2]] : [0, 0, felt]));
    // the mark, laid on the front fold
    const [r0, y0] = at(0, 0.62), [r1, y1] = at(0, 0.66), n = V(0, r0 - r1, y1 - y0).normalize(), mark = onSurface(V(0, y0, r0), n, k);
    const on = (geo, c, ...m) => ({ geo, c, m: mark.clone().multiply(S3(...m)) });
    const items = [{ geo: brim }, { geo: G.dome, m: S3(0, 0, 0, 0.122, 0.1 * domeK(), 0.122), c: '#33344a' }];
    for (const s of [-1, 1]) {
      items.push(on(G.cyl, cream, 0, -0.006, 0.003, 0.0048, 0.074, 0.0048, 0, 0, s * 1.05));
      for (const e of [-1, 1]) items.push(on(G.tip, cream, e * 0.033, -0.006 + s * e * 0.019, 0.003, 0.0085));
      items.push(on(G.tip, '#262738', s * 0.0105, 0.004, 0.0125, 0.0072, 0.0082, 0.004));
    }
    items.push(on(G.ball, cream, 0, 0.004, 0.004, 0.0245, 0.0215, 0.011), on(G.ball, cream, 0, -0.0145, 0.004, 0.0145, 0.011, 0.0095));
    return [[VC.matte, items]];
  },
  none: () => [],
};
const HATC = new Map();
// floor hats (polish round 4): saturation and value times k on the merged vertex colours (the floor cache only)
function toneDown(g, k) {
  const c = g.getAttribute('color');
  if (!c) return;
  for (let i = 0; i < c.count; i++) {
    const r = c.getX(i), gg = c.getY(i), b = c.getZ(i), l = 0.2126 * r + 0.7152 * gg + 0.0722 * b;
    c.setXYZ(i, (l + (r - l) * k) * k, (l + (gg - l) * k) * k, (l + (b - l) * k) * k);
  }
  c.needsUpdate = true;
}
// collect (floor detail): vertex-coloured cloth pieces go into that list (for the one matte draw) instead of the
// group; gold, the party paper and the antenna light stay their own meshes.
function buildHat(group, hat, collect) {
  const name = HATS[hat] ? hat : 'hardhat';
  let list = HATC.get(name + ':' + LOD);
  if (!list) {
    list = HATS[name](geo()).map(([mat, items]) => ({ mat, geo: merge(items) }));
    if (LOD === 'floor' && !FLOOR_HAT.keep.includes(name)) for (const h of list) if (h.mat.vertexColors) toneDown(h.geo, FLOOR_HAT.tone);
    HATC.set(name + ':' + LOD, list);
  }
  for (const h of list) {
    if (collect && h.mat.vertexColors && h.mat !== VC.gold) collect.push(h.geo);
    else group.add(new THREE.Mesh(h.geo, h.mat));
  }
  if (name === 'antenna') group.userData.blink = add(group, geo().ball, std({ color: '#b59cff', emissive: '#b59cff', emissiveIntensity: 2 }), 0, 0.2, 0, 0.028);
  return name;
}

// ---------- the skinned body (body, arms, legs, tail and fins in one draw) ----------
const armRest = (side) => M4(0, 0, 0, -0.72, 0, side * 0.26); // how an arm hangs from its shoulder pivot
// Bone order: 0 body, 1 left arm, 2 right arm, 3-6 legs FL FR BL BR, 7 tail, 8 tail tip.
function skinGeo(L, fin) {
  return geoOnce(`skin:${L.boss ? 1 : 0}:${fin}${L.hook ? ':hook' : ''}`, () => {
    const G = geo(), B = L.body, F = bodyF(B);
    const ao = (base) => (i, P, N) => {
      const ny = N.getY(i), y = P.getY(i);
      const k = 1 - 0.2 * sstep(0.45, 1, ny) * sstep(B.cy, B.cy + B.h, y) - 0.24 * sstep(0.2, 1, -ny);
      return [base * k, base * k, base * k, 1];
    };
    const body = sculpt(F, V(0, B.cy, 0), 28, 16);
    const items = [{ geo: body, b: 0, c: ao(1) }];
    // dorsal ridge down the back into the tail
    const back = [];
    for (let i = 0; i <= 6; i++) { const s = surfAt(F, V(0, B.cy, 0), dirYP(Math.PI, 0.95 - i * 0.2)); back.push(s.p); }
    items.push({ geo: finRibbon(back, (t) => 0.004 + Math.sin(t * Math.PI) * 0.018, () => 0.002, 10), b: 0, c: lin(fin), uv: SKIN_UV.fin });
    // arms (pivot at the shoulder, swung out a little and forward)
    for (const side of [-1, 1]) {
      const g = side < 0 ? (L.hook ? G.stump : mirrorX(G.arm)) : G.arm;
      items.push({ geo: g, m: M4(side * L.arm[0], L.arm[1], L.arm[2], 0, 0, 0).multiply(armRest(side)), b: side < 0 ? 1 : 2, uv: SKIN_UV.arm, c: [0.93, 0.93, 0.93, 1] });
    }
    // legs (feet turned out a little)
    L.legs.forEach(([lx, lz], i) => {
      const side = Math.sign(lx), g = side < 0 ? mirrorX(G.leg) : G.leg;
      items.push({ geo: g, m: M4(lx, L.hipY, lz, 0, side * (i < 2 ? 0.2 : 0.42), 0), b: 3 + i, uv: SKIN_UV.leg, c: (j, P) => { const k = 0.9 + 0.1 * sstep(-0.075, -0.04, P.getY(j)); return [k, k, k, 1]; } });
    });
    // tail and its fin: weights blend from the tail bone to the tip bone across the middle
    const T = L.tail, tw = (i, g) => [7, 8, sstep(0.3, 0.7, g.attributes.uv.getX(i))];
    items.push({ geo: G.tail, m: M4(T[0], T[1], T[2]), w: tw, uv: [0.75, 0.6], c: [0.97, 0.97, 0.97, 1] });
    items.push({ geo: G.tailFin, m: M4(T[0], T[1], T[2]), w: tw, uv: SKIN_UV.fin, c: lin(fin) });
    const g = merge(items);
    g.boundingSphere = new THREE.Sphere(V(0, 0.28, -0.02), 0.62); // generous: the bones move it
    return g;
  });
}

// ---------- outfits ----------
// Crew: soft overalls in the role colour (shorts all round, a bib with two straps, a stitched pocket patch and two
// buttons), cut from a shell that hugs the body; the cut edges get a darker hem. Foreman: a waistcoat over a white
// shirt with a flat shaped tie and gold buttons. One mesh, one draw, attached to parts.body.
function outfitGeo(L, cloth, tie) {
  return geoOnce(`outfit:${L.boss ? 1 : 0}:${cloth}:${tie}`, () => {
    const G = geo(), B = L.body, F = bodyF(B), C = V(0, B.cy, 0);
    const ws = L.boss ? 48 : 36, front = ws / 4, backc = (ws * 3) / 4;
    const items = [];
    const cl = lin(cloth), hem = lin(mix(cloth, '#1b1530', 0.28));
    if (!L.boss) {
      const waist = B.cy - 0.012, bibTop = B.cy + 0.088;
      const keep = (ixc, iy, yc) => {
        if (yc < waist) return true;
        const df = Math.abs(ixc - front), db = Math.abs(ixc - backc);
        if (df < 3.1 && yc < bibTop) return true; // bib
        if (yc >= bibTop - 0.01 && Math.abs(df - 2.5) < 0.1) return true; // straps over the shoulders
        if (Math.abs(db - 2.5) < 0.1) return true; // straps down the back
        return false;
      };
      const shell = sculpt(F, C, ws, 20, { offset: 0.0065, keep, fixedW: true }); // fixed columns: the cut counts them
      const edge = shell.userData.edge;
      items.push({ geo: shell, c: (i) => (edge[i] ? hem : cl) });
      // pocket patch with stitching, and the strap buttons
      const pk = surfAt(F, C, dirYP(0, 0.32), 0.009);
      items.push({ geo: roundedCyl(0.026, 0.006, 0.0028, 12), m: onSurface(pk.p, pk.n, 1, 0.9, 1).multiply(M4(0, 0, 0, Math.PI / 2)), c: mix(cloth, '#ffffff', 0.22) });
      const st = geoOnce('stitch', () => new THREE.TorusGeometry(0.0205, 0.0016, 3, 32));
      items.push({ geo: st, m: onSurface(pk.p.clone().addScaledVector(pk.n, 0.0035), pk.n, 1, 0.9, 1), c: (i) => ((i % 33) % 4 < 2 ? lin('#fff6e4') : lin(mix(cloth, '#ffffff', 0.22))) });
      for (const s of [-1, 1]) {
        const b = surfAt(F, C, dirYP(s * 0.47, 0.64), 0.008);
        items.push({ geo: G.hi, m: onSurface(b.p, b.n, 0.011, 0.011, 0.006), c: '#f4ecda' });
      }
    } else {
      // waistcoat to the chest, a V opening showing the shirt
      const top = B.cy + 0.118, vTip = B.cy + 0.02;
      const keep = (ixc, iy, yc) => yc < top;
      const shell = sculpt(F, C, ws, 24, { offset: 0.006, keep });
      const P = shell.attributes.position, edge = shell.userData.edge, shirt = lin('#f7f4ee'), vest = lin(cloth), vhem = lin(mix(cloth, '#000000', 0.3));
      items.push({ geo: shell, c: (i) => {
        const x = P.getX(i), y = P.getY(i), z = P.getZ(i);
        const half = Math.max(0, (y - vTip) / (top - vTip)) * 0.075 + 0.01;
        if (z > 0 && Math.abs(x) < half && y > vTip - 0.012) return shirt;
        return edge[i] ? vhem : vest;
      } });
      // satin lapels along the V (crisp edges over the shirt line), bent onto the body like the tie
      const bend = (g, off) => {
        const p = g.attributes.position;
        for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i); p.setXYZ(i, x, y, solve(F, x, y, 0, 0, 0, 1) + off + z); }
        g.computeVertexNormals();
        return g;
      };
      for (const s of [-1, 1]) {
        const sh = new THREE.Shape(), xt = 0.075, w = 0.026;
        sh.moveTo(-s * 0.004, vTip - top - 0.012); sh.lineTo(s * (xt - 0.004), 0); sh.lineTo(s * (xt + w), 0); sh.lineTo(s * w * 0.7, vTip - top - 0.018); sh.closePath();
        const lg = new THREE.ExtrudeGeometry(sh, { depth: 0.0025, bevelEnabled: false, curveSegments: 1 });
        lg.translate(0, top, 0);
        items.push({ geo: bend(subdivide(lg, 4), 0.0066), c: mix(cloth, '#000000', 0.32) });
      }
      // flat shaped tie: knot and blade, bent onto the shirt
      if (tie) {
        const sh = new THREE.Shape();
        sh.moveTo(-0.011, 0.0); sh.lineTo(0.011, 0.0); sh.lineTo(0.008, -0.017); sh.lineTo(0.017, -0.075); sh.lineTo(0, -0.093); sh.lineTo(-0.017, -0.075); sh.lineTo(-0.008, -0.017); sh.closePath();
        const tg = new THREE.ExtrudeGeometry(sh, { depth: 0.003, bevelEnabled: true, bevelThickness: 0.0015, bevelSize: 0.0015, bevelSegments: 2 });
        const p = tg.attributes.position, y0 = top - 0.006;
        for (let i = 0; i < p.count; i++) {
          const x = p.getX(i), y = p.getY(i) + y0, z = p.getZ(i);
          const zs = solve(F, x, y, 0, 0, 0, 1);
          p.setXYZ(i, x, y, zs + 0.006 + z);
        }
        tg.computeVertexNormals();
        items.push({ geo: tg, c: tie });
        // shirt collar points either side of the knot
        for (const s of [-1, 1]) {
          const q = surfAt(F, C, dirYP(s * 0.2, 0.78), 0.008);
          items.push({ geo: G.tip, m: onSurface(q.p, q.n, 0.022, 0.012, 0.006).multiply(M4(0, 0, 0, 0, 0, s * 0.7)), c: '#fbf9f4' });
        }
      }
      for (let i = 0; i < 3; i++) {
        const b = surfAt(F, C, dirYP(0, -0.05 - i * 0.24), 0.008);
        items.push({ geo: G.ball, m: onSurface(b.p, b.n, 0.0085, 0.0085, 0.005), c: '#ffd36a' });
      }
    }
    return merge(items);
  });
}

// The Secretary's dress (crew build only; opts.dress = { trim, sash }): a fitted bodice cut from the body shell with a
// scooped neckline piped in the trim colour and three pearl buttons, a sash at the waist with a bow at the front, and
// a pleated skirt that flares from the waist to a trim-coloured hem just above the feet. The skirt is laid out from
// the body's own girth at the waist, so it never shows a gap; it stays outside the legs' swing (the hips are at
// 0.078 m, the thighs within 0.135 m of the centre, the skirt 0.14 to 0.18 m) and the feet show under the hem.
// One mesh, one draw, like the overalls.
function dressGeo(L, cloth, D) {
  const trimC = D.trim || '#fff4ec', sashC = D.sash || '#9cc8ea';
  return geoOnce(`dress:${cloth}:${trimC}:${sashC}`, () => {
    const G = geo(), B = L.body, F = bodyF(B), C = V(0, B.cy, 0);
    const ws = 36, front = ws / 4, yw = B.cy - 0.03, yh = 0.05, top = B.cy + 0.09;
    const items = [];
    const cl = lin(cloth), trim = lin(trimC);
    // bodice: from just under the sash to the neckline, which scoops 3 cm lower at the front
    const keep = (ixc, iy, yc) => {
      if (yc < yw - 0.012) return false;
      const df = Math.min(Math.abs(ixc - front), ws - Math.abs(ixc - front)) / ws;
      return yc < top - 0.03 * Math.max(0, 1 - df / 0.16);
    };
    const shell = sculpt(F, C, ws, 24, { offset: 0.0065, keep, fixedW: true });
    const edge = shell.userData.edge, SP = shell.attributes.position;
    items.push({ geo: shell, c: (i) => (edge[i] && SP.getY(i) > yw ? trim : cl) });
    for (let i = 0; i < 3; i++) {
      const b = surfAt(F, C, dirYP(0, 0.12 + i * 0.17), 0.008);
      items.push({ geo: G.tip, m: onSurface(b.p, b.n, 0.0085, 0.0085, 0.005), c: '#fbf6f0' });
    }
    // the body's girth at the waist, per column (column 0 faces +z)
    const segs = LOD === 'high' ? 60 : 48, R = [];
    for (let j = 0; j <= segs; j++) { const a = (j / segs) * TAU; R.push(solve(F, 0, yw, 0, Math.sin(a), 0, Math.cos(a))); }
    // rows of { y, d (out from the body), c } over that girth, pleat(row) in metres
    // (step > 1 uses every step-th column: the sash needs fewer than the pleats)
    const girth = (rows, pleat, step = 1) => revolve(rows.length, segs / step, (i, j, a) => {
      const r = rows[i], w = Math.cos(a * 12);
      return [R[j * step] + r.d + (pleat ? pleat(i) * w : 0), r.y + (r.wave || 0) * w, r.c, r.y];
    });
    // the skirt: tucked under the sash, flaring, pleats deepening toward the hem, a trim band, and a lip turned under
    const sk = lin(mix(cloth, '#ffffff', 0.06)), skD = lin(mix(cloth, '#1b1530', 0.3));
    const skirt = [
      { y: yw + 0.006, d: 0.002, c: sk }, { y: yw - 0.012, d: 0.009, c: sk }, { y: yw - 0.035, d: 0.021, c: sk },
      { y: yw - 0.06, d: 0.032, c: sk }, { y: yh + 0.016, d: 0.041, c: sk }, { y: yh + 0.015, d: 0.0412, c: trim },
      { y: yh, d: 0.046, c: trim, wave: 0.003 }, { y: yh - 0.002, d: 0.042, c: trim, wave: 0.003 }, { y: yh + 0.006, d: 0.034, c: skD },
    ];
    items.push({ geo: girth(skirt, (i) => [0, 0, 0.002, 0.004, 0.006, 0.006, 0.007, 0.0065, 0.005][i]) });
    // the sash: a soft round band over the seam
    const sa = lin(sashC), sash = [];
    for (let k = 0; k <= 6; k++) { const v = (k / 6) * TAU; sash.push({ y: yw - Math.sin(v) * 0.011, d: 0.0105 + Math.cos(v) * 0.0055, c: sa }); }
    items.push({ geo: girth(sash, null, LOD === 'high' ? 2 : 3) });
    // the bow at the front: two loops, a knot and two short tails
    const bp = V(0, yw, R[0] + 0.016), bn = V(0, 0, 1), bow = (m) => onSurface(bp, bn, 1).multiply(m);
    for (const s of [-1, 1]) {
      items.push({ geo: G.ball, m: bow(S3(s * 0.022, 0.004, 0.004, 0.022, 0.014, 0.008, 0, 0, s * 0.3)), c: sashC });
      items.push({ geo: G.tip, m: bow(S3(s * 0.01, -0.02, 0.002, 0.007, 0.018, 0.004, 0, 0, s * 0.35)), c: mix(sashC, '#1b1530', 0.12) });
    }
    items.push({ geo: G.ball, m: bow(S3(0, 0, 0.008, 0.009, 0.01, 0.007)), c: mix(sashC, '#1b1530', 0.18) });
    return merge(items);
  });
}

// The pirate's outfit (crew build only; opts.pirate): dark breeches, a striped shirt, a coat open at the front with cream
// facings and a flared skirt, and a sash knotted at the side. Like the dress it is laid out from the body's own girth,
// clears the legs' swing, and is one mesh. The sleeves and the hook ride on the arms' bones (see buildAxoAt).
const PIRATE = { coat: '#b23a48', trim: '#f3e6cc', sash: '#2f9a96' };
const STEEL = { hi: '#c9d1de', floor: [0.68, 0.75, 0.9, 1] }; // satin steel, never gold (ART_BIBLE rule 5)
function pirateGeo(L, coat, D) {
  return geoOnce(`pirate:${coat}:${D.trim}:${D.sash}`, () => {
    const G = geo(), B = L.body, F = bodyF(B), C = V(0, B.cy, 0), hi = LOD === 'high';
    const yw = B.cy - 0.03, top = B.cy + 0.1, open = 0.5; // half the front opening, in radians
    const cl = lin(coat), lining = lin(mix(coat, '#1b1530', 0.45)), trim = lin(D.trim), white = lin('#fbf6ea'), navy = lin('#3a4a7c');
    const out = (a, y) => solve(F, 0, y, 0, Math.sin(a), 0, Math.cos(a));
    // rows of { y, d (out from the body), c, g (the height its girth is measured at), back (room for the back fin) }
    const wrap = (rows, cols, a0, a1, d = 0) => ({ geo: revolve(rows.length, hi ? cols : Math.ceil(cols / 2), (i, j, a) => [out(a, rows[i].g ?? rows[i].y) + rows[i].d + d + (rows[i].back || 0) * Math.exp(-(((a - Math.PI) / 0.16) ** 2)), rows[i].y, rows[i].c], a0, a1) });
    const items = [{ geo: sculpt(F, C, 36, 20, { offset: 0.005, keep: (ix, iy, y) => y < yw + 0.012 }), c: '#4a4870' }];
    const shirt = [], stripes = hi ? 7 : 5;
    for (let i = 0; i < stripes; i++) for (const e of [0, 1]) shirt.push({ y: lerp(top, yw, (i + e) / stripes), d: 0.007, c: i % 2 ? navy : white });
    items.push(wrap(shirt, 16, -open - 0.08, open + 0.08));
    // the coat in one sweep: chest, waist, flared skirt with a cream hem, and its lining back up to the waist
    const body = [[top, 0.01], [0.225, 0.011], [0.18, 0.012], [yw, 0.012]].map(([y, d]) => ({ y, d, c: cl, back: 0.016 }));
    const skirt = (c) => [{ y: 0.12, d: 0.021, c }, { y: 0.09, d: 0.034, c }].map((r) => ({ ...r, g: yw }));
    const hem = [[0.069, 0.042, cl], [0.0685, 0.0422, trim], [0.054, 0.047, trim], [0.052, 0.044, trim]].map(([y, d, c]) => ({ y, d, c, g: yw }));
    items.push(wrap([...body, ...skirt(cl), ...hem, { y: 0.09, d: 0.03, c: lining, g: yw }, { y: yw, d: 0.004, c: lining }], 48, open, TAU - open));
    // facings down both front edges
    const facing = [...body, ...skirt(cl), ...hem.slice(2)].map((r) => ({ ...r, c: trim }));
    for (const s of [-1, 1]) items.push(wrap(facing, 4, s * open - 0.09, s * open + 0.09, 0.003));
    // the sash, its knot at the side away from the hook, and two tails
    const sash = lin(D.sash), sashD = mix(D.sash, '#1b1530', 0.2);
    const n = hi ? 6 : 4;
    items.push(wrap(Array.from({ length: n + 1 }, (_, k) => ({ y: yw - Math.sin((k / n) * TAU) * 0.015, d: 0.015 + Math.cos((k / n) * TAU) * 0.007, c: sash, g: yw, back: 0.016 })), 40, 0, TAU));
    const ka = 0.42, kr = out(ka, yw) + 0.024, knot = onSurface(V(Math.sin(ka) * kr, yw, Math.cos(ka) * kr), V(Math.sin(ka), 0, Math.cos(ka)), 1);
    items.push({ geo: G.ball, m: knot.clone().multiply(S3(0, 0, 0, 0.018, 0.017, 0.012)), c: sashD });
    for (const [x, l] of [[-0.011, 0.034], [0.012, 0.027]]) items.push({ geo: G.ball, m: knot.clone().multiply(S3(x, -0.012 - l * 0.8, 0.009, 0.0105, l, 0.006, -0.3, 0, x * 14)), c: D.sash });
    return merge(items);
  });
}
// A coat sleeve with a wide turned-back cuff, in the shoulder pivot's space.
function sleeveGeo(coat, trim, side) {
  return geoOnce(`sleeve:${coat}:${trim}:${side}`, () => merge([
    { geo: lathe([[0, 0.028], [0.026, 0.023], [0.036, 0.004], [0.035, -0.036]], 14), m: armRest(side), c: coat },
    { geo: lathe([[0.034, -0.026], [0.041, -0.029], [0.044, -0.054], [0.041, -0.058], [0.02, -0.056]], 14), m: armRest(side), c: trim },
  ]));
}
// The steel hook in place of the left hand: a socket at the wrist and one big round hook, thicker on the floor.
function hookGeo() {
  return geoOnce('hook', () => {
    const G = geo(), fl = LOD === 'floor', c = fl ? STEEL.floor : STEEL.hi, r = fl ? 0.012 : 0.0085, R = fl ? 0.029 : 0.027, pts = [V(0, 0, 0), V(0, -0.018, 0)];
    for (let i = 0; i <= 6; i++) { const a = Math.PI * (1 + i * 0.165); pts.push(V(-R - Math.cos(a) * R, -0.034 + Math.sin(a) * R, 0)); }
    // bent at the wrist to point out to the side and curl up, flat to the viewer in front: clear of the coat at any size
    const tip = pts[pts.length - 1], m = armRest(-1), w = m.clone().multiply(M4(0, -0.068, 0, 0.72, 0, -0.9));
    const ring = taperTube(pts, r, r * 0.6, { segs: 18, radial: 8 });
    ring.index.array.reverse(); // taperTube's faces look inward: turned, or the near side is not drawn and the steel is dark
    return merge([
      { geo: lathe([[0, -0.05], [0.032, -0.052], [0.033, -0.062], [0.024, -0.074], [0.012, -0.08], [0, -0.08]], 14), m, c },
      { geo: ring, m: w, c },
      { geo: G.ball, m: w.clone().multiply(S3(tip.x, tip.y, tip.z, r * 0.62)), c },
    ]);
  });
}

// ---------- face ----------
// Wide-set glossy eyes (a black bead with a dark-brown iris ring and two catch-lights) in one glossy mesh, and the
// "ink" (smile, closed-eye arcs, brows, nostrils, blush) in one matte mesh, all placed on the head's surface (two
// draws). Expressions and blinks swap between cached geometry pairs.
const EYE = { yaw: 0.64, pitch: 0.07 };
// Polish round 2 (WS1): on the floor a face must read at about 28 px, so floor detail draws the eyes and the smile
// FACE_FLOOR.eye / .mouth times larger (eye width and height, not depth, so the bead never pokes further out), the
// strokes a touch bolder, the catch-light brighter and the blush stronger. 'high' (portraits, lab) is unchanged.
// polish round 4 (WS1): eyes x1.27 (was 1.15) and blush x1.29 (was 1.12) on the floor
const FACE_FLOOR = { eye: 1.27, mouth: 1.15, line: 1.2, blush: 0.8, blushSize: 1.29, hi: 1.25 };
const FACES = ['neutral', 'happy', 'focus', 'sad', 'surprised'];
function faceGeo(ring, name, open) {
  return geoOnce(`face:${ring}:${name}:${open ? 1 : 0}`, () => {
    const G = geo(), eyes = [], ink = [];
    const fl = LOD === 'floor', FE = fl ? FACE_FLOOR.eye : 1, FL = fl ? FACE_FLOOR.line : 1;
    const dark = lin(fl ? '#3a1a26' : '#4a2430'), line = lin(fl ? '#26141c' : '#2e1c24');
    const closed = !open || name === 'happy';
    const tube = (pts, r0, prof) => taperTube(pts, r0, r0, { segs: 12, radial: 5, profile: prof });
    // a stroke drawn on the head: rounded caps at both ends
    const stroke = (pts, r, c) => {
      ink.push({ geo: tube(pts, r, (t) => r * (0.8 + 0.2 * Math.sin(t * Math.PI))), c });
      for (const q of [pts[0], pts[pts.length - 1]]) ink.push({ geo: G.nub, m: M4(q.x, q.y, q.z, 0, 0, 0, r * 0.82), c });
    };
    const onHead = (w, off) => surfAt(headF, HC, w.clone().normalize(), off).p;
    for (const side of [-1, 1]) {
      const yaw = side * EYE.yaw, e = headAt(yaw, EYE.pitch);
      const axis = e.n.clone().multiplyScalar(0.55).add(V(0, 0, 0.45)).normalize();
      const E = onSurface(e.p.clone().addScaledVector(e.n, -0.013), axis, 1);
      const at = (m) => E.clone().multiply(m);
      if (!closed) {
        const sy = name === 'focus' ? 0.66 : name === 'surprised' ? 1.12 : name === 'sad' ? 0.92 : 1, sx = name === 'surprised' ? 1.08 : 1;
        eyes.push({ geo: G.eye, m: at(S3(0, 0, 0, 0.037 * sx * FE, 0.041 * sy * FE, 0.027)), c: (i, P) => {
          const z = P.getZ(i), k = sstep(0.66, 0.78, z) * (1 - sstep(0.9, 0.96, z));
          return [lerp(0.012, 0.16, k), lerp(0.009, 0.075, k), lerp(0.014, 0.045, k), 1];
        } });
        if (ring === 'pale') eyes.push({ geo: torus(1, 0.1, 5, 20), m: at(S3(0, 0, 0.012, 0.036 * sx, 0.04 * sy, 0.02)), c: '#b9c2e6' });
        const hb = fl ? FACE_FLOOR.hi : 1;
        eyes.push({ geo: G.hi, m: at(S3(-0.012 * FE, 0.015 * sy * FE, 0.024, 0.009 * FE, 0.009 * Math.max(0.75, sy) * FE, 0.006)), c: [4 * hb, 4 * hb, 4 * hb, 1] });
        eyes.push({ geo: G.nub, m: at(S3(0.012 * FE, -0.012 * sy * FE, 0.024, 0.0048 * FE)), c: [3.2 * hb, 3.2 * hb, 3.2 * hb, 1] });
      } else {
        // happy closed eyes: a round upward arc (^), symmetric in the eye's own frame, laid on the skin
        const pts = [];
        for (let k = 0; k <= 8; k++) { const u = k / 4 - 1; pts.push(onHead(V(u * 0.033 * FE, 0.018 * FE * (1 - u * u) - 0.006, 0.011).applyMatrix4(E), 0.0035)); }
        stroke(pts, 0.0058 * FL, line);
      }
      if (name === 'sad') {
        // droopy brows: the inner end raised
        const pts = [];
        for (let k = 0; k <= 4; k++) { const u = k / 2 - 1; pts.push(onHead(V(u * 0.026, 0.058 - u * side * 0.013 + 0.004 * (1 - u * u), 0.011).applyMatrix4(E), 0.003)); } // eye-local +x is screen right, so the inner end is -side
        stroke(pts, 0.0038, line);
      }
      // blush and nostrils
      const bl = headAt(side * 0.82, -0.13, 0.003), pink = lin(fl ? '#ff6f8f' : '#ff7f9b'), ba = fl ? FACE_FLOOR.blush : 0.55, bs = fl ? FACE_FLOOR.blushSize : 1;
      ink.push({ geo: G.blush, m: onSurface(bl.p, bl.n, 0.033 * bs, 0.026 * bs, 1), c: (i) => [pink[0], pink[1], pink[2], i === 0 ? ba : 0] });
      const ns = headAt(side * 0.1, -0.06, 0.001);
      ink.push({ geo: G.tip, m: onSurface(ns.p, ns.n, 0.0055, 0.004, 0.003), c: '#4a2c33' });
    }
    // mouth
    if (name === 'surprised') {
      const m = headAt(0, -0.29, 0.003);
      ink.push({ geo: torus(1, 0.32, 6, 18), m: onSurface(m.p, m.n, 0.016, 0.019, 0.012), c: dark });
      ink.push({ geo: G.blush, m: onSurface(m.p.clone().addScaledVector(m.n, -0.001), m.n, 0.013, 0.016, 1), c: '#7a3444' });
    } else {
      const W = ({ neutral: 0.56, happy: 0.64, focus: 0.22, sad: 0.3 }[name] || 0.56) * (fl ? FACE_FLOOR.mouth : 1);
      const depth = { neutral: 0.065, happy: 0.11, focus: 0.025, sad: -0.06 }[name] ?? 0.065;
      const pts = [];
      // the ends sit `depth` higher than the middle: a smile when depth > 0, a frown when it is negative
      for (let k = 0; k <= 8; k++) { const u = k / 4 - 1; pts.push(headAt(u * W, -0.27 + depth * (fl ? FACE_FLOOR.mouth : 1) * u * u, 0.002).p); }
      stroke(pts, 0.0042 * FL, dark);
    }
    return { eyes: merge(eyes), ink: merge(ink) };
  });
}

// ---------- gills ----------
// Three thick rounded stalks a side, each with a soft fringe of short rounded filaments and a round tip, fanned up and
// back so they read as a crown from above. Vertex colours fade from the body colour at the base to the gill colour
// at the tips. Built for the right side (+x) in its pivot's space; the left side is a mirror. Stays inside 0.29 m of
// the centre line.
const STALKS = [
  { y: 0.048, z: 0.0, el: 0.92, sw: 0.5, len: 0.13 },
  { y: 0.004, z: -0.012, el: 0.36, sw: 0.66, len: 0.128 },
  { y: -0.038, z: -0.024, el: -0.2, sw: 0.8, len: 0.106 },
];
// polish round 6: the floor camera looks down at about 50 degrees, and seen from the side the top stalk (53 degrees up)
// pointed straight at it: a loose stud on the skull. On the floor the top one stands up, the fan is wider, and all three
// grow out of one soft pad on the head (GILL_PAD). 'high' (portraits, the baked stills) is unchanged.
const STALKS_FLOOR = [
  { y: 0.052, z: -0.004, el: 1.22, sw: 0.45, len: 0.135 },
  { y: 0.004, z: -0.012, el: 0.3, sw: 0.6, len: 0.128 },
  { y: -0.038, z: -0.024, el: -0.3, sw: 0.72, len: 0.106 },
];
const GILL_PAD = [0.012, 0.006, -0.012, 0.03, 0.066, 0.036];
function frondSet() {
  return geoOnce('frondSet', () => {
    const G = geo(), parts = [], p = new THREE.Vector3(), tg = new THREE.Vector3(), q = new THREE.Quaternion(), Y = V(0, 1, 0);
    if (LOD === 'floor') { const [x, y, z, a, b, c] = GILL_PAD; parts.push({ geo: G.ball, m: M4(x, y, z, 0, 0, 0, a, b, c) }); }
    for (const s of LOD === 'floor' ? STALKS_FLOOR : STALKS) {
      const dir = V(Math.cos(s.el) * Math.cos(s.sw), Math.sin(s.el), -Math.cos(s.el) * Math.sin(s.sw));
      const base = V(-0.012, s.y, s.z);
      const pts = [base, base.clone().addScaledVector(dir, s.len * 0.5).add(V(0, 0.006, 0)), base.clone().addScaledVector(dir, s.len).add(V(0, 0.016, -0.006))];
      const curve = new THREE.CatmullRomCurve3(pts);
      parts.push(taperTube(pts, 0.019, 0.013, { segs: 5, radial: 7, profile: (t) => 0.019 - 0.005 * t }));
      const end = curve.getPointAt(1);
      parts.push({ geo: G.hi, m: M4(end.x, end.y, end.z, 0, 0, 0, 0.0155) });
      // the fringe: two rows of plump rounded filaments, laid back toward the tip like a feather boa, sizes alternating
      const side = V().crossVectors(dir, V(0.2, 0, 1).normalize()).normalize();
      for (let i = 0; i < 4; i++) {
        const t = 0.3 + i * 0.2;
        curve.getPointAt(t, p); curve.getTangentAt(t, tg);
        for (const k of [1, -1]) {
          const len = (0.03 - (i % 2) * 0.005 + (k > 0 ? 0.002 : 0)) * (1 - Math.abs(t - 0.6) * 0.5);
          const fd = side.clone().multiplyScalar(k).addScaledVector(tg, 1.3).normalize();
          q.setFromUnitVectors(Y, fd);
          const c = p.clone().addScaledVector(fd, len * 0.48 + 0.008);
          parts.push({ geo: G.fil, m: new THREE.Matrix4().compose(c, q, V(0.0096, len * 0.62, 0.0078)) });
        }
      }
    }
    return merge(parts);
  });
}
function gillPivotPos(headset) { return headset ? V(0.162, 0.03, -0.11) : LOD === 'floor' ? V(0.19, 0.03, -0.058) : V(0.176, 0.03, -0.062); }
function gillGeo(L, headset, base, tip) {
  return geoOnce(`gills:${L.boss ? 1 : 0}:${headset ? 1 : 0}:${base}:${tip}`, () => {
    const F = frondSet(), P = F.attributes.position, a = new THREE.Color(base), b = new THREE.Color(tip), k = new THREE.Color();
    const col = (i) => { const t = Math.min(1, Math.hypot(P.getX(i), P.getY(i), P.getZ(i)) / 0.1); k.copy(a).lerp(b, Math.pow(t, 0.6)); return [k.r, k.g, k.b, 1]; };
    const pv = gillPivotPos(headset), yaw = headset ? 0.25 : 0;
    const right = merge([{ geo: F, c: col, m: M4(pv.x, pv.y, pv.z, 0, -yaw, 0) }]);
    return { right, left: mirrorX(right) };
  });
}

// ---------- the axolotl ----------
// Polish round 5 (WS1): how far a floor hat must rise (head space, m) so that none of it is inside the head, less
// FLOOR_HAT.seat so it still sits on the scalp. Read off the hat's own merged pieces under hatG's local transform;
// cached per hat and pose.
const SEAT = new Map();
function seatHat(name, hatG) {
  hatG.updateMatrix();
  const key = name + ':' + hatG.position.toArray().join(',') + ':' + hatG.rotation.x + ':' + hatG.scale.x;
  if (SEAT.has(key)) return SEAT.get(key);
  const list = HATC.get(name + ':' + LOD) || [];
  const p = new THREE.Vector3();
  let lift = 0;
  for (const h of list) {
    const P = h.geo.attributes.position;
    for (let i = 0; i < P.count; i++) {
      p.fromBufferAttribute(P, i).applyMatrix4(hatG.matrix);
      if (headF(p.x, p.y, p.z) >= 1) continue;
      lift = Math.max(lift, solve(headF, p.x, 0, p.z, 0, 1, 0) - p.y);
    }
  }
  const out = Math.max(0, lift - FLOOR_HAT.seat);
  SEAT.set(key, out);
  return out;
}
export function buildAxo(morphKey, hat, opts = {}) {
  return withLod(opts.detail === 'high' ? 'high' : 'floor', () => buildAxoAt(morphKey, hat, opts));
}
function buildAxoAt(morphKey, hat, opts) {
  const lod = LOD; // expressions swap geometry later, outside this build: they use the same detail
  const G = geo();
  const boss = opts.boss ?? !!opts.headset;
  const pirate = !boss && opts.pirate ? { ...PIRATE, ...(opts.pirate === true ? {} : opts.pirate) } : null;
  const L = pirate ? { ...LAY[0], hook: true } : LAY[boss ? 1 : 0];
  const mm = morphMats(morphKey);
  const { M, skin, gillMat } = mm;
  const root = new THREE.Group();
  const bob = new THREE.Group();
  root.add(bob);
  const body = new THREE.Group();
  bob.add(body);
  const parts = { root, bob, body, gills: [] };
  const bones = [];
  const bone = (grp) => { const b = new THREE.Bone(); grp.add(b); bones.push(b); return b; };
  bone(body);

  // overalls (crew) or waistcoat, shirt and tie (Foreman)
  const vest = opts.vest === false ? '' : opts.vest || (pirate ? pirate.coat : M.ui);
  const cloth = boss ? vest : mix(vest, '#3a3550', 0.1);
  // floor detail merges the matte pieces of each joint group into one skinned draw (filled below, after the rest
  // pose is known); 'high' keeps one mesh per piece, exactly as before
  const floor = lod === 'floor', matteBits = floor ? [] : null, hatBits = floor ? [] : null;
  if (vest) {
    const og = pirate ? pirateGeo(L, vest, pirate) : opts.dress && !boss
      ? dressGeo(L, vest, opts.dress === true ? {} : opts.dress) // the Secretary
      : outfitGeo(L, cloth, opts.tie || (boss ? '#b8323f' : ''));
    if (floor) matteBits.push({ geo: og, grp: body, b: 0 });
    else add(body, og, VC.torso, 0, 0, 0);
  }

  // arms (pivot at the shoulder)
  parts.arms = [-1, 1].map((side) => {
    const piv = new THREE.Group();
    piv.position.set(side * L.arm[0], L.arm[1], L.arm[2]);
    body.add(piv);
    bone(piv);
    const hand = new THREE.Group();
    hand.position.set(side * 0.02, -0.062, 0.058);
    piv.add(hand);
    if (pirate) for (const [g, mat] of [vest && [sleeveGeo(vest, pirate.trim, side), VC.torso], side < 0 && [hookGeo(), VC.silver]].filter(Boolean)) {
      if (floor) matteBits.push({ geo: g, grp: piv, b: side < 0 ? 1 : 2 }); else add(piv, g, mat, 0, 0, 0);
    }
    return { piv, hand, side };
  });
  // legs: four hip pivots under the root (the bounce never lifts the feet off the floor)
  parts.legs = L.legs.map(([lx, lz]) => {
    const piv = new THREE.Group();
    piv.position.set(lx, L.hipY, lz);
    root.add(piv);
    bone(piv);
    return piv;
  });
  // tail, then its tip segment
  const tail = new THREE.Group();
  tail.position.set(...L.tail);
  body.add(tail);
  bone(tail);
  const tailTip = new THREE.Group();
  tailTip.position.copy(G.tailMid);
  tail.add(tailTip);
  bone(tailTip);
  parts.tail = tail;
  parts.tailTip = tailTip;

  // head
  const head = new THREE.Group();
  head.position.set(0, L.headY, 0.004);
  body.add(head);
  parts.head = head;
  if (!floor) add(head, headGeoAO(), skin, 0, 0, 0);
  const ring = DARK.has(morphKey) ? 'pale' : 'none';
  let open = true, faceName = 'neutral', sad = false;
  const fg = faceGeo(ring, 'neutral', true);
  const face = add(head, fg.eyes, VC.face, 0, 0, 0);
  const ink = add(head, fg.ink, VC.ink, 0, 0, 0);
  face.userData.noShadow = ink.userData.noShadow = true;
  ink.renderOrder = 2;
  parts.face = face;
  parts.ink = ink;
  // gill pivots (the gill mesh is skinned to a bone in each)
  const pv = gillPivotPos(!!opts.headset);
  for (const side of [-1, 1]) {
    const piv = new THREE.Group();
    piv.position.set(side * pv.x, pv.y, pv.z);
    piv.userData.base = 0; piv.userData.side = side; piv.userData.i = side < 0 ? 0 : 1.3;
    head.add(piv);
    parts.gills.push(piv);
  }
  // hat: scaled 0.9, tilted back 12 degrees (the crown also sits at a rakish angle)
  const hatG = new THREE.Group();
  hatG.position.set(0, 0.132, -0.014);
  hatG.rotation.x = -0.21;
  hatG.scale.setScalar(0.9);
  head.add(hatG);
  const hatName = buildHat(hatG, hat, hatBits);
  if (hatName === 'antenna') hatG.position.y += 0.018;
  if (hatName === 'visor' || hatName === 'flower' || hatName === 'bucket' || hatName === 'tiara') { hatG.position.set(0, 0, 0); hatG.rotation.x = hatName === 'bucket' ? -0.12 : 0; hatG.scale.setScalar(1); } // they wrap the head: built to fit it
  if (hatName === 'crown') { hatG.rotation.z = -0.15; hatG.position.x = -0.012; hatG.position.y = 0.13; }
  // floor detail: brimmed hats sit a little further back, so the eyes clear the brim from the floor camera
  // polish round 3: and they are smaller (0.78, was 0.9) and tilted back a further 8 degrees, so from the fitted
  // floor camera's height the face shows under the brim (FLOOR_HAT); 'high' detail (portraits, lab) is unchanged
  // polish round 5: never the tiara (built on the head), and the hat is then seated on the scalp (seatHat)
  if (floor && hatName !== 'crown' && hatName !== 'visor' && hatName !== 'flower' && hatName !== 'bucket' && hatName !== 'tiara') {
    hatG.rotation.x -= 0.16 + FLOOR_HAT.tilt; hatG.position.z -= 0.012; hatG.scale.setScalar(FLOOR_HAT.scale);
    hatG.position.y += seatHat(hatName, hatG);
  }
  parts.hat = hatG;
  if (opts.headset) { if (floor) matteBits.push({ geo: headsetGeo(), grp: head, b: 'head' }); else buildHeadset(head); }
  // carried item slot (right hand); the Foreman holds a clipboard in his left
  parts.carry = new THREE.Group();
  parts.arms[1].hand.add(parts.carry);
  parts.carryKind = null;
  if (boss && opts.clipboard !== false) {
    const cb = new THREE.Mesh(geoOnce('carry:clipboard', () => merge(CARRY_BUILDERS.clipboard(geo()))), VC.carry);
    cb.position.set(0.03, 0.0, 0.035); cb.rotation.set(-0.25, 0.9, 0.12);
    parts.arms[0].hand.add(cb);
    parts.clipboard = cb;
  }

  // the skinned meshes: body + limbs + tail, and the gills (bound to the gill pivots)
  for (const g of parts.gills) bone(g);
  const gg = gillGeo(L, !!opts.headset, mm.gillBase, mm.gillTip);
  let skinMesh;
  if (floor) {
    // Floor detail (polish round 1): 4 draws a worker. One skinned skin draw (body, limbs, tail, head, gills; the
    // head and the hat get a bone in their own Group, so looks, nods and hat moves still carry them), one skinned
    // matte draw (overalls or waistcoat, hat cloth, headset, clipboard), and the eyes and the ink as before.
    const headB = bones.length; bone(head);
    const hatB = bones.length; bone(hatG);
    root.updateMatrixWorld(true);
    const skeleton = new THREE.Skeleton(bones);
    const rest = (grp, local) => (local ? grp.matrixWorld.clone().multiply(local) : grp.matrixWorld.clone());
    skinMesh = new THREE.SkinnedMesh(floorSkinGeo(L, mm, morphKey, !!opts.headset, gg, rest(head), headB), mm.floorSkin);
    root.add(skinMesh);
    skinMesh.bind(skeleton, new THREE.Matrix4());
    if (parts.clipboard) {
      const cb = parts.clipboard; cb.updateMatrix();
      matteBits.push({ geo: cb.geometry, m: rest(parts.arms[0].hand, cb.matrix), b: 1 });
      cb.parent.remove(cb); parts.clipboard = null;
    }
    for (const g of hatBits) matteBits.push({ geo: g, grp: hatG, b: hatB });
    const items = matteBits.map((it) => ({ geo: it.geo, m: it.m || rest(it.grp), b: it.b === 'head' ? headB : it.b }));
    if (items.length) {
      const key = `matte:${boss ? 1 : 0}:${morphKey}:${cloth}:${opts.tie || ''}:${hatName}:${opts.headset ? 1 : 0}:${hatG.position.toArray().join(',')}:${hatG.rotation.x},${hatG.rotation.z}${pirate ? `:pirate:${vest}:${pirate.trim}:${pirate.sash}` : ''}`;
      const mg = geoOnce(key, () => { const g = merge(items); g.boundingSphere = new THREE.Sphere(V(0, 0.36, 0), 0.62); return g; });
      const matte = new THREE.SkinnedMesh(mg, VC.floorMatte);
      root.add(matte);
      matte.bind(skeleton, new THREE.Matrix4());
      parts.matte = matte;
    }
    parts.skeleton = skeleton;
  } else {
    root.updateMatrixWorld(true);
    const skeleton = new THREE.Skeleton(bones);
    skinMesh = new THREE.SkinnedMesh(skinGeo(L, mm.fin), skin);
    root.add(skinMesh);
    skinMesh.bind(skeleton, new THREE.Matrix4());
    const gillMesh = new THREE.SkinnedMesh(gillSkin(gg, L), gillMat);
    gillMesh.userData.noShadow = true;
    root.add(gillMesh);
    gillMesh.bind(skeleton, new THREE.Matrix4());
    parts.skeleton = skeleton;
  }
  parts.skin = skinMesh;

  // soft contact shadow + selection ring on the floor
  const blob = new THREE.Mesh(G.disc, cached('blob', () => new THREE.MeshBasicMaterial({ map: blobTex(), transparent: true, depthWrite: false, opacity: 0.68, color: '#0b0816' })));
  blob.position.y = 0.006;
  blob.scale.setScalar(boss ? 0.34 : 0.31);
  blob.renderOrder = 1;
  root.add(blob);
  parts.blob = blob;
  const sel = new THREE.Mesh(G.ring, new THREE.MeshBasicMaterial({ color: '#e2bd6a', transparent: true, opacity: 0.9, depthWrite: false }));
  sel.position.y = 0.012;
  sel.scale.setScalar(0.27);
  sel.visible = false;
  root.add(sel);
  parts.ring = sel;
  if (hat === 'explorer') {
    const beam = new THREE.Mesh(geoOnce('beam', () => new THREE.ConeGeometry(1, 1, 16, 1, true)), cached('beam', () => new THREE.MeshBasicMaterial({ color: '#fff1b0', transparent: true, opacity: 0.035, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true })));
    beam.scale.set(0.12, 0.6, 0.12);
    beam.rotation.x = -Math.PI / 2 - 0.25;
    beam.position.set(0, 0.06, 0.42);
    head.add(beam);
    beam.visible = false;
    parts.beam = beam;
  }
  // The factory floor uses blob contact shadows; pass { cast: true } where a real shadow map is wanted (the lab page).
  parts.cast = !!opts.cast;
  if (parts.cast) root.traverse((o) => { if (o.isMesh && o !== sel && o !== blob && !o.userData.noShadow && !o.material.transparent && !o.material.isMeshBasicMaterial) o.castShadow = true; });
  skinMesh.receiveShadow = true;
  // expressions
  const show = () => { const g = withLod(lod, () => faceGeo(ring, sad ? 'sad' : faceName, open)); face.geometry = g.eyes; ink.geometry = g.ink; };
  parts.setEyes = (o) => { if (!!o !== open) { open = !!o; show(); } };
  parts.setMood = (f) => { if (!!f !== sad) { sad = !!f; show(); } };
  parts.setFace = (name) => { const n = FACES.includes(name) ? name : 'neutral'; if (n !== faceName) { faceName = n; show(); } };
  parts.setGills = (t, amp) => { for (const g of parts.gills) g.rotation.x = Math.sin(t + g.userData.i) * amp; };
  return parts;
}

// The head with baked soft occlusion under the chin and a touch at the back of the neck.
function headGeoAO() {
  return geoOnce('headAO', () => {
    const G = geo();
    return merge([{ geo: G.head, c: (i, P, N) => { const k = 1 - 0.26 * sstep(0.15, 0.95, -N.getY(i)); return [k, k, k, 1]; } }]);
  });
}
// The gill mesh bound to the two gill bones (bone 9 left, 10 right, appended after the tail bones). The geometry is
// in the head's space, so it is moved into the root's rest space here.
function gillSkin(gg, L) {
  return geoOnce(`gillSkin:${gg.right.uuid}`, () => {
    const at = M4(0, L.headY, 0.004);
    const g = merge([{ geo: gg.left, m: at, b: 9 }, { geo: gg.right, m: at, b: 10 }]);
    g.boundingSphere = new THREE.Sphere(V(0, L.headY + 0.03, -0.05), 0.4);
    return g;
  });
}

// Floor detail: body, limbs, tail and fins (skinGeo), the head on its own bone and both gill sets in one skinned
// geometry for the skin material. The gills keep their base-to-tip colours: they sample one texel of the clay map
// that is exactly the body colour (u 0.75, v 0.45: the plain band, clear of belly patch and speckles), and their
// vertex colour is the wanted colour divided by it (vertex colours are not clamped). A touch brighter than the
// colour alone stands in for the separate gill material's faint glow.
const GILL_UV = [0.75, 0.45];
// polish round 5 (WS1): floor gills, scale about each gill pivot and warmth (red up, blue down by this share);
// tail: how much of the gill tip colour the last part of the tail takes (by its tip-bone weight)
export const FLOOR_GILL = { scale: 1.15, warm: 0.05, tail: 0.55 };
// The tail tip in the gill tip colour (floor detail): vertex colours of the tail and its fin are pulled toward
// tip / body (the tail samples a body-coloured texel) by the weight of the tail-tip bone (8).
function tailTipTint(src, mm) {
  const g = src.clone(), C = g.attributes.color, SI = g.attributes.skinIndex, SW = g.attributes.skinWeight;
  const body = new THREE.Color(mm.body), tip = new THREE.Color(mm.gillTip);
  const k = [tip.r / Math.max(0.02, body.r), tip.g / Math.max(0.02, body.g), tip.b / Math.max(0.02, body.b)];
  for (let i = 0; i < C.count; i++) {
    let w = 0;
    for (let j = 0; j < 4; j++) if (SI.getComponent(i, j) === 8) w += SW.getComponent(i, j);
    const a = FLOOR_GILL.tail * sstep(0.35, 1, w);
    if (a <= 0) continue;
    C.setXYZ(i, C.getX(i) * lerp(1, k[0], a), C.getY(i) * lerp(1, k[1], a), C.getZ(i) * lerp(1, k[2], a));
  }
  return g;
}
function floorSkinGeo(L, mm, morphKey, headset, gg, headRest, headB) {
  return geoOnce(`skinF:${L.boss ? 1 : 0}:${headset ? 1 : 0}:${morphKey}${L.hook ? ':hook' : ''}`, () => {
    const tex = new THREE.Color(mm.body);
    const tint = (g) => {
      const c = g.clone(), C = c.attributes.color;
      for (let i = 0; i < C.count; i++) {
        const w = FLOOR_GILL.warm;
        C.setXYZ(i, (C.getX(i) * 1.12 * (1 + w)) / Math.max(0.02, tex.r), (C.getY(i) * 1.12) / Math.max(0.02, tex.g), (C.getZ(i) * 1.12 * (1 - w)) / Math.max(0.02, tex.b));
      }
      return c;
    };
    const at = M4(0, L.headY, 0.004);
    // polish round 5: on the floor the gills are FLOOR_GILL.scale larger about their pivots and a touch warmer, and the
    // tail tip takes the gill tip colour, so a worker seen from behind still reads as an axolotl
    const pv = gillPivotPos(headset), gs = FLOOR_GILL.scale;
    const gsc = (side) => at.clone().multiply(M4(side * pv.x, pv.y, pv.z)).multiply(M4(0, 0, 0, 0, 0, 0, gs)).multiply(M4(-side * pv.x, -pv.y, -pv.z));
    const g = merge([
      { geo: tailTipTint(skinGeo(L, mm.fin), mm) },
      { geo: headGeoAO(), m: headRest, b: headB },
      { geo: tint(gg.left), m: gsc(-1), b: 9, uv: GILL_UV },
      { geo: tint(gg.right), m: gsc(1), b: 10, uv: GILL_UV },
    ]);
    g.boundingSphere = new THREE.Sphere(V(0, 0.3, -0.02), 0.66);
    return g;
  });
}

// Foreman's headset: one smooth piece (one draw call). A flat band arching over the back of the head into rounded
// ear cups with soft pads and a light cap, and a slim mic boom to the mouth with a green on-air light.
function headsetGeo() {
  return geoOnce('headset2', () => {
    const G = geo(), dark = '#2e3249', pad = '#1c1f2e', cap = '#aeb4c6';
    const arch = [];
    for (let i = 0; i <= 14; i++) {
      const a = (i / 14) * Math.PI, d = V(-Math.cos(a), Math.sin(a) * Math.cos(0.5), -Math.sin(a) * Math.sin(0.5)).normalize();
      arch.push(surfAt(headF, HC, d, 0.012).p);
    }
    const items = [{ geo: taperTube(arch, 0.012, 0.012, { segs: 24, radial: 6, flat: 0.55 }), c: dark }];
    const ear = headAt(Math.PI / 2, 0.0);
    const Rz = (x) => M4(x, ear.p.y, -0.02, 0, 0, Math.PI / 2);
    for (const side of [-1, 1]) {
      const x = side * (ear.p.x + 0.012);
      items.push({ geo: roundedCyl(0.05, 0.036, 0.014, 16), m: Rz(x), c: dark });
      items.push({ geo: roundedCyl(0.032, 0.008, 0.004, 14), m: Rz(x + side * 0.019), c: cap });
    }
    const m0 = headAt(-0.45, -0.26, 0.03);
    items.push({ geo: taperTube([V(-(ear.p.x + 0.02), -0.012, 0.0), V(-0.21, -0.05, 0.09), m0.p.clone().add(V(-0.03, 0, 0.01)), m0.p], 0.0062, 0.005, { segs: 16, radial: 6 }), c: dark });
    items.push({ geo: G.mid, m: M4(m0.p.x, m0.p.y, m0.p.z, 0, 0, 0, 0.018, 0.016, 0.018), c: pad });
    items.push({ geo: G.tip, m: M4(-(ear.p.x + 0.033), 0.016, -0.02, 0, 0, 0, 0.0065), c: [0.7, 3.2, 1.9, 1] });
    return merge(items);
  });
}
function buildHeadset(head) {
  add(head, headsetGeo(), cached('vc:headset', () => phys({ vertexColors: true, roughness: 0.5, clearcoat: 0.3, clearcoatRoughness: 0.35 })), 0, 0, 0);
}

let blobT = null;
function blobTex() {
  if (blobT) return blobT;
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d');
  // two tones: a dark core right under the feet (about 55 percent of the radius) and a wide faint falloff
  const r = g.createRadialGradient(64, 64, 0, 64, 64, 63);
  [[0, 1], [0.22, 0.92], [0.38, 0.62], [0.5, 0.34], [0.64, 0.17], [0.8, 0.07], [1, 0]].forEach(([o, a]) => r.addColorStop(o, `rgba(255,255,255,${a})`));
  g.fillStyle = r; g.fillRect(0, 0, 128, 128);
  blobT = new THREE.CanvasTexture(c); // black tint; the gradient's alpha does the fade
  return blobT;
}

// ---------- carried props ----------
// Each carried item is one vertex-coloured mesh, built once and shared.
const B3 = (x, y, z, sx, sy, sz, rx = 0, ry = 0, rz = 0) => M4(x, y, z, rx, ry, rz, sx, sy, sz);
export const CARRY_BUILDERS = {
  book: (G) => [{ geo: G.box, m: B3(0, 0, 0, 0.09, 0.12, 0.03), c: '#5b7fd9' }, { geo: G.box, m: B3(0.004, 0, 0, 0.085, 0.11, 0.032), c: '#f4efe2' }],
  wrench: (G) => [{ geo: G.cyl, m: B3(0, 0.03, 0, 0.012, 0.14, 0.012), c: '#c7cbe0' }, { geo: geoOnce('wrenchJaw', () => new THREE.TorusGeometry(1, 0.3, 6, 12, Math.PI * 1.6)), m: B3(0, 0.11, 0, 0.028, 0.028, 0.028, 0, Math.PI / 2, 0), c: '#c7cbe0' }],
  laptop: (G) => [{ geo: G.box, m: B3(0, 0, 0, 0.14, 0.01, 0.1), c: '#8a90a8' }, { geo: G.box, m: B3(0, 0.05, -0.05, 0.13, 0.09, 0.006, -0.25), c: [0.5, 2.2, 1.3, 1] }],
  radio: (G) => [{ geo: G.box, m: B3(0, 0, 0, 0.07, 0.1, 0.04), c: '#9e86e8' }, { geo: G.cyl, m: B3(0.02, 0.1, 0, 0.005, 0.1, 0.005), c: '#c7cbe0' }, { geo: G.tip, m: B3(0.02, 0.15, 0, 0.008, 0.008, 0.008), c: [4, 0.5, 0.5, 1] }],
  clipboard: (G) => [{ geo: G.box, m: B3(0, 0, 0, 0.09, 0.12, 0.01), c: '#c49a68' }, { geo: G.box, m: B3(0, -0.005, 0.006, 0.075, 0.095, 0.004), c: '#fffdf5' }, { geo: G.box, m: B3(0, 0.055, 0.008, 0.04, 0.015, 0.008), c: '#8a8f9e' }],
  plug: (G) => [{ geo: G.box, m: B3(0, 0, 0, 0.05, 0.06, 0.05), c: '#7ad3e8' }, { geo: G.box, m: B3(-0.012, 0.045, 0, 0.008, 0.03, 0.008), c: '#d8dbe5' }, { geo: G.box, m: B3(0.012, 0.045, 0, 0.008, 0.03, 0.008), c: '#d8dbe5' }],
  package: (G) => [{ geo: G.box, m: B3(0, 0.02, 0.03, 0.15, 0.12, 0.12), c: '#d9b46a' }, { geo: G.box, m: B3(0, 0.02, 0.03, 0.03, 0.122, 0.122), c: '#b8902f' }],
  cup: (G) => [{ geo: G.cyl, m: B3(0, 0.02, 0.02, 0.03, 0.075, 0.03), c: '#f6f2ea' }, { geo: G.cyl, m: B3(0, 0.018, 0.02, 0.0315, 0.034, 0.0315), c: '#d9b25f' }, { geo: G.cyl, m: B3(0, 0.056, 0.02, 0.026, 0.004, 0.026), c: '#5a3a26' }],
  // a desk-phone handset (the front-desk call): grip with an earpiece and a mouthpiece, cream with a dusk-blue grip
  phone: (G) => [{ geo: G.box, m: B3(0, 0, 0.01, 0.026, 0.12, 0.024), c: '#7f93c9' }, { geo: G.box, m: B3(0, 0.055, 0.022, 0.04, 0.036, 0.034), c: '#f1e7d6' }, { geo: G.box, m: B3(0, -0.055, 0.022, 0.04, 0.036, 0.034), c: '#f1e7d6' }],
  ticket: (G) => [{ geo: G.box, m: B3(0, 0, 0, 0.1, 0.06, 0.006), c: '#f6f2ea' }, { geo: G.box, m: B3(0, 0.01, 0.004, 0.07, 0.008, 0.002), c: '#d9b25f' }],
  // The Secretary's task card (the rewritten brief): cream with a rose header band and two soft ink lines, never gold
  // 1.3x the first cut and gripped by its top edge (the card hangs 5 cm past the mitten), so with the arm held out it
  // sticks out beyond the wide head and the counter's ledge where the floor camera reads it (same four boxes)
  card: (G) => [{ geo: G.box, m: B3(0, -0.05, 0, 0.11, 0.143, 0.007), c: '#fff4ec' }, { geo: G.box, m: B3(0, -0.001, 0.005, 0.11, 0.031, 0.002), c: '#d98fa6' }, { geo: G.box, m: B3(0, -0.045, 0.005, 0.078, 0.009, 0.002), c: '#9a8f98' }, { geo: G.box, m: B3(-0.01, -0.073, 0.005, 0.057, 0.009, 0.002), c: '#9a8f98' }],
};

export function setCarry(parts, kind) {
  if (parts.carryKind === kind) return;
  parts.carryKind = kind;
  parts.carry.clear();
  // 'phone' (the front-desk call) rides the head, not the mitten: a short chibi arm cannot reach past the wide head,
  // so the handset sits at the side of the head on the right arm's side and the arm comes up under it (axoanim).
  if (parts.phone) parts.phone.visible = kind === 'phone';
  if (kind === 'phone') {
    if (!parts.phone) {
      const m = new THREE.Mesh(geoOnce('carry:phone', () => merge(CARRY_BUILDERS.phone(geo()))), VC.carry);
      const side = (parts.arms && parts.arms[1] && parts.arms[1].side) || 1;
      m.position.set(0.2 * side, -0.055, 0.07);
      m.rotation.set(-0.6, 0.25 * side, -0.2 * side);
      m.scale.setScalar(1.25);
      m.castShadow = parts.cast;
      parts.head.add(m);
      parts.phone = m;
    }
    return;
  }
  if (!kind || !CARRY_BUILDERS[kind]) return;
  const m = new THREE.Mesh(geoOnce('carry:' + kind, () => merge(CARRY_BUILDERS[kind](geo()))), VC.carry);
  m.castShadow = parts.cast;
  parts.carry.add(m);
}

// A loose task card (same geometry and material as the one in the mitten), for its hop over the Secretary's counter.
export function buildCard() {
  const m = new THREE.Mesh(geoOnce('carry:card', () => merge(CARRY_BUILDERS.card(geo()))), VC.carry);
  m.castShadow = false;
  m.visible = false;
  return m;
}

// Size check for the floor footprint: the box of a model's solid parts (no shadow blob, selection ring or lamp
// beam) in its own space, plus what it costs to draw. Skinned parts are measured in their rest pose.
export function measureAxo(parts) {
  const box = new THREE.Box3(), v = new THREE.Vector3();
  let meshes = 0, tris = 0;
  parts.root.updateWorldMatrix(true, true);
  const inv = new THREE.Matrix4().copy(parts.root.matrixWorld).invert();
  parts.root.traverse((o) => {
    if (!o.isMesh || o === parts.blob || o === parts.ring || o === parts.beam) return;
    meshes++;
    tris += (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3;
    const P = o.geometry.attributes.position, m = new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld);
    for (let i = 0; i < P.count; i++) box.expandByPoint(v.fromBufferAttribute(P, i).applyMatrix4(m));
  });
  return { x: [box.min.x, box.max.x], z: [box.min.z, box.max.z], y: box.max.y, meshes: meshes + 1, tris: Math.round(tris) + 24 }; // + the shadow blob
}

// ---------- environment (soft studio reflections) ----------
// A tiny room of light panels, prefiltered into an environment map so glossy skin, metal and glass pick up highlights.
// own: a PMREMGenerator to use and leave alive (its linked shaders then serve the caller's next environment).
export function studioEnvironment(renderer, warm = '#ffe7c4', cool = '#a9c4ff', own = null) {
  const scene = new THREE.Scene();
  const room = new THREE.Mesh(new THREE.BoxGeometry(10, 6, 10), new THREE.MeshBasicMaterial({ color: '#2a2c38', side: THREE.BackSide }));
  room.position.y = 2;
  scene.add(room);
  const panel = (color, intensity, x, y, z, w, h, ry = 0, rx = 0) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(intensity), side: THREE.DoubleSide }));
    m.position.set(x, y, z); m.rotation.set(rx, ry, 0);
    scene.add(m);
  };
  panel('#ffffff', 6, 0, 4.9, 0, 5, 3, 0, Math.PI / 2); // big softbox overhead
  panel(warm, 4, -4.9, 2.5, 1, 3, 2.5, Math.PI / 2);
  panel(cool, 3.5, 4.9, 2, -1, 3, 2.5, -Math.PI / 2);
  panel('#ffffff', 2.5, 0, 2, 4.9, 4, 1.2, Math.PI);
  panel('#5a4a3a', 1, 0, -0.9, 0, 9, 9, 0, -Math.PI / 2); // warm floor bounce
  const pm = own || new THREE.PMREMGenerator(renderer);
  const env = pm.fromScene(scene, 0.035).texture;
  if (!own) pm.dispose();
  return env;
}

// The generator's shaders, sent to the driver ahead of studioEnvironment(renderer, .., .., pm): linked inside its first
// draw, each one held the page (0.4 to 2 s in all on a busy laptop). Resolves when they are ready, 10 s at most, and
// at once if this three.js keeps its materials elsewhere.
export function linkStudio(renderer, pm) {
  const prev = renderer.getRenderTarget(), draw = pm._renderCube, mats = new Set();
  try {
    pm._setSize(256);
    pm._getSourceTarget(true);
    const target = pm._allocateTarget();
    pm._renderCube = (t, lod, m) => mats.add(m); // its own steps, noting each material instead of drawing it
    pm._blur(target, 0.035);
    pm._applyPMREM(target);
    renderer.setRenderTarget(target);
    for (const m of mats) pm._compileMaterial(m);
    target.dispose();
  } catch { /* the first draw links them */ }
  pm._renderCube = draw;
  renderer.setRenderTarget(prev);
  const t0 = performance.now();
  return new Promise((res) => {
    const look = () => { if (performance.now() - t0 > 10000 || (renderer.info.programs || []).every((p) => !p.isReady || p.isReady())) res(); else setTimeout(look, 15); };
    look();
  });
}

// ---------- portraits ----------
let P = null;
function portraitStage() {
  if (P) return P;
  let renderer;
  try { renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true }); } catch { return (P = { failed: true }); }
  renderer.setPixelRatio(1);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;
  renderer.setClearColor(0x000000, 0);
  const scene = new THREE.Scene();
  scene.environment = studioEnvironment(renderer);
  scene.environmentIntensity = 0.85;
  const key = new THREE.DirectionalLight('#fff4e2', 2.4); key.position.set(-1.2, 2, 2.2);
  const rim = new THREE.DirectionalLight('#b9ccff', 2.2); rim.position.set(1.8, 1.2, -1.6);
  scene.add(key, rim, new THREE.HemisphereLight('#ffffff', '#4a4458', 0.8));
  const camera = new THREE.PerspectiveCamera(26, 1, 0.05, 20);
  P = { renderer, scene, camera, cache: new Map() };
  // a lost and restored context keeps the cached portraits (plain 2D canvases) but not the environment map's pixels
  renderer.domElement.addEventListener('webglcontextrestored', () => {
    const old = scene.environment;
    scene.environment = studioEnvironment(renderer);
    if (old && old.dispose) old.dispose();
  });
  return P;
}

// Draw a 3D portrait of a crew member into a canvas. mode 'head' (round avatar) or 'full' (whole body, can wave).
// opts.face picks an expression. Returns false if WebGL is unavailable so callers can fall back to the 2D drawing.

// The CSS size to draw at: the laid-out size, else opts.size, else explicit width/height attributes (one makes a
// square). null when none is known (a canvas not in the page yet): never the 300x150 default, which squashed avatars.
export function portraitSize(canvas, opts = {}) {
  if (canvas.clientWidth && canvas.clientHeight) return [canvas.clientWidth, canvas.clientHeight];
  if (opts.size) return [opts.size, opts.size];
  const has = (a) => (typeof canvas.hasAttribute === 'function' ? canvas.hasAttribute(a) : false);
  const aw = has('width') ? canvas.width : 0, ah = has('height') ? canvas.height : 0;
  if (aw || ah) return [aw || ah, ah || aw];
  return null;
}

export function renderPortrait(canvas, morphKey, hat, opts = {}) {
  const st = portraitStage();
  if (st.failed) return false;
  let size = portraitSize(canvas, opts);
  if (!size) {
    // not laid out yet (e.g. a roster card painted just before it is inserted): try again once it is on the page
    const tries = opts.layoutTries || 0;
    if (tries < 4 && typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => renderPortrait(canvas, morphKey, hat, { ...opts, layoutTries: tries + 1 }));
      return true;
    }
    size = [34, 34]; // the avatar size in style.css
  }
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = Math.max(16, size[0]), h = Math.max(16, size[1]);
  const mode = opts.mode || 'head';
  const key = [morphKey, hat, mode, opts.wave ? 1 : 0, opts.vest || '', opts.face || '', w, h, dpr].join('|');
  let img = st.cache.get(key);
  if (!img) {
    const pw = Math.round(w * dpr * 1.5), ph = Math.round(h * dpr * 1.5); // render a bit larger, then downsample: crisper edges
    st.renderer.setSize(pw, ph, false);
    st.camera.aspect = pw / ph;
    const parts = buildAxo(morphKey, hat, { vest: opts.vest, detail: 'high' });
    parts.blob.visible = false;
    parts.setEyes(true);
    if (opts.face) parts.setFace(opts.face);
    if (opts.wave) { parts.arms[1].piv.rotation.set(-0.3, 0, 2.3); }
    parts.head.rotation.y = -0.25;
    parts.root.rotation.y = 0.42;
    st.scene.add(parts.root);
    if (mode === 'head') { st.camera.fov = 24; st.camera.position.set(0.12, 0.6, 1.45); st.camera.lookAt(0.02, 0.43, 0); }
    else { st.camera.fov = 26; st.camera.position.set(0.15, 0.52, 1.95); st.camera.lookAt(0, 0.29, 0); }
    st.camera.updateProjectionMatrix();
    st.renderer.render(st.scene, st.camera);
    st.scene.remove(parts.root);
    parts.skeleton.dispose();
    img = document.createElement('canvas');
    img.width = Math.round(w * dpr); img.height = Math.round(h * dpr);
    const g = img.getContext('2d');
    g.imageSmoothingQuality = 'high';
    g.drawImage(st.renderer.domElement, 0, 0, img.width, img.height);
    st.cache.set(key, img);
  }
  canvas.width = img.width; canvas.height = img.height;
  const g = canvas.getContext('2d');
  g.clearRect(0, 0, img.width, img.height);
  g.drawImage(img, 0, 0);
  return true;
}
