// The axolotl crew in 3D: a detailed, textured model shared by the factory floor and the crew portraits.
// buildAxo() returns a parts object the scene animates (root, bob, head, arms, legs, gills, tail, eyes, mouth, hat,
// carry slot, selection ring). renderPortrait() draws the same model into a 2D canvas for the roster and Hiring hall.

import * as THREE from './vendor/three.module.js';
import { morphOf, mix } from './sim.js';
import { surface, skinTexture, poreBump, vestTexture } from './textures.js';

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

// Merge indexed geometries (each optionally transformed) into one.
function merge(list) {
  const pos = [], nor = [], uv = [], idx = [];
  let base = 0;
  for (const item of list) {
    let g = item.geo || item;
    if (item.m) { g = g.clone(); g.applyMatrix4(item.m); }
    const P = g.attributes.position, N = g.attributes.normal, U = g.attributes.uv;
    for (let i = 0; i < P.count; i++) { pos.push(P.getX(i), P.getY(i), P.getZ(i)); nor.push(N.getX(i), N.getY(i), N.getZ(i)); uv.push(U ? U.getX(i) : 0, U ? U.getY(i) : 0); }
    for (let i = 0; i < g.index.count; i++) idx.push(g.index.getX(i) + base);
    base += P.count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  out.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  out.setIndex(idx);
  return out;
}
const M4 = (x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx) =>
  new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz));

const V = (x, y, z) => new THREE.Vector3(x, y, z);

// ---------- shared geometry (built once) ----------
const GEO = {};
function geo() {
  if (GEO.ready) return GEO;
  GEO.sphere = new THREE.SphereGeometry(1, 48, 32);
  GEO.ball = new THREE.SphereGeometry(1, 20, 14);
  GEO.tip = new THREE.SphereGeometry(1, 8, 6); // tiny details (filament tips, toes)
  GEO.mid = new THREE.SphereGeometry(1, 24, 16);
  GEO.cyl = new THREE.CylinderGeometry(1, 1, 1, 32);
  GEO.ring = new THREE.RingGeometry(0.82, 1, 48).rotateX(-Math.PI / 2);
  GEO.disc = new THREE.CircleGeometry(1, 32).rotateX(-Math.PI / 2);
  GEO.plane = new THREE.PlaneGeometry(1, 1);
  // gill frond: a curved stalk with a feathery fringe of filaments, pointing along +x from its pivot
  const stalkPts = [V(0, 0, 0), V(0.045, 0.006, -0.004), V(0.09, 0.016, -0.012), V(0.128, 0.03, -0.022)];
  const stalk = new THREE.CatmullRomCurve3(stalkPts);
  const parts = [taperTube(stalkPts, 0.019, 0.009, { segs: 12, radial: 10 })];
  const p = new THREE.Vector3();
  for (let i = 0; i < 9; i++) {
    const t = 0.14 + (i / 8) * 0.84;
    stalk.getPointAt(t, p);
    const len = 0.042 * (1 - Math.abs(t - 0.55) * 0.8);
    for (const s of [1, -1]) {
      const a = V(p.x, p.y, p.z), b = V(p.x + 0.008, p.y + s * len * 0.6, p.z - 0.006), c = V(p.x + 0.016, p.y + s * len, p.z - 0.014);
      parts.push(taperTube([a, b, c], 0.009, 0.003, { segs: 4, radial: 5 }));
      parts.push({ geo: GEO.tip, m: M4(c.x, c.y, c.z, 0, 0, 0, 0.0045) });
    }
  }
  parts.push({ geo: GEO.mid, m: M4(0.13, 0.031, -0.023, 0, 0, 0, 0.014) });
  GEO.frond = merge(parts);
  // tail: a flattened, tapering paddle with a fin ribbon above and below
  const tailPts = [V(0, 0, 0), V(0, 0.01, -0.09), V(0, 0.03, -0.19), V(0, 0.055, -0.27)];
  GEO.tail = taperTube(tailPts, 0.07, 0.006, { segs: 18, radial: 14, flat: 0.45, profile: (t) => 0.07 * Math.pow(1 - t, 0.8) + 0.004 });
  GEO.tailFin = finRibbon(tailPts, (t) => 0.035 + Math.sin(t * Math.PI) * 0.03, (t) => 0.025 + t * 0.01);
  // dorsal ridge along the back
  GEO.dorsal = finRibbon([V(0, 0.27, -0.02), V(0, 0.29, -0.08), V(0, 0.25, -0.14), V(0, 0.17, -0.17)], (t) => 0.004 + Math.sin(t * Math.PI) * 0.028, () => 0);
  // arm: upper limb plus a hand with four stubby fingers
  GEO.arm = merge([
    taperTube([V(0, 0, 0), V(0, -0.04, 0.004), V(0, -0.085, 0.01)], 0.034, 0.026, { segs: 8, radial: 12 }),
    { geo: GEO.mid, m: M4(0, -0.092, 0.012, 0, 0, 0, 0.03, 0.022, 0.03) },
    ...[-1.5, -0.5, 0.5, 1.5].map((k) => taperTube([V(k * 0.011, -0.1, 0.018), V(k * 0.016, -0.118, 0.03), V(k * 0.02, -0.128, 0.04)], 0.0075, 0.005, { segs: 4, radial: 6 })),
    ...[-1.5, -0.5, 0.5, 1.5].map((k) => ({ geo: GEO.tip, m: M4(k * 0.02, -0.128, 0.04, 0, 0, 0, 0.0065) })),
  ]);
  // leg: a soft stump with four toes splayed forward
  GEO.leg = merge([
    { geo: GEO.mid, m: M4(0, 0, 0, 0, 0, 0, 0.042, 0.04, 0.05) },
    ...[-1.5, -0.5, 0.5, 1.5].map((k) => taperTube([V(k * 0.013, -0.02, 0.03), V(k * 0.019, -0.028, 0.05), V(k * 0.024, -0.03, 0.064)], 0.0085, 0.006, { segs: 4, radial: 6 })),
    ...[-1.5, -0.5, 0.5, 1.5].map((k) => ({ geo: GEO.tip, m: M4(k * 0.024, -0.03, 0.064, 0, 0, 0, 0.0075) })),
  ]);
  // wide axolotl smile
  GEO.mouth = taperTube([V(-0.105, 0.012, 0.0), V(-0.05, -0.008, 0.03), V(0, -0.013, 0.038), V(0.05, -0.008, 0.03), V(0.105, 0.012, 0.0)], 0.0055, 0.0055, { segs: 24, radial: 6, profile: (t) => 0.0035 + Math.sin(t * Math.PI) * 0.0025 });
  // vest: a band around the torso
  GEO.vest = new THREE.SphereGeometry(1, 48, 16, 0, TAU, Math.PI * 0.3, Math.PI * 0.42);
  GEO.ready = true;
  return GEO;
}

// A thin double-sided ribbon standing up (and down) from a spine curve: used for tail and dorsal fins.
function finRibbon(points, up, down) {
  const curve = new THREE.CatmullRomCurve3(points);
  const segs = 24, pos = [], nor = [], uv = [], idx = [];
  const p = new THREE.Vector3();
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    curve.getPointAt(t, p);
    const wave = Math.sin(t * 22) * 0.003;
    pos.push(p.x, p.y + up(t) + wave, p.z, p.x, p.y - down(t) - wave, p.z);
    nor.push(1, 0, 0, 1, 0, 0);
    uv.push(t, 1, t, 0);
  }
  for (let i = 0; i < segs; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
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

function morphMats(key) {
  const M = morphOf(key);
  return cached('morph:' + key, () => {
    const spots = SPOTTED.has(key) ? 1 : 0;
    const pore = poreBump();
    const body = key === 'melanoid' ? mix(M.body, '#aab4dc', 0.2) : M.body; // lifted a touch so the face still reads
    const skin = phys({ map: skinTexture(body, { spots }), bumpMap: pore, bumpScale: 0.16, roughness: 0.4, clearcoat: 0.55, clearcoatRoughness: 0.32, sheen: 0.35, sheenColor: new THREE.Color(M.belly), sheenRoughness: 0.5 });
    const limb = phys({ map: skinTexture(mix(body, '#000000', 0.08), { spots }), bumpMap: pore, bumpScale: 0.14, roughness: 0.45, clearcoat: 0.4, clearcoatRoughness: 0.35 });
    const belly = phys({ color: M.belly, bumpMap: pore, bumpScale: 0.12, roughness: 0.48, clearcoat: 0.4, clearcoatRoughness: 0.4, sheen: 0.4, sheenColor: new THREE.Color('#ffffff') });
    const gill = phys({ color: M.gill, roughness: 0.42, emissive: M.gill, emissiveIntensity: 0.3, clearcoat: 0.6, clearcoatRoughness: 0.3, sheen: 0.6, sheenColor: new THREE.Color(mix(M.gill, '#ffffff', 0.5)) });
    const fin = phys({ color: mix(M.body, M.gill, 0.35), roughness: 0.4, transparent: true, opacity: 0.72, side: THREE.DoubleSide, clearcoat: 0.5, depthWrite: false });
    return { M, skin, limb, belly, gill, fin };
  });
}
const COMMON = {
  get ink() { return cached('ink', () => phys({ color: '#14121c', roughness: 0.12, clearcoat: 1, clearcoatRoughness: 0.05 })); },
  get mouth() { return cached('mouth', () => std({ color: '#4a2430', roughness: 0.6 })); },
  get glint() { return cached('glint', () => new THREE.MeshBasicMaterial({ color: '#ffffff' })); },
  get blush() { return cached('blush', () => new THREE.MeshBasicMaterial({ map: blushTex(), transparent: true, depthWrite: false, opacity: 0.85 })); },
  get nostril() { return cached('nostril', () => std({ color: '#3a2228', roughness: 0.8 })); },
};
function blushTex() {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d'), r = g.createRadialGradient(32, 32, 2, 32, 32, 31);
  r.addColorStop(0, 'rgba(255,120,150,0.75)'); r.addColorStop(1, 'rgba(255,120,150,0)');
  g.fillStyle = r; g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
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
const glossy = (color, o = {}) => cached(`gl:${color}:${JSON.stringify(o)}`, () => phys({ color, roughness: o.rough ?? 0.28, metalness: o.metal ?? 0, clearcoat: o.cc ?? 0.8, clearcoatRoughness: 0.12, emissive: o.emissive || '#000000', emissiveIntensity: o.ei ?? 1 }));
const metal = (color, rough = 0.25) => cached(`mt:${color}:${rough}`, () => phys({ color, metalness: 1, roughness: rough, clearcoat: 0.3 }));
const glow = (color, ei = 2) => cached(`glow:${color}:${ei}`, () => std({ color, emissive: color, emissiveIntensity: ei, roughness: 0.3 }));

function add(parent, geometry, material, x, y, z, s, r) {
  const m = new THREE.Mesh(geometry, material);
  m.position.set(x, y, z);
  if (s != null) Array.isArray(s) ? m.scale.set(s[0], s[1], s[2]) : m.scale.setScalar(s);
  if (r) m.rotation.set(r[0], r[1], r[2]);
  parent.add(m);
  return m;
}

// ---------- hats ----------
const HATS = {
  hardhat(g) {
    const G = geo(), shell = glossy('#f2c14e', { rough: 0.32 });
    add(g, new THREE.SphereGeometry(1, 40, 20, 0, TAU, 0, Math.PI / 2), shell, 0, 0, 0, [0.158, 0.125, 0.158]);
    add(g, G.cyl, shell, 0, 0.004, 0.018, [0.19, 0.01, 0.2]);
    add(g, new THREE.TorusGeometry(1, 0.12, 8, 32, Math.PI), glossy('#e2ad3a', { rough: 0.35 }), 0, 0, 0, [0.158, 0.127, 0.158], [0, Math.PI / 2, 0]);
    const badge = add(g, G.cyl, glow('#ff8a3d', 0.6), 0, 0.06, 0.138, [0.022, 0.006, 0.022], [Math.PI / 2 - 0.55, 0, 0]);
    badge.castShadow = false;
  },
  explorer(g) {
    const G = geo(), cloth = fabricMat('#a8c286', 'fabric', { bump: 0.5 });
    add(g, new THREE.SphereGeometry(1, 40, 20, 0, TAU, 0, Math.PI / 2), cloth, 0, 0, 0, [0.142, 0.12, 0.142]);
    add(g, G.cyl, cloth, 0, 0.008, 0, [0.25, 0.01, 0.25]);
    add(g, G.cyl, fabricMat('#6f8a55'), 0, 0.028, 0, [0.145, 0.026, 0.145]);
    add(g, G.cyl, metal('#8f96ab', 0.35), 0, 0.06, 0.128, [0.03, 0.028, 0.03], [Math.PI / 2 - 0.3, 0, 0]);
    add(g, G.cyl, glow('#fff1b0', 2.4), 0, 0.064, 0.143, [0.022, 0.004, 0.022], [Math.PI / 2 - 0.3, 0, 0]);
  },
  beret(g) {
    const G = geo(), felt = fabricMat('#d45f66', 'fabric', { bump: 0.35, sheen: 0.8 });
    add(g, G.sphere, felt, -0.02, 0.03, -0.01, [0.172, 0.05, 0.162], [0, 0, 0.18]);
    add(g, G.cyl, fabricMat('#b24a52'), 0, -0.005, 0, [0.15, 0.018, 0.14]);
    add(g, G.cyl, felt, 0.02, 0.083, 0, [0.008, 0.03, 0.008]);
  },
  antenna(g) {
    const G = geo();
    add(g, G.cyl, glossy('#3a3f5c'), 0, 0.0, 0, [0.12, 0.02, 0.12]);
    add(g, G.cyl, metal('#c7cbe0', 0.2), 0, 0.1, 0, [0.006, 0.19, 0.006]);
    add(g, G.ball, metal('#c7cbe0', 0.2), 0, 0.01, 0, 0.022);
    g.userData.blink = add(g, G.ball, std({ color: '#b59cff', emissive: '#b59cff', emissiveIntensity: 2 }), 0, 0.2, 0, 0.028);
  },
  beanie(g) {
    const G = geo(), knit = fabricMat('#e46a6a', 'knit', { bump: 1.2, rough: 0.95, sheen: 0.7 });
    add(g, new THREE.SphereGeometry(1, 40, 20, 0, TAU, 0, Math.PI / 2), knit, 0, -0.03, 0, [0.178, 0.155, 0.168]);
    const cuff = add(g, new THREE.TorusGeometry(1, 0.2, 12, 48), fabricMat('#f3efe6', 'knit', { bump: 1.2 }), 0, -0.025, 0, [0.172, 0.163, 0.13], [Math.PI / 2, 0, 0]);
    cuff.scale.set(0.168, 0.16, 0.12);
    add(g, G.sphere, fabricMat('#f3efe6', 'knit', { bump: 2 }), 0, 0.135, 0, 0.042);
  },
  cap(g) {
    const G = geo(), cloth = fabricMat('#4f84e8', 'fabric');
    add(g, new THREE.SphereGeometry(1, 40, 20, 0, TAU, 0, Math.PI / 2), cloth, 0, 0, 0, [0.158, 0.115, 0.158]);
    const brim = add(g, G.sphere, fabricMat('#3f6fcc'), 0, 0.008, 0.15, [0.105, 0.012, 0.085]);
    brim.rotation.x = 0.08;
    add(g, G.ball, cloth, 0, 0.115, 0, 0.016);
  },
  tophat(g) {
    const G = geo(), silk = phys({ color: '#24262f', roughness: 0.35, sheen: 1, sheenColor: new THREE.Color('#6a6f88'), sheenRoughness: 0.3, clearcoat: 0.4 });
    add(g, G.cyl, silk, 0, 0.095, 0, [0.1, 0.18, 0.1]);
    add(g, G.cyl, silk, 0, 0.005, 0, [0.17, 0.012, 0.17]);
    add(g, G.cyl, fabricMat('#9b2335', 'fabric', { sheen: 0.9 }), 0, 0.035, 0, [0.102, 0.03, 0.102]);
  },
  chef(g) {
    const G = geo(), cotton = fabricMat('#ffffff', 'fabric', { bump: 0.4, sheen: 0.3 });
    add(g, G.cyl, cotton, 0, 0.04, 0, [0.115, 0.085, 0.115]);
    for (let i = 0; i < 6; i++) add(g, G.sphere, cotton, Math.cos(i * 1.047) * 0.065, 0.11, Math.sin(i * 1.047) * 0.065, [0.07, 0.06, 0.07]);
    add(g, G.sphere, cotton, 0, 0.14, 0, [0.08, 0.065, 0.08]);
  },
  visor(g) {
    // a sun visor: a slim band in the peak's own green and a solid crescent peak well out in front, so the open
    // top of the head shows and it cannot be mistaken for a bowl
    const cloth = fabricMat('#4fae7a', 'fabric', { bump: 0.4 });
    const band = add(g, cached('visorBand', () => new THREE.TorusGeometry(1, 0.05, 8, 48)), cloth, 0, -0.05, 0, null, [Math.PI / 2 + 0.07, 0, 0]);
    band.scale.set(0.188, 0.158, 0.2);
    const peak = add(g, cached('visorPeak', () => new THREE.CylinderGeometry(1, 1, 1, 32, 1, false, -Math.PI / 2, Math.PI)), glossy('#6fd39a', { rough: 0.35, cc: 0.6 }), 0, -0.052, 0.105, [0.168, 0.009, 0.175], [0.2, 0, 0]);
    peak.material.side = THREE.DoubleSide;
    add(g, cached('visorTrim', () => new THREE.TorusGeometry(1, 0.035, 6, 32, Math.PI)), cloth, 0, -0.052, 0.105, null, [Math.PI / 2 + 0.2, 0, 0]).scale.set(0.168, 0.175, 0.2);
  },
  bucket(g) {
    // soft denim bucket hat: a tapered crown, a drooping brim, a cream band
    const G = geo(), cloth = fabricMat('#8fb8d8', 'fabric', { bump: 0.5 });
    add(g, cached('bucketCrown', () => new THREE.CylinderGeometry(0.116, 0.152, 0.1, 40)), cloth, 0, 0.045, 0);
    add(g, G.sphere, cloth, 0, 0.093, 0, [0.116, 0.022, 0.116]);
    add(g, cached('bucketBrim', () => new THREE.CylinderGeometry(0.15, 0.238, 0.06, 40, 1, true)), fabricMat('#7ea9cc', 'fabric', { bump: 0.5, extra: { side: THREE.DoubleSide } }), 0, -0.03, 0);
    add(g, G.cyl, fabricMat('#f4f1ea', 'fabric', { bump: 0.3 }), 0, 0.012, 0, [0.151, 0.022, 0.151]);
  },
  flower(g) {
    // a flower crown: a green vine around the head with five blooms across the front
    const G = geo();
    const vine = add(g, cached('vine', () => new THREE.TorusGeometry(1, 0.045, 8, 48)), fabricMat('#6cae78', 'fabric', { bump: 0.3 }), 0, -0.04, 0, null, [Math.PI / 2 + 0.07, 0, 0]);
    vine.scale.set(0.19, 0.162, 0.2);
    const blooms = cached('blooms', () => {
      const petals = [[], [], []], hearts = [];
      [-1.5, -0.75, 0, 0.75, 1.5].forEach((a, i) => {
        const cx = Math.sin(a) * 0.196, cz = Math.cos(a) * 0.168 + 0.012, cy = -0.03 + Math.cos(a) * 0.016;
        hearts.push({ geo: G.tip, m: M4(cx + Math.sin(a) * 0.014, cy, cz + Math.cos(a) * 0.014, 0, 0, 0, 0.013) });
        for (let p = 0; p < 5; p++) {
          const b = (p / 5) * TAU + i, u = Math.cos(b) * 0.024, v = Math.sin(b) * 0.024; // u along the tangent, v up
          petals[i % 3].push({ geo: G.ball, m: M4(cx + Math.cos(a) * u, cy + v, cz - Math.sin(a) * u, 0, a, 0, 0.017, 0.017, 0.009) });
        }
      });
      return { petals: petals.map(merge), hearts: merge(hearts) };
    });
    ['#ff9fb8', '#ffd27a', '#b59cff'].forEach((c, i) => add(g, blooms.petals[i], glossy(c, { rough: 0.55, cc: 0.2 }), 0, 0, 0));
    add(g, blooms.hearts, glossy('#fff3c4', { rough: 0.5, cc: 0.2, emissive: '#ffd98a', ei: 0.25 }), 0, 0, 0);
  },
  party(g) {
    // a paper party cone with a pompom, worn at a jaunty tilt
    const G = geo(), tilt = new THREE.Group();
    tilt.rotation.set(-0.08, 0, 0.16);
    tilt.position.set(-0.012, 0, 0);
    g.add(tilt);
    add(tilt, cached('partyCone', () => new THREE.ConeGeometry(0.088, 0.21, 36)), cached('partyPaper', () => phys({ map: partyTex(), roughness: 0.45, clearcoat: 0.5, clearcoatRoughness: 0.3 })), 0, 0.118, 0);
    add(tilt, cached('partyBand', () => new THREE.TorusGeometry(0.088, 0.012, 8, 36)), fabricMat('#7ad3e8', 'knit', { bump: 0.8 }), 0, 0.016, 0, null, [Math.PI / 2, 0, 0]);
    add(tilt, G.sphere, fabricMat('#ffd27a', 'knit', { bump: 1.6, sheen: 0.8 }), 0, 0.232, 0, 0.026);
  },
  crown(g) {
    const G = geo(), gold = metal('#ffcf5c', 0.22);
    add(g, new THREE.CylinderGeometry(1, 1, 1, 40, 1, true), cached('crownBand', () => phys({ color: '#ffcf5c', metalness: 1, roughness: 0.22, side: THREE.DoubleSide })), 0, 0.035, 0, [0.125, 0.07, 0.125]);
    add(g, new THREE.TorusGeometry(1, 0.06, 8, 40), gold, 0, 0.002, 0, [0.126, 0.126, 0.2], [Math.PI / 2, 0, 0]).scale.set(0.126, 0.126, 0.2);
    const gem = (c) => cached('gem:' + c, () => phys({ color: c, roughness: 0.05, metalness: 0, clearcoat: 1, emissive: c, emissiveIntensity: 0.25, transmission: 0, ior: 2.4 }));
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * TAU;
      add(g, new THREE.ConeGeometry(1, 1, 16), gold, Math.cos(a) * 0.11, 0.095, Math.sin(a) * 0.11, [0.026, 0.055, 0.026]);
      add(g, G.ball, gold, Math.cos(a) * 0.11, 0.124, Math.sin(a) * 0.11, 0.013);
      add(g, G.ball, gem(i % 2 ? '#3f7bff' : '#ff3d6e'), Math.cos(a + 0.63) * 0.127, 0.035, Math.sin(a + 0.63) * 0.127, [0.016, 0.016, 0.01]).lookAt(0, 0.035, 0);
    }
  },
  none() {},
};

// ---------- the axolotl ----------
export function buildAxo(morphKey, hat, opts = {}) {
  const G = geo();
  const { M, skin, limb, belly, gill, fin } = morphMats(morphKey);
  const root = new THREE.Group();
  const bob = new THREE.Group();
  root.add(bob);
  const parts = { root, bob, legs: [], gills: [] };

  // body, belly, dorsal ridge
  const body = add(bob, G.sphere, skin, 0, 0.17, 0, [0.15, 0.138, 0.158]);
  add(bob, G.sphere, belly, 0, 0.152, 0.07, [0.11, 0.1, 0.09]);
  add(bob, G.dorsal, fin, 0, 0, 0);
  // work vest with a reflective stripe and an ID badge in the worker's color
  if (opts.vest !== false) {
    const vc = opts.vest || M.ui;
    add(bob, G.vest, cached('vest:' + vc, () => phys({ map: vestTexture(vc), bumpMap: surface('fabric').bumpMap, bumpScale: 0.4, roughness: 0.8, sheen: 0.15, sheenColor: new THREE.Color(mix(vc, '#ffffff', 0.3)) })), 0, 0.17, 0, [0.157, 0.145, 0.166]);
    add(bob, G.cyl, cached('badge', () => phys({ color: '#f4f1ea', roughness: 0.3, clearcoat: 1 })), 0.055, 0.205, 0.16, [0.026, 0.004, 0.034], [Math.PI / 2 - 0.35, 0, 0.25]).scale.set(0.026, 0.004, 0.034);
    add(bob, G.cyl, glow(opts.accent || M.ui, 0.35), 0.055, 0.215, 0.164, [0.02, 0.0045, 0.008], [Math.PI / 2 - 0.35, 0, 0.25]).scale.set(0.02, 0.0045, 0.008);
  }
  if (opts.tie) {
    add(bob, new THREE.ConeGeometry(1, 1, 4), glossy(opts.tie, { rough: 0.4, cc: 0.4 }), 0, 0.2, 0.166, [0.024, 0.085, 0.008], [Math.PI - 0.22, Math.PI / 4, 0]);
    add(bob, G.ball, glossy(opts.tie, { rough: 0.4 }), 0, 0.25, 0.156, [0.017, 0.014, 0.012]);
  }
  // tail with fins
  const tail = new THREE.Group();
  tail.position.set(0, 0.12, -0.11);
  bob.add(tail);
  add(tail, G.tail, skin, 0, 0, 0);
  add(tail, G.tailFin, fin, 0, 0, 0);
  parts.tail = tail;
  // legs
  for (const [lx, lz] of [[-0.085, 0.06], [0.085, 0.06], [-0.085, -0.06], [0.085, -0.06]]) {
    const leg = add(root, G.leg, limb, lx, 0.04, lz);
    leg.rotation.y = lx < 0 ? 0.25 : -0.25;
    parts.legs.push(leg);
  }
  // arms (pivot at the shoulder)
  parts.arms = [-1, 1].map((side) => {
    const piv = new THREE.Group();
    piv.position.set(side * 0.128, 0.22, 0.03);
    bob.add(piv);
    add(piv, G.arm, limb, 0, 0, 0).rotation.z = side * 0.12;
    const hand = new THREE.Group();
    hand.position.set(side * 0.012, -0.115, 0.03);
    piv.add(hand);
    return { piv, hand, side };
  });
  // head: broad and flat, with a soft jaw
  const head = new THREE.Group();
  head.position.set(0, 0.385, 0);
  bob.add(head);
  parts.head = head;
  add(head, G.sphere, skin, 0, 0, 0, [0.218, 0.162, 0.182]);
  add(head, G.sphere, skin, 0, -0.05, 0.04, [0.175, 0.095, 0.135]);
  // eyes: glossy black beads with two catch-lights, wide-set like a real axolotl
  const eyes = [];
  for (const side of [-1, 1]) {
    const eg = new THREE.Group();
    eg.position.set(side * 0.098, 0.035, 0.148);
    eg.rotation.y = side * 0.38;
    head.add(eg);
    add(eg, G.ball, COMMON.ink, 0, 0, 0, [0.033, 0.035, 0.024]);
    if (SPOTTED.has(morphKey)) add(eg, new THREE.TorusGeometry(1, 0.12, 6, 24), glossy('#c9a24a', { rough: 0.3 }), 0, 0, 0.012, [0.028, 0.03, 0.02]);
    else if (morphKey === 'melanoid') add(eg, new THREE.TorusGeometry(1, 0.13, 6, 24), glossy('#aeb7dc', { rough: 0.35 }), 0, 0, 0.011, [0.031, 0.033, 0.02]); // soft eye ring: dark eyes on dark skin
    add(eg, G.tip, COMMON.glint, -side * 0.009, 0.012, 0.021, 0.0085);
    add(eg, G.tip, COMMON.glint, side * 0.01, -0.01, 0.022, 0.0042);
    eyes.push(eg);
    const b = add(head, G.plane, COMMON.blush, side * 0.142, -0.045, 0.134, 0.07, [0, side * 0.62, 0]);
    b.renderOrder = 2;
    add(head, G.tip, COMMON.nostril, side * 0.03, 0.006, 0.178, [0.006, 0.004, 0.004]);
  }
  parts.eyes = eyes;
  const mouth = new THREE.Group();
  mouth.position.set(0, -0.04, 0.146);
  head.add(mouth);
  add(mouth, G.mouth, COMMON.mouth, 0, 0, 0).userData.noShadow = true;
  for (const e of eyes) e.traverse((o) => { o.userData.noShadow = true; });
  parts.smile = mouth;
  // gills: three feathery fronds a side
  for (const side of [-1, 1]) {
    for (let i = 0; i < 3; i++) {
      const piv = new THREE.Group();
      piv.position.set(side * 0.178, 0.05 - i * 0.048, -0.045);
      piv.scale.x = side; // mirror the left side
      const inner = new THREE.Group();
      inner.rotation.z = 0.6 - i * 0.5;
      inner.rotation.y = 0.35;
      piv.add(inner);
      piv.userData.base = 0; piv.userData.side = side; piv.userData.i = i;
      piv.userData.inner = inner;
      head.add(piv);
      add(inner, G.frond, gill, 0, 0, 0, 1 - i * 0.06).userData.noShadow = true;
      parts.gills.push(piv);
    }
  }
  // hat
  const hatG = new THREE.Group();
  hatG.position.set(0, 0.132, 0);
  head.add(hatG);
  (HATS[hat] || HATS.hardhat)(hatG);
  parts.hat = hatG;
  if (opts.headset) buildHeadset(head);
  // carried item slot (right hand)
  parts.carry = new THREE.Group();
  parts.arms[1].hand.add(parts.carry);
  parts.carryKind = null;
  // soft contact shadow + selection ring on the floor
  const blob = new THREE.Mesh(G.disc, cached('blob', () => new THREE.MeshBasicMaterial({ map: blobTex(), transparent: true, depthWrite: false, opacity: 0.55, color: '#000000' })));
  blob.position.y = 0.006;
  blob.scale.setScalar(0.26);
  blob.renderOrder = 1;
  root.add(blob);
  parts.blob = blob;
  const ring = new THREE.Mesh(G.ring, new THREE.MeshBasicMaterial({ color: '#e2bd6a', transparent: true, opacity: 0.9, depthWrite: false }));
  ring.position.y = 0.012;
  ring.scale.setScalar(0.26);
  ring.visible = false;
  root.add(ring);
  parts.ring = ring;
  if (hat === 'explorer') {
    const beam = new THREE.Mesh(new THREE.ConeGeometry(1, 1, 24, 1, true), new THREE.MeshBasicMaterial({ color: '#fff1b0', transparent: true, opacity: 0.1, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    beam.scale.set(0.12, 0.6, 0.12);
    beam.rotation.x = -Math.PI / 2 - 0.25;
    beam.position.set(0, 0.06, 0.42);
    head.add(beam);
    beam.visible = false;
    parts.beam = beam;
  }
  // The factory floor uses blob contact shadows; pass { cast: true } where a real shadow map is wanted (the lab page).
  parts.cast = !!opts.cast;
  if (parts.cast) root.traverse((o) => { if (o.isMesh && o !== ring && o !== blob && !o.userData.noShadow && !o.material.transparent && !o.material.isMeshBasicMaterial) o.castShadow = true; });
  body.receiveShadow = true;
  // animation helpers
  parts.setEyes = (open) => { for (const e of eyes) e.scale.y = open ? 1 : 0.12; };
  parts.setMood = (frown) => { mouth.rotation.z = frown ? Math.PI : 0; mouth.position.y = frown ? -0.05 : -0.04; };
  parts.setGills = (t, amp) => { for (const g of parts.gills) g.rotation.x = Math.sin(t + g.userData.i) * amp; };
  return parts;
}

// Foreman's headset: a band arching over the top of the head, ear cups on both sides, a mic boom to the mouth.
function buildHeadset(head) {
  const G = geo();
  const dark = glossy('#2c3046', { rough: 0.35, cc: 0.6 });
  const pad = fabricMat('#1d2030', 'fabric', { rough: 0.95 });
  const band = add(head, new THREE.TorusGeometry(0.212, 0.011, 10, 48, Math.PI), dark, 0, 0.0, -0.035);
  band.scale.set(1.02, 0.97, 1);
  for (const side of [-1, 1]) {
    add(head, G.cyl, dark, side * 0.222, 0.0, -0.02, [0.046, 0.028, 0.046], [0, 0, Math.PI / 2]);
    add(head, G.cyl, pad, side * 0.205, 0.0, -0.02, [0.04, 0.014, 0.04], [0, 0, Math.PI / 2]);
    add(head, G.cyl, metal('#c9ced9', 0.3), side * 0.237, 0.0, -0.02, [0.03, 0.004, 0.03], [0, 0, Math.PI / 2]);
  }
  const boom = taperTube([V(-0.235, -0.01, 0.0), V(-0.22, -0.05, 0.08), V(-0.15, -0.075, 0.15), V(-0.075, -0.068, 0.185)], 0.006, 0.005, { segs: 16, radial: 6 });
  add(head, boom, dark, 0, 0, 0);
  add(head, G.sphere, pad, -0.07, -0.067, 0.186, [0.017, 0.015, 0.017]);
  add(head, G.ball, glow('#7fe0b0', 2), -0.236, 0.025, 0.012, 0.006);
}

let blobT = null;
function blobTex() {
  if (blobT) return blobT;
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d'), r = g.createRadialGradient(64, 64, 4, 64, 64, 63);
  r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.5, 'rgba(255,255,255,0.55)'); r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r; g.fillRect(0, 0, 128, 128);
  blobT = new THREE.CanvasTexture(c); // black tint; the gradient's alpha does the fade
  return blobT;
}

// ---------- carried props ----------
export const CARRY_BUILDERS = {
  book: (g) => { add(g, new THREE.BoxGeometry(1, 1, 1), fabricMat('#5b7fd9', 'fabric'), 0, 0, 0, [0.09, 0.12, 0.03]); add(g, new THREE.BoxGeometry(1, 1, 1), std({ color: '#f4efe2', roughness: 0.9 }), 0.004, 0, 0, [0.085, 0.11, 0.032]); },
  wrench: (g) => { add(g, geo().cyl, metal('#c7cbe0', 0.3), 0, 0.03, 0, [0.012, 0.14, 0.012]); add(g, new THREE.TorusGeometry(1, 0.3, 8, 24, Math.PI * 1.6), metal('#c7cbe0', 0.3), 0, 0.11, 0, [0.028, 0.028, 0.028], [0, Math.PI / 2, 0]); },
  laptop: (g) => { add(g, new THREE.BoxGeometry(1, 1, 1), metal('#8a90a8', 0.35), 0, 0, 0, [0.14, 0.01, 0.1]); const s = add(g, new THREE.BoxGeometry(1, 1, 1), glow('#7fe0b0', 0.9), 0, 0.05, -0.05, [0.13, 0.09, 0.006]); s.rotation.x = -0.25; },
  radio: (g) => { add(g, new THREE.BoxGeometry(1, 1, 1), glossy('#9e86e8', { rough: 0.4 }), 0, 0, 0, [0.07, 0.1, 0.04]); add(g, geo().cyl, metal('#c7cbe0'), 0.02, 0.1, 0, [0.005, 0.1, 0.005]); add(g, geo().ball, glow('#ff5a5a', 2), 0.02, 0.15, 0, 0.008); },
  clipboard: (g) => { add(g, new THREE.BoxGeometry(1, 1, 1), surfaceMat('planks', '#c49a68'), 0, 0, 0, [0.09, 0.12, 0.01]); add(g, new THREE.BoxGeometry(1, 1, 1), std({ color: '#fffdf5', roughness: 0.9 }), 0, -0.005, 0.006, [0.075, 0.095, 0.004]); add(g, new THREE.BoxGeometry(1, 1, 1), metal('#8a8f9e'), 0, 0.055, 0.008, [0.04, 0.015, 0.008]); },
  plug: (g) => { add(g, new THREE.BoxGeometry(1, 1, 1), glossy('#7ad3e8'), 0, 0, 0, [0.05, 0.06, 0.05]); add(g, new THREE.BoxGeometry(1, 1, 1), metal('#d8dbe5'), -0.012, 0.045, 0, [0.008, 0.03, 0.008]); add(g, new THREE.BoxGeometry(1, 1, 1), metal('#d8dbe5'), 0.012, 0.045, 0, [0.008, 0.03, 0.008]); },
  package: (g) => { add(g, new THREE.BoxGeometry(1, 1, 1), surfaceMat('fabric', '#d9b46a', 0.9), 0, 0.02, 0.03, [0.15, 0.12, 0.12]); add(g, new THREE.BoxGeometry(1, 1, 1), std({ color: '#b8902f', roughness: 0.6 }), 0, 0.02, 0.03, [0.03, 0.122, 0.122]); },
  cup: (g) => { const G = geo(); add(g, G.cyl, glossy('#f6f2ea', { rough: 0.5, cc: 0.3 }), 0, 0.02, 0.02, [0.03, 0.075, 0.03]); add(g, G.cyl, fabricMat('#d9b25f', 'fabric', { bump: 0.3 }), 0, 0.018, 0.02, [0.0315, 0.034, 0.0315]); add(g, G.cyl, std({ color: '#5a3a26', roughness: 0.3 }), 0, 0.056, 0.02, [0.026, 0.004, 0.026]); },
  ticket: (g) => { add(g, new THREE.BoxGeometry(1, 1, 1), std({ color: '#f6f2ea', roughness: 0.8 }), 0, 0, 0, [0.1, 0.06, 0.006]); add(g, new THREE.BoxGeometry(1, 1, 1), std({ color: '#d9b25f' }), 0, 0.01, 0.004, [0.07, 0.008, 0.002]); },
};
function surfaceMat(kind, color, rough = 0.7) { return cached(`sm:${kind}:${color}`, () => { const s = surface(kind); return std({ color, map: s.map, bumpMap: s.bumpMap, bumpScale: 0.5, roughness: rough }); }); }

export function setCarry(parts, kind) {
  if (parts.carryKind === kind) return;
  parts.carryKind = kind;
  parts.carry.clear();
  if (kind && CARRY_BUILDERS[kind]) { CARRY_BUILDERS[kind](parts.carry); if (parts.cast) parts.carry.traverse((o) => { if (o.isMesh) o.castShadow = true; }); }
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
