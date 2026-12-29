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
import { factoryName, signLayout } from './names.js';
import { flat } from './flat.js';
import { U as TU, LAYER, LAYERS, LAYER_M, LAYER_MEAN, townTextures } from './town-mat.js';

export const STATUS_COLORS = { free: '#5d6684', running: '#e2bd6a', waiting: '#8ee6a8', done: '#8fb3ff', failed: '#ff8a80' };

// ---------- palette ----------
const PAL = {
  night: {
    plinth: '#4a4656', plinthDk: '#3b3846', cap: '#d3c7b2', capDk: '#ad9f88', frame: '#2b2a36', mull: '#34333f',
    wall0: '#975246', wallDk0: '#743c34', wall1: '#c4ad88', wallDk1: '#a08a69', wall2: '#7e958d', wallDk2: '#627870',
    roof0: '#5d534f', roofDk0: '#48403e', saw0: '#7e7383', // polish round 3: warm tar paper (was plum charcoal)
    roof1: '#7a7166', roofDk1: '#5a5148', saw1: '#9a6f64', // p8: sand-gravel deck (was brown), terracotta monitor roof
    roof2: '#6a7c6f', roofDk2: '#56655b', saw2: '#8b9f90',
    metal: '#8f8d9c', ac: '#a7a4b3', acDk: '#6f6c7e', fan: '#393845', vent: '#9b98a8',
    wood: '#8a6449', woodDk: '#5f4434', solar: '#2e3b5e', leaf: '#4f7a5f',
    door: '#4a4d63', slat: '#393c51', trim: '#c9bca6', bumper: '#26252f',
    awning: '#9a6466', awningLt: '#d6c8b3', lampHead: '#ffd9a8', bollard: '#d3c7b2',
    truck: '#e2d8c6', truckBox: '#7d9caa', truckDk: '#5d7884', logo: '#efe6d6', axo: '#e8a3a8', axoDk: '#c97f88', ink: '#3a2f38',
    tire: '#22222c', hub: '#cfc6b6', glassDk: '#151827', headlight: '#ffe2b0', tail: '#ff5a4a',
    // round 10 roof dioramas: painted safety walkways (cream, never gold), parapet lights, terracotta pots, two leaf
    // greens and a few blooms, decking
    signBack: '#4b4350', steel: '#4a4c63', ember: '#ff9a52', signRim0: '#b3594a', signRim1: '#4f7ba6', signRim2: '#4f9480', neon0: '#ff9d7e', neon1: '#9ad0ff', neon2: '#9af5cb', fanWell: '#1e1d27', fanRing: '#d3c7b2', walk: '#cbbda3', plight: '#ffe4c0', pot: '#8f5d52', potDk: '#6d463f', leaf2: '#5f8f6c', bloom: '#d69aa8', bloomB: '#e3d3a6', deck: '#7a5a46',
  },
  day: {
    plinth: '#c9c0b0', plinthDk: '#ada392', cap: '#f4ede0', capDk: '#dad0bd', frame: '#4f4d5c', mull: '#5d5b69',
    wall0: '#c27a62', wallDk0: '#a15e4b', wall1: '#ead6b0', wallDk1: '#cdb48b', wall2: '#9db8ae', wallDk2: '#7f998f',
    roof0: '#a89a8b', roofDk0: '#8b7d70', saw0: '#c0b7b4',
    roof1: '#cfc3b1', roofDk1: '#ad9f8b', saw1: '#c4877a',
    roof2: '#a3b8a6', roofDk2: '#869b89', saw2: '#aabfad',
    metal: '#b9bccb', ac: '#dfe0e7', acDk: '#a6a8b6', fan: '#6a6a78', vent: '#cdcfd9',
    wood: '#b3875f', woodDk: '#87654a', solar: '#3f5684', leaf: '#76a77a',
    door: '#6a7390', slat: '#59617d', trim: '#e9dfcd', bumper: '#3a3946',
    awning: '#c47d7a', awningLt: '#f5ede0', lampHead: '#f4ead8', bollard: '#f4ede0',
    truck: '#f6f0e4', truckBox: '#93b6c4', truckDk: '#759aa8', logo: '#fbf6ea', axo: '#f2a8ae', axoDk: '#d98d96', ink: '#4a3c46',
    tire: '#2c2c36', hub: '#e6e0d4', glassDk: '#33384a', headlight: '#fff6e0', tail: '#e0574a',
    signBack: '#8a8391', steel: '#7f8398', ember: '#5a4a48', signRim0: '#d9705c', signRim1: '#6da0d0', signRim2: '#63b39a', neon0: '#ffb59c', neon1: '#b8ddff', neon2: '#b4f5d6', fanWell: '#4b4a58', fanRing: '#f4ede0', walk: '#f4ecdc', plight: '#f6efe2', pot: '#c98470', potDk: '#a8695a', leaf2: '#8dba84', bloom: '#e8a6b4', bloomB: '#f3e2b4', deck: '#b78d6a',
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
// Polish round 2 (WS3): a sawtooth with a steep glazed face leaning back by `lean` m: the slope rises from y = 0 at
// z = -d/2 to the ridge (y = h at z = d/2 - lean), the glazed face drops from the ridge to z = d/2.
function toothLean(L, d, h, lean) {
  const key = `tl${L},${d},${h},${lean}`;
  if (geoCache.has(key)) return geoCache.get(key);
  const b = 0.025, s = new THREE.Shape();
  s.moveTo(d / 2 - b, b); s.lineTo(-d / 2 + b, b); s.lineTo(-d / 2 + lean + b * 0.6, h - b * 2.2); s.lineTo(d / 2 - b, b);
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
const RING = new THREE.TorusGeometry(1, 0.2, 3, 8); // finishing pass: 48 triangles (was 80; porthole rims are a few px)
const HALFCYL = new THREE.CylinderGeometry(1, 1, 1, 24, 1, false, 0, Math.PI);
const HALFTUBE = new THREE.CylinderGeometry(1, 1, 1, 24, 1, true, 0, Math.PI);
const HALFDISC = new THREE.CircleGeometry(1, 14, 0, Math.PI);

// ---------- the kit: parts collected per material, merged into one vertex-coloured geometry each ----------
// part: { geo, m (Matrix4), role (PAL key or '#hex'), glow (self-lit), pat (0 plain, 1 brick, 2 siding ribs across
// the face, 3 corrugation along world x), ao (function (x, y, z) -> multiplier, false = none, default = kit AO) }
// lidY: parts whose middle stands above it belong to the lid (roof, parapet, roof kit): aLid = 1, so the shader can
// lift them off as one piece while the walls dissolve from the top down (see shellMat's lid option)
// Round 9 (level of detail): with a lidY, the small roof parts (every part on the lid under SMALL_PART m across: AC
// units, vents, hatches, parapet studs, roof kit) are moved to the end of the buffer and userData.farCount is the
// vertex count before them, so a far shell draws drawRange(0, farCount) and skips its clutter (Shell.setDetail).
const SMALL_PART = 0.45;
// Round 11: what each role is made of: a layer of the town's baked surfaces (town-mat.js: brick, boards, render, stone,
// slate, tiles, planks, flags), laid in metres on every face; roles not listed stay plain paint.
const SURF = [[/^wall(Dk)?0$/, 'brick'], [/^wall(Dk)?1$/, 'render'], [/^wall(Dk)?2$/, 'board'], [/^plinth/, 'stone'], [/^cap/, 'render'], [/^saw0$/, 'slate'], [/^saw1$/, 'clay'], [/^roof/, 'deck'], [/^(wood|woodDk|deck)$/, 'planks'], [/^walk$/, 'flags'], [/^(leaf|leaf2)$/, 'grass'], [/^(slat|door)$/, 'seam']];
const surfOf = (role) => { const r = SURF.find(([re]) => re.test(role)); return r ? LAYER[r[1]] : -1; };
function mergeKit(list, aoFn, lidY = Infinity) {
  let n = 0;
  let gs = list.map((p) => { const g = flat(p.geo); g.applyMatrix4(p.m); n += g.attributes.position.count; return [g, p]; });
  let farCount = n;
  if (lidY < Infinity) {
    const big = [], small = [];
    for (const e of gs) {
      e[0].computeBoundingBox();
      const b = e[0].boundingBox, size = Math.max(b.max.x - b.min.x, b.max.y - b.min.y, b.max.z - b.min.z);
      ((b.min.y + b.max.y) / 2 > lidY && size < SMALL_PART ? small : big).push(e);
    }
    gs = big.concat(small);
    farCount = big.reduce((k, e) => k + e[0].attributes.position.count, 0);
  }
  const pos = new Float32Array(n * 3), nor = new Int8Array(n * 4), col = new Float32Array(n * 3), glo = new Float32Array(n), pat = new Float32Array(n), ao = new Float32Array(n), lid = new Float32Array(n), lay = new Float32Array(n).fill(-1);
  const ranges = [];
  let o = 0;
  for (const [g, p] of gs) {
    const c = g.attributes.position.count, pa = g.attributes.position.array;
    pos.set(pa, o * 3); const na = g.attributes.normal.array; for (let i = 0; i < c; i++) for (let k = 0; k < 3; k++) nor[(o + i) * 4 + k] = Math.round(na[i * 3 + k] * 127); // four bytes, not twelve
    if (p.glow) glo.fill(p.glow, o, o + c);
    else if (g.attributes.wash) for (let i = 0; i < c; i++) glo[o + i] = -g.attributes.wash.array[i]; // below 0: lamp light on the surface, not a light
    if (p.pat === 3) pat.fill(3, o, o + c); else lay.fill(surfOf(p.role), o, o + c);
    if (lidY < Infinity) { let lo = Infinity, hi = -Infinity; for (let i = 1; i < c * 3; i += 3) { if (pa[i] < lo) lo = pa[i]; if (pa[i] > hi) hi = pa[i]; } if ((lo + hi) / 2 > lidY) lid.fill(1, o, o + c); }
    const ga = g.attributes.ao, fn = p.ao === false ? null : p.ao || aoFn;
    for (let i = 0; i < c; i++) ao[o + i] = ga ? ga.array[i] : fn ? fn(pa[i * 3], pa[i * 3 + 1], pa[i * 3 + 2]) : 1;
    const last = ranges[ranges.length - 1];
    if (last && last.role === p.role && last.start + last.count === o) last.count += c; else ranges.push({ role: p.role, start: o, count: c });
    o += c;
    g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 4, true));
  out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  out.setAttribute('aGlow', new THREE.BufferAttribute(glo, 1));
  out.setAttribute('aPat', new THREE.BufferAttribute(pat, 1));
  out.setAttribute('aLay', new THREE.BufferAttribute(lay, 1));
  out.setAttribute('aLid', new THREE.BufferAttribute(lid, 1));
  out.userData.ranges = ranges;
  out.userData.ao = ao;
  out.userData.farCount = farCount;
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
// The lid (visual round 7): parts with aLid = 1 are moved by uLidM (lifted, tilted and slid off as one piece, in the
// shell's own frame) and dissolve in a soft dithered wipe from front to back (uWipe, a z in the shell's frame); everything else (walls, windows on them)
// dissolves from the top down below a cut height uCut with a soft dithered band. No material ever turns transparent,
// so a half-open building never shows a flat 50 % ghost, and nothing needs sorting.
function lidUniforms() { return { uLidM: { value: new THREE.Matrix4() }, uCut: { value: 99 }, uWipe: { value: 99 }, uLow: { value: new THREE.Vector3(-99, 99, 0) } }; }
function lidPatch(sh, L, normals) {
  Object.assign(sh.uniforms, L);
  sh.vertexShader = sh.vertexShader
    .replace('#include <common>', `#include <common>
attribute float aLid; uniform mat4 uLidM; varying float vLid; varying float vLidY; varying float vLidZ;`)
    .replace('#include <begin_vertex>', `#include <begin_vertex>
  vLid = aLid; vLidY = transformed.y; vLidZ = transformed.z;
  if ( aLid > 0.5 ) transformed = ( uLidM * vec4( transformed, 1.0 ) ).xyz;`);
  if (normals) sh.vertexShader = sh.vertexShader.replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
  if ( aLid > 0.5 ) objectNormal = mat3( uLidM ) * objectNormal;`);
  sh.fragmentShader = sh.fragmentShader
    .replace('#include <common>', `#include <common>
uniform float uCut; uniform float uWipe; uniform vec3 uLow; varying float vLid; varying float vLidY; varying float vLidZ;`)
    .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
  {
    float ign = fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) );
    // the lid wipes away from its front (south) edge to the back; the walls from the top down; soft dithered edges
    float vis = vLid > 0.5 ? clamp( ( uWipe - vLidZ ) / 0.9 + 0.5, 0.0, 1.0 ) : clamp( ( uCut - vLidY ) / 0.45 + 0.5, 0.0, 1.0 );
    // the billboard of a neighbour that stands in front of the open floor (setBoardDown)
    if ( vLid > 0.5 && vLidZ < uLow.x && vLidY > uLow.y ) vis = min( vis, 1.0 - uLow.z );
    if ( ign >= vis ) discard;
  }`);
}
function shellMat(mat, { glow = true, pattern = true, lid = null } = {}) {
  if (pattern) townTextures();
  mat.customProgramCacheKey = () => `shell${+glow}${+pattern}${lid ? 'L' : ''}`;
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U, pattern ? { uTCol: TU.uTCol, uTDat: TU.uTDat, uRelief: TU.uRelief, uKeyC: TU.uKeyC, uKeyDir: TU.uKeyDir, uNight: TU.uNight, uStreetL: TU.uStreetL } : null);
    if (lid) lidPatch(sh, lid, true);
    let v = sh.vertexShader, f = sh.fragmentShader;
    v = v.replace('#include <common>', `#include <common>
attribute float aGlow; varying float vGlow;
${pattern ? 'attribute float aPat; attribute float aLay; varying float vPat; flat varying float vLay; varying vec3 vSW; varying vec3 vSN;' : ''}`);
    v = v.replace('#include <project_vertex>', `#include <project_vertex>
  vGlow = aGlow;
  ${pattern ? 'vPat = aPat; vLay = aLay; vSW = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz; vSN = mat3( modelMatrix ) * objectNormal;' : ''}`);
    f = f.replace('#include <common>', `#include <common>
varying float vGlow; uniform float uGlowI;
${pattern ? `precision highp sampler2DArray;
varying float vPat; flat varying float vLay; varying vec3 vSW; varying vec3 vSN; uniform sampler2DArray uTCol; uniform sampler2DArray uTDat; uniform float uRelief; uniform vec3 uKeyC; uniform vec3 uKeyDir; uniform float uNight; uniform vec3 uStreetL;
const float TS[ ${LAYERS} ] = float[ ${LAYERS} ]( ${LAYER_M.map((m) => (1 / m).toFixed(4)).join(', ')} );
const float TM[ ${LAYERS} ] = float[ ${LAYERS} ]( ${LAYER_MEAN.map((m) => (1 / m).toFixed(4)).join(', ')} );` : ''}`);
    if (pattern) f = f.replace('#include <color_fragment>', `#include <color_fragment>
  vec4 tD = vec4( 0.5, 0.5, 0.1, 1.0 ); vec2 tUv = vec2( 0.0 );
  if ( vLay > -0.5 ) {
    // the surface laid along the face: u level, v down the slope (tiles lap the right way on every roof)
    vec3 sn = normalize( vSN );
    if ( abs( sn.y ) > 0.95 ) tUv = vSW.xz;
    else { vec3 dn = normalize( sn * sn.y - vec3( 0.0, 1.0, 0.0 ) ), al = normalize( vec3( sn.z, 0.0, -sn.x ) ); tUv = vec2( dot( vSW, al ), dot( vSW, dn ) ); }
    tUv *= TS[ int( vLay + 0.5 ) ];
    diffuseColor.rgb *= mix( vec3( 1.0 ), texture( uTCol, vec3( tUv, vLay ) ).rgb * TM[ int( vLay + 0.5 ) ], 0.75 );
    if ( uRelief > 0.0 ) tD = texture( uTDat, vec3( tUv, vLay ) );
  } else if ( vPat > 2.5 ) {
    // corrugated metal: soft rounded ribs along world x, gone once a rib is under a few pixels
    float r = vSW.x / 0.085, fw = max( fwidth( r ), 1e-4 );
    diffuseColor.rgb *= mix( 1.0, 0.86 + 0.22 * ( 0.5 + 0.5 * cos( r * 6.2832 ) ), 1.0 - smoothstep( 0.12, 0.3, fw ) );
  }`).replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
  if ( uRelief > 0.0 && vLay > -0.5 ) {
    vec2 dux = dFdx( tUv ), duy = dFdy( tUv );
    float rk = uRelief * ( 1.0 - smoothstep( 0.02, 0.09, max( length( dux ), length( duy ) ) ) );
    vec3 dpx = dFdx( vViewPosition ), dpy = dFdy( vViewPosition ), p1 = cross( dpy, normal ), p0 = cross( normal, dpx );
    vec3 tT = p1 * dux.x + p0 * duy.x, tB = p1 * dux.y + p0 * duy.y;
    float det = max( dot( tT, tT ), dot( tB, tB ) ), sc = det > 0.0 ? inversesqrt( det ) : 0.0;
    vec2 nm = ( tD.xy * 2.0 - 1.0 ) * vec2( 1.0, -1.0 ) * rk;
    normal = normalize( normal - ( tT * nm.x + tB * nm.y ) * sc );
  }`);
    if (glow) f = f.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
  totalEmissiveRadiance += vColor.rgb * max( vGlow, 0.0 ) * uGlowI;${pattern ? `
  totalEmissiveRadiance += diffuseColor.rgb * uStreetL * uNight * max( -vGlow, 0.0 ); // round 12: the roof's own lamps on the roof
  {
    // the street lamps wash the walls from the pavement up at night; slates and paint take a soft gloss from the key light
    vec3 wn = normalize( vSN );
    totalEmissiveRadiance += diffuseColor.rgb * uStreetL * uNight * exp( - max( vSW.y, 0.0 ) * 1.15 ) * ( 1.0 - abs( wn.y ) ) * 0.85 * step( vSW.y, 2.2 );
    float nh = max( dot( inverseTransformDirection( normal, viewMatrix ), normalize( uKeyDir + normalize( cameraPosition - vSW ) ) ), 0.0 );
    if ( vLay > -0.5 ) totalEmissiveRadiance += uKeyC * pow( nh, 22.0 ) * tD.b * 0.28;
  }` : ''}`);
    sh.vertexShader = v; sh.fragmentShader = f;
  };
  return mat;
}

// ---------- sign texture: "FACTORY n" board and the painted roof numeral, one canvas per building ----------
// Round 12: a real rooftop billboard. The board strip is as wide and tall as the board itself (BOARD_W x BOARD_M metres);
// deep enamel in the factory's own colour, cream letters with a tight coloured halo, a neon line inside the frame.
const SIGN_W = 1024, SIGN_H = 584, BOARD_H = 240;
const BOARD_W = 9, BOARD_M = (BOARD_W * BOARD_H) / SIGN_W;
const SIGN_INK = [{ board: '#43181d', edge: '#5e2226', neon: '#ff8d6e' }, { board: '#142c4b', edge: '#1d3f68', neon: '#86c5ff' }, { board: '#12382f', edge: '#1b5145', neon: '#86efc0' }];
function drawSign(c, n, name) {
  const g = c.getContext('2d'), ink = SIGN_INK[(n - 1) % 3];
  g.clearRect(0, 0, SIGN_W, SIGN_H);
  const font = '"Inter Variable", Inter, "Segoe UI", system-ui, sans-serif';
  const rr = (x, y, w, h, r) => { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); };
  const enamel = g.createLinearGradient(0, 0, 0, BOARD_H);
  enamel.addColorStop(0, ink.edge); enamel.addColorStop(0.5, ink.board); enamel.addColorStop(1, ink.edge);
  g.fillStyle = enamel; g.fillRect(0, 0, SIGN_W, BOARD_H);
  // the neon line: a soft wide glow under a thin bright tube
  for (const [w, a] of [[22, 0.16], [12, 0.3], [5, 1]]) { g.globalAlpha = a; g.strokeStyle = ink.neon; g.lineWidth = w; rr(24, 24, SIGN_W - 48, BOARD_H - 48, 26); g.stroke(); }
  g.globalAlpha = 1;
  g.textAlign = 'center'; g.textBaseline = 'middle';
  const face = (size) => { g.font = `800 ${size}px ${font}`; if ('letterSpacing' in g) g.letterSpacing = `${size / 20}px`; };
  // 150 px fills the board; a long name shrinks, or takes two lines inside the neon line (its inner edge is 192 px tall)
  const { lines, size } = signLayout(name.toUpperCase(), (t, s) => { face(s); return g.measureText(t).width; }, { maxW: SIGN_W - 130, size: 150, two: 84 });
  face(size);
  const write = () => lines.forEach((t, k) => g.fillText(t, SIGN_W / 2 + size / 40, BOARD_H / 2 + size / 19 + (k - (lines.length - 1) / 2) * size * 1.04));
  g.fillStyle = '#fff1dc';
  g.shadowColor = ink.neon; g.shadowBlur = 13;
  write();
  g.shadowBlur = 0;
  write(); // the clean letter over its halo
  if ('letterSpacing' in g) g.letterSpacing = '0px';
  // roof numeral: big painted stencil digit with soft edges and two stencil bridges, in the left half below the board
  const cx = 256, cy = BOARD_H + (SIGN_H - BOARD_H) / 2;
  g.save();
  g.filter = 'blur(2px)';
  g.fillStyle = 'rgba(236,226,207,0.5)';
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
function signTexture(n, i) {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = SIGN_W; c.height = SIGN_H;
  drawSign(c, n, factoryName(i));
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  // the canvas may have drawn with a fallback font: redraw once the UI font is ready
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => redrawSign(t, n, i));
  return t;
}
// Same canvas, same texture: a new name only uploads the picture again.
function redrawSign(t, n, i) { drawSign(t.image, n, factoryName(i)); t.needsUpdate = true; }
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
// The roof deck's baked shade and lamp light. On its own, like the glass below: a busy loop inside shellGeometry() made the
// browser optimise that whole 600 line function, a second of processor time for code that runs three times.
function deckLight(deck, ix, iz, occ, wash) {
  const Pa = deck.attributes.position, ao = new Float32Array(Pa.count), wa = new Float32Array(Pa.count);
  for (let i = 0; i < Pa.count; i++) {
    const x = Pa.getX(i), z = Pa.getZ(i);
    let k = 0.58 + 0.42 * smooth(0, 0.6, Math.min(ix - Math.abs(x), iz - Math.abs(z)));
    for (const [x0, x1, z0, z1, band, dark] of occ) {
      const dx = Math.max(x0 - x, 0, x - x1), dz2 = Math.max(z0 - z, 0, z - z1);
      k = Math.min(k, dark + (1 - dark) * smooth(0, band, Math.hypot(dx, dz2)));
    }
    ao[i] = k;
    let l = 0.55 * Math.pow(1 - smooth(0, 1.5, Math.min(ix - Math.abs(x), iz - Math.abs(z))), 1.5); // the parapet lamps
    for (const [lx, lz2, r, s] of wash) l += s * Math.pow(Math.max(0, 1 - Math.hypot(x - lx, z - lz2) / r), 1.6);
    wa[i] = Math.min(1.5, l) * (0.35 + 0.65 * k);
  }
  deck.setAttribute('wash', new THREE.BufferAttribute(wa, 1));
  deck.setAttribute('ao', new THREE.BufferAttribute(ao, 1));
}
function glassArrays(wins, nv, wr) {
  const pos = new Float32Array(nv * 3), gy = new Float32Array(nv), win = new Float32Array(nv * 3), wlid = new Float32Array(nv), start = [], count = [];
  let o = 0;
  for (const w of wins) {
    start.push(o); count.push(w.tris.length);
    const seed = wr();
    for (const t of w.tris) { pos.set(t.slice(0, 3), o * 3); gy[o] = t[3]; win[o * 3] = seed; win[o * 3 + 1] = t[4]; win[o * 3 + 2] = w.kind; wlid[o] = w.kind ? 1 : 0; o++; }
  }
  return { pos, gy, win, wlid, start, count };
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
  // smoke and steam sources on the roof: [x, y, z, puffs, kind (0 chimney smoke, 1 vent steam), scale]
  const emit = [];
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
  B(0, top - 0.075, 0, d.w + 0.2, 0.1, d.d + 0.2, 'cap', 0.045, { seg: 2 }); // polish round 6: top face 7.5 cm under the deck (3 cm fought the deck in the depth buffer from the block camera: cream stripes)
  // gutter lip along the eaves and a downpipe at each corner
  for (const s of [-1, 1]) {
    add(CYL8, TM(0, top - 0.02, s * (hd + 0.13), 0.035, d.w + 0.2, 0.035, 0, 0, Math.PI / 2), 'capDk');
    add(CYL8, TM(s * (hw + 0.13), top - 0.02, 0, 0.035, d.d + 0.2, 0.035, 0, Math.PI / 2), 'capDk');
  }
  // round 11: a course of corbels under the cornice, so the eaves throw a toothed shade along the wall
  for (const s of [-1, 1]) {
    for (let x = -hw + 0.3; x < hw - 0.2; x += 0.3) add(BOX, TM(x, top - 0.165, s * (hd + 0.035), 0.11, 0.1, 0.11), 'capDk');
    for (let z = -hd + 0.3; z < hd - 0.2; z += 0.3) add(BOX, TM(s * (hw + 0.035), top - 0.165, z, 0.11, 0.1, 0.11), 'capDk');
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
    const Wl = WALLS[side], ys = pts.map((p) => p[1]), ya = Math.min(...ys), yb = Math.max(...ys), as = pts.map((p) => p[0]), a0 = Math.min(...as), a1 = Math.max(...as);
    // u runs across the glass as seen from outside (the WALLS frames face outward, so S/E count one way and N/W the other)
    const flip = side === 'N' || side === 'W';
    const tris = [];
    for (let i = 1; i < pts.length - 1; i++) for (const p of [pts[0], pts[i], pts[i + 1]]) { const u = (p[0] - a0) / (a1 - a0); tris.push([...Wl.pos(p[0], p[1], o), (p[1] - ya) / (yb - ya), flip ? 1 - u : u]); }
    wins.push({ tris, kind });
  };
  // glass on any plane: quad corners [x, y, z], gy = 0 at the first two, 1 at the last two
  const glassQuad = (q, kind = 1) => wins.push({ tris: [0, 1, 2, 0, 2, 3].map((k) => [...q[k], k >= 2 ? 1 : 0, k === 1 || k === 2 ? 1 : 0]), kind });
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
    part(side, a, yt, 0.012, ARCH, r + 0.035, r + 0.035, 0.62, 'cap');
    for (const k of [-1, 1]) wbox(side, a + k * (r + 0.035), (yb + yt) / 2, 0.03, 0.07, yt - yb, 0.07, 'cap', 0); // stone jambs
    wbox(side, a, yt + r + 0.04, 0.03, 0.1, 0.1, 0.05, 'cap', 0); // keystone
    wbox(side, a, ySill, 0.04, w + 0.14, 0.05, 0.1, 'cap', 0);
  };
  const window1 = (side, a) => { // steel factory window: wide, 3 x 4 panes, cream surround
    const w = 0.82, yb = ySill + 0.04, yt = y0 + 1.52;
    wbox(side, a, (yb + yt) / 2, 0.01, w + 0.1, yt - yb + 0.1, 0.03, 'cap', 0.012);
    wbox(side, a, yt + 0.09, 0.07, w + 0.22, 0.05, 0.16, 'cap', 0); // a hood over the head, on two brackets
    for (const k of [-1, 1]) wbox(side, a + (k * (w + 0.06)) / 2, (yb + yt) / 2, 0.035, 0.06, yt - yb + 0.08, 0.07, 'cap', 0);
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
    wbox(side, a, yt + 0.05, 0.05, w + 0.22, 0.07, 0.12, 'cap', 0);
    wbox(side, a, ySill - 0.09, 0.07, w + 0.02, 0.12, 0.13, 'wood', 0); // a flower box under every window
    for (const k of [-0.17, 0, 0.17]) part(side, a + k, ySill, 0.09, BALL_S, 0.1, 0.07, 0.065, k ? 'leaf' : 'bloom');
    wbox(side, a, ySill, 0.04, w + 0.14, 0.05, 0.1, 'cap', 0);
    // porthole: cream ring, dark louvred vent
    part(side, a, y0 + 1.55, 0.015, RING, 0.11, 0.11, 0.15, 'cap');
    part(side, a, y0 + 1.55, 0.006, CYL8, 0.1, 0.02, 0.1, 'frame', { rx: Math.PI / 2 });
    for (const k of [-1, 0, 1]) wbox(side, a, y0 + 1.55 + k * 0.045, 0.02, 0.15, 0.015, 0.02, 'mull', 0);
  };
  const windowFn = [window0, window1, window2][variant];
  const pilaster = (side, a) => { // a buttress: a stone foot, the shaft, a stone head under the corbels
    wbox(side, a, y0 + (SHELL_H + 0.3) / 2, 0.05, 0.2, SHELL_H - 0.3, 0.13, wallDk, 0, { pat: wallPat === 1 ? 1 : 0 });
    wbox(side, a, y0 + 0.43, 0.06, 0.26, 0.12, 0.17, 'cap', 0);
    wbox(side, a, top - 0.25, 0.06, 0.26, 0.07, 0.17, 'cap', 0);
  };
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
  let boardZ = 0;
  const wash = []; // lamps over the deck: [x, z, reach m, strength]
  const OCT = new THREE.OctahedronGeometry(1, 0);
  const numeral = (x, z) => signQ.push({ kind: 'num', x, z });
  // round 12: the billboard. It stands on the north edge of the roof on a lattice you can see, over everything else on the
  // roof and in front of the park, the street or the river, so from the block camera it never covers its own building.
  const board = (x, lift = 0.8) => {
    const w = BOARD_W, h = BOARD_M, tilt = -0.3, z = -hd + 0.62, y = rt + lift + (h / 2) * Math.cos(tilt), zb = z - 0.05;
    const on = (u, v, out = 0) => [x + u, y + v * Math.cos(tilt) + out * Math.sin(-tilt), z + v * Math.sin(tilt) + out * Math.cos(tilt)]; // a point on the board's own face
    const bar = (a, b, r, role) => { const dx = b[0] - a[0], dy = b[1] - a[1], dz2 = b[2] - a[2], L = Math.hypot(dx, dy, dz2), q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(dx / L, dy / L, dz2 / L)); add(BOX, new THREE.Matrix4().compose(new THREE.Vector3((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2), q, new THREE.Vector3(r, L, r)), role); };
    // the scaffold: six raking posts, a rail top and bottom, crossed braces between them, back stays, a catwalk
    const n = 5, back = (u, v) => on(u, v, -0.13), foot = (u) => [x + u, rt, zb + 0.06];
    for (let k = 0; k <= n; k++) {
      const u = -w / 2 + 0.35 + (k * (w - 0.7)) / n;
      bar(foot(u), back(u, h / 2 - 0.06), 0.075, 'steel');
      bar([x + u, rt, -hd + 0.27], back(u, h * 0.2), 0.045, 'steel');
      B(x + u, rt + 0.05, zb + 0.06, 0.24, 0.1, 0.24, 'capDk', 0.02);
      if (k < n) {
        const u2 = u + (w - 0.7) / n, lo = [x + u, rt + 0.1, zb + 0.05], lo2 = [x + u2, rt + 0.1, zb + 0.05], hi = back(u, -h / 2), hi2 = back(u2, -h / 2);
        bar(lo, hi2, 0.04, 'steel'); bar(lo2, hi, 0.04, 'steel');
        bar(back(u, -h / 2), back(u2, h / 2), 0.035, 'steel'); // seen from the north
      }
    }
    for (const v of [-h / 2 + 0.05, h / 2 - 0.1]) bar(back(-w / 2 + 0.2, v), back(w / 2 - 0.2, v), 0.06, 'steel');
    B(x, rt + lift - 0.16, z + 0.2, w - 0.1, 0.035, 0.36, 'woodDk', 0); // the catwalk below the board, its rail
    for (let k = 0; k <= 8; k++) bar([x - w / 2 + 0.1 + (k * (w - 0.2)) / 8, rt + lift - 0.16, z + 0.37], [x - w / 2 + 0.1 + (k * (w - 0.2)) / 8, rt + lift + 0.1, z + 0.37], 0.022, 'steel');
    bar([x - w / 2 + 0.08, rt + lift + 0.1, z + 0.37], [x + w / 2 - 0.08, rt + lift + 0.1, z + 0.37], 0.024, 'steel');
    // the board: a back plate and a deep rounded frame carrying the bulbs
    const R = (u, v, bw, bh, dd, out, role, r = 0.03) => { const p = on(u, v, out); add(rbox(bw, bh, dd, r, 1), TM(p[0], p[1], p[2], 1, 1, 1, 0, tilt), role); };
    R(0, 0, w + 0.1, h + 0.1, 0.07, -0.05, 'signBack');
    for (const s of [-1, 1]) { R(0, s * (h / 2 + 0.05), w + 0.34, 0.17, 0.17, 0.02, 'signRim' + variant, 0.05); R(s * (w / 2 + 0.05), 0, 0.17, h + 0.1, 0.17, 0.02, 'signRim' + variant, 0.05); }
    const bulb = (u, v) => { const p = on(u, v, 0.12); add(OCT, TM(p[0], p[1], p[2], 0.05, 0.05, 0.05), 'plight', { glow: 1.7, ao: false }); };
    const nu = 26, nv = 6;
    for (let k = 0; k <= nu; k++) for (const s of [-1, 1]) bulb(-w / 2 - 0.05 + (k * (w + 0.1)) / nu, s * (h / 2 + 0.05));
    for (let k = 1; k < nv; k++) for (const s of [-1, 1]) bulb(s * (w / 2 + 0.05), -h / 2 - 0.05 + (k * (h + 0.1)) / nv);
    // a crest on the middle of the frame: gear, drop, leaf, one per factory
    const c = on(0, h / 2 + 0.42, 0);
    if (variant === 0) { for (let k = 0; k < 4; k++) add(BOX, TM(c[0], c[1], c[2], 0.98, 0.2, 0.09, 0, tilt, (k * Math.PI) / 4), 'signRim0'); add(CYL20, TM(c[0], c[1], c[2], 0.38, 0.12, 0.38, 0, Math.PI / 2 + tilt), 'signRim0'); add(CYL, TM(c[0], c[1] + 0.02, c[2] + 0.06, 0.17, 0.05, 0.17, 0, Math.PI / 2 + tilt), 'neon0', { glow: 1.2, ao: false }); }
    else if (variant === 1) { add(BALL, TM(c[0], c[1] - 0.05, c[2], 0.33, 0.33, 0.14, 0, tilt), 'signRim1'); add(CONE, TM(c[0], c[1] + 0.32, c[2] - 0.1, 0.24, 0.46, 0.1, 0, tilt), 'signRim1'); add(BALL, TM(c[0], c[1] - 0.06, c[2] + 0.1, 0.17, 0.17, 0.08, 0, tilt), 'neon1', { glow: 1.2, ao: false }); }
    else { for (const s of [-1, 1]) add(BALL, TM(c[0] + s * 0.24, c[1] + 0.02, c[2], 0.36, 0.17, 0.09, 0, tilt, s * 0.62), 'signRim2'); add(BALL, TM(c[0], c[1] - 0.12, c[2] + 0.06, 0.13, 0.13, 0.08, 0, tilt), 'neon2', { glow: 1.2, ao: false }); }
    signQ.push({ kind: 'board', x, y, z, w, h, tilt });
    boardZ = z;
    for (let k = -4; k <= 4; k++) wash.push([x + k * 1.05, z + 1.0, 1.5, 0.5]);
  };
  // status lamp: a toy lighthouse head on a slim mast (cream gallery, glass lantern = the beacon mesh, red-plum cap)
  const mast = (x, z) => {
    ringAt(x, z, 0.3, 0.3);
    add(CYL, TM(x, rt + 0.07, z, 0.12, 0.14, 0.12), 'frame');
    add(CYL8, TM(x, rt + 0.62, z, 0.03, 1.1, 0.03), 'metal', { metal: true });
    add(CYL20, TM(x, rt + 1.18, z, 0.2, 0.06, 0.2), 'cap'); // gallery
    add(CYL20, TM(x, rt + 1.215, z, 0.23, 0.025, 0.23), 'capDk');
    add(CYL20, TM(x, rt + 1.25, z, 0.15, 0.06, 0.15), 'frame'); // lantern base
    for (let k = 0; k < 4; k++) { const t = (k / 4) * TAU + 0.4; add(BOX, TM(x + Math.cos(t) * 0.152, rt + 1.43, z + Math.sin(t) * 0.152, 0.022, 0.3, 0.022), 'frame'); }
    add(CYL20, TM(x, rt + 1.585, z, 0.19, 0.04, 0.19), 'awning'); // cap rim
    add(DOME, TM(x, rt + 1.6, z, 0.18, 0.16, 0.18), 'awning');
    add(BALL, TM(x, rt + 1.79, z, 0.045, 0.045, 0.045), 'cap');
    return [x, rt + 1.43, z];
  };
  // ----- round 10: roof dioramas (painted walkways, gardens, parapet lights), read from the block camera -----
  // a painted safety walkway: cream rubber tiles 0.34 m wide laid end to end with small gaps, 2.4 cm proud of the
  // deck (a coplanar decal would fight the deck in the depth buffer at block distance); a straight run a -> b
  const walkway = (x0, z0, x1, z1) => {
    const L = Math.hypot(x1 - x0, z1 - z0), n = Math.max(1, Math.round(L / 0.62)), ry = Math.atan2(-(z1 - z0), x1 - x0);
    for (let k = 0; k < n; k++) { const t = (k + 0.5) / n; add(BOX, TM(x0 + (x1 - x0) * t, rt + 0.012, z0 + (z1 - z0) * t, L / n - 0.06, 0.024, 0.34, ry), 'walk', flat); }
    ringAt((x0 + x1) / 2, (z0 + z1) / 2, Math.abs(x1 - x0) + 0.34, Math.abs(z1 - z0) + 0.34, 0.82, 0.12);
  };
  // a terracotta pot with a round shrub (now and then in flower)
  const pot = (x, z, s = 1, bloom = 0) => {
    add(CYL8, TM(x, rt + 0.09 * s, z, 0.13 * s, 0.18 * s, 0.13 * s), 'pot');
    add(CYL8, TM(x, rt + 0.185 * s, z, 0.145 * s, 0.03 * s, 0.145 * s), 'potDk');
    if (s >= 1.4) { // a little tree in a big tub: trunk and a two-blob crown, reads from the block camera
      add(CYL8, TM(x, rt + 0.42 * s, z, 0.025 * s, 0.4 * s, 0.025 * s), 'woodDk');
      add(BALL_S, TM(x, rt + 0.66 * s, z, 0.24 * s, 0.22 * s, 0.24 * s), 'leaf');
      add(BALL_S, TM(x + 0.07 * s, rt + 0.78 * s, z - 0.04 * s, 0.15 * s, 0.14 * s, 0.15 * s), 'leaf2');
      ringAt(x, z, 0.5 * s, 0.5 * s, 0.55, 0.3);
      return;
    }
    add(BALL_S, TM(x, rt + 0.3 * s, z, 0.17 * s, 0.15 * s, 0.17 * s), bloom ? 'leaf2' : 'leaf');
    if (bloom) for (const [dx, dz] of [[0.07, 0.05], [-0.06, 0.07], [0.02, -0.08]]) add(BALL_S, TM(x + dx * s, rt + 0.4 * s, z + dz * s, 0.045 * s, 0.04 * s, 0.045 * s), bloom > 1 ? 'bloomB' : 'bloom');
    ringAt(x, z, 0.3 * s, 0.3 * s, 0.6, 0.14);
  };
  // a raised timber bed of shrubs
  const bed = (x, z, w, dd) => {
    B(x, rt + 0.1, z, w, 0.2, dd, 'woodDk', 0.03);
    B(x, rt + 0.2, z, w - 0.08, 0.02, dd - 0.08, 'potDk', 0.01);
    const n = Math.max(2, Math.round(w / 0.32));
    for (let k = 0; k < n; k++) add(BALL_S, TM(x - w / 2 + (k + 0.5) * (w / n), rt + 0.3, z + ((k % 2) - 0.5) * dd * 0.2, 0.19, 0.15, Math.min(0.19, dd * 0.42)), k % 3 === 1 ? 'leaf2' : 'leaf');
    ringAt(x, z, w, dd, 0.55, 0.2);
  };
  // p8: the same bed running along z (w across x)
  const bedZ = (x, z, w, dd) => {
    B(x, rt + 0.1, z, w, 0.2, dd, 'woodDk', 0.03);
    B(x, rt + 0.2, z, w - 0.08, 0.02, dd - 0.08, 'potDk', 0.01);
    const n = Math.max(2, Math.round(dd / 0.32));
    for (let k = 0; k < n; k++) add(BALL_S, TM(x + ((k % 2) - 0.5) * w * 0.2, rt + 0.3, z - dd / 2 + (k + 0.5) * (dd / n), Math.min(0.19, w * 0.42), 0.15, 0.19), k % 3 === 1 ? 'leaf2' : k % 4 === 3 ? 'bloom' : 'leaf');
    ringAt(x, z, w, dd, 0.55, 0.2);
  };
  // p8: a big rooftop condenser: a low plinth, a rounded cabinet with grille lines, two fans under cream guards
  const acBig = (x, z) => {
    ringAt(x, z, 1.2, 0.85, 0.5, 0.36);
    ringAt(x + 0.32, z - 0.36, 1.1, 0.8, 0.64, 0.42); // polish round 2: its baked shadow, away from the sun
    add(rbox(1.16, 0.06, 0.8, 0.02, 1), TM(x, rt + 0.03, z), 'acDk', { metal: true });
    add(rbox(1.08, 0.42, 0.72, 0.06, 2), TM(x, rt + 0.27, z), 'ac', { metal: true });
    for (let k = -3; k <= 3; k++) add(BOX, TM(x + k * 0.13, rt + 0.26, z + 0.365, 0.03, 0.3, 0.012), 'acDk', { metal: true });
    for (const e of [-0.26, 0.26]) {
      add(CYL, TM(x + e, rt + 0.482, z, 0.24, 0.02, 0.24), 'fanWell', { metal: true, ao: false }); // a dark fan well under the guard
      add(RING, TM(x + e, rt + 0.5, z, 0.25, 0.25, 0.1, 0, Math.PI / 2), 'fanRing', { metal: true });
      add(BOX, TM(x + e, rt + 0.505, z, 0.42, 0.012, 0.05, 0.5), 'acDk', { metal: true });
      add(BOX, TM(x + e, rt + 0.505, z, 0.42, 0.012, 0.05, 2.07), 'acDk', { metal: true });
      add(CYL8, TM(x + e, rt + 0.51, z, 0.05, 0.02, 0.05), 'fanRing', { metal: true });
    }
  };
  // a timber deck with a bench on it
  const deck = (x, z, w, dd) => {
    B(x, rt + 0.02, z, w, 0.04, dd, 'deck', 0.015);
    for (let k = 1; k < Math.round(w / 0.3); k++) add(BOX, TM(x - w / 2 + k * 0.3, rt + 0.041, z, 0.015, 0.004, dd - 0.06), 'woodDk', flat);
  };
  const bench = (x, z, ry = 0) => {
    add(BOX, TM(x, rt + 0.14, z, 0.6, 0.04, 0.18, ry), 'wood');
    add(BOX, TM(x - Math.sin(ry) * 0.08, rt + 0.24, z - Math.cos(ry) * 0.08, 0.6, 0.14, 0.035, ry), 'wood');
    for (const e of [-0.24, 0.24]) add(BOX, TM(x + Math.cos(ry) * e, rt + 0.07, z - Math.sin(ry) * e, 0.04, 0.14, 0.16, ry), 'frame');
  };
  // a string of little warm bulbs, sagging between two points
  const bulbs = (a, b, n, sag = 0.1) => { for (let k = 0; k < 4; k++) { const t = (k + 0.5) / 4; wash.push([a[0] + (b[0] - a[0]) * t, a[2] + (b[2] - a[2]) * t, 1.3, 0.5]); } for (let k = 0; k <= n; k++) { const t = k / n; add(OCT, TM(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t - sag * 4 * t * (1 - t), a[2] + (b[2] - a[2]) * t, 0.028, 0.034, 0.028), 'plight', { glow: 1.1, ao: false }); } };
  // parapet lights: little warm lamps along the cream cap all round the roof, so at night each roof is outlined
  const parapetLights = () => {
    const y = top + ph + 0.09;
    for (const s of [-1, 1]) {
      const nx = Math.round((d.w - 0.6) / 1.15), nz = Math.round((d.d - 0.6) / 1.15);
      for (let k = 0; k <= nx; k++) add(OCT, TM(-hw + 0.3 + (k * (d.w - 0.6)) / nx, y, s * (hd - 0.11), 0.045, 0.04, 0.045), 'plight', { glow: 1.1, ao: false });
      for (let k = 1; k < nz; k++) add(OCT, TM(s * (hw - 0.11), y, -hd + 0.3 + (k * (d.d - 0.6)) / nz, 0.045, 0.04, 0.045), 'plight', { glow: 1.1, ao: false });
    }
  };

  let mastAt;
  if (variant === 0) {
    // ----- building 1: a true sawtooth (polish round 2: five teeth, 0.98 m tall, each glazed face leaning back 0.24 m
    // toward the north so it reads as a lit band from the block camera; cream trim up every gable edge so the zigzag
    // profile shows at both ends; slopes shaded dark in the valley to light at the ridge; dark valley gutters) -----
    const L = 13.0, xc = 1.95, td = 1.58, th = 0.98, lean = 0.24, ta = Math.atan2(lean, th), sl = Math.atan2(th, td - lean);
    for (let i = 0; i < 5; i++) {
      const zc = -4.0 + i * td, zs = zc + td / 2, zr = zs - lean; // zs: the glazed face's foot, zr: the ridge
      ringAt(xc, zc, L, td, 0.5, 0.3);
      add(toothLean(L, td, th, lean), TM(xc, rt, zc), saw, { pat: 3, ao: (x, y, z) => (y < rt + 0.04 ? 0.5 : 0.52 + 0.62 * smooth(rt, rt + th, y)) });
      // the glazing on the leaning face, just proud of it, with mullions and a transom
      const nz = Math.cos(ta) * 0.014, ny = Math.sin(ta) * 0.014, g0 = 0.08, g1 = th - 0.09;
      const at = (y) => [zs - (lean * y) / th + nz, rt + y + ny];
      const [za, ya] = at(g0), [zb, yb] = at(g1);
      glassQuad([[xc - L / 2 + 0.12, ya, za], [xc + L / 2 - 0.12, ya, za], [xc + L / 2 - 0.12, yb, zb], [xc - L / 2 + 0.12, yb, zb]]);
      const [zm, ym] = at((g0 + g1) / 2);
      for (let k = 1; k < 13; k++) add(BOX, TM(xc - L / 2 + (k * L) / 13, ym, zm + nz, 0.035, g1 - g0 + 0.02, 0.03, 0, -ta), 'mull');
      add(BOX, TM(xc, ym, zm + nz, L - 0.2, 0.025, 0.03, 0, -ta), 'mull');
      B(xc, rt + 0.05, zs + 0.01, L, 0.07, 0.07, 'cap', 0.02); // sill
      add(CYL8, TM(xc, rt + th - 0.02, zr, 0.05, L + 0.04, 0.05, 0, 0, Math.PI / 2), 'cap'); // rounded ridge cap
      // cream trim up both gable edges of the tooth (slope and glazed face), so the zigzag reads at the ends
      for (const e of [-1, 1]) {
        const xe = xc + e * (L / 2 + 0.005), ls = Math.hypot(td - lean, th), lg = Math.hypot(lean, th);
        add(BOX, TM(xe, rt + th / 2, zc - td / 2 + (td - lean) / 2, 0.06, 0.05, ls, 0, -sl), 'cap', { ao: false });
        add(BOX, TM(xe, rt + th / 2, zs - lean / 2, 0.06, lg, 0.05, 0, -ta), 'cap', { ao: false });
      }
      // a dark valley gutter at the foot of each glazed face
      if (i < 4) B(xc, rt + 0.03, zs + 0.06, L - 0.1, 0.05, 0.14, roofDk, 0.02);
    }
    // chimney: square brick base, round tapering shaft, cream band near the top, dark crown
    // round 12: a tall pair, the smaller one leaning on the big one's shoulder; cream band, corbelled crown, a hot mouth
    const cx = -7.35, cz = -3.75, ch = 5.7;
    const stack = (x, z, h, r) => {
      const b = r * 2.5, y1 = rt + 0.6;
      ringAt(x, z, b, b, 0.5, 0.45);
      B(x, rt + 0.3, z, b, 0.6, b, wallDk, 0.06, { pat: 1 });
      B(x, y1 + 0.02, z, b + 0.08, 0.08, b + 0.08, 'cap', 0.03);
      add(new THREE.CylinderGeometry(r * 0.76, r, h, 20, 5), TM(x, y1 + h / 2, z), wall, { pat: 1 });
      add(CYL20, TM(x, y1 + h * 0.8, z, r * 0.86, h * 0.09, r * 0.86), 'cap');
      add(CYL20, TM(x, y1 + h * 0.72, z, r * 0.88, 0.07, r * 0.88), 'capDk');
      for (const [k, q] of [[0, 0.9], [0.09, 1], [0.18, 0.94]]) add(CYL20, TM(x, y1 + h + k, z, r * q, 0.1, r * q), k === 0.09 ? wall : wallDk);
      add(CYL20, TM(x, y1 + h + 0.235, z, r * 0.7, 0.012, r * 0.7), 'ember', { glow: 0.9, ao: false });
      return y1 + h + 0.26;
    };
    const smokeY = stack(cx, cz, ch, 0.52), smokeY2 = stack(-5.85, -4.35, 3.9, 0.36);
    numeral(-6.7, 0.7);
    hatch(-7.2, 3.6);
    for (const x of [-2.4, 5.8]) ac(x, 4.25);
    for (const x of [0.4, 3.3]) vent(x, 4.3);
    board(2.0);
    mastAt = mast(-hw + 0.85, hd - 0.95); // south-west corner, clear of the chimney from every block camera
    emit.push([cx, smokeY, cz, 18, 0, 1.25], [-5.85, smokeY2, -4.35, 9, 0, 0.8], [0.4, rt + 0.36, 4.3, 4, 1, 0.6], [3.3, rt + 0.36, 4.3, 4, 1, 0.6]);
    // round 10: a rooftop garden between the chimney and the numeral (a deck, a raised bed, pots, a bench under a
    // string of bulbs), pots at the east end of the south walk, and cream walkways from the hatch along the south
    // edge and up the west side of the sawtooth
    deck(-6.85, -1.75, 3.1, 2.0);
    bed(-6.85, -2.55, 2.6, 0.36);
    bench(-6.6, -1.35, 0);
    for (const [x, z, s, b] of [[-8.15, -2.3, 1.5, 0], [-8.25, -1.15, 0.85, 1], [-5.55, -1.0, 1.1, 2], [-5.5, -2.3, 0.9, 1], [-7.6, -0.95, 0.8, 0]]) pot(x, z, s, b);
    for (const k of [-1, 1]) add(CYL8, TM(-6.85 + k * 1.45, rt + 0.42, -0.82, 0.022, 0.84, 0.022), 'frame');
    bulbs([-8.3, rt + 0.82, -0.82], [-5.4, rt + 0.82, -0.82], 14, 0.12);
    for (const [x, z, s, b] of [[7.2, 4.3, 1, 1], [7.75, 4.55, 0.85, 2], [8.3, 4.3, 1.45, 0], [7.8, 3.95, 0.8, 1]]) pot(x, z, s, b);
    walkway(-6.75, 3.55, 8.6, 3.55);
    walkway(-4.88, -4.85, -4.88, 3.3);
  } else if (variant === 1) {
    // ----- building 2: a raised monitor roof down the middle, a timber water tower on stilts -----
    // polish round 2: 1.0 m tall (was 0.8) with a 0.5 m gabled roof, its walls shaded dark at the deck, and a soft
    // baked shadow cast across the gravel to the north-east (away from the sun), so it stands up off the deck
    const L = 12.4, xc = -1.4, mz = -0.7, mw = 2.4, mh = 1.0, rh2 = 0.5;
    ringAt(xc, mz, L, mw, 0.42, 0.45);
    ringAt(xc + 0.35, mz - 1.05, L + 0.2, mw * 0.55, 0.62, 0.7);
    add(rbox(L, mh, mw, 0.05, 1), TM(xc, rt + mh / 2, mz), 'wall1', { ao: (x, y) => 0.5 + 0.5 * smooth(rt, rt + mh * 0.75, y) });
    for (const s of [-1, 1]) {
      const zs = mz + s * (mw / 2 + 0.012);
      glassQuad([[xc - L / 2 + 0.2, rt + 0.1, zs], [xc + L / 2 - 0.2, rt + 0.1, zs], [xc + L / 2 - 0.2, rt + mh - 0.1, zs], [xc - L / 2 + 0.2, rt + mh - 0.1, zs]]);
      for (let k = 1; k < 16; k++) B(xc - L / 2 + (k * L) / 16, rt + mh / 2, zs, 0.035, mh - 0.16, 0.03, 'mull', 0);
      B(xc, rt + 0.08, zs + s * 0.02, L - 0.1, 0.05, 0.06, 'cap', 0.02);
    }
    // its roof: two soft slopes with an overhang and a rounded ridge
    add(tooth(L + 0.3, mw / 2 + 0.18, rh2), TM(xc, rt + mh, mz - mw / 4 - 0.04), saw, { ao: (x, y) => 0.72 + 0.28 * smooth(rt + mh, rt + mh + rh2, y) }); // north slope, in shade
    add(tooth(L + 0.3, mw / 2 + 0.18, rh2), TM(xc, rt + mh, mz + mw / 4 + 0.04, 1, 1, 1, Math.PI), saw, { ao: (x, y) => 0.95 + 0.25 * smooth(rt + mh, rt + mh + rh2, y) }); // south slope, sunlit
    add(CYL8, TM(xc, rt + mh + rh2 - 0.03, mz, 0.06, L + 0.34, 0.06, 0, 0, Math.PI / 2), 'cap');
    B(xc, rt + mh + 0.01, mz, L + 0.34, 0.05, mw + 0.42, roofDk, 0.02);
    // p8: five skylights let into the monitor's south slope (warm at night with the clerestory), cream curbs
    {
      const ze = mz + mw / 4 + 0.04 + (mw / 2 + 0.18) / 2, zr2 = ze - (mw / 2 + 0.18), sl = (z) => rt + mh + rh2 * (ze - z) / (mw / 2 + 0.18) + 0.014;
      for (let k = 0; k < 5; k++) {
        const x = xc - L / 2 + 1.25 + k * ((L - 2.5) / 4), za = ze - 0.25, zb = zr2 + 0.32;
        glassQuad([[x - 0.72, sl(za), za], [x + 0.72, sl(za), za], [x + 0.72, sl(zb), zb], [x - 0.72, sl(zb), zb]]);
        const a = Math.atan2(rh2, mw / 2 + 0.18), zc = (za + zb) / 2, len = Math.hypot(za - zb, sl(zb) - sl(za));
        for (const e of [-0.76, 0.76]) add(BOX, TM(x + e, sl(zc) + 0.01, zc, 0.06, 0.035, len + 0.06, 0, a), 'cap');
        add(BOX, TM(x, sl(zc) + 0.012, zc, 0.025, 0.02, len, 0, a), 'mull');
      }
    }
    // water tower: four timber legs with braces, a platform, a slatted tank with hoops, a conical cap
    const tx = 6.35, tz = -2.5, lh = 2.05, tr = 0.95, tH = 1.45, lg = 0.68; // round 12: a real tower, half as big again
    ringAt(tx, tz, 1.8, 1.8, 0.5, 0.5);
    for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      add(CYL8, TM(tx + a * lg, rt + lh / 2, tz + b * lg, 0.06, lh, 0.06), 'woodDk');
      B(tx + a * lg, rt + 0.05, tz + b * lg, 0.2, 0.1, 0.2, 'capDk', 0.02);
    }
    for (const [ax, az, ry] of [[0, -lg, 0], [0, lg, 0], [-lg, 0, Math.PI / 2], [lg, 0, Math.PI / 2]]) {
      for (const yb of [0.3, 0.95]) { add(BOX, TM(tx + ax, rt + lh * yb * 0.62 + 0.2, tz + az, 1.6, 0.04, 0.04, ry, 0, 0.6), 'woodDk'); add(BOX, TM(tx + ax, rt + lh * yb * 0.62 + 0.2, tz + az, 1.6, 0.04, 0.04, ry, 0, -0.6), 'woodDk'); }
    }
    add(CYL20, TM(tx, rt + lh + 0.03, tz, tr + 0.24, 0.07, tr + 0.24), 'woodDk');
    for (let k = 0; k < 16; k++) { const a = (k / 16) * TAU; add(OCT, TM(tx + Math.cos(a) * (tr + 0.25), rt + lh - 0.02, tz + Math.sin(a) * (tr + 0.25), 0.045, 0.05, 0.045), 'plight', { glow: 1.3, ao: false }); }
    for (let k = 0; k < 4; k++) wash.push([tx, tz + 0.6, 2.2, 0.35]);
    add(new THREE.CylinderGeometry(tr, tr + 0.03, tH, 22, 2), TM(tx, rt + lh + 0.06 + tH / 2, tz), 'wood', { pat: 2 });
    for (const k of [0.15, 0.5, 0.85]) add(CYL20, TM(tx, rt + lh + 0.06 + tH * k, tz, tr + 0.025, 0.03, tr + 0.025), 'frame');
    add(CONE, TM(tx, rt + lh + 0.06 + tH + 0.27, tz, tr + 0.16, 0.66, tr + 0.16), saw);
    add(BALL, TM(tx, rt + lh + 0.06 + tH + 0.64, tz, 0.09, 0.09, 0.09), 'cap');
    for (const k of [-1, 1]) add(BOX, TM(tx + k * 0.12, rt + (lh + tH) / 2, tz + tr + 0.05, 0.025, lh + tH, 0.025), 'frame'); // ladder
    for (let k = 1; k < 12; k++) add(BOX, TM(tx, rt + (k * (lh + tH)) / 12, tz + tr + 0.05, 0.24, 0.018, 0.018), 'frame');
    // two square roof lanterns on the south side
    for (const x of [-4.6, 0.8]) {
      ringAt(x, 3.1, 1.3, 1.3);
      B(x, rt + 0.13, 3.1, 1.3, 0.26, 1.3, 'capDk', 0.06, { seg: 2 });
      glassQuad([[x - 0.5, rt + 0.27, 3.55], [x + 0.5, rt + 0.27, 3.55], [x + 0.5, rt + 0.37, 2.65], [x - 0.5, rt + 0.37, 2.65]]);
      B(x, rt + 0.32, 3.1, 0.03, 0.03, 0.95, 'mull', 0);
    }
    // p8: three big condenser units with twin fans along the north edge (were four small ones)
    for (const x of [-6.2, -2.4, 1.4]) acBig(x, -3.85);
    // p8: timber planter beds down the west edge and pots along the middle walkway
    for (const z of [-2.7, -0.55, 1.6]) bedZ(-8.6, z, 0.4, 1.7);
    for (const [x, b] of [[-5.6, 1], [-2.9, 2], [-0.2, 0], [2.5, 1]]) pot(x, 1.55, 0.95, b);
    numeral(6.2, 1.6);
    hatch(3.7, 3.2);
    vent(-7.6, 1.6); vent(8.3, 0.2);
    board(-1.8);
    mastAt = mast(hw - 0.9, -hd + 0.9);
    // round 10: a roof-garden corner in the south-east (a deck under a little timber pergola hung with bulbs, a bed,
    // pots and a bench) and cream walkways: along the north edge past the AC units, south of the monitor, up to the hatch
    deck(6.75, 4.05, 3.4, 1.85);
    for (const [x, z] of [[5.15, 3.25], [8.35, 3.25], [5.15, 4.85], [8.35, 4.85]]) add(CYL8, TM(x, rt + 0.45, z, 0.03, 0.9, 0.03), 'woodDk');
    for (const z of [3.25, 4.85]) add(BOX, TM(6.75, rt + 0.92, z, 3.36, 0.05, 0.05), 'woodDk');
    for (let k = 0; k < 6; k++) add(BOX, TM(5.3 + k * 0.58, rt + 0.96, 4.05, 0.04, 0.035, 1.75), 'wood');
    bulbs([5.15, rt + 0.86, 4.05], [8.35, rt + 0.86, 4.05], 14, 0.1);
    bed(6.75, 4.7, 2.4, 0.32);
    bench(6.4, 3.7, Math.PI);
    for (const [x, z, s, b] of [[5.45, 3.5, 1, 1], [8.05, 3.55, 0.9, 2], [8.1, 4.3, 1.05, 0], [5.4, 4.35, 0.85, 2]]) pot(x, z, s, b);
    walkway(-8.4, -4.75, 5.3, -4.75);
    walkway(-7.2, 1.12, 4.4, 1.12);
    walkway(3.7, 1.3, 3.7, 2.8);
    emit.push([-7.6, rt + 0.36, 1.6, 7, 1, 0.8], [8.3, rt + 0.36, 0.2, 7, 1, 0.8], [-4.2, rt + mh + 0.4, mz, 6, 1, 0.65], [2.0, rt + mh + 0.4, mz, 6, 1, 0.65]);
  } else {
    // ----- building 3: three corrugated barrel vaults, a greenhouse and a solar strip -----
    const L = 11.2, xc = -2.6, rz = 1.42, vh = 0.92;
    for (const vz of [-3.25, 0, 3.25]) {
      ringAt(xc, vz, L, rz * 2, 0.5, 0.3);
      // p8: baked shading across each vault (light along the crest, darker into the valleys), so the barrels read round
      // polish round 2: a stronger crest highlight (dark valleys 0.42, a bright band along the top 1.3)
      add(HALFCYL, TM(xc, rt, vz, vh, L, rz, 0, 0, Math.PI / 2), saw, { metal: true, pat: 3, ao: (x, y) => 0.42 + 0.88 * Math.pow(smooth(rt + 0.05, rt + vh, y), 1.7) });
      for (const s of [-1, 1]) {
        add(HALFDISC, TM(xc + s * (L / 2), rt, vz, rz, vh, 1, s > 0 ? Math.PI / 2 : -Math.PI / 2), 'wall2', { pat: 2 });
        add(ARCH, TM(xc + s * (L / 2 + 0.01), rt, vz, rz + 0.02, vh + 0.02, 0.5, Math.PI / 2), 'cap');
      }
      // p8: nine cream ribs (were seven in the roof colour), so the vaults read as framed barrels from the block camera
      for (let k = 0; k <= 8; k++) add(HALFTUBE, TM(xc - L / 2 + 0.15 + (k * (L - 0.3)) / 8, rt, vz, vh + 0.025, 0.07, rz + 0.025, 0, 0, Math.PI / 2), 'cap', { metal: true });
      // round 10: skylight strips along the crest (three long lights, 3 m each, was 1.8), each with a cream curb and
      // glazing bars, so the vaults read as lit ribbons at night
      const cy = rt + vh + 0.042;
      for (const sx of [-3.55, 0, 3.55]) {
        glassQuad([[xc + sx - 1.5, cy, vz + 0.22], [xc + sx + 1.5, cy, vz + 0.22], [xc + sx + 1.5, cy, vz - 0.22], [xc + sx - 1.5, cy, vz - 0.22]]);
        B(xc + sx, rt + vh, vz, 3.06, 0.06, 0.54, 'cap', 0.02);
        for (let k = -2; k <= 2; k++) add(BOX, TM(xc + sx + k * 0.6, cy + 0.006, vz, 0.025, 0.012, 0.46), 'mull');
      }
    }
    // valley gutters between the vaults
    for (const vz of [-1.625, 1.625]) {
      B(xc, rt + 0.06, vz, L + 0.1, 0.1, 0.3, roofDk, 0.03, { metal: true });
    }
    // greenhouse: cream frame, pitched glass roof, glass walls
    const gx = 6.45, gz = -3.1, gw = 3.9, gd = 2.4, gh = 0.95, gr = 0.72; // round 12: half as big again, the lantern of this roof
    wash.push([gx - 1, gz + 1.7, 1.9, 0.8], [gx + 1, gz + 1.7, 1.9, 0.8], [gx - 2.6, gz, 1.6, 0.7]);
    ringAt(gx, gz, gw, gd, 0.5, 0.35);
    B(gx, rt + 0.06, gz, gw + 0.08, 0.12, gd + 0.08, 'capDk', 0.03);
    const g0 = rt + 0.12, g1 = g0 + gh, x0 = gx - gw / 2, x1 = gx + gw / 2, z0 = gz - gd / 2, z1 = gz + gd / 2;
    glassQuad([[x0, g0, z1], [x1, g0, z1], [x1, g1, z1], [x0, g1, z1]], 2);
    glassQuad([[x1, g0, z1], [x1, g0, z0], [x1, g1, z0], [x1, g1, z1]], 2);
    glassQuad([[x0, g0, z0], [x0, g0, z1], [x0, g1, z1], [x0, g1, z0]], 2);
    glassQuad([[x0, g1, z1], [x1, g1, z1], [x1, g1 + gr, gz], [x0, g1 + gr, gz]], 2);
    glassQuad([[x1, g1, z0], [x0, g1, z0], [x0, g1 + gr, gz], [x1, g1 + gr, gz]], 2);
    for (let k = 0; k <= 7; k++) {
      const x = x0 + (k * gw) / 7;
      for (const z of [z0, z1]) B(x, (g0 + g1) / 2, z, 0.04, gh, 0.04, 'cap', 0);
      for (const s of [-1, 1]) add(BOX, TM(x, g1 + gr / 2, gz + (s * gd) / 4, 0.04, 0.04, Math.hypot(gd / 2, gr), 0, s * Math.atan2(gr, gd / 2)), 'cap');
    }
    for (const y of [g1]) for (const z of [z0, z1]) B(gx, y, z, gw, 0.04, 0.04, 'cap', 0);
    B(gx, g1 + gr, gz, gw + 0.04, 0.05, 0.05, 'cap', 0);
    for (const k of [-1, 1]) B(x0 + 0.01, (g0 + g1) / 2, gz + (k * gd) / 4, 0.04, gh, 0.04, 'cap', 0);
    // solar strip: tilted dark panels on low frames, facing south
    for (let k = 0; k < 8; k++) { // round 10: two rows (was one)
      const x = 5.0 + (k % 4) * 0.95, z = k < 4 ? 3.9 : 3.02;
      ringAt(x, z, 0.85, 0.75, 0.6, 0.2);
      add(rbox(0.86, 0.035, 0.66, 0.015, 1), TM(x, rt + 0.24, z, 1, 1, 1, 0, 0.42), 'solar', { metal: true, pat: 3 });
      add(rbox(0.9, 0.03, 0.7, 0.012, 1), TM(x, rt + 0.225, z, 1, 1, 1, 0, 0.42), 'cap');
      for (const s of [-1, 1]) add(BOX, TM(x, rt + 0.12 + s * -0.06, z + s * 0.26, 0.6, 0.24 + s * -0.12, 0.03), 'frame');
    }
    numeral(6.2, 0.6);
    hatch(4.0, 2.2);
    for (const z of [-1.3, 2.0]) vent(8.2, z);
    board(-2.6);
    mastAt = mast(hw - 0.9, hd - 1.2);
    // round 10: potted seedlings set out along the greenhouse's south side, a bench, and cream walkways down the
    // east ends of the vaults and across to the greenhouse door
    for (const [x, z, s, b] of [[5.0, -1.6, 0.8, 1], [5.6, -1.62, 0.75, 0], [6.2, -1.6, 0.85, 2], [6.8, -1.62, 0.75, 1], [7.4, -1.6, 0.8, 0]]) pot(x, z, s, b);
    walkway(3.45, -4.9, 3.45, 4.9);
    walkway(3.65, -1.2, 7.9, -1.2);
    emit.push([8.2, rt + 0.36, -1.3, 7, 1, 0.8], [8.2, rt + 0.36, 2.0, 7, 1, 0.8], [gx, g1 + gr + 0.05, gz, 7, 1, 0.7], [xc, rt + vh + 0.1, 0, 5, 1, 0.6]);
  }

  parapetLights();
  // polish round 2: building 2's coping carries a thin warm lit strip along its inner edge (night only)
  if (variant === 1) for (const sg of [-1, 1]) {
    add(BOX, TM(0, top + ph + 0.074, sg * (hd - 0.24), d.w - 0.5, 0.012, 0.035), 'plight', { glow: 0.5, ao: false });
    add(BOX, TM(sg * (hw - 0.24), top + ph + 0.074, 0, 0.035, 0.012, d.d - 0.5), 'plight', { glow: 0.5, ao: false });
  }

  {
    const step = 0.45, nx = Math.ceil((2 * ix) / step), nz = Math.ceil((2 * iz) / step);
    const deck = new THREE.PlaneGeometry(2 * ix, 2 * iz, nx, nz);
    deck.rotateX(-Math.PI / 2);
    deck.translate(0, rt, 0);
    deckLight(deck, ix, iz, occ, wash);
    deck.deleteAttribute('uv');
    add(deck, new THREE.Matrix4(), roof, { pat: variant === 1 ? 5 : 4 }); // polish round 2: building 2's deck is gravel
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
    add(BALL_S, TM(p[0], p[1], p[2], 0.05, 0.065, 0.05), 'lampHead', { glow: 0.75 }); // polish round 3: a small lit dot (was 1.6, a bloom disc)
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
  wins.sort((a, b) => (a.kind ? 1 : 0) - (b.kind ? 1 : 0)); // wall glass first, then roof glass: two meshes share one buffer
  let nv = 0, wallVerts = 0;
  for (const w of wins) { nv += w.tris.length; if (!w.kind) wallVerts += w.tris.length; }
  // per vertex: position, gy (0 at the sill, 1 at the head), aWin (window seed, u across the glass, kind) and aLid
  // (roof glass lifts off with the lid; wall glass dissolves with the walls)
  const { pos, gy, win, wlid, start, count } = glassArrays(wins, nv, mulberry(777 + variant));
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
    body: mergeKit(body, aoFn, top + 0.005), metal: mergeKit(metal, aoFn, top + 0.005),
    winPos: new THREE.BufferAttribute(pos, 3), winAttr: new THREE.BufferAttribute(win, 3), winLid: new THREE.BufferAttribute(wlid, 1), winGYA: new THREE.BufferAttribute(gy, 1), winVerts: nv, wallVerts, boardZ, winGY: gy, winStart: start, winLen: count, winCount: wins.length, sky: wins.map((w) => w.kind),
    order: wins.map(() => rnd()), shade: wins.map(() => 0.8 + rnd() * 0.3),
    sign: signGeo, pool: poolGeo, drop: shadeGeo, truck: truckGeometry(), mast: mastAt, height: top + 0.6,
    emit, top, rt, board: signQ.find((s) => s.kind === 'board'), parapet: top + ph + 0.07, hw, hd,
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

// ---------- shared effects: halos, beams, rings, smoke, steam, dust, exhaust (visual round 7) ----------
// Two instanced quads shared by every shell: GLOW (additive: beacon halos, the running beam, roof light pools, the
// done "ding" rings, truck hazards) and PUFF (soft alpha: chimney smoke, vent steam, the failed wisp, lid dust, truck
// exhaust, the day beacon core). Every instance is a closed-form function of time, so nothing is simulated or
// allocated per frame: a shell writes its own slot range each update. Shapes are drawn in the fragment shader.
//   aP = (x, y, z, size)  aC = (r, g, b, a) linear colour  aK = (shape 0 glow / 1 ring / 2 puff / 3 disc, mode 0
//   camera-facing / 1 flat on the ground / 2 beam along a yaw, angle, seed)
const FX_VS = `
attribute vec4 aP; attribute vec4 aC; attribute vec4 aK;
varying vec2 vUv; varying vec4 vC; varying vec4 vK;
void main() {
  vUv = position.xy; vC = aC; vK = aK;
  vec4 mv;
  float c = cos( aK.z ), s = sin( aK.z );
  if ( aK.y < 0.5 ) {
    mv = viewMatrix * vec4( aP.xyz, 1.0 );
    mv.xy += vec2( c * position.x - s * position.y, s * position.x + c * position.y ) * aP.w;
  } else if ( aK.y < 1.5 ) {
    mv = viewMatrix * vec4( aP.xyz + vec3( c * position.x - s * position.y, 0.0, s * position.x + c * position.y ) * aP.w, 1.0 );
  } else {
    vec3 d = normalize( vec3( c, -0.16, s ) );
    vec3 side = normalize( cross( d, normalize( cameraPosition - aP.xyz ) ) );
    float u = position.x + 0.5;
    mv = viewMatrix * vec4( aP.xyz + d * u * aP.w + side * position.y * aP.w * ( 0.06 + 0.42 * u ), 1.0 );
    vUv = vec2( u, position.y * 2.0 );
  }
  if ( aC.a <= 0.0 ) mv = vec4( 0.0, 0.0, 2.0, 1.0 ); // unused slot: behind the camera, clipped
  gl_Position = projectionMatrix * mv;
}`;
const FX_FS = `
varying vec2 vUv; varying vec4 vC; varying vec4 vK;
void main() {
  float a;
  vec3 col = vC.rgb;
  if ( vK.y > 1.5 ) {
    a = smoothstep( 0.0, 0.1, vUv.x ) * pow( max( 1.0 - vUv.x, 0.0 ), 1.7 ) * exp( -vUv.y * vUv.y * 3.0 );
  } else {
    float r = length( vUv ) * 2.0;
    if ( vK.x < 0.5 ) a = exp( -r * r * 30.0 ) * 0.9 + exp( -r * r * 7.0 ) * 0.45 + pow( max( 0.0, 1.0 - r ), 2.0 ) * 0.22;
    else if ( vK.x < 1.5 ) a = exp( -( r - 0.8 ) * ( r - 0.8 ) / 0.005625 ) * ( 1.0 - smoothstep( 0.92, 1.0, r ) );
    else if ( vK.x < 2.5 ) {
      float th = atan( vUv.y, vUv.x ), sd = vK.w * 6.2832;
      float rr = r * ( 1.0 + 0.1 * sin( 3.0 * th + sd ) + 0.07 * sin( 5.0 * th + sd * 2.3 ) );
      a = 1.0 - smoothstep( 0.42, 1.0, rr );
      col *= mix( 1.12, 0.84, clamp( vUv.y + 0.5, 0.0, 1.0 ) ); // lit from below
    } else a = 1.0 - smoothstep( 0.62, 1.0, r );
  }
  a *= vC.a;
  if ( a < 0.003 ) discard;
  // premultiplied: the additive layer adds col * a and leaves the target's alpha alone (see FxLayer)
  gl_FragColor = vec4( col, 1.0 );
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  gl_FragColor = vec4( gl_FragColor.rgb * a, a );
}`;
class FxLayer {
  constructor(parent, n, additive, order) {
    const g = new THREE.InstancedBufferGeometry();
    const q = new THREE.PlaneGeometry(1, 1);
    g.index = q.index; g.setAttribute('position', q.attributes.position);
    this.P = new Float32Array(n * 4); this.C = new Float32Array(n * 4); this.K = new Float32Array(n * 4);
    this.aP = new THREE.InstancedBufferAttribute(this.P, 4).setUsage(THREE.DynamicDrawUsage);
    this.aC = new THREE.InstancedBufferAttribute(this.C, 4).setUsage(THREE.DynamicDrawUsage);
    this.aK = new THREE.InstancedBufferAttribute(this.K, 4).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('aP', this.aP); g.setAttribute('aC', this.aC); g.setAttribute('aK', this.aK);
    g.instanceCount = n;
    const m = new THREE.ShaderMaterial({ vertexShader: FX_VS, fragmentShader: FX_FS, transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: additive ? THREE.OneFactor : THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor });
    this.mesh = new THREE.Mesh(g, m);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = order;
    this.mesh.userData.noCast = this.mesh.userData.live = true;
    parent.add(this.mesh);
    this.n = n;
  }
  // one instance; colour c is a THREE.Color (linear), k its strength
  set(i, x, y, z, size, c, a, shape, mode = 0, ang = 0, seed = 0) {
    const j = i * 4, P = this.P, C = this.C, K = this.K;
    P[j] = x; P[j + 1] = y; P[j + 2] = z; P[j + 3] = size;
    C[j] = c.r; C[j + 1] = c.g; C[j + 2] = c.b; C[j + 3] = a;
    K[j] = shape; K[j + 1] = mode; K[j + 2] = ang; K[j + 3] = seed;
  }
  off(i) { this.C[i * 4 + 3] = 0; }
  flush() { this.aP.needsUpdate = this.aC.needsUpdate = this.aK.needsUpdate = true; }
}
const GLOW_N = 8, PUFF_N = 72; // slots per shell
// glow slots
const G_HALO = 0, G_BEAM = 1, G_POOL = 2, G_RING = 3, G_HAZ = 5;
// puff slots: core, failed wisp (6), exhaust (6), lid dust (14), smoke and steam (the rest)
const P_CORE = 0, P_WISP = 1, P_EXH = 7, P_DUST = 13, P_SMOKE = 27;
const hash1 = (n) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
const ease = (x) => 1 - Math.pow(1 - Math.max(0, Math.min(1, x)), 3);
const STATUS_LIN = {}; // linear colours of STATUS_COLORS, filled lazily
const statusLin = (s) => STATUS_LIN[s] || (STATUS_LIN[s] = new THREE.Color(STATUS_COLORS[s]));
const FXC = {
  smokeN: new THREE.Color('#8f89a6'), smokeWarm: new THREE.Color('#ffb27e'), steamN: new THREE.Color('#a9a6c0'),
  smokeD: new THREE.Color('#e9e6e2'), steamD: new THREE.Color('#f7f6f3'), wisp: new THREE.Color('#241c2a'), wispD: new THREE.Color('#5a5260'),
  dustN: new THREE.Color('#8d84a0'), dustD: new THREE.Color('#ddd3c2'), exhN: new THREE.Color('#7a7690'), exhD: new THREE.Color('#cfcac4'),
  amber: new THREE.Color('#f0a35e'), dim: new THREE.Color('#3b3f58'), dimD: new THREE.Color('#8b91a8'),
};

// ---------- the shell ----------
let shellCount = 0;
const HOVER_TINT = '#ddd3cb'; // polish round 4: shell hover lift, a warm neutral (see setHover)
const FAR_PX = 120; // below this many screen pixels across, a shell drops its small roof clutter
const VIEW = new THREE.Vector2(); // (autoDetail)
export class Shell {
  // dims (meters, relative to the lot centre): { w, d, dock: [z0, z1], door: [z0, z1], truckX, truckZ }
  // The style follows the lot: west = building 1 (brick, sawtooth), north-east = 2 (stucco, monitor), south-east = 3
  // (sage, vaults).
  constructor(parent, x, z, dims) {
    this.variant = x < 0 ? 0 : z < 0 ? 1 : 2;
    this.si = shellCount++ % 3; // slot range in the shared effects
    if (!Shell.fx || Shell.fx.parent !== parent) Shell.fx = { parent, glow: new FxLayer(parent, GLOW_N * 3, true, 6), puff: new FxLayer(parent, PUFF_N * 3, false, 5) };
    const g = shellGeometry(dims, this.variant);
    this.g = g;
    this.dims = dims;
    this.height = g.height;
    this.group = new THREE.Group();
    this.group.position.set(x, 0, z);
    parent.add(this.group);
    // the lid is everything that lifts off and fades when this building is opened up; the roof parts of the merged
    // meshes move in the shader (uLidM), the separate roof meshes (beacon, sign) ride on `roof` with the same matrix
    this.lid = new THREE.Group();
    this.group.add(this.lid);
    this.roof = new THREE.Group();
    this.roof.matrixAutoUpdate = false;
    this.lid.add(this.roof);
    this.LU = lidUniforms();
    this.bodyMat = shellMat(new THREE.MeshLambertMaterial({ vertexColors: true, emissive: HOVER_TINT, emissiveIntensity: 0 }), { lid: this.LU });
    this.body = new THREE.Mesh(g.body, this.bodyMat);
    this.body.receiveShadow = true;
    this.metalMat = shellMat(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.25, emissive: HOVER_TINT, emissiveIntensity: 0 }), { lid: this.LU });
    this.metal = new THREE.Mesh(g.metal, this.metalMat);
    this.metal.receiveShadow = true;
    const wg = new THREE.BufferGeometry();
    wg.setAttribute('position', g.winPos);
    wg.setAttribute('aWin', g.winAttr);
    wg.setAttribute('aGY', g.winGYA);
    wg.setAttribute('aLid', g.winLid);
    this.winCol = new THREE.BufferAttribute(new Float32Array(g.winVerts * 3), 3);
    wg.setAttribute('color', this.winCol);
    this.winMat = this.windowMaterial();
    wg.setDrawRange(0, g.wallVerts);
    this.windows = new THREE.Mesh(wg, this.winMat);
    this.windows.userData.live = true; // flicker and passing silhouettes run in the shader
    // round 12: roof glass is its own mesh, a still one: you look through it into a lit hall (glassMaterial)
    const rg = new THREE.BufferGeometry();
    for (const k of ['position', 'aWin', 'aGY', 'aLid', 'color']) rg.setAttribute(k, wg.attributes[k]);
    rg.setDrawRange(g.wallVerts, g.winVerts - g.wallVerts);
    this.glassMat = this.glassMaterial();
    this.glass = new THREE.Mesh(rg, this.glassMat);
    // the beacon: the lantern glass of the toy lighthouse on the mast (status colour, self-lit)
    this.beaconMat = new THREE.MeshBasicMaterial({ color: STATUS_COLORS.free, transparent: true });
    this.beacon = new THREE.Mesh(new THREE.SphereGeometry(1, 18, 12), this.beaconMat);
    this.beacon.position.set(g.mast[0], g.mast[1], g.mast[2]);
    this.beacon.scale.set(0.14, 0.17, 0.14);
    this.beacon.userData.live = true;
    this.signTex = signTexture(this.variant + 1, this.variant);
    this.signMat = new THREE.MeshLambertMaterial({ map: this.signTex, emissiveMap: this.signTex, emissive: '#ffffff', emissiveIntensity: 0.3, transparent: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    this.sign = new THREE.Mesh(g.sign, this.signMat);
    this.roof.add(this.beacon, this.sign);
    this.poolMat = new THREE.MeshBasicMaterial({ map: poolTexture(), color: '#ffc98a', transparent: true, opacity: 0.2, blending: THREE.AdditiveBlending, depthWrite: false });
    this.pool = new THREE.Mesh(g.pool, this.poolMat);
    this.pool.renderOrder = 1;
    // polish round 3 (calm lamps, block view draws): the dock lanterns no longer throw a 1.7 m pool on the street (it
    // read as an orange disc beside every dock); the mesh stays for callers but is never drawn
    this.pool.visible = false;
    this.shadeMat = new THREE.MeshBasicMaterial({ color: '#000000', vertexColors: true, transparent: true, opacity: 0.3, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
    this.shade = new THREE.Mesh(g.drop, this.shadeMat);
    this.lid.add(this.body, this.metal, this.windows, this.glass, this.pool, this.shade);
    // level of detail (round 9): under about FAR_PX on screen the small roof clutter is skipped (see setDetail);
    // decided per render from the camera, so no caller has to do anything
    this.detail = 'full'; this.detailPin = null;
    this.body.onBeforeRender = (renderer, scene, cam) => this.autoDetail(renderer, cam);
    // base opacities of the blended parts (the lid fade multiplies them): light pools, drop shadow
    this.poolBase = 0.2; this.shadeBase = 0.36;
    this.truck = new THREE.Mesh(g.truck, Shell.truckMat || (Shell.truckMat = shellMat(new THREE.MeshLambertMaterial({ vertexColors: true }), { pattern: false })));
    this.truck.position.set(dims.truckX, 0, dims.truckZ);
    this.truck.userData.live = true;
    this.group.add(this.truck);
    this.night = true;
    this.status = 'free';
    this.lit = -1;
    this.open = -1;
    this.crew = 0;
    this.act = 0; // eased activity 0..1 (drives smoke, steam and the window life)
    this.lastT = -1;
    this.dingT = -99; this.dustT = -99; this.settleT = -99; this.closing = false;
    this.truckPrev = 0; this.revT = -99; this.moveT = -99;
    this.tmp = new THREE.Color(); this.tmp2 = new THREE.Color(); this.top = new THREE.Color(); this.bot = new THREE.Color(); this.fc = new THREE.Color();
    this.boardDown = false; this.lowK = 0; this.lowOpen = -1;
    this.v = new THREE.Vector3(); this.eul = new THREE.Euler(); this.lidM = this.LU.uLidM.value;
    this.setActivity(0, false);
    this.update(0, 0, 0, true);
  }

  // Windows: vertex colours set by setActivity, brought to life in the shader: a slow per-window flicker on lit glass
  // at night and, now and then, a small dark rounded axolotl silhouette walking past behind it (wall windows only,
  // more often with a bigger crew). Also carries the lid patch.
  windowMaterial() {
    const m = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide });
    const WU = (this.WU = { uT: { value: 0 }, uCrew: { value: 0 }, uNight: { value: 1 } });
    m.customProgramCacheKey = () => 'shellwin';
    m.onBeforeCompile = (sh) => {
      lidPatch(sh, this.LU, false);
      Object.assign(sh.uniforms, WU);
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nattribute vec3 aWin; attribute float aGY; varying vec3 vWin; varying float vGY;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\n  vWin = aWin; vGY = aGY;');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform float uT; uniform float uCrew; uniform float uNight; varying vec3 vWin; varying float vGY;')
        .replace('#include <color_fragment>', `#include <color_fragment>
  {
    float h = vWin.x;
    float lit = smoothstep( 0.28, 0.5, dot( diffuseColor.rgb, vec3( 0.3, 0.59, 0.11 ) ) ) * uNight;
    float fl = 1.0 + lit * ( 0.06 * sin( uT * ( 0.9 + h * 1.6 ) + h * 50.0 ) + 0.035 * sin( uT * ( 3.1 + h * 2.7 ) + h * 19.0 ) );
    float sil = 0.0;
    if ( vWin.z < 0.5 && uCrew > 0.0 ) {
      float cyc = uT * ( 0.09 + 0.07 * fract( h * 7.13 ) ) + h * 13.0;
      float on = step( fract( sin( ( floor( cyc ) + h * 91.0 ) * 12.9898 ) * 43758.5453 ), uCrew * 0.6 );
      float px = fract( cyc ) * 1.9 - 0.45;
      if ( fract( h * 3.1 ) > 0.5 ) px = 1.0 - px;
      vec2 q = vec2( vWin.y - px, vGY );
      float bob = 0.015 * sin( uT * 9.0 + h * 30.0 );
      float body = length( vec2( q.x / 0.17, ( q.y - 0.06 ) / 0.26 ) );
      float head = length( vec2( q.x / 0.21, ( q.y - 0.36 - bob ) / 0.13 ) );
      float gl = min( length( vec2( ( abs( q.x ) - 0.22 ) / 0.06, ( q.y - 0.42 - bob ) / 0.05 ) ), length( vec2( ( abs( q.x ) - 0.2 ) / 0.06, ( q.y - 0.33 - bob ) / 0.04 ) ) );
      sil = ( 1.0 - smoothstep( 0.8, 1.0, min( min( body, head ), gl ) ) ) * on * lit;
    }
    // round 12: a lit window is a room, not a card: hot under the ceiling lamp, amber down the wall, a dark bench or a
    // row of shelves along the foot, never the same twice
    float lampX = 0.5 + 0.3 * ( fract( h * 17.0 ) - 0.5 ), gx = ( vWin.y - lampX ) * 1.1, gy = vGY - 0.9;
    vec3 room = mix( vec3( 0.86, 0.5, 0.25 ), vec3( 1.42, 1.2, 0.92 ), exp( - ( gx * gx * 3.0 + gy * gy * 2.2 ) ) );
    float shelf = step( vGY, 0.2 + 0.16 * fract( h * 5.3 + floor( vWin.y * 4.0 + h * 9.0 ) * 0.37 ) );
    room *= 1.0 - 0.5 * shelf;
    diffuseColor.rgb *= mix( vec3( 1.0 ), room, lit * step( vWin.z, 0.5 ) );
    diffuseColor.rgb *= fl * ( 1.0 - 0.7 * sil );
  }`);
    };
    return m;
  }

  // Round 12: the roof glass. Each pixel follows its view ray down into the building through four flat layers (roof
  // trusses, hanging lamps, machine tops with the crew's heads between them, the floor in its pools of light), so the
  // hall behind the glass has real depth and parallax for the price of one small draw. The vertex colour is the light in
  // the hall (setActivity). kind 2 is the greenhouse: planting beds under long grow lamps.
  glassMaterial() {
    const m = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide });
    const GU = (this.GU = { uNight: this.WU.uNight, uRt: { value: this.g.rt }, uCrew: this.WU.uCrew, uSkyR: TU.uSkyR });
    m.customProgramCacheKey = () => 'shellglass';
    m.onBeforeCompile = (sh) => {
      lidPatch(sh, this.LU, false);
      Object.assign(sh.uniforms, GU);
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nattribute vec3 aWin; varying float vKind; varying vec3 vLP; varying vec3 vRay;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\n  vKind = aWin.z; vLP = position; vRay = ( modelMatrix * vec4( position, 1.0 ) ).xyz - cameraPosition;');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', `#include <common>
uniform float uNight; uniform float uRt; uniform float uCrew; uniform vec3 uSkyR; varying float vKind; varying vec3 vLP; varying vec3 vRay;
float gH( vec2 p ) { p = fract( p * vec2( 0.1031, 0.1130 ) ); p += dot( p, p.yx + 33.33 ); return fract( ( p.x + p.y ) * p.x * 43.7 ); }
float gBox( vec2 p, vec2 h, float r, float aa ) { vec2 q = abs( p ) - h + r; return 1.0 - smoothstep( -aa, aa, length( max( q, 0.0 ) ) + min( max( q.x, q.y ), 0.0 ) - r ); }
float gPool( vec2 p ) { vec2 q = ( fract( p / vec2( 2.17, 1.9 ) ) - 0.5 ) * vec2( 2.17, 1.9 ); return exp( - dot( q, q ) * 1.5 ); }`)
        .replace('#include <color_fragment>', `#include <color_fragment>
  {
    vec3 rd = normalize( vRay ), L = diffuseColor.rgb, col; float dn = max( - rd.y, 0.12 );
    vec3 nn = normalize( cross( dFdx( vRay ), dFdy( vRay ) ) ); float fr = pow( 1.0 - abs( dot( nn, rd ) ), 4.0 );
    float aa = max( length( fwidth( vLP ) ), 0.004 );
    if ( vKind < 1.5 ) {
      float tT = max( vLP.y - uRt + 0.1, 0.0 ) / dn, tL = max( vLP.y - uRt + 0.42, 0.05 ) / dn, tM = max( vLP.y - uRt + 1.0, 0.1 ) / dn, tF = max( vLP.y - uRt + 1.78, 0.2 ) / dn;
      vec2 pT = ( vLP + rd * tT ).xz, pL = ( vLP + rd * tL ).xz, pM = ( vLP + rd * tM ).xz, pF = ( vLP + rd * tF ).xz;
      // the floor: warm boards in pools of light, a pale aisle down the middle of every bay
      float pool = gPool( pF ), aisle = 1.0 - smoothstep( 0.2 - aa, 0.2 + aa, abs( fract( pF.y / 1.9 ) - 0.5 ) * 1.9 );
      col = mix( vec3( 0.25, 0.155, 0.095 ), vec3( 0.46, 0.33, 0.21 ), aisle ) * ( 0.32 + 1.5 * pool );
      // machines and benches
      vec2 cs = vec2( 1.55, 1.9 ), id = floor( pM / cs ), q = ( fract( pM / cs ) - 0.5 ) * cs; float h = gH( id + 3.1 );
      vec2 hs = vec2( 0.34 + 0.28 * fract( h * 7.0 ), 0.2 + 0.22 * fract( h * 13.0 ) ); q -= vec2( ( fract( h * 31.0 ) - 0.5 ) * 0.4, 0.3 );
      float mk = gBox( q, hs, 0.08, aa ) * step( 0.16, h );
      vec3 mc = h < 0.4 ? vec3( 0.12, 0.24, 0.25 ) : h < 0.64 ? vec3( 0.42, 0.17, 0.11 ) : h < 0.84 ? vec3( 0.46, 0.35, 0.23 ) : vec3( 0.2, 0.25, 0.15 );
      col *= 1.0 - 0.55 * gBox( q + vec2( -0.12, -0.16 ), hs, 0.12, 0.16 );
      col = mix( col, mc * ( 0.42 + 1.5 * gPool( pM ) ) * ( 0.8 + 0.4 * smoothstep( hs.y - 0.12, hs.y - 0.05, q.y ) ), mk );
      // the crew: soft pastel heads in the aisles
      vec2 cc = vec2( 1.7, 1.9 ), ci = floor( pM / cc ), cq = ( fract( pM / cc ) - 0.5 ) * cc; float ch = gH( ci + 17.7 );
      float cr = ( 1.0 - smoothstep( 0.13 - aa, 0.13 + aa, length( cq - vec2( ( ch - 0.5 ) * 0.9, -0.28 ) ) ) ) * step( ch, uCrew * 0.75 );
      col = mix( col, mix( vec3( 0.95, 0.5, 0.5 ), vec3( 0.55, 0.65, 0.95 ), fract( ch * 9.0 ) ) * ( 0.5 + 0.8 * gPool( pM ) ), cr );
      // hanging lamps: a hot shade and the air glowing round it
      vec2 lq = ( fract( pL / vec2( 2.17, 1.9 ) ) - 0.5 ) * vec2( 2.17, 1.9 ); float ld = length( lq );
      col = col * L * 1.55 + L * ( 0.22 * exp( - ld * 3.2 ) + 2.1 * ( 1.0 - smoothstep( 0.13 - aa, 0.13 + aa, ld ) ) ) + L * vec3( 0.075, 0.05, 0.035 );
      // roof trusses against the light
      float bar = max( 1.0 - smoothstep( 0.035, 0.035 + aa * 1.5, abs( fract( pT.x / 2.17 ) - 0.5 ) * 2.17 ), 1.0 - smoothstep( 0.03, 0.03 + aa * 1.5, abs( fract( pT.y / 0.79 ) - 0.5 ) * 0.79 ) );
      col *= 1.0 - 0.6 * bar * smoothstep( 0.0, 0.3, tT );
    } else {
      float t1 = max( vLP.y - uRt - 0.5, 0.02 ) / dn, t2 = max( vLP.y - uRt - 0.16, 0.05 ) / dn; vec3 h1 = vLP + rd * t1, h2 = vLP + rd * t2;
      vec2 lp = h1.xz * 3.1, li = floor( lp ), lf = fract( lp ); lf = lf * lf * ( 3.0 - 2.0 * lf );
      float lh = mix( mix( gH( li ), gH( li + vec2( 1.0, 0.0 ) ), lf.x ), mix( gH( li + vec2( 0.0, 1.0 ) ), gH( li + vec2( 1.0, 1.0 ) ), lf.x ), lf.y ), rows = smoothstep( 0.1, 0.22, abs( fract( h1.x / 0.78 ) - 0.5 ) );
      vec3 leaf = mix( vec3( 0.04, 0.15, 0.05 ), vec3( 0.3, 0.46, 0.12 ), smoothstep( 0.25, 0.75, lh ) );
      if ( gH( floor( h1.xz * 7.0 ) + 5.0 ) > 0.93 ) leaf = vec3( 0.85, 0.32, 0.3 );
      col = mix( vec3( 0.2, 0.13, 0.08 ), leaf, rows ) * L * 1.25;
      vec3 up = vLP + rd * 0.35; float tube = 1.0 - smoothstep( 0.05, 0.05 + aa * 2.0, abs( fract( up.z / 0.8 ) - 0.5 ) * 0.8 );
      col += L * ( 0.12 + 0.75 * tube * smoothstep( uRt + 0.75, uRt + 1.05, vLP.y ) );
    }
    // the pane itself: a breath of sky at night; by day the sky lies on it and the hall shows through as a warm shade
    float sheen = 0.5 + 0.5 * sin( vLP.x * 0.9 + vLP.z * 0.7 );
    vec3 night = col + uSkyR * ( 0.05 + 0.5 * fr );
    vec3 sky = mix( vec3( 0.34, 0.5, 0.66 ), vec3( 0.82, 0.9, 0.96 ), 0.25 + 0.5 * sheen * sheen + 0.4 * fr );
    diffuseColor.rgb = mix( mix( col * 0.75, sky, 0.5 + 0.35 * fr ), night, uNight );
  }`);
    };
    return m;
  }

  setTheme(night) {
    this.night = night;
    THEME = night ? 'night' : 'day';
    U.uGlowI.value = night ? 1 : 0.15;
    paintRoles(this.g.body);
    paintRoles(this.g.metal);
    paintRoles(this.g.truck);
    this.signMat.emissiveIntensity = night ? 0.88 : 0.12;
    // polish round 7: matter sheet metal in the sun (from the east the barrel vaults glared to pure white)
    this.metalMat.roughness = night ? 0.42 : 0.7; this.metalMat.metalness = night ? 0.25 : 0.08;
    this.signMat.color.setScalar(night ? 0.5 : 1.5);
    this.poolBase = night ? 0.2 : 0;
    this.shadeBase = night ? 0.36 : 0.42;
    this.WU.uNight.value = night ? 1 : 0;
    this.pool.visible = false; // polish round 3: the dock pools are retired (see the constructor)
    this.lit = -1;
    this.open = -1; // re-apply the fade with the new bases
    this.setActivity(this.crew || 0, this.busy);
  }
  // The owner renamed this building (names.js).
  updateName() { if (this.signTex) redrawSign(this.signTex, this.variant + 1, this.variant); }
  setStatus(status) {
    const s = STATUS_COLORS[status] ? status : 'free';
    if (s === 'done' && this.status !== 'done' && this.status !== 'free') this.dingT = typeof performance !== 'undefined' ? performance.now() / 1000 : 0;
    this.status = s;
  }
  // polish round 4: the hover lift is a faint warm neutral that keeps each facade's own hue, not gold: at night the gold
  // emissive washed building 1's brick into a flat mustard that competed with the UI
  setHover(on) { this.bodyMat.emissiveIntensity = this.metalMat.emissiveIntensity = on ? (this.night ? 0.07 : 0.08) : 0; }

  // 'full' | 'far' pins the level; 'auto' (or nothing) hands it back to the camera check in autoDetail().
  setDetail(level) {
    this.detailPin = level === 'full' || level === 'far' ? level : null;
    if (this.detailPin) this.applyDetail(this.detailPin);
  }
  applyDetail(level) {
    if (level === this.detail) return;
    this.detail = level;
    for (const g of [this.g.body, this.g.metal]) g.setDrawRange(0, level === 'far' ? g.userData.farCount : Infinity);
  }
  // The shell's footprint diagonal in screen pixels from this camera; under FAR_PX it goes 'far' (with a little
  // hysteresis so it never flickers at the edge). Shadow cameras are orthographic and are ignored.
  autoDetail(renderer, cam) { // (the renderer knows the canvas's size; asking the page for it lays the whole page out)
    if (this.detailPin || !cam.isPerspectiveCamera) return;
    const g = this.g, p = this.group.position, e = cam.matrixWorld.elements;
    const dist = Math.max(0.1, Math.hypot(e[12] - p.x, e[13] - g.top * 0.5, e[14] - p.z));
    const px = (2 * Math.hypot(g.hw, g.hd) / dist) * (renderer.getSize(VIEW).y || 600) / (2 * Math.tan((cam.fov * Math.PI) / 360));
    if (px < FAR_PX) this.applyDetail('far'); else if (px > FAR_PX * 1.2) this.applyDetail('full');
  }

  // crew: workers on this floor; busy: a shift is running. Windows are relit only when the lit count changes.
  // A free building is dark and still: no lit windows, low glass, no smoke; the contrast with a busy one is the point.
  setActivity(crew, busy) {
    this.crew = crew; this.busy = busy;
    const g = this.g, frac = crew > 0 ? Math.min(1, 0.3 + crew * 0.07) : busy ? 0.2 : 0.03;
    const lit = Math.round(frac * g.winCount) * 100 + Math.min(12, crew) + (this.night ? 0 : 50000) + (busy ? 0 : 20000);
    if (lit === this.lit) return;
    this.lit = lit;
    const warm = Math.min(1, crew / 10), a = this.winCol.array, c = this.tmp, c2 = this.tmp2, gy = g.winGY, top = this.top, bot = this.bot;
    const idle = !busy && crew === 0;
    for (let i = 0; i < g.winCount; i++) {
      const on = g.order[i] < frac, kind = g.sky[i];
      if (kind) {
        // the light in the hall behind roof glass (round 12): a night light in an idle building, a warm lit hall with a
        // crew; the greenhouse's grow lamps stay on all night. By day the lamps are on too, seen under the sky's shine
        const k = idle ? (kind === 2 ? 0.42 : 0.36) : Math.min(1.12, (kind === 2 ? 0.5 : 0.55) + frac * 0.65);
        c.set(kind === 2 ? '#ffe9b4' : '#ffb978').lerp(c2.set('#ffa95e'), warm * 0.5).multiplyScalar(k * (this.night ? 1 : 0.8));
        bot.copy(c); top.copy(c);
      } else if (this.night) {
        if (on) { c.set('#ffc98a').lerp(c2.set('#ffa94d'), warm * (0.5 + g.order[i] * 0.4)).multiplyScalar(g.shade[i]); bot.copy(c); top.copy(c).lerp(c2.set('#ffe6c2'), 0.25); }
        else { bot.set(idle ? '#1f2238' : '#262a42'); top.set(idle ? '#2c3150' : '#363c5c'); }
      } else if (on) { c.set('#f6dfae').lerp(c2.set('#ffc46e'), warm * 0.6); bot.copy(c); top.copy(c).lerp(c2.set('#ffffff'), 0.3); }
      else { bot.set(i % 3 ? '#8ea6c0' : '#7f98b4'); top.set('#d2dfeb'); }
      for (let v = g.winStart[i], e = v + g.winLen[i]; v < e; v++) {
        const t = gy[v];
        a[v * 3] = bot.r + (top.r - bot.r) * t; a[v * 3 + 1] = bot.g + (top.g - bot.g) * t; a[v * 3 + 2] = bot.b + (top.b - bot.b) * t;
      }
    }
    this.winCol.needsUpdate = true;
  }

  // How much of the lid is left at a z in this shell's frame (the wipe in the shader, without the dither)
  lidVis(z) { return Math.max(0, Math.min(1, (this.wipe - z) / 0.9 + 0.5)); }
  // A point in this shell's frame that rides on the lid -> world, into this.v (no allocation)
  roofPt(x, y, z) { return this.v.set(x, y, z).applyMatrix4(this.lidM).add(this.group.position); }

  // The billboard faces the town camera, so from a floor to the north of it it is a wall of light across the view:
  // it fades out while that floor is open and is back before the town is (scene3d.js says which).
  setBoardDown(on) { this.boardDown = !!on; }

  // open: 0 = closed building, 1 = lid gone (the open floor is shown in its place). truckX: meters driven east.
  update(t, open, truckX, showTruck) {
    const dt = this.lastT < 0 ? 0 : Math.max(0, Math.min(0.1, t - this.lastT));
    this.lastT = t;
    const g = this.g, fx = Shell.fx, G = this.si * GLOW_N, PF = this.si * PUFF_N;
    // ----- the lid: lift, tilt and slide off with an ease-out; the walls dissolve from the top down -----
    if (open !== this.open || t - this.settleT < 0.5) {
      const prev = this.open;
      if (prev >= 0) {
        if (open > 0 && prev <= 0) this.dustT = t; // the lid leaves the parapet
        if (open < prev) this.closing = true; else if (open > prev) this.closing = false;
        if (open <= 0 && prev > 0 && this.closing) { this.settleT = t; this.dustT = t; } // it lands
      }
      this.open = open;
      const e = ease(open / 0.8), k = 1 - open;
      let dy = 1.2 * e;
      const st = t - this.settleT;
      if (open <= 0 && st >= 0 && st < 0.45) dy = -0.05 * Math.sin((st / 0.45) * Math.PI * 2) * (1 - st / 0.45); // tiny settle bounce
      const rx = -0.11 * e, rz = 0.035 * e, sx = 0.45 * e, rt = g.rt;
      this.eul.set(rx, 0, rz);
      this.lidM.makeRotationFromEuler(this.eul);
      this.v.set(0, rt, 0).applyMatrix4(this.lidM); // where the pivot went under the rotation
      this.lidM.setPosition(sx - this.v.x, rt + dy - this.v.y, -this.v.z);
      this.roof.matrix.copy(this.lidM);
      this.roof.matrixWorldNeedsUpdate = true;
      const wq = smooth(0.08, 0.85, open), wipe = g.hd + 1.0 - (2 * g.hd + 2.0) * wq;
      const roofA = 1 - wq;
      this.wipe = open <= 0 ? 99 : wipe;
      this.LU.uWipe.value = this.wipe;
      this.roofA = open <= 0 ? 1 : roofA;
      this.LU.uCut.value = open <= 0 ? 99 : g.top + 0.55 - (g.top + 1.1) * smooth(0.05, 0.85, open); // ends a full dither band under the slab: at 0.75 dots stayed on the corridors
      this.lid.visible = k > 0.01;
      this.signMat.opacity = this.lidVis(g.boardZ);
      this.beaconMat.opacity = this.lidVis(g.mast[2]);
      this.poolMat.opacity = this.poolBase * k;
      this.shadeMat.opacity = this.shadeBase * k * k;
    }
    const lowTo = this.boardDown ? 1 : 0;
    if (this.lowK !== lowTo || this.lowOpen !== open) {
      this.lowK = lowTo > this.lowK ? Math.min(1, this.lowK + dt / 0.4) : Math.max(0, this.lowK - dt / 0.4);
      this.lowOpen = open;
      this.LU.uLow.value.set(g.boardZ + 0.62, g.rt + 0.12, this.lowK);
      this.signMat.opacity = this.lidVis(g.boardZ) * (1 - this.lowK);
      this.sign.visible = this.signMat.opacity > 0.01;
    }
    // ----- the truck: exhaust while it moves, amber hazards blinking while it reverses -----
    this.truck.visible = showTruck;
    this.truck.position.x = this.dims.truckX + truckX;
    const dx = truckX - this.truckPrev;
    this.truckPrev = truckX;
    if (Math.abs(dx) > 1e-5) this.moveT = t;
    if (dx < -1e-5) this.revT = t;
    const tx = this.group.position.x + this.truck.position.x, tz = this.group.position.z + this.truck.position.z, night = this.night;
    const rev = showTruck && t - this.revT < 0.35, moving = showTruck && t - this.moveT < 0.4;
    const blink = rev && ((t * 1.6) % 1) < 0.55 ? 1 : 0;
    for (let s = 0; s < 2; s++) {
      if (blink) fx.glow.set(G + G_HAZ + s, tx - 0.05, 0.32, tz + (s ? 0.33 : -0.33), night ? 0.7 : 0.45, FXC.amber, night ? 1.6 : 1.1, 0);
      else fx.glow.off(G + G_HAZ + s);
    }
    for (let j = 0; j < 6; j++) {
      const ph = (t * 1.1 + j / 6) % 1;
      if (!moving) { fx.puff.off(PF + P_EXH + j); continue; }
      const back = dx < 0 ? 0.25 : -0.35;
      fx.puff.set(PF + P_EXH + j, tx - 0.06 + back * ph, 0.12 + ph * 0.45, tz - 0.3 - ph * 0.12, 0.14 + ph * 0.38, night ? FXC.exhN : FXC.exhD, (night ? 0.32 : 0.42) * Math.sin(ph * Math.PI), 2, 0, 0, hash1(j + this.si * 9));
    }
    // ----- everything on the roof fades with the lid -----
    const vis = this.lid.visible, roofA = vis ? this.roofA : 0;
    const want = this.busy || this.crew > 0 ? Math.min(1, 0.3 + this.crew * 0.075) : 0;
    this.act += (want - this.act) * Math.min(1, dt * 1.2);
    this.WU.uT.value = t; this.WU.uCrew.value = Math.min(1, this.crew / 8);
    this.winMat.color.setScalar(1);
    this.beaconFx(t, roofA, G, PF);
    this.smokeFx(t, roofA, PF);
    // lid dust: a soft ring of puffs blowing out from the parapet as the lid leaves or lands
    const da = t - this.dustT;
    for (let j = 0; j < 14; j++) {
      if (!vis || da > 1.1 || da < 0) { fx.puff.off(PF + P_DUST + j); continue; }
      const u = j / 14, per = 2 * (g.hw + g.hd), d = u * per; // walk the parapet outline
      let px, pz, nx, nz;
      if (d < 2 * g.hw) { px = -g.hw + d; pz = g.hd; nx = 0; nz = 1; }
      else if (d < 2 * g.hw + 2 * g.hd) { px = g.hw; pz = g.hd - (d - 2 * g.hw); nx = 1; nz = 0; }
      else if (d < 4 * g.hw + 2 * g.hd) { px = g.hw - (d - 2 * g.hw - 2 * g.hd); pz = -g.hd; nx = 0; nz = -1; }
      else { px = -g.hw; pz = -g.hd + (d - 4 * g.hw - 2 * g.hd); nx = -1; nz = 0; }
      const q = ease(da / 1.1), out = 0.15 + q * 0.9;
      fx.puff.set(PF + P_DUST + j, this.group.position.x + px + nx * out, g.parapet + q * 0.35, this.group.position.z + pz + nz * out, 0.45 + q * 1.1, night ? FXC.dustN : FXC.dustD, (night ? 0.36 : 0.5) * Math.sin(Math.min(1, da / 1.1) * Math.PI) ** 0.7, 2, 0, j * 1.7, hash1(j * 3.3 + this.si));
    }
    fx.glow.flush(); fx.puff.flush();
  }

  // The status lamp: a lit lantern, a soft halo, a faint light pool on the roof; running breathes and sweeps a beam,
  // waiting double-blinks green every 2 s, done glows steady blue (one ring on arrival), failed pulses red-peach with
  // a small dark wisp, free is an unlit lamp. Only running uses the gold.
  beaconFx(t, roofA, G, PF) {
    roofA = Math.min(roofA, this.lid.visible ? this.lidVis(this.g.mast[2]) : 0);
    const fx = Shell.fx, s = this.status, night = this.night, m = this.g.mast;
    let k; // brightness 0..1.3
    if (s === 'running') k = 0.78 + 0.32 * Math.sin(t * 2.1);
    else if (s === 'waiting') { const p = t % 2; k = 0.22 + 1.0 * (Math.exp(-(((p - 0.12) / 0.07) ** 2)) + Math.exp(-(((p - 0.42) / 0.07) ** 2))); }
    else if (s === 'failed') k = 0.62 + 0.38 * Math.sin(t * 3.6);
    else if (s === 'done') k = 0.95;
    else k = 0;
    const c = statusLin(s), fc = this.fc;
    // the lantern glass itself
    if (s === 'free') this.beaconMat.color.copy(night ? FXC.dim : FXC.dimD);
    // polish round 2: at night the lantern stays under the bloom knee (it read as a white blob over building 1's west wall)
    else this.beaconMat.color.copy(c).multiplyScalar(night ? 0.42 + k * 0.32 : 0.75 + k * 0.35);
    const p = this.roofPt(m[0], m[1], m[2]), x = p.x, y = p.y, z = p.z;
    const on = s !== 'free' && roofA > 0.01;
    // halo: big and soft at night, smaller with a solid core by day
    // polish round 4: a small lamp, never a disc. The halo is under a third of its old size (1.2 / 1.0 m, was 3.8 / 3.2)
    // at alpha 0.35 at most; the day core is a small amber bead (running) instead of a gold coin; the roof pool and
    // the running beam are shorter and fainter
    if (on) fx.glow.set(G + G_HALO, x, y, z, (night ? 1.2 : 1.0) * (0.85 + 0.15 * k), c, Math.min(0.35, (night ? 0.3 : 0.26) * k) * roofA, 0);
    else fx.glow.off(G + G_HALO);
    if (on && !night) fx.puff.set(PF + P_CORE, x, y, z, 0.34 + 0.04 * k, fc.copy(s === 'running' ? FXC.amber : c).multiplyScalar(0.75 + 0.2 * k), Math.min(0.9, 0.55 + 0.3 * k) * roofA, 3);
    else fx.puff.off(PF + P_CORE);
    // roof pool around the mast
    if (on && night) { const q = this.roofPt(m[0], this.g.rt + 0.04, m[2]); fx.glow.set(G + G_POOL, q.x, q.y, q.z, 1.6, c, 0.16 * k * roofA, 0, 1); }
    else fx.glow.off(G + G_POOL);
    // running: a slow soft beam sweeping round
    if (on && s === 'running') { const p2 = this.roofPt(m[0], m[1], m[2]); fx.glow.set(G + G_BEAM, p2.x, p2.y, p2.z, night ? 2.4 : 1.8, c, (night ? 0.28 : 0.22) * roofA * (0.7 + 0.3 * k), 0, 2, t * 0.9 + this.si * 2); }
    else fx.glow.off(G + G_BEAM);
    // done: one ding, two rings spreading out when the shift has just finished
    const da = t - this.dingT;
    for (let r = 0; r < 2; r++) {
      const a = da - r * 0.28;
      if (s === 'done' && a >= 0 && a < 1.4 && roofA > 0.01) { const q = ease(a / 1.4); fx.glow.set(G + G_RING + r, x, y, z, 0.8 + q * 5.5, c, (night ? 1.8 : 1.3) * (1 - q) * roofA, 1); }
      else fx.glow.off(G + G_RING + r);
    }
    // failed: a small dark smoke wisp curling up from the lamp
    for (let j = 0; j < 6; j++) {
      if (s !== 'failed' || roofA < 0.01) { fx.puff.off(PF + P_WISP + j); continue; }
      const ph = (t / 3.2 + j / 6) % 1;
      fx.puff.set(PF + P_WISP + j, x + ph * 0.7 + Math.sin(t * 1.3 + j) * 0.08, y + 0.3 + ph * 2.0, z - ph * 0.2, 0.35 + ph * 0.9, night ? FXC.wisp : FXC.wispD, (night ? 0.75 : 0.55) * Math.sin(ph * Math.PI) ** 0.8 * roofA, 2, 0, j, hash1(j * 5.1));
    }
  }

  // Chimney smoke and vent steam, scaled by the crew: puffs rise, drift east, grow and fade; at night the chimney's
  // are lit warm from below near the mouth. A free building has none.
  smokeFx(t, roofA, PF) {
    const fx = Shell.fx, a = this.act * roofA, night = this.night;
    let slot = PF + P_SMOKE;
    const end = PF + PUFF_N;
    for (let e = 0; e < this.g.emit.length; e++) {
      const [ex, ey, ez, n, kind, sc] = this.g.emit[e];
      const life = kind ? 3.2 : 5.5;
      for (let j = 0; j < n && slot < end; j++, slot++) {
        if (a < 0.01) { fx.puff.off(slot); continue; }
        const cyc = t / life + j / n + e * 0.37, id = Math.floor(cyc), age = cyc - id;
        if (hash1(id * 7.31 + j * 1.3 + e * 5.7 + this.si * 11) > 0.35 + a * 0.65) { fx.puff.off(slot); continue; }
        const tl = age * life, rise = (kind ? 0.32 : 0.5) * tl * (1 - 0.25 * age), drift = (kind ? 0.18 : 0.32) * tl;
        const p = this.roofPt(ex + drift + Math.sin(tl * 1.7 + j) * 0.08 * sc, ey + rise * sc, ez + Math.sin(tl * 1.1 + j * 2) * 0.12 * sc);
        const size = sc * (kind ? 0.28 + age * 0.75 : 0.4 + Math.sqrt(age) * 1.5);
        const alpha = (kind ? 0.34 : 0.5) * Math.min(1, age / 0.1) * Math.pow(1 - age, 1.4) * (0.45 + 0.55 * a) * (night ? 1 : 0.85);
        const c = this.fc;
        if (night) { c.copy(kind ? FXC.steamN : FXC.smokeN); if (!kind) c.lerp(FXC.smokeWarm, 0.55 * (1 - smooth(0, 0.3, age))); }
        else c.copy(kind ? FXC.steamD : FXC.smokeD);
        fx.puff.set(slot, p.x, p.y, p.z, size, c, alpha, 2, 0, j * 0.9 + e, hash1(j + e * 13));
      }
    }
    for (; slot < end; slot++) fx.puff.off(slot);
  }
}
