// The quiet dusk town around the factory: low rounded city blocks with a few lit windows, pocket parks with
// stylised trees, smooth streets with soft lamp pools, cabs on the ring road and an indigo river behind. Everything
// outside the factory walls lives here so scene3d.js can stay about the factory itself.
//
// Look: a calm Mini Motorways / Townscaper town at blue hour. It is darker and lower in contrast than the factory, so
// the factory stays the brightest, warmest thing in frame. Every colour lives in PAL below (night and day); materials
// are vertex coloured from it and repainted on a theme switch. Models (Kenney, CC0) come from assets/models/city.glb,
// loaded in the background: until they arrive (or if they never do) the city draws its own procedural stand-ins.

import * as THREE from './vendor/three.module.js';
import { Skyline } from './skyline.js';

const TAU = Math.PI * 2;

// ---------- palette: the one table to tune ----------
// role -> colour. Vertex-coloured meshes are painted from it; see paintRoles().
export const PAL = {
  night: {
    ground: '#24222f', road: '#201e2a', sidewalk: '#353243', curb: '#433f52', lane: '#a8a08e', lamp: '#ffc98a', lampHead: '#ffd9a8', pole: '#2c2a38',
    grass: '#34503f', grassEdge: '#3a5546', path: '#6a6274', pathEdge: '#47524a', foliage: '#3f6a5a', foliage2: '#4a735f', foliage3: '#365f58', trunk: '#5a463f',
    bench: '#7a5b45', iron: '#2a2836', stone: '#5f5b6c', stoneLt: '#787387', pond: '#1d2b4b', water: '#1a2744', bank: '#4f4b5c',
    // city blocks: wall tints (multiplied into the light walls of each building), roofs and trims stay dusky
    bldMul: '#a3a0b8', bldTints: ['#8d8aa6', '#9c8f9e', '#7f8aa3', '#a19a8f', '#8a96a0', '#968aa8'], houseRoof: '#5c4a52', glass: '#262a40',
    win: ['#ffc98a', '#ffd6a0', '#ffb36e', '#b8c6ff'], winI: 1.15, winFrac: 0.1, glassMix: 0.75,
    cab: '#d9b77a', cabDark: '#2a2934', headlight: '#ffe2b0', tail: '#ff5a4a',
    // the factory shells
    plinth: '#4a4656', wall0: '#9c6455', wall1: '#a4807a', wall2: '#7f8590', wallDk0: '#7f4f44', wallDk1: '#86675f', wallDk2: '#666b77',
    cap: '#cfc4b4', roof: '#57526a', roofLt: '#6f6a85', roofPad: '#4a4660', paint: '#ece2cf', saw: '#7d7792', frame: '#2b2a36', metal: '#8a8899', ac: '#9b98aa', fan: '#3a3846',
    tank: '#7d5a43', tankDk: '#5b4232', door: '#3c3f55', slat: '#2f3246', trim: '#b9ad9a', awning: '#9a5a5e',
    truck: '#d8d2c6', truckCab: '#7f97a6', tire: '#22222c', glassDk: '#151827',
    ferry: '#e4ddd0', ferryDeck: '#b9876b', barge: '#3d4258', bargeDeck: '#5e6378', crate1: '#a88a6a', crate2: '#7f93b8', crate3: '#b47d6a',
  },
  day: {
    ground: '#c8bfae', road: '#b9b0a2', sidewalk: '#dcd3c3', curb: '#e8e0d2', lane: '#f4eee0', lamp: '#fff1d6', lampHead: '#f4ead8', pole: '#5d5a68',
    grass: '#8fb27a', grassEdge: '#9cb888', path: '#e8dcc4', pathEdge: '#b6c49c', foliage: '#6f9a6a', foliage2: '#83aa72', foliage3: '#5f8c68', trunk: '#8b6a55',
    bench: '#b08560', iron: '#4a4858', stone: '#c3bbad', stoneLt: '#d9d1c3', pond: '#86a3b8', water: '#6a8aa2', bank: '#c9bfad',
    bldMul: '#ffffff', bldTints: ['#f2d9c4', '#e6ecd8', '#d9e3ee', '#f3e6c6', '#ead9e3', '#e0ece8'], houseRoof: '#c98f7a', glass: '#8ea6c0',
    win: ['#ffe9c2', '#ffe0b0', '#ffd49a', '#dfe8ff'], winI: 0, winFrac: 0.1, glassMix: 0.3,
    cab: '#f2d38a', cabDark: '#3a3946', headlight: '#fff6e0', tail: '#e0574a',
    plinth: '#c9c0b0', wall0: '#c98a72', wall1: '#e2c2b0', wall2: '#a9b7c2', wallDk0: '#ad6f5b', wallDk1: '#c9a491', wallDk2: '#8e9daa',
    cap: '#f4ede0', roof: '#a7a1a6', roofLt: '#b7b2b6', roofPad: '#bdb7bb', paint: '#fbf6ea', saw: '#c9c3c6', frame: '#5a5866', metal: '#b9bccb', ac: '#dcdde5', fan: '#6a6a78',
    tank: '#a9815f', tankDk: '#86644a', door: '#6a7390', slat: '#59617d', trim: '#e6dccb', awning: '#c47d7a',
    truck: '#f3efe6', truckCab: '#8fb0c2', tire: '#2c2c36', glassDk: '#33384a',
    ferry: '#f6f1e6', ferryDeck: '#d9a07e', barge: '#5a6078', bargeDeck: '#8b90a6', crate1: '#d3ae86', crate2: '#9db3d6', crate3: '#d79c86',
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
  // shape in (x = -z, y): the vertical face sits at z = +d/2
  s.moveTo(d / 2 - b, b); s.lineTo(-d / 2 + b, b); s.lineTo(-d / 2 + b, h - b * 2.4); s.lineTo(d / 2 - b, b);
  const g = new THREE.ExtrudeGeometry(s, { depth: L - 2 * b, bevelEnabled: true, bevelThickness: b, bevelSize: b, bevelSegments: 1 });
  g.translate(0, 0, -(L - 2 * b) / 2);
  g.rotateY(Math.PI / 2);
  g.deleteAttribute('uv');
  geoCache.set(key, g);
  return g;
}
const CYL = new THREE.CylinderGeometry(1, 1, 1, 14), CONE = new THREE.ConeGeometry(1, 1, 14), BALL = new THREE.SphereGeometry(1, 12, 8);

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
  const a = geo.attributes.color.array;
  for (const r of geo.userData.ranges) {
    tmpC.set(P(r.role));
    for (let i = r.start; i < r.start + r.count; i++) { a[i * 3] = tmpC.r; a[i * 3 + 1] = tmpC.g; a[i * 3 + 2] = tmpC.b; }
  }
  geo.attributes.color.needsUpdate = true;
}

// ---------- shared shader bits: dusk haze, lit windows, self-lit parts ----------
// The haze fades everything into the sky colour with distance from the block, so the town dissolves into the dusk and
// the world never ends in a hard edge. It uses the scene fog colour (copied every frame), so it matches the sky.
const U = {
  uHaze: { value: new THREE.Color('#191630') }, uHazeC: { value: new THREE.Vector2() }, uHazeR: { value: new THREE.Vector2(30, 60) },
  uWinI: { value: 1 }, uGlassMix: { value: 0.75 }, uWinFrac: { value: 0.17 }, uGlass: { value: new THREE.Color('#262a40') }, uGlowI: { value: 1 },
  uWin0: { value: new THREE.Color() }, uWin1: { value: new THREE.Color() }, uWin2: { value: new THREE.Color() }, uWin3: { value: new THREE.Color() },
};
// opts: haze (fade with distance), glow (aGlow self-lit vertex colour), windows (procedural lit window grid on light walls)
function patch(mat, opts = {}) {
  const { haze = true, glow = false, windows = false } = opts;
  mat.customProgramCacheKey = () => `city${+haze}${+glow}${+windows}`;
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    let v = sh.vertexShader, f = sh.fragmentShader;
    v = v.replace('#include <common>', `#include <common>
varying vec3 vHzW;
${glow || windows ? 'attribute float aGlow; varying float vGlow;' : ''}
${windows ? 'attribute vec3 aTint; varying vec3 vTint; varying vec3 vHzN; varying float vSeed;' : ''}`);
    v = v.replace('#include <project_vertex>', `#include <project_vertex>
{
  vec4 hzw = vec4( transformed, 1.0 );
  #ifdef USE_INSTANCING
  hzw = instanceMatrix * hzw;
  #endif
  hzw = modelMatrix * hzw;
  vHzW = hzw.xyz;
  ${glow || windows ? 'vGlow = aGlow;' : ''}
  ${windows ? `vTint = aTint;
  vec3 hn = objectNormal;
  #ifdef USE_INSTANCING
  hn = mat3( instanceMatrix ) * hn;
  vSeed = fract( sin( dot( instanceMatrix[3].xz, vec2( 12.9898, 78.233 ) ) ) * 43758.5453 );
  #else
  vSeed = 0.5;
  #endif
  vHzN = mat3( modelMatrix ) * hn;` : ''}
}`);
    f = f.replace('#include <common>', `#include <common>
varying vec3 vHzW;
uniform vec3 uHaze; uniform vec2 uHazeC; uniform vec2 uHazeR;
${glow || windows ? 'varying float vGlow; uniform float uGlowI;' : ''}
${windows ? `varying vec3 vTint; varying vec3 vHzN; varying float vSeed;
uniform float uWinI; uniform float uGlassMix; uniform float uWinFrac; uniform vec3 uGlass; uniform vec3 uWin0; uniform vec3 uWin1; uniform vec3 uWin2; uniform vec3 uWin3;
float hzHash( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 ); }` : ''}`);
    if (windows) {
      f = f.replace('#include <color_fragment>', `#include <color_fragment>
  vec3 wN = normalize( vHzN );
  float wLum = dot( vColor.rgb, vec3( 0.3, 0.59, 0.11 ) );
  float wWall = smoothstep( 0.3, 0.5, wLum );
  diffuseColor.rgb *= mix( vec3( 1.0 ), vTint, wWall );
  float wVert = 1.0 - smoothstep( 0.2, 0.4, abs( wN.y ) );
  vec2 wT = normalize( vec2( -wN.z, wN.x ) + 1e-5 );
  vec2 wG = vec2( dot( vHzW.xz, wT ) / 0.3, ( vHzW.y - 0.04 ) / 0.33 );
  vec2 wCell = floor( wG ), wF = fract( wG );
  float wIn = smoothstep( 0.2, 0.26, wF.x ) * smoothstep( 0.8, 0.74, wF.x ) * smoothstep( 0.24, 0.3, wF.y ) * smoothstep( 0.76, 0.7, wF.y );
  float wGrid = wWall * wVert * wIn * step( 0.36, vHzW.y );
  float wReal = step( 0.001, vGlow ) * wVert;
  float wIs = max( wGrid, wReal );
  float wH = mix( hzHash( wCell + vSeed * 37.0 + floor( wN.xz * 1.5 + 0.5 ) * 11.0 ), fract( vGlow * 13.7 + vSeed * 5.3 ), wReal );
  float wLit = wIs * step( wH, uWinFrac * ( 0.35 + 1.3 * vSeed ) );
  float wK = fract( wH * 91.7 );
  vec3 wTint = wK < 0.4 ? uWin0 : wK < 0.7 ? uWin1 : wK < 0.9 ? uWin2 : uWin3;
  diffuseColor.rgb = mix( diffuseColor.rgb, uGlass, wIs * uGlassMix );`);
      f = f.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
  totalEmissiveRadiance += wLit * wTint * uWinI * ( 0.65 + 0.35 * fract( wH * 7.3 ) );`);
    } else if (glow) {
      f = f.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
  totalEmissiveRadiance += vColor.rgb * vGlow * uGlowI;`);
    }
    if (haze) f = f.replace('#include <fog_fragment>', `#include <fog_fragment>
  gl_FragColor.rgb = mix( gl_FragColor.rgb, uHaze, smoothstep( uHazeR.x, uHazeR.y, length( vHzW.xz - uHazeC ) ) );`);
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
// gentle large-scale variation for asphalt and paving: smooth value noise, no speckle
function softNoiseTexture(seed = 5) {
  const N = 128, c = document.createElement('canvas');
  c.width = c.height = N;
  const g = c.getContext('2d'), img = g.createImageData(N, N), rnd = mulberry(seed);
  const oct = [[4, 0.55], [8, 0.3], [16, 0.15]].map(([s, a]) => ({ s, a, v: Array.from({ length: s * s }, () => rnd()) }));
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    let val = 0;
    for (const o of oct) {
      const fx = (x / N) * o.s, fy = (y / N) * o.s, x0 = Math.floor(fx), y0 = Math.floor(fy), tx = fx - x0, ty = fy - y0;
      const at = (i, j) => o.v[((j + o.s) % o.s) * o.s + ((i + o.s) % o.s)];
      const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
      val += o.a * ((at(x0, y0) * (1 - sx) + at(x0 + 1, y0) * sx) * (1 - sy) + (at(x0, y0 + 1) * (1 - sx) + at(x0 + 1, y0 + 1) * sx) * sy);
    }
    const k = (232 + (val - 0.5) * 34) | 0, i = (y * N + x) * 4;
    img.data[i] = img.data[i + 1] = img.data[i + 2] = k; img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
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
  band.addColorStop(0, 'rgba(255,190,130,0.22)'); band.addColorStop(0.35, 'rgba(255,170,120,0.06)'); band.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = band; g.fillRect(0, 0, w, h);
  g.filter = 'blur(1.5px)';
  for (let i = 0; i < 36; i++) {
    const x = 30 + rnd() * (w - 60), sw = 4 + rnd() * 9, len = h * (0.4 + rnd() * 0.5), a = 0.18 + rnd() * 0.32;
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
    let mergeVertices = null;
    modelsPromise = Promise.all([import('./vendor/addons/loaders/GLTFLoader.js'), import('./vendor/addons/utils/BufferGeometryUtils.js').catch(() => null)])
      .then(([{ GLTFLoader }, utils]) => { mergeVertices = utils && utils.mergeVertices; return new GLTFLoader().loadAsync(MODEL_URL); })
      .then((gltf) => {
        const out = {};
        gltf.scene.updateMatrixWorld(true);
        gltf.scene.traverse((o) => {
          if (!o.isMesh) return;
          const src = o.geometry, g = new THREE.BufferGeometry();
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
          g.applyMatrix4(o.matrixWorld);
          // foliage gets smooth normals: the faceted low-poly canopies read as soft rounded blobs
          let soft = null;
          if (/^(tree|pine|bush)/.test(o.name) && mergeVertices) { const c = g.clone(); c.deleteAttribute('normal'); soft = mergeVertices(c, 1e-3); }
          const fin = soft || g;
          if (soft) soft.computeVertexNormals();
          // city blocks: calm the kit's bright palette (orange awnings, yellow panels) to dusty pastels
          if (/^(bld|house)/.test(o.name)) { const c = fin.attributes.color.array; for (let i = 0; i < c.length; i += 3) { const l = c[i] * 0.3 + c[i + 1] * 0.59 + c[i + 2] * 0.11; for (let k = 0; k < 3; k++) c[i + k] = l + (c[i + k] - l) * (/^house/.test(o.name) ? 0.55 : 0.3); } }
          fin.computeBoundingBox();
          out[o.name] = fin;
        });
        return out;
      })
      .catch((e) => { console.warn('city: models not loaded, keeping the procedural town', e && e.message); return null; });
  }
  return modelsPromise;
}
// Repaint a model's baked colours by role: rules are [test(r, g, b) -> bool, role]; unmatched keep their colour.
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
const LEAF = (r, g, b) => g > r * 1.1; // Kenney foliage is minty; trunks are peach
const TREE_RULES = { treeA: 'foliage', treeB: 'foliage2', treeC: 'foliage', pine: 'foliage3', bush: 'foliage2', bush2: 'foliage' };

export class City {
  // layout: { lots: [{ x0, x1, z0, z1, roadZ }], truckReach, streets: [{ x }], parks: [{ x0, x1, z0, z1 }] } in meters.
  // Each lot is one factory footprint; its truck drives east along z = roadZ, up to truckReach past the lot edge.
  // The ring road (where the cabs loop) goes around the whole block and stays east of every truck's turning point,
  // so no cab ever crosses a truck road. opts.roadMat is accepted for compatibility; the city paints its own asphalt.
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
    this.roads = L.map((l) => ({ z: l.roadZ, xa: l.x1 - 0.35, xb: this.ring.x1 - 0.7 }));
    this.centre = new THREE.Vector2((this.ring.x0 + this.ring.x1) / 2, (this.ring.z0 + this.ring.z1) / 2);
    U.uHazeC.value.copy(this.centre);
    this.time = 0;
    this.night = true;
    this.painted = []; // vertex-coloured geometries to repaint on a theme switch
    this.vcMat = lam({ vertexColors: true }, { glow: true });
    this.bridgeX = this.ring.x0; // the west side of the ring road carries on over the river
    this.buildSky();
    this.buildGround();
    this.buildStreets();
    this.buildParks();
    this.buildSkyline();
    this.buildRiver();
    this.buildCabs();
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

  buildStreets() {
    const ring = this.ring, o = new THREE.Object3D();
    // a raised sidewalk with soft rounded curbs right around each factory, and the truck roads laid over it
    const walk = [];
    for (const l of this.lots) walk.push([slab(l.x1 - l.x0 + 1.4, l.z1 - l.z0 + 1.4, 0.04, 0.45, 0.018), TM((l.x0 + l.x1) / 2, -0.03, (l.z0 + l.z1) / 2), 'sidewalk']);
    for (const r of this.roads) walk.push([slab(r.xb - r.xa, 1.5, 0.02, 0.3, 0.008), TM((r.xa + r.xb) / 2, -0.008, r.z), 'road']);
    this.walks = this.vc(walk);
    this.walks.receiveShadow = true;
    // street lamps: fewer and stubby, along the north, west and east sides, none where a truck drives
    const lamps = [];
    for (const l of this.lots) {
      for (let x = l.x0 + 0.6; x <= l.x1 - 0.4; x += 4.4) lamps.push([x, l.z0 - 0.5, 0.01]);
      for (let z = l.z0 + 2.2; z <= l.z1 - 1.8; z += 4.2) { lamps.push([l.x0 - 0.5, z, 0.01]); lamps.push([l.x1 + 0.5, z, 0.01]); }
    }
    for (const p of this.parks) for (const [u, v] of [[0.28, 0.3], [0.72, 0.7]]) lamps.push([p.x0 + (p.x1 - p.x0) * u, p.z0 + (p.z1 - p.z0) * v, 0.04]);
    const lit = lamps.filter(([x, z]) => !this.onRoad(x, z));
    this.lampAt = lit;
    const poleG = mergeParts([[CYL, TM(0, 0.27, 0, 0.028, 0.54, 0.028), 'pole'], [CYL, TM(0, 0.02, 0, 0.06, 0.04, 0.06), 'pole'], [CYL, TM(0, 0.555, 0, 0.055, 0.03, 0.055), 'pole']]);
    this.painted.push(poleG);
    this.poles = new THREE.InstancedMesh(poleG, this.vcMat, lit.length);
    this.headMat = patch(new THREE.MeshLambertMaterial({ color: '#fff3dc', emissive: '#ffc98a', emissiveIntensity: 1.6 }));
    this.heads = new THREE.InstancedMesh(new THREE.SphereGeometry(0.07, 12, 8).scale(1, 1.15, 1), this.headMat, lit.length);
    // warm, soft pools of light on the paving (additive cookies, not discs)
    this.cookieMat = new THREE.MeshBasicMaterial({ map: cookieTexture(), color: '#ffc98a', transparent: true, opacity: 0.3, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, toneMapped: false });
    this.glows = new THREE.InstancedMesh(new THREE.PlaneGeometry(1.7, 1.7).rotateX(-Math.PI / 2), this.cookieMat, lit.length);
    this.glows.renderOrder = 1;
    lit.forEach(([x, z, gy], i) => {
      o.position.set(x, gy, z); o.updateMatrix(); this.poles.setMatrixAt(i, o.matrix);
      o.position.set(x, gy + 0.64, z); o.updateMatrix(); this.heads.setMatrixAt(i, o.matrix);
      o.position.set(x, gy + 0.006, z); o.updateMatrix(); this.glows.setMatrixAt(i, o.matrix);
    });
    this.group.add(this.poles, this.heads, this.glows);
    // lane markings in a muted cream (gold is only for things you can click): ring road, cross street, truck roads,
    // and the zebra crossings, all one instanced mesh
    const marks = [];
    for (let x = ring.x0; x < ring.x1; x += 0.9) { marks.push([x, ring.z0, 0.36, 0.045, -0.009]); marks.push([x, ring.z1, 0.36, 0.045, -0.009]); }
    for (let z = ring.z0; z < ring.z1; z += 0.9) { marks.push([ring.x0, z, 0.045, 0.36, -0.009]); if (!this.roads.some((r) => Math.abs(z - r.z) < 0.9)) marks.push([ring.x1, z, 0.045, 0.36, -0.009]); }
    for (const s of this.streets) for (let z = ring.z0 + 0.9; z < ring.z1 - 0.4; z += 0.9) if (!this.onRoad(s.x, z, 0.9)) marks.push([s.x, z, 0.045, 0.36, -0.009]);
    for (const r of this.roads) for (let x = r.xa + 0.9; x < r.xb - 0.3; x += 0.85) marks.push([x, r.z, 0.34, 0.04, 0.013]);
    for (const [cx, cz] of [[ring.x0, ring.z0 + 0.9], [ring.x1, ring.z0 + 0.9], [ring.x0, ring.z1 - 0.9], [ring.x1, ring.z1 - 0.9]]) for (let k = -3; k <= 3; k++) marks.push([cx + k * 0.17, cz, 0.08, 0.5, -0.009]);
    this.lineMat = lam({ color: P('lane') });
    const dm = new THREE.InstancedMesh(rbox(1, 0.004, 1, 0.0015), this.lineMat, marks.length);
    marks.forEach(([x, z, sx, sz, y], i) => { o.position.set(x, y, z); o.scale.set(sx, 1, sz); o.updateMatrix(); dm.setMatrixAt(i, o.matrix); });
    dm.receiveShadow = true;
    this.group.add(dm);
  }

  // Pocket parks on the empty corners of the block: desaturated lawn, soft-edged paths, a pond, benches and planters
  // in one mesh; trees and bushes are instanced on top (procedural until the models arrive).
  buildParks() {
    this.treeAt = [];
    this.bushAt = [];
    if (!this.parks.length) return;
    const parts = [];
    this.parks.forEach((p, pi) => {
      const rnd = mulberry(90 + pi * 7);
      const w = p.x1 - p.x0, d = p.z1 - p.z0, cx = (p.x0 + p.x1) / 2, cz = (p.z0 + p.z1) / 2;
      parts.push([slab(w, d, 0.05, 0.4, 0.02), TM(cx, -0.02, cz), 'curb']);
      parts.push([slab(w - 0.3, d - 0.3, 0.05, 0.3, 0.02), TM(cx, -0.01, cz), 'grass']);
      // paths with a soft edge: a wider band in between grass and paving under each one
      parts.push([slab(w - 0.3, 1.0, 0.05, 0.4, 0.02), TM(cx, -0.006, cz), 'pathEdge'], [slab(0.95, d - 0.3, 0.05, 0.4, 0.02), TM(cx, -0.006, cz), 'pathEdge']);
      parts.push([slab(w - 0.42, 0.72, 0.05, 0.34, 0.02), TM(cx, -0.002, cz), 'path'], [slab(0.68, d - 0.42, 0.05, 0.34, 0.02), TM(cx, -0.002, cz), 'path']);
      // a round pond with a stone rim and a little fountain where the paths cross
      parts.push([CYL, TM(cx, 0.03, cz, 1.32, 0.05, 1.32), 'path'], [slab(2.0, 2.0, 0.07, 1.0, 0.03), TM(cx, 0.0, cz), 'stoneLt'], [CYL, TM(cx, 0.065, cz, 0.86, 0.02, 0.86), 'pond']);
      parts.push([CYL, TM(cx, 0.12, cz, 0.12, 0.14, 0.12), 'stoneLt'], [BALL, TM(cx, 0.2, cz, 0.2, 0.05, 0.2), 'stoneLt']);
      // benches facing the long path, planters at the path ends
      for (const u of [-0.3, 0.3]) for (const s of [-1, 1]) {
        const bx = cx + u * w, bz = cz + s * 0.56;
        parts.push([rbox(0.56, 0.035, 0.16, 0.012), TM(bx, 0.15, bz), 'bench'], [rbox(0.56, 0.12, 0.03, 0.012), TM(bx, 0.23, bz + s * 0.07), 'bench']);
        for (const e of [-1, 1]) parts.push([rbox(0.035, 0.13, 0.15, 0.01), TM(bx + e * 0.23, 0.08, bz), 'iron']);
      }
      for (const [px, pz] of [[cx - w / 2 + 0.55, cz], [cx + w / 2 - 0.55, cz], [cx, cz - d / 2 + 0.55], [cx, cz + d / 2 - 0.55]]) {
        parts.push([slab(0.42, 0.42, 0.16, 0.08, 0.025), TM(px, 0.02, pz), 'stone']);
        this.bushAt.push([px, 0.18, pz, 0.9, rnd()]);
      }
      // trees, kept off the paths and the pond, a little clumped toward the corners
      let n = 0;
      for (let k = 0; k < 400 && n < 20; k++) {
        const x = p.x0 + 0.65 + rnd() * (w - 1.3), z = p.z0 + 0.65 + rnd() * (d - 1.3), s = 1.0 + rnd() * 0.5;
        if (Math.abs(z - cz) < 1.05 || Math.abs(x - cx) < 0.95 || Math.hypot(x - cx, z - cz) < 1.9) continue;
        if (this.treeAt.some((t) => Math.hypot(t[0] - x, t[2] - z) < 0.95)) continue;
        this.treeAt.push([x, 0.04, z, s, rnd(), rnd()]);
        n++;
      }
      // bushes along the lawn edges
      for (let k = 0; k < 14; k++) {
        const side = k % 4, t = 0.08 + rnd() * 0.84;
        const x = side < 2 ? p.x0 + 0.35 + t * (w - 0.7) : side === 2 ? p.x0 + 0.35 : p.x1 - 0.35;
        const z = side === 0 ? p.z0 + 0.35 : side === 1 ? p.z1 - 0.35 : p.z0 + 0.35 + t * (d - 0.7);
        if (Math.abs(x - cx) < 0.7 || Math.abs(z - cz) < 0.7) continue;
        this.bushAt.push([x, 0.04, z, 0.8 + rnd() * 0.5, rnd()]);
      }
    });
    this.parkMesh = this.vc(parts);
    this.parkMesh.receiveShadow = true;
    // procedural stand-in trees: a trunk and three soft overlapping canopy blobs (replaced by the models)
    const tg = mergeParts([[CYL, TM(0, 0.2, 0, 0.045, 0.4, 0.045), 'trunk'], [BALL, TM(0, 0.62, 0, 0.32, 0.28, 0.32), 'foliage'], [BALL, TM(0.12, 0.78, -0.06, 0.22, 0.2, 0.22), 'foliage2'], [BALL, TM(-0.13, 0.72, 0.08, 0.2, 0.18, 0.2), 'foliage']]);
    this.painted.push(tg);
    this.treeMat = lam({ vertexColors: true });
    this.fallbackTrees = this.instanceSet(tg, this.treeMat, this.treeAt.map(([x, y, z, s, a]) => [x, y, z, s, s, s, a * TAU]));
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

  buildSkyline() {
    const R = this.ring, rnd = mulberry(2026), cx = this.centre.x, cz = this.centre.y;
    // nothing is built inside the ring road (the infill east of the factories comes after), and the first row
    // in front stays clear of the cab lane
    const clear = { x0: R.x0 - 1.25, x1: R.x1 + 1.25, z0: R.z0 - 1.25, z1: R.z1 + 0.95 };
    const front = clear.z1 + 2.4;
    const riverNear = clear.z0, riverFar = clear.z0 - 5.1; // narrow enough that the lit far bank stays in frame
    this.river = { near: riverNear, far: riverFar };
    this.backZ = riverFar - 17;
    const rad = this.skyline.radius - 5, step = 2.3;
    const slots = []; // { x, z, w, d, h, kind: 'tower' | 'low' | 'house' }
    for (let gz = this.backZ + 1; gz < front; gz += step) {
      for (let gx = -rad; gx <= rad; gx += step) {
        if (Math.hypot(gx, gz) > rad) continue; // stay inside the painted backdrop
        // density falls off with distance: the town thins out into the dusk
        const dist = Math.hypot(gx - cx, gz - cz);
        if (rnd() < 0.2 + 0.5 * smooth(30, 56, dist)) continue;
        const w = Math.min(1.3 + rnd() * 0.8, step - 0.45), d = Math.min(1.3 + rnd() * 0.8, step - 0.45);
        const x = gx + (rnd() - 0.5) * 0.4, z = gz + (rnd() - 0.5) * 0.4;
        if (x + w / 2 > clear.x0 && x - w / 2 < clear.x1 && z + d / 2 > clear.z0 && z - d / 2 < clear.z1) continue;
        if (z + d / 2 > riverFar && z - d / 2 < riverNear) continue; // the river
        if (z > clear.z1 && (x < clear.x0 - 16 || x > clear.x1 + 12)) continue;
        if (z < riverFar && Math.abs(x - this.bridgeX) < 1.5) continue; // the avenue that runs off the bridge
        const across = Math.max(0, riverFar - z);
        let h, kind;
        if (z > clear.z1) { h = 0.8 + rnd() * 0.4; kind = 'house'; } // a row of houses in front
        else if (z > riverNear) { h = 0.9 + rnd() * (z > cz ? 1.2 : 2.0); kind = h < 1.15 ? 'house' : 'low'; } // flanking the block
        else { h = 1.3 + rnd() * 1.3 + across * 0.12; kind = 'tower'; } // across the river, climbing gently away
        slots.push({ x, z, w, d, h: Math.min(h, 3.4) * (1 - 0.25 * smooth(36, 58, dist)), kind, r: rnd(), rot: ((rnd() * 4) | 0) * Math.PI / 2 });
      }
    }
    // infill inside the ring, east of the factories: low blocks in the bands between the truck roads
    const ex0 = this.b.x1 + 1.3, ex1 = R.x1 - 0.75;
    const edges = [R.z0 + 0.6, ...this.roads.map((r) => r.z).sort((a, b) => a - b).flatMap((z) => [z - 1.3, z + 1.3]), R.z1 - 0.6];
    const cols = Math.floor((ex1 - ex0) / step);
    for (let k = 0; k < edges.length; k += 2) {
      const z0 = edges[k], z1 = edges[k + 1], rows = Math.floor((z1 - z0) / 2.1);
      for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
        if (rnd() < 0.1) continue;
        const cell = (z1 - z0) / rows, cw = (ex1 - ex0) / cols;
        const w = Math.min(cw - 0.3, 1.3 + rnd() * 0.8), d = Math.min(cell - 0.25, 1.3 + rnd() * 0.8), h = z0 > cz + 4 ? 0.7 + rnd() * 0.4 : 0.9 + rnd() * 1.1;
        slots.push({ x: ex0 + (c + 0.5) * cw, z: z0 + (r + 0.5) * cell, w, d, h, kind: h < 1.1 ? 'house' : 'low', r: rnd(), rot: ((rnd() * 4) | 0) * Math.PI / 2 });
      }
    }
    this.slots = slots;
    // the building material: light walls take a per-building tint, a few windows glow at night (see patch())
    this.bldMat = lam({ vertexColors: true }, { windows: true, glow: true });
    // procedural stand-in: rounded blocks, one draw call
    const g = rbox(1, 1, 1, 0.08, 1).clone();
    g.translate(0, 0.5, 0);
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 3).fill(0.85), 3));
    g.setAttribute('aGlow', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count), 1));
    this.fallbackCity = this.buildingSet(g, slots.map((s) => [s.x, 0, s.z, s.w, s.h, s.d, 0]), slots);
  }

  // An instanced set of buildings with per-building tints (aTint, repainted on a theme switch).
  buildingSet(geo, rows, slots) {
    const m = this.instanceSet(geo, this.bldMat, rows);
    const tint = new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, rows.length) * 3), 3);
    geo.setAttribute('aTint', tint);
    m.userData.slots = slots;
    this.bldSets = this.bldSets || [];
    this.bldSets.push(m);
    this.paintBuildings(m);
    return m;
  }
  paintBuildings(m) {
    const a = m.geometry.attributes.aTint, tints = PAL[THEME].bldTints;
    m.userData.slots.forEach((s, i) => { tmpC.set(tints[Math.floor(s.r * 97) % tints.length]); a.setXYZ(i, tmpC.r, tmpC.g, tmpC.b); });
    a.needsUpdate = true;
  }

  // The models arrived: swap the stand-ins for Kenney buildings, trees, bushes and cabs.
  useModels(M) {
    this.trees = [];
    try {
      // buildings: towers and low blocks from the commercial kit, little houses from the suburban kit
      const towers = ['bldA', 'bldB', 'bldC', 'bldH', 'bldF'].filter((k) => M[k]), lows = ['bldD', 'bldK', 'bldWide', 'bldF'].filter((k) => M[k]), houses = ['houseA', 'houseC', 'houseJ'].filter((k) => M[k]);
      if (towers.length && lows.length && houses.length) {
        const groups = new Map();
        for (const s of this.slots) {
          const list = s.kind === 'tower' ? towers : s.kind === 'low' ? lows : houses;
          let key = list[Math.floor(s.r * 1000) % list.length];
          if (key === 'bldWide' && s.w < 1.6) key = lows[0];
          if (!groups.has(key)) groups.set(key, []);
          groups.get(key).push(s);
        }
        for (const [key, ss] of groups) {
          const geo = M[key].clone();
          if (key.startsWith('house')) roleColours(geo, [[(r, g, b) => g > r * 1.3 && g > b, 'houseRoof', 0.9]]);
          geo.userData.rules = key.startsWith('house') ? [[(r, g, b) => g > r * 1.3 && g > b, 'houseRoof', 0.9]] : null;
          const bb = geo.boundingBox, gw = bb.max.x - bb.min.x, gh = bb.max.y - bb.min.y, gd = bb.max.z - bb.min.z;
          const rows = ss.map((s) => {
            if (key.startsWith('house')) { const k = Math.min(s.w / gw, s.d / gd) * 0.95; return [s.x, 0, s.z, k, k * (0.9 + s.r * 0.25), k, s.rot]; }
            const sw = s.rot % Math.PI ? s.d : s.w, sd = s.rot % Math.PI ? s.w : s.d;
            return [s.x, 0, s.z, sw / gw, s.h / gh, sd / gd, s.rot];
          });
          const m = this.buildingSet(geo, rows, ss);
          m.userData.geoKey = key;
        }
        this.fallbackCity.visible = false;
        this.bldSets = this.bldSets.filter((m) => m !== this.fallbackCity);
        this.group.remove(this.fallbackCity);
      }
      // trees: three species and a pine, bushes in two kinds, all instanced
      if (this.treeAt.length && M.treeA) {
        const species = ['treeA', 'treeB', 'treeC', 'pine'].filter((k) => M[k]);
        const by = new Map();
        for (const t of this.treeAt) { const k = species[Math.floor(t[4] * species.length) % species.length]; if (!by.has(k)) by.set(k, []); by.get(k).push(t); }
        for (const [k, ts] of by) {
          const geo = M[k].clone();
          geo.userData.rules = [[LEAF, TREE_RULES[k], 0], [() => true, 'trunk', 0]];
          roleColours(geo, geo.userData.rules);
          const h = geo.boundingBox.max.y, base = k === 'pine' ? 1.25 : 1.2;
          const tints = ts.map((t) => new THREE.Color().setScalar(0.88 + t[5] * 0.24));
          this.trees.push(this.instanceSet(geo, this.treeMat, ts.map(([x, y, z, s, a]) => [x, y, z, s * 0.95, (s * base) / h, s * 0.95, a * TAU]), tints));
        }
        this.fallbackTrees.visible = false;
      }
      if (this.bushAt.length && M.bush) {
        const kinds = ['bush', 'bush2'].filter((k) => M[k]);
        for (const [ki, k] of kinds.entries()) {
          const geo = M[k].clone();
          geo.userData.rules = [[() => true, TREE_RULES[k], 0]];
          roleColours(geo, geo.userData.rules);
          const bs = this.bushAt.filter((b, i) => i % kinds.length === ki);
          const w = geo.boundingBox.max.x - geo.boundingBox.min.x, k0 = 0.5 / w;
          this.trees.push(this.instanceSet(geo, this.treeMat, bs.map(([x, y, z, s, a]) => [x, y, z, s * k0, s * k0, s * k0, a * TAU]), bs.map((b) => new THREE.Color().setScalar(0.85 + b[4] * 0.25))));
        }
      }
      // cabs: the Kenney taxi, nose along +x, in a soft butter yellow
      if (M.taxi) {
        const geo = M.taxi.clone();
        const len = geo.boundingBox.max.z - geo.boundingBox.min.z, k = 0.6 / len;
        geo.applyMatrix4(TM(0, -0.02, 0, k, k, k, Math.PI / 2));
        geo.userData.rules = [[(r, g, b) => r > 0.5 && g > 0.2 && b < 0.2 && r > b * 3, 'cab', 0]];
        roleColours(geo, geo.userData.rules);
        geo.attributes.aGlow.array.fill(0);
        const m = new THREE.InstancedMesh(geo, this.cabBodies.material, this.cabBodies.count);
        m.frustumCulled = false;
        this.group.remove(this.cabBodies);
        this.cabBodies = m;
        this.group.add(m);
      }
      this.models = M;
      this.setTheme(THEME);
    } catch (e) {
      console.warn('city: could not use the models', e);
    }
  }

  buildRiver() {
    const { near, far } = this.river;
    const mid = (near + far) / 2, width = near - far, wide = this.skyline.radius * 2.2;
    // deep indigo water, darker under the promenade, lifting a touch toward the far bank
    const gc = document.createElement('canvas');
    gc.width = 4; gc.height = 128;
    const gg = gc.getContext('2d'), gr = gg.createLinearGradient(0, 0, 0, 128);
    gr.addColorStop(0, '#ffffff'); gr.addColorStop(0.5, '#d4d8e6'); gr.addColorStop(1, '#a3a9c2');
    gg.fillStyle = gr; gg.fillRect(0, 0, 4, 128);
    const gt = new THREE.CanvasTexture(gc);
    gt.colorSpace = THREE.SRGBColorSpace;
    this.waterMat = std({ color: P('water'), map: gt, roughness: 0.25, metalness: 0.3 });
    const water = new THREE.Mesh(new THREE.PlaneGeometry(wide, width).rotateX(-Math.PI / 2), this.waterMat);
    water.position.set(0, -0.008, mid);
    this.group.add(water);
    // two slowly drifting layers of soft reflections from the lit far bank
    this.reflections = [];
    for (let i = 0; i < 2; i++) {
      const tex = reflectionTexture(31 + i * 17, i ? 0.6 : 0.85);
      tex.repeat.set(i ? 3 : 4, 1);
      const m = new THREE.Mesh(new THREE.PlaneGeometry(wide, width - 0.5).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0.6, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
      m.position.set(0, -0.006 + i * 0.001, mid);
      m.renderOrder = 1;
      this.group.add(m);
      this.reflections.push(m);
    }
    // stone embankments with a rounded coping on both banks, a rounded railing along the promenade, a low arched
    // bridge with rounded rails on the west side and a little pier on the east: one vertex-coloured mesh
    const parts = [];
    for (const [ez, s] of [[near, 1], [far, -1]]) {
      parts.push([rbox(wide, 0.16, 0.3, 0.05, 1), TM(0, -0.06, ez - s * 0.08), 'bank']);
      parts.push([rbox(wide, 0.05, 0.38, 0.024, 1), TM(0, 0.02, ez - s * 0.06), 'stoneLt']);
    }
    parts.push([CYL, TM(0, 0.3, near - 0.02, 0.018, wide, 0.018, 0, 0, Math.PI / 2), 'iron']);
    for (let x = -wide / 2 + 1; x < wide / 2; x += 1.6) if (Math.abs(x - this.bridgeX) > 0.9) parts.push([CYL, TM(x, 0.17, near - 0.02, 0.016, 0.28, 0.016), 'iron']);
    const bx = this.bridgeX, span = width + 1.2;
    parts.push([rbox(1.15, 0.1, span, 0.04, 1), TM(bx, 0.3, mid), 'stoneLt']);
    for (const s of [-1, 1]) {
      parts.push([CYL, TM(bx + s * 0.55, 0.5, mid, 0.024, span, 0.024, 0, Math.PI / 2), 'stoneLt']);
      for (let k = -6; k <= 6; k++) parts.push([CYL, TM(bx + s * 0.55, 0.42, mid + (k / 6.4) * span * 0.5, 0.014, 0.16, 0.014), 'iron']);
      const arch = new THREE.TorusGeometry(width * 0.5, 0.05, 8, 28, Math.PI);
      parts.push([arch, TM(bx + s * 0.5, 0.25, mid, 1, 0.3, 1, Math.PI / 2), 'stone']);
    }
    for (const k of [-0.3, 0.3]) parts.push([rbox(0.9, 0.42, 0.3, 0.06, 1), TM(bx, 0.08, mid + k * width), 'stone']);
    for (const ez of [near + 0.45, far - 0.45]) parts.push([rbox(1.3, 0.32, 0.5, 0.06, 1), TM(bx, 0.15, ez), 'stone']);
    const px = this.b.x1 - 3.4, plen = 1.7;
    parts.push([rbox(0.7, 0.05, plen + 0.3, 0.015, 1), TM(px, 0.12, near - plen / 2), 'bench']);
    for (const s of [-1, 1]) for (let k = 0; k < 3; k++) parts.push([CYL, TM(px + s * 0.3, 0.02, near - 0.25 - k * 0.68, 0.04, 0.42, 0.04), 'iron']);
    parts.push([CYL, TM(px, 0.45, near - plen, 0.018, 0.62, 0.018), 'iron']);
    // lamps on the bridge and the pier head (self-lit)
    parts.push([BALL, TM(px, 0.78, near - plen, 0.06, 0.07, 0.06), 'lampHead', 1.6]);
    for (const s of [-1, 1]) for (const k of [-0.36, 0.36]) { const z = mid + k * width; parts.push([CYL, TM(bx + s * 0.55, 0.62, z, 0.016, 0.24, 0.016), 'iron'], [BALL, TM(bx + s * 0.55, 0.76, z, 0.055, 0.065, 0.055), 'lampHead', 1.6]); }
    this.riverMesh = this.vc(parts);
    // a little ferry crossing the river, and a slow barge stacked with crates, working the other way
    const ferry = this.vc([[rbox(1.4, 0.22, 0.5, 0.09, 2), TM(0, 0.06, 0), 'ferry'], [rbox(0.9, 0.22, 0.4, 0.07, 2), TM(-0.1, 0.27, 0), 'ferryDeck'], [rbox(0.82, 0.05, 0.42, 0.02, 1), TM(-0.1, 0.3, 0), 'lampHead', 1.2]]);
    ferry.position.set(-20, -0.05, mid + width * 0.2);
    this.ferry = ferry;
    const bparts = [[rbox(2.1, 0.2, 0.56, 0.07, 2), TM(0, 0.05, 0), 'barge'], [rbox(2.0, 0.03, 0.5, 0.01, 1), TM(0, 0.17, 0), 'bargeDeck'], [rbox(0.36, 0.34, 0.4, 0.05, 1), TM(0.78, 0.33, 0), 'ferry'], [rbox(0.42, 0.04, 0.46, 0.015, 1), TM(0.78, 0.52, 0), 'awning'], [rbox(0.02, 0.12, 0.3, 0.005, 1), TM(0.6, 0.36, 0), 'lampHead', 1.3]];
    ['crate1', 'crate2', 'crate3', 'crate1', 'crate2'].forEach((c, i) => bparts.push([rbox(0.26, 0.24, 0.3, 0.03, 1), TM(-0.8 + i * 0.3, 0.3 + (i % 2) * 0.02, i % 2 ? 0.08 : -0.06), c]));
    const barge = this.vc(bparts);
    barge.position.set(14, -0.05, mid - width * 0.22);
    this.barge = barge;
    // soft shimmering lamp streaks on the water
    const n = 70;
    this.streaks = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: cookieTexture(), color: '#ffcf96', transparent: true, opacity: 0.2, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }), n);
    const rnd = mulberry(77), o = new THREE.Object3D();
    for (let i = 0; i < n; i++) { o.position.set(-30 + rnd() * 60, -0.004, far + 0.5 + rnd() * (width - 1)); o.scale.set(0.4 + rnd() * 1.2, 1, 0.07); o.updateMatrix(); this.streaks.setMatrixAt(i, o.matrix); }
    this.streaks.renderOrder = 2;
    this.group.add(this.streaks);
  }

  buildCabs() {
    const r = this.ring;
    // a rectangular loop around the block; cabs drive clockwise in the outer lane. All the cabs are two instanced
    // meshes (bodies, lights). They keep their distance from the cab in front, so none drives through another.
    const lane = 0.28;
    const pts = [[r.x0 - lane, r.z0 - lane], [r.x1 + lane, r.z0 - lane], [r.x1 + lane, r.z1 + lane], [r.x0 - lane, r.z1 + lane]];
    this.loop = pts;
    this.loopLen = pts.reduce((L, p, i) => L + Math.hypot(pts[(i + 1) % 4][0] - p[0], pts[(i + 1) % 4][1] - p[1]), 0);
    // stand-in until the taxi model arrives: a rounded body and cabin
    const body = mergeParts([[rbox(0.58, 0.14, 0.28, 0.05, 2), TM(0, 0.13, 0), 'cab'], [rbox(0.3, 0.12, 0.24, 0.045, 2), TM(-0.03, 0.25, 0), 'cabDark'], ...[[0.18, 0.15], [-0.18, 0.15], [0.18, -0.15], [-0.18, -0.15]].map(([x, z]) => [CYL, TM(x, 0.06, z, 0.06, 0.04, 0.06, 0, Math.PI / 2), 'tire'])]);
    this.painted.push(body);
    // small warm headlights in front, red tail lights behind, and a faint warm pool ahead of each cab
    const lights = mergeParts([[BALL, TM(0.3, 0.12, 0.085, 0.014, 0.018, 0.026), 'headlight', 1.8], [BALL, TM(0.3, 0.12, -0.085, 0.014, 0.018, 0.026), 'headlight', 1.8], [BALL, TM(-0.3, 0.13, 0.09, 0.012, 0.016, 0.024), 'tail', 1.6], [BALL, TM(-0.3, 0.13, -0.09, 0.012, 0.016, 0.024), 'tail', 1.6]]);
    this.painted.push(lights);
    const n = 10;
    this.cabBodies = new THREE.InstancedMesh(body, lam({ vertexColors: true }, { glow: true }), n);
    this.cabLights = new THREE.InstancedMesh(lights, this.vcMat, n);
    this.cabBodies.frustumCulled = this.cabLights.frustumCulled = false;
    this.group.add(this.cabBodies, this.cabLights);
    this.cabs = [];
    for (let i = 0; i < n; i++) this.cabs.push({ s: (i / n) * this.loopLen, ph: i * 2.1 });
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
    for (const m of this.bldSets || []) { this.paintBuildings(m); if (m.geometry.userData.rules) roleColours(m.geometry, m.geometry.userData.rules); }
    for (const m of this.trees || []) if (m.geometry.userData.rules) roleColours(m.geometry, m.geometry.userData.rules);
    if (this.models && this.cabBodies.geometry.userData.rules) roleColours(this.cabBodies.geometry, this.cabBodies.geometry.userData.rules);
    this.groundMat.color.set(T.ground);
    this.lineMat.color.set(T.lane);
    this.bldMat.color.set(T.bldMul);
    U.uWinI.value = T.winI; U.uWinFrac.value = T.winFrac; U.uGlassMix.value = T.glassMix; U.uGlass.value.set(T.glass);
    T.win.forEach((c, i) => U[`uWin${i}`].value.set(c));
    U.uGlowI.value = night ? 1 : 0.15;
    this.headMat.emissiveIntensity = night ? 1.7 : 0.1;
    this.glows.visible = night;
    this.waterMat.color.set(T.water);
    this.waterMat.roughness = night ? 0.25 : 0.45; this.waterMat.metalness = night ? 0.3 : 0.1;
    this.streaks.material.color.set(night ? '#ffcf96' : '#fff6e2');
    this.reflections.forEach((m, i) => { m.material.color.set(night ? '#ffffff' : '#fff0d0'); m.userData.base = night ? (i ? 0.38 : 0.58) : (i ? 0.1 : 0.16); });
  }

  update(dt) {
    this.time += dt;
    const t = this.time;
    if (this.scene.fog) U.uHaze.value.copy(this.scene.fog.color);
    const C = this.cabs, o = this.cabO;
    for (let i = 0; i < C.length; i++) {
      const c = C[i];
      // each cab has its own easy pace, and slows to a stop rather than close on the cab ahead
      const gap = (C[(i + 1) % C.length].s - c.s + this.loopLen * 2) % this.loopLen;
      c.s += (1.3 + Math.sin(t * 0.13 + c.ph) * 0.3) * Math.max(0, Math.min(1, (gap - 1) / 0.8)) * dt;
      const [x, z, a] = this.pointOnLoop(c.s);
      o.position.set(x, -0.01, z); o.rotation.y = a; o.updateMatrix();
      this.cabBodies.setMatrixAt(i, o.matrix); this.cabLights.setMatrixAt(i, o.matrix);
    }
    this.cabBodies.instanceMatrix.needsUpdate = this.cabLights.instanceMatrix.needsUpdate = true;
    this.streaks.material.opacity = (this.night ? 0.2 : 0.1) + Math.sin(t * 1.7) * 0.05;
    this.reflections.forEach((m, i) => { m.material.map.offset.x = (t * (i ? -0.004 : 0.0028)) % 1; m.material.opacity = m.userData.base * (0.88 + Math.sin(t * (0.9 + i * 0.5) + i * 2) * 0.12); });
    if (this.ferry) { this.ferry.position.x = -24 + ((t * 0.6) % 48); this.ferry.position.y = -0.05 + Math.sin(t * 1.5) * 0.015; }
    if (this.barge) { this.barge.position.x = 22 - ((t * 0.22 + 8) % 44); this.barge.position.y = -0.05 + Math.sin(t * 1.1 + 2) * 0.01; }
  }
}

// ---------- shells: the closed factory buildings on the lots that are not being looked into ----------
// A shell costs four draw calls (walls and roof, windows, status beacon, truck) and has no per-worker meshes.
// What goes on inside shows in its windows: more of them light up, and warmer, as the crew on that floor grows; the
// clerestory glass of the roof always keeps a low warm glow at night and brightens with the crew.
// The three buildings have different roofs (sawtooth, monitor, barrel vaults), each with its number painted on it.
export const STATUS_COLORS = { free: '#5d6684', running: '#e2bd6a', waiting: '#8ee6a8', done: '#8fb3ff', failed: '#ff8a80' };
const SHELL_H = 1.5; // wall height above the plinth
const shellGeos = [];

// seven-segment strokes for the painted building number (digit "up" points north, -z)
const SEGS = { 1: 'bc', 2: 'abged', 3: 'abgcd' };
function digitParts(n, x, y, z, s, role) {
  const w = 0.9 * s, h = 1.5 * s, t = 0.2 * s, out = [];
  const H = (cz) => [rbox(w, 0.012, t, t * 0.45, 1), TM(x, y, z + cz), role];
  const V = (cx, cz) => [rbox(t, 0.012, h / 2, t * 0.45, 1), TM(x + cx, y, z + cz), role];
  const seg = { a: H(-h / 2), g: H(0), d: H(h / 2), f: V(-w / 2 + t / 2, -h / 4), b: V(w / 2 - t / 2, -h / 4), e: V(-w / 2 + t / 2, h / 4), c: V(w / 2 - t / 2, h / 4) };
  for (const k of SEGS[n]) out.push(seg[k]);
  return out;
}

function shellGeometry(d, variant) {
  if (shellGeos[variant]) return shellGeos[variant];
  const hw = d.w / 2, hd = d.d / 2, y0 = 0.035, top = y0 + SHELL_H;
  const wall = `wall${variant}`, wallDk = `wallDk${variant}`;
  const parts = [], wins = [], sky = [];
  const add = (geo, m, role, glow) => parts.push([geo, m, role, glow]);
  const BOX = new THREE.BoxGeometry(1, 1, 1);
  const B = (x, y, z, w, h, dd, role, r = 0.03, glow) => (Math.min(w, h, dd) < 0.07 || r <= 0.012 ? add(BOX, TM(x, y, z, w, h, dd), role, glow) : add(rbox(w, h, dd, r, 1), TM(x, y, z), role, glow));
  // plinth (the size of the open floor's base slab), walls, band course, cornice
  add(slab(d.w + 0.54, d.d + 0.54, y0 + 0.05, 0.3, 0.02), TM(0, -0.03, 0), 'plinth');
  B(0, y0 + SHELL_H / 2, 0, d.w, SHELL_H, d.d, wall, 0.06);
  B(0, y0 + 0.36, 0, d.w + 0.05, 0.05, d.d + 0.05, 'cap', 0.02);
  B(0, top - 0.02, 0, d.w + 0.12, 0.1, d.d + 0.12, 'cap', 0.04);
  // parapet with a soft rounded cap all round, and the roof deck inside it
  for (const s of [-1, 1]) {
    B(0, top + 0.1, s * (hd - 0.1), d.w, 0.2, 0.2, wallDk, 0.04); B(0, top + 0.215, s * (hd - 0.1), d.w + 0.06, 0.07, 0.28, 'cap', 0.034);
    B(s * (hw - 0.1), top + 0.1, 0, 0.2, 0.2, d.d, wallDk, 0.04); B(s * (hw - 0.1), top + 0.215, 0, 0.28, 0.07, d.d + 0.06, 'cap', 0.034);
  }
  B(0, top + 0.03, 0, d.w - 0.3, 0.04, d.d - 0.3, 'roof', 0.015);
  // corner piers
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) B(sx * hw, y0 + SHELL_H / 2, sz * hd, 0.28, SHELL_H + 0.02, 0.28, wallDk, 0.06);
  // a wall window: glass quad just proud of the wall, a dark mullion cross and a stone sill
  const win = (x, y, z, w, h, axis) => {
    const e = 0.014;
    if (axis === 'z') { const s = Math.sign(z); wins.push([[x - w / 2, y - h / 2, z + s * e], [x + w / 2, y - h / 2, z + s * e], [x + w / 2, y + h / 2, z + s * e], [x - w / 2, y + h / 2, z + s * e]]); sky.push(0); B(x, y, z, 0.035, h, 0.05, 'frame', 0.012); B(x, y, z, w, 0.035, 0.05, 'frame', 0.012); B(x, y - h / 2 - 0.03, z, w + 0.1, 0.05, 0.1, 'cap', 0.02); }
    else { const s = Math.sign(x); wins.push([[x + s * e, y - h / 2, z - w / 2], [x + s * e, y - h / 2, z + w / 2], [x + s * e, y + h / 2, z + w / 2], [x + s * e, y + h / 2, z - w / 2]]); sky.push(0); B(x, y, z, 0.05, h, 0.035, 'frame', 0.012); B(x, y, z, 0.05, 0.035, w, 'frame', 0.012); B(x, y - h / 2 - 0.03, z, 0.1, 0.05, w + 0.1, 'cap', 0.02); }
  };
  const wy = y0 + 0.9;
  for (let k = 0; k < 12; k++) for (const sz of [-1, 1]) win((k - 5.5) * 1.44, wy, sz * hd, 0.96, 0.62, 'z');
  for (const z of [-3.9, -2.5, 2.5, 3.9]) for (const sx of [-1, 1]) win(sx * hw, wy, z, 0.96, 0.62, 'x');
  const rt = top + 0.05; // roof deck level
  // roof kit shared by all three: AC units, a chimney, a water tower, a painted number on a pad
  const ac = (x, z, ry = 0) => { add(rbox(0.62, 0.3, 0.46, 0.06, 2), TM(x, rt + 0.15, z, 1, 1, 1, ry), 'ac'); add(CYL, TM(x + 0.08, rt + 0.31, z, 0.14, 0.02, 0.14), 'fan'); add(rbox(0.66, 0.04, 0.5, 0.015, 1), TM(x, rt + 0.01, z, 1, 1, 1, ry), 'metal'); };
  const chimney = (x, z, h = 1.0) => { add(CYL, TM(x, rt + h / 2, z, 0.14, h, 0.14), wallDk); add(CYL, TM(x, rt + h + 0.03, z, 0.17, 0.07, 0.17), 'cap'); add(CYL, TM(x, rt + h + 0.07, z, 0.1, 0.02, 0.1), 'frame'); };
  const tower = (x, z, s = 1) => {
    const lh = 0.55 * s, r = 0.34 * s, th = 0.52 * s;
    for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) add(CYL, TM(x + a * r * 0.62, rt + lh / 2, z + b * r * 0.62, 0.022, lh, 0.022), 'frame');
    add(CYL, TM(x, rt + lh * 0.45, z, r * 0.72, 0.025, r * 0.72), 'frame');
    add(rbox(r * 2, th, r * 2, r * 0.95, 3), TM(x, rt + lh + th / 2, z), 'tank');
    for (const k of [0.25, 0.75]) add(CYL, TM(x, rt + lh + th * k, z, r * 1.01, 0.02, r * 1.01), 'tankDk');
    add(CONE, TM(x, rt + lh + th + 0.12 * s, z, r * 1.08, 0.26 * s, r * 1.08), 'tankDk');
    add(BALL, TM(x, rt + lh + th + 0.27 * s, z, 0.04, 0.04, 0.04), 'tankDk');
  };
  const number = (x, z) => { add(slab(1.7, 2.1, 0.02, 0.3, 0.006), TM(x, rt - 0.005, z), 'roofPad'); for (const p of digitParts(variant + 1, x, rt + 0.018, z, 1, 'paint')) add(...p); };
  // skylight glass: a quad in the windows mesh that keeps a warm glow
  const glass = (q) => { wins.push(q); sky.push(1); };
  if (variant === 0) {
    // building 1: four rows of sawtooth roof, the upright clerestory glass facing south
    const L = 13.6, xc = 1.45, td = 1.9, th = 0.55;
    for (const z0 of [-4.6, -2.3, 0, 2.3]) {
      add(tooth(L, td, th), TM(xc, rt, z0 + td / 2), 'saw');
      const zs = z0 + td + 0.012;
      glass([[xc - L / 2 + 0.12, rt + 0.06, zs], [xc + L / 2 - 0.12, rt + 0.06, zs], [xc + L / 2 - 0.12, rt + th - 0.1, zs], [xc - L / 2 + 0.12, rt + th - 0.1, zs]]);
      for (let k = 1; k < 8; k++) B(xc - L / 2 + (k * L) / 8, rt + th / 2 - 0.02, zs, 0.04, th - 0.12, 0.03, 'frame', 0.01);
      B(xc, rt + 0.04, zs + 0.01, L, 0.06, 0.06, 'frame', 0.02);
    }
    number(-7.3, 0.1);
    tower(-7.3, -3.7, 1.15);
    chimney(-6.2, 3.95, 1.05);
    for (const x of [-0.2, 2.6, 5.4]) ac(x, 4.75);
  } else if (variant === 1) {
    // building 2: a long raised monitor roof down the middle, glazed both sides, with a soft gabled top
    const L = 12, xc = -1.6, mz = -0.4, mw = 2.2, mh = 0.5;
    B(xc, rt + mh / 2, mz, L, mh, mw, 'saw', 0.05);
    add(tooth(L, mw / 2 + 0.06, 0.32), TM(xc, rt + mh, mz - mw / 4), 'roofLt');
    add(tooth(L, mw / 2 + 0.06, 0.32), TM(xc, rt + mh, mz + mw / 4, 1, 1, 1, Math.PI), 'roofLt');
    for (const s of [-1, 1]) {
      const zs = mz + s * (mw / 2 + 0.012);
      glass(s > 0 ? [[xc - L / 2 + 0.15, rt + 0.1, zs], [xc + L / 2 - 0.15, rt + 0.1, zs], [xc + L / 2 - 0.15, rt + mh - 0.08, zs], [xc - L / 2 + 0.15, rt + mh - 0.08, zs]] : [[xc + L / 2 - 0.15, rt + 0.1, zs], [xc - L / 2 + 0.15, rt + 0.1, zs], [xc - L / 2 + 0.15, rt + mh - 0.08, zs], [xc + L / 2 - 0.15, rt + mh - 0.08, zs]]);
      for (let k = 1; k < 10; k++) B(xc - L / 2 + (k * L) / 10, rt + mh / 2, zs, 0.04, mh - 0.14, 0.03, 'frame', 0.01);
    }
    // three square roof lanterns on the south side
    for (const x of [-5.6, -1.6, 2.4]) {
      B(x, rt + 0.1, 3.0, 1.3, 0.2, 1.3, 'saw', 0.05);
      glass([[x - 0.52, rt + 0.215, 3.52], [x + 0.52, rt + 0.215, 3.52], [x + 0.52, rt + 0.215, 2.48], [x - 0.52, rt + 0.215, 2.48]]);
      B(x, rt + 0.22, 3.0, 1.06, 0.03, 0.05, 'frame', 0.012);
    }
    for (const x of [-6.2, -3.4, -0.6, 2.2]) ac(x, -3.85);
    number(7.0, 0.1);
    tower(7.0, -3.55, 1.0);
    chimney(6.3, 3.9, 1.25); chimney(7.35, 3.9, 0.95);
  } else {
    // building 3: three barrel-vault roofs with a glazed strip along each crest
    const L = 11, xc = -2.3, rz = 1.3, vh = 0.85;
    for (const vz of [-3.2, 0, 3.2]) {
      add(new THREE.CylinderGeometry(1, 1, L, 22, 1, false, 0, Math.PI), TM(xc, rt, vz, vh, 1, rz, 0, 0, Math.PI / 2), 'saw');
      const cy = rt + vh + 0.012;
      glass([[xc - L / 2 + 0.3, cy, vz + 0.28], [xc + L / 2 - 0.3, cy, vz + 0.28], [xc + L / 2 - 0.3, cy, vz - 0.28], [xc - L / 2 + 0.3, cy, vz - 0.28]]);
      for (let k = 0; k <= 10; k++) add(CYL, TM(xc - L / 2 + 0.3 + (k * (L - 0.6)) / 10, rt, vz, vh * 1.01, 0.05, rz * 1.01, 0, 0, Math.PI / 2), 'roofLt');
    }
    number(6.7, -1.7);
    tower(7.1, 3.0, 1.25);
    chimney(4.9, 4.3, 1.1);
    for (const x of [4.9, 6.5]) ac(x, 0.95);
  }
  // the mast that carries the status beacon
  const mast = [-hw + 1.0, rt, hd - 1.0];
  add(CYL, TM(mast[0], mast[1] + 0.06, mast[2], 0.08, 0.12, 0.08), 'frame'); add(CYL, TM(mast[0], mast[1] + 0.45, mast[2], 0.016, 0.9, 0.016), 'metal');
  // roll-up dock door on the east wall, street door with an awning and two little lamps on the west wall
  const dz = (d.dock[0] + d.dock[1]) / 2, dw = d.dock[1] - d.dock[0];
  B(hw + 0.01, y0 + 0.52, dz, 0.05, 1.04, dw, 'door', 0.015);
  for (let i = 0; i < 5; i++) B(hw + 0.04, y0 + 0.14 + i * 0.2, dz, 0.025, 0.03, dw - 0.06, 'slat', 0.01);
  for (const z of d.dock) B(hw + 0.03, y0 + 0.55, z, 0.12, 1.1, 0.12, 'trim', 0.03);
  B(hw + 0.03, y0 + 1.13, dz, 0.12, 0.14, dw + 0.12, 'trim', 0.03);
  const lz = (d.door[0] + d.door[1]) / 2, lw = d.door[1] - d.door[0];
  B(-hw - 0.01, y0 + 0.6, lz, 0.05, 1.2, lw, 'door', 0.015);
  for (const z of d.door) B(-hw - 0.03, y0 + 0.62, z, 0.1, 1.25, 0.1, 'trim', 0.03);
  B(-hw - 0.03, y0 + 1.28, lz, 0.1, 0.1, lw + 0.1, 'trim', 0.03);
  B(-hw - 0.2, y0 + 1.4, lz, 0.42, 0.05, lw + 0.5, 'awning', 0.02);
  for (const z of d.door) add(BALL, TM(-hw - 0.08, y0 + 1.05, z + Math.sign(z - lz) * 0.18, 0.05, 0.065, 0.05), 'lampHead', 1.5);
  B(hw + 0.08, y0 + 1.32, dz, 0.08, 0.06, 0.3, 'lampHead', 0.02, 1.3);
  // window quads as plain triangles; each shell colours its own copy
  const pos = new Float32Array(wins.length * 18);
  wins.forEach((q, i) => [0, 1, 2, 0, 2, 3].forEach((v, k) => pos.set(q[v], i * 18 + k * 3)));
  const rnd = mulberry(4242 + variant);
  // the truck parked at the dock, origin at its tail: rounded body and cab, small warm headlights, red tail lights
  const tp = [[rbox(1.4, 0.4, 0.8, 0.07, 2), TM(0.7, 0.33, 0), 'truck'], [rbox(0.46, 0.62, 0.8, 0.12, 2), TM(1.63, 0.42, 0), 'truckCab'], [rbox(0.08, 0.24, 0.66, 0.04, 1), TM(1.83, 0.56, 0), 'glassDk'], [rbox(1.0, 0.1, 0.012, 0.005, 1), TM(0.7, 0.3, 0.404), 'truckCab']];
  for (const [x, z] of [[0.25, 0.4], [1.0, 0.4], [1.6, 0.4], [0.25, -0.4], [1.0, -0.4], [1.6, -0.4]]) tp.push([CYL, TM(x, 0.12, z, 0.13, 0.07, 0.13, 0, Math.PI / 2), 'tire']);
  for (const z of [0.28, -0.28]) tp.push([BALL, TM(1.86, 0.24, z, 0.02, 0.035, 0.05), 'headlight', 1.8], [BALL, TM(-0.005, 0.2, z, 0.015, 0.03, 0.045), 'tail', 1.5]);
  const geo = { body: mergeParts(parts), winPos: new THREE.BufferAttribute(pos, 3), winCount: wins.length, sky, order: wins.map(() => rnd()), shade: wins.map(() => 0.8 + rnd() * 0.3), truck: mergeParts(tp), mast: [mast[0], mast[1] + 0.98, mast[2]], height: top + 0.6 };
  shellGeos[variant] = geo;
  return geo;
}

export class Shell {
  // dims (meters, relative to the lot centre): { w, d, dock: [z0, z1], door: [z0, z1], truckX, truckZ }
  // The roof style follows the lot: west = building 1 (sawtooth), north-east = 2 (monitor), south-east = 3 (vaults).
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
    this.bodyMat = patch(new THREE.MeshLambertMaterial({ vertexColors: true, emissive: '#e2bd6a', emissiveIntensity: 0 }), { glow: true, haze: false });
    this.body = new THREE.Mesh(g.body, this.bodyMat);
    this.body.castShadow = false;
    this.body.receiveShadow = true;
    const wg = new THREE.BufferGeometry();
    wg.setAttribute('position', g.winPos);
    this.winCol = new THREE.BufferAttribute(new Float32Array(g.winCount * 18), 3);
    wg.setAttribute('color', this.winCol);
    this.winMat = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide });
    this.windows = new THREE.Mesh(wg, this.winMat);
    this.beaconMat = new THREE.MeshBasicMaterial({ color: STATUS_COLORS.free });
    this.beacon = new THREE.Mesh(new THREE.SphereGeometry(0.15, 12, 8), this.beaconMat);
    this.beacon.position.set(g.mast[0], g.mast[1], g.mast[2]);
    this.lid.add(this.body, this.windows, this.beacon);
    this.truck = new THREE.Mesh(g.truck, Shell.truckMat || (Shell.truckMat = patch(new THREE.MeshLambertMaterial({ vertexColors: true }), { glow: true, haze: false })));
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
    paintRoles(this.g.body);
    paintRoles(this.g.truck);
    this.lit = -1;
    this.setActivity(this.crew || 0, this.busy);
  }
  setStatus(status) { this.status = STATUS_COLORS[status] ? status : 'free'; }
  setHover(on) { this.bodyMat.emissiveIntensity = on ? 0.16 : 0; }

  // crew: workers on this floor; busy: a shift is running. Windows are relit only when the lit count changes.
  setActivity(crew, busy) {
    this.crew = crew; this.busy = busy;
    const g = this.g, frac = crew > 0 ? Math.min(1, 0.3 + crew * 0.07) : busy ? 0.2 : 0.07;
    const lit = Math.round(frac * g.winCount) * 100 + Math.min(12, crew) + (this.night ? 0 : 50000);
    if (lit === this.lit) return;
    this.lit = lit;
    const warm = Math.min(1, crew / 10), a = this.winCol.array, c = this.tmp;
    for (let i = 0; i < g.winCount; i++) {
      const on = g.order[i] < frac;
      if (g.sky[i]) {
        // clerestory glass: always a low warm glow at night, brighter and warmer with the crew
        const k = Math.min(1, 0.22 + frac * 0.95);
        if (this.night) c.set('#4a3a40').lerp(this.tmp2.set('#ffc98a'), k).lerp(this.tmp2.set('#ffa94d'), warm * 0.45).multiplyScalar(0.85 + g.shade[i] * 0.2);
        else c.set('#b9cadb').lerp(this.tmp2.set('#f6dfae'), crew > 0 ? 0.35 + warm * 0.3 : 0);
      } else if (this.night) { if (on) c.set('#ffe2b0').lerp(this.tmp2.set('#ffa94d'), warm * (0.6 + g.order[i] * 0.4)).multiplyScalar(g.shade[i]); else c.set('#272b44'); }
      else if (on) c.set('#f6dfae').lerp(this.tmp2.set('#ffc46e'), warm * 0.6); else c.set(i % 3 ? '#8ea6c0' : '#7f98b4');
      for (let k = 0; k < 6; k++) { a[i * 18 + k * 3] = c.r; a[i * 18 + k * 3 + 1] = c.g; a[i * 18 + k * 3 + 2] = c.b; }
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
      for (const m of [this.bodyMat, this.winMat, this.beaconMat]) { m.opacity = k; const tr = k < 0.999; if (m.transparent !== tr) { m.transparent = tr; m.needsUpdate = true; } }
    }
    this.truck.visible = showTruck;
    this.truck.position.x = this.dims.truckX + truckX;
    if (!this.lid.visible) return;
    // the windows breathe a little when there is a crew inside
    this.winMat.color.setScalar(this.crew > 0 ? 1 + Math.sin(t * 2.3 + this.group.position.x) * 0.06 : 1);
    const s = this.status, b = this.beaconMat.color.set(STATUS_COLORS[s]);
    const pulse = s === 'running' ? 0.75 + Math.sin(t * 4) * 0.35 : s === 'waiting' ? (Math.sin(t * 2.4) > 0 ? 1.15 : 0.45) : s === 'failed' ? 0.9 + Math.sin(t * 7) * 0.25 : s === 'done' ? 1 : 0.7;
    b.multiplyScalar(pulse);
    this.beacon.scale.setScalar(s === 'free' ? 0.7 : 1 + (pulse - 0.8) * 0.25);
  }
}
