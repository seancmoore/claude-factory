// The quiet dusk town around the factory: a calm model-railway town at blue hour that frames the three factories.
// Streets with raised curbs, zebra crossings, street trees in planters and stubby lantern lamps; cars on the ring
// road; pocket parks with rounded trees, flower beds and a fountain; a stone embankment, an arched bridge and moored
// boats on the river; and across it a loose, low city of soft rounded blocks in two depth bands that dissolve into the
// haze (round 9), with varied roofs (flat in five colours, pitched and hipped by the water, gardens) and two landmarks.
// A foreground of cottages along a lamp-lit lane south of the block. setView() trims it all for the floor camera.
//
// Look: darker and lower in contrast than the factory, so the factory stays the brightest, warmest thing in frame.
// Every colour lives in PAL below (night and day); materials are vertex or instance coloured from it and repainted on
// a theme switch. The far city is procedural (rounded prisms with a few soft lit windows drawn in the shader); houses,
// trees and cars are Kenney models (CC0) from assets/models/city.glb, loaded in the background: until they arrive (or
// if they never do) the city draws its own procedural stand-ins.

import * as THREE from './vendor/three.module.js';
import { Skyline } from './skyline.js';

const TAU = Math.PI * 2;
// Round 9: the painted backdrop stands this far from the origin (it was a 62 m cylinder); the town and the far city
// stay inside TOWN_R, and the haze reaches the full sky colour before the backdrop's foot, so the two never meet in a line.
const BACKDROP = 40, TOWN_R = 36;
// polish round 7: the aerial tint far streets lean to, and the colour the ground dissolves into at the backdrop's foot
// (the sky's own colour at the horizon, skyline.js), per theme; the town is built to TOWN_FULL m round the block
// centre, so every heading of an orbit looks at a town, and past EDGE the ground itself melts into the foot colour
const AIR = { night: '#2f2a52', day: '#a9bfd6' }, FOOT = { night: '#332b58', day: '#d7e4ee' };
const TOWN_FULL = 67, EDGE = [60, 70];
const STREET_LIFT = [0.55, 0.47, 0.2], KERB_LIFT = [0.32, 0.28, 0.12]; // floor view at night: how much brighter the asphalt, and the pavements and truck roads, are (r g b, liftStreets)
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
    fountain: '#4c6880', soil: '#3b3236', flowerA: '#c48a98', flowerB: '#d8c9a4', flowerC: '#9a8cc0', planter: '#5d5869', shelter: '#3d3b4d', shelterGlass: '#6d7a9a', hydrant: '#9a5a5e', manhole: '#2b2935',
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
    tire: '#22222c',
    ferry: '#e4ddd0', ferryDeck: '#b9876b',
    // round 10: far-bank chimneys, festoon bulbs (warm white, peach, pale blue; never the UI gold), the far ground's
    // street lamp light (pool, core)
    bandRoof: '#7a4f4c', bandTrim: '#cfc4b2', bandPost: '#d8cfbf', sand: '#6d6458', playA: '#8a5f68', playB: '#5d7590', playC: '#6f8a72',
    yard: '#4a5e48', awnA: '#7a4f55', awnB: '#4f6466', awnC: '#5c5470', farLeaf: '#41685c',
    chim: '#6a4c4c', festA: '#ffe2bc', festB: '#ffc6b4', festC: '#d4e2ff', farPool: [255, 196, 132], farCore: [255, 232, 196],
    // polish round 2 (WS3): the near-bank residential streets (hedges, front lawns, painted pavements)
    hedge: '#486e55', hedgeTop: '#5a8266', lawnF: '#4d6b4b', nearRoad: '#65585b', nearWalk: '#8d807e', nearCurb: '#a0928c',
    homeTints: ['#afa4b4', '#bba6a6', '#a5a9b8', '#bdb09f', '#a8b1b2', '#b5a5b4'],
  },
  day: {
    ground: '#cbccd0', road: '#c6c7cc', sidewalk: '#ece6db', curb: '#f6f1e8', lane: '#f4eee0', lamp: '#fff1d6', lampHead: '#f4ead8', pole: '#5d5a68',
    grass: '#9cc283', grassEdge: '#a9c994', path: '#e8dcc4', pathEdge: '#f2ead8', foliage: '#86b179', foliage2: '#98bd84', foliage3: '#76a57a', trunk: '#8b6a55',
    bench: '#b08560', iron: '#4a4858', stone: '#c9c0b0', stoneLt: '#ddd5c6', pond: '#86a3b8', water: '#8db2cc', bank: '#cfc5b4', coping: '#ece4d4',
    fountain: '#a9c6dc', soil: '#7d6a5c', flowerA: '#d49aa6', flowerB: '#efe2bd', flowerC: '#ad9fd0', planter: '#c9c0b0', shelter: '#6a6878', shelterGlass: '#b4c6d6', hydrant: '#b46a68', manhole: '#7e786f',
    bldMul: '#ffffff', bldTints: ['#d8cbbd', '#cfd3c4', '#c6ced8', '#dcd2bb', '#d5c8cf', '#c8d4cf'], bldCap: '#efe8dc', bldDetail: '#bdb8b8',
    houseRoof: '#b88a7c', glass: '#8ea6c0', houseMul: '#ffffff',
    roofs: ['#d59c88', '#a2b3cd', '#b2c6a3', '#efe4cd', '#c2b2ca'], garden: '#8fb07e',
    lmStone: '#e4d9c8', lmBrick: '#b07a6e', lmRoofA: '#c08c7c', lmRoofB: '#8fb0a6', lmSlate: '#8d9cb3', lmIron: '#6a6776', lmDeco: '#ddd0c2',
    lmClock: '#f6efe2', lmRed: '#e0574a', lmLight: '#f4ead8', lmWin: '#a9bccf',
    win: ['#ffe9c2', '#ffe0b0', '#ffd49a', '#dfe8ff'], winI: 0, winFrac: 0.15, glassMix: 0.38,
    cab: '#dcbc6e', van: '#9fb2c2', carPaint: '#f1ede6', cabDark: '#3a3946', headlight: '#fff6e0', tail: '#e0574a',
    carTints: ['#c98a84', '#8ea4bd', '#a9b79e', '#ece6dc'],
    tugHull: '#9a5a55', tugCab: '#f3ede2', boatWood: '#b98d68', houseboat: '#8ea4b8', boatRoof: '#7d7a8c', boatWin: '#f6e6c4',
    tire: '#2c2c36',
    ferry: '#f6f1e6', ferryDeck: '#d9a07e',
    bandRoof: '#c48a78', bandTrim: '#f4ede0', bandPost: '#f8f2e6', sand: '#e6d6b8', playA: '#d59aa2', playB: '#93acc8', playC: '#a3bf98',
    yard: '#b9cba0', awnA: '#c98a8c', awnB: '#88a6a3', awnC: '#a59bb8', farLeaf: '#84af79',
    chim: '#b47c6c', festA: '#fff4e2', festB: '#f6d6cc', festC: '#dfe8f6', farPool: [0, 0, 0], farCore: [0, 0, 0],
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
// Polish round (p8 WS2): the far town's unit block, a unit prism (x, z in -0.5..0.5, y 0..1) with chamfered vertical
// corners and a soft chamfer round the top edge, flat shaded, no bottom (never seen): 38 triangles, against about 60
// for the bevelled slab it replaces, so the far bank can hold twice as many, smaller buildings.
function softPrism(c = 0.12, b = 0.045) {
  const o = [[-0.5 + c, -0.5], [0.5 - c, -0.5], [0.5, -0.5 + c], [0.5, 0.5 - c], [0.5 - c, 0.5], [-0.5 + c, 0.5], [-0.5, 0.5 - c], [-0.5, -0.5 + c]];
  const inset = (p) => [p[0] - Math.sign(p[0]) * b * (Math.abs(p[0]) > 0.5 - c - 1e-6 ? 1 : 0.4), p[1] - Math.sign(p[1]) * b * (Math.abs(p[1]) > 0.5 - c - 1e-6 ? 1 : 0.4)];
  const pos = [], tri = (a, bb, cc) => pos.push(...a, ...bb, ...cc);
  for (let i = 0; i < 8; i++) {
    const p = o[i], q = o[(i + 1) % 8], pi = inset(p), qi = inset(q);
    const A = [p[0], 0, p[1]], B = [q[0], 0, q[1]], C = [q[0], 1 - b, q[1]], D = [p[0], 1 - b, p[1]], E = [qi[0], 1, qi[1]], F = [pi[0], 1, pi[1]];
    tri(A, C, B); tri(A, D, C); tri(D, E, C); tri(D, F, E);
  }
  const top = o.map((p) => { const q = inset(p); return [q[0], 1, q[1]]; });
  for (let i = 1; i < 7; i++) tri(top[0], top[i + 1], top[i]);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}
const CYL = new THREE.CylinderGeometry(1, 1, 1, 14), BALL = new THREE.SphereGeometry(1, 12, 8);
const CYL6 = new THREE.CylinderGeometry(1, 1, 1, 6, 1, true), CYL10 = new THREE.CylinderGeometry(1, 1, 1, 10), CYL8 = new THREE.CylinderGeometry(1, 1, 1, 8), TAPER = new THREE.CylinderGeometry(0.62, 1, 1, 8, 1, true);
// round 9 (triangle budget): small street parts use the cheap shapes; BOX is a plain box for parts too small to show
// a rounded edge from any camera (bench slats and legs, shelter posts)
const BOX = new THREE.BoxGeometry(1, 1, 1), CYL6C = new THREE.CylinderGeometry(1, 1, 1, 6), BUD = new THREE.SphereGeometry(1, 5, 3);
const DOME6 = new THREE.SphereGeometry(1, 6, 2, 0, TAU, 0, Math.PI / 2), TIRE = new THREE.TorusGeometry(0.05, 0.022, 4, 8);
const TAPER6 = new THREE.CylinderGeometry(0.62, 1, 1, 6, 1, true), CONE6 = new THREE.ConeGeometry(1, 1, 6, 1, true);
const DOME = new THREE.SphereGeometry(1, 12, 6, 0, TAU, 0, Math.PI / 2), DOME8 = new THREE.SphereGeometry(1, 8, 3, 0, TAU, 0, Math.PI / 2), BALL6 = new THREE.SphereGeometry(1, 8, 6), BALL4 = new THREE.SphereGeometry(1, 6, 4);

// Merge parts into one vertex-coloured geometry. Each part: [geometry, Matrix4, role, glow = 0]. A role is a PAL key
// (repainted on a theme switch) or a literal '#hex'. glow > 0 makes the part self-lit (lamps, headlights).
function mergeParts(parts) {
  let n = 0;
  const gs = parts.map(([geo, m, role, glow = 0]) => { const g = geo.index ? geo.toNonIndexed() : geo.clone(); g.applyMatrix4(m); n += g.attributes.position.count; return [g, role, glow]; });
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
const U = {
  uHaze: { value: new THREE.Color('#191630') }, uHazeC: { value: new THREE.Vector2() }, uHazeR: { value: new THREE.Vector2(30, 60) }, uHazeB: { value: new THREE.Vector2(30, 60) }, uHazeL: { value: new THREE.Vector2(40, 72) }, uHazeF: { value: new THREE.Vector2(0, -1) }, uHazeMax: { value: 1 },
  // polish round 7: the ground's melt into the horizon. uFootD: how far along the camera's heading the backdrop stands
  // (kept by skyline.js), uFootC: its colour at the horizon, uFootW: over how many metres in front of it the town goes
  uFootD: { value: BACKDROP }, uFootC: { value: new THREE.Color('#332b58') }, uFootW: { value: 13 },
  uWinI: { value: 1 }, uGlassMix: { value: 0.75 }, uWinFrac: { value: 0.15 }, uGlass: { value: new THREE.Color('#262a40') }, uGlowI: { value: 1 },
  uWin0: { value: new THREE.Color() }, uWin1: { value: new THREE.Color() }, uWin2: { value: new THREE.Color() }, uWin3: { value: new THREE.Color() },
  uTime: { value: 0 },
  // round 10: how much of the scene fog (measured from the camera) the town takes: 1 on the floor view, eased to 0 in
  // the block view, where the camera stands far off and the fog only washed the far bank into a pale band; there the
  // haze (measured from the block, below) does all the fading
  uFogK: { value: 1 },
  // polish round 5 (WS3): night park light on the lawns (patch opts.park): pools at the park lamps, the fountain and
  // the bandstand [x, z, radius m, strength], their warm colour, a soft moonlit lift, and the night switch (0 by day)
  uParkP: { value: Array.from({ length: 24 }, () => new THREE.Vector4(0, 0, 1, 0)) }, uParkC: { value: new THREE.Color('#ffc98a') }, uParkLift: { value: new THREE.Color('#44567a') }, uParkI: { value: 1 },
};
const PARK_N = 24;
// lamps in each park, as shares of its width and depth: the two old corner lamps plus four by the paths (polish round
// 5), all in the one instanced lamp set (no draw per lamp); their pools on the lawn come from uParkP
const PARK_LAMPS = [[0.28, 0.3], [0.72, 0.7], [0.12, 0.56], [0.88, 0.44], [0.56, 0.18], [0.44, 0.82]];
// round 10: sideways the haze counts a little less than straight ahead, so the far bank's ends stay a town, not fog
const HAZE_LAT = 0.68; // polish round 2: 0.68 (was 0.8), the town reaches the panel corners so no flat haze fills them
// Polish round 7: how far a ground point has melted into the horizon, 0 to 1. Measured to the backdrop itself along the
// camera's heading, so it is whole at the backdrop's foot at EVERY orbit and pan (measured from the block centre, as
// before, it came up short on some headings and the ground met the sky in a hard line); and round the town's edge.
const FOOT_GLSL = `uniform float uFootD; uniform float uFootW; uniform vec3 uFootC;
float townFoot( vec2 p ) {
  float a = 1.0 - smoothstep( 0.3, uFootW, uFootD - dot( p, uHazeF ) );
  vec2 d = p - uHazeC;
  float r = length( vec2( d.x * uHazeF.y - d.y * uHazeF.x, max( dot( d, uHazeF ), 0.0 ) ) );
  return max( a, smoothstep( ${EDGE[0].toFixed(1)}, ${EDGE[1].toFixed(1)}, r ) );
}`;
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
// opts: haze (fade with distance), glow (aGlow self-lit vertex colour), windows: 'blocks' (the procedural city blocks:
// instanced unit prisms, windows laid out per facade in the block's own frame) or 'panes' (models whose small glass
// panes carry an aGlow random: a few of them light up at night)
function patch(mat, opts = {}) {
  const { haze = true, glow = false, windows = false, hip = false, homes = false, park = false } = opts;
  const blocks = windows === 'blocks', panes = windows === 'panes';
  // haze range: R (the town), B (far buildings), L (the landmarks, which keep their silhouette further out)
  const range = opts.range || (blocks || panes ? 'B' : 'R');
  mat.customProgramCacheKey = () => `city${+haze}${+glow}${blocks ? 'b' : panes ? 'p' : ''}${range}${hip ? 'h' : ''}${homes ? 'H' : ''}${park ? 'k' : ''}`;
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    let v = sh.vertexShader, f = sh.fragmentShader;
    v = v.replace('#include <common>', `#include <common>
varying vec3 vHzW; uniform float uFootD; uniform vec2 uHazeF;
${glow || panes ? 'attribute float aGlow; varying float vGlow;' : ''}
${panes ? 'attribute vec3 aTint; varying vec3 vTint; varying vec3 vHzN; varying float vSeed;' : ''}
${blocks ? 'varying vec3 vLoc; varying vec3 vDim; varying vec3 vLN; varying float vSeed; attribute vec3 aRoof; varying vec3 vRoof;' : ''}
${hip ? 'attribute float aHip; varying float vRy; varying vec3 vRN;' : ''}`);
    // pitched roofs (one instanced set for both kinds): aHip = 1 pulls the ridge ends in, gable to hip
    if (hip) v = v.replace('#include <begin_vertex>', `#include <begin_vertex>
  transformed.x -= sign( transformed.x ) * 0.3 * aHip * step( 0.99, transformed.y );`);
    v = v.replace('#include <project_vertex>', `#include <project_vertex>
{
  vec4 hzw = vec4( transformed, 1.0 );
  #ifdef USE_INSTANCING
  hzw = instanceMatrix * hzw;
  #endif
  hzw = modelMatrix * hzw;
  vHzW = hzw.xyz;
  // polish round 7: the last few metres before the backdrop sink into the mist, so no pale roof stands against the hills
  float hzS = smoothstep( 0.0, 4.5, uFootD - dot( hzw.xz, uHazeF ) );
  if ( hzS < 1.0 && hzw.y > 0.0 ) { hzw.y *= hzS; gl_Position = projectionMatrix * viewMatrix * hzw; }
  ${hip ? `vRy = position.y;
  #ifdef USE_INSTANCING
  vRN = normalize( mat3( modelMatrix ) * mat3( instanceMatrix ) * objectNormal );
  #else
  vRN = normalize( mat3( modelMatrix ) * objectNormal );
  #endif` : ''}
  ${glow || panes ? 'vGlow = aGlow;' : ''}
  ${panes ? `vTint = aTint;
  vec3 hn = objectNormal;
  #ifdef USE_INSTANCING
  hn = mat3( instanceMatrix ) * hn;
  vSeed = fract( sin( dot( instanceMatrix[3].xz, vec2( 12.9898, 78.233 ) ) ) * 43758.5453 );
  #else
  vSeed = 0.5;
  #endif
  vHzN = mat3( modelMatrix ) * hn;` : ''}
  ${blocks ? `#ifdef USE_INSTANCING
  vDim = vec3( length( instanceMatrix[0].xyz ), length( instanceMatrix[1].xyz ), length( instanceMatrix[2].xyz ) );
  vSeed = fract( sin( dot( instanceMatrix[3].xz, vec2( 12.9898, 78.233 ) ) ) * 43758.5453 );
  #else
  vDim = vec3( 1.0 ); vSeed = 0.5;
  #endif
  vLoc = transformed * vDim; vLN = objectNormal; vRoof = aRoof;` : ''}
}`);
    f = f.replace('#include <common>', `#include <common>
varying vec3 vHzW;
uniform float uHazeMax; uniform vec3 uHaze; uniform vec2 uHazeC; uniform vec2 uHazeR; uniform vec2 uHazeB; uniform vec2 uHazeL; uniform vec2 uHazeF;
${FOOT_GLSL}
${glow || panes ? 'varying float vGlow; uniform float uGlowI;' : ''}
${panes || blocks ? `uniform float uWinI; uniform float uGlassMix; uniform float uWinFrac; uniform vec3 uGlass; uniform vec3 uWin0; uniform vec3 uWin1; uniform vec3 uWin2; uniform vec3 uWin3;
float hzHash( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 ); }` : ''}
${panes ? 'varying vec3 vTint; varying vec3 vHzN; varying float vSeed;' : ''}
${blocks ? 'varying vec3 vLoc; varying vec3 vDim; varying vec3 vLN; varying float vSeed; varying vec3 vRoof; uniform float uTime;' : ''}
${hip ? 'varying float vRy; varying vec3 vRN;' : ''}`);
    // polish round 4: pitched roofs read as pitched from the high block camera: a fixed soft key from the south-west
    // lights one slope and leaves the other in shade, each slope darkens toward its eaves and the ridge catches a
    // thin light line (the scene's own sun hits both slopes of an east-west ridge about alike)
    if (hip) f = f.replace('#include <color_fragment>', `#include <color_fragment>
  {
    vec3 rn = normalize( vRN );
    float rk = clamp( dot( rn, normalize( vec3( -0.5, 0.62, 0.6 ) ) ), 0.0, 1.0 );
    float slope = 1.0 - smoothstep( 0.86, 0.97, rn.y );
    diffuseColor.rgb *= mix( 1.0, ( 0.68 + 0.42 * rk ) * ( 0.86 + 0.2 * vRy ), slope );
    diffuseColor.rgb += 0.07 * smoothstep( 0.9, 0.99, vRy ) * slope;
  }`);
    if (blocks) {
      // Windows in the block's own frame: whole columns centred on each facade, one row per storey (0.36 m), each a
      // soft rounded rectangle with an analytic edge, so nothing shimmers. A few are lit (pairs of panes, like a
      // flat), in two or three warm tints and one cool. Far away, where a window is under a few pixels, the pattern
      // gives way to its average so no speckle is left. Roofs are matte and flat-coloured; walls darken at the foot.
      f = f.replace('#include <color_fragment>', `#include <color_fragment>
  vec3 bN = normalize( vLN );
  float bRoof = smoothstep( 0.55, 0.85, bN.y );
  float bWall = 1.0 - smoothstep( 0.3, 0.55, abs( bN.y ) );
  diffuseColor.rgb *= 0.74 + 0.26 * smoothstep( 0.0, 1.6, vHzW.y );
  diffuseColor.rgb = mix( diffuseColor.rgb, vRoof * ( 0.94 + 0.12 * vSeed ), bRoof );
  bool bXf = abs( bN.x ) > abs( bN.z );
  float bW = bXf ? vDim.z : vDim.x;
  float bM = 0.16 * min( vDim.x, vDim.z ) + 0.1;
  float bNc = floor( max( 0.0, bW - 2.0 * bM ) / 0.46 );
  vec2 bG = vec2( ( ( bXf ? vLoc.z : vLoc.x ) + bW * 0.5 - bM ) / max( 1e-3, bW - 2.0 * bM ) * bNc, ( vLoc.y - 0.2 ) / 0.36 );
  float bNs = floor( ( vDim.y - 0.36 ) / 0.36 );
  vec2 bCell = floor( bG ), bF = fract( bG ), bFw = max( fwidth( bG ), vec2( 1e-4 ) );
  float bIn = bWall * step( 0.0, bG.x ) * step( bG.x, bNc ) * step( 0.0, bG.y ) * step( bG.y, bNs );
  float bRect = smoothstep( 0.22 - bFw.x, 0.22 + bFw.x, bF.x ) * smoothstep( 0.78 + bFw.x, 0.78 - bFw.x, bF.x ) * smoothstep( 0.2 - bFw.y, 0.2 + bFw.y, bF.y ) * smoothstep( 0.8 + bFw.y, 0.8 - bFw.y, bF.y );
  float bNear = 1.0 - smoothstep( 0.18, 0.42, max( bFw.x, bFw.y ) );
  float bFace = bXf ? ( bN.x > 0.0 ? 1.0 : 2.0 ) : ( bN.z > 0.0 ? 3.0 : 4.0 );
  float wH = hzHash( vec2( floor( bCell.x * 0.5 ) + bFace * 17.0, bCell.y ) + vSeed * 37.0 );
  ${homes ? `// polish round 2: the near streets' homes, about one window pair in five lit, no shop fronts
  float wLit = step( wH, uWinFrac * 1.35 * ( 0.55 + 0.9 * vSeed ) );` : `float wLit = step( wH, uWinFrac * ( 0.5 + vSeed ) );
  // round 10: the ground floor facing the water and the camera is shops and cafes: lit far more often
  if ( bCell.y < 0.5 && bFace > 2.5 && bFace < 3.5 ) wLit = step( wH, 0.42 );`}
  // about 3 % of the windows are somebody's evening: their light goes on and off over a minute or three
  if ( fract( wH * 53.7 ) < 0.03 ) wLit = smoothstep( -0.04, 0.04, sin( uTime * ( 0.035 + 0.075 * fract( wH * 17.3 ) ) + wH * 40.0 ) );
  float wK = fract( wH * 91.7 );
  vec3 wTint = wK < 0.45 ? uWin0 : wK < 0.75 ? uWin1 : wK < 0.9 ? uWin2 : uWin3;
  float bGlass = bIn * mix( 0.3, bRect, bNear );
  diffuseColor.rgb = mix( diffuseColor.rgb, uGlass, bGlass * uGlassMix );
  float bE = bIn * mix( uWinFrac * 0.3 * 0.25, wLit * bRect * ( 0.65 + 0.35 * fract( wH * 7.3 ) ), bNear );
  vec3 bWinT = mix( uWin0, wTint, bNear );`);
      f = f.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
  totalEmissiveRadiance += bE * bWinT * uWinI;`);
    } else if (panes) {
      f = f.replace('#include <color_fragment>', `#include <color_fragment>
  vec3 wN = normalize( vHzN );
  float wLum = dot( vColor.rgb, vec3( 0.3, 0.59, 0.11 ) );
  diffuseColor.rgb *= mix( vec3( 1.0 ), vTint, smoothstep( 0.3, 0.5, wLum ) );
  float wVert = 1.0 - smoothstep( 0.2, 0.4, abs( wN.y ) );
  float wIs = step( 0.001, vGlow ) * wVert;
  float wH = fract( vGlow * 13.7 + vSeed * 5.3 );
  float wLit = wIs * step( wH, uWinFrac * ( 0.6 + 1.2 * vSeed ) );
  float wK = fract( wH * 91.7 );
  vec3 wTint = wK < 0.45 ? uWin0 : wK < 0.75 ? uWin1 : wK < 0.9 ? uWin2 : uWin3;
  diffuseColor.rgb = mix( diffuseColor.rgb, uGlass, wIs * uGlassMix );`);
      f = f.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
  totalEmissiveRadiance += wLit * wTint * uWinI * ( 0.65 + 0.35 * fract( wH * 7.3 ) );`);
    } else if (glow) {
      f = f.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
  totalEmissiveRadiance += vColor.rgb * vGlow * uGlowI;`);
    }
    // the haze distance is measured from the block centre, but (round 9) the half toward the camera counts for less
    // (uHazeF is the camera's heading on the ground, set by the backdrop each frame): the town in front of the block
    // is the photo's soft foreground, not more fog
    if (haze) f = f.replace('#include <common>', '#include <common>\nuniform float uFogK;').replace('#include <fog_fragment>', `#ifdef USE_FOG
  #ifdef FOG_EXP2
  gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, ( 1.0 - exp( - fogDensity * fogDensity * vFogDepth * vFogDepth ) ) * uFogK );
  #else
  gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, smoothstep( fogNear, fogFar, vFogDepth ) * uFogK );
  #endif
#endif
  {
    vec2 hzD = vHzW.xz - uHazeC;
    float hzA = dot( hzD, uHazeF ), hzL = hzD.x * uHazeF.y - hzD.y * uHazeF.x;
    float hzK = smoothstep( uHaze${range}.x, uHaze${range}.y, length( vec2( hzL * ${HAZE_LAT.toFixed(2)}, hzA < 0.0 ? hzA * 0.4 : hzA ) ) );
    gl_FragColor.rgb = mix( gl_FragColor.rgb, uHaze, hzK * uHazeMax ); // finishing pass: by day the far back keeps a trace of the town (uHazeMax)
    float hzT = townFoot( vHzW.xz );
    gl_FragColor.rgb = mix( gl_FragColor.rgb, uFootC, hzT );
    hzK = 1.0 - ( 1.0 - hzK ) * ( 1.0 - hzT );
    // polish round 2: lights carry through the haze (lit windows, painted lamp pools), softer toward the backdrop's
    // foot, so the far town's last rows are a glimmer of lights in the dusk, not a flat band
    gl_FragColor.rgb += totalEmissiveRadiance * hzK * 0.7 * ( 1.0 - smoothstep( 0.82, 1.0, hzK ) );
  }`);
    // polish round 5 (WS3): lamp-lit park lawns at night. Each pool lights the grass in its own colour (warm on green
    // reads as lamp-lit turf, never an orange disc) with a quadratic falloff; a faint moonlit lift keeps the mown
    // stripes from going black between the pools. No extra draw: the lawn is one mesh.
    if (park) f = f.replace('#include <common>', `#include <common>
uniform vec4 uParkP[ ${PARK_N} ]; uniform vec3 uParkC; uniform vec3 uParkLift; uniform float uParkI;`).replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
  if ( uParkI > 0.0 ) {
    float pk = 0.0;
    for ( int i = 0; i < ${PARK_N}; i ++ ) { vec4 P = uParkP[ i ]; float k = 1.0 - smoothstep( 0.0, P.z, length( vHzW.xz - P.xy ) ); pk += k * k * P.w; }
    totalEmissiveRadiance += uParkI * diffuseColor.rgb * ( uParkLift + uParkC * min( pk, 1.4 ) * 2.0 );
  }`);
    sh.vertexShader = v; sh.fragmentShader = f;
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
function softTone(g, B, rnd, n) {
  for (let i = 0; i < n; i++) {
    const x = B.x0 + rnd() * (B.x1 - B.x0), z = B.z0 + rnd() * (B.z1 - B.z0), r = 1.6 + rnd() * 3, c = rnd() < 0.5 ? '20,16,30' : '255,250,238';
    const gr = g.createRadialGradient(x, z, 0, x, z, r);
    gr.addColorStop(0, `rgba(${c},0.05)`); gr.addColorStop(1, `rgba(${c},0)`);
    g.fillStyle = gr; g.fillRect(x - r, z - r, 2 * r, 2 * r);
  }
}
function cookieTexture(plateau = false) {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  if (plateau) { gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.4, 'rgba(255,255,255,0.82)'); gr.addColorStop(0.75, 'rgba(255,255,255,0.3)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); }
  else { gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.25, 'rgba(255,255,255,0.62)'); gr.addColorStop(0.55, 'rgba(255,255,255,0.2)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); }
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
// gentle large-scale variation for asphalt and paving: smooth value noise, no speckle
function softNoiseTexture(seed = 5) {
  const N = 128, c = document.createElement('canvas');
  c.width = c.height = N;
  const g = c.getContext('2d'), img = g.createImageData(N, N), vn = valueNoise(N, seed);
  for (let i = 0; i < N * N; i++) { const k = (232 + (vn[i] - 0.5) * 34) | 0; img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = k; img.data[i * 4 + 3] = 255; }
  g.putImageData(img, 0, 0);
  return canvasTex(c);
}
// lawn: soft mown stripes (wide, low contrast, slightly wavy) over a little smooth noise; near white, tinted by colour
function lawnTexture() {
  const N = 128, c = document.createElement('canvas');
  c.width = c.height = N;
  const g = c.getContext('2d'), img = g.createImageData(N, N), vn = valueNoise(N, 12, [[4, 0.6], [8, 0.4]]);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const s = Math.sin(((x + Math.sin((y / N) * TAU) * 2) / N) * TAU * 2), k = (232 + s * 17 + (vn[y * N + x] - 0.5) * 14) | 0, i = (y * N + x) * 4;
    img.data[i] = img.data[i + 1] = img.data[i + 2] = k; img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  return canvasTex(c);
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
  const N = 128, h = valueNoise(N, 41, [[8, 0.5], [16, 0.35], [32, 0.15]]), c = document.createElement('canvas');
  c.width = c.height = N;
  const g = c.getContext('2d'), img = g.createImageData(N, N), H = (x, y) => h[((y + N) % N) * N + ((x + N) % N)];
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const dx = (H(x + 1, y) - H(x - 1, y)) * 3, dy = (H(x, y + 1) - H(x, y - 1)) * 3, l = Math.hypot(dx, dy, 1), i = (y * N + x) * 4;
    img.data[i] = (-dx / l * 0.5 + 0.5) * 255; img.data[i + 1] = (-dy / l * 0.5 + 0.5) * 255; img.data[i + 2] = (1 / l * 0.5 + 0.5) * 255; img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

// Long soft reflections of the lit far bank: v = 1 is the far bank, streaks fade toward the viewer.
function reflectionTexture(seed, warm) {
  const w = 1024, h = 256, c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  g.fillStyle = '#000'; g.fillRect(0, 0, w, h);
  const rnd = mulberry(seed);
  const band = g.createLinearGradient(0, 0, 0, h);
  band.addColorStop(0, 'rgba(255,190,130,0.16)'); band.addColorStop(0.35, 'rgba(255,170,120,0.05)'); band.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = band; g.fillRect(0, 0, w, h);
  g.filter = 'blur(2px)';
  for (let i = 0; i < 26; i++) {
    const x = 30 + rnd() * (w - 60), sw = 5 + rnd() * 9, len = h * (0.4 + rnd() * 0.5), a = 0.14 + rnd() * 0.26;
    const col = rnd() < warm ? [255, 200 + (rnd() * 25 | 0), 140 + (rnd() * 40 | 0)] : [184, 198, 255];
    const gr = g.createLinearGradient(0, 0, 0, len);
    gr.addColorStop(0, `rgba(${col},${a})`); gr.addColorStop(0.5, `rgba(${col},${a * 0.4})`); gr.addColorStop(1, `rgba(${col},0)`);
    g.fillStyle = gr;
    for (let y = 0; y < len; y += 5) { const k = y / len; if (rnd() < k * 0.5) continue; const ww = sw * (0.7 + rnd() * 0.5 + k * 0.7); g.fillRect(x + (rnd() - 0.5) * (1.5 + k * 6) - ww / 2, y, ww, 2.5); }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

// ---------- models ----------
const MODEL_URL = new URL('./assets/models/city.glb', import.meta.url).href;
// polish round 3 (WS2): the far bank's hero buildings, Kenney City Kit (Commercial, Suburban) models baked the same way
const FAR_URL = new URL('./assets/p8-2/far.glb', import.meta.url).href;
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

// A pitched roof over a unit footprint (x, z in -0.5..0.5, eaves at y 0, ridge along x at y 1): hipped (the ends slope
// in) or gabled (vertical ends, a little darker). Flat facets, vertex colours 1 on the slopes so instance colours tint it.
function roofGeometry(hip) {
  const k = hip ? 0.3 : 0, A = [-0.5, 0, -0.5], B = [0.5, 0, -0.5], C = [0.5, 0, 0.5], D = [-0.5, 0, 0.5], R1 = [-0.5 + k, 1, 0], R2 = [0.5 - k, 1, 0];
  const faces = [[[D, C, R2], 1], [[D, R2, R1], 1], [[B, A, R1], 0.9], [[B, R1, R2], 0.9], [[A, D, R1], hip ? 0.95 : 0.8], [[C, B, R2], hip ? 0.95 : 0.8]];
  const pos = [], col = [];
  for (const [tri, sh] of faces) for (const v of tri) { pos.push(...v); col.push(sh, sh, sh); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}

// ---------- rounded stylised trees (art bible: two or three overlapping soft blobs, gradient shaded) ----------
const BLOB = new THREE.SphereGeometry(1, 7, 4), BLOB_LO = new THREE.SphereGeometry(1, 5, 4); // finishing pass: the far crowns 5 x 4; round 9: 7 x 5 (was 10 x 7), p8: 7 x 4: trees are the town's biggest triangle bill
const TREES = {
  round: [['foliage', [0, 0.6, 0, 0.31, 0.27], [0.13, 0.76, -0.05, 0.22, 0.2], [-0.13, 0.71, 0.09, 0.2, 0.18]]],
  cone: [['foliage3', [0, 0.5, 0, 0.27, 0.19], [0, 0.71, 0, 0.2, 0.16], [0, 0.88, 0, 0.12, 0.12]]],
  far: [['farLeaf', [0, 0.55, 0, 0.33, 0.3], [0.1, 0.78, -0.05, 0.22, 0.2]]],
  bush: [['foliage2', [0, 0.12, 0, 0.24, 0.16], [0.13, 0.1, 0.07, 0.16, 0.12], [-0.1, 0.09, -0.08, 0.14, 0.1]]],
};
function treeGeometry(kind) {
  const [[role, ...blobs]] = TREES[kind], parts = [];
  if (kind !== 'bush') parts.push([CYL6, TM(0, 0.22, 0, 0.042, 0.44, 0.042), 'trunk']); // open: the crown hides its top
  for (const [x, y, z, r, h] of blobs) parts.push([kind === 'far' ? BLOB_LO : BLOB, TM(x, y, z, r, h, r), role]);
  const g = mergeParts(parts), p = g.attributes.position, n = g.attributes.normal, sh = new Float32Array(p.count), top = Math.max(...blobs.map((b) => b[1] + b[4]));
  const trunkN = kind === 'bush' ? 0 : g.userData.ranges[0].count;
  // darker underneath, a lighter crown, and a soft lift on the side that faces up
  for (let i = 0; i < p.count; i++) sh[i] = i < trunkN ? 1 : 0.7 + 0.32 * smooth(top * 0.3, top, p.getY(i)) + 0.12 * Math.max(0, n.getY(i));
  g.userData.shade = sh;
  paintRoles(g);
  return g;
}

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
    this.bridgeX = this.ring.x0; // the west side of the ring road carries on over the river
    const R = this.ring, out = this.RW + this.WALK;
    this.river = { near: R.z0 - this.RW - 0.95, far: R.z0 - this.RW - 0.95 - 5.1 };
    this.street = []; // static street parts, merged into one mesh in buildStreets()
    this.lampAt = [];
    this.treeAt = [];
    this.bushAt = [];
    this.clear = { x0: R.x0 - out - 0.3, x1: R.x1 + out + 0.3, z0: this.river.near, z1: R.z1 + out + 0.3 };
    this.buildSky();
    this.buildGround();
    this.buildParks();
    this.buildRiver();
    this.layoutFar();
    this.layoutNear();
    this.buildStreets();
    this.buildSkyline();
    this.buildFarGround();
    this.buildNearGround();
    this.buildCabs();
    this.buildLife();
    // bounds for every static instanced set (from its matrices), so the frustum culls them; moving ones opt out
    this.group.traverse((o) => { if (o.isInstancedMesh && o.frustumCulled) o.computeBoundingSphere(); });
    this.view = 'block';
    this.cullF = new THREE.Vector2(0, -1);
    loadModels().then((m) => { if (m) this.useModels(m); });
    loadModels(FAR_URL).then((m) => { if (m) this.useFarHeroes(m); });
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
    this.skyline = new Skyline(this.scene, { radius: BACKDROP, height: 40, haze: U.uFootC, heading: U.uHazeF, foot: U.uFootD });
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

  // Street-level ground out to the horizon: smooth asphalt with a soft large-scale variation, hazed with distance so
  // it melts into the sky colour at every camera angle.
  buildGround() {
    this.noise = softNoiseTexture(5);
    this.groundMat = lam({ map: this.noise });
    const tex = this.noise.clone();
    tex.repeat.set(26, 26);
    tex.needsUpdate = true;
    this.groundMat.map = tex;
    const g = new THREE.Mesh(new THREE.CircleGeometry(170, 72).rotateX(-Math.PI / 2), this.groundMat);
    g.position.set(this.centre.x, -0.014, this.centre.y);
    g.receiveShadow = true;
    this.group.add(g);
    this.groundMesh = g;
    // the scene's own flat ground plane (scene3d.js) lies just under this one and is fully covered by it: hide it
    // (see setTheme, which runs after scene3d has finished building) so the street is not shaded twice per pixel
    this.hideUnderlay = () => { for (const o of this.scene.children) if (o.isMesh && o !== g && o.rotation.x !== 0 && Math.abs(o.position.y + 0.02) < 0.005 && o.geometry && (o.geometry.parameters?.radius >= 30 || o.geometry.parameters?.width >= 100)) o.visible = false; };
  }

  // True when (x, z) lies on a truck road (with a margin): nothing is planted there.
  onRoad(x, z, margin = 1) { return this.roads.some((r) => x > r.xa - 0.2 && x < r.xb + margin && Math.abs(z - r.z) < margin); }

  // A raised sidewalk: a lighter rounded curb slab with the paving inset on top (w along x, d along z).
  walk(parts, cx, cz, w, d, r = 0.3) {
    parts.push([slab(w, d, 0.045, r, 0.02, 3, 2), TM(cx, -0.03, cz), 'curb'], [slab(w - 0.09, d - 0.09, 0.045, Math.max(0.05, r - 0.045), 0.012, 3, 1), TM(cx, -0.026, cz), 'sidewalk']);
  }

  // The bands of houses inside the ring, east of the factories, between the truck roads: x from ex0 to ex1, z edges in
  // pairs (each band is a raised pavement round a lawn, buildStreets, with its houses in buildSkyline).
  infill() {
    const R = this.ring;
    return { ex0: this.b.x1 + 1.3, ex1: R.x1 - 0.75 - 0.4, edges: [R.z0 + 0.6 + 0.4, ...this.roads.map((r) => r.z).sort((a, b) => a - b).flatMap((z) => [z - 1.3, z + 1.3]), R.z1 - 0.6 - 0.4] };
  }

  buildStreets() {
    const ring = this.ring, o = new THREE.Object3D(), parts = this.street, RW = this.RW, WK = this.WALK, rnd = mulberry(314);
    // raised sidewalks with soft rounded curbs right around each factory, and the truck roads laid over them
    for (const l of this.lots) this.walk(parts, (l.x0 + l.x1) / 2, (l.z0 + l.z1) / 2, l.x1 - l.x0 + 1.4, l.z1 - l.z0 + 1.4, 0.45);
    for (const r of this.roads) parts.push([slab(r.xb - r.xa, 1.5, 0.02, 0.3, 0.008, 3, 1), TM((r.xa + r.xb) / 2, -0.008, r.z), 'road']);
    {
      const { ex0, ex1, edges } = this.infill();
      for (let k = 0; k < edges.length; k += 2) {
        const za = edges[k], zb = edges[k + 1], cx = (ex0 + ex1) / 2, cz = (za + zb) / 2, w = ex1 - ex0 + 0.3, d = zb - za + 0.3;
        if (d < 1) continue;
        this.walk(parts, cx, cz, w, d, 0.35);
        parts.push([slab(w - 0.7, d - 0.7, 0.05, 0.25, 0.012, 3, 1), TM(cx, -0.018, cz), 'grass']);
      }
    }
    // the outer sidewalks along the far side of the ring road (west, south and east; the north side is the promenade)
    const ox0 = ring.x0 - RW - WK / 2, ox1 = ring.x1 + RW + WK / 2, oz1 = ring.z1 + RW + WK / 2, nz = this.river.near;
    this.walk(parts, ox0, (nz + ring.z1 + RW + WK) / 2, WK, ring.z1 + RW + WK - nz, 0.2);
    this.walk(parts, (ring.x0 + ring.x1) / 2, oz1, ring.x1 - ring.x0 + 2 * RW, WK, 0.2);
    this.walk(parts, ox1, (nz + ring.z1 + RW + WK) / 2, WK, ring.z1 + RW + WK - nz, 0.2);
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
    this.poles = new THREE.InstancedMesh(lampG, this.vcMat, lit.length);
    // warm pools of light on the paving (additive cookies), each a little different in size and strength.
    // Polish round 3: calm lamps. Each pool is an ellipse along its street (lamp entry [6]: 1 = the street runs
    // along z), at most about 1.5 m long and 0.85 m across, and faint (opacity 0.05: the pool's peak stays within
    // about 1.25 x the street round it); the lantern heads are small self-lit dots under the bloom knee (lampParts).
    // Finishing pass: the pools MULTIPLY the ground (dst x (1 + src), premultiplied by the cookie's alpha) instead of
    // adding light, so a pool is at most about 1.4x the paving under it in linear light (about 1.15x on screen) on
    // dark asphalt and cream pavement alike; an additive pool read as a bright orange disc on the dark road.
    this.cookieMat = footFade(new THREE.MeshBasicMaterial({ map: cookieTexture(true), color: new THREE.Color(0.8, 0.8, 0.8), transparent: true, premultipliedAlpha: true, depthWrite: false, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.DstColorFactor, blendDst: THREE.OneFactor, fog: false, toneMapped: false }));
    this.glows = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), this.cookieMat, lit.length);
    this.glows.renderOrder = 1;
    const pool = new THREE.Color('#ffc98a');
    lit.forEach(([x, z, gy, py = gy, noPool, k = 1, dir = 0], i) => {
      o.position.set(x, gy, z); o.scale.setScalar(1); o.rotation.set(0, 0, 0); o.updateMatrix(); this.poles.setMatrixAt(i, o.matrix);
      this.poles.setColorAt(i, tmpC.setScalar(k < 1 ? 0.62 : 1));
      const s = noPool ? 1e-4 : (0.82 + rnd() * 0.18) * (k < 1 ? 0.75 : 1);
      o.position.set(x + (rnd() - 0.5) * 0.08, py + 0.006, z + (rnd() - 0.5) * 0.08); o.scale.set(s * 1.5, 1, s * 0.85); o.rotation.set(0, (dir ? Math.PI / 2 : 0) + (rnd() - 0.5) * 0.12, 0); o.updateMatrix(); this.glows.setMatrixAt(i, o.matrix);
      this.glows.setColorAt(i, tmpC.copy(pool).multiplyScalar((0.7 + rnd() * 0.4) * (k < 1 ? 0.8 : 1)));
    });
    this.group.add(this.poles, this.glows);
    // street trees in round planters, benches, a bus shelter, bollards and hydrants: sparse, all in the street mesh
    const busy = [[ring.x0 + 7.4, oz1], [ox0, ring.z0 + 9.7]];
    const planter = (x, z, s = 1) => { if (lit.some((l) => Math.hypot(l[0] - x, l[1] - z) < 0.7) || busy.some((b) => Math.hypot(b[0] - x, b[1] - z) < 0.9) || this.onRoad(x, z, 0.9)) return; parts.push([CYL8, TM(x, 0.06, z, 0.17, 0.12, 0.17), 'planter'], [CYL8, TM(x, 0.12, z, 0.14, 0.012, 0.14), 'soil']); this.treeAt.push([x, 0.12, z, 0.75 * s, rnd(), rnd()]); };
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
    const D = (x, z, sx, sz, y = -0.008) => marks.push([x, z, sx, sz, y, 'lane']);
    const near = (v, list, d) => list.some((a) => Math.abs(v - a) < d);
    const xJ = [ring.x0, ring.x1, ...this.streets.map((s) => s.x)], zJ = [ring.z0, ring.z1];
    for (let x = ring.x0 + 1.3; x < ring.x1 - 1.2; x += 0.9) if (!near(x, xJ, 1.6)) { D(x, ring.z0, 0.36, 0.05); D(x, ring.z1, 0.36, 0.05); }
    for (let z = ring.z0 + 1.3; z < ring.z1 - 1.2; z += 0.9) { if (!near(z, zJ, 1.6)) D(ring.x0, z, 0.05, 0.36); if (!this.roads.some((r) => Math.abs(z - r.z) < 1.5) && !near(z, zJ, 1.6)) D(ring.x1, z, 0.05, 0.36); }
    for (const s of this.streets) for (let z = ring.z0 + 2.2; z < ring.z1 - 1.8; z += 0.9) if (!this.onRoad(s.x, z, 1.3)) D(s.x, z, 0.05, 0.36);
    for (const r of this.roads) for (let x = r.xa + 0.9; x < r.xb - 1.6; x += 0.85) D(x, r.z, 0.34, 0.05, 0.014);
    // zebras: bars run along the traffic, laid across the road just short of each junction
    const zebraX = (cx, z, half) => { for (let u = -half + 0.09; u <= half - 0.08; u += 0.19) D(cx + u, z, 0.1, 0.5); }; // across a north-south road
    const zebraZ = (x, cz, half) => { for (let u = -half + 0.09; u <= half - 0.08; u += 0.19) D(x, cz + u, 0.5, 0.1); }; // across an east-west road
    for (const zc of [ring.z0, ring.z1]) {
      const s = zc === ring.z0 ? 1 : -1;
      zebraX(ring.x0, zc + s * (RW + 0.45), RW); zebraX(ring.x1, zc + s * (RW + 0.45), RW);
      zebraZ(ring.x0 + RW + 0.45, zc, RW); zebraZ(ring.x1 - RW - 0.45, zc, RW);
      for (const st of this.streets) { zebraX(st.x, zc + s * (RW + 0.45), 1.3); zebraZ(st.x - 1.45 - 0.45, zc, RW); zebraZ(st.x + 1.45 + 0.45, zc, RW); }
    }
    for (const r of this.roads) for (let u = -0.63; u <= 0.64; u += 0.19) D(ring.x1 - RW - 0.45, r.z + u, 0.5, 0.1, 0.014);
    for (let k = 0; k < 9; k++) { const t = (k + 0.5) / 9, x = ring.x0 + 2 + t * (ring.x1 - ring.x0 - 4); if (!near(x, xJ, 1.8)) marks.push([x, k % 2 ? ring.z0 + 0.42 : ring.z1 - 0.42, 0.3, 0.3, -0.0085, 'manhole']); }
    for (const z of [ring.z0 + 6, ring.z1 - 5]) marks.push([ring.x0 + 0.42, z, 0.3, 0.3, -0.0085, 'manhole']);
    this.lineMat = lam({ map: markTexture(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    // the texture has a soft margin: the quad is a little larger than the painted mark
    const dm = new THREE.InstancedMesh(new THREE.PlaneGeometry(1.33, 1.33).rotateX(-Math.PI / 2), this.lineMat, marks.length);
    marks.forEach(([x, z, sx, sz, y, role], i) => { o.position.set(x, y, z); o.rotation.set(0, 0, 0); o.scale.set(sx, 1, sz); o.updateMatrix(); dm.setMatrixAt(i, o.matrix); dm.setColorAt(i, this.roleColor(role)); });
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
    const cut = this.river.far + 0.6, near = [], far = [];
    // (polish round 7: and the quay's rails, bulbs and benches further along than any floor view reaches)
    for (const p of this.street) (p[1].elements[14] < cut || Math.abs(p[1].elements[12]) > LOD_X ? far : near).push(p);
    this.streetMesh = this.vc(near.concat(far));
    this.streetMesh.receiveShadow = true;
    this.streetMesh.userData.nearVerts = near.reduce((n, [g]) => n + (g.index ? g.index.count : g.attributes.position.count), 0);
  }

  // Pocket parks on the empty corners of the block: a mown lawn, soft-edged paths with a cream edge, a fountain,
  // flower beds, benches and planters; trees and bushes are instanced on top (procedural until the models arrive).
  buildParks() {
    if (!this.parks.length) return;
    const parts = [], lawn = [];
    this.parks.forEach((p, pi) => {
      const rnd = mulberry(90 + pi * 7);
      const w = p.x1 - p.x0, d = p.z1 - p.z0, cx = (p.x0 + p.x1) / 2, cz = (p.z0 + p.z1) / 2;
      this.walk(parts, cx, cz, w, d, 0.4);
      lawn.push([cx, cz, w - 0.34, d - 0.34]);
      // paths with a soft cream edge between grass and paving
      parts.push([slab(w - 0.3, 0.86, 0.05, 0.4, 0.02, 4, 1), TM(cx, -0.002, cz), 'pathEdge'], [slab(0.82, d - 0.3, 0.05, 0.4, 0.02, 4, 1), TM(cx, -0.002, cz), 'pathEdge']);
      parts.push([slab(w - 0.42, 0.72, 0.05, 0.34, 0.02, 4, 1), TM(cx, 0.002, cz), 'path'], [slab(0.68, d - 0.42, 0.05, 0.34, 0.02, 4, 1), TM(cx, 0.002, cz), 'path']);
      // the fountain where the paths cross: paved round, stone rim, pale water that catches the light, a basin
      parts.push([CYL, TM(cx, 0.03, cz, 1.32, 0.05, 1.32), 'path'], [CYL, TM(cx, 0.06, cz, 0.98, 0.06, 0.98), 'stoneLt']);
      parts.push([new THREE.TorusGeometry(0.92, 0.07, 6, 28), TM(cx, 0.1, cz, 1, 1, 1, 0, Math.PI / 2), 'stoneLt'], [CYL, TM(cx, 0.095, cz, 0.88, 0.02, 0.88), 'fountain', 0.45]);
      parts.push([CYL, TM(cx, 0.17, cz, 0.08, 0.16, 0.08), 'stoneLt'], [DOME, TM(cx, 0.26, cz, 0.3, 0.07, 0.3, 0, Math.PI), 'stoneLt'], [CYL, TM(cx, 0.262, cz, 0.26, 0.012, 0.26), 'fountain', 0.6]);
      parts.push([CYL, TM(cx, 0.32, cz, 0.04, 0.12, 0.04), 'stoneLt'], [BALL, TM(cx, 0.42, cz, 0.05, 0.09, 0.05), 'fountain', 0.9]);
      // four flower beds around the fountain, in the lawn quarters
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
        const fx = cx + sx * 1.55, fz = cz + sz * 1.05;
        parts.push([slab(0.9, 0.5, 0.06, 0.24, 0.02, 4, 1), TM(fx, 0.0, fz), 'stoneLt'], [slab(0.8, 0.4, 0.07, 0.2, 0.03, 4, 1), TM(fx, 0.0, fz), 'soil']);
        for (let k = 0; k < 9; k++) parts.push([BUD, TM(fx + (rnd() - 0.5) * 0.66, 0.08, fz + (rnd() - 0.5) * 0.28, 0.06, 0.045, 0.06), ['flowerA', 'flowerB', 'flowerC'][(k + pi) % 3]]);
      }
      // benches facing the long path, planters at the path ends
      for (const u of [-0.3, 0.3]) for (const s of [-1, 1]) parts.push(...benchParts(cx + u * w, 0.04, cz + s * 0.56, s > 0 ? Math.PI : 0));
      for (const [px, pz] of [[cx - w / 2 + 0.55, cz], [cx + w / 2 - 0.55, cz], [cx, cz - d / 2 + 0.55], [cx, cz + d / 2 - 0.55]]) {
        parts.push([CYL10, TM(px, 0.1, pz, 0.21, 0.16, 0.21), 'planter']);
        this.bushAt.push([px, 0.18, pz, 0.9, rnd()]);
      }
      // p8: one feature per park in a lawn quarter: a bandstand (north park) or a playground (south park)
      const fx = cx + (pi ? -1 : 1) * w * 0.3, fz = cz + (pi ? 1 : -1) * (d / 4 + 0.2);
      if (pi === 0) {
        // the bandstand: a stone plinth with steps, eight slim posts, a scalloped terracotta roof with a cream finial;
        // a warm lamp under the roof at night
        parts.push([CYL8, TM(fx, 0.04, fz, 0.82, 0.08, 0.82), 'path'], [CYL8, TM(fx, 0.12, fz, 0.72, 0.1, 0.72), 'stoneLt'], [slab(0.5, 0.3, 0.08, 0.06, 0.01, 2, 1), TM(fx, 0.0, fz + 0.78), 'stoneLt']);
        for (let k = 0; k < 8; k++) { const a = (k / 8) * TAU + TAU / 16; parts.push([CYL6C, TM(fx + Math.cos(a) * 0.6, 0.42, fz + Math.sin(a) * 0.6, 0.025, 0.56, 0.025), 'bandPost']); }
        parts.push([CYL8, TM(fx, 0.71, fz, 0.78, 0.05, 0.78), 'bandTrim'], [new THREE.ConeGeometry(1, 1, 8), TM(fx, 0.95, fz, 0.86, 0.44, 0.86, TAU / 16), 'bandRoof'], [BALL6, TM(fx, 1.2, fz, 0.07, 0.09, 0.07), 'bandTrim']);
        parts.push([CYL8, TM(fx, 0.69, fz, 0.2, 0.02, 0.2), 'lampHead', 1.2]);
        for (const a of [0.7, 2.4, 3.9, 5.5]) parts.push(...benchParts(fx + Math.cos(a) * 1.25, 0.04, fz + Math.sin(a) * 1.25, -a - Math.PI / 2));
      } else {
        // the playground: a soft sand pit, a slide with a ladder, a swing frame, a seesaw and a round climbing dome
        parts.push([slab(2.6, 1.6, 0.05, 0.5, 0.02, 4, 1), TM(fx, -0.004, fz), 'sand']);
        parts.push([BOX, TM(fx - 0.75, 0.3, fz - 0.2, 0.3, 0.04, 0.3), 'playA'], [BOX, TM(fx - 0.75, 0.15, fz - 0.33, 0.3, 0.3, 0.03), 'playB'], [BOX, TM(fx - 0.38, 0.17, fz - 0.2, 0.62, 0.03, 0.22, 0, 0, -0.5), 'playC']);
        for (const e of [-0.13, 0.13]) parts.push([CYL6C, TM(fx - 0.75 + e, 0.16, fz - 0.07, 0.02, 0.32, 0.02), 'iron']);
        for (const e of [-0.45, 0.45]) for (const t of [-0.16, 0.16]) parts.push([CYL6C, TM(fx + 0.45 + e + t * 0.4, 0.26, fz + 0.35, 0.018, 0.56, 0.018, 0, 0, t * 1.4), 'playB']);
        parts.push([CYL6C, TM(fx + 0.45, 0.52, fz + 0.35, 0.02, 1.0, 0.02, 0, 0, Math.PI / 2), 'iron']);
        for (const e of [-0.18, 0.18]) parts.push([BOX, TM(fx + 0.45 + e, 0.18, fz + 0.35, 0.14, 0.025, 0.08), 'playA'], [CYL6C, TM(fx + 0.45 + e, 0.35, fz + 0.35, 0.006, 0.34, 0.006), 'iron']);
        parts.push([BOX, TM(fx + 0.55, 0.12, fz - 0.35, 0.8, 0.03, 0.08, 0, 0, 0.18), 'playC'], [CYL6C, TM(fx + 0.55, 0.06, fz - 0.35, 0.05, 0.12, 0.05), 'iron']);
        parts.push([DOME8, TM(fx - 0.2, 0.0, fz + 0.4, 0.32, 0.3, 0.32), 'playB']);
        for (const a of [1.2, 4.3]) parts.push(...benchParts(fx + Math.cos(a) * 1.55, 0.04, fz + Math.sin(a) * 1.1, -a - Math.PI / 2));
      }
      // trees in clumps (p8: five clumps of three to five, was a scatter of 16), kept off the paths, the fountain,
      // the flower beds and the feature
      let n = 0;
      for (let c = 0; c < 40 && n < 21; c++) {
        const ux = p.x0 + 0.8 + rnd() * (w - 1.6), uz = p.z0 + 0.8 + rnd() * (d - 1.6), want = 3 + ((rnd() * 3) | 0);
        for (let k = 0, got = 0; k < 30 && got < want && n < 21; k++) {
          const x = ux + (rnd() - 0.5) * 1.6, z = uz + (rnd() - 0.5) * 1.3, s = 0.95 + rnd() * 0.5;
          if (x < p.x0 + 0.5 || x > p.x1 - 0.5 || z < p.z0 + 0.5 || z > p.z1 - 0.5) continue;
          if (Math.abs(z - cz) < 0.95 || Math.abs(x - cx) < 0.85 || Math.hypot(x - cx, z - cz) < 2.3 || Math.hypot(x - fx, z - fz) < 1.45) continue;
          if (this.treeAt.some((t) => Math.hypot(t[0] - x, t[2] - z) < 0.78)) continue;
          this.treeAt.push([x, 0.04, z, s, rnd(), rnd()]);
          n++; got++;
        }
      }
      // bushes along the lawn edges
      for (let k = 0; k < 12; k++) {
        const side = k % 4, t = 0.08 + rnd() * 0.84;
        const x = side < 2 ? p.x0 + 0.35 + t * (w - 0.7) : side === 2 ? p.x0 + 0.35 : p.x1 - 0.35;
        const z = side === 0 ? p.z0 + 0.35 : side === 1 ? p.z1 - 0.35 : p.z0 + 0.35 + t * (d - 0.7);
        if (Math.abs(x - cx) < 0.7 || Math.abs(z - cz) < 0.7 || Math.hypot(x - fx, z - fz) < 1.5) continue;
        this.bushAt.push([x, 0.04, z, 0.8 + rnd() * 0.5, rnd()]);
      }
    });
    this.parkMesh = this.vc(parts);
    this.parkMesh.receiveShadow = true;
    // the lawns: one mesh with world-space UVs for the soft mown stripes
    const lg = [];
    for (const [cx, cz, w, d] of lawn) { const g = slab(w, d, 0.05, 0.3, 0.02, 4, 1).clone(); g.translate(cx, -0.008, cz); lg.push(g); }
    let n = 0;
    for (const g of lg) n += g.attributes.position.count;
    const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), uv = new Float32Array(n * 2);
    let o = 0;
    for (const g of lg) { const c = g.attributes.position.count; pos.set(g.attributes.position.array, o * 3); nor.set(g.attributes.normal.array, o * 3); for (let i = 0; i < c; i++) { uv[(o + i) * 2] = pos[(o + i) * 3] / 2.6; uv[(o + i) * 2 + 1] = pos[(o + i) * 3 + 2] / 2.6; } o += c; g.dispose(); }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    this.lawnMat = lam({ map: lawnTexture(), color: P('grass') }, { park: true });
    // polish round 5 (WS3): where the park's lamps, fountain and bandstand light the lawn at night (uParkP)
    const pools = [];
    this.parks.forEach((p, pi) => {
      const w = p.x1 - p.x0, d = p.z1 - p.z0, cx = (p.x0 + p.x1) / 2, cz = (p.z0 + p.z1) / 2;
      pools.push([cx, cz, 2.6, 0.75]); // the lit fountain
      for (const [u, v] of PARK_LAMPS) pools.push([p.x0 + w * u, p.z0 + d * v, 2.0, 0.6]);
      pools.push([cx + (pi ? -1 : 1) * w * 0.3, cz + (pi ? 1 : -1) * (d / 4 + 0.2), 2.2, pi ? 0.4 : 0.7]); // bandstand / playground
    });
    pools.slice(0, PARK_N).forEach(([x, z, r, k], i) => U.uParkP.value[i].set(x, z, r, k));
    this.lawn = new THREE.Mesh(geo, this.lawnMat);
    this.lawn.receiveShadow = true;
    this.group.add(this.lawn);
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
    let prev = { tint: -1, roof: -1 };
    const other = (n, not) => { let k = (rnd() * n) | 0; if (k === not) k = (k + 1 + ((rnd() * (n - 1)) | 0)) % n; return k; };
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
        for (let x = cx - 33.4, k = 0; x < cx + 34; x += 8.4 + rnd() * 2.6, k++) P.ponds.push([x, P.walk(x) + (k % 2 ? 1.45 : -1.05), 1.15 + rnd() * 0.45, 0.42 + rnd() * 0.12]);
        const inPond = (x, z, m) => P.ponds.some(([px, pz, a, b]) => ((x - px) / (a + m)) ** 2 + ((z - pz) / (b + m)) ** 2 < 1);
        for (let x = cx - 34; x < cx + 34; x += 1.5 + rnd() * 1.6) { const z = P.walk(x) + (rnd() < 0.5 ? -0.42 : 0.42); if (!inPond(x, z, 0.35)) P.beds.push([x, z, 0.26 + rnd() * 0.2, (rnd() * 3) | 0]); }
        // polish round 7: a second walk through the garden's southern half, with its own tree clumps, beds and lamps: an
        // orbit or a pan looked down on 5 m of bare lawn there
        P.walk2 = (x) => P.z0 + 5.5 + 0.8 * Math.sin((x - cx) * 0.31 + 2.1) + 0.25 * Math.sin((x - cx) * 0.83);
        const r2 = mulberry(5151);
        for (let x = cx - 60; x < cx + 60; x += 2.2 + r2() * 1.9) {
          const side = r2() < 0.5 ? -1 : 1, n = 2 + ((r2() * 3) | 0), zc = P.walk2(x) + side * (0.95 + r2() * 0.55);
          for (let i = 0; i < n; i++) { const tx = x + (r2() - 0.5) * 1.5, tz = zc + (r2() - 0.5) * 0.9; if (Math.abs(tz - P.walk2(tx)) > 0.5 && tz < P.z1 - 0.3 && Math.abs(tz - P.walk(tx)) > 0.6 && !inPond(tx, tz, 0.4) && hz(tx, tz) < 0.97) this.farTreeAtNear.push([tx, 0.004, tz, 0.75 + r2() * 0.55, r2(), r2()]); }
          if (r2() < 0.6) P.beds.push([x + 1.1, P.walk2(x + 1.1) - side * 0.42, 0.26 + r2() * 0.22, (r2() * 3) | 0]);
        }
        for (let x = cx - 58, k = 0; x < cx + 58; x += 4.4, k++) N.pools.push([x, P.walk2(x) + (k % 2 ? 0.3 : -0.3), 1.6]);
        for (let x = cx - 33, k = 0; x < cx + 33; x += 3.7, k++) N.pools.push([x, P.walk(x) + (k % 2 ? 0.3 : -0.3), 1.7]);
        for (let x = cx - 31; x < cx + 31; x += 1.3 + rnd() * 1.2) {
          const back = rnd() < 0.62, n = 2 + ((rnd() * 3) | 0), zc = back ? P.z0 + 0.45 + rnd() * 0.75 : P.walk(x) + 0.8 + rnd() * 1.3;
          for (let i = 0; i < n; i++) {
            const tx = x + (rnd() - 0.5) * 1.5, tz = zc + (rnd() - 0.5) * (back ? 0.3 : 1.0);
            if (tz < P.z0 + 0.3 || Math.abs(tz - P.walk(tx)) < 0.55 || inPond(tx, tz, 0.35)) continue;
            (Math.abs(x - cx) < 24 && rnd() < 0.4 ? this.treeAt : this.farTreeAtNear).push([tx, 0.004, tz, 0.75 + rnd() * 0.5, rnd(), rnd()]);
          }
        }
        return;
      }
      const D = 1.25 + rnd() * 0.12;
      const zc = zFront - face * (0.6 + D / 2), zBack = zc - face * (D / 2 + 0.5), zHedge = zFront - face * 0.1;
      N.rows.push({ zFront, face, near });
      for (const [xa, xb] of spans(Math.min(zc - D / 2, zFront), Math.max(zc + D / 2, zFront))) {
        let x = xa + rnd() * 0.3;
        while (x < xb - 1.5) {
          if (hz(x, zc) > 0.97) { x += 2; continue; }
          if (rnd() < (near ? 0.09 : 0.06)) { // a garden gap with a tree
            const gw = 1.1 + rnd() * 0.7;
            (near ? this.treeAt : this.farTreeAtNear).push([x + gw / 2, 0.004, zc + (rnd() - 0.5) * 0.5, 0.85 + rnd() * 0.3, rnd(), rnd()]);
            x += gw; continue;
          }
          let w = 2.0 + rnd() * 2.6;
          if (xb - (x + w) < 1.6) w = xb - x;
          if (w < 1.3) break;
          const u = rnd(), h = u < 0.2 ? 0.66 + rnd() * 0.1 : u < 0.9 ? 1.0 + rnd() * 0.14 : 1.38 + rnd() * 0.08; // bungalows, two storeys, three
          const tint = other(6, prev.tint), roofC = other(5, prev.roof), set = rnd() * 0.12;
          prev = { tint, roof: roofC };
          const s = { x: x + w / 2, z: zc - face * set, w: w - 0.04, d: D, h, face, tint, roofC, roof: rnd() < 0.3 ? 'hip' : 'gable', chimney: rnd() < (near ? 0.45 : 0.16) ? (rnd() < 0.5 ? -1 : 1) : 0, near, r: rnd() };
          N.slots.push(s);
          if (near) {
            // a clipped hedge along the front lawn, gapped for the garden gate, and now and then a tree out back
            const g = x + w * (0.25 + rnd() * 0.5);
            for (const [a, b] of [[x + 0.08, g - 0.16], [g + 0.16, x + w - 0.08]]) if (b - a > 0.25) N.hedges.push([(a + b) / 2, zHedge, b - a]);
            if (rnd() < 0.3) this.treeAt.push([x + w * (0.2 + rnd() * 0.6), 0.004, zBack, 0.8 + rnd() * 0.3, rnd(), rnd()]);
          } else if (rnd() < 0.07) this.farTreeAtNear.push([x + w * (0.2 + rnd() * 0.6), 0.004, zBack, 0.8 + rnd() * 0.35, rnd(), rnd()]);
          x += w + (rnd() < 0.55 ? 0 : 0.12 + rnd() * 0.3);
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

  // The near bank's ground (polish round 2): one painted texture on three quads round the block (west, east, south;
  // the block's own streets and parks stay as they are), repainted per theme: streets, pavements with a lighter curb,
  // front lawns and back gardens; at night an emissive layer with the painted lamp pools.
  buildNearGround() {
    const N = this.nearTown, C = this.clear, W = N.x1 - N.x0, D = N.z1 - N.z0;
    const mk = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
    const Wt = 2560, Ht = Math.round((Wt * D) / W / 8) * 8;
    this.nearCanvas = [mk(Wt, Ht), mk(Wt / 2, Ht / 2)];
    const tex = (c) => { const t = canvasTex(c, false); t.anisotropy = 8; return t; };
    this.nearGroundMat = lam({ map: tex(this.nearCanvas[0]), emissiveMap: tex(this.nearCanvas[1]), emissive: '#ffffff', emissiveIntensity: 1 });
    const pos = [], uv = [];
    const quad = (x0, x1, z0, z1) => {
      for (const [x, z] of [[x0, z0], [x0, z1], [x1, z1], [x0, z0], [x1, z1], [x1, z0]]) { pos.push(x, 0, z); uv.push((x - N.x0) / W, 1 - (z - N.z0) / D); }
    };
    quad(N.x0, C.x0, N.z0, C.z1); quad(C.x1, N.x1, N.z0, C.z1); quad(N.x0, N.x1, C.z1, N.z1);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
    const m = new THREE.Mesh(g, this.nearGroundMat);
    m.position.y = 0.004;
    m.receiveShadow = true;
    this.group.add(m);
    this.nearGround = m;
    this.paintNear();
  }
  paintNear() {
    const N = this.nearTown, [cc, ec] = this.nearCanvas, T = PAL[THEME], night = THEME === 'night', rnd = mulberry(6060);
    const g = cc.getContext('2d'), e = ec.getContext('2d');
    for (const [c, cv] of [[g, cc], [e, ec]]) { const sx = cv.width / (N.x1 - N.x0), sz = cv.height / (N.z1 - N.z0); c.setTransform(sx, 0, 0, sz, -N.x0 * sx, -N.z0 * sz); }
    const rr = (c, x, z, w, d, r) => { c.beginPath(); c.roundRect(x, z, w, d, r); };
    // the plots: back gardens everywhere, then each row's front lawn strip; streets and pavements over them
    g.fillStyle = T.yard; g.fillRect(N.x0, N.z0, N.x1 - N.x0, N.z1 - N.z0);
    g.fillStyle = T.lawnF;
    for (const r of N.rows) { const za = r.face > 0 ? r.zFront - 0.62 : r.zFront; g.fillRect(N.x0, za, N.x1 - N.x0, 0.62); }
    // polish round 4: the linear park south of the lane, a mown lawn with a gravel walk down its middle
    // garden fences between the back gardens: soft darker lines every few metres
    g.globalAlpha = 0.25; g.fillStyle = '#000';
    for (const r of N.rows) for (let x = N.x0 + rnd() * 2; x < N.x1; x += 1.4 + rnd() * 1.6) { const zb = r.zFront - r.face * 2.9; g.fillRect(x, Math.min(zb, zb + r.face * 1.0), 0.04, 1.0); }
    g.globalAlpha = 1;
    // soft contact shade round every house's footprint
    g.fillStyle = '#000';
    for (const s of N.slots) for (const [e, a] of [[0.22, 0.12], [0.1, 0.2]]) { g.globalAlpha = a; rr(g, s.x - s.w / 2 - e, s.z - s.d / 2 - e, s.w + 2 * e, s.d + 2 * e, e); g.fill(); }
    g.globalAlpha = 1;
    const street = (x0, z0, w, d) => {
      g.fillStyle = T.nearCurb; g.fillRect(x0, z0, w, d);
      const v = w > d; // runs along x
      g.fillStyle = T.nearWalk; if (v) g.fillRect(x0, z0 + 0.06, w, d - 0.12); else g.fillRect(x0 + 0.06, z0, w - 0.12, d);
      g.fillStyle = T.nearCurb; if (v) g.fillRect(x0, z0 + 0.47, w, d - 0.94); else g.fillRect(x0 + 0.47, z0, w - 0.94, d);
      g.fillStyle = T.nearRoad; if (v) g.fillRect(x0, z0 + 0.52, w, d - 1.04); else g.fillRect(x0 + 0.52, z0, w - 1.04, d);
    };
    for (const s of N.streets) street(N.x0, s.z - 1.2, N.x1 - N.x0, 2.4);
    for (const x of N.cross) street(x - 1.2, N.z0, 2.4, N.z1 - N.z0);
    // junction squares: asphalt straight through
    g.fillStyle = T.nearRoad;
    for (const s of N.streets) for (const x of N.cross) g.fillRect(x - 0.7, s.z - 0.7, 1.4, 1.4);
    for (const [a, b, za, zb] of N.verge) { g.fillStyle = T.nearCurb; g.fillRect(a - 0.02, za, b - a + 0.04, zb - za); g.fillStyle = T.grass; g.fillRect(a + 0.05, za, b - a - 0.1, zb - za); }
    if (N.park) this.paintNearPark(g, T);
    // soft centre dashes on the lane only, and a little tone variation over everything
    g.fillStyle = T.lane; g.globalAlpha = 0.3;
    for (let x = N.x0; x < N.x1; x += 0.9) g.fillRect(x, N.laneZ - 0.02, 0.32, 0.04);
    g.globalAlpha = 1;
    softTone(g, N, rnd, 260);
    // night: warm lamp pools with a small bright core
    e.save(); e.setTransform(1, 0, 0, 1, 0, 0); e.fillStyle = '#000'; e.fillRect(0, 0, ec.width, ec.height); e.restore();
    if (night) {
      e.globalCompositeOperation = 'lighter';
      const [pr, pg, pb] = T.farPool, [cr, cg, cb] = T.farCore;
      // polish round 3: calm pools, an ellipse along the street (east-west streets; the cross streets' pools turn), a
      // small dim core where the lamp stands
      for (const [x, z, k, along = 0] of N.pools) {
        e.save(); e.translate(x, z); if (along) e.rotate(Math.PI / 2); e.scale(1, 0.55);
        const r = 0.75 * k, gr = e.createRadialGradient(0, 0, 0, 0, 0, r);
        gr.addColorStop(0, `rgba(${pr},${pg},${pb},${0.22 * k})`); gr.addColorStop(0.45, `rgba(${pr},${pg},${pb},${0.1 * k})`); gr.addColorStop(1, `rgba(${pr},${pg},${pb},0)`);
        e.fillStyle = gr; e.fillRect(-r, -r, 2 * r, 2 * r);
        e.restore();
        const c2 = e.createRadialGradient(x, z, 0, x, z, 0.1); c2.addColorStop(0, `rgba(${cr},${cg},${cb},0.45)`); c2.addColorStop(1, `rgba(${cr},${cg},${cb},0)`); e.fillStyle = c2; e.fillRect(x - 0.1, z - 0.1, 0.2, 0.2);
      }
      e.globalCompositeOperation = 'source-over';
    }
    this.nearGroundMat.map.needsUpdate = true;
    this.nearGroundMat.emissiveMap.needsUpdate = true;
    this.nearGroundMat.emissiveIntensity = night ? 0.8 : 0;
  }

  // The garden south of the lane (polish round 6), painted over the cross streets, which end at the lane.
  paintNearPark(g, T) {
    const N = this.nearTown, P = N.park, rnd = mulberry(7070), wide = N.x1 - N.x0;
    g.fillStyle = T.grass; g.fillRect(N.x0, P.z0, wide, P.z1 - P.z0);
    // soft light and dark lawn, never stripes
    for (let i = 0; i < 260; i++) {
      g.globalAlpha = 0.05 + rnd() * 0.05; g.fillStyle = rnd() < 0.5 ? T.hedge : T.grassEdge;
      g.beginPath(); g.ellipse(N.x0 + rnd() * wide, P.z0 + rnd() * (P.z1 - P.z0), 0.8 + rnd() * 1.6, 0.3 + rnd() * 0.5, 0, 0, TAU); g.fill();
    }
    g.globalAlpha = 1;
    g.lineCap = 'round'; g.lineJoin = 'round';
    const line = (w, c) => { g.strokeStyle = c; g.lineWidth = w; g.beginPath(); for (let x = N.x0; x <= N.x1; x += 0.4) g.lineTo(x, P.walk(x)); g.stroke(); for (const x of N.cross) { g.beginPath(); g.moveTo(x, P.z0 - 0.1); g.quadraticCurveTo(x, P.z0 + 0.9, x + 0.5, P.walk(x + 0.5)); g.stroke(); } };
    line(0.56, T.pathEdge); line(0.44, T.path);
    for (const [w, c] of [[0.5, T.pathEdge], [0.38, T.path]]) {
      g.strokeStyle = c; g.lineWidth = w; g.beginPath(); for (let x = N.x0; x <= N.x1; x += 0.4) g.lineTo(x, P.walk2(x)); g.stroke();
      // the two walks meet by easy diagonals, and gates open on the street to the south
      for (const [k, x] of N.cross.entries()) { const q = x + 3.2; g.beginPath(); if (k % 2) { g.moveTo(q, P.walk(q)); g.quadraticCurveTo(q + 1.6, P.walk(q) + 1.4, q + 2.6, P.walk2(q + 2.6)); } else { g.moveTo(x, P.walk2(x)); g.quadraticCurveTo(x + 0.4, P.z1 - 1, x, P.z1); } g.stroke(); }
    }
    for (const [x, z, a, b] of P.ponds) for (const [m, c] of [[0.13, T.stoneLt], [0, T.pond], [-0.12, T.fountain]]) { g.fillStyle = c; g.beginPath(); g.ellipse(x, z + (m < 0 ? 0.04 : 0), a + m, b + m, 0, 0, TAU); g.fill(); }
    for (const [x, z, r, k] of P.beds) {
      g.fillStyle = T.soil; g.beginPath(); g.ellipse(x, z, r + 0.05, r * 0.42 + 0.05, 0, 0, TAU); g.fill();
      for (let i = 0; i < 14; i++) { const t = rnd() * TAU, q = Math.sqrt(rnd()); g.fillStyle = i % 4 ? [T.flowerA, T.flowerB, T.flowerC][k] : T.hedgeTop; g.beginPath(); g.arc(x + Math.cos(t) * r * q, z + Math.sin(t) * r * 0.42 * q, 0.05, 0, TAU); g.fill(); }
    }
  }

  // The near town's houses (polish round 2): terrace segments, chimneys and hedges in one instanced set of the soft
  // prism ('blocks' windows, 'homes' rate), their pitched roofs in a second, parked cars in a third. All three take
  // part in the floor view's cull (cullSet) and cast shadows by day.
  buildNearTown(villas) {
    const N = this.nearTown, rows = [], roles = [], roofRoles = [], pitched = [[], [], []];
    const house = (s) => {
      const tint = `homeTint${s.tint}`, roofR = `roof${s.roofC}`, hip = s.roof === 'hip';
      rows.push([s.x, 0, s.z, s.w, s.h, s.d, 0]); roles.push(tint); roofRoles.push(roofR);
      const along = s.w >= s.d, rh = (along ? s.d : s.w) * (hip ? 0.36 : 0.42);
      pitched[0].push([s.x, s.h - 0.01, s.z, (along ? s.w : s.d) + (hip ? 0.14 : 0.06), rh, (along ? s.d : s.w) + 0.16, along ? 0 : Math.PI / 2]); pitched[1].push(roofR); pitched[2].push(hip ? 1 : 0);
      if (s.chimney) { rows.push([s.x + s.chimney * (s.w / 2 - 0.24), s.h + rh * 0.2, s.z + (s.face || 1) * s.d * 0.14, 0.17, rh * 0.8 + 0.2, 0.17, 0]); roles.push('chim'); roofRoles.push('chim'); }
    };
    for (const s of N.slots) house(s);
    for (const s of villas) house(s);
    for (const [x, z, L] of N.hedges) { rows.push([x, 0, z, L, 0.17, 0.15, 0]); roles.push('hedge'); roofRoles.push('hedgeTop'); }
    this.nearMat = lam({}, { windows: 'blocks', homes: true, range: 'R' });
    const unit = softPrism();
    unit.setAttribute('aRoof', new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, rows.length) * 3), 3));
    this.nearBlocks = this.instanceSet(unit, this.nearMat, rows, roles.map((r) => this.roleColor(r)));
    this.nearBlocks.userData.roofRoles = roofRoles;
    this.paintRoofs(this.nearBlocks);
    this.recolour.push([this.nearBlocks, roles]);
    this.nearRoofMat = lam({ vertexColors: true }, { range: 'R', hip: true });
    // polish round 3: the far bank's pitched roofs ride along (the R and B haze ranges are the same numbers); the
    // floor view's cull drops them with the far bank (applyView)
    if (this.farPitched) for (let i = 0; i < 3; i++) pitched[i].push(...this.farPitched[i]);
    const rg = roofGeometry(false);
    rg.setAttribute('aHip', new THREE.InstancedBufferAttribute(new Float32Array(pitched[2]), 1));
    this.nearRoofs = this.instanceSet(rg, this.nearRoofMat, pitched[0], pitched[1].map((r) => this.roleColor(r)));
    this.recolour.push([this.nearRoofs, pitched[1]]);
    // parked cars: a rounded body, a dark glass cabin with a body-coloured roof, two axles; tinted per car
    const cg = mergeParts([[rbox(0.6, 0.13, 0.27, 0.05), TM(0, 0.095, 0), '#ffffff'], [BOX, TM(-0.04, 0.2, 0, 0.32, 0.1, 0.23), 'cabDark'], [BOX, TM(-0.04, 0.255, 0, 0.3, 0.02, 0.22), '#ffffff'], [CYL6C, TM(0.18, 0.05, 0, 0.055, 0.3, 0.055, 0, Math.PI / 2), 'tire'], [CYL6C, TM(-0.19, 0.05, 0, 0.055, 0.3, 0.055, 0, Math.PI / 2), 'tire']]);
    this.painted.push(cg);
    const carRoles = N.cars.map((c) => (c[3] < 4 ? `carTint${c[3]}` : 'cab'));
    this.parked = this.instanceSet(cg, this.vcMat, N.cars.map(([x, z, ry]) => [x, 0, z, 1, 1, 1, ry]), carRoles.map((r) => this.roleColor(r)));
    this.recolour.push([this.parked, carRoles]);
    for (const m of [this.nearBlocks, this.nearRoofs, this.parked]) { m.castShadow = true; m.receiveShadow = true; }
  }

  // The far bank's ground, one quad with a painted texture (repainted per theme): asphalt streets with soft centre
  // dashes and zebras, pads of paving with a lighter curb, the plazas' paths and lawns; and at night an emissive layer
  // of warm lamp pools with a bright core at each lamp and shop light spilling onto the pavement along the quay.
  buildFarGround() {
    const F = this.far, Wt = 2560, Ht = Math.round((Wt * (F.z1 - F.z0)) / (F.x1 - F.x0) / 8) * 8;
    const mk = (k) => { const c = document.createElement('canvas'); c.width = Wt / k; c.height = Ht / k; return c; };
    this.farCanvas = [mk(1), mk(2)]; // the lamp light at half size
    const tex = (c) => { const t = canvasTex(c, false); t.anisotropy = 8; return t; };
    this.farMat = lam({ map: tex(this.farCanvas[0]), emissiveMap: tex(this.farCanvas[1]), emissive: '#ffffff', emissiveIntensity: 1, fog: false }, { range: 'B' });
    const g = new THREE.Mesh(new THREE.PlaneGeometry(F.x1 - F.x0, F.z1 - F.z0).rotateX(-Math.PI / 2), this.farMat);
    // 1.8 cm over the street ground: far enough apart for the depth buffer at 80 m
    g.position.set((F.x0 + F.x1) / 2, 0.004, (F.z0 + F.z1) / 2);
    this.group.add(g);
    this.farGround = g;
    this.paintFar();
  }
  paintFar() {
    const F = this.far, [cc, ec] = this.farCanvas, T = PAL[THEME], night = THEME === 'night', rnd = mulberry(4711);
    const sx = cc.width / (F.x1 - F.x0), sz = cc.height / (F.z1 - F.z0);
    const g = cc.getContext('2d'), e = ec.getContext('2d');
    g.setTransform(sx, 0, 0, sz, -F.x0 * sx, -F.z0 * sz); // draw in metres (x, z)
    const rr = (c, x, z, w, d, r) => { c.beginPath(); c.roundRect(x, z, w, d, r); };
    g.fillStyle = T.road; g.fillRect(F.x0, F.z0, F.x1 - F.x0, F.z1 - F.z0);
    // the quay garden in the wedge between the straight quay road and the bowed grid: a lawn with a gravel walk
    {
      const q = F.quay, path = new Path2D();
      path.moveTo(q[0][0], F.zr); for (const [x, z] of q) path.lineTo(x, z - 0.05); path.lineTo(q[q.length - 1][0], F.zr); path.closePath();
      g.fillStyle = T.curb; g.fill(path);
      g.save(); g.translate(0, -0.08); g.fillStyle = T.grass; g.fill(path); g.restore();
      g.strokeStyle = T.path; g.lineWidth = 0.26; g.lineCap = 'round'; g.beginPath();
      let on = false;
      for (const [x, z] of q) { const depth = F.zr - z; if (depth > 1.6) { const zz = F.zr - 0.55; if (!on) { g.moveTo(x, zz); on = true; } else g.lineTo(x, zz); } else on = false; }
      g.stroke();
    }
    // lane marks: dashes down the quay road
    g.fillStyle = T.lane; g.globalAlpha = 0.5;
    const qz = F.zr + 0.6;
    for (let x = F.x0; x < F.x1; x += 0.9) if (Math.abs(x - this.bridgeX) > 1.2) g.fillRect(x, qz - 0.025, 0.36, 0.05);
    g.globalAlpha = 1;
    // the lots: each drawn in its own turned frame (curb, pavement ring, then its typology's ground: yards, lawns,
    // paving, a sand court), with a soft contact shade round every building footprint
    const inLot = (L, fn) => { g.save(); g.translate(L.x, L.z); g.rotate(L.ang); fn(); g.restore(); };
    g.save(); g.beginPath(); g.rect(F.x0, F.z0, F.x1 - F.x0, F.zr - 0.06 - F.z0); g.clip(); // the quay road cuts the lots that run into it
    for (const L of F.lots) inLot(L, () => {
      const w = L.w, d = L.d;
      g.fillStyle = T.curb; rr(g, -w / 2, -d / 2, w, d, 0.3); g.fill();
      g.fillStyle = L.paved ? T.path : T.sidewalk; rr(g, -w / 2 + 0.07, -d / 2 + 0.07, w - 0.14, d - 0.14, 0.25); g.fill();
      if (!L.paved) { g.fillStyle = T.yard; rr(g, -w / 2 + 0.36, -d / 2 + 0.36, w - 0.72, d - 0.72, 0.2); g.fill(); }
      for (const [kind, x, z, gw, gd, r = 0.2] of L.ground || []) {
        g.fillStyle = kind === 'lawn' ? T.grass : kind === 'pave' ? T.path : kind === 'sand' ? T.sand : kind === 'stone' ? T.stoneLt : kind === 'water' ? T.fountain : T.yard;
        if (kind === 'disc') { g.fillStyle = T.stoneLt; g.beginPath(); g.arc(x, z, gw, 0, TAU); g.fill(); g.fillStyle = T.fountain; g.beginPath(); g.arc(x, z, gw * 0.72, 0, TAU); g.fill(); continue; }
        if (kind === 'court') { g.strokeStyle = T.pathEdge; g.globalAlpha = 0.55; g.lineWidth = 0.05; g.strokeRect(x - gw / 2, z - gd / 2, gw, gd); g.beginPath(); g.moveTo(x, z - gd / 2); g.lineTo(x, z + gd / 2); g.stroke(); g.globalAlpha = 1; continue; }
        rr(g, x - gw / 2, z - gd / 2, gw, gd, r); g.fill();
        if (kind === 'lawn' && gw * gd > 2) { g.save(); rr(g, x - gw / 2, z - gd / 2, gw, gd, r); g.clip(); g.globalAlpha = 0.08; g.fillStyle = '#fff'; for (let k = -gw / 2; k < gw / 2; k += 0.5) g.fillRect(x + k, z - gd / 2, 0.25, gd); g.restore(); g.globalAlpha = 1; }
      }
      g.fillStyle = '#000';
      for (const [x, z, bw, bd] of L.shade || []) for (const [e2, a] of [[0.16, 0.1], [0.07, 0.16]]) { g.globalAlpha = a; rr(g, x - bw / 2 - e2, z - bd / 2 - e2, bw + 2 * e2, bd + 2 * e2, e2); g.fill(); }
      g.globalAlpha = 1;
    });
    g.restore();
    softTone(g, F, rnd, 160);
    // night light: small lamp pools, each an ellipse along its street (calm: no bright core), and shop light spilling
    // onto the pavement in front of the lit shop fronts
    e.setTransform(1, 0, 0, 1, 0, 0); e.fillStyle = '#000'; e.fillRect(0, 0, ec.width, ec.height);
    e.setTransform(sx / 2, 0, 0, sz / 2, (-F.x0 * sx) / 2, (-F.z0 * sz) / 2);
    if (night) {
      e.globalCompositeOperation = 'lighter';
      const [pr, pg, pb] = T.farPool;
      for (const [x, z, k, , ang] of F.pools) {
        e.save(); e.translate(x, z); e.rotate(ang || 0); e.scale(1, 0.55);
        const r = 0.72 * k, gr = e.createRadialGradient(0, 0, 0, 0, 0, r);
        gr.addColorStop(0, `rgba(${pr},${pg},${pb},${0.3 * k})`); gr.addColorStop(0.45, `rgba(${pr},${pg},${pb},${0.14 * k})`); gr.addColorStop(1, `rgba(${pr},${pg},${pb},0)`);
        e.fillStyle = gr; e.fillRect(-r, -r, 2 * r, 2 * r);
        e.restore();
      }
      for (const L of F.lots) for (const [x, z, w, a] of L.spill || []) {
        e.save(); e.translate(L.x, L.z); e.rotate(L.ang);
        const gr = e.createLinearGradient(0, z, 0, z + 0.45);
        gr.addColorStop(0, `rgba(${pr},${pg},${pb},${a})`); gr.addColorStop(1, `rgba(${pr},${pg},${pb},0)`);
        e.fillStyle = gr; e.fillRect(x - w / 2, z, w, 0.45);
        e.restore();
      }
      e.globalCompositeOperation = 'source-over';
    }
    this.farMat.map.needsUpdate = true;
    this.farMat.emissiveMap.needsUpdate = true;
    this.farMat.emissiveIntensity = night ? 0.88 : 0;
  }

  // The town around the block and the city across the river.
  // Across the river the city is laid out in loose blocks with streets and the odd small plaza between them; it is
  // low on the near bank (2 to 3 storeys) and steps up gently away from the water, so the towers stand far back in the
  // haze. Beside and in front of the block: houses and a few low blocks. Inside the ring, east of the factories, low
  // infill between the truck roads.
  buildSkyline() {
    const R = this.ring, rnd = mulberry(2026), cx = this.centre.x, cz = this.centre.y, clear = this.clear;
    const { near: riverNear, far: riverFar } = this.river;
    this.backZ = riverFar - 19.6;
    const slots = []; // { x, z, w, d, h, kind: 'block' | 'house', tiers, r, rot, roof }
    // a building is one to three rounded prisms [y, w, d, h, ox, oz]: a base, maybe a set-back upper storey, or an L
    // (a long range along the back and a wing coming forward on one side); a soft coping or a pitched roof on top
    const tiersFor = (w, d, h, r, shape = 1) => {
      const t = [];
      if (shape < 0.22 && w > 1.6 && d > 1.4) {
        const side = r < 0.5 ? -1 : 1;
        t.push([0, w, d * 0.52, h, 0, -d * 0.24]);
        t.push([0, w * 0.44, d, h * (0.7 + 0.25 * r), side * w * 0.28, 0]);
      } else if (h > 1.9 && r < 0.75) { const h1 = h * (0.55 + r * 0.15); t.push([0, w, d, h1, 0, 0]); t.push([h1, w * 0.72, d * 0.72, h - h1, (r - 0.4) * w * 0.2, (0.5 - r) * d * 0.15]); }
      else t.push([0, w, d, h, 0, 0]);
      return t;
    };
    // Across the river: the far bank town (polish round 3: a turned, bowed street grid of lots, each one typology,
    // see layoutFar and buildFarTown); behind it only the painted backdrop. One landmark, the town hall with its clock
    // tower, stands on its own lot.
    this.landmarks = [];
    this.plazas = [];
    const farTrees = (this.farTreeAt = []);
    this.buildFarTown(slots, farTrees);
    // polish round 2 (WS3): the flanks and the foreground south of the block are the near town's street grid now
    // (layoutNear, buildNearTown); its trees out of the lane's sight are the far bank's cheap kind
    this.farTreeAt.push(...this.farTreeAtNear);
    // infill inside the ring, east of the factories: low blocks and houses in the bands between the truck roads
    const { ex0, ex1, edges } = this.infill(), villas = [];
    const cols = Math.floor((ex1 - ex0) / 2.3);
    for (let k = 0; k < edges.length; k += 2) {
      const za = edges[k], zb = edges[k + 1], rows = Math.floor((zb - za) / 2.1);
      for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
        if (rnd() < 0.1) continue;
        const cell = (zb - za) / rows, cw = (ex1 - ex0) / cols;
        const w = Math.min(cw - 0.5, 1.4 + rnd() * 0.7), d = Math.min(cell - 0.5, 1.3 + rnd() * 0.6), x = ex0 + (c + 0.5) * cw + (rnd() - 0.5) * 0.2, z = za + (r + 0.5) * cell;
        const rr = rnd();
        // polish round 7: a street of houses with gardens (they were mostly flat-topped blocks standing on the asphalt):
        // the lawns are laid in buildStreets (infillPads), a tree or a bush between the houses here
        if (rnd() < 0.8) this.treeAt.push([x + cw / 2 - 0.08, 0.03, z + (rnd() - 0.5) * cell * 0.7, 0.7 + rnd() * 0.35, rnd(), rnd()]);
        if (rnd() < 0.7) this.bushAt.push([x - w * 0.3, 0.03, z + d / 2 + 0.12, 0.6, rnd()]);
        if (rr < 0.86) villas.push({ x, z, w, d: d * 0.92, h: 0.66 + rnd() * 0.42, face: 1, tint: (rr * 97 | 0) % 6, roofC: (rnd() * 5) | 0, roof: rnd() < 0.6 ? 'hip' : 'gable', chimney: rnd() < 0.5 ? 1 : 0 });
        else { const h = 0.95 + rnd() * 0.9; slots.push({ x, z, w, d, h, kind: 'block', tiers: tiersFor(w, d, h, 1), r: rr, rot: 0 }); }
      }
    }
    this.slots = slots;
    // the blocks: one instanced mesh of a rounded unit prism (tiers, copings and roof units), instance colours for the
    // walls and a per-instance roof colour (aRoof: terracotta, slate, sage, warm grey, plum; gardens green)
    // the far city skips the scene fog (it is measured from the camera, which in the block view stands 120 m off and
    // washed every far roof out by day); its own haze, from the block centre like the backdrop's, does the fading
    this.bldMat = lam({ fog: false }, { windows: 'blocks' });
    const unit = softPrism(); // p8: 38 triangles (was a 60-triangle bevelled slab)
    const rows = [], roles = [], roofRoles = [], pitched = [[], [], []]; // rows, roof roles, hip flags
    // polish round 3: a slot may be turned (s.ry, its lot's turn); every offset below is in the slot's own frame
    for (const s of slots) {
      if (s.kind !== 'block') continue;
      const tint = `bldTint${s.tint ?? Math.floor(s.r * 97) % 6}`, roofR = `roof${s.roofC ?? Math.floor(s.r * 389) % 5}`, last = s.tiers.length - 1;
      const ry = s.ry || 0, c = Math.cos(ry), sn = Math.sin(ry);
      const at = (lx, lz) => [s.x + lx * c + lz * sn, s.z - lx * sn + lz * c];
      const put = (lx, y, lz, w, h, d, role, roofRole, rot = 0) => { const [x, z] = at(lx, lz); rows.push([x, y, z, w, h, d, ry + rot]); roles.push(role); roofRoles.push(roofRole); };
      // shop fronts: a striped canvas awning over the pavement, on the street faces given (p8; p3: corners get two)
      if (s.awning) for (const f of s.awnFaces || [s.face > 0 ? 'S' : 'N']) {
        if (f === 'S' || f === 'N') put(0, 0.29, (f === 'S' ? 1 : -1) * (s.d / 2 + 0.07), s.w * 0.86, 0.05, 0.2, s.awning, s.awning);
        else put((f === 'E' ? 1 : -1) * (s.w / 2 + 0.07), 0.29, 0, 0.2, 0.05, s.d * 0.86, s.awning, s.awning);
      }
      s.tiers.forEach(([y, w, d, h, ox = 0, oz = 0, tt], k) => {
        put(ox, y, oz, w, h, d, tt == null ? (s.tintRole || tint) : typeof tt === 'string' ? tt : `bldTint${tt}`, s.roofRole || roofR);
        if (s.roof && (k === last || s.roofTier)) return; // a pitched roof instead of the coping
        if (s.noCap) return;
        put(ox, y + h - 0.02, oz, w + 0.06, 0.07, d + 0.06, 'bldCap', s.roofRole || roofR); // the soft coping
      });
      const [ty, tw, td, th, tox = 0, toz = 0] = s.roofTier || s.tiers[last], top = ty + th + 0.03;
      if (s.roof) {
        const [tx, tz] = at(tox, toz);
        if (s.roof === 'spire') { pitched[0].push([tx, ty + th - 0.01, tz, tw + 0.08, s.spireH || tw * 1.4, td + 0.08, ry]); pitched[1].push(s.roofRole || roofR); pitched[2].push(1.66); continue; }
        // terraces (ridgeX) keep their ridge along the street and no overhang at the party walls
        const along = s.ridgeX || tw >= td, rh = (s.ridgeX ? td : Math.min(tw, td)) * (s.pitch || (s.roof === 'hip' ? 0.3 : 0.36));
        const ov = s.ridgeX ? 0.02 : 0.14;
        pitched[0].push([tx, ty + th - 0.01, tz, (along ? tw : td) + ov, rh, (along ? td : tw) + 0.14, ry + (along ? 0 : Math.PI / 2)]); pitched[1].push(s.roofRole || roofR); pitched[2].push(s.roof === 'hip' ? 1 : 0);
        // brick chimney stacks near the ridge (terraces: at some of the party walls)
        if (!s.plain) for (const ch of s.chimneys || (s.chimney ? [s.chimney * (tw / 2 - 0.2)] : [])) put(tox + ch, ty + th + rh * 0.25, toz - td * 0.12, 0.15, rh * 0.75 + 0.16, 0.15, 'chim', 'chim');
        continue;
      }
      if (s.plain) continue; // the back rows: simple masses, no roof clutter
      // flat roofs: a roof garden with a bush or two, or a rounded plant box
      if (s.r > 0.8 && tw > 1.2 && td > 0.9) {
        put(tox - tw * 0.1, top, toz, tw * 0.42, 0.07, td * 0.45, 'garden', 'garden');
        const [b1x, b1z] = at(tox - tw * 0.22, toz - td * 0.08), [b2x, b2z] = at(tox + tw * 0.02, toz + td * 0.1);
        this.bushAt.push([b1x, top + 0.05, b1z, 0.55, s.r], [b2x, top + 0.05, b2z, 0.45, 1 - s.r]);
      } else if (s.r > 0.3) put(tox + (s.r - 0.6) * tw * 0.5, top, toz - td * 0.15, Math.min(0.5, tw * 0.3), 0.16, Math.min(0.4, td * 0.25), 'bldDetail', 'bldDetail');
    }
    unit.setAttribute('aRoof', new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, rows.length) * 3), 3));
    this.blocks = this.instanceSet(unit, this.bldMat, rows, roles.map((r) => this.roleColor(r)));
    this.blocks.castShadow = false;
    this.blocks.userData.roofRoles = roofRoles;
    this.paintRoofs();
    this.recolour.push([this.blocks, roles]);
    // pitched roofs on the two rows by the water, gabled and hipped in ONE instanced mesh (aHip, see patch), coloured
    // like the flat roofs (round 9: one draw; the rooftop water tanks are gone, a draw for three tiny props)
    // polish round 3: they join the near town's pitched roofs (buildNearTown), one draw for every pitched roof
    this.farPitched = pitched;
    this.buildLandmarks();
    // polish round 2: every house on this bank is procedural (buildNearTown); the Kenney houses are no longer used
    this.houseSlots = [];
    this.buildNearTown(villas);
    // plazas across the river (paving and lawns painted into the far ground): a tree at each lawn
    for (const [mx, mz, w, d] of this.plazas) for (const [u, v] of [[-0.3, -0.25], [0.3, 0.25], [0.3, -0.25], [-0.3, 0.25]]) this.farTreeAt.push([mx + u * w, 0.004, mz + v * d, 1.1 + rnd() * 0.3, rnd(), rnd()]);
    // trees and bushes: three rounded kinds in the teal greens, a little varied in size, turn and brightness
    this.treeMat = lam({ vertexColors: true });
    this.trees = [];
    const kinds = ['round', 'cone', 'round', 'cone']; // round 9: two crown kinds (the tall one cost a draw)
    for (const kind of ['round', 'cone']) {
      const ts = this.treeAt.filter((t) => kinds[Math.floor(t[4] * 4) % 4] === kind);
      if (!ts.length) continue;
      const g = treeGeometry(kind);
      this.painted.push(g);
      this.trees.push(this.instanceSet(g, this.treeMat, ts.map(([x, y, z, s, a]) => [x, y, z, s * 1.05, s * 1.12, s * 1.05, a * TAU]), ts.map((t) => new THREE.Color().setScalar(0.9 + t[5] * 0.2))));
    }
    // p8: the far bank's trees, one cheap low-poly kind (two blobs, 84 triangles), not culled into the floor view
    if (this.farTreeAt.length) {
      const fg = treeGeometry('far');
      this.painted.push(fg);
      this.farTrees = this.instanceSet(fg, this.treeMat, this.farTreeAt.map(([x, y, z, s, a]) => [x, y, z, s * 1.05, s * (1.0 + a * 0.3), s * 1.05, a * TAU]), this.farTreeAt.map((t) => new THREE.Color().setScalar(0.86 + t[5] * 0.26)));
    }
    const bg = treeGeometry('bush');
    this.painted.push(bg);
    this.trees.push(this.instanceSet(bg, this.treeMat, this.bushAt.map(([x, y, z, s, a]) => [x, y, z, s, s, s, a * TAU]), this.bushAt.map((b) => new THREE.Color().setScalar(0.88 + b[4] * 0.22))));
  }
  // Polish round 3 (WS2): the far bank's lots (layoutFar), each built in its own turned frame (+z is its south street
  // front, toward the water and the block camera) from one typology, never the same as a neighbour's (edge or corner):
  //   terrace  a row of narrow houses, each its own wall colour, under ONE shared roofline, chimneys on party walls
  //   corner   a corner shop with awnings on both street faces (lit at night, light spilling on the pavement), a short
  //            terrace beside it, a garden tree behind
  //   court    a courtyard block: four flat-roofed wings round a green with trees
  //   civic    a church (steep nave, spired tower, churchyard trees) or a school (pitched hall, flat wing, a court)
  //   market   a paved square of striped stalls round a fountain, trees at the corners (by the water only)
  //   villas   detached hipped houses set back in gardens
  //   flats    a 3 to 4 storey block with a set-back top or an L, roof garden
  //   green    a tree square with crossing paths
  //   hero     a Kenney City Kit building (CC0, assets/p8-2/far.glb, see useFarHeroes) with its garden
  // Lots are 1 x 1, 2 x 1 or 1 x 2 cells. Heights step down with the haze distance; the back rows lose roof clutter.
  buildFarTown(slots, farTrees) {
    const F = this.far, rnd = mulberry(2027), cx = this.centre.x;
    const lerp = (a, b, t) => a + (b - a) * t;
    // polish round 4: typology weights per district (layoutFar's F.district) and row (0 by the water .. 3 and back)
    const W8D = {
      old: { terrace: [3, 2.8, 2.6, 2.2], corner: [2.4, 1.6, 1, 0.5], court: [0.5, 0.9, 1.1, 1.1], villas: [0, 0.2, 0.3, 0.3], flats: [0, 0.2, 0.3, 0.4], civic: [0.9, 0.9, 0.6, 0], market: [1.4, 0.3, 0, 0], green: [0.2, 0.3, 0.3, 0.3] },
      centre: { terrace: [0.8, 0.6, 0.4, 0.3], corner: [1.6, 1, 0.6, 0.3], court: [1, 1.5, 1.8, 1.8], flats: [0.9, 1.8, 2.4, 2.6], tower: [0, 0.8, 1.2, 1.2], civic: [0.6, 0.6, 0.4, 0], market: [0.8, 0, 0, 0], green: [0.3, 0.3, 0.4, 0.4] },
      garden: { villas: [2.6, 2.8, 2.8, 2.6], green: [0.7, 0.8, 0.9, 0.9], terrace: [0.5, 0.4, 0.3, 0.2], corner: [0.7, 0.3, 0, 0], civic: [0.3, 0.3, 0.2, 0] },
      works: { works: [2.6, 2.8, 2.8, 2.8], court: [0.5, 0.6, 0.6, 0.6], flats: [0.2, 0.3, 0.4, 0.4], green: [0.25, 0.25, 0.3, 0.3], terrace: [0.6, 0.4, 0.3, 0.2] },
    };
    // a district's own kinds may stand side by side (a street of villas, a row of sheds); elsewhere never twins
    const SAME_OK = { garden: ['villas'], works: ['works'], old: ['terrace'], centre: ['flats'] };
    // and its height: the centre stands tallest, the garden suburb lowest
    const HK = { old: 1.04, centre: 1.26, garden: 0.84, works: 0.96 };
    const CAP = { civic: 3, market: 2, hero: 10, green: 6, tower: 3 }, count = {};
    // polish round 4: heroH (the glass tower) is placed again, its glass painted a pale sky blue-grey (paintHeroes)
    const HEROES = ['heroA', 'heroSb', 'heroE', 'heroH', 'heroSd', 'heroC', 'heroSg', 'heroK'];
    this.farHeroSlots = [];
    // the town hall (round 10's clock tower) keeps a lot left of centre in the second row
    const lots = F.lots.filter((L) => !L.ext).sort((a, b) => a.m - b.m);
    const hall = lots.find((L) => L.row === 1 && L.cells.length === 2 && L.cells[0][1] === L.cells[1][1] && L.x < cx - 4 && L.x > cx - 22) || lots.find((L) => L.row === 1 && L.x < cx - 4);
    if (hall) hall.kind = 'hall';
    // finishing pass: the Kenney heroes are placed first, up to 7 on lots in the first three rows within sight of the
    // block camera, never two side by side (they share the landmark draw, about 900 triangles each)
    let nHero = 0;
    // polish round 4: the heroes stand in the centre and the old town (never the garden suburb or the works), up to 9
    for (const L of lots) {
      if (nHero >= 9 || L.kind || L.row > 3 || L.m > 35.5 || Math.abs(L.x - cx) > 32 || L.w < 4.2) continue;
      if (L.district === 'works') continue;
      if (L.nb.some((o) => o.kind === 'hero') || rnd() > 0.85) continue;
      L.kind = 'hero'; nHero++;
    }
    count.hero = nHero;
    // polish round 4: two slim towers break the skyline, in the centre (or the garden suburb's edge), never side by side
    let nTower = 0;
    for (const L of [...lots].sort((a, b) => Math.abs(a.x - cx - 6) - Math.abs(b.x - cx - 6))) {
      if (nTower >= 2 || L.kind || L.row < 1 || L.m > 35 || (L.district !== 'centre' && L.district !== 'garden')) continue;
      if (L.nb.some((o) => o.kind === 'tower' || o.kind === 'hero')) continue;
      L.kind = 'tower'; nTower++;
    }
    count.tower = nTower;
    // (polish round 7: then the ring's lots, ext, which an orbit brings into view: the same streets, no landmarks)
    for (const L of [...lots, ...F.lots.filter((o) => o.ext)]) {
      if (L.kind) continue;
      const row = Math.min(3, L.row), taken = new Set(L.nb.map((o) => o.kind).filter(Boolean)), W8 = W8D[L.district] || W8D.old, same = SAME_OK[L.district] || [];
      const ok = (k) => W8[k][row] > 0 && (!taken.has(k) || same.includes(k)) && (L.ext ? k !== 'tower' && k !== 'civic' : (count[k] || 0) < (CAP[k] ?? 1e9)) &&
        (k !== 'court' || (L.w > 3.6 && L.d > 3.3)) && (k !== 'market' || L.row === 0) && (k !== 'tower' || L.m < 36);
      const cand = Object.keys(W8).filter(ok);
      let kind = 'green';
      if (cand.length) { let u = rnd() * cand.reduce((t, k) => t + W8[k][row], 0); kind = cand.find((k) => (u -= W8[k][row]) <= 0) || cand[0]; }
      else kind = ['terrace', 'villas', 'flats', 'court', 'green', 'corner'].find((k) => !taken.has(k)) || 'green';
      L.kind = kind; count[kind] = (count[kind] || 0) + 1;
    }
    this.farCount = count;
    let lastTint = -1, lastRoof = -1;
    const other = (n, not) => { let k = (rnd() * n) | 0; if (k === not) k = (k + 1 + ((rnd() * (n - 1)) | 0)) % n; return k; };
    for (const L of F.lots) {
      const ca = Math.cos(L.ang), sa = Math.sin(L.ang), W = L.w, D = L.d, ry = -L.ang;
      const hk = (1 - 0.3 * smooth(27, 39, L.m)) * (HK[L.district] || 1) * (0.9 + 0.2 * rnd()), plain = L.m > 33 || L.ext; // polish round 7: every lot is built (an orbit looks at the back ones); finishing pass: built right up to the backdrop; polish round 4: per district and lot
      L.ground = []; L.shade = []; L.spill = [];
      const P = (lx, lz) => [L.x + lx * ca - lz * sa, L.z + lx * sa + lz * ca];
      // the quay road cuts the first row's lots where the turned grid runs into it: nothing stands south of its kerb
      const dry = (lx, lz, hw = 0, hd = 0) => { for (const a of [-1, 1]) for (const b of [-1, 1]) if (P(lx + a * hw, lz + b * hd)[1] > F.zr - 0.14) return false; return true; };
      const tree = (lx, lz, s) => { if (!dry(lx, lz, 0.2, 0.2)) return; const [x, z] = P(lx, lz); if (!this.inTown(x, z, 1) || (L.ext && rnd() < 0.35)) return; farTrees.push([x, 0.004, z, s, rnd(), rnd()]); };
      const bush = (lx, lz, s) => { if (!dry(lx, lz, 0.15, 0.15)) return; const [x, z] = P(lx, lz); if (L.m > BACKDROP - 4 || L.ext) return; this.bushAt.push([x, 0.004, z, s, rnd()]); };
      // polish round 4: each district leans on its own roof colours (old town terracotta and plum, the centre slate and
      // warm grey, the garden suburb sage, the works slate and grey); still never the neighbour's
      const RCD = { old: [0, 4, 0, 3, 0], centre: [1, 3, 4, 1, 0], garden: [2, 2, 1, 0, 2], works: [1, 3, 1, 3, 4] }[L.district] || [0, 1, 2, 3, 4];
      const tints = () => { lastTint = other(6, lastTint); let r = RCD[(rnd() * RCD.length) | 0]; if (r === lastRoof) r = RCD[(RCD.indexOf(r) + 1) % RCD.length]; lastRoof = r; return { tint: lastTint, roofC: lastRoof }; };
      const B = (lx, lz, o) => {
        const [x, z] = P(lx, lz), fw = o.foot ? o.foot[0] : o.tiers[0][1], fd = o.foot ? o.foot[1] : o.tiers[0][2];
        if (!dry(lx, lz, fw / 2 + 0.1, fd / 2 + 0.1)) return;
        slots.push({ kind: 'block', far: true, x, z, ry, r: rnd(), plain, face: 1, ...tints(), ...o });
        L.shade.push([lx + (o.foot ? o.foot[2] || 0 : 0), lz + (o.foot ? o.foot[3] || 0 : 0), fw, fd]);
      };
      const x0 = -W / 2 + 0.24, x1 = W / 2 - 0.24, z0 = -D / 2 + 0.24, z1 = D / 2 - 0.24;
      // finishing pass: a short terrace row along the lot's north street, so a lot is built on both its streets
      const backRow = (a, b, hd = 0.95) => {
        const h = (rnd() < 0.5 ? 0.82 : 1.1) * hk, tiers = [], chim = [];
        let x = a;
        while (x < b - 0.4) { let w = plain ? lerp(1.3, 1.9, rnd()) : lerp(0.7, 1.0, rnd()); if (b - (x + w) < 0.5) w = b - x; tiers.push([0, w - 0.02, hd, h, x + w / 2 - (a + b) / 2, 0, other(6, tiers.length ? tiers[tiers.length - 1][6] : -1)]); if (x > a + 0.1 && rnd() < 0.5) chim.push(x - (a + b) / 2); x += w; }
        if (tiers.length) B((a + b) / 2, z0 + hd / 2 + 0.04, { tiers, roof: 'gable', ridgeX: true, chimneys: chim, roofTier: [0, b - a, hd, h, 0, 0], noCap: true, foot: [b - a, hd] });
      };
      const fronts = D > 3 ? [1, -1] : [1];
      switch (L.kind) {
        case 'hall': {
          this.landmarks.push({ kind: 'hall', x: L.x, z: L.z, w: W, d: D, ang: L.ang });
          L.paved = true;
          L.ground.push(['lawn', -W * 0.22, D * 0.3, W * 0.4, D * 0.28, 0.25], ['lawn', W * 0.25, D * 0.3, W * 0.36, D * 0.28, 0.25]);
          tree(x1 - 0.3, z1 - 0.3, 1.0); tree(x0 + 0.3, z1 - 0.35, 0.95);
          break;
        }
        case 'terrace': {
          for (const f of fronts) {
            const hd = lerp(0.95, 1.12, rnd()), zc = f > 0 ? z1 - hd / 2 - rnd() * 0.08 : z0 + hd / 2 + rnd() * 0.08;
            const runs = W > 6 ? [[x0, -0.25], [0.25, x1]] : [[x0, x1]];
            for (const [a, b] of runs) {
              const h = (rnd() < 0.55 ? 0.9 : 1.2) * hk, tiers = [], chim = [];
              let x = a;
              while (x < b - 0.4) {
                let w = plain ? lerp(1.3, 1.9, rnd()) : lerp(0.68, 1.02, rnd()); // finishing pass: hazed back rows, fewer wider houses
                if (b - (x + w) < 0.55) w = b - x;
                tiers.push([0, w - 0.02, hd, h, x + w / 2 - (a + b) / 2, 0, other(6, tiers.length ? tiers[tiers.length - 1][6] : -1)]);
                if (x > a + 0.1 && rnd() < 0.55) chim.push(x - (a + b) / 2);
                x += w;
              }
              B((a + b) / 2, zc, { tiers, roof: 'gable', ridgeX: true, chimneys: chim, roofTier: [0, b - a, hd, h, 0, 0], noCap: true, foot: [b - a, hd] });
              if (f > 0 && L.row < 2) for (const t of tiers) if (rnd() < 0.3) L.spill.push([(a + b) / 2 + t[4], z1, t[1] * 0.6, 0.1]);
            }
            // back gardens: a tree or two
            for (let k = 0; k < (W > 6 ? 3 : 2); k++) if (rnd() < 0.7) tree(lerp(x0 + 0.4, x1 - 0.4, rnd()), f > 0 ? zc - hd / 2 - 0.55 : zc + hd / 2 + 0.55, 0.8 + rnd() * 0.3);
          }
          break;
        }
        case 'corner': {
          const cs = rnd() < 0.5 ? -1 : 1, sw = lerp(1.45, 1.85, rnd()), sd = lerp(1.25, 1.55, rnd()), sx = cs * (W / 2 - 0.22 - sw / 2), sz = z1 - sd / 2;
          const sh = (rnd() < 0.5 ? 0.86 : 1.18) * hk;
          B(sx, sz, { tiers: [[0, sw, sd, sh, 0, 0]], roof: null, awning: ['awnA', 'awnB', 'awnC'][(rnd() * 3) | 0], awnFaces: ['S', cs > 0 ? 'E' : 'W'], r: 0.35 + rnd() * 0.4 });
          L.spill.push([sx, z1 + 0.05, sw * 0.9, 0.26]);
          // a short terrace along the rest of the front
          const a = cs > 0 ? x0 : sx + sw / 2 + 0.12, b = cs > 0 ? sx - sw / 2 - 0.12 : x1;
          if (b - a > 1.2) {
            const hd = 1.0, h = 0.82 * hk, tiers = [];
            let x = a;
            while (x < b - 0.4) { let w = lerp(0.7, 1.0, rnd()); if (b - (x + w) < 0.5) w = b - x; tiers.push([0, w - 0.02, hd, h, x + w / 2 - (a + b) / 2, 0, other(6, -1)]); x += w; }
            B((a + b) / 2, z1 - hd / 2, { tiers, roof: 'gable', ridgeX: true, chimneys: [0], roofTier: [0, b - a, hd, h, 0, 0], noCap: true, foot: [b - a, hd] });
          }
          if (D > 6) { tree(-cs * W * 0.18, z0 + 0.6, 0.95); tree(cs * W * 0.2, z0 + 0.5, 0.85); } else { backRow(x0 + 0.1, x1 - 1.3 * (cs > 0 ? 0 : 1) - 0.1); tree(cs > 0 ? x1 - 0.5 : x0 + 0.5, z0 + 0.45, 0.9); }
          if (D > 6) B(-cs * (W / 2 - 1.0), z0 + 0.75, { tiers: [[0, 1.5, 1.1, 0.72 * hk, 0, 0]], roof: 'hip', chimney: 1 });
          break;
        }
        case 'court': {
          const ow = Math.min(W - 0.5, 4.6), od = Math.min(D - 0.5, 3.4), t = 0.92, h = (rnd() < 0.5 ? 1.12 : 1.48) * hk, oz = D > 6 ? z1 - od / 2 : 0;
          const tt = other(6, -1);
          B(0, oz, { foot: [ow, od], tiers: [[0, ow, t, h, 0, od / 2 - t / 2], [0, ow, t, h * 0.92, 0, -(od / 2 - t / 2)], [0, t, od - 2 * t + 0.02, h * 0.96, -(ow / 2 - t / 2), 0], [0, t, od - 2 * t + 0.02, h, ow / 2 - t / 2, 0]], roof: null, tint: tt, r: 0.5 });
          L.ground.push(['lawn', 0, oz, ow - 2 * t - 0.12, od - 2 * t - 0.12, 0.15]);
          tree(-0.25, oz, 0.75); if (ow - 2 * t > 1.2) tree(0.35, oz + 0.1, 0.7);
          if (L.row < 2) for (let k = 0; k < 3; k++) if (rnd() < 0.5) L.spill.push([lerp(-ow / 2 + 0.3, ow / 2 - 0.3, rnd()), oz + od / 2, 0.4, 0.12]);
          if (D > 6) { tree(x0 + 0.5, z0 + 0.6, 1); tree(x1 - 0.6, z0 + 0.7, 0.9); B(0, z0 + 0.9, { tiers: [[0, Math.min(W - 1.6, 2.6), 1.2, 0.82 * hk, 0, 0]], roof: 'gable' }); }
          break;
        }
        case 'civic': {
          L.ground.push(['lawn', 0, 0, W - 0.8, D - 0.8, 0.3]);
          if (rnd() < 0.62) {
            // the church: a steep nave along the street, a square tower with a spire at its west end
            const nw = Math.min(W * 0.52, 2.5), nd = 1.05, nz = 0.15, nx = 0.3;
            B(nx, nz, { tiers: [[0, nw, nd, 0.74 * hk, 0, 0]], roof: 'gable', ridgeX: true, pitch: 0.62, tintRole: 'lmStone', roofRole: 'lmSlate' });
            B(nx - nw / 2 - 0.3, nz, { tiers: [[0, 0.6, 0.6, 1.6 * hk, 0, 0]], roof: 'spire', spireH: 0.95 * hk, tintRole: 'lmStone', roofRole: 'lmSlate', foot: [0.6, 0.6] });
            L.ground.push(['pave', nx - nw / 2 - 0.3, nz + 0.75, 0.42, 1.1, 0.1]);
            for (const [u, v] of [[x0 + 0.35, z1 - 0.35], [x1 - 0.35, z1 - 0.3], [x1 - 0.4, z0 + 0.4], [x0 + 0.45, z0 + 0.4], [nx + 0.5, z0 + 0.35]]) if (rnd() < 0.85) tree(u, v, 0.85 + rnd() * 0.35);
          } else {
            // the school: a pitched hall, a flat two-storey wing in an L, and a painted court
            const hw = Math.min(W * 0.5, 2.3);
            B(x0 + hw / 2, z0 + 0.7, { tiers: [[0, hw, 1.2, 0.7 * hk, 0, 0]], roof: 'gable', ridgeX: true, pitch: 0.42 });
            B(x1 - 0.55, 0, { tiers: [[0, 1.0, Math.min(D - 0.6, 2.6), 0.78 * hk, 0, 0]], roof: null, r: 0.5 });
            L.ground.push(['sand', -W * 0.12, z1 - 0.75, Math.min(W * 0.55, 2.4), 1.0, 0.12], ['court', -W * 0.12, z1 - 0.75, Math.min(W * 0.55, 2.4) - 0.3, 0.75]);
            tree(x0 + 0.35, z1 - 0.3, 0.9); tree(x1 - 0.35, z1 - 0.35, 0.85);
          }
          break;
        }
        case 'market': {
          L.paved = true;
          L.ground.push(['disc', 0, 0, 0.42]);
          const cols = Math.max(2, Math.floor((W - 1.4) / 0.62)), awn = ['awnA', 'awnB', 'awnC'];
          for (const zz of [-0.9, 0.9]) for (let k = 0; k < cols; k++) {
            const lx = -((cols - 1) * 0.62) / 2 + k * 0.62;
            if (Math.abs(lx) < 0.6 && Math.abs(zz) < 1) continue;
            B(lx, zz * (D / 3.6), { tiers: [[0, 0.34, 0.26, 0.13, 0, 0, 'stoneLt'], [0.13, 0.42, 0.34, 0.06, 0, 0, awn[(k + (zz > 0 ? 1 : 0)) % 3]]], roof: null, noCap: true, plain: true, foot: [0.4, 0.32] });
            L.spill.push([lx, zz * (D / 3.6) + 0.17, 0.4, 0.14]);
          }
          for (const [u, v] of [[x0 + 0.3, z0 + 0.3], [x1 - 0.3, z0 + 0.3], [x0 + 0.3, z1 - 0.3], [x1 - 0.3, z1 - 0.3]]) tree(u, v, 0.95);
          break;
        }
        case 'villas': {
          for (const f of fronts) {
            const n = Math.max(1, Math.round(W / 2.2));
            for (let k = 0; k < n; k++) {
              const cw = (x1 - x0) / n, w = lerp(1.05, Math.min(1.5, cw - 0.4), rnd()), d = lerp(0.9, 1.15, rnd()), set = lerp(0.3, 0.6, rnd());
              const lx = x0 + cw * (k + 0.5) + (rnd() - 0.5) * 0.2, lz = f > 0 ? z1 - set - d / 2 : z0 + set + d / 2;
              B(lx, lz, { tiers: [[0, w, d, lerp(0.56, 0.78, rnd()) * hk, 0, 0]], roof: 'hip', chimney: rnd() < 0.4 ? 1 : 0 });
              (rnd() < 0.5 ? tree : bush)(lx + (rnd() - 0.5) * w * 0.5, lz + f * (d / 2 + set * 0.5), 0.8);
              if (rnd() < 0.7) tree(lx + (rnd() - 0.5) * 0.6, lz - f * (d / 2 + 0.5), 0.85 + rnd() * 0.3);
            }
          }
          break;
        }
        case 'flats': {
          const w = Math.min(W - 0.5, lerp(2.2, 3.2, rnd())), d = Math.min(D - 0.5, lerp(1.8, 2.5, rnd())), h = lerp(1.12, 1.5, rnd()) * hk, k = rnd(), lz = D > 6 ? z1 - d / 2 : 0;
          const tiers = k < 0.4 ? [[0, w, d * 0.52, h, 0, -d * 0.24], [0, w * 0.44, d, h * 0.8, (k < 0.2 ? -1 : 1) * w * 0.28, 0]] : k < 0.75 ? [[0, w, d, h * 0.66, 0, 0], [h * 0.66, w * 0.72, d * 0.72, h * 0.34, 0, -0.08]] : [[0, w, d, h, 0, 0]];
          B(0, lz, { tiers, roof: null, foot: [w, d] });
          for (const u of [x0 + 0.3, x1 - 0.3]) if (Math.abs(u) > w / 2 + 0.3) tree(u, lz + d / 2 - 0.2, 0.9);
          if (D > 6) for (let j = 0; j < 4; j++) tree(lerp(x0 + 0.4, x1 - 0.4, rnd()), lerp(z0 + 0.4, lz - d / 2 - 0.4, rnd()), 0.9);
          break;
        }
        case 'hero': {
          // finishing pass: a wide (2 x 1) lot takes two heroes, one in each half
          const spots = W > 8 ? [-W / 4 + (rnd() - 0.5) * 0.6, W / 4 + (rnd() - 0.5) * 0.6] : [(rnd() - 0.5) * (W - 3.2) * 0.6];
          let front = false;
          for (const lx of spots) {
            const name = HEROES[this.farHeroSlots.length % HEROES.length], s = name === 'heroK' ? 1.45 : name.startsWith('heroS') ? 1.25 : 1.65;
            let lz = z1 - 0.95;
            if (!dry(lx, lz, 1.0, 0.8)) lz = 0; // a front cut by the quay road: stand it in the middle of the lot
            if (!dry(lx, lz, 1.0, 0.8)) continue;
            const [x, z] = P(lx, lz);
            this.farHeroSlots.push({ name, x, z, ry, s, ...tints() });
            L.shade.push([lx, lz, 1.9, 1.5]);
            if (L.row === 0) L.spill.push([lx, z1 + 0.05, 1.4, 0.2]);
            if (lz > 0.5) front = true;
          }
          for (const u of [x0 + 0.35, x1 - 0.35]) if (spots.every((lx) => Math.abs(u - lx) > 1.4)) tree(u, z1 - 0.5, 0.95);
          if (W > 8) tree(0, z1 - 0.6, 1.0);
          if (D > 6) { tree(spots[0] + 0.6, z0 + 0.5, 1.0); tree(spots[0] - 0.7, z0 + 0.55, 0.9); B(0, z0 + 0.8, { tiers: [[0, Math.min(W - 1.2, 2.4), 1.1, 0.82 * hk, 0, 0]], roof: 'gable', ridgeX: true, noCap: true }); }
          else if (front) backRow(x0 + 0.3, x1 - 0.3);
          break;
        }
        case 'works': {
          // polish round 4: the works district. A sawtooth shed (three to five gabled bays side by side, ridges running
          // back from the street), a flat-roofed office in front of it, a tall slim brick stack, a paved yard
          L.paved = true;
          const bays = Math.max(3, Math.min(5, Math.floor((W - 1.2) / 1.25))), bw = Math.min(1.35, (W - 1.0) / bays), sd = Math.min(D - 1.6, lerp(2.4, 3.2, rnd()));
          const sh = lerp(0.62, 0.8, rnd()) * hk, szc = z0 + sd / 2 + 0.15, tt = other(6, -1), rr = ['roof1', 'roof4', 'lmSlate'][(rnd() * 3) | 0];
          for (let k = 0; k < bays; k++) B(-((bays - 1) * bw) / 2 + k * bw, szc, { tiers: [[0, bw - 0.02, sd, sh, 0, 0]], roof: 'gable', pitch: 0.5, noCap: true, tint: tt, roofRole: rr, foot: [bw, sd] });
          const ow = Math.min(W - 1.0, lerp(1.6, 2.4, rnd())), od = 0.9;
          B((rnd() - 0.5) * (W - ow - 0.8), z1 - od / 2 - 0.15, { tiers: [[0, ow, od, lerp(0.7, 1.0, rnd()) * hk, 0, 0]], roof: null, r: 0.5 });
          B(x1 - 0.4, szc + sd / 2 - 0.3, { tiers: [[0, 0.24, 0.24, lerp(1.9, 2.5, rnd()) * hk, 0, 0, 'chim']], roof: null, noCap: true, plain: true, foot: [0.24, 0.24] });
          L.ground.push(['stone', 0, z1 - 0.6, W - 0.8, 1.0, 0.1]);
          if (L.row < 2) L.spill.push([0, z1, ow * 0.8, 0.12]);
          break;
        }
        case 'tower': {
          // polish round 4: a slim residential tower in a green (the centre's skyline breaker), a set-back crown
          const tw = lerp(1.3, 1.6, rnd()), td = lerp(1.2, 1.5, rnd()), th = lerp(3.0, 3.8, rnd()) * hk, k = 0.78;
          L.ground.push(['lawn', 0, 0, W - 0.6, D - 0.6, 0.3]);
          B(0, 0, { tiers: [[0, tw, td, th * k, 0, 0], [th * k, tw * 0.74, td * 0.74, th * (1 - k), 0, 0]], roof: null, foot: [tw, td] });
          for (const [u, v] of [[x0 + 0.4, z1 - 0.4], [x1 - 0.4, z1 - 0.45], [x0 + 0.5, z0 + 0.5], [x1 - 0.5, z0 + 0.4]]) if (rnd() < 0.8) tree(u, v, 0.9 + rnd() * 0.3);
          break;
        }
        default: { // green: a tree square with crossing paths and a round middle
          L.ground.push(['lawn', 0, 0, W - 0.5, D - 0.5, 0.3], ['pave', 0, 0, W - 0.6, 0.3, 0.12], ['pave', 0, 0, 0.3, D - 0.6, 0.12], ['disc', 0, 0, 0.4]);
          for (let k = 0, n = 0; k < 50 && n < (plain ? 5 : 10); k++) {
            const u = lerp(x0 + 0.3, x1 - 0.3, rnd()), v = lerp(z0 + 0.3, z1 - 0.3, rnd());
            if (Math.abs(u) < 0.45 || Math.abs(v) < 0.45) continue;
            tree(u, v, 0.85 + rnd() * 0.4); n++;
          }
        }
      }
    }
    // the quay garden (the wedge between the straight quay road and the bowed grid): trees where it is deep enough
    // finishing pass: where the wedge is deep enough, a quay-front terrace row stands behind the garden walk (gaps with
    // trees between the rows), so the west end of the bank is a town by the water, not an empty lawn
    const depthAt = (x) => { let best = F.quay[0]; for (const q of F.quay) if (Math.abs(q[0] - x) < Math.abs(best[0] - x)) best = q; return F.zr - best[1]; };
    const qz = F.zr - 0.8 - 0.5; // the row's centre line: behind the walk (zr - 0.55), 1 m deep
    let qx = F.x0 + 1, last = -99;
    while (qx < F.x1 - 1) {
      const len = lerp(2.4, 4.4, rnd());
      let ok = true;
      for (let u = 0; u <= len; u += 0.4) if (depthAt(qx + u) < 2.5 || !this.inTown(qx + u, qz, 2)) { ok = false; break; }
      if (!ok) { qx += 0.5; continue; }
      const h = (rnd() < 0.5 ? 0.86 : 1.16) * (1 - 0.3 * smooth(27, 39, this.farMetric(qx + len / 2, qz))), tiers = [], chim = [];
      let x = 0;
      while (x < len - 0.4) { let w = lerp(0.7, 1.05, rnd()); if (len - (x + w) < 0.5) w = len - x; tiers.push([0, w - 0.02, 1.0, h, x + w / 2 - len / 2, 0, other(6, tiers.length ? tiers[tiers.length - 1][6] : -1)]); if (x > 0.1 && rnd() < 0.5) chim.push(x - len / 2); x += w; }
      lastTint = other(6, lastTint); lastRoof = other(5, lastRoof);
      slots.push({ kind: 'block', far: true, x: qx + len / 2, z: qz, ry: 0, r: rnd(), face: 1, tint: lastTint, roofC: lastRoof, tiers, roof: 'gable', ridgeX: true, chimneys: chim, roofTier: [0, len, 1.0, h, 0, 0], noCap: true });
      for (let u = 0.3; u < len; u += 1.1 + rnd() * 0.6) if (depthAt(qx + u) > 3.4) farTrees.push([qx + u, 0.004, qz - 1.0 - rnd() * 0.3, 0.8 + rnd() * 0.3, rnd(), rnd()]);
      const gap = lerp(0.9, 1.6, rnd());
      farTrees.push([qx + len + gap / 2, 0.004, qz + 0.1, 0.9 + rnd() * 0.25, rnd(), rnd()]);
      qx += len + gap;
    }
    for (const [x, z] of F.quay) {
      const depth = F.zr - z;
      if (depth > 1.4 && depth < 2.5 && x - last > 1.6 + rnd() * 1.2 && this.inTown(x, z, 2)) { farTrees.push([x, 0.004, F.zr - 0.25 - rnd() * Math.min(0.5, depth - 1.0), 0.85 + rnd() * 0.3, rnd(), rnd()]); last = x; }
    }
  }
  roleColor(role) { const m = /^(bldTint|roof|carTint|homeTint)(\d)$/.exec(role); return new THREE.Color(m ? PAL[THEME][{ roof: 'roofs', carTint: 'carTints', homeTint: 'homeTints', bldTint: 'bldTints' }[m[1]]][+m[2]] : P(role)); }
  paintRoofs(m = this.blocks) {
    const a = m.geometry.attributes.aRoof, c = new THREE.Color();
    m.userData.roofRoles.forEach((r, i) => { c.copy(this.roleColor(r)); a.setXYZ(i, c.r, c.g, c.b); });
    a.needsUpdate = true;
  }

  // Landmarks across the river, built in code and merged into one draw. Round 10 keeps one, grounded on its own block
  // of the far bank: the town hall with its clock tower. Colours are PAL roles (lm*), lit parts glow through aGlow;
  // their haze starts a little further out than the blocks'.
  buildLandmarks() {
    this.lmMat = lam({ vertexColors: true, fog: false }, { glow: true, range: 'L' });
    const parts = [];
    const hipG = roofGeometry(true);
    const PYR = new THREE.ConeGeometry(1, 1, 4, 1).rotateY(Math.PI / 4), DISC = new THREE.CylinderGeometry(1, 1, 1, 20).rotateX(Math.PI / 2);
    const BOX = new THREE.BoxGeometry(1, 1, 1);
    for (const L of this.landmarks) {
      // polish round 3: built round its lot's centre, then turned with the lot (L.ang)
      const x = 0, z = 0, at = new THREE.Matrix4().makeRotationY(-(L.ang || 0)).setPosition(L.x, 0, L.z), from = parts.length;
      if (L.kind === 'hall') {
        parts.push([rbox(3.2, 1.25, 2.0, 0.08, 1), TM(x + 0.5, 0.625, z - 0.3), 'lmStone'], [hipG, TM(x + 0.5, 1.24, z - 0.3, 3.4, 0.72, 2.2), 'lmRoofA']);
        parts.push([BOX, TM(x + 0.6, 0.82, z + 0.71, 2.7, 0.14, 0.02), 'lmWin', 0.34], [BOX, TM(x + 0.6, 0.42, z + 0.71, 2.7, 0.14, 0.02), 'lmWin', 0.26]);
        const tx = x - 1.45, tz = z + 0.35, th = 3.2;
        const cy = th + 0.51; // the clock's centre
        parts.push([rbox(0.9, th, 0.9, 0.06, 1), TM(tx, th / 2, tz), 'lmStone'], [rbox(1.04, 0.12, 1.04, 0.04, 1), TM(tx, th, tz), 'lmDeco'], [rbox(1.0, 0.9, 1.0, 0.06, 1), TM(tx, cy, tz), 'lmStone'], [rbox(1.1, 0.1, 1.1, 0.04, 1), TM(tx, cy + 0.47, tz), 'lmDeco']);
        for (const [dx, dz, ry] of [[0, 0.5, 0], [0, -0.5, 0], [0.5, 0, Math.PI / 2], [-0.5, 0, Math.PI / 2]]) parts.push([DISC, TM(tx + dx, cy, tz + dz, 0.31, 0.31, 0.04, ry), 'lmClock', 0.42]);
        parts.push([BOX, TM(tx + 0.03, cy + 0.07, tz + 0.53, 0.035, 0.22, 0.02, 0, 0, -0.4), 'lmIron'], [BOX, TM(tx - 0.05, cy - 0.02, tz + 0.53, 0.03, 0.16, 0.02, 0, 0, 1.2), 'lmIron']);
        parts.push([PYR, TM(tx, cy + 1.07, tz, 0.82, 1.1, 0.82), 'lmRoofB'], [BALL6, TM(tx, cy + 1.67, tz, 0.07, 0.07, 0.07), 'lmLight', 0.3]);
      }
      for (let i = from; i < parts.length; i++) parts[i][1] = at.clone().multiply(parts[i][1]);
    }
    this.landmarkMesh = this.vc(parts, this.lmMat);
  }

  // Polish round 3 (WS2): the far bank's hero buildings arrived (assets/p8-2/far.glb): each hero lot's model is baked
  // into the landmark mesh (one draw for the town hall and every hero), turned with its lot. Their colours are
  // classed once from the kit's palette (walls light, roofs and trim dark, the suburban kit's green roofs, glass by
  // the bake's window tag) and painted per theme from PAL like the procedural town (paintHeroes): pastel walls,
  // terracotta, slate or sage roofs, and at night about one window in six lit warm (self-lit, under the bloom knee).
  useFarHeroes(M) {
    try {
      const S = (this.farHeroSlots || []).filter((h) => M[h.name]);
      if (!S.length || !this.landmarkMesh) return;
      const base = this.landmarkMesh.geometry, n0 = base.attributes.position.count;
      let n = n0;
      for (const h of S) n += M[h.name].attributes.position.count;
      const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), col = new Float32Array(n * 3), glo = new Float32Array(n);
      pos.set(base.attributes.position.array); nor.set(base.attributes.normal.array); col.set(base.attributes.color.array); glo.set(base.attributes.aGlow.array);
      const cls = new Uint8Array(n - n0), lum = new Float32Array(n - n0), win = new Float32Array(n - n0), owner = new Uint16Array(n - n0);
      const m4 = new THREE.Matrix4(), nm = new THREE.Matrix3(), v = new THREE.Vector3();
      let o = n0;
      S.forEach((h, hi) => {
        const g = M[h.name], P = g.attributes.position, N = g.attributes.normal, C = g.attributes.color, G = g.attributes.aGlow, c = P.count;
        m4.compose(new THREE.Vector3(h.x, 0.004, h.z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, h.ry, 0)), new THREE.Vector3(h.s, h.s, h.s));
        nm.getNormalMatrix(m4);
        // the model's own luminance scale: walls are its light colours, roofs and trim its dark ones
        let hi2 = 0; for (let i = 0; i < c; i++) hi2 = Math.max(hi2, C.getX(i) * 0.3 + C.getY(i) * 0.59 + C.getZ(i) * 0.11);
        for (let i = 0; i < c; i++, o++) {
          v.fromBufferAttribute(P, i).applyMatrix4(m4); pos.set([v.x, v.y, v.z], o * 3);
          v.fromBufferAttribute(N, i).applyMatrix3(nm).normalize(); nor.set([v.x, v.y, v.z], o * 3);
          const r = C.getX(i), gg = C.getY(i), b = C.getZ(i), l = r * 0.3 + gg * 0.59 + b * 0.11, k = o - n0;
          lum[k] = l / Math.max(1e-3, hi2); owner[k] = hi; win[k] = G ? G.getX(i) : 0;
          cls[k] = win[k] > 0 ? 3 : gg > r * 1.25 && gg > b * 1.05 ? 2 : lum[k] > 0.62 ? 1 : lum[k] < 0.36 ? 2 : 4; // 1 wall, 2 roof, 3 glass, 4 trim
        }
      });
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
      geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
      geo.setAttribute('aGlow', new THREE.BufferAttribute(glo, 1));
      geo.userData.ranges = base.userData.ranges;
      geo.computeBoundingSphere();
      this.heroInfo = { n0, cls, lum, win, owner, slots: S };
      this.painted[this.painted.indexOf(base)] = geo;
      this.landmarkMesh.geometry = geo;
      base.dispose();
      this.paintHeroes();
    } catch (e) { console.warn('city: far heroes skipped', e && e.message); }
  }
  paintHeroes() {
    const H = this.heroInfo, geo = this.landmarkMesh && this.landmarkMesh.geometry;
    if (!H || !geo) return;
    const T = PAL[THEME], night = THEME === 'night', c = geo.attributes.color.array, gl = geo.attributes.aGlow.array;
    const wall = new THREE.Color(), roof = new THREE.Color(), trim = new THREE.Color(), glass = new THREE.Color(T.glass), lit = T.win.map((x) => new THREE.Color(x));
    const tower = new THREE.Color(), skyG = new THREE.Color(night ? '#5a6390' : '#b9c8da');
    let last = -1;
    for (let k = 0; k < H.cls.length; k++) {
      const o = H.n0 + k, s = H.slots[H.owner[k]];
      if (H.owner[k] !== last) { last = H.owner[k]; wall.set(T.bldTints[s.tint % 6]).lerp(new THREE.Color(T.bldCap), 0.25); roof.set(T.roofs[s.roofC % 5]); trim.set(T.bldDetail); }
      const l = Math.max(0.7, Math.min(1.12, 0.78 + 0.3 * H.lum[k]));
      let col = H.cls[k] === 1 ? wall : H.cls[k] === 2 ? roof : H.cls[k] === 4 ? trim : glass, k2 = H.cls[k] === 3 ? 1 : l, g = 0;
      // polish round 4: the glass tower (heroH) is mostly glass: a pale sky blue-grey by day, a dusk blue at night
      if (H.cls[k] === 3 && s.name === 'heroH') { col = tower.copy(glass).lerp(skyG, night ? 0.35 : 0.6); k2 = 0.9 + 0.2 * H.lum[k]; }
      if (H.cls[k] === 3 && night && H.win[k] < T.winFrac * 1.2) { col = lit[Math.floor(H.win[k] * 97) % 4]; g = 0.5; k2 = 1; }
      c[o * 3] = col.r * k2; c[o * 3 + 1] = col.g * k2; c[o * 3 + 2] = col.b * k2; gl[o] = g;
    }
    geo.attributes.color.needsUpdate = true;
    geo.attributes.aGlow.needsUpdate = true;
  }

  // An instanced set of models with per-instance tints (aTint, repainted on a theme switch) and lit window panes.
  buildingSet(geo, rows, slots) {
    const m = this.instanceSet(geo, this.houseMat || (this.houseMat = lam({ vertexColors: true }, { windows: 'panes', glow: true })), rows);
    const tint = new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, rows.length) * 3), 3);
    geo.setAttribute('aTint', tint);
    m.userData.slots = slots;
    this.bldSets = this.bldSets || [];
    this.bldSets.push(m);
    this.paintBuildings(m);
    return m;
  }
  paintBuildings(m) {
    const a = m.geometry.attributes.aTint, tints = PAL[THEME].bldTints, mul = tmpC.set(P('houseMul')), k = [mul.r, mul.g, mul.b], c = new THREE.Color();
    m.userData.slots.forEach((s, i) => { c.set(tints[Math.floor(s.r * 97) % tints.length]); a.setXYZ(i, c.r * k[0], c.g * k[1], c.b * k[2]); });
    a.needsUpdate = true;
  }

  // The models arrived: swap the stand-ins for Kenney houses, trees, bushes and cars.
  useModels(M) {
    try {
      const houses = ['houseA', 'houseJ', 'houseF'].filter((k) => M[k]); // three kinds, three draws (round 9; houseC and the heavy houseM dropped)
      if (houses.length && this.houseSlots.length) {
        const groups = new Map();
        // p8: houseF (about 650 triangles) is one house in five, the lighter A and J (about 390) two in five each
        const ORDER = ['houseA', 'houseJ', 'houseA', 'houseJ', 'houseF'];
        let hi = 0;
        const pickHouse = () => { const want = ORDER[hi++ % ORDER.length]; return houses.includes(want) ? want : houses[hi % houses.length]; };
        for (const s of this.houseSlots) { const key = pickHouse(s.r); if (!groups.has(key)) groups.set(key, []); groups.get(key).push(s); }
        const rules = [[(r, g, b) => g > r * 1.3 && g > b, 'houseRoof', 0.9]];
        for (const [key, ss] of groups) {
          const geo = M[key].clone();
          geo.userData.rules = rules;
          roleColours(geo, rules);
          const bb = geo.boundingBox, gw = bb.max.x - bb.min.x, gd = bb.max.z - bb.min.z;
          const rows = ss.map((s) => { const k = Math.min(s.w / gw, s.d / gd) * 0.95; return [s.x, 0, s.z, k, k * (0.9 + s.r * 0.25), k, s.rot]; });
          this.buildingSet(geo, rows, ss).userData.geoKey = key;
        }
        this.fallbackHouses.visible = false;
      }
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
          if (k === 'sedan') m.userData.tinted = true;
          this.group.add(m);
          meshes[k] = m;
        }
        this.carMeshes = Object.values(meshes);
        this.group.remove(this.cabBodies);
        this.cabBodies.visible = false;
      }
      this.models = M;
      this.setTheme(THEME);
    } catch (e) {
      console.warn('city: could not use the models', e);
    }
  }

  // The river: rippling indigo water, stone embankments with a rounded cream coping and dark railings, a lamp-lit
  // promenade on the near bank, a chunky three-arch stone bridge on the west, moored boats and a little ferry.
  buildRiver() {
    const { near, far } = this.river, R = this.ring;
    const mid = (near + far) / 2, width = near - far, wide = 140;
    // deep indigo water, darker under the promenade, lifting a touch toward the far bank
    const gc = document.createElement('canvas');
    gc.width = 4; gc.height = 128;
    const gg = gc.getContext('2d'), gr = gg.createLinearGradient(0, 0, 0, 128);
    gr.addColorStop(0, '#ffffff'); gr.addColorStop(0.5, '#d4d8e6'); gr.addColorStop(1, '#a3a9c2');
    gg.fillStyle = gr; gg.fillRect(0, 0, 4, 128);
    const gt = new THREE.CanvasTexture(gc);
    gt.colorSpace = THREE.SRGBColorSpace;
    this.ripple = rippleNormalTexture();
    this.ripple.repeat.set(wide / 3, width / 3);
    this.waterMat = std({ color: P('water'), map: gt, roughness: 0.3, metalness: 0.3, normalMap: this.ripple, normalScale: new THREE.Vector2(0.35, 0.35) });
    const water = new THREE.Mesh(new THREE.PlaneGeometry(wide, width).rotateX(-Math.PI / 2), this.waterMat);
    water.position.set(0, -0.007, mid); // just above the street ground (-0.014)
    this.group.add(water);
    // two slowly drifting layers of soft reflections from the lit far bank, drawn by one additive quad (round 9: one
    // draw instead of two); each layer has its own texture, drift and breathing opacity (uniforms set in update)
    const RU = (this.reflU = { tA: { value: reflectionTexture(31, 0.85) }, tB: { value: reflectionTexture(48, 0.6) }, uOff: { value: new THREE.Vector2() }, uA: { value: new THREE.Vector2(0.46, 0.3) }, uCol: { value: new THREE.Color('#ffffff') }, uT: { value: 0 }, uSpark: { value: 0 }, uSize: { value: new THREE.Vector2(wide, width - 0.5) } });
    // round 10: by day the water sparkles: sun glints, small soft points that wink in and out (uSpark 1 by day)
    const reflMat = new THREE.ShaderMaterial({
      uniforms: Object.assign(RU, { uHazeC: U.uHazeC, uHazeF: U.uHazeF, uFootD: U.uFootD, uFootW: U.uFootW, uFootC: U.uFootC }), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: 'varying vec2 vUv; varying vec2 vFtW; void main() { vUv = uv; vFtW = ( modelMatrix * vec4( position, 1.0 ) ).xz; gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); }',
      fragmentShader: `uniform sampler2D tA; uniform sampler2D tB; uniform vec2 uOff; uniform vec2 uA; uniform vec3 uCol; uniform float uT; uniform float uSpark; uniform vec2 uSize; varying vec2 vUv; varying vec2 vFtW; uniform vec2 uHazeC; uniform vec2 uHazeF;
${FOOT_GLSL}
float spH( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 ); }
void main() {
  vec3 c = texture2D( tA, vec2( vUv.x * 4.0 + uOff.x, vUv.y ) ).rgb * uA.x + texture2D( tB, vec2( vUv.x * 3.0 + uOff.y, vUv.y ) ).rgb * uA.y;
  if ( uSpark > 0.0 ) {
    vec2 m = vUv * uSize * vec2( 3.0, 5.0 ), cell = floor( m ), f = fract( m ) - 0.5;
    float h = spH( cell );
    if ( h > 0.86 ) {
      float tw = pow( max( 0.0, sin( uT * ( 1.3 + 2.0 * fract( h * 17.0 ) ) + h * 80.0 ) ), 6.0 );
      vec2 q = f - ( vec2( spH( cell + 1.7 ), spH( cell + 4.1 ) ) - 0.5 ) * 0.5;
      c += vec3( 1.0, 0.97, 0.9 ) * exp( -dot( q * vec2( 1.0, 2.2 ), q * vec2( 1.0, 2.2 ) ) * 60.0 ) * tw * uSpark * 0.9;
    }
  }
  gl_FragColor = vec4( c * uCol * ( 1.0 - townFoot( vFtW ) ), 1.0 );
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
    });
    const refl = new THREE.Mesh(new THREE.PlaneGeometry(wide, width - 0.5).rotateX(-Math.PI / 2), reflMat);
    refl.position.set(0, -0.005, mid);
    refl.renderOrder = 1;
    this.group.add(refl);
    this.reflBase = [0.46, 0.3];
    const parts = this.street, bx = this.bridgeX, x0 = -wide / 2, x1 = wide / 2;
    // embankments: a stone quay wall down to the water and a fat rounded cream coping on top, both banks
    for (const [ez, s] of [[near, 1], [far, -1]]) {
      parts.push([rbox(wide, 0.2, 0.34, 0.05, 1), TM(0, -0.08, ez - s * 0.1), 'bank']);
      parts.push([rbox(wide, 0.07, 0.3, 0.03, 1), TM(0, 0.02, ez - s * 0.05), 'coping']);
      parts.push([CYL10, TM(0, 0.05, ez - s * 0.2, 0.05, wide, 0.05, 0, 0, Math.PI / 2), 'coping']);
    }
    // the promenade on the near bank and a quay walk on the far bank
    this.walk(parts, 0, near + 0.47, wide, 0.98, 0.2);
    this.walk(parts, 0, far - 0.5, wide, 1.0, 0.2);
    // dark railings on both quays (posts and a round top rail), gapped for the bridge
    for (const [rz, xa, xb] of [[near + 0.12, -58, 66], [far - 0.14, -58, 66]]) {
      for (const [a, b] of [[xa, bx - 0.75], [bx + 0.75, xb]]) {
        parts.push([CYL6, TM((a + b) / 2, 0.27, rz, 0.016, b - a, 0.016, 0, 0, Math.PI / 2), 'iron'], [CYL6, TM((a + b) / 2, 0.16, rz, 0.01, b - a, 0.01, 0, 0, Math.PI / 2), 'iron']);
        for (let x = a + 0.1; x <= b; x += 0.7) parts.push([CYL6, TM(x, 0.15, rz, 0.014, 0.26, 0.014), 'iron']);
      }
    }
    // promenade lamps and benches facing the water; fewer lamps along the far quay
    for (let x = -32 - 5.4 * 4; x < 62; x += 5.4) { if (Math.abs(x - bx) < 1.4) continue; this.lampAt.push([x, near + 0.3, 0.02]); if (Math.abs(x + 2.3 - bx) > 1.4 && Math.abs(x + 2.3 - (this.b.x1 - 3.4)) > 1.2) parts.push(...benchParts(x + 2.3, 0.02, near + 0.5, Math.PI)); }
    for (let x = -36 - 4.2 * 5; x < 64; x += 4.2) if (Math.abs(x - bx) > 1.4) this.lampAt.push([x, far - 0.3, 0.02]);
    // round 10: festoons of little bulbs strung lamp to lamp along both quays, sagging between the posts (warm white
    // with a peach and a pale blue one now and then; self-lit at night, cream beads by day)
    const OCT = new THREE.OctahedronGeometry(1, 0), fest = (z, xs) => {
      for (let i = 0; i + 1 < xs.length; i++) {
        const a = xs[i], b = xs[i + 1], L = b - a;
        if (L > 7 || (bx > a && bx < b)) continue; // never across the bridge
        const n = Math.round(L / 0.3);
        for (let k = 1; k < n; k++) { const t = k / n, x = a + t * L, y = 0.56 - 0.13 * 4 * t * (1 - t); parts.push([OCT, TM(x, y, z, 0.026, 0.03, 0.026), k % 7 === 3 ? 'festB' : k % 11 === 5 ? 'festC' : 'festA', 1.6]); }
      }
    };
    fest(near + 0.3, this.lampAt.filter((l) => Math.abs(l[1] - (near + 0.3)) < 0.01).map((l) => l[0]).sort((a, b) => a - b));
    fest(far - 0.3, this.lampAt.filter((l) => Math.abs(l[1] - (far - 0.3)) < 0.01).map((l) => l[0]).sort((a, b) => a - b));
    // the bridge: a chunky stone viaduct with three round arches, ramps down to both quays, rounded parapets, lamps
    const L = width + 0.5, ramp = 0.9, top = 0.6, sh = new THREE.Shape();
    sh.moveTo(-L / 2 - ramp, -0.03); sh.lineTo(-L / 2 - ramp, 0.02); sh.quadraticCurveTo(-L / 2 - ramp * 0.3, top, -L / 2, top); sh.lineTo(L / 2, top);
    sh.quadraticCurveTo(L / 2 + ramp * 0.3, top, L / 2 + ramp, 0.02); sh.lineTo(L / 2 + ramp, -0.03); sh.lineTo(L / 2 - 0.05, -0.3); sh.lineTo(-L / 2 + 0.05, -0.3); sh.lineTo(-L / 2 - ramp, -0.03);
    const span = (width - 0.2) / 3, pier = 0.34, aw = span - pier;
    for (let k = 0; k < 3; k++) {
      const c = -width / 2 + 0.1 + span * (k + 0.5), h = new THREE.Path();
      h.moveTo(c - aw / 2, -0.25); h.lineTo(c - aw / 2, 0.02); h.absellipse(c, 0.02, aw / 2, 0.38, Math.PI, 0, true); h.lineTo(c + aw / 2, -0.25); h.lineTo(c - aw / 2, -0.25);
      sh.holes.push(h);
    }
    const bw = 1.5, bridge = new THREE.ExtrudeGeometry(sh, { depth: bw - 0.08, bevelEnabled: true, bevelThickness: 0.04, bevelSize: 0.04, bevelSegments: 2, curveSegments: 14 });
    bridge.translate(0, 0, -(bw - 0.08) / 2);
    bridge.deleteAttribute('uv');
    parts.push([bridge, TM(bx, 0, mid, 1, 1, 1, Math.PI / 2), 'stoneLt']);
    for (const s of [-1, 1]) {
      const px = bx + s * (bw / 2 - 0.06);
      parts.push([rbox(0.12, 0.16, L, 0.05, 1), TM(px, top + 0.08, mid), 'stoneLt'], [CYL10, TM(px, top + 0.17, mid, 0.075, L + 0.04, 0.075, 0, Math.PI / 2), 'coping']);
      for (const k of [-0.5, 0.5]) parts.push([rbox(0.2, 0.26, 0.2, 0.06, 1), TM(px, top + 0.1, mid + k * L), 'stoneLt'], [BALL6, TM(px, top + 0.26, mid + k * L, 0.09, 0.07, 0.09), 'coping']);
      for (const k of [-1, 1]) this.lampAt.push([px, mid + k * span * 0.5, top + 0.24, top]);
    }
    // cutwaters at the foot of each pier
    for (let k = 1; k < 3; k++) { const z = -width / 2 + 0.1 + span * k; parts.push([rbox(bw + 0.1, 0.22, pier + 0.06, 0.08, 1), TM(bx, -0.02, mid + z), 'bank']); }
    // moored boats along the near quay (a tug and a houseboat with lit windows) and a rowboat at the far quay,
    // one vertex-coloured mesh that rocks very gently on the ripples
    // finishing pass: window strips are plain boxes and cabins one bevel step (about 2.2k triangles less)
    const boats = [];
    const tx = this.b.x1 - 3.4, tz = near - 0.55;
    boats.push([slab(1.25, 0.5, 0.2, 0.24, 0.05, 4, 2), TM(tx, -0.04, tz), 'tugHull'], [slab(1.3, 0.55, 0.04, 0.26, 0.015, 4, 1), TM(tx, 0.13, tz), 'tire']);
    boats.push([rbox(0.46, 0.26, 0.36, 0.06, 1), TM(tx - 0.08, 0.3, tz), 'tugCab'], [rbox(0.5, 0.04, 0.4, 0.02, 1), TM(tx - 0.08, 0.44, tz), 'boatRoof']);
    boats.push([BOX, TM(tx - 0.08, 0.33, tz + 0.182, 0.3, 0.07, 0.01), 'boatWin', 1.2], [BOX, TM(tx - 0.08, 0.33, tz - 0.182, 0.3, 0.07, 0.01), 'boatWin', 1.2]);
    boats.push([CYL10, TM(tx + 0.2, 0.42, tz, 0.07, 0.3, 0.07), 'tugHull'], [CYL10, TM(tx + 0.2, 0.58, tz, 0.08, 0.04, 0.08), 'iron']);
    for (const k of [-0.36, 0, 0.36]) boats.push([TIRE, TM(tx + k, 0.06, tz + 0.27), 'tire']);
    const hx = 12.6, hz = near - 0.6;
    boats.push([slab(2.2, 0.66, 0.16, 0.2, 0.04, 4, 2), TM(hx, -0.04, hz), 'houseboat'], [rbox(1.6, 0.34, 0.52, 0.06, 1), TM(hx - 0.1, 0.27, hz), 'tugCab']);
    boats.push([rbox(1.75, 0.05, 0.62, 0.025, 1), TM(hx - 0.1, 0.46, hz), 'boatRoof'], [rbox(0.4, 0.16, 0.4, 0.05, 1), TM(hx + 0.85, 0.2, hz), 'boatWood']);
    for (const [u, lit] of [[-0.6, 1.3], [-0.2, 0], [0.2, 1.1], [0.55, 0]]) for (const sz of [-1, 1]) boats.push([BOX, TM(hx - 0.1 + u, 0.3, hz + sz * 0.262, 0.2, 0.12, 0.01), lit ? 'boatWin' : 'glass', lit]);
    for (const k of [-0.6, 0, 0.6]) boats.push([BALL6, TM(hx + k, 0.5, hz, 0.03, 0.03, 0.03), 'boatWin', 1.4]); // string lights on the roof
    const rx = bx + 3.2, rz = far + 0.45;
    boats.push([slab(0.8, 0.3, 0.1, 0.15, 0.03, 4, 2), TM(rx, -0.03, rz), 'boatWood'], [rbox(0.06, 0.03, 0.26, 0.01, 1), TM(rx - 0.15, 0.07, rz), 'bench'], [rbox(0.06, 0.03, 0.26, 0.01, 1), TM(rx + 0.15, 0.07, rz), 'bench']);
    boats.push([CYL6, TM(rx, 0.09, rz + 0.08, 0.01, 0.6, 0.01, 0.4, 0, Math.PI / 2), 'boatWood']);
    // round 10: more moored along the far quay, each with a line of string lights: a long narrowboat with a row of lit
    // portholes, and a little cabin cruiser with a mast dressed overall
    const bulbs = (pts, n, glow = 1.5) => { for (let k = 0; k <= n; k++) { const t = k / n, i = Math.min(pts.length - 2, Math.floor(t * (pts.length - 1))), u = t * (pts.length - 1) - i, a = pts[i], b = pts[i + 1]; boats.push([BALL4, TM(a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u, 0.028, 0.028, 0.028), k % 5 === 2 ? 'festB' : 'festA', glow]); } };
    const nx = 5.2, nz = far + 0.5;
    boats.push([slab(2.9, 0.48, 0.16, 0.2, 0.04, 4, 2), TM(nx, -0.04, nz), 'houseboat'], [rbox(2.2, 0.26, 0.38, 0.05, 1), TM(nx - 0.15, 0.22, nz), 'tugHull'], [rbox(2.3, 0.04, 0.44, 0.02, 1), TM(nx - 0.15, 0.36, nz), 'boatRoof']);
    for (let k = 0; k < 7; k++) boats.push([CYL8, TM(nx - 1.05 + k * 0.3, 0.24, nz + 0.192, 0.045, 0.01, 0.045, 0, Math.PI / 2), k % 3 === 1 ? 'glass' : 'boatWin', k % 3 === 1 ? 0 : 1.3]);
    boats.push([CYL10, TM(nx + 0.95, 0.42, nz, 0.03, 0.12, 0.03), 'iron'], [rbox(0.34, 0.1, 0.3, 0.03, 1), TM(nx + 1.2, 0.1, nz), 'boatWood']);
    bulbs([[nx - 1.3, 0.4, nz], [nx - 0.3, 0.46, nz], [nx + 0.95, 0.5, nz]], 12);
    const cx2 = 20.5, cz2 = far + 0.52;
    boats.push([slab(1.5, 0.52, 0.2, 0.24, 0.05, 4, 2), TM(cx2, -0.04, cz2), 'ferry'], [rbox(0.62, 0.22, 0.38, 0.07, 1), TM(cx2 - 0.15, 0.26, cz2), 'tugCab'], [rbox(0.7, 0.04, 0.44, 0.02, 1), TM(cx2 - 0.15, 0.38, cz2), 'boatRoof']);
    for (const s of [-1, 1]) boats.push([BOX, TM(cx2 - 0.15, 0.29, cz2 + s * 0.192, 0.4, 0.07, 0.01), 'boatWin', 1.2]);
    boats.push([CYL6, TM(cx2 + 0.15, 0.75, cz2, 0.014, 1.0, 0.014), 'iron']);
    bulbs([[cx2 - 0.72, 0.18, cz2], [cx2 + 0.15, 1.24, cz2], [cx2 + 0.74, 0.18, cz2]], 14);
    this.boats = this.vc(boats);
    this.boatAt = [[tx, tz, 1.5], [hx, hz, 2.3], [rx, rz, 1.0], [nx, nz, 2.8], [cx2, cz2, 1.6]]; // ripple rings round the moored boats (decals)
    // a little ferry crossing the river: a cream hull, a cabin with a lit window band, a wheelhouse and string lights
    // from bow to stern over a short mast (round 10; was a glowing box)
    const fp = [[slab(1.7, 0.56, 0.22, 0.26, 0.05, 4, 2), TM(0, -0.05, 0), 'ferry'], [rbox(1.1, 0.24, 0.44, 0.07, 2), TM(-0.12, 0.28, 0), 'tugCab'], [rbox(1.2, 0.04, 0.5, 0.02, 1), TM(-0.12, 0.42, 0), 'ferryDeck']];
    for (const s of [-1, 1]) fp.push([rbox(0.9, 0.08, 0.01, 0.005, 1), TM(-0.12, 0.31, s * 0.222), 'boatWin', 1.25]);
    fp.push([rbox(0.26, 0.16, 0.3, 0.05, 1), TM(0.3, 0.5, 0), 'tugCab'], [rbox(0.24, 0.05, 0.02, 0.01, 1), TM(0.43, 0.52, 0), 'boatWin', 1.2], [CYL6, TM(0.05, 0.72, 0, 0.012, 0.6, 0.012), 'iron']);
    for (let k = 0; k <= 14; k++) { const t = k / 14, x = -0.85 + t * 1.7, y = 0.2 + 0.82 * (1 - Math.abs(x - 0.05) / 0.9); fp.push([BALL4, TM(x, Math.max(0.2, y), 0, 0.026, 0.026, 0.026), k % 4 === 2 ? 'festB' : 'festA', 1.5]); }
    const ferry = this.vc(fp);
    ferry.position.set(-20, -0.05, mid + width * 0.1);
    this.ferry = ferry;
    // the lamps mirrored on the water: soft vertical streaks under every quay and bridge lamp, plus a few loose ones
    this.streakAt = [];
    // round 10: 140 of them (was 80): the far quay's lamps and its festoons, the moored boats' lights, each with its
    // own strength (instance colour), long and thin like light on slow water
    const NS = 140, st = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), footFade(new THREE.MeshBasicMaterial({ map: cookieTexture(), color: '#ffcf96', transparent: true, opacity: 0.2, depthWrite: false, blending: THREE.AdditiveBlending, fog: false })), NS);
    this.streaks = st;
    this.streakLayout = () => {
      const o = new THREE.Object3D(), rnd = mulberry(77), rows = [];
      for (const [x, z, gy] of this.lampAt) {
        if (Math.abs(z - (near + 0.3)) < 0.05) rows.push([x, near - 0.95, 0.5, 1.7, 1]);
        else if (Math.abs(z - (far - 0.3)) < 0.05) { rows.push([x, far + 1.05, 0.36, 1.9, 1.1]); rows.push([x + 2.1, far + 0.75, 0.16, 1.1, 0.55]); }
        else if (gy > 0.3) rows.push([x + Math.sign(x - this.bridgeX) * 0.4, z, 0.4, 1.0, 1]);
      }
      for (const [bx2, bz2, s] of this.boatAt || []) if (bz2 < (near + far) / 2) rows.push([bx2, bz2 + 0.75, 0.22 * s, 1.1, 0.8]);
      // and the far bank's windows, faint and thin, in the far half of the river
      while (rows.length < NS) { const zz = far + 0.6 + rnd() * width * 0.4; rows.push([-30 + rnd() * 70, zz, 0.08 + rnd() * 0.16, 0.6 + rnd() * 0.7, 0.2 + 0.35 * rnd()]); }
      rows.slice(0, NS).forEach(([x, z, sx, sz, k], i) => { o.position.set(x, -0.0025, z); o.scale.set(sx, 1, sz); o.updateMatrix(); st.setMatrixAt(i, o.matrix); st.setColorAt(i, tmpC.setScalar(k)); });
      st.instanceMatrix.needsUpdate = true;
      st.instanceColor.needsUpdate = true;
    };
    st.renderOrder = 2;
    this.group.add(st);
  }

  buildCabs() {
    const r = this.ring;
    // a rectangular loop around the block; cars drive clockwise in the outer lane. Each car keeps its distance from
    // the one in front, so none drives through another.
    const lane = 0.3;
    const pts = [[r.x0 - lane, r.z0 - lane], [r.x1 + lane, r.z0 - lane], [r.x1 + lane, r.z1 + lane], [r.x0 - lane, r.z1 + lane]];
    this.loop = pts;
    this.loopLen = pts.reduce((L, p, i) => L + Math.hypot(pts[(i + 1) % 4][0] - p[0], pts[(i + 1) % 4][1] - p[1]), 0);
    this.streakLayout();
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
    this.cabBodies = new THREE.InstancedMesh(body, this.carMat, n);
    this.cabLights = new THREE.InstancedMesh(lights, this.vcMat, n);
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
    this.paintHeroes();
    for (const [m, roles] of this.recolour) { roles.forEach((r, i) => m.setColorAt(i, this.roleColor(r))); m.instanceColor.needsUpdate = true; }
    this.paintRoofs();
    if (this.nearBlocks) this.paintRoofs(this.nearBlocks);
    for (const m of this.bldSets || []) { this.paintBuildings(m); if (m.geometry.userData.rules) roleColours(m.geometry, m.geometry.userData.rules); }
    for (const m of this.carMeshes || []) {
      roleColours(m.geometry, m.geometry.userData.rules);
      if (m.userData.tinted) { for (let j = 0; j < m.count; j++) m.setColorAt(j, tmpC.set(T.carTints[j % 4])); m.instanceColor.needsUpdate = true; }
    }
    this.groundMat.color.set(T.ground);
    this.liftK = -1; this.liftStreets();
    this.lawnMat?.color.set(T.grass);
    U.uParkI.value = night ? 1 : 0;
    this.bldMat.color.set(T.bldMul);
    U.uWinI.value = T.winI; U.uWinFrac.value = T.winFrac; U.uGlassMix.value = T.glassMix; U.uGlass.value.set(T.glass);
    T.win.forEach((c, i) => U[`uWin${i}`].value.set(c));
    U.uGlowI.value = night ? 1 : 0.15;
    this.glows.visible = night;
    if (this.decals) this.decals.visible = night;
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
    U.uHazeB.value.set(night ? 33 : 32, BACKDROP + 0.6);
    U.uHazeL.value.set(night ? 37 : 39, BACKDROP + 2);
    // finishing pass: by day the haze never quite swallows the far bank's back streets, which meet the backdrop's
    // painted town (skyline.js carries its nearest row below the horizon), so no flat band of haze lies between them
    U.uHazeMax.value = night ? 0.5 : 0.3; // polish round 7: only the aerial tint; the melt at the horizon is townFoot's
    U.uHaze.value.set(AIR[THEME]); U.uFootC.value.set(FOOT[THEME]); U.uFootW.value = night ? 9 : 11.5;
    if (this.farMat) this.paintFar();
    if (this.nearGroundMat) this.paintNear();
    U.uHazeR.value.copy(U.uHazeB.value);
    this.waterMat.color.set(T.water);
    this.waterMat.roughness = night ? 0.72 : 0.7; this.waterMat.metalness = 0; this.waterMat.normalScale.setScalar(night ? 0.14 : 0.2); this.waterMat.envMapIntensity = night ? 0.8 : 0.35; // polish round 7: flatter at night (seen from the south-west the moonlight glared on it like foil)
    this.streaks.material.color.set(night ? '#ffcf96' : '#fff6e2');
    this.reflU.uCol.value.set(night ? '#ffffff' : '#fff0d0'); this.reflBase = night ? [0.5, 0.34] : [0.12, 0.08];
    this.reflU.uSpark.value = night ? 0 : 1;
    if (view === 'floor') this.setView('floor', lot);
  }

  // ---------- level of detail (visual round 9) ----------
  // setView('floor', lotIndex): the floor camera looks down into one building; it never sees the far city, the
  // boats or the far quay, and the town further than LOD_R from that lot is a few pixels at the panel's top edge. Those
  // are hidden, and every instanced set of the town (houses, trees, lamps and their pools) is compacted to the
  // instances near the lot. setView('block'): everything. Idempotent; scene3d calls it (guarded) on every view change.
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
    for (const m of [this.blocks, this.roofs, this.landmarkMesh, this.boats, this.ferry, this.farGround, this.farTrees, this.marks]) if (m) m.visible = !floor;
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
    for (const m of [...(this.trees || []), ...(this.bldSets || []), this.fallbackHouses, this.poles, this.glows, this.nearBlocks, this.nearRoofs, this.parked]) if (m) cullSet(m, keep && m === this.nearRoofs ? (x, z) => z > farZ && keep(x, z) : (this.trees || []).includes(m) ? keepTree : keep);
    if (!floor) for (const m of [this.blocks, this.farTrees]) if (m) cullSet(m, null);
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
    for (const m of [...(this.trees || []), this.farTrees, this.blocks, this.poles, this.glows, this.nearBlocks, this.nearRoofs, this.parked]) if (m) cullSet(m, keep);
  }

  // Polish round 7: the floor view's crisp night grade crushes the streets round the building to near-black navy (the
  // block view's softer one does not), so there the paving itself is a warmer, lighter slate; eased with the view.
  liftStreets() {
    const k = this.night ? U.uFogK.value : 0;
    if (k === this.liftK) return;
    this.liftK = k;
    const lift = (m, base, L) => m && m.color.set(base).multiply(tmpC.setRGB(1 + L[0] * k, 1 + L[1] * k, 1 + L[2] * k));
    lift(this.groundMat, PAL[THEME].ground, STREET_LIFT);
    lift(this.vcMat, '#ffffff', KERB_LIFT);
  }

  update(dt) {
    this.time += dt;
    const t = this.time;
    // polish round 3: by day the floor view's distance fog takes only half (the far corner of the panel was washed
    // toward white); at night it stays whole, the dusk eats the town
    U.uFogK.value += ((this.view === 'floor' ? (this.night ? 1 : 0.5) : 0) - U.uFogK.value) * Math.min(1, dt * 2);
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
    this.streaks.material.opacity = (this.night ? 0.2 : 0.06) + Math.sin(t * 1.7) * 0.03;
    const RU = this.reflU, rb = this.reflBase;
    RU.uOff.value.set((t * 0.0028) % 1, (t * -0.004) % 1);
    RU.uT.value = t;
    RU.uA.value.set(rb[0] * (0.88 + Math.sin(t * 0.9) * 0.12), rb[1] * (0.88 + Math.sin(t * 1.4 + 2) * 0.12));
    this.ripple.offset.set((t * 0.012) % 1, (t * 0.02) % 1);
    if (this.boats) this.boats.position.y = Math.sin(t * 1.1) * 0.008;
    if (this.ferry) { this.ferry.position.x = -18 + ((t * 0.5) % 48); this.ferry.position.y = -0.05 + Math.sin(t * 1.5) * 0.012; }
    U.uTime.value = t;
    // floor view: an orbit turned the camera more than about 25 degrees since the last cull, so cull again
    if (this.view === 'block') this.cullBlock();
    if (this.view === 'floor') { const f = U.uHazeF.value; if (f.x * this.cullF.x + f.y * this.cullF.y < 0.9) this.applyView(this.viewLot); }
    if (dec) {
      const n = this.cabs.length;
      if (this.ferry) { DM.makeTranslation(this.ferry.position.x - 0.62 - 1.6, -0.004, this.ferry.position.z); DM.scale(this.wakeS); dec.setMatrixAt(n, DM); }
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
    const n = this.cabs.length, rows = n + 1 + this.boatAt.length;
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
    geo.setAttribute('aD', new THREE.InstancedBufferAttribute(aD, 4));
    const dec = new THREE.InstancedMesh(geo, mat, rows);
    dec.frustumCulled = false;
    dec.renderOrder = 2;
    dec.userData.noCast = true;
    this.coneLocal = new THREE.Matrix4().compose(new THREE.Vector3(0.95, 0.012, 0), new THREE.Quaternion(), new THREE.Vector3(1.3, 1, 0.95));
    this.decalM = new THREE.Matrix4();
    this.wakeS = new THREE.Vector3(3.2, 1, 1.5);
    const o = new THREE.Object3D();
    this.boatAt.forEach(([x, z, s], i) => { o.position.set(x, -0.004, z); o.scale.set(s * 1.6, 1, s); o.updateMatrix(); dec.setMatrixAt(n + 1 + i, o.matrix); });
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
