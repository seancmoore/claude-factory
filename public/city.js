// The quiet dusk town around the factory: a calm model-railway town at blue hour that frames the three factories.
// Streets with raised curbs, zebra crossings, street trees in planters and stubby lantern lamps; cars on the ring
// road; pocket parks with rounded trees, flower beds and a fountain; a stone embankment, an arched bridge and moored
// boats on the river; and across it a loose, low city of soft rounded blocks that steps up gently into the haze, with
// varied roofs (flat in five colours, pitched and hipped by the water, gardens and tanks) and six hand-placed landmarks.
//
// Look: darker and lower in contrast than the factory, so the factory stays the brightest, warmest thing in frame.
// Every colour lives in PAL below (night and day); materials are vertex or instance coloured from it and repainted on
// a theme switch. The far city is procedural (rounded prisms with a few soft lit windows drawn in the shader); houses,
// trees and cars are Kenney models (CC0) from assets/models/city.glb, loaded in the background: until they arrive (or
// if they never do) the city draws its own procedural stand-ins.

import * as THREE from './vendor/three.module.js';
import { Skyline } from './skyline.js';

const TAU = Math.PI * 2;

// ---------- palette: the one table to tune ----------
// role -> colour. Vertex-coloured meshes are painted from it; see paintRoles().
export const PAL = {
  night: {
    ground: '#24222f', road: '#201e2a', sidewalk: '#3a3747', curb: '#4d4859', lane: '#b4ac99', lamp: '#ffc98a', lampHead: '#ffd9a8', pole: '#2c2a38',
    grass: '#3a5646', grassEdge: '#3a5546', path: '#6e6676', pathEdge: '#8a8072', foliage: '#4a7a68', foliage2: '#55856c', foliage3: '#42706a', trunk: '#5a463f',
    bench: '#7a5b45', iron: '#2a2836', stone: '#5f5b6c', stoneLt: '#7d788a', pond: '#1d2b4b', water: '#1a2744', bank: '#545062', coping: '#8d8698',
    fountain: '#7d9cbc', soil: '#3b3236', flowerA: '#c48a98', flowerB: '#d8c9a4', flowerC: '#9a8cc0', planter: '#5d5869', shelter: '#3d3b4d', shelterGlass: '#6d7a9a', hydrant: '#9a5a5e', manhole: '#2b2935',
    // city blocks: wall tints (instance colours), roofs stay dusky and matte
    bldMul: '#ffffff', bldTints: ['#837f9c', '#8e8394', '#7a8199', '#928b84', '#7f8a94', '#8a819e'], bldCap: '#a39cb0', bldDetail: '#55526a',
    houseRoof: '#5c4a52', glass: '#262a40', houseMul: '#b4b1c4',
    // far city roofs (visual round 8): terracotta, slate blue, sage, warm grey, plum grey (HSL saturation <= 35 %)
    roofs: ['#6b4a48', '#414a66', '#4a5a4b', '#544c4e', '#574a5e'], garden: '#3d5a49',
    // landmarks across the river
    lmStone: '#8a8196', lmBrick: '#7a504b', lmRoofA: '#6b4a48', lmRoofB: '#4f6b66', lmSlate: '#454c66', lmIron: '#3a3848', lmDeco: '#867c96',
    lmClock: '#ffe2b0', lmRed: '#ff5a4a', lmLight: '#ffc98a', lmWin: '#ffcf96', lmWheel: '#d8cfc0', lmGondA: '#c98f7a', lmGondB: '#8193b8',
    win: ['#ffc98a', '#ffd6a0', '#ffb36e', '#b8c6ff'], winI: 1.05, winFrac: 0.15, glassMix: 0.42,
    cab: '#c9a55c', van: '#7f93a6', carPaint: '#d0cac0', cabDark: '#2a2934', headlight: '#ffe2b0', tail: '#ff5a4a',
    carTints: ['#8e5f5c', '#5f7187', '#7d8a78', '#b7b0a6'],
    tugHull: '#6a3f3d', tugCab: '#d8cfc0', boatWood: '#8a6248', houseboat: '#5f7183', boatRoof: '#46445a', boatWin: '#ffcf96',
    tank: '#7d5a43', tankDk: '#5b4232', tire: '#22222c',
    ferry: '#e4ddd0', ferryDeck: '#b9876b',
  },
  day: {
    ground: '#b8b2a5', road: '#afa99d', sidewalk: '#e2d9c8', curb: '#efe8da', lane: '#f4eee0', lamp: '#fff1d6', lampHead: '#f4ead8', pole: '#5d5a68',
    grass: '#8fb27a', grassEdge: '#9cb888', path: '#e8dcc4', pathEdge: '#f2ead8', foliage: '#6f9a6a', foliage2: '#83aa72', foliage3: '#5f8c68', trunk: '#8b6a55',
    bench: '#b08560', iron: '#4a4858', stone: '#c9c0b0', stoneLt: '#ddd5c6', pond: '#86a3b8', water: '#7393b0', bank: '#bdb3a2', coping: '#ece4d4',
    fountain: '#a9c6dc', soil: '#7d6a5c', flowerA: '#d49aa6', flowerB: '#efe2bd', flowerC: '#ad9fd0', planter: '#c9c0b0', shelter: '#6a6878', shelterGlass: '#b4c6d6', hydrant: '#b46a68', manhole: '#7e786f',
    bldMul: '#ffffff', bldTints: ['#d8cbbd', '#cfd3c4', '#c6ced8', '#dcd2bb', '#d5c8cf', '#c8d4cf'], bldCap: '#efe8dc', bldDetail: '#bdb8b8',
    houseRoof: '#b88a7c', glass: '#8ea6c0', houseMul: '#ffffff',
    roofs: ['#c08c7c', '#8d9cb3', '#9cae95', '#b3aaa3', '#ab9db2'], garden: '#8fb07e',
    lmStone: '#e4d9c8', lmBrick: '#b07a6e', lmRoofA: '#c08c7c', lmRoofB: '#8fb0a6', lmSlate: '#8d9cb3', lmIron: '#6a6776', lmDeco: '#ddd0c2',
    lmClock: '#f6efe2', lmRed: '#e0574a', lmLight: '#f4ead8', lmWin: '#a9bccf', lmWheel: '#f3ede2', lmGondA: '#d49aa6', lmGondB: '#8ea4bd',
    win: ['#ffe9c2', '#ffe0b0', '#ffd49a', '#dfe8ff'], winI: 0, winFrac: 0.15, glassMix: 0.38,
    cab: '#dcbc6e', van: '#9fb2c2', carPaint: '#f1ede6', cabDark: '#3a3946', headlight: '#fff6e0', tail: '#e0574a',
    carTints: ['#c98a84', '#8ea4bd', '#a9b79e', '#ece6dc'],
    tugHull: '#9a5a55', tugCab: '#f3ede2', boatWood: '#b98d68', houseboat: '#8ea4b8', boatRoof: '#7d7a8c', boatWin: '#f6e6c4',
    tank: '#a9815f', tankDk: '#86644a', tire: '#2c2c36',
    ferry: '#f6f1e6', ferryDeck: '#d9a07e',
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
  uHaze: { value: new THREE.Color('#191630') }, uHazeC: { value: new THREE.Vector2() }, uHazeR: { value: new THREE.Vector2(30, 60) }, uHazeB: { value: new THREE.Vector2(30, 60) }, uHazeL: { value: new THREE.Vector2(40, 72) },
  uWinI: { value: 1 }, uGlassMix: { value: 0.75 }, uWinFrac: { value: 0.15 }, uGlass: { value: new THREE.Color('#262a40') }, uGlowI: { value: 1 },
  uWin0: { value: new THREE.Color() }, uWin1: { value: new THREE.Color() }, uWin2: { value: new THREE.Color() }, uWin3: { value: new THREE.Color() },
  uTime: { value: 0 },
};
// opts: haze (fade with distance), glow (aGlow self-lit vertex colour), windows: 'blocks' (the procedural city blocks:
// instanced unit prisms, windows laid out per facade in the block's own frame) or 'panes' (models whose small glass
// panes carry an aGlow random: a few of them light up at night)
function patch(mat, opts = {}) {
  const { haze = true, glow = false, windows = false } = opts;
  const blocks = windows === 'blocks', panes = windows === 'panes';
  // haze range: R (the town), B (far buildings), L (the landmarks, which keep their silhouette further out)
  const range = opts.range || (blocks || panes ? 'B' : 'R');
  mat.customProgramCacheKey = () => `city${+haze}${+glow}${blocks ? 'b' : panes ? 'p' : ''}${range}`;
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    let v = sh.vertexShader, f = sh.fragmentShader;
    v = v.replace('#include <common>', `#include <common>
varying vec3 vHzW;
${glow || panes ? 'attribute float aGlow; varying float vGlow;' : ''}
${panes ? 'attribute vec3 aTint; varying vec3 vTint; varying vec3 vHzN; varying float vSeed;' : ''}
${blocks ? 'varying vec3 vLoc; varying vec3 vDim; varying vec3 vLN; varying float vSeed; attribute vec3 aRoof; varying vec3 vRoof;' : ''}`);
    v = v.replace('#include <project_vertex>', `#include <project_vertex>
{
  vec4 hzw = vec4( transformed, 1.0 );
  #ifdef USE_INSTANCING
  hzw = instanceMatrix * hzw;
  #endif
  hzw = modelMatrix * hzw;
  vHzW = hzw.xyz;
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
uniform vec3 uHaze; uniform vec2 uHazeC; uniform vec2 uHazeR; uniform vec2 uHazeB; uniform vec2 uHazeL;
${glow || panes ? 'varying float vGlow; uniform float uGlowI;' : ''}
${panes || blocks ? `uniform float uWinI; uniform float uGlassMix; uniform float uWinFrac; uniform vec3 uGlass; uniform vec3 uWin0; uniform vec3 uWin1; uniform vec3 uWin2; uniform vec3 uWin3;
float hzHash( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 ); }` : ''}
${panes ? 'varying vec3 vTint; varying vec3 vHzN; varying float vSeed;' : ''}
${blocks ? 'varying vec3 vLoc; varying vec3 vDim; varying vec3 vLN; varying float vSeed; varying vec3 vRoof; uniform float uTime;' : ''}`);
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
  float wLit = step( wH, uWinFrac * ( 0.5 + vSeed ) );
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
    if (haze) f = f.replace('#include <fog_fragment>', `#include <fog_fragment>
  gl_FragColor.rgb = mix( gl_FragColor.rgb, uHaze, smoothstep( uHaze${range}.x, uHaze${range}.y, length( vHzW.xz - uHazeC ) ) );`);
    sh.vertexShader = v; sh.fragmentShader = f;
  };
  return mat;
}
const std = (o = {}, p = {}) => patch(new THREE.MeshStandardMaterial({ roughness: 0.85, metalness: 0, ...o }), p);
// the town is set dressing: matte Lambert shading is plenty and far cheaper per pixel than PBR on this GPU
const lam = (o = {}, p = {}) => { const { roughness, metalness, ...rest } = o; return patch(new THREE.MeshLambertMaterial(rest), p); };

// soft round light cookie (white centre, smooth falloff) for lamp pools and window spill
function cookieTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.25, 'rgba(255,255,255,0.62)'); gr.addColorStop(0.55, 'rgba(255,255,255,0.2)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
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
    const s = Math.sin(((x + Math.sin((y / N) * TAU) * 2) / N) * TAU * 2), k = (236 + s * 9 + (vn[y * N + x] - 0.5) * 16) | 0, i = (y * N + x) * 4;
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
let modelsPromise = null;
// Resolves to { name: BufferGeometry (float, in model space, base at y = 0) } or null. Never rejects.
function loadModels() {
  if (!modelsPromise) {
    modelsPromise = import('./vendor/addons/loaders/GLTFLoader.js')
      .then(({ GLTFLoader }) => new GLTFLoader().loadAsync(MODEL_URL))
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
const BLOB = new THREE.SphereGeometry(1, 10, 7);
const TREES = {
  round: [['foliage', [0, 0.6, 0, 0.31, 0.27], [0.13, 0.76, -0.05, 0.22, 0.2], [-0.13, 0.71, 0.09, 0.2, 0.18]]],
  tall: [['foliage2', [0, 0.62, 0, 0.23, 0.3], [0.03, 0.92, 0.01, 0.17, 0.22]]],
  cone: [['foliage3', [0, 0.5, 0, 0.27, 0.19], [0, 0.71, 0, 0.2, 0.16], [0, 0.88, 0, 0.12, 0.12]]],
  bush: [['foliage2', [0, 0.12, 0, 0.24, 0.16], [0.13, 0.1, 0.07, 0.16, 0.12], [-0.1, 0.09, -0.08, 0.14, 0.1]]],
};
function treeGeometry(kind) {
  const [[role, ...blobs]] = TREES[kind], parts = [];
  if (kind !== 'bush') parts.push([CYL8, TM(0, 0.22, 0, 0.042, 0.44, 0.042), 'trunk']);
  for (const [x, y, z, r, h] of blobs) parts.push([BLOB, TM(x, y, z, r, h, r), role]);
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
    [CYL8, TM(x, y + 0.03, z, 0.07, 0.06, 0.07), 'pole'], [TAPER, TM(x, y + 0.27, z, 0.034, 0.44, 0.034), 'pole'], [CYL8, TM(x, y + 0.5, z, 0.052, 0.035, 0.052), 'pole'],
    [CYL8, TM(x, y + 0.585, z, 0.06, 0.13, 0.06), 'lampHead', 1.7], [DOME8, TM(x, y + 0.648, z, 0.085, 0.05, 0.085), 'pole'], [BALL4, TM(x, y + 0.705, z, 0.018, 0.018, 0.018), 'pole'],
  ];
}
function benchParts(x, y, z, ry) {
  const out = [], c = Math.cos(ry), s = Math.sin(ry), at = (u, w) => [x + u * c + w * s, z - u * s + w * c];
  const [sx, sz] = at(0, 0), [bx, bz] = at(0, -0.075);
  out.push([rbox(0.5, 0.035, 0.15, 0.014), TM(sx, y + 0.14, sz, 1, 1, 1, ry), 'bench'], [rbox(0.5, 0.11, 0.03, 0.012), TM(bx, y + 0.22, bz, 1, 1, 1, ry), 'bench']);
  for (const e of [-0.2, 0.2]) { const [lx, lz] = at(e, -0.01); out.push([rbox(0.035, 0.13, 0.15, 0.01), TM(lx, y + 0.065, lz, 1, 1, 1, ry), 'iron']); }
  return out;
}

export class City {
  // layout: { lots: [{ x0, x1, z0, z1, roadZ }], truckReach, streets: [{ x }], parks: [{ x0, x1, z0, z1 }] } in meters.
  // Each lot is one factory footprint; its truck drives east along z = roadZ, up to truckReach past the lot edge.
  // The ring road (where the cars loop) goes around the whole block and stays east of every truck's turning point,
  // so no car ever crosses a truck road. opts.roadMat is accepted for compatibility; the city paints its own asphalt.
  constructor(scene, layout, opts = {}) {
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
    this.buildStreets();
    this.buildSkyline();
    this.buildCabs();
    this.buildLife();
    loadModels().then((m) => { if (m) this.useModels(m); });
  }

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
    this.skyline = new Skyline(this.scene, { radius: 62, height: 40, haze: U.uHaze });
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
    this.hideUnderlay = () => { for (const o of this.scene.children) if (o.isMesh && o !== g && o.rotation.x !== 0 && Math.abs(o.position.y + 0.02) < 0.005 && o.geometry && (o.geometry.parameters?.radius >= 50 || o.geometry.parameters?.width >= 100)) o.visible = false; };
  }

  // True when (x, z) lies on a truck road (with a margin): nothing is planted there.
  onRoad(x, z, margin = 1) { return this.roads.some((r) => x > r.xa - 0.2 && x < r.xb + margin && Math.abs(z - r.z) < margin); }

  // A raised sidewalk: a lighter rounded curb slab with the paving inset on top (w along x, d along z).
  walk(parts, cx, cz, w, d, r = 0.3) {
    parts.push([slab(w, d, 0.045, r, 0.02, 3, 2), TM(cx, -0.03, cz), 'curb'], [slab(w - 0.09, d - 0.09, 0.045, Math.max(0.05, r - 0.045), 0.012, 3, 1), TM(cx, -0.026, cz), 'sidewalk']);
  }

  buildStreets() {
    const ring = this.ring, o = new THREE.Object3D(), parts = this.street, RW = this.RW, WK = this.WALK, rnd = mulberry(314);
    // raised sidewalks with soft rounded curbs right around each factory, and the truck roads laid over them
    for (const l of this.lots) this.walk(parts, (l.x0 + l.x1) / 2, (l.z0 + l.z1) / 2, l.x1 - l.x0 + 1.4, l.z1 - l.z0 + 1.4, 0.45);
    for (const r of this.roads) parts.push([slab(r.xb - r.xa, 1.5, 0.02, 0.3, 0.008, 3, 1), TM((r.xa + r.xb) / 2, -0.008, r.z), 'road']);
    // the outer sidewalks along the far side of the ring road (west, south and east; the north side is the promenade)
    const ox0 = ring.x0 - RW - WK / 2, ox1 = ring.x1 + RW + WK / 2, oz1 = ring.z1 + RW + WK / 2, nz = this.river.near;
    this.walk(parts, ox0, (nz + ring.z1 + RW + WK) / 2, WK, ring.z1 + RW + WK - nz, 0.2);
    this.walk(parts, (ring.x0 + ring.x1) / 2, oz1, ring.x1 - ring.x0 + 2 * RW, WK, 0.2);
    this.walk(parts, ox1, (nz + ring.z1 + RW + WK) / 2, WK, ring.z1 + RW + WK - nz, 0.2);
    // street lamps: fewer and stubby, along the north, west and east sides, none where a truck drives
    const lamps = this.lampAt;
    for (const l of this.lots) {
      for (let x = l.x0 + 0.6; x <= l.x1 - 0.4; x += 4.4) lamps.push([x, l.z0 - 0.5, 0.01]);
      for (let z = l.z0 + 2.2; z <= l.z1 - 1.8; z += 4.2) { lamps.push([l.x0 - 0.5, z, 0.01]); lamps.push([l.x1 + 0.5, z, 0.01]); }
    }
    for (const p of this.parks) for (const [u, v] of [[0.28, 0.3], [0.72, 0.7]]) lamps.push([p.x0 + (p.x1 - p.x0) * u, p.z0 + (p.z1 - p.z0) * v, 0.06]);
    for (let z = ring.z0 + 3; z < ring.z1 - 1; z += 7.4) lamps.push([ox0 + 0.12, z, 0.02]);
    for (let x = ring.x0 + 2.6; x < ring.x1; x += 7.6) lamps.push([x, oz1 - 0.12, 0.02]);
    for (let z = ring.z0 + 2.6; z < ring.z1; z += 7.6) if (!this.onRoad(ox1, z, 1.2)) lamps.push([ox1 - 0.12, z, 0.02]);
    const lit = lamps.filter(([x, z]) => !this.onRoad(x, z));
    this.lampAt = lit;
    const lampG = mergeParts(lampParts(0, 0, 0));
    this.painted.push(lampG);
    this.poles = new THREE.InstancedMesh(lampG, this.vcMat, lit.length);
    // warm, soft pools of light on the paving (additive cookies), each a little different in size and strength
    this.cookieMat = new THREE.MeshBasicMaterial({ map: cookieTexture(), color: '#ffffff', transparent: true, opacity: 0.28, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, toneMapped: false });
    this.glows = new THREE.InstancedMesh(new THREE.PlaneGeometry(1.7, 1.7).rotateX(-Math.PI / 2), this.cookieMat, lit.length);
    this.glows.renderOrder = 1;
    const pool = new THREE.Color('#ffc98a');
    lit.forEach(([x, z, gy, py = gy], i) => {
      o.position.set(x, gy, z); o.scale.setScalar(1); o.rotation.set(0, 0, 0); o.updateMatrix(); this.poles.setMatrixAt(i, o.matrix);
      const s = 0.8 + rnd() * 0.45;
      o.position.set(x + (rnd() - 0.5) * 0.12, py + 0.006, z + (rnd() - 0.5) * 0.12); o.scale.set(s, 1, s * (0.9 + rnd() * 0.2)); o.rotation.set(0, rnd() * TAU, 0); o.updateMatrix(); this.glows.setMatrixAt(i, o.matrix);
      this.glows.setColorAt(i, tmpC.copy(pool).multiplyScalar(0.72 + rnd() * 0.4));
    });
    this.group.add(this.poles, this.glows);
    // street trees in round planters, benches, a bus shelter, bollards and hydrants: sparse, all in the street mesh
    const busy = [[ring.x0 + 7.4, oz1], [ox0, ring.z0 + 9.7]];
    const planter = (x, z, s = 1) => { if (lit.some((l) => Math.hypot(l[0] - x, l[1] - z) < 0.7) || busy.some((b) => Math.hypot(b[0] - x, b[1] - z) < 0.9) || this.onRoad(x, z, 0.9)) return; parts.push([CYL10, TM(x, 0.06, z, 0.17, 0.12, 0.17), 'planter'], [CYL10, TM(x, 0.12, z, 0.14, 0.012, 0.14), 'soil']); this.treeAt.push([x, 0.12, z, 0.75 * s, rnd(), rnd()]); };
    const bollard = (x, z) => parts.push([CYL10, TM(x, 0.08, z, 0.035, 0.16, 0.035), 'iron'], [DOME, TM(x, 0.16, z, 0.035, 0.03, 0.035), 'iron']);
    const hydrant = (x, z) => parts.push([CYL10, TM(x, 0.08, z, 0.04, 0.16, 0.04), 'hydrant'], [DOME, TM(x, 0.16, z, 0.045, 0.04, 0.045), 'hydrant'], [CYL10, TM(x, 0.1, z, 0.07, 0.025, 0.025, 0, 0, Math.PI / 2), 'hydrant']);
    const shelter = (x, z, ry) => {
      const c = Math.cos(ry), s = Math.sin(ry), at = (u, w) => [x + u * c + w * s, z - u * s + w * c];
      const [rx, rz] = at(0, 0), [gx, gz] = at(0, -0.14);
      parts.push([rbox(0.9, 0.035, 0.36, 0.015), TM(rx, 0.47, rz, 1, 1, 1, ry), 'shelter'], [rbox(0.86, 0.36, 0.02, 0.008), TM(gx, 0.27, gz, 1, 1, 1, ry), 'shelterGlass', 0.12]);
      for (const e of [-0.42, 0.42]) { const [px, pz] = at(e, -0.14); parts.push([rbox(0.03, 0.46, 0.03, 0.01), TM(px, 0.23, pz, 1, 1, 1, ry), 'shelter']); }
      parts.push(...benchParts(...at(0, -0.04).flatMap((v, k) => (k ? [v] : [v, 0])), ry));
      const [lx, lz] = at(0, 0.05);
      parts.push([rbox(0.8, 0.012, 0.2, 0.005), TM(lx, 0.45, lz, 1, 1, 1, ry), 'lampHead', 0.5]);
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
    this.streetMesh = this.vc(parts);
    this.streetMesh.receiveShadow = true;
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
      parts.push([new THREE.TorusGeometry(0.92, 0.07, 8, 36), TM(cx, 0.1, cz, 1, 1, 1, 0, Math.PI / 2), 'stoneLt'], [CYL, TM(cx, 0.095, cz, 0.88, 0.02, 0.88), 'fountain', 0.45]);
      parts.push([CYL, TM(cx, 0.17, cz, 0.08, 0.16, 0.08), 'stoneLt'], [DOME, TM(cx, 0.26, cz, 0.3, 0.07, 0.3, 0, Math.PI), 'stoneLt'], [CYL, TM(cx, 0.262, cz, 0.26, 0.012, 0.26), 'fountain', 0.6]);
      parts.push([CYL, TM(cx, 0.32, cz, 0.04, 0.12, 0.04), 'stoneLt'], [BALL, TM(cx, 0.42, cz, 0.05, 0.09, 0.05), 'fountain', 0.9]);
      // four flower beds around the fountain, in the lawn quarters
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
        const fx = cx + sx * 1.55, fz = cz + sz * 1.05;
        parts.push([slab(0.9, 0.5, 0.06, 0.24, 0.02, 4, 1), TM(fx, 0.0, fz), 'stoneLt'], [slab(0.8, 0.4, 0.07, 0.2, 0.03, 4, 1), TM(fx, 0.0, fz), 'soil']);
        for (let k = 0; k < 9; k++) parts.push([BALL4, TM(fx + (rnd() - 0.5) * 0.66, 0.08, fz + (rnd() - 0.5) * 0.28, 0.06, 0.045, 0.06), ['flowerA', 'flowerB', 'flowerC'][(k + pi) % 3]]);
      }
      // benches facing the long path, planters at the path ends
      for (const u of [-0.3, 0.3]) for (const s of [-1, 1]) parts.push(...benchParts(cx + u * w, 0.04, cz + s * 0.56, s > 0 ? Math.PI : 0));
      for (const [px, pz] of [[cx - w / 2 + 0.55, cz], [cx + w / 2 - 0.55, cz], [cx, cz - d / 2 + 0.55], [cx, cz + d / 2 - 0.55]]) {
        parts.push([CYL10, TM(px, 0.1, pz, 0.21, 0.16, 0.21), 'planter']);
        this.bushAt.push([px, 0.18, pz, 0.9, rnd()]);
      }
      // trees, kept off the paths, the fountain and the flower beds, a little clumped toward the corners
      let n = 0;
      for (let k = 0; k < 400 && n < 16; k++) {
        const x = p.x0 + 0.65 + rnd() * (w - 1.3), z = p.z0 + 0.65 + rnd() * (d - 1.3), s = 1.0 + rnd() * 0.45;
        if (Math.abs(z - cz) < 1.05 || Math.abs(x - cx) < 0.95 || Math.hypot(x - cx, z - cz) < 2.3) continue;
        if (this.treeAt.some((t) => Math.hypot(t[0] - x, t[2] - z) < 1.05)) continue;
        this.treeAt.push([x, 0.04, z, s, rnd(), rnd()]);
        n++;
      }
      // bushes along the lawn edges
      for (let k = 0; k < 12; k++) {
        const side = k % 4, t = 0.08 + rnd() * 0.84;
        const x = side < 2 ? p.x0 + 0.35 + t * (w - 0.7) : side === 2 ? p.x0 + 0.35 : p.x1 - 0.35;
        const z = side === 0 ? p.z0 + 0.35 : side === 1 ? p.z1 - 0.35 : p.z0 + 0.35 + t * (d - 0.7);
        if (Math.abs(x - cx) < 0.7 || Math.abs(z - cz) < 0.7) continue;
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
    this.lawnMat = lam({ map: lawnTexture(), color: P('grass') });
    this.lawn = new THREE.Mesh(geo, this.lawnMat);
    this.lawn.receiveShadow = true;
    this.group.add(this.lawn);
  }

  // One InstancedMesh from [x, y, z, sx, sy, sz, ry] rows.
  instanceSet(geo, mat, rows, tints) {
    const m = new THREE.InstancedMesh(geo, mat, Math.max(1, rows.length));
    m.count = rows.length;
    const o = new THREE.Object3D();
    rows.forEach(([x, y, z, sx, sy, sz, ry], i) => { o.position.set(x, y, z); o.scale.set(sx, sy, sz); o.rotation.set(0, ry || 0, 0); o.updateMatrix(); m.setMatrixAt(i, o.matrix); if (tints) m.setColorAt(i, tints[i]); });
    m.computeBoundingSphere();
    this.group.add(m);
    return m;
  }

  // The town around the block and the city across the river.
  // Across the river the city is laid out in loose blocks with streets and the odd small plaza between them; it is
  // low on the near bank (2 to 3 storeys) and steps up gently away from the water, so the towers stand far back in the
  // haze. Beside and in front of the block: houses and a few low blocks. Inside the ring, east of the factories, low
  // infill between the truck roads.
  buildSkyline() {
    const R = this.ring, rnd = mulberry(2026), cx = this.centre.x, cz = this.centre.y, clear = this.clear;
    const { near: riverNear, far: riverFar } = this.river;
    const front = clear.z1 + 2.4;
    const rad = this.skyline.radius - 5;
    this.backZ = riverFar - 33;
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
    // across the river: blocks of 6.2 x 5 m with 1.4 m streets; the avenue off the bridge is one of the streets.
    // Six blocks are given to hand-placed landmarks (visual round 8) so the skyline has a silhouette you can draw:
    // the town hall's clock tower, a church spire, a round brick gas holder, a stepped art-deco tower, a radio mast with
    // red lights and a small Ferris wheel by the water (see buildLandmarks).
    const PX = 6.2, PZ = 5.0, ST = 1.4, z0 = riverFar - 1.0;
    const LM = { '1,1': 'hall', '2,3': 'church', '1,6': 'gas', '3,4': 'deco', '3,7': 'mast', '1,-1': 'wheel' };
    this.landmarks = [];
    let plaza = 0;
    for (let row = 0; z0 - row * PZ > this.backZ; row++) {
      const bz1 = z0 - row * PZ, bz0 = bz1 - (PZ - ST);
      for (let col = -12; col <= 12; col++) {
        const bx0 = this.bridgeX + ST / 2 + col * PX, bx1 = bx0 + PX - ST, mx = (bx0 + bx1) / 2, mz = (bz0 + bz1) / 2;
        const lm = LM[`${row},${col}`];
        if (lm) { this.landmarks.push({ kind: lm, x: mx, z: mz, w: bx1 - bx0, d: bz1 - bz0 }); continue; }
        if (Math.hypot(mx, mz) > rad - 2) continue;
        const dist = Math.hypot(mx - cx, mz - cz);
        if (rnd() < 0.06 + 0.4 * smooth(34, 56, dist)) continue; // thins out into the dusk
        if (rnd() < 0.12 && plaza < 6) { plaza++; this.plazas = (this.plazas || []).concat([[mx, mz, bx1 - bx0, bz1 - bz0]]); continue; }
        // the block's lots: one or two along x, one or two deep, so the shapes stay few and big; a yard now and then
        const nx = rnd() < 0.55 ? 1 : 2, nz = rnd() < 0.35 ? 1 : 2, lw = (bx1 - bx0) / nx, ld = (bz1 - bz0) / nz;
        for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
          if (nx * nz > 1 && rnd() < 0.22) continue;
          const w = lw - 0.35 - rnd() * 0.5, d = ld - 0.3 - rnd() * 0.3, x = bx0 + (i + 0.5) * lw + (rnd() - 0.5) * 0.2, z = bz0 + (j + 0.5) * ld;
          // storeys climb with distance from the water: 2 to 3 on the near bank, towers only far back
          const back = row + (j === 0 && nz > 1 ? 0.5 : 0);
          const base = [0.85, 1.15, 1.6, 2.1, 2.6, 3.0][Math.min(5, Math.floor(back))];
          let h = base + rnd() * (0.3 + back * 0.18);
          if (back >= 3 && rnd() < 0.18) h += 1.2 + rnd() * 0.8; // the odd tower far back
          h *= 1 - 0.2 * smooth(36, 58, dist);
          const r = rnd(), shape = rnd();
          // the two rows nearest the water get pitched and hipped roofs, like an old quay
          const roof = back < 2 && h < 2.2 && rnd() < 0.72 ? (shape < 0.5 ? 'hip' : 'gable') : null;
          slots.push({ x, z, w, d, h, kind: 'block', tiers: tiersFor(w, d, h, r, roof ? 1 : shape), r, rot: 0, far: true, roof });
        }
      }
    }
    // beside and in front of the block: a row of houses in front, houses and low blocks on the flanks
    const step = 2.6;
    for (let gz = riverNear - 0.2; gz < front; gz += step) {
      for (let gx = -rad; gx <= rad; gx += step) {
        if (Math.hypot(gx, gz) > rad) continue;
        const dist = Math.hypot(gx - cx, gz - cz);
        if (rnd() < 0.15 + 0.5 * smooth(30, 52, dist)) continue;
        const w = Math.min(1.3 + rnd() * 0.7, step - 0.5), d = Math.min(1.3 + rnd() * 0.7, step - 0.5);
        const x = gx + (rnd() - 0.5) * 0.3, z = gz + (rnd() - 0.5) * 0.3;
        if (x + w / 2 > clear.x0 && x - w / 2 < clear.x1 && z + d / 2 > clear.z0 && z - d / 2 < clear.z1) continue;
        if (z - d / 2 < riverNear + 0.3) continue;
        if (z > clear.z1 && (x < clear.x0 - 16 || x > clear.x1 + 12)) continue;
        const r = rnd();
        if (z > clear.z1 || r < 0.55) slots.push({ x, z, w, d, h: 0.9, kind: 'house', r, rot: ((rnd() * 4) | 0) * Math.PI / 2 });
        else { const h = 1.0 + rnd() * 1.1; slots.push({ x, z, w, d, h, kind: 'block', tiers: tiersFor(w, d, h, 1), r, rot: 0 }); }
      }
    }
    // infill inside the ring, east of the factories: low blocks and houses in the bands between the truck roads
    const ex0 = this.b.x1 + 1.3, ex1 = R.x1 - 0.75 - 0.4;
    const edges = [R.z0 + 0.6 + 0.4, ...this.roads.map((r) => r.z).sort((a, b) => a - b).flatMap((z) => [z - 1.3, z + 1.3]), R.z1 - 0.6 - 0.4];
    const cols = Math.floor((ex1 - ex0) / 2.3);
    for (let k = 0; k < edges.length; k += 2) {
      const za = edges[k], zb = edges[k + 1], rows = Math.floor((zb - za) / 2.1);
      for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
        if (rnd() < 0.1) continue;
        const cell = (zb - za) / rows, cw = (ex1 - ex0) / cols;
        const w = Math.min(cw - 0.35, 1.3 + rnd() * 0.8), d = Math.min(cell - 0.3, 1.3 + rnd() * 0.8), x = ex0 + (c + 0.5) * cw, z = za + (r + 0.5) * cell;
        const rr = rnd();
        if (rr < 0.5) slots.push({ x, z, w, d, h: 0.9, kind: 'house', r: rr, rot: ((rnd() * 4) | 0) * Math.PI / 2 });
        else { const h = 0.95 + rnd() * 0.9; slots.push({ x, z, w, d, h, kind: 'block', tiers: tiersFor(w, d, h, 1), r: rr, rot: 0 }); }
      }
    }
    this.slots = slots;
    // the blocks: one instanced mesh of a rounded unit prism (tiers, copings and roof units), instance colours for the
    // walls and a per-instance roof colour (aRoof: terracotta, slate, sage, warm grey, plum; gardens green)
    // the far city skips the scene fog (it is measured from the camera, which in the block view stands 120 m off and
    // washed every far roof out by day); its own haze, from the block centre like the backdrop's, does the fading
    this.bldMat = lam({ fog: false }, { windows: 'blocks' });
    const unit = slab(1, 1, 1, 0.16, 0.035, 2, 1).clone();
    const rows = [], roles = [], roofRoles = [], tanks = [], pitched = { hip: [[], []], gable: [[], []] };
    for (const s of slots) {
      if (s.kind !== 'block') continue;
      const tint = `bldTint${Math.floor(s.r * 97) % 6}`, roofR = `roof${Math.floor(s.r * 389) % 5}`, last = s.tiers.length - 1;
      s.tiers.forEach(([y, w, d, h, ox = 0, oz = 0], k) => {
        const x = s.x + ox, z = s.z + oz;
        rows.push([x, y, z, w, h, d, 0]); roles.push(tint); roofRoles.push(roofR);
        if (s.roof && k === last) return; // a pitched roof instead of the coping
        rows.push([x, y + h - 0.02, z, w + 0.06, 0.07, d + 0.06, 0]); roles.push('bldCap'); roofRoles.push(roofR); // the soft coping
      });
      const [ty, tw, td, th, tox = 0, toz = 0] = s.tiers[last], top = ty + th + 0.03, tx = s.x + tox, tz = s.z + toz;
      if (s.roof) {
        const along = tw >= td, rh = Math.min(tw, td) * (s.roof === 'hip' ? 0.3 : 0.36);
        const P2 = pitched[s.roof];
        P2[0].push([tx, ty + th - 0.01, tz, (along ? tw : td) + 0.14, rh, (along ? td : tw) + 0.14, along ? 0 : Math.PI / 2]); P2[1].push(roofR);
        continue;
      }
      // flat roofs: a roof garden with a bush or two, or a rounded plant box; water tanks on some
      if (s.r > 0.8 && tw > 1.2 && td > 0.9) {
        rows.push([tx - tw * 0.1, top, tz, tw * 0.42, 0.07, td * 0.45, 0]); roles.push('garden'); roofRoles.push('garden');
        this.bushAt.push([tx - tw * 0.22, top + 0.05, tz - td * 0.08, 0.55, s.r], [tx + tw * 0.02, top + 0.05, tz + td * 0.1, 0.45, 1 - s.r]);
      } else if (s.r > 0.3) { rows.push([tx + (s.r - 0.6) * tw * 0.5, top, tz - td * 0.15, Math.min(0.5, tw * 0.3), 0.16, Math.min(0.4, td * 0.25), 0]); roles.push('bldDetail'); roofRoles.push('bldDetail'); }
      if ((s.r < 0.3 || s.r > 0.9) && th > 0.7) tanks.push([tx - tw * 0.2, top, tz + td * 0.18, 1, 1, 1, 0]);
    }
    unit.setAttribute('aRoof', new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, rows.length) * 3), 3));
    this.blocks = this.instanceSet(unit, this.bldMat, rows, roles.map((r) => this.roleColor(r)));
    this.blocks.castShadow = false;
    this.blocks.userData.roofRoles = roofRoles;
    this.paintRoofs();
    this.recolour.push([this.blocks, roles]);
    // pitched and hipped roofs on the two rows by the water: one instanced mesh each, coloured like the flat roofs
    this.roofMat = lam({ vertexColors: true, fog: false }, { range: 'B' });
    for (const kind of ['hip', 'gable']) {
      const [rws, rr] = pitched[kind];
      if (!rws.length) continue;
      const m = this.instanceSet(roofGeometry(kind === 'hip'), this.roofMat, rws, rr.map((r) => this.roleColor(r)));
      this.recolour.push([m, rr]);
    }
    const tankG = mergeParts([[CYL6, TM(0.13, 0.09, 0.13, 0.015, 0.18, 0.015), 'iron'], [CYL6, TM(-0.13, 0.09, -0.13, 0.015, 0.18, 0.015), 'iron'], [CYL6, TM(0.13, 0.09, -0.13, 0.015, 0.18, 0.015), 'iron'], [CYL6, TM(-0.13, 0.09, 0.13, 0.015, 0.18, 0.015), 'iron'],
      [CYL10, TM(0, 0.3, 0, 0.18, 0.24, 0.18), 'tank'], [new THREE.ConeGeometry(1, 1, 10), TM(0, 0.48, 0, 0.2, 0.12, 0.2), 'tankDk']]);
    this.painted.push(tankG);
    this.tanks = this.instanceSet(tankG, this.vcMat, tanks);
    this.buildLandmarks();
    // houses: procedural stand-ins (a rounded box and a pitched roof) until the Kenney houses arrive
    this.houseSlots = slots.filter((s) => s.kind === 'house');
    const hg = mergeParts([[rbox(1, 0.62, 1, 0.06), TM(0, 0.31, 0), 'stoneLt'], [new THREE.CylinderGeometry(0.62, 0.62, 1.04, 3, 1), TM(0, 0.62 + 0.15, 0, 1, 0.5, 1, 0, 0, Math.PI / 2), 'houseRoof']]);
    this.painted.push(hg);
    this.fallbackHouses = this.instanceSet(hg, this.vcMat, this.houseSlots.map((s) => [s.x, 0, s.z, s.w * 0.85, 1, s.d * 0.85, s.rot]));
    // plazas across the river: paving, a few trees and a lamp
    for (const [mx, mz, w, d] of this.plazas || []) {
      this.walk(this.street, mx, mz, w, d, 0.5);
      for (const [u, v] of [[-0.3, -0.25], [0.3, 0.25], [0.3, -0.25], [-0.3, 0.25]]) this.treeAt.push([mx + u * w, 0.03, mz + v * d, 1.1 + rnd() * 0.3, rnd(), rnd()]);
    }
    if ((this.plazas || []).length) { const g = this.streetMesh.geometry; this.painted.splice(this.painted.indexOf(g), 1); this.group.remove(this.streetMesh); g.dispose(); this.streetMesh = this.vc(this.street); this.streetMesh.receiveShadow = true; }
    // trees and bushes: three rounded kinds in the teal greens, a little varied in size, turn and brightness
    this.treeMat = lam({ vertexColors: true });
    this.trees = [];
    const kinds = ['round', 'tall', 'round', 'cone'];
    for (const kind of ['round', 'tall', 'cone']) {
      const ts = this.treeAt.filter((t) => kinds[Math.floor(t[4] * 4) % 4] === kind);
      if (!ts.length) continue;
      const g = treeGeometry(kind);
      this.painted.push(g);
      this.trees.push(this.instanceSet(g, this.treeMat, ts.map(([x, y, z, s, a]) => [x, y, z, s * 1.05, s * 1.12, s * 1.05, a * TAU]), ts.map((t) => new THREE.Color().setScalar(0.9 + t[5] * 0.2))));
    }
    const bg = treeGeometry('bush');
    this.painted.push(bg);
    this.trees.push(this.instanceSet(bg, this.treeMat, this.bushAt.map(([x, y, z, s, a]) => [x, y, z, s, s, s, a * TAU]), this.bushAt.map((b) => new THREE.Color().setScalar(0.88 + b[4] * 0.22))));
  }
  roleColor(role) { const m = /^(bldTint|roof)(\d)$/.exec(role); return new THREE.Color(m ? PAL[THEME][m[1] === 'roof' ? 'roofs' : 'bldTints'][+m[2]] : P(role)); }
  paintRoofs() {
    const a = this.blocks.geometry.attributes.aRoof, c = new THREE.Color();
    this.blocks.userData.roofRoles.forEach((r, i) => { c.copy(this.roleColor(r)); a.setXYZ(i, c.r, c.g, c.b); });
    a.needsUpdate = true;
  }

  // Landmarks across the river (visual round 8), built in code and merged into one draw (the Ferris wheel turns, so it
  // is a second one): the town hall with a clock tower, a church with a slim spire, a round brick gas holder in an iron
  // frame, a stepped art-deco tower with lit set-backs, a lattice radio mast with red lights and a small Ferris wheel
  // by the water. Colours are PAL roles (lm*), lit parts glow through aGlow; their haze starts further out.
  buildLandmarks() {
    this.lmMat = lam({ vertexColors: true, fog: false }, { glow: true, range: 'L' });
    const parts = [], wheel = [];
    const hipG = roofGeometry(true), gabG = roofGeometry(false);
    const PYR = new THREE.ConeGeometry(1, 1, 4, 1).rotateY(Math.PI / 4), SPIRE = new THREE.ConeGeometry(1, 1, 10, 1), DISC = new THREE.CylinderGeometry(1, 1, 1, 20).rotateX(Math.PI / 2);
    const BOX = new THREE.BoxGeometry(1, 1, 1), DRUM = new THREE.CylinderGeometry(1, 1, 1, 32), RING = new THREE.TorusGeometry(1, 0.025, 4, 48).rotateX(Math.PI / 2);
    const up = new THREE.Vector3(0, 1, 0), dv = new THREE.Vector3(), q = new THREE.Quaternion();
    const stick = (a, b, r) => { dv.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]); const L = dv.length(); q.setFromUnitVectors(up, dv.normalize()); return new THREE.Matrix4().compose(new THREE.Vector3((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2), q, new THREE.Vector3(r, L, r)); };
    for (const L of this.landmarks) {
      const { x, z } = L;
      if (L.kind === 'hall') {
        parts.push([rbox(3.2, 1.25, 2.0, 0.08, 1), TM(x + 0.5, 0.625, z - 0.3), 'lmStone'], [hipG, TM(x + 0.5, 1.24, z - 0.3, 3.4, 0.72, 2.2), 'lmRoofA']);
        parts.push([BOX, TM(x + 0.6, 0.82, z + 0.71, 2.7, 0.14, 0.02), 'lmWin', 0.5], [BOX, TM(x + 0.6, 0.42, z + 0.71, 2.7, 0.14, 0.02), 'lmWin', 0.35]);
        const tx = x - 1.45, tz = z + 0.35;
        const cy = 4.71; // the clock's centre
        parts.push([rbox(0.9, 4.2, 0.9, 0.06, 1), TM(tx, 2.1, tz), 'lmStone'], [rbox(1.04, 0.12, 1.04, 0.04, 1), TM(tx, 4.2, tz), 'lmDeco'], [rbox(1.0, 0.9, 1.0, 0.06, 1), TM(tx, cy, tz), 'lmStone'], [rbox(1.1, 0.1, 1.1, 0.04, 1), TM(tx, cy + 0.47, tz), 'lmDeco']);
        for (const [dx, dz, ry] of [[0, 0.5, 0], [0, -0.5, 0], [0.5, 0, Math.PI / 2], [-0.5, 0, Math.PI / 2]]) parts.push([DISC, TM(tx + dx, cy, tz + dz, 0.31, 0.31, 0.04, ry), 'lmClock', 1.1]);
        parts.push([BOX, TM(tx + 0.03, cy + 0.07, tz + 0.53, 0.035, 0.22, 0.02, 0, 0, -0.4), 'lmIron'], [BOX, TM(tx - 0.05, cy - 0.02, tz + 0.53, 0.03, 0.16, 0.02, 0, 0, 1.2), 'lmIron']);
        parts.push([PYR, TM(tx, cy + 1.07, tz, 0.82, 1.1, 0.82), 'lmRoofB'], [BALL6, TM(tx, cy + 1.67, tz, 0.07, 0.07, 0.07), 'lmLight', 0.3]);
      } else if (L.kind === 'church') {
        parts.push([rbox(1.5, 1.5, 3.0, 0.06, 1), TM(x, 0.75, z - 0.5), 'lmStone'], [gabG, TM(x, 1.48, z - 0.5, 3.1, 0.95, 1.66, Math.PI / 2), 'lmSlate']);
        for (const sx of [-1, 1]) parts.push([BOX, TM(x + sx * 0.76, 0.8, z - 0.55, 0.02, 0.55, 2.3), 'lmWin', 0.35]);
        const tz = z + 1.3;
        parts.push([rbox(1.0, 2.8, 1.0, 0.06, 1), TM(x, 1.4, tz), 'lmStone'], [rbox(1.12, 0.1, 1.12, 0.04, 1), TM(x, 2.82, tz), 'lmDeco']);
        parts.push([DISC, TM(x, 2.15, tz + 0.51, 0.2, 0.2, 0.03), 'lmWin', 0.8], [rbox(0.3, 0.6, 0.02, 0.08), TM(x, 0.3, tz + 0.51), 'lmWin', 0.5]);
        parts.push([SPIRE, TM(x, 2.87 + 2.1, tz, 0.6, 4.2, 0.6), 'lmSlate'], [BOX, TM(x, 7.22, tz, 0.04, 0.34, 0.04), 'lmLight', 0.5], [BOX, TM(x, 7.28, tz, 0.18, 0.04, 0.04), 'lmLight', 0.5]);
      } else if (L.kind === 'gas') {
        parts.push([DRUM, TM(x, 1.05, z, 1.55, 2.1, 1.55), 'lmBrick'], [DOME, TM(x, 2.09, z, 1.55, 0.3, 1.55), 'lmRoofB']);
        for (const y of [0.55, 1.1, 1.65, 2.12]) parts.push([DRUM, TM(x, y, z, 1.58, 0.05, 1.58), 'lmIron']);
        for (let i = 0; i < 14; i++) { const a = (i / 14) * TAU; parts.push([CYL6, TM(x + Math.cos(a) * 1.72, 1.4, z + Math.sin(a) * 1.72, 0.045, 2.8, 0.045), 'lmIron']); }
        for (const y of [1.4, 2.8]) parts.push([RING, TM(x, y, z, 1.72, 1.72, 1.72), 'lmIron']);
        parts.push([BALL6, TM(x, 2.86, z + 1.72, 0.06, 0.06, 0.06), 'lmLight', 1.2]);
      } else if (L.kind === 'deco') {
        let y = 0;
        for (const [w, h] of [[2.4, 3.0], [1.8, 1.5], [1.25, 1.1], [0.8, 0.8]]) {
          parts.push([rbox(w, h, w, 0.08, 1), TM(x, y + h / 2, z), 'lmDeco']);
          const n = Math.max(2, Math.round(w / 0.42));
          for (let i = 0; i < n; i++) {
            const u = ((i + 0.5) / n - 0.5) * w * 0.84;
            for (const [dx, dz, ry] of [[u, w / 2 + 0.004, 0], [w / 2 + 0.004, u, Math.PI / 2], [-w / 2 - 0.004, u, Math.PI / 2]]) parts.push([BOX, TM(x + dx, y + h / 2, z + dz, 0.09, h * 0.78, 0.02, ry), 'lmWin', (i * 7 + Math.round(y * 3)) % 3 === 0 ? 0.2 : 0.02]);
          }
          y += h;
          parts.push([rbox(w + 0.08, 0.08, w + 0.08, 0.03), TM(x, y, z), 'lmLight', 0.18]);
        }
        parts.push([SPIRE, TM(x, y + 0.75, z, 0.17, 1.5, 0.17), 'lmDeco'], [BALL6, TM(x, y + 1.55, z, 0.05, 0.05, 0.05), 'lmRed', 1.6]);
      } else if (L.kind === 'mast') {
        parts.push([rbox(1.3, 0.6, 0.9, 0.05, 1), TM(x - 1.3, 0.3, z + 0.7), 'lmStone'], [gabG, TM(x - 1.3, 0.6, z + 0.7, 1.4, 0.3, 1.0), 'lmRoofA']);
        const H = 9.5, legs = [0, 1, 2].map((i) => (i / 3) * TAU + 0.5);
        const at = (a, y) => { const r = 0.55 - 0.47 * (y / H); return [x + Math.cos(a) * r, y, z + Math.sin(a) * r]; };
        for (const a of legs) parts.push([CYL6, stick(at(a, 0), at(a, H), 0.045), 'lmIron']);
        for (let y = 0.8; y < H; y += 0.8) for (let i = 0; i < 3; i++) { parts.push([CYL6, stick(at(legs[i], y), at(legs[(i + 1) % 3], y), 0.025), 'lmIron'], [CYL6, stick(at(legs[i], y - 0.8), at(legs[(i + 1) % 3], y), 0.018), 'lmIron']); }
        parts.push([BALL6, TM(x, H + 0.1, z, 0.12, 0.12, 0.12), 'lmRed', 2.2], [BALL6, TM(x + 0.3, H * 0.55, z, 0.08, 0.08, 0.08), 'lmRed', 1.6], [BALL6, TM(x - 0.3, H * 0.55, z, 0.08, 0.08, 0.08), 'lmRed', 1.6]);
      } else if (L.kind === 'wheel') {
        const hy = 2.25, R0 = 1.75, wz = z + 0.4;
        parts.push([rbox(3.0, 0.14, 1.4, 0.05, 1), TM(x, 0.07, wz), 'lmStone'], [rbox(0.6, 0.5, 0.5, 0.05, 1), TM(x + 1.1, 0.35, wz + 0.4), 'lmGondA']);
        for (const sz of [-0.32, 0.32]) for (const lx of [-0.95, 0.95]) parts.push([CYL6, stick([x + lx, 0.1, wz + sz * 1.5], [x, hy, wz + sz], 0.05), 'lmWheel']);
        for (const sz of [-0.2, 0.2]) wheel.push([RING, TM(0, 0, sz, R0, R0, R0, 0, Math.PI / 2), 'lmWheel'], [RING, TM(0, 0, sz, R0 * 0.55, R0 * 0.55, R0 * 0.55, 0, Math.PI / 2), 'lmWheel']);
        wheel.push([CYL8, TM(0, 0, 0, 0.12, 0.6, 0.12, 0, Math.PI / 2), 'lmIron']);
        const n = 12;
        for (let i = 0; i < n; i++) {
          const a = (i / n) * TAU, ca = Math.cos(a), sa = Math.sin(a);
          for (const sz of [-0.2, 0.2]) wheel.push([CYL6, stick([0, 0, sz], [ca * R0, sa * R0, sz], 0.018), 'lmWheel']);
          wheel.push([rbox(0.3, 0.3, 0.34, 0.08, 1), TM(ca * R0, sa * R0 - 0.2, 0), i % 2 ? 'lmGondA' : 'lmGondB', 0.18]);
          for (let k = 0; k < 2; k++) { const b = a + (k * Math.PI) / n; wheel.push([BALL4, TM(Math.cos(b) * R0, Math.sin(b) * R0, 0.24, 0.045, 0.045, 0.045), 'lmLight', 1.5]); }
        }
        this.wheelAt = [x, hy, wz];
      }
    }
    this.landmarkMesh = this.vc(parts, this.lmMat);
    if (wheel.length) { this.wheel = this.vc(wheel, this.lmMat); this.wheel.position.set(...this.wheelAt); }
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
      const houses = ['houseA', 'houseC', 'houseJ', 'houseF', 'houseM'].filter((k) => M[k]);
      if (houses.length && this.houseSlots.length) {
        const groups = new Map();
        for (const s of this.houseSlots) { const key = houses[Math.floor(s.r * 1000) % houses.length]; if (!groups.has(key)) groups.set(key, []); groups.get(key).push(s); }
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
    const mid = (near + far) / 2, width = near - far, wide = this.skyline.radius * 2.2;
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
    // two slowly drifting layers of soft reflections from the lit far bank
    this.reflections = [];
    for (let i = 0; i < 2; i++) {
      const tex = reflectionTexture(31 + i * 17, i ? 0.6 : 0.85);
      tex.repeat.set(i ? 3 : 4, 1);
      const m = new THREE.Mesh(new THREE.PlaneGeometry(wide, width - 0.5).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0.6, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
      m.position.set(0, -0.005 + i * 0.001, mid);
      m.renderOrder = 1;
      this.group.add(m);
      this.reflections.push(m);
    }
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
    for (const [rz, xa, xb] of [[near + 0.12, -34, 46], [far - 0.14, -40, 50]]) {
      for (const [a, b] of [[xa, bx - 0.75], [bx + 0.75, xb]]) {
        parts.push([CYL6, TM((a + b) / 2, 0.27, rz, 0.016, b - a, 0.016, 0, 0, Math.PI / 2), 'iron'], [CYL6, TM((a + b) / 2, 0.16, rz, 0.01, b - a, 0.01, 0, 0, Math.PI / 2), 'iron']);
        for (let x = a + 0.1; x <= b; x += 0.7) parts.push([CYL6, TM(x, 0.15, rz, 0.014, 0.26, 0.014), 'iron']);
      }
    }
    // promenade lamps and benches facing the water; fewer lamps along the far quay
    for (let x = -32; x < 44; x += 5.4) { if (Math.abs(x - bx) < 1.4) continue; this.lampAt.push([x, near + 0.3, 0.02]); if (Math.abs(x + 2.3 - bx) > 1.4 && Math.abs(x + 2.3 - (this.b.x1 - 3.4)) > 1.2) parts.push(...benchParts(x + 2.3, 0.02, near + 0.5, Math.PI)); }
    for (let x = -36; x < 48; x += 6.2) if (Math.abs(x - bx) > 1.4) this.lampAt.push([x, far - 0.3, 0.02]);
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
    const boats = [];
    const tx = this.b.x1 - 3.4, tz = near - 0.55;
    boats.push([slab(1.25, 0.5, 0.2, 0.24, 0.05, 4, 2), TM(tx, -0.04, tz), 'tugHull'], [slab(1.3, 0.55, 0.04, 0.26, 0.015, 4, 1), TM(tx, 0.13, tz), 'tire']);
    boats.push([rbox(0.46, 0.26, 0.36, 0.06, 2), TM(tx - 0.08, 0.3, tz), 'tugCab'], [rbox(0.5, 0.04, 0.4, 0.02, 1), TM(tx - 0.08, 0.44, tz), 'boatRoof']);
    boats.push([rbox(0.3, 0.07, 0.01, 0.005, 1), TM(tx - 0.08, 0.33, tz + 0.182), 'boatWin', 1.2], [rbox(0.3, 0.07, 0.01, 0.005, 1), TM(tx - 0.08, 0.33, tz - 0.182), 'boatWin', 1.2]);
    boats.push([CYL10, TM(tx + 0.2, 0.42, tz, 0.07, 0.3, 0.07), 'tugHull'], [CYL10, TM(tx + 0.2, 0.58, tz, 0.08, 0.04, 0.08), 'iron']);
    for (const k of [-0.36, 0, 0.36]) boats.push([new THREE.TorusGeometry(0.05, 0.022, 6, 12), TM(tx + k, 0.06, tz + 0.27), 'tire']);
    const hx = 12.6, hz = near - 0.6;
    boats.push([slab(2.2, 0.66, 0.16, 0.2, 0.04, 4, 2), TM(hx, -0.04, hz), 'houseboat'], [rbox(1.6, 0.34, 0.52, 0.06, 2), TM(hx - 0.1, 0.27, hz), 'tugCab']);
    boats.push([rbox(1.75, 0.05, 0.62, 0.025, 1), TM(hx - 0.1, 0.46, hz), 'boatRoof'], [rbox(0.4, 0.16, 0.4, 0.05, 1), TM(hx + 0.85, 0.2, hz), 'boatWood']);
    for (const [u, lit] of [[-0.6, 1.3], [-0.2, 0], [0.2, 1.1], [0.55, 0]]) for (const sz of [-1, 1]) boats.push([rbox(0.2, 0.12, 0.01, 0.005, 1), TM(hx - 0.1 + u, 0.3, hz + sz * 0.262), lit ? 'boatWin' : 'glass', lit]);
    for (const k of [-0.6, 0, 0.6]) boats.push([BALL6, TM(hx + k, 0.5, hz, 0.03, 0.03, 0.03), 'boatWin', 1.4]); // string lights on the roof
    const rx = bx + 3.2, rz = far + 0.45;
    boats.push([slab(0.8, 0.3, 0.1, 0.15, 0.03, 4, 2), TM(rx, -0.03, rz), 'boatWood'], [rbox(0.06, 0.03, 0.26, 0.01, 1), TM(rx - 0.15, 0.07, rz), 'bench'], [rbox(0.06, 0.03, 0.26, 0.01, 1), TM(rx + 0.15, 0.07, rz), 'bench']);
    boats.push([CYL6, TM(rx, 0.09, rz + 0.08, 0.01, 0.6, 0.01, 0.4, 0, Math.PI / 2), 'boatWood']);
    this.boats = this.vc(boats);
    this.boatAt = [[tx, tz, 1.5], [hx, hz, 2.3], [rx, rz, 1.0]]; // ripple rings round the moored boats (decals)
    // a little ferry crossing the river
    const ferry = this.vc([[slab(1.4, 0.5, 0.22, 0.24, 0.05, 4, 2), TM(0, -0.05, 0), 'ferry'], [rbox(0.9, 0.22, 0.4, 0.07, 2), TM(-0.1, 0.27, 0), 'ferryDeck'], [rbox(0.82, 0.05, 0.42, 0.02, 1), TM(-0.1, 0.3, 0), 'lampHead', 1.2]]);
    ferry.position.set(-20, -0.05, mid + width * 0.1);
    this.ferry = ferry;
    // the lamps mirrored on the water: soft vertical streaks under every quay and bridge lamp, plus a few loose ones
    this.streakAt = [];
    const st = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: cookieTexture(), color: '#ffcf96', transparent: true, opacity: 0.2, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }), 80);
    this.streaks = st;
    this.streakLayout = () => {
      const o = new THREE.Object3D(), rnd = mulberry(77), rows = [];
      for (const [x, z, gy] of this.lampAt) {
        if (Math.abs(z - (near + 0.3)) < 0.05) rows.push([x, near - 0.95, 0.5, 1.7]);
        else if (Math.abs(z - (far - 0.3)) < 0.05) rows.push([x, far + 0.85, 0.42, 1.4]);
        else if (gy > 0.3) rows.push([x + Math.sign(x - this.bridgeX) * 0.4, z, 0.4, 1.0]);
      }
      while (rows.length < 80) rows.push([-30 + rnd() * 70, far + 0.5 + rnd() * (width - 1), 0.4 + rnd() * 1.0, 0.07]);
      rows.slice(0, 80).forEach(([x, z, sx, sz], i) => { o.position.set(x, -0.0025, z); o.scale.set(sx, 1, sz); o.updateMatrix(); st.setMatrixAt(i, o.matrix); });
      st.instanceMatrix.needsUpdate = true;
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
    const lights = mergeParts([[BALL6, TM(0.3, 0.115, 0.09, 0.016, 0.022, 0.03), 'headlight', 2.2], [BALL6, TM(0.3, 0.115, -0.09, 0.016, 0.022, 0.03), 'headlight', 2.2], [BALL6, TM(-0.3, 0.13, 0.1, 0.012, 0.018, 0.026), 'tail', 1.8], [BALL6, TM(-0.3, 0.13, -0.1, 0.012, 0.018, 0.026), 'tail', 1.8]]);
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

  pointOnLoop(s) {
    const p = this.loop;
    s = ((s % this.loopLen) + this.loopLen) % this.loopLen;
    for (let i = 0; i < 4; i++) {
      const a = p[i], b = p[(i + 1) % 4];
      const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (s <= L) { const k = s / L; return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, Math.atan2(-(b[1] - a[1]), b[0] - a[0])]; }
      s -= L;
    }
    return [p[0][0], p[0][1], 0];
  }

  setTheme(name) {
    THEME = PAL[name] ? name : 'night';
    const night = THEME === 'night', T = PAL[THEME];
    this.night = night;
    this.hideUnderlay();
    this.scene.background = night ? this.skyNight : this.skyDay;
    this.skyline.setTheme(THEME);
    for (const g of this.painted) paintRoles(g);
    for (const [m, roles] of this.recolour) { roles.forEach((r, i) => m.setColorAt(i, this.roleColor(r))); m.instanceColor.needsUpdate = true; }
    this.paintRoofs();
    for (const m of this.bldSets || []) { this.paintBuildings(m); if (m.geometry.userData.rules) roleColours(m.geometry, m.geometry.userData.rules); }
    for (const m of this.carMeshes || []) {
      roleColours(m.geometry, m.geometry.userData.rules);
      if (m.userData.tinted) { for (let j = 0; j < m.count; j++) m.setColorAt(j, tmpC.set(T.carTints[j % 4])); m.instanceColor.needsUpdate = true; }
    }
    this.groundMat.color.set(T.ground);
    this.lawnMat?.color.set(T.grass);
    this.bldMat.color.set(T.bldMul);
    U.uWinI.value = T.winI; U.uWinFrac.value = T.winFrac; U.uGlassMix.value = T.glassMix; U.uGlass.value.set(T.glass);
    T.win.forEach((c, i) => U[`uWin${i}`].value.set(c));
    U.uGlowI.value = night ? 1 : 0.15;
    this.glows.visible = night;
    if (this.decals) this.decals.visible = night;
    // by day the far buildings keep more of their shape (pale blocks with soft shadows); ground and backdrop as before
    U.uHazeB.value.set(night ? 30 : 46, night ? 60 : 80);
    U.uHazeL.value.set(night ? 38 : 48, night ? 72 : 84);
    U.uHazeR.value.set(night ? 30 : 36, night ? 60 : 70);
    this.waterMat.color.set(T.water);
    this.waterMat.roughness = night ? 0.3 : 0.7; this.waterMat.metalness = night ? 0.3 : 0; this.waterMat.normalScale.setScalar(night ? 0.35 : 0.2); this.waterMat.envMapIntensity = night ? 1 : 0.35;
    this.streaks.material.color.set(night ? '#ffcf96' : '#fff6e2');
    this.reflections.forEach((m, i) => { m.material.color.set(night ? '#ffffff' : '#fff0d0'); m.userData.base = night ? (i ? 0.3 : 0.46) : (i ? 0.08 : 0.12); });
  }

  update(dt) {
    this.time += dt;
    const t = this.time;
    if (this.scene.fog) U.uHaze.value.copy(this.scene.fog.color);
    const C = this.cabs, o = this.cabO, touched = this.touched || (this.touched = new Set());
    touched.clear();
    const dec = this.decals, DM = this.decalM;
    for (let i = 0; i < C.length; i++) {
      const c = C[i], ahead = C[(i + 1) % C.length];
      // each car has its own easy pace, and slows to a stop rather than close on the car ahead
      const gap = (ahead.s - c.s + this.loopLen * 2) % this.loopLen - (c.len + ahead.len) / 2;
      c.s += (1.25 + Math.sin(t * 0.13 + c.ph) * 0.3) * Math.max(0, Math.min(1, (gap - 0.5) / 0.8)) * dt;
      const [x, z, a] = this.pointOnLoop(c.s);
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
    this.reflections.forEach((m, i) => { m.material.map.offset.x = (t * (i ? -0.004 : 0.0028)) % 1; m.material.opacity = m.userData.base * (0.88 + Math.sin(t * (0.9 + i * 0.5) + i * 2) * 0.12); });
    this.ripple.offset.set((t * 0.012) % 1, (t * 0.02) % 1);
    if (this.boats) this.boats.position.y = Math.sin(t * 1.1) * 0.008;
    if (this.wheel) this.wheel.rotation.z = -t * 0.07;
    if (this.ferry) { this.ferry.position.x = -18 + ((t * 0.5) % 48); this.ferry.position.y = -0.05 + Math.sin(t * 1.5) * 0.012; }
    U.uTime.value = t;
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
