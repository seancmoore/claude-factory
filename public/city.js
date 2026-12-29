// The town around the factories: a model-railway town at blue hour (or on a sunny day) that frames the three factories.
// Streets with kerbs, crossings, street trees and lanterns; cars on the ring road; pocket parks; a stone embankment, an
// arched bridge and moored boats on the river; and on both banks street after street of real houses (round 11): gables,
// tiled roofs, dormers, bays, porches, shop fronts and awnings, all instances of town-kit.js's kinds in the one baked
// surface material of town-mat.js, standing on the pads of town-build.js among the leafy trees of town-green.js.
// This file lays the town out and owns what is particular to it (river, bridge, boats, cars, parks, street furniture),
// the themes and the views' culls. setView() trims it all for the floor camera.
//
// Colours: buildings, ground and trees carry day values and are dimmed by the material (townTheme); the rest is vertex
// or instance coloured from PAL below and repainted on a theme switch.

import * as THREE from './vendor/three.module.js';
import { Skyline } from './skyline.js';
import { drain } from './slices.js';
import { flat } from './flat.js';
import { U, BACKDROP, HAZE_LAT, FOOT_GLSL, HAZE_PARS, HAZE_VERT, hazeFrag, LAYER, townTheme, townTextures, restoreTownTextures } from './town-mat.js';
import { Pen, KINDS } from './town-kit.js';
import { HarborArt, BERTH, FERRY_Z, SHIP, PIER, GANGWAY } from './harbor3d.js';
import { Homes, GROUND, groundMaterial, pad, padPoly, outline, patchOn, ribbon, disc, geoPart, plant } from './town-build.js';

const TAU = Math.PI * 2;
// polish round 7: the aerial tint far streets lean to, and the colour the ground dissolves into at the backdrop's foot
// (the sky's own colour at the horizon, skyline.js), per theme; the town is built to TOWN_FULL m round the block
// centre, so every heading of an orbit looks at a town, and past EDGE the ground itself melts into the foot colour
const AIR = { night: '#3b3f72', day: '#a9c6e2' }, FOOT = { night: '#7d4a5e', day: '#d7e4ee' }; // round 12: at night a blue veil over the far bank, and the rose of the afterglow where the ground ends
const TOWN_FULL = 67;
const KERB_LIFT = [0.32, 0.28, 0.12]; // floor view at night: how much brighter the street furniture and truck roads, are (r g b, liftStreets)
const CULL_PAD = 6; // block view: metres round the frame that stay drawn (cullBlock)
const LOD_R = 25, LOD_BACK = 13; // the floor view keeps the town's instances within LOD_R of the lot, LOD_BACK behind it (setView)
const LOD_X = 30; // and the street mesh's parts within LOD_X of the block's middle (buildStreetMesh)

// ---------- palette: the one table to tune ----------
// role -> colour. Vertex-coloured meshes are painted from it; see paintRoles().
export const PAL = {
  night: {
    // p8: pavements a touch darker (night panel 35 to 45)
    // polish round 6: streets a clear dusk slate (they read as black gaps between the lots)
    ground: '#695c5f', road: '#65585b', sidewalk: '#8d807e', curb: '#a0928c', lane: '#b4ac99', lamp: '#ffc98a', lampHead: '#ffd9a8', pole: '#2c2a38',
    grass: '#54744f', grassEdge: '#4d6b4c', path: '#8d8180', pathEdge: '#a09386', foliage: '#4a7a68', foliage2: '#55856c', foliage3: '#42706a', trunk: '#5a463f',
    bench: '#7a5b45', iron: '#2a2836', stone: '#5f5b6c', stoneLt: '#7d788a', pond: '#2c3d55', water: '#2a3a5a', bank: '#545062', coping: '#8d8698',
    fountain: '#4c6880', soil: '#3b3236', flowerA: '#c48a98', flowerB: '#d8c9a4', flowerC: '#9a8cc0', planter: '#5d5869', shelter: '#3d3b4d', shelterGlass: '#6d7a9a', hydrant: '#9a5a5e', manhole: '#57546a',
    // city blocks: wall tints (instance colours), roofs stay dusky and matte
    bldMul: '#ffffff', bldTints: ['#918a9c', '#9b8e92', '#888c9a', '#9f948a', '#8d9396', '#968a9a'], bldCap: '#a39cb0', bldDetail: '#55526a',
    houseRoof: '#5c4a52', glass: '#262a40', houseMul: '#a8a5b8',
    // far city roofs (visual round 8): terracotta, slate blue, sage, warm grey, plum grey (HSL saturation <= 35 %)
    roofs: ['#84584f', '#565b6b', '#5f6e58', '#8a7d6b', '#6d5c69'], garden: '#3d5a49',
    // landmarks across the river
    lmStone: '#8a8196', lmBrick: '#7a504b', lmRoofA: '#6b4a48', lmRoofB: '#4f6b66', lmSlate: '#454c66', lmIron: '#3a3848', lmDeco: '#867c96',
    lmClock: '#ffe2b0', lmRed: '#ff5a4a', lmLight: '#ffc98a', lmWin: '#ffcf96',
    win: ['#ffc98a', '#ffd6a0', '#ffb36e', '#b8c6ff'], winI: 1.05, winFrac: 0.15, glassMix: 0.42,
    cab: '#c9a55c', van: '#7f93a6', carPaint: '#d0cac0', cabDark: '#2a2934', headlight: '#ffe2b0', tail: '#ff5a4a',
    carTints: ['#8e5f5c', '#5f7187', '#7d8a78', '#b7b0a6'],
    tugHull: '#6a3f3d', tugCab: '#d8cfc0', boatWood: '#8a6248', houseboat: '#5f7183', boatRoof: '#46445a', boatWin: '#ffcf96',
    tire: '#22222c', stallLit: '#ffb06a', craneA: '#b4543f', craneB: '#d8cbb4', crateA: '#cf5f49', crateB: '#4f8ac2', crateC: '#62a876',
    ferry: '#e4ddd0', ferryDeck: '#b9876b',
    // round 10: far-bank chimneys, festoon bulbs (warm white, peach, pale blue; never the UI gold), the far ground's
    // street lamp light (pool, core)
    bandRoof: '#7a4f4c', bandTrim: '#cfc4b2', bandPost: '#d8cfbf', sand: '#6d6458', playA: '#8a5f68', playB: '#5d7590', playC: '#6f8a72',
    yard: '#4a5e48', awnA: '#7a4f55', awnB: '#4f6466', awnC: '#5c5470', farLeaf: '#41685c',
    chim: '#6a4c4c', festA: '#ffe2bc', festB: '#ffc6b4', festC: '#d4e2ff', fairA: '#ff9a7c', fairB: '#8fc0ff', farPool: [255, 196, 132], farCore: [255, 232, 196],
    // polish round 2 (WS3): the near-bank residential streets (hedges, front lawns, painted pavements)
    hedge: '#486e55', hedgeTop: '#5a8266', lawnF: '#4d6b4b', nearRoad: '#65585b', nearWalk: '#8d807e', nearCurb: '#a0928c',
    homeTints: ['#afa4b4', '#bba6a6', '#a5a9b8', '#bdb09f', '#a8b1b2', '#b5a5b4'],
  },
  day: {
    ground: '#cbccd0', road: '#c6c7cc', sidewalk: '#ece6db', curb: '#f6f1e8', lane: '#f4eee0', lamp: '#fff1d6', lampHead: '#f4ead8', pole: '#5d5a68',
    grass: '#9cc283', grassEdge: '#a9c994', path: '#e8dcc4', pathEdge: '#f2ead8', foliage: '#86b179', foliage2: '#98bd84', foliage3: '#76a57a', trunk: '#8b6a55',
    bench: '#b08560', iron: '#4a4858', stone: '#c9c0b0', stoneLt: '#ddd5c6', pond: '#86a3b8', water: '#8db2cc', bank: '#cfc5b4', coping: '#ece4d4',
    fountain: '#a9c6dc', soil: '#7d6a5c', flowerA: '#d49aa6', flowerB: '#efe2bd', flowerC: '#ad9fd0', planter: '#c9c0b0', shelter: '#6a6878', shelterGlass: '#b4c6d6', hydrant: '#b46a68', manhole: '#9a98a0',
    bldMul: '#ffffff', bldTints: ['#d8cbbd', '#cfd3c4', '#c6ced8', '#dcd2bb', '#d5c8cf', '#c8d4cf'], bldCap: '#efe8dc', bldDetail: '#bdb8b8',
    houseRoof: '#b88a7c', glass: '#8ea6c0', houseMul: '#ffffff',
    roofs: ['#d59c88', '#a2b3cd', '#b2c6a3', '#efe4cd', '#c2b2ca'], garden: '#8fb07e',
    lmStone: '#e4d9c8', lmBrick: '#b07a6e', lmRoofA: '#c08c7c', lmRoofB: '#8fb0a6', lmSlate: '#8d9cb3', lmIron: '#6a6776', lmDeco: '#ddd0c2',
    lmClock: '#f6efe2', lmRed: '#e0574a', lmLight: '#f4ead8', lmWin: '#a9bccf',
    win: ['#ffe9c2', '#ffe0b0', '#ffd49a', '#dfe8ff'], winI: 0, winFrac: 0.15, glassMix: 0.38,
    cab: '#dcbc6e', van: '#9fb2c2', carPaint: '#f1ede6', cabDark: '#3a3946', headlight: '#fff6e0', tail: '#e0574a',
    carTints: ['#c98a84', '#8ea4bd', '#a9b79e', '#ece6dc'],
    tugHull: '#9a5a55', tugCab: '#f3ede2', boatWood: '#b98d68', houseboat: '#8ea4b8', boatRoof: '#7d7a8c', boatWin: '#f6e6c4',
    tire: '#2c2c36', stallLit: '#f3d9b0', craneA: '#dc6a4e', craneB: '#f4ead6', crateA: '#dd6c52', crateB: '#5b96cf', crateC: '#6cb482',
    ferry: '#f6f1e6', ferryDeck: '#d9a07e',
    bandRoof: '#c48a78', bandTrim: '#f4ede0', bandPost: '#f8f2e6', sand: '#e6d6b8', playA: '#d59aa2', playB: '#93acc8', playC: '#a3bf98',
    yard: '#b9cba0', awnA: '#c98a8c', awnB: '#88a6a3', awnC: '#a59bb8', farLeaf: '#84af79',
    chim: '#b47c6c', festA: '#fff4e2', festB: '#f6d6cc', festC: '#dfe8f6', fairA: '#e88a70', fairB: '#86aede', farPool: [0, 0, 0], farCore: [0, 0, 0],
    hedge: '#6f9a64', hedgeTop: '#86ad74', lawnF: '#a8c890', nearRoad: '#c2c3c9', nearWalk: '#ebe5da', nearCurb: '#f5f0e7',
    homeTints: ['#e6d3c2', '#d6dccb', '#cdd6e0', '#ead9bd', '#dccdd6', '#d0dcd6'],
  },
};
let THEME = 'night';
const P = (role) => PAL[THEME][role] ?? role;

function mulberry(seed) {
  return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const TM = (x, y, z, sx = 1, sy = 1, sz = 1, ry = 0, rx = 0, rz = 0) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz));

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
function slab(w, d, h, r = 0.2, b = 0.02, curve = 5, bevel = 2) {
  const key = `sl${w.toFixed(3)},${d.toFixed(3)},${h.toFixed(3)},${r},${b},${curve},${bevel}`;
  if (geoCache.has(key)) return geoCache.get(key);
  b = Math.min(b, h / 2.2);
  const iw = w / 2 - b, id = d / 2 - b, rr = Math.max(0.01, Math.min(r - b, iw - 0.001, id - 0.001));
  const s = new THREE.Shape();
  s.moveTo(-iw + rr, -id); s.lineTo(iw - rr, -id); s.quadraticCurveTo(iw, -id, iw, -id + rr); s.lineTo(iw, id - rr); s.quadraticCurveTo(iw, id, iw - rr, id);
  s.lineTo(-iw + rr, id); s.quadraticCurveTo(-iw, id, -iw, id - rr); s.lineTo(-iw, -id + rr); s.quadraticCurveTo(-iw, -id, -iw + rr, -id);
  const g = new THREE.ExtrudeGeometry(s, { depth: Math.max(0.001, h - 2 * b), bevelEnabled: true, bevelThickness: b, bevelSize: b, bevelSegments: bevel, curveSegments: curve });
  g.rotateX(-Math.PI / 2);
  g.translate(0, b, 0);
  g.deleteAttribute('uv');
  geoCache.set(key, g);
  return g;
}
const CYL = new THREE.CylinderGeometry(1, 1, 1, 14), BALL = new THREE.SphereGeometry(1, 12, 8);
const CYL6 = new THREE.CylinderGeometry(1, 1, 1, 6, 1, true), CYL10 = new THREE.CylinderGeometry(1, 1, 1, 10), CYL8 = new THREE.CylinderGeometry(1, 1, 1, 8), TAPER = new THREE.CylinderGeometry(0.62, 1, 1, 8, 1, true);
// round 9 (triangle budget): small street parts use the cheap shapes; BOX is a plain box for parts too small to show
// a rounded edge from any camera (bench slats and legs, shelter posts)
const BOX = new THREE.BoxGeometry(1, 1, 1), CYL6C = new THREE.CylinderGeometry(1, 1, 1, 6), BUD = new THREE.SphereGeometry(1, 5, 3), OCT6 = new THREE.OctahedronGeometry(1, 0);
const DOME6 = new THREE.SphereGeometry(1, 6, 2, 0, TAU, 0, Math.PI / 2), TIRE = new THREE.TorusGeometry(0.05, 0.022, 4, 8);
const TAPER6 = new THREE.CylinderGeometry(0.62, 1, 1, 6, 1, true), CONE6 = new THREE.ConeGeometry(1, 1, 6, 1, true);
const DOME = new THREE.SphereGeometry(1, 12, 6, 0, TAU, 0, Math.PI / 2), DOME8 = new THREE.SphereGeometry(1, 8, 3, 0, TAU, 0, Math.PI / 2), BALL6 = new THREE.SphereGeometry(1, 8, 6), BALL4 = new THREE.SphereGeometry(1, 6, 4);

// Merge parts into one vertex-coloured geometry. Each part: [geometry, Matrix4, role, glow = 0]. A role is a PAL key
// (repainted on a theme switch) or a literal '#hex'. glow > 0 makes the part self-lit (lamps, headlights).
// a parked car, nose along +x, in the street's soft toy scale: a rounded lower body with sills and bumpers, a glasshouse
// that leans in on every side under a painted roof, wheels with hubs in dark arches, lamps front and back
function carGeometry() {
  const cab = (x0, x1, w, xa, xb, w2, y0, y1) => { // a box leaning in from (x0..x1, w) at y0 to (xa..xb, w2) at y1
    const g = new THREE.BoxGeometry(1, 1, 1), P = g.attributes.position;
    for (let i = 0; i < P.count; i++) { const up = P.getY(i) > 0, f = P.getX(i) > 0; P.setXYZ(i, up ? (f ? xb : xa) : f ? x1 : x0, up ? y1 : y0, Math.sign(P.getZ(i)) * (up ? w2 : w) / 2); }
    g.computeVertexNormals();
    return g;
  };
  const I = TM(0, 0, 0), out = [[rbox(0.62, 0.085, 0.27, 0.035, 2), TM(0, 0.115, 0), '#ffffff'], [rbox(0.56, 0.05, 0.25, 0.02, 1), TM(0, 0.065, 0), 'cabDark'],
    [cab(-0.225, 0.15, 0.235, -0.165, 0.055, 0.19, 0.15, 0.235), I, 'cabDark'], [rbox(0.235, 0.022, 0.2, 0.01, 1), TM(-0.055, 0.24, 0), '#ffffff'],
    [cab(-0.075, -0.045, 0.242, -0.068, -0.048, 0.198, 0.15, 0.236), I, '#ffffff'], [BOX, TM(0.312, 0.08, 0, 0.02, 0.028, 0.22), 'iron'], [BOX, TM(-0.312, 0.08, 0, 0.02, 0.028, 0.22), 'iron']];
  for (const sz of [-1, 1]) {
    for (const x of [0.185, -0.185]) out.push([CYL10, TM(x, 0.058, sz * 0.12, 0.058, 0.05, 0.058, 0, Math.PI / 2), 'tire'], [CYL6C, TM(x, 0.058, sz * 0.147, 0.03, 0.006, 0.03, 0, Math.PI / 2), 'van']);
    out.push([BOX, TM(0.309, 0.122, sz * 0.092, 0.012, 0.03, 0.05), 'headlight'], [BOX, TM(-0.309, 0.125, sz * 0.1, 0.012, 0.03, 0.045), 'tail']);
  }
  return mergeParts(out);
}
function mergeParts(parts) {
  let n = 0;
  const gs = parts.map(([geo, m, role, glow = 0]) => { const g = flat(geo); g.applyMatrix4(m); n += g.attributes.position.count; return [g, role, glow]; });
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), col = new Float32Array(n * 3), glo = new Float32Array(n);
  const ranges = [];
  let o = 0;
  for (const [g, role, glow] of gs) {
    const c = g.attributes.position.count;
    pos.set(g.attributes.position.array, o * 3); nor.set(g.attributes.normal.array, o * 3);
    if (glow) glo.fill(glow, o, o + c);
    const last = ranges[ranges.length - 1];
    if (last && last.role === role && last.start + last.count === o) last.count += c; else ranges.push({ role, start: o, count: c });
    o += c;
    g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  out.setAttribute('aGlow', new THREE.BufferAttribute(glo, 1));
  out.userData.ranges = ranges;
  paintRoles(out);
  out.computeBoundingSphere();
  return out;
}
const tmpC = new THREE.Color();
// white instance colours: nothing changes on screen, but a set without any needs another shader than its neighbours with them, on the same material
const whiten = (m) => { tmpC.set('#ffffff'); for (let i = 0; i < m.count; i++) m.setColorAt(i, tmpC); return m; };
function paintRoles(geo) {
  const a = geo.attributes.color.array, sh = geo.userData.shade;
  for (const r of geo.userData.ranges) {
    tmpC.set(P(r.role));
    for (let i = r.start; i < r.start + r.count; i++) { const k = sh ? sh[i] : 1; a[i * 3] = tmpC.r * k; a[i * 3 + 1] = tmpC.g * k; a[i * 3 + 2] = tmpC.b * k; }
  }
  geo.attributes.color.needsUpdate = true;
}

// ---------- shared shader bits: dusk haze, lit windows, self-lit parts ----------
// The haze fades everything into the sky colour with distance from the block, so the town dissolves into the dusk and
// the world never ends in a hard edge. It uses the scene fog colour (copied every frame), so it matches the sky.
// lamps in each park, as shares of its width and depth
const PARK_LAMPS = [[0.28, 0.3], [0.72, 0.7], [0.12, 0.56], [0.88, 0.44], [0.56, 0.18], [0.44, 0.82]];
// the same melt for the unlit additive or multiplying decals (lamp pools, light streaks on the water): they fade out
function footFade(mat) {
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vFtW;').replace('#include <project_vertex>', `#include <project_vertex>
  { vec4 fw = vec4( transformed, 1.0 );
  #ifdef USE_INSTANCING
  fw = instanceMatrix * fw;
  #endif
  vFtW = ( modelMatrix * fw ).xz; }`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec2 vFtW; uniform vec2 uHazeC; uniform vec2 uHazeF;\n${FOOT_GLSL}`).replace('#include <dithering_fragment>', '#include <dithering_fragment>\n  gl_FragColor.rgb *= 1.0 - townFoot( vFtW );');
  };
  return mat;
}
// opts.glow: aGlow makes a vertex colour self-lit (lamps, headlights, boat windows)
function patch(mat, opts = {}) {
  const { glow = false } = opts, range = opts.range || 'R';
  mat.customProgramCacheKey = () => `city${+glow}${range}`;
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>\nvarying vec3 vHzW; uniform float uFootD; uniform vec2 uHazeF;${glow ? ' attribute float aGlow; varying float vGlow;' : ''}`)
      .replace('#include <project_vertex>', `#include <project_vertex>\n{ ${HAZE_VERT}${glow ? ' vGlow = aGlow;' : ''} }`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vHzW;\n${HAZE_PARS}\n${glow ? 'varying float vGlow; uniform float uGlowI;' : ''}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>${glow ? '\n  totalEmissiveRadiance += diffuseColor.rgb * vGlow * uGlowI;' : ''}`)
      .replace('#include <fog_fragment>', hazeFrag(range));
  };
  return mat;
}
const std = (o = {}, p = {}) => patch(new THREE.MeshStandardMaterial({ roughness: 0.85, metalness: 0, ...o }), p);
// the town is set dressing: matte Lambert shading is plenty and far cheaper per pixel than PBR on this GPU
const lam = (o = {}, p = {}) => { const { roughness, metalness, ...rest } = o; return patch(new THREE.MeshLambertMaterial(rest), p); };

// soft round light cookie (white centre, smooth falloff) for lamp pools and window spill
// (polish round 3: plateau = a flatter, wider middle with a soft rim, so a faint pool still reads as a pool)
// a little tone variation over a painted ground (metres): wide feathered patches (polish round 7: hard-edged discs read as
// oil stains on the streets)
function cookieTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d'), gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  for (const [o, a] of [[0, 1], [0.25, 0.62], [0.5, 0.26], [0.75, 0.07], [1, 0]]) gr.addColorStop(o, `rgba(255,255,255,${a})`);
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
// smooth value noise in [0, 1], N x N, tileable
function valueNoise(N, seed, octaves = [[4, 0.55], [8, 0.3], [16, 0.15]]) {
  const rnd = mulberry(seed), out = new Float32Array(N * N);
  const oct = octaves.map(([s, a]) => ({ s, a, v: Array.from({ length: s * s }, () => rnd()) }));
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    let val = 0;
    for (const o of oct) {
      const fx = (x / N) * o.s, fy = (y / N) * o.s, x0 = Math.floor(fx), y0 = Math.floor(fy), tx = fx - x0, ty = fy - y0;
      const at = (i, j) => o.v[((j + o.s) % o.s) * o.s + ((i + o.s) % o.s)];
      const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
      val += o.a * ((at(x0, y0) * (1 - sx) + at(x0 + 1, y0) * sx) * (1 - sy) + (at(x0, y0 + 1) * (1 - sx) + at(x0 + 1, y0 + 1) * sx) * sy);
    }
    out[y * N + x] = val;
  }
  return out;
}
function canvasTex(c, repeat = true) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}
// a road marking: a white rounded rectangle with a soft edge on a transparent margin, so mipmaps fade it cleanly
function markTexture(round = false) {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  g.filter = 'blur(2px)';
  g.fillStyle = '#fff';
  g.beginPath();
  if (round) g.arc(32, 32, 24, 0, TAU); else g.roundRect(8, 8, 48, 48, 6);
  g.fill();
  const t = canvasTex(c, false);
  t.anisotropy = 8;
  return t;
}
// gentle ripples for the river: a tangent-space normal map from smooth noise, scrolled slowly in update()
function rippleNormalTexture() {
  const N = 256, h = valueNoise(N, 41, [[8, 0.42], [16, 0.33], [32, 0.17], [64, 0.08]]), c = document.createElement('canvas');
  c.width = c.height = N;
  const g = c.getContext('2d'), img = g.createImageData(N, N), H = (x, y) => h[((y + N) % N) * N + ((x + N) % N)];
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const dx = (H(x + 1, y) - H(x - 1, y)) * 6, dy = (H(x, y + 1) - H(x, y - 1)) * 6, l = Math.hypot(dx, dy, 1), i = (y * N + x) * 4;
    img.data[i] = (-dx / l * 0.5 + 0.5) * 255; img.data[i + 1] = (-dy / l * 0.5 + 0.5) * 255; img.data[i + 2] = (1 / l * 0.5 + 0.5) * 255; img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

// Round 12: the lights on the water, painted once for the whole river (140 m along u, near wall v = 0 to far wall v = 1):
// under every lamp of the far quay a long soft streak in its own warm white, thinner ones for the windows behind it, a
// short one under each lamp of the near bank and the bridge, and under the moored boats. rows: [x, from v, length, half width m, strength, colour]
function lightsTexture(rows) {
  const w = 2048, h = 128, c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d'), k = w / 140;
  g.fillStyle = '#000'; g.fillRect(0, 0, w, h);
  g.globalCompositeOperation = 'lighter';
  for (const [x, v, len, half, a, col] of rows) {
    const px = (x + 70) * k, y0 = (1 - v) * h, L = len * h, s = Math.max(1.1, half * k), n = Math.max(8, Math.round(Math.abs(L) / 1.5));
    // slices: narrow and bright at the light, wider and fainter along the water
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n, ww = s * (0.75 + 1.5 * t), gr = g.createLinearGradient(px - ww, 0, px + ww, 0), al = a * Math.pow(1 - t, 1.5) * (0.55 + 0.45 * Math.min(1, t * 8));
      gr.addColorStop(0, `rgba(${col},0)`); gr.addColorStop(0.5, `rgba(${col},${al.toFixed(4)})`); gr.addColorStop(1, `rgba(${col},0)`);
      g.fillStyle = gr; g.fillRect(px - ww, Math.min(y0 + t * L, y0 + t * L - 1), 2 * ww, Math.abs(L) / n + 0.6);
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

// ---------- models ----------
const MODEL_URL = new URL('./assets/models/city.glb', import.meta.url).href;
const modelsPromises = new Map();
// Resolves to { name: BufferGeometry (float, in model space, base at y = 0) } or null. Never rejects.
function loadModels(url = MODEL_URL) {
  let modelsPromise = modelsPromises.get(url);
  if (!modelsPromise) {
    modelsPromise = import('./vendor/addons/loaders/GLTFLoader.js')
      .then(({ GLTFLoader }) => new GLTFLoader().loadAsync(url))
      .then((gltf) => {
        const out = {};
        gltf.scene.updateMatrixWorld(true);
        gltf.scene.traverse((o) => {
          if (!o.isMesh) return;
          const src = o.geometry;
          let g = new THREE.BufferGeometry();
          for (const [name, key] of [['position', 'position'], ['normal', 'normal'], ['color', 'color'], ['_glow', 'aGlow']]) {
            const a = src.getAttribute(name);
            if (!a) continue;
            const arr = new Float32Array(a.count * a.itemSize);
            for (let i = 0; i < a.count; i++) for (let k = 0; k < a.itemSize; k++) arr[i * a.itemSize + k] = a.getComponent(i, k);
            g.setAttribute(key, new THREE.BufferAttribute(arr, a.itemSize));
          }
          if (src.index) g.setIndex(src.index.clone());
          if (!g.getAttribute('aGlow')) g.setAttribute('aGlow', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count), 1));
          if (!g.getAttribute('color')) { const c = new Float32Array(g.attributes.position.count * 3).fill(1); g.setAttribute('color', new THREE.BufferAttribute(c, 3)); }
          // houses and cars come without normals (simplified in the bake): give them flat facets
          if (!g.getAttribute('normal')) { g = g.toNonIndexed(); g.computeVertexNormals(); }
          // polish round 5 (WS3): a zero-length normal (a collapsed sliver in the simplified kit) normalises to NaN in the
          // shader: a whole car drew as a black square with a white bloom halo. Point those up instead.
          { const nr = g.attributes.normal.array; for (let i = 0; i < nr.length; i += 3) { const l = nr[i] * nr[i] + nr[i + 1] * nr[i + 1] + nr[i + 2] * nr[i + 2]; if (!(l > 1e-10)) { nr[i] = 0; nr[i + 1] = 1; nr[i + 2] = 0; } } }
          g.applyMatrix4(o.matrixWorld);
          const fin = g;
          // houses: calm the kit's palette to dusty pastels (saturation kept well under the art bible ceiling)
          if (/^house/.test(o.name)) { const c = fin.attributes.color.array; for (let i = 0; i < c.length; i += 3) { const l = c[i] * 0.3 + c[i + 1] * 0.59 + c[i + 2] * 0.11; for (let k = 0; k < 3; k++) c[i + k] = l + (c[i + k] - l) * 0.45; } }
          fin.computeBoundingBox();
          out[o.name] = fin;
        });
        return out;
      })
      .catch((e) => { console.warn('city: models not loaded, keeping the procedural town', e && e.message); return null; });
    modelsPromises.set(url, modelsPromise);
  }
  return modelsPromise;
}
// Repaint a model's baked colours by role: rules are [test(r, g, b) -> bool, role, lumRef]; unmatched keep their colour.
function roleColours(geo, rules) {
  const c = geo.attributes.color.array, src = geo.userData.srcColor || (geo.userData.srcColor = c.slice());
  for (let i = 0; i < c.length; i += 3) {
    const r = src[i], g = src[i + 1], b = src[i + 2];
    const rule = rules.find(([t]) => t(r, g, b));
    if (!rule) { c[i] = r; c[i + 1] = g; c[i + 2] = b; continue; }
    tmpC.set(P(rule[1]));
    const l = rule[2] ? Math.max(0.6, Math.min(1.3, (r + g + b) / rule[2])) : 1;
    c[i] = tmpC.r * l; c[i + 1] = tmpC.g * l; c[i + 2] = tmpC.b * l;
  }
  geo.attributes.color.needsUpdate = true;
}
const PAINT = (r, g, b) => Math.max(r, g, b) - Math.min(r, g, b) > 0.18 && Math.max(r, g, b) > 0.25; // car body paint

// ---------- the town's street furniture, each a small merged part list at its spot ----------
function lampParts(x, y, z) {
  return [
    // round 10: 82 triangles (was 136); polish round 3: 42 (open shapes where a cap never shows) and the lantern
    // glass self-lit at 0.75 (was 1.7): a small warm dot, not a bloom disc
    [CYL6, TM(x, y + 0.03, z, 0.07, 0.06, 0.07), 'pole'], [TAPER6, TM(x, y + 0.29, z, 0.034, 0.48, 0.034), 'pole'],
    [CYL6, TM(x, y + 0.585, z, 0.06, 0.13, 0.06), 'lampHead', 0.75], [CONE6, TM(x, y + 0.675, z, 0.085, 0.05, 0.085), 'pole'],
  ];
}
function benchParts(x, y, z, ry) {
  const out = [], c = Math.cos(ry), s = Math.sin(ry), at = (u, w) => [x + u * c + w * s, z - u * s + w * c];
  const [sx, sz] = at(0, 0), [bx, bz] = at(0, -0.075);
  out.push([BOX, TM(sx, y + 0.14, sz, 0.5, 0.035, 0.15, ry), 'bench'], [BOX, TM(bx, y + 0.22, bz, 0.5, 0.11, 0.03, ry), 'bench']);
  for (const e of [-0.2, 0.2]) { const [lx, lz] = at(e, -0.01); out.push([BOX, TM(lx, y + 0.065, lz, 0.035, 0.13, 0.15, ry), 'iron']); }
  return out;
}

// Compact an InstancedMesh to the instances whose position passes keep(x, z) (null = all of them), carrying their
// matrices, instance colours and instanced attributes along. The full set is snapshotted on the first cull and is
// the source for every later one, so nothing is lost; the caller restores (keep = null) before any repaint by index.
function cullSet(m, keep) {
  const u = m.userData, geo = m.geometry;
  if (!u.full) {
    if (!keep) return;
    u.full = { n: m.count, mat: m.instanceMatrix.array.slice(0, m.count * 16), col: m.instanceColor ? m.instanceColor.array.slice(0, m.count * 3) : null, attrs: Object.keys(geo.attributes).filter((k) => geo.attributes[k].isInstancedBufferAttribute).map((k) => [k, geo.attributes[k].array.slice()]) };
  }
  const F = u.full, M = m.instanceMatrix.array, C = m.instanceColor ? m.instanceColor.array : null;
  let n = 0;
  for (let i = 0; i < F.n; i++) {
    if (keep && !keep(F.mat[i * 16 + 12], F.mat[i * 16 + 14])) continue;
    M.set(F.mat.subarray(i * 16, i * 16 + 16), n * 16);
    if (C && F.col) C.set(F.col.subarray(i * 3, i * 3 + 3), n * 3);
    for (const [k, arr] of F.attrs) { const a = geo.attributes[k], s = a.itemSize; a.array.set(arr.subarray(i * s, i * s + s), n * s); }
    n++;
  }
  m.count = n;
  m.instanceMatrix.needsUpdate = true;
  if (m.instanceColor) m.instanceColor.needsUpdate = true;
  for (const [k] of F.attrs) geo.attributes[k].needsUpdate = true;
  m.computeBoundingSphere();
  if (!keep) u.full = null; // back in full: the next cull snapshots afresh (a repaint may come in between)
}

// The river. Round 12: no repeating ripple. Three reads of one ripple tile, each turned to its own angle and scale and
// bent by a slow wide swell, never line up again inside the picture; seen flat they stretch along the river. On that:
// deep water, the sky by its height (rose at the far wall, indigo near), the far bank's own lamps and windows as long
// soft streaks (lightsTexture, painted where the lamps really stand), and the moon's path straight below the moon.
const WATER_FRAG = `uniform sampler2D tN; uniform sampler2D tA; uniform float uTime; uniform vec4 uBank; uniform vec3 uDeep; uniform vec3 uShal; uniform vec3 uSkyC; uniform vec3 uZen; uniform vec3 uGlowC; uniform vec3 uKeyC; uniform vec3 uKeyDir; uniform float uNight; uniform vec2 uMoonP; uniform vec2 uHazeC; uniform vec2 uHazeF; varying vec3 vW;
${FOOT_GLSL}
void main() {
  vec2 w = vW.xz; float t = uTime;
  vec2 sw = vec2( sin( w.x * 0.083 + w.y * 0.31 + t * 0.05 ), cos( w.x * 0.061 - w.y * 0.27 - t * 0.04 ) ) * 1.7;
  vec2 q = vec2( w.x * 0.52, w.y ) + sw;
  vec3 a = texture2D( tN, mat2( 0.921, 0.39, -0.39, 0.921 ) * q * 0.127 + t * vec2( 0.009, 0.006 ) ).xyz - 0.5;
  vec3 b = texture2D( tN, mat2( 0.788, -0.616, 0.616, 0.788 ) * ( q - sw * 0.45 ) * 0.371 + t * vec2( -0.017, 0.013 ) + a.xy * 0.12 ).xyz - 0.5;
  vec3 c = texture2D( tN, mat2( 0.99, 0.139, -0.139, 0.99 ) * w * vec2( 0.71, 1.63 ) + t * vec2( 0.034, -0.027 ) + b.xy * 0.1 ).xyz - 0.5;
  vec2 rp = a.xy * 1.0 + b.xy * 0.85 + c.xy * 0.4;
  vec3 N = normalize( vec3( rp.x * 0.7, 1.0, rp.y * 0.7 ) ), V = normalize( cameraPosition - vW ), R = reflect( -V, N );
  float F = 0.1 + 0.9 * pow( 1.0 - max( dot( N, V ), 0.0 ), 3.0 );
  float d = min( uBank.x - w.y, w.y - uBank.y ), shore = 1.0 - smoothstep( 0.0, 1.3, d + rp.x * 0.5 );
  float fv = clamp( ( uBank.x - w.y ) / ( uBank.x - uBank.y ), 0.0, 1.0 ); // 0 at the near wall, 1 at the far one
  vec3 col = mix( uDeep, uShal, shore * 0.6 + 0.3 * smoothstep( 0.05, 0.5, rp.x + rp.y + 0.2 ) );
  col = mix( col, mix( uSkyC, uZen, smoothstep( 0.35, 0.95, R.y ) ), F );
  // painted, not measured: the last light lies on the far half of the water, broken by the swell
  col = mix( col, uGlowC, smoothstep( 0.25, 1.1, fv + rp.y * 0.55 ) * 0.5 );
  // the far bank's lights: long, soft, swaying a little, thinning toward the viewer
  vec2 lu = vec2( ( w.x + rp.x * ( 0.32 + 0.6 * ( 1.0 - fv ) ) ) / 140.0 + 0.5, fv + rp.y * 0.09 );
  col += texture2D( tA, lu ).rgb * ( 0.8 + 1.1 * rp.x );
  // the moon's path: a column of broken silver from the far wall to the near one, under wherever the moon hangs now
  if ( uNight > 0.0 ) {
    vec2 md = normalize( uMoonP - cameraPosition.xz ), pw = w - cameraPosition.xz;
    float off = abs( pw.x * md.y - pw.y * md.x + rp.x * 0.5 ), wide = 0.6 + 0.8 * ( 1.0 - fv );
    float col1 = exp( - off * off / ( wide * wide ) ), gl = texture2D( tN, w * vec2( 0.045, 0.21 ) + t * vec2( 0.004, -0.011 ) + b.xy * 0.03, -2.0 ).y - 0.5; // long flat strokes, sharp however far away
    float sp = smoothstep( 0.02, 0.16, gl + b.x * 0.4 );
    col += vec3( 1.0, 0.88, 0.8 ) * col1 * ( 0.1 + 1.15 * sp ) * uNight;
  }
  // glints: the key light caught on the small ripples
  float g = max( dot( normalize( vec3( ( rp.x + c.y ) * 1.4, 1.0, ( rp.y + c.x ) * 1.4 ) ), normalize( V + uKeyDir ) ), 0.0 );
  col += uKeyC * ( pow( g, 260.0 ) * mix( 2.2, 0.7, uNight ) + pow( g, 24.0 ) * mix( 0.07, 0.02, uNight ) );
  // a thread of foam along the walls, lapping
  float lap = 0.07 + 0.035 * sin( w.x * 2.3 + t * 0.9 ) + 0.09 * a.x, fm = smoothstep( 0.045, 0.0, abs( d - 0.18 - lap ) ) + 0.6 * smoothstep( 0.03, 0.0, abs( d - 0.4 - lap * 1.6 ) );
  col += mix( vec3( 0.55 ), vec3( 0.07, 0.08, 0.13 ), uNight ) * fm * smoothstep( -0.06, 0.12, b.y + 0.05 );
  gl_FragColor = vec4( mix( col, uFootC, townFoot( w ) ), 1.0 );
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export class City {
  // layout: { lots: [{ x0, x1, z0, z1, roadZ }], truckReach, streets: [{ x }], parks: [{ x0, x1, z0, z1 }] } in meters.
  // Each lot is one factory footprint; its truck drives east along z = roadZ, up to truckReach past the lot edge.
  // The ring road (where the cars loop) goes around the whole block and stays east of every truck's turning point,
  // so no car ever crosses a truck road. opts.roadMat is accepted for compatibility; the city paints its own asphalt.
  constructor(scene, layout, opts = {}) {
    this.hazeU = U; // polish round 4: the shared town uniforms, for console experiments (window.factory.scene3d.city.hazeU)
    this.scene = scene;
    this.group = new THREE.Group();
    scene.add(this.group);
    this.lots = layout.lots;
    this.streets = layout.streets || [];
    this.parks = layout.parks || [];
    this.opts = opts;
    const L = this.lots;
    const b = (this.b = { x0: Math.min(...L.map((l) => l.x0)), x1: Math.max(...L.map((l) => l.x1)), z0: Math.min(...L.map((l) => l.z0)), z1: Math.max(...L.map((l) => l.z1)) });
    this.ring = { x0: b.x0 - 1.55, x1: b.x1 + (layout.truckReach || 0) + 0.7, z0: b.z0 - 1.55, z1: b.z1 + 1.55 };
    this.RW = 0.85; // half the ring road's width
    this.WALK = 0.6; // the outer sidewalk's width
    this.roads = L.map((l) => ({ z: l.roadZ, xa: l.x1 - 0.35, xb: this.ring.x1 - 0.7 }));
    this.centre = new THREE.Vector2((this.ring.x0 + this.ring.x1) / 2, (this.ring.z0 + this.ring.z1) / 2);
    U.uHazeC.value.copy(this.centre);
    this.time = 0;
    this.night = true;
    this.painted = []; // vertex-coloured geometries to repaint on a theme switch
    this.recolour = []; // [InstancedMesh, roles[]]: instance colours to repaint on a theme switch
    this.vcMat = lam({ vertexColors: true }, { glow: true });
    // the same for instanced sets, which all have instance colours: one material on both kinds of mesh is built anew at every change of kind
    this.vcMatI = lam({ vertexColors: true }, { glow: true });
    this.vcMatI.color = this.vcMat.color; // one colour object: liftStreets() sets it for both
    this.bridgeX = this.ring.x0; // the west side of the ring road carries on over the river
    const R = this.ring, out = this.RW + this.WALK;
    this.river = { near: R.z0 - this.RW - 0.95, far: R.z0 - this.RW - 0.95 - 5.6 }; // wide enough for the harbor's ship to turn round in
    this.street = []; // static street parts, merged into one mesh in buildStreets()
    this.lampAt = [];
    this.treeAt = [];
    this.bushAt = [];
    this.parkHedges = [];
    // the ground on this side of the river and across it, laid quad by quad while the parts of the town are placed, and
    // every building of the town (town-build.js)
    this.pen = new Pen();
    this.penFar = new Pen();
    this.homes = new Homes(this.centre);
    this.gndU = { uGndMap: { value: null }, uGndGlow: { value: null }, uGndBox: { value: new THREE.Vector4() }, uGndGlowI: { value: 1 } };
    this.groundMat = groundMaterial(this.gndU);
    this.clear = { x0: R.x0 - out - 0.3, x1: R.x1 + out + 0.3, z0: this.river.near, z1: R.z1 + out + 0.3 };
    if (!opts.sliced) drain(this.build());
  }
  // Everything that stands in the town, with places to pause (slices.js).
  *build() {
    const models = loadModels();
    for (const part of ['Sky', 'Ground', 'Parks', 'River']) { this['build' + part](); yield; }
    this.layoutFar();
    this.layoutNear();
    this.bigWheel();
    yield;
    this.padNear();
    yield;
    this.buildStreets();
    yield;
    yield* this.buildTown();
    for (const part of ['GroundLight', 'Cabs', 'Life']) { yield; this['build' + part](); }
    // bounds for every static instanced set (from its matrices), so the frustum culls them; moving ones opt out
    this.group.traverse((o) => { if (o.isInstancedMesh && o.frustumCulled) o.computeBoundingSphere(); });
    // what moves by itself (still.js keeps the rest as one finished picture)
    for (const m of [this.cabBodies, this.cabLights, this.boats, this.ferry, this.decals, this.walkers.mesh]) m.userData.live = true;
    this.reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.view = 'block';
    this.cullF = new THREE.Vector2(0, -1);
    // built in slices, the cars are in before the first theme is painted; built in one go they come when they are loaded
    const M = yield models;
    if (M) this.useModels(M, false);
    else if (!this.opts.sliced) models.then((m) => { if (m) this.useModels(m); });
  }

  // the shared shader uniforms (haze, windows, fog share), for tools and tests
  get uniforms() { return U; }

  vc(parts, mat = this.vcMat) {
    const g = mergeParts(parts);
    this.painted.push(g);
    const m = new THREE.Mesh(g, mat);
    this.group.add(m);
    return m;
  }

  buildSky() {
    this.skyNight = this.gradient(['#141128', '#191630', '#221e42', '#2a2550']);
    this.skyDay = this.gradient(['#b9c6d8', '#c9d3e0', '#dde3ea', '#eef1f5']);
    // the far skyline is a painted backdrop all the way around (see skyline.js), wide enough for the whole block
    this.moonP = { value: new THREE.Vector2(0, -BACKDROP) }; // where the moon stands over the far bank right now (skyline.js face())
    this.skyline = new Skyline(this.scene, { radius: BACKDROP, height: 40, haze: U.uFootC, heading: U.uHazeF, foot: U.uFootD, moon: this.moonP });
  }
  gradient(stops) {
    const c = document.createElement('canvas');
    c.width = 4; c.height = 512;
    const g = c.getContext('2d');
    const gr = g.createLinearGradient(0, 0, 0, 512);
    stops.forEach((s, i) => gr.addColorStop(i / (stops.length - 1), s));
    g.fillStyle = gr; g.fillRect(0, 0, 4, 512);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }

  // Street-level asphalt out to the horizon, under everything; it melts into the sky colour at every camera angle.
  buildGround() {
    const C = this.centre;
    for (let k = 0; k < 48; k++) { const a = (-k / 48) * TAU, b = (-(k + 1) / 48) * TAU, P = (r, t) => [C.x + Math.cos(t) * r, -0.014, C.y + Math.sin(t) * r]; this.pen.poly([P(0, a), P(170, a), P(170, b)], GROUND.road); }
    // the scene's own flat ground plane (scene3d.js) lies just under this one and is fully covered by it: hide it
    // (see setTheme, which runs after scene3d has finished building) so the street is not shaded twice per pixel
    this.hideUnderlay = () => { for (const o of this.scene.children) if (o.isMesh && o.rotation.x !== 0 && Math.abs(o.position.y + 0.02) < 0.005 && o.geometry && (o.geometry.parameters?.radius >= 30 || o.geometry.parameters?.width >= 100)) o.visible = false; };
  }

  // True when (x, z) lies on a truck road (with a margin): nothing is planted there.
  onRoad(x, z, margin = 1) { return this.roads.some((r) => x > r.xa - 0.2 && x < r.xb + margin && Math.abs(z - r.z) < margin); }

  // A raised sidewalk: kerb stones round flagged paving (w along x, d along z).
  walk(cx, cz, w, d, r = 0.3) { pad(this.pen, cx - w / 2, cz - d / 2, cx + w / 2, cz + d / 2, 0.012, 'walk', { r }); }

  // The bands of houses inside the ring, east of the factories, between the truck roads: x from ex0 to ex1, z edges in
  // pairs (each band is a raised pavement round a lawn, buildStreets, with its houses in buildSkyline).
  infill() {
    const R = this.ring;
    return { ex0: this.b.x1 + 1.3, ex1: R.x1 - 0.75 - 0.4, edges: [R.z0 + 0.6 + 0.4, ...this.roads.map((r) => r.z).sort((a, b) => a - b).flatMap((z) => [z - 1.3, z + 1.3]), R.z1 - 0.6 - 0.4] };
  }

  buildStreets() {
    const ring = this.ring, o = new THREE.Object3D(), parts = this.street, RW = this.RW, WK = this.WALK, rnd = mulberry(314);
    // raised sidewalks with soft rounded curbs right around each factory, and the truck roads laid over them
    for (const l of this.lots) this.walk((l.x0 + l.x1) / 2, (l.z0 + l.z1) / 2, l.x1 - l.x0 + 1.4, l.z1 - l.z0 + 1.4, 0.45);
    for (const r of this.roads) { pad(this.pen, r.xa, r.z - 0.78, r.xb, r.z + 0.78, 0.028, 'road', { r: 0.12, kerb: 0.07 }); }
    {
      const { ex0, ex1, edges } = this.infill();
      for (let k = 0; k < edges.length; k += 2) {
        const za = edges[k] - 0.15, zb = edges[k + 1] + 0.15, xa = ex0 - 0.15, xb = ex1 + 0.15;
        if (zb - za < 1) continue;
        pad(this.pen, xa, za, xb, zb, 0.012, 'walk', { r: 0.35 });
        patchOn(this.pen, xa + 0.42, za + 0.42, xb - 0.42, zb - 0.42, 0.028, 'grass', 0.2);
      }
    }
    // the cross street between the factories is a boulevard: a planted middle strip with trees, hedges and lamps, open
    // where a truck road crosses it
    this.median = [];
    for (const s of this.streets) {
      let a = ring.z0 + RW + 1.15;
      for (const zc of [...this.roads.filter((r) => r.xa < s.x).map((r) => r.z).sort((p, q) => p - q), 1e3]) {
        const b = Math.min(zc - 1.5, ring.z1 - RW - 1.15);
        if (b - a > 1.5) {
          pad(this.pen, s.x - 0.36, a, s.x + 0.36, b, 0.03, 'grass', { r: 0.34, kerb: 0.07 });
          this.median.push([s.x, a, b]);
          for (let z = a + 0.55, k = 0; z < b - 0.3; z += 1.25, k++) { if (k % 3 === 1) this.lampAt.push([s.x, z, 0.03, 0.03, false, 1, 1]); else this.treeAt.push([s.x, 0.03, z, 0.72 + rnd() * 0.16, rnd(), rnd()]); if (z + 0.9 < b) this.bushAt.push([s.x + (rnd() - 0.5) * 0.12, 0.03, z + 0.62, 0.5 + rnd() * 0.2, rnd(), rnd()]); }
        }
        a = zc + 1.5;
      }
    }
    // the outer sidewalks along the far side of the ring road (west, south and east; the north side is the promenade)
    const ox0 = ring.x0 - RW - WK / 2, ox1 = ring.x1 + RW + WK / 2, oz1 = ring.z1 + RW + WK / 2, nz = this.river.near;
    this.walk(ox0, (nz + ring.z1 + RW + WK) / 2, WK, ring.z1 + RW + WK - nz, 0.2);
    this.walk((ring.x0 + ring.x1) / 2, oz1, ring.x1 - ring.x0 + 2 * RW, WK, 0.2);
    this.walk(ox1, (nz + ring.z1 + RW + WK) / 2, WK, ring.z1 + RW + WK - nz, 0.2);
    // street lamps: fewer and stubby, along the north, west and east sides, none where a truck drives
    const lamps = this.lampAt;
    for (const l of this.lots) {
      for (let x = l.x0 + 0.6; x <= l.x1 - 0.4; x += 4.4) lamps.push([x, l.z0 - 0.5, 0.01]);
      for (let z = l.z0 + 2.2; z <= l.z1 - 1.8; z += 4.2) { lamps.push([l.x0 - 0.5, z, 0.01, 0.01, false, 1, 1]); lamps.push([l.x1 + 0.5, z, 0.01, 0.01, false, 1, 1]); }
    }
    for (const p of this.parks) for (const [u, v] of PARK_LAMPS) lamps.push([p.x0 + (p.x1 - p.x0) * u, p.z0 + (p.z1 - p.z0) * v, 0.06]);
    for (let z = ring.z0 + 3; z < ring.z1 - 1; z += 7.4) lamps.push([ox0 + 0.12, z, 0.02, 0.02, false, 1, 1]);
    for (let x = ring.x0 + 2.6; x < ring.x1; x += 7.6) lamps.push([x, oz1 - 0.12, 0.02]);
    for (let z = ring.z0 + 2.6; z < ring.z1; z += 7.6) if (!this.onRoad(ox1, z, 1.2)) lamps.push([ox1 - 0.12, z, 0.02, 0.02, false, 1, 1]);
    const lit = lamps.filter(([x, z]) => !this.onRoad(x, z));
    // polish round 2: the lane south of the block (layoutNear): posts on both pavements, staggered, each with a small
    // soft pool (about half the size and strength of the block's) and a dimmer head, so the foreground is lit but
    // never a row of orange blobs under the bloom
    for (const [x, z] of this.nearTown.lamps) lit.push([x, z, 0.004, 0.004, false, 0.5]);
    // round 10: the far bank's street lamps (posts only: their pools are painted into the far ground, see buildFarGround)
    for (const [x, z] of this.far.poles) lit.push([x, z, 0.004, 0.004, true]);
    this.lampAt = lit;
    const lampG = mergeParts(lampParts(0, 0, 0));
    this.painted.push(lampG);
    this.poles = new THREE.InstancedMesh(lampG, this.vcMatI, lit.length);
    lit.forEach(([x, z, gy, , , k = 1], i) => {
      o.position.set(x, gy, z); o.scale.setScalar(1); o.rotation.set(0, 0, 0); o.updateMatrix(); this.poles.setMatrixAt(i, o.matrix);
      this.poles.setColorAt(i, tmpC.setScalar(k < 1 ? 0.62 : 1));
    });
    this.group.add(this.poles);
    // street trees in round planters, benches, a bus shelter, bollards and hydrants: sparse, all in the street mesh
    const busy = [[ring.x0 + 7.4, oz1], [ox0, ring.z0 + 9.7]];
    const planter = (x, z, s = 1) => { if (lit.some((l) => Math.hypot(l[0] - x, l[1] - z) < 0.7) || busy.some((b) => Math.hypot(b[0] - x, b[1] - z) < 0.9) || this.onRoad(x, z, 0.9)) return; this.pen.tube(x, 0.01, z, 0.15, 0.19, 0.13, 10, { layer: LAYER.stone, tone: [0.7, 0.65, 0.56] }); disc(this.pen, x, z, 0.165, 0.165, 0.15, 'soil', 10); this.treeAt.push([x, 0.12, z, 0.72 * s, rnd(), rnd()]); };
    const bollard = (x, z) => parts.push([CYL6C, TM(x, 0.08, z, 0.035, 0.16, 0.035), 'iron'], [DOME8, TM(x, 0.16, z, 0.035, 0.03, 0.035), 'iron']);
    const hydrant = (x, z) => parts.push([CYL8, TM(x, 0.08, z, 0.04, 0.16, 0.04), 'hydrant'], [DOME8, TM(x, 0.16, z, 0.045, 0.04, 0.045), 'hydrant'], [CYL6C, TM(x, 0.1, z, 0.07, 0.025, 0.025, 0, 0, Math.PI / 2), 'hydrant']);
    const shelter = (x, z, ry) => {
      const c = Math.cos(ry), s = Math.sin(ry), at = (u, w) => [x + u * c + w * s, z - u * s + w * c];
      const [rx, rz] = at(0, 0), [gx, gz] = at(0, -0.14);
      parts.push([rbox(0.9, 0.035, 0.36, 0.015), TM(rx, 0.47, rz, 1, 1, 1, ry), 'shelter'], [BOX, TM(gx, 0.27, gz, 0.86, 0.36, 0.02, ry), 'shelterGlass', 0.12]);
      for (const e of [-0.42, 0.42]) { const [px, pz] = at(e, -0.14); parts.push([BOX, TM(px, 0.23, pz, 0.03, 0.46, 0.03, ry), 'shelter']); }
      parts.push(...benchParts(...at(0, -0.04).flatMap((v, k) => (k ? [v] : [v, 0])), ry));
      const [lx, lz] = at(0, 0.05);
      parts.push([BOX, TM(lx, 0.45, lz, 0.8, 0.012, 0.2, ry), 'lampHead', 0.5]);
    };
    // west and south outer walks: trees between the lamps, a bench now and then
    for (let z = ring.z0 + 0.6; z < ring.z1 + RW; z += 2.6) planter(ox0, z, 0.9 + rnd() * 0.25);
    for (let x = ring.x0 + 0.1; x < ring.x1 - 0.5; x += 2.8) { if (rnd() < 0.18) continue; planter(x, oz1 + 0.04, 0.9 + rnd() * 0.25); }
    for (let z = ring.z0 + 1.2; z < ring.z1; z += 3.4) if (!this.onRoad(ox1, z, 1.4)) planter(ox1 + 0.05, z, 0.85 + rnd() * 0.2);
    shelter(ring.x0 + 7.4, oz1 - 0.05, 0);
    shelter(ox0 - 0.02, ring.z0 + 9.7, -Math.PI / 2);
    for (const [x, z] of [[ox0 + 0.2, ring.z1 - 3.2], [ring.x1 - 6, oz1 - 0.2], [ox1 - 0.2, ring.z0 + 1.3]]) hydrant(x, z);
    // bollards where the paths meet the corners, and at the ends of the cross street
    for (const [x, z] of [[ox0, ring.z1 + RW + 0.1], [ring.x0 - RW - 0.1, oz1], [ox1, ring.z1 + RW + 0.1], [ring.x1 + RW + 0.1, oz1]]) for (const k of [-0.18, 0, 0.18]) bollard(x + (Math.abs(x - ox0) < 0.01 || Math.abs(x - ox1) < 0.01 ? k : 0), z + (Math.abs(z - oz1) < 0.01 ? k : 0));
    // lane markings in a muted cream (gold is only for things you can click): soft-edged quads with mipmaps, so the
    // dashes fade instead of shimmering. Centre lines, zebra crossings at every junction of the ring and the cross
    // street, and manhole covers, one instanced mesh with instance colours.
    const marks = []; // [x, z, sx, sz, y, role]
    const D = (x, z, sx, sz, y = -0.005) => marks.push([x, z, sx, sz, y, 'lane']);
    const near = (v, list, d) => list.some((a) => Math.abs(v - a) < d);
    const xJ = [ring.x0, ring.x1, ...this.streets.map((s) => s.x)], zJ = [ring.z0, ring.z1];
    for (let x = ring.x0 + 1.3; x < ring.x1 - 1.2; x += 0.9) if (!near(x, xJ, 1.6)) { D(x, ring.z0, 0.36, 0.05); D(x, ring.z1, 0.36, 0.05); }
    for (let z = ring.z0 + 1.3; z < ring.z1 - 1.2; z += 0.9) { if (!near(z, zJ, 1.6)) D(ring.x0, z, 0.05, 0.36); if (!this.roads.some((r) => Math.abs(z - r.z) < 1.5) && !near(z, zJ, 1.6)) D(ring.x1, z, 0.05, 0.36); }
    for (const r of this.roads) for (let x = r.xa + 0.9; x < r.xb - 1.6; x += 0.85) D(x, r.z, 0.34, 0.05, 0.034);
    // zebras: bars run along the traffic, laid across the road just short of each junction
    const zebraX = (cx, z, half) => { for (let u = -half + 0.09; u <= half - 0.08; u += 0.19) D(cx + u, z, 0.1, 0.5); }; // across a north-south road
    const zebraZ = (x, cz, half) => { for (let u = -half + 0.09; u <= half - 0.08; u += 0.19) D(x, cz + u, 0.5, 0.1); }; // across an east-west road
    for (const zc of [ring.z0, ring.z1]) {
      const s = zc === ring.z0 ? 1 : -1;
      zebraX(ring.x0, zc + s * (RW + 0.45), RW); zebraX(ring.x1, zc + s * (RW + 0.45), RW);
      zebraZ(ring.x0 + RW + 0.45, zc, RW); zebraZ(ring.x1 - RW - 0.45, zc, RW);
      for (const st of this.streets) { zebraX(st.x, zc + s * (RW + 0.45), 1.3); zebraZ(st.x - 1.45 - 0.45, zc, RW); zebraZ(st.x + 1.45 + 0.45, zc, RW); }
    }
    for (const r of this.roads) for (let u = -0.63; u <= 0.64; u += 0.19) D(ring.x1 - RW - 0.45, r.z + u, 0.5, 0.1, 0.034);
    for (let k = 0; k < 9; k++) { const t = (k + 0.5) / 9, x = ring.x0 + 2 + t * (ring.x1 - ring.x0 - 4); if (!near(x, xJ, 1.8)) marks.push([x, k % 2 ? ring.z0 + 0.42 : ring.z1 - 0.42, 0.3, 0.3, -0.006, 'manhole']); }
    for (const z of [ring.z0 + 6, ring.z1 - 5]) marks.push([ring.x0 + 0.42, z, 0.3, 0.3, -0.006, 'manhole']);
    // the streets of the near town and of the far bank: centre dashes, and zebras where the lane is crossed
    const NT = this.nearTown, FT = this.far, inner = (x, z) => x > this.clear.x0 - 0.3 && x < this.clear.x1 + 0.3 && z < this.clear.z1;
    for (const s of NT.streets) for (let x = NT.x0 + 1; x < NT.x1; x += 1.05) if (!inner(x, s.z) && !near(x, NT.cross, 1.5) && this.inTown(x, s.z, 4)) D(x, s.z, 0.4, 0.045);
    for (const x of NT.cross) for (let z = NT.z0 + 0.6; z < NT.z1; z += 1.05) if (!inner(x, z) && !near(z, NT.streets.map((s) => s.z), 1.5) && !(NT.park && z > NT.park.z0 - 0.4 && z < NT.park.z1 + 0.2) && this.inTown(x, z, 4)) D(x, z, 0.045, 0.4);
    for (const x of NT.cross) for (const s of NT.streets) if (Math.abs(s.z - this.laneZ) < 9 && Math.abs(x - this.centre.x) < 40 && !inner(x, s.z)) for (const e of [-1, 1]) for (let u = -0.56; u <= 0.57; u += 0.19) D(x + e * 0.98, s.z + u, 0.42, 0.1);
    for (let x = FT.x0 + 2; x < FT.x1 - 2; x += 1.05) if (this.inTown(x, (FT.zq + FT.zr) / 2, 4) && Math.abs(x - this.bridgeX) > 1) D(x, (FT.zq + FT.zr) / 2 - 0.02, 0.4, 0.045);
    for (const [x, z, a] of FT.dashes) marks.push([x, z, 0.36, 0.045, -0.005, 'lane', -a]);
    this.lineMat = lam({ map: markTexture(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    // the texture has a soft margin: the quad is a little larger than the painted mark
    const dm = new THREE.InstancedMesh(new THREE.PlaneGeometry(1.33, 1.33).rotateX(-Math.PI / 2), this.lineMat, marks.length);
    marks.forEach(([x, z, sx, sz, y, role, ry = 0], i) => { o.position.set(x, y, z); o.rotation.set(0, ry, 0); o.scale.set(sx, 1, sz); o.updateMatrix(); dm.setMatrixAt(i, o.matrix); dm.setColorAt(i, this.roleColor(role)); });
    dm.renderOrder = 1;
    this.marks = dm;
    this.recolour.push([dm, marks.map((m) => m[5])]);
    this.group.add(dm);
    this.buildStreetMesh();
  }

  // The static street parts, merged into one mesh: the town on this side of the river first, then the far quay,
  // plazas and railings across it, so the floor view can draw only the first part (round 9, see setView).
  buildStreetMesh() {
    const old = this.streetMesh;
    if (old) { this.painted.splice(this.painted.indexOf(old.geometry), 1); this.group.remove(old); old.geometry.dispose(); }
    const cut = this.river.far + 0.6, garden = this.nearTown.park.z0, near = [], far = []; // (no floor view reaches the garden south of the lane)
    // (polish round 7: and the quay's rails, bulbs and benches further along than any floor view reaches)
    for (const p of this.street) (p[1].elements[14] < cut || p[1].elements[14] > garden || Math.abs(p[1].elements[12]) > LOD_X ? far : near).push(p);
    this.streetMesh = this.vc(near.concat(far));
    this.streetMesh.receiveShadow = true;
    this.streetMesh.userData.nearVerts = near.reduce((n, [g]) => n + (g.index ? g.index.count : g.attributes.position.count), 0);
  }

  // Pocket parks on the empty corners of the block: a mown lawn inside a flagged pavement, gravel paths with stone
  // edges, a fountain, flower beds, benches and planters, and one feature each (a bandstand, a playground); the ground
  // is laid with the town's surfaces (this.pen), the rest joins the street mesh, trees and bushes are instanced on top.
  buildParks() {
    if (!this.parks.length) return;
    const parts = this.street, pen = this.pen, STONE = { layer: LAYER.stone, tone: [0.72, 0.67, 0.58] }, COPE = { layer: LAYER.render, tone: [0.86, 0.81, 0.71] };
    this.parks.forEach((p, pi) => {
      const rnd = mulberry(90 + pi * 7);
      const w = p.x1 - p.x0, d = p.z1 - p.z0, cx = (p.x0 + p.x1) / 2, cz = (p.z0 + p.z1) / 2;
      pad(pen, p.x0, p.z0, p.x1, p.z1, 0.012, 'walk', { r: 0.4 });
      // four lawn quarters with a low stone edge, each rounded, the gravel crossing between them
      patchOn(pen, p.x0 + 0.5, p.z0 + 0.5, p.x1 - 0.5, p.z1 - 0.5, 0.027, 'path', 0.2);
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
        const xa = sx < 0 ? p.x0 + 0.5 : cx + 0.4, xb = sx < 0 ? cx - 0.4 : p.x1 - 0.5, za = sz < 0 ? p.z0 + 0.5 : cz + 0.42, zb = sz < 0 ? cz - 0.42 : p.z1 - 0.5;
        pad(pen, xa, za, xb, zb, 0.05, 'lawn', { r: 0.5, kerb: 0.05, foot: 0.02 });
      }
      // the round place where the paths cross, and the fountain: a moulded basin, a pedestal bowl and falling water
      const WATER = { layer: LAYER.render, tone: [0.36, 0.62, 0.74] };
      disc(pen, cx, cz, 1.5, 1.5, 0.066, 'setts', 28);
      pen.tube(cx, 0.066, cz, 1.02, 0.98, 0.05, 24, COPE); pen.tube(cx, 0.11, cz, 0.94, 0.9, 0.1, 24, { ...STONE, noTop: true }); pen.tube(cx, 0.21, cz, 0.99, 0.97, 0.035, 24, { ...COPE, noTop: true });
      pen.poly(Array.from({ length: 24 }, (_, k) => { const a = (-k / 24) * TAU; return [cx + Math.cos(a) * 0.97, 0.243, cz + Math.sin(a) * 0.97]; }), COPE); disc(pen, cx, cz, 0.85, 0.85, 0.26, WATER, 24);
      pen.tube(cx, 0.2, cz, 0.16, 0.08, 0.24, 10, STONE); pen.tube(cx, 0.44, cz, 0.12, 0.4, 0.09, 14, COPE); disc(pen, cx, cz, 0.36, 0.36, 0.545, WATER, 14); pen.tube(cx, 0.52, cz, 0.07, 0.05, 0.16, 8, STONE); pen.blob(cx, 0.72, cz, 0.08, 0.1, 0.08, COPE);
      // four planted beds in the lawns
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
        const fx = cx + sx * 1.95, fz = cz + sz * 1.12;
        pad(pen, fx - 0.5, fz - 0.28, fx + 0.5, fz + 0.28, 0.1, 'soil', { r: 0.2, kerb: 0.05, foot: 0.04 });
        for (const e of [-0.27, 0, 0.27]) pen.blob(fx + e, 0.1, fz, 0.2, 0.08, 0.2, { layer: LAYER.grass, tone: [0.2, 0.36, 0.12] }, 7);
        for (let k = 0; k < 34; k++) { const u = (rnd() - 0.5) * 0.84, v = (rnd() - 0.5) * 0.36, r = 0.026 + rnd() * 0.02; parts.push([BUD, TM(fx + u, 0.165 - Math.abs(v) * 0.12, fz + v, r, r * 0.8, r), ['flowerA', 'flowerB', 'flowerC'][(((u + 0.42) / 0.28 | 0) + pi) % 3]]); }
      }
      // benches facing the long path, planters at the path ends
      if (!pi) for (const u of [-0.3, 0.3]) for (const s of [-1, 1]) parts.push(...benchParts(cx + u * w, 0.045, cz + s * 0.6, s > 0 ? Math.PI : 0));
      for (const [px, pz] of [[cx - w / 2 + 0.3, cz], [cx + w / 2 - 0.3, cz], [cx, cz - d / 2 + 0.3], [cx, cz + d / 2 - 0.3]]) {
        pen.tube(px, 0.02, pz, 0.15, 0.21, 0.17, 10, STONE); disc(pen, px, pz, 0.18, 0.18, 0.2, 'soil', 10);
        this.bushAt.push([px, 0.16, pz, 0.62, rnd(), rnd()]);
      }
      const fx = cx + (pi ? -1 : 1) * w * 0.3, fz = cz + (pi ? 1 : -1) * (d / 4 + 0.2);
      if (pi === 0) {
        // the bandstand: a stone plinth with steps, eight slim posts under a scalloped trim, a tiled roof with a finial
        disc(pen, fx, fz, 1.15, 1.15, 0.066, 'path', 16); pen.tube(fx, 0.05, fz, 0.8, 0.78, 0.13, 8, STONE); pen.tube(fx, 0.18, fz, 0.83, 0.83, 0.03, 8, COPE); disc(pen, fx, fz, 0.76, 0.76, 0.225, 'deck', 8);
        pen.box(fx, 0.05, fz + 0.84, 0.44, 0.07, 0.2, STONE); pen.box(fx, 0.05, fz + 0.78, 0.44, 0.13, 0.1, STONE);
        for (let k = 0; k < 8; k++) { const a = (k / 8) * TAU + TAU / 16; pen.tube(fx + Math.cos(a) * 0.68, 0.22, fz + Math.sin(a) * 0.68, 0.024, 0.02, 0.5, 6, COPE); }
        pen.tube(fx, 0.7, fz, 0.8, 0.8, 0.07, 8, { ...COPE, noTop: true });
        const TILE = { layer: LAYER.clay, tone: [0.7, 0.32, 0.22] };
        pen.tube(fx, 0.76, fz, 0.92, 0.5, 0.2, 8, { ...TILE, noTop: true }); pen.tube(fx, 0.96, fz, 0.5, 0.06, 0.28, 8, { ...TILE, noTop: true }); pen.blob(fx, 1.28, fz, 0.06, 0.1, 0.06, COPE);
        parts.push([CYL8, TM(fx, 0.69, fz, 0.2, 0.02, 0.2), 'lampHead', 1.2]);
        for (const a of [0.7, 2.4, 3.9, 5.5]) parts.push(...benchParts(fx + Math.cos(a) * 1.25, 0.05, fz + Math.sin(a) * 1.25, -a - Math.PI / 2));
      } else {
        // the playground: a sand pit in a timber edge, a slide with a ladder, swings, a seesaw and a climbing dome
        pad(pen, fx - 1.35, fz - 0.85, fx + 1.35, fz + 0.85, 0.075, { layer: LAYER.path, tone: [0.86, 0.71, 0.47] }, { r: 0.45, kerb: 0.07, foot: 0.04 });
        parts.push([rbox(0.3, 0.04, 0.3, 0.015), TM(fx - 0.75, 0.33, fz - 0.2), 'playA'], [rbox(0.62, 0.03, 0.22, 0.012), TM(fx - 0.38, 0.2, fz - 0.2, 1, 1, 1, 0, 0, -0.5), 'playC'], [new THREE.ConeGeometry(0.27, 0.2, 4), TM(fx - 0.75, 0.74, fz - 0.2, 1, 1, 1, Math.PI / 4), 'playB']);
        for (const e of [-0.13, 0.13]) for (const q of [-0.33, -0.07]) parts.push([CYL6C, TM(fx - 0.75 + e, 0.36, fz + q, 0.018, 0.64, 0.018), 'playC']);
        for (const e of [-0.45, 0.45]) for (const t of [-0.16, 0.16]) parts.push([CYL6C, TM(fx + 0.45 + e + t * 0.4, 0.3, fz + 0.35, 0.018, 0.56, 0.018, 0, 0, t * 1.4), 'playB']);
        parts.push([CYL6C, TM(fx + 0.45, 0.56, fz + 0.35, 0.02, 1.0, 0.02, 0, 0, Math.PI / 2), 'iron']);
        for (const e of [-0.18, 0.18]) parts.push([BOX, TM(fx + 0.45 + e, 0.22, fz + 0.35, 0.14, 0.025, 0.08), 'playA'], [CYL6C, TM(fx + 0.45 + e, 0.39, fz + 0.35, 0.006, 0.34, 0.006), 'iron']);
        parts.push([rbox(0.8, 0.03, 0.08, 0.012), TM(fx + 0.55, 0.16, fz - 0.35, 1, 1, 1, 0, 0, 0.18), 'playC'], [CYL6C, TM(fx + 0.55, 0.1, fz - 0.35, 0.05, 0.12, 0.05), 'iron'], [DOME8, TM(fx - 0.2, 0.07, fz + 0.4, 0.32, 0.3, 0.32), 'playB']);
        for (const a of [1.2, 4.3]) parts.push(...benchParts(fx + Math.cos(a) * 1.7, 0.05, fz + Math.sin(a) * 1.2, -a - Math.PI / 2));
      }
      // trees in clumps, kept off the paths, the fountain, the beds and the feature
      let n = 0;
      for (let c = 0; c < 40 && n < 21; c++) {
        const ux = p.x0 + 0.9 + rnd() * (w - 1.8), uz = p.z0 + 0.9 + rnd() * (d - 1.8), want = 2 + ((rnd() * 3) | 0);
        for (let k = 0, got = 0; k < 30 && got < want && n < 21; k++) {
          const x = ux + (rnd() - 0.5) * 2, z = uz + (rnd() - 0.5) * 1.6, s = 0.85 + rnd() * 0.45;
          if (x < p.x0 + 0.8 || x > p.x1 - 0.8 || z < p.z0 + 0.8 || z > p.z1 - 0.8) continue;
          if (Math.abs(z - cz) < (pi ? 2.0 : 1.0) || Math.abs(x - cx) < 0.9 || Math.hypot(x - cx, z - cz) < 2.7 || Math.hypot(x - fx, z - fz) < 1.7) continue;
          if (this.treeAt.some((t) => Math.hypot(t[0] - x, t[2] - z) < 0.95)) continue;
          this.treeAt.push([x, 0.045, z, s, rnd(), rnd()]);
          n++; got++;
        }
      }
      // clipped hedges along the lawn edges, gapped at the paths, and loose bushes at the corners
      for (const s of [-1, 1]) for (const q of [-1, 1]) { const x0 = q < 0 ? p.x0 + 0.75 : cx + 0.9, x1 = q < 0 ? cx - 0.9 : p.x1 - 0.75; for (let x = x0; x + 0.9 < x1; x += 1.0) this.parkHedges.push([x + 0.5, cz + s * (d / 2 - 0.66), 1.0]); }
      for (let k = 0; k < 8; k++) { const x = (k & 1 ? p.x0 + 0.75 : p.x1 - 0.75) + (rnd() - 0.5) * 0.3, z = cz + (rnd() - 0.5) * (d - 2); if (Math.abs(z - cz) > 0.7 && Math.hypot(x - fx, z - fz) > 1.6) this.bushAt.push([x, 0.04, z, 0.7 + rnd() * 0.4, rnd(), rnd()]); }
    });
  }

  // One InstancedMesh from [x, y, z, sx, sy, sz, ry] rows.
  instanceSet(geo, mat, rows, tints) {
    const m = new THREE.InstancedMesh(geo, mat, Math.max(1, rows.length));
    m.count = rows.length;
    const o = new THREE.Object3D();
    // polish round 5 (WS3): a row with a non-finite value (a far block whose plot came out empty) keeps its slot (colours
    // go by index) but draws nothing; a NaN matrix also poisoned the set's bounding sphere
    rows.forEach(([x, y, z, sx, sy, sz, ry], i) => { if (!Number.isFinite(x + y + z + sx + sy + sz + (ry || 0))) { x = y = z = 0; sx = sy = sz = 1e-6; ry = 0; } o.position.set(x, y, z); o.scale.set(sx, sy, sz); o.rotation.set(0, ry || 0, 0); o.updateMatrix(); m.setMatrixAt(i, o.matrix); if (tints) m.setColorAt(i, tints[i]); });
    m.computeBoundingSphere();
    this.group.add(m);
    return m;
  }

  // Round 10: the far bank's street grid, shared by the painted ground (buildFarGround), the buildings (buildSkyline)
  // and the lamps (buildStreets). From the water: the quay walk (buildRiver), a quay road, then rows of paved blocks
  // ("pads", 4.8 x 3.2 m with a curb) between 1.4 m north-south streets and 1.2 m east-west ones; the avenue off the
  // bridge is one of the streets. Pads are kept while their haze distance from the block camera (heading north) is
  // under the backdrop's, so the ground reaches the haze everywhere and never ends in a void.
  // Polish round 3 (WS2): the street grid is no longer a checkerboard square to the river. It is turned ROT (about
  // 7.5 degrees) and bowed: rows are arcs round a centre RC m to the north, so the grid curves along the quay like an
  // old town that grew from the water. Grid coordinates (u along the streets, v away from the water) map to the
  // ground through gridAt(u, v); every lot keeps its own centre and turn (ang, the canvas angle of +u). Where the bowed
  // grid leaves a wedge between itself and the straight quay road, the wedge is a quay garden (lawn, trees, a market).
  // Lots are one, two (along the street) or two deep (1 x 1, 2 x 1, 1 x 2 cells) and each takes one of the typologies
  // in buildFarTown, never the same as a neighbour's. The straight diagonal avenue of polish round 1 is gone.
  layoutFar() {
    const zq = this.river.far - 1.0, zr = zq - 1.2, PX = 6.0, ST = 1.2, PZ = 4.6, STZ = 1.0, ROT = 0.11, RC = 300;
    const F = (this.far = { x0: this.centre.x - TOWN_FULL - 2, x1: this.centre.x + TOWN_FULL + 2, z0: this.centre.y - TOWN_FULL - 1, z1: zq + 0.02, zq, zr, PX, ST, PZ, STZ, ROT, RC, lots: [], pools: [], poles: [], quay: [] });
    const cx = this.centre.x, cz = this.centre.y, rnd = mulberry(909);
    const metric = (x, z) => Math.hypot((x - cx) * HAZE_LAT, cz - z);
    this.farMetric = metric;
    // polish round 7: the town is a full disc round the block (inTown), not the wedge a north-looking camera sees: an
    // orbit used to look at bare asphalt past the wedge's sides (the far-left bank, and the whole north-west)
    const inTown = (this.inTown = (x, z, m = 0) => Math.hypot(x - cx, z - cz) < TOWN_FULL - m);
    const cr = Math.cos(ROT), sr = Math.sin(ROT), ox = cx - 3;
    let oz = 0;
    const raw = (u, v) => { const a = u / RC, xp = (RC - v) * Math.sin(a), zp = (RC - v) * Math.cos(a) - RC; return [ox + xp * cr - zp * sr, oz + xp * sr + zp * cr]; };
    // anchor: in the middle of the view the grid's first street (v 0 to STZ) runs just north of the quay road; to the
    // east the turned grid runs into the quay road and its first lots are cut off by it (clipped, see buildFarTown),
    // to the west it leaves a widening wedge, the quay garden
    oz = zr - 0.5 - raw(0, 0)[1];
    const gridAt = (F.gridAt = raw);
    const frame = (F.frame = (u, v) => { const [x, z] = raw(u, v), [x2, z2] = raw(u + 0.05, v); return { x, z, ang: Math.atan2(z2 - z, x2 - x) }; });
    // polish round 4: four districts across the bank, by distance east of the centre (boundaries jittered by seed):
    // the old town (west: narrow lots, terraces, the church, the market), the centre (civic, flats, a tower or two,
    // the heroes), the garden suburb (wide lots of villas and greens, low) and the works (east: wide lots of
    // sawtooth sheds and warehouses). Each has its own column width, so the street rhythm breaks between them; row
    // depths vary a little too.
    const rd = mulberry(4242), jit = () => (rd() - 0.5) * 4;
    const DB = [-14 + jit(), 3 + jit(), 17 + jit()];
    const district = (F.district = (x) => { const d = x - cx; return d < DB[0] ? 'old' : d < DB[1] ? 'centre' : d < DB[2] ? 'garden' : 'works'; });
    const COLW = { old: [4.5, 5.3], centre: [5.6, 6.6], garden: [6.6, 7.6], works: [7.4, 8.6] };
    const colW = (u) => { const [a, b] = COLW[district(ox + u)]; return a + (b - a) * rd(); };
    const E = new Map([[0, 0]]);
    for (let c = 0; c <= 16; c++) E.set(c + 1, E.get(c) + colW(E.get(c) + 3));
    for (let c = -1; c >= -16; c--) E.set(c, E.get(c + 1) - colW(E.get(c + 1) - 3));
    const RV = [0];
    for (let r = 0; r < 12; r++) RV.push(RV[r] + PZ * (0.82 + 0.36 * rd()));
    F.colEdge = (c) => E.get(Math.max(-16, Math.min(17, c)));
    // cells: (col, row); a lot's ground in grid coordinates is [u0, u1] x [v0, v1]
    const ROWS = 7, ROWS_ALL = 11, cells = new Map();
    const cellU = (c) => [E.get(c) + ST / 2, E.get(c + 1) - ST / 2], cellV = (r) => [STZ + RV[r], RV[r + 1]];
    const inside = (c, r) => { const [u0, u1] = cellU(c), [v0, v1] = cellV(r), f = frame((u0 + u1) / 2, (v0 + v1) / 2); return metric(f.x, f.z) < BACKDROP + 2.2 && f.x > -43 && f.x < 53 && f.z > -43; };
    // the ring outside the wedge (ext lots) is laid out in a second pass, so the postcard's own streets stay as they are
    const insideAll = (c, r) => { const [u0, u1] = cellU(c), [v0, v1] = cellV(r), f = frame((u0 + u1) / 2, (v0 + v1) / 2); return inTown(f.x, f.z, -2); };
    for (const [ext, rows, fits] of [[false, ROWS, inside], [true, ROWS_ALL, insideAll]]) for (let r = 0; r < rows; r++) for (let c = -15; c <= 15; c++) {
      if (cells.has(`${c},${r}`) || !fits(c, r)) continue;
      if (r === 0 && frame(cellU(c)[0], cellV(0)[1] - 0.8).z > zr && frame(cellU(c)[1], cellV(0)[1] - 0.8).z > zr) continue; // all under the quay road
      const k = rnd(), dist = district(frame((cellU(c)[0] + cellU(c)[1]) / 2, 0).x);
      // the old town keeps small single lots, the garden suburb and the works merge more
      const kw = dist === 'old' ? 0.12 : dist === 'centre' ? 0.24 : 0.36, kd = kw + (dist === 'works' ? 0.24 : 0.16);
      let span = [[c, r]];
      if (k < kw && !cells.has(`${c + 1},${r}`) && fits(c + 1, r)) span = [[c, r], [c + 1, r]];
      else if (k < kd && r < rows - 1 && !cells.has(`${c},${r + 1}`) && fits(c, r + 1)) span = [[c, r], [c, r + 1]];
      const L = { cells: span, row: r, col: c, u0: cellU(span[0][0])[0], u1: cellU(span[span.length - 1][0])[1], v0: cellV(r)[0], v1: cellV(span[span.length - 1][1])[1] };
      const uc = (L.u0 + L.u1) / 2, vc = (L.v0 + L.v1) / 2, f = frame(uc, vc);
      Object.assign(L, { x: f.x, z: f.z, ang: f.ang, w: (L.u1 - L.u0) * (RC - vc) / RC, d: L.v1 - L.v0, m: metric(f.x, f.z), i: F.lots.length, district: district(f.x), ext });
      F.lots.push(L);
      for (const [a, b] of span) cells.set(`${a},${b}`, L);
    }
    // round 12: the lot of the big wheel (bigWheel), right of the middle, by the water
    F.fair = F.lots.filter((L) => !L.ext && L.row === 0 && L.w > 4).sort((p, q) => Math.abs(p.x - cx - 18) - Math.abs(q.x - cx - 18))[0];
    if (F.fair) { F.fair.kind = 'fair'; for (const [u, k] of [[0, 2.3], [-1.9, 1.2], [1.9, 1.2]]) F.pools.push([F.fair.x + u, F.fair.z + 0.6, k, true, F.fair.ang]); }
    // centre dashes of the grid's east-west streets
    F.dashes = [];
    for (let r = 0; r <= ROWS_ALL; r++) for (let c = -15; c <= 15; c++) for (let u = E.get(c) + 0.9; u < E.get(c + 1) - 0.8; u += 1.0) { const f = frame(u, RV[r] + STZ / 2); if (inTown(f.x, f.z, 3) && f.z < zr - 0.5) F.dashes.push([f.x, f.z, f.ang]); }
    // neighbours share an edge or a corner
    for (const L of F.lots) {
      const nb = new Set();
      for (const [a, b] of L.cells) for (let da = -1; da <= 1; da++) for (let db = -1; db <= 1; db++) { const o = cells.get(`${a + da},${b + db}`); if (o && o !== L) nb.add(o); }
      L.nb = [...nb];
    }
    // the quay garden: between the straight quay road and the bowed grid's first street
    for (let x = F.x0; x <= F.x1; x += 0.5) {
      // the grid street's south edge at this x (search u)
      let best = null;
      for (let u = -95; u <= 95; u += 0.5) { const p = raw(u, 0); if (!best || Math.abs(p[0] - x) < Math.abs(best[0] - x)) best = p; }
      F.quay.push([x, Math.min(zr, best[1])]);
    }
    // street lamps. Quay road: posts on its north kerb (their pools painted); the grid: painted pools only, at the
    // crossings and mid-block, each an ellipse along its street
    for (let x = F.x0 + 2 + rnd() * 2; x < F.x1 - 2; x += 5.2 + rnd() * 1.2) {
      if (!inTown(x, zr, 6)) continue;
      F.pools.push([x, zr + 0.12, 0.8 + rnd() * 0.3, true, 0]);
      F.poles.push([x, zr + 0.12]);
    }
    for (let r = 0; r <= ROWS_ALL; r++) for (let c = -15; c <= 15; c++) {
      const vS = RV[r] + STZ / 2, f = frame(E.get(c), vS);
      if (inTown(f.x, f.z) && f.z < zr - 0.4) F.pools.push([f.x, f.z, 0.75 + rnd() * 0.3, false, f.ang]);
      const g = frame((E.get(c) + E.get(c + 1)) / 2 + (rnd() - 0.5) * 0.8, vS);
      if (r > 0 && rnd() < 0.7 && inTown(g.x, g.z) && g.z < zr - 0.4) F.pools.push([g.x, g.z, 0.6 + rnd() * 0.3, false, g.ang]);
    }
  }

  // Polish round 2 (WS3): the near bank round the block as a residential town on a street grid, so the block view's
  // foreground is a lit street and no orbit or pan the controls allow reaches the world's edge. East-west streets
  // every NP (8.2) m from the lamp-lit lane (laneZ) south of the block, north-south cross streets every 12.6 m; between
  // two streets two terrace rows back to back (front lawn, terrace, back garden | back garden, terrace, front lawn).
  // The flanks west and east of the block carry the same grid up to the promenade. Terraces are segments of a few
  // houses (one rounded prism with the 'blocks' windows, 'homes': about a fifth of the window pairs lit, a gabled or
  // hipped roof, a chimney), so a whole street front costs a few instances. The rows either side of the lane are the
  // detailed ones (hedges along the front lawns, street trees in the back gardens, parked cars, lamp posts with small
  // pools); the rest is cheaper (far trees, painted lamp pools). Buildings stop where the haze takes them.
  layoutNear() {
    const C = this.clear, cx = this.centre.x, cz = this.centre.y, rnd = mulberry(5150);
    const NP = 8.2, laneZ = (this.laneZ = C.z1 + 3.6), z0 = this.river.near + 1.02, HALF = 1.2; // road 1.4 + 0.5 pavements
    const N = (this.nearTown = { x0: cx - TOWN_FULL - 2, x1: cx + TOWN_FULL + 2, z0, z1: cz + TOWN_FULL + 1, NP, laneZ, streets: [], cross: [], slots: [], hedges: [], cars: [], pools: [], lamps: [], rows: [] });
    for (let k = -8; k <= 8; k++) { const z = laneZ + k * NP; if (z - HALF > z0 + 1.4 && z < cz + 64) N.streets.push({ z, main: k === 0 }); }
    for (let j = -6; j <= 5; j++) N.cross.push(cx + 6.3 + j * 12.6);
    // the town's edge: 1 = past it (polish round 7: a disc, see layoutFar's inTown; it was the north camera's wedge)
    const hz = (x, z) => Math.hypot(x - cx, z - cz) / TOWN_FULL;
    const inClear = (x0, x1, za, zb) => x1 > C.x0 && x0 < C.x1 && zb > C.z0 && za < C.z1;
    // the x intervals of a row band [za, zb]: the town's width, less the block (where the band reaches it) and the
    // cross streets
    const spans = (za, zb) => {
      let iv = [[N.x0 + 1, N.x1 - 1]];
      const cut = (a, b) => { const out = []; for (const [p, q] of iv) { if (b <= p || a >= q) { out.push([p, q]); continue; } if (a > p) out.push([p, a]); if (b < q) out.push([b, q]); } iv = out; };
      if (inClear(-1e3, 1e3, za, zb)) cut(C.x0 - 0.25, C.x1 + 0.25);
      for (const x of N.cross) cut(x - HALF, x + HALF);
      return iv.filter(([p, q]) => q - p > 1.6);
    };
    // one row of terraces along a street; face +1: the fronts look south (toward the block camera), -1: north
    const row = (zFront, face, near) => {
      // polish round 4: the row whose fronts face the second street south of the lane is a linear park instead (a
      // lawn strip with a loose double tree line): the block camera's bottom edge falls about there, and it used to
      // slice that row's facades in half
      // (both rows of that band: the one backing onto it from the lane was cut by the frame's bottom edge too)
      if (face < 0 && Math.abs(zFront - (laneZ + HALF)) < 0.05) return;
      if (face > 0 && Math.abs(zFront - (laneZ + NP - HALF)) < 0.05) {
        // polish round 6: a real garden, not a striped lawn cut by streets: one winding walk (P.walk), ponds in its
        // bends, flower beds and dense tree clumps on both sides, lamps along the walk. It is the postcard's foreground
        const P = (N.park = { z0: laneZ + HALF, z1: zFront + 2.4, ponds: [], beds: [] });
        P.walk = (x) => P.z0 + 1.95 + 0.62 * Math.sin((x - cx) * 0.42) + 0.22 * Math.sin((x - cx) * 0.97 + 1.3);
        // Round 12: composed like a film foreground, not scattered. Left of centre a lake with the moon's sky in it, right of
        // centre strings of bulbs along the walk, and at both bottom corners a few big dark crowns
        // that frame the picture. World x, because the block camera looks at x 0.75.
        const Z1 = P.z1, ell = (x, z, m) => P.ponds.some(([px, pz, a, b]) => ((x - px) / (a + m)) ** 2 + ((z - pz) / (b + m)) ** 2 < 1);
        P.walk2 = (x) => P.z0 + 5.9 + 0.7 * Math.sin((x - cx) * 0.31 + 2.1) + 0.2 * Math.sin((x - cx) * 0.83);
        P.ponds.push([-3.6, P.z0 + 3.55, 3.3, 0.82], [-37, P.z0 + 4.1, 3.4, 0.9], [38, P.z0 + 4.1, 3.6, 0.9]);
        P.picnics = [[6.2, 3.7, 0.3], [11.4, 4.2, -0.25], [15.2, 3.4, 0.5]]; // [x, metres south of the lane's kerb, turn]
        const tree = (list, x, z, s) => { if (z > P.z0 + 0.25 && !P.picnics.some(([a, b]) => Math.hypot(a - x, P.z0 + b - z) < 0.7 + 0.4 * s) && Math.abs(z - P.walk(x)) > 0.45 + 0.1 * s && Math.abs(z - P.walk2(x)) > 0.4 + 0.1 * s && !ell(x, z, 0.3) && hz(x, z) < 0.97) list.push([x, 0.004, z, s, rnd(), rnd()]); };
        // the two corner groups, tallest at the outside, stepping down to the open middle
        for (const [x, dz, s] of [[-24.5, 3.9, 3.0], [-21.4, 4.6, 3.5], [-18.6, 3.8, 2.7], [-15.4, 4.7, 3.1], [-12.2, 4.3, 2.5], [-9.6, 5.0, 2.9], [19.0, 4.5, 2.5], [21.2, 3.9, 3.3], [23.8, 4.7, 3.0], [26.6, 3.8, 3.2]]) this.treeAt.push([x, 0.004, P.z0 + dz, s, rnd(), rnd()]);
        // willows and shrubs round the lake, groves elsewhere
        for (const [x, dz, s] of [[-7.6, 3.2, 1.6], [-6.7, 2.7, 1.1], [0.5, 3.6, 1.4], [1.0, 4.4, 1.0], [-5.6, 4.7, 0.9], [-1.4, 4.8, 0.85]]) tree(this.treeAt, x, P.z0 + dz, s);
        for (let x = cx - 58; x < cx + 58; x += 1.7 + rnd() * 2.6) {
          const n = 1 + ((rnd() * 3) | 0), back = rnd() < 0.45, zc = back ? P.z0 + 0.75 : P.walk2(x) + (rnd() < 0.5 ? -1 : 1) * (0.85 + rnd() * 0.6), s0 = 0.8 + rnd() * 0.75;
          for (let i = 0; i < n; i++) tree(Math.abs(x) < 26 ? this.treeAt : this.farTreeAtNear, x + (rnd() - 0.5) * 1.6, zc + (rnd() - 0.5) * 0.7, s0 * (0.75 + rnd() * 0.45));
        }
        for (let x = cx - 34; x < cx + 34; x += 1.3 + rnd() * 1.5) { const w2 = rnd() < 0.5, z = (w2 ? P.walk2(x) : P.walk(x)) + (rnd() < 0.5 ? -0.44 : 0.44); if (!ell(x, z, 0.35)) P.beds.push([x, z, 0.26 + rnd() * 0.24, (rnd() * 3) | 0]); }
        for (let x = cx - 58, k = 0; x < cx + 58; x += 4.8, k++) { N.pools.push([x, P.walk2(x) + (k % 2 ? 0.3 : -0.3), 1.5]); N.pools.push([x + 2, P.walk(x + 2) + (k % 2 ? 0.3 : -0.3), 1.5]); }
        this.festoon(Array.from({ length: 8 }, (_, k) => { const x = 2.4 + k * 2.2; return [x, P.walk(x) + (k % 2 ? 1 : -1) * 0.8]; }));
        for (let x = 3; x < 18; x += 1.5) N.pools.push([x, P.walk(x), 1.3]); // the walk lies in the light of its bulbs
        for (const [x, dz, r] of P.picnics) {
          const z = P.z0 + dz, c = Math.cos(r), q = Math.sin(r), at = (u, v) => [x + u * c + v * q, z - u * q + v * c];
          for (let k = 0; k < 4; k++) { const [a, b] = at(-0.33 + k * 0.22, 0); this.street.push([BOX, TM(a, 0.045, b, 0.22, 0.02, 0.66, r), k % 2 ? 'flowerC' : 'playA']); }
          for (const [u, v, h] of [[-0.3, -0.24, 'playB'], [0.28, -0.2, 'playC'], [0.02, 0.28, 'flowerA']]) { const [a, b] = at(u, v); this.street.push([CYL6C, TM(a, 0.12, b, 0.06, 0.13, 0.06), h], [BALL6, TM(a, 0.23, b, 0.05, 0.055, 0.05), 'flowerC']); }
          const [a, b] = at(0.05, 0); this.street.push([rbox(0.17, 0.1, 0.12, 0.02, 1), TM(a, 0.1, b, 1, 1, 1, r), 'boatWood']);
        }
        for (const [x, dz, r] of [[-4.6, 3.35, 0.3], [-2.4, 3.8, -0.5]]) this.street.push([slab(0.72, 0.3, 0.12, 0.13, 0.03, 3, 1), TM(x, 0.07, P.z0 + dz, 1, 1, 1, r), 'boatWood'], [BOX, TM(x, 0.2, P.z0 + dz, 0.07, 0.02, 0.26, r), 'tugCab'], [CYL6C, TM(x + 0.12, 0.27, P.z0 + dz, 0.05, 0.14, 0.05), x < -3 ? 'playA' : 'playB'], [BALL6, TM(x + 0.12, 0.39, P.z0 + dz, 0.045, 0.05, 0.045), 'flowerC']);
        { const [lx, lz, a, b] = P.ponds[0]; for (let k = 0; k < 16; k++) { const t = (k / 16) * TAU, x = lx + Math.cos(t) * (a + 0.22), z = lz + Math.sin(t) * (b + 0.2); this.street.push([CYL6C, TM(x, 0.12, z, 0.025, 0.16, 0.025), 'iron'], [BALL6, TM(x, 0.24, z, 0.07, 0.08, 0.07), 'lampHead', 1.7]); N.pools.push([x, z, 0.75]); } }
        this.marketStreet();
        return;
      }
      const zHedge = zFront - face * 0.12, ry = face > 0 ? 0 : Math.PI, H = this.homes;
      N.rows.push({ zFront, face, near });
      for (const [xa, xb] of spans(zFront - face * 2.3, zFront)) {
        // each street front is built in stretches of one sort (a terrace, a few villas in gardens, old gabled houses),
        // a corner shop now and then, a garden with a tree between two stretches
        let x = xa + 0.1;
        while (x < xb - 1.2) {
          if (hz(x, zFront - face) > 0.97) { x += 2; continue; }
          const u = rnd(), corner = (x < xa + 0.2 || xb - x < 3) && rnd() < 0.42, sort = u < (near ? 0.3 : 0.24) ? 'villas' : u < 0.7 ? 'terrace' : 'old', L = Math.min(xb - x, corner ? 1.8 + rnd() * 0.9 : 3.6 + rnd() * 4.2), party = corner || sort !== 'villas';
          H.front(rnd, L, corner ? 'shops' : sort, (k, q, st) => {
            const K = KINDS[k], set = K.party || corner ? 0.42 : 0.55, hx = x + (face > 0 ? q : L - q), h = H.add(k, hx, zFront - face * (set + K.d / 2), ry, rnd, { sx: st, sy: 0.96 + rnd() * 0.1 });
            if (near && !h.shop) for (const e of [-1, 1]) if (h.w / 2 > 0.45) N.hedges.push([hx + e * (h.w / 4 + 0.06), zHedge, h.w / 2 - 0.2]);
            if (near && !h.shop && rnd() < 0.55) this.bushAt.push([hx + (rnd() < 0.5 ? -1 : 1) * h.w * 0.33, 0.03, zFront - face * (set - 0.12), 0.42 + rnd() * 0.15, rnd(), rnd()]);
            // a tree in the back garden now and then
            if (rnd() < (near ? 0.4 : 0.22)) (near ? this.treeAt : this.farTreeAtNear).push([hx, 0.03, zFront - face * (set + K.d + 0.42), 0.62 + rnd() * 0.32, rnd(), rnd()]);
          }, party ? { gap: [0.02, 0.05] } : {});
          x += L;
          const gap = 0.55 + rnd() * 0.75;
          if (x + gap < xb - 1 && rnd() < 0.8) { (near ? this.treeAt : this.farTreeAtNear).push([x + gap / 2, 0.03, zFront - face * (0.5 + rnd() * 1.2), 0.75 + rnd() * 0.35, rnd(), rnd()]); }
          x += gap;
        }
      }
    };
    this.farTreeAtNear = [];
    // polish round 7: the slivers between the flank cross streets and the block's own pavement (too narrow for a house)
    // are a planted verge: lawn under a line of street trees, where the painted streets used to run out in stripes
    N.verge = [];
    for (const [a, b] of [[Math.max(...N.cross.filter((x) => x < C.x0)) + HALF, C.x0], [C.x1, Math.min(...N.cross.filter((x) => x > C.x1)) - HALF]]) {
      if (b - a < 0.3 || b - a > 2) continue;
      N.verge.push([a, b, z0, laneZ - HALF]);
      const rv = mulberry(808);
      for (let z = z0 + 0.8; z < laneZ - HALF - 0.6; z += 1.5 + rv() * 1.1) this.farTreeAtNear.push([(a + b) / 2 + (rv() - 0.5) * 0.2, 0.004, z, 0.85 + rv() * 0.4, rv(), rv()]);
    }
    // the row bands: between the promenade (or the block) and each street, and between two streets
    const edges = N.streets.map((s) => s.z);
    for (let i = 0; i <= edges.length; i++) {
      const a = i ? edges[i - 1] + HALF : z0, b = i < edges.length ? edges[i] - HALF : null;
      const mainN = i < edges.length && N.streets[i].main, mainS = i > 0 && N.streets[i - 1].main;
      if (b !== null && b - a >= 2.3) row(b, 1, mainN); // the row whose fronts face the street to its south
      if (i > 0 && (b === null ? true : b - a >= 5.4)) row(a, -1, mainS); // the row facing the street to its north
    }
    // the lane: lamp posts on both pavements, staggered, with small soft pools; parked cars along both kerbs
    for (let x = C.x0 - 8, k = 0; x < C.x1 + 8; x += 4.1, k++) {
      if (N.cross.some((c) => Math.abs(c - x) < 1.4)) continue;
      N.lamps.push([x, laneZ + (k % 2 ? 0.92 : -0.92)]);
    }
    for (const side of [-1, 1]) {
      for (let x = C.x0 - 5 + rnd() * 2; x < C.x1 + 5; x += 0.78 + rnd() * 0.6) {
        if (N.cross.some((c) => Math.abs(c - x) < 1.6) || rnd() < 0.76) continue; // polish round 6: was 0.55, a car park
        N.cars.push([x, laneZ + side * 0.48, side > 0 ? Math.PI : 0, (rnd() * 5) | 0]);
        x += 0.62;
      }
    }
    // painted lamp pools along every other street (no posts: from the block camera a post is a pixel or two)
    for (const s of N.streets) {
      if (s.main) continue;
      for (let x = N.x0 + 2 + rnd() * 3, k = 0; x < N.x1 - 2; x += 5.4 + rnd() * 2.2, k++) {
        if (s.z < C.z1 + 1 && x > C.x0 - 1 && x < C.x1 + 1) continue;
        if (hz(x, s.z) < 0.98) N.pools.push([x, s.z + (k % 2 ? 0.95 : -0.95), 0.6 + rnd() * 0.3]);
      }
    }
    for (const xc of N.cross) for (let z = z0 + 2, k = 0; z < N.z1; z += 6.1, k++) {
      if (z > C.z0 - 1 && z < C.z1 + 1 && xc > C.x0 - 1 && xc < C.x1 + 1) continue;
      if (hz(xc, z) < 0.98 && !N.streets.some((s) => Math.abs(s.z - z) < 2)) N.pools.push([xc + (k % 2 ? 0.95 : -0.95), z, 0.55 + rnd() * 0.3, 1]);
    }
  }

  // Round 12: bulbs strung from post to post: posts [x, z], each strand sagging between two of them.
  festoon(posts) {
    const parts = this.street, OCT = new THREE.OctahedronGeometry(1, 0), n = 13;
    posts.forEach(([x, z], i) => {
      parts.push([CYL6, TM(x, 0.62, z, 0.024, 1.24, 0.024), 'iron'], [BALL6, TM(x, 1.26, z, 0.04, 0.04, 0.04), 'iron']);
      if (!i) return;
      const [a, b] = posts[i - 1];
      for (let k = 1; k < n; k++) { const t = k / n; parts.push([OCT, TM(a + (x - a) * t, 1.2 - 0.86 * t * (1 - t), b + (z - b) * t, 0.045, 0.05, 0.045), k % 5 === 2 ? 'festB' : k % 7 === 4 ? 'festC' : 'festA', 1.9]); }
    });
  }

  // Round 12: the evening market on the long path of the park south of Building 1, in the sharp middle of the block view:
  // striped stalls facing each other across the walk, either side of the fountain, bulbs over it, people between them.
  marketStreet() {
    const p = this.parks[1];
    if (!p) return;
    const parts = this.street, N = this.nearTown, rnd = mulberry(808), cx = (p.x0 + p.x1) / 2, cz = (p.z0 + p.z1) / 2;
    let k = 0;
    for (const side of [-1, 1]) for (const dx of [-6.3, -4.7, -3.1, 3.1, 4.7, 6.3]) {
      if (side > 0 && dx < -4) continue; // the playground stands there
      const x = cx + dx, z = cz + side * 0.98;
      this.homes.add('stall', x, z, side < 0 ? 0 : Math.PI, rnd, { s: 1.5, y: 0.055, scheme: (k++ * 5 + (side > 0 ? 2 : 0)) % 12, hero: true });
      N.pools.push([x, cz + side * 0.35, 1.25]);
      // the lit stall: a warm back wall over the goods, seen from the walk, and its lantern
      parts.push([BOX, TM(x, 0.53, z + side * 0.07, 0.82, 0.3, 0.02), 'stallLit', 0.8], [BALL6, TM(x, 0.69, z - side * 0.33, 0.05, 0.055, 0.05), 'lampHead', 1.6]);
    }
    this.festoon([-7.5, -5.4, -3.3, -1.3, 1.3, 3.3, 5.4, 7.5].map((dx, i) => [cx + dx, cz + (i % 2 ? 1 : -1) * 1.5]));
    // people: a coat and a head
    for (let i = 0; i < 26; i++) {
      const side = i % 2 ? 1 : -1, x = cx + side * (1.35 + rnd() * 6), z = cz + (rnd() - 0.5) * 0.75, s2 = 0.9 + rnd() * 0.25;
      parts.push([CYL6C, TM(x, 0.05 + 0.1 * s2, z, 0.045 * s2, 0.17 * s2, 0.045 * s2), ['playA', 'playB', 'playC', 'flowerA', 'flowerB'][i % 5]], [BALL6, TM(x, 0.05 + 0.235 * s2, z, 0.045 * s2, 0.05 * s2, 0.045 * s2), 'flowerC']);
    }
  }

  // Round 12: the fair across the water: a big wheel of coloured bulbs turning once a minute against the afterglow, the
  // tall light on the right as the moon is on the left. The frame stands in the street mesh; what turns is two small
  // meshes of their own (the wheel, and its cabins that stay upright), hidden in the floor view with the rest of the bank.
  bigWheel() {
    const L = this.far.fair;
    if (!L) return;
    const R = 2.9, y = R + 0.8, ry = -0.32, n = 12, OCT = new THREE.OctahedronGeometry(1, 0), g = (this.wheel = new THREE.Group());
    g.position.set(L.x, 0, L.z); g.rotation.y = ry;
    const stand = [], bar = (to, a, b, r, role) => { const d = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]), l = d.length(), q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()); to.push([BOX, new THREE.Matrix4().compose(new THREE.Vector3((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2), q, new THREE.Vector3(r, l, r)), role]); };
    for (const e of [-1, 1]) for (const q of [-1, 1]) bar(stand, [q * 1.35, 0, e * 0.62], [0, y, e * 0.34], 0.11, 'craneB');
    stand.push([CYL10, TM(0, y, 0, 0.13, 0.86, 0.13, 0, Math.PI / 2), 'craneA'], [rbox(3.4, 0.14, 1.7, 0.05, 1), TM(0, 0.1, 0), 'craneB'], [rbox(0.62, 0.52, 0.5, 0.05, 1), TM(1.95, 0.3, 0.72), 'craneA'], [BOX, TM(1.95, 0.36, 0.975, 0.4, 0.2, 0.01), 'boatWin', 1.3]);
    const frame = TM(L.x, 0, L.z, 1, 1, 1, ry);
    for (const q of stand) { q[1].premultiply(frame); this.street.push(q); }
    const wheel = [], at = (k, m, r, z) => [Math.cos((k / m) * TAU) * r, Math.sin((k / m) * TAU) * r, z];
    for (const z of [-0.22, 0.22]) {
      for (let k = 0; k < 24; k++) { bar(wheel, at(k, 24, R, z), at(k + 1, 24, R, z), 0.075, 'craneA'); if (k % 2) bar(wheel, at(k, 24, R * 0.62, z), at(k + 2, 24, R * 0.62, z), 0.045, 'craneA'); }
      for (let k = 0; k < n; k++) bar(wheel, [0, 0, z], at(k, n, R, z), 0.04, 'craneB');
    }
    for (let k = 0; k < 48; k++) { const p = at(k, 48, R + 0.02, 0.27); wheel.push([OCT, TM(p[0], p[1], p[2], 0.075, 0.075, 0.075), ['festA', 'fairA', 'festA', 'fairB'][(k >> 2) % 4], 1.9]); }
    for (let k = 0; k < n; k++) for (const r of [0.28, 0.46, 0.8]) { const p = at(k, n, R * r, 0.27); wheel.push([OCT, TM(p[0], p[1], p[2], 0.055, 0.055, 0.055), k % 2 ? 'fairA' : 'festA', 1.7]); }
    wheel.push([BALL6, TM(0, 0, 0.36, 0.2, 0.2, 0.08), 'festA', 1.6]);
    const rotor = this.vc(wheel);
    rotor.position.y = y;
    const cabin = mergeParts([[rbox(0.44, 0.26, 0.42, 0.08, 1), TM(0, -0.36, 0), 'tugCab'], [BOX, TM(0, -0.12, 0, 0.36, 0.2, 0.34), 'boatWin', 0.9], [new THREE.ConeGeometry(0.32, 0.18, 8), TM(0, 0.07, 0), 'tugCab']]);
    this.painted.push(cabin);
    const cabins = new THREE.InstancedMesh(cabin, this.vcMatI, n), tint = ['#d9705c', '#e8d6b0', '#6da0d0', '#e8d6b0'];
    for (let k = 0; k < n; k++) cabins.setColorAt(k, tmpC.set(tint[k % 4]));
    cabins.position.y = y; cabins.frustumCulled = false;
    g.add(rotor, cabins); this.group.add(g);
    for (const m of [rotor, cabins]) { m.userData.live = m.userData.noCast = true; m.castShadow = false; }
    this.wheelParts = { rotor, cabins, n, R, m: new THREE.Matrix4() };
    this.turnWheel(0);
  }
  turnWheel(t) {
    const w = this.wheelParts;
    if (!w || !this.wheel.visible) return;
    const a = -t * 0.105;
    w.rotor.rotation.z = a;
    for (let k = 0; k < w.n; k++) { const b = a + (k / w.n) * TAU; w.cabins.setMatrixAt(k, w.m.makeTranslation(Math.cos(b) * w.R, Math.sin(b) * w.R, 0)); }
    w.cabins.instanceMatrix.needsUpdate = true;
  }

  // Round 12: the quay crane, the tall shape between the two factories: a portal over the promenade, a slewed cabin with a
  // lit window, a lattice jib, bulbs along its back. The portal stands still; what turns above it works the harbor's ship (harbor3d.js).
  quayCrane(x) {
    const portal = this.street, upper = [], near = this.river.near, zc = near + 0.5, OCT = new THREE.OctahedronGeometry(1, 0);
    const first = portal.length;
    const bar = (a, b, r, role, to = upper) => { const d = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]), L = d.length(), q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()); to.push([BOX, new THREE.Matrix4().compose(new THREE.Vector3((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2), q, new THREE.Vector3(r, L, r)), role]); };
    const W = 0.8, D = 0.4, H = 2.1, top = 0.34;
    for (const s of [-1, 1]) for (const e of [-1, 1]) {
      bar([x + s * W, 0.02, zc + e * D], [x + s * top, H, zc + e * top * 0.8], 0.1, 'craneA', portal);
      portal.push([BOX, TM(x + s * W, 0.07, zc + e * D, 0.22, 0.13, 0.17), 'iron']);
      bar([x + s * W * 0.93, 0.35, zc + e * D * 0.95], [x - s * (W * 0.62), 1.3, zc + e * D * 0.88], 0.04, 'craneB', portal);
    }
    for (const e of [-1, 1]) bar([x - W * 0.62, 1.3, zc + e * D * 0.88], [x + W * 0.62, 1.3, zc + e * D * 0.88], 0.06, 'craneA', portal);
    portal.push([CYL10, TM(x, H + 0.05, zc, 0.5, 0.1, 0.5), 'iron']);
    upper.push([rbox(1.15, 0.6, 0.66, 0.06, 1), TM(x + 0.22, H + 0.42, zc), 'craneA'], [rbox(1.25, 0.07, 0.76, 0.03, 1), TM(x + 0.22, H + 0.75, zc), 'craneB'], [BOX, TM(x + 0.2, H + 0.46, zc + 0.335, 0.62, 0.26, 0.02), 'boatWin', 1.25], [BOX, TM(x - 0.365, H + 0.46, zc, 0.02, 0.26, 0.4), 'boatWin', 1.25]);
    // the jib: two chords and lacing, up and out to the north-west; its stay runs over a mast to the counterweight
    const foot = [x - 0.25, H + 0.55, zc - 0.05], tip = [x - 3.3, H + 3.1, near - 1.5], mast = [x + 0.35, H + 2.0, zc], n = 9;
    const at = (t, up) => [foot[0] + (tip[0] - foot[0]) * t, foot[1] + (tip[1] - foot[1]) * t + up * 0.3 * Math.sin(Math.PI * Math.min(1, t * 0.9 + 0.1)), foot[2] + (tip[2] - foot[2]) * t];
    for (let k = 0; k < n; k++) { const a = k / n, b = (k + 1) / n; bar(at(a, 0), at(b, 0), 0.055, 'craneA'); bar(at(a, 1), at(b, 1), 0.055, 'craneA'); bar(at(a, k % 2), at(b, 1 - (k % 2)), 0.032, 'craneB'); }
    bar([x + 0.35, H + 0.75, zc], mast, 0.08, 'craneA'); bar(mast, at(0.96, 1), 0.024, 'iron'); bar(mast, [x + 0.95, H + 0.75, zc], 0.03, 'iron');
    upper.push([rbox(0.4, 0.4, 0.6, 0.05, 1), TM(x + 0.95, H + 0.4, zc), 'iron']);
    for (let k = 0; k <= 16; k++) { const p = at(k / 16, 1); upper.push([OCT, TM(p[0], p[1] + 0.08, p[2], 0.045, 0.05, 0.045), 'festA', 1.8]); }
    upper.push([BALL6, TM(tip[0], tip[1] + 0.14, tip[2], 0.085, 0.085, 0.085), 'tail', 2.2]);
    // built at a handy size, then half as big again about its own feet
    const K = 1.4, grow = new THREE.Matrix4().makeTranslation(x, 0.02, zc).multiply(new THREE.Matrix4().makeScale(K, K, 1.15)).multiply(new THREE.Matrix4().makeTranslation(-x, -0.02, -zc));
    for (let i = first; i < portal.length; i++) portal[i][1].premultiply(grow);
    grow.premultiply(new THREE.Matrix4().makeTranslation(-x, 0, -zc)); // the upper works about the middle of their ring
    for (const p of upper) p[1].premultiply(grow);
    return { parts: upper, at: (t) => new THREE.Vector3(...at(t, 0)).applyMatrix4(grow).toArray() };
  }

  // The near town's pads (round 11): between the streets of its grid each plot is a raised pad with a kerb, a flagged
  // pavement and a lawn; the cross streets stop at the garden south of the lane.
  padNear() {
    const N = this.nearTown, C = this.clear, p = this.pen, RD = 0.7, PK = N.park, xs = [N.x0 - 2, ...N.cross.flatMap((x) => [x - RD, x + RD]), N.x1 + 2], zs = N.streets.flatMap((s) => [s.z - RD, s.z + RD]);
    const plot = (x0, x1, z0, z1) => {
      if (x1 - x0 < 0.4 || z1 - z0 < 0.4) return;
      pad(p, x0, z0, x1, z1, 0.012, 'walk', { r: 0.28 });
      if (x1 - x0 > 1.5 && z1 - z0 > 1.4) patchOn(p, x0 + 0.5, z0 + 0.5, x1 - 0.5, z1 - 0.5, 0.028, 'grass', 0.12, 2);
    };
    const bands = [];
    for (let i = 0; i <= N.streets.length; i++) bands.push([i ? zs[2 * i - 1] : N.z0, i < N.streets.length ? zs[2 * i] : N.z1]);
    for (const [za, zb] of bands) {
      if (PK && za > PK.z0 - 1 && za < PK.z1) { // the garden: one long pad
        pad(p, N.x0 - 2, za, N.x1 + 2, zb, 0.012, 'walk', { r: 0.1 }); patchOn(p, N.x0 - 1.5, za + 0.4, N.x1 + 1.5, zb - 0.4, 0.028, 'lawn');
        for (const [f, h] of [[PK.walk, 0.26], [PK.walk2, 0.24]]) { ribbon(p, f, N.x0, N.x1, h + 0.05, 0.044, 'kerb'); ribbon(p, f, N.x0, N.x1, h, 0.058, 'path'); }
        for (const [k, x] of N.cross.entries()) { const g = (z) => x + 0.25 * Math.sin(z * 2 + k), z0 = za + 0.2, z1 = PK.walk(x), z2 = PK.walk2(x), z3 = zb - 0.2; for (const [a, b] of [[z0, z1], [k % 2 ? z1 : z2, k % 2 ? z2 : z3]]) for (let q = 0; q < 5; q++) { const u = a + ((b - a) * q) / 5, v = a + ((b - a) * (q + 1)) / 5; p.poly([[g(v) - 0.17, 0.056, v], [g(v) + 0.17, 0.056, v], [g(u) + 0.17, 0.056, u], [g(u) - 0.17, 0.056, u]], GROUND.path); } }
        for (const [x, z, a, b] of PK.ponds) { disc(p, x, z, a + 0.12, b + 0.12, 0.06, 'stone', 22); disc(p, x, z, a, b, 0.075, { layer: LAYER.render, tone: [0.26, 0.47, 0.56] }, 30); }
        for (const [x, z, r, c] of PK.beds) {
          disc(p, x, z, r + 0.06, r * 0.45 + 0.05, 0.06, 'soil', 10);
          p.blob(x, 0.06, z, r * 0.95, 0.1, r * 0.42, { layer: LAYER.grass, tone: [0.2, 0.36, 0.12] }, 6);
          if (Math.abs(x - C.x) < 24) for (let q = 0; q < 6; q++) { const a = q * 2.4, d = Math.sqrt((q + 0.5) / 6); this.street.push([OCT6, TM(x + Math.cos(a) * d * r * 0.85, 0.2 - d * 0.07, z + Math.sin(a) * d * r * 0.4, 0.062, 0.05, 0.062), ['flowerA', 'flowerB', 'flowerC'][(c + (q % 3 === 0)) % 3]]); }
        }
        continue;
      }
      for (let i = 0; i < xs.length; i += 2) {
        const x0 = xs[i], x1 = xs[i + 1];
        if (za >= C.z1 - 0.01 || x1 <= C.x0 || x0 >= C.x1) { plot(x0, x1, za, zb); continue; }
        // a band beside the block: only what stands clear of the ring's own pavement; south of it the plot goes on
        if (x0 < C.x0) plot(x0, Math.min(x1, C.x0 + 0.02), za, zb);
        if (x1 > C.x1) plot(Math.max(x0, C.x1 - 0.02), x1, za, zb);
        if (zb > C.z1 + 0.5) plot(Math.max(x0, C.x0 + 0.02), Math.min(x1, C.x1 - 0.02), C.z1, zb);
      }
    }
    // a flagged path from the pavement to every front door
    for (const h of this.homes.list) { const f = Math.cos(h.ry), z = h.z + f * (h.d / 2 - 0.1), z2 = h.z + f * (h.d / 2 + 0.36); if (h.lod === 0) patchOn(p, h.x - 0.12, Math.min(z, z2), h.x + 0.12, Math.max(z, z2), 0.044, 'walk'); }
  }

  // The buildings and the trees of the whole town, on both banks (round 11): every house is an instance of one of
  // town-kit.js's kinds (this.homes), one instanced mesh per kind and level of detail.
  *buildTown() {
    const farTrees = (this.farTreeAt = []), rnd = mulberry(2026), H = this.homes;
    this.buildFarTown(farTrees);
    yield;
    this.farTreeAt.push(...this.farTreeAtNear);
    // inside the ring, east of the factories: detached houses in gardens in the bands between the truck roads
    const { ex0, ex1, edges } = this.infill();
    for (let k = 0; k < edges.length; k += 2) {
      const za = edges[k], zb = edges[k + 1], rows = Math.max(1, Math.floor((zb - za) / 2.45)), cell = (zb - za) / rows;
      if (zb - za < 1.7) continue;
      for (let r = 0; r < rows; r++) {
        const z = za + (r + 0.5) * cell, s = Math.min(0.95, (cell - 0.35) / 1.9), face = rows > 1 && r === 0 ? Math.PI : 0;
        H.front(rnd, ex1 - ex0 - 0.5, 'villas', (kind, u) => {
          const x = ex0 + 0.25 + u;
          H.add(kind, x, z - 0.1, face, rnd, { s });
          patchOn(this.pen, x - 0.13, face ? za + 0.3 : z + 0.5, x + 0.13, face ? z - 0.5 : z + cell / 2 - 0.12, 0.046, 'walk');
        }, { s, gap: [0.5, 0.9] });
        for (let u = 0.3; u < ex1 - ex0; u += 1.0 + rnd()) { const x = ex0 + u, tz = z - (face ? -1 : 1) * cell * 0.4; if (!H.list.some((h) => Math.abs(h.x - x) < h.w / 2 + 0.25 && Math.abs(h.z - tz) < h.d / 2 + 0.25)) (rnd() < 0.65 ? this.treeAt : this.bushAt).push([x, 0.03, tz, 0.65 + rnd() * 0.3, rnd(), rnd()]); }
      }
    }
    // nothing grows through a wall
    const free = ([x, , z, s]) => !H.list.some((h) => { const dx = x - h.x, dz = z - h.z; if (dx * dx + dz * dz > 9) return false; const c = Math.cos(h.ry), n = Math.sin(h.ry); return Math.abs(dx * c - dz * n) < h.w / 2 + 0.22 * s && Math.abs(dx * n + dz * c) < h.d / 2 + 0.22 * s; });
    for (const k of ['treeAt', 'farTreeAt', 'bushAt']) this[k] = this[k].filter(free);
    yield;
    this.bldSets = H.build(this.group);
    yield;
    // parked cars: stand-ins until the models arrive (useModels)
    const N = this.nearTown, R = this.ring, cr = mulberry(661);
    for (const [x, a, b] of this.median) for (const e of [-1, 1]) for (let z = a + 0.5; z < b - 0.4; z += 0.82) if (cr() < 0.42) N.cars.push([x + e * 1.2, z, Math.PI / 2 + (e > 0 ? 0 : Math.PI), (cr() * 5) | 0]);
    const cg = carGeometry();
    this.painted.push(cg);
    const carRoles = N.cars.map((c) => (c[3] < 4 ? `carTint${c[3]}` : 'cab'));
    this.parked = this.instanceSet(cg, this.vcMatI, N.cars.map(([x, z, ry]) => [x, -0.012, z, 1, 1, 1, ry]), carRoles.map((r) => this.roleColor(r)));
    this.parked.castShadow = this.parked.receiveShadow = true;
    this.recolour.push([this.parked, carRoles]);
    yield;
    const { trees, far } = plant(this.group, this.treeAt, this.farTreeAt, this.bushAt, [...N.hedges, ...this.parkHedges].map(([x, z, L]) => [x, 0.03, z, 0.92, 0, rnd(), L]));
    this.trees = trees;
    this.farTrees = far;
    for (const m of [...trees, ...far]) m.renderOrder = 1; // behind the walls and roofs that hide them
  }

  // ---------- the painted light and shade of the ground (round 11) ----------
  // The ground's surfaces are real tiling textures on real pads (town-build.js); what is painted over them, in ONE pair
  // of canvases for the whole town, is only light: contact shade under every house and tree, the long shadows of
  // whatever stands outside the sun's shadow frame, mown stripes, wear; and at night every lamp's warm pool.
  buildGroundLight() {
    const S = 70, C = this.centre, mk = (n) => { const c = document.createElement('canvas'); c.width = c.height = n; return c; };
    this.lightBox = { x0: C.x - S, z0: C.y - S, w: 2 * S };
    this.lightCanvas = [mk(2048), mk(1024)];
    const tex = (c) => {
      const t = new THREE.CanvasTexture(c); t.flipY = false; t.anisotropy = 4; t.format = THREE.RedFormat; // light only: one byte a texel
      t.userData.size = c.width;
      t.onUpdate = () => { c.width = c.height = 1; }; // on the GPU now: the canvas's 20 MB go back until the next theme (paintGround)
      return t;
    };
    this.gndU.uGndMap.value = tex(this.lightCanvas[0]);
    this.gndU.uGndGlow.value = tex(this.lightCanvas[1]);
    this.gndU.uGndBox.value.set(C.x - S, C.y - S, 1 / (2 * S), 1 / (2 * S));
    this.groundMesh = new THREE.Mesh(this.pen.geometry(), this.groundMat);
    this.farGround = new THREE.Mesh(this.penFar.geometry(), this.groundMat);
    // drawn after everything that stands on it, so no pixel of paving is shaded under a house, a factory or a crown
    for (const m of [this.groundMesh, this.farGround]) { m.receiveShadow = true; m.renderOrder = 2; this.group.add(m); }
    this.pen = this.penFar = null;
  }
  // A lost and restored graphics context: what was let go after its upload is fetched or painted again (scene3d.js).
  restoreContext() { restoreTownTextures(); this.paintGround(); this.skyline.repaint(); }
  paintGround() {
    this.lightCanvas.forEach((c, i) => { c.width = c.height = i ? 1024 : 2048; });
    const { x0, z0, w } = this.lightBox, [cc, ec] = this.lightCanvas, g = cc.getContext('2d'), e = ec.getContext('2d'), night = THEME === 'night', rnd = mulberry(6060), C = this.centre, N = this.nearTown, F = this.far;
    for (const [c, cv] of [[g, cc], [e, ec]]) { const s = cv.width / w; c.setTransform(s, 0, 0, s, -x0 * s, -z0 * s); }
    g.globalAlpha = 1; g.fillStyle = '#808080'; g.fillRect(x0, z0, w, w);
    // large soft tone changes, so no surface is one flat value across the town
    for (let i = 0; i < 260; i++) { const x = x0 + rnd() * w, z = z0 + rnd() * w, r = 1.5 + rnd() * 5, l = rnd() < 0.5, gr = g.createRadialGradient(x, z, 0, x, z, r); gr.addColorStop(0, l ? 'rgba(255,248,232,0.09)' : 'rgba(20,20,45,0.1)'); gr.addColorStop(1, l ? 'rgba(255,248,232,0)' : 'rgba(20,20,45,0)'); g.fillStyle = gr; g.fillRect(x - r, z - r, 2 * r, 2 * r); }
    // mown stripes in the parks and the garden
    for (const p of [...this.parks, ...(N.park ? [{ x0, x1: x0 + w, z0: N.park.z0, z1: N.park.z1 }] : [])]) for (let x = p.x0 + 0.2, k = 0; x < p.x1 - 0.2; x += 0.55, k++) { g.fillStyle = k % 2 ? 'rgba(255,255,235,0.075)' : 'rgba(0,20,0,0.06)'; g.fillRect(x, p.z0 + 0.2, 0.55, p.z1 - p.z0 - 0.4); }
    // still water in the garden: no mowing on it, one long pale reflection of the sky
    for (const [x, z, a, b] of N.park ? N.park.ponds : []) { g.fillStyle = night ? '#dcdcdc' : '#7c7c7c'; g.beginPath(); g.ellipse(x, z, a, b, 0, 0, TAU); g.fill(); for (const [u, v, l] of [[-0.2, -0.45, 0.6], [0.15, -0.1, 0.75], [-0.1, 0.3, 0.5]]) { g.fillStyle = 'rgba(255,255,255,0.2)'; g.beginPath(); g.ellipse(x + u * a, z + v * b, a * l, b * 0.09, 0, 0, TAU); g.fill(); } }
    // the shade along both kerbs of the ring road and the lane, and tyre-worn lanes
    const lane = (x, z, a, b) => { g.fillStyle = 'rgba(255,250,240,0.05)'; for (const o of [-0.42, -0.2, 0.2, 0.42]) (a ? g.fillRect(x, z + o - 0.05, a, 0.1) : g.fillRect(x + o - 0.05, z, 0.1, b)); }, R = this.ring;
    lane(R.x0, R.z0, R.x1 - R.x0); lane(R.x0, R.z1, R.x1 - R.x0); lane(R.x0, R.z0, 0, R.z1 - R.z0); lane(R.x1, R.z0, 0, R.z1 - R.z0);
    for (const s of N.streets) lane(x0, s.z, w);
    // long shadows of what stands outside the sun's shadow frame (scene3d.js setShadowFrame): same sun, same length
    const out = (x, z) => Math.abs(x - 0.75) > 29.5 || Math.abs(z) > 23.5, SX = 0.742, SZ = -0.469, dark = night ? 'rgba(8,8,30,0.42)' : 'rgba(18,22,48,0.5)';
    const hull = (P) => { P.sort((a, b) => a[0] - b[0] || a[1] - b[1]); const h = (Q) => { const S2 = []; for (const p of Q) { while (S2.length > 1) { const a = S2[S2.length - 2], b = S2[S2.length - 1]; if ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]) > 0) break; S2.pop(); } S2.push(p); } S2.pop(); return S2; }; return h(P).concat(h([...P].reverse())); };
    g.fillStyle = dark;
    g.beginPath();
    for (const h of this.homes.list) {
      if (!out(h.x, h.z)) continue;
      const c = Math.cos(h.ry), s = Math.sin(h.ry), P = [];
      for (const [a, b, y] of [[-1, -1, 0], [1, -1, 0], [1, 1, 0], [-1, 1, 0], [-1, -0.9, 0.62], [1, -0.9, 0.62], [1, 0.9, 0.62], [-1, 0.9, 0.62], [-0.7, 0, 0.95], [0.7, 0, 0.95]]) { const lx = (a * h.w * 0.94) / 2, lz = (b * h.d * 0.88) / 2; P.push([h.x + lx * c + lz * s + SX * y * h.h, h.z - lx * s + lz * c + SZ * y * h.h]); }
      hull(P).forEach(([x, z], i) => (i ? g.lineTo(x, z) : g.moveTo(x, z)));
      g.closePath();
    }
    for (const [x, , z, s] of [...this.farTreeAt, ...this.treeAt]) if (out(x, z)) { const px = x + SX * s * 0.95, pz = z + SZ * s * 0.95; g.moveTo(px + 0.4 * s, pz); g.ellipse(px, pz, 0.52 * s, 0.4 * s, -0.56, 0, TAU); }
    g.fill('nonzero');
    // contact shade: every house and every trunk sits on its ground
    for (const h of this.homes.list) { g.save(); g.translate(h.x, h.z); g.rotate(-h.ry); g.fillStyle = 'rgba(12,12,30,0.17)'; for (const q of [0.24, 0.13, 0.05]) { g.beginPath(); g.roundRect(-h.w / 2 - q + 0.05, -h.d / 2 - q + 0.08, h.w + 2 * q - 0.1, h.d + 2 * q - 0.16, q); g.fill(); } g.restore(); }
    g.fillStyle = 'rgba(12,16,24,0.2)';
    for (const t of [this.farTreeAt, this.treeAt, this.bushAt]) for (const [x, , z, s] of t) for (const r of t === this.bushAt ? [0.24] : [0.42, 0.22]) { g.beginPath(); g.arc(x, z, r * s, 0, TAU); g.fill(); }
    for (const l of this.lots) for (const q of [0.5, 0.3, 0.12]) { g.fillStyle = 'rgba(12,12,30,0.12)'; g.beginPath(); g.roundRect(l.x0 - q, l.z0 - q, l.x1 - l.x0 + 2 * q, l.z1 - l.z0 + 2 * q, q); g.fill(); }
    // night light: a warm pool at every lamp (an ellipse along its street, a brighter middle), light from shop fronts
    e.save(); e.setTransform(1, 0, 0, 1, 0, 0); e.fillStyle = '#000'; e.fillRect(0, 0, ec.width, ec.height); e.restore();
    if (night) {
      e.globalCompositeOperation = 'lighter';
      const [pr, pg, pb] = PAL.night.farPool, pool = (x, z, rx, rz, a, ang = 0) => { e.save(); e.translate(x, z); e.rotate(ang); e.scale(1, rz / rx); const gr = e.createRadialGradient(0, 0, 0, 0, 0, rx); gr.addColorStop(0, `rgba(${pr},${pg},${pb},${a})`); gr.addColorStop(0.35, `rgba(${pr},${pg},${pb},${a * 0.55})`); gr.addColorStop(1, `rgba(${pr},${pg},${pb},0)`); e.fillStyle = gr; e.fillRect(-rx, -rx, 2 * rx, 2 * rx); e.restore(); };
      // round 12: every main street a ribbon of lamp light, so the plan of the town reads at night as light, not as navy
      // (the brighter of two wins where they meet: added up, a crossing was a white spot)
      e.globalCompositeOperation = 'lighten';
      const glow = (x, z, w2, d2, a) => { const along = w2 > d2, h = along ? d2 : w2, gr = along ? e.createLinearGradient(0, z - h, 0, z + h) : e.createLinearGradient(x - h, 0, x + h, 0); gr.addColorStop(0, `rgba(${pr},${pg},${pb},0)`); gr.addColorStop(0.3, `rgba(${pr},${pg},${pb},${a})`); gr.addColorStop(0.7, `rgba(${pr},${pg},${pb},${a})`); gr.addColorStop(1, `rgba(${pr},${pg},${pb},0)`); e.fillStyle = gr; e.fillRect(x - w2, z - d2, 2 * w2, 2 * d2); };
      const RM = [(R.x0 + R.x1) / 2, (R.z0 + R.z1) / 2, (R.x1 - R.x0) / 2 + 1, (R.z1 - R.z0) / 2 + 1];
      for (const z of [R.z0, R.z1]) glow(RM[0], z, RM[2], 1.7, 0.3);
      for (const x of [R.x0, R.x1]) glow(x, RM[1], 1.7, RM[3], 0.3);
      for (const s of this.streets) glow(s.x, RM[1], 2.3, RM[3], 0.34);
      for (const r of this.roads) glow((r.xa + r.xb) / 2, r.z, (r.xb - r.xa) / 2 + 0.6, 1.3, 0.34);
      for (const s of N.streets) { if (s.z > this.clear.z1 - 0.5) glow(C.x, s.z, 60, s.main ? 1.6 : 1.3, s.main ? 0.31 : 0.25); else for (const [a, b] of [[C.x - 60, this.clear.x0], [this.clear.x1, C.x + 60]]) glow((a + b) / 2, s.z, (b - a) / 2, 1.3, 0.26); }
      glow(C.x, (F.zq + F.zr) / 2, 60, 1.3, 0.3); glow(C.x, this.river.near + 0.5, 60, 0.9, 0.27);
      e.globalCompositeOperation = 'lighter';
      for (const [x, z, , , noPool, k = 1, dir = 0] of this.lampAt) if (!noPool) pool(x, z, 1.7 * Math.sqrt(k), 1.25 * Math.sqrt(k), 0.72 * (k < 1 ? 0.85 : 1), dir ? Math.PI / 2 : 0);
      // light falling out of the factories' windows on their pavements, a pool to every other window
      for (const l of this.lots) { for (let x = l.x0 + 1.2; x < l.x1 - 0.8; x += 2.4) { pool(x, l.z1 + 0.55, 1.15, 0.7, 0.5); pool(x, l.z0 - 0.45, 1.1, 0.6, 0.36); } for (let z = l.z0 + 1.4; z < l.z1 - 1; z += 2.4) { pool(l.x0 - 0.5, z, 0.7, 1.1, 0.36); pool(l.x1 + 0.5, z, 0.7, 1.1, 0.36); } }
      for (const [x, z, k, along = 0] of N.pools) pool(x, z, 1.25 * k, 0.9 * k, 0.6, along ? Math.PI / 2 : 0);
      for (const [x, z, k, , ang] of F.pools) pool(x, z, 1.35 * k, 0.95 * k, 0.6, ang || 0);
      for (const h of this.homes.list) { const c = Math.cos(h.ry), s = Math.sin(h.ry), q = h.d / 2 + 0.22; if (h.shop) pool(h.x + s * q, h.z + c * q, h.w * 0.6, 0.55, 0.8, -h.ry); else if ((h.seed * 7) % 1 < 0.4) pool(h.x + s * q, h.z + c * q, 0.45, 0.35, 0.42, -h.ry); }
      e.globalCompositeOperation = 'source-over';
    }
    this.gndU.uGndMap.value.needsUpdate = true;
    this.gndU.uGndGlow.value.needsUpdate = true;
    this.gndU.uGndGlowI.value = night ? 1 : 0;
  }

  // Polish round 11: the far bank's lots (layoutFar), each built in its own turned frame (+z is its south street front,
  // toward the water and the block camera) from town-kit.js's houses, one typology a lot, never the same as a
  // neighbour's (edge or corner) unless the district is made of it:
  //   terrace / corner  rows of party-wall houses on both streets, a corner shop with an awning
  //   court             town houses round a green        civic    a stone church in its churchyard
  //   market            stalls round a fountain (by the water only)
  //   villas            detached houses in gardens       flats    a balconied block, or the thirties' office
  //   works             a sawtooth works and its stack   green    a tree square with crossing paths
  //   hall              the town hall with its clock tower, left of centre in the second row
  buildFarTown(farTrees) {
    const F = this.far, rnd = mulberry(2027), cx = this.centre.x, H = this.homes, pen = this.penFar;
    const lerp = (a, b, t) => a + (b - a) * t;
    // typology weights per district (layoutFar's F.district) and row (0 by the water .. 3 and back)
    const W8D = {
      old: { terrace: [3, 2.8, 2.6, 2.2], corner: [2.4, 1.6, 1, 0.5], court: [0.5, 0.9, 1.1, 1.1], villas: [0, 0.2, 0.3, 0.3], civic: [0.9, 0.9, 0.6, 0], market: [1.4, 0.3, 0, 0], green: [0.2, 0.3, 0.3, 0.3] },
      centre: { terrace: [0.8, 0.8, 0.8, 0.8], corner: [2, 1.4, 1, 0.8], court: [1, 1.5, 1.8, 1.8], flats: [1.4, 1.8, 1.8, 1.6], civic: [0.6, 0.6, 0.4, 0], market: [0.8, 0, 0, 0], green: [0.3, 0.3, 0.4, 0.4] },
      garden: { villas: [2.6, 2.8, 2.8, 2.6], green: [0.7, 0.8, 0.9, 0.9], terrace: [0.5, 0.4, 0.3, 0.2], corner: [0.7, 0.3, 0, 0], civic: [0.3, 0.3, 0.2, 0] },
      works: { works: [2.2, 2.2, 2.2, 2.2], court: [0.5, 0.6, 0.6, 0.6], flats: [0.5, 0.5, 0.5, 0.5], green: [0.25, 0.25, 0.3, 0.3], terrace: [1, 1, 1, 1] },
    };
    const SAME_OK = { garden: ['villas'], works: ['works', 'terrace'], old: ['terrace', 'corner'], centre: ['corner', 'flats'] };
    const CAP = { civic: 3, market: 2, green: 6 }, count = {};
    const SET = { old: [0, 2, 5, 7, 9, 11], centre: [1, 4, 6, 8, 9, 2], garden: [3, 8, 2, 0, 6, 10], works: [5, 1, 10, 4] };
    const lots = F.lots.filter((L) => !L.ext).sort((a, b) => a.m - b.m);
    const hall = lots.find((L) => L.row === 1 && L.w > 5 && L.x < cx - 4 && L.x > cx - 22) || lots.find((L) => L.row === 1 && L.x < cx - 4);
    if (hall) hall.kind = 'hall';
    for (const L of [...lots, ...F.lots.filter((o) => o.ext)]) {
      if (L.kind) continue;
      const row = Math.min(3, L.row), taken = new Set(L.nb.map((o) => o.kind).filter(Boolean)), W8 = W8D[L.district] || W8D.old, same = SAME_OK[L.district] || [];
      const ok = (k) => W8[k][row] > 0 && (!taken.has(k) || same.includes(k)) && (L.ext ? k !== 'civic' : (count[k] || 0) < (CAP[k] ?? 1e9)) && (k !== 'court' || L.d > 3.9) && (k !== 'market' || L.row === 0) && (k !== 'works' || L.w > 3.9);
      const cand = Object.keys(W8).filter(ok);
      let kind = 'terrace';
      if (cand.length) { let u = rnd() * cand.reduce((t, k) => t + W8[k][row], 0); kind = cand.find((k) => (u -= W8[k][row]) <= 0) || cand[0]; }
      L.kind = kind; count[kind] = (count[kind] || 0) + 1;
    }
    this.farCount = count;
    const zCut = F.zr - 0.06; // the quay road cuts the first row's lots where the turned grid runs into it
    for (const L of F.lots) {
      const ca = Math.cos(L.ang), sa = Math.sin(L.ang), W = L.w, D = L.d, ry = -L.ang, set = SET[L.district];
      const P = (lx, lz) => [L.x + lx * ca - lz * sa, L.z + lx * sa + lz * ca], cut = (pts) => { const out = []; for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[(i + 1) % pts.length], da = zCut - P(...a)[1], db = zCut - P(...b)[1]; if (da >= 0) out.push(a); if (da * db < 0) { const t = da / (da - db); out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); } } return out; };
      let built = 0;
      const dry = (lx, lz, hw = 0, hd = 0) => { for (const a of [-1, 1]) for (const b of [-1, 1]) if (P(lx + a * hw, lz + b * hd)[1] > zCut - 0.08) return false; return true; };
      const tree = (lx, lz, s) => { if (!dry(lx, lz, 0.2, 0.2)) return; const [x, z] = P(lx, lz); if (!this.inTown(x, z, 1) || (L.ext && rnd() < 0.3)) return; farTrees.push([x, 0.03, z, s, rnd(), rnd()]); };
      const B = (kind, lx, lz, o = {}) => { const K = KINDS[kind], s = o.s ?? 1, [x, z] = P(lx, lz); if (!dry(lx, lz, (K.w * s) / 2, (K.d * s) / 2)) return null; return H.add(kind, x, z, ry + (o.turn || 0), rnd, { far: true, set, ...o }); };
      // the pad: kerb, pavement, and inside it gardens or paving
      const paved = ['market', 'works', 'corner', 'flats', 'hall', 'fair'].includes(L.kind);
      pen.push(L.x, 0, L.z, ry);
      padPoly(pen, cut(outline(-W / 2, -D / 2, W / 2, D / 2, 0.3)), 0.012, 'walk');
      const ins = paved ? 0.5 : 0.4, G = (kind, x, z, w, d, r = 0.12, y = 0.044) => { const q = cut(outline(x - w / 2, z - d / 2, x + w / 2, z + d / 2, r)); if (q.length > 2) pen.poly(q.map(([a, b]) => [a, y, b]), GROUND[kind]); };
      G(paved ? 'setts' : 'grass', 0, 0, W - 2 * ins, D - 2 * ins, 0.15, 0.028);
      const x0 = -W / 2 + 0.3, x1 = W / 2 - 0.3, z0 = -D / 2 + 0.3, z1 = D / 2 - 0.3, both = D > 3.75, s = 0.92;
      const street = (f, sort, a = x0, b = x1, sc = s) => H.front(rnd, b - a, sort, (k, u, st) => { const K = KINDS[k]; const h = B(k, f > 0 ? a + u : b - u, f * (D / 2 - 0.44 - (K.d * sc) / 2), { s: sc, sx: st, turn: f > 0 ? 0 : Math.PI, sy: 0.96 + rnd() * 0.1 }); if (h && !paved && rnd() < 0.8) G('walk', f > 0 ? a + u : b - u, f * (D / 2 - 0.42), 0.26, 0.5, 0); }, { s: sc });
      switch (L.kind) {
        case 'hall':
          G('lawn', -W * 0.3, D * 0.3, W * 0.3, D * 0.26, 0.2); G('lawn', W * 0.3, D * 0.3, W * 0.3, D * 0.26, 0.2);
          B('hall', 0, Math.min(-0.2, z0 + 1.2), { hero: true, scheme: 4 });
          for (const u of [x0 + 0.2, x1 - 0.2]) tree(u, z1 - 0.4, 0.9);
          break;
        case 'fair': // booths either side of the big wheel
          for (const u of [x0 + 0.35, x1 - 0.35]) for (const v of [-0.7, 0.35]) B('stall', u, v, { turn: u < 0 ? Math.PI / 2 : -Math.PI / 2, scheme: 2 + ((v > 0) + (u > 0)) * 3 });
          for (const [u, v] of [[x0 + 0.1, z0 + 0.1], [x1 - 0.1, z0 + 0.1], [x0 + 1.2, z0 + 0.1], [x1 - 1.2, z0 + 0.1]]) tree(u, v, 0.9);
          break;
        case 'terrace':
          street(1, L.district === 'old' ? 'old' : 'terrace');
          if (both) street(-1, 'terrace'); else for (let u = x0 + 0.5; u < x1; u += 1.1 + rnd()) tree(u, z0 + 0.3, 0.75 + rnd() * 0.3);
          break;
        case 'corner': {
          const cs = rnd() < 0.5 ? -1 : 1, k = rnd() < 0.5 && W > 4.5 ? 'cafe' : 'shop', w = KINDS[k].w * s;
          B(k, cs * (W / 2 - 0.4 - w / 2), D / 2 - 0.44 - (KINDS[k].d * s) / 2, { s });
          if (cs > 0) street(1, 'mixed', x0, x1 - w - 0.15); else street(1, 'mixed', x0 + w + 0.15, x1);
          if (both) street(-1, 'mixed'); else for (let u = x0 + 0.5; u < x1; u += 1.2 + rnd()) tree(u, z0 + 0.3, 0.8);
          break;
        }
        case 'court':
          street(1, 'mixed'); street(-1, 'mixed');
          for (let u = x0 + 0.4; u < x1; u += 0.9 + rnd() * 0.5) tree(u, (rnd() - 0.5) * 0.3, 0.8);
          break;
        case 'civic':
          B('church', 0.1, 0.1, { s: Math.min(1.05, (W - 0.8) / 3.3), hero: true, scheme: rnd() < 0.5 ? 4 : 1 });
          for (const [u, v] of [[x0 + 0.3, z1 - 0.3], [x1 - 0.3, z1 - 0.3], [x1 - 0.4, z0 + 0.3], [x0 + 0.45, z0 + 0.3], [0.5, z0 + 0.25], [-0.6, z1 - 0.25]]) if (rnd() < 0.85) tree(u, v, 0.8 + rnd() * 0.4);
          break;
        case 'market': {
          const n = Math.max(2, Math.floor((W - 1) / 0.95));
          for (const f of [-1, 1]) for (let k = 0; k < n; k++) { const u = -((n - 1) * 0.95) / 2 + k * 0.95; if (Math.abs(u) > 0.7 || D > 4) B('stall', u, f * D * 0.24, { turn: f > 0 ? 0 : Math.PI, scheme: (k * 5 + (f > 0 ? 2 : 0)) % 12 }); }
          disc(pen, 0, 0, 0.44, 0.44, 0.075, 'stone', 14); disc(pen, 0, 0, 0.34, 0.34, 0.1, { layer: LAYER.render, tone: [0.36, 0.62, 0.74] }, 14);
          for (const [u, v] of [[x0, z0], [x1, z0], [x0, z1], [x1, z1]]) tree(u * 0.93, v * 0.9, 0.9);
          break;
        }
        case 'villas':
          street(1, 'villas');
          if (both && D > 4.1) street(-1, 'villas'); for (let u = x0 + 0.4; u < x1; u += 1 + rnd() * 0.9) tree(u, both ? (rnd() - 0.5) * 0.3 : z0 + 0.3, 0.75 + rnd() * 0.4);
          for (const u of [x0 + 0.05, x1 - 0.05]) tree(u, z1 - 0.1, 0.7 + rnd() * 0.2);
          break;
        case 'flats': {
          const k = rnd() < 0.42 && !L.ext ? 'office' : 'flats', w = KINDS[k].w, n = W > 2 * w + 1.4 ? 2 : 1;
          for (let q = 0; q < n; q++) { const u = n > 1 ? (q ? 1 : -1) * (W / 4) : (rnd() - 0.5) * (W - w - 0.9) * 0.8; G('lawn', u, D / 2 - 0.62, w, 0.4, 0.1); B(q ? 'flats' : k, u, both ? D / 2 - 0.7 - KINDS[k].d / 2 : 0, { sy: 0.92 + rnd() * 0.14 }); if (n === 1) for (const e of [x0 + 0.25, x1 - 0.25]) if (Math.abs(e - u) > w / 2 + 0.3) tree(e, (rnd() - 0.2) * D * 0.4, 0.9); }
          if (D > 5.5) street(-1, 'mixed'); else for (let u = x0 + 0.4; u < x1; u += 1.2) if (both) tree(u, z0 + 0.25, 0.8);
          break;
        }
        case 'works': {
          const w = KINDS.works.w, n = W > 2 * w + 0.9 ? 2 : 1;
          for (let q = 0; q < n; q++) B('works', n > 1 ? (q ? 1 : -1) * (w / 2 + 0.12) : (rnd() < 0.5 ? -1 : 1) * Math.max(0, (W - w) / 2 - 0.45), D / 2 - 0.5 - KINDS.works.d / 2, { sy: 0.92 + rnd() * 0.16 });
          if (D > 5.4) street(-1, 'terrace'); else if (n === 1 && W > w + 1.6) tree(0, z0 + 0.3, 0.9);
          break;
        }
        default: // green: a tree square with crossing paths and a round middle
          G('path', 0, 0, W - 0.8, 0.34, 0); G('path', 0, 0, 0.34, D - 0.8, 0, 0.045); disc(pen, 0, 0, 0.55, 0.55, 0.06, 'path', 14); disc(pen, 0, 0, 0.3, 0.3, 0.08, 'stone', 12);
          for (let k = 0, n = 0; k < 50 && n < (L.ext ? 6 : 11); k++) { const u = lerp(x0 + 0.3, x1 - 0.3, rnd()), v = lerp(z0 + 0.3, z1 - 0.3, rnd()); if (Math.abs(u) < 0.45 || Math.abs(v) < 0.45) continue; tree(u, v, 0.85 + rnd() * 0.45); n++; }
      }
      if (!built && !['green', 'market'].includes(L.kind)) { G('lawn', 0, 0, W - 0.9, D - 0.9, 0.2, 0.044); for (let k = 0; k < 9; k++) tree((rnd() - 0.5) * (W - 1.4), (rnd() - 0.5) * (D - 1.4), 0.8 + rnd() * 0.4); }
      pen.pop();
    }
    // the quay garden: the wedge between the straight quay road and the bowed grid, a lawn with a gravel walk, and
    // where it is deep enough a row of houses looking over the water
    const Q = F.quay, depthAt = (x) => { let best = Q[0]; for (const q of Q) if (Math.abs(q[0] - x) < Math.abs(best[0] - x)) best = q; return F.zr - best[1]; };
    for (let i = 0; i + 2 < Q.length; i += 2) {
      const a = Q[i], b = Q[i + 2], da = F.zr - a[1], db = F.zr - b[1];
      if (da < 0.95 || db < 0.95) continue; // (no sliver of lawn where the wedge runs out)
      const strip = (o0, o1, n0, y, kind) => pen.poly([[a[0], y, F.zr - o0], [b[0], y, F.zr - o0], [b[0], y, Math.min(F.zr - o0, F.zr - (o1 ?? db - n0))], [a[0], y, Math.min(F.zr - o0, F.zr - (o1 ?? da - n0))]], GROUND[kind]);
      pen.poly([[a[0], -0.014, F.zr], [b[0], -0.014, F.zr], [b[0], 0.012, F.zr], [a[0], 0.012, F.zr]], { ...GROUND.kerb, ao: [0.6, 0.6, 1, 1] });
      strip(0, null, 0.0, 0.012, 'kerb'); if (da > 0.8 && db > 0.8) strip(0.09, null, 0.09, 0.028, 'grass');
      if (da > 1.5 && db > 1.5) strip(0.42, 0.72, 0, 0.044, 'path');
    }
    let qx = F.x0 + 1, last = -99;
    while (qx < F.x1 - 1) {
      const len = lerp(2.8, 5, rnd());
      let ok = true;
      for (let u = 0; u <= len; u += 0.4) if (depthAt(qx + u) < 2.7 || !this.inTown(qx + u, F.zr - 1.6, 2)) { ok = false; break; }
      if (!ok) { qx += 0.5; continue; }
      H.front(rnd, len, rnd() < 0.6 ? 'old' : 'shops', (k, u, st) => H.add(k, qx + u, F.zr - 0.95 - (KINDS[k].d * 0.92) / 2, 0, rnd, { far: true, s: 0.92, sx: st, set: SET.old }), { s: 0.92, gap: [0.05, 0.2] });
      const gap = lerp(0.9, 1.6, rnd());
      farTrees.push([qx + len + gap / 2, 0.03, F.zr - 1.3, 0.9 + rnd() * 0.25, rnd(), rnd()]);
      qx += len + gap;
    }
    for (const [x, z] of Q) { const depth = F.zr - z; if (depth > 1.3 && x - last > 1.5 + rnd() * 1.2 && this.inTown(x, z, 2)) { farTrees.push([x, 0.03, F.zr - 0.22, 0.8 + rnd() * 0.3, rnd(), rnd()]); last = x; } }
  }

  roleColor(role) { const m = /^(\D+?)(\d)$/.exec(role); return new THREE.Color(m && PAL[THEME][m[1] + 's'] ? PAL[THEME][m[1] + 's'][m[2]] : P(role)); }

  // The models arrived: swap the stand-ins for Kenney's cars.
  useModels(M, repaint = true) {
    try {
      // cars: a mustard cab, sedans in muted paints (instance colours) and a van, nose along +x
      const kinds = { taxi: 'cab', sedan: 'carPaint', van: 'van' };
      if (Object.keys(kinds).every((k) => M[k])) {
        const meshes = {};
        for (const [k, role] of Object.entries(kinds)) {
          const geo = M[k].clone();
          const len = geo.boundingBox.max.z - geo.boundingBox.min.z, s = this.carLen[k] / len;
          geo.applyMatrix4(TM(0, -0.02, 0, s, s, s, Math.PI / 2));
          geo.userData.rules = [[PAINT, role, 0]];
          roleColours(geo, geo.userData.rules);
          geo.attributes.aGlow.array.fill(0);
          const ids = this.cabs.map((c, i) => (c.kind === k ? i : -1)).filter((i) => i >= 0);
          const m = new THREE.InstancedMesh(geo, this.carMat, ids.length);
          m.frustumCulled = false;
          ids.forEach((i, j) => { this.cabs[i].mesh = m; this.cabs[i].j = j; if (k === 'sedan') m.setColorAt(j, this.roleColor('#ffffff').set(PAL[THEME].carTints[j % 4])); });
          if (k === 'sedan') m.userData.tinted = true; else whiten(m);
          this.group.add(m);
          meshes[k] = m;
        }
        this.carMeshes = Object.values(meshes);
        for (const m of this.carMeshes) m.userData.live = true;
        this.group.remove(this.cabBodies);
        this.cabBodies.visible = false;
      }
      this.models = M;
      if (repaint) this.setTheme(THEME);
    } catch (e) {
      console.warn('city: could not use the models', e);
    }
  }

  // The river: rippling indigo water, stone embankments with a rounded cream coping and dark railings, a lamp-lit
  // promenade on the near bank, a chunky three-arch stone bridge on the west, moored boats and a little ferry.
  buildRiver() {
    const { near, far } = this.river, R = this.ring;
    const mid = (near + far) / 2, width = near - far, wide = 140;
    this.ripple = rippleNormalTexture();
    this.waterU = { tN: { value: this.ripple }, tA: { value: null }, uBank: { value: new THREE.Vector4(near - 0.22, far + 0.22, 0, 0) }, uDeep: { value: new THREE.Color() }, uShal: { value: new THREE.Color() }, uZen: { value: new THREE.Color() }, uGlowC: { value: new THREE.Color() }, uMoonP: this.moonP, uTime: U.uTime, uSkyC: U.uSkyC, uKeyC: U.uKeyC, uKeyDir: U.uKeyDir, uNight: U.uNight, uHazeC: U.uHazeC, uHazeF: U.uHazeF, uFootD: U.uFootD, uFootW: U.uFootW, uFootC: U.uFootC };
    this.waterMat = new THREE.ShaderMaterial({ uniforms: this.waterU, vertexShader: 'varying vec3 vW; void main() { vW = ( modelMatrix * vec4( position, 1.0 ) ).xyz; gl_Position = projectionMatrix * viewMatrix * vec4( vW, 1.0 ); }', fragmentShader: WATER_FRAG });
    this.waterMat.userData.live = true; // it moves inside its shader
    const water = new THREE.Mesh(new THREE.PlaneGeometry(wide, width).rotateX(-Math.PI / 2), this.waterMat);
    water.renderOrder = 2;
    water.position.set(0, 0.003, mid); // over the street ground (-0.014)
    this.group.add(water);
    const parts = this.street, bx = this.bridgeX;
    // embankments, both banks: a stone wall with a plinth, buttresses, a moulded string course and a fat coping
    const STONE = { layer: LAYER.stone, tone: [0.6, 0.55, 0.47] }, COPE = { layer: LAYER.render, tone: [0.86, 0.81, 0.71] };
    for (const [ez, s, pen] of [[near, 1, this.pen], [far, -1, this.penFar]]) {
      pen.push(0, 0, ez, s > 0 ? Math.PI : 0); // local +z looks at the water
      const face = (y0, y1, z, o, a0 = 1, a1 = 1) => { for (let x = -wide / 2; x < wide / 2; x += 10) pen.poly([[x, y0, z], [x + 10, y0, z], [x + 10, y1, z], [x, y1, z]], { ...o, ao: [a0, a0, a1, a1] }); };
      const topAt = (y, z0, z1, o) => { for (let x = -wide / 2; x < wide / 2; x += 10) pen.poly([[x, y, z1], [x + 10, y, z1], [x + 10, y, z0], [x, y, z0]], o); };
      face(0, 0.1, 0.3, STONE, 0.5, 0.95); topAt(0.1, 0.16, 0.3, STONE); face(0.1, 0.19, 0.2, STONE, 0.7, 0.9);
      face(0.19, 0.25, 0.27, COPE, 0.85, 1); topAt(0.25, -0.06, 0.27, COPE); pen.push(0, 0, 0, Math.PI); face(0.0, 0.25, 0.06, COPE, 0.7, 1); pen.pop();
      for (let x = -66; x <= 66; x += 3.3) { const wx = s > 0 ? -x : x; if (Math.abs(wx - bx) < 1.6) continue; pen.box(x, 0, 0.27, 0.34, 0.22, 0.16, { ...STONE, sh: [0.6, 1] }); pen.box(x, 0.22, 0.24, 0.42, 0.07, 0.26, COPE); }
      pen.pop();
    }
    // the promenade on the near bank and a quay walk on the far bank
    pad(this.pen, -wide / 2, near + 0.1, wide / 2, near + 0.96, 0.012, 'walk', { r: 0 });
    pad(this.penFar, -wide / 2, far - 1.0, wide / 2, far - 0.12, 0.012, 'walk', { r: 0 });
    // dark railings on the copings (posts and two rails), gapped for the bridge, the harbor's pier and its gangway
    for (const [rz, xa, xb, gaps] of [[near + 0.0, -58, 66, [PIER.way, GANGWAY.way]], [far - 0.0, -58, 66, []]]) {
      const ends = [xa, bx - 0.8, bx + 0.8, ...gaps.flat(), xb];
      for (let i = 0; i < ends.length; i += 2) {
        const a = ends[i], b = ends[i + 1];
        parts.push([CYL6, TM((a + b) / 2, 0.47, rz, 0.016, b - a, 0.016, 0, 0, Math.PI / 2), 'iron'], [CYL6, TM((a + b) / 2, 0.36, rz, 0.01, b - a, 0.01, 0, 0, Math.PI / 2), 'iron']);
        for (let x = a + 0.1; x <= b; x += 0.7) parts.push([CYL6, TM(x, 0.36, rz, 0.014, 0.24, 0.014), 'iron']);
      }
    }
    // promenade lamps and benches facing the water; fewer lamps along the far quay
    for (let x = -32 - 5.4 * 4; x < 62; x += 5.4) { if (Math.abs(x - bx) < 1.4) continue; this.lampAt.push([x, near + 0.3, 0.02]); if (Math.abs(x + 2.3 - BERTH.x) > 1 && Math.abs(x + 2.3 - bx) > 1.4 && Math.abs(x + 2.3 - (this.b.x1 - 3.4)) > 1.2) parts.push(...benchParts(x + 2.3, 0.02, near + 0.5, Math.PI)); }
    this.lampAt.push([PIER.x1 - 0.12, PIER.z1 - 0.12, PIER.y, 0.02]); // one more on the harbor's pier
    for (let x = -36 - 4.2 * 5; x < 64; x += 4.2) if (Math.abs(x - bx) > 1.4) this.lampAt.push([x, far - 0.3, 0.02]);
    // round 10: festoons of little bulbs strung lamp to lamp along both quays, sagging between the posts (warm white
    // with a peach and a pale blue one now and then; self-lit at night, cream beads by day)
    const OCT = new THREE.OctahedronGeometry(1, 0), fest = (z, xs) => {
      for (let i = 0; i + 1 < xs.length; i++) {
        const a = xs[i], b = xs[i + 1], L = b - a;
        if (L > 7 || (bx > a && bx < b) || (z > far && a < BERTH.x && b > BERTH.x)) continue; // never across the bridge, nor where the crane works
        const n = Math.round(L / 0.3);
        for (let k = 1; k < n; k++) { const t = k / n, x = a + t * L, y = 0.56 - 0.13 * 4 * t * (1 - t); parts.push([OCT, TM(x, y, z, 0.026, 0.03, 0.026), k % 7 === 3 ? 'festB' : k % 11 === 5 ? 'festC' : 'festA', 1.6]); }
      }
    };
    fest(near + 0.3, this.lampAt.filter((l) => Math.abs(l[1] - (near + 0.3)) < 0.01).map((l) => l[0]).sort((a, b) => a - b));
    fest(far - 0.3, this.lampAt.filter((l) => Math.abs(l[1] - (far - 0.3)) < 0.01).map((l) => l[0]).sort((a, b) => a - b));
    // the bridge: dressed stone, three round arches with voussoir rings and cutwaters, a string course, solid parapets
    // with moulded copings and lamp piers, a setts roadway between flagged footways, ramps down to both quays
    const L = width + 0.5, ramp = 1.0, top = 0.62, sh = new THREE.Shape(), pen = this.pen, BW = 1.6;
    sh.moveTo(-L / 2 - ramp, -0.03); sh.lineTo(-L / 2 - ramp, 0.02); sh.quadraticCurveTo(-L / 2 - ramp * 0.3, top, -L / 2, top); sh.lineTo(L / 2, top);
    sh.quadraticCurveTo(L / 2 + ramp * 0.3, top, L / 2 + ramp, 0.02); sh.lineTo(L / 2 + ramp, -0.03);
    const span = (width - 0.2) / 3, pier = 0.4, aw = span - pier, arcs = [];
    for (let k = 2; k >= 0; k--) { const c = -width / 2 + 0.1 + span * (k + 0.5); arcs.push(c); sh.lineTo(c + aw / 2, -0.03); sh.absellipse(c, -0.03, aw / 2, 0.5, 0, Math.PI, false); }
    sh.lineTo(-L / 2 - ramp, -0.03);
    const bridge = new THREE.ExtrudeGeometry(sh, { depth: BW, bevelEnabled: false, curveSegments: 12 });
    bridge.translate(0, 0, -BW / 2);
    geoPart(pen, bridge, TM(bx, 0, mid, 1, 1, 1, Math.PI / 2), { ...STONE, aoY: (y) => 0.55 + 0.45 * smooth(-0.03, 0.4, y) });
    for (const s of [-1, 1]) {
      pen.push(bx + s * (BW / 2), 0, mid, (s * Math.PI) / 2); // local +z looks up or down the river, x along the bridge
      for (const c0 of arcs) { const c = s > 0 ? c0 : -c0; for (let k = 0; k < 13; k++) { const a = (k / 13) * Math.PI, b = ((k + 0.86) / 13) * Math.PI, P = (t, r) => [-c + Math.cos(t) * (aw / 2 + r), -0.03 + Math.sin(t) * (0.5 + r), 0.03]; pen.poly([P(a, 0), P(a, 0.11), P(b, 0.11), P(b, 0)], { ...COPE, ao: 0.8 + 0.2 * ((k * 0.618) % 1) }); } }
      pen.box(0, top - 0.07, 0.02, L, 0.055, 0.1, COPE);
      pen.box(0, top, -0.06, L, 0.19, 0.12, { ...STONE, sh: [0.8, 1] }); pen.box(0, top + 0.19, -0.06, L + 0.06, 0.05, 0.19, COPE);
      for (const e of [-1, 1]) { pen.box(e * L / 2, 0.3, -0.05, 0.3, 0.72, 0.28, { ...STONE, sh: [0.7, 1] }); pen.box(e * L / 2, 1.02, -0.05, 0.38, 0.06, 0.36, COPE); for (let q = 0; q < 4; q++) { const t = (q + 0.5) / 4; pen.box(e * (L / 2 + 0.15 + t * (ramp - 0.2)), 0, -0.06, (ramp - 0.2) / 4 + 0.01, 0.16 + top * Math.pow(1 - t, 1.6), 0.12, { ...STONE, sh: [0.6, 1] }); } }
      for (let k = 1; k < 3; k++) { const z = -width / 2 + 0.1 + span * k; pen.box(z, -0.02, 0.1, pier * 0.72, 0.42, 0.24, { ...STONE, sh: [0.5, 1] }); pen.box(z, 0.4, 0.08, pier * 0.86, 0.05, 0.26, COPE); pen.box(z, 0.45, 0.02, pier * 0.6, top + 0.3 - 0.45, 0.12, { ...STONE, sh: [0.85, 1] }); pen.box(z, top + 0.3, -0.02, pier * 0.8, 0.05, 0.24, COPE); this.lampAt.push([bx + s * (BW / 2 - 0.02), mid - s * z, top + 0.34, top]); }
      pen.pop();
    }
    // the roadway
    pen.poly([[bx - 0.42, top + 0.018, mid + L / 2], [bx + 0.42, top + 0.018, mid + L / 2], [bx + 0.42, top + 0.018, mid - L / 2], [bx - 0.42, top + 0.018, mid - L / 2]], GROUND.setts);
    // moored boats along the near quay (a tug and a houseboat with lit windows) and a rowboat at the far quay,
    // one vertex-coloured mesh that rocks very gently on the ripples
    // finishing pass: window strips are plain boxes and cabins one bevel step (about 2.2k triangles less)
    const boats = [];
    const tx = this.b.x1 - 3.4, tz = near - 0.74;
    boats.push([slab(1.25, 0.5, 0.2, 0.24, 0.05, 4, 2), TM(tx, -0.04, tz), 'tugHull'], [slab(1.3, 0.55, 0.04, 0.26, 0.015, 4, 1), TM(tx, 0.13, tz), 'tire']);
    boats.push([rbox(0.46, 0.26, 0.36, 0.06, 1), TM(tx - 0.08, 0.3, tz), 'tugCab'], [rbox(0.5, 0.04, 0.4, 0.02, 1), TM(tx - 0.08, 0.44, tz), 'boatRoof']);
    boats.push([BOX, TM(tx - 0.08, 0.33, tz + 0.182, 0.3, 0.07, 0.01), 'boatWin', 1.2], [BOX, TM(tx - 0.08, 0.33, tz - 0.182, 0.3, 0.07, 0.01), 'boatWin', 1.2]);
    boats.push([CYL10, TM(tx + 0.2, 0.42, tz, 0.07, 0.3, 0.07), 'tugHull'], [CYL10, TM(tx + 0.2, 0.58, tz, 0.08, 0.04, 0.08), 'iron']);
    for (const k of [-0.36, 0, 0.36]) boats.push([TIRE, TM(tx + k, 0.06, tz + 0.27), 'tire']);
    const hx = 12.6, hz = near - 0.82;
    boats.push([slab(2.2, 0.66, 0.16, 0.2, 0.04, 4, 2), TM(hx, -0.04, hz), 'houseboat'], [rbox(1.6, 0.34, 0.52, 0.06, 1), TM(hx - 0.1, 0.27, hz), 'tugCab']);
    boats.push([rbox(1.75, 0.05, 0.62, 0.025, 1), TM(hx - 0.1, 0.46, hz), 'boatRoof'], [rbox(0.4, 0.16, 0.4, 0.05, 1), TM(hx + 0.85, 0.2, hz), 'boatWood']);
    for (const [u, lit] of [[-0.6, 1.3], [-0.2, 0], [0.2, 1.1], [0.55, 0]]) for (const sz of [-1, 1]) boats.push([BOX, TM(hx - 0.1 + u, 0.3, hz + sz * 0.262, 0.2, 0.12, 0.01), lit ? 'boatWin' : 'glass', lit]);
    for (const k of [-0.6, 0, 0.6]) boats.push([BALL6, TM(hx + k, 0.5, hz, 0.03, 0.03, 0.03), 'boatWin', 1.4]); // string lights on the roof
    const rx = bx + 3.2, rz = far + 0.62;
    boats.push([slab(0.8, 0.3, 0.1, 0.15, 0.03, 4, 2), TM(rx, -0.03, rz), 'boatWood'], [rbox(0.06, 0.03, 0.26, 0.01, 1), TM(rx - 0.15, 0.07, rz), 'bench'], [rbox(0.06, 0.03, 0.26, 0.01, 1), TM(rx + 0.15, 0.07, rz), 'bench']);
    boats.push([CYL6, TM(rx, 0.09, rz + 0.08, 0.01, 0.6, 0.01, 0.4, 0, Math.PI / 2), 'boatWood']);
    // round 10: more moored along the far quay, each with a line of string lights: a long narrowboat with a row of lit
    // portholes, and a little cabin cruiser with a mast dressed overall
    const bulbs = (pts, n, glow = 1.5) => { for (let k = 0; k <= n; k++) { const t = k / n, i = Math.min(pts.length - 2, Math.floor(t * (pts.length - 1))), u = t * (pts.length - 1) - i, a = pts[i], b = pts[i + 1]; boats.push([BALL4, TM(a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u, 0.028, 0.028, 0.028), k % 5 === 2 ? 'festB' : 'festA', glow]); } };
    const nx = 5.2, nz = far + 0.7;
    boats.push([slab(2.9, 0.48, 0.16, 0.2, 0.04, 4, 2), TM(nx, -0.04, nz), 'houseboat'], [rbox(2.2, 0.26, 0.38, 0.05, 1), TM(nx - 0.15, 0.22, nz), 'tugHull'], [rbox(2.3, 0.04, 0.44, 0.02, 1), TM(nx - 0.15, 0.36, nz), 'boatRoof']);
    for (let k = 0; k < 7; k++) boats.push([CYL8, TM(nx - 1.05 + k * 0.3, 0.24, nz + 0.192, 0.045, 0.01, 0.045, 0, Math.PI / 2), k % 3 === 1 ? 'glass' : 'boatWin', k % 3 === 1 ? 0 : 1.3]);
    boats.push([CYL10, TM(nx + 0.95, 0.42, nz, 0.03, 0.12, 0.03), 'iron'], [rbox(0.34, 0.1, 0.3, 0.03, 1), TM(nx + 1.2, 0.1, nz), 'boatWood']);
    bulbs([[nx - 1.3, 0.4, nz], [nx - 0.3, 0.46, nz], [nx + 0.95, 0.5, nz]], 12);
    const cx2 = 20.5, cz2 = far + 0.74;
    boats.push([slab(1.5, 0.52, 0.2, 0.24, 0.05, 4, 2), TM(cx2, -0.04, cz2), 'ferry'], [rbox(0.62, 0.22, 0.38, 0.07, 1), TM(cx2 - 0.15, 0.26, cz2), 'tugCab'], [rbox(0.7, 0.04, 0.44, 0.02, 1), TM(cx2 - 0.15, 0.38, cz2), 'boatRoof']);
    for (const s of [-1, 1]) boats.push([BOX, TM(cx2 - 0.15, 0.29, cz2 + s * 0.192, 0.4, 0.07, 0.01), 'boatWin', 1.2]);
    boats.push([CYL6, TM(cx2 + 0.15, 0.75, cz2, 0.014, 1.0, 0.014), 'iron']);
    bulbs([[cx2 - 0.72, 0.18, cz2], [cx2 + 0.15, 1.24, cz2], [cx2 + 0.74, 0.18, cz2]], 14);
    this.boats = this.vc(boats);
    this.boatAt = [[tx, tz, 1.5], [hx, hz, 2.3], [rx, rz, 1.0], [nx, nz, 2.8], [cx2, cz2, 1.6], [BERTH.x, BERTH.z, SHIP.half * 2]]; // ripple rings round the moored boats (decals)
    // a little ferry crossing the river: a cream hull, a cabin with a lit window band, a wheelhouse and string lights
    // from bow to stern over a short mast (round 10; was a glowing box)
    const fp = [[slab(1.7, 0.56, 0.22, 0.26, 0.05, 4, 2), TM(0, -0.05, 0), 'ferry'], [rbox(1.1, 0.24, 0.44, 0.07, 2), TM(-0.12, 0.28, 0), 'tugCab'], [rbox(1.2, 0.04, 0.5, 0.02, 1), TM(-0.12, 0.42, 0), 'ferryDeck']];
    for (const s of [-1, 1]) fp.push([rbox(0.9, 0.08, 0.01, 0.005, 1), TM(-0.12, 0.31, s * 0.222), 'boatWin', 1.25]);
    fp.push([rbox(0.26, 0.16, 0.3, 0.05, 1), TM(0.3, 0.5, 0), 'tugCab'], [rbox(0.24, 0.05, 0.02, 0.01, 1), TM(0.43, 0.52, 0), 'boatWin', 1.2], [CYL6, TM(0.05, 0.72, 0, 0.012, 0.6, 0.012), 'iron']);
    for (let k = 0; k <= 14; k++) { const t = k / 14, x = -0.85 + t * 1.7, y = 0.2 + 0.82 * (1 - Math.abs(x - 0.05) / 0.9); fp.push([BALL4, TM(x, Math.max(0.2, y), 0, 0.026, 0.026, 0.026), k % 4 === 2 ? 'festB' : 'festA', 1.5]); }
    const ferry = this.vc(fp);
    ferry.position.set(-20, -0.05, FERRY_Z); // beyond the ship's lane
    this.ferry = ferry;
    this.harbor = new HarborArt(this, { THREE, TM, rbox, slab, mergeParts, BOX, CYL8, CYL10, BALL6 }, this.quayCrane(1.7));
    // the lamps mirrored on the water: painted into one texture the ripples bend (lightsTexture), no mesh of their own
    this.paintLights = () => {
      const rnd = mulberry(77), rows = [], W = near - far, V = (z) => (near - z) / W, WARM = '255,190,118', PALE = '255,222,176', ROSE = '255,164,120', COOL = '186,204,255';
      for (const [x, z, gy] of this.lampAt) {
        if (Math.abs(z - (far - 0.3)) < 0.05) rows.push([x, 1, 0.82 + 0.14 * rnd(), 0.17, 0.95, WARM], [x, 1, 0.4, 0.4, 0.3, WARM]);
        else if (Math.abs(z - (near + 0.3)) < 0.05) rows.push([x, 0.0, -0.24, 0.2, 0.5, WARM]);
        else if (gy > 0.3) rows.push([x + Math.sign(x - this.bridgeX) * 0.5, V(z), 0.3, 0.2, 0.55, PALE]);
      }
      for (const [bx2, bz2, s] of this.boatAt || []) rows.push([bx2, V(bz2 + 0.3), 0.24, 0.3 * s, 0.4, PALE]);
      for (let x = -62; x < 62; x += 0.7 + rnd() * 1.5) rows.push([x, 1, 0.25 + 0.5 * rnd() * rnd(), 0.09 + 0.1 * rnd(), 0.16 + 0.3 * rnd(), rnd() < 0.14 ? COOL : rnd() < 0.3 ? ROSE : WARM]);
      if (this.far.fair) for (const [u, len, half, a, c] of [[0, 0.95, 1.5, 0.5, ROSE], [-1.6, 0.7, 0.4, 0.5, COOL], [1.5, 0.8, 0.4, 0.55, PALE], [0.2, 0.9, 0.5, 0.5, WARM]]) rows.push([this.far.fair.x + u, 1, len, half, a, c]);
      const old = this.waterU.tA.value;
      this.waterU.tA.value = lightsTexture(this.night ? rows : []);
      if (old) old.dispose();
    };
  }

  buildCabs() {
    const r = this.ring;
    // a rectangular loop around the block; cars drive clockwise in the outer lane. Each car keeps its distance from
    // the one in front, so none drives through another.
    const lane = 0.3;
    const pts = [[r.x0 - lane, r.z0 - lane], [r.x1 + lane, r.z0 - lane], [r.x1 + lane, r.z1 + lane], [r.x0 - lane, r.z1 + lane]];
    this.loop = pts;
    this.loopLen = pts.reduce((L, p, i) => L + Math.hypot(pts[(i + 1) % 4][0] - p[0], pts[(i + 1) % 4][1] - p[1]), 0);
    this.carLen = { taxi: 0.7, sedan: 0.68, van: 0.76 };
    this.carMat = lam({ vertexColors: true }, { glow: true });
    // stand-in until the models arrive: a rounded body and cabin
    const body = mergeParts([[rbox(0.58, 0.14, 0.28, 0.05, 2), TM(0, 0.13, 0), 'cab'], [rbox(0.3, 0.12, 0.24, 0.045, 2), TM(-0.03, 0.25, 0), 'cabDark'], ...[[0.18, 0.15], [-0.18, 0.15], [0.18, -0.15], [-0.18, -0.15]].map(([x, z]) => [CYL, TM(x, 0.06, z, 0.06, 0.04, 0.06, 0, Math.PI / 2), 'tire'])]);
    this.painted.push(body);
    // warm headlights in front, red tail lights behind (self-lit, so the bloom picks them up at night)
    const lights = mergeParts([[BALL4, TM(0.3, 0.115, 0.09, 0.016, 0.022, 0.03), 'headlight', 2.2], [BALL4, TM(0.3, 0.115, -0.09, 0.016, 0.022, 0.03), 'headlight', 2.2], [BALL4, TM(-0.3, 0.13, 0.1, 0.012, 0.018, 0.026), 'tail', 1.8], [BALL4, TM(-0.3, 0.13, -0.1, 0.012, 0.018, 0.026), 'tail', 1.8]]);
    this.painted.push(lights);
    const order = ['taxi', 'sedan', 'van', 'taxi', 'sedan', 'taxi', 'sedan', 'van', 'taxi', 'sedan', 'sedan'];
    const n = order.length;
    this.cabBodies = whiten(new THREE.InstancedMesh(body, this.carMat, n));
    this.cabLights = whiten(new THREE.InstancedMesh(lights, this.vcMatI, n));
    this.cabBodies.frustumCulled = this.cabLights.frustumCulled = false;
    this.group.add(this.cabBodies, this.cabLights);
    this.cabs = order.map((kind, i) => ({ kind, s: (i / n) * this.loopLen, ph: i * 2.1, mesh: this.cabBodies, j: i, len: this.carLen[kind] }));
    this.cabO = new THREE.Object3D();
  }

  pointOnLoop(s, out = [0, 0, 0]) {
    const p = this.loop;
    s = ((s % this.loopLen) + this.loopLen) % this.loopLen;
    for (let i = 0; i < 4; i++) {
      const a = p[i], b = p[(i + 1) % 4];
      const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (s <= L) { const k = s / L; out[0] = a[0] + (b[0] - a[0]) * k; out[1] = a[1] + (b[1] - a[1]) * k; out[2] = Math.atan2(-(b[1] - a[1]), b[0] - a[0]); return out; }
      s -= L;
    }
    out[0] = p[0][0]; out[1] = p[0][1]; out[2] = 0;
    return out;
  }

  setTheme(name) {
    // repaints address instances by their build index: put every culled set back in full first (see setView)
    const view = this.view, lot = this.viewLot;
    this.applyView(null);
    if (view === 'floor') this.view = 'block';
    THEME = PAL[name] ? name : 'night';
    const night = THEME === 'night', T = PAL[THEME];
    this.night = night;
    this.hideUnderlay();
    this.scene.background = night ? this.skyNight : this.skyDay;
    this.skyline.setTheme(THEME);
    for (const g of this.painted) paintRoles(g);
    for (const [m, roles] of this.recolour) { roles.forEach((r, i) => m.setColorAt(i, this.roleColor(r))); m.instanceColor.needsUpdate = true; }
    for (const m of this.carMeshes || []) {
      roleColours(m.geometry, m.geometry.userData.rules);
      if (m.userData.tinted) { for (let j = 0; j < m.count; j++) m.setColorAt(j, tmpC.set(T.carTints[j % 4])); m.instanceColor.needsUpdate = true; }
    }
    townTheme(THEME);
    this.liftK = -1; this.liftStreets();
    U.uGlowI.value = night ? 1 : 0.15;
    if (this.decals) this.decals.visible = night;
    this.harbor.draw();
    // by day the far buildings keep more of their shape (pale blocks with soft shadows); ground and backdrop as before
    // round 9: every range ends before the backdrop (BACKDROP m), so ground and far city are pure haze at its foot;
    // the middle band of the far city (30 to 40 m out) sits in the haze's middle: stepped, lower contrast
    // (the town range R matches the blocks' B, so a tank, a roof garden or a plaza tree never outlives its building)
    // round 10: the haze starts further out (34 / 36.5 m, was 24 / 26), so the far bank's first rows are a crisp town
    // and only its back rows fade; it still reaches the full sky colour at the backdrop's foot (no seam)
    // p8: a longer, softer ramp (from 31.5 / 33 m, was 34 / 36.5) so the back rows sink into the haze with no edge
    // polish round 2: the haze starts late (37.5 m by day, 35 at night; was 33 / 31.5) and ends at the backdrop's foot,
    // so the far bank's back row runs straight into the painted skyline with no flat haze band between them (at night
    // the lights carry through it, see patch)
    // polish round 3: by day the haze takes only the very back (38.6 m, was 37.5), so no milky band lies over the town
    // polish round 4: aerial perspective, not translucency. The haze now starts nearer and ramps longer, and by day it
    // takes at most half of a colour (uHazeMax 0.5, was 0.72): the back streets go cooler and lower in contrast but
    // stay solid buildings, never pale ghosts of themselves
    U.uHazeB.value.set(night ? 24 : 32, BACKDROP + 0.6); // round 12: at night the veil starts at the far quay, so the whole far bank is one soft plane
    U.uHazeL.value.set(night ? 37 : 39, BACKDROP + 2);
    // finishing pass: by day the haze never quite swallows the far bank's back streets, which meet the backdrop's
    // painted town (skyline.js carries its nearest row below the horizon), so no flat band of haze lies between them
    U.uHazeMax.value = night ? 0.62 : 0.24; // polish round 7: only the aerial tint; the melt at the horizon is townFoot's
    U.uHaze.value.set(AIR[THEME]); U.uFootC.value.set(FOOT[THEME]); U.uFootW.value = night ? 11 : 6;
    this.paintGround();
    U.uHazeR.value.copy(U.uHazeB.value);
    const W = this.waterU;
    W.uDeep.value.set(night ? '#07142b' : '#4f98b4'); W.uShal.value.set(night ? '#122b49' : '#8fcbcf'); W.uZen.value.set(night ? '#1a2550' : '#93c6ea'); W.uGlowC.value.set(night ? '#5b3a58' : '#b5dcee');
    this.paintLights();
    if (view === 'floor') this.setView('floor', lot);
  }

  // ---------- level of detail (visual round 9) ----------
  // setView('floor', lotIndex): the floor camera looks down into one building; it never sees the far city, the
  // boats or the far quay, and the town further than LOD_R from that lot is a few pixels at the panel's top edge. Those
  // are hidden, and every instanced set of the town (houses, trees, lamps and their pools) is compacted to the
  // instances near the lot. setView('block'): everything. Idempotent; scene3d calls it (guarded) on every view change.
  // The quality tier (scene3d.js setTier): Low keeps every colour and shape but skips the surfaces' second texture read
  // (relief and gloss) and draws about half the far trees, Balanced about three in four.
  setTier(t) {
    const share = { low: 0.55, balanced: 0.78 }[t] || 1;
    if (share === (this.farShare || 1)) return;
    this.farShare = share; this.cullPose = null;
    U.uRelief.value = t === 'low' ? 0 : 1;
    U.uHard.value = t === 'low' ? 1 : 0;
  }
  setView(mode, lotIndex = 0) {
    const floor = mode === 'floor';
    const lot = Math.max(0, Math.min(this.lots.length - 1, lotIndex | 0));
    if (this.view === (floor ? 'floor' : 'block') && (!floor || this.viewLot === lot)) return;
    this.view = floor ? 'floor' : 'block';
    this.viewLot = lot;
    this.applyView(floor ? lot : null);
  }
  applyView(lot) {
    const floor = lot !== null;
    for (const m of [this.boats, this.ferry, this.harbor.group, this.wheel, this.farGround, ...(this.farTrees || []), this.marks]) if (m) m.visible = !floor;
    // (p8: the lane marks too: from the floor camera the ring road's centre dashes were lone white slashes at the panel's edge)
    this.streetMesh.geometry.setDrawRange(0, floor ? this.streetMesh.userData.nearVerts : Infinity);
    let keep = null, keepTree = null;
    if (floor) {
      // within LOD_R of the lot, and not behind the camera: the floor camera looks steeply down from LOD_BACK metres
      // behind the lot's centre, so the town further back than that never reaches the frame. The heading is the
      // camera's (uHazeF, kept by the backdrop); update() re-culls when an orbit turns it far enough.
      const l = this.lots[lot], lx = (l.x0 + l.x1) / 2, lz = (l.z0 + l.z1) / 2, r2 = LOD_R * LOD_R, f = U.uHazeF.value;
      this.cullF.copy(f);
      keep = (x, z) => { const dx = x - lx, dz = z - lz; return dx * dx + dz * dz < r2 && dx * f.x + dz * f.y > -LOD_BACK; };
      // polish round 7: the garden trees between the houses east of the factories are for the block view only
      const { ex0, ex1 } = this.infill(), near = keep;
      keepTree = (x, z) => (x < ex0 || x > ex1) && near(x, z);
    }
    const farZ = this.river.far;
    this.cullPose = null; // the block view's own cull starts afresh (cullBlock)
    const near = keep && ((x, z) => z > farZ && keep(x, z));
    for (const m of [...this.bldSets, ...this.trees, this.poles, this.parked]) if (m) { cullSet(m, this.trees.includes(m) ? keepTree : this.bldSets.includes(m) ? near : keep); m.visible = m.count > 0; }
    if (!floor) for (const m of this.farTrees) cullSet(m, null);
  }

  // The block view's cull (polish round 7). The town is a full disc round the block now, so that every orbit looks at a
  // town; one heading sees about half of it. Each time the camera has moved a few metres or turned a few degrees, the
  // instanced sets are compacted to what stands in its view (with a wide margin, CULL_PAD m, so nothing pops at an
  // edge) and short of the backdrop, which hides everything behind it. Whatever stands inside the block's shadow frame
  // (scene3d.js setShadowFrame) always stays: the shadow map is drawn once, not at every orbit.
  cullBlock() {
    const cam = this.skyline.cam;
    if (!cam) return;
    const e = cam.matrixWorld.elements, P = this.cullPose, px = e[12], py = e[13], pz = e[14];
    // the camera's view direction is -z of its matrix
    if (P && Math.hypot(px - P[0], py - P[1], pz - P[2]) < 2.5 && e[8] * P[3] + e[9] * P[4] + e[10] * P[5] > 0.9992 && cam.projectionMatrix.elements[0] === P[6]) return;
    this.cullPose = [px, py, pz, e[8], e[9], e[10], cam.projectionMatrix.elements[0]];
    const fr = this.cullFr || (this.cullFr = new THREE.Frustum()), m4 = this.cullM || (this.cullM = new THREE.Matrix4()), sp = this.cullS || (this.cullS = new THREE.Sphere());
    fr.setFromProjectionMatrix(m4.copy(cam.matrixWorld).invert().premultiply(cam.projectionMatrix));
    const C = this.centre, f = U.uHazeF.value, far = U.uFootD.value + CULL_PAD * 0.5;
    sp.radius = CULL_PAD;
    const keep = (x, z) => (Math.abs(x) < 34 && Math.abs(z - C.y) < 28) || (x * f.x + z * f.y < far && fr.intersectsSphere((sp.center.set(x, 0.6, z), sp)));
    const share = this.farShare || 1, thin = share < 1 ? (x, z) => Math.abs((x * 7.13 + z * 3.71) % 1) < share && keep(x, z) : keep; // fewer far trees on the lighter tiers (setTier)
    for (const m of [...this.trees, ...this.farTrees, ...this.bldSets, this.poles, this.parked]) if (m) { cullSet(m, this.farTrees.includes(m) ? thin : keep); m.visible = m.count > 0; }
  }

  // Polish round 7: the floor view's crisp night grade crushes the streets round the building to near-black navy (the
  // block view's softer one does not), so there the paving itself is a warmer, lighter slate; eased with the view.
  liftStreets() {
    const k = this.night ? U.uFogK.value : 0;
    if (k === this.liftK) return;
    this.liftK = k;
    const lift = (m, base, L) => m && m.color.set(base).multiply(tmpC.setRGB(1 + L[0] * k, 1 + L[1] * k, 1 + L[2] * k));
    // at night the floor view's paving steps well back behind the lit rooms; the block view's a little
    this.groundMat.color.setRGB(...(this.night ? [0.6 - 0.1 * k, 0.6 - 0.16 * k, 0.6 - 0.23 * k] : [1, 1, 1]));
    this.gndU.uGndGlowI.value = this.night ? 1 - 0.4 * k : 0; // and their lamp light with them
    lift(this.vcMat, '#ffffff', KERB_LIFT);
  }

  update(dt) {
    this.time += dt;
    const t = this.time;
    // polish round 3: by day the floor view's distance fog takes only half (the far corner of the panel was washed
    // toward white); at night it stays whole, the dusk eats the town
    U.uFore.value = this.night ? 0.1 * (1 - U.uFogK.value) : 0;
    // by the wall clock, not the capped dt: on slow frames it would take so long that still.js counts the streets as alive
    const clock = performance.now() / 1000, fogDt = Math.max(dt, Math.min(0.25, clock - (this.fogAt || clock)));
    this.fogAt = clock;
    const fogTo = this.view === 'floor' ? (this.night ? 1 : 0.5) : 0, fogBy = fogTo - U.uFogK.value;
    U.uFogK.value = Math.abs(fogBy) < 0.015 ? fogTo : U.uFogK.value + fogBy * Math.min(1, fogDt * 2.6); // it arrives: a tail that never ends would keep the picture (still.js) from being finished
    this.liftStreets();
    const C = this.cabs, o = this.cabO, touched = this.touched || (this.touched = new Set());
    touched.clear();
    const dec = this.decals, DM = this.decalM;
    for (let i = 0; i < C.length; i++) {
      const c = C[i], ahead = C[(i + 1) % C.length];
      // each car has its own easy pace, and slows to a stop rather than close on the car ahead
      const gap = (ahead.s - c.s + this.loopLen * 2) % this.loopLen - (c.len + ahead.len) / 2;
      c.s += (1.25 + Math.sin(t * 0.13 + c.ph) * 0.3) * Math.max(0, Math.min(1, (gap - 0.5) / 0.8)) * dt;
      const [x, z, a] = this.pointOnLoop(c.s, this.loopPt || (this.loopPt = [0, 0, 0]));
      o.position.set(x, -0.01, z); o.rotation.y = a; o.scale.set(1, 1, 1); o.updateMatrix();
      c.mesh.setMatrixAt(c.j, o.matrix); touched.add(c.mesh);
      o.scale.setScalar(c.len / 0.6); o.updateMatrix();
      this.cabLights.setMatrixAt(i, o.matrix);
      // a soft headlight cone on the asphalt in front of the car (night only: the decal mesh is hidden by day)
      if (dec) { DM.multiplyMatrices(o.matrix, this.coneLocal); dec.setMatrixAt(i, DM); }
    }
    for (const m of touched) m.instanceMatrix.needsUpdate = true;
    this.cabLights.instanceMatrix.needsUpdate = true;
    if (this.boats) this.boats.position.y = Math.sin(t * 1.1) * 0.008;
    // the harbor (harbor3d.js): the ship, the crane and its van; the ferry gives way while the ship swings round
    if (this.ferry) {
      const pace = this.view === 'block' ? this.harbor.update(dt, this.ferry.position.x, this.truckOut, this.reduced) : (this.harbor.away = true, 1);
      this.ferryS = (this.ferryS || 0) + dt * 0.5 * pace;
      this.ferry.position.x = -18 + (this.ferryS % 48); this.ferry.position.y = -0.05 + Math.sin(t * 1.5) * 0.012;
    }
    this.turnWheel(t);
    U.uTime.value = t;
    // floor view: an orbit turned the camera more than about 25 degrees since the last cull, so cull again
    if (this.view === 'block') this.cullBlock();
    if (this.view === 'floor') { const f = U.uHazeF.value; if (f.x * this.cullF.x + f.y * this.cullF.y < 0.9) this.applyView(this.viewLot); }
    if (dec) {
      const n = this.cabs.length;
      if (this.ferry) { DM.makeTranslation(this.ferry.position.x - 0.62 - 1.6, 0.01, this.ferry.position.z); DM.scale(this.wakeS); dec.setMatrixAt(n, DM); }
      if (this.view === 'block') this.harbor.decals(dec, n + this.boatAt.length);
      dec.instanceMatrix.needsUpdate = true;
      this.decalU.uT.value = t;
    }
    if (this.walkers) {
      const W = this.walkers, o2 = W.o;
      for (let i = 0; i < W.list.length; i++) {
        const w = W.list[i], L = W.xb - W.xa, s = (t * w.v + w.ph) % (2 * L), back = s >= L;
        const x = back ? W.xb - (s - L) : W.xa + s;
        o2.position.set(x, W.y + w.h / 2 + Math.abs(Math.sin(t * w.step + w.ph)) * (w.bike ? 0.004 : 0.012), back ? W.z2 : W.z1);
        o2.rotation.set(0, 0, (back ? 1 : -1) * (w.bike ? 0.18 : 0.06)); o2.scale.set(w.bike ? 1.15 : 1, w.h / 0.19, w.bike ? 0.8 : 1); o2.updateMatrix();
        W.mesh.setMatrixAt(i, o2.matrix);
      }
      W.mesh.instanceMatrix.needsUpdate = true;
    }
    this.skyline.update(t, dt);
  }

  // Town life (visual round 7), one draw each: soft headlight cones on the asphalt in front of every car, a warm wake
  // behind the ferry and slow ripple rings round the moored boats (additive flat decals, drawn in the shader); and a
  // few tiny rounded walkers and a cyclist along the promenade (instanced capsules).
  buildLife() {
    const n = this.cabs.length, rows = n + 3 + this.boatAt.length; // the last three are the harbor ship's: its rings, its wake, its searching lamp
    const U2 = (this.decalU = { uT: { value: 0 }, uA: { value: 1 } });
    const mat = new THREE.ShaderMaterial({
      uniforms: U2, transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
      vertexShader: `attribute vec4 aD; varying vec4 vD; varying vec2 vUv;
void main() { vD = aD; vUv = position.xz; gl_Position = projectionMatrix * viewMatrix * modelMatrix * instanceMatrix * vec4( position, 1.0 ); }`,
      fragmentShader: `uniform float uT; uniform float uA; varying vec4 vD; varying vec2 vUv;
float sq2( float x ) { return x * x; }
void main() {
  float a; vec3 col = vec3( 1.0, 0.8, 0.58 );
  if ( vD.x < 0.5 ) { // headlight cone: from the nose (u 0) forward
    float u = vUv.x + 0.5, v = vUv.y;
    a = smoothstep( 0.0, 0.12, u ) * pow( max( 1.0 - u, 0.0 ), 1.3 ) * exp( -sq2( v / ( 0.1 + 0.32 * u ) ) * 2.2 ) * 0.5;
  } else if ( vD.x < 1.5 ) { // ferry wake: two spreading arms and a churned trail, from the stern (u 1) back
    float u = 0.5 - vUv.x, v = vUv.y, sp = 0.05 + u * 0.4;
    float arms = exp( -sq2( ( abs( v ) - sp ) / ( 0.025 + u * 0.03 ) ) );
    float trail = exp( -sq2( v / ( 0.04 + u * 0.12 ) ) ) * 0.7;
    a = ( arms + trail ) * pow( max( 1.0 - u, 0.0 ), 1.6 ) * smoothstep( 0.0, 0.04, u ) * ( 0.65 + 0.35 * sin( u * 46.0 - uT * 5.0 ) );
    col = vec3( 1.0, 0.86, 0.68 );
  } else { // slow rings round a moored boat
    float r = length( vUv ) * 2.0; a = 0.0;
    for ( int k = 0; k < 2; k++ ) { float ph = fract( uT * 0.11 + vD.z + float( k ) * 0.5 ); float rr = 0.35 + ph * 0.6; a += exp( -sq2( ( r - rr ) / 0.03 ) ) * ( 1.0 - ph ) * smoothstep( 0.0, 0.1, ph ); }
    a *= 0.6; col = vec3( 1.0, 0.84, 0.64 );
  }
  a *= vD.y * uA;
  if ( a < 0.003 ) discard;
  gl_FragColor = vec4( col, 1.0 );
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  gl_FragColor = vec4( gl_FragColor.rgb * a, a );
}`,
    });
    const geo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    const aD = new Float32Array(rows * 4);
    for (let i = 0; i < n; i++) aD.set([0, 1, 0, 0], i * 4);
    aD.set([1, 0.32, 0, 0], n * 4);
    this.boatAt.forEach((_, i) => aD.set([2, 0.5, i * 0.37, 0], (n + 1 + i) * 4));
    aD.set([1, 0.4, 0, 0, 0, 0.8, 0, 0], (rows - 2) * 4);
    geo.setAttribute('aD', new THREE.InstancedBufferAttribute(aD, 4));
    const dec = new THREE.InstancedMesh(geo, mat, rows);
    dec.frustumCulled = false;
    dec.renderOrder = 2;
    dec.userData.noCast = true;
    this.coneLocal = new THREE.Matrix4().compose(new THREE.Vector3(0.95, 0.012, 0), new THREE.Quaternion(), new THREE.Vector3(1.3, 1, 0.95));
    this.decalM = new THREE.Matrix4();
    this.wakeS = new THREE.Vector3(3.2, 1, 1.5);
    const o = new THREE.Object3D();
    this.boatAt.forEach(([x, z, s], i) => { o.position.set(x, 0.01, z); o.scale.set(s * 1.6, 1, s); o.updateMatrix(); dec.setMatrixAt(n + 1 + i, o.matrix); });
    this.harbor.decals(dec, rows - 3);
    this.group.add(dec);
    this.decals = dec;
    // promenade walkers: three tiny capsules and a cyclist, east of the bridge, keeping right
    const near = this.river.near, cap = new THREE.CapsuleGeometry(0.045, 0.1, 3, 8);
    const wm = new THREE.InstancedMesh(cap, lam({}), 4);
    const tints = ['#c98f7a', '#7d93b8', '#b7c4a0', '#9b86a8'];
    tints.forEach((c, i) => wm.setColorAt(i, new THREE.Color(c)));
    wm.frustumCulled = false;
    wm.userData.noCast = true;
    this.group.add(wm);
    this.walkers = {
      mesh: wm, o: new THREE.Object3D(), xa: this.bridgeX + 1.6, xb: 40, z1: near + 0.74, z2: near + 0.6, y: 0.02,
      list: [{ v: 0.32, ph: 3, h: 0.19, step: 7 }, { v: 0.27, ph: 31, h: 0.17, step: 6.5 }, { v: 0.3, ph: 52, h: 0.18, step: 7.4 }, { v: 0.9, ph: 12, h: 0.2, step: 3, bike: true }],
    };
  }
}

// ---------- shells: the closed factory buildings live in shell.js (re-exported so scene3d.js keeps one import) ----------
export { Shell, STATUS_COLORS } from './shell.js';
