// Signage and set dressing for the factory floor (visual round 3, WS3). Everything here is decoration that sits on a
// wall face or lies flat on the floor (decals no thicker than 5 mm), so it never blocks a standing spot or a route and
// PROPS (sim.js) stays the whole truth about furniture.
//
//   enamel room plaques      one per room on the camera-facing (south) face of its wall, beside the door for the
//                            rooms that open south, otherwise on the door's axis; name in Inter semibold plus a line
//                            icon, cream enamel with a station-colour edge (no gold: gold is interactive UI only)
//   wall dressing            framed prints, wall clocks that tell the real time, pegboards, a corkboard, shelves
//   floor zoning             painted border bands, corner marks around each station's working area, door mats
//                            inside every doorway, a woven runner down the Crew Desks walkway, keep-right lane arrows
//   skirting                 a thin rounded baseboard along the inside of every wall, so walls meet the floor cleanly
//
// Cost: every piece is pre-merged into one mesh per material (7 meshes, one InstancedMesh for the clock hands).
// buildDecor(scene) adds them to scene.world and returns { update(dt, t), applyTheme(name, T), stats }.
// The printed things (plaques, prints, clock faces, pegboard, corkboard, notice) share ONE canvas atlas.

import * as THREE from './vendor/three.module.js';
import { ROOMS, STATIONS, W, H, UA, LA, CORRIDORS, SLOTS, OVERFLOW, DESK_AISLE_Y, doorOf, mix } from './sim.js';
import { assetMaps } from './textures.js';

const S = 0.01; // floor pixels -> meters (scene3d.js)
const X = (x) => (x - W / 2) * S;
const Z = (y) => (y - H / 2) * S;
const WALL_H = 0.42; // wall body from 0.04 to 0.46 (scene3d.js buildRoom)
const WALL_HALF = 0.05; // half the wall thickness: the faces are 5 px either side of the wall line
const FLOOR_TOP = 0.07; // room floor slab top
const AISLE_TOP = 0.052; // aisle slab top
const LOBBY_GAP = [474, 576];
const DOCK_GAP = [462, 604];
const DOOR_HALF = 36;

// Station colours for signage, muted toward the plaque cream; the two gold-ish ones (office, dock) are moved off
// gold, which the art bible keeps for interactive UI.
const SIGN_TINT = { office: '#b98a92', dock: '#9fb0a6', lobby: '#a9a2b8', pods: '#9fa8bd' };
const signTint = (key) => SIGN_TINT[key] || mix(STATIONS[key].tint, '#8e8aa0', 0.25);

const THEME = {
  night: { plaque: '#f4ecdc', ink: '#1f1b33', paint: 0.5, paintMul: '#ffffff', base: '#c6bed6', wainscot: '#a59db8', mat: 1, frame: '#3a3550', emissive: 0.5 },
  day: { plaque: '#fdfaf3', ink: '#24212f', paint: 0.42, paintMul: '#bdb2a6', base: '#e0d6c4', wainscot: '#e2d8c7', mat: 1.08, frame: '#4a4458', emissive: 0.06 },
};

// ---------- the atlas ----------
const AW = 1024, AH = 1024;
const PLAQUE_KEYS = ['archive', 'office', 'antenna', 'lobby', 'pods', 'switchboard', 'dock', 'planning', 'workbench', 'engine'];
const CELL = {}; // name -> [x, y, w, h] in atlas pixels
PLAQUE_KEYS.forEach((k, i) => { CELL['plaque:' + k] = [(i % 2) * 512, (i >> 1) * 128, 512, 128]; });
Object.assign(CELL, {
  printHills: [0, 640, 176, 256], printAxo: [176, 640, 176, 256], printShapes: [352, 640, 176, 256],
  map: [0, 896, 352, 128], notice: [352, 896, 176, 128],
  clock: [528, 640, 192, 192], cork: [528, 832, 192, 192],
  peg: [720, 640, 304, 224], pegTools: [720, 864, 304, 160],
});
const PLAQUE_W = 0.42, PLAQUE_H = 0.105, PLAQUE_R = 0.03, PLAQUE_D = 0.01;

let fontFamily = '"Inter", "Segoe UI", system-ui, sans-serif';
let fontPromise = null;
function loadFont() {
  if (fontPromise) return fontPromise;
  if (typeof FontFace === 'undefined' || typeof document === 'undefined') return (fontPromise = Promise.resolve(false));
  const f = new FontFace('CFDecorInter', 'url(assets/fonts/inter-latin-var.woff2)', { weight: '100 900', style: 'normal' });
  fontPromise = f.load().then((ff) => { document.fonts.add(ff); fontFamily = '"CFDecorInter", ' + fontFamily; return true; }).catch(() => false);
  return fontPromise;
}

function rrect(g, x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y); g.lineTo(x + w - r, y); g.quadraticCurveTo(x + w, y, x + w, y + r);
  g.lineTo(x + w, y + h - r); g.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  g.lineTo(x + r, y + h); g.quadraticCurveTo(x, y + h, x, y + h - r);
  g.lineTo(x, y + r); g.quadraticCurveTo(x, y, x + r, y);
  g.closePath();
}

// Line icons in a 100 x 100 box centred on (0, 0); stroke only, round caps.
const ICONS = {
  archive(g) { // open book
    g.moveTo(0, -22); g.quadraticCurveTo(-18, -32, -40, -26); g.lineTo(-40, 26); g.quadraticCurveTo(-18, 20, 0, 30); g.quadraticCurveTo(18, 20, 40, 26); g.lineTo(40, -26); g.quadraticCurveTo(18, -32, 0, -22); g.lineTo(0, 30);
  },
  office(g) { // crown
    g.moveTo(-36, 24); g.lineTo(36, 24); g.moveTo(-36, 24); g.lineTo(-40, -18); g.lineTo(-18, 2); g.lineTo(0, -28); g.lineTo(18, 2); g.lineTo(40, -18); g.lineTo(36, 24);
  },
  antenna(g) { // dish
    g.moveTo(-34, -6); g.quadraticCurveTo(-20, 30, 22, 22); g.closePath(); g.moveTo(-6, 8); g.lineTo(14, -14); g.moveTo(-6, 22); g.lineTo(-14, 36); g.lineTo(10, 36);
    g.moveTo(20, -24); g.quadraticCurveTo(30, -22, 30, -12); g.moveTo(22, -36); g.quadraticCurveTo(42, -34, 42, -14);
  },
  lobby(g) { // door
    g.moveTo(-24, 36); g.lineTo(-24, -34); g.lineTo(24, -34); g.lineTo(24, 36); g.moveTo(-36, 36); g.lineTo(36, 36); g.moveTo(12, 2); g.lineTo(12, 6);
  },
  pods(g) { // monitor
    g.moveTo(-38, -28); g.lineTo(38, -28); g.lineTo(38, 18); g.lineTo(-38, 18); g.closePath(); g.moveTo(0, 18); g.lineTo(0, 32); g.moveTo(-18, 34); g.lineTo(18, 34);
  },
  switchboard(g) { // plug
    g.moveTo(-26, -10); g.lineTo(26, -10); g.lineTo(26, 6); g.quadraticCurveTo(26, 22, 0, 22); g.quadraticCurveTo(-26, 22, -26, 6); g.closePath();
    g.moveTo(-12, -10); g.lineTo(-12, -32); g.moveTo(12, -10); g.lineTo(12, -32); g.moveTo(0, 22); g.lineTo(0, 38);
  },
  dock(g) { // parcel box
    g.moveTo(-34, -14); g.lineTo(0, -32); g.lineTo(34, -14); g.lineTo(34, 22); g.lineTo(0, 38); g.lineTo(-34, 22); g.closePath(); g.moveTo(-34, -14); g.lineTo(0, 4); g.lineTo(34, -14); g.moveTo(0, 4); g.lineTo(0, 38);
  },
  planning(g) { // pin
    g.moveTo(-18, -30); g.lineTo(18, -30); g.moveTo(-12, -30); g.lineTo(-14, 2); g.moveTo(12, -30); g.lineTo(14, 2); g.moveTo(-28, 4); g.lineTo(28, 4); g.moveTo(0, 4); g.lineTo(0, 38);
  },
  workbench(g) { // wrench
    g.moveTo(-30, 30); g.lineTo(6, -6); g.moveTo(6, -6); g.arc(16, -16, 16, Math.PI * 0.75, Math.PI * 0.25 + Math.PI * 2 - 0.0001, false);
    g.moveTo(-30, 30); g.arc(-26, 26, 6, Math.PI * 0.75, Math.PI * 0.75 + 0.001);
  },
  engine(g) { // gear
    const n = 8;
    for (let i = 0; i <= n * 2; i++) { const a = (i / (n * 2)) * Math.PI * 2, rr = i % 2 ? 26 : 36; const a0 = a - 0.18, a1 = a + 0.18; if (i === 0) g.moveTo(Math.cos(a0) * rr, Math.sin(a0) * rr); else g.lineTo(Math.cos(a0) * rr, Math.sin(a0) * rr); g.lineTo(Math.cos(a1) * rr, Math.sin(a1) * rr); }
    g.closePath(); g.moveTo(12, 0); g.arc(0, 0, 12, 0, Math.PI * 2);
  },
};

function drawPlaque(g, key, th) {
  const [x, y, w, h] = CELL['plaque:' + key];
  const tint = signTint(key);
  g.save();
  g.translate(x, y);
  g.fillStyle = tint; g.fillRect(0, 0, w, h); // the bleed (and the plaque's sides) take the edge colour
  rrect(g, 9, 9, w - 18, h - 18, 26); g.fillStyle = th.plaque; g.fill();
  // a fine inner rule, like an enamel sign's printed border
  rrect(g, 16, 16, w - 32, h - 32, 20); g.lineWidth = 2; g.strokeStyle = mix(tint, th.plaque, 0.35); g.stroke();
  // icon badge
  const cx = 66, cy = h / 2;
  g.beginPath(); g.arc(cx, cy, 36, 0, Math.PI * 2); g.fillStyle = mix(tint, th.plaque, 0.55); g.fill();
  g.save(); g.translate(cx, cy); g.scale(0.62, 0.62);
  g.beginPath(); ICONS[key](g);
  g.lineWidth = 7; g.lineCap = 'round'; g.lineJoin = 'round'; g.strokeStyle = th.ink; g.stroke();
  g.restore();
  // name, fitted to the space right of the badge
  const label = STATIONS[key].label, room = w - 122 - 30;
  let size = 56;
  g.font = `600 ${size}px ${fontFamily}`;
  const tw = g.measureText(label).width;
  if (tw > room) { size = Math.floor((size * room) / tw); g.font = `600 ${size}px ${fontFamily}`; }
  g.fillStyle = th.ink; g.textBaseline = 'middle'; g.textAlign = 'left';
  g.fillText(label, 122, h / 2 + 2);
  g.restore();
}

function drawArt(g, th) {
  const frameIn = (name, bg) => { const [x, y, w, h] = CELL[name]; g.save(); g.translate(x, y); g.fillStyle = bg; g.fillRect(0, 0, w, h); return [w, h]; };
  const paper = mix(th.plaque, '#ffffff', 0.3);
  // print 1: dusk hills with a low sun (lavender, peach, teal)
  {
    const [w, h] = frameIn('printHills', paper);
    const m = 14, iw = w - 2 * m, ih = h - 2 * m - 26;
    const sky = g.createLinearGradient(0, m, 0, m + ih); sky.addColorStop(0, '#b7a9d6'); sky.addColorStop(1, '#f2c6ad');
    g.fillStyle = sky; g.fillRect(m, m, iw, ih);
    g.fillStyle = '#fbe3c2'; g.beginPath(); g.arc(m + iw * 0.62, m + ih * 0.52, 26, 0, Math.PI * 2); g.fill();
    g.save(); g.beginPath(); g.rect(m, m, iw, ih); g.clip();
    for (const [yy, c, a] of [[0.62, '#8f86b4', 0.9], [0.72, '#6f8f8c', 1], [0.84, '#4f6e6d', 1]]) {
      g.fillStyle = c; g.globalAlpha = a; g.beginPath(); g.moveTo(m, m + ih); g.lineTo(m, m + ih * yy);
      for (let i = 0; i <= 8; i++) g.quadraticCurveTo(m + iw * (i / 8 - 0.06), m + ih * (yy - 0.08 * Math.sin(i * 1.7 + yy * 9)), m + iw * (i / 8), m + ih * yy);
      g.lineTo(m + iw, m + ih); g.closePath(); g.fill();
    }
    g.restore(); g.globalAlpha = 1;
    g.fillStyle = th.ink; g.globalAlpha = 0.55; g.fillRect(m + 30, h - m - 14, iw - 60, 3); g.globalAlpha = 1;
    g.restore();
  }
  // print 2: a smiling axolotl face (the crew's own mascot), soft teal ground
  {
    const [w, h] = frameIn('printAxo', paper);
    const m = 14, iw = w - 2 * m, ih = h - 2 * m;
    g.fillStyle = '#9fcfc6'; g.fillRect(m, m, iw, ih);
    const cx = w / 2, cy = h * 0.46;
    g.fillStyle = '#e0577d';
    for (const s of [-1, 1]) for (let i = 0; i < 3; i++) { g.save(); g.translate(cx + s * 50, cy - 14 + i * 16); g.rotate(s * (-0.5 + i * 0.45)); g.beginPath(); g.ellipse(s * 18, 0, 20, 7, 0, 0, Math.PI * 2); g.fill(); g.restore(); }
    g.fillStyle = '#f7b9cb'; g.beginPath(); g.ellipse(cx, cy, 52, 40, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#2a2540'; for (const s of [-1, 1]) { g.beginPath(); g.arc(cx + s * 24, cy - 6, 6, 0, Math.PI * 2); g.fill(); }
    g.strokeStyle = '#2a2540'; g.lineWidth = 4; g.lineCap = 'round'; g.beginPath(); g.arc(cx, cy + 4, 16, 0.25 * Math.PI, 0.75 * Math.PI); g.stroke();
    g.fillStyle = '#ff9fb8'; g.globalAlpha = 0.7; for (const s of [-1, 1]) { g.beginPath(); g.ellipse(cx + s * 36, cy + 10, 8, 5, 0, 0, Math.PI * 2); g.fill(); } g.globalAlpha = 1;
    g.fillStyle = '#f6f1e6'; g.font = `700 22px ${fontFamily}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('BE KIND', cx, h - m - 30);
    g.restore();
  }
  // print 3: quiet geometric composition
  {
    const [w, h] = frameIn('printShapes', paper);
    const m = 14, iw = w - 2 * m, ih = h - 2 * m;
    g.fillStyle = '#ece3d3'; g.fillRect(m, m, iw, ih);
    g.fillStyle = '#e9a88f'; g.beginPath(); g.arc(m + iw * 0.38, m + ih * 0.36, 44, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#7d9fc8'; g.fillRect(m + iw * 0.45, m + ih * 0.42, iw * 0.42, ih * 0.3);
    g.fillStyle = '#8fb59f'; g.beginPath(); g.moveTo(m + iw * 0.12, m + ih * 0.9); g.lineTo(m + iw * 0.4, m + ih * 0.55); g.lineTo(m + iw * 0.68, m + ih * 0.9); g.closePath(); g.fill();
    g.restore();
  }
  // world map for the radio room: invented continents (soft blobs) and dotted signal routes
  {
    const [w, h] = frameIn('map', '#dfe6ea');
    g.fillStyle = '#c4d4dc'; g.fillRect(10, 10, w - 20, h - 20);
    g.fillStyle = '#e8e1cf';
    for (const [x, y, rx, ry, a] of [[70, 50, 46, 26, 0.3], [95, 86, 22, 18, 0], [170, 58, 30, 34, -0.2], [240, 46, 54, 22, 0.1], [262, 88, 26, 16, 0.4], [318, 92, 18, 12, 0]]) { g.beginPath(); g.ellipse(x, y, rx, ry, a, 0, Math.PI * 2); g.fill(); }
    g.strokeStyle = '#8a74c8'; g.lineWidth = 3; g.setLineDash([6, 7]); g.lineCap = 'round';
    g.beginPath(); g.moveTo(70, 50); g.quadraticCurveTo(150, 10, 240, 46); g.moveTo(170, 58); g.quadraticCurveTo(220, 110, 318, 92); g.stroke(); g.setLineDash([]);
    g.fillStyle = '#8a74c8'; for (const [x, y] of [[70, 50], [240, 46], [170, 58], [318, 92]]) { g.beginPath(); g.arc(x, y, 5, 0, Math.PI * 2); g.fill(); }
    g.restore();
  }
  // small notice card for Crew Desks
  {
    const [w, h] = frameIn('notice', th.plaque);
    rrect(g, 8, 8, w - 16, h - 16, 14); g.strokeStyle = mix('#9fa8bd', th.plaque, 0.2); g.lineWidth = 4; g.stroke();
    g.fillStyle = th.ink; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = `700 24px ${fontFamily}`; g.fillText('QUIET', w / 2, 44);
    g.font = `500 18px ${fontFamily}`; g.fillText('deep work', w / 2, 76);
    g.beginPath(); g.arc(w / 2 + 42, 44, 9, 0.6, 5.2); g.lineWidth = 3; g.stroke();
    g.restore();
  }
  // clock face
  {
    const [x, y, w] = CELL.clock;
    g.save(); g.translate(x + w / 2, y + w / 2);
    g.fillStyle = mix(th.plaque, '#ffffff', 0.4); g.fillRect(-w / 2, -w / 2, w, w);
    g.strokeStyle = th.ink;
    for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2, big = i % 3 === 0; g.lineWidth = big ? 8 : 4; g.beginPath(); g.moveTo(Math.sin(a) * (big ? 62 : 70), -Math.cos(a) * (big ? 62 : 70)); g.lineTo(Math.sin(a) * 82, -Math.cos(a) * 82); g.stroke(); }
    g.restore();
  }
  // corkboard with pinned cards
  {
    const [w, h] = frameIn('cork', '#c9a06c');
    const r = mulberry(11);
    for (let i = 0; i < 500; i++) { g.fillStyle = `rgba(110,70,40,${0.12 + r() * 0.18})`; g.fillRect(r() * w, r() * h, 2, 2); }
    for (const [x, y, c, a] of [[28, 26, '#fdf6e6', -0.08], [104, 34, '#ffd9c8', 0.06], [40, 110, '#d8ecdf', 0.05], [112, 112, '#dfe3fa', -0.06]]) {
      g.save(); g.translate(x + 28, y + 28); g.rotate(a); g.fillStyle = 'rgba(40,30,20,0.18)'; g.fillRect(-26, -24, 58, 58); g.fillStyle = c; g.fillRect(-29, -29, 58, 58);
      g.fillStyle = 'rgba(42,37,64,0.5)'; for (let k = 0; k < 3; k++) g.fillRect(-20, -10 + k * 11, 40 - k * 9, 3);
      g.fillStyle = '#c96a7a'; g.beginPath(); g.arc(0, -22, 5, 0, Math.PI * 2); g.fill(); g.restore();
    }
    g.restore();
  }
  // pegboard: perforated hardboard with painted tool outlines and the tools hanging on them
  {
    const [w, h] = frameIn('peg', '#cdb48f');
    g.fillStyle = 'rgba(70,50,30,0.45)';
    for (let yy = 12; yy < h; yy += 20) for (let xx = 12; xx < w; xx += 20) { g.beginPath(); g.arc(xx, yy, 2.6, 0, Math.PI * 2); g.fill(); }
    const tool = (draw, c, x, y, a) => { g.save(); g.translate(x, y); g.rotate(a); g.fillStyle = c; g.strokeStyle = c; draw(); g.restore(); };
    // hammer
    tool(() => { g.fillRect(-5, -10, 10, 92); g.fillRect(-26, -24, 52, 18); }, '#6f6a82', 52, 60, 0);
    // wrench
    tool(() => { g.fillRect(-5, 0, 10, 86); g.beginPath(); g.arc(0, 0, 16, 0, Math.PI * 2); g.fill(); g.fillStyle = '#cdb48f'; g.fillRect(-6, -18, 12, 16); }, '#8b9bb8', 112, 54, 0.15);
    // screwdrivers
    tool(() => { g.fillRect(-7, 0, 14, 36); g.fillRect(-2.5, 36, 5, 44); }, '#d98b7a', 164, 40, 0);
    tool(() => { g.fillRect(-7, 0, 14, 36); g.fillRect(-2.5, 36, 5, 44); }, '#7fb39a', 194, 40, 0);
    // saw-ish ruler and a coil of tape
    tool(() => { g.fillRect(0, 0, 70, 14); g.fillStyle = 'rgba(42,37,64,0.5)'; for (let k = 6; k < 70; k += 8) g.fillRect(k, 0, 2, 6); }, '#e9d9a8', 216, 40, 0.0);
    tool(() => { g.lineWidth = 10; g.beginPath(); g.arc(0, 0, 18, 0, Math.PI * 2); g.stroke(); }, '#b59cd8', 250, 140, 0);
    tool(() => { g.fillRect(-30, -6, 60, 12); g.fillRect(-30, -6, 12, 36); }, '#8fa8c8', 170, 170, 0);
    g.restore();
  }
  // (spare cell, shelf labels) left blank in the cream
  { const [w, h] = frameIn('pegTools', th.plaque); void w; void h; g.restore(); }
}

function mulberry(seed) {
  return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// ---------- geometry batching ----------
const tmpM = new THREE.Matrix4(), tmpQ = new THREE.Quaternion(), tmpE = new THREE.Euler(), tmpV = new THREE.Vector3(), tmpS = new THREE.Vector3();
function M(x, y, z, sx = 1, sy = 1, sz = 1, rx = 0, ry = 0, rz = 0) {
  tmpE.set(rx, ry, rz);
  tmpQ.setFromEuler(tmpE);
  return tmpM.clone().compose(tmpV.set(x, y, z), tmpQ, tmpS.set(sx, sy, sz));
}
class Batch {
  constructor() { this.parts = []; }
  // geo: any BufferGeometry with position, normal, uv; color '#rrggbb' or null; alpha 0..1; uvFn(u, v, x, y, z) -> [u, v]
  add(geo, m, color = null, alpha = 1, uvFn = null) {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    if (uvFn) { const p = g.attributes.position, uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) { const [u, v] = uvFn(uv.getX(i), uv.getY(i), p.getX(i), p.getY(i), p.getZ(i)); uv.setXY(i, u, v); } }
    g.applyMatrix4(m);
    this.parts.push({ g, color: color ? new THREE.Color(color) : null, alpha });
  }
  mesh(material, { colors = false, alpha = false } = {}) {
    if (!this.parts.length) return null;
    let n = 0;
    for (const p of this.parts) n += p.g.attributes.position.count;
    const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), uv = new Float32Array(n * 2), cs = alpha ? 4 : 3, col = colors ? new Float32Array(n * cs) : null;
    let o = 0;
    for (const p of this.parts) {
      const a = p.g.attributes, c = a.position.count;
      pos.set(a.position.array, o * 3); nor.set(a.normal.array, o * 3); uv.set(a.uv.array, o * 2);
      if (col) { const cc = p.color || new THREE.Color('#ffffff'); for (let i = 0; i < c; i++) { col[(o + i) * cs] = cc.r; col[(o + i) * cs + 1] = cc.g; col[(o + i) * cs + 2] = cc.b; if (alpha) col[(o + i) * cs + 3] = p.alpha; } }
      o += c;
      p.g.dispose();
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    if (col) geo.setAttribute('color', new THREE.BufferAttribute(col, cs));
    geo.computeBoundingSphere();
    this.parts = [];
    return new THREE.Mesh(geo, material);
  }
}

// Unit shapes, shared.
const GEO = {
  box: new THREE.BoxGeometry(1, 1, 1),
  plane: new THREE.PlaneGeometry(1, 1), // faces +z
  flat: new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), // lies on the floor, faces up
  disc: new THREE.CircleGeometry(1, 32), // faces +z
  rod: new THREE.CylinderGeometry(1, 1, 1, 8, 1, true),
  cyl: new THREE.CylinderGeometry(1, 1, 1, 12),
  ball: new THREE.SphereGeometry(1, 10, 8),
  rim: new THREE.TorusGeometry(1, 0.11, 6, 28),
};
// A flat rounded rectangle (mats, runner) w x d, corner radius r, thickness t; bottom at y 0, faces up.
const slabCache = new Map();
function roundSlab(w, d, r, t) {
  const key = [w, d, r, t].map((v) => v.toFixed(3)).join();
  if (slabCache.has(key)) return slabCache.get(key);
  r = Math.min(r, w / 2 - 0.001, d / 2 - 0.001);
  const s = new THREE.Shape();
  s.moveTo(-w / 2 + r, -d / 2); s.lineTo(w / 2 - r, -d / 2); s.quadraticCurveTo(w / 2, -d / 2, w / 2, -d / 2 + r);
  s.lineTo(w / 2, d / 2 - r); s.quadraticCurveTo(w / 2, d / 2, w / 2 - r, d / 2); s.lineTo(-w / 2 + r, d / 2);
  s.quadraticCurveTo(-w / 2, d / 2, -w / 2, d / 2 - r); s.lineTo(-w / 2, -d / 2 + r); s.quadraticCurveTo(-w / 2, -d / 2, -w / 2 + r, -d / 2);
  const g = new THREE.ExtrudeGeometry(s, { depth: t, bevelEnabled: false, curveSegments: 4 });
  g.rotateX(-Math.PI / 2); // extrusion (z) becomes up (y), shape y becomes -z
  slabCache.set(key, g);
  return g;
}
// Plaque: an enamel tile with rounded corners, a little bevel, front face mapped to its atlas cell.
function plaqueGeo() {
  const w = PLAQUE_W, h = PLAQUE_H, r = PLAQUE_R, s = new THREE.Shape();
  s.moveTo(-w / 2 + r, -h / 2); s.lineTo(w / 2 - r, -h / 2); s.quadraticCurveTo(w / 2, -h / 2, w / 2, -h / 2 + r);
  s.lineTo(w / 2, h / 2 - r); s.quadraticCurveTo(w / 2, h / 2, w / 2 - r, h / 2); s.lineTo(-w / 2 + r, h / 2);
  s.quadraticCurveTo(-w / 2, h / 2, -w / 2, h / 2 - r); s.lineTo(-w / 2, -h / 2 + r); s.quadraticCurveTo(-w / 2, -h / 2, -w / 2 + r, -h / 2);
  const g = new THREE.ExtrudeGeometry(s, { depth: PLAQUE_D - 0.004, bevelEnabled: true, bevelThickness: 0.002, bevelSize: 0.0025, bevelSegments: 2, curveSegments: 6 });
  g.translate(0, 0, -(PLAQUE_D - 0.004) / 2);
  return g;
}
const cellUV = (name) => { const [x, y, w, h] = CELL[name]; return { u0: x / AW, u1: (x + w) / AW, v0: 1 - (y + h) / AH, v1: 1 - y / AH }; };
// map a geometry whose own uv runs 0..1 into an atlas cell (inset half a pixel against bleeding)
const intoCell = (name) => { const c = cellUV(name), pu = 1.5 / AW, pv = 1.5 / AH; return (u, v) => [c.u0 + pu + u * (c.u1 - c.u0 - 2 * pu), c.v0 + pv + v * (c.v1 - c.v0 - 2 * pv)]; };
// planar map by position (the plaque: x/y in its own space)
const planar = (name, w, h) => { const c = cellUV(name); return (u, v, x, y) => [c.u0 + (x / w + 0.5) * (c.u1 - c.u0), c.v0 + (y / h + 0.5) * (c.v1 - c.v0)]; };

// ---------- layout ----------
function wallGaps(key) {
  const r = ROOMS[key], door = doorOf(key);
  const g = { n: [], s: [], w: [], e: [] };
  (door.y === r.y ? g.n : g.s).push([door.x - DOOR_HALF, door.x + DOOR_HALF]);
  if (key === 'lobby') g.w.push(LOBBY_GAP);
  if (key === 'dock') g.e.push(DOCK_GAP);
  return g;
}
// free spans of [from, to] around the gaps
function spans(from, to, gaps, pad = 0) {
  const out = [];
  let cur = from;
  for (const [a, b] of gaps.slice().sort((p, q) => p[0] - q[0])) { if (a - pad > cur) out.push([cur, a - pad]); cur = Math.max(cur, b + pad); }
  if (cur < to) out.push([cur, to]);
  return out.filter(([a, b]) => b - a > 4);
}
// z of a camera-facing wall face (all wall dressing faces +z, toward the default camera)
const northInner = (key) => Z(ROOMS[key].y + 4) + WALL_HALF;
const southOuter = (key) => Z(ROOMS[key].y + ROOMS[key].h - 4) + WALL_HALF;

// Plaques: rooms with a south door get theirs beside it; the rest on the same axis as their door, on the south face.
function plaqueSpot(key) {
  const r = ROOMS[key], door = doorOf(key), south = door.y !== r.y;
  const x = south ? door.x + DOOR_HALF + 12 + PLAQUE_W / S / 2 : door.x;
  return { x, z: southOuter(key) + PLAQUE_D / 2 + 0.001, y: 0.27 };
}

// Wall dressing on north walls (inner face), picked where each room's wall is clear of tall furniture.
// kind: print (cell), map, clock, peg, cork, shelf, notice. x in floor px, y = centre height in m, w/h in m.
const DRESSING = [
  { room: 'antenna', kind: 'map', x: 1478, y: 0.27, w: 0.42, h: 0.155 },
  { room: 'antenna', kind: 'clock', x: 1598, y: 0.28, r: 0.07 },
  { room: 'lobby', kind: 'print', cell: 'printAxo', x: 170, y: 0.26, w: 0.15, h: 0.22 },
  { room: 'lobby', kind: 'shelf', x: 288, y: 0.27, w: 0.3 },
  { room: 'dock', kind: 'clock', x: 1506, y: 0.28, r: 0.07 },
  { room: 'dock', kind: 'peg', x: 1690, y: 0.26, w: 0.4, h: 0.29 },
  { room: 'engine', kind: 'clock', x: 1509, y: 0.28, r: 0.065 },
  { room: 'pods', kind: 'notice', x: 890, y: 0.27, w: 0.2, h: 0.145, south: true },
];

// ---------- build ----------
export function buildDecor(scene) {
  const world = scene && scene.world;
  if (!world) return null;
  loadFont();
  const th0 = THEME[scene.themeName] || THEME.night;

  // atlas
  const canvas = document.createElement('canvas');
  canvas.width = AW; canvas.height = AH;
  const g2 = canvas.getContext('2d');
  const atlas = new THREE.CanvasTexture(canvas);
  atlas.colorSpace = THREE.SRGBColorSpace;
  atlas.anisotropy = 8;
  const paint = (th) => { g2.clearRect(0, 0, AW, AH); for (const k of PLAQUE_KEYS) drawPlaque(g2, k, th); drawArt(g2, th); atlas.needsUpdate = true; };
  paint(th0);
  let theme = th0;
  loadFont().then((ok) => { if (ok) paint(theme); });

  const printMat = new THREE.MeshStandardMaterial({ map: atlas, roughness: 0.55, metalness: 0, emissive: '#ffffff', emissiveMap: atlas, emissiveIntensity: th0.emissive });
  const frameMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7 });
  const baseMat = new THREE.MeshStandardMaterial({ color: th0.base, roughness: 0.75 });
  const paintMat = new THREE.MeshStandardMaterial({ vertexColors: true, transparent: true, opacity: th0.paint, roughness: 0.85, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const fab = assetMaps('fabric', 1);
  const matMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, map: fab.map, normalMap: fab.normalMap, normalScale: new THREE.Vector2(0.7, 0.7), roughnessMap: fab.roughnessMap, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
  const handMat = new THREE.MeshStandardMaterial({ color: th0.ink, roughness: 0.5 });
  const wallMat = new THREE.MeshStandardMaterial({ vertexColors: true, color: th0.wainscot, roughness: 0.88, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });

  // Take each room's lamp like everything else on the floor. scene3d.js patches every material in the world with its
  // room light (roomLit) before merging; when decor is built after that pass (or from the console), borrow the same
  // shader patch from a floor material that already has it.
  const lit = Object.values(scene.roomMats || {}).find((m) => m && m.userData && m.userData.roomLit);
  if (lit) for (const m of [printMat, frameMat, baseMat, paintMat, matMat, handMat, wallMat]) { if (m.userData.roomLit) continue; m.onBeforeCompile = lit.onBeforeCompile; m.customProgramCacheKey = lit.customProgramCacheKey; m.userData.roomLit = true; m.needsUpdate = true; }

  const prints = new Batch(), frames = new Batch(), base = new Batch(), decals = new Batch(), mats = new Batch();
  const PG = plaqueGeo();

  // --- plaques
  for (const key of PLAQUE_KEYS) {
    const p = plaqueSpot(key);
    prints.add(PG, M(X(p.x), p.y, p.z), null, 1, planar('plaque:' + key, PLAQUE_W, PLAQUE_H));
  }

  // --- wall dressing
  const clocks = [];
  for (const d of DRESSING) {
    const z0 = d.south ? southOuter(d.room) : northInner(d.room), x = X(d.x);
    if (d.kind === 'print' || d.kind === 'map' || d.kind === 'cork' || d.kind === 'notice') {
      const fw = d.kind === 'notice' ? 0.008 : 0.014;
      frames.add(GEO.box, M(x, d.y, z0 + 0.006, d.w + fw * 2, d.h + fw * 2, 0.012), d.kind === 'cork' ? '#9a7652' : d.kind === 'notice' ? '#d9d2e2' : '#3d3852');
      prints.add(GEO.plane, M(x, d.y, z0 + 0.0125, d.w, d.h, 1), null, 1, intoCell(d.cell || d.kind));
    } else if (d.kind === 'peg') {
      frames.add(GEO.box, M(x, d.y, z0 + 0.008, d.w + 0.02, d.h + 0.02, 0.016), '#8c6f4e');
      prints.add(GEO.plane, M(x, d.y, z0 + 0.0165, d.w, d.h, 1), null, 1, intoCell('peg'));
      // a few real pegs, so it is not just a picture
      for (const [u, v] of [[-0.3, 0.32], [-0.1, 0.36], [0.06, 0.4], [0.18, 0.4], [0.4, 0.1]]) frames.add(GEO.cyl, M(x + u * d.w, d.y + v * d.h, z0 + 0.024, 0.0035, 0.016, 0.0035, Math.PI / 2), '#e8e2f0');
    } else if (d.kind === 'clock') {
      frames.add(GEO.rim, M(x, d.y, z0 + 0.012, d.r, d.r, d.r * 0.9), '#3d3852');
      frames.add(GEO.cyl, M(x, d.y, z0 + 0.006, d.r, 0.012, d.r, Math.PI / 2), '#4a4560');
      prints.add(GEO.disc, M(x, d.y, z0 + 0.0125, d.r * 0.96, d.r * 0.96, 1), null, 1, intoCell('clock'));
      clocks.push({ x, y: d.y, z: z0 + 0.016, r: d.r });
    } else if (d.kind === 'shelf') {
      const sy = d.y - 0.05, depth = 0.075;
      frames.add(GEO.box, M(x, sy, z0 + depth / 2, d.w, 0.018, depth), '#a77b55');
      for (const s of [-1, 1]) frames.add(GEO.box, M(x + s * (d.w / 2 - 0.04), sy - 0.03, z0 + 0.012, 0.012, 0.05, 0.024), '#3d3852');
      // small things: books, a pot with a sprig, a jar
      const top = sy + 0.009;
      let bx = x - d.w / 2 + 0.03;
      for (const [bw, bh, c] of [[0.018, 0.085, '#7d9fe8'], [0.016, 0.07, '#ef9d7a'], [0.02, 0.09, '#b18ae8'], [0.016, 0.075, '#6cc99d']]) { frames.add(GEO.box, M(bx + bw / 2, top + bh / 2, z0 + depth / 2, bw, bh, 0.055), c); bx += bw + 0.003; }
      frames.add(GEO.box, M(bx + 0.03, top + 0.04, z0 + depth / 2, 0.06, 0.08, 0.05, 0, 0, -0.35), '#e9e1cf'); // a leaning book
      frames.add(GEO.cyl, M(x + d.w * 0.18, top + 0.022, z0 + depth / 2, 0.024, 0.044, 0.024), '#c98a62');
      for (let i = 0; i < 4; i++) { const a = i * 1.6; frames.add(GEO.ball, M(x + d.w * 0.18 + Math.cos(a) * 0.014, top + 0.06 + (i % 2) * 0.012, z0 + depth / 2 + Math.sin(a) * 0.012, 0.022, 0.012, 0.016, 0, -a, 0.5), '#6f9a6a'); }
      frames.add(GEO.cyl, M(x + d.w * 0.38, top + 0.028, z0 + depth / 2, 0.02, 0.056, 0.02), '#cfe0ea');
    }
  }

  // --- two-tone walls: a painted dado in the room's colour along the lower wall faces the camera sees (north wall
  // inside, both side walls inside), topped by a slim rail; the plaster above stays the shared wall colour
  const wallp = new Batch();
  const DADO = 0.1, RAIL = 0.008;
  for (const key of Object.keys(ROOMS)) {
    const r = ROOMS[key], gp = wallGaps(key), i0 = 9, col = mix(STATIONS[key].tint, '#ffffff', 0.3), rail = mix(STATIONS[key].tint, '#ffffff', 0.7);
    const yb = FLOOR_TOP, ym = yb + DADO / 2;
    for (const [a, b] of spans(r.x + i0, r.x + r.w - i0, gp.n)) {
      const len = (b - a) * S, cx = X((a + b) / 2), z = Z(r.y + 4) + WALL_HALF + 0.0012;
      wallp.add(GEO.plane, M(cx, ym, z, len, DADO, 1), col);
      wallp.add(GEO.box, M(cx, yb + DADO + RAIL / 2, z + 0.003, len, RAIL, 0.006), rail);
    }
    // the outside of the south wall (what the default camera sees most of): the same dado in a quieter mix, from the
    // aisle or base slab up, so the long front walls are not flat slabs either
    {
      const outer = mix(STATIONS[key].tint, '#d8d0e2', 0.7), ob = 0.045, z = Z(r.y + r.h - 4) + WALL_HALF + 0.0012;
      for (const [a, b] of spans(r.x + 4, r.x + r.w - 4, gp.s)) {
        const len = (b - a) * S, cx = X((a + b) / 2);
        wallp.add(GEO.plane, M(cx, ob + (yb + DADO - ob) / 2, z, len, yb + DADO - ob, 1), outer);
        wallp.add(GEO.box, M(cx, yb + DADO + RAIL / 2, z + 0.003, len, RAIL, 0.006), rail);
      }
    }
    for (const [side, xw, ry] of [['w', r.x + 4, Math.PI / 2], ['e', r.x + r.w - 4, -Math.PI / 2]]) {
      const nx = side === 'w' ? 1 : -1;
      for (const [a, b] of spans(r.y + i0, r.y + r.h - i0, gp[side])) {
        const len = (b - a) * S, cz = Z((a + b) / 2), x = X(xw) + nx * (WALL_HALF + 0.0012);
        wallp.add(GEO.plane, M(x, ym, cz, len, DADO, 1, 0, ry, 0), col);
        wallp.add(GEO.box, M(x + nx * 0.003, yb + DADO + RAIL / 2, cz, 0.006, RAIL, len), rail);
      }
    }
  }

  // --- skirting: a slim strip with a rounded top along the inside of every wall run
  const BH = 0.028, BD = 0.012;
  const runBase = (x0, y0, x1, y1, nx, nz) => {
    // (x0, y0) -> (x1, y1) along the wall's inner face in floor px; (nx, nz) points into the room
    const horiz = y0 === y1, len = (horiz ? x1 - x0 : y1 - y0) * S;
    if (len < 0.04) return;
    const cx = X((x0 + x1) / 2) + nx * (WALL_HALF + BD / 2), cz = Z((y0 + y1) / 2) + nz * (WALL_HALF + BD / 2);
    base.add(GEO.box, M(cx, FLOOR_TOP + BH / 2, cz, horiz ? len : BD, BH, horiz ? BD : len));
    // rounded top: a slim rod along the run (its lower half hides inside the strip)
    base.add(GEO.rod, horiz ? M(cx, FLOOR_TOP + BH, cz, BD / 2, len, BD / 2, 0, 0, Math.PI / 2) : M(cx, FLOOR_TOP + BH, cz, BD / 2, len, BD / 2, Math.PI / 2, 0, 0));
  };
  for (const key of Object.keys(ROOMS)) {
    const r = ROOMS[key], gp = wallGaps(key), i0 = 9;
    for (const [a, b] of spans(r.x + i0, r.x + r.w - i0, gp.n)) runBase(a, r.y + 4, b, r.y + 4, 0, 1);
    for (const [a, b] of spans(r.x + i0, r.x + r.w - i0, gp.s)) runBase(a, r.y + r.h - 4, b, r.y + r.h - 4, 0, -1);
    for (const [a, b] of spans(r.y + i0, r.y + r.h - i0, gp.w)) runBase(r.x + 4, a, r.x + 4, b, 1, 0);
    for (const [a, b] of spans(r.y + i0, r.y + r.h - i0, gp.e)) runBase(r.x + r.w - 4, a, r.x + r.w - 4, b, -1, 0);
  }

  // --- floor paint: a border band inside each room, corner marks around each station's working area
  const DY = FLOOR_TOP + 0.0008;
  const stripe = (x0, y0, x1, y1, wm, color, alpha, y = DY) => {
    const horiz = Math.abs(y1 - y0) < Math.abs(x1 - x0), len = Math.hypot(x1 - x0, y1 - y0) * S;
    if (len < 0.02) return;
    decals.add(GEO.flat, M(X((x0 + x1) / 2), y, Z((y0 + y1) / 2), horiz ? len : wm, 1, horiz ? wm : len), color, alpha);
  };
  for (const key of Object.keys(ROOMS)) {
    if (key === 'office') continue; // the office has its big rug
    const r = ROOMS[key], gp = wallGaps(key), tint = mix(STATIONS[key].tint, '#f3ece0', 0.25), inset = 24;
    const pad = 16;
    const bx0 = r.x + inset, bx1 = r.x + r.w - inset, by0 = r.y + inset, by1 = r.y + r.h - inset;
    for (const [a, b] of spans(bx0, bx1, gp.n, pad)) stripe(a, by0, b, by0, 0.022, tint, 0.9);
    for (const [a, b] of spans(bx0, bx1, gp.s, pad)) stripe(a, by1, b, by1, 0.022, tint, 0.9);
    for (const [a, b] of spans(by0, by1, gp.w, pad)) stripe(bx0, a, bx0, b, 0.022, tint, 0.9);
    for (const [a, b] of spans(by0, by1, gp.e, pad)) stripe(bx1, a, bx1, b, 0.022, tint, 0.9);
    // working area: corner marks around every standing spot of the station
    const pts = [...(SLOTS[key] || []), ...(OVERFLOW[key] || [])];
    if (pts.length > 1) {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const [px, py] of pts) { x0 = Math.min(x0, px); x1 = Math.max(x1, px); y0 = Math.min(y0, py); y1 = Math.max(y1, py); }
      const m = 36;
      x0 = Math.max(r.x + inset + 10, x0 - m); x1 = Math.min(r.x + r.w - inset - 10, x1 + m); y0 = Math.max(r.y + inset + 10, y0 - m); y1 = Math.min(r.y + r.h - inset - 10, y1 + m);
      const L = 16, cw = 0.026;
      for (const [cx, cy, sx, sy] of [[x0, y0, 1, 1], [x1, y0, -1, 1], [x0, y1, 1, -1], [x1, y1, -1, -1]]) {
        stripe(cx, cy, cx + sx * L, cy, cw, tint, 1);
        stripe(cx, cy + sy * 1.3, cx, cy + sy * L, cw, tint, 1);
      }
    }
  }
  // dock: soft diagonal hatching inside the roll-up door (the loading zone)
  {
    const r = ROOMS.dock, x1 = r.x + r.w - 22, x0 = x1 - 30;
    for (let y = DOCK_GAP[0] + 8; y < DOCK_GAP[1] - 8; y += 14) decals.add(GEO.flat, M(X((x0 + x1) / 2), DY, Z(y), 0.3, 1, 0.03, 0, -0.6, 0), '#c9c3b5', 0.75);
  }
  // keep-right lane arrows on the aisles and corridors (eastbound walks the south lane, southbound the west lane)
  const doorsOn = (aisle) => Object.keys(ROOMS).filter((k) => ROOMS[k].aisle === aisle).map((k) => doorOf(k).x);
  const chevron = (x, y, dirx, diry) => {
    const ang = Math.atan2(diry, dirx), len = 0.07, wd = 0.016;
    for (const s of [-1, 1]) {
      const a = ang + s * 0.75;
      // each stroke runs back from the tip
      const mx = x - Math.cos(a) * (len / 2) / S, my = y - Math.sin(a) * (len / 2) / S;
      decals.add(GEO.flat, M(X(mx), AISLE_TOP + 0.0008, Z(my), len, 1, wd, 0, -a, 0), '#f3ece0', 0.5);
    }
  };
  for (const [aisle, ay] of [['U', UA], ['L', LA]]) {
    const avoid = [...doorsOn(aisle), ...CORRIDORS];
    for (let x = 150; x < W - 120; x += 240) {
      if (avoid.some((d) => Math.abs(d - x) < 70)) continue;
      chevron(x, ay + 22, 1, 0);
      chevron(x + 30, ay - 22, -1, 0);
    }
  }
  for (const cx of CORRIDORS) { const my = (UA + LA) / 2; chevron(cx - 22, my + 12, 0, 1); chevron(cx + 22, my - 12, 0, -1); }

  // --- door mats inside every doorway, and a woven runner down the Crew Desks walkway
  const MY = FLOOR_TOP + 0.002, MT = 0.004;
  const fabUV = (u, v, x, y, z) => [x * 3, z * 3];
  const mat = (x, y, w, d, color, edge) => {
    mats.add(roundSlab(w, d, 0.05, MT), M(X(x), MY - MT / 2, Z(y)), color, 1, fabUV);
    if (edge) for (const s of [-1, 1]) mats.add(GEO.box, M(X(x), MY + 0.0006, Z(y) + s * (d / 2 - 0.035), w - 0.09, MT, 0.012), edge, 1, (u, v) => [u * w * 3, v * 0.05]);
  };
  for (const key of Object.keys(ROOMS)) {
    const r = ROOMS[key], door = doorOf(key), south = door.y !== r.y;
    const dy = south ? r.y + r.h - 4 - WALL_HALF / S - 17 : r.y + 4 + WALL_HALF / S + 17;
    const w = key === 'pods' ? 0.44 : 0.6;
    mat(door.x, dy, w, 0.3, mix(STATIONS[key].tint, '#a8a0b4', 0.6), mix(STATIONS[key].tint, '#f3ece0', 0.5));
  }
  {
    const pr = ROOMS.pods, x0 = pr.x + 32, x1 = pr.x + pr.w - 44, w = (x1 - x0) * S;
    mat((x0 + x1) / 2, DESK_AISLE_Y, w, 0.3, '#b0a8c2', '#e6dccb');
  }
  // soft standing mats where each station's crew stand (one run per row of spots), so a busy room shows where work
  // happens even when it is empty. Not in the Archive (reading rug) or the office (big rug).
  for (const key of ['antenna', 'planning', 'workbench', 'engine', 'switchboard']) {
    const pts = [...(SLOTS[key] || []), ...(OVERFLOW[key] || [])].map(([x, y]) => [x, y]).sort((a, b) => a[1] - b[1] || a[0] - b[0]);
    const rows = [];
    for (const p of pts) { const row = rows.find((r) => Math.abs(r.y - p[1]) < 10); if (row) row.xs.push(p[0]); else rows.push({ y: p[1], xs: [p[0]] }); }
    const col = mix(STATIONS[key].tint, '#d6cdc0', 0.72), edge = mix(STATIONS[key].tint, '#efe7da', 0.4);
    let k = 0;
    for (const r of rows) {
      r.xs.sort((a, b) => a - b);
      let a = r.xs[0], b = a;
      const flush = () => { const w = (b - a + 52) * S; mats.add(roundSlab(w, 0.42, 0.09, MT * 0.6), M(X((a + b) / 2), MY - MT / 2 - 0.0008 + (k++ % 3) * 0.0002, Z(r.y + 2)), col, 1, fabUV); void edge; };
      for (const x of r.xs.slice(1)) { if (x - b <= 80) b = x; else { flush(); a = b = x; } }
      flush();
    }
  }

  // --- meshes
  const out = [];
  const put = (m, o = {}) => { if (!m) return null; m.castShadow = !!o.cast; m.receiveShadow = o.receive !== false; if (o.order) m.renderOrder = o.order; m.userData.decor = true; world.add(m); out.push(m); return m; };
  const plaques = put(prints.mesh(printMat));
  put(frames.mesh(frameMat, { colors: true }));
  put(base.mesh(baseMat));
  put(wallp.mesh(wallMat, { colors: true }));
  const decalMesh = put(decals.mesh(paintMat, { colors: true, alpha: true }), { order: 1 });
  put(mats.mesh(matMat, { colors: true }));
  // clock hands (move every second, so they stay out of the static merge)
  const hands = new THREE.InstancedMesh(GEO.box, handMat, Math.max(1, clocks.length * 2));
  hands.count = clocks.length * 2;
  hands.userData.dyn = true; hands.userData.decor = true;
  hands.castShadow = false; hands.receiveShadow = false;
  hands.frustumCulled = false;
  world.add(hands);
  out.push(hands);
  const o3 = new THREE.Object3D();
  let lastSec = -1;
  const setHands = () => {
    const now = new Date(), sec = now.getHours() * 3600 + now.getMinutes() * 60 + now.getSeconds();
    if (sec === lastSec) return;
    lastSec = sec;
    const hA = ((sec / 3600) % 12) / 12 * Math.PI * 2, mA = ((sec / 60) % 60) / 60 * Math.PI * 2;
    clocks.forEach((c, i) => {
      for (const [k, a, L, wd] of [[0, hA, c.r * 0.55, 0.009], [1, mA, c.r * 0.82, 0.006]]) {
        o3.position.set(c.x + Math.sin(a) * L / 2, c.y + Math.cos(a) * L / 2, c.z + k * 0.002);
        o3.rotation.set(0, 0, -a);
        o3.scale.set(wd, L, 0.003);
        o3.updateMatrix();
        hands.setMatrixAt(i * 2 + k, o3.matrix);
      }
    });
    hands.instanceMatrix.needsUpdate = true;
  };
  setHands();

  let tris = 0;
  for (const m of out) { const g = m.geometry, n = g.index ? g.index.count : g.attributes.position.count; tris += (n / 3) * (m.isInstancedMesh ? m.count : 1); }
  const stats = { draws: out.length, tris: Math.round(tris), plaques: PLAQUE_KEYS.length, clocks: clocks.length };

  let acc = 0;
  return {
    meshes: out,
    stats,
    plaques,
    update(dt) { acc += dt || 0; if (acc > 0.5) { acc = 0; setHands(); } },
    applyTheme(name) {
      const th = THEME[name] || THEME.night;
      theme = th;
      paint(th);
      printMat.emissiveIntensity = th.emissive;
      baseMat.color.set(th.base);
      wallMat.color.set(th.wainscot);
      handMat.color.set(th.ink);
      paintMat.opacity = th.paint;
      paintMat.color.set(th.paintMul);
      matMat.color.setScalar(th.mat);
      if (decalMesh) decalMesh.visible = true;
    },
  };
}
