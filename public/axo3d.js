// The axolotl crew in 3D: a detailed, textured model shared by the factory floor and the crew portraits.
// buildAxo() returns a parts object the scene animates (root, bob, head, arms, legs, gills, tail, face, hat,
// carry slot, selection ring; setEyes and setMood change the face). renderPortrait() draws the same model into a 2D canvas for the roster and Hiring hall.

import * as THREE from './vendor/three.module.js';
import { morphOf, mix } from './sim.js';
import { surface } from './textures.js';

const TAU = Math.PI * 2;
const SPOTTED = new Set(['wild', 'copper', 'melanoid']);

// ---------- geometry helpers ----------
// A tube along a curve whose radius tapers from r0 to r1 (flat < 1 squashes it into a ribbon).
function taperTube(points, r0, r1, o = {}) {
  const segs = o.segs || 14, radial = o.radial || 8, flat = o.flat ?? 1, prof = o.profile || ((t) => r0 + (r1 - r0) * t);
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

// Merge indexed geometries (each optionally transformed) into one. Every merged geometry carries an RGBA vertex
// color (linear), so many differently colored pieces can share one mesh and one material. An item's `c` is a hex
// string, an [r,g,b,a] array, or a function (vertexIndex) => [r,g,b,a]; without it the source color (or white) is kept.
const lin = (c) => { const k = new THREE.Color(c); return [k.r, k.g, k.b, 1]; };
function merge(list) {
  const pos = [], nor = [], uv = [], col = [], idx = [];
  let base = 0;
  for (const item of list) {
    let g = item.geo || item;
    if (item.m) { g = g.clone(); g.applyMatrix4(item.m); }
    const P = g.attributes.position, N = g.attributes.normal, U = g.attributes.uv, C = g.attributes.color;
    const fn = typeof item.c === 'function' ? item.c : null;
    const flat = fn || !item.c ? null : Array.isArray(item.c) ? item.c : lin(item.c);
    for (let i = 0; i < P.count; i++) {
      pos.push(P.getX(i), P.getY(i), P.getZ(i)); nor.push(N.getX(i), N.getY(i), N.getZ(i)); uv.push(U ? U.getX(i) : 0, U ? U.getY(i) : 0);
      const k = fn ? fn(i) : flat || (C ? [C.getX(i), C.getY(i), C.getZ(i), C.itemSize > 3 ? C.getW(i) : 1] : null);
      if (k) col.push(k[0], k[1], k[2], k[3] ?? 1); else col.push(1, 1, 1, 1);
    }
    for (let i = 0; i < g.index.count; i++) idx.push(g.index.getX(i) + base);
    base += P.count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  out.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  out.setAttribute('color', new THREE.Float32BufferAttribute(col, 4));
  out.setIndex(idx);
  return out;
}
const M4 = (x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx) =>
  new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz));

const V = (x, y, z) => new THREE.Vector3(x, y, z);

// A closed cylinder with rounded (bevelled) top and bottom edges, centred on the origin, in real units (no scaling,
// so the bevel stays round). b is the edge radius; b = h / 2 gives a fully rounded puck.
function roundedCyl(r, h, b, seg = 20) {
  return geoOnce(`rcyl:${r}:${h}:${b}:${seg}`, () => {
    const pts = [new THREE.Vector2(0, -h / 2)], steps = 3;
    for (let i = 0; i <= steps; i++) { const a = -Math.PI / 2 + (i / steps) * (Math.PI / 2); pts.push(new THREE.Vector2(r - b + Math.cos(a) * b, -h / 2 + b + Math.sin(a) * b)); }
    for (let i = 0; i <= steps; i++) { const a = (i / steps) * (Math.PI / 2); pts.push(new THREE.Vector2(r - b + Math.cos(a) * b, h / 2 - b + Math.sin(a) * b)); }
    pts.push(new THREE.Vector2(0, h / 2));
    return new THREE.LatheGeometry(pts, seg);
  });
}
// A rounded nub (a crown point with a soft dome instead of a sharp tip), unit radius at its base, unit height.
function nubGeo() {
  return geoOnce('nub', () => {
    const pts = [new THREE.Vector2(0, 0), new THREE.Vector2(1, 0), new THREE.Vector2(0.94, 0.2), new THREE.Vector2(0.82, 0.4)];
    for (let i = 0; i <= 4; i++) { const a = (i / 4) * (Math.PI / 2); pts.push(new THREE.Vector2(0.72 * Math.cos(a), 0.52 + 0.48 * Math.sin(a))); }
    return new THREE.LatheGeometry(pts, 10);
  });
}

// ---------- shared geometry (built once) ----------
// The crew is drawn many times a frame, so the model is kept lean: about 10k triangles and 12 draw calls a worker.
// Parts that never move against each other are merged into one mesh, and small differently colored details share a
// mesh through vertex colors.
const GEO = {};
const GC = new Map();
function geoOnce(key, make) { let g = GC.get(key); if (!g) { g = make(); GC.set(key, g); } return g; }
function geo() {
  if (GEO.ready) return GEO;
  GEO.sphere = new THREE.SphereGeometry(1, 24, 16);
  GEO.mid = new THREE.SphereGeometry(1, 16, 10);
  GEO.ball = new THREE.SphereGeometry(1, 12, 8);
  GEO.tip = new THREE.SphereGeometry(1, 6, 4); // tiny details (filament tips, toes)
  GEO.cyl = new THREE.CylinderGeometry(1, 1, 1, 16);
  GEO.dome = new THREE.SphereGeometry(1, 24, 12, 0, TAU, 0, Math.PI / 2);
  GEO.box = new THREE.BoxGeometry(1, 1, 1);
  GEO.ring = new THREE.RingGeometry(0.82, 1, 40).rotateX(-Math.PI / 2);
  GEO.disc = new THREE.CircleGeometry(1, 24).rotateX(-Math.PI / 2);
  GEO.plane = new THREE.PlaneGeometry(1, 1);
  // gill frond: a curved stalk with a feathery fringe of filaments, pointing along +x from its pivot
  const stalkPts = [V(0, 0, 0), V(0.04, 0.006, -0.004), V(0.078, 0.015, -0.011), V(0.112, 0.028, -0.02)];
  const stalk = new THREE.CatmullRomCurve3(stalkPts);
  const parts = [taperTube(stalkPts, 0.019, 0.009, { segs: 6, radial: 6 })];
  const p = new THREE.Vector3();
  for (let i = 0; i < 6; i++) {
    const t = 0.16 + (i / 5) * 0.8;
    stalk.getPointAt(t, p);
    const len = 0.04 * (1 - Math.abs(t - 0.55) * 0.8);
    for (const s of [1, -1]) {
      const a = V(p.x, p.y, p.z), b = V(p.x + 0.008, p.y + s * len * 0.6, p.z - 0.006), c = V(p.x + 0.015, p.y + s * len, p.z - 0.013);
      parts.push(taperTube([a, b, c], 0.0095, 0.0035, { segs: 2, radial: 4 }));
    }
  }
  parts.push({ geo: GEO.tip, m: M4(0.114, 0.029, -0.021, 0, 0, 0, 0.013) });
  GEO.frond = merge(parts);
  // tail: a flattened paddle that curls up behind the body (it stays within 0.14 m of its pivot, so the whole
  // character fits the floor footprint), with a fin ribbon along it
  GEO.tailPts = [V(0, 0, 0), V(0, 0.004, -0.062), V(0, 0.045, -0.112), V(0, 0.118, -0.122)];
  GEO.tail = taperTube(GEO.tailPts, 0.07, 0.006, { segs: 10, radial: 10, flat: 0.45, profile: (t) => 0.07 * Math.pow(1 - t, 0.8) + 0.004 });
  GEO.tailFin = finRibbon(GEO.tailPts, (t) => 0.03 + Math.sin(t * Math.PI) * 0.028, (t) => 0.024 * (1 - t));
  // dorsal ridge along the back
  GEO.dorsal = finRibbon([V(0, 0.27, -0.02), V(0, 0.29, -0.08), V(0, 0.25, -0.14), V(0, 0.17, -0.165)], (t) => 0.004 + Math.sin(t * Math.PI) * 0.028, () => 0);
  // arm: upper limb plus a hand with four stubby fingers
  const limb = [0.9, 0.9, 0.9, 1];
  GEO.arm = merge([
    taperTube([V(0, 0, 0), V(0, -0.04, 0.004), V(0, -0.085, 0.01)], 0.034, 0.026, { segs: 6, radial: 8 }),
    { geo: GEO.ball, m: M4(0, -0.092, 0.012, 0, 0, 0, 0.03, 0.022, 0.03) },
    ...[-1.5, -0.5, 0.5, 1.5].map((k) => taperTube([V(k * 0.011, -0.1, 0.018), V(k * 0.016, -0.118, 0.03), V(k * 0.02, -0.128, 0.04)], 0.0075, 0.005, { segs: 2, radial: 5 })),
    ...[-1.5, -0.5, 0.5, 1.5].map((k) => ({ geo: GEO.tip, m: M4(k * 0.02, -0.128, 0.04, 0, 0, 0, 0.0065) })),
  ].map((it) => ({ geo: it.geo || it, m: it.m, c: limb })));
  // legs: four soft stumps with toes splayed forward, one mesh (the walk swings the set a little)
  const leg = merge([
    { geo: GEO.ball, m: M4(0, 0, 0, 0, 0, 0, 0.042, 0.04, 0.05) },
    ...[-1.5, -0.5, 0.5, 1.5].map((k) => taperTube([V(k * 0.013, -0.02, 0.03), V(k * 0.019, -0.028, 0.05), V(k * 0.024, -0.03, 0.064)], 0.0085, 0.006, { segs: 2, radial: 5 })),
    ...[-1.5, -0.5, 0.5, 1.5].map((k) => ({ geo: GEO.tip, m: M4(k * 0.024, -0.03, 0.064, 0, 0, 0, 0.0075) })),
  ]);
  GEO.legs = merge([[-0.085, 0.06], [0.085, 0.06], [-0.085, -0.06], [0.085, -0.06]].map(([lx, lz]) => ({ geo: leg, m: M4(lx, 0.04, lz, 0, lx < 0 ? 0.25 : -0.25, 0), c: limb })));
  // head: broad and flat, with a soft jaw
  // the jaw's skin UVs are squeezed into the lighter lower band of the skin gradient, so it blends into the chin
  // instead of showing the darker back tone as a patch under the mouth
  const jaw = GEO.mid.clone(), ju = jaw.attributes.uv;
  for (let i = 0; i < ju.count; i++) ju.setY(i, 0.2 + ju.getY(i) * 0.22);
  GEO.head = merge([{ geo: GEO.sphere, m: M4(0, 0, 0, 0, 0, 0, 0.218, 0.162, 0.182) }, { geo: jaw, m: M4(0, -0.05, 0.028, 0, 0, 0, 0.175, 0.095, 0.135) }]);
  // wide axolotl smile
  GEO.mouth = taperTube([V(-0.105, 0.012, 0.0), V(-0.05, -0.008, 0.03), V(0, -0.013, 0.038), V(0.05, -0.008, 0.03), V(0.105, 0.012, 0.0)], 0.0055, 0.0055, { segs: 12, radial: 5, profile: (t) => 0.0035 + Math.sin(t * Math.PI) * 0.0025 });
  GEO.eyeRing = new THREE.TorusGeometry(1, 0.12, 5, 16);
  GEO.blush = new THREE.CircleGeometry(1, 14);
  GEO.ready = true;
  return GEO;
}

// A thin two-sided ribbon standing out from a spine curve that lies in the y-z plane: used for tail and dorsal fins.
// up(t) is the width on the outer side of the curve, down(t) on the inner side.
function finRibbon(points, up, down) {
  const curve = new THREE.CatmullRomCurve3(points);
  const segs = 12, pos = [], nor = [], uv = [], idx = [];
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

// ---------- materials ----------
const MC = new Map();
function cached(key, make) { let m = MC.get(key); if (!m) { m = make(); MC.set(key, m); } return m; }
const phys = (o) => new THREE.MeshPhysicalMaterial(o);
const std = (o) => new THREE.MeshStandardMaterial(o);

// Soft clay skin: a smooth back-to-belly gradient with a few big, faint freckles (spotted morphs get more and darker
// ones). No fine noise, so nothing reads as blotches at portrait size. Wraps a sphere: the top of the canvas is the
// top of the head and back, the bottom the chin and belly.
const SKIN = new Map();
function clayTexture(body, belly, gill, spots) {
  const key = `${body}:${belly}:${spots}`;
  let t = SKIN.get(key);
  if (t) return t;
  const n = 256, c = document.createElement('canvas'); c.width = c.height = n;
  const g = c.getContext('2d');
  const back = mix(mix(body, gill, 0.12), '#000000', 0.06);
  const gr = g.createLinearGradient(0, 0, 0, n);
  gr.addColorStop(0, back); gr.addColorStop(0.3, mix(back, body, 0.6)); gr.addColorStop(0.56, body);
  gr.addColorStop(0.78, mix(body, belly, 0.55)); gr.addColorStop(1, mix(body, belly, 0.8));
  g.fillStyle = gr; g.fillRect(0, 0, n, n);
  // freckles: large soft dots on the back half only, 10 to 20 percent strength (seeded, so every build matches)
  let s = 1234 + (spots ? 77 : 0);
  const r = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  const dk = new THREE.Color(mix(body, spots ? '#1e1a24' : gill, spots ? 0.55 : 0.4));
  const rgba = (a) => `rgba(${(dk.r * 255) | 0},${(dk.g * 255) | 0},${(dk.b * 255) | 0},${a})`;
  const count = spots ? 46 : 22;
  for (let i = 0; i < count; i++) {
    const x = r() * n, y = n * (0.06 + r() * 0.46), rad = (spots ? 5 + r() * 9 : 4 + r() * 6), a = spots ? 0.12 + r() * 0.07 : 0.1 + r() * 0.06;
    for (const ox of [-n, 0, n]) {
      const rg = g.createRadialGradient(x + ox, y, 0, x + ox, y, rad);
      rg.addColorStop(0, rgba(a)); rg.addColorStop(0.6, rgba(a * 0.6)); rg.addColorStop(1, rgba(0));
      g.fillStyle = rg; g.fillRect(x + ox - rad, y - rad, rad * 2, rad * 2);
    }
  }
  t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.anisotropy = 4;
  SKIN.set(key, t);
  return t;
}

// A fresnel rim (colour tinted from the skin) plus a faint warm self-lift, added as emissive so it shows under any
// light and in both themes: every worker keeps a soft bright outline against the floor, and the shadow side reads
// as soft translucent clay instead of flat plastic.
function addRim(mat, color, strength = 0.25, lift = 0.05) {
  const rimColor = new THREE.Color(color);
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.rimColor = { value: rimColor };
    sh.uniforms.rimK = { value: new THREE.Vector2(strength, lift) };
    sh.fragmentShader = sh.fragmentShader
      .replace('void main() {', 'uniform vec3 rimColor;\nuniform vec2 rimK;\nvoid main() {')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      {
        vec3 rn = normalize( normal );
        float fr = pow( 1.0 - saturate( dot( rn, normalize( vViewPosition ) ) ), 2.2 );
        float up = 0.55 + 0.45 * saturate( rn.y * 0.5 + 0.5 );
        totalEmissiveRadiance += rimColor * fr * up * rimK.x + diffuseColor.rgb * rimK.y;
      }`);
  };
  mat.customProgramCacheKey = () => 'axoRim';
  return mat;
}

function morphMats(key) {
  const M = morphOf(key);
  return cached('morph:' + key, () => {
    const spots = SPOTTED.has(key) ? 1 : 0;
    const body = key === 'melanoid' ? mix(M.body, '#aab4dc', 0.2) : M.body; // lifted a touch so the face still reads
    // one skin material for body, head, tail and limbs; vertex colors darken the limbs and tint the fins
    const skin = addRim(phys({
      map: clayTexture(body, M.belly, M.gill, spots), vertexColors: true, roughness: 0.56,
      clearcoat: 0.15, clearcoatRoughness: 0.42, sheen: 0.5, sheenColor: new THREE.Color(mix(M.belly, '#ff9fb4', 0.35)), sheenRoughness: 0.45,
    }), mix(M.belly, '#ffffff', 0.35), key === 'melanoid' ? 0.34 : 0.25, 0.05);
    const gill = addRim(phys({ color: '#ffffff', vertexColors: true, roughness: 0.45, emissive: M.gill, emissiveIntensity: 0.16, clearcoat: 0.3, clearcoatRoughness: 0.35, sheen: 0.6, sheenColor: new THREE.Color(mix(M.gill, '#ffffff', 0.5)) }), mix(M.gill, '#ffffff', 0.5), 0.2, 0.04);
    const fin = lin(mix('#ffffff', M.gill, 0.45));
    const G = geo();
    const bodyGeo = merge([{ geo: G.sphere, m: M4(0, 0.17, 0, 0, 0, 0, 0.15, 0.138, 0.158) }, { geo: G.dorsal, c: fin }]);
    const tailGeo = merge([{ geo: G.tail }, { geo: G.tailFin, c: fin }]);
    return { M, skin, gill, bodyGeo, tailGeo, gillBase: mix(M.gill, body, 0.5), gillTip: mix(M.gill, '#ffffff', 0.1) };
  });
}
// Shared vertex-colored materials: the torso (vest, belly, badge, tie), the face (eyes, mouth, blush) and carried items.
const VC = {
  get torso() { return cached('vc:torso', () => phys({ vertexColors: true, bumpMap: surface('fabric').bumpMap, bumpScale: 0.4, roughness: 0.72, sheen: 0.2, sheenColor: new THREE.Color('#ffffff') })); },
  // the face is one mesh; it is transparent only so the blush can fade out at its edge
  get face() { return cached('vc:face', () => phys({ vertexColors: true, transparent: true, roughness: 0.14, clearcoat: 1, clearcoatRoughness: 0.06 })); },
  get carry() { return cached('vc:carry', () => std({ vertexColors: true, roughness: 0.55, metalness: 0.05 })); },
  get gloss() { return cached('vc:gloss', () => phys({ vertexColors: true, roughness: 0.3, clearcoat: 0.8, clearcoatRoughness: 0.12 })); },
  // warm polished gold that still reads light against a dusk sky (fully metallic gold mirrors the dark env and goes brown)
  get metal() { return cached('vc:metal', () => phys({ vertexColors: true, metalness: 0.7, roughness: 0.3, clearcoat: 0.6, clearcoatRoughness: 0.2, side: THREE.DoubleSide })); },
  get silk() { return cached('vc:silk', () => phys({ vertexColors: true, roughness: 0.35, sheen: 1, sheenColor: new THREE.Color('#6a6f88'), sheenRoughness: 0.3, clearcoat: 0.4 })); },
  fabric(kind = 'fabric', o = {}) { return fabricMat('#ffffff', kind, { ...o, extra: { vertexColors: true, ...(o.extra || {}) } }); },
};
function partyTex() {
  const c = document.createElement('canvas'); c.width = 128; c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = '#ff8fb8'; g.fillRect(0, 0, 128, 128);
  g.strokeStyle = '#fff1b0'; g.lineWidth = 11;
  for (let i = -2; i < 6; i++) { g.beginPath(); g.moveTo(i * 32, 128); g.lineTo(i * 32 + 64, 0); g.stroke(); }
  g.fillStyle = '#7ad3e8';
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
// shared by every wearer), with vertex colors for the different cloths and trims. Every hat stays within 0.23 m of
// the head's center line sideways and 0.26 m forward, so a worker fits the floor footprint whatever they wear.
const S3 = (x, y, z, sx, sy = sx, sz = sx, rx = 0, ry = 0, rz = 0) => M4(x, y, z, rx, ry, rz, sx, sy, sz);
const HATS = {
  hardhat: (G) => [[VC.gloss, [
    { geo: G.dome, m: S3(0, 0, 0, 0.158, 0.125, 0.158), c: '#f2c14e' },
    { geo: G.cyl, m: S3(0, 0.004, 0.018, 0.19, 0.01, 0.2), c: '#f2c14e' },
    // a rolled lip around the brim so its edge reads soft
    { geo: geoOnce('brimLip', () => new THREE.TorusGeometry(1, 0.055, 6, 32)), m: S3(0, 0.005, 0.018, 0.19, 0.2, 0.2, Math.PI / 2), c: '#e8b544' },
    { geo: geoOnce('ridge', () => new THREE.TorusGeometry(1, 0.12, 6, 16, Math.PI)), m: S3(0, 0, 0, 0.158, 0.127, 0.158, 0, Math.PI / 2, 0), c: '#e2ad3a' },
    { geo: G.cyl, m: S3(0, 0.06, 0.138, 0.022, 0.006, 0.022, Math.PI / 2 - 0.55), c: '#ff8a3d' },
  ]]],
  explorer: (G) => [[VC.fabric('fabric', { bump: 0.5 }), [
    { geo: G.dome, m: S3(0, 0, 0, 0.142, 0.12, 0.142), c: '#a8c286' },
    { geo: roundedCyl(0.225, 0.012, 0.006, 24), m: S3(0, 0.008, 0, 1), c: '#a8c286' },
    { geo: roundedCyl(0.146, 0.028, 0.009), m: S3(0, 0.028, 0, 1), c: '#6f8a55' },
    { geo: G.cyl, m: S3(0, 0.06, 0.128, 0.03, 0.028, 0.03, Math.PI / 2 - 0.3), c: '#8f96ab' },
    { geo: G.cyl, m: S3(0, 0.064, 0.143, 0.022, 0.004, 0.022, Math.PI / 2 - 0.3), c: [3, 2.8, 2, 1] },
  ]]],
  beret: (G) => [[VC.fabric('fabric', { bump: 0.35, sheen: 0.8 }), [
    { geo: G.sphere, m: S3(-0.02, 0.03, -0.01, 0.172, 0.05, 0.162, 0, 0, 0.18), c: '#d45f66' },
    { geo: G.cyl, m: S3(0, -0.005, 0, 0.15, 0.018, 0.14), c: '#b24a52' },
    { geo: G.cyl, m: S3(0.02, 0.083, 0, 0.008, 0.03, 0.008), c: '#d45f66' },
  ]]],
  antenna: (G) => [[VC.gloss, [
    { geo: roundedCyl(0.12, 0.022, 0.01), m: S3(0, 0, 0, 1), c: '#3a3f5c' },
    { geo: G.cyl, m: S3(0, 0.1, 0, 0.006, 0.19, 0.006), c: '#c7cbe0' },
    { geo: G.ball, m: S3(0, 0.01, 0, 0.022), c: '#c7cbe0' },
  ]]],
  beanie: (G) => [[VC.fabric('knit', { bump: 1.2, rough: 0.95, sheen: 0.7 }), [
    { geo: G.dome, m: S3(0, -0.03, 0, 0.178, 0.155, 0.168), c: '#e46a6a' },
    { geo: geoOnce('cuff', () => new THREE.TorusGeometry(1, 0.2, 8, 24)), m: S3(0, -0.025, 0, 0.168, 0.16, 0.12, Math.PI / 2), c: '#f3efe6' },
    { geo: G.mid, m: S3(0, 0.135, 0, 0.042), c: '#f3efe6' },
  ]]],
  cap: (G) => [[VC.fabric('fabric'), [
    { geo: G.dome, m: S3(0, 0, 0, 0.158, 0.115, 0.158), c: '#4f84e8' },
    { geo: G.mid, m: S3(0, 0.008, 0.15, 0.105, 0.012, 0.085, 0.08), c: '#3f6fcc' },
    { geo: G.ball, m: S3(0, 0.115, 0, 0.016), c: '#4f84e8' },
  ]]],
  tophat: (G) => [[VC.silk, [
    { geo: roundedCyl(0.1, 0.18, 0.02), m: S3(0, 0.095, 0, 1), c: '#24262f' },
    { geo: roundedCyl(0.17, 0.014, 0.007, 24), m: S3(0, 0.005, 0, 1), c: '#24262f' },
    // a soft, slightly puffed ribbon band
    { geo: roundedCyl(0.106, 0.034, 0.014), m: S3(0, 0.036, 0, 1), c: '#a8303f' },
  ]]],
  chef: (G) => [[VC.fabric('fabric', { bump: 0.4, sheen: 0.3 }), [
    { geo: roundedCyl(0.115, 0.085, 0.014), m: S3(0, 0.04, 0, 1) },
    ...[0, 1, 2, 3, 4, 5].map((i) => ({ geo: G.ball, m: S3(Math.cos(i * 1.047) * 0.065, 0.11, Math.sin(i * 1.047) * 0.065, 0.07, 0.06, 0.07) })),
    { geo: G.mid, m: S3(0, 0.14, 0, 0.08, 0.065, 0.08) },
  ]]],
  // a sun visor: a slim band and a flat peak tipped down over the eyes, so the open top of the head shows and it
  // cannot be mistaken for a bowl
  visor: (G) => [[VC.fabric('fabric', { bump: 0.4, extra: { side: THREE.DoubleSide } }), [
    { geo: geoOnce('visorBand', () => new THREE.TorusGeometry(1, 0.04, 6, 24)), m: S3(0, -0.05, 0, 0.188, 0.158, 0.2, Math.PI / 2 + 0.07), c: '#4fae7a' },
    { geo: geoOnce('visorPeak', () => new THREE.CylinderGeometry(1, 1, 1, 16, 1, false, -Math.PI / 2, Math.PI)), m: S3(0, -0.058, 0.108, 0.15, 0.006, 0.148, 0.24), c: '#6fd39a' },
  ]]],
  // soft denim bucket hat: a tapered crown, a drooping brim, a cream band
  bucket: (G) => [[VC.fabric('fabric', { bump: 0.5, extra: { side: THREE.DoubleSide } }), [
    { geo: geoOnce('bucketCrown', () => new THREE.CylinderGeometry(0.116, 0.152, 0.1, 24)), m: S3(0, 0.045, 0, 1), c: '#8fb8d8' },
    { geo: G.mid, m: S3(0, 0.093, 0, 0.116, 0.022, 0.116), c: '#8fb8d8' },
    { geo: geoOnce('bucketBrim', () => new THREE.CylinderGeometry(0.15, 0.225, 0.06, 24, 1, true)), m: S3(0, -0.03, 0, 1), c: '#7ea9cc' },
    { geo: G.cyl, m: S3(0, 0.012, 0, 0.151, 0.022, 0.151), c: '#f4f1ea' },
  ]]],
  // a flower crown: a green vine around the head with five blooms across the front
  flower: (G) => {
    const items = [{ geo: geoOnce('vine', () => new THREE.TorusGeometry(1, 0.045, 6, 24)), m: S3(0, -0.04, 0, 0.19, 0.162, 0.2, Math.PI / 2 + 0.07), c: '#6cae78' }];
    [-1.5, -0.75, 0, 0.75, 1.5].forEach((a, i) => {
      const cx = Math.sin(a) * 0.196, cz = Math.cos(a) * 0.168 + 0.012, cy = -0.03 + Math.cos(a) * 0.016;
      items.push({ geo: G.tip, m: S3(cx + Math.sin(a) * 0.014, cy, cz + Math.cos(a) * 0.014, 0.013), c: '#fff3c4' });
      for (let p = 0; p < 5; p++) {
        const b = (p / 5) * TAU + i, u = Math.cos(b) * 0.024, v = Math.sin(b) * 0.024; // u along the tangent, v up
        items.push({ geo: G.tip, m: S3(cx + Math.cos(a) * u, cy + v, cz - Math.sin(a) * u, 0.017, 0.017, 0.009, 0, a, 0), c: ['#ff9fb8', '#ffd27a', '#b59cff'][i % 3] });
      }
    });
    return [[VC.fabric('fabric', { bump: 0.3, rough: 0.6 }), items]];
  },
  // a paper party cone with a pompom, worn at a jaunty tilt
  party: (G) => {
    const tilt = M4(-0.012, 0, 0, -0.08, 0, 0.16);
    const at = (m) => tilt.clone().multiply(m);
    return [
      [cached('partyPaper', () => phys({ map: partyTex(), roughness: 0.45, clearcoat: 0.5, clearcoatRoughness: 0.3 })), [{ geo: geoOnce('partyCone', () => new THREE.ConeGeometry(0.088, 0.21, 20)), m: at(S3(0, 0.118, 0, 1)) }]],
      [VC.fabric('knit', { bump: 0.8 }), [
        { geo: geoOnce('partyBand', () => new THREE.TorusGeometry(0.088, 0.012, 6, 20)), m: at(S3(0, 0.016, 0, 1, 1, 1, Math.PI / 2)), c: '#7ad3e8' },
        { geo: G.ball, m: at(S3(0, 0.232, 0, 0.026)), c: '#ffd27a' },
      ]],
    ];
  },
  crown: (G) => {
    const gold = '#ffcf5c';
    const items = [
      { geo: geoOnce('crownBand', () => new THREE.CylinderGeometry(1, 1, 1, 24, 1, true)), m: S3(0, 0.035, 0, 0.125, 0.07, 0.125), c: gold },
      { geo: geoOnce('crownRim', () => new THREE.TorusGeometry(1, 0.06, 6, 24)), m: S3(0, 0.002, 0, 0.126, 0.126, 0.2, Math.PI / 2), c: gold },
      // a rolled top edge too, so the band has no razor rim
      { geo: geoOnce('crownTop', () => new THREE.TorusGeometry(1, 0.05, 5, 20)), m: S3(0, 0.07, 0, 0.125, 0.125, 0.14, Math.PI / 2), c: gold },
    ];
    // rounded nubs, each topped with a pearl, instead of sharp cones
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * TAU, gx = Math.cos(a + 0.63) * 0.127, gz = Math.sin(a + 0.63) * 0.127;
      items.push({ geo: nubGeo(), m: S3(Math.cos(a) * 0.112, 0.064, Math.sin(a) * 0.112, 0.027, 0.05, 0.027), c: gold });
      items.push({ geo: G.tip, m: S3(Math.cos(a) * 0.112, 0.118, Math.sin(a) * 0.112, 0.012), c: '#ffe7a8' });
      items.push({ geo: G.ball, m: S3(gx, 0.035, gz, 0.016, 0.016, 0.01, 0, Math.atan2(gx, gz), 0), c: i % 2 ? '#3f7bff' : '#ff3d6e' });
    }
    return [[VC.metal, items]];
  },
  none: () => [],
};
const HATC = new Map();
function buildHat(group, hat) {
  const name = HATS[hat] ? hat : 'hardhat';
  let list = HATC.get(name);
  if (!list) { list = HATS[name](geo()).map(([mat, items]) => ({ mat, geo: merge(items) })); HATC.set(name, list); }
  for (const h of list) group.add(new THREE.Mesh(h.geo, h.mat));
  if (name === 'antenna') group.userData.blink = add(group, geo().ball, std({ color: '#b59cff', emissive: '#b59cff', emissiveIntensity: 2 }), 0, 0.2, 0, 0.028);
}

// ---------- torso, face, gills ----------
// vest band (with its reflective stripe), belly, ID badge and tie as one vertex-colored mesh
function torsoGeo(vest, accent, belly, tie) {
  return geoOnce(`torso:${vest}:${accent}:${belly}:${tie}`, () => {
    const G = geo(), items = [{ geo: G.mid, m: M4(0, 0.152, 0.07, 0, 0, 0, 0.11, 0.1, 0.09), c: belly }];
    if (vest) {
      const band = (f0, f1, n, c) => items.push({ geo: geoOnce(`band:${f0}:${f1}`, () => new THREE.SphereGeometry(1, 24, n, 0, TAU, Math.PI * (0.3 + 0.42 * f0), Math.PI * 0.42 * (f1 - f0))), m: M4(0, 0.17, 0, 0, 0, 0, 0.157, 0.145, 0.166), c });
      const cloth = mix(vest, '#000000', 0.12);
      band(0, 0.52, 4, cloth); band(0.52, 0.61, 1, '#e9edf5'); band(0.61, 1, 3, cloth);
      const a = lin(accent);
      items.push({ geo: G.cyl, m: S3(0.055, 0.205, 0.16, 0.026, 0.004, 0.034, Math.PI / 2 - 0.35, 0, 0.25), c: '#f4f1ea' });
      items.push({ geo: G.cyl, m: S3(0.055, 0.215, 0.164, 0.02, 0.0045, 0.008, Math.PI / 2 - 0.35, 0, 0.25), c: [a[0] * 1.5, a[1] * 1.5, a[2] * 1.5, 1] });
    }
    if (tie) {
      items.push({ geo: geoOnce('tie', () => new THREE.ConeGeometry(1, 1, 4)), m: S3(0, 0.2, 0.166, 0.024, 0.085, 0.008, Math.PI - 0.22, Math.PI / 4, 0), c: tie });
      items.push({ geo: G.tip, m: S3(0, 0.25, 0.156, 0.017, 0.014, 0.012), c: tie });
    }
    return merge(items);
  });
}
// eyes (glossy beads with two catch-lights, wide-set like a real axolotl), nostrils, smile and blush as one mesh.
// Blinking and frowning swap between four prebuilt geometries, so the face never costs more than one draw call.
function faceGeo(ring, open, frown) {
  return geoOnce(`face:${ring}:${open ? 1 : 0}:${frown ? 1 : 0}`, () => {
    const G = geo(), items = [];
    const pink = lin('#ff7896');
    for (const side of [-1, 1]) {
      const E = M4(side * 0.098, 0.035, 0.148, 0, side * 0.38, 0, 1, open ? 1 : 0.12, 1);
      const at = (m) => E.clone().multiply(m);
      items.push({ geo: G.ball, m: at(S3(0, 0, 0, 0.035, 0.037, 0.025)), c: '#14121c' });
      if (ring === 'gold') items.push({ geo: G.eyeRing, m: at(S3(0, 0, 0.012, 0.028, 0.03, 0.02)), c: '#c9a24a' });
      if (ring === 'pale') items.push({ geo: G.eyeRing, m: at(S3(0, 0, 0.011, 0.031, 0.033, 0.02)), c: '#aeb7dc' }); // soft eye ring: dark eyes on dark skin
      items.push({ geo: G.tip, m: at(S3(-side * 0.009, 0.012, 0.021, 0.0085)), c: [4, 4, 4, 1] });
      items.push({ geo: G.tip, m: at(S3(side * 0.01, -0.01, 0.022, 0.0042)), c: [4, 4, 4, 1] });
      items.push({ geo: G.blush, m: S3(side * 0.142, -0.045, 0.134, 0.036, 0.036, 0.036, 0, side * 0.62, 0), c: (i) => [pink[0], pink[1], pink[2], i === 0 ? 0.62 : 0] });
      items.push({ geo: G.tip, m: S3(side * 0.03, 0.006, 0.178, 0.006, 0.004, 0.004), c: '#3a2228' });
    }
    items.push({ geo: G.mouth, m: M4(0, frown ? -0.05 : -0.04, 0.146, 0, 0, frown ? Math.PI : 0), c: '#4a2430' });
    return merge(items);
  });
}
// three feathery fronds a side, merged; they sweep back and stay inside 0.29 m of the center line.
// With a headset they sit further back so they come out behind the ear cups.
// Each frond fades from a skin-blended base to the full gill colour at the filament tips (vertex colours, per morph).
function gillGeo(headset, base, tip) {
  return geoOnce(`gills:${headset ? 1 : 0}:${base}:${tip}`, () => {
    const F = geo().frond, P = F.attributes.position, a = new THREE.Color(base), b = new THREE.Color(tip), k = new THREE.Color();
    const col = (i) => { const t = Math.min(1, Math.hypot(P.getX(i), P.getY(i), P.getZ(i)) / 0.12); k.copy(a).lerp(b, Math.pow(t, 0.7)); return [k.r, k.g, k.b, 1]; };
    return merge([0, 1, 2].map((i) => ({ geo: F, c: col, m: M4(0, 0.048 - i * 0.048, 0, 0, headset ? 1.0 : 0.6, 0.7 - i * 0.5, 1.16 - i * 0.07) })));
  });
}

// ---------- the axolotl ----------
export function buildAxo(morphKey, hat, opts = {}) {
  const G = geo();
  const { M, skin, gill, bodyGeo, tailGeo, gillBase, gillTip } = morphMats(morphKey);
  const root = new THREE.Group();
  const bob = new THREE.Group();
  root.add(bob);
  const parts = { root, bob, gills: [] };

  // body with its dorsal ridge; vest, belly, badge and tie
  const body = add(bob, bodyGeo, skin, 0, 0, 0);
  const vest = opts.vest === false ? '' : opts.vest || M.ui;
  add(bob, torsoGeo(vest, opts.accent || M.ui, M.belly, opts.tie || ''), VC.torso, 0, 0, 0);
  // tail with fins
  parts.tail = add(bob, tailGeo, skin, 0, 0.12, -0.11);
  // legs: one mesh, kept in an array so the scene can swing it
  parts.legs = [add(root, G.legs, skin, 0, 0, 0)];
  // arms (pivot at the shoulder)
  parts.arms = [-1, 1].map((side) => {
    const piv = new THREE.Group();
    piv.position.set(side * 0.128, 0.22, 0.03);
    bob.add(piv);
    add(piv, G.arm, skin, 0, 0, 0).rotation.z = side * 0.12;
    const hand = new THREE.Group();
    hand.position.set(side * 0.012, -0.115, 0.03);
    piv.add(hand);
    return { piv, hand, side };
  });
  // head
  const head = new THREE.Group();
  head.position.set(0, 0.385, 0);
  bob.add(head);
  parts.head = head;
  add(head, G.head, skin, 0, 0, 0);
  const ring = SPOTTED.has(morphKey) ? 'gold' : 'none';
  const eye = ring === 'none' && morphKey === 'melanoid' ? 'pale' : ring;
  let open = true, frown = false;
  const face = add(head, faceGeo(eye, true, false), VC.face, 0, 0, 0);
  face.userData.noShadow = true;
  face.renderOrder = 2;
  parts.face = face;
  // gills: one mesh a side on its own pivot
  for (const side of [-1, 1]) {
    const piv = new THREE.Group();
    if (opts.headset) piv.position.set(side * 0.158, 0.002, -0.105); else piv.position.set(side * 0.178, 0.002, -0.045);
    piv.scale.x = side; // mirror the left side
    piv.userData.base = 0; piv.userData.side = side; piv.userData.i = side < 0 ? 0 : 1.3;
    head.add(piv);
    add(piv, gillGeo(!!opts.headset, gillBase, gillTip), gill, 0, 0, 0).userData.noShadow = true;
    parts.gills.push(piv);
  }
  // hat
  const hatG = new THREE.Group();
  hatG.position.set(0, 0.132, 0);
  head.add(hatG);
  buildHat(hatG, hat);
  parts.hat = hatG;
  if (opts.headset) buildHeadset(head);
  // carried item slot (right hand)
  parts.carry = new THREE.Group();
  parts.arms[1].hand.add(parts.carry);
  parts.carryKind = null;
  // soft contact shadow + selection ring on the floor
  const blob = new THREE.Mesh(G.disc, cached('blob', () => new THREE.MeshBasicMaterial({ map: blobTex(), transparent: true, depthWrite: false, opacity: 0.68, color: '#0b0816' })));
  blob.position.y = 0.006;
  blob.scale.setScalar(0.31);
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
    const beam = new THREE.Mesh(geoOnce('beam', () => new THREE.ConeGeometry(1, 1, 16, 1, true)), cached('beam', () => new THREE.MeshBasicMaterial({ color: '#fff1b0', transparent: true, opacity: 0.1, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide })));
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
  body.receiveShadow = true;
  // animation helpers
  const setFace = () => { face.geometry = faceGeo(eye, open, frown); };
  parts.setEyes = (o) => { if (!!o !== open) { open = !!o; setFace(); } };
  parts.setMood = (f) => { if (!!f !== frown) { frown = !!f; setFace(); } };
  parts.setGills = (t, amp) => { for (const g of parts.gills) g.rotation.x = Math.sin(t + g.userData.i) * amp; };
  return parts;
}

// Foreman's headset: one smooth piece (one draw call). A flat ribbon band arching close over the head into rounded
// ear cups with soft pads and a light cap, and a slim mic boom to the mouth with a green on-air light.
function headsetGeo() {
  return geoOnce('headset', () => {
    const G = geo(), dark = '#2e3249', pad = '#1c1f2e', cap = '#aeb4c6';
    const arch = [];
    for (let i = 0; i <= 12; i++) { const a = (i / 12) * Math.PI; arch.push(V(-0.226 * Math.cos(a), 0.012 + 0.198 * Math.sin(a), -0.03)); }
    const items = [{ geo: taperTube(arch, 0.012, 0.012, { segs: 20, radial: 6, flat: 0.55 }), c: dark }];
    const Rz = (x) => M4(x, 0, -0.02, 0, 0, Math.PI / 2);
    for (const side of [-1, 1]) {
      items.push({ geo: roundedCyl(0.05, 0.036, 0.014, 14), m: Rz(side * 0.226), c: dark });
      items.push({ geo: roundedCyl(0.045, 0.02, 0.009, 14), m: Rz(side * 0.207), c: pad });
      items.push({ geo: roundedCyl(0.032, 0.008, 0.004, 14), m: Rz(side * 0.245), c: cap });
    }
    items.push({ geo: taperTube([V(-0.236, -0.012, 0.0), V(-0.222, -0.05, 0.08), V(-0.15, -0.075, 0.15), V(-0.078, -0.068, 0.184)], 0.0062, 0.005, { segs: 16, radial: 6 }), c: dark });
    items.push({ geo: G.mid, m: M4(-0.07, -0.067, 0.186, 0, 0, 0, 0.018, 0.016, 0.018), c: pad });
    items.push({ geo: G.tip, m: M4(-0.249, 0.016, -0.02, 0, 0, 0, 0.0065), c: [0.7, 3.2, 1.9, 1] });
    return merge(items);
  });
}
function buildHeadset(head) {
  add(head, headsetGeo(), cached('vc:headset', () => phys({ vertexColors: true, roughness: 0.4, clearcoat: 0.5, clearcoatRoughness: 0.25 })), 0, 0, 0);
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
// Each carried item is one vertex-colored mesh, built once and shared.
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
  ticket: (G) => [{ geo: G.box, m: B3(0, 0, 0, 0.1, 0.06, 0.006), c: '#f6f2ea' }, { geo: G.box, m: B3(0, 0.01, 0.004, 0.07, 0.008, 0.002), c: '#d9b25f' }],
};

export function setCarry(parts, kind) {
  if (parts.carryKind === kind) return;
  parts.carryKind = kind;
  parts.carry.clear();
  if (!kind || !CARRY_BUILDERS[kind]) return;
  const m = new THREE.Mesh(geoOnce('carry:' + kind, () => merge(CARRY_BUILDERS[kind](geo()))), VC.carry);
  m.castShadow = parts.cast;
  parts.carry.add(m);
}

// Size check for the floor footprint: the box of a model's solid parts (no shadow blob, selection ring or lamp
// beam) in its own space, plus what it costs to draw.
export function measureAxo(parts) {
  const box = new THREE.Box3(), v = new THREE.Vector3();
  let meshes = 0, tris = 0;
  parts.root.updateWorldMatrix(true, true);
  const inv = new THREE.Matrix4().copy(parts.root.matrixWorld).invert();
  parts.root.traverse((o) => {
    if (!o.isMesh || o === parts.blob || o === parts.ring || o === parts.beam) return;
    meshes++;
    tris += o.geometry.index.count / 3;
    const P = o.geometry.attributes.position, m = new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld);
    for (let i = 0; i < P.count; i++) box.expandByPoint(v.fromBufferAttribute(P, i).applyMatrix4(m));
  });
  return { x: [box.min.x, box.max.x], z: [box.min.z, box.max.z], y: box.max.y, meshes: meshes + 1, tris: Math.round(tris) + 24 }; // + the shadow blob
}

// ---------- environment (soft studio reflections) ----------
// A tiny room of light panels, prefiltered into an environment map so glossy skin, metal and glass pick up highlights.
export function studioEnvironment(renderer, warm = '#ffe7c4', cool = '#a9c4ff') {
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
  const pm = new THREE.PMREMGenerator(renderer);
  const env = pm.fromScene(scene, 0.035).texture;
  pm.dispose();
  return env;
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
  return P;
}

// Draw a 3D portrait of a crew member into a canvas. mode 'head' (round avatar) or 'full' (whole body, can wave).
// Returns false if WebGL is unavailable so callers can fall back to the 2D drawing.
export function renderPortrait(canvas, morphKey, hat, opts = {}) {
  const st = portraitStage();
  if (st.failed) return false;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = Math.max(16, canvas.clientWidth || canvas.width), h = Math.max(16, canvas.clientHeight || canvas.height);
  const mode = opts.mode || 'head';
  const key = [morphKey, hat, mode, opts.wave ? 1 : 0, opts.vest || '', w, h, dpr].join('|');
  let img = st.cache.get(key);
  if (!img) {
    const pw = Math.round(w * dpr * 1.5), ph = Math.round(h * dpr * 1.5); // render a bit larger, then downsample: crisper edges
    st.renderer.setSize(pw, ph, false);
    st.camera.aspect = pw / ph;
    const parts = buildAxo(morphKey, hat, { vest: opts.vest });
    parts.blob.visible = false;
    parts.setEyes(true);
    if (opts.wave) { parts.arms[1].piv.rotation.set(-0.3, 0, 2.3); }
    parts.head.rotation.y = -0.25;
    parts.root.rotation.y = 0.42;
    st.scene.add(parts.root);
    if (mode === 'head') { st.camera.fov = 24; st.camera.position.set(0.12, 0.56, 1.45); st.camera.lookAt(0.02, 0.41, 0); }
    else { st.camera.fov = 26; st.camera.position.set(0.15, 0.5, 1.95); st.camera.lookAt(0, 0.27, 0); }
    st.camera.updateProjectionMatrix();
    st.renderer.render(st.scene, st.camera);
    st.scene.remove(parts.root);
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
