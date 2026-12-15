// Closed factory shells: the three buildings on the block that are not being looked into, drawn as toy brick
// factories from a model railway at blue hour (art bible section 5: rounded, chunky, soft).
//
//   Building 1 (variant 0, west):  red-brown brick, cream stone base and cornice, arched windows, four rows of
//                                  sawtooth roof with glowing clerestory glass, a tall round brick chimney.
//   Building 2 (variant 1, NE):    pale ochre stucco, steel multi-pane windows, a raised monitor roof with a lit
//                                  clerestory strip along the ridge, a timber water tower on stilts.
//   Building 3 (variant 2, SE):    sage painted siding with porthole vents, three corrugated barrel-vault roofs,
//                                  a rooftop greenhouse and a solar strip.
//
// Every shell shares: a bevelled cream parapet cap, gutter lip and downpipes, AC units, mushroom vents and a roof
// hatch with baked contact shadows, a "FACTORY n" board on the south parapet and a big painted stencil numeral on the
// roof, a dock with a striped canvas awning, roller door, bollards and two lanterns that pool warm light, a status
// lamp on a mast (rounded glass globe), and a rounded box truck at the dock.
//
// Cost per shell: 8 draw calls (body, metal, windows, beacon, sign, light pools, drop shadow, truck), no per-worker meshes.
// What goes on inside shows in the windows: more of them light up, warmer, as the crew grows; the clerestory and
// greenhouse glass keep a low warm glow at night and brighten with the crew.
//
// Self-contained on purpose: city.js re-exports Shell and STATUS_COLORS from here, so nothing may be imported back.
// Colours: one table (PAL) for night and day; geometry is merged and vertex coloured from it (role x baked AO) and
// repainted on a theme switch. Brick courses and corrugation are drawn in the shader from world position and fade out
// with screen size (fwidth), so they read close up and never shimmer from the block camera.

import * as THREE from './vendor/three.module.js';

export const STATUS_COLORS = { free: '#5d6684', running: '#e2bd6a', waiting: '#8ee6a8', done: '#8fb3ff', failed: '#ff8a80' };

// ---------- palette ----------
const PAL = {
  night: {
    plinth: '#4a4656', plinthDk: '#3b3846', cap: '#d3c7b2', capDk: '#ad9f88', frame: '#2b2a36', mull: '#34333f',
    wall0: '#9a5d4d', wallDk0: '#79463b', wall1: '#c4ad88', wallDk1: '#a08a69', wall2: '#7e958d', wallDk2: '#627870',
    roof0: '#605665', roofDk0: '#4a4251', saw0: '#7e7383',
    roof1: '#83635a', roofDk1: '#654b44', saw1: '#957468',
    roof2: '#748779', roofDk2: '#5b6b60', saw2: '#8b9f90',
    metal: '#8f8d9c', ac: '#a7a4b3', acDk: '#6f6c7e', fan: '#393845', vent: '#9b98a8',
    wood: '#8a6449', woodDk: '#5f4434', solar: '#2e3b5e', leaf: '#4f7a5f',
    door: '#4a4d63', slat: '#393c51', trim: '#c9bca6', bumper: '#26252f',
    awning: '#9a6466', awningLt: '#d6c8b3', lampHead: '#ffd9a8', bollard: '#d3c7b2',
    truck: '#e2d8c6', truckBox: '#7d9caa', truckDk: '#5d7884', logo: '#efe6d6', axo: '#e8a3a8', axoDk: '#c97f88', ink: '#3a2f38',
    tire: '#22222c', hub: '#cfc6b6', glassDk: '#151827', headlight: '#ffe2b0', tail: '#ff5a4a',
  },
  day: {
    plinth: '#c9c0b0', plinthDk: '#ada392', cap: '#f4ede0', capDk: '#dad0bd', frame: '#4f4d5c', mull: '#5d5b69',
    wall0: '#c27a62', wallDk0: '#a15e4b', wall1: '#ead6b0', wallDk1: '#cdb48b', wall2: '#9db8ae', wallDk2: '#7f998f',
    roof0: '#8f8591', roofDk0: '#766c78', saw0: '#aca2ad',
    roof1: '#b39184', roofDk1: '#957366', saw1: '#c29f91',
    roof2: '#a3b8a6', roofDk2: '#869b89', saw2: '#b7c9b8',
    metal: '#b9bccb', ac: '#dfe0e7', acDk: '#a6a8b6', fan: '#6a6a78', vent: '#cdcfd9',
    wood: '#b3875f', woodDk: '#87654a', solar: '#3f5684', leaf: '#76a77a',
    door: '#6a7390', slat: '#59617d', trim: '#e9dfcd', bumper: '#3a3946',
    awning: '#c47d7a', awningLt: '#f5ede0', lampHead: '#f4ead8', bollard: '#f4ede0',
    truck: '#f6f0e4', truckBox: '#93b6c4', truckDk: '#759aa8', logo: '#fbf6ea', axo: '#f2a8ae', axoDk: '#d98d96', ink: '#4a3c46',
    tire: '#2c2c36', hub: '#e6e0d4', glassDk: '#33384a', headlight: '#fff6e0', tail: '#e0574a',
  },
};
let THEME = 'night';
const P = (role) => PAL[THEME][role] ?? role;

function mulberry(seed) {
  return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const TM = (x, y, z, sx = 1, sy = 1, sz = 1, ry = 0, rx = 0, rz = 0) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz));
const TAU = Math.PI * 2;
// the same, but yaw applied last: tilt a part in its own frame, then turn it to face its wall
const TMY = (x, y, z, sx = 1, sy = 1, sz = 1, ry = 0, rx = 0, rz = 0) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')), new THREE.Vector3(sx, sy, sz));

// ---------- geometry helpers ----------
const geoCache = new Map();
// A box with rounded edges and corners (radius r), centred on the origin. Cached by size.
function rbox(w, h, d, r = 0.04, seg = 1) {
  const key = `rb${w.toFixed(3)},${h.toFixed(3)},${d.toFixed(3)},${r.toFixed(3)},${seg}`;
  if (geoCache.has(key)) return geoCache.get(key);
  r = Math.max(0.0005, Math.min(r, w / 2 - 1e-4, h / 2 - 1e-4, d / 2 - 1e-4));
  const n = seg * 2 + 1, g = new THREE.BoxGeometry(1, 1, 1, n, n, n), Pa = g.attributes.position, Na = g.attributes.normal, hs = 0.5 / n;
  const v = new THREE.Vector3(), q = new THREE.Vector3();
  for (let i = 0; i < Pa.count; i++) {
    v.fromBufferAttribute(Pa, i);
    q.set(v.x - Math.sign(v.x) * hs, v.y - Math.sign(v.y) * hs, v.z - Math.sign(v.z) * hs).normalize();
    Pa.setXYZ(i, Math.sign(v.x) * (w / 2 - r) + q.x * r, Math.sign(v.y) * (h / 2 - r) + q.y * r, Math.sign(v.z) * (d / 2 - r) + q.z * r);
    Na.setXYZ(i, q.x, q.y, q.z);
  }
  g.deleteAttribute('uv');
  geoCache.set(key, g);
  return g;
}
// A flat rounded-rectangle slab (w along x, d along z, h tall, base at y = 0) with a soft bevelled edge.
function slab(w, d, h, r = 0.2, b = 0.02) {
  const key = `sl${w.toFixed(3)},${d.toFixed(3)},${h.toFixed(3)},${r},${b}`;
  if (geoCache.has(key)) return geoCache.get(key);
  b = Math.min(b, h / 2.2);
  const iw = w / 2 - b, id = d / 2 - b, rr = Math.max(0.01, Math.min(r - b, iw - 0.001, id - 0.001));
  const s = new THREE.Shape();
  s.moveTo(-iw + rr, -id); s.lineTo(iw - rr, -id); s.quadraticCurveTo(iw, -id, iw, -id + rr); s.lineTo(iw, id - rr); s.quadraticCurveTo(iw, id, iw - rr, id);
  s.lineTo(-iw + rr, id); s.quadraticCurveTo(-iw, id, -iw, id - rr); s.lineTo(-iw, -id + rr); s.quadraticCurveTo(-iw, -id, -iw + rr, -id);
  const g = new THREE.ExtrudeGeometry(s, { depth: Math.max(0.001, h - 2 * b), bevelEnabled: true, bevelThickness: b, bevelSize: b, bevelSegments: 2, curveSegments: 5 });
  g.rotateX(-Math.PI / 2);
  g.translate(0, b, 0);
  g.deleteAttribute('uv');
  geoCache.set(key, g);
  return g;
}
// A triangular prism along x (one sawtooth): rises from y = 0 at z = -d/2 to y = h at z = +d/2, with a soft bevel.
function tooth(L, d, h) {
  const key = `th${L},${d},${h}`;
  if (geoCache.has(key)) return geoCache.get(key);
  const b = 0.03, s = new THREE.Shape();
  s.moveTo(d / 2 - b, b); s.lineTo(-d / 2 + b, b); s.lineTo(-d / 2 + b, h - b * 2.4); s.lineTo(d / 2 - b, b);
  const g = new THREE.ExtrudeGeometry(s, { depth: L - 2 * b, bevelEnabled: true, bevelThickness: b, bevelSize: b, bevelSegments: 1 });
  g.translate(0, 0, -(L - 2 * b) / 2);
  g.rotateY(Math.PI / 2);
  g.deleteAttribute('uv');
  geoCache.set(key, g);
  return g;
}
const BOX = new THREE.BoxGeometry(1, 1, 1);
const CYL = new THREE.CylinderGeometry(1, 1, 1, 14), CYL8 = new THREE.CylinderGeometry(1, 1, 1, 8), CYL20 = new THREE.CylinderGeometry(1, 1, 1, 20);
const CONE = new THREE.ConeGeometry(1, 1, 20), BALL = new THREE.SphereGeometry(1, 12, 8), BALL_S = new THREE.SphereGeometry(1, 8, 5);
const DOME = new THREE.SphereGeometry(1, 14, 6, 0, TAU, 0, Math.PI / 2);
const ARCH = new THREE.TorusGeometry(1, 0.11, 3, 8, Math.PI); // upper half ring in the xy plane, radius 1
const RING = new THREE.TorusGeometry(1, 0.2, 4, 10);
const HALFCYL = new THREE.CylinderGeometry(1, 1, 1, 24, 1, false, 0, Math.PI);
const HALFTUBE = new THREE.CylinderGeometry(1, 1, 1, 24, 1, true, 0, Math.PI);
const HALFDISC = new THREE.CircleGeometry(1, 14, 0, Math.PI);

// ---------- the kit: parts collected per material, merged into one vertex-coloured geometry each ----------
// part: { geo, m (Matrix4), role (PAL key or '#hex'), glow (self-lit), pat (0 plain, 1 brick, 2 siding ribs across
// the face, 3 corrugation along world x), ao (function (x, y, z) -> multiplier, false = none, default = kit AO) }
function mergeKit(list, aoFn) {
  let n = 0;
  const gs = list.map((p) => { const g = p.geo.index ? p.geo.toNonIndexed() : p.geo.clone(); g.applyMatrix4(p.m); n += g.attributes.position.count; return [g, p]; });
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), col = new Float32Array(n * 3), glo = new Float32Array(n), pat = new Float32Array(n), ao = new Float32Array(n);
  const ranges = [];
  let o = 0;
  for (const [g, p] of gs) {
    const c = g.attributes.position.count, pa = g.attributes.position.array;
    pos.set(pa, o * 3); nor.set(g.attributes.normal.array, o * 3);
    if (p.glow) glo.fill(p.glow, o, o + c);
    if (p.pat) pat.fill(p.pat, o, o + c);
    const ga = g.attributes.ao, fn = p.ao === false ? null : p.ao || aoFn;
    for (let i = 0; i < c; i++) ao[o + i] = ga ? ga.array[i] : fn ? fn(pa[i * 3], pa[i * 3 + 1], pa[i * 3 + 2]) : 1;
    const last = ranges[ranges.length - 1];
    if (last && last.role === p.role && last.start + last.count === o) last.count += c; else ranges.push({ role: p.role, start: o, count: c });
    o += c;
    g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  out.setAttribute('aGlow', new THREE.BufferAttribute(glo, 1));
  out.setAttribute('aPat', new THREE.BufferAttribute(pat, 1));
  out.userData.ranges = ranges;
  out.userData.ao = ao;
  paintRoles(out);
  out.computeBoundingSphere();
  return out;
}
const tmpC = new THREE.Color();
function paintRoles(geo) {
  const a = geo.attributes.color.array, ao = geo.userData.ao;
  for (const r of geo.userData.ranges) {
    tmpC.set(P(r.role));
    for (let i = r.start; i < r.start + r.count; i++) { const k = ao ? ao[i] : 1; a[i * 3] = tmpC.r * k; a[i * 3 + 1] = tmpC.g * k; a[i * 3 + 2] = tmpC.b * k; }
  }
  geo.attributes.color.needsUpdate = true;
}

// ---------- shader: self-lit parts and the procedural surface patterns ----------
const U = { uGlowI: { value: 1 } };
function shellMat(mat, { glow = true, pattern = true } = {}) {
  mat.customProgramCacheKey = () => `shell${+glow}${+pattern}`;
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    let v = sh.vertexShader, f = sh.fragmentShader;
    v = v.replace('#include <common>', `#include <common>
attribute float aGlow; varying float vGlow;
${pattern ? 'attribute float aPat; varying float vPat; varying vec3 vSW; varying vec3 vSN;' : ''}`);
    v = v.replace('#include <project_vertex>', `#include <project_vertex>
  vGlow = aGlow;
  ${pattern ? 'vPat = aPat; vSW = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz; vSN = mat3( modelMatrix ) * objectNormal;' : ''}`);
    f = f.replace('#include <common>', `#include <common>
varying float vGlow; uniform float uGlowI;
${pattern ? 'varying float vPat; varying vec3 vSW; varying vec3 vSN;' : ''}`);
    if (pattern) f = f.replace('#include <color_fragment>', `#include <color_fragment>
  if ( vPat > 0.5 ) {
    vec3 sn = normalize( vSN );
    vec2 st = abs( sn.y ) > 0.75 ? vec2( 1.0, 0.0 ) : normalize( vec2( -sn.z, sn.x ) + 1e-5 );
    float su = vPat > 2.5 ? vSW.x : dot( vSW.xz, st );
    if ( vPat < 1.5 ) {
      // brick: running bond, light mortar, a little tone per brick; gone once a course is under ~3 px
      vec2 g = vec2( su / 0.16, ( vSW.y - 0.012 ) / 0.054 );
      float row = floor( g.y );
      g.x += 0.5 * mod( row, 2.0 );
      vec2 fw = max( fwidth( g ), vec2( 1e-4 ) ), fr = fract( g );
      float mx = 1.0 - smoothstep( 0.035, 0.035 + fw.x * 1.5, min( fr.x, 1.0 - fr.x ) );
      float my = 1.0 - smoothstep( 0.08, 0.08 + fw.y * 1.5, min( fr.y, 1.0 - fr.y ) );
      float fade = 1.0 - smoothstep( 0.12, 0.3, max( fw.x, fw.y ) );
      float h = fract( sin( dot( floor( g ), vec2( 127.1, 311.7 ) ) ) * 43758.5453 );
      vec3 bc = diffuseColor.rgb * ( 0.9 + 0.2 * h );
      bc = mix( bc, diffuseColor.rgb * 1.22 + 0.025, max( mx, my ) * 0.6 );
      diffuseColor.rgb = mix( diffuseColor.rgb, bc, fade );
    } else if ( vPat > 3.5 ) {
      // roof membrane: rolls 0.9 m wide along x, a slightly different tone per roll, soft seams
      float r = vSW.z / 0.9, fw = max( fwidth( r ), 1e-4 ), fr = fract( r );
      float h = fract( sin( floor( r ) * 91.7 + 3.1 ) * 43758.5453 );
      float seam = 1.0 - smoothstep( 0.012, 0.012 + fw * 1.5, min( fr, 1.0 - fr ) );
      float fade = 1.0 - smoothstep( 0.06, 0.2, fw );
      diffuseColor.rgb *= ( 0.955 + 0.07 * h ) * mix( 1.0, 0.86, seam * fade );
    } else {
      // painted siding (2) or corrugated metal (3): soft rounded ribs
      float r = su / ( vPat > 2.5 ? 0.085 : 0.12 );
      float fw = max( fwidth( r ), 1e-4 );
      float s = 0.5 + 0.5 * cos( r * 6.2832 );
      float fade = 1.0 - smoothstep( 0.12, 0.3, fw );
      diffuseColor.rgb *= mix( 1.0, 0.86 + 0.22 * s, fade );
    }
  }`);
    if (glow) f = f.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
  totalEmissiveRadiance += vColor.rgb * vGlow * uGlowI;`);
    sh.vertexShader = v; sh.fragmentShader = f;
  };
  return mat;
}

// ---------- sign texture: "FACTORY n" board and the painted roof numeral, one canvas per building ----------
const SIGN_W = 1024, SIGN_H = 512, BOARD_H = 168;
function drawSign(c, n) {
  const g = c.getContext('2d');
  g.clearRect(0, 0, SIGN_W, SIGN_H);
  const font = '"Inter Variable", Inter, "Segoe UI", system-ui, sans-serif';
  // board: rounded dark plum panel, cream inset rule, letter-spaced cream capitals
  const rr = (x, y, w, h, r) => { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); };
  g.fillStyle = '#2f2c3a'; rr(4, 4, SIGN_W - 8, BOARD_H - 8, 34); g.fill();
  g.strokeStyle = 'rgba(236,226,207,0.55)'; g.lineWidth = 5; rr(20, 20, SIGN_W - 40, BOARD_H - 40, 22); g.stroke();
  g.fillStyle = '#ece2cf';
  g.font = `800 98px ${font}`;
  g.textAlign = 'center'; g.textBaseline = 'middle';
  if ('letterSpacing' in g) g.letterSpacing = '14px';
  g.shadowColor = 'rgba(236,226,207,0.35)'; g.shadowBlur = 6;
  g.fillText(`FACTORY ${n}`, SIGN_W / 2 + 7, BOARD_H / 2 + 4);
  g.shadowBlur = 0;
  if ('letterSpacing' in g) g.letterSpacing = '0px';
  // roof numeral: big painted stencil digit with soft edges and two stencil bridges, in the left half below the board
  const cx = 256, cy = BOARD_H + (SIGN_H - BOARD_H) / 2;
  g.save();
  g.filter = 'blur(2px)';
  g.fillStyle = 'rgba(236,226,207,0.82)';
  g.font = `900 300px ${font}`;
  g.fillText(String(n), cx, cy + 14);
  g.restore();
  g.save();
  g.globalCompositeOperation = 'destination-out';
  g.filter = 'blur(1.5px)';
  g.fillStyle = '#000';
  g.fillRect(cx - 160, cy - 64, 320, 14); g.fillRect(cx - 160, cy + 52, 320, 14);
  g.restore();
  // a painted ring around it
  g.save(); g.filter = 'blur(1.5px)'; g.strokeStyle = 'rgba(236,226,207,0.5)'; g.lineWidth = 9; g.beginPath(); g.arc(cx, cy, 158, 0, TAU); g.stroke(); g.restore();
}
function signTexture(n) {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = SIGN_W; c.height = SIGN_H;
  drawSign(c, n);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  // the canvas may have drawn with a fallback font: redraw once the UI font is ready
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { drawSign(c, n); t.needsUpdate = true; });
  return t;
}
let poolTex = null;
function poolTexture() {
  if (poolTex || typeof document === 'undefined') return poolTex;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d'), gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.3, 'rgba(255,255,255,0.55)'); gr.addColorStop(0.65, 'rgba(255,255,255,0.15)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  poolTex = new THREE.CanvasTexture(c);
  poolTex.colorSpace = THREE.SRGBColorSpace;
  return poolTex;
}

// ---------- building geometry ----------
const SHELL_H = 1.8; // wall height above the plinth
const shellGeos = [];

function shellGeometry(d, variant) {
  if (shellGeos[variant]) return shellGeos[variant];
  const hw = d.w / 2, hd = d.d / 2, y0 = 0.035, top = y0 + SHELL_H, rt = top + 0.05; // rt: roof deck level
  const wall = `wall${variant}`, wallDk = `wallDk${variant}`, roof = `roof${variant}`, roofDk = `roofDk${variant}`, saw = `saw${variant}`;
  const wallPat = variant === 0 ? 1 : variant === 2 ? 2 : 0;
  const body = [], metal = [], wins = [], signQ = [], pools = [];
  const add = (geo, m, role, o = {}) => (o.metal ? metal : body).push({ geo, m, role, glow: o.glow || 0, pat: o.pat || 0, ao: o.ao });
  // B: a box centred at (x, y, z); rounded when big enough to show it
  const B = (x, y, z, w, h, dd, role, r = 0.03, o = {}) => add(Math.min(w, h, dd) < 0.07 || r <= 0.012 ? BOX : rbox(w, h, dd, r, o.seg || 1), Math.min(w, h, dd) < 0.07 || r <= 0.012 ? TM(x, y, z, w, h, dd, o.ry || 0) : TM(x, y, z, 1, 1, 1, o.ry || 0), role, o);
  const flat = { ao: false };
  // kit AO: walls darken toward the ground; anything standing on the roof darkens where it meets the deck
  const ix = hw - 0.22, iz = hd - 0.22; // inside of the parapet
  const aoFn = (x, y, z) => (y < rt - 0.03 ? 0.74 + 0.26 * smooth(0.0, 0.75, y) : Math.abs(x) < ix - 0.02 && Math.abs(z) < iz - 0.02 ? 0.62 + 0.38 * smooth(rt, rt + 0.32, y) : 1);

  // ----- plinth, walls, courses, cornice, parapet -----
  add(slab(d.w + 0.54, d.d + 0.54, y0 + 0.05, 0.3, 0.02), TM(0, -0.03, 0), 'plinth', flat);
  B(0, y0 + SHELL_H / 2, 0, d.w, SHELL_H, d.d, wall, 0.05, { pat: wallPat });
  B(0, y0 + 0.16, 0, d.w + 0.06, 0.32, d.d + 0.06, variant === 1 ? 'plinthDk' : wallDk, 0.03, { pat: variant === 0 ? 1 : 0 }); // darker plinth band
  B(0, y0 + 0.36, 0, d.w + 0.1, 0.06, d.d + 0.1, 'cap', 0.025); // cream string course
  B(0, top - 0.07, 0, d.w + 0.12, 0.08, d.d + 0.12, 'capDk', 0.03); // cornice: two soft steps
  B(0, top - 0.03, 0, d.w + 0.2, 0.1, d.d + 0.2, 'cap', 0.045, { seg: 2 }); // top face stays 3 cm under the deck
  // gutter lip along the eaves and a downpipe at each corner
  for (const s of [-1, 1]) {
    add(CYL8, TM(0, top - 0.02, s * (hd + 0.13), 0.035, d.w + 0.2, 0.035, 0, 0, Math.PI / 2), 'capDk');
    add(CYL8, TM(s * (hw + 0.13), top - 0.02, 0, 0.035, d.d + 0.2, 0.035, 0, Math.PI / 2), 'capDk');
  }
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    add(CYL8, TM(sx * (hw + 0.13), y0 + SHELL_H / 2, sz * (hd - 0.32), 0.03, SHELL_H, 0.03), 'frame');
    B(sx * hw, y0 + SHELL_H / 2, sz * hd, 0.3, SHELL_H + 0.01, 0.3, variant === 1 ? 'capDk' : wallDk, 0.07, { pat: wallPat === 1 ? 1 : 0 }); // corner piers
  }
  // parapet: wall-coloured upstand with a rounded, bevelled cream cap
  const ph = 0.24;
  for (const s of [-1, 1]) {
    B(0, top + ph / 2, s * (hd - 0.11), d.w + 0.02, ph, 0.22, wallDk, 0.04, { pat: wallPat === 1 ? 1 : 0 });
    B(s * (hw - 0.11), top + ph / 2, 0, 0.22, ph, d.d + 0.02, wallDk, 0.04, { pat: wallPat === 1 ? 1 : 0 });
    B(0, top + ph + 0.03, s * (hd - 0.11), d.w + 0.1, 0.08, 0.32, 'cap', 0.038, { seg: 2 });
    B(s * (hw - 0.11), top + ph + 0.03, 0, 0.32, 0.08, d.d + 0.1, 'cap', 0.038, { seg: 2 });
  }
  // the roof deck, with soft contact shadow all round inside the parapet
  // the roof deck is a grid laid at the end, with soft contact shadows baked into it from every occluder (no
  // overlapping decals: the post stack's depth buffer is too coarse for coplanar layers at block distance)
  const occ = [];

  // ----- facade: windows in a 1.2 m rhythm, pilasters between them -----
  // wall frames: along = x on S/N, z on E/W; out = distance in front of the wall face
  const WALLS = {
    S: { L: d.w, pos: (a, y, o) => [a, y, hd + o], ry: 0 },
    N: { L: d.w, pos: (a, y, o) => [a, y, -hd - o], ry: Math.PI },
    E: { L: d.d, pos: (a, y, o) => [hw + o, y, a], ry: Math.PI / 2 },
    W: { L: d.d, pos: (a, y, o) => [-hw - o, y, a], ry: -Math.PI / 2 },
  };
  const dz = (d.dock[0] + d.dock[1]) / 2, dw = d.dock[1] - d.dock[0];
  const lz = (d.door[0] + d.door[1]) / 2, lw = d.door[1] - d.door[0];
  const blocked = (side, a, half) => (side === 'E' && Math.abs(a - dz) < dw / 2 + half + 0.2) || (side === 'W' && Math.abs(a - lz) < lw / 2 + half + 0.3);
  // glass: a convex polygon on a wall (pts in (along, y)), fan-triangulated into the windows mesh
  const glassWall = (side, pts, o, kind = 0) => {
    const Wl = WALLS[side], ys = pts.map((p) => p[1]), ya = Math.min(...ys), yb = Math.max(...ys);
    const tris = [];
    for (let i = 1; i < pts.length - 1; i++) for (const p of [pts[0], pts[i], pts[i + 1]]) tris.push([...Wl.pos(p[0], p[1], o), (p[1] - ya) / (yb - ya)]);
    wins.push({ tris, kind });
  };
  // glass on any plane: quad corners [x, y, z], gy = 0 at the first two, 1 at the last two
  const glassQuad = (q, kind = 1) => wins.push({ tris: [0, 1, 2, 0, 2, 3].map((k) => [...q[k], k >= 2 ? 1 : 0]), kind });
  const part = (side, a, y, o, geo, sx, sy, sz, role, opt = {}) => { const Wl = WALLS[side], p = Wl.pos(a, y, o); add(geo, TMY(p[0], p[1], p[2], sx, sy, sz, Wl.ry + (opt.ry || 0), opt.rx || 0, opt.rz || 0), role, opt); };
  const wbox = (side, a, y, o, w, h, dd, role, r = 0.02, opt = {}) => { const Wl = WALLS[side], p = Wl.pos(a, y, o); B(p[0], p[1], p[2], w, h, dd, role, r, { ...opt, ry: Wl.ry }); };

  const ySill = y0 + 0.46;
  const window0 = (side, a) => { // arched brick-factory window: tall sash, round head, cream keystone and sill
    const w = 0.6, yb = ySill + 0.04, yt = y0 + 1.22, r = w / 2, pts = [[a - r, yb], [a + r, yb], [a + r, yt]];
    for (let k = 1; k < 8; k++) { const t = (k / 8) * Math.PI; pts.push([a + Math.cos(t) * r, yt + Math.sin(t) * r]); }
    pts.push([a - r, yt]);
    glassWall(side, pts, 0.012);
    wbox(side, a, (yb + yt + r) / 2, 0.02, 0.035, yt + r - yb, 0.03, 'mull', 0);
    for (const y of [yb + 0.27, yt]) wbox(side, a, y, 0.02, w, 0.03, 0.03, 'mull', 0);
    part(side, a, yt, 0.012, ARCH, r + 0.035, r + 0.035, 0.32, 'cap');
    wbox(side, a, yt + r + 0.04, 0.03, 0.1, 0.1, 0.05, 'cap', 0); // keystone
    wbox(side, a, ySill, 0.04, w + 0.14, 0.05, 0.1, 'cap', 0);
  };
  const window1 = (side, a) => { // steel factory window: wide, 3 x 4 panes, cream surround
    const w = 0.82, yb = ySill + 0.04, yt = y0 + 1.52;
    wbox(side, a, (yb + yt) / 2, 0.01, w + 0.1, yt - yb + 0.1, 0.03, 'cap', 0.012);
    glassWall(side, [[a - w / 2, yb], [a + w / 2, yb], [a + w / 2, yt], [a - w / 2, yt]], 0.03);
    for (const k of [-1, 1]) wbox(side, a + (k * w) / 6, (yb + yt) / 2, 0.037, 0.025, yt - yb, 0.02, 'mull', 0);
    for (let k = 1; k < 4; k++) wbox(side, a, yb + ((yt - yb) * k) / 4, 0.037, w, 0.025, 0.02, 'mull', 0);
    wbox(side, a, ySill, 0.04, w + 0.18, 0.05, 0.1, 'capDk', 0);
  };
  const window2 = (side, a) => { // tall window with a cross bar and a porthole vent above
    const w = 0.48, yb = ySill + 0.04, yt = y0 + 1.3;
    glassWall(side, [[a - w / 2, yb], [a + w / 2, yb], [a + w / 2, yt], [a - w / 2, yt]], 0.012);
    wbox(side, a, (yb + yt) / 2, 0.02, 0.03, yt - yb, 0.03, 'mull', 0);
    wbox(side, a, yb + (yt - yb) * 0.55, 0.02, w, 0.03, 0.03, 'mull', 0);
    for (const k of [-1, 1]) wbox(side, a + (k * (w + 0.06)) / 2, (yb + yt) / 2, 0.02, 0.06, yt - yb + 0.06, 0.04, 'cap', 0);
    wbox(side, a, yt + 0.03, 0.02, w + 0.12, 0.06, 0.04, 'cap', 0);
    wbox(side, a, ySill, 0.04, w + 0.14, 0.05, 0.1, 'cap', 0);
    // porthole: cream ring, dark louvred vent
    part(side, a, y0 + 1.55, 0.015, RING, 0.11, 0.11, 0.15, 'cap');
    part(side, a, y0 + 1.55, 0.006, CYL8, 0.1, 0.02, 0.1, 'frame', { rx: Math.PI / 2 });
    for (const k of [-1, 0, 1]) wbox(side, a, y0 + 1.55 + k * 0.045, 0.02, 0.15, 0.015, 0.02, 'mull', 0);
  };
  const windowFn = [window0, window1, window2][variant];
  const pilaster = (side, a) => wbox(side, a, y0 + (SHELL_H + 0.3) / 2, 0.03, 0.17, SHELL_H - 0.3, 0.08, wallDk, 0, { pat: wallPat === 1 ? 1 : 0 });
  for (const side of ['S', 'N', 'E', 'W']) {
    const L = WALLS[side].L, n = Math.floor((L - 0.9) / 1.2), half = variant === 1 ? 0.46 : 0.34;
    for (let k = 0; k < n; k++) {
      const a = (k - (n - 1) / 2) * 1.2;
      if (!blocked(side, a, half)) windowFn(side, a);
      if (k < n - 1 && !blocked(side, a + 0.6, 0.1)) pilaster(side, a + 0.6);
    }
  }

  // ----- roof kit -----
  const ringAt = (x, z, w, dd, dark = 0.55, band = 0.32) => occ.push([x - w / 2, x + w / 2, z - dd / 2, z + dd / 2, Math.max(band, 0.3), dark]);
  const ac = (x, z, ry = 0) => {
    ringAt(x, z, ry ? 0.5 : 0.7, ry ? 0.7 : 0.5);
    add(rbox(0.7, 0.05, 0.54, 0.02, 1), TM(x, rt + 0.025, z, 1, 1, 1, ry), 'acDk', { metal: true });
    add(rbox(0.64, 0.34, 0.48, 0.07, 2), TM(x, rt + 0.22, z, 1, 1, 1, ry), 'ac', { metal: true });
    add(CYL, TM(x + (ry ? 0 : 0.12), rt + 0.39, z + (ry ? 0.12 : 0), 0.15, 0.025, 0.15), 'fan', { metal: true });
    add(BOX, TM(x + (ry ? 0 : 0.12), rt + 0.405, z + (ry ? 0.12 : 0), 0.3, 0.012, 0.025), 'acDk', { metal: true });
    for (const k of [-1, 0, 1]) add(BOX, TM(x - (ry ? 0 : 0.2) + (ry ? k * 0.08 : 0), rt + 0.22, z + (ry ? -0.25 : 0) + (ry ? 0 : k * 0.08), ry ? 0.03 : 0.012, 0.22, ry ? 0.012 : 0.03), 'acDk', { metal: true });
  };
  const vent = (x, z, s = 1) => { // mushroom vent
    ringAt(x, z, 0.22 * s, 0.22 * s, 0.6, 0.2);
    add(CYL, TM(x, rt + 0.14 * s, z, 0.07 * s, 0.28 * s, 0.07 * s), 'vent', { metal: true });
    add(DOME, TM(x, rt + 0.27 * s, z, 0.15 * s, 0.1 * s, 0.15 * s), 'vent', { metal: true });
    add(CYL, TM(x, rt + 0.27 * s, z, 0.15 * s, 0.02, 0.15 * s), 'acDk', { metal: true });
  };
  const hatch = (x, z) => {
    ringAt(x, z, 0.7, 0.7);
    B(x, rt + 0.08, z, 0.7, 0.16, 0.7, 'capDk', 0.04, { seg: 2 });
    B(x, rt + 0.18, z, 0.62, 0.05, 0.62, 'metal', 0.02, { metal: true });
    B(x, rt + 0.215, z + 0.22, 0.3, 0.025, 0.04, 'acDk', 0.01, { metal: true });
  };
  const numeral = (x, z) => signQ.push({ kind: 'num', x, z });
  const board = (x) => { // FACTORY n board on two posts behind the south parapet, tipped back a little
    const z = hd - 0.3, y = top + ph + 0.62, tilt = -0.25, w = 5.0, h = 0.82;
    for (const k of [-1, 1]) B(x + k * (w / 2 - 0.6), top + ph + 0.25, z - 0.08, 0.06, 0.6, 0.06, 'frame', 0);
    add(rbox(w + 0.08, h + 0.08, 0.06, 0.03, 1), TM(x, y, z - 0.035, 1, 1, 1, 0, tilt), 'frame');
    signQ.push({ kind: 'board', x, y, z, w, h, tilt });
  };
  const mast = (x, z) => {
    ringAt(x, z, 0.22, 0.22);
    add(CYL, TM(x, rt + 0.06, z, 0.09, 0.12, 0.09), 'frame');
    add(CYL8, TM(x, rt + 0.5, z, 0.018, 0.9, 0.018), 'metal', { metal: true });
    add(CYL, TM(x, rt + 0.92, z, 0.07, 0.05, 0.07), 'frame'); // collar under the globe
    add(DOME, TM(x, rt + 1.1, z, 0.12, 0.08, 0.12), 'frame'); // cap over the globe
    add(BALL, TM(x, rt + 1.19, z, 0.025, 0.025, 0.025), 'frame');
    for (let k = 0; k < 4; k++) { const t = (k / 4) * TAU + 0.4; add(BOX, TM(x + Math.cos(t) * 0.118, rt + 1.02, z + Math.sin(t) * 0.118, 0.012, 0.17, 0.012), 'frame'); }
    return [x, rt + 1.02, z];
  };

  let mastAt;
  if (variant === 0) {
    // ----- building 1: four sawtooth rows, a tall round brick chimney -----
    const L = 13.0, xc = 1.95, td = 1.85, th = 0.66;
    for (const zc of [-3.95, -1.9, 0.15, 2.2]) {
      ringAt(xc, zc, L, td, 0.55, 0.36);
      add(tooth(L, td, th), TM(xc, rt, zc), saw, { pat: 3 });
      const zs = zc + td / 2 + 0.012;
      glassQuad([[xc - L / 2 + 0.12, rt + 0.07, zs], [xc + L / 2 - 0.12, rt + 0.07, zs], [xc + L / 2 - 0.12, rt + th - 0.1, zs], [xc - L / 2 + 0.12, rt + th - 0.1, zs]]);
      for (let k = 1; k < 13; k++) B(xc - L / 2 + (k * L) / 13, rt + th / 2 - 0.02, zs, 0.035, th - 0.1, 0.03, 'mull', 0);
      B(xc, rt + th / 2 - 0.02, zs, L - 0.2, 0.025, 0.03, 'mull', 0);
      B(xc, rt + 0.05, zs + 0.01, L, 0.07, 0.06, 'cap', 0.02);
      add(CYL8, TM(xc, rt + th - 0.04, zc + td / 2 - 0.02, 0.05, L + 0.02, 0.05, 0, 0, Math.PI / 2), 'cap'); // rounded ridge cap
    }
    // chimney: square brick base, round tapering shaft, cream band near the top, dark crown
    const cx = -7.3, cz = -3.7, ch = 4.6;
    ringAt(cx, cz, 1.0, 1.0, 0.5, 0.45);
    B(cx, rt + 0.3, cz, 1.0, 0.6, 1.0, wallDk, 0.06, { pat: 1 });
    B(cx, rt + 0.62, cz, 1.08, 0.08, 1.08, 'cap', 0.03);
    add(new THREE.CylinderGeometry(0.3, 0.4, ch, 18, 4), TM(cx, rt + 0.6 + ch / 2, cz), wall, { pat: 1 });
    add(CYL20, TM(cx, rt + 0.6 + ch * 0.84, cz, 0.35, 0.2, 0.35), 'cap');
    add(CYL20, TM(cx, rt + 0.6 + ch * 0.76, cz, 0.34, 0.06, 0.34), 'capDk');
    add(CYL20, TM(cx, rt + 0.6 + ch + 0.09, cz, 0.37, 0.18, 0.37), wallDk);
    add(CYL20, TM(cx, rt + 0.6 + ch + 0.18, cz, 0.27, 0.01, 0.27), 'frame');
    numeral(-6.7, 0.7);
    hatch(-7.2, 3.6);
    for (const x of [-2.4, 5.8]) ac(x, 4.25);
    for (const x of [0.4, 3.3, 8.0]) vent(x, 4.3);
    vent(-5.4, -4.4, 1.2);
    board(2.0);
    mastAt = mast(-hw + 0.9, -hd + 0.9);
  } else if (variant === 1) {
    // ----- building 2: a raised monitor roof down the middle, a timber water tower on stilts -----
    const L = 12.4, xc = -1.4, mz = -0.7, mw = 2.4, mh = 0.62;
    ringAt(xc, mz, L, mw, 0.5, 0.4);
    B(xc, rt + mh / 2, mz, L, mh, mw, 'wall1', 0.05);
    for (const s of [-1, 1]) {
      const zs = mz + s * (mw / 2 + 0.012);
      glassQuad([[xc - L / 2 + 0.2, rt + 0.1, zs], [xc + L / 2 - 0.2, rt + 0.1, zs], [xc + L / 2 - 0.2, rt + mh - 0.1, zs], [xc - L / 2 + 0.2, rt + mh - 0.1, zs]]);
      for (let k = 1; k < 16; k++) B(xc - L / 2 + (k * L) / 16, rt + mh / 2, zs, 0.035, mh - 0.16, 0.03, 'mull', 0);
      B(xc, rt + 0.08, zs + s * 0.02, L - 0.1, 0.05, 0.06, 'cap', 0.02);
    }
    // its roof: two soft slopes with an overhang and a rounded ridge
    add(tooth(L + 0.3, mw / 2 + 0.18, 0.36), TM(xc, rt + mh, mz - mw / 4 - 0.04), saw);
    add(tooth(L + 0.3, mw / 2 + 0.18, 0.36), TM(xc, rt + mh, mz + mw / 4 + 0.04, 1, 1, 1, Math.PI), saw);
    add(CYL8, TM(xc, rt + mh + 0.33, mz, 0.06, L + 0.34, 0.06, 0, 0, Math.PI / 2), 'cap');
    B(xc, rt + mh + 0.01, mz, L + 0.34, 0.05, mw + 0.42, roofDk, 0.02);
    // water tower: four timber legs with braces, a platform, a slatted tank with hoops, a conical cap
    const tx = 6.3, tz = -2.6, lh = 1.7, tr = 0.66, tH = 1.05;
    ringAt(tx, tz, 1.3, 1.3, 0.5, 0.5);
    for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      add(CYL8, TM(tx + a * 0.48, rt + lh / 2, tz + b * 0.48, 0.045, lh, 0.045), 'woodDk');
      B(tx + a * 0.48, rt + 0.05, tz + b * 0.48, 0.14, 0.1, 0.14, 'capDk', 0.02);
    }
    for (const [ax, az, ry] of [[0, -0.48, 0], [0, 0.48, 0], [-0.48, 0, Math.PI / 2], [0.48, 0, Math.PI / 2]]) {
      for (const yb of [0.3, 0.95]) { add(BOX, TM(tx + ax, rt + lh * yb * 0.62 + 0.2, tz + az, 1.05, 0.035, 0.035, ry, 0, 0.7), 'woodDk'); add(BOX, TM(tx + ax, rt + lh * yb * 0.62 + 0.2, tz + az, 1.05, 0.035, 0.035, ry, 0, -0.7), 'woodDk'); }
    }
    add(CYL20, TM(tx, rt + lh + 0.03, tz, 0.72, 0.06, 0.72), 'woodDk');
    add(new THREE.CylinderGeometry(tr, tr + 0.03, tH, 22, 2), TM(tx, rt + lh + 0.06 + tH / 2, tz), 'wood', { pat: 2 });
    for (const k of [0.15, 0.5, 0.85]) add(CYL20, TM(tx, rt + lh + 0.06 + tH * k, tz, tr + 0.025, 0.03, tr + 0.025), 'frame');
    add(CONE, TM(tx, rt + lh + 0.06 + tH + 0.27, tz, tr + 0.12, 0.54, tr + 0.12), roofDk);
    add(BALL, TM(tx, rt + lh + 0.06 + tH + 0.58, tz, 0.05, 0.05, 0.05), 'cap');
    for (const k of [-1, 1]) add(BOX, TM(tx + k * 0.12, rt + (lh + tH) / 2, tz + tr + 0.05, 0.025, lh + tH, 0.025), 'frame'); // ladder
    for (let k = 1; k < 12; k++) add(BOX, TM(tx, rt + (k * (lh + tH)) / 12, tz + tr + 0.05, 0.24, 0.018, 0.018), 'frame');
    // two square roof lanterns on the south side
    for (const x of [-4.6, 0.8]) {
      ringAt(x, 3.1, 1.3, 1.3);
      B(x, rt + 0.13, 3.1, 1.3, 0.26, 1.3, 'capDk', 0.06, { seg: 2 });
      glassQuad([[x - 0.5, rt + 0.27, 3.55], [x + 0.5, rt + 0.27, 3.55], [x + 0.5, rt + 0.37, 2.65], [x - 0.5, rt + 0.37, 2.65]]);
      B(x, rt + 0.32, 3.1, 0.03, 0.03, 0.95, 'mull', 0);
    }
    for (const x of [-6.6, -3.6, -0.6, 2.4]) ac(x, -3.9);
    numeral(6.2, 1.6);
    hatch(3.7, 3.2);
    vent(-7.6, 1.6); vent(8.3, 0.2);
    board(-1.8);
    mastAt = mast(hw - 0.9, -hd + 0.9);
  } else {
    // ----- building 3: three corrugated barrel vaults, a greenhouse and a solar strip -----
    const L = 11.2, xc = -2.6, rz = 1.42, vh = 0.92;
    for (const vz of [-3.25, 0, 3.25]) {
      ringAt(xc, vz, L, rz * 2, 0.5, 0.3);
      add(HALFCYL, TM(xc, rt, vz, vh, L, rz, 0, 0, Math.PI / 2), saw, { metal: true, pat: 3 });
      for (const s of [-1, 1]) {
        add(HALFDISC, TM(xc + s * (L / 2), rt, vz, rz, vh, 1, s > 0 ? Math.PI / 2 : -Math.PI / 2), 'wall2', { pat: 2 });
        add(ARCH, TM(xc + s * (L / 2 + 0.01), rt, vz, rz + 0.02, vh + 0.02, 0.5, Math.PI / 2), 'cap');
      }
      for (let k = 0; k <= 6; k++) add(HALFTUBE, TM(xc - L / 2 + 0.15 + (k * (L - 0.3)) / 6, rt, vz, vh + 0.02, 0.06, rz + 0.02, 0, 0, Math.PI / 2), roofDk, { metal: true });
      // three short rooflights along the crest, each with a cream curb
      const cy = rt + vh + 0.042;
      for (const sx of [-3.3, 0, 3.3]) {
        glassQuad([[xc + sx - 0.9, cy, vz + 0.2], [xc + sx + 0.9, cy, vz + 0.2], [xc + sx + 0.9, cy, vz - 0.2], [xc + sx - 0.9, cy, vz - 0.2]]);
        B(xc + sx, rt + vh, vz, 1.94, 0.06, 0.5, 'cap', 0.02);
      }
    }
    // valley gutters between the vaults
    for (const vz of [-1.625, 1.625]) {
      B(xc, rt + 0.06, vz, L + 0.1, 0.1, 0.3, roofDk, 0.03, { metal: true });
    }
    // greenhouse: cream frame, pitched glass roof, glass walls
    const gx = 6.6, gz = -2.9, gw = 2.6, gd = 1.7, gh = 0.62, gr = 0.38;
    ringAt(gx, gz, gw, gd, 0.5, 0.35);
    B(gx, rt + 0.06, gz, gw + 0.08, 0.12, gd + 0.08, 'capDk', 0.03);
    const g0 = rt + 0.12, g1 = g0 + gh, x0 = gx - gw / 2, x1 = gx + gw / 2, z0 = gz - gd / 2, z1 = gz + gd / 2;
    glassQuad([[x0, g0, z1], [x1, g0, z1], [x1, g1, z1], [x0, g1, z1]], 2);
    glassQuad([[x1, g0, z1], [x1, g0, z0], [x1, g1, z0], [x1, g1, z1]], 2);
    glassQuad([[x0, g0, z0], [x0, g0, z1], [x0, g1, z1], [x0, g1, z0]], 2);
    glassQuad([[x0, g1, z1], [x1, g1, z1], [x1, g1 + gr, gz], [x0, g1 + gr, gz]], 2);
    glassQuad([[x1, g1, z0], [x0, g1, z0], [x0, g1 + gr, gz], [x1, g1 + gr, gz]], 2);
    for (let k = 0; k <= 5; k++) {
      const x = x0 + (k * gw) / 5;
      for (const z of [z0, z1]) B(x, (g0 + g1) / 2, z, 0.04, gh, 0.04, 'cap', 0);
      for (const s of [-1, 1]) add(BOX, TM(x, g1 + gr / 2, gz + (s * gd) / 4, 0.04, 0.04, Math.hypot(gd / 2, gr), 0, s * Math.atan2(gr, gd / 2)), 'cap');
    }
    for (const y of [g1]) for (const z of [z0, z1]) B(gx, y, z, gw, 0.04, 0.04, 'cap', 0);
    B(gx, g1 + gr, gz, gw + 0.04, 0.05, 0.05, 'cap', 0);
    for (const k of [-1, 1]) B(x0 + 0.01, (g0 + g1) / 2, gz + (k * gd) / 4, 0.04, gh, 0.04, 'cap', 0);
    for (let k = 0; k < 5; k++) add(BALL_S, TM(x0 + 0.3 + k * 0.5, g0 + 0.16, z1 - 0.22, 0.2, 0.16, 0.18), 'leaf'); // plants show through the glass by day
    // solar strip: tilted dark panels on low frames, facing south
    for (let k = 0; k < 4; k++) {
      const x = 5.0 + k * 0.95, z = 3.9;
      ringAt(x, z, 0.85, 0.75, 0.6, 0.2);
      add(rbox(0.86, 0.035, 0.66, 0.015, 1), TM(x, rt + 0.24, z, 1, 1, 1, 0, 0.42), 'solar', { metal: true, pat: 3 });
      add(rbox(0.9, 0.03, 0.7, 0.012, 1), TM(x, rt + 0.225, z, 1, 1, 1, 0, 0.42), 'cap');
      for (const s of [-1, 1]) add(BOX, TM(x, rt + 0.12 + s * -0.06, z + s * 0.26, 0.6, 0.24 + s * -0.12, 0.03), 'frame');
    }
    numeral(6.2, 0.6);
    hatch(4.0, 2.2);
    for (const z of [-1.3, 2.0]) vent(8.2, z);
    ac(4.6, -4.4);
    board(-2.6);
    mastAt = mast(hw - 0.9, hd - 1.2);
  }

  {
    const step = 0.3, nx = Math.ceil((2 * ix) / step), nz = Math.ceil((2 * iz) / step);
    const deck = new THREE.PlaneGeometry(2 * ix, 2 * iz, nx, nz);
    deck.rotateX(-Math.PI / 2);
    deck.translate(0, rt, 0);
    const Pa = deck.attributes.position, ao = new Float32Array(Pa.count);
    for (let i = 0; i < Pa.count; i++) {
      const x = Pa.getX(i), z = Pa.getZ(i);
      let k = 0.58 + 0.42 * smooth(0, 0.6, Math.min(ix - Math.abs(x), iz - Math.abs(z)));
      for (const [x0, x1, z0, z1, band, dark] of occ) {
        const dx = Math.max(x0 - x, 0, x - x1), dz2 = Math.max(z0 - z, 0, z - z1);
        k = Math.min(k, dark + (1 - dark) * smooth(0, band, Math.hypot(dx, dz2)));
      }
      ao[i] = k;
    }
    deck.setAttribute('ao', new THREE.BufferAttribute(ao, 1));
    deck.deleteAttribute('uv');
    add(deck, new THREE.Matrix4(), roof, { pat: 4 });
  }

  // ----- dock (east wall): roller door, canvas awning, bumpers, bollards, two lanterns with warm pools -----
  B(hw + 0.01, y0 + 0.56, dz, 0.05, 1.12, dw, 'door', 0.015);
  for (let i = 0; i < 10; i++) B(hw + 0.04, y0 + 0.08 + i * 0.105, dz, 0.025, 0.028, dw - 0.06, 'slat', 0);
  B(hw + 0.045, y0 + 0.1, dz, 0.03, 0.05, dw * 0.3, 'trim', 0); // handle
  for (const z of d.dock) B(hw + 0.03, y0 + 0.6, z, 0.12, 1.2, 0.12, 'trim', 0.03);
  B(hw + 0.03, y0 + 1.22, dz, 0.12, 0.12, dw + 0.12, 'trim', 0.03);
  for (const z of d.dock) B(hw + 0.07, y0 + 0.32, z - Math.sign(z - dz) * 0.12, 0.08, 0.16, 0.1, 'bumper', 0.02);
  const awning = (side, a, wdt, yTop, depth, drop) => { // striped canvas: 7 bands and a soft valance
    const Wl = WALLS[side], n = 7, sw = wdt / n, ang = Math.atan2(drop, depth), len = Math.hypot(drop, depth);
    for (let k = 0; k < n; k++) {
      const aa = a - wdt / 2 + sw * (k + 0.5), p = Wl.pos(aa, yTop - drop / 2, depth / 2), role = k % 2 ? 'awningLt' : 'awning';
      add(BOX, TMY(p[0], p[1], p[2], sw + 0.002, 0.03, len, Wl.ry, ang), role);
      const q = Wl.pos(aa, yTop - drop - 0.05, depth);
      add(BOX, TM(q[0], q[1], q[2], sw, 0.1, 0.035, Wl.ry), role);
    }
  };
  awning('E', dz, dw + 0.45, y0 + 1.58, 0.62, 0.24);
  const lantern = (side, a, y) => {
    const Wl = WALLS[side], p = Wl.pos(a, y, 0.09), q = Wl.pos(a, y + 0.1, 0.09), b = Wl.pos(a, y - 0.07, 0.05);
    add(BOX, TM(b[0], b[1], b[2], 0.05, 0.08, 0.05, Wl.ry), 'frame');
    add(CONE, TM(q[0], q[1], q[2], 0.07, 0.06, 0.07), 'frame');
    add(BALL_S, TM(p[0], p[1], p[2], 0.05, 0.065, 0.05), 'lampHead', { glow: 1.6 });
    const g = Wl.pos(a, 0, 0.75);
    pools.push([g[0], g[2], 0.85]);
  };
  for (const z of d.dock) lantern('E', z + Math.sign(z - dz) * 0.3, y0 + 1.15);
  for (const z of [d.dock[0] - 0.75, d.dock[1] + 0.75, d.dock[1] + 1.5]) {
    add(CYL, TM(hw + 0.4, 0.2, z, 0.055, 0.32, 0.055), 'bollard');
    add(DOME, TM(hw + 0.4, 0.36, z, 0.055, 0.04, 0.055), 'bollard');
    add(CYL, TM(hw + 0.4, 0.28, z, 0.058, 0.04, 0.058), 'frame');
  }
  // street door (west wall): door, cream surround, a small striped awning, two lamps
  B(-hw - 0.01, y0 + 0.62, lz, 0.05, 1.24, lw, 'door', 0.015);
  B(-hw - 0.03, y0 + 0.62, lz, 0.03, 1.1, 0.03, 'slat', 0);
  for (const z of d.door) B(-hw - 0.03, y0 + 0.64, z, 0.1, 1.3, 0.1, 'trim', 0.03);
  B(-hw - 0.03, y0 + 1.32, lz, 0.1, 0.1, lw + 0.1, 'trim', 0.03);
  awning('W', lz, lw + 0.4, y0 + 1.6, 0.5, 0.2);
  for (const z of d.door) lantern('W', z + Math.sign(z - lz) * 0.22, y0 + 1.1);
  B(-hw - 0.2, 0.06, lz, 0.4, 0.04, lw + 0.2, 'capDk', 0.015); // step

  // ----- windows: plain triangles, coloured per shell -----
  let nv = 0;
  for (const w of wins) nv += w.tris.length;
  const pos = new Float32Array(nv * 3), gy = new Float32Array(nv), start = [], count = [];
  let o = 0;
  for (const w of wins) { start.push(o); count.push(w.tris.length); for (const t of w.tris) { pos.set(t.slice(0, 3), o * 3); gy[o] = t[3]; o++; } }
  // sign quads: board face and roof numeral, uv into the sign canvas
  const sp = [], su = [];
  const vB = 1 - BOARD_H / SIGN_H;
  for (const s of signQ) {
    let q, uv;
    if (s.kind === 'board') {
      const m = TM(s.x, s.y, s.z, 1, 1, 1, 0, s.tilt), v = new THREE.Vector3();
      q = [[-s.w / 2, -s.h / 2], [s.w / 2, -s.h / 2], [s.w / 2, s.h / 2], [-s.w / 2, s.h / 2]].map(([a, b]) => v.set(a, b, 0.002).applyMatrix4(m).toArray());
      uv = [[0, vB], [1, vB], [1, 1], [0, 1]];
    } else {
      const w = 3.2, h = w * ((SIGN_H - BOARD_H) / 512);
      q = [[s.x - w / 2, rt + 0.02, s.z + h / 2], [s.x + w / 2, rt + 0.02, s.z + h / 2], [s.x + w / 2, rt + 0.02, s.z - h / 2], [s.x - w / 2, rt + 0.02, s.z - h / 2]];
      uv = [[0, 0], [0.5, 0], [0.5, vB], [0, vB]];
    }
    for (const k of [0, 1, 2, 0, 2, 3]) { sp.push(...q[k]); su.push(...uv[k]); }
  }
  const signGeo = new THREE.BufferGeometry();
  signGeo.setAttribute('position', new THREE.Float32BufferAttribute(sp, 3));
  signGeo.setAttribute('uv', new THREE.Float32BufferAttribute(su, 2));
  signGeo.computeVertexNormals();
  // light pools on the ground in front of the lanterns
  const pp = [], pu = [];
  for (const [x, z, r] of pools) {
    const q = [[x - r, z + r, 0, 0], [x + r, z + r, 1, 0], [x + r, z - r, 1, 1], [x - r, z - r, 0, 1]];
    for (const k of [0, 1, 2, 0, 2, 3]) { pp.push(q[k][0], 0.07, q[k][1]); pu.push(q[k][2], q[k][3]); }
  }
  const poolGeo = new THREE.BufferGeometry();
  poolGeo.setAttribute('position', new THREE.Float32BufferAttribute(pp, 3));
  poolGeo.setAttribute('uv', new THREE.Float32BufferAttribute(pu, 2));

  // soft drop shadow on the ground, away from the sun (scene3d's sun sits up and to the south-west of every lot):
  // the footprint swept along the shadow of the parapet top, feathered at the edges; also a contact shadow round
  // the walls on the sunny sides
  const shadeGeo = (() => {
    const hx = hw + 0.08, hz = hd + 0.08, ox = 1.05, oz = -1.35, f = 0.55;
    const hull = [[-hx, hz], [hx, hz], [hx + ox, hz + oz], [hx + ox, -hz + oz], [-hx + ox, -hz + oz], [-hx, -hz]];
    const cx = ox / 2, cz = oz / 2, P = [], C = [], y = 0.068;
    const push = (x, z, a) => { P.push(x, y, z); C.push(0, 0, 0, a); };
    for (let i = 0; i < hull.length; i++) {
      const a = hull[i], b = hull[(i + 1) % hull.length];
      push(cx, cz, 1); push(b[0], b[1], 1); push(a[0], a[1], 1); // fan (wound to face up)
      // feather: the edge pushed out along its normal
      const ex = b[0] - a[0], ez = b[1] - a[1], l = Math.hypot(ex, ez), nx = -ez / l, nz = ex / l;
      const a2 = [a[0] + nx * f, a[1] + nz * f], b2 = [b[0] + nx * f, b[1] + nz * f];
      push(a[0], a[1], 1); push(b[0], b[1], 1); push(b2[0], b2[1], 0);
      push(a[0], a[1], 1); push(b2[0], b2[1], 0); push(a2[0], a2[1], 0);
      // round the corner to the next edge with one wedge
      const c = hull[(i + 2) % hull.length], fx = c[0] - b[0], fz = c[1] - b[1], m = Math.hypot(fx, fz), b3 = [b[0] - (fz / m) * f, b[1] + (fx / m) * f];
      push(b[0], b[1], 1); push(b3[0], b3[1], 0); push(b2[0], b2[1], 0);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(C, 4));
    return g;
  })();

  const rnd = mulberry(4242 + variant);
  const geo = {
    body: mergeKit(body, aoFn), metal: mergeKit(metal, aoFn),
    winPos: new THREE.BufferAttribute(pos, 3), winVerts: nv, winGY: gy, winStart: start, winLen: count, winCount: wins.length, sky: wins.map((w) => w.kind),
    order: wins.map(() => rnd()), shade: wins.map(() => 0.8 + rnd() * 0.3),
    sign: signGeo, pool: poolGeo, drop: shadeGeo, truck: truckGeometry(), mast: mastAt, height: top + 0.6,
  };
  shellGeos[variant] = geo;
  return geo;
}

// The truck parked at the dock, origin on the ground at its tail, driving toward +x: a rounded cream cab with a
// windscreen and headlights, a soft blue box body with a cream logo panel (a little axolotl), four chunky wheels.
let truckGeo = null;
function truckGeometry() {
  if (truckGeo) return truckGeo;
  const tp = [];
  const add = (geo, m, role, o = {}) => tp.push({ geo, m, role, glow: o.glow || 0, pat: 0, ao: o.ao });
  add(BOX, TM(0.9, 0.2, 0, 1.78, 0.07, 0.56), 'tire');
  add(rbox(1.22, 0.7, 0.78, 0.09, 2), TM(0.64, 0.56, 0), 'truckBox');
  add(rbox(1.24, 0.05, 0.8, 0.02, 1), TM(0.64, 0.92, 0), 'truckDk');
  add(rbox(0.06, 0.66, 0.74, 0.025, 1), TM(0.01, 0.56, 0), 'truckDk'); // back doors
  add(BOX, TM(-0.025, 0.56, 0, 0.012, 0.6, 0.012), 'ink');
  add(rbox(0.5, 0.62, 0.76, 0.16, 2), TM(1.5, 0.5, 0), 'truck');
  add(rbox(0.3, 0.34, 0.74, 0.12, 2), TM(1.72, 0.34, 0), 'truck');
  add(rbox(0.03, 0.2, 0.6, 0.012, 1), TM(1.747, 0.66, 0), 'glassDk'); // windscreen
  for (const s of [-1, 1]) add(BOX, TM(1.5, 0.65, s * 0.381, 0.3, 0.2, 0.012), 'glassDk');
  add(rbox(0.06, 0.08, 0.78, 0.03, 1), TM(1.88, 0.2, 0), 'frame'); // bumper
  add(BOX, TM(1.872, 0.33, 0, 0.012, 0.1, 0.3), 'hub'); // grille
  for (const s of [-1, 1]) {
    add(BALL_S, TM(1.865, 0.34, s * 0.28, 0.022, 0.05, 0.05), 'headlight', { glow: 1.8 });
    add(BALL_S, TM(-0.01, 0.3, s * 0.32, 0.015, 0.035, 0.035), 'tail', { glow: 1.5 });
    // logo panel: cream rounded plate, a pink axolotl face with gills and two dot eyes
    const z = s * 0.392, f = s * 0.004;
    add(rbox(0.5, 0.34, 0.012, 0.05, 1), TM(0.64, 0.58, z), 'logo');
    add(BALL_S, TM(0.64, 0.57, z + f, 0.1, 0.075, 0.008), 'axo');
    for (const k of [-1, 1]) for (const g of [0.35, 0, -0.35]) add(BALL_S, TM(0.64 + k * (0.115 + Math.abs(g) * 0.01), 0.6 + g * 0.08, z + f, 0.035, 0.016, 0.006, 0, 0, k * g * 1.4), 'axoDk');
    for (const k of [-1, 1]) add(BALL_S, TM(0.64 + k * 0.04, 0.58, z + f * 2, 0.012, 0.012, 0.006), 'ink');
    add(BOX, TM(0.64, 0.545, z + f * 2, 0.04, 0.008, 0.004), 'ink');
  }
  for (const x of [0.34, 1.5]) for (const s of [-1, 1]) {
    add(CYL20, TM(x, 0.16, s * 0.34, 0.16, 0.14, 0.16, 0, Math.PI / 2), 'tire');
    add(CYL, TM(x, 0.16, s * 0.412, 0.075, 0.01, 0.075, 0, Math.PI / 2), 'hub');
  }
  truckGeo = mergeKit(tp, null);
  return truckGeo;
}

// ---------- the shell ----------
export class Shell {
  // dims (meters, relative to the lot centre): { w, d, dock: [z0, z1], door: [z0, z1], truckX, truckZ }
  // The style follows the lot: west = building 1 (brick, sawtooth), north-east = 2 (stucco, monitor), south-east = 3
  // (sage, vaults).
  constructor(parent, x, z, dims) {
    this.variant = x < 0 ? 0 : z < 0 ? 1 : 2;
    const g = shellGeometry(dims, this.variant);
    this.g = g;
    this.dims = dims;
    this.height = g.height;
    this.group = new THREE.Group();
    this.group.position.set(x, 0, z);
    parent.add(this.group);
    // the lid is everything that lifts off and fades when this building is opened up
    this.lid = new THREE.Group();
    this.group.add(this.lid);
    this.bodyMat = shellMat(new THREE.MeshLambertMaterial({ vertexColors: true, emissive: '#e2bd6a', emissiveIntensity: 0 }));
    this.body = new THREE.Mesh(g.body, this.bodyMat);
    this.body.receiveShadow = true;
    this.metalMat = shellMat(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.25, emissive: '#e2bd6a', emissiveIntensity: 0 }));
    this.metal = new THREE.Mesh(g.metal, this.metalMat);
    this.metal.receiveShadow = true;
    const wg = new THREE.BufferGeometry();
    wg.setAttribute('position', g.winPos);
    this.winCol = new THREE.BufferAttribute(new Float32Array(g.winVerts * 3), 3);
    wg.setAttribute('color', this.winCol);
    this.winMat = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide });
    this.windows = new THREE.Mesh(wg, this.winMat);
    this.beaconMat = new THREE.MeshBasicMaterial({ color: STATUS_COLORS.free });
    this.beacon = new THREE.Mesh(new THREE.SphereGeometry(0.1, 16, 12), this.beaconMat);
    this.beacon.position.set(g.mast[0], g.mast[1], g.mast[2]);
    this.signTex = signTexture(this.variant + 1);
    this.signMat = new THREE.MeshLambertMaterial({ map: this.signTex, emissiveMap: this.signTex, emissive: '#ffffff', emissiveIntensity: 0.3, transparent: true, alphaTest: 0.01, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    this.sign = new THREE.Mesh(g.sign, this.signMat);
    this.poolMat = new THREE.MeshBasicMaterial({ map: poolTexture(), color: '#ffc98a', transparent: true, opacity: 0.2, blending: THREE.AdditiveBlending, depthWrite: false });
    this.pool = new THREE.Mesh(g.pool, this.poolMat);
    this.pool.renderOrder = 1;
    this.shadeMat = new THREE.MeshBasicMaterial({ color: '#000000', vertexColors: true, transparent: true, opacity: 0.3, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
    this.shade = new THREE.Mesh(g.drop, this.shadeMat);
    this.lid.add(this.body, this.metal, this.windows, this.beacon, this.sign, this.pool, this.shade);
    // per material: its opacity when the lid is fully on (the fade multiplies it)
    this.fade = [[this.bodyMat, 1], [this.metalMat, 1], [this.winMat, 1], [this.beaconMat, 1], [this.signMat, 1], [this.poolMat, 0.2], [this.shadeMat, 0.36]];
    this.truck = new THREE.Mesh(g.truck, Shell.truckMat || (Shell.truckMat = shellMat(new THREE.MeshLambertMaterial({ vertexColors: true }), { pattern: false })));
    this.truck.position.set(dims.truckX, 0, dims.truckZ);
    this.group.add(this.truck);
    this.night = true;
    this.status = 'free';
    this.lit = -1;
    this.open = 0;
    this.tmp = new THREE.Color(); this.tmp2 = new THREE.Color();
    this.setActivity(0, false);
  }

  setTheme(night) {
    this.night = night;
    THEME = night ? 'night' : 'day';
    U.uGlowI.value = night ? 1 : 0.15;
    paintRoles(this.g.body);
    paintRoles(this.g.metal);
    paintRoles(this.g.truck);
    this.signMat.emissiveIntensity = night ? 0.3 : 0;
    this.fade[5][1] = night ? 0.2 : 0;
    this.fade[6][1] = night ? 0.36 : 0.42;
    this.shadeMat.opacity = this.fade[6][1] * (1 - this.open);
    this.poolMat.opacity = this.fade[5][1] * (1 - this.open);
    this.pool.visible = night;
    this.lit = -1;
    this.setActivity(this.crew || 0, this.busy);
  }
  setStatus(status) { this.status = STATUS_COLORS[status] ? status : 'free'; }
  setHover(on) { this.bodyMat.emissiveIntensity = this.metalMat.emissiveIntensity = on ? 0.16 : 0; }

  // crew: workers on this floor; busy: a shift is running. Windows are relit only when the lit count changes.
  setActivity(crew, busy) {
    this.crew = crew; this.busy = busy;
    const g = this.g, frac = crew > 0 ? Math.min(1, 0.3 + crew * 0.07) : busy ? 0.2 : 0.07;
    const lit = Math.round(frac * g.winCount) * 100 + Math.min(12, crew) + (this.night ? 0 : 50000);
    if (lit === this.lit) return;
    this.lit = lit;
    const warm = Math.min(1, crew / 10), a = this.winCol.array, c = this.tmp, c2 = this.tmp2, gy = g.winGY;
    const top = new THREE.Color(), bot = new THREE.Color();
    for (let i = 0; i < g.winCount; i++) {
      const on = g.order[i] < frac, kind = g.sky[i];
      if (kind) {
        // clerestory and greenhouse glass: always a low warm glow at night, brighter and warmer with the crew
        const k = Math.min(1, 0.22 + frac * 0.95);
        if (this.night) {
          c.set('#4a3a40').lerp(c2.set(kind === 2 ? '#f3d9a0' : '#ffc98a'), k).lerp(c2.set('#ffa94d'), warm * 0.45).multiplyScalar(0.85 + g.shade[i] * 0.2);
          bot.copy(c); top.copy(c).multiplyScalar(0.78);
        } else {
          c.set(kind === 2 ? '#cfe3cf' : '#b9cadb').lerp(c2.set('#f6dfae'), crew > 0 ? 0.3 + warm * 0.3 : 0);
          bot.copy(c).multiplyScalar(0.9); top.copy(c).lerp(c2.set('#ffffff'), 0.35);
        }
      } else if (this.night) {
        if (on) { c.set('#ffc98a').lerp(c2.set('#ffa94d'), warm * (0.5 + g.order[i] * 0.4)).multiplyScalar(g.shade[i]); bot.copy(c); top.copy(c).lerp(c2.set('#ffe6c2'), 0.25); }
        else { bot.set('#262a42'); top.set('#363c5c'); }
      } else if (on) { c.set('#f6dfae').lerp(c2.set('#ffc46e'), warm * 0.6); bot.copy(c); top.copy(c).lerp(c2.set('#ffffff'), 0.3); }
      else { bot.set(i % 3 ? '#8ea6c0' : '#7f98b4'); top.set('#d2dfeb'); }
      for (let v = g.winStart[i], e = v + g.winLen[i]; v < e; v++) {
        const t = gy[v];
        a[v * 3] = bot.r + (top.r - bot.r) * t; a[v * 3 + 1] = bot.g + (top.g - bot.g) * t; a[v * 3 + 2] = bot.b + (top.b - bot.b) * t;
      }
    }
    this.winCol.needsUpdate = true;
  }

  // open: 0 = closed building, 1 = lid gone (the open floor is shown in its place). truckX: meters driven east.
  update(t, open, truckX, showTruck) {
    if (open !== this.open) {
      this.open = open;
      const k = 1 - open, see = k > 0.01;
      this.lid.visible = see;
      this.lid.position.y = open * open * 1.1;
      for (const [m, base] of this.fade) {
        m.opacity = base * k;
        // the sign and pools are always blended; the rest switch to blending only while fading
        if (m === this.signMat || m === this.poolMat || m === this.shadeMat) continue;
        const tr = k < 0.999;
        if (m.transparent !== tr) { m.transparent = tr; m.depthWrite = true; m.needsUpdate = true; }
      }
    }
    this.truck.visible = showTruck;
    this.truck.position.x = this.dims.truckX + truckX;
    if (!this.lid.visible) return;
    // the windows breathe a little when there is a crew inside
    this.winMat.color.setScalar(this.crew > 0 ? 1 + Math.sin(t * 2.3 + this.group.position.x) * 0.06 : 1);
    const s = this.status, b = this.beaconMat.color.set(STATUS_COLORS[s]);
    const pulse = s === 'running' ? 0.75 + Math.sin(t * 4) * 0.35 : s === 'waiting' ? (Math.sin(t * 2.4) > 0 ? 1.15 : 0.45) : s === 'failed' ? 0.9 + Math.sin(t * 7) * 0.25 : s === 'done' ? 1 : 0.7;
    b.multiplyScalar(pulse);
    this.beacon.scale.setScalar(s === 'free' ? 0.85 : 1 + (pulse - 0.8) * 0.12);
  }
}
