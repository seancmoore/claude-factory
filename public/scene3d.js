// 3D factory floor (Three.js). Renders the shared FloorSim: rooms with working machines, pneumatic tubes, a truck,
// and the axolotl crew. Labels, name tags and speech bubbles are an HTML overlay projected from 3D positions.

import * as THREE from './vendor/three.module.js';
import {
  FloorSim, W, H, UA, LA, CORRIDORS, STATIONS, ROOMS, DESKS, FOREMAN_POS, INBOX, LOBBY_DISPENSER,
  PIPE_TICKETS, PIPE_SHIP, PIPE_INTAKE, MORPHS, morphOf, doorOf, ease, clipText, lerp, mix,
} from './sim.js';

const S = 0.01; // floor pixels -> meters
const X = (x) => (x - W / 2) * S;
const Z = (y) => (y - H / 2) * S;
const WALL_H = 0.42;
const PIPE_Y = 1.25;
const TAU = Math.PI * 2;

const THEMES = {
  night: {
    bg: '#121626', ground: '#1a1f30', base: '#232a40', aisle: '#2c3450', line: '#d9b25f', room: '#2f3653', wall: '#3d466c', wallTop: '#525c8c',
    furniture: '#454d7a', furnitureHi: '#5a639c', screen: '#0b0d16', metal: '#7d86a8', wood: '#7a5a3e', hemiSky: '#8d9cd6', hemiGround: '#141626',
    hemi: 2.1, sun: '#c9d1ff', sunI: 2.0, pool: 0.24, lamp: 1.6, window: '#ffcf7a', windowI: 1.6, exposure: 1.2, fogNear: 30, fogFar: 70,
  },
  day: {
    bg: '#ebe5d8', ground: '#d8d1bf', base: '#f2ede3', aisle: '#e5ddcc', line: '#c39a3a', room: '#fbf8f1', wall: '#e4dccb', wallTop: '#f4efe4',
    furniture: '#dcd3c1', furnitureHi: '#ece5d6', screen: '#2a2d3a', metal: '#a3a9bd', wood: '#b48a5e', hemiSky: '#ffffff', hemiGround: '#c9bfa8',
    hemi: 1.6, sun: '#fff1d6', sunI: 2.4, pool: 0.12, lamp: 0.25, window: '#cfe6ff', windowI: 0.35, exposure: 1.0, fogNear: 40, fogFar: 90,
  },
};

// ---------- shared geometry + materials ----------
const G = {
  sphere: new THREE.SphereGeometry(1, 22, 16),
  ball: new THREE.SphereGeometry(1, 12, 9),
  cyl: new THREE.CylinderGeometry(1, 1, 1, 14),
  cyl6: new THREE.CylinderGeometry(1, 1, 1, 6),
  cone: new THREE.ConeGeometry(1, 1, 14),
  box: new THREE.BoxGeometry(1, 1, 1),
  dome: new THREE.SphereGeometry(1, 18, 10, 0, TAU, 0, Math.PI / 2),
  smile: new THREE.TorusGeometry(1, 0.16, 6, 16, Math.PI),
  torus: new THREE.TorusGeometry(1, 0.08, 8, 28),
  ring: new THREE.RingGeometry(0.82, 1, 40),
  disc: new THREE.CircleGeometry(1, 40),
  plane: new THREE.PlaneGeometry(1, 1),
};
G.ring.rotateX(-Math.PI / 2);
G.disc.rotateX(-Math.PI / 2);

const matCache = new Map();
function mat(color, o = {}) {
  const key = color + JSON.stringify(o);
  let m = matCache.get(key);
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color, roughness: o.rough ?? 0.78, metalness: o.metal ?? 0, emissive: o.emissive || '#000000', emissiveIntensity: o.ei ?? 1, transparent: !!o.opacity, opacity: o.opacity ?? 1, flatShading: !!o.flat });
    matCache.set(key, m);
  }
  return m;
}
const basic = (color, o = {}) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity: o.opacity ?? 1, depthWrite: false, blending: o.add ? THREE.AdditiveBlending : THREE.NormalBlending, side: o.double ? THREE.DoubleSide : THREE.FrontSide });

// Rounded slab: w x d footprint (meters), h tall, bottom at y=0.
const slabCache = new Map();
function slabGeo(w, h, d, r) {
  const key = [w, h, d, r].map((v) => v.toFixed(3)).join();
  if (slabCache.has(key)) return slabCache.get(key);
  r = Math.min(r, w / 2 - 0.001, d / 2 - 0.001);
  const s = new THREE.Shape();
  const x0 = -w / 2, z0 = -d / 2;
  s.moveTo(x0 + r, z0);
  s.lineTo(x0 + w - r, z0); s.quadraticCurveTo(x0 + w, z0, x0 + w, z0 + r);
  s.lineTo(x0 + w, z0 + d - r); s.quadraticCurveTo(x0 + w, z0 + d, x0 + w - r, z0 + d);
  s.lineTo(x0 + r, z0 + d); s.quadraticCurveTo(x0, z0 + d, x0, z0 + d - r);
  s.lineTo(x0, z0 + r); s.quadraticCurveTo(x0, z0, x0 + r, z0);
  const g = new THREE.ExtrudeGeometry(s, { depth: h, bevelEnabled: false, curveSegments: 6 });
  g.rotateX(Math.PI / 2);
  g.translate(0, h, 0);
  slabCache.set(key, g);
  return g;
}

function canvasTex(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function mulberry(seed) {
  return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// ---------- axolotl builder ----------
const HAT_BUILDERS = {
  hardhat(g) { add(g, G.dome, mat('#f2c14e', { rough: 0.45 }), 0, 0, 0, [0.15, 0.12, 0.15]); add(g, G.cyl, mat('#f2c14e', { rough: 0.45 }), 0, 0.005, 0.02, [0.19, 0.012, 0.19]); add(g, G.box, mat('#d9a536'), 0, 0.11, 0, [0.03, 0.03, 0.2]); },
  explorer(g) { add(g, G.dome, mat('#9bbf7a'), 0, 0, 0, [0.13, 0.11, 0.13]); add(g, G.cyl, mat('#86a868'), 0, 0.01, 0, [0.24, 0.012, 0.24]); add(g, G.ball, mat('#fff1b0', { emissive: '#fff1b0', ei: 1.5 }), 0, 0.06, 0.13, [0.026, 0.026, 0.02]); },
  beret(g) { const m = add(g, G.sphere, mat('#d96c6c'), -0.02, 0.03, -0.01, [0.17, 0.05, 0.16]); m.rotation.z = 0.18; add(g, G.cyl, mat('#b85656'), 0.02, 0.08, 0, [0.012, 0.04, 0.012]); },
  antenna(g) { add(g, G.cyl, mat('#c7cbe0', { metal: 0.6, rough: 0.3 }), 0, 0.09, 0, [0.008, 0.18, 0.008]); g.userData.blink = add(g, G.ball, mat('#b59cff', { emissive: '#b59cff', ei: 2 }), 0, 0.19, 0, [0.03, 0.03, 0.03]); },
  beanie(g) { add(g, G.dome, mat('#e46a6a'), 0, -0.03, 0, [0.175, 0.15, 0.165]); const b = add(g, G.torus, mat('#f3efe6'), 0, -0.03, 0, [0.17, 0.17, 0.3]); b.rotation.x = Math.PI / 2; add(g, G.ball, mat('#f3efe6'), 0, 0.16, 0, [0.035, 0.035, 0.035]); },
  cap(g) { add(g, G.dome, mat('#5b8def'), 0, 0, 0, [0.155, 0.11, 0.155]); add(g, G.cyl, mat('#4d79d1'), 0, 0.01, 0.15, [0.1, 0.012, 0.09]); },
  tophat(g) { add(g, G.cyl, mat('#2b2d3a', { rough: 0.4 }), 0, 0.09, 0, [0.1, 0.17, 0.1]); add(g, G.cyl, mat('#2b2d3a', { rough: 0.4 }), 0, 0.005, 0, [0.17, 0.012, 0.17]); add(g, G.cyl, mat('#d9b25f', { metal: 0.5, rough: 0.35 }), 0, 0.035, 0, [0.103, 0.03, 0.103]); },
  chef(g) { add(g, G.cyl, mat('#ffffff'), 0, 0.04, 0, [0.11, 0.08, 0.11]); for (let i = 0; i < 4; i++) add(g, G.ball, mat('#ffffff'), Math.cos(i * 1.57) * 0.06, 0.11, Math.sin(i * 1.57) * 0.06, [0.075, 0.06, 0.075]); add(g, G.ball, mat('#ffffff'), 0, 0.14, 0, [0.07, 0.06, 0.07]); },
  visor(g) { const b = add(g, G.torus, mat('#7fd6a0'), 0, -0.06, 0, [0.2, 0.2, 0.45]); b.rotation.x = Math.PI / 2; b.scale.set(0.205, 0.18, 0.45); add(g, G.cyl, mat('#6cc28d'), 0, -0.05, 0.19, [0.12, 0.012, 0.09]); },
  crown(g) {
    const gold = mat('#ffd56a', { metal: 0.65, rough: 0.28, emissive: '#5a3c00', ei: 0.6 });
    add(g, G.cyl, gold, 0, 0.03, 0, [0.12, 0.06, 0.12]);
    for (let i = 0; i < 5; i++) { const a = (i / 5) * TAU; add(g, G.cone, gold, Math.cos(a) * 0.1, 0.1, Math.sin(a) * 0.1, [0.03, 0.08, 0.03]); add(g, G.ball, mat('#ff6b8b', { emissive: '#ff2d55', ei: 0.4 }), Math.cos(a) * 0.12, 0.04, Math.sin(a) * 0.12, [0.014, 0.014, 0.014]); }
  },
  none() {},
};

function add(parent, geo, material, x, y, z, s) {
  const m = new THREE.Mesh(geo, material);
  m.position.set(x, y, z);
  if (s) Array.isArray(s) ? m.scale.set(s[0], s[1], s[2]) : m.scale.setScalar(s);
  parent.add(m);
  return m;
}

const CARRY_BUILDERS = {
  book: (g) => { add(g, G.box, mat('#6d8fe0'), 0, 0, 0, [0.09, 0.12, 0.03]); add(g, G.box, mat('#f4efe2'), 0.004, 0, 0, [0.085, 0.11, 0.032]); },
  wrench: (g) => { add(g, G.cyl, mat('#c7cbe0', { metal: 0.7, rough: 0.3 }), 0, 0.03, 0, [0.012, 0.14, 0.012]); const r = add(g, G.torus, mat('#c7cbe0', { metal: 0.7, rough: 0.3 }), 0, 0.11, 0, [0.03, 0.03, 0.06]); r.rotation.y = Math.PI / 2; },
  laptop: (g) => { add(g, G.box, mat('#3a3f5c'), 0, 0, 0, [0.14, 0.012, 0.1]); const s = add(g, G.box, mat('#7fe0b0', { emissive: '#7fe0b0', ei: 0.9 }), 0, 0.05, -0.05, [0.13, 0.09, 0.006]); s.rotation.x = -0.25; },
  radio: (g) => { add(g, G.box, mat('#9e86e8'), 0, 0, 0, [0.07, 0.1, 0.04]); add(g, G.cyl, mat('#c7cbe0'), 0.02, 0.1, 0, [0.005, 0.1, 0.005]); },
  clipboard: (g) => { add(g, G.box, mat('#c49a68'), 0, 0, 0, [0.09, 0.12, 0.01]); add(g, G.box, mat('#fffdf5'), 0, -0.005, 0.006, [0.075, 0.095, 0.004]); add(g, G.box, mat('#8a8f9e', { metal: 0.6 }), 0, 0.055, 0.008, [0.04, 0.015, 0.008]); },
  plug: (g) => { add(g, G.box, mat('#7ad3e8'), 0, 0, 0, [0.05, 0.06, 0.05]); add(g, G.box, mat('#c7cbe0', { metal: 0.7 }), -0.012, 0.045, 0, [0.008, 0.03, 0.008]); add(g, G.box, mat('#c7cbe0', { metal: 0.7 }), 0.012, 0.045, 0, [0.008, 0.03, 0.008]); },
  package: (g) => { add(g, G.box, mat('#d9b46a'), 0, 0.02, 0.03, [0.15, 0.12, 0.12]); add(g, G.box, mat('#b8902f'), 0, 0.02, 0.03, [0.03, 0.122, 0.122]); },
  ticket: (g) => { add(g, G.box, mat('#f6f2ea'), 0, 0, 0, [0.1, 0.06, 0.006]); add(g, G.box, mat('#d9b25f'), 0, 0.01, 0.004, [0.07, 0.008, 0.002]); },
};

function buildAxo(morphKey, hat, opts = {}) {
  const M = morphOf(morphKey);
  const skin = mat(M.body, { rough: 0.55 });
  const skinD = mat(mix(M.body, '#000000', 0.12), { rough: 0.6 });
  const belly = mat(M.belly, { rough: 0.6 });
  const gill = mat(M.gill, { rough: 0.5, emissive: M.gill, ei: 0.12 });
  const ink = mat('#17151f', { rough: 0.25 });
  const shine = mat('#ffffff', { emissive: '#ffffff', ei: 0.6 });
  const blush = mat('#ff8fa8', { rough: 0.9, opacity: 0.7 });

  const root = new THREE.Group();
  const bob = new THREE.Group();
  root.add(bob);
  const parts = { root, bob, legs: [], gills: [] };

  const body = add(bob, G.sphere, skin, 0, 0.17, 0, [0.15, 0.135, 0.15]);
  add(bob, G.sphere, belly, 0, 0.155, 0.075, [0.105, 0.095, 0.08]);
  // tail with a gill-colored fin
  const tail = new THREE.Group();
  tail.position.set(0, 0.13, -0.12);
  bob.add(tail);
  const tm = add(tail, G.cone, skin, 0, 0, -0.1, [0.065, 0.24, 0.035]);
  tm.rotation.x = -Math.PI / 2 - 0.25;
  const fin = add(tail, G.sphere, gill, 0, 0.035, -0.1, [0.012, 0.05, 0.12]);
  fin.rotation.x = -0.25;
  parts.tail = tail;
  // legs
  for (const [lx, lz] of [[-0.08, 0.06], [0.08, 0.06], [-0.08, -0.06], [0.08, -0.06]]) {
    const leg = add(root, G.ball, skinD, lx, 0.035, lz, [0.042, 0.04, 0.05]);
    parts.legs.push(leg);
  }
  // arms (pivot at the shoulder)
  parts.arms = [-1, 1].map((side) => {
    const piv = new THREE.Group();
    piv.position.set(side * 0.125, 0.21, 0.03);
    bob.add(piv);
    add(piv, G.sphere, skinD, 0, -0.045, 0, [0.034, 0.065, 0.034]);
    const hand = new THREE.Group();
    hand.position.set(0, -0.1, 0.02);
    piv.add(hand);
    return { piv, hand, side };
  });
  // head
  const head = new THREE.Group();
  head.position.set(0, 0.385, 0);
  bob.add(head);
  parts.head = head;
  add(head, G.sphere, skin, 0, 0, 0, [0.215, 0.165, 0.18]);
  add(head, G.sphere, shine, -0.06, 0.12, 0.06, [0.05, 0.018, 0.03]).material = mat('#ffffff', { opacity: 0.35, emissive: '#ffffff', ei: 0.3 });
  const eyes = [];
  for (const side of [-1, 1]) {
    const e = add(head, G.ball, ink, side * 0.085, 0.022, 0.158, [0.03, 0.032, 0.02]);
    add(e, G.ball, shine, 0.3, 0.35, 0.8, 0.32);
    eyes.push(e);
    add(head, G.ball, blush, side * 0.135, -0.035, 0.125, [0.032, 0.018, 0.012]);
  }
  parts.eyes = eyes;
  const smile = add(head, G.smile, ink, 0, -0.035, 0.168, [0.04, 0.03, 0.02]);
  smile.rotation.z = Math.PI;
  parts.smile = smile;
  // gills: three fronds a side, each a stalk with a fluffy tip
  for (const side of [-1, 1]) {
    for (let i = 0; i < 3; i++) {
      const piv = new THREE.Group();
      piv.position.set(side * 0.18, 0.045 - i * 0.045, -0.03);
      piv.rotation.z = side * (-0.55 + i * 0.45) + (side < 0 ? Math.PI : 0);
      piv.userData.base = piv.rotation.z;
      piv.userData.side = side;
      piv.userData.i = i;
      head.add(piv);
      const st = add(piv, G.sphere, gill, 0.05, 0, 0, [0.06, 0.02, 0.02]);
      add(piv, G.ball, gill, 0.105, 0, 0, [0.036, 0.032, 0.03]);
      for (const k of [0.04, 0.075]) { add(piv, G.ball, gill, k, 0.022, 0, [0.016, 0.022, 0.014]); add(piv, G.ball, gill, k, -0.02, 0, [0.014, 0.018, 0.012]); }
      parts.gills.push(piv);
    }
  }
  // hat
  const hatG = new THREE.Group();
  hatG.position.set(0, 0.135, 0);
  head.add(hatG);
  (HAT_BUILDERS[hat] || HAT_BUILDERS.hardhat)(hatG);
  parts.hat = hatG;
  if (opts.headset) {
    const hs = add(head, G.torus, mat('#3a3f5c'), 0, 0.02, 0, [0.2, 0.2, 0.3]);
    hs.rotation.y = Math.PI / 2;
    hs.scale.set(0.2, 0.19, 0.25);
    add(head, G.ball, mat('#3a3f5c'), -0.2, -0.01, 0, [0.03, 0.045, 0.045]);
    const mic = add(head, G.cyl, mat('#3a3f5c'), -0.16, -0.08, 0.1, [0.006, 0.14, 0.006]);
    mic.rotation.x = 1.1; mic.rotation.z = 0.4;
  }
  // carried item slot (right hand)
  parts.carry = new THREE.Group();
  parts.arms[1].hand.add(parts.carry);
  parts.carryKind = null;
  // selection ring on the floor
  const ring = new THREE.Mesh(G.ring, basic('#e2bd6a', { opacity: 0.9 }));
  ring.position.y = 0.012;
  ring.scale.setScalar(0.26);
  ring.visible = false;
  root.add(ring);
  parts.ring = ring;
  // headlamp beam for explorers
  if (hat === 'explorer') {
    const beam = new THREE.Mesh(G.cone, basic('#fff1b0', { opacity: 0.12, add: true }));
    beam.scale.set(0.12, 0.6, 0.12);
    beam.rotation.x = -Math.PI / 2 - 0.25;
    beam.position.set(0, 0.06, 0.42);
    head.add(beam);
    beam.visible = false;
    parts.beam = beam;
  }
  root.traverse((o) => { if (o.isMesh && o !== ring && o.material.opacity === 1) { o.castShadow = true; } });
  body.receiveShadow = true;
  return parts;
}

function setCarry(parts, kind) {
  if (parts.carryKind === kind) return;
  parts.carryKind = kind;
  parts.carry.clear();
  if (kind && CARRY_BUILDERS[kind]) { CARRY_BUILDERS[kind](parts.carry); parts.carry.traverse((o) => { if (o.isMesh) o.castShadow = true; }); }
}

// ---------- particles (one draw call, per-particle size + alpha) ----------
class Particles {
  constructor(max, additive) {
    this.max = max;
    this.list = [];
    const geo = new THREE.BufferGeometry();
    this.pos = new Float32Array(max * 3);
    this.col = new Float32Array(max * 4);
    this.size = new Float32Array(max);
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('rgba', new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('psize', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e4);
    this.material = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      uniforms: { scale: { value: 600 } },
      vertexShader: `attribute float psize; attribute vec4 rgba; varying vec4 vC; uniform float scale;
        void main(){ vC = rgba; vec4 mv = modelViewMatrix * vec4(position,1.0); gl_PointSize = psize * scale / -mv.z; gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `varying vec4 vC; void main(){ vec2 d = gl_PointCoord - 0.5; float r = length(d); if (r > 0.5) discard;
        gl_FragColor = vec4(vC.rgb, vC.a * smoothstep(0.5, 0.32, r));
        #include <colorspace_fragment>
      }`,
    });
    this.points = new THREE.Points(geo, this.material);
    this.points.frustumCulled = false;
    this.points.renderOrder = 5;
    this.geo = geo;
    this.tmp = new THREE.Color();
  }
  spawn(p) {
    if (this.list.length >= this.max) this.list.shift();
    this.tmp.set(p.color);
    p.r = this.tmp.r; p.g = this.tmp.g; p.b = this.tmp.b;
    p.life = 0;
    this.list.push(p);
  }
  update(dt) {
    const L = this.list;
    let n = 0;
    for (let i = 0; i < L.length; i++) {
      const p = L[i];
      p.life += dt;
      if (p.life >= p.max) continue;
      p.vy -= (p.grav ?? 0) * dt;
      if (p.drag) { p.vx *= 1 - p.drag * dt; p.vz *= 1 - p.drag * dt; }
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      if (p.y < 0.02 && p.grav) { p.y = 0.02; p.vy *= -0.3; p.vx *= 0.6; p.vz *= 0.6; }
      const k = p.life / p.max;
      L[n++] = p;
      const o = (n - 1) * 3, c = (n - 1) * 4;
      this.pos[o] = p.x; this.pos[o + 1] = p.y; this.pos[o + 2] = p.z;
      this.col[c] = p.r; this.col[c + 1] = p.g; this.col[c + 2] = p.b; this.col[c + 3] = (p.alpha ?? 1) * (k > 0.6 ? (1 - k) / 0.4 : 1);
      this.size[n - 1] = p.size * (p.grow ? 1 + k * p.grow : 1);
    }
    L.length = n;
    this.geo.setDrawRange(0, n);
    for (const a of ['position', 'rgba', 'psize']) this.geo.attributes[a].needsUpdate = true;
  }
}

// ---------- scene ----------
export class Scene3D extends FloorSim {
  constructor(canvas, overlay, opts = {}) {
    super(opts);
    this.canvas = canvas;
    this.overlay = overlay;
    this.themeName = 'night';
    this.T = THEMES.night;
    this.active = true;
    this.quality = opts.quality || 'high';
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.shadowMap.enabled = this.quality === 'high';
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(34, 1, 0.1, 200);
    this.cam = { target: new THREE.Vector3(0, 0, 0.35), r: 16, theta: 0, phi: 0.9, t: { target: new THREE.Vector3(0, 0, 0.35), r: 16, theta: 0, phi: 0.9 }, fitted: true };
    this.tmpV = new THREE.Vector3();
    this.tmpV2 = new THREE.Vector3();
    this.vis = new Map(); // worker id -> { parts, tag, bubble }
    this.anim = {}; // animated props
    this.floaterEls = new WeakMap();
    this.capsuleMeshes = new Map();
    this.frameTimes = [];

    this.buildLights();
    this.buildWorld();
    this.sparks = new Particles(900, true);
    this.bits = new Particles(700, false);
    this.scene.add(this.sparks.points, this.bits.points);
    this.buildForeman();
    this.buildOverlay();
    this.applyTheme();
    this.resize();
    this.fit(true);
    this.bindInput();

    this.last = performance.now();
    const loop = (now) => {
      const rawDt = Math.min(0.05, (now - this.last) / 1000);
      this.last = now;
      if (!document.hidden) {
        this.update(rawDt * this.speed, rawDt);
        if (this.active) { this.render(rawDt); this.watchPerf(rawDt); }
      }
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
    new ResizeObserver(() => this.resize()).observe(canvas.parentElement);
  }

  // ---------- setup ----------
  buildLights() {
    this.hemi = new THREE.HemisphereLight('#ffffff', '#222222', 1);
    this.sun = new THREE.DirectionalLight('#ffffff', 1);
    this.sun.position.set(-7, 14, 9);
    this.sun.target.position.set(0, 0, 0);
    this.sun.castShadow = true;
    const sc = this.sun.shadow.camera;
    sc.left = -12; sc.right = 12; sc.top = 9; sc.bottom = -9; sc.near = 1; sc.far = 40;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.02;
    this.scene.add(this.hemi, this.sun, this.sun.target);
    this.scene.fog = new THREE.Fog('#000000', 30, 70);
  }

  // Themed materials are shared so a theme switch is just a recolor.
  tm(key) {
    this.themed = this.themed || {};
    if (!this.themed[key]) this.themed[key] = new THREE.MeshStandardMaterial({ roughness: 0.85 });
    return this.themed[key];
  }

  B(w, h, d, material, xpx, ypx, elev = 0, o = {}) {
    const m = new THREE.Mesh(o.r ? slabGeo(w, h, d, o.r) : G.box, material);
    if (!o.r) { m.scale.set(w, h, d); m.position.set(X(xpx), elev + h / 2, Z(ypx)); } else m.position.set(X(xpx), elev, Z(ypx));
    if (o.rotY) m.rotation.y = o.rotY;
    m.castShadow = o.cast !== false;
    m.receiveShadow = true;
    (o.parent || this.world).add(m);
    return m;
  }
  C(rad, h, material, xpx, ypx, elev = 0, o = {}) {
    const m = new THREE.Mesh(o.geo || G.cyl, material);
    m.scale.set(rad, h, o.radZ ?? rad);
    m.position.set(X(xpx), elev + h / 2, Z(ypx));
    m.castShadow = o.cast !== false;
    m.receiveShadow = true;
    (o.parent || this.world).add(m);
    return m;
  }

  buildWorld() {
    const world = (this.world = new THREE.Group());
    this.scene.add(world);
    const T = this;
    // ground + base slab
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(120, 120), this.tm('ground'));
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.02;
    ground.receiveShadow = true;
    world.add(ground);
    this.B((W + 70) * S, 0.06, (H + 70) * S, this.tm('base'), W / 2, H / 2, -0.02, { r: 0.45, cast: false });
    // painted name on the ground in front of the factory
    const logo = new THREE.Mesh(new THREE.PlaneGeometry(7.2, 0.9), new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, map: canvasTex(1440, 180, (g, w, h) => {
      g.font = '600 120px Georgia, "Times New Roman", serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillStyle = 'rgba(217,178,95,0.85)'; g.fillText('Claude Factory', w / 2, h / 2 + 6);
    }) }));
    logo.rotation.x = -Math.PI / 2;
    logo.position.set(0, 0.002, Z(H + 95));
    world.add(logo);
    this.logo = logo;

    // aisles + corridors
    const aisle = this.tm('aisle');
    this.B((W - 20) * S, 0.012, 0.8, aisle, W / 2, UA, 0.04, { r: 0.3, cast: false });
    this.B((W - 20) * S, 0.012, 0.9, aisle, W / 2, LA, 0.04, { r: 0.3, cast: false });
    for (const cx of CORRIDORS) this.B(0.64, 0.012, (LA - UA) * S, aisle, cx, (UA + LA) / 2, 0.04, { cast: false });
    // dashed center lines (instanced)
    const dashes = [];
    for (const y of [UA, LA]) for (let x = 50; x < W - 40; x += 34) dashes.push([x + 9, y]);
    const dm = new THREE.InstancedMesh(G.box, this.tm('line'), dashes.length);
    const o = new THREE.Object3D();
    dashes.forEach(([x, y], i) => { o.position.set(X(x), 0.055, Z(y)); o.scale.set(0.18, 0.004, 0.03); o.updateMatrix(); dm.setMatrixAt(i, o.matrix); });
    dm.receiveShadow = true;
    world.add(dm);
    // entrance mat outside the lobby door
    this.B(0.7, 0.01, 0.64, mat('#b8902f', { rough: 1, opacity: 0.55 }), 0, 520, 0.04, { r: 0.12, cast: false });

    // rooms
    this.roomMats = {};
    this.pools = {};
    for (const key of Object.keys(ROOMS)) this.buildRoom(key);
    this.buildArchive();
    this.buildOffice();
    this.buildRadio();
    this.buildLobby();
    this.buildPods();
    this.buildSwitchboard();
    this.buildDock();
    this.buildPlanning();
    this.buildAssembly();
    this.buildEngine();
    this.buildPipes();
    this.buildOutside();
    world.updateMatrixWorld(true);
    T.staticCount = world.children.length;
  }

  buildRoom(key) {
    const r = ROOMS[key];
    const st = STATIONS[key];
    const cx = r.x + r.w / 2, cy = r.y + r.h / 2;
    const fm = new THREE.MeshStandardMaterial({ roughness: 0.9 });
    this.roomMats[key] = fm;
    this.B(r.w * S, 0.03, r.h * S, fm, cx, cy, 0.04, { r: 0.22, cast: false });
    // light pool on the floor, brightens with activity
    const pool = new THREE.Mesh(G.disc, basic(st.tint, { opacity: 0.1, add: true }));
    pool.scale.set(r.w * S * 0.48, 1, r.h * S * 0.48);
    pool.position.set(X(cx), 0.075, Z(cy));
    pool.renderOrder = 1;
    this.world.add(pool);
    this.pools[key] = pool;
    // walls with door gaps
    const door = doorOf(key);
    const gaps = { n: [], s: [], w: [], e: [] };
    (door.y === r.y ? gaps.n : gaps.s).push([door.x - 36, door.x + 36]);
    if (key === 'pods') for (const d of DESKS) (d.row === 0 ? gaps.n : gaps.s).push([d.x - 26, d.x + 26]);
    if (key === 'lobby') gaps.w.push([488, 562]);
    if (key === 'dock') gaps.e.push([462, 604]);
    const wallM = this.tm('wall'), topM = new THREE.MeshStandardMaterial({ color: st.tint, roughness: 0.5, emissive: st.tint, emissiveIntensity: 0.18 });
    this.wallTops = this.wallTops || {};
    this.wallTops[key] = topM;
    const seg = (x1, y1, x2, y2) => {
      const len = Math.hypot(x2 - x1, y2 - y1) * S;
      if (len < 0.05) return;
      const horiz = y1 === y2;
      const m = this.B(horiz ? len : 0.08, WALL_H, horiz ? 0.08 : len, wallM, (x1 + x2) / 2, (y1 + y2) / 2, 0.04);
      m.userData.wall = key;
      this.B(horiz ? len : 0.1, 0.03, horiz ? 0.1 : len, topM, (x1 + x2) / 2, (y1 + y2) / 2, 0.04 + WALL_H, { cast: false });
    };
    const run = (fixed, from, to, list, horiz) => {
      const gs = list.slice().sort((a, b) => a[0] - b[0]);
      let cur = from;
      for (const [g0, g1] of gs) { if (g0 > cur) horiz ? seg(cur, fixed, g0, fixed) : seg(fixed, cur, fixed, g0); cur = Math.max(cur, g1); }
      if (cur < to) horiz ? seg(cur, fixed, to, fixed) : seg(fixed, cur, fixed, to);
    };
    run(r.y + 4, r.x + 4, r.x + r.w - 4, gaps.n, true);
    run(r.y + r.h - 4, r.x + 4, r.x + r.w - 4, gaps.s, true);
    run(r.x + 4, r.y + 4, r.y + r.h - 4, gaps.w, false);
    run(r.x + r.w - 4, r.y + 4, r.y + r.h - 4, gaps.e, false);
    // corner posts
    for (const [px, py] of [[r.x + 4, r.y + 4], [r.x + r.w - 4, r.y + 4], [r.x + 4, r.y + r.h - 4], [r.x + r.w - 4, r.y + r.h - 4]]) this.C(0.07, WALL_H + 0.05, topM, px, py, 0.04, { geo: G.cyl6 });
    // ceiling lamp disc that glows (a hanging light)
    const lamp = new THREE.Mesh(G.cyl, new THREE.MeshStandardMaterial({ color: '#fff6dc', emissive: '#ffe6a8', emissiveIntensity: 1 }));
    lamp.scale.set(0.16, 0.03, 0.16);
    lamp.position.set(X(cx), 1.7, Z(cy));
    const cord = new THREE.Mesh(G.cyl, mat('#555a70'));
    cord.scale.set(0.006, 0.6, 0.006);
    cord.position.set(X(cx), 2.0, Z(cy));
    const shade = new THREE.Mesh(G.cone, mat('#2b2f45', { rough: 0.5 }));
    shade.scale.set(0.22, 0.14, 0.22);
    shade.position.set(X(cx), 1.76, Z(cy));
    this.world.add(lamp, cord, shade);
    this.lampParts = this.lampParts || [];
    this.lampParts.push(lamp, cord, shade);
    this.lamps = this.lamps || [];
    this.lamps.push(lamp);
  }

  buildArchive() {
    const r = ROOMS.archive;
    const rnd = mulberry(42);
    const books = [];
    const shelfM = this.tm('furnitureHi');
    // tall shelves on the back wall + two freestanding stacks
    const shelves = [[r.x + 95, r.y + 40, 1.3], [r.x + 220, r.y + 40, 1.3], [r.x + 345, r.y + 40, 1.3], [r.x + 140, r.y + 235, 0.8], [r.x + 400, r.y + 235, 0.8]];
    for (const [sx, sy, sh] of shelves) {
      this.B(1.1, sh, 0.3, shelfM, sx, sy, 0.05);
      const rows = Math.round(sh / 0.32);
      for (let row = 0; row < rows; row++) {
        const y0 = 0.08 + row * (sh / rows);
        this.B(1.06, 0.02, 0.28, this.tm('furniture'), sx, sy, y0 - 0.02, { cast: false });
        let bx = -0.5;
        while (bx < 0.46) {
          const bw = 0.03 + rnd() * 0.04, bh = 0.13 + rnd() * 0.08;
          books.push({ x: X(sx) + bx + bw / 2, y: y0 + bh / 2, z: Z(sy) + 0.02, w: bw, h: bh, c: ['#7d9fe8', '#ef9d7a', '#6cc99d', '#d8b25c', '#b18ae8', '#ee7fa5', '#e9e1cf'][(rnd() * 7) | 0], tilt: rnd() < 0.08 ? 0.25 : 0 });
          bx += bw + 0.006;
        }
      }
    }
    const bm = new THREE.InstancedMesh(G.box, new THREE.MeshStandardMaterial({ roughness: 0.7 }), books.length);
    const o = new THREE.Object3D();
    const c = new THREE.Color();
    books.forEach((b, i) => { o.position.set(b.x, b.y, b.z); o.rotation.set(0, 0, b.tilt); o.scale.set(b.w, b.h, 0.2); o.updateMatrix(); bm.setMatrixAt(i, o.matrix); bm.setColorAt(i, c.set(b.c)); });
    bm.castShadow = true; bm.receiveShadow = true;
    this.world.add(bm);
    // reading table with a lamp
    this.B(1.6, 0.04, 0.5, this.tm('wood'), r.x + 270, r.y + 232, 0.36, { r: 0.08 });
    for (const dx of [-0.7, 0.7]) this.B(0.05, 0.36, 0.4, this.tm('furniture'), r.x + 270 + dx * 100, r.y + 232, 0.04);
    this.C(0.012, 0.22, mat('#c7cbe0', { metal: 0.6 }), r.x + 330, r.y + 225, 0.4);
    this.anim.archiveLamp = this.C(0.06, 0.05, new THREE.MeshStandardMaterial({ color: '#ffe3a0', emissive: '#ffd27a', emissiveIntensity: 0.6 }), r.x + 330, r.y + 225, 0.6, { geo: G.cone });
    // rolling ladder
    const lad = new THREE.Group();
    for (const dx of [-0.12, 0.12]) { const s = add(lad, G.box, mat('#a07850'), dx, 0.65, 0, [0.03, 1.3, 0.03]); s.castShadow = true; }
    for (let i = 0; i < 6; i++) add(lad, G.box, mat('#a07850'), 0, 0.15 + i * 0.2, 0, [0.24, 0.02, 0.03]);
    lad.position.set(X(r.x + 160), 0.05, Z(r.y + 70));
    lad.rotation.x = -0.18;
    this.world.add(lad);
    this.anim.ladder = lad;
  }

  buildOffice() {
    const r = ROOMS.office;
    // windows on the back wall: the city at night
    const win = new THREE.MeshStandardMaterial({ color: '#1b2238', emissive: '#ffcf7a', emissiveIntensity: 1, emissiveMap: canvasTex(512, 128, (g, w, h) => {
      g.fillStyle = '#000'; g.fillRect(0, 0, w, h);
      const rnd = mulberry(7);
      for (let i = 0; i < 26; i++) { const bx = i * 20, bh = 40 + rnd() * 80; g.fillStyle = '#111'; g.fillRect(bx, h - bh, 18, bh); for (let y = h - bh + 6; y < h - 6; y += 10) for (let x = bx + 3; x < bx + 15; x += 6) if (rnd() < 0.45) { g.fillStyle = `rgba(255,${200 + rnd() * 50},${120 + rnd() * 60},${0.5 + rnd() * 0.5})`; g.fillRect(x, y, 3, 4); } }
    }) });
    this.windowMat = win;
    for (const wx of [700, 900, 1100]) {
      const m = this.B(1.5, 0.55, 0.02, win, wx, r.y + 10, 0.55, { cast: false });
      m.material = win;
      this.B(1.56, 0.04, 0.06, this.tm('wallTop'), wx, r.y + 10, 0.53, { cast: false });
      this.B(1.56, 0.04, 0.06, this.tm('wallTop'), wx, r.y + 10, 1.1, { cast: false });
    }
    // rug, desk, monitors, chair
    this.B(3.4, 0.008, 1.7, mat('#7a4f5c', { rough: 1 }), 900, 190, 0.07, { r: 0.4, cast: false });
    this.B(2.5, 0.06, 0.62, this.tm('wood'), 900, 192, 0.5, { r: 0.12 });
    this.B(2.4, 0.46, 0.08, this.tm('furniture'), 900, 220, 0.05);
    this.officeScreens = [];
    for (let i = 0; i < 3; i++) {
      const mx = 830 + i * 70;
      const sm = new THREE.MeshStandardMaterial({ color: '#0b0d16', emissive: '#8fb3ff', emissiveIntensity: 0.4, emissiveMap: this.screenTex(i) });
      const scr = this.B(0.58, 0.36, 0.03, sm, mx, 178, 0.6, { rotY: (i - 1) * -0.25 });
      this.C(0.02, 0.06, this.tm('metal'), mx, 182, 0.56);
      this.officeScreens.push(scr);
    }
    // chair behind the desk
    this.B(0.5, 0.06, 0.45, mat('#3a3f5c'), FOREMAN_POS.x, FOREMAN_POS.y - 18, 0.34, { r: 0.12 });
    this.B(0.5, 0.5, 0.08, mat('#3a3f5c'), FOREMAN_POS.x, FOREMAN_POS.y - 40, 0.38, { r: 0.04 });
    this.C(0.03, 0.3, this.tm('metal'), FOREMAN_POS.x, FOREMAN_POS.y - 18, 0.05);
    // ticket printer (left), inbox tray, shipping chute (right)
    this.B(0.5, 0.5, 0.42, this.tm('furnitureHi'), 668, 128, 0.05, { r: 0.08 });
    this.B(0.3, 0.04, 0.05, mat('#e2bd6a', { emissive: '#e2bd6a', ei: 0.5 }), 668, 150, 0.4);
    this.B(0.62, 0.16, 0.42, this.tm('furnitureHi'), INBOX.x, INBOX.y, 0.05, { r: 0.06 });
    this.inboxStack = new THREE.InstancedMesh(G.box, mat('#e6c27a'), 12);
    this.inboxStack.count = 0;
    this.inboxStack.castShadow = true;
    this.world.add(this.inboxStack);
    this.B(0.5, 0.5, 0.42, this.tm('furnitureHi'), 1132, 128, 0.05, { r: 0.08 });
    this.B(0.3, 0.04, 0.05, mat('#7fe0b0', { emissive: '#7fe0b0', ei: 0.5 }), 1132, 150, 0.4);
    // intake receiver above the desk
    this.B(0.3, 0.12, 0.3, this.tm('metal'), 900, 62, 0.85, { r: 0.06 });
    // plants
    this.plant(668, 270, 1.1);
    this.plant(1140, 272, 0.9);
    // coffee machine
    this.B(0.28, 0.42, 0.25, mat('#2f3345', { rough: 0.4 }), 1150, 60, 0.05, { r: 0.05 });
    this.B(0.1, 0.06, 0.05, mat('#ff7a7a', { emissive: '#ff7a7a', ei: 1 }), 1150, 74, 0.35);
  }

  screenTex(seed) {
    return canvasTex(128, 80, (g, w, h) => {
      g.fillStyle = '#000'; g.fillRect(0, 0, w, h);
      const rnd = mulberry(seed * 13 + 5);
      for (let y = 8; y < h - 6; y += 9) { g.fillStyle = `rgba(255,255,255,${0.5 + rnd() * 0.5})`; g.fillRect(8, y, 20 + rnd() * 90, 4); }
    });
  }

  plant(xpx, ypx, s = 1) {
    this.C(0.11 * s, 0.2 * s, mat('#b9774f'), xpx, ypx, 0.05);
    const leaf = mat('#5c9a6e', { rough: 0.7 });
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * TAU;
      const l = add(this.world, G.sphere, leaf, X(xpx) + Math.cos(a) * 0.08 * s, 0.05 + 0.3 * s, Z(ypx) + Math.sin(a) * 0.08 * s, [0.09 * s, 0.035 * s, 0.05 * s]);
      l.rotation.y = -a; l.rotation.z = 0.5;
      l.castShadow = true;
    }
    add(this.world, G.sphere, leaf, X(xpx), 0.05 + 0.36 * s, Z(ypx), 0.07 * s).castShadow = true;
  }

  buildRadio() {
    const r = ROOMS.antenna;
    const cx = r.x + r.w / 2, cy = r.y + 105;
    // pedestal + dish that turns faster as web work happens
    this.C(0.32, 0.12, this.tm('furnitureHi'), cx, cy, 0.05);
    this.C(0.06, 0.5, this.tm('metal'), cx, cy, 0.17);
    const dish = new THREE.Group();
    dish.position.set(X(cx), 0.72, Z(cy));
    const bowl = add(dish, new THREE.SphereGeometry(0.42, 26, 12, 0, TAU, 0, 1.0), mat('#d8dcf0', { metal: 0.3, rough: 0.35 }), 0, 0, 0);
    bowl.material = new THREE.MeshStandardMaterial({ color: '#d8dcf0', metalness: 0.3, roughness: 0.35, side: THREE.DoubleSide });
    bowl.rotation.x = Math.PI / 2 + 0.6;
    bowl.position.z = 0.15;
    bowl.castShadow = true;
    const arm = add(dish, G.cyl, mat('#9aa2c4', { metal: 0.5 }), 0, 0.1, -0.05, [0.012, 0.42, 0.012]);
    arm.rotation.x = 0.95;
    this.anim.dishTip = add(dish, G.ball, mat('#b59cff', { emissive: '#b59cff', ei: 2 }), 0, 0.27, -0.2, 0.04);
    this.world.add(dish);
    this.anim.dish = dish;
    // mast with a blinking light
    this.C(0.025, 1.9, this.tm('metal'), r.x + r.w - 40, r.y + 30, 0.05);
    this.anim.mastLight = this.C(0.05, 0.05, new THREE.MeshStandardMaterial({ color: '#ff5a5a', emissive: '#ff3030', emissiveIntensity: 2 }), r.x + r.w - 40, r.y + 30, 1.95, { geo: G.ball });
    // radio consoles with screens
    this.radioScreens = [];
    for (const [x, y, rot] of [[r.x + 75, r.y + 230, 0], [r.x + r.w - 75, r.y + 230, 0], [r.x + 75, r.y + 115, 0], [r.x + r.w - 75, r.y + 115, 0]]) {
      this.B(0.62, 0.42, 0.32, this.tm('furnitureHi'), x, y - 25, 0.05, { r: 0.06, rotY: rot });
      const sm = new THREE.MeshStandardMaterial({ color: '#0b0d16', emissive: '#b59cff', emissiveIntensity: 0.4, emissiveMap: this.waveTex() });
      const s = this.B(0.46, 0.22, 0.02, sm, x, y - 42, 0.5);
      s.rotation.x = -0.35;
      this.radioScreens.push(sm);
    }
    // radio waves (rings that pulse out of the dish when busy)
    this.waves = [];
    for (let i = 0; i < 3; i++) {
      const w = new THREE.Mesh(G.ring, basic('#b59cff', { opacity: 0, add: true, double: true }));
      w.position.set(X(cx), 0.95, Z(cy));
      this.world.add(w);
      this.waves.push(w);
    }
  }

  waveTex() {
    return canvasTex(128, 64, (g, w, h) => {
      g.fillStyle = '#000'; g.fillRect(0, 0, w, h);
      g.strokeStyle = '#fff'; g.lineWidth = 3; g.beginPath();
      for (let x = 0; x < w; x++) g.lineTo(x, h / 2 + Math.sin(x * 0.18) * 14 * Math.sin(x * 0.03));
      g.stroke();
    });
  }

  buildLobby() {
    const r = ROOMS.lobby;
    // ticket dispenser where new hires clock in
    this.B(0.6, 0.62, 0.36, this.tm('furnitureHi'), LOBBY_DISPENSER.x, LOBBY_DISPENSER.y - 30, 0.05, { r: 0.1 });
    this.B(0.3, 0.05, 0.04, mat('#e2bd6a', { emissive: '#e2bd6a', ei: 0.6 }), LOBBY_DISPENSER.x, LOBBY_DISPENSER.y - 10, 0.5);
    this.lobbyTicket = this.B(0.12, 0.08, 0.01, mat('#f6f2ea'), LOBBY_DISPENSER.x, LOBBY_DISPENSER.y - 8, 0.38, { cast: false });
    // time clock on a post
    this.B(0.26, 0.36, 0.14, this.tm('furniture'), 263, 445, 0.5, { r: 0.04 });
    this.C(0.025, 0.46, this.tm('metal'), 263, 445, 0.05);
    const face = this.C(0.085, 0.02, mat('#f4f1ea', { emissive: '#f4f1ea', ei: 0.25 }), 263, 452, 0.72);
    face.rotation.x = Math.PI / 2;
    this.anim.clockHand = add(this.world, G.box, mat('#1d1b26'), X(263), 0.8, Z(452) + 0.07, [0.008, 0.06, 0.004]);
    // bench + plants + door frame
    this.B(1.1, 0.06, 0.3, this.tm('wood'), 255, 585, 0.26, { r: 0.06 });
    for (const dx of [-0.45, 0.45]) this.B(0.06, 0.22, 0.26, this.tm('furniture'), 255 + dx * 100, 585, 0.05);
    this.plant(318, 462, 1.1);
    this.plant(80, 465, 0.8);
    const frame = mat('#d9b25f', { metal: 0.4, rough: 0.4 });
    this.B(0.1, 0.9, 0.1, frame, r.x + 4, 484, 0.04);
    this.B(0.1, 0.9, 0.1, frame, r.x + 4, 566, 0.04);
    this.B(0.1, 0.1, 0.92, frame, r.x + 4, 525, 0.9);
  }

  buildPods() {
    this.deskScreens = [];
    for (const d of DESKS) {
      const top = d.row === 0 ? d.y - 4 : d.y - 12;
      this.B(0.78, 0.04, 0.4, this.tm('furnitureHi'), d.x, top, 0.38, { r: 0.06 });
      for (const dx of [-0.33, 0.33]) this.B(0.04, 0.34, 0.34, this.tm('furniture'), d.x + dx * 100, top, 0.04);
      const sm = new THREE.MeshStandardMaterial({ color: '#0b0d16', emissive: '#8fb3ff', emissiveIntensity: 0.15, emissiveMap: this.screenTex(d.x) });
      const sy = d.row === 0 ? top - 10 : top + 10;
      const s = this.B(0.36, 0.22, 0.02, sm, d.x, sy, 0.46, { rotY: d.row === 0 ? 0 : Math.PI });
      this.C(0.015, 0.06, this.tm('metal'), d.x, sy, 0.42);
      this.deskScreens.push({ mat: sm, mesh: s });
      // chair
      const cy = d.row === 0 ? d.y + 30 : d.y - 38;
      this.B(0.3, 0.04, 0.3, mat('#3a3f5c'), d.x, cy, 0.26, { r: 0.08 });
      this.C(0.02, 0.22, this.tm('metal'), d.x, cy, 0.04);
    }
    // a little water cooler
    this.C(0.1, 0.3, mat('#d9dce8'), 1005, 460, 0.05);
    this.C(0.09, 0.22, mat('#7fc4ff', { opacity: 0.6, rough: 0.1 }), 1005, 460, 0.35);
  }

  buildSwitchboard() {
    const r = ROOMS.switchboard;
    this.B(2.5, 0.78, 0.16, this.tm('furnitureHi'), r.x + r.w / 2, r.y + 22, 0.05, { r: 0.04 });
    this.B(2.5, 0.2, 0.34, this.tm('furniture'), r.x + r.w / 2, r.y + 38, 0.32, { r: 0.04 });
    const lamps = [];
    for (let i = 0; i < 12; i++) for (let j = 0; j < 4; j++) lamps.push([r.x + 42 + i * 19.5, 0.42 + j * 0.1]);
    this.switchLamps = new THREE.InstancedMesh(G.ball, new THREE.MeshStandardMaterial({ color: '#ffffff', emissive: '#ffffff', emissiveIntensity: 0.9 }), lamps.length);
    const o = new THREE.Object3D();
    lamps.forEach(([x, y], i) => { o.position.set(X(x), y, Z(r.y + 31)); o.scale.setScalar(0.022); o.updateMatrix(); this.switchLamps.setMatrixAt(i, o.matrix); this.switchLamps.setColorAt(i, new THREE.Color('#1a2a33')); });
    this.world.add(this.switchLamps);
    this.switchLampCount = lamps.length;
    // patch cables that sway
    this.cables = [];
    for (const [col, a, b] of [['#ff8fb8', 1, 7], ['#ffc65c', 3, 10], ['#7ad3e8', 5, 2], ['#a3e2c6', 8, 11]]) {
      const curve = new THREE.QuadraticBezierCurve3(new THREE.Vector3(X(r.x + 42 + a * 19.5), 0.5, Z(r.y + 33)), new THREE.Vector3(X(r.x + 42 + ((a + b) / 2) * 19.5), 0.25, Z(r.y + 45)), new THREE.Vector3(X(r.x + 42 + b * 19.5), 0.62, Z(r.y + 33)));
      const m = new THREE.Mesh(new THREE.TubeGeometry(curve, 20, 0.012, 6), mat(col));
      m.castShadow = true;
      this.world.add(m);
      this.cables.push(m);
    }
    // operator stools
    for (const x of [1160, 1220, 1280, 1340]) { this.C(0.1, 0.03, mat('#3a3f5c'), x, 500, 0.3); this.C(0.018, 0.26, this.tm('metal'), x, 500, 0.04); }
  }

  buildDock() {
    const r = ROOMS.dock;
    // chute from the ship tube + a conveyor out to the truck
    this.B(0.42, 0.5, 0.42, this.tm('furnitureHi'), 1612, 470, 0.05, { r: 0.06 });
    this.B(1.5, 0.12, 0.36, mat('#3d4258'), 1690, 540, 0.3);
    for (let i = 0; i < 7; i++) this.C(0.025, 0.36, this.tm('metal'), 1630 + i * 22, 540, 0.33, { cast: false }).rotation.x = Math.PI / 2;
    for (const x of [1630, 1750]) this.B(0.06, 0.3, 0.3, this.tm('furniture'), x, 540, 0.04);
    // pallets of crates
    const crate = mat('#c49a68');
    for (const [x, y, n] of [[1520, 580, 3], [1580, 590, 2]]) for (let i = 0; i < n; i++) this.B(0.26, 0.22, 0.26, crate, x + (i % 2) * 6, y, 0.05 + i * 0.22, { r: 0.02 });
    // roll-up door frame on the east wall
    const frame = mat('#e6c27a', { metal: 0.4, rough: 0.5 });
    this.B(0.12, 1.1, 0.12, frame, r.x + r.w - 4, 460, 0.04);
    this.B(0.12, 1.1, 0.12, frame, r.x + r.w - 4, 606, 0.04);
    this.B(0.12, 0.16, 1.58, frame, r.x + r.w - 4, 533, 1.05);
    for (let i = 0; i < 4; i++) this.B(0.04, 0.05, 1.4, mat('#a08a5a'), r.x + r.w - 4, 533, 1.02 - i * 0.06, { cast: false });
    // the truck
    const tr = new THREE.Group();
    const white = mat('#ece7db', { rough: 0.5 });
    const gold = mat('#d9b25f', { rough: 0.45, metal: 0.2 });
    add(tr, G.box, white, 0.7, 0.48, 0, [1.4, 0.06, 0.78]);
    const bed = add(tr, G.box, white, 0.7, 0.3, 0, [1.4, 0.32, 0.8]);
    bed.castShadow = true;
    const side = new THREE.Mesh(G.plane, new THREE.MeshStandardMaterial({ map: canvasTex(512, 128, (g, w, h) => { g.fillStyle = '#ece7db'; g.fillRect(0, 0, w, h); g.fillStyle = '#b8902f'; g.font = '700 54px Inter, "Segoe UI", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('CLAUDE CO.', w / 2, h / 2); }) }));
    side.scale.set(1.3, 0.3, 1);
    side.position.set(0.7, 0.3, 0.405);
    tr.add(side);
    const cab = add(tr, G.box, gold, 1.62, 0.42, 0, [0.44, 0.62, 0.8]);
    cab.castShadow = true;
    add(tr, G.box, mat('#0b0d16', { rough: 0.15 }), 1.82, 0.56, 0, [0.06, 0.24, 0.66]);
    for (const [x, z] of [[0.25, 0.4], [1.0, 0.4], [1.6, 0.4], [0.25, -0.4], [1.0, -0.4], [1.6, -0.4]]) {
      const wh = add(tr, G.cyl, mat('#22242e', { rough: 0.6 }), x, 0.12, z, [0.13, 0.07, 0.13]);
      wh.rotation.x = Math.PI / 2;
      wh.castShadow = true;
    }
    for (const z of [0.28, -0.28]) add(tr, G.ball, mat('#fff3c4', { emissive: '#fff3c4', ei: 2 }), 1.85, 0.3, z, 0.05);
    this.truckCrates = [];
    for (let i = 0; i < 3; i++) { const c = add(tr, G.box, crate, 0.3 + i * 0.4, 0.62, 0, 0.26); c.castShadow = true; c.visible = false; this.truckCrates.push(c); }
    tr.position.set(X(r.x + r.w + 8), 0, Z(533));
    this.world.add(tr);
    this.truckG = tr;
  }

  buildPlanning() {
    const r = ROOMS.planning;
    // cork board on the back wall
    this.B(3.6, 0.85, 0.06, mat('#c9a06c', { rough: 1 }), r.x + r.w / 2, r.y + 12, 0.35);
    this.B(3.7, 0.95, 0.04, this.tm('wood'), r.x + r.w / 2, r.y + 9, 0.3);
    const stickies = [];
    for (let i = 0; i < 24; i++) stickies.push([r.x + 60 + (i % 12) * 28, 0.45 + Math.floor(i / 12) * 0.32 + (i % 3) * 0.06, ['#ffd27a', '#ff9fb8', '#9fe0b8', '#a8c8ff'][i % 4]]);
    this.stickyMesh = new THREE.InstancedMesh(G.box, new THREE.MeshStandardMaterial({ roughness: 0.9 }), stickies.length);
    const o = new THREE.Object3D();
    stickies.forEach(([x, y, c], i) => { o.position.set(X(x), y, Z(r.y + 17)); o.rotation.set(0, 0, Math.sin(i * 7.3) * 0.12); o.scale.set(0.2, 0.18, 0.01); o.updateMatrix(); this.stickyMesh.setMatrixAt(i, o.matrix); this.stickyMesh.setColorAt(i, new THREE.Color(c)); });
    this.stickyMesh.count = 3;
    this.world.add(this.stickyMesh);
    // round table + chairs
    this.C(0.75, 0.05, this.tm('wood'), r.x + 220, r.y + 205, 0.38);
    this.C(0.06, 0.34, this.tm('metal'), r.x + 220, r.y + 205, 0.04);
    for (let i = 0; i < 5; i++) { const a = (i / 5) * TAU + 0.3; this.C(0.13, 0.04, mat('#3a3f5c'), r.x + 220 + Math.cos(a) * 95, r.y + 205 + Math.sin(a) * 60, 0.26); }
    // whiteboard on wheels
    this.B(0.9, 0.6, 0.04, mat('#f7f6f2', { rough: 0.3 }), r.x + 400, r.y + 150, 0.45, { rotY: -0.5 });
    this.B(0.05, 0.45, 0.05, this.tm('metal'), r.x + 400, r.y + 150, 0.04);
  }

  buildAssembly() {
    const r = ROOMS.workbench;
    // conveyor belt across the room
    const beltY = r.y + 80;
    this.B(4.9, 0.08, 0.5, mat('#2b2f40', { rough: 0.6 }), r.x + r.w / 2, beltY, 0.34);
    this.B(5.0, 0.05, 0.56, this.tm('metal'), r.x + r.w / 2, beltY, 0.3);
    for (let i = 0; i < 6; i++) this.B(0.06, 0.3, 0.5, this.tm('furniture'), r.x + 40 + i * 96, beltY, 0.04);
    this.beltBoxes = [];
    const boxM = [mat('#ff9f86'), mat('#ffc58a'), mat('#e9a7c9')];
    for (let i = 0; i < 6; i++) { const b = this.B(0.24, 0.2, 0.24, boxM[i % 3], r.x, beltY, 0.42, { r: 0.03 }); this.beltBoxes.push(b); }
    // robotic arms
    this.robotArms = [];
    for (const ax of [r.x + 170, r.x + 400]) {
      const base = new THREE.Group();
      base.position.set(X(ax), 0.05, Z(beltY - 45));
      add(base, G.cyl, mat('#ff9f86', { rough: 0.4 }), 0, 0.06, 0, [0.16, 0.12, 0.16]).castShadow = true;
      const turn = new THREE.Group();
      turn.position.y = 0.12;
      base.add(turn);
      const upper = new THREE.Group();
      turn.add(upper);
      add(upper, G.box, mat('#f2c14e', { rough: 0.4 }), 0, 0.25, 0, [0.07, 0.5, 0.07]).castShadow = true;
      const elbow = new THREE.Group();
      elbow.position.y = 0.5;
      upper.add(elbow);
      add(elbow, G.ball, mat('#3a3f5c'), 0, 0, 0, 0.06);
      add(elbow, G.box, mat('#f2c14e', { rough: 0.4 }), 0, 0, 0.18, [0.06, 0.06, 0.36]).castShadow = true;
      const tip = add(elbow, G.ball, mat('#ffd27a', { emissive: '#ff9a3c', ei: 0.3 }), 0, -0.02, 0.37, 0.045);
      this.world.add(base);
      this.robotArms.push({ turn, upper, elbow, tip, phase: ax * 0.01 });
    }
    // workbenches near the worker slots
    for (const [x, y] of [[750, 905], [1050, 905], [900, 985]]) {
      this.B(1.2, 0.05, 0.42, this.tm('wood'), x, y, 0.4, { r: 0.05 });
      for (const dx of [-0.5, 0.5]) this.B(0.05, 0.36, 0.38, this.tm('furniture'), x + dx * 100, y, 0.04);
      this.C(0.05, 0.08, mat('#c7cbe0', { metal: 0.6 }), x - 30, y, 0.45);
      this.B(0.16, 0.06, 0.1, mat('#e46a6a'), x + 35, y, 0.45);
    }
  }

  buildEngine() {
    const r = ROOMS.engine;
    // the big engine block with pistons
    this.B(2.0, 0.55, 0.7, mat('#4a5d55', { rough: 0.5, metal: 0.3 }), r.x + 170, r.y + 60, 0.05, { r: 0.08 });
    this.pistons = [];
    for (let i = 0; i < 4; i++) {
      this.C(0.09, 0.16, mat('#7d86a8', { metal: 0.6, rough: 0.35 }), r.x + 105 + i * 44, r.y + 60, 0.6);
      const p = this.C(0.06, 0.24, mat('#c7cbe0', { metal: 0.8, rough: 0.25 }), r.x + 105 + i * 44, r.y + 60, 0.62);
      this.pistons.push(p);
    }
    this.flywheel = this.C(0.32, 0.08, mat('#2f3345', { metal: 0.5, rough: 0.4 }), r.x + 300, r.y + 60, 0.2);
    this.flywheel.rotation.z = Math.PI / 2;
    this.flywheel.position.y = 0.38;
    add(this.flywheel, G.box, mat('#e2bd6a'), 0, 0, 0.6, [0.4, 1.02, 0.1]);
    // pipes along the wall
    for (const [y, c] of [[0.85, '#7fe0b0'], [1.0, '#ffb38a']]) { const p = this.C(0.04, 4.2, mat(c, { rough: 0.4 }), r.x + r.w / 2, r.y + 10, y); p.rotation.z = Math.PI / 2; p.position.y = y; }
    // server racks with blinking LEDs
    const leds = [];
    for (let i = 0; i < 3; i++) {
      const rx = r.x + 300 + i * 46;
      this.B(0.4, 1.05, 0.4, mat('#232634', { rough: 0.5 }), rx + 40, r.y + 40, 0.05);
      for (let j = 0; j < 8; j++) for (let k = 0; k < 3; k++) leds.push([rx + 30 + k * 9, 0.2 + j * 0.1, r.y + 60]);
    }
    this.leds = new THREE.InstancedMesh(G.ball, new THREE.MeshStandardMaterial({ color: '#ffffff', emissive: '#ffffff', emissiveIntensity: 1 }), leds.length);
    const o = new THREE.Object3D();
    leds.forEach(([x, y, z], i) => { o.position.set(X(x), y, Z(z) + 0.01); o.scale.setScalar(0.016); o.updateMatrix(); this.leds.setMatrixAt(i, o.matrix); this.leds.setColorAt(i, new THREE.Color('#123322')); });
    this.world.add(this.leds);
    this.ledCount = leds.length;
    // terminals near the slots
    this.engineScreens = [];
    for (const x of [1370, 1490, 1610]) {
      this.B(0.5, 0.42, 0.28, this.tm('furnitureHi'), x + 30, 838, 0.05, { r: 0.05 });
      const sm = new THREE.MeshStandardMaterial({ color: '#0b0d16', emissive: '#7fe0b0', emissiveIntensity: 0.4, emissiveMap: this.termTex(x) });
      const s = this.B(0.4, 0.24, 0.02, sm, x + 30, 826, 0.48);
      s.rotation.x = -0.3;
      this.engineScreens.push(sm);
    }
    // gauges
    for (let i = 0; i < 3; i++) {
      const g = this.C(0.07, 0.02, mat('#f4f1ea', { emissive: '#f4f1ea', ei: 0.2 }), r.x + 70 + i * 60, r.y + 98, 0.36);
      g.rotation.x = Math.PI / 2;
    }
  }

  termTex(seed) {
    return canvasTex(128, 80, (g, w, h) => {
      g.fillStyle = '#000'; g.fillRect(0, 0, w, h);
      g.fillStyle = '#fff'; g.font = '10px monospace';
      const rnd = mulberry(seed);
      for (let y = 12; y < h; y += 11) g.fillText('$ ' + Array.from({ length: 4 + rnd() * 10 }, () => 'abcdefgnpx01/_-'[(rnd() * 15) | 0]).join(''), 4, y);
    });
  }

  buildPipes() {
    const glass = new THREE.MeshStandardMaterial({ color: '#cfe0ff', transparent: true, opacity: 0.22, roughness: 0.1, metalness: 0.1, depthWrite: false });
    const brass = mat('#c9a04e', { metal: 0.6, rough: 0.35 });
    const mk = (pts2, startH, endH) => {
      const pts = [];
      pts.push(new THREE.Vector3(X(pts2[0][0]), startH, Z(pts2[0][1])));
      for (const [x, y] of pts2) pts.push(new THREE.Vector3(X(x), PIPE_Y, Z(y)));
      const last = pts2[pts2.length - 1];
      pts.push(new THREE.Vector3(X(last[0]), endH, Z(last[1])));
      const path = new THREE.CurvePath();
      for (let i = 1; i < pts.length; i++) if (pts[i].distanceTo(pts[i - 1]) > 0.001) path.add(new THREE.LineCurve3(pts[i - 1], pts[i]));
      const tube = new THREE.Mesh(new THREE.TubeGeometry(path, 240, 0.055, 10, false), glass);
      tube.renderOrder = 3;
      this.world.add(tube);
      for (let i = 1; i < pts.length - 1; i++) { const j = add(this.world, G.ball, brass, pts[i].x, pts[i].y, pts[i].z, 0.075); j.castShadow = false; }
      // support posts
      for (const [x, y] of pts2.slice(1, -1)) this.C(0.02, PIPE_Y, this.tm('metal'), x, y, 0, { cast: false });
      return { path, pts };
    };
    this.pipes = new Map([
      [PIPE_TICKETS, mk(PIPE_TICKETS, 0.55, 0.65)],
      [PIPE_SHIP, mk(PIPE_SHIP, 0.55, 0.55)],
      [PIPE_INTAKE, (() => {
        const a = new THREE.Vector3(X(900), 4.5, Z(62)), b = new THREE.Vector3(X(900), 0.97, Z(62));
        const path = new THREE.CurvePath();
        path.add(new THREE.LineCurve3(a, b));
        const tube = new THREE.Mesh(new THREE.TubeGeometry(path, 20, 0.055, 10, false), glass);
        this.world.add(tube);
        return { path };
      })()],
    ]);
  }

  buildOutside() {
    // trees around the lot
    const rnd = mulberry(99);
    const spots = [];
    for (let i = 0; i < 46; i++) {
      const side = i % 4;
      let x, y;
      if (side === 0) { x = -300 + rnd() * (W + 600); y = -150 - rnd() * 260; }
      else if (side === 1) { x = -300 + rnd() * (W + 300); y = H + 180 + rnd() * 260; }
      else if (side === 2) { x = -150 - rnd() * 280; y = -100 + rnd() * (H + 200); }
      else { x = W + 140 + rnd() * 300; y = (rnd() < 0.5 ? -100 + rnd() * 400 : 700 + rnd() * 500); }
      spots.push([x, y, 0.7 + rnd() * 0.7]);
    }
    const crowns = new THREE.InstancedMesh(G.cone, mat('#3f7a5a', { rough: 0.8, flat: true }), spots.length * 2);
    const trunks = new THREE.InstancedMesh(G.cyl6, mat('#6b4a33'), spots.length);
    const o = new THREE.Object3D();
    spots.forEach(([x, y, s], i) => {
      o.rotation.set(0, rnd() * 3, 0);
      o.position.set(X(x), 0.15 * s, Z(y)); o.scale.set(0.06 * s, 0.3 * s, 0.06 * s); o.updateMatrix(); trunks.setMatrixAt(i, o.matrix);
      o.position.set(X(x), 0.55 * s, Z(y)); o.scale.set(0.36 * s, 0.7 * s, 0.36 * s); o.updateMatrix(); crowns.setMatrixAt(i * 2, o.matrix);
      o.position.set(X(x), 0.85 * s, Z(y)); o.scale.set(0.26 * s, 0.5 * s, 0.26 * s); o.updateMatrix(); crowns.setMatrixAt(i * 2 + 1, o.matrix);
    });
    crowns.castShadow = trunks.castShadow = true;
    this.world.add(crowns, trunks);
    this.treeMat = crowns.material;
    // road the truck drives along
    const road = this.B(14, 0.01, 1.5, this.tm('road'), W + 700, 533, -0.015, { cast: false });
    road.receiveShadow = true;
    for (let i = 0; i < 18; i++) this.B(0.4, 0.005, 0.05, this.tm('line'), W + 80 + i * 75, 533, -0.004, { cast: false });
  }

  buildForeman() {
    const parts = buildAxo('gold', 'crown', { headset: true });
    parts.root.scale.setScalar(1.55);
    parts.root.position.set(X(FOREMAN_POS.x), 0.12, Z(FOREMAN_POS.y - 16));
    this.scene.add(parts.root);
    this.foremanParts = parts;
  }

  // ---------- overlay ----------
  buildOverlay() {
    const ov = this.overlay;
    ov.innerHTML = '';
    this.labelEls = {};
    for (const key of Object.keys(ROOMS)) {
      const st = STATIONS[key];
      const el = document.createElement('div');
      el.className = 'f3-label';
      el.innerHTML = `<i style="background:${st.tint}"></i><div><b>${st.label}</b><span>${st.sub}</span></div><em class="f3-badge hidden" style="background:${st.tint}"></em>`;
      ov.appendChild(el);
      this.labelEls[key] = { el, badge: el.querySelector('em'), last: -1 };
    }
    this.foremanTag = this.mkTag('Foreman', '#e2bd6a', true);
    this.foremanBubble = this.mkBubble();
  }
  mkTag(name, color, gold) {
    const el = document.createElement('div');
    el.className = 'f3-tag' + (gold ? ' gold' : '');
    el.style.setProperty('--c', color);
    el.textContent = name;
    this.overlay.appendChild(el);
    return el;
  }
  mkBubble() {
    const el = document.createElement('div');
    el.className = 'f3-bubble hidden';
    this.overlay.appendChild(el);
    return { el, key: '' };
  }

  // ---------- sim hooks ----------
  reset() {
    super.reset();
    if (!this.vis) return;
    for (const v of this.vis.values()) this.removeVis(v);
    this.vis.clear();
    for (const m of this.capsuleMeshes.values()) this.scene.remove(m);
    this.capsuleMeshes.clear();
    if (this.overlay) for (const el of this.overlay.querySelectorAll('.f3-float')) el.remove();
    if (this.sparks) { this.sparks.list.length = 0; this.bits.list.length = 0; }
  }
  removeVis(v) {
    this.scene.remove(v.parts.root);
    v.tag.remove();
    v.bubble.el.remove();
  }
  onWorkerGone(w) {
    const v = this.vis.get(w.id);
    if (v) { this.removeVis(v); this.vis.delete(w.id); }
  }
  spawn(w) {
    super.spawn(w);
    const ent = this.workers.get(w.id);
    if (!ent || this.vis.has(w.id)) return;
    const parts = buildAxo(ent.morph, ent.hat);
    parts.root.visible = false;
    this.scene.add(parts.root);
    const tag = this.mkTag(ent.name, ent.color, false);
    if (ent.hire) tag.classList.add('hire');
    this.vis.set(w.id, { parts, tag, bubble: this.mkBubble() });
  }
  onDeliver() { this.inboxDirty = true; }
  onIntake() {}

  burst(x, y, kind, n, h = 30) {
    if (this.instant || !this.sparks) return;
    const px = X(x), pz = Z(y), py = h * S;
    for (let i = 0; i < n; i++) {
      const a = Math.random() * TAU, sp = 0.6 + Math.random() * 1.6;
      if (kind === 'smoke') this.bits.spawn({ x: px, y: py, z: pz, vx: (Math.random() - 0.5) * 0.3, vy: 0.3 + Math.random() * 0.3, vz: (Math.random() - 0.5) * 0.3, size: 0.14, grow: 2, alpha: 0.45, max: 1.3, color: '#9a9cab' });
      else this.bits.spawn({ x: px, y: py, z: pz, vx: Math.cos(a) * sp, vy: 1.5 + Math.random() * 2, vz: Math.sin(a) * sp, grav: 6, drag: 0.8, size: 0.05, max: 1.4 + Math.random() * 0.6, color: Object.values(MORPHS)[(Math.random() * 12) | 0].ui });
    }
  }

  emitAmbient(dt) {
    if (!this.sparks) return;
    for (const w of this.workers.values()) {
      if (w.state !== 'work' || !w.cur || w.path.length || w.gone) continue;
      const st = w.cur.station;
      const r = Math.random();
      const fx = Math.sin(w.face), fz = Math.cos(w.face);
      const hx = X(w.x) + fx * 0.22, hz = Z(w.y) + fz * 0.22;
      if (st === 'workbench' && r < dt * 22) this.sparks.spawn({ x: hx, y: 0.48, z: hz, vx: (Math.random() - 0.5) * 1.6, vy: 0.8 + Math.random() * 1.4, vz: (Math.random() - 0.5) * 1.6, grav: 7, size: 0.035, max: 0.5, color: Math.random() < 0.5 ? '#ffd27a' : '#ff9a3c' });
      if (st === 'archive' && r < dt * 2.2) this.bits.spawn({ x: hx, y: 0.55, z: hz, vx: (Math.random() - 0.5) * 0.3, vy: 0.25, vz: (Math.random() - 0.5) * 0.3, size: 0.07, max: 1.4, color: '#f4efe2' });
      if (st === 'engine' && r < dt * 6) this.sparks.spawn({ x: X(w.x) + (Math.random() - 0.5) * 0.2, y: 0.6, z: Z(w.y) + (Math.random() - 0.5) * 0.2, vx: 0, vy: 0.45, vz: 0, size: 0.04, max: 1.1, color: '#7fe0b0' });
      if (st === 'switchboard' && r < dt * 5) this.sparks.spawn({ x: hx + (Math.random() - 0.5) * 0.3, y: 0.55, z: hz, vx: (Math.random() - 0.5) * 0.3, vy: 0.3, vz: 0, size: 0.035, max: 0.6, color: '#7ad3e8' });
      if (st === 'antenna' && r < dt * 3) this.sparks.spawn({ x: X(w.x), y: 0.7, z: Z(w.y), vx: 0, vy: 0.35, vz: 0, size: 0.06, grow: 2.5, alpha: 0.6, max: 1.0, color: '#b59cff' });
      if (st === 'planning' && r < dt * 1.2) this.stickies = Math.min(24, this.stickies + 1);
    }
    // steam from the engine when busy
    if (this.stationLight.engine > 0.1 && Math.random() < dt * 8 * this.stationLight.engine) {
      const r = ROOMS.engine;
      this.bits.spawn({ x: X(r.x + 105 + ((Math.random() * 4) | 0) * 44), y: 0.9, z: Z(r.y + 60), vx: (Math.random() - 0.5) * 0.1, vy: 0.5, vz: 0.05, size: 0.12, grow: 2.5, alpha: 0.35, max: 1.6, color: '#c8d0dc' });
    }
  }

  // ---------- theme / quality ----------
  setTheme(name) { this.themeName = name; this.T = THEMES[name]; this.applyTheme(); }
  applyTheme() {
    const T = this.T;
    this.scene.background = new THREE.Color(T.bg);
    this.scene.fog.color.set(T.bg);
    this.scene.fog.near = T.fogNear; this.scene.fog.far = T.fogFar;
    this.hemi.color.set(T.hemiSky); this.hemi.groundColor.set(T.hemiGround); this.hemi.intensity = T.hemi;
    this.sun.color.set(T.sun); this.sun.intensity = T.sunI;
    this.renderer.toneMappingExposure = T.exposure;
    const set = (k, c, o = {}) => { const m = this.tm(k); m.color.set(c); if (o.rough != null) m.roughness = o.rough; if (o.metal != null) m.metalness = o.metal; if (o.emissive) { m.emissive.set(o.emissive); m.emissiveIntensity = o.ei ?? 1; } };
    set('ground', T.ground); set('base', T.base); set('aisle', T.aisle);
    set('line', T.line, { emissive: T.line, ei: this.themeName === 'night' ? 0.35 : 0.05 });
    set('wall', T.wall); set('wallTop', T.wallTop); set('furniture', T.furniture); set('furnitureHi', T.furnitureHi);
    set('metal', T.metal, { metal: 0.5, rough: 0.4 }); set('wood', T.wood); set('road', this.themeName === 'night' ? '#1c1f2b' : '#9a978f');
    for (const [k, m] of Object.entries(this.roomMats)) m.color.set(mix(T.room, STATIONS[k].tint, this.themeName === 'night' ? 0.1 : 0.07));
    for (const l of this.lamps) l.material.emissiveIntensity = T.lamp;
    if (this.windowMat) { this.windowMat.emissive.set(T.window); this.windowMat.emissiveIntensity = T.windowI; }
    if (this.treeMat) this.treeMat.color.set(this.themeName === 'night' ? '#2f5a48' : '#5d9a6e');
  }
  setQuality(q) {
    this.quality = q;
    this.renderer.shadowMap.enabled = q === 'high';
    this.scene.traverse((o) => { if (o.material) o.material.needsUpdate = true; });
    this.resize();
  }
  watchPerf(dt) {
    if (this.quality !== 'high' || this.perfChecked) return;
    this.frameTimes.push(dt);
    if (this.frameTimes.length < 180) return;
    const avg = this.frameTimes.reduce((a, b) => a + b, 0) / this.frameTimes.length;
    this.perfChecked = true;
    if (avg > 1 / 26) { this.setQuality('low'); this.opts.onQuality && this.opts.onQuality('low'); }
  }
  setActive(on) {
    this.active = on;
    this.canvas.style.display = on ? '' : 'none';
    this.overlay.style.display = on ? '' : 'none';
    if (on) this.resize();
  }

  // ---------- camera ----------
  resize() {
    const el = this.canvas.parentElement;
    this.cw = el.clientWidth; this.ch = el.clientHeight;
    if (!this.cw || !this.ch) return;
    const dpr = Math.min(this.quality === 'high' ? 1.75 : 1, window.devicePixelRatio || 1);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(this.cw, this.ch, false);
    this.canvas.style.width = this.cw + 'px';
    this.canvas.style.height = this.ch + 'px';
    this.camera.aspect = this.cw / this.ch;
    this.camera.updateProjectionMatrix();
    for (const p of [this.sparks, this.bits]) if (p) p.material.uniforms.scale.value = this.ch * dpr * 0.9;
    if (this.cam.fitted) this.fit(true);
  }
  fit(snap) {
    const c = this.cam;
    const vfov = (this.camera.fov * Math.PI) / 180;
    const aspect = (this.cw || 1) / (this.ch || 1);
    const hfov = 2 * Math.atan(Math.tan(vfov / 2) * aspect);
    const r = Math.max((W * S + 1.6) / 2 / Math.tan(hfov / 2), (H * S + 1.0) * 0.5 / Math.tan(vfov / 2)) * 1.0;
    Object.assign(c.t, { r, theta: 0, phi: 0.88 });
    c.t.target.set(0.45, 0, 0.5);
    c.fitted = true;
    this.followMode = false;
    if (snap) { c.r = c.t.r; c.theta = 0; c.phi = c.t.phi; c.target.copy(c.t.target); }
  }
  zoomBy(f, sx, sy) {
    const c = this.cam;
    const nr = Math.max(2.2, Math.min(40, c.t.r / f));
    if (sx !== undefined) {
      const p = this.floorAt(sx, sy);
      if (p) c.t.target.lerp(p, Math.max(-0.5, Math.min(0.5, 1 - nr / c.t.r)));
    }
    c.t.r = nr;
    c.fitted = false;
  }
  rotateBy(a) { this.cam.t.theta += a; this.cam.fitted = false; }
  tiltBy(a) { this.cam.t.phi = Math.max(0.25, Math.min(1.35, this.cam.t.phi + a)); this.cam.fitted = false; }
  focusOn(id) {
    const w = this.workers.get(id);
    this.selected = id;
    if (w && !w.gone) { this.followMode = true; this.cam.t.r = Math.min(this.cam.t.r, 6.5); this.cam.fitted = false; }
  }
  floorAt(sx, sy) {
    const ndc = new THREE.Vector2((sx / this.cw) * 2 - 1, -(sy / this.ch) * 2 + 1);
    const ray = new THREE.Raycaster();
    ray.setFromCamera(ndc, this.camera);
    const p = new THREE.Vector3();
    return ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), p) ? p : null;
  }
  updateCamera(rawDt) {
    const c = this.cam;
    const follow = this.selected && this.workers.get(this.selected);
    if (follow && !follow.gone && this.followMode && follow.state !== 'hidden') c.t.target.set(X(follow.x), 0, Z(follow.y));
    const k = 1 - Math.pow(0.002, rawDt);
    c.r = lerp(c.r, c.t.r, k); c.theta = lerp(c.theta, c.t.theta, k); c.phi = lerp(c.phi, c.t.phi, k);
    c.target.lerp(c.t.target, k);
    const sp = Math.sin(c.phi), cp = Math.cos(c.phi);
    this.camera.position.set(c.target.x + c.r * sp * Math.sin(c.theta), c.target.y + c.r * cp, c.target.z + c.r * sp * Math.cos(c.theta));
    this.camera.lookAt(c.target);
    // characters get a little bigger when the camera is far away so they stay readable
    this.charScale = Math.max(1, Math.min(1.75, c.r / 10));
  }
  pick(sx, sy) {
    let best = null, bd = 34;
    const v = this.tmpV;
    for (const w of this.workers.values()) {
      if (w.gone || w.state === 'hidden') continue;
      v.set(X(w.x), 0.3 * this.charScale, Z(w.y)).project(this.camera);
      const d = Math.hypot((v.x + 1) / 2 * this.cw - sx, (1 - v.y) / 2 * this.ch - sy);
      if (d < bd) { bd = d; best = w.id; }
    }
    if (!best) {
      v.set(X(FOREMAN_POS.x), 0.8, Z(FOREMAN_POS.y)).project(this.camera);
      if (Math.hypot((v.x + 1) / 2 * this.cw - sx, (1 - v.y) / 2 * this.ch - sy) < 48) best = 'foreman';
    }
    return best;
  }
  bindInput() {
    const cv = this.canvas;
    const pointers = new Map();
    let drag = null;
    let pinch = null;
    cv.addEventListener('contextmenu', (e) => e.preventDefault());
    cv.addEventListener('wheel', (e) => { e.preventDefault(); const r = cv.getBoundingClientRect(); this.zoomBy(Math.exp(-e.deltaY * 0.0014), e.clientX - r.left, e.clientY - r.top); }, { passive: false });
    cv.addEventListener('pointerdown', (e) => {
      cv.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size === 2) { const [a, b] = [...pointers.values()]; pinch = { d: Math.hypot(a.x - b.x, a.y - b.y) }; drag = null; return; }
      drag = { x: e.clientX, y: e.clientY, moved: false, orbit: e.button === 2 || e.button === 1 || e.shiftKey || e.altKey };
    });
    cv.addEventListener('pointermove', (e) => {
      const r = cv.getBoundingClientRect();
      if (pointers.has(e.pointerId)) pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pinch && pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        this.zoomBy(d / pinch.d);
        pinch.d = d;
        return;
      }
      if (drag) {
        const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
        if (Math.abs(dx) + Math.abs(dy) > 3) drag.moved = true;
        if (!drag.moved) return;
        const c = this.cam;
        if (drag.orbit) {
          c.t.theta -= dx * 0.006;
          c.t.phi = Math.max(0.25, Math.min(1.35, c.t.phi - dy * 0.005));
        } else {
          const scale = (c.r * 2 * Math.tan((this.camera.fov * Math.PI) / 360)) / this.ch;
          const right = this.tmpV.set(Math.cos(c.theta), 0, -Math.sin(c.theta));
          const fwd = this.tmpV2.set(-Math.sin(c.theta), 0, -Math.cos(c.theta));
          c.t.target.addScaledVector(right, -dx * scale).addScaledVector(fwd, dy * scale / Math.max(0.35, Math.cos(c.phi)));
          c.target.copy(c.t.target);
          this.followMode = false;
        }
        c.fitted = false;
        drag.x = e.clientX; drag.y = e.clientY;
      } else {
        const h = this.pick(e.clientX - r.left, e.clientY - r.top);
        this.hover = h;
        cv.style.cursor = h ? 'pointer' : 'grab';
        this.opts.onHover && this.opts.onHover(h, e.clientX - r.left, e.clientY - r.top);
      }
    });
    const up = (e) => {
      const r = cv.getBoundingClientRect();
      pointers.delete(e.pointerId);
      if (pointers.size < 2) pinch = null;
      if (drag && !drag.moved && e.type === 'pointerup' && e.button === 0) { const id = this.pick(e.clientX - r.left, e.clientY - r.top); this.opts.onPick && this.opts.onPick(id); }
      drag = null;
    };
    cv.addEventListener('pointerup', up);
    cv.addEventListener('pointercancel', up);
    cv.addEventListener('pointerleave', () => { this.hover = null; this.opts.onHover && this.opts.onHover(null); });
    cv.addEventListener('dblclick', () => this.fit());
  }

  // ---------- per-frame ----------
  update(dt, rawDt = dt) {
    super.update(dt);
    this.updateCamera(rawDt);
  }

  render(rawDt) {
    const t = this.time;
    const L = this.stationLight;
    this.sparks.update(rawDt * this.speed);
    this.bits.update(rawDt * this.speed);

    // light pools + wall trims
    for (const [k, pool] of Object.entries(this.pools)) {
      const v = L[k] || 0;
      pool.material.opacity = this.T.pool * 0.5 + v * 0.38;
      if (this.wallTops[k]) this.wallTops[k].emissiveIntensity = 0.15 + v * 1.2;
    }
    // archive
    this.anim.archiveLamp.material.emissiveIntensity = 0.4 + L.archive * 2.5;
    // radio: dish spins faster with web work, waves pulse out
    this.anim.dish.rotation.y += rawDt * this.speed * (0.25 + L.antenna * 2.8);
    this.anim.dishTip.material.emissiveIntensity = 1 + Math.sin(t * 8) * L.antenna * 2;
    this.anim.mastLight.material.emissiveIntensity = Math.sin(t * 3) > 0.6 ? 3 : 0.3;
    this.waves.forEach((w, i) => {
      const ph = (t * 0.7 + i / 3) % 1;
      w.scale.setScalar(0.4 + ph * 2.2);
      w.material.opacity = (1 - ph) * L.antenna * 0.55;
    });
    for (const m of this.radioScreens) { m.emissiveIntensity = 0.25 + L.antenna * 1.6; if (m.emissiveMap) m.emissiveMap.offset.x = (t * (0.1 + L.antenna)) % 1; }
    // office screens follow the foreman
    const f = this.foreman;
    const fActive = f.state !== 'idle';
    this.officeScreens.forEach((s, i) => { s.material.emissiveIntensity = fActive ? 0.8 + Math.sin(t * 9 + i) * 0.25 : 0.3; s.material.emissive.set(fActive && i === 1 ? '#e2bd6a' : '#8fb3ff'); s.material.emissiveMap.offset.y = fActive ? (t * 0.5) % 1 : 0; });
    // inbox pile
    const pile = Math.min(this.inboxCount, 12);
    if (this.inboxStack.count !== pile) {
      const o = new THREE.Object3D();
      for (let i = 0; i < pile; i++) { o.position.set(X(INBOX.x) + ((i % 2) - 0.5) * 0.16, 0.24 + Math.floor(i / 2) * 0.05, Z(INBOX.y) + (i % 3) * 0.02); o.rotation.y = Math.sin(i * 3.1) * 0.2; o.scale.set(0.2, 0.045, 0.14); o.updateMatrix(); this.inboxStack.setMatrixAt(i, o.matrix); }
      this.inboxStack.count = pile;
      this.inboxStack.instanceMatrix.needsUpdate = true;
    }
    // switchboard lamps
    const sb = L.switchboard;
    const c = this.tmpColor || (this.tmpColor = new THREE.Color());
    for (let i = 0; i < this.switchLampCount; i++) {
      const lit = Math.sin(t * (1 + sb * 9) + i * 1.37 + (i % 4) * 2.2) > 0.55 - sb * 0.8;
      this.switchLamps.setColorAt(i, lit ? c.set(i % 5 === 0 ? '#ffc65c' : '#7ad3e8') : c.set('#16242c'));
    }
    this.switchLamps.instanceColor.needsUpdate = true;
    this.cables.forEach((cb, i) => { cb.rotation.x = Math.sin(t * 1.3 + i) * 0.02 * (0.3 + sb); });
    // engine
    const eb = L.engine;
    const sp = 2 + eb * 16;
    this.pistons.forEach((p, i) => { p.position.y = 0.74 + Math.max(0, Math.sin(t * sp + i * 1.57)) * 0.12; });
    this.flywheel.rotation.x += rawDt * this.speed * sp * 0.5;
    for (let i = 0; i < this.ledCount; i++) {
      const on = Math.sin(t * (3 + eb * 12) + i * 3.1 + (i % 7) * 1.7) > 0.4 - eb * 0.7;
      this.leds.setColorAt(i, on ? c.set(i % 3 === 0 ? '#ffc65c' : '#7fe0b0') : c.set('#10241a'));
    }
    this.leds.instanceColor.needsUpdate = true;
    for (const m of this.engineScreens) { m.emissiveIntensity = 0.3 + eb * 1.5; m.emissiveMap.offset.y = (t * (0.05 + eb * 0.6)) % 1; }
    // assembly line
    const wb = L.workbench;
    const r = ROOMS.workbench;
    this.beltT = (this.beltT || 0) + rawDt * this.speed * (0.15 + wb * 1.1);
    this.beltBoxes.forEach((b, i) => { const u = (this.beltT + i / this.beltBoxes.length) % 1; b.position.x = X(r.x + 30 + u * (r.w - 60)); b.visible = u > 0.02 && u < 0.98; });
    this.robotArms.forEach((a) => {
      const s = t * (0.8 + wb * 3.5) + a.phase;
      a.turn.rotation.y = Math.sin(s) * 0.9;
      a.upper.rotation.x = 0.35 + Math.sin(s * 1.3) * 0.25;
      a.elbow.rotation.x = 0.9 + Math.sin(s * 1.7) * 0.35;
      a.tip.material.emissiveIntensity = wb > 0.1 ? 0.5 + Math.abs(Math.sin(s * 9)) * 2.5 : 0.2;
      if (wb > 0.2 && Math.random() < rawDt * 30 * wb) {
        a.tip.getWorldPosition(this.tmpV);
        this.sparks.spawn({ x: this.tmpV.x, y: this.tmpV.y, z: this.tmpV.z, vx: (Math.random() - 0.5) * 1.5, vy: Math.random() * 1.2, vz: (Math.random() - 0.5) * 1.5, grav: 7, size: 0.03, max: 0.45, color: '#ffd27a' });
      }
    });
    // planning: stickies pile up as plans are written
    this.stickyMesh.count = Math.min(24, 3 + this.stickies);
    // lobby clock
    this.anim.clockHand.rotation.z = -t * 0.8;
    // pod screens light up in the occupant's color
    const occ = new Map();
    for (const w of this.workers.values()) if (!w.gone && w.state !== 'hidden') occ.set(w.desk % DESKS.length, w);
    this.deskScreens.forEach((d, i) => {
      const w = occ.get(i);
      if (w) { d.mat.emissive.set(w.color); d.mat.emissiveIntensity = w.state === 'think' ? 1.2 + Math.sin(t * 6) * 0.3 : 0.55; }
      else { d.mat.emissive.set('#8fb3ff'); d.mat.emissiveIntensity = 0.08; }
    });
    // truck
    const tr = this.truck;
    this.truckG.position.x = X(ROOMS.dock.x + ROOMS.dock.w + 8 + tr.x);
    this.truckG.visible = tr.x < 1400;
    this.truckCrates.forEach((cm, i) => { cm.visible = i < Math.min(3, tr.crates); });
    // lamps flicker a touch at night
    if (this.themeName === 'night') this.lamps.forEach((l, i) => { l.material.emissiveIntensity = this.T.lamp * (0.92 + Math.sin(t * 2 + i * 7) * 0.04) + (L[Object.keys(ROOMS)[i]] || 0) * 1.2; });

    // hanging lamps get in the way of close-ups
    const showLamps = this.cam.r > 8;
    if (this.lampParts[0].visible !== showLamps) for (const m of this.lampParts) m.visible = showLamps;
    this.renderCapsules();
    this.renderWorkers();
    this.renderForeman();
    this.renderer.render(this.scene, this.camera);
    this.renderOverlay();
  }

  renderCapsules() {
    const alive = new Set();
    for (const cap of this.capsules) {
      alive.add(cap);
      let m = this.capsuleMeshes.get(cap);
      if (!m) {
        const g = new THREE.Group();
        const col = cap.color;
        const glow = mat(col, { emissive: col, ei: 1.4, rough: 0.3 });
        if (cap.kind === 'crate') add(g, G.box, mat('#c49a68'), 0, 0, 0, 0.16);
        else if (cap.kind === 'letter') { add(g, G.box, mat('#fffaf0', { emissive: '#ffe7a8', ei: 0.4 }), 0, 0, 0, [0.16, 0.1, 0.02]); add(g, G.box, glow, 0, 0, 0.012, [0.05, 0.05, 0.01]); }
        else add(g, G.sphere, glow, 0, 0, 0, [0.07, 0.05, 0.05]);
        this.scene.add(g);
        this.capsuleMeshes.set(cap, g);
        m = g;
      }
      const p = this.pipes.get(cap.pts);
      if (p) {
        p.path.getPointAt(Math.min(1, ease(Math.min(1, cap.t))), m.position);
        m.rotation.y += 0.1;
      }
    }
    for (const [cap, m] of this.capsuleMeshes) if (!alive.has(cap)) { this.scene.remove(m); this.capsuleMeshes.delete(cap); }
  }

  renderWorkers() {
    const t = this.time;
    const k = this.charScale;
    for (const w of this.workers.values()) {
      const v = this.vis.get(w.id);
      if (!v) continue;
      const P = v.parts;
      if (w.gone) { P.root.visible = false; continue; }
      P.root.visible = w.state !== 'hidden';
      if (!P.root.visible) continue;
      const walking = w.path.length > 0;
      const working = w.state === 'work' && !walking;
      const s = k * (w.cur && w.cur.kind === 'exit' ? w.alpha : 1) * (0.2 + 0.8 * ease(w.appear || 0));
      P.root.scale.setScalar(s);
      P.root.position.set(X(w.x), 0.05, Z(w.y));
      P.root.rotation.y = w.face;
      // body motion
      const ph = w.phase;
      P.bob.position.y = walking ? Math.abs(Math.sin(ph)) * 0.035 : Math.sin(t * 2 + ph) * 0.006;
      P.bob.rotation.z = walking ? Math.sin(ph) * 0.06 : 0;
      P.bob.rotation.x = working ? 0.08 + Math.sin(t * 10) * 0.03 : 0;
      P.legs.forEach((l, i) => { l.position.z = (i < 2 ? 0.06 : -0.06) + (walking ? Math.sin(ph + (i % 2 ? Math.PI : 0) + (i < 2 ? 0 : Math.PI)) * 0.04 : 0); });
      P.tail.rotation.y = Math.sin(t * 3 + ph) * (walking ? 0.5 : 0.25);
      P.gills.forEach((g) => { g.rotation.z = g.userData.base + Math.sin(t * 4 + ph + g.userData.i) * 0.12 * g.userData.side; });
      // arms
      const [la, ra] = P.arms;
      if (working) {
        const k2 = Math.sin(t * 14) * 0.5;
        la.piv.rotation.x = -1.2 + k2; ra.piv.rotation.x = -1.2 - k2;
        la.piv.rotation.z = 0.2; ra.piv.rotation.z = -0.2;
      } else if (w.state === 'think') {
        la.piv.rotation.x = 0; ra.piv.rotation.x = -2.2; ra.piv.rotation.z = 0.5; la.piv.rotation.z = 0;
      } else if (walking) {
        la.piv.rotation.x = Math.sin(ph) * 0.6; ra.piv.rotation.x = (w.carry ? -0.9 : 0) - Math.sin(ph) * (w.carry ? 0.15 : 0.6);
        la.piv.rotation.z = 0; ra.piv.rotation.z = 0;
      } else {
        la.piv.rotation.x = 0; ra.piv.rotation.x = w.carry ? -0.7 : 0; la.piv.rotation.z = 0; ra.piv.rotation.z = 0;
      }
      // head
      P.head.rotation.z = w.state === 'think' ? Math.sin(t * 1.5 + ph) * 0.15 : 0;
      P.head.rotation.x = working ? 0.15 : 0;
      // glance toward the camera so you can see their faces
      let rel = Math.atan2(this.camera.position.x - P.root.position.x, this.camera.position.z - P.root.position.z) - w.face;
      while (rel > Math.PI) rel -= TAU;
      while (rel < -Math.PI) rel += TAU;
      const want = walking ? 0 : Math.max(-1.25, Math.min(1.25, rel)) * (working ? 0.75 : 1);
      P.head.rotation.y += (want - P.head.rotation.y) * 0.08;
      const blink = w.blink < 0;
      P.eyes.forEach((e) => { e.scale.y = blink || w.state === 'think' ? 0.006 : 0.032; });
      P.smile.scale.y = w.cur && w.cur.result === 'error' ? -0.03 : 0.03;
      if (P.hat.userData.blink) P.hat.userData.blink.material.emissiveIntensity = Math.sin(t * 6) > 0 ? 2.5 : 0.4;
      if (P.beam) P.beam.visible = working;
      setCarry(P, w.carry);
      const sel = w.id === this.selected || w.id === this.hover;
      P.ring.visible = sel;
      if (sel) { P.ring.material.color.set(w.id === this.selected ? '#e2bd6a' : w.color); P.ring.rotation.y = t; }
    }
  }

  renderForeman() {
    const f = this.foreman, P = this.foremanParts, t = this.time;
    const k = Math.max(1, this.charScale * 0.85) * 1.55;
    P.root.scale.setScalar(k);
    P.bob.position.y = f.state === 'typing' ? Math.abs(Math.sin(t * 16)) * 0.01 : Math.sin(t * 2) * 0.006;
    const [la, ra] = P.arms;
    if (f.state === 'typing') { la.piv.rotation.x = -1.1 + Math.sin(t * 22) * 0.2; ra.piv.rotation.x = -1.1 - Math.sin(t * 22) * 0.2; ra.piv.rotation.z = 0; }
    else if (f.state === 'dispatching') { la.piv.rotation.x = 0; ra.piv.rotation.x = -2.6; ra.piv.rotation.z = -0.4 + Math.sin(t * 10) * 0.3; }
    else if (f.state === 'thinking') { la.piv.rotation.x = 0; ra.piv.rotation.x = -2.2; ra.piv.rotation.z = 0.5; }
    else if (f.state === 'tool') { la.piv.rotation.x = -0.8; ra.piv.rotation.x = -0.8; ra.piv.rotation.z = 0; }
    else { la.piv.rotation.x = -0.5; ra.piv.rotation.x = -0.5; ra.piv.rotation.z = 0; }
    P.head.rotation.y = f.state === 'thinking' ? Math.sin(t * 1.5) * 0.4 : 0;
    P.head.rotation.z = f.state === 'thinking' ? Math.sin(t * 1.1) * 0.1 : 0;
    P.eyes.forEach((e) => { e.scale.y = f.blink < 0 || f.state === 'thinking' ? 0.006 : 0.032; });
    P.tail.rotation.y = Math.sin(t * 2) * 0.2;
    P.gills.forEach((g) => { g.rotation.z = g.userData.base + Math.sin(t * 3 + g.userData.i) * 0.1 * g.userData.side; });
    const sel = this.selected === 'foreman' || this.hover === 'foreman';
    P.ring.visible = sel;
  }

  // Project a world point to overlay pixels. Returns null when off-screen/behind.
  proj(x, y, z) {
    const v = this.tmpV.set(x, y, z).project(this.camera);
    if (v.z > 1) return null;
    return [(v.x + 1) / 2 * this.cw, (1 - v.y) / 2 * this.ch];
  }

  renderOverlay() {
    const t = this.time;
    const dist = this.cam.r;
    const tagScale = Math.max(0.78, Math.min(1.1, 11 / dist));
    // station labels
    for (const [key, L] of Object.entries(this.labelEls)) {
      const r = ROOMS[key];
      const p = this.proj(X(r.x + 18), WALL_H + 0.12, Z(r.y + 14));
      if (!p) { L.el.style.display = 'none'; continue; }
      L.el.style.display = '';
      L.el.style.transform = `translate(${p[0].toFixed(1)}px,${p[1].toFixed(1)}px) translate(0,-100%) scale(${tagScale.toFixed(3)})`;
      const n = key === 'office' ? 0 : this.occupancy[key] || 0;
      if (n !== L.last) { L.last = n; L.badge.textContent = `${n} working`; L.badge.classList.toggle('hidden', !n); L.el.classList.toggle('busy', !!n); }
    }
    // workers
    const many = this.workers.size > 10;
    const k = this.charScale;
    for (const w of this.workers.values()) {
      const v = this.vis.get(w.id);
      if (!v) continue;
      const show = !w.gone && w.state !== 'hidden';
      const feet = show && this.proj(X(w.x), 0, Z(w.y));
      const head = show && this.proj(X(w.x), 0.78 * k, Z(w.y));
      if (!feet || !head) { v.tag.style.display = 'none'; v.bubble.el.classList.add('hidden'); continue; }
      const sel = w.id === this.selected || w.id === this.hover;
      v.tag.style.display = '';
      v.tag.style.opacity = w.cur && w.cur.kind === 'exit' ? w.alpha : 1;
      v.tag.style.transform = `translate(${feet[0].toFixed(1)}px,${(feet[1] + 6).toFixed(1)}px) translate(-50%,0) scale(${tagScale.toFixed(3)})`;
      v.tag.classList.toggle('sel', sel);
      this.paintBubble(v.bubble, w.bubble, head, w.color, sel, many && !sel, t);
    }
    // foreman
    const fk = Math.max(1, this.charScale * 0.85) * 1.55;
    const fp = this.proj(X(FOREMAN_POS.x), 0.12, Z(FOREMAN_POS.y + 26));
    const fh = this.proj(X(FOREMAN_POS.x), 0.12 + 0.75 * fk, Z(FOREMAN_POS.y - 16));
    if (fp) { this.foremanTag.style.display = ''; this.foremanTag.style.transform = `translate(${fp[0].toFixed(1)}px,${fp[1].toFixed(1)}px) translate(-50%,0) scale(${tagScale.toFixed(3)})`; }
    if (fh) this.paintBubble(this.foremanBubble, this.foreman.bubble, fh, '#e2bd6a', true, false, t);
    // floaters
    for (const f of this.floaters) {
      let el = this.floaterEls.get(f);
      if (!el) {
        el = document.createElement('div');
        el.className = 'f3-float';
        el.style.color = f.color;
        el.textContent = f.text;
        this.overlay.appendChild(el);
        this.floaterEls.set(f, el);
        f.el = el;
      }
      const p = this.proj(X(f.x), f.h * S * k + f.t * 0.35, Z(f.y));
      if (!p) { el.style.display = 'none'; continue; }
      el.style.display = '';
      el.style.opacity = String(Math.max(0, 1 - f.t / 1.6));
      el.style.transform = `translate(${p[0].toFixed(1)}px,${p[1].toFixed(1)}px) translate(-50%,-50%)`;
    }
    for (const el of this.overlay.querySelectorAll('.f3-float')) if (!this.floaters.some((f) => f.el === el)) el.remove();
  }

  paintBubble(B, b, at, color, emphasize, quiet, t) {
    const el = B.el;
    if (!b || (quiet && b.kind !== 'err' && (b.kind === 'think' || (b.since && t - b.since > 3)))) { if (!el.classList.contains('hidden')) el.classList.add('hidden'); if (b && !b.since) b.since = t; return; }
    if (!b.since) b.since = t;
    const key = b.kind + '|' + (b.text || '') + '|' + emphasize;
    if (B.key !== key) {
      B.key = key;
      el.className = 'f3-bubble ' + (b.kind === 'think' ? 'think' : b.kind === 'err' ? 'err' : 'say');
      el.style.setProperty('--c', color);
      el.innerHTML = b.kind === 'think' ? `<span class="dots"><i></i><i></i><i></i></span>${b.text ? `<span class="tk">${escapeHtml(b.text)}</span>` : ''}` : escapeHtml(clipText(b.text || '', emphasize ? 64 : 38));
    }
    el.classList.remove('hidden');
    el.style.transform = `translate(${at[0].toFixed(1)}px,${at[1].toFixed(1)}px) translate(-50%,-100%)`;
  }
}

function escapeHtml(s) { return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]); }

export function webglAvailable() {
  try { const c = document.createElement('canvas'); return !!(c.getContext('webgl2') || c.getContext('webgl')); } catch { return false; }
}
