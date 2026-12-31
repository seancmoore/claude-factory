// Blueprint art: pure canvas drawing for the 2D view (scene2d.js). An architectural drawing pinned to a drafting
// table at blue hour: a cyanotype sheet with cream ink at night, cream vellum with indigo ink by day.
// Nothing here keeps state or reads the DOM except paperGrain() (one cached canvas per theme). Every function draws
// in floor px (1 px = 1 cm, 100 px = 1 m) unless it says otherwise; `px` is one device pixel in the current units,
// so hairlines stay one device pixel wide at every zoom.
import { MAX_CRATES, HARBORER, BERTH, LANE, SHIP, PIER, OFFICE, GANGWAY, BOLLARD } from './harbor3d.js';
import { MORPHS, W, H, UA, LA, CORRIDORS, STATIONS, ROOMS, DESKS, DESK_AISLE_Y, PROPS, FOREMAN_SEAT, FRONT_DESK, PIPE_TICKETS, PIPE_SHIP, PIPE_INTAKE, doorOf, deskSpot } from './sim.js';

// A Crew Desks desk as the Blueprint draws it: its 2D PROPS row (y0..y1) and the side its worker stands on
// (near = the edge by the worker, far = the monitor's edge, dir = +1 when the worker faces south). scene2d.js
// lights the screens from this too, so the plan and the 2D props never drift apart.
const DESK_PLANS = [];
export function deskPlan(i) {
  if (DESK_PLANS[i]) return DESK_PLANS[i];
  const d = DESKS[i], sp = deskSpot(i);
  const p = PROPS.find((q) => q.room === 'pods' && q.view === '2d' && q.name === 'desk' && Math.abs((q.x0 + q.x1) / 2 - d.x) < 1);
  const y0 = p ? p.y0 : d.y - 24, y1 = p ? p.y1 : d.y + 2, dir = sp.face[1] > sp.y ? 1 : -1;
  return (DESK_PLANS[i] = { x: d.x, y0, y1, dir, near: dir > 0 ? y0 : y1, far: dir > 0 ? y1 : y0 });
}

export const FONT = 'Inter, "Segoe UI", system-ui, sans-serif';
export const SERIF = '"Fraunces Factory", Fraunces, Georgia, serif';
const TAU = Math.PI * 2;

// The two sheets. `ink` is an "r,g,b" triple so every line can pick its own strength.
export const PAPER = {
  night: {
    name: 'night', desk: '#0b1022', deskHi: '#131b38', sheet0: '#1d2855', sheet1: '#16203f', ink: '232,226,240',
    plate: 'rgba(25,35,74,0.94)', corridor: 'rgba(232,226,240,0.05)', shadow: 'rgba(1,3,12,0.75)',
    gold: '#e2bd6a', goldDeep: '#b8902f', wash: 0.16, pat: 0.11, poche: 0.16, fibre: '226,232,255', fibreA: 1,
    vignette: 'rgba(4,7,22,0.42)', tape: 'rgba(236,228,206,0.13)', screen: '#10183a', bubble: '#f1ece2',
    bubbleInk: '#27305c', outline: '#efe9f6', water: '#7fa6d8', grass: '#8fc79a',
  },
  day: {
    name: 'day', desk: '#c9c0b0', deskHi: '#d8d0c1', sheet0: '#f7f2e7', sheet1: '#f1e9d8', ink: '47,58,107',
    plate: 'rgba(247,242,231,0.95)', corridor: 'rgba(47,58,107,0.045)', shadow: 'rgba(60,44,20,0.42)',
    gold: '#b8902f', goldDeep: '#9a7624', wash: 0.13, pat: 0.13, poche: 0.12, fibre: '120,96,60', fibreA: 1,
    vignette: 'rgba(120,92,52,0.14)', tape: 'rgba(255,253,244,0.62)', screen: '#2f3a6b', bubble: '#fffdf7',
    bubbleInk: '#2f3a6b', outline: '#2f3a6b', water: '#5f86b8', grass: '#5e9a6a',
  },
};
export const ink = (T, a = 1) => `rgba(${T.ink},${a})`;

// Each room's identity wash (10 to 18 %) and the floor its 3D twin is laid with (ROOM_FLOOR in scene3d.js).
export const ROOM_WASH = {
  archive: '#8fb3ff', antenna: '#b59cff', engine: '#7fe0b0', planning: '#ffb38a', workbench: '#ff9f86',
  office: '#e9dcc0', switchboard: '#7ad3e8', pods: '#c9c3d8', lobby: '#d6cdbd', dock: '#d8c9a6',
};
const FLOOR_KIND = { archive: 'wood', office: 'herringbone', lobby: 'terrazzo', planning: 'wood', pods: 'wood', switchboard: 'tile', dock: 'concrete', workbench: 'concrete', engine: 'tile', antenna: 'tile' };
// Display names for the plates: sentence case, the subtitles with commas instead of dots.
const SUBTITLE = (key) => STATIONS[key].sub.split(' · ').join(', ');

// The building's outer wall (inside face) and wall thicknesses, in floor px (cm).
export const BLD = { x0: 8, y0: -22, x1: W - 8, y1: H + 12 };
const EXT = 18, WALL = 14;

// ---------- small helpers ----------
// A rounded box. One without a width or a height adds nothing: a negative side would hand arcTo a negative radius, which throws.
export function rrPath(g, x, y, w, h, r) {
  if (!(w > 0 && h > 0)) return;
  r = Math.max(0, Math.min(r, w / 2, h / 2));
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}
export function rr(g, x, y, w, h, r) { g.beginPath(); rrPath(g, x, y, w, h, r); }
export function mulberry(seed) {
  return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
export function hexMix(a, b, t) {
  const pa = parseInt(a.slice(1), 16), pb = parseInt(b.slice(1), 16);
  const c = (s) => Math.round(((pa >> s) & 255) + (((pb >> s) & 255) - ((pa >> s) & 255)) * t);
  return '#' + ((1 << 24) | (c(16) << 16) | (c(8) << 8) | c(0)).toString(16).slice(1);
}
export function rgba(hex, a) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}
const hw = (px, w) => Math.max(w, px); // a line width that never drops under one device pixel
function line(g, pts) { g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); }
// Parallel 45 degree lines over a box (the caller clips).
function hatch(g, x0, y0, x1, y1, step, dir = 1) {
  const h = y1 - y0;
  g.beginPath();
  for (let c = x0 - h; c < x1 + step; c += step) {
    if (dir > 0) { g.moveTo(c, y1); g.lineTo(c + h, y0); } else { g.moveTo(c, y0); g.lineTo(c + h, y1); }
  }
}
// Digits on a fixed advance, so areas and dimensions line up like tabular figures (canvas cannot ask Inter for tnum).
function tabText(g, text, x, y, align = 'left') {
  const adv = g.measureText('0').width;
  const widths = [...text].map((ch) => (/[0-9]/.test(ch) ? adv : g.measureText(ch).width));
  const total = widths.reduce((a, b) => a + b, 0);
  let cx = align === 'center' ? x - total / 2 : align === 'right' ? x - total : x;
  const keep = g.textAlign; g.textAlign = 'left';
  [...text].forEach((ch, i) => { const w = widths[i]; g.fillText(ch, /[0-9]/.test(ch) ? cx + (adv - g.measureText(ch).width) / 2 : cx, y); cx += w; });
  g.textAlign = keep;
  return total;
}
function tabWidth(g, text) { const adv = g.measureText('0').width; return [...text].reduce((s, ch) => s + (/[0-9]/.test(ch) ? adv : g.measureText(ch).width), 0); }

// ---------- paper ----------
const grainCache = {};
// A 256 px tile of paper: fine speckle plus short curled fibres, drawn once per theme (no asset file).
export function paperGrain(T) {
  if (grainCache[T.name]) return grainCache[T.name];
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d');
  const rnd = mulberry(T.name === 'night' ? 1187 : 2213);
  const [r, gg, b] = T.fibre.split(',').map(Number);
  const img = g.createImageData(256, 256);
  const night = T.name === 'night';
  for (let i = 0; i < img.data.length; i += 4) {
    const n = rnd();
    img.data[i] = r; img.data[i + 1] = gg; img.data[i + 2] = b;
    img.data[i + 3] = n > 0.985 ? (night ? 26 : 34) : n * (night ? 9 : 12);
  }
  g.putImageData(img, 0, 0);
  g.lineCap = 'round';
  for (let i = 0; i < 150; i++) {
    const x = rnd() * 256, y = rnd() * 256, a = rnd() * TAU, l = 5 + rnd() * 16, bend = (rnd() - 0.5) * 1.4;
    g.strokeStyle = `rgba(${T.fibre},${(night ? 0.025 : 0.04) + rnd() * 0.05})`;
    g.lineWidth = 0.5 + rnd() * 0.7;
    for (const [ox, oy] of [[0, 0], [256, 0], [-256, 0], [0, 256], [0, -256]]) { // wrap so the tile has no seam
      g.beginPath(); g.moveTo(x + ox, y + oy);
      g.quadraticCurveTo(x + ox + Math.cos(a + bend) * l * 0.5, y + oy + Math.sin(a + bend) * l * 0.5, x + ox + Math.cos(a) * l, y + oy + Math.sin(a) * l);
      g.stroke();
    }
  }
  grainCache[T.name] = c;
  return c;
}

// The desk around the sheet (fills `view`), then the sheet: a soft drop shadow, the paper gradient, grain, a vignette
// and two strips of drafting tape at the top corners.
export function drawSheet(g, T, px, paper, view, u = 1, frame = true) {
  const cx = paper.x + paper.w / 2, cy = paper.y + paper.h / 2;
  if (frame) {
    g.fillStyle = T.desk; g.fillRect(view.x, view.y, view.w, view.h);
    const dg = g.createRadialGradient(cx, cy, Math.min(paper.w, paper.h) * 0.3, cx, cy, Math.max(view.w, view.h) * 0.75);
    dg.addColorStop(0, T.deskHi); dg.addColorStop(1, T.desk);
    g.fillStyle = dg; g.fillRect(view.x, view.y, view.w, view.h);
    // shadow: blur and offset are device pixels, so they are scaled from the drawing's units here
    g.save();
    g.shadowColor = T.shadow; g.shadowBlur = Math.min(90, (30 * u) / px); g.shadowOffsetY = Math.min(30, (12 * u) / px);
    g.fillStyle = T.sheet1; g.fillRect(paper.x, paper.y, paper.w, paper.h);
    g.restore();
  }
  const pg = g.createLinearGradient(paper.x, paper.y, paper.x + paper.w * 0.6, paper.y + paper.h);
  pg.addColorStop(0, T.sheet0); pg.addColorStop(1, T.sheet1);
  g.fillStyle = pg; g.fillRect(paper.x, paper.y, paper.w, paper.h);
  const pat = g.createPattern(paperGrain(T), 'repeat');
  if (pat) {
    try { pat.setTransform(new DOMMatrix().scaleSelf(px * 1.5, px * 1.5)); } catch {}
    g.fillStyle = pat; g.fillRect(paper.x, paper.y, paper.w, paper.h);
  }
  const vg = g.createRadialGradient(cx, cy, Math.min(paper.w, paper.h) * 0.42, cx, cy, Math.hypot(paper.w, paper.h) * 0.56);
  vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, T.vignette);
  g.fillStyle = vg; g.fillRect(paper.x, paper.y, paper.w, paper.h);
  if (!frame) return; // the page frames the sheet itself (style.css: .sheet2d, its tape and shadow)
  g.strokeStyle = ink(T, 0.12); g.lineWidth = hw(px, 1); g.strokeRect(paper.x, paper.y, paper.w, paper.h);
  for (const [x, rot] of [[paper.x + 34 * u, -0.62], [paper.x + paper.w - 34 * u, 0.62]]) {
    g.save(); g.translate(x, paper.y + 8 * u); g.rotate(rot); g.scale(u, u);
    g.fillStyle = T.tape; rr(g, -58, -15, 116, 30, 3); g.fill();
    g.strokeStyle = ink(T, 0.05); g.lineWidth = hw(px, 1); g.stroke();
    g.restore();
  }
}

// ---------- the plan ----------
// Everything static on the focused building's sheet. Returns the room label plates as { key: [x0, y0, x1, y1] }.
export function drawPlan(g, T, px, o = {}) {
  const night = T.name === 'night';
  gridMarks(g, T, px, o.paper);
  siteBits(g, T, px, o.paper);
  corridor(g, T, px);
  for (const key of Object.keys(ROOMS)) roomFloor(g, T, px, key);
  for (const key of Object.keys(ROOMS)) furniture(g, T, px, key, night);
  exteriorWall(g, T, px);
  for (const key of Object.keys(ROOMS)) roomWalls(g, T, px, key);
  overheadPipes(g, T, px);
  dimensions(g, T, px);
  const plates = {};
  for (const key of Object.keys(ROOMS)) plates[key] = roomPlate(g, T, px, key);
  return plates;
}

function gridMarks(g, T, px, paper) {
  if (!paper) return;
  g.strokeStyle = ink(T, 0.09); g.lineWidth = hw(px, 1.1);
  g.beginPath();
  for (let x = Math.ceil(paper.x / 100) * 100; x < paper.x + paper.w; x += 100) {
    for (let y = Math.ceil(paper.y / 100) * 100; y < paper.y + paper.h; y += 100) {
      if (x > BLD.x0 - EXT - 4 && x < BLD.x1 + EXT + 4 && y > BLD.y0 - EXT - 4 && y < BLD.y1 + EXT + 4) continue;
      g.moveTo(x - 5, y); g.lineTo(x + 5, y); g.moveTo(x, y - 5); g.lineTo(x, y + 5);
    }
  }
  g.stroke();
}

// Outside the walls: the street door's mat and arrow, and the truck lane out of the dock.
function siteBits(g, T, px, paper) {
  const dk = ROOMS.dock;
  const xR = paper ? paper.x + paper.w : W + 200;
  // truck lane: two kerb lines and a fine centre dash
  const y0 = dk.y + 50, y1 = dk.y + 188;
  g.fillStyle = ink(T, 0.035); g.fillRect(BLD.x1 + EXT, y0, xR - BLD.x1 - EXT, y1 - y0);
  g.strokeStyle = ink(T, 0.5); g.lineWidth = hw(px, 1.3);
  line(g, [[BLD.x1 + EXT, y0], [xR, y0]]); g.stroke();
  line(g, [[BLD.x1 + EXT, y1], [xR, y1]]); g.stroke();
  g.setLineDash([16, 12]); g.strokeStyle = ink(T, 0.28); g.lineWidth = hw(px, 1);
  line(g, [[BLD.x1 + EXT + 30, (y0 + y1) / 2 + 20], [xR, (y0 + y1) / 2 + 20]]); g.stroke(); g.setLineDash([]);
  // entry mat outside the west door, with an arrow in
  g.save(); rr(g, -58, 486, 52, 78, 6); g.clip();
  g.strokeStyle = ink(T, 0.16); g.lineWidth = hw(px, 1); hatch(g, -58, 486, -6, 564, 6); g.stroke();
  g.restore();
  g.strokeStyle = ink(T, 0.45); g.lineWidth = hw(px, 1.1); rr(g, -58, 486, 52, 78, 6); g.stroke();
  g.strokeStyle = ink(T, 0.85); g.lineWidth = 2.4; g.lineCap = 'round'; g.lineJoin = 'round';
  line(g, [[-104, 525], [-66, 525]]); g.stroke();
  line(g, [[-77, 515], [-66, 525], [-77, 535]]); g.stroke();
  g.font = '600 15px ' + FONT; g.fillStyle = ink(T, 0.7); g.textAlign = 'center'; g.textBaseline = 'alphabetic';
  g.fillText('Entry', -85, 503);
}

// The corridor: one lighter band between the rows, with fine dashed centrelines along both aisles and the three
// cross passages.
function corridor(g, T, px) {
  g.fillStyle = T.corridor; rr(g, 22, UA - 46, W - 44, LA + 52 - (UA - 46), 26); g.fill();
  g.strokeStyle = ink(T, 0.16); g.lineWidth = hw(px, 1); rr(g, 22, UA - 46, W - 44, LA + 52 - (UA - 46), 26); g.stroke();
  g.setLineDash([12, 9]); g.strokeStyle = ink(T, 0.34); g.lineWidth = hw(px, 1.1);
  line(g, [[60, UA], [W - 60, UA]]); g.stroke();
  line(g, [[60, LA], [W - 60, LA]]); g.stroke();
  for (const x of CORRIDORS) { line(g, [[x, UA + 14], [x, LA - 14]]); g.stroke(); }
  g.setLineDash([]);
}

// Floor of one room: the identity wash and a thin ink pattern of what its 3D floor is laid with.
function roomFloor(g, T, px, key) {
  const r = ROOMS[key];
  const tint = ROOM_WASH[key];
  const gr = g.createLinearGradient(r.x, r.y, r.x + r.w * 0.3, r.y + r.h);
  gr.addColorStop(0, rgba(tint, T.wash * 1.15)); gr.addColorStop(1, rgba(tint, T.wash * 0.7));
  g.fillStyle = gr; g.fillRect(r.x, r.y, r.w, r.h);
  g.save(); g.beginPath(); g.rect(r.x, r.y, r.w, r.h); g.clip();
  const rnd = mulberry(r.x * 7 + r.y * 13 + key.length);
  const a = T.pat;
  g.strokeStyle = ink(T, a); g.fillStyle = ink(T, a * 1.2); g.lineWidth = hw(px, 1);
  const kind = FLOOR_KIND[key];
  if (kind === 'wood') {
    g.beginPath();
    for (let y = r.y + 16; y < r.y + r.h; y += 16) {
      g.moveTo(r.x, y); g.lineTo(r.x + r.w, y);
      for (let x = r.x + rnd() * 140; x < r.x + r.w; x += 110 + rnd() * 90) { g.moveTo(x, y - 16); g.lineTo(x, y); }
    }
    g.stroke();
  } else if (kind === 'herringbone') {
    g.beginPath();
    const s = 14;
    for (let y = r.y - s; y < r.y + r.h + s; y += s) {
      for (let x = r.x - s; x < r.x + r.w + s; x += s * 2) { g.moveTo(x, y + s); g.lineTo(x + s, y); g.lineTo(x + s * 2, y + s); }
    }
    g.stroke();
    g.strokeStyle = ink(T, a * 0.55);
    g.beginPath();
    for (let y = r.y - s; y < r.y + r.h + s; y += s) for (let x = r.x - s; x < r.x + r.w + s; x += s * 2) { g.moveTo(x + s, y); g.lineTo(x + s, y + s * 0.55); }
    g.stroke();
  } else if (kind === 'terrazzo') {
    const n = Math.round((r.w * r.h) / 260);
    for (let i = 0; i < n; i++) {
      const x = r.x + rnd() * r.w, y = r.y + rnd() * r.h, s = 0.9 + rnd() * 2.2, ang = rnd() * TAU;
      g.globalAlpha = 0.5 + rnd() * 0.8;
      g.beginPath(); g.moveTo(x + Math.cos(ang) * s, y + Math.sin(ang) * s); g.lineTo(x + Math.cos(ang + 2.2) * s, y + Math.sin(ang + 2.2) * s); g.lineTo(x + Math.cos(ang + 4.1) * s, y + Math.sin(ang + 4.1) * s); g.closePath(); g.fill();
    }
    g.globalAlpha = 1;
  } else if (kind === 'tile') {
    g.beginPath();
    for (let x = r.x + 30; x < r.x + r.w; x += 30) { g.moveTo(x, r.y); g.lineTo(x, r.y + r.h); }
    for (let y = r.y + 30; y < r.y + r.h; y += 30) { g.moveTo(r.x, y); g.lineTo(r.x + r.w, y); }
    g.stroke();
  } else { // concrete: stipple and dashed control joints
    const n = Math.round((r.w * r.h) / 420);
    for (let i = 0; i < n; i++) { g.globalAlpha = 0.4 + rnd() * 0.8; g.fillRect(r.x + rnd() * r.w, r.y + rnd() * r.h, 1.6, 1.6); }
    g.globalAlpha = 1;
    g.setLineDash([10, 7]); g.beginPath();
    for (let x = r.x + 140; x < r.x + r.w - 20; x += 140) { g.moveTo(x, r.y); g.lineTo(x, r.y + r.h); }
    for (let y = r.y + 145; y < r.y + r.h - 20; y += 145) { g.moveTo(r.x, y); g.lineTo(r.x + r.w, y); }
    g.stroke(); g.setLineDash([]);
  }
  g.restore();
}

// Poché wall: a ring between the inside face (x0..x1, y0..y1) and t outside it, filled and hatched, with ink on
// both faces and rounded corners. `open` cuts doors and windows: { side: n|s|e|w, a, b, kind: door|window|plain }.
function wallRing(g, T, px, x0, y0, x1, y1, t, open = [], rad = 6) {
  const ox0 = x0 - t, oy0 = y0 - t, ox1 = x1 + t, oy1 = y1 + t;
  const cut = (o) => {
    if (o.side === 'n') return [o.a, oy0 - 2, o.b - o.a, t + 4];
    if (o.side === 's') return [o.a, y1 - 2, o.b - o.a, t + 4];
    if (o.side === 'w') return [ox0 - 2, o.a, t + 4, o.b - o.a];
    return [x1 - 2, o.a, t + 4, o.b - o.a];
  };
  g.save();
  if (open.length) {
    g.beginPath(); g.rect(ox0 - 40, oy0 - 40, ox1 - ox0 + 80, oy1 - oy0 + 80);
    for (const o of open) g.rect(...cut(o));
    g.clip('evenodd');
  }
  const ring = () => { g.beginPath(); rrPath(g, ox0, oy0, ox1 - ox0, oy1 - oy0, rad + t); rrPath(g, x0, y0, x1 - x0, y1 - y0, rad); };
  // the fill is solid paper first, so the floor patterns and washes never show through the wall
  ring(); g.fillStyle = T.sheet1; g.fill('evenodd');
  ring(); g.fillStyle = ink(T, T.poche); g.fill('evenodd');
  g.save(); ring(); g.clip('evenodd');
  g.strokeStyle = ink(T, 0.42); g.lineWidth = hw(px, 1); hatch(g, ox0, oy0, ox1, oy1, 5.5); g.stroke();
  g.restore();
  g.lineJoin = 'round';
  g.strokeStyle = ink(T, 0.92); g.lineWidth = hw(px, 2);
  rr(g, ox0, oy0, ox1 - ox0, oy1 - oy0, rad + t); g.stroke();
  g.lineWidth = hw(px, 1.5);
  rr(g, x0, y0, x1 - x0, y1 - y0, rad); g.stroke();
  g.restore();
  // jambs, glazing
  g.lineCap = 'butt';
  for (const o of open) {
    const along = o.side === 'n' || o.side === 's';
    const fa = o.side === 'n' ? oy0 : o.side === 's' ? y1 : o.side === 'w' ? ox0 : x1; // outer..inner across the wall
    const fb = fa + t;
    g.strokeStyle = ink(T, 0.92); g.lineWidth = hw(px, 1.6);
    for (const v of [o.a, o.b]) { g.beginPath(); if (along) { g.moveTo(v, fa); g.lineTo(v, fb); } else { g.moveTo(fa, v); g.lineTo(fb, v); } g.stroke(); }
    if (o.kind === 'window') {
      g.lineWidth = hw(px, 1);
      for (const f of [0.08, 0.5, 0.92]) {
        const c = fa + t * f;
        g.strokeStyle = ink(T, f === 0.5 ? 0.85 : 0.6);
        g.beginPath(); if (along) { g.moveTo(o.a, c); g.lineTo(o.b, c); } else { g.moveTo(c, o.a); g.lineTo(c, o.b); } g.stroke();
      }
    }
  }
}

function exteriorWall(g, T, px) {
  const open = [
    { side: 'w', a: 474, b: 576, kind: 'door' },
    { side: 'e', a: 464, b: 602, kind: 'door' },
  ];
  for (const x of [130, 370, 690, 1110, 1430, 1670]) open.push({ side: 'n', a: x - 60, b: x + 60, kind: 'window' });
  for (const x of [130, 370, 690, 1110, 1430, 1670]) open.push({ side: 's', a: x - 60, b: x + 60, kind: 'window' });
  for (const y of [120, 250, 830, 950]) { open.push({ side: 'w', a: y - 45, b: y + 45, kind: 'window' }); open.push({ side: 'e', a: y - 45, b: y + 45, kind: 'window' }); }
  wallRing(g, T, px, BLD.x0, BLD.y0, BLD.x1, BLD.y1, EXT, open, 10);
  // the street door: a pair of leaves swinging in
  doubleDoor(g, T, px, BLD.x0, 474, 576, 1);
}

function roomWalls(g, T, px, key) {
  const r = ROOMS[key];
  const d = doorOf(key);
  const top = d.y === r.y;
  const open = [{ side: top ? 'n' : 's', a: d.x - 28, b: d.x + 28, kind: 'door' }];
  if (key === 'lobby') open.push({ side: 'w', a: 474, b: 576, kind: 'door' });
  if (key === 'dock') open.push({ side: 'e', a: 464, b: 602, kind: 'door' });
  wallRing(g, T, px, r.x, r.y, r.x + r.w, r.y + r.h, WALL, open, 6);
  // door leaf and swing, into the room
  const L = 52, hx = d.x - 28, wy = top ? r.y : r.y + r.h, s = top ? 1 : -1;
  g.strokeStyle = ink(T, 0.85); g.lineWidth = hw(px, 1.4); g.lineCap = 'round';
  line(g, [[hx, wy], [hx, wy + s * L]]); g.stroke();
  g.setLineDash([4, 4]); g.strokeStyle = ink(T, 0.5); g.lineWidth = hw(px, 1);
  g.beginPath(); if (s > 0) g.arc(hx, wy, L, 0, Math.PI / 2); else g.arc(hx, wy, L, -Math.PI / 2, 0); g.stroke();
  g.setLineDash([]);
  if (key === 'lobby') doubleDoor(g, T, px, r.x, 474, 576, 1);
  if (key === 'dock') {
    // roller door: the curtain as a dashed line on the wall's centre, the drum as a hidden line inside
    const x = r.x + r.w + WALL / 2;
    g.setLineDash([9, 6]); g.strokeStyle = ink(T, 0.8); g.lineWidth = hw(px, 1.6);
    line(g, [[x, 468], [x, 598]]); g.stroke();
    g.setLineDash([3, 4]); g.strokeStyle = ink(T, 0.4); g.lineWidth = hw(px, 1);
    g.strokeRect(r.x + r.w - 14, 466, 10, 134);
    g.setLineDash([]);
  }
}
function doubleDoor(g, T, px, wx, ya, yb, s) {
  const L = (yb - ya) / 2 - 3;
  g.strokeStyle = ink(T, 0.85); g.lineWidth = hw(px, 1.4); g.lineCap = 'round';
  line(g, [[wx, ya], [wx + s * L, ya]]); g.stroke();
  line(g, [[wx, yb], [wx + s * L, yb]]); g.stroke();
  g.setLineDash([4, 4]); g.strokeStyle = ink(T, 0.5); g.lineWidth = hw(px, 1);
  g.beginPath(); g.arc(wx, ya, L, 0, Math.PI / 2); g.stroke();
  g.beginPath(); g.arc(wx, yb, L, -Math.PI / 2, 0); g.stroke();
  g.setLineDash([]);
}

// The pneumatic tube runs overhead: hidden-line convention (long dash, short dash), two lines for the tube.
function overheadPipes(g, T, px) {
  g.lineCap = 'butt'; g.lineJoin = 'round';
  for (const pts of [PIPE_TICKETS, PIPE_SHIP, PIPE_INTAKE]) {
    g.strokeStyle = T.name === 'night' ? 'rgba(22,32,63,0.55)' : 'rgba(247,242,231,0.6)'; g.lineWidth = 12;
    line(g, pts); g.stroke();
    g.setLineDash([18, 5, 3, 5]); g.strokeStyle = ink(T, 0.55); g.lineWidth = hw(px, 1.2);
    for (const off of [-6, 6]) { line(g, offsetPoly(pts, off)); g.stroke(); }
    g.setLineDash([]);
  }
  // where a tube drops into a machine: a small circle with a cross
  g.strokeStyle = ink(T, 0.7); g.lineWidth = hw(px, 1.2);
  for (const p of [PIPE_TICKETS[PIPE_TICKETS.length - 1], PIPE_SHIP[PIPE_SHIP.length - 1]]) {
    g.beginPath(); g.arc(p[0], p[1], 8, 0, TAU); g.stroke();
    line(g, [[p[0] - 6, p[1] - 6], [p[0] + 6, p[1] + 6]]); g.stroke(); line(g, [[p[0] + 6, p[1] - 6], [p[0] - 6, p[1] + 6]]); g.stroke();
  }
}
// A polyline of axis-aligned segments shifted sideways by `d` (right-hand normal).
function offsetPoly(pts, d) {
  const out = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
    const p = pts[i];
    const n1 = i > 0 ? nrm(pts[i - 1], p) : nrm(p, b), n2 = i < pts.length - 1 ? nrm(p, pts[i + 1]) : nrm(a, p);
    let nx = n1[0] + n2[0], ny = n1[1] + n2[1];
    const l = Math.hypot(nx, ny) || 1; nx /= l; ny /= l;
    const k = d / Math.max(0.5, nx * n1[0] + ny * n1[1]);
    out.push([p[0] + nx * k, p[1] + ny * k]);
  }
  return out;
}
function nrm(a, b) { const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1; return [-dy / l, dx / l]; }

// Dimension strings along the north and west sides: a fine line, slash ticks, metres between them.
function dimensions(g, T, px) {
  const xs = [BLD.x0 - EXT, 50, 490, 620, 1180, 1310, 1750, BLD.x1 + EXT];
  const ys = [BLD.y0 - EXT, 50, 330, 430, 610, 720, 1010, BLD.y1 + EXT];
  const dy = BLD.y0 - EXT - 46, dx = BLD.x0 - EXT - 118; // west string clear of the street door's arrow
  g.strokeStyle = ink(T, 0.55); g.fillStyle = ink(T, 0.75); g.lineWidth = hw(px, 1);
  g.font = '500 15px ' + FONT; g.textBaseline = 'alphabetic';
  // north
  line(g, [[xs[0] - 14, dy], [xs[xs.length - 1] + 14, dy]]); g.stroke();
  for (const x of xs) {
    line(g, [[x, dy - 10], [x, BLD.y0 - EXT - 8]]); g.globalAlpha = 0.5; g.stroke(); g.globalAlpha = 1;
    g.lineWidth = hw(px, 1.8); line(g, [[x - 6, dy + 6], [x + 6, dy - 6]]); g.stroke(); g.lineWidth = hw(px, 1);
  }
  for (let i = 1; i < xs.length; i++) {
    const w = xs[i] - xs[i - 1];
    if (w < 80) continue;
    tabText(g, (w / 100).toFixed(2), (xs[i] + xs[i - 1]) / 2, dy - 8, 'center');
  }
  // west
  line(g, [[dx, ys[0] - 14], [dx, ys[ys.length - 1] + 14]]); g.stroke();
  for (const y of ys) {
    line(g, [[dx - 10, y], [BLD.x0 - EXT - 8, y]]); g.globalAlpha = y > 470 && y < 580 ? 0 : 0.5; g.stroke(); g.globalAlpha = 1;
    g.lineWidth = hw(px, 1.8); line(g, [[dx - 6, y + 6], [dx + 6, y - 6]]); g.stroke(); g.lineWidth = hw(px, 1);
  }
  for (let i = 1; i < ys.length; i++) {
    const h = ys[i] - ys[i - 1];
    if (h < 80) continue;
    g.save(); g.translate(dx - 8, (ys[i] + ys[i - 1]) / 2); g.rotate(-Math.PI / 2);
    tabText(g, (h / 100).toFixed(2), 0, 0, 'center');
    g.restore();
  }
}

// Room name plate: name (Inter 600), sentence-case subtitle and the area in tabular figures, on a soft plate centred
// over the room's outer wall (above it, or below for the bottom row) so workers never cover it. The four rooms on the
// corridor carry their name only: their plates hang in the aisle people walk through. scene2d.js draws a plate again
// over a worker who passes under it.
export function roomPlate(g, T, px, key) {
  const r = ROOMS[key], st = STATIONS[key];
  const name = st.label, sub = SUBTITLE(key), area = `${((r.w * r.h) / 10000).toFixed(1)} m²`;
  g.textBaseline = 'middle';
  g.font = '600 25px ' + FONT; const nw = g.measureText(name).width;
  g.font = '500 18px ' + FONT; const sw = g.measureText(sub).width; const aw = tabWidth(g, area);
  const pad = 14, dot = 16, gap = 12, h = 38;
  const short = r.y > 400 && r.y < 700;
  const one = short ? pad + dot + nw + pad : pad + dot + nw + gap + sw + gap + 10 + aw + pad;
  const below = r.y > 700;
  const twoLine = !short && one > r.w + 30;
  const pw = twoLine ? pad + dot + Math.max(nw, sw + gap + 10 + aw) + pad : one;
  const ph = twoLine ? 60 : h;
  let cx = r.x + r.w / 2;
  if (key === 'office') cx = r.x + r.w * 0.3; // the intake tube drops in at the centre
  const x = cx - pw / 2;
  const y = below ? r.y + r.h + WALL + 8 : r.y - WALL - 8 - ph;
  g.fillStyle = T.plate; rr(g, x, y, pw, ph, 12); g.fill();
  g.strokeStyle = ink(T, 0.3); g.lineWidth = hw(px, 1); rr(g, x, y, pw, ph, 12); g.stroke();
  const ly = twoLine ? y + 18 : y + h / 2;
  g.fillStyle = ROOM_WASH[key]; g.beginPath(); g.arc(x + pad + 5, ly, 5, 0, TAU); g.fill();
  g.strokeStyle = ink(T, 0.5); g.stroke();
  g.textAlign = 'left';
  g.font = '600 25px ' + FONT; g.fillStyle = ink(T, 0.95); g.fillText(name, x + pad + dot, ly + 1);
  if (short) { g.textBaseline = 'alphabetic'; return [x, y, x + pw, y + ph]; }
  g.font = '500 18px ' + FONT; g.fillStyle = ink(T, 0.62);
  const sx = twoLine ? x + pad + dot : x + pad + dot + nw + gap, sy = twoLine ? y + 43 : ly + 1;
  g.fillText(sub, sx, sy);
  // a hairline divider, then the area
  g.strokeStyle = ink(T, 0.3); g.lineWidth = hw(px, 1);
  line(g, [[sx + sw + gap / 2 + 2, sy - 7], [sx + sw + gap / 2 + 2, sy + 7]]); g.stroke();
  g.fillStyle = ink(T, 0.62); tabText(g, area, sx + sw + gap + 6, sy);
  g.textBaseline = 'alphabetic';
  return [x, y, x + pw, y + ph];
}

// ---------- furniture symbols ----------
// Each piece sits inside its 2D footprint in PROPS (sim.js) so standing spots stay clear; flat things (rugs, mats,
// floor markings) and wall-mounted things may go anywhere.
function furniture(g, T, px, key, night) {
  const r = ROOMS[key];
  const fill = hexMix(T.sheet1, ROOM_WASH[key], night ? 0.12 : 0.1);
  const L = (a = 0.85, w = 1.3) => { g.strokeStyle = ink(T, a); g.lineWidth = hw(px, w); };
  const box = (x0, y0, x1, y1, rad = 4, a = 0.88) => { rr(g, x0, y0, x1 - x0, y1 - y0, rad); g.fillStyle = fill; g.fill(); L(a, 1.4); g.stroke(); };
  const circ = (x, y, rad, a = 0.85, f = fill) => { g.beginPath(); g.arc(x, y, rad, 0, TAU); if (f) { g.fillStyle = f; g.fill(); } L(a, 1.3); g.stroke(); };
  const seg = (pts, a = 0.6, w = 1) => { line(g, pts); L(a, w); g.stroke(); };
  const label = (txt, x, y, size = 13) => { g.font = `500 ${size}px ` + FONT; g.fillStyle = ink(T, 0.6); g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(txt, x, y); g.textBaseline = 'alphabetic'; };
  // a desk phone seen from above: the base and the handset across its cradle
  const phone = (x, y) => { rr(g, x - 7, y - 5, 14, 11, 3); L(0.75, 1.1); g.stroke(); rr(g, x - 8, y - 4, 16, 4, 2); g.fillStyle = ink(T, 0.35); g.fill(); L(0.8, 1); g.stroke(); };
  const crate = (x0, y0, x1, y1) => { box(x0, y0, x1, y1, 2); seg([[x0 + 3, y0 + 3], [x1 - 3, y1 - 3]], 0.45); seg([[x1 - 3, y0 + 3], [x0 + 3, y1 - 3]], 0.45); };
  const rnd = mulberry(r.x * 31 + r.y);
  g.lineCap = 'round'; g.lineJoin = 'round';
  switch (key) {
    case 'archive': {
      // reading rug (flat) with fringe
      rug(g, T, px, r.x + 110, r.y + 152, 220, 84, 26);
      // three tall bookcases: carcass, back panel line, a tick for every spine
      for (const [x0, x1] of [[75, 200], [209, 331], [340, 465]]) {
        box(x0, 64, x1, 105, 3);
        seg([[x0 + 3, 68], [x1 - 3, 68]], 0.45);
        L(0.55, 1); g.beginPath();
        let x = x0 + 6;
        while (x < x1 - 6) { const d = 18 + rnd() * 14; g.moveTo(x, 70); g.lineTo(x, 70 + d); x += 3.2 + rnd() * 3.4; }
        g.stroke();
      }
      // the rolling ladder on its rail along the shelf fronts
      g.setLineDash([2, 3]); seg([[78, 109], [462, 109]], 0.45); g.setLineDash([]);
      seg([[434, 108], [434, 128]], 0.85, 1.3); seg([[456, 108], [456, 128]], 0.85, 1.3);
      for (let y = 112; y < 128; y += 5) seg([[434, y], [456, y]], 0.7);
      circ(434, 129.5, 2, 0.8, null); circ(456, 129.5, 2, 0.8, null);
      // low bookcases in the front corners, a reading lamp on one
      for (const [x0, x1] of [[64, 160], [380, 476]]) {
        box(x0, 278, x1, 308, 3);
        L(0.5, 1); g.beginPath();
        let x = x0 + 5; while (x < x1 - 5) { const d = 10 + rnd() * 10; g.moveTo(x, 304); g.lineTo(x, 304 - d); x += 3.2 + rnd() * 3; }
        g.stroke();
      }
      circ(452, 293, 9, 0.85); circ(452, 293, 3, 0.85, ink(T, 0.6));
      break;
    }
    case 'office': {
      // rug under the Foreman's desk: an oval with an inner border
      g.beginPath(); g.ellipse(900, 196, 200, 78, 0, 0, TAU); g.fillStyle = rgba(ROOM_WASH.office, night ? 0.08 : 0.25); g.fill(); L(0.45, 1.2); g.stroke();
      g.setLineDash([3, 5]); g.beginPath(); g.ellipse(900, 196, 186, 66, 0, 0, TAU); L(0.35, 1); g.stroke(); g.setLineDash([]);
      // credenzas along the north wall
      for (const [x0, x1] of [[665, 805], [980, 1120]]) { box(x0, 44, x1, 66, 3); for (let x = x0 + 35; x < x1 - 5; x += 35) seg([[x, 47], [x, 63]], 0.45); }
      // ticket and shipping machines where the tubes drop in
      box(642, 106, 694, 148, 6); seg([[652, 140], [684, 140]], 0.6, 1.4); label('Tickets', 668, 162);
      box(1106, 106, 1158, 148, 6); seg([[1116, 140], [1148, 140]], 0.6, 1.4); label('Ship', 1132, 162);
      // coffee cabinet: a box with a cup
      box(1128, 44, 1162, 72, 4); circ(1145, 58, 6, 0.7, null);
      // inbox tray
      box(983, 236, 1047, 272, 5); box(990, 242, 1040, 266, 3, 0.55); label('Inbox', 1015, 226);
      // the intake drop
      circ(900, 62, 14, 0.85); circ(900, 62, 7, 0.6, null);
      // the Foreman's pouf (under him), then the desk: top, modesty line, keyboard, three monitors facing him
      g.setLineDash([5, 4]); circ(900, 124, 27, 0.5, null); g.setLineDash([]);
      box(775, 161, 1025, 224, 14);
      seg([[790, 218], [1010, 218]], 0.35);
      rr(g, 870, 169, 60, 11, 3); L(0.6, 1); g.stroke();
      for (const mx of [830, 900, 970]) { rr(g, mx - 27, 196, 54, 8, 2); g.fillStyle = T.screen; g.fill(); L(0.85, 1.2); g.stroke(); seg([[mx, 204], [mx, 210]], 0.6, 1.2); }
      phone(941, 174);
      plant(g, T, px, 652, 294, 19, rnd); plant(g, T, px, 1150, 296, 18, rnd);
      break;
    }
    case 'antenna': {
      // the dish pad: a ring of anchor bolts and a dashed sweep (the dish itself turns, see scene2d.js)
      circ(1530, 140, 58, 0.75);
      g.setLineDash([3, 5]); circ(1530, 140, 70, 0.35, null); g.setLineDash([]);
      for (let i = 0; i < 8; i++) { const a = (i / 8) * TAU; circ(1530 + Math.cos(a) * 50, 140 + Math.sin(a) * 50, 2.2, 0.6, ink(T, 0.4)); }
      // consoles: a cabinet with a screen and a row of knobs
      for (const x0 of [1324, 1704]) for (const y0 of [112, 216]) {
        box(x0, y0, x0 + 32, y0 + 84, 5);
        rr(g, x0 + 7, y0 + 8, 18, 50, 3); g.fillStyle = T.screen; g.fill(); L(0.6, 1); g.stroke();
        for (let k = 0; k < 3; k++) circ(x0 + 16, y0 + 66 + k * 6, 1.8, 0.6, null);
      }
      // the mast: a lattice square with guy wires
      box(1671, 71, 1685, 85, 1); seg([[1671, 71], [1685, 85]], 0.6); seg([[1685, 71], [1671, 85]], 0.6);
      g.setLineDash([2, 4]); seg([[1678, 78], [1740, 58]], 0.35); seg([[1678, 78], [1632, 58]], 0.35); g.setLineDash([]);
      break;
    }
    case 'lobby': {
      // welcome mat inside the street door (flat)
      g.save(); rr(g, 54, 486, 40, 78, 5); g.clip(); L(0.2, 1); hatch(g, 54, 486, 94, 564, 5, -1); g.stroke(); g.restore();
      rr(g, 54, 486, 40, 78, 5); L(0.45, 1.1); g.stroke();
      // ticket dispenser, time clock, bench, coat rack, two plants
      box(101, 470, 149, 496, 6); seg([[111, 489], [139, 489]], 0.6, 1.4); label('Tickets', 125, 461);
      circ(166, 458, 12, 0.85); seg([[166, 458], [166, 450]], 0.8, 1.3); seg([[166, 458], [172, 461]], 0.8, 1.3);
      box(98, 580, 212, 600, 5); for (let x = 112; x < 200; x += 14) seg([[x, 583], [x, 597]], 0.4);
      circ(72, 448, 10, 0.7); for (let i = 0; i < 4; i++) { const a = i * TAU / 4 + 0.4; seg([[72 + Math.cos(a) * 10, 448 + Math.sin(a) * 10], [72 + Math.cos(a) * 15, 448 + Math.sin(a) * 15]], 0.6, 1.3); }
      plant(g, T, px, 330, 594, 14, rnd); plant(g, T, px, 74, 590, 14, rnd);
      // The Secretary's front desk (sim.js PROPS 'front desk', laid out like scene3d.js buildFrontDesk): the counter with its
      // transaction ledge and nameplate on the door side, a service bell and a succulent on the ledge, and on her side
      // the monitor, the desk phone, a pen cup, the in-tray of order slips and the lamp
      const fd = PROPS.find((q) => q.name === 'front desk');
      if (fd) {
        const fx = Math.sign(FRONT_DESK.face[0] - FRONT_DESK.x), fy = Math.sign(FRONT_DESK.face[1] - FRONT_DESK.y), side = fx !== 0;
        const len = side ? fd.y1 - fd.y0 : fd.x1 - fd.x0, mx = (fd.x0 + fd.x1) / 2, my = (fd.y0 + fd.y1) / 2;
        const at = (u, v) => (side ? [fx < 0 ? fd.x0 + v : fd.x1 - v, my + fx * u] : [mx + fy * u, fy > 0 ? fd.y1 - v : fd.y0 + v]);
        const span = (u0, v0, u1, v1) => { const [ax, ay] = at(u0, v0), [bx, by] = at(u1, v1); return [Math.min(ax, bx), Math.min(ay, by), Math.max(ax, bx), Math.max(ay, by)]; };
        box(fd.x0, fd.y0, fd.x1, fd.y1, 6);
        const [lx0, ly0, lx1, ly1] = span(-len / 2 + 1, 0.5, len / 2 - 1, 7.5);
        rr(g, lx0, ly0, lx1 - lx0, ly1 - ly0, 2.5); L(0.55, 1); g.stroke();
        seg([at(-6, 1.8), at(6, 1.8)], 0.7, 1.6);
        circ(...at(-len / 2 + 8, 3.75), 1.6, 0.7, null); circ(...at(len / 2 - 6, 3.75), 2.2, 0.55, ink(T, 0.18));
        const [sx0, sy0, sx1, sy1] = span(len / 2 - 16, 12.4, len / 2 - 6, 13.6);
        rr(g, sx0, sy0, sx1 - sx0, sy1 - sy0, 0.6); g.fillStyle = T.screen; g.fill(); L(0.8, 1); g.stroke();
        phone(...at(0, 13));
        circ(...at(-6.5, 19), 1.4, 0.6, null);
        const [tx0, ty0, tx1, ty1] = span(-16, 9.8, -10, 17.2);
        rr(g, tx0, ty0, tx1 - tx0, ty1 - ty0, 1); L(0.6, 1); g.stroke(); seg([at(-15, 12), at(-11, 12)], 0.4); seg([at(-15, 14.5), at(-11, 14.5)], 0.4);
        const [ax, ay] = at(-len / 2 + 4, 17); circ(ax, ay, 2.6, 0.6, null); circ(ax, ay, 0.8, 0.7, ink(T, 0.5));
      }
      break;
    }
    case 'pods': {
      // standing desks along the south wall (polish round 2), worked from their north side: top, monitor and stand
      // at the far edge, keyboard at the near edge, the stool tucked under on the worker's side (hidden line)
      DESKS.forEach((d, i) => {
        const P = deskPlan(i), s = P.dir; // s: +1 when the far edge is the south one
        g.setLineDash([3, 3]); rr(g, d.x - 11, s > 0 ? P.near - 6 : P.near - 12, 22, 18, 5); L(0.4, 1); g.stroke(); g.setLineDash([]);
        box(d.x - 36, P.y0, d.x + 36, P.y1, 5);
        rr(g, d.x - 16, s > 0 ? P.far - 9 : P.far + 3, 32, 6, 2); g.fillStyle = T.screen; g.fill(); L(0.8, 1.1); g.stroke();
        seg([[d.x, P.far - s * 9], [d.x, P.far - s * 12]], 0.6);
        rr(g, d.x - 12, s > 0 ? P.far - 21 : P.far + 14, 24, 7, 2); L(0.5, 1); g.stroke();
      });
      // water cooler
      circ(1022, 486, 10, 0.85); circ(1022, 486, 5.5, 0.6, null);
      // a runner along the walkway (flat)
      g.setLineDash([2, 6]); seg([[440, DESK_AISLE_Y], [1020, DESK_AISLE_Y]], 0.25); g.setLineDash([]);
      break;
    }
    case 'switchboard': {
      // patch-cord wall: two panels of jacks with spare cords drooping between them
      for (const x0 of [1126, 1302]) {
        box(x0, 442, x0 + 92, 482, 5);
        for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) circ(x0 + 13 + i * 22, 451 + j * 11, 2.6, 0.6, null);
        for (let i = 0; i < 3; i++) {
          const ax = x0 + 13 + i * 22, bx = ax + 22, ay = 451 + ((i + 1) % 3) * 11;
          g.beginPath(); g.moveTo(ax, ay); g.quadraticCurveTo((ax + bx) / 2, 482 + i * 2, bx, ay + 4); L(0.5, 1.2); g.stroke();
        }
      }
      // stools at each panel's outer end
      circ(1140, 494, 8, 0.7); circ(1380, 494, 8, 0.7);
      // cable tray in the floor (flat, dashed)
      g.setLineDash([6, 5]); seg([[1135, 600], [1385, 600]], 0.35); seg([[1135, 594], [1385, 594]], 0.35); g.setLineDash([]);
      break;
    }
    case 'dock': {
      // loading zone hatch by the roller door (flat)
      g.save(); g.beginPath(); g.rect(1694, 440, 52, 166); g.clip(); L(0.18, 1); hatch(g, 1694, 440, 1746, 606, 9); g.stroke(); g.restore();
      // chute, roller conveyor to the door, crates
      box(1590, 450, 1634, 490, 6); seg([[1596, 456], [1628, 484]], 0.5); seg([[1628, 456], [1596, 484]], 0.5);
      box(1616, 526, 1748, 552, 4);
      for (let x = 1624; x < 1744; x += 9) seg([[x, 529], [x, 549]], 0.55);
      crate(1498, 564, 1532, 598); crate(1568, 579, 1592, 603); crate(1491, 442, 1515, 466); crate(1491, 474, 1515, 498); crate(1491, 506, 1515, 530);
      label('Roller door', 1700, 616, 12);
      break;
    }
    case 'planning': {
      // two cork boards along the north wall (the results on them are live)
      for (const x0 of [70, 308]) {
        box(x0, 734, x0 + 162, 794, 5);
        g.fillStyle = ink(T, 0.18);
        for (let i = 0; i < 60; i++) g.fillRect(x0 + 6 + rnd() * 150, 740 + rnd() * 48, 1.5, 1.5);
      }
      // lab bench: a rack of flasks down the middle, a laptop at each end, a microscope
      box(203, 906, 337, 986, 6);
      seg([[211, 946], [329, 946]], 0.35);
      for (let i = 0; i < 5; i++) { circ(240 + i * 15, 936, 5, 0.75, ink(T, 0.12 + (i % 2) * 0.14)); circ(240 + i * 15, 936, 1.8, 0.6); }
      for (const [x, r0] of [[224, -0.12], [312, 0.1]]) {
        g.save(); g.translate(x, 966); g.rotate(r0); rr(g, -11, -8, 22, 16, 2); L(0.7, 1.1); g.stroke(); line(g, [[-11, -2], [11, -2]]); L(0.45, 0.9); g.stroke(); g.restore();
      }
      circ(268, 966, 7, 0.75); circ(268, 966, 3, 0.7, ink(T, 0.4)); line(g, [[268, 959], [268, 953]]); L(0.75, 1.6); g.stroke();
      // whiteboard on the east wall with its marker tray
      rr(g, 478, 852, 9, 78, 2); g.fillStyle = T.sheet0; g.fill(); L(0.85, 1.3); g.stroke();
      seg([[474, 860], [474, 922]], 0.5);
      break;
    }
    case 'workbench': {
      // two conveyors with rollers and end drums, robot arms reaching over them, benches with a vise, a crate
      for (const x0 of [650, 950]) {
        box(x0, 772, x0 + 200, 806, 12);
        L(0.5, 1); g.beginPath(); for (let x = x0 + 16; x < x0 + 186; x += 10) { g.moveTo(x, 776); g.lineTo(x, 802); } g.stroke();
        circ(x0 + 12, 789, 8, 0.7, null); circ(x0 + 188, 789, 8, 0.7, null);
      }
      for (const ax of [750, 1050]) {
        circ(ax, 750, 11, 0.9);
        circ(ax, 750, 4, 0.7, ink(T, 0.5));
        seg([[ax, 750], [ax + 18, 772], [ax + 26, 786]], 0.85, 3);
        circ(ax + 26, 788, 4, 0.8);
      }
      for (const x0 of [702, 1002]) {
        box(x0, 906, x0 + 96, 930, 4);
        rr(g, x0 + 10, 910, 18, 12, 2); L(0.6, 1); g.stroke();
        circ(x0 + 64, 918, 5, 0.55, null); seg([[x0 + 74, 912], [x0 + 88, 924]], 0.55, 1.3);
      }
      crate(870, 982, 930, 1000);
      g.setLineDash([10, 8]); seg([[640, 822], [1160, 822]], 0.3); g.setLineDash([]);
      break;
    }
    case 'engine': {
      // the boiler: a long drum with a round firebox end, three gauges, pipe runs to the racks
      g.save(); rr(g, 1328, 736, 166, 64, 32); g.clip(); L(0.16, 1); hatch(g, 1328, 736, 1494, 800, 7, -1); g.stroke(); g.restore();
      box(1332, 740, 1490, 796, 28);
      circ(1366, 768, 22, 0.9); circ(1366, 768, 12, 0.6, null);
      for (let i = 0; i < 3; i++) { const gx = 1414 + i * 24; circ(gx, 756, 6, 0.8); seg([[gx, 756], [gx + 3.5, 752]], 0.8, 1.2); }
      seg([[1408, 782], [1484, 782]], 0.5);
      for (const yy of [750, 760]) { line(g, [[1490, yy], [1560, yy], [1560, yy - 6]]); L(0.6, 1.2); g.stroke(); }
      line(g, [[1490, 788], [1530, 788], [1530, 812], [1700, 812], [1700, 800]]); g.setLineDash([6, 4]); L(0.45, 1.2); g.stroke(); g.setLineDash([]);
      // three server racks: units as lines (the LEDs are live)
      for (const x0 of [1572, 1628, 1684]) {
        box(x0, 736, x0 + 46, 800, 3);
        L(0.4, 1); g.beginPath(); for (let y = 742; y < 796; y += 6.5) { g.moveTo(x0 + 4, y); g.lineTo(x0 + 42, y); } g.stroke();
      }
      // two terminals for the front row
      for (const x0 of [1389, 1609]) { box(x0, 916, x0 + 62, 942, 5); rr(g, x0 + 5, 920, 52, 18, 3); g.fillStyle = T.screen; g.fill(); L(0.6, 1); g.stroke(); }
      // safety line round the boiler (flat)
      g.setLineDash([3, 5]); rr(g, 1322, 730, 178, 92, 36); L(0.3, 1); g.stroke(); g.setLineDash([]);
      break;
    }
    default: break;
  }
}

function rug(g, T, px, x, y, w, h, rad) {
  rr(g, x, y, w, h, rad); g.fillStyle = ink(T, 0.035); g.fill();
  g.strokeStyle = ink(T, 0.42); g.lineWidth = hw(px, 1.1); g.stroke();
  g.setLineDash([3, 5]); rr(g, x + 8, y + 8, w - 16, h - 16, rad - 6); g.strokeStyle = ink(T, 0.3); g.stroke(); g.setLineDash([]);
  g.beginPath();
  for (let yy = y + rad; yy < y + h - rad; yy += 6) { g.moveTo(x, yy); g.lineTo(x - 6, yy); g.moveTo(x + w, yy); g.lineTo(x + w + 6, yy); }
  g.strokeStyle = ink(T, 0.35); g.stroke();
}

// A plant seen from above: a hand-drawn rosette of pointed leaves round a pot.
function plant(g, T, px, x, y, rad, rnd) {
  const n = 8, rot = rnd() * TAU;
  g.lineWidth = hw(px, 1.1); g.lineJoin = 'round';
  for (let i = 0; i < n; i++) {
    const a = rot + (i / n) * TAU + (rnd() - 0.5) * 0.25, l = rad * (0.8 + rnd() * 0.3), wdt = rad * 0.32;
    const ex = x + Math.cos(a) * l, ey = y + Math.sin(a) * l;
    const nx = -Math.sin(a) * wdt, ny = Math.cos(a) * wdt;
    const mx = x + Math.cos(a) * l * 0.5, my = y + Math.sin(a) * l * 0.5;
    g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(mx + nx, my + ny, ex, ey); g.quadraticCurveTo(mx - nx, my - ny, x, y);
    g.fillStyle = rgba(T.grass, T.name === 'night' ? 0.16 : 0.18); g.fill();
    g.strokeStyle = ink(T, 0.7); g.stroke();
    g.beginPath(); g.moveTo(x + Math.cos(a) * rad * 0.3, y + Math.sin(a) * rad * 0.3); g.lineTo(x + Math.cos(a) * l * 0.8, y + Math.sin(a) * l * 0.8); g.strokeStyle = ink(T, 0.35); g.stroke();
  }
  g.beginPath(); g.arc(x, y, rad * 0.3, 0, TAU); g.fillStyle = T.sheet1; g.fill(); g.strokeStyle = ink(T, 0.8); g.stroke();
}

// ---------- title block ----------
// A bordered title block like a real sheet: wordmark (the only serif), building and sheet, scale bar, compass rose,
// date. (x, y) is its top-left corner; returns its rectangle.
export const TITLE_BLOCK = { w: 820, h: 168 };
export function drawTitleBlock(g, T, px, x, y, o) {
  const { w, h } = TITLE_BLOCK;
  g.fillStyle = T.plate; g.fillRect(x, y, w, h);
  g.strokeStyle = ink(T, 0.9); g.lineWidth = hw(px, 2.2); g.strokeRect(x, y, w, h);
  g.lineWidth = hw(px, 1); g.strokeStyle = ink(T, 0.45); g.strokeRect(x + 6, y + 6, w - 12, h - 12);
  const c1 = x + 340, c2 = c1 + 230, c3 = c2 + 110;
  g.strokeStyle = ink(T, 0.45);
  for (const cx of [c1, c2, c3]) { line(g, [[cx, y + 6], [cx, y + h - 6]]); g.stroke(); }
  g.textBaseline = 'alphabetic'; g.textAlign = 'left';
  // wordmark and what this sheet is
  g.font = '600 42px ' + SERIF; g.fillStyle = ink(T, 0.96); g.fillText('Lotlworks', x + 24, y + 64);
  g.font = '600 18px ' + FONT; g.fillStyle = ink(T, 0.85); g.fillText(o.title || '', x + 24, y + 102, 300); // the longest building name is squeezed into its column
  g.font = '500 15px ' + FONT; g.fillStyle = ink(T, 0.58); g.fillText(o.subtitle || '', x + 24, y + 128);
  g.fillText(o.note || '', x + 24, y + 150);
  // scale bar
  const sx = c1 + 26, sy = y + 92, unit = o.unit || 100, segs = 2;
  g.font = '600 13px ' + FONT; g.fillStyle = ink(T, 0.58); g.fillText('Scale', c1 + 24, y + 34);
  for (let i = 0; i < segs * 2; i++) { g.fillStyle = i % 2 ? T.plate : ink(T, 0.85); g.fillRect(sx + (i * unit) / 2, sy, unit / 2, 8); }
  g.strokeStyle = ink(T, 0.85); g.lineWidth = hw(px, 1.2); g.strokeRect(sx, sy, segs * unit, 8);
  g.font = '500 14px ' + FONT; g.fillStyle = ink(T, 0.75); g.textAlign = 'center';
  for (let i = 0; i <= segs; i++) tabText(g, i === segs ? `${i * (o.unitM || 1)} m` : String(i * (o.unitM || 1)), sx + i * unit, sy - 10, 'center');
  g.fillStyle = ink(T, 0.58); g.fillText(o.scale || '1:100', sx + unit, sy + 36);
  // compass rose
  compass(g, T, px, (c2 + c3) / 2, y + h / 2 + 8, 40);
  // sheet number and date
  g.textAlign = 'left';
  g.font = '600 13px ' + FONT; g.fillStyle = ink(T, 0.58); g.fillText('Sheet', c3 + 22, y + 34);
  g.font = '600 38px ' + FONT; g.fillStyle = ink(T, 0.95); tabText(g, o.sheet || 'A-01', c3 + 20, y + 80);
  g.font = '500 15px ' + FONT; g.fillStyle = ink(T, 0.62); g.fillText(o.date || '', c3 + 22, y + 116);
  g.fillText('By the crew', c3 + 22, y + 140);
  return [x, y, x + w, y + h];
}
// North arrow drawn as a compass rose: eight points, the north one filled.
export function compass(g, T, px, cx, cy, R) {
  g.strokeStyle = ink(T, 0.5); g.lineWidth = hw(px, 1);
  g.beginPath(); g.arc(cx, cy, R * 0.78, 0, TAU); g.stroke();
  g.beginPath(); g.arc(cx, cy, R * 0.7, 0, TAU); g.stroke();
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU - Math.PI / 2, major = i % 2 === 0, len = major ? R : R * 0.55, wdt = major ? R * 0.16 : R * 0.1;
    const tx = cx + Math.cos(a) * len, ty = cy + Math.sin(a) * len;
    const lx = cx + Math.cos(a + Math.PI / 2) * wdt, ly = cy + Math.sin(a + Math.PI / 2) * wdt;
    const rx = cx + Math.cos(a - Math.PI / 2) * wdt, ry = cy + Math.sin(a - Math.PI / 2) * wdt;
    g.beginPath(); g.moveTo(tx, ty); g.lineTo(lx, ly); g.lineTo(cx, cy); g.closePath();
    g.fillStyle = i === 0 ? ink(T, 0.95) : T.plate; g.fill(); g.strokeStyle = ink(T, 0.8); g.stroke();
    g.beginPath(); g.moveTo(tx, ty); g.lineTo(rx, ry); g.lineTo(cx, cy); g.closePath();
    g.fillStyle = i === 0 ? ink(T, 0.55) : ink(T, major ? 0.55 : 0.3); g.fill(); g.stroke();
  }
  g.font = '700 15px ' + FONT; g.fillStyle = ink(T, 0.95); g.textAlign = 'center'; g.textBaseline = 'alphabetic';
  g.fillText('N', cx, cy - R - 6);
}

// ---------- crew tokens ----------
// A top-down axolotl facing +x, centred on (0, 0), in token units (about 1 floor px at sprite scale 1): head 37 wide
// across the gill crown's base, three rounded gill stalks a side, a pear body, four legs and a tail fin. o.outline is
// the ink every shape is outlined in. Fits inside a radius of 33.
// o.sway and o.wig (the tail's and the gills' angle) are given by whoever keeps finished pictures of a standing token
// (standPose, scene2d.js tokenBitmap); such a picture also leaves out the busy paws (o.paws false), drawn by drawPaw().
export function drawAxoToken(g, o) {
  const M = o.morph, t = o.t || 0, ph = o.phase || 0;
  const step = o.walking ? Math.sin(ph) : 0;
  const sway = o.sway ?? Math.sin(t * 3 + ph) * (o.walking ? 0.3 : 0.12);
  const wig = o.wig ?? Math.sin(t * 4 + ph) * 0.09;
  const OL = o.outline || '#efe9f6', ow = 1.4;
  g.lineJoin = 'round'; g.lineCap = 'round';
  const legC = hexMix(M.body, '#000000', 0.14), gillTip = hexMix(M.gill, '#ffffff', 0.22);
  for (let pass = 0; pass < 2; pass++) {
    const paint = (fill) => { if (pass === 0) { g.strokeStyle = OL; g.lineWidth = ow * 2; g.stroke(); } else { g.fillStyle = fill; g.fill(); } };
    // tail with a fin
    g.save(); g.translate(-12, 0); g.rotate(sway);
    g.beginPath(); g.moveTo(3, -6.5); g.bezierCurveTo(-6, -8.5, -14, -4.5, -19.5, -0.8); g.quadraticCurveTo(-21, 0, -19.5, 0.8); g.bezierCurveTo(-14, 4.5, -6, 8.5, 3, 6.5); g.closePath();
    paint(M.body);
    if (pass) { g.strokeStyle = rgba(M.gill, 0.5); g.lineWidth = 1.1; g.beginPath(); g.moveTo(1, 0); g.lineTo(-17, 0); g.stroke(); }
    g.restore();
    // legs
    for (const [lx, side, k] of [[6, -1, 1], [6, 1, -1], [-11, -1, -1], [-11, 1, 1]]) {
      g.beginPath(); g.ellipse(lx + step * k * 2.2, side * 11.5, 3.8, 2.9, side * 0.55, 0, TAU); paint(legC);
    }
    // body: a pear, wider toward the head
    g.beginPath(); g.moveTo(9, -10.5); g.bezierCurveTo(1, -12.5, -11, -10, -14, -3); g.quadraticCurveTo(-15.5, 0, -14, 3); g.bezierCurveTo(-11, 10, 1, 12.5, 9, 10.5); g.closePath();
    paint(M.body);
    // gills: three rounded stalks a side from the back corners of the head
    for (const side of [-1, 1]) for (let i = 0; i < 3; i++) {
      const a = side * (1.3 + i * 0.4 + wig * side), len = [10, 11, 9][i];
      const bx = 8 - i * 3.6, by = side * (14.5 - i * 1.3);
      const ex = bx + Math.cos(a) * len, ey = by + Math.sin(a) * len;
      g.beginPath(); g.moveTo(bx, by); g.lineTo(ex, ey);
      if (pass === 0) { g.strokeStyle = OL; g.lineWidth = 4.4 + ow * 2; g.stroke(); g.beginPath(); g.arc(ex, ey, 2.9 + ow, 0, TAU); g.fillStyle = OL; g.fill(); }
      else { g.strokeStyle = M.gill; g.lineWidth = 4.4; g.stroke(); g.beginPath(); g.arc(ex, ey, 2.9, 0, TAU); g.fillStyle = gillTip; g.fill(); }
    }
    // head
    g.beginPath(); g.ellipse(11, 0, 12.5, 18.5, 0, 0, TAU); paint(M.body);
  }
  // overalls on the back, a soft light on the head
  g.save(); g.beginPath(); g.moveTo(9, -10.5); g.bezierCurveTo(1, -12.5, -11, -10, -14, -3); g.quadraticCurveTo(-15.5, 0, -14, 3); g.bezierCurveTo(-11, 10, 1, 12.5, 9, 10.5); g.closePath(); g.clip();
  g.fillStyle = o.vest || M.ui; g.fillRect(-16, -13, 17, 26);
  g.strokeStyle = 'rgba(255,255,255,0.45)'; g.lineWidth = 1; g.beginPath(); g.moveTo(1, -7); g.lineTo(-6, -7); g.moveTo(1, 7); g.lineTo(-6, 7); g.stroke();
  g.restore();
  g.fillStyle = 'rgba(255,255,255,0.22)'; g.beginPath(); g.ellipse(8, -5, 6, 7.5, -0.2, 0, TAU); g.fill();
  // eyes at the front corners, a smile at the snout, blush
  const shut = o.blink < 0 || o.think;
  for (const side of [-1, 1]) {
    if (shut) { g.strokeStyle = '#1d1b26'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(18.5, side * 12 - 2.6); g.lineTo(18.5, side * 12 + 2.6); g.stroke(); continue; }
    g.fillStyle = '#1d1b26'; g.beginPath(); g.ellipse(18.5, side * 12, 2.7, 3.1, 0, 0, TAU); g.fill();
    g.fillStyle = '#ffffff'; g.beginPath(); g.arc(19.4, side * 12 - 1.1, 1, 0, TAU); g.fill();
    g.fillStyle = 'rgba(255,120,150,0.4)'; g.beginPath(); g.ellipse(15.5, side * 16, 2.4, 1.6, 0, 0, TAU); g.fill();
  }
  g.strokeStyle = o.oops ? '#c0392b' : hexMix(M.body, '#000000', 0.42); g.lineWidth = 1;
  g.beginPath(); if (o.oops) g.arc(25.5, 0, 3.4, 2.3, 3.98); else g.arc(19.5, 0, 3.6, -0.85, 0.85); g.stroke();
  hatTop(g, o.hat, t, OL);
  if (o.working && o.paws !== false) for (const s of [-1, 1]) drawPaw(g, o, pawX(t, s), s * 8); // busy paws at the front
}
export const pawX = (t, s) => 24 + Math.sin(t * 14) * 1.3 * s;
export function drawPaw(g, o, x, y) {
  g.fillStyle = hexMix(o.morph.body, '#000000', 0.14); g.strokeStyle = o.outline || '#efe9f6'; g.lineWidth = 1;
  g.beginPath(); g.arc(x, y, 2.6, 0, TAU); g.fill(); g.stroke();
}
// A standing token only sways its tail (0.12 rad, 21 units long) and its gills (0.09 rad, 11 units). In steps of half a
// CSS pixel at the tip (px: CSS pixels per token unit) that is a handful of poses, each of them drawn once and kept.
export function standPose(t, ph, px) {
  const a = 0.5 / (21 * px), b = 0.5 / (11 * px);
  const i = Math.round(Math.sin(t * 3 + ph) * 0.12 / a), j = Math.round(Math.sin(t * 4 + ph) * 0.09 / b);
  return { id: i + ',' + j, sway: i * a, wig: j * b };
}

// Hats seen from above, centred on the crown of the head (9, 0).
function hatTop(g, hat, t, OL) {
  g.save(); g.translate(7.5, 0); g.scale(0.74, 0.74); g.translate(-9, 0);
  hatShape(g, hat, t, OL);
  g.restore();
}
function hatShape(g, hat, t, OL) {
  const c = (x, y, r, fill, stroke = OL, lw = 1) => { g.beginPath(); g.arc(x, y, r, 0, TAU); if (fill) { g.fillStyle = fill; g.fill(); } if (stroke) { g.strokeStyle = stroke; g.lineWidth = lw; g.stroke(); } };
  g.lineCap = 'round';
  switch (hat) {
    case 'hardhat':
      g.beginPath(); g.ellipse(10, 0, 13.5, 12.5, 0, 0, TAU); g.fillStyle = '#d9a536'; g.fill(); g.strokeStyle = OL; g.lineWidth = 1; g.stroke();
      c(9, 0, 10, '#f2c14e'); g.strokeStyle = '#c9952a'; g.lineWidth = 2.6; g.beginPath(); g.moveTo(0, 0); g.lineTo(19, 0); g.stroke(); break;
    case 'explorer':
      c(9, 0, 15, '#86a868'); c(9, 0, 9, '#9bbf7a'); c(19, 0, 2.6, '#fff1b0', null); break;
    case 'beret':
      c(8, -2, 12, '#d96c6c'); c(8, -2, 1.8, '#a84a4b', null); break;
    case 'antenna':
      c(9, 0, 7.5, '#c7cbe0'); c(9, 0, 3.2, Math.sin(t * 6) > 0 ? '#b59cff' : '#e9ddff', null); break;
    case 'beanie':
      c(9, 0, 11.5, '#e46a6a'); g.strokeStyle = 'rgba(255,255,255,0.35)'; g.lineWidth = 1; for (let i = 0; i < 6; i++) { const a = i * TAU / 6; g.beginPath(); g.moveTo(9 + Math.cos(a) * 4, Math.sin(a) * 4); g.lineTo(9 + Math.cos(a) * 11, Math.sin(a) * 11); g.stroke(); }
      c(9, 0, 4.2, '#f3efe6'); break;
    case 'cap':
      g.beginPath(); g.ellipse(22, 0, 7.5, 10, 0, -Math.PI / 2, Math.PI / 2); g.closePath(); g.fillStyle = '#3f6fcf'; g.fill(); g.strokeStyle = OL; g.lineWidth = 1; g.stroke();
      c(9, 0, 11, '#5b8def'); c(9, 0, 1.8, '#3f6fcf', null); break;
    case 'tophat':
      c(9, 0, 13.5, '#2b2d3a'); c(9, 0, 8.6, '#3d4052', '#d9b25f', 2); break;
    case 'chef':
      for (let i = 0; i < 5; i++) { const a = i * TAU / 5 + 0.3; c(9 + Math.cos(a) * 6, Math.sin(a) * 6, 6, '#ffffff', 'rgba(60,60,80,0.45)'); }
      c(9, 0, 6.5, '#ffffff', null); break;
    case 'visor':
      g.strokeStyle = '#7fd6a0'; g.lineWidth = 3; g.beginPath(); g.arc(11, 0, 15, -2.2, 2.2, true); g.stroke();
      g.beginPath(); g.ellipse(24, 0, 6, 11, 0, -Math.PI / 2, Math.PI / 2); g.closePath(); g.fillStyle = '#5fb985'; g.fill(); g.strokeStyle = OL; g.lineWidth = 1; g.stroke(); break;
    case 'bucket':
      c(9, 0, 14.5, '#7aa5c8'); c(9, 0, 9.5, '#8fb8d8', '#f4f1ea', 1.6); break;
    case 'flower':
      g.strokeStyle = '#6cae78'; g.lineWidth = 2.2; g.beginPath(); g.arc(11, 0, 15.5, 1.9, 4.4); g.stroke();
      for (const [a, col] of [[2.3, '#ff9fb8'], [Math.PI, '#ffd27a'], [3.98, '#b59cff']]) {
        const fx = 11 + Math.cos(a) * 15.5, fy = Math.sin(a) * 15.5;
        for (let i = 0; i < 5; i++) c(fx + Math.cos(i * 1.257) * 2.6, fy + Math.sin(i * 1.257) * 2.6, 2.3, col, null);
        c(fx, fy, 1.6, '#fff6d8', null);
      }
      break;
    case 'tiara': // The Secretary's: a silver arc over the front of the head, pearl points, a rose stone (never gold)
      g.strokeStyle = OL; g.lineWidth = 3.6; g.beginPath(); g.arc(9, 0, 12, -1.15, 1.15); g.stroke();
      g.strokeStyle = '#dfe3ee'; g.lineWidth = 2.2; g.beginPath(); g.arc(9, 0, 12, -1.15, 1.15); g.stroke();
      for (const a of [-1, -0.5, 0.5, 1]) c(9 + Math.cos(a) * 12.5, Math.sin(a) * 12.5, 1.7, '#f7f2fb');
      c(9 + 12.8, 0, 2.4, '#ff8fb0');
      break;
    case 'party':
      c(9, 0, 8.5, '#ff8fb8'); g.strokeStyle = '#fff1b0'; g.lineWidth = 1.6; g.beginPath(); g.arc(9, 0, 5.5, 0.4, 2.6); g.stroke(); g.beginPath(); g.arc(9, 0, 5.5, 3.6, 5.6); g.stroke();
      c(9, 0, 3.4, '#ffd27a'); break;
    case 'pirate': { // a cocked hat: three corners (left, right, back), a cream edge, the skull on its front fold
      g.beginPath();
      for (let i = 0; i < 3; i++) {
        const a = Math.PI / 3 + (i * TAU) / 3, b = a + TAU / 6, d = a + TAU / 3;
        if (!i) g.moveTo(8 + Math.cos(a) * 16, Math.sin(a) * 16);
        g.quadraticCurveTo(8 + Math.cos(b) * 15.5, Math.sin(b) * 15.5, 8 + Math.cos(d) * 16, Math.sin(d) * 16);
      }
      g.closePath(); g.lineJoin = 'round'; g.fillStyle = '#33344a'; g.fill();
      g.strokeStyle = OL; g.lineWidth = 3.6; g.stroke(); g.strokeStyle = '#f3e6cc'; g.lineWidth = 2; g.stroke();
      c(5, 0, 6.2, '#4a4c68', null);
      g.strokeStyle = '#fbf3e2'; g.lineWidth = 1.7; g.beginPath(); for (const s of [-1, 1]) { g.moveTo(17.2, s * 5.6); g.lineTo(12.4, s * -5.6); } g.stroke();
      c(15, 0, 3.7, '#fbf3e2', null); c(15.4, -1.5, 1, '#262738', null); c(15.4, 1.5, 1, '#262738', null);
      break;
    }
    case 'crown': {
      g.beginPath();
      for (let i = 0; i < 10; i++) { const a = (i / 10) * TAU, rad = i % 2 ? 9 : 14; g.lineTo(9 + Math.cos(a) * rad, Math.sin(a) * rad); }
      g.closePath(); g.fillStyle = '#e2bd6a'; g.fill(); g.strokeStyle = '#8f6c1f'; g.lineWidth = 1.2; g.stroke();
      c(9, 0, 6.8, '#7b2d3f', '#b8902f', 1.2);
      for (let i = 0; i < 5; i++) { const a = (i / 5) * TAU; c(9 + Math.cos(a) * 14, Math.sin(a) * 14, 1.9, '#fff3d2', null); }
      break;
    }
    default: break;
  }
}

// ---------- site plan (block view) ----------
// The block in metres, the way the 3D block view lays it out (LOTS, parks, ring road, cross street, river in
// scene3d.js and city.js; copied here because those modules pull in three.js).
const LOT_HALF = { x: 9.35, z: 5.65 };
export const SITE = (() => {
  const lots = [{ x: -11.5, z: 0 }, { x: 11.5, z: -7.8 }, { x: 11.5, z: 7.8 }];
  const B = { x0: lots[0].x - LOT_HALF.x - 0.7, x1: lots[1].x + LOT_HALF.x + 2.2, z0: lots[1].z - LOT_HALF.z - 0.7, z1: lots[2].z + LOT_HALF.z + 0.7 };
  const reach = (8 + 2.4 * 2.4 * 160) * 0.01 + 1.9 - 0.35;
  const ring = { x0: B.x0 - 1.55, x1: B.x1 + reach + 0.7, z0: B.z0 - 1.55, z1: B.z1 + 1.55 };
  const RW = 0.85, WALK = 0.6;
  const river = { near: ring.z0 - RW - 0.95, far: ring.z0 - RW - 0.95 - 5.6 }; // as wide as in city.js
  const parks = [-1, 1].map((s) => ({ x0: lots[0].x - LOT_HALF.x, x1: lots[0].x + LOT_HALF.x, z0: s < 0 ? B.z0 : lots[0].z + LOT_HALF.z + 1.1, z1: s < 0 ? lots[0].z - LOT_HALF.z - 1.1 : B.z1 }));
  const shell = { w: W * 0.01 + 0.16, d: H * 0.01 + 0.16 };
  const bounds = { x0: ring.x0 - RW - WALK - 1.2, x1: ring.x1 + RW + WALK + 1.2, z0: river.far - 1.4, z1: ring.z1 + RW + WALK + 1.6 };
  return { lots, B, ring, RW, WALK, river, parks, shell, bounds };
})();
// Where a floor point (floor px) of building i lands on the site plan, in metres.
export function siteXY(i, x, y) { const l = SITE.lots[i]; return [l.x + (x - W / 2) * 0.01, l.z + (y - H / 2) * 0.01]; }

// The harborer from above on the bow deck, facing the quay, in his red coat and hat; [x, z] is what drawHarbor() gave.
export function drawHarborer(g, T, [x, z], { morph, hat }) {
  g.save(); g.translate(x + (HARBORER.x - 0.4) * SHIP.scale, z); g.rotate(Math.PI / 2); g.scale(0.027, 0.027);
  drawAxoToken(g, { morph: MORPHS[morph] || MORPHS.sky, hat, vest: '#b23a48', outline: T.outline });
  g.restore();
}

// The whole site plan in metres (the caller sets the transform). px is one device pixel in metres.
export function drawSitePlan(g, T, px) {
  const { ring, RW, WALK, river, parks, lots, shell, bounds } = SITE;
  const rnd = mulberry(4242);
  const L = (a, w = 0.06) => { g.strokeStyle = ink(T, a); g.lineWidth = hw(px, w); };
  g.lineCap = 'round'; g.lineJoin = 'round';
  // river: water lines between two quay walls, a bridge on the west
  g.fillStyle = rgba(T.water, T.name === 'night' ? 0.14 : 0.16); g.fillRect(bounds.x0, river.far, bounds.x1 - bounds.x0, river.near - river.far);
  L(0.3, 0.04); g.beginPath();
  for (let z = river.far + 0.6; z < river.near - 0.3; z += 0.7) {
    for (let x = bounds.x0 + rnd() * 3; x < bounds.x1; x += 3 + rnd() * 3) { const l = 1 + rnd() * 1.6; g.moveTo(x, z); g.quadraticCurveTo(x + l / 2, z - 0.18, x + l, z); }
  }
  g.stroke();
  for (const z of [river.near, river.far]) { L(0.85, 0.1); line(g, [[bounds.x0, z], [bounds.x1, z]]); g.stroke(); L(0.4, 0.05); line(g, [[bounds.x0, z + (z === river.near ? 0.35 : -0.35)], [bounds.x1, z + (z === river.near ? 0.35 : -0.35)]]); g.stroke(); }
  const bx = ring.x0;
  g.fillStyle = T.sheet1; g.fillRect(bx - RW - WALK, river.far - 0.4, 2 * (RW + WALK), river.near - river.far + 0.8);
  L(0.85, 0.08); for (const s of [-1, 1]) { line(g, [[bx + s * (RW + WALK), river.far - 0.6], [bx + s * (RW + WALK), river.near + 0.6]]); g.stroke(); }
  L(0.4, 0.04); for (const s of [-1, 1]) { line(g, [[bx + s * RW, river.far - 0.4], [bx + s * RW, river.near + 0.4]]); g.stroke(); }
  g.font = `italic 500 ${0.9}px ` + FONT; g.fillStyle = ink(T, 0.5); g.textAlign = 'left'; g.textBaseline = 'middle';
  g.fillText('River', bx + 4, (river.near + river.far) / 2);
  // ring road: outer and inner kerb, a dashed centre line, sidewalks beyond
  const road = (x0, z0, x1, z1, rad) => { rr(g, x0, z0, x1 - x0, z1 - z0, rad); };
  g.beginPath(); rrPath(g, ring.x0 - RW, ring.z0 - RW, ring.x1 - ring.x0 + 2 * RW, ring.z1 - ring.z0 + 2 * RW, 2.2); rrPath(g, ring.x0 + RW, ring.z0 + RW, ring.x1 - ring.x0 - 2 * RW, ring.z1 - ring.z0 - 2 * RW, 0.8);
  g.fillStyle = ink(T, 0.06); g.fill('evenodd');
  L(0.8, 0.08); road(ring.x0 - RW, ring.z0 - RW, ring.x1 + RW, ring.z1 + RW, 2.2); g.stroke();
  road(ring.x0 + RW, ring.z0 + RW, ring.x1 - RW, ring.z1 - RW, 0.8); g.stroke();
  L(0.35, 0.05); road(ring.x0 - RW - WALK, ring.z0 - RW - WALK, ring.x1 + RW + WALK, ring.z1 + RW + WALK, 2.8); g.stroke();
  g.setLineDash([0.9, 0.9]); L(0.4, 0.05); road(ring.x0, ring.z0, ring.x1, ring.z1, 1.5); g.stroke(); g.setLineDash([]);
  // cross street between building 1 and the other two
  g.fillStyle = ink(T, 0.06); g.fillRect(-RW, ring.z0 + RW, 2 * RW, ring.z1 - ring.z0 - 2 * RW);
  L(0.8, 0.08); for (const s of [-1, 1]) { line(g, [[s * RW, ring.z0 + RW], [s * RW, ring.z1 - RW]]); g.stroke(); }
  g.setLineDash([0.9, 0.9]); L(0.4, 0.05); line(g, [[0, ring.z0 + RW + 0.5], [0, ring.z1 - RW - 0.5]]); g.stroke(); g.setLineDash([]);
  // truck lanes east from every dock
  for (const l of lots) {
    const z = l.z + 0.03, xa = l.x + LOT_HALF.x - 0.35, xb = ring.x1 - RW;
    g.fillStyle = ink(T, 0.045); g.fillRect(xa, z - 0.62, xb - xa, 1.24);
    L(0.5, 0.05); for (const s of [-1, 1]) { line(g, [[xa, z + s * 0.62], [xb, z + s * 0.62]]); g.stroke(); }
  }
  // zebra crossings at the ring corners
  L(0.35, 0.18);
  for (const [x, z, dir] of [[ring.x0 + 3, ring.z0, 0], [ring.x0 + 3, ring.z1, 0], [ring.x1 - 3, ring.z0, 0], [ring.x1 - 3, ring.z1, 0], [0, ring.z0 + 2.4, 1], [0, ring.z1 - 2.4, 1]]) {
    g.beginPath();
    for (let k = -0.6; k <= 0.61; k += 0.3) { if (dir) { g.moveTo(-RW + 0.1, z + k); g.lineTo(RW - 0.1, z + k); } else { g.moveTo(x + k, z - RW + 0.1); g.lineTo(x + k, z + RW - 0.1); } }
    g.stroke();
  }
  // parks: a soft lawn, a curving path, trees and benches
  for (const p of parks) {
    g.fillStyle = rgba(T.grass, T.name === 'night' ? 0.1 : 0.14); rr(g, p.x0, p.z0, p.x1 - p.x0, p.z1 - p.z0, 0.8); g.fill();
    L(0.45, 0.05); rr(g, p.x0, p.z0, p.x1 - p.x0, p.z1 - p.z0, 0.8); g.stroke();
    g.fillStyle = ink(T, 0.16); for (let i = 0; i < 260; i++) g.fillRect(p.x0 + rnd() * (p.x1 - p.x0), p.z0 + rnd() * (p.z1 - p.z0), 0.07, 0.07);
    const zc = (p.z0 + p.z1) / 2;
    L(0.45, 0.05); g.setLineDash([0.4, 0.3]);
    g.beginPath(); g.moveTo(p.x0, zc + 0.8); g.bezierCurveTo(p.x0 + 6, zc - 2.4, p.x1 - 6, zc + 2.4, p.x1, zc - 0.6); g.stroke(); g.setLineDash([]);
    for (let i = 0; i < 9; i++) {
      const x = p.x0 + 1.4 + rnd() * (p.x1 - p.x0 - 2.8), z = p.z0 + 1.1 + rnd() * (p.z1 - p.z0 - 2.2);
      if (Math.abs(z - zc) < 1.2) continue;
      tree(g, T, px, x, z, 0.8 + rnd() * 0.5, rnd);
    }
    for (const bx2 of [p.x0 + 5, p.x1 - 6]) { rr(g, bx2, zc + 1.4, 1.6, 0.45, 0.1); g.fillStyle = T.sheet1; g.fill(); L(0.7, 0.05); g.stroke(); }
  }
  // street trees along the cross street, a loading yard by each dock
  for (let z = ring.z0 + 2.2; z < ring.z1 - 1.5; z += 2.6) { if (Math.abs(z) < 1.4) continue; for (const x of [-RW - 0.75, RW + 0.75]) tree(g, T, px, x, z, 0.5, rnd); }
  for (const l of lots.slice(1)) { // building 1's lane crosses the cross street: no yard there
    const x0 = l.x + shell.w / 2 + 2.4, z = l.z + 0.03;
    g.save(); g.beginPath(); g.rect(x0, z - 3.2, 5.2, 2.2); g.rect(x0, z + 1, 5.2, 2.2); g.clip();
    L(0.22, 0.04); hatch(g, x0, z - 3.4, x0 + 5.4, z + 3.4, 0.5); g.stroke(); g.restore();
    L(0.45, 0.05); g.strokeRect(x0, z - 3.2, 5.2, 2.2); g.strokeRect(x0, z + 1, 5.2, 2.2);
    for (let k = 0; k < 4; k++) { L(0.4, 0.04); line(g, [[x0 + 6.4 + k * 1.3, z - 3.2], [x0 + 6.4 + k * 1.3, z - 1]]); g.stroke(); line(g, [[x0 + 6.4 + k * 1.3, z + 1], [x0 + 6.4 + k * 1.3, z + 3.2]]); g.stroke(); }
  }
  // street trees along the outer sidewalks
  for (let x = ring.x0 + 1; x < ring.x1; x += 3.2) tree(g, T, px, x, ring.z1 + RW + WALK + 0.7, 0.55, rnd);
  for (let z = ring.z0 + 1.5; z < ring.z1; z += 3.2) tree(g, T, px, ring.x0 - RW - WALK - 0.7, z, 0.55, rnd);
  // building footprints: shadow, slab, roof outline and each roof's identity
  lots.forEach((l, i) => {
    const x0 = l.x - shell.w / 2, z0 = l.z - shell.d / 2;
    g.fillStyle = T.name === 'night' ? 'rgba(0,0,0,0.25)' : 'rgba(80,60,30,0.12)'; rr(g, x0 + 0.35, z0 + 0.45, shell.w, shell.d, 0.5); g.fill();
    g.fillStyle = T.name === 'night' ? hexMix(hexMix(T.sheet0, '#e8e2f0', 0.07), ['#c98a72', '#d9c08a', '#9fbfae'][i], 0.12) : hexMix(T.sheet1, ['#c98a72', '#d9c08a', '#9fbfae'][i], 0.22); rr(g, x0, z0, shell.w, shell.d, 0.5); g.fill();
    L(0.95, 0.14); rr(g, x0, z0, shell.w, shell.d, 0.5); g.stroke();
    L(0.55, 0.05); rr(g, x0 + 0.45, z0 + 0.45, shell.w - 0.9, shell.d - 0.9, 0.3); g.stroke();
    roof(g, T, px, i, x0 + 0.45, z0 + 0.45, shell.w - 0.9, shell.d - 0.9);
    // dock apron and a parked truck outline on its lane
    const tz = l.z + 0.03, tx = l.x + shell.w / 2 + 0.25;
    rr(g, tx, tz - 0.62, 1.34 + 0.4, 1.24, 0.15); g.fillStyle = T.sheet1; g.fill(); L(0.75, 0.05); g.stroke();
    line(g, [[tx + 0.94, tz - 0.62], [tx + 0.94, tz + 0.62]]); g.stroke();
  });
}
// The harbor on the site plan, at rest in its state: the ship at its berth (out on the river while it checks), the crane
// and one crate on the quay for each waiting idea. Returns where the ship is, in metres.
const CRATES = ['#c98a72', '#d9c08a', '#9fbfae'];
export function drawHarbor(g, T, px, { state, waiting }) {
  const dz = SITE.river.near + 16.8; // the plan's streets lie a little further out than the 3D town's (SITE.B)
  const out = state === 'checking', dark = state === 'locked', x = out ? 7 : BERTH.x, z = (out ? LANE.z : BERTH.z) + dz, { half, wide, scale: k } = SHIP;
  const L = (a, w = 0.05) => { g.strokeStyle = ink(T, a); g.lineWidth = hw(px, w); };
  const hull = (hx, hz) => { g.beginPath(); const s = 0.2 * k, b = 0.9 * k; g.moveTo(hx - half + s, hz - wide); g.lineTo(hx + half - b, hz - wide); g.quadraticCurveTo(hx + half - s, hz - wide * 0.7, hx + half, hz); g.quadraticCurveTo(hx + half - s, hz + wide * 0.7, hx + half - b, hz + wide); g.lineTo(hx - half + s, hz + wide); g.quadraticCurveTo(hx - half, hz, hx - half + s, hz - wide); g.closePath(); };
  if (out) { // the empty berth, the way it took and its wake
    const bz = BERTH.z + dz;
    g.setLineDash([0.35, 0.3]); L(0.45); hull(BERTH.x, bz); g.stroke();
    g.beginPath(); g.moveTo(BERTH.x + half, bz); g.bezierCurveTo(BERTH.x + half + 2, bz, 1.5, z, x - half - 0.3, z); g.stroke(); g.setLineDash([]);
    L(0.4); for (const s of [-k, k]) { line(g, [[x - half - 1.6 * k, z + 0.75 * s], [x - half + 0.3 * k, z + 0.25 * s]]); g.stroke(); }
  }
  hull(x, z); g.fillStyle = T.sheet1; g.fill(); L(dark ? 0.55 : 0.95, 0.09); g.stroke();
  if (dark) { // under its tarp, with a padlock
    g.save(); hull(x, z); g.clip(); L(0.45, 0.04); hatch(g, x - half, z - wide, x + half, z + wide, 0.3); g.stroke(); g.restore();
    rr(g, x - 0.36 * k, z - 0.2 * k, 0.72 * k, 0.56 * k, 0.08); g.fillStyle = T.sheet1; g.fill(); L(0.95, 0.07); g.stroke();
    g.beginPath(); g.arc(x, z - 0.2 * k, 0.23 * k, Math.PI, 0); g.stroke();
  } else { // the wheelhouse and the hatches
    rr(g, x - half + 0.35 * k, z - 0.33 * k, 0.85 * k, 0.66 * k, 0.08); g.fillStyle = ink(T, 0.16); g.fill(); L(0.8, 0.06); g.stroke();
    L(0.5); for (let i = 0; i < 3; i++) g.strokeRect(x + (i - 1) * 0.6 * k, z - 0.26 * k, 0.5 * k, 0.52 * k);
    if (state === 'trouble') { g.beginPath(); g.arc(x - half + 0.78 * k, z, 0.2 * k, 0, TAU); g.fillStyle = '#ff6a5e'; g.fill(); L(0.9, 0.05); g.stroke(); }
  }
  // the pier with the harbor office (its ridge) and light, the bollards; moored: a rope to each and the gangway
  const P = PIER, O = OFFICE, bz = BOLLARD.z + dz;
  g.fillStyle = T.sheet1; g.fillRect(P.x0, P.z0 + dz, P.x1 - P.x0, P.z1 - P.z0); L(0.7, 0.06); g.strokeRect(P.x0, P.z0 + dz, P.x1 - P.x0, P.z1 - P.z0);
  g.fillStyle = ink(T, 0.16); g.fillRect(O.x - O.w / 2, O.z + dz - O.d / 2, O.w, O.d); L(0.85, 0.06); g.strokeRect(O.x - O.w / 2, O.z + dz - O.d / 2, O.w, O.d); line(g, [[O.x - O.w / 2, O.z + dz], [O.x + O.w / 2, O.z + dz]]); g.stroke();
  g.beginPath(); g.arc(P.x0 + 0.2, P.z0 + dz + 0.2, 0.1, 0, TAU); g.stroke();
  BOLLARD.xs.forEach((b, i) => {
    g.beginPath(); g.arc(b, bz, 0.08, 0, TAU); g.fillStyle = ink(T, 0.8); g.fill();
    if (!out) { L(0.7, 0.04); line(g, [[x + (i < 2 ? -1.86 : 1.42) * k, z + 0.33 * k], [b, bz]]); g.stroke(); }
  });
  if (!out) { g.fillStyle = T.sheet1; L(0.85, 0.05); g.fillRect(GANGWAY.x - 0.13, z + 0.4 * k, 0.26, 0.8); g.strokeRect(GANGWAY.x - 0.13, z + 0.4 * k, 0.26, 0.8); }
  // the crane on its two rails, its jib over the berth
  const cx = 1.7, cz = -16.3 + dz;
  g.fillStyle = T.sheet1; g.fillRect(cx - 0.4, cz - 0.4, 0.8, 0.8); L(0.85, 0.07); g.strokeRect(cx - 0.4, cz - 0.4, 0.8, 0.8);
  L(0.75, 0.06); line(g, [[cx + 0.9, cz + 0.2], [-2.2, BERTH.z + dz + 0.25]]); g.stroke(); line(g, [[cx + 0.9, cz - 0.1], [-2.2, BERTH.z + dz + 0.05]]); g.stroke();
  for (let i = 0; i < Math.min(MAX_CRATES, waiting); i++) { // in two rows, where the 3D town stacks them
    const qx = -3.4 + (i % 4) * 0.55, qz = cz - 0.32 + (i >> 2) * 0.4;
    g.fillStyle = CRATES[i % 3]; g.fillRect(qx - 0.22, qz - 0.16, 0.44, 0.32); L(0.9, 0.05); g.strokeRect(qx - 0.22, qz - 0.16, 0.44, 0.32);
  }
  return [x, z];
}
function tree(g, T, px, x, z, r, rnd) {
  const n = 9;
  g.beginPath();
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * TAU, a2 = ((i + 0.5) / n) * TAU, rr2 = r * (0.92 + rnd() * 0.12);
    if (i === 0) g.moveTo(x + Math.cos(a) * rr2, z + Math.sin(a) * rr2);
    else g.quadraticCurveTo(x + Math.cos(a2 - TAU / n) * r * 1.22, z + Math.sin(a2 - TAU / n) * r * 1.22, x + Math.cos(a) * rr2, z + Math.sin(a) * rr2);
  }
  g.closePath();
  g.fillStyle = rgba(T.grass, T.name === 'night' ? 0.18 : 0.22); g.fill();
  g.strokeStyle = ink(T, 0.62); g.lineWidth = hw(px, 0.05); g.stroke();
  g.beginPath(); g.arc(x, z, r * 0.12, 0, TAU); g.fillStyle = ink(T, 0.6); g.fill();
}
// Roof identities from shell.js: sawtooth and chimney; monitor roof and water tower; three barrel vaults, greenhouse
// and a solar strip.
function roof(g, T, px, i, x, z, w, d) {
  const L = (a, wd = 0.05) => { g.strokeStyle = ink(T, a); g.lineWidth = hw(px, wd); };
  if (i === 0) {
    for (let k = 1; k < 8; k++) {
      const xx = x + (w * k) / 8;
      L(0.6, 0.06); line(g, [[xx, z + 0.4], [xx, z + d - 0.4]]); g.stroke();
      g.save(); g.beginPath(); g.rect(xx - w / 8 + 0.1, z + 0.4, w / 8 * 0.45, d - 0.8); g.clip(); L(0.25, 0.04); hatch(g, xx - w / 8, z, xx, z + d, 0.45); g.stroke(); g.restore();
    }
    g.beginPath(); g.arc(x + w - 1.4, z + 1.4, 0.55, 0, TAU); g.fillStyle = T.sheet1; g.fill(); L(0.8, 0.06); g.stroke();
    g.beginPath(); g.arc(x + w - 1.4, z + 1.4, 0.3, 0, TAU); g.stroke();
  } else if (i === 1) {
    rr(g, x + w * 0.22, z + d * 0.3, w * 0.56, d * 0.4, 0.2); L(0.75, 0.06); g.stroke();
    L(0.4, 0.04); g.beginPath(); for (let xx = x + w * 0.22 + 0.6; xx < x + w * 0.78; xx += 0.6) { g.moveTo(xx, z + d * 0.3); g.lineTo(xx, z + d * 0.3 + 0.35); g.moveTo(xx, z + d * 0.7); g.lineTo(xx, z + d * 0.7 - 0.35); } g.stroke();
    const cx = x + 1.6, cz = z + d - 1.6;
    g.beginPath(); g.arc(cx, cz, 0.9, 0, TAU); g.fillStyle = T.sheet1; g.fill(); L(0.8, 0.06); g.stroke();
    L(0.5, 0.04); line(g, [[cx - 0.9, cz - 0.9], [cx + 0.9, cz + 0.9]]); g.stroke(); line(g, [[cx + 0.9, cz - 0.9], [cx - 0.9, cz + 0.9]]); g.stroke();
  } else {
    const bw = (w - 1.2) / 3;
    for (let k = 0; k < 3; k++) {
      const xx = x + 0.6 + k * bw;
      rr(g, xx + 0.1, z + 0.6, bw - 0.2, d * 0.62, 0.3); L(0.7, 0.06); g.stroke();
      L(0.3, 0.04); g.beginPath(); for (let zz = z + 1; zz < z + 0.6 + d * 0.62; zz += 0.5) { g.moveTo(xx + 0.3, zz); g.quadraticCurveTo(xx + bw / 2, zz - 0.15, xx + bw - 0.3, zz); } g.stroke();
      L(0.55, 0.04); line(g, [[xx + bw / 2, z + 0.7], [xx + bw / 2, z + 0.5 + d * 0.62]]); g.stroke();
    }
    const gz = z + d * 0.7 + 0.2;
    rr(g, x + 0.8, gz, w * 0.42, d - (gz - z) - 0.5, 0.15); L(0.7, 0.05); g.stroke();
    L(0.35, 0.03); g.beginPath(); for (let xx = x + 1.4; xx < x + 0.8 + w * 0.42; xx += 0.6) { g.moveTo(xx, gz); g.lineTo(xx, z + d - 0.5); } g.stroke();
    const sx = x + w * 0.52;
    g.save(); g.beginPath(); g.rect(sx, gz + 0.2, w * 0.42, d - (gz - z) - 0.9); g.clip(); L(0.4, 0.04); hatch(g, sx, gz, sx + w * 0.42, z + d, 0.3); g.stroke(); g.restore();
    rr(g, sx, gz + 0.2, w * 0.42, d - (gz - z) - 0.9, 0.1); L(0.7, 0.05); g.stroke();
  }
}
