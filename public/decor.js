// Signage and set dressing for the factory floor (visual round 3, WS3). Everything here is decoration that sits on a
// wall face or lies flat on the floor (decals no thicker than 5 mm), so it never blocks a standing spot or a route and
// PROPS (sim.js) stays the whole truth about furniture. The one exception, the round 8 corner clutter, stands inside
// PROPS rows of its own (looked up by name), so the sim walks around it like any other furniture.
//
//   enamel room plaques      one per room on the camera-facing (south) face of its wall, beside the door for the
//                            rooms that open south, otherwise on the door's axis; name in Inter semibold plus a line
//                            icon, cream enamel with a station-colour edge (no gold: gold is interactive UI only)
//   wall dressing            framed prints, wall clocks that tell the real time, pegboards, a corkboard, shelves
//   floor zoning             painted border bands, corner marks around each station's working area, door mats
//                            inside every doorway, a woven runner down the Crew Desks walkway, keep-right lane arrows
//   skirting                 a thin rounded baseboard along the inside of every wall, so walls meet the floor cleanly
//
//   visual round 8           lived-in rooms: wainscot, wall art and shelves, windows, rugs, painted machine floors,
//                            corner clutter (inside its own PROPS rows in sim.js) and pendant lamps; see the
//                            "visual round 8" section below
//
// Cost: every piece is pre-merged into one mesh per material: 7 draws (polish round 3). The clock hands ride at the
// end of the clutter mesh, the outside window panes in the prints (atlas) mesh, the lamp lips and cords with the
// shades; small shader patches read a per-vertex flag (aFlag) where one draw needs two looks.
// buildDecor(scene) adds them to scene.world and returns { update(dt, t), applyTheme(name, T), stats }.
// The printed things (plaques, prints, clock faces, pegboard, corkboard, notice) share ONE canvas atlas.

import * as THREE from './vendor/three.module.js';
import { ROOMS, STATIONS, W, H, UA, LA, CORRIDORS, SLOTS, OVERFLOW, DESK_AISLE_Y, DESKS, PROPS, FRONT_DESK, doorOf, mix } from './sim.js';
import { assetMaps } from './textures.js';
import { RoundedBoxGeometry } from './vendor/addons/geometries/RoundedBoxGeometry.js';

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
  night: { plaque: '#f4ecdc', ink: '#1f1b33', paint: 0.5, paintMul: '#ffffff', base: '#c6bed6', wainscot: '#d6d0e2', mat: 1, frame: '#3a3550', emissive: 0.5,
    clutter: '#f2eef6', shadeE: 0.55, rim: '#ffcf96', pool: 0.45, winPane: ['#53639a', '#3a4672'], winOut: ['#2a2440', 1.15, 0.35, 0] },
  day: { plaque: '#fdfaf3', ink: '#24212f', paint: 0.42, paintMul: '#bdb2a6', base: '#e0d6c4', wainscot: '#fbf6ee', mat: 1.08, frame: '#4a4458', emissive: 0.06,
    clutter: '#ffffff', shadeE: 0.08, rim: '#f3e6cf', pool: 0.06, winPane: ['#e9f1f8', '#d4e2ef'], winOut: ['#b9cadb', 0.04, 0.25, 0.15] },
};

// ---------- the atlas ----------
const AW = 1024, AH = 2048;
const PLAQUE_KEYS = ['archive', 'office', 'antenna', 'lobby', 'pods', 'switchboard', 'dock', 'planning', 'workbench', 'engine'];
const CELL = {}; // name -> [x, y, w, h] in atlas pixels
PLAQUE_KEYS.forEach((k, i) => { CELL['plaque:' + k] = [(i % 2) * 512, (i >> 1) * 128, 512, 128]; });
Object.assign(CELL, {
  printHills: [0, 640, 176, 256], printAxo: [176, 640, 176, 256], printShapes: [352, 640, 176, 256],
  map: [0, 896, 352, 128], notice: [352, 896, 176, 128],
  clock: [528, 640, 192, 192], cork: [528, 832, 192, 192],
  peg: [720, 640, 304, 224], pegTools: [720, 864, 304, 160],
  // visual round 8: safety posters (pictograms only, no words), more prints, planning paper, boards
  pHat: [0, 1024, 160, 224], pHands: [160, 1024, 160, 224], pStep: [320, 1024, 160, 224], pLift: [480, 1024, 160, 224],
  pPlug: [640, 1024, 160, 224], pWave: [800, 1024, 160, 224],
  printLeaf: [0, 1248, 176, 224], printSea: [176, 1248, 176, 224], printSun: [352, 1248, 176, 224],
  calendar: [528, 1248, 176, 224], chart: [704, 1248, 176, 224], flip: [880, 1248, 144, 224],
  wboard: [0, 1472, 352, 224], cork2: [352, 1472, 304, 224], menu: [656, 1472, 176, 224], schedule: [832, 1472, 192, 224],
  gauges: [0, 1696, 352, 160], pegWide: [352, 1696, 400, 192], fuse: [752, 1696, 160, 224],
  // visual round 9: the inside window pane (sky seen from inside) is a print now, so it shares the prints' draw
  winIn: [0, 1928, 128, 64],
  // polish round 3: the lit window seen from outside (was its own texture and draw)
  winOut: [128, 1928, 128, 64],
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
  planning(g) { // flask
    g.moveTo(-14, -36); g.lineTo(14, -36); g.moveTo(-9, -36); g.lineTo(-9, -10); g.lineTo(-31, 26); g.quadraticCurveTo(-36, 38, -23, 38); g.lineTo(23, 38); g.quadraticCurveTo(36, 38, 31, 26); g.lineTo(9, -10); g.lineTo(9, -36); g.moveTo(-21, 12); g.lineTo(21, 12);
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

// Visual round 8: the lived-in wall art. Safety posters are pictograms on a rounded sign with abstract text bars
// (no words, no brands); prints are quiet editorial scenes; boards carry pinned paper and sticky notes.
const INK_SOFT = 'rgba(42,37,64,0.42)';
function bars(g, x, y, w, n, gap = 12, c = INK_SOFT, h = 5) {
  g.fillStyle = c;
  for (let i = 0; i < n; i++) { const ww = w * (i % 3 === 2 ? 0.55 : i % 2 ? 0.8 : 0.95); rrect(g, x, y + i * gap, ww, h, h / 2); g.fill(); }
}
function drawArt2(g, th) {
  const cell = (name, bg) => { const [x, y, w, h] = CELL[name]; g.save(); g.translate(x, y); if (bg) { g.fillStyle = bg; g.fillRect(0, 0, w, h); } return [w, h]; };
  const paper = mix(th.plaque, '#ffffff', 0.35);
  const line = (w) => { g.lineWidth = w; g.lineCap = 'round'; g.lineJoin = 'round'; };
  // --- safety posters: cream sheet, a soft coloured header band, a pictogram in a rounded tile, two text bars
  const poster = (name, band, draw) => {
    const [w, h] = cell(name, paper);
    g.fillStyle = band; rrect(g, 10, 10, w - 20, 34, 12); g.fill();
    g.fillStyle = 'rgba(255,255,255,0.75)'; rrect(g, 24, 22, w * 0.45, 9, 4.5); g.fill();
    g.fillStyle = mix(band, paper, 0.78); rrect(g, 18, 56, w - 36, 112, 22); g.fill();
    g.save(); g.translate(w / 2, 112); g.strokeStyle = th.ink; g.fillStyle = th.ink; line(7); draw(); g.restore();
    bars(g, 22, 182, w - 44, 2, 14);
    g.restore();
  };
  poster('pHat', '#d9967f', () => { // hard hat
    g.beginPath(); g.moveTo(-40, 14); g.lineTo(40, 14); g.stroke();
    g.beginPath(); g.moveTo(-30, 12); g.quadraticCurveTo(-30, -34, 0, -34); g.quadraticCurveTo(30, -34, 30, 12); g.stroke();
    g.beginPath(); g.moveTo(0, -34); g.lineTo(0, -14); g.stroke();
  });
  poster('pHands', '#8fb5c9', () => { // washing hands: two palms and drops
    for (const s of [-1, 1]) { g.beginPath(); g.ellipse(s * 16, 6, 14, 24, s * 0.25, 0, Math.PI * 2); g.stroke(); }
    for (const [x, y] of [[-6, -38], [8, -32], [22, -40]]) { g.beginPath(); g.moveTo(x, y - 8); g.quadraticCurveTo(x + 6, y + 2, x, y + 4); g.quadraticCurveTo(x - 6, y + 2, x, y - 8); g.fill(); }
  });
  poster('pStep', '#e0a97c', () => { // mind the step: a figure and a stair
    g.beginPath(); g.moveTo(-44, 34); g.lineTo(-10, 34); g.lineTo(-10, 12); g.lineTo(18, 12); g.lineTo(18, -10); g.lineTo(44, -10); g.stroke();
    g.beginPath(); g.arc(-22, -30, 8, 0, Math.PI * 2); g.fill();
    g.beginPath(); g.moveTo(-22, -20); g.lineTo(-18, 4); g.moveTo(-20, -12); g.lineTo(-4, -18); g.moveTo(-18, 4); g.lineTo(-6, 20); g.moveTo(-18, 4); g.lineTo(-30, 22); g.stroke();
  });
  poster('pLift', '#a7a0cf', () => { // lift with your knees: a box held low
    g.beginPath(); g.arc(-8, -36, 8, 0, Math.PI * 2); g.fill();
    g.beginPath(); g.moveTo(-8, -26); g.lineTo(-12, -2); g.lineTo(4, 14); g.lineTo(-4, 34); g.moveTo(-12, -2); g.lineTo(-24, 16); g.lineTo(-20, 34); g.stroke();
    g.beginPath(); g.moveTo(-8, -18); g.lineTo(10, -4); g.stroke();
    rrect(g, 8, -14, 30, 26, 4); g.stroke();
  });
  poster('pPlug', '#7fb8c4', () => { // unplug before you fix it
    g.beginPath(); g.moveTo(-36, -8); g.lineTo(-10, -8); g.lineTo(-10, 18); g.quadraticCurveTo(-10, 28, -22, 28); g.quadraticCurveTo(-36, 28, -36, 18); g.closePath(); g.stroke();
    g.beginPath(); g.moveTo(-28, -8); g.lineTo(-28, -24); g.moveTo(-18, -8); g.lineTo(-18, -24); g.moveTo(-23, 28); g.quadraticCurveTo(-23, 44, 0, 40); g.stroke();
    g.beginPath(); g.moveTo(14, -20); g.lineTo(38, -20); g.lineTo(38, 20); g.lineTo(14, 20); g.closePath(); g.stroke();
    g.beginPath(); g.arc(26, -6, 3, 0, Math.PI * 2); g.arc(26, 8, 3, 0, Math.PI * 2); g.fill();
  });
  poster('pWave', '#a99bd3', () => { // signal waves from a mast
    g.beginPath(); g.moveTo(0, -10); g.lineTo(-16, 40); g.moveTo(0, -10); g.lineTo(16, 40); g.moveTo(-10, 18); g.lineTo(10, 18); g.stroke();
    g.beginPath(); g.arc(0, -14, 6, 0, Math.PI * 2); g.fill();
    for (const r of [18, 32]) for (const s of [-1, 1]) { g.beginPath(); g.arc(0, -14, r, s > 0 ? -0.7 : Math.PI - 0.7 + 0.0, s > 0 ? 0.7 : Math.PI + 0.7); g.stroke(); }
  });
  // --- prints
  {
    const [w, h] = cell('printLeaf', paper);
    g.fillStyle = '#e7e0cf'; g.fillRect(14, 14, w - 28, h - 28);
    g.strokeStyle = '#5f8a6c'; g.fillStyle = '#7fa889'; line(4);
    g.beginPath(); g.moveTo(w / 2, h - 30); g.quadraticCurveTo(w / 2 + 6, h / 2, w / 2 - 4, 34); g.stroke();
    for (let i = 0; i < 6; i++) { const y = h - 50 - i * 24, s = i % 2 ? 1 : -1; g.save(); g.translate(w / 2 + 2, y); g.rotate(s * 0.9); g.beginPath(); g.ellipse(s * 24, 0, 24, 9, 0, 0, Math.PI * 2); g.fill(); g.restore(); }
    g.restore();
  }
  {
    const [w, h] = cell('printSea', paper);
    const m = 14, sky = g.createLinearGradient(0, m, 0, h - m); sky.addColorStop(0, '#f1d2bd'); sky.addColorStop(0.55, '#d7c3dd'); sky.addColorStop(0.56, '#8fa9c8'); sky.addColorStop(1, '#6f8cb0');
    g.fillStyle = sky; g.fillRect(m, m, w - 2 * m, h - 2 * m);
    g.fillStyle = '#fbe9d2'; g.beginPath(); g.arc(w * 0.5, h * 0.5, 22, Math.PI, 0); g.fill();
    g.strokeStyle = 'rgba(255,255,255,0.55)'; line(3);
    for (let i = 0; i < 5; i++) { const y = h * 0.6 + i * 14; g.beginPath(); g.moveTo(m + 10 + i * 6, y); g.lineTo(w - m - 18 - i * 4, y); g.stroke(); }
    g.fillStyle = '#efe6d6'; g.beginPath(); g.moveTo(52, h * 0.53); g.lineTo(72, h * 0.53); g.lineTo(62, h * 0.4); g.closePath(); g.fill(); // a sail
    g.restore();
  }
  {
    const [w, h] = cell('printSun', paper);
    g.fillStyle = '#ece3d3'; g.fillRect(14, 14, w - 28, h - 28);
    for (const [r, c] of [[58, '#e3b6a3'], [42, '#d9a08b'], [26, '#c98a78']]) { g.fillStyle = c; g.beginPath(); g.arc(w / 2, h * 0.58, r, Math.PI, 0); g.fill(); }
    g.fillStyle = '#9db7a6'; g.fillRect(14, h * 0.58, w - 28, h * 0.42 - 14);
    g.fillStyle = '#7d9fc8'; g.fillRect(14, h * 0.74, w - 28, 10);
    g.restore();
  }
  // --- calendar: month grid with a few coloured days
  {
    const [w, h] = cell('calendar', paper);
    g.fillStyle = '#c98f86'; rrect(g, 12, 12, w - 24, 42, 10); g.fill();
    for (const x of [40, w - 40]) { g.fillStyle = '#5d5a72'; rrect(g, x - 5, 4, 10, 22, 5); g.fill(); }
    const cw = (w - 28) / 7, rh = (h - 76) / 5;
    for (let r = 0; r < 5; r++) for (let c = 0; c < 7; c++) {
      const x = 14 + c * cw, y = 64 + r * rh, k = r * 7 + c;
      g.fillStyle = [3, 11, 12, 19, 26].includes(k) ? ['#e9b49c', '#9fcfb6', '#9fcfb6', '#b7a9d6', '#9cb8d8'][[3, 11, 12, 19, 26].indexOf(k)] : 'rgba(42,37,64,0.06)';
      rrect(g, x + 2, y + 2, cw - 4, rh - 4, 4); g.fill();
    }
    g.restore();
  }
  // --- chart: a line chart going up, no labels
  {
    const [w, h] = cell('chart', paper);
    g.strokeStyle = INK_SOFT; line(3); g.beginPath(); g.moveTo(26, 30); g.lineTo(26, h - 30); g.lineTo(w - 20, h - 30); g.stroke();
    g.fillStyle = 'rgba(143,179,201,0.35)'; g.beginPath(); g.moveTo(30, h - 32);
    const pts = [[30, h - 60], [58, h - 78], [84, h - 70], [110, h - 112], [134, h - 120], [156, h - 168]];
    for (const [x, y] of pts) g.lineTo(x, y); g.lineTo(156, h - 32); g.closePath(); g.fill();
    g.strokeStyle = '#6f93b0'; line(5); g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.stroke();
    g.fillStyle = '#c98a78'; g.beginPath(); g.arc(156, h - 168, 7, 0, Math.PI * 2); g.fill();
    g.restore();
  }
  // --- flip chart page: a hand-drawn plan (boxes and arrows, a ticked list)
  {
    const [w, h] = cell('flip', '#fbf8f2');
    g.strokeStyle = '#6f88b8'; line(4);
    rrect(g, 18, 22, 44, 30, 6); g.stroke(); rrect(g, 82, 22, 44, 30, 6); g.stroke();
    g.beginPath(); g.moveTo(62, 37); g.lineTo(80, 37); g.moveTo(74, 31); g.lineTo(80, 37); g.lineTo(74, 43); g.stroke();
    g.strokeStyle = '#d07f6f';
    for (let i = 0; i < 4; i++) { const y = 84 + i * 30; g.beginPath(); g.moveTo(20, y); g.lineTo(26, y + 6); g.lineTo(36, y - 6); g.stroke(); bars(g, 46, y - 3, 80 - i * 8, 1, 0, 'rgba(42,37,64,0.5)', 6); }
    g.strokeStyle = '#7fb39a'; g.beginPath(); g.ellipse(100, 186, 26, 14, -0.1, 0, Math.PI * 2); g.stroke();
    g.restore();
  }
  // --- whiteboard with sticky notes and marker scribbles
  {
    const [w, h] = cell('wboard', '#f6f6f2');
    const r = mulberry(5);
    g.strokeStyle = 'rgba(80,100,150,0.55)'; line(3);
    for (let i = 0; i < 5; i++) { g.beginPath(); g.moveTo(20, 30 + i * 20); for (let x = 20; x < 150; x += 10) g.lineTo(x, 30 + i * 20 + (r() - 0.5) * 3); g.stroke(); }
    g.strokeStyle = 'rgba(200,110,100,0.6)'; g.beginPath(); g.ellipse(84, 168, 60, 26, 0, 0, Math.PI * 2); g.stroke();
    const notes = ['#f3d9a0', '#f2b9c6', '#b9e0c8', '#bcd0f2', '#f3d9a0', '#e8c7f0', '#b9e0c8', '#f2b9c6', '#bcd0f2'];
    notes.forEach((c, i) => {
      const x = 176 + (i % 3) * 56 + (r() - 0.5) * 6, y = 20 + Math.floor(i / 3) * 64 + (r() - 0.5) * 6;
      g.save(); g.translate(x + 22, y + 22); g.rotate((r() - 0.5) * 0.2);
      g.fillStyle = 'rgba(40,30,50,0.15)'; g.fillRect(-20, -18, 46, 46); g.fillStyle = c; g.fillRect(-23, -23, 46, 46);
      bars(g, -16, -12, 30, 3, 9, 'rgba(42,37,64,0.38)', 3); g.restore();
    });
    g.restore();
  }
  // --- second cork board: pinned papers, a photo, a ribbon
  {
    const [w, h] = cell('cork2', '#c49c6c');
    const r = mulberry(23);
    for (let i = 0; i < 700; i++) { g.fillStyle = `rgba(110,70,40,${0.1 + r() * 0.18})`; g.fillRect(r() * w, r() * h, 2, 2); }
    const items = [[20, 18, 78, 100, '#fbf6ea', -0.05], [110, 26, 70, 54, '#d9e6f2', 0.07], [196, 14, 86, 64, '#f6dcd2', -0.04], [118, 100, 60, 96, '#fbf6ea', 0.04], [206, 98, 76, 102, '#e3eedc', -0.06], [28, 132, 70, 70, '#f3d9a0', 0.05]];
    for (const [x, y, ww, hh, c, a] of items) {
      g.save(); g.translate(x + ww / 2, y + hh / 2); g.rotate(a);
      g.fillStyle = 'rgba(40,30,20,0.2)'; g.fillRect(-ww / 2 + 3, -hh / 2 + 4, ww, hh); g.fillStyle = c; g.fillRect(-ww / 2, -hh / 2, ww, hh);
      bars(g, -ww / 2 + 8, -hh / 2 + 16, ww - 16, Math.max(1, Math.floor((hh - 24) / 12)), 12, 'rgba(42,37,64,0.32)', 4);
      g.fillStyle = ['#c96a7a', '#6f93b0', '#7fb39a'][(x + y) % 3]; g.beginPath(); g.arc(0, -hh / 2 + 7, 5, 0, Math.PI * 2); g.fill();
      g.restore();
    }
    g.restore();
  }
  // --- coffee corner board: a cup, a donut and a few price-like bars
  {
    const [w, h] = cell('menu', '#3c394c');
    g.strokeStyle = '#f1e9da'; g.fillStyle = '#f1e9da'; line(5);
    g.beginPath(); g.moveTo(52, 40); g.lineTo(58, 92); g.lineTo(104, 92); g.lineTo(110, 40); g.stroke();
    g.beginPath(); g.arc(114, 62, 12, -1.3, 1.3); g.stroke();
    for (const x of [70, 82, 94]) { g.beginPath(); g.moveTo(x, 30); g.quadraticCurveTo(x + 6, 22, x, 14); g.stroke(); }
    bars(g, 30, 122, w - 60, 5, 16, 'rgba(241,233,218,0.55)', 5);
    g.restore();
  }
  // --- shift schedule: a grid of coloured blocks
  {
    const [w, h] = cell('schedule', paper);
    g.fillStyle = '#8f9fc8'; rrect(g, 12, 12, w - 24, 30, 9); g.fill();
    const cols = ['#e9b49c', '#9fcfb6', '#b7a9d6', '#9cb8d8'];
    for (let r = 0; r < 6; r++) {
      g.fillStyle = 'rgba(42,37,64,0.35)'; rrect(g, 16, 56 + r * 26, 26, 8, 4); g.fill();
      for (let c = 0; c < 3; c++) if ((r * 3 + c) % 4 !== 1) { g.fillStyle = cols[(r + c) % 4]; rrect(g, 52 + c * 44, 52 + r * 26, 38, 18, 5); g.fill(); }
    }
    g.restore();
  }
  // --- engine gauge panel: three dials on a slate plate
  {
    const [w, h] = cell('gauges', '#5d6c6a');
    for (let i = 0; i < 3; i++) {
      const cx = 64 + i * 112, cy = 80;
      g.fillStyle = '#f1ece2'; g.beginPath(); g.arc(cx, cy, 44, 0, Math.PI * 2); g.fill();
      g.strokeStyle = '#3a3550'; line(3); g.beginPath(); g.arc(cx, cy, 44, 0, Math.PI * 2); g.stroke();
      g.strokeStyle = '#9fcfb6'; line(7); g.beginPath(); g.arc(cx, cy, 34, Math.PI * 0.8, Math.PI * 1.6); g.stroke();
      g.strokeStyle = '#d9a08b'; g.beginPath(); g.arc(cx, cy, 34, Math.PI * 1.9, Math.PI * 2.2); g.stroke();
      const a = Math.PI * (1.0 + i * 0.35); g.strokeStyle = '#2a2540'; line(4); g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + Math.cos(a) * 30, cy + Math.sin(a) * 30); g.stroke();
      g.fillStyle = '#2a2540'; g.beginPath(); g.arc(cx, cy, 5, 0, Math.PI * 2); g.fill();
    }
    g.restore();
  }
  // --- wide pegboard with painted tool shadows (the tools themselves are outlines: some are out on the bench)
  {
    const [w, h] = cell('pegWide', '#c8b293');
    g.fillStyle = 'rgba(70,50,30,0.4)';
    for (let yy = 12; yy < h; yy += 20) for (let xx = 12; xx < w; xx += 20) { g.beginPath(); g.arc(xx, yy, 2.4, 0, Math.PI * 2); g.fill(); }
    const sh = 'rgba(60,56,80,0.55)', full = ['#7d8fb8', '#c98a7a', '#7fb39a', '#a99bd3'];
    const t = (x, y, a, c, f) => { g.save(); g.translate(x, y); g.rotate(a); g.fillStyle = c; f(); g.restore(); };
    const hammer = () => { g.fillRect(-5, -6, 10, 84); rrect(g, -24, -22, 48, 18, 5); g.fill(); };
    const wrench = () => { g.fillRect(-5, 0, 10, 80); g.beginPath(); g.arc(0, 0, 15, 0, Math.PI * 2); g.fill(); };
    const saw = () => { g.beginPath(); g.moveTo(-10, 0); g.lineTo(60, 0); g.lineTo(60, 24); g.lineTo(-10, 40); g.closePath(); g.fill(); rrect(g, -30, -4, 24, 44, 8); g.fill(); };
    const pliers = () => { g.fillRect(-9, 0, 6, 60); g.fillRect(3, 0, 6, 60); g.beginPath(); g.ellipse(0, -8, 10, 16, 0, 0, Math.PI * 2); g.fill(); };
    t(40, 40, 0, sh, hammer); t(40, 40, 0, full[0], () => {}); // shadow only: the hammer is out
    t(96, 40, 0.1, full[1], wrench); t(150, 30, 0, sh, saw); t(250, 44, 0, full[2], pliers); t(290, 44, 0, sh, pliers);
    t(340, 40, -0.1, full[3], wrench); t(80, 140, 0, full[2], () => { g.fillRect(0, 0, 120, 16); });
    t(230, 140, 0, sh, () => { rrect(g, 0, -6, 80, 34, 8); g.fill(); });
    g.restore();
  }
  // --- fuse box / electrical cabinet door: grey with a small window of switches
  {
    const [w, h] = cell('fuse', '#b9b7c6');
    g.fillStyle = '#8f8da4'; rrect(g, 14, 14, w - 28, h - 28, 12); g.fill();
    g.fillStyle = '#e8e4ee'; rrect(g, 26, 30, w - 52, 96, 8); g.fill();
    for (let i = 0; i < 6; i++) { g.fillStyle = i % 3 === 1 ? '#7fb39a' : '#5d5a72'; rrect(g, 36 + i * 15, 48, 9, 24, 3); g.fill(); g.fillStyle = '#5d5a72'; rrect(g, 36 + i * 15, 86, 9, 24, 3); g.fill(); }
    g.fillStyle = '#e59f86'; g.beginPath(); g.moveTo(w / 2, 146); g.lineTo(w / 2 + 22, 186); g.lineTo(w / 2 - 22, 186); g.closePath(); g.fill();
    g.strokeStyle = '#2a2540'; line(4); g.beginPath(); g.moveTo(w / 2 + 2, 156); g.lineTo(w / 2 - 4, 170); g.lineTo(w / 2 + 4, 170); g.lineTo(w / 2 - 2, 180); g.stroke();
    g.restore();
  }
  // --- the inside window pane: the theme's sky, a touch lighter at the top
  {
    const [, h] = cell('winIn', th.winPane[1]);
    const v = g.createLinearGradient(0, 0, 0, h);
    v.addColorStop(0, th.winPane[0]); v.addColorStop(1, th.winPane[1]);
    g.fillStyle = v; g.fillRect(0, 0, 128, h);
    g.restore();
  }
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
  get count() { let n = 0; for (const p of this.parts) n += p.g.attributes.position.count; return n; }
  // geo: any BufferGeometry with position, normal, uv; color '#rrggbb' or null; alpha 0..1; uvFn(u, v, x, y, z) -> [u, v]
  // ao (visual round 8): bake a soft contact shade into the vertex colour, darker toward the floor and on faces
  // that point down, like interior.glb's COLOR_0 AO (needs { colors: true } on mesh())
  add(geo, m, color = null, alpha = 1, uvFn = null, ao = false) {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    if (uvFn) { const p = g.attributes.position, uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) { const [u, v] = uvFn(uv.getX(i), uv.getY(i), p.getX(i), p.getY(i), p.getZ(i)); uv.setXY(i, u, v); } }
    g.applyMatrix4(m);
    this.parts.push({ g, color: color ? new THREE.Color(color) : null, alpha, ao, flag: this.flag || 0 });
  }
  // flags: also write each part's `flag` (the batch's flag when it was added) as a float attribute aFlag, which a
  // material's shader patch reads to draw two looks in one draw (polish round 3)
  mesh(material, { colors = false, alpha = false, flags = false } = {}) {
    if (!this.parts.length) return null;
    let n = 0;
    for (const p of this.parts) n += p.g.attributes.position.count;
    const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), uv = new Float32Array(n * 2), cs = alpha ? 4 : 3, col = colors ? new Float32Array(n * cs) : null;
    const flag = flags ? new Float32Array(n) : null;
    let o = 0;
    for (const p of this.parts) {
      const a = p.g.attributes, c = a.position.count;
      pos.set(a.position.array, o * 3); nor.set(a.normal.array, o * 3); uv.set(a.uv.array, o * 2);
      if (flag && p.flag) flag.fill(p.flag, o, o + c);
      if (col) {
        const cc = p.color || new THREE.Color('#ffffff'), py = a.position.array, ny = a.normal.array;
        for (let i = 0; i < c; i++) {
          let k = 1;
          if (p.ao) { const h = Math.min(1, Math.max(0, (py[i * 3 + 1] - FLOOR_TOP) / 0.16)); k = (0.62 + 0.38 * h * (2 - h)) * (ny[i * 3 + 1] < -0.5 ? 0.72 : 1); }
          col[(o + i) * cs] = cc.r * k; col[(o + i) * cs + 1] = cc.g * k; col[(o + i) * cs + 2] = cc.b * k; if (alpha) col[(o + i) * cs + 3] = typeof p.alpha === 'function' ? p.alpha(py[i * 3], py[i * 3 + 1], py[i * 3 + 2]) : p.alpha;
        }
      }
      o += c;
      p.g.dispose();
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    if (col) geo.setAttribute('color', new THREE.BufferAttribute(col, cs));
    if (flag) geo.setAttribute('aFlag', new THREE.BufferAttribute(flag, 1));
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
  disc: new THREE.CircleGeometry(1, 24), // faces +z
  rod: new THREE.CylinderGeometry(1, 1, 1, 6, 1, true),
  cyl: new THREE.CylinderGeometry(1, 1, 1, 10),
  ball: new THREE.SphereGeometry(1, 8, 6),
  rim: new THREE.TorusGeometry(1, 0.11, 5, 24),
};
// A flat rounded rectangle (mats, runner) w x d, corner radius r, thickness t; bottom at y 0, faces up. Polish round
// 3 (WS4): only its top face (at y t) is built: every slab lies on the floor or on another slab and is at most 4 mm
// thick, so its sides (a third of a pixel from the floor camera) and bottom were never seen.
const slabCache = new Map();
function roundSlab(w, d, r, t) {
  const key = [w, d, r, t].map((v) => v.toFixed(3)).join();
  if (slabCache.has(key)) return slabCache.get(key);
  r = Math.min(r, w / 2 - 0.001, d / 2 - 0.001);
  const s = new THREE.Shape();
  s.moveTo(-w / 2 + r, -d / 2); s.lineTo(w / 2 - r, -d / 2); s.quadraticCurveTo(w / 2, -d / 2, w / 2, -d / 2 + r);
  s.lineTo(w / 2, d / 2 - r); s.quadraticCurveTo(w / 2, d / 2, w / 2 - r, d / 2); s.lineTo(-w / 2 + r, d / 2);
  s.quadraticCurveTo(-w / 2, d / 2, -w / 2, d / 2 - r); s.lineTo(-w / 2, -d / 2 + r); s.quadraticCurveTo(-w / 2, -d / 2, -w / 2 + r, -d / 2);
  const g = new THREE.ShapeGeometry(s, 3);
  g.rotateX(-Math.PI / 2); // faces up (y), shape y becomes -z (the old extrusion's top cap, same UVs)
  g.translate(0, t, 0);
  slabCache.set(key, g);
  return g;
}
// A painted walkway arrow lying on the floor, pointing +x: a short shaft into a broad head, every corner rounded
// (visual round 9; the lane marks are soft cream paint, not road strokes). About 0.2 m long, 0.15 m wide.
let arrowG = null;
function arrowGeo() {
  if (arrowG) return arrowG;
  const s = new THREE.Shape(), r = 0.012;
  const pts = [[-0.11, -0.024], [-0.005, -0.024], [-0.005, -0.072], [0.09, 0], [-0.005, 0.072], [-0.005, 0.024], [-0.11, 0.024]];
  // rounded polygon: cut each corner by r and bend through it
  const n = pts.length, P = pts.map(([x, y]) => new THREE.Vector2(x, y));
  for (let i = 0; i < n; i++) {
    const a = P[(i + n - 1) % n], b = P[i], c = P[(i + 1) % n];
    const ka = Math.min(r, a.distanceTo(b) / 2), kc = Math.min(r, c.distanceTo(b) / 2);
    const p0 = b.clone().add(a.clone().sub(b).setLength(ka)), p1 = b.clone().add(c.clone().sub(b).setLength(kc));
    if (i === 0) s.moveTo(p0.x, p0.y); else s.lineTo(p0.x, p0.y);
    s.quadraticCurveTo(b.x, b.y, p1.x, p1.y);
  }
  s.closePath();
  arrowG = new THREE.ShapeGeometry(s, 3).rotateX(-Math.PI / 2); // shape y becomes -z; the arrow lies face up
  return arrowG;
}
// Plaque: an enamel tile with rounded corners, a little bevel, front face mapped to its atlas cell.
function plaqueGeo() {
  const w = PLAQUE_W, h = PLAQUE_H, r = PLAQUE_R, s = new THREE.Shape();
  s.moveTo(-w / 2 + r, -h / 2); s.lineTo(w / 2 - r, -h / 2); s.quadraticCurveTo(w / 2, -h / 2, w / 2, -h / 2 + r);
  s.lineTo(w / 2, h / 2 - r); s.quadraticCurveTo(w / 2, h / 2, w / 2 - r, h / 2); s.lineTo(-w / 2 + r, h / 2);
  s.quadraticCurveTo(-w / 2, h / 2, -w / 2, h / 2 - r); s.lineTo(-w / 2, -h / 2 + r); s.quadraticCurveTo(-w / 2, -h / 2, -w / 2 + r, -h / 2);
  const g = new THREE.ExtrudeGeometry(s, { depth: PLAQUE_D - 0.004, bevelEnabled: true, bevelThickness: 0.002, bevelSize: 0.0025, bevelSegments: 1, curveSegments: 4 });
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
  { room: 'lobby', kind: 'print', cell: 'printAxo', x: 186, y: 0.26, w: 0.15, h: 0.22 }, // between the time clock (to 179) and the north door (from 194)
  { room: 'lobby', kind: 'shelf', x: 288, y: 0.27, w: 0.3 },
  { room: 'dock', kind: 'clock', x: 1506, y: 0.28, r: 0.07 },
  { room: 'dock', kind: 'peg', x: 1690, y: 0.26, w: 0.4, h: 0.29 },
  { room: 'engine', kind: 'clock', x: 1509, y: 0.28, r: 0.065 },
  { room: 'pods', kind: 'notice', x: 890, y: 0.27, w: 0.2, h: 0.145, south: true },
];

// ---------- visual round 8: lived-in rooms ----------
// Every room gets a wainscot, wall-hung things, rugs or painted floor, corner clutter (inside the round 8 PROPS rows
// in sim.js, looked up by name so the drawing and the footprint can never drift apart), and small pendant lamps
// over the hero props. All of it is code-made and merged into a few batches (see the meshes list in buildDecor).
const FL = FLOOR_TOP - 0.001; // where floor-standing clutter stands
const gcache = new Map();
const cached = (key, make) => { let g = gcache.get(key); if (!g) { g = make(); gcache.set(key, g); } return g; };
const rbox = (w, h, d, r) => cached(`rb${w.toFixed(3)},${h.toFixed(3)},${d.toFixed(3)},${r.toFixed(3)}`, () => new RoundedBoxGeometry(w, h, d, 1, Math.min(r, w / 2 - 1e-4, h / 2 - 1e-4, d / 2 - 1e-4)));
const cylG = (top = 1, seg = 12, open = false) => cached(`cy${top},${seg},${open}`, () => new THREE.CylinderGeometry(top, 1, 1, seg, 1, open));
const ballG = (seg = 8) => cached('ball' + seg, () => new THREE.SphereGeometry(1, seg, Math.max(4, seg - 2)));
const torusG = (t, seg = 16) => cached(`to${t},${seg}`, () => new THREE.TorusGeometry(1, t, 5, seg));
const triG = () => cached('tri', () => {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-0.5, 0, 0, 0, -1, 0, 0.5, 0, 0]), 3));
  g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]), 3));
  g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(6), 2));
  return g;
});
const latheG = (key, pts, seg = 20) => cached('la' + key, () => new THREE.LatheGeometry(pts.map(([a, b]) => new THREE.Vector2(a, b)), seg));

// Geometry pen over one Batch. Positions are centres in meters; `at(base)` draws in a wall's frame (wallFrame).
class Kit {
  constructor(batch, ao = true) { this.b = batch; this.ao = ao; this.base = null; }
  at(base) { this.base = base; return this; }
  m(x, y, z, sx = 1, sy = 1, sz = 1, rx = 0, ry = 0, rz = 0) { const mm = M(x, y, z, sx, sy, sz, rx, ry, rz); return this.base ? this.base.clone().multiply(mm) : mm; }
  box(x, y, z, w, h, d, c, o = {}) {
    if (o.r && Math.min(w, h, d) >= 0.12) this.b.add(rbox(w, h, d, o.r), this.m(x, y, z, 1, 1, 1, o.rx || 0, o.ry || 0, o.rz || 0), c, 1, null, this.ao);
    else this.b.add(GEO.box, this.m(x, y, z, w, h, d, o.rx || 0, o.ry || 0, o.rz || 0), c, 1, null, this.ao);
  }
  cyl(x, y, z, r, h, c, o = {}) { this.b.add(cylG(o.top ?? 1, Math.max(6, Math.round((o.seg || 12) * (r < 0.03 ? 0.5 : 0.6))), !!o.open), this.m(x, y, z, r, h, o.rz2 ?? r, o.rx || 0, o.ry || 0, o.rz || 0), c, 1, null, this.ao); }
  ball(x, y, z, sx, sy, sz, c, o = {}) { this.b.add(ballG(Math.max(6, Math.round((o.seg || 8) * 0.75))), this.m(x, y, z, sx, sy, sz, o.rx || 0, o.ry || 0, o.rz || 0), c, 1, null, this.ao); }
  geo(g, mm, c, alpha = 1, uv = null) { this.b.add(g, this.base ? this.base.clone().multiply(mm) : mm, c, alpha, uv, this.ao); }
}

const fpOf = (room, name, i = 0) => {
  const p = PROPS.filter((q) => q.room === room && q.name === name && q.view !== '2d')[i];
  return p && { x0: X(p.x0), x1: X(p.x1), z0: Z(p.y0), z1: Z(p.y1), cx: X((p.x0 + p.x1) / 2), cz: Z((p.y0 + p.y1) / 2), w: (p.x1 - p.x0) * S, d: (p.y1 - p.y0) * S };
};
// A wall face as a frame: local x along the wall, y up (world height), z out of the face into the room it faces.
// n / w / e / si are inner faces, s / wo / eo outer faces (s is the one the default camera sees).
function wallFrame(room, side, along) {
  const r = ROOMS[room];
  const f = {
    n: [X(along), Z(r.y + 4) + WALL_HALF, 0], s: [X(along), Z(r.y + r.h - 4) + WALL_HALF, 0], si: [X(along), Z(r.y + r.h - 4) - WALL_HALF, Math.PI],
    w: [X(r.x + 4) + WALL_HALF, Z(along), Math.PI / 2], e: [X(r.x + r.w - 4) - WALL_HALF, Z(along), -Math.PI / 2],
    wo: [X(r.x + 4) - WALL_HALF, Z(along), -Math.PI / 2], eo: [X(r.x + r.w - 4) + WALL_HALF, Z(along), Math.PI / 2],
  }[side];
  return M(f[0], 0, f[1], 1, 1, 1, 0, f[2], 0);
}

// palette for clutter: desaturated, warm, no gold (gold is UI only)
const PAL = {
  card: '#c7a27e', card2: '#b89270', tape: '#e9dcc6', wood: '#b48d68', woodDk: '#8f6d52', slate: '#5f5c74', steel: '#9a97ac',
  steelDk: '#6f6c84', cream: '#ece4d6', paper: '#f3eee4', pot: '#c98a6e', potCream: '#e4dccf', potSage: '#9fb3a2', leaf: '#5d8c6c',
  leaf2: '#719c74', leaf3: '#4d7a62', soil: '#5a4638', copper: '#bf8e74', mint: '#86ab9c', coral: '#cf8f82', dusty: '#8196b8',
  lav: '#a59bc4', sand: '#d8c3a5',
};

// --- clutter builders (k = clutter Kit in world space; f = footprint from fpOf)
function plant(k, x, z, s, kind, pot = PAL.pot, seed = 1) {
  const r = mulberry(seed), ph = 0.12 * s, pr = 0.085 * s;
  k.cyl(x, FL + ph / 2, z, pr, ph, pot, { top: 1.18, seg: 14 });
  k.cyl(x, FL + ph + 0.006, z, pr * 1.2, 0.014, mix(pot, '#ffffff', 0.12), { seg: 14 });
  k.cyl(x, FL + ph + 0.008, z, pr * 1.05, 0.012, PAL.soil, { seg: 12 });
  const top = FL + ph + 0.01;
  if (kind === 'tall') { // snake plant: upright blades, a little splayed
    for (let i = 0; i < 9; i++) {
      const a = i * 2.4 + r(), d = pr * 0.45 * r(), hh = (0.26 + r() * 0.2) * s;
      k.box(x + Math.cos(a) * d, top + hh / 2, z + Math.sin(a) * d, 0.026 * s, hh, 0.008 * s, [PAL.leaf, PAL.leaf3, PAL.leaf2][i % 3], { r: 0.003, ry: a, rx: Math.sin(a) * 0.16, rz: Math.cos(a) * 0.16 });
    }
  } else if (kind === 'palm') { // arching fronds from a short stem
    k.cyl(x, top + 0.06 * s, z, 0.01 * s, 0.12 * s, PAL.woodDk, { seg: 6 });
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2 + r() * 0.4, L = (0.16 + r() * 0.05) * s;
      k.ball(x + Math.cos(a) * L * 0.55, top + 0.13 * s + 0.02 * s, z + Math.sin(a) * L * 0.55, L * 0.55, 0.012 * s, 0.035 * s, [PAL.leaf2, PAL.leaf][i % 2], { ry: -a, rz: -0.35 });
    }
  } else { // bushy: a few soft blobs
    for (let i = 0; i < 6; i++) {
      const a = i * 2.1 + r(), d = pr * (i ? 0.55 : 0), rr = (0.065 + r() * 0.03) * s;
      k.ball(x + Math.cos(a) * d, top + rr * 0.8 + (i ? 0 : 0.05 * s), z + Math.sin(a) * d, rr, rr * 0.85, rr, [PAL.leaf, PAL.leaf2, PAL.leaf3][i % 3], { seg: 8 });
    }
  }
}
// cardboard parcel with a tape stripe; y0 = bottom
function parcel(k, x, y0, z, w, h, d, ry = 0, c = PAL.card) {
  k.box(x, y0 + h / 2, z, w, h, d, c, { r: 0.004, ry });
  k.box(x, y0 + h + 0.0006, z, w * 0.98, 0.002, Math.min(0.03, d * 0.25), PAL.tape, { ry });
}
function pallet(k, f, x0, z0, w, d) {
  const y = FL;
  for (const t of [0.06, 0.5, 0.94]) k.box(x0 + w * t - (t - 0.5) * 0.06, y + 0.018, z0 + d / 2, 0.05, 0.036, d, PAL.woodDk);
  for (let i = 0; i < 5; i++) k.box(x0 + w / 2, y + 0.043, z0 + 0.03 + (i / 4) * (d - 0.06), w, 0.014, 0.05, PAL.wood);
  return y + 0.05;
}
function stackParcels(k, x0, z0, w, d, y0, layers, seed) {
  const r = mulberry(seed);
  let y = y0;
  for (let L = 0; L < layers; L++) {
    const nx = 2, nz = d > 0.45 ? 2 : 1, hh = 0.1 + r() * 0.04;
    for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
      if (L === layers - 1 && r() < 0.3) continue;
      const bw = w / nx - 0.012, bd = d / nz - 0.012;
      parcel(k, x0 + (i + 0.5) * (w / nx), y, z0 + (j + 0.5) * (d / nz), bw * (0.9 + r() * 0.1), hh, bd * (0.9 + r() * 0.1), (r() - 0.5) * 0.12, r() < 0.5 ? PAL.card : PAL.card2);
    }
    y += hh;
  }
  return y;
}

function buildClutter(k, kp) {
  // Archive: two stacks of archive boxes by the south wall, a snake plant in the north-east corner
  for (const [i, seed] of [[0, 3], [1, 7]]) {
    const f = fpOf('archive', 'file boxes', i);
    if (!f) continue;
    const r = mulberry(seed), bw = f.w / 2 - 0.012, bd = Math.min(0.24, f.d - 0.01);
    for (let c = 0; c < 2; c++) {
      const n = c === i ? 3 : 2;
      for (let j = 0; j < n; j++) {
        const x = f.x0 + (c + 0.5) * (f.w / 2) + (r() - 0.5) * 0.01, y = FL + j * 0.115, z = f.cz + (r() - 0.5) * 0.012, ry = (r() - 0.5) * 0.1;
        k.box(x, y + 0.05, z, bw, 0.1, bd, PAL.cream, { r: 0.004, ry });
        k.box(x, y + 0.104, z, bw + 0.01, 0.018, bd + 0.01, j % 2 ? '#93a0c0' : '#a9b3cc', { r: 0.004, ry }); // lid
        k.box(x, y + 0.055, z + bd / 2 + 0.002, bw * 0.42, 0.034, 0.003, '#fbf8f0', { ry }); // label
        k.box(x, y + 0.07, z - bd / 2 - 0.001, bw * 0.3, 0.014, 0.004, '#6d6880', { ry }); // hand hole
      }
    }
  }
  { const f = fpOf('archive', 'potted plant'); if (f) plant(k, f.cx, f.cz, 1.2, 'tall', PAL.potCream, 4); }
  { const f = fpOf('antenna', 'potted plant'); if (f) plant(k, f.cx, f.cz, 1.3, 'bushy', PAL.potSage, 9); }
  { const f = fpOf('lobby', 'potted plant'); if (f) plant(k, f.cx, f.cz, 1.25, 'palm', PAL.pot, 12); }
  { const f = fpOf('planning', 'potted plant'); if (f) plant(k, f.cx, f.cz, 1.25, 'tall', PAL.pot, 15); }

  // Switchboard: an aluminium ladder leaning on the west wall, a cable reel in the south-east corner
  {
    const f = fpOf('switchboard', 'ladder');
    if (f) {
      const H = 0.6, lean = 0.2, ax = f.x0 + 0.004; // top touches the wall
      for (const s of [-1, 1]) k.box(ax + 0.08, FL + H / 2, f.cz + s * 0.2, 0.022, H + 0.02, 0.028, '#b9b6c8', { r: 0.005, rz: lean });
      for (let i = 1; i < 6; i++) { const t = i / 6; k.box(ax + 0.08 + Math.sin(-lean) * (t - 0.5) * H, FL + t * H, f.cz, 0.016, 0.012, 0.4, '#a7a4b8'); }
      for (const s of [-1, 1]) k.box(ax + 0.08 + Math.sin(lean) * 0.5 * H * 0.98, FL + 0.01, f.cz + s * 0.2, 0.03, 0.02, 0.034, '#4d4a60', { r: 0.006 });
    }
    const g = fpOf('switchboard', 'cable reel');
    if (g) {
      for (const s of [-1, 1]) k.cyl(g.cx + s * 0.105, FL + 0.135, g.cz, 0.135, 0.02, PAL.wood, { rz: Math.PI / 2, seg: 18 });
      k.cyl(g.cx, FL + 0.135, g.cz, 0.1, 0.19, '#6f93a8', { rz: Math.PI / 2, seg: 16 });
      k.cyl(g.cx, FL + 0.135, g.cz, 0.03, 0.24, PAL.woodDk, { rz: Math.PI / 2, seg: 8 });
    }
  }

  // Shipping dock: a shelving unit of parcels on the west wall, a wrapped pallet load in the north-east
  {
    const f = fpOf('dock', 'shelving');
    if (f) {
      const H = 0.72;
      for (const [dx, dz] of [[0, 0], [1, 0], [0, 1], [1, 1]]) k.box(f.x0 + 0.015 + dx * (f.w - 0.03), FL + H / 2, f.z0 + 0.015 + dz * (f.d - 0.03), 0.022, H, 0.022, PAL.steelDk, { r: 0.004 });
      const r = mulberry(31);
      for (const y of [0.06, 0.32, 0.58]) {
        k.box(f.cx, FL + y, f.cz, f.w - 0.01, 0.016, f.d - 0.01, PAL.steel, { r: 0.004 });
        let z = f.z0 + 0.03;
        while (z < f.z1 - 0.1) { const d = 0.1 + r() * 0.1, h = 0.08 + r() * 0.1; if (z + d > f.z1 - 0.02) break; if (r() > 0.18) parcel(k, f.cx + (r() - 0.5) * 0.02, FL + y + 0.008, z + d / 2, f.w - 0.06 - r() * 0.04, h, d - 0.012, (r() - 0.5) * 0.1, r() < 0.6 ? PAL.card : PAL.card2); z += d; }
      }
    }
    const g = fpOf('dock', 'pallet');
    if (g) {
      const top = pallet(k, g, g.x0 + 0.01, g.z0 + 0.01, g.w - 0.02, g.d - 0.02);
      const y = stackParcels(k, g.x0 + 0.03, g.z0 + 0.03, g.w - 0.06, g.d - 0.06, top, 3, 41);
      // stretch wrap: a pale translucent-looking sleeve is too costly; two cream straps over the load read as "ready to ship"
      for (const t of [0.3, 0.7]) k.box(g.x0 + 0.03 + (g.w - 0.06) * t, (top + y) / 2, g.cz, 0.016, y - top + 0.01, g.d - 0.04, '#e8dfcf');
    }
  }

  // Test Lab: an island bench with cupboards, a rack of flasks, two laptops, a microscope and a tray of samples
  {
    const f = fpOf('planning', 'lab bench');
    if (f) {
      const w = f.w * 0.94, d = f.d * 0.5, H = 0.36, cz = f.cz + f.d * 0.04, top = FL + H + 0.024;
      k.box(f.cx, FL + 0.03, cz, w - 0.16, 0.06, d - 0.16, PAL.steelDk);
      k.box(f.cx, FL + 0.06 + (H - 0.06) / 2, cz, w - 0.08, H - 0.06, d - 0.08, '#fbf6ec', { r: 0.02 });
      k.box(f.cx, FL + H + 0.012, cz, w, 0.024, d, '#f6fbf4', { r: 0.01 });
      for (const s of [-1, 1]) for (let i = 0; i < 4; i++) { // cupboard fronts and their handles
        const x = f.cx + (i - 1.5) * ((w - 0.1) / 4), z = cz + s * (d / 2 - 0.036);
        k.box(x, FL + 0.2, z, (w - 0.1) / 4 - 0.02, 0.22, 0.012, i % 2 ? '#a9d6c4' : '#ffffff', { r: 0.006 });
        k.box(x, FL + 0.285, z + s * 0.01, 0.07, 0.01, 0.01, PAL.steelDk);
      }
      // glassware along the back: round-bottomed and conical flasks in the lab's colours, a rack of tubes in the middle
      const rz = cz - d * 0.24, liquid = ['#ff9d8c', '#7fe3b0', '#8fb4ff', '#ffd28a', '#c9a8ff'];
      for (let i = 0; i < 4; i++) {
        const x = f.cx + [-0.4, -0.25, 0.25, 0.4][i] * w, c = liquid[i];
        if (i % 2) k.ball(x, top + 0.058, rz, 0.06, 0.058, 0.06, c, { seg: 20 }); else k.cyl(x, top + 0.05, rz, 0.064, 0.1, c, { top: 0.34, seg: 22 });
        k.cyl(x, top + 0.13, rz, 0.02, 0.07, '#f4fbff', { seg: 20 });
        k.cyl(x, top + 0.167, rz, 0.027, 0.012, '#ffffff', { seg: 20 });
      }
      k.box(f.cx, top + 0.055, rz, 0.3, 0.014, 0.07, '#e2b98d', { r: 0.004 });
      k.box(f.cx, top + 0.008, rz, 0.3, 0.016, 0.08, '#e2b98d', { r: 0.004 });
      for (const o of [-1, 1]) k.box(f.cx + o * 0.146, top + 0.034, rz, 0.012, 0.06, 0.07, '#e2b98d');
      for (let i = 0; i < 5; i++) { const x = f.cx + (i - 2) * 0.054; k.cyl(x, top + 0.075, rz, 0.017, 0.12, liquid[(i * 2 + 1) % 5], { seg: 16 }); k.cyl(x, top + 0.145, rz, 0.019, 0.022, '#ffffff', { seg: 16 }); }
      for (const [s, ry, on] of [[-1, 0.22, '#8fe0ab'], [1, -0.2, '#9dbdf2']]) { // laptops, their screens toward the room's south side
        const x = f.cx + s * w * 0.32, z = cz + d * 0.2, q = new Kit(k.b).at(M(x, top, z, 1, 1, 1, 0, ry, 0));
        q.box(0, 0.007, 0, 0.23, 0.012, 0.15, '#c9c6d4', { r: 0.004 });
        q.box(0, 0.0145, 0.012, 0.19, 0.002, 0.075, PAL.steelDk);
        q.box(0, 0.085, -0.085, 0.23, 0.15, 0.008, '#c9c6d4', { rx: -0.2 });
        q.box(0, 0.086, -0.0795, 0.21, 0.13, 0.003, '#2b2f45', { rx: -0.2 });
        for (let j = 0; j < 4; j++) q.box(-0.03 + (j % 2) * 0.012, 0.127 - j * 0.026, -0.0855 + j * 0.0053, 0.12 - (j % 3) * 0.02, 0.01, 0.003, on, { rx: -0.2 });
      }
      { // microscope
        const x = f.cx + 0.02, z = cz + d * 0.22;
        k.cyl(x, top + 0.01, z, 0.055, 0.02, '#8a86a6', { seg: 18 });
        k.box(x, top + 0.085, z - 0.036, 0.026, 0.15, 0.026, '#e6e1ec', { r: 0.008 });
        k.box(x, top + 0.05, z + 0.004, 0.075, 0.01, 0.07, PAL.steelDk);
        k.cyl(x, top + 0.135, z + 0.006, 0.019, 0.1, '#e6e1ec', { rx: 0.35, seg: 14 });
        k.cyl(x, top + 0.195, z + 0.028, 0.013, 0.035, PAL.slate, { rx: 0.35, seg: 12 });
      }
    }
  }

  // Test Lab: a flip chart on an easel, turned toward the bench (its page is an atlas print)
  {
    const f = fpOf('planning', 'flip chart');
    if (f) {
      const ry = -0.42, base = M(f.cx, FL, f.cz, 1, 1, 1, 0, ry, 0), q = new Kit(k.b).at(base), pq = kp && new Kit(kp, false).at(base);
      const H = 0.66, tilt = -0.14;
      for (const s of [-1, 1]) q.box(s * 0.15, H / 2, -0.01, 0.018, H, 0.018, PAL.woodDk, { rx: tilt, rz: s * 0.05 });
      q.box(0, H * 0.45, -0.12, 0.018, H * 0.9, 0.018, PAL.woodDk, { rx: 0.3 });
      q.box(0, 0.42, 0.02, 0.36, 0.42, 0.016, '#e6e1d8', { r: 0.006, rx: tilt });
      q.box(0, 0.215, 0.05, 0.36, 0.02, 0.04, PAL.wood, { r: 0.004 }); // marker tray
      for (const [x, c] of [[-0.08, '#6f88b8'], [-0.03, '#d07f6f'], [0.03, '#7fb39a']]) q.box(x, 0.232, 0.05, 0.04, 0.012, 0.012, c, { r: 0.004 });
      if (pq) pq.geo(GEO.plane, M(0, 0.425, 0.0295, 0.32, 0.38, 1, tilt, 0, 0), null, 1, intoCell('flip'));
      q.box(0, 0.635, 0.01, 0.37, 0.025, 0.03, PAL.slate, { r: 0.006, rx: tilt });
    }
  }

  // Assembly Line: a tool cart and a parts rack on the side walls, parcels and crates in the south corners
  {
    const f = fpOf('workbench', 'tool cart');
    if (f) {
      const c = PAL.dusty, w = f.w - 0.02, d = f.d - 0.04;
      for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        k.box(f.cx + dx * (w / 2 - 0.012), FL + 0.27, f.cz + dz * (d / 2 - 0.012), 0.016, 0.46, 0.016, PAL.steelDk);
        k.cyl(f.cx + dx * (w / 2 - 0.012), FL + 0.02, f.cz + dz * (d / 2 - 0.012), 0.02, 0.016, '#3f3c52', { rx: Math.PI / 2, seg: 10 });
      }
      for (const y of [0.1, 0.3, 0.5]) { k.box(f.cx, FL + y, f.cz, w, 0.02, d, c, { r: 0.006 }); k.box(f.cx, FL + y + 0.02, f.cz + d / 2 - 0.004, w, 0.025, 0.008, mix(c, '#ffffff', 0.15)); }
      k.box(f.cx - 0.04, FL + 0.565, f.cz, 0.2, 0.09, 0.12, PAL.coral, { r: 0.01 }); // toolbox
      k.box(f.cx - 0.04, FL + 0.62, f.cz, 0.12, 0.016, 0.02, PAL.slate);
      k.cyl(f.cx + 0.11, FL + 0.56, f.cz + 0.05, 0.022, 0.1, '#8fb3c9', { seg: 10 }); // a spray can
      k.box(f.cx + 0.1, FL + 0.345, f.cz - 0.03, 0.14, 0.07, 0.1, PAL.card, { r: 0.004 });
      k.box(f.cx - 0.06, FL + 0.135, f.cz, 0.16, 0.05, 0.14, PAL.slate, { r: 0.008 });
    }
    const g = fpOf('workbench', 'parts rack');
    if (g) {
      const H = 0.74, cols = ['#cf8f82', '#8fb3c9', '#9fc4ae', '#b7a9d6', '#d9b29a'];
      for (const [dx, dz] of [[0, 0], [1, 0], [0, 1], [1, 1]]) k.box(g.x0 + 0.012 + dx * (g.w - 0.024), FL + H / 2, g.z0 + 0.012 + dz * (g.d - 0.024), 0.018, H, 0.018, PAL.steelDk);
      let i = 0;
      for (const y of [0.08, 0.26, 0.44, 0.62]) {
        k.box(g.cx, FL + y, g.cz, g.w - 0.01, 0.014, g.d - 0.01, PAL.steel);
        const n = 5;
        for (let j = 0; j < n; j++) {
          const z = g.z0 + 0.03 + (j + 0.5) * ((g.d - 0.06) / n), c = cols[(i++ * 3) % cols.length];
          k.box(g.cx + 0.01, FL + y + 0.045, z, g.w - 0.06, 0.075, (g.d - 0.06) / n - 0.016, c, { r: 0.008 });
          k.box(g.x0 + 0.018, FL + y + 0.07, z, 0.012, 0.03, (g.d - 0.06) / n - 0.03, mix(c, '#ffffff', 0.35)); // the bin's front lip
        }
      }
    }
    const h = fpOf('workbench', 'parcels');
    if (h) { const top = pallet(k, h, h.x0 + 0.01, h.z0 + 0.01, h.w - 0.02, h.d - 0.02); stackParcels(k, h.x0 + 0.03, h.z0 + 0.03, h.w - 0.06, h.d - 0.06, top, 2, 52); }
    const c = fpOf('workbench', 'crates');
    if (c) {
      const crate = (x, y0, z, s, ry) => {
        k.box(x, y0 + s / 2, z, s, s, s, PAL.wood, { r: 0.006, ry });
        for (const t of [-0.36, 0.36]) k.box(x, y0 + s / 2 + t * s, z, s + 0.006, 0.03, s + 0.006, PAL.woodDk, { ry });
        k.box(x, y0 + s / 2, z, s + 0.008, s * 0.86, 0.03, PAL.woodDk, { ry: ry + Math.PI / 4 * 0 }); // the brace on the front
      };
      crate(c.x0 + 0.17, FL, c.z0 + 0.18, 0.3, 0.05);
      crate(c.x0 + 0.47, FL, c.z0 + 0.36, 0.22, -0.12);
      parcel(k, c.x0 + 0.16, FL + 0.3, c.z0 + 0.17, 0.2, 0.12, 0.16, 0.2);
      plant(k, c.x0 + 0.48, c.z0 + 0.14, 0.9, 'bushy', PAL.potCream, 21);
    }
  }

  // Engine Room: a water heater on the east wall, a rolling tool chest in the south-west corner
  {
    const f = fpOf('engine', 'water heater');
    if (f) {
      const R = Math.min(f.w, f.d) / 2 - 0.02, x = f.cx, z = f.cz, H = 0.68;
      k.cyl(x, FL + 0.03, z, R * 0.9, 0.06, PAL.slate, { seg: 16 });
      k.cyl(x, FL + 0.06 + H / 2, z, R, H, '#e4ded4', { seg: 20 });
      k.ball(x, FL + 0.06 + H, z, R, R * 0.35, R, '#e4ded4', { seg: 16 });
      for (const y of [0.16, 0.56]) k.cyl(x, FL + 0.06 + y, z, R + 0.004, 0.02, '#a9a3bd', { seg: 20 });
      k.cyl(x - R * 0.3, FL + 0.4, z + R - 0.002, 0.035, 0.012, '#f3eee4', { rx: Math.PI / 2, seg: 14 }); // gauge
      k.cyl(x - R * 0.3, FL + 0.4, z + R + 0.004, 0.04, 0.006, '#5f5c74', { rx: Math.PI / 2, seg: 14 });
      // copper pipes rise from the top and run into the wall
      for (const s of [-1, 1]) {
        const px = x + s * R * 0.4;
        k.cyl(px, FL + H + 0.06 + 0.12, z, 0.016, 0.24, PAL.copper, { seg: 8 });
        k.cyl((px + f.x1) / 2 + 0.02, FL + H + 0.3, z, 0.016, f.x1 - px + 0.04, PAL.copper, { rz: Math.PI / 2, seg: 8 });
        k.ball(px, FL + H + 0.3, z, 0.02, 0.02, 0.02, PAL.copper);
      }
      k.cyl(x + R * 0.6, FL + H + 0.3, z, 0.03, 0.012, '#c97f7a', { rz: Math.PI / 2, seg: 12 }); // valve wheel
    }
    const g = fpOf('engine', 'tool chest');
    if (g) {
      const w = g.w - 0.02, d = g.d - 0.04, x = g.cx, z = g.cz, H = 0.4, c = '#7fa79a';
      k.box(x, FL + 0.03 + H / 2, z, w, H, d, c, { r: 0.012 });
      for (let i = 0; i < 4; i++) { const y = FL + 0.08 + i * 0.085; k.box(x, y, z + d / 2 + 0.002, w - 0.04, 0.06, 0.004, mix(c, '#ffffff', 0.18)); k.box(x, y + 0.012, z + d / 2 + 0.008, w * 0.4, 0.01, 0.01, PAL.steel); }
      k.box(x, FL + 0.03 + H + 0.012, z, w + 0.01, 0.024, d + 0.01, mix(c, '#2a2540', 0.25), { r: 0.008 });
      for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) k.cyl(x + dx * (w / 2 - 0.03), FL + 0.018, z + dz * (d / 2 - 0.03), 0.018, 0.016, '#3f3c52', { rx: Math.PI / 2, seg: 10 });
      k.box(x - 0.05, FL + 0.03 + H + 0.06, z, 0.14, 0.07, 0.09, PAL.coral, { r: 0.008 });
      k.cyl(x + 0.1, FL + 0.03 + H + 0.06, z + 0.02, 0.03, 0.09, '#e4ded4', { seg: 10 }); // a thermos
    }
  }
}

// --- wall-hung things (kF frames batch, kP prints batch; both at(wallFrame(...)))
function hangArt(kF, kP, cell, x, y, w, h, o = {}) {
  const fw = o.fw ?? 0.012, fc = o.frame || '#3d3852';
  if (o.poster) { // unframed poster: a paper backing and two bits of tape
    kF.box(x, y, 0.002, w + 0.006, h + 0.006, 0.004, '#e9e3d8');
    kP.geo(GEO.plane, M(x, y, 0.0046, w, h, 1), null, 1, intoCell(cell));
    for (const s of [-1, 1]) kF.box(x + s * (w / 2 - 0.012), y + h / 2, 0.006, 0.03, 0.012, 0.002, '#efe8d8', { rz: s * 0.35 });
    return;
  }
  kF.box(x, y, 0.007, w + fw * 2, h + fw * 2, 0.014, fc, { r: 0.004 });
  kP.geo(GEO.plane, M(x, y, 0.0145, w, h, 1), null, 1, intoCell(cell));
}
function wallShelf(k, x, y, len, items, seed = 1, depth = 0.07) {
  const r = mulberry(seed);
  k.box(x, y, depth / 2, len, 0.016, depth, '#a77b55', { r: 0.004 });
  for (const s of [-1, 1]) k.box(x + s * (len / 2 - 0.04), y - 0.028, 0.012, 0.012, 0.045, 0.022, '#3d3852');
  let cx = x - len / 2 + 0.03;
  const top = y + 0.008;
  for (const it of items) {
    if (it === 'books') { for (const [bw, bh, c] of [[0.016, 0.075, '#7d9fc8'], [0.014, 0.062, '#d99a86'], [0.018, 0.08, '#a99bd3'], [0.014, 0.068, '#86ab9c']]) { k.box(cx + bw / 2, top + bh / 2, depth / 2, bw, bh, 0.05, c); cx += bw + 0.003; } cx += 0.015; }
    else if (it === 'jars') { for (let i = 0; i < 3; i++) { const h = 0.045 + r() * 0.025; k.cyl(cx + 0.017, top + h / 2, depth / 2, 0.016, h, '#d8e4e8', { seg: 10 }); k.cyl(cx + 0.017, top + h * 0.35, depth / 2, 0.0165, h * 0.55, ['#d99a86', '#e3cfa6', '#9fc4ae'][i], { seg: 10 }); k.cyl(cx + 0.017, top + h + 0.005, depth / 2, 0.017, 0.01, '#8f8aa6', { seg: 10 }); cx += 0.04; } cx += 0.01; }
    else if (it === 'plant') { k.cyl(cx + 0.025, top + 0.022, depth / 2, 0.022, 0.044, '#c98a6e', { top: 1.15, seg: 10 }); for (let i = 0; i < 4; i++) { const a = i * 1.6; k.ball(cx + 0.025 + Math.cos(a) * 0.012, top + 0.06 + (i % 2) * 0.012, depth / 2 + Math.sin(a) * 0.012, 0.022, 0.012, 0.016, '#6f9a72', { ry: -a, rz: 0.5 }); } cx += 0.06; }
    else if (it === 'mugs') { for (let i = 0; i < 3; i++) { k.cyl(cx + 0.016, top + 0.02, depth / 2, 0.015, 0.04, ['#ece4d6', '#9cb8d8', '#d99a86'][i], { seg: 10 }); k.cyl(cx + 0.032, top + 0.021, depth / 2, 0.009, 0.004, ['#ece4d6', '#9cb8d8', '#d99a86'][i], { rx: Math.PI / 2, seg: 8 }); cx += 0.04; } }
    else if (it === 'coffee') { k.box(cx + 0.045, top + 0.055, depth / 2 - 0.004, 0.09, 0.11, 0.06, '#5f5c74', { r: 0.01 }); k.box(cx + 0.045, top + 0.09, depth / 2 + 0.027, 0.06, 0.02, 0.004, '#cfc8dc'); k.cyl(cx + 0.045, top + 0.02, depth / 2 + 0.008, 0.016, 0.03, '#ece4d6', { seg: 10 }); cx += 0.1; }
    else if (it === 'box') { const h = 0.05 + r() * 0.03; k.box(cx + 0.03, top + h / 2, depth / 2, 0.06, h, 0.05, ['#d99a86', '#9fc4ae', '#e3cfa6', '#9cb8d8'][(r() * 4) | 0], { r: 0.004 }); cx += 0.068; }
    else if (it === 'radio') { k.box(cx + 0.05, top + 0.035, depth / 2, 0.1, 0.07, 0.05, '#8fa3b8', { r: 0.01 }); k.cyl(cx + 0.03, top + 0.035, depth / 2 + 0.026, 0.018, 0.004, '#3d3852', { rx: Math.PI / 2, seg: 12 }); k.box(cx + 0.085, top + 0.09, depth / 2, 0.004, 0.08, 0.004, '#3d3852', { rz: -0.4 }); cx += 0.11; }
  }
}
// bunting: small triangles on a sagging string, along the wall's x from x0 to x1 at height y
function bunting(k, x0, x1, y, sag, seed = 1) {
  const n = Math.max(3, Math.round((x1 - x0) / 0.055)), cols = ['#dca99a', '#b7a9d6', '#9fcfb6', '#9cb8d8', '#ece4d6'];
  let px = x0, py = y;
  for (let i = 1; i <= n; i++) {
    const t = i / n, x = x0 + (x1 - x0) * t, yy = y - Math.sin(t * Math.PI) * sag;
    const len = Math.hypot(x - px, yy - py), a = Math.atan2(yy - py, x - px);
    k.box((x + px) / 2, (yy + py) / 2, 0.012, len, 0.003, 0.003, '#6d6880', { rz: a });
    if (i < n) k.geo(triG(), M(x, yy, 0.013, 0.036, 0.042, 1), cols[(i + seed) % cols.length]);
    px = x; py = yy;
  }
}

// soft warm pool for under a pendant (additive, white; vertex colour tints it)
function poolTex() {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  // visual round 9: a soft, nearly gaussian falloff with a full-strength centre (the material's opacity sets the peak)
  const g = c.getContext('2d'), r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  [[0, 1], [0.18, 0.9], [0.36, 0.64], [0.55, 0.34], [0.74, 0.12], [0.9, 0.03], [1, 0]].forEach(([o, a]) => r.addColorStop(o, `rgba(255,255,255,${a})`));
  g.fillStyle = r; g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
// a lit window seen from outside: warm, brighter low in the pane, soft curtains at the sides (atlas cell winOut)
function drawWindow(g) {
  const [x0, y0, w, h] = CELL.winOut, v = g.createLinearGradient(0, y0, 0, y0 + h);
  v.addColorStop(0, '#b07a4c'); v.addColorStop(1, '#ffcf92');
  g.fillStyle = v; g.fillRect(x0, y0, w, h);
  g.fillStyle = 'rgba(120,80,90,0.45)';
  for (const x of [0, w - w / 8]) g.fillRect(x0 + x, y0, w / 8, h);
}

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
  const paint = (th) => { g2.clearRect(0, 0, AW, AH); for (const k of PLAQUE_KEYS) drawPlaque(g2, k, th); drawArt(g2, th); drawArt2(g2, th); drawWindow(g2); atlas.needsUpdate = true; };
  paint(th0);
  let theme = th0;
  loadFont().then((ok) => { if (ok) paint(theme); });

  const printMat = new THREE.MeshStandardMaterial({ map: atlas, roughness: 0.55, metalness: 0, emissive: '#ffffff', emissiveMap: atlas, emissiveIntensity: th0.emissive });
  const paintMat = new THREE.MeshStandardMaterial({ vertexColors: true, transparent: true, opacity: th0.paint, roughness: 0.85, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const fab = assetMaps('fabric', 1);
  const matMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, map: fab.map || null, normalMap: fab.normalMap || null, normalScale: new THREE.Vector2(0.7, 0.7), roughnessMap: fab.roughnessMap || null, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
  const wallMat = new THREE.MeshStandardMaterial({ vertexColors: true, color: th0.wainscot, roughness: 0.88, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
  // visual round 8 materials: clutter (vertex colour x baked AO, casts), pendant shades and their lit lips (not room
  // lit, so the room lamp never blows them out), cords that fade out upward, warm floor pools, window panes
  const clutterMat = new THREE.MeshStandardMaterial({ vertexColors: true, color: th0.clutter, roughness: 0.74 });
  // Polish round 3 (WS4): shades, lit lips and cords are one draw. Shades (aFlag 0) are lit with a warm emissive;
  // lips and cords (aFlag 1) are unlit, their colour in the vertex colours (the lips over 1, for the glow, rewritten
  // on a theme change). The cords fade out upward through vertex alpha, so the lamp draws in the transparent pass,
  // still writing depth (the shades are fully opaque) and in a single pass (forceSinglePass: a double sided
  // transparent material would otherwise draw twice); the cords' back faces are dropped (the old cord material was
  // single sided).
  const shadeMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, emissive: '#ffc98a', emissiveIntensity: th0.shadeE, side: THREE.DoubleSide, transparent: true, depthWrite: true, forceSinglePass: true });
  const poolMat = new THREE.MeshBasicMaterial({ map: poolTex(), vertexColors: true, transparent: true, opacity: th0.pool, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
  shadeMat.userData.roomLit = true; // keep scene3d's room light off it
  // Pendant sway (visual round 10): shades, lips and cords swing a hair (about 2 degrees, under 3 cm at the shade)
  // about their ceiling point, each lamp on its own slow phase from where it hangs. Vertex shader only, no state;
  // everything below PEND_LO (the rest of the merged batches) stays put.
  const sway = { value: 0 };
  const swayPatch = (m) => {
    const prev = m.onBeforeCompile, prevKey = m.customProgramCacheKey;
    m.onBeforeCompile = function (sh, r) {
      if (prev) prev.call(this, sh, r);
      sh.uniforms.uSway = sway;
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uSway;').replace('#include <begin_vertex>', `#include <begin_vertex>
        {
          float hang = clamp( ( 1.75 - transformed.y ) / 0.85, 0.0, 1.0 ) * step( 0.8, transformed.y );
          float ph = transformed.x * 0.9 + transformed.z * 1.3; // smooth across one lamp (0.15 rad at most), different lamp to lamp
          transformed.x += sin( uSway * 0.9 + ph ) * 0.024 * hang;
          transformed.z += sin( uSway * 0.7 + ph * 1.3 ) * 0.016 * hang;
        }`);
    };
    m.customProgramCacheKey = function () { return (prevKey ? prevKey.call(this) : '') + '|sway'; };
    m.needsUpdate = true;
  };
  swayPatch(shadeMat);
  // a shader patch reading the aFlag attribute (Batch.mesh({ flags: true })): vertex part + fragment replacements
  const flagPatch = (m, key, uniforms, frag) => {
    const prev = m.onBeforeCompile, prevKey = m.customProgramCacheKey;
    m.onBeforeCompile = function (sh, r) {
      if (prev) prev.call(this, sh, r);
      Object.assign(sh.uniforms, uniforms);
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float aFlag;\nvarying float vFlag;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvFlag = aFlag;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vFlag;');
      for (const [a, b] of frag) sh.fragmentShader = sh.fragmentShader.replace(a, b);
    };
    m.customProgramCacheKey = function () { return (prevKey ? prevKey.call(this) : '') + '|' + key; };
    m.needsUpdate = true;
  };
  flagPatch(shadeMat, 'lampflags', {}, [
    ['#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\nif ( vFlag > 0.5 && ! gl_FrontFacing ) discard;'],
    ['#include <opaque_fragment>', 'if ( vFlag > 0.5 ) outgoingLight = diffuseColor.rgb;\n#include <opaque_fragment>'],
  ]);

  // Take each room's lamp like everything else on the floor. scene3d.js patches every material in the world with its
  // room light (roomLit) before merging; when decor is built after that pass (or from the console), borrow the same
  // shader patch from a floor material that already has it.
  const lit = Object.values(scene.roomMats || {}).find((m) => m && m.userData && m.userData.roomLit);
  if (lit) for (const m of [printMat, paintMat, matMat, wallMat, clutterMat]) { if (m.userData.roomLit) continue; m.onBeforeCompile = lit.onBeforeCompile; m.customProgramCacheKey = lit.customProgramCacheKey; m.userData.roomLit = true; m.needsUpdate = true; }
  // Polish round 3 (WS4): the outside window panes (aFlag 1) draw with the prints: their own colour, a stronger
  // glow from the atlas window cell, their own roughness and metalness (each theme's winOut)
  const winU = { uWinCol: { value: new THREE.Color(th0.winOut[0]) }, uWinE: { value: th0.winOut[1] }, uWinRM: { value: new THREE.Vector2(th0.winOut[2], th0.winOut[3]) } };
  flagPatch(printMat, 'winpanes', winU, [
    ['#include <common>', '#include <common>\nuniform vec3 uWinCol; uniform float uWinE; uniform vec2 uWinRM;'],
    ['#include <map_fragment>', '#include <map_fragment>\nif ( vFlag > 0.5 ) diffuseColor.rgb = uWinCol;'],
    ['#include <emissivemap_fragment>', '#include <emissivemap_fragment>\nif ( vFlag > 0.5 ) totalEmissiveRadiance = emissiveColor.rgb * uWinE;'],
    ['#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nif ( vFlag > 0.5 ) roughnessFactor = uWinRM.x;'],
    ['#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nif ( vFlag > 0.5 ) metalnessFactor = uWinRM.y;'],
  ]);

  // round 9: 10 meshes. Frames are drawn with the clutter, the skirting with the wainscot (wallp)
  const prints = new Batch(), frames = new Batch(), decals = new Batch(), mats = new Batch();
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
  // Visual round 8: a real wainscot. The lower 35 % of every inner wall face (and the camera-facing outer south face)
  // is panelled in a darker, desaturated room tint with faint raised panel lines, capped by a slim rounded chair rail;
  // the plaster above stays the shared wall colour. Vertex colours carry the tint, wallMat's colour the theme.
  const wallp = new Batch();
  const DADO = 0.135, RAIL = 0.011;
  const desat = (hex, k) => mix(hex, '#a8a2b4', k);
  for (const key of Object.keys(ROOMS)) {
    const r = ROOMS[key], gp = wallGaps(key), i0 = 9, tint = STATIONS[key].tint;
    const col = mix(desat(tint, 0.5), '#5f5878', 0.32), line = mix(col, '#2a2540', 0.18), rail = mix(desat(tint, 0.55), '#f3ece0', 0.55);
    const yb = FLOOR_TOP, ym = yb + DADO / 2;
    // one panelled run in a wall frame: base -> the face's own frame (local x along, z out of the face)
    const runIn = (base, len, from = yb, color = col) => {
      const h = yb + DADO - from;
      wallp.add(GEO.plane, base.clone().multiply(M(0, from + h / 2, 0.0012, len, h, 1)), color);
      // panel joints every ~0.32 m: thin darker uprights, a hairline below the rail
      const n = Math.max(1, Math.round(len / 0.32));
      for (let i = 1; i < n; i++) wallp.add(GEO.plane, base.clone().multiply(M(-len / 2 + (i / n) * len, from + h / 2 + 0.006, 0.0024, 0.005, h - 0.03, 1)), line);
      wallp.add(GEO.plane, base.clone().multiply(M(0, yb + DADO - 0.014, 0.0024, len, 0.004, 1)), line);
      wallp.add(GEO.rod, base.clone().multiply(M(0, yb + DADO + RAIL / 2, 0.004, RAIL / 2, len, RAIL * 0.75, 0, 0, Math.PI / 2)), rail);
    };
    const face = (side, along) => wallFrame(key, side, along);
    for (const [a, b] of spans(r.x + i0, r.x + r.w - i0, gp.n)) runIn(face('n', (a + b) / 2), (b - a) * S);
    for (const [a, b] of spans(r.x + i0, r.x + r.w - i0, gp.s)) runIn(face('si', (a + b) / 2), (b - a) * S);
    for (const [a, b] of spans(r.y + i0, r.y + r.h - i0, gp.w)) runIn(face('w', (a + b) / 2), (b - a) * S);
    for (const [a, b] of spans(r.y + i0, r.y + r.h - i0, gp.e)) runIn(face('e', (a + b) / 2), (b - a) * S);
    // the outside of the south wall (what the default camera sees most of): the same panelling in a quieter mix,
    // from the aisle or base slab up, so the long front walls are not flat slabs either
    const outer = mix(desat(tint, 0.6), '#8d86a2', 0.45);
    for (const [a, b] of spans(r.x + 4, r.x + r.w - 4, gp.s)) runIn(face('s', (a + b) / 2), (b - a) * S, 0.045, outer);
    void ym;
  }

  // --- skirting: a slim strip with a rounded top along the inside of every wall run (drawn with the wainscot; its
  // vertex colour is the theme's skirting colour over the wainscot colour, rewritten by applyTheme)
  const BH = 0.028, BD = 0.012, base = wallp, skirt0 = wallp.count;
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
  const skirt1 = wallp.count;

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
  // keep-right lane arrows on the aisles and corridors (eastbound walks the south lane, southbound the west lane):
  // soft cream painted walkway arrows with rounded corners, about 35 % opaque (vertex alpha 0.7 x paint 0.5), never
  // yellow and never thin road strokes
  const doorsOn = (aisle) => Object.keys(ROOMS).filter((k) => ROOMS[k].aisle === aisle).map((k) => doorOf(k).x);
  const AG = arrowGeo();
  const chevron = (x, y, dirx, diry) => {
    decals.add(AG, M(X(x), AISLE_TOP + 0.0008, Z(y), 1, 1, 1, 0, -Math.atan2(diry, dirx), 0), '#efe7da', 0.7);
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
  // Visual round 8: rugs with soft rounded corners and a border (a long runner down the Crew Desks walkway, an
  // entry runner across the Lobby, a round rug under the Radio Room dish, a big oval under the Planning table)
  const rug = (x, y, w, d, field, border, o = {}) => {
    const y0 = MY + (o.lift || 0), rr = o.r ?? 0.08;
    mats.add(roundSlab(w, d, rr, MT), M(X(x), y0 - MT / 2, Z(y)), border, 1, fabUV);
    // layers 1 mm apart, so they never fight in the depth buffer from the far block camera
    mats.add(roundSlab(w - 0.07, d - 0.07, Math.max(0.02, rr - 0.03), MT), M(X(x), y0 - MT / 2 + 0.001, Z(y)), field, 1, fabUV);
    if (o.band) mats.add(roundSlab(w - 0.14, d - 0.14, Math.max(0.02, rr - 0.06), MT), M(X(x), y0 - MT / 2 + 0.002, Z(y)), o.band, 1, fabUV);
    if (o.band) mats.add(roundSlab(w - 0.17, d - 0.17, Math.max(0.02, rr - 0.07), MT), M(X(x), y0 - MT / 2 + 0.003, Z(y)), field, 1, fabUV);
    if (o.fringe) for (const s of [-1, 1]) for (let i = 0; i < Math.floor((d - 0.04) / 0.025); i++) mats.add(GEO.flat, M(X(x) + s * (w / 2 + 0.012), y0 - MT / 2 + 0.0004, Z(y) - d / 2 + 0.03 + i * 0.025, 0.026, 1, 0.008), o.fringe, 1, fabUV);
  };
  const ovalRug = (x, y, rx, rz, cols) => {
    // a flat disc per ring, each a hair above the last (outer border, field, inner band, field, centre). Polish round
    // 3 (WS4): only the top face, like roundSlab (it was a 1 to 5 mm cylinder whose sides and bottom never showed)
    const top = cached('rugTop36', () => new THREE.CircleGeometry(1, 36).rotateX(-Math.PI / 2).translate(0, 0.5, 0));
    cols.forEach(([k, c], i) => mats.add(top, M(X(x), MY - MT / 2 + i * 0.001, Z(y), rx * k, MT, rz * k), c, 1, fabUV));
  };
  {
    // visual round 9: the Crew Desks runner is 60 % of its old width, with a woven border (cream and plum ticks
    // like a selvedge) and a field of small diamonds, so the walkway reads as a rug, not a lavender wash
    const pr = ROOMS.pods, x0 = pr.x + 40, x1 = pr.x + pr.w - 50, cx = (x0 + x1) / 2, L = (x1 - x0) * S, D = 0.38;
    rug(cx, DESK_AISLE_Y, L, D, '#b3a9c2', '#7d7396', { r: 0.06, fringe: '#e6dccb' });
    const top = MY + MT / 2 + 0.0012, bw = 0.035, zc = Z(DESK_AISLE_Y);
    // woven border: short ticks across both long border bands, alternating cream and dusty plum
    for (const sz of [-1, 1]) for (let i = 0, n = Math.floor((L - 0.1) / 0.045); i < n; i++) {
      const xx = X(x0) + 0.05 + (i + 0.5) * ((L - 0.1) / n);
      mats.add(GEO.flat, M(xx, top, zc + sz * (D / 2 - bw / 2), 0.022, 1, bw * 0.62), i % 2 ? '#e7dccb' : '#9a8eae', 1, fabUV);
    }
    // a cream inner line just inside the border, then the diamond field
    for (const sz of [-1, 1]) mats.add(GEO.flat, M(X(cx), top, zc + sz * (D / 2 - bw - 0.012), L - 0.16, 1, 0.008), '#e2d6c6', 1, fabUV);
    for (let i = 0, n = Math.floor((L - 0.3) / 0.24); i <= n; i++) {
      const xx = X(cx) + (i - n / 2) * 0.24;
      mats.add(GEO.flat, M(xx, top, zc, 0.085, 1, 0.085, 0, Math.PI / 4, 0), i % 2 ? '#8f86a8' : '#d8cab6', 1, fabUV);
      if (i < n) for (const sz of [-1, 1]) mats.add(GEO.flat, M(xx + 0.12, top, zc + sz * 0.05, 0.022, 1, 0.022, 0, Math.PI / 4, 0), '#cbbfd6', 1, fabUV);
    }
  }
  rug(198, 527, 2.62, 0.52, '#c6b6a8', '#8f7f8f', { band: '#ead9c4', r: 0.12 });
  for (const x of [1396, 1664]) rug(x, 202, 1.12, 1.56, '#a49bbd', '#7e76a0', { band: '#c6bfd6', r: 0.1 });
  ovalRug(1530, 155, 0.8, 0.72, [[1, '#7d7aa2'], [0.93, '#b3aacb'], [0.8, '#8f88b0'], [0.76, '#b3aacb']]);
  ovalRug(270, 925, 1.2, 0.68, [[1, '#a87e72'], [0.94, '#dcc3ae'], [0.8, '#b98d7c'], [0.77, '#dcc3ae'], [0.45, '#cfa892']]);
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

  // --- visual round 8: painted floor in the machine rooms (work zones, hazard chevrons, pallet bays, walkway
  // dashes, drains), so their big slabs read as a working floor
  const fill = (x0, y0, x1, y1, color, alpha) => decals.add(GEO.flat, M(X((x0 + x1) / 2), DY - 0.0002, Z((y0 + y1) / 2), (x1 - x0) * S, 1, (y1 - y0) * S), color, alpha);
  // visual round 9 floor pattern: a painted zone laid as tiles about 0.4 m, alternate tiles fainter, hairline joints
  const tiles = (x0, y0, x1, y1, color, alpha, size = 40) => {
    const nx = Math.max(1, Math.round((x1 - x0) / size)), ny = Math.max(1, Math.round((y1 - y0) / size));
    const tw = (x1 - x0) / nx, td = (y1 - y0) / ny;
    for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) {
      const a = alpha * ((i + j) % 2 ? 0.55 : 0.85) * (0.92 + 0.08 * Math.sin(i * 1.7 + j * 2.3));
      decals.add(GEO.flat, M(X(x0 + (i + 0.5) * tw), DY - 0.0002, Z(y0 + (j + 0.5) * td), tw * S - 0.012, 1, td * S - 0.012), color, a);
    }
  };
  // worn edges on a rubber work mat: broken lighter scuffs along its border band and rubbed corners
  const worn = (x, y, w, d, edge, seed, lift = -0.004) => {
    const r = mulberry(seed), top = MY + lift + MT / 2 + 0.0006, c = mix(edge, '#efe6d8', 0.45);
    const run = (along, len, fixed, horiz) => {
      let t = 0.06;
      while (t < len - 0.08) {
        const l = 0.05 + r() * 0.22, gap = 0.04 + r() * 0.2;
        if (r() < 0.65) {
          const p = -len / 2 + t + l / 2, wd = 0.006 + r() * 0.01;
          mats.add(GEO.flat, horiz ? M(X(x) + p, top, Z(y) + fixed, l, 1, wd) : M(X(x) + fixed, top, Z(y) + p, wd, 1, l), c, 1, fabUV);
        }
        t += l + gap;
      }
      void along;
    };
    for (const s of [-1, 1]) { run('x', w, s * (d / 2 - 0.016), true); run('z', d, s * (w / 2 - 0.016), false); }
    for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) mats.add(GEO.flat, M(X(x) + sx * (w / 2 - 0.05), top, Z(y) + sz * (d / 2 - 0.04), 0.07, 1, 0.03, 0, sx * sz * 0.7, 0), c, 1, fabUV);
  };
  const hazard = (x0, x1, y, depth, a = 0.95) => { // a band of 45 degree stripes, x0..x1 along x at row y (px)
    fill(x0, y - depth / S / 2, x1, y + depth / S / 2, '#ece3d2', a * 0.85);
    const sh = new THREE.Matrix4().makeShear(0, 1, 0, 0, 0, 0), sw = 0.045;
    for (let x = X(x0) + depth / 2 + sw; x < X(x1) - depth / 2 - sw / 2; x += sw * 2) decals.add(GEO.flat, M(x, DY + 0.0002, Z(y)).multiply(sh).multiply(M(0, 0, 0, sw, 1, depth)), '#4a465e', a);
  };
  const bay = (x0, y0, x1, y1, color, a = 0.9) => { // pallet bay: an outline with corner ticks
    const wm = 0.02;
    stripe(x0, y0, x1, y0, wm, color, a); stripe(x0, y1, x1, y1, wm, color, a); stripe(x0, y0, x0, y1, wm, color, a); stripe(x1, y0, x1, y1, wm, color, a);
  };
  const dashes = (x, y0, y1, color, a = 0.8) => { for (let y = y0; y < y1 - 6; y += 22) stripe(x, y, x, Math.min(y1, y + 12), 0.02, color, a); };
  const drain = (x, y) => {
    decals.add(roundSlab(0.11, 0.11, 0.02, 0.001), M(X(x), DY, Z(y)), '#4a465e', 0.95);
    for (let i = -2; i <= 2; i++) decals.add(GEO.flat, M(X(x) + i * 0.018, DY + 0.0012, Z(y), 0.008, 1, 0.08), '#a9a3bd', 0.9);
  };
  {
    const tA = mix(desat(STATIONS.workbench.tint, 0.5), '#efe6d8', 0.45);
    tiles(642, 838, 1158, 996, tA, 0.9);
    // rubber work mats either side of the middle aisle (the standing mats of the middle column stay on top)
    rug(726, 919, 1.8, 1.5, '#6f6680', '#9d93ac', { r: 0.06, lift: -0.004, band: '#5f5772' });
    rug(1074, 919, 1.8, 1.5, '#6f6680', '#9d93ac', { r: 0.06, lift: -0.004, band: '#5f5772' });
    worn(726, 919, 1.8, 1.5, '#9d93ac', 61); worn(1074, 919, 1.8, 1.5, '#9d93ac', 62);
    bay(642, 838, 1158, 996, mix(tA, '#ffffff', 0.4), 0.8);
    hazard(655, 858, 836, 0.085); hazard(942, 1145, 836, 0.085);
    dashes(884, 738, 830, '#efe6d8'); dashes(916, 738, 830, '#efe6d8');
    bay(624, 938, 696, 1004, '#efe6d8'); bay(1104, 938, 1176, 1004, '#efe6d8');
    drain(900, 1000 - 14);
  }
  // Polish round 1 (WS4): the two big outer rooms read as one flat wash at the default fit, so each gets a second
  // tone. A darker inlay band runs inside the walls (broken at the doors), Planning gets a lighter parquet field
  // under its table and a bordered runner from the door, Assembly's middle walkway gets two-tone worn tiles.
  const inlay = (key, color, alpha, w = 16) => {
    const r = ROOMS[key], gp = wallGaps(key), e = 7, wm = w * S;
    for (const [a, b] of spans(r.x + e, r.x + r.w - e, gp.n, 4)) fill(a, r.y + e, b, r.y + e + w, color, alpha);
    for (const [a, b] of spans(r.x + e, r.x + r.w - e, gp.s, 4)) fill(a, r.y + r.h - e - w, b, r.y + r.h - e, color, alpha);
    for (const [a, b] of spans(r.y + e + w, r.y + r.h - e - w, gp.w, 4)) fill(r.x + e, a, r.x + e + w, b, color, alpha);
    for (const [a, b] of spans(r.y + e + w, r.y + r.h - e - w, gp.e, 4)) fill(r.x + r.w - e - w, a, r.x + r.w - e, b, color, alpha);
    void wm;
  };
  {
    // Test Lab: walnut inlay, a pale parquet square under the bench (alternate 0.5 m squares a shade apart),
    // and a peach entry runner from the north door toward the table
    inlay('planning', '#4a3428', 1, 22);
    const px0 = 150, px1 = 390, py0 = 852, py1 = 998;
    const nx = 6, ny = 4, tw = (px1 - px0) / nx, td = (py1 - py0) / ny;
    fill(px0 - 5, py0 - 5, px1 + 5, py1 + 5, '#553d2e', 1);
    for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) {
      decals.add(GEO.flat, M(X(px0 + (i + 0.5) * tw), DY, Z(py0 + (j + 0.5) * td), tw * S - 0.014, 1, td * S - 0.014), (i + j) % 2 ? '#f2dfca' : '#c9a487', 1);
    }
    rug(270, 812, 0.8, 0.64, '#d6b6a0', '#9a7464', { r: 0.07, band: '#efdcc8' });
  }
  {
    // Assembly: the walkway between the two rubber mats in two tones (rose grey and cream), with a few scuffed tiles
    const c1 = mix(desat(STATIONS.workbench.tint, 0.75), '#7f788e', 0.55), c2 = mix(desat(STATIONS.workbench.tint, 0.6), '#f3ebe0', 0.6);
    inlay('workbench', mix(c1, '#4f4860', 0.3), 0.7, 16);
    const x0 = 824, x1 = 976, y0 = 846, y1 = 978, n = 6, m = 5, tw = (x1 - x0) / n, td = (y1 - y0) / m, rr = mulberry(71);
    for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) {
      const dark = (i + j) % 2 === 0;
      decals.add(GEO.flat, M(X(x0 + (i + 0.5) * tw), DY + 0.0001, Z(y0 + (j + 0.5) * td), tw * S - 0.016, 1, td * S - 0.016), dark ? c1 : c2, dark ? 0.75 : 0.85);
      if (rr() < 0.25) decals.add(GEO.flat, M(X(x0 + (i + 0.3 + rr() * 0.4) * tw), DY + 0.0003, Z(y0 + (j + 0.3 + rr() * 0.4) * td), 0.05 + rr() * 0.08, 1, 0.012, 0, rr() * 3, 0), '#f6efe4', 0.6);
    }
  }
  {
    const tE = mix(desat(STATIONS.engine.tint, 0.5), '#e8efe8', 0.5);
    tiles(1330, 858, 1730, 1000, tE, 0.8);
    rug(1530, 932, 3.6, 1.36, '#748a85', '#a3b6b0', { r: 0.06, lift: -0.004, band: '#667b76' });
    worn(1530, 932, 3.6, 1.36, '#a3b6b0', 63);
    hazard(1332, 1482, 826, 0.08); hazard(1604, 1736, 790, 0.08);
    bay(1690, 940, 1746, 1004, '#efe6d8'); bay(1314, 950, 1378, 1004, '#efe6d8');
    dashes(1515, 734, 850, '#efe6d8'); dashes(1545, 734, 850, '#efe6d8');
    drain(1610, 912); drain(1450, 912);
  }
  {
    const tS = mix(desat(STATIONS.switchboard.tint, 0.5), '#e3ecef', 0.45);
    rug(1260, 548, 2.3, 1.12, '#71839a', '#a2b3c0', { r: 0.06, lift: -0.004, band: '#64758b' });
    worn(1260, 548, 2.3, 1.12, '#a2b3c0', 64);
    void tS;
    hazard(1124, 1190, 491, 0.06); hazard(1330, 1396, 491, 0.06);
  }
  {
    fill(1610, 562, 1744, 604, '#ece3d2', 0.7);
    bay(1646, 436, 1736, 506, '#efe6d8'); bay(1500, 560, 1606, 606, '#efe6d8');
    dashes(1532, 440, 516, '#efe6d8'); dashes(1588, 440, 516, '#efe6d8');
    hazard(1612, 1748, 514, 0.05);
    drain(1560, 586);
  }

  // --- visual round 8: clutter, wall-hung things, windows, pendants
  const clutter = new Batch(), shades = new Batch(), cords = new Batch(), pools = new Batch(), rims = cords;
  cords.flag = 1; // lips and cords: the unlit look of the lamp material
  const kC = new Kit(clutter), kF = new Kit(frames, false), kP = new Kit(prints, false);
  buildClutter(kC, prints);
  // (polish round 6: the cable covers on the Radio and Engine floors are gone: from the floor camera they read as stray rods)
  const art = (room, side, along, fn) => { const b = wallFrame(room, side, along); kF.at(b); kP.at(b); kC.at(b); fn(); kF.at(null); kP.at(null); kC.at(null); };
  const A = (cell, y, w, h, o) => hangArt(kF, kP, cell, 0, y, w, h, o);
  // Archive
  art('archive', 'w', 205, () => A('printLeaf', 0.29, 0.11, 0.14));
  art('archive', 'e', 225, () => A('calendar', 0.29, 0.11, 0.14, { poster: true }));
  art('archive', 's', 130, () => A('cork2', 0.3, 0.2, 0.15, { frame: '#8c6f4e' }));
  art('archive', 's', 430, () => A('printSea', 0.3, 0.11, 0.14));
  // Foreman's office: two framed pieces on the front of the office
  art('office', 's', 700, () => A('printSun', 0.3, 0.11, 0.14));
  art('office', 's', 1110, () => A('schedule', 0.3, 0.12, 0.14, { poster: true }));
  // Radio Room
  art('antenna', 'n', 1432, () => A('pWave', 0.3, 0.1, 0.14, { poster: true }));
  art('antenna', 'n', 1628, () => A('chart', 0.3, 0.1, 0.13, { poster: true }));
  art('antenna', 's', 1400, () => A('printShapes', 0.3, 0.11, 0.16));
  art('antenna', 's', 1690, () => A('pWave', 0.3, 0.1, 0.14, { poster: true }));
  // Lobby: a notice board, a framed print, bunting along the back wall, two prints on the front
  art('lobby', 'n', 118, () => A('cork2', 0.29, 0.17, 0.125, { frame: '#8c6f4e' }));
  art('lobby', 'e', 498, () => A('printSea', 0.29, 0.1, 0.13)); // on the east wall, south of the Secretary's counter
  { const b = wallFrame('lobby', 'n', 128); kC.at(b); bunting(kC, -0.66, 0.62, 0.395, 0.035, 1); kC.at(null); }
  { const b = wallFrame('lobby', 'n', 304); kC.at(b); bunting(kC, -0.36, 0.34, 0.395, 0.03, 3); kC.at(null); }
  art('lobby', 's', 110, () => A('pHands', 0.3, 0.1, 0.14, { poster: true }));
  art('lobby', 's', 320, () => A('printLeaf', 0.3, 0.1, 0.13));
  // Crew Desks: a coffee corner on the east wall, a snack shelf on the west wall, a clock between two desks, and a
  // row of notices on the front wall facing the aisle
  art('pods', 'e', 545, () => { wallShelf(kC, 0, 0.215, 0.56, ['coffee', 'mugs', 'jars'], 5); A('menu', 0.33, 0.1, 0.11, { frame: '#3d3852', fw: 0.008 }); });
  art('pods', 'w', 530, () => { wallShelf(kC, 0, 0.2, 0.5, ['box', 'box', 'jars', 'box'], 7); wallShelf(kC, 0, 0.31, 0.5, ['plant', 'books', 'box'], 8); });
  art('pods', 's', 505, () => A('schedule', 0.3, 0.12, 0.14, { poster: true }));
  art('pods', 's', 615, () => A('printSun', 0.3, 0.11, 0.14));
  art('pods', 's', 860, () => A('cork2', 0.3, 0.2, 0.15, { frame: '#8c6f4e' }));
  art('pods', 's', 975, () => A('chart', 0.3, 0.1, 0.13, { poster: true }));
  // Switchboard: posters in the gaps beside the door, cable trays along the back wall, front notices
  art('switchboard', 'n', 1207, () => A('pPlug', 0.3, 0.1, 0.14, { poster: true }));
  art('switchboard', 'n', 1313, () => A('fuse', 0.27, 0.1, 0.14, { frame: '#8f8da4', fw: 0.008 }));
  for (const [a, b] of [[1122, 1222], [1298, 1398]]) {
    const len = (b - a) * S;
    art('switchboard', 'n', (a + b) / 2, () => {
      kC.box(0, 0.4, 0.045, len, 0.008, 0.07, PAL.steel);
      for (const s of [-1, 1]) kC.box(0, 0.414, 0.045 + s * 0.034, len, 0.026, 0.004, PAL.steelDk);
      ['#cf8f82', '#8fb3c9', '#9fc4ae', '#b7a9d6'].forEach((c, i) => kC.cyl(0, 0.414, 0.02 + i * 0.016, 0.0065, len, c, { rz: Math.PI / 2, seg: 6 }));
      for (let i = 0; i < 3; i++) kC.box(-len / 2 + 0.08 + i * (len - 0.16) / 2, 0.37, 0.02, 0.012, 0.06, 0.04, PAL.steelDk);
    });
  }
  art('switchboard', 'e', 525, () => A('pHat', 0.29, 0.1, 0.14, { poster: true }));
  art('switchboard', 's', 1165, () => A('pPlug', 0.3, 0.1, 0.14, { poster: true }));
  art('switchboard', 's', 1355, () => A('calendar', 0.3, 0.1, 0.13, { poster: true }));
  // Shipping dock
  art('dock', 'n', 1645, () => A('pLift', 0.29, 0.1, 0.14, { poster: true }));
  art('dock', 'w', 574, () => {
    kC.box(0, 0.335, 0.008, 0.42, 0.03, 0.016, PAL.wood, { r: 0.004 });
    for (let i = 0; i < 4; i++) { const x = -0.15 + i * 0.1; kC.box(x, 0.325, 0.026, 0.008, 0.008, 0.03, PAL.steelDk); kC.ball(x, 0.322, 0.042, 0.007, 0.007, 0.007, PAL.steelDk); }
    kC.box(-0.15, 0.25, 0.03, 0.09, 0.14, 0.02, '#c9a48e', { r: 0.01 }); // a work vest
    for (const y of [0.22, 0.27]) kC.box(-0.15, y, 0.041, 0.09, 0.012, 0.002, '#ece3d2');
    kC.ball(0.05, 0.3, 0.05, 0.045, 0.03, 0.045, '#9fb3a2'); kC.cyl(0.05, 0.285, 0.05, 0.055, 0.006, '#8ca290', { seg: 14 }); // a hard hat
    kC.box(0.15, 0.24, 0.032, 0.07, 0.1, 0.03, PAL.dusty, { r: 0.012 }); // a tote bag
  });
  art('dock', 's', 1505, () => A('schedule', 0.3, 0.12, 0.14, { poster: true }));
  art('dock', 's', 1690, () => A('pStep', 0.3, 0.1, 0.14, { poster: true }));
  // Planning: a whiteboard full of sticky notes on the west wall, a calendar on the east wall
  art('planning', 'w', 880, () => A('wboard', 0.3, 0.28, 0.178, { frame: '#cfcbd8', fw: 0.01 }));
  art('planning', 'e', 965, () => A('calendar', 0.29, 0.11, 0.14, { poster: true }));
  // Assembly: safety posters on the back wall ends, a tool-shadow pegboard over the tool cart, a notice by the rack
  art('workbench', 'n', 640, () => A('pHat', 0.3, 0.1, 0.14, { poster: true }));
  art('workbench', 'n', 1160, () => A('pLift', 0.3, 0.1, 0.14, { poster: true }));
  art('workbench', 'w', 900, () => A('pegWide', 0.3, 0.3, 0.145, { frame: '#8c6f4e', fw: 0.01 }));
  art('workbench', 'e', 752, () => A('pStep', 0.29, 0.1, 0.14, { poster: true }));
  // Engine: a fuse box by the door, a gauge plate and pipe runs on the side walls
  art('engine', 'n', 1585, () => A('fuse', 0.27, 0.1, 0.14, { frame: '#8f8da4', fw: 0.008 }));
  art('engine', 'w', 900, () => A('gauges', 0.29, 0.26, 0.118, { frame: '#4d5a58', fw: 0.01 }));
  for (const [side, a, b] of [['w', 858, 1000], ['e', 836, 944]]) {
    const len = (b - a) * S;
    art('engine', side, (a + b) / 2, () => {
      for (const [y, c] of [[0.355, PAL.copper], [0.385, PAL.mint]]) kC.cyl(0, y, 0.03, 0.013, len, c, { rz: Math.PI / 2, seg: 8 });
      for (let i = 0; i <= 3; i++) { const x = -len / 2 + 0.04 + i * (len - 0.08) / 3; kC.box(x, 0.37, 0.015, 0.014, 0.06, 0.03, PAL.steelDk); }
      kC.cyl(len / 2 - 0.1, 0.355, 0.045, 0.028, 0.01, '#c97f7a', { rx: Math.PI / 2, seg: 12 });
      kC.cyl(len / 2 - 0.1, 0.355, 0.036, 0.008, 0.02, PAL.steelDk, { rx: Math.PI / 2, seg: 6 });
    });
  }

  // Windows in the outer walls: cream frames with a mullion cross and a sill on both faces. The outside pane glows
  // warm at night (the lit room behind it), the inside pane shows the sky.
  const WIN_W = 0.3, WIN_H = 0.14, WIN_Y = 0.298, WT = WALL_HALF * 2;
  const windowAt = (room, side, along) => {
    const b = wallFrame(room, side, along), k = new Kit(frames, false).at(b), fc = '#efe7da', bar = 0.014, mid = -WT / 2;
    for (const s of [-1, 1]) { k.box(s * (WIN_W / 2 + bar / 2), WIN_Y, mid, bar, WIN_H + bar * 2, WT + 0.012, fc); k.box(0, WIN_Y + s * (WIN_H / 2 + bar / 2), mid, WIN_W, bar, WT + 0.012, fc); }
    k.box(0, WIN_Y, mid, 0.009, WIN_H, WT + 0.006, fc); k.box(0, WIN_Y, mid, WIN_W, 0.009, WT + 0.006, fc);
    k.box(0, WIN_Y - WIN_H / 2 - bar - 0.004, mid, WIN_W + 0.06, 0.012, WT + 0.05, '#e4dccd', { r: 0.004 }); // sills
    prints.flag = 1; prints.add(GEO.plane, b.clone().multiply(M(0, WIN_Y, 0.0015, WIN_W, WIN_H, 1)), null, 1, intoCell('winOut')); prints.flag = 0;
    prints.add(GEO.plane, b.clone().multiply(M(0, WIN_Y, -WT - 0.003, WIN_W, WIN_H, 1, 0, Math.PI, 0)), null, 1, intoCell('winIn'));
  };
  for (const x of [125, 190, 350, 415]) windowAt('planning', 's', x);
  for (const x of [690, 780, 1020, 1110]) windowAt('workbench', 's', x);
  for (const x of [1385, 1455, 1605, 1675]) windowAt('engine', 's', x);
  for (const y of [148, 262]) windowAt('archive', 'wo', y);
  for (const y of [800, 962]) windowAt('planning', 'wo', y);
  for (const y of [148, 236]) windowAt('antenna', 'eo', y);
  windowAt('engine', 'eo', 790);

  // Pendant lamps over the hero props: a small matte shade opening downward with a softly lit lip (no bulb in
  // sight), a cord that fades out above, and a warm pool on the floor under it.
  const PEND = [
    ['planning', 245, 905, 'drum'], ['planning', 300, 950, 'drum'], ['workbench', 750, 905, 'dome'], ['workbench', 1050, 905, 'dome'],
    ['engine', 1560, 880, 'cage'], ['switchboard', 1157, 486, 'cage'], ['switchboard', 1363, 486, 'cage'], ['lobby', FRONT_DESK.x - 12, FRONT_DESK.y + 22, 'none'], // the lobby's light pool is over the front desk
    ['dock', 1600, 520, 'cage'],
  ];
  const PH = 0.92, shadeCol = { planning: '#e9c9b4', workbench: '#e6c4bc', engine: '#b9d2c6', switchboard: '#bcd6de', lobby: '#ece4d6', pods: '#cfcadb', dock: '#d6dccf' };
  const kS = new Kit(shades, false), kR = new Kit(rims, false), rim0 = rims.count;
  // the warm pool under a lamp: an additive cookie about 2 to 2.6 m across for pendants, peak about 0.45 linear at
  // night (amber, tinted a little toward the shade), lifted above the rugs so no rug hides it
  const PY = FLOOR_TOP + 0.011;
  const pool = (x, z, w, d, tint) => pools.add(GEO.flat, M(x, PY, z, w, 1, d), mix('#ffc98a', tint, 0.22));
  for (const [room, px, py, kind] of PEND) {
    const x = X(px), z = Z(py), c = shadeCol[room];
    // polish round 5: the Lobby lamp hung right behind the Secretary's head and its cord read as a stray rod under
    // the room label, so only its pool of light is left
    if (kind === 'none') { pool(x, z + 0.04, 2.4, 2.1, c); continue; }
    if (kind === 'drum') { kS.geo(latheG('drum', [[0.07, 0], [0.07, 0.07], [0.012, 0.074], [0, 0.074]], 14), M(x, PH, z), c); kR.geo(torusG(0.07, 14), M(x, PH, z, 0.07, 0.07, 0.07, Math.PI / 2, 0, 0), '#ffffff'); }
    else if (kind === 'globe') { kS.geo(latheG('globe', [[0.05, 0], [0.065, 0.025], [0.064, 0.05], [0.045, 0.075], [0.012, 0.085], [0, 0.086]], 14), M(x, PH, z), c); kR.geo(torusG(0.09, 14), M(x, PH, z, 0.05, 0.05, 0.05, Math.PI / 2, 0, 0), '#ffffff'); }
    else if (kind === 'cage') { kS.geo(latheG('cage', [[0.055, 0], [0.058, 0.04], [0.035, 0.07], [0.01, 0.075], [0, 0.076]], 16), M(x, PH, z), c); for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; kS.box(x + Math.cos(a) * 0.058, PH - 0.02, z + Math.sin(a) * 0.058, 0.005, 0.05, 0.005, '#5f5c74'); } kR.geo(torusG(0.1, 16), M(x, PH, z, 0.056, 0.056, 0.056, Math.PI / 2, 0, 0), '#ffffff'); }
    else { kS.geo(latheG('dome', [[0.08, 0], [0.074, 0.018], [0.058, 0.042], [0.034, 0.058], [0.012, 0.066], [0, 0.067]], 14), M(x, PH, z), c); kR.geo(torusG(0.07, 14), M(x, PH, z, 0.079, 0.079, 0.079, Math.PI / 2, 0, 0), '#ffffff'); }
    kS.cyl(x, PH + 0.085, z, 0.012, 0.025, '#5f5c74', { seg: 8 });
    pool(x, z + 0.04, 2.4, 2.1, shadeCol[room]);
  }
  const rim1 = rims.count;
  for (const [, px, py, kind] of PEND) {
    if (kind === 'none') continue;
    const x = X(px), z = Z(py), top = 1.75;
    cords.add(cylG(1, 5, true), M(x, (PH + 0.09 + top) / 2, z, 0.0035, top - PH - 0.09, 0.0035), '#3d3852', (xx, yy) => Math.max(0, Math.min(1, (top - yy) / 0.55)));
  }
  // the warm rooms without a pendant get their pool under the lamp they already have (interior.glb props): the
  // Foreman's desk lamp, the Archive reading lamp, and the three desk lamps in Crew Desks
  pool(X(872), Z(214), 1.9, 1.4, '#ffd9b0');
  pool(X(160), Z(286), 1.7, 1.3, '#ffd9b0');
  for (const i of [1, 3, 5]) pool(X(DESKS[i].x), Z(556), 1.35, 1.0, '#ffd9b0'); // polish round 2: the desks face +z now (sim.js), lamps on the worker side

  // --- meshes (polish round 3, WS4: 7 draws, was 10)
  const out = [];
  const put = (m, o = {}) => { if (!m) return null; m.castShadow = !!o.cast; m.receiveShadow = o.receive !== false; if (o.order) m.renderOrder = o.order; m.userData.decor = true; world.add(m); out.push(m); return m; };
  const plaques = put(prints.mesh(printMat, { flags: true }), { receive: true });
  const wallMesh = put(wallp.mesh(wallMat, { colors: true }));
  const decalMesh = put(decals.mesh(paintMat, { colors: true, alpha: true }), { order: 1 });
  put(mats.mesh(matMat, { colors: true }));
  clutter.parts.push(...frames.parts); frames.parts = []; // frames (prints, clocks, shelves, windows) draw with the clutter
  // the clock hands are the last boxes of the clutter mesh: setHands() rewrites their positions and normals once a
  // second (a small upload range), their colour is the ink over the clutter colour (themeRuns)
  const hand0 = clutter.count, HV = GEO.box.index ? GEO.box.index.count : GEO.box.attributes.position.count;
  for (const c of clocks) for (let k = 0; k < 2; k++) clutter.add(GEO.box, M(c.x, c.y, c.z, 0.001, 0.001, 0.001));
  const hand1 = clutter.count;
  const clutterMesh = put(clutter.mesh(clutterMat, { colors: true }), { cast: true });
  // lamps: shades (flag 0), then lips and cords (flag 1) in one draw
  const lips0 = shades.count;
  shades.parts.push(...cords.parts); cords.parts = [];
  const lampMesh = put(shades.mesh(shadeMat, { colors: true, alpha: true, flags: true }), { order: 2 });
  put(pools.mesh(poolMat, { colors: true }), { receive: false, order: 2 });
  // theme colours baked into vertex runs: the skirting (over the wainscot colour), the lit shade lips, the clock hands
  const tmpC = new THREE.Color(), tmpD = new THREE.Color();
  const paintRun = (mesh, a, b, c) => {
    const col = mesh && mesh.geometry.attributes.color;
    if (!col) return;
    for (let i = a; i < b; i++) { col.setX(i, c.r); col.setY(i, c.g); col.setZ(i, c.b); }
    col.needsUpdate = true;
  };
  const over = (a, b) => a.setRGB(a.r / Math.max(1e-3, b.r), a.g / Math.max(1e-3, b.g), a.b / Math.max(1e-3, b.b));
  const themeRuns = (th) => {
    tmpC.set(th.base); tmpD.set(th.wainscot);
    paintRun(wallMesh, skirt0, skirt1, over(tmpC, tmpD));
    paintRun(lampMesh, lips0 + rim0, lips0 + rim1, tmpC.set(th.rim).multiplyScalar(1.6));
    paintRun(clutterMesh, hand0, hand1, over(tmpC.set(th.ink), tmpD.set(th.clutter)));
  };
  themeRuns(th0);
  // clock hands: unit box vertices (non-indexed, as Batch stores them) moved by each hand's matrix
  const boxG = GEO.box.index ? GEO.box.toNonIndexed() : GEO.box;
  const bp = boxG.attributes.position.array, bn = boxG.attributes.normal.array;
  const o3 = new THREE.Object3D(), nm = new THREE.Matrix3(), v3 = new THREE.Vector3();
  let lastSec = -1;
  const setHands = () => {
    const now = new Date(), sec = now.getHours() * 3600 + now.getMinutes() * 60 + now.getSeconds();
    if (sec === lastSec || !clutterMesh || !clocks.length) return;
    lastSec = sec;
    const P = clutterMesh.geometry.attributes.position, N = clutterMesh.geometry.attributes.normal;
    const hA = ((sec / 3600) % 12) / 12 * Math.PI * 2, mA = ((sec / 60) % 60) / 60 * Math.PI * 2;
    clocks.forEach((c, i) => {
      for (const [k, a, L, wd] of [[0, hA, c.r * 0.55, 0.009], [1, mA, c.r * 0.82, 0.006]]) {
        o3.position.set(c.x + Math.sin(a) * L / 2, c.y + Math.cos(a) * L / 2, c.z + k * 0.002);
        o3.rotation.set(0, 0, -a);
        o3.scale.set(wd, L, 0.003);
        o3.updateMatrix();
        nm.getNormalMatrix(o3.matrix);
        const base = hand0 + (i * 2 + k) * HV;
        for (let j = 0; j < HV; j++) {
          v3.fromArray(bp, j * 3).applyMatrix4(o3.matrix); P.setXYZ(base + j, v3.x, v3.y, v3.z);
          v3.fromArray(bn, j * 3).applyMatrix3(nm).normalize(); N.setXYZ(base + j, v3.x, v3.y, v3.z);
        }
      }
    });
    for (const A of [P, N]) { A.clearUpdateRanges(); A.addUpdateRange(hand0 * 3, (hand1 - hand0) * 3); A.needsUpdate = true; }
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
    update(dt, t) { acc += dt || 0; sway.value += dt || 0; if (acc > 0.5) { acc = 0; setHands(); } },
    applyTheme(name) {
      const th = THEME[name] || THEME.night;
      theme = th;
      paint(th);
      printMat.emissiveIntensity = th.emissive;
      wallMat.color.set(th.wainscot);
      themeRuns(th);
      paintMat.opacity = th.paint;
      paintMat.color.set(th.paintMul);
      matMat.color.setScalar(th.mat);
      clutterMat.color.set(th.clutter);
      shadeMat.emissiveIntensity = th.shadeE;
      poolMat.opacity = th.pool;
      winU.uWinCol.value.set(th.winOut[0]); winU.uWinE.value = th.winOut[1]; winU.uWinRM.value.set(th.winOut[2], th.winOut[3]);
      if (decalMesh) decalMesh.visible = true;
    },
  };
}
