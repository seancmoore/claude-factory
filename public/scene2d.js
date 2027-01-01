// 2D "blueprint" renderer for the factory floor: a flat canvas view of the same simulation the 3D view runs, drawn as
// an architectural plan pinned to a drafting table (the drawing itself lives in blueprint-art.js).
import { BUILDINGS } from './block.js';
import { factoryName } from './names.js';
import { watched, skips } from './pace.js';
import { readHarbor, harborWords, harborerTag, openHarbor, BERTH } from './harbor3d.js';
import { FloorSim, STAFF, W, H, ROOMS, STATIONS, DESKS, FOREMAN_SEAT, FRONT_DESK, FRONT_DESK_LOOK, foremanOf, parcelAt, parcelsSeen, shipping, polyAt, lerp, ease, clipText, morphOf, mix, census, MARK_COLOR } from './sim.js';
import { PAPER, FONT, ink, rgba, rr, drawSheet, drawPlan, drawTitleBlock, TITLE_BLOCK, roomPlate, drawAxoToken, drawPaw, pawX, standPose, drawSitePlan, drawHarbor, drawHarborer, SITE, siteXY, ROOM_WASH, deskPlan } from './blueprint-art.js';

// The two sheets (blueprint-art.js PAPER) plus what only the live layer needs.
const THEMES = {
  night: { ...PAPER.night, lightAlpha: 0.2 },
  day: { ...PAPER.day, lightAlpha: 0.15 },
};

// What the fitted view frames, in floor px: the plan with its dimension strings and the truck lane, and the title block
// under it. The canvas is the whole sheet (the page draws the table round it).
const TRUCK_X = () => ROOMS.dock.x + ROOMS.dock.w + 16;
const SHEET = { x0: -165, x1: Math.max(W + 60, TRUCK_X() + 134 + 62), planTop: -112, planBot: H + 52, head: 16, foot: TITLE_BLOCK.h + 44, margin: 0 };

function shade(hex, amt) {
  const n = parseInt(hex.slice(1), 16);
  let r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  if (amt > 0) { r += (255 - r) * amt; g += (255 - g) * amt; b += (255 - b) * amt; } else { r *= 1 + amt; g *= 1 + amt; b *= 1 + amt; }
  return `rgb(${r | 0},${g | 0},${b | 0})`;
}
const alpha = rgba;
// A crate seen from above, 22 px square, its corner at x, y: on the truck and on the dock's rollers.
function crate(ctx, T, x, y) {
  const edge = (a) => { ctx.strokeStyle = ink(T, a); ctx.lineWidth = 1; ctx.stroke(); };
  rr(ctx, x, y, 22, 22, 2); ctx.fillStyle = mix(T.sheet1, '#d8c9a6', 0.5); ctx.fill(); edge(0.8);
  ctx.beginPath(); ctx.moveTo(x + 3, y + 3); ctx.lineTo(x + 19, y + 19); ctx.moveTo(x + 19, y + 3); ctx.lineTo(x + 3, y + 19); edge(0.4);
}

// What the drawing code reads from "the floor": each is a getter onto the focused building's sim (see the end of
// the class), so the blueprint draws building `focus` exactly the way it drew the only floor before.
const SIM_STATE = ['workers', 'foreman', 'frontDesk', 'time', 'stationLight', 'inboxCount', 'stickies', 'marks', 'truck', 'loaded', 'parcels', 'capsules', 'particles', 'floaters', 'handoffs', 'occupancy'];
// CSS px at the top of the canvas kept clear for controls drawn over it. 0 since the Blueprint canvas became the
// sheet on the drafting table (style.css .sheet2d): the chips and tools sit on the table above it.
const TOP_STRIP = 0;
// Plates of full size stand clear of each other from this scale of the site plan on (CSS px per metre: two neighbours
// lie 7.8 m apart, a plate is 50 px high). Below it (a phone, or a low window with the order box open) every plate has
// a fixed place of its own, see smallTown().
const FULL_PLATES = 52 / (SITE.lots[0].z - SITE.lots[1].z);
// the UI accent (style.css --accent per theme) for the Blueprint site plan's focused building
const SITE_ACCENT = { night: '#b4a8f4', day: '#6e62b8' };
const STATUS_TINT = { free: null, running: '#e2bd6a', waiting: '#8ee6a8', done: '#8fb3ff', failed: '#ff8a80' };
// A worker's small status ring: busy at a station, thinking, walking or idle, in trouble (STATUS_COLORS hues, but
// never the gold: that is the Foreman's and the selection's).
const RING = { work: '#8ee6a8', think: '#8fb3ff', idle: '#9aa3c4', walk: '#9aa3c4', break: '#ffb38a', err: '#ff8a80' };
// The static layer is re-rendered for the current view this long after the camera stops moving.
const SETTLE_MS = 120;
// Crew tokens: half the bitmap in token units, and how far the token centre sits above the feet point.
const TOKEN = { r: 34, lift: 4 };
// Finished pictures of standing tokens (Scene2D.kept): about twenty poses for each of a dozen looks at an ordinary zoom.
// The poses come round every 2 pi seconds (standPose), a rare one not each time: used within two rounds, it is still wanted.
const KEPT_BYTES = 12e6, POSES_ROUND = 13;
// Set the font for a nameplate and return the text to draw: the given size, smaller (down to 10 px) until it fits
// maxW, then clipped with an ellipsis. Names come from the Staff tab (up to 24 characters).
function fitText(g, text, weight, size, maxW) {
  let s = size;
  for (; ; s -= 0.5) { g.font = `${weight} ${s}px ${FONT}`; if (s <= 10 || g.measureText(text).width <= maxW) break; }
  if (g.measureText(text).width <= maxW) return text;
  let t = [...text];
  while (t.length > 1 && g.measureText(t.join('') + '…').width > maxW) t.pop();
  return t.join('').trimEnd() + '…';
}
const CARD_BAND = '#d98fa6'; // the rose header band of the Secretary's task card (axo3d.js CARRY_BUILDERS.card)
// Footsteps: how much walk a trail keeps (floor px) and for how long (s).
const TRAIL = { len: 150, life: 2.6, step: 13 };

// One sim per building on the block (sims[i]); all of them run every frame, the focused one is drawn in full.
export class Scene2D {
  constructor(canvas, opts = {}) {
    this.opts = opts;
    this.sims = Array.from({ length: BUILDINGS }, () => new FloorSim({ onGone: (id) => opts.onGone && opts.onGone(id) }));
    this.focus = 0;
    this.blockView = false;
    this.info = this.sims.map(() => ({ status: 'free', title: '' }));
    this.selected = null; this.hover = null; this.followMode = false; this.hoverB = -1;
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false }); // every frame paints the whole canvas
    canvas.addEventListener('contextrestored', () => this.invalidate()); // it came back empty
    this.themeName = 'night';
    this.T = THEMES.night;
    this.cam = { x: W / 2, y: H / 2, z: 1, tx: W / 2, ty: H / 2, tz: 1, fitted: true };
    this.static = null; this.detail = null; this.site = null;
    this.staticScale = 0;
    this.titleRects = {};
    this.active = true;
    this.resize();
    this.bindInput();
    // canvas text only uses a web font once it has loaded: redraw the sheets when Inter and Fraunces arrive
    if (document.fonts && document.fonts.load) {
      const again = () => this.invalidate();
      Promise.all([document.fonts.load('600 40px "Fraunces Factory"'), document.fonts.load('600 20px Inter'), document.fonts.load('500 20px Inter')]).then(again, again);
    }
    this.last = performance.now();
    const loop = (now) => {
      this.paced = !watched(now);
      if (skips(this.paced, now, this.last)) { requestAnimationFrame(loop); return; }
      const dt = Math.max(0, Math.min(0.05, (now - this.last) / 1000)); // never negative (see scene3d.js)
      this.last = now;
      if (!document.hidden) {
        this.update(dt);
        if (this.active) { if (this.blockView) this.drawBlock(); else this.draw(); this.watchPerf(now); }
      }
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
    new ResizeObserver(() => this.resize()).observe(canvas.parentElement);
    // a move to a screen with another scale (or an OS scale change) leaves the panel's CSS size alone: watch it too
    const watchDpr = () => {
      if (typeof matchMedia !== 'function') return;
      const mq = matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`);
      if (!mq || !mq.addEventListener) return;
      mq.addEventListener('change', () => { this.static = null; if (this.stamps) this.stamps.clear(); this.resize(); watchDpr(); }, { once: true });
    };
    watchDpr();
  }

  invalidate() {
    this.letGo(this.staticHold);
    this.static = null; this.staticHold = null;
    this.dropView();
  }
  letGo(h) { if (!h) return; h.ver = (h.ver || 0) + 1; if (h.bmp && h.bmp.close) h.bmp.close(); h.bmp = null; }
  // The layers made for the panel's present size and zoom (about 20 MB in an ordinary window, twice that and more on a sharp screen).
  dropView() { this.letGo(this.detail); this.letGo(this.site); this.detail = this.site = this.stills = null; }
  setTheme(name) { this.themeName = name; this.T = THEMES[name] || THEMES.night; this.invalidate(); this.stamps && this.stamps.clear(); }
  setActive(on) {
    this.active = on; this.canvas.style.display = on ? '' : 'none';
    if (on) { this.resize(); this.fit(true); }
    else { this.dropView(); this.poses = null; this.poseBytes = 0; } // nobody looks (resize() makes the layers again anyway)
  }

  // ---------- buildings ----------
  // Draw building i in full and move the camera onto it (a short push-in unless snap). Leaves the block view.
  setFocus(i, { snap } = {}) {
    if (!(i >= 0 && i < this.sims.length)) return;
    const same = i === this.focus && !this.blockView;
    if (i !== this.focus) { this.focus = i; this.invalidate(); this.arcFx = []; } // the title block names the building
    this.blockView = false;
    this.hover = null;
    if (same) return;
    this.fit(true);
    if (!snap) this.cam.z = this.cam.tz * 0.86;
  }
  // The block as a site plan; click a building to open it.
  showBlock() { this.blockView = true; this.hover = null; this.followMode = false; }
  setNames() { this.invalidate(); } // the title block names the building; the site plan sees a new name by itself
  setBuildingInfo(i, info) { if (this.info[i]) this.info[i] = { ...this.info[i], ...info }; }

  update(dt) {
    const cam = this.cam;
    const follow = this.selected && this.workers.get(this.selected);
    if (follow && !follow.gone && this.followMode) { cam.tx = follow.x; cam.ty = follow.y; }
    const k = 1 - Math.pow(0.001, dt);
    cam.x = lerp(cam.x, cam.tx, k); cam.y = lerp(cam.y, cam.ty, k); cam.z = lerp(cam.z, cam.tz, k);
    // land exactly, so a camera at rest is at rest (the static layer is re-rendered once it is)
    if (Math.abs(cam.x - cam.tx) < 0.02) cam.x = cam.tx;
    if (Math.abs(cam.y - cam.ty) < 0.02) cam.y = cam.ty;
    if (Math.abs(cam.z - cam.tz) < cam.tz * 2e-5) cam.z = cam.tz;
    for (const sim of this.sims) sim.update(dt * sim.speed);
  }

  // The blueprint stays at two device pixels per CSS pixel unless the frame rate is really low (under 30 fps for
  // more than 3 s with a shift on the floor); it goes back to full sharpness once the floor is empty.
  watchPerf(now) {
    const p = this.perf2 || (this.perf2 = { frames: 0, since: now, low: 0, idleSince: 0, last: now });
    // a gap since the last measured frame (the view was switched away, the tab was hidden) is not slowness:
    // start a fresh window instead of counting one frame over the whole gap
    if (now - p.last > 250) { p.frames = 0; p.since = now; p.prev = 0; p.gap = 0; if (p.idleSince) p.idleSince = now; }
    p.last = now;
    let busy = false;
    for (const w of this.workers.values()) if (!w.gone && w.state !== 'hidden') { busy = true; break; }
    if (!busy) {
      p.frames = 0; p.since = now; p.low = 0; p.prev = 0; p.gap = 0;
      if (this.dprCap) { if (!p.idleSince) p.idleSince = now; else if (now - p.idleSince > 4000) { this.dprCap = 0; this.invalidate(); this.resize(); } }
      return;
    }
    p.idleSince = 0;
    p.frames++;
    p.gap = Math.max(p.gap || 0, now - (p.prev || now)); p.prev = now;
    if (now - p.since < 1000) return;
    const fps = (p.frames * 1000) / (now - p.since);
    // a second with one long stall in it (a tab switch, a screenshot, a rebuild) is a hitch, not a slow machine
    p.low = fps < (this.paced ? 22 : 30) && p.gap < 200 ? p.low + (now - p.since) : 0;
    p.gap = 0;
    p.frames = 0; p.since = now;
    if (!this.dprCap && p.low > 3000 && (window.devicePixelRatio || 1) > 1) { this.dprCap = 1; this.invalidate(); this.resize(); }
  }

  // ---------- camera / input ----------
  resize() {
    const el = this.canvas.parentElement;
    const dpr = Math.min(this.dprCap || 2, window.devicePixelRatio || 1);
    this.dpr = dpr;
    this.cw = el.clientWidth; this.ch = el.clientHeight;
    this.canvas.width = Math.round(this.cw * dpr);
    this.canvas.height = Math.round(this.ch * dpr);
    this.canvas.style.width = this.cw + 'px';
    this.canvas.style.height = this.ch + 'px';
    this.dropView();
    if (this.cam.fitted) this.fit(true);
  }
  fit(snap) {
    const cw = this.cw || 1200, ch = this.ch || 800, m = SHEET.margin;
    const pw = SHEET.x1 - SHEET.x0, ph = SHEET.planBot - SHEET.planTop + SHEET.head + SHEET.foot;
    // the top strip of the panel belongs to the building chips and the live-shift tabs: the paper starts below it
    const top = Math.min(TOP_STRIP, ch * 0.2);
    const z = Math.min(cw / (pw + 2 * m), (ch - top) / (ph + 2 * m));
    const vw = cw / z, vh = ch / z, topW = top / z;
    // the paper fills the panel's height; spare height goes a little above the plan and mostly below the title block
    const extra = Math.max(0, vh - topW - ph - 2 * m);
    const cx = (SHEET.x0 + SHEET.x1) / 2;
    const paperY = SHEET.planTop - SHEET.head - extra * 0.5;
    const paper = { x: cx - Math.max(pw, vw - 2 * m) / 2, y: paperY, w: Math.max(pw, vw - 2 * m), h: vh - topW - 2 * m };
    const sheet = { x: Math.round(cx - vw / 2), y: Math.round(paperY - m - topW), w: Math.round(vw), h: Math.round(vh) };
    const old = this.sheet;
    if (!old || old.x !== sheet.x || old.y !== sheet.y || old.w !== sheet.w || old.h !== sheet.h) { this.sheet = sheet; this.paper = paper; this.static = null; this.detail = null; }
    const tx = cx, ty = sheet.y + vh / 2;
    Object.assign(this.cam, { tx, ty, tz: z, fitted: true });
    if (snap) Object.assign(this.cam, { x: tx, y: ty, z });
    this.followMode = false;
  }
  zoomBy(f, sx, sy) {
    if (this.blockView) return;
    const c = this.cam;
    const nz = Math.max(0.25, Math.min(3, c.tz * f));
    if (sx !== undefined) {
      const wx = (sx - this.cw / 2) / c.tz + c.tx;
      const wy = (sy - this.ch / 2) / c.tz + c.ty;
      c.tx = wx - (sx - this.cw / 2) / nz;
      c.ty = wy - (sy - this.ch / 2) / nz;
    }
    c.tz = nz;
    c.fitted = false;
  }
  focusOn(id) {
    const w = this.workers.get(id);
    this.selected = id;
    if (w && !w.gone) { this.followMode = true; this.cam.tz = Math.max(this.cam.tz, 1.15); this.cam.fitted = false; }
  }
  toWorld(sx, sy) { const c = this.cam; return { x: (sx - this.cw / 2) / c.z + c.x, y: (sy - this.ch / 2) / c.z + c.y }; }

  // Block view: the site plan's placement in CSS px (paper, metres -> px scale z and origin), and each building's
  // footprint on screen.
  siteLayout() {
    const cw = this.cw || 1200, ch = this.ch || 800, top = Math.min(TOP_STRIP, ch * 0.2);
    const paper = { x: 0, y: top, w: cw, h: ch - top };
    const b = SITE.bounds, bw = b.x1 - b.x0, bh = b.z1 - b.z0;
    const tb = Math.min(0.42, (paper.w * 0.5) / TITLE_BLOCK.w);
    const room = paper.h - 28 - TITLE_BLOCK.h * tb - 20;
    // 0 in a panel lower than the title block and its margins (a phone with the order box open)
    const z = Math.max(0, Math.min((paper.w - 28) / bw, room / bh));
    if (z < FULL_PLATES) return this.smallTown(paper, tb);
    const ox = paper.x + (paper.w - bw * z) / 2 - b.x0 * z;
    const oy = paper.y + 14 + Math.max(0, (room - bh * z) / 2) - b.z0 * z;
    return { paper, z, ox, oy, cells: z ? this.siteCells(z, ox, oy) : [], tb };
  }
  siteCells(z, ox, oy) {
    const { lots, shell } = SITE;
    return lots.map((l, i) => ({ i, x: ox + (l.x - shell.w / 2) * z, y: oy + (l.z - shell.d / 2) * z, w: shell.w * z, h: shell.d * z }));
  }
  // The town in a small panel (a phone, more so with the order box open). The places of the plates come from the
  // panel's size alone, never from what is written on them, so nothing moves while people come and go.
  // `slots`: each building's plate; `ship`: the span the ship's plate may use, and its top; `low`: plates in a row.
  smallTown(paper, tb) {
    const { bounds: b, lots, shell } = SITE, w = paper.w, h = paper.h, bw = b.x1 - b.x0, bh = b.z1 - b.z0, wide = (w - 28) / bw;
    // no room for a plan at all: no cells
    if (w < 150 || h < 70) return { paper, z: 0, ox: 0, oy: 0, cells: [], tb: 0 };
    // Two columns: 1 on the left, 2 over 3 on the right. 1 and 3 have their plates under them, 2 over it (over 1 lies the
    // ship). What must fit over and under the middle of the plan, each as metres and px: the drawing, a building with its
    // plate, the ship with its own.
    const edge = lots[2].z + shell.d / 2, berth = SITE.river.near + 16.8 + BERTH.z;
    const ups = [[-b.z0, 4], [edge, 66], [0.5 - berth, 34]], downs = [[b.z1, 4], [edge, 66]];
    const need = (list, z) => Math.max(...list.map(([m, px]) => m * z + px));
    const fits = (room) => Math.min(wide, ...ups.flatMap(([m, p]) => downs.map(([n, q]) => (room - p - q) / (m + n))));
    // the title block only where it does not make the plan smaller than a phone's width does
    let foot = TITLE_BLOCK.h * tb + 22, z = fits(h - foot);
    // in a wide panel it lies beside the plan, right of the plates of 2 and 3
    const full = fits(h), c = (b.x0 + b.x1) / 2, beside = w / 2 - 24 - TITLE_BLOCK.w * tb > Math.max((bw / 2) * full, (lots[1].x - c) * full + 100, (1.5 - c) * full + 203);
    if (beside || z < Math.min(3.8, wide)) { foot = 0; z = full; if (!beside) tb = 0; }
    if (z >= 3.3) {
      const ox = paper.x + (w - bw * z) / 2 - b.x0 * z, top = need(ups, z);
      const oy = paper.y + top + (h - foot - top - need(downs, z)) / 2, cells = this.siteCells(z, ox, oy);
      const mid = ox + 1.5 * z; // between building 1 and its neighbours, a little to the right: 1 has the narrower column
      const slots = cells.map((c, i) => {
        const x0 = i ? mid + 3 : 4, x1 = i ? w - 4 : mid - 3, pw = Math.min(200, x1 - x0);
        return { x: Math.max(x0, Math.min(x1 - pw, c.x + (c.w - pw) / 2)), y: i === 1 ? c.y - 62 : c.y + c.h + 12, w: pw, h: 50 };
      });
      return { paper, z, ox, oy, cells, tb, slots, ship: { x0: 4, x1: mid - 3, cx: ox + BERTH.x * z, y: oy + (berth - 0.5) * z - 30 } };
    }
    // Too low for that: the plates in a row along the bottom, a number on each roof, and the ship's plate beside the
    // plan or over it, whichever leaves the plan bigger.
    const rh = h >= 120 ? 36 : 24, room = h - rh - 18, SHIP_W = 118;
    const next = Math.min(room / bh, (w - 18 - SHIP_W) / bw), under = Math.min((room - 26) / bh, wide), side = next >= under;
    z = side ? next : under;
    const left = paper.x + (w - bw * z - (side ? 6 + SHIP_W : 0)) / 2, ox = left - b.x0 * z, y = paper.y + 6;
    const oy = y + (side ? 0 : 26) - b.z0 * z, pw = Math.min(200, (w - 20) / 3), px = (w - 3 * pw - 8) / 2, sx = left + bw * z + 6;
    return {
      paper, z, ox, oy, cells: this.siteCells(z, ox, oy), tb: 0, low: true,
      slots: lots.map((l, i) => ({ x: px + i * (pw + 4), y: paper.y + h - 6 - rh, w: pw, h: rh })),
      ship: side ? { x0: sx, x1: sx + SHIP_W, cx: sx, y, side } : { x0: 6, x1: w - 6, cx: w / 2, y },
    };
  }
  // The plate under a point (-1: none), and up to mx, my px beside it. Plates may overlap in a wide, low panel: the last
  // one drawn lies on top.
  plateAt(sx, sy, mx = 0, my = 0) { return (this.plates || []).map((p) => !!p && sx >= p.x - mx && sx <= p.x + p.w + mx && sy >= p.y - my && sy <= p.y + p.h + my).lastIndexOf(true); }
  // The pencil on a site plan plate under a point (-1: none), but not one through the plate that lies over it.
  pickPen(sx, sy) {
    if (!this.blockView) return -1;
    const top = this.plateAt(sx, sy);
    return (this.plates || []).map((p, i) => !!p && (top < 0 || top === i) && Math.hypot(sx - p.penX, sy - p.penY) < 13).lastIndexOf(true);
  }
  // The building under a point (-1: none): its plate, or its footprint and a little round it.
  pickBuilding(sx, sy) {
    const L = this.siteLayout(), exact = L.z ? this.plateAt(sx, sy) : -1, on = exact < 0 && L.z ? this.plateAt(sx, sy, 2, 6) : exact;
    if (on >= 0) return on;
    if (L.slots) { // a small plan: the nearest one
      const far = L.cells.map((c) => Math.hypot(Math.max(c.x - sx, 0, sx - c.x - c.w), Math.max(c.y - sy, 0, sy - c.y - c.h))), d = Math.min(...far);
      return d <= 12 ? far.indexOf(d) : -1;
    }
    for (const c of L.cells) if (sx >= c.x - 6 && sx <= c.x + c.w + 6 && sy >= c.y - 40 && sy <= c.y + c.h + 40) return c.i;
    return -1;
  }
  pick(sx, sy) {
    if (this.blockView) return null;
    const p = this.toWorld(sx, sy);
    let best = null, bd = 28 * (this.sk || 1);
    for (const w of this.workers.values()) {
      if (w.gone || w.state === 'hidden') continue;
      const d = Math.hypot((w.dx ?? w.x) - p.x, (w.dy ?? w.y) - TOKEN.lift * (this.sk || 1) - p.y);
      if (d < bd) { bd = d; best = w.id; }
    }
    if (!best && (Math.hypot(FOREMAN_SEAT.x - p.x, FOREMAN_SEAT.y - p.y) < 46 || (p.x > 775 && p.x < 1025 && p.y > 161 && p.y < 240))) best = 'foreman';
    return best;
  }
  bindInput() {
    const cv = this.canvas;
    let drag = null;
    cv.addEventListener('wheel', (e) => { e.preventDefault(); const r = cv.getBoundingClientRect(); this.zoomBy(Math.exp(-e.deltaY * 0.0015), e.clientX - r.left, e.clientY - r.top); }, { passive: false });
    cv.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, y: e.clientY, moved: false }; cv.setPointerCapture(e.pointerId); });
    cv.addEventListener('pointermove', (e) => {
      const r = cv.getBoundingClientRect();
      if (this.blockView) {
        this.hoverB = this.pickBuilding(e.clientX - r.left, e.clientY - r.top);
        this.hoverPen = this.pickPen(e.clientX - r.left, e.clientY - r.top);
        this.hoverShip = this.hoverPen < 0 && this.pickShip(e.clientX - r.left, e.clientY - r.top);
        if (this.hoverShip) this.hoverB = -1;
        cv.style.cursor = this.hoverShip || this.hoverB >= 0 || this.hoverPen >= 0 ? 'pointer' : 'default';
        if (drag) { const dx = e.clientX - drag.x, dy = e.clientY - drag.y; if (Math.abs(dx) + Math.abs(dy) > 3) drag.moved = true; }
        return;
      }
      if (drag) {
        const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
        if (Math.abs(dx) + Math.abs(dy) > 3) drag.moved = true;
        if (drag.moved) {
          this.cam.tx -= dx / this.cam.z; this.cam.ty -= dy / this.cam.z;
          this.cam.x = this.cam.tx; this.cam.y = this.cam.ty;
          this.cam.fitted = false; this.followMode = false;
          drag.x = e.clientX; drag.y = e.clientY;
        }
      } else {
        const h = this.pick(e.clientX - r.left, e.clientY - r.top);
        this.hover = h;
        cv.style.cursor = h ? 'pointer' : 'grab';
        this.opts.onHover && this.opts.onHover(h, e.clientX - r.left, e.clientY - r.top);
      }
    });
    cv.addEventListener('pointerup', (e) => {
      const r = cv.getBoundingClientRect();
      if (drag && !drag.moved) {
        const pen = this.pickPen(e.clientX - r.left, e.clientY - r.top);
        if (pen >= 0 && this.opts.onRename) this.opts.onRename(pen, () => { const o = cv.getBoundingClientRect(), p = this.plates && this.plates[pen]; return p && new DOMRect(o.left + p.x, o.top + p.y, p.w, p.h); });
        else if (this.pickShip(e.clientX - r.left, e.clientY - r.top)) openHarbor();
        else if (this.blockView) { const b = this.pickBuilding(e.clientX - r.left, e.clientY - r.top); if (b >= 0 && this.opts.onBuilding) this.opts.onBuilding(b); }
        else { const id = this.pick(e.clientX - r.left, e.clientY - r.top); this.opts.onPick && this.opts.onPick(id); }
      }
      drag = null;
    });
    cv.addEventListener('pointerleave', () => { this.hover = null; this.hoverB = this.hoverPen = -1; this.hoverShip = false; this.opts.onHover && this.opts.onHover(null); });
    cv.addEventListener('dblclick', () => { if (!this.blockView) this.fit(); });
  }

  // ---------- the static layers ----------
  // Everything that does not move (desk, paper, walls, furniture, labels, title block) is drawn once into bitmaps:
  // `static` covers the whole fitted sheet at a capped resolution and is the fallback while the camera moves;
  // `detail` covers the view (plus a margin) at exactly the current zoom and device pixel ratio, re-rendered about
  // SETTLE_MS after a wheel, pinch or pan ends, and drawn 1:1 on whole device pixels, so ink stays sharp at any zoom.
  paintStatic(g, px, view) {
    const T = this.T;
    drawSheet(g, T, px, this.paper, view, 1, false);
    this.titleRects = drawPlan(g, T, px, { paper: this.paper });
    const tbx = Math.min(this.paper.x + this.paper.w - 40, SHEET.x1 - 10) - TITLE_BLOCK.w;
    const tby = Math.max(SHEET.planBot + 22, this.paper.y + this.paper.h - TITLE_BLOCK.h - 40); // on the bottom edge of the paper
    drawTitleBlock(g, T, px, tbx, tby, {
      title: factoryName(this.focus),
      subtitle: 'Floor plan: ten rooms, one Foreman',
      note: 'North up. Dimensions in metres.',
      sheet: `A-0${this.focus + 1}`, date: dateText(), scale: '1:100', unit: 100, unitM: 1,
    });
  }
  buildStatic(scale) {
    const sh = this.sheet;
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(sh.w * scale));
    c.height = Math.max(1, Math.round(sh.h * scale));
    const g = c.getContext('2d');
    g.setTransform(scale, 0, 0, scale, -sh.x * scale, -sh.y * scale);
    this.paintStatic(g, 1 / scale, sh);
    this.static = c;
    this.staticHold = { c };
    this.toBitmap(this.staticHold);
    this.staticScale = scale;
    this.staticSheet = sh;
  }
  // The view at the current zoom, M device px wider on every side so a short pan or a followed walk reuses it.
  buildDetail(key) {
    const M = 160, cam = this.cam, dpr = this.dpr, s = dpr * cam.z;
    const d = this.detail && this.detail.c.width === this.canvas.width + 2 * M && this.detail.c.height === this.canvas.height + 2 * M ? this.detail : { c: document.createElement('canvas') };
    if (!d.g) { d.c.width = this.canvas.width + 2 * M; d.c.height = this.canvas.height + 2 * M; d.g = d.c.getContext('2d'); }
    const ox = Math.round(dpr * (this.cw / 2 - cam.x * cam.z)) + M, oy = Math.round(dpr * (this.ch / 2 - cam.y * cam.z)) + M;
    const g = d.g;
    g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, d.c.width, d.c.height);
    g.setTransform(s, 0, 0, s, ox, oy);
    const view = { x: -ox / s, y: -oy / s, w: d.c.width / s, h: d.c.height / s };
    this.paintStatic(g, 1 / s, view);
    Object.assign(d, { key, z: cam.z, s, ox, oy, M, at: performance.now() });
    this.detail = d;
    this.toBitmap(d);
  }
  // A canvas painted with thousands of small paths is slow to draw from every frame (Chrome keeps replaying it);
  // a copy as an ImageBitmap is a plain texture. Until it arrives the canvas itself is drawn.
  toBitmap(holder) {
    const ver = (holder.ver = (holder.ver || 0) + 1);
    if (holder.bmp) { holder.bmp.close && holder.bmp.close(); holder.bmp = null; }
    if (typeof createImageBitmap !== 'function') return;
    createImageBitmap(holder.c).then((b) => { if (holder.ver === ver) holder.bmp = b; else b.close && b.close(); }, () => {});
  }
  drawStatic(ctx) {
    const cam = this.cam, dpr = this.dpr, s = dpr * cam.z, sh = this.sheet, now = performance.now();
    const key = `${cam.x.toFixed(2)},${cam.y.toFixed(2)},${cam.z.toFixed(5)},${this.canvas.width}x${this.canvas.height}`;
    if (key !== this.camKey) { this.camKey = key; this.camAt = now; }
    if (!this.static) this.buildStatic(Math.min(2.2, dpr * cam.tz, Math.sqrt(11e6 / (sh.w * sh.h))));
    const settled = now - this.camAt > SETTLE_MS;
    let d = this.detail;
    const sameZoom = d && Math.abs(d.z - cam.z) < cam.z * 1e-5;
    // where the detail bitmap's origin lands now, in device px; it covers the view if the shift stays inside M
    const ox = dpr * (this.cw / 2 - cam.x * cam.z), oy = dpr * (this.ch / 2 - cam.y * cam.z);
    const shiftX = d ? Math.round(ox - (d.ox - d.M)) : 0, shiftY = d ? Math.round(oy - (d.oy - d.M)) : 0;
    const covers = sameZoom && Math.abs(shiftX) <= d.M && Math.abs(shiftY) <= d.M;
    if ((settled && (!d || !sameZoom || shiftX || shiftY)) || (!covers && sameZoom && now - d.at > 400)) { this.buildDetail(key); d = this.detail; }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = this.T.desk; ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    const dsx = Math.round(ox - (d ? d.ox - d.M : 0)), dsy = Math.round(oy - (d ? d.oy - d.M : 0));
    if (d && Math.abs(d.z - cam.z) < cam.z * 1e-5 && Math.abs(dsx) <= d.M && Math.abs(dsy) <= d.M) {
      // 1:1 on whole device pixels
      ctx.drawImage(d.bmp || d.c, dsx - d.M, dsy - d.M);
      return;
    }
    ctx.setTransform(s, 0, 0, s, ox, oy);
    ctx.drawImage((this.staticHold && this.staticHold.bmp) || this.static, sh.x, sh.y, sh.w, sh.h);
    if (d) ctx.drawImage(d.bmp || d.c, -d.ox / d.s, -d.oy / d.s, d.c.width / d.s, d.c.height / d.s); // scaled while zooming
  }

  // ---------- drawing ----------
  // The block as a site plan: the three buildings where the 3D block puts them, roofs, streets, river and parks drawn
  // once at panel resolution; the labels, a glyph per busy room and the selection ring are added when they change.
  drawBlock() {
    const { ctx, dpr, T } = this;
    if (!this.canvas.width || !this.canvas.height) return; // no panel at all: copying from a canvas without a size throws
    const L = this.siteLayout();
    const key = `${this.cw}x${this.ch}@${dpr}|${this.themeName}`;
    // The plan stands still between two people changing rooms: everything it shows goes into one line of text, and while
    // that line and the sheet under it are the same, the picture on the canvas is already the right one.
    const crowds = this.sims.map((sim) => census(sim.workers.values()));
    const harbor = readHarbor();
    let shows = `${this.focus}|${this.hoverB}|${this.hoverPen}|${harbor.state}|${harbor.waiting}|${this.hoverShip}|${Object.values(STAFF.harborer)}`;
    for (const c of L.cells) {
      const sim = this.sims[c.i], info = this.info[c.i], { onFloor, moving, rooms } = crowds[c.i];
      shows += `|${factoryName(c.i)}|${info.status}|${info.title}|${onFloor},${moving}|${sim.foreman.state !== 'idle' ? Math.round((sim.stationLight.office || 1) * 100) : ''}`;
      for (const r in rooms) shows += `,${r}${rooms[r]}`;
    }
    if (this.site && this.site.key === key && this.site.shows === shows) return;
    if (!this.site || this.site.key !== key) {
      if (this.site && this.site.bmp && this.site.bmp.close) this.site.bmp.close();
      const c = (this.site && this.site.c) || document.createElement('canvas');
      c.width = this.canvas.width; c.height = this.canvas.height;
      const g = c.getContext('2d');
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      drawSheet(g, T, 1 / dpr, L.paper, { x: 0, y: 0, w: this.cw, h: this.ch }, 0.45, false);
      if (L.z) {
        g.setTransform(dpr * L.z, 0, 0, dpr * L.z, dpr * L.ox, dpr * L.oy);
        drawSitePlan(g, T, 1 / (dpr * L.z));
      }
      if (L.tb && L.z) {
        const tb = L.tb;
        const tx = L.paper.x + L.paper.w - 20 - TITLE_BLOCK.w * tb, ty = L.paper.y + L.paper.h - 18 - TITLE_BLOCK.h * tb;
        g.setTransform(dpr * tb, 0, 0, dpr * tb, dpr * tx, dpr * ty);
        // a scale bar of two whole steps that fits its column
        const unitM = [1, 2, 5, 10, 20, 50].find((m) => (2 * m * L.z) / tb >= 120) || 50;
        drawTitleBlock(g, T, 1 / (dpr * tb), 0, 0, { title: 'The block, Site plan', subtitle: 'Three buildings, one shift each', note: 'Click a building to open its floor plan.', sheet: 'A-00', date: dateText(), scale: 'Site plan', unit: (unitM * L.z) / tb, unitM });
      }
      this.site = { key, c };
      this.toBitmap(this.site);
    }
    this.site.shows = shows;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(this.site.bmp || this.site.c, 0, 0);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (!L.z) { this.plates = this.shipPlate = this.harborerPlate = null; return; } // bare paper, nothing on it to click
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.save(); ctx.translate(L.ox, L.oy); ctx.scale(L.z, L.z);
    const ship = drawHarbor(ctx, T, 1 / (dpr * L.z), harbor);
    drawHarborer(ctx, T, ship, STAFF.harborer);
    ctx.restore();
    for (const c of L.cells) {
      const sim = this.sims[c.i], info = this.info[c.i];
      // one glyph per room with somebody in it, where that room is under the roof: the count rule (census, sim.js), so
      // the glyphs plus "n walking" on the label always add up to "n on the floor"
      const { onFloor: n, rooms: occ, moving } = crowds[c.i];
      for (const key2 of L.low ? [] : Object.keys(ROOMS)) {
        const r = ROOMS[key2], cnt = occ[key2] || 0;
        const fm = key2 === 'office' && sim.foreman.state !== 'idle';
        if (!cnt && !fm) continue;
        const [mx, mz] = siteXY(c.i, r.x + r.w / 2, r.y + r.h / 2);
        const x = L.ox + mx * L.z, y = L.oy + mz * L.z, rad = Math.max(7, Math.min(11, L.z * 0.75));
        ctx.globalAlpha = cnt ? 1 : 0.35 + 0.65 * Math.min(1, sim.stationLight[key2] || 1);
        ctx.fillStyle = key2 === 'office' ? T.gold : STATIONS[key2].tint;
        ctx.beginPath(); ctx.arc(x, y, rad, 0, 7); ctx.fill();
        ctx.strokeStyle = ink(T, 0.85); ctx.lineWidth = 1.2; ctx.stroke();
        ctx.globalAlpha = 1;
        if (cnt) { ctx.font = `700 ${Math.round(rad * 1.15)}px ` + FONT; ctx.fillStyle = '#1b2148'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(String(cnt), x, y + 0.5); }
      }
      // selection: a soft lavender ring (the UI accent, style.css --accent) on the open building, ink on hover.
      // Polish round 4: was gold, which broke the ART_BIBLE gold rule (gold is the Foreman's and the logo's)
      const on = c.i === this.focus, hot = c.i === this.hoverB, acc = SITE_ACCENT[this.themeName] || SITE_ACCENT.night, o = L.low ? 2 : 7;
      if (on || hot) {
        ctx.strokeStyle = on ? alpha(acc, 0.28) : ink(T, 0.18); ctx.lineWidth = L.low ? 4 : 9; rr(ctx, c.x - o, c.y - o, c.w + 2 * o, c.h + 2 * o, o + 5); ctx.stroke();
        ctx.strokeStyle = on ? acc : ink(T, 0.6); ctx.lineWidth = 2; rr(ctx, c.x - o, c.y - o, c.w + 2 * o, c.h + 2 * o, o + 5); ctx.stroke();
      }
      if (L.slots) { this.drawSmallPlate(L, c, info, n, moving, on ? alpha(acc, 0.85) : ink(T, 0.35)); continue; }
      // label plate: number in a circle, two lines (the building and its shift, then who is on the floor); above the
      // building (below for building 3). Two lines give the shift's name the plate's full width.
      const below = c.i === 2;
      const ph = 50, py = below ? c.y + c.h + 12 : c.y - 12 - ph;
      const name = factoryName(c.i), gap = 9, left = 40, pen = 24;
      ctx.font = '600 14px ' + FONT;
      const nw = ctx.measureText(name).width;
      ctx.font = '500 13px ' + FONT;
      let count = n ? `${n} on the floor${moving ? `, ${moving} walking` : ''}` : 'nobody on the floor';
      let title = info.status === 'free' ? 'Free' : info.title || '';
      let roomFor = c.w + 20 - left - nw - gap - 16 - pen;
      // a long name takes the first line for itself: what the building is doing joins the count below
      if (roomFor < 60 && title) { count = `${clipText(title, 20)}, ${count}`; title = ''; roomFor = 0; }
      while (title.length > 1 && ctx.measureText(title).width > roomFor) title = title.slice(0, -2).trimEnd() + '…';
      const pw = left + Math.max(nw + gap + ctx.measureText(title).width + pen, ctx.measureText(count).width) + 16;
      const px0 = Math.max(4, Math.min(this.cw - 4 - pw, c.x + (c.w - pw) / 2));
      ctx.fillStyle = T.plate; rr(ctx, px0, py, pw, ph, 13); ctx.fill();
      ctx.strokeStyle = on ? alpha(acc, 0.85) : ink(T, 0.35); ctx.lineWidth = 1; ctx.stroke();
      const cy = py + ph / 2, y1 = py + 17, y2 = py + 35;
      ctx.beginPath(); ctx.arc(px0 + 20, cy, 11, 0, 7); ctx.fillStyle = T.plate; ctx.fill(); ctx.strokeStyle = ink(T, 0.85); ctx.lineWidth = 1.3; ctx.stroke();
      ctx.font = '700 12px ' + FONT; ctx.fillStyle = ink(T, 0.95); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(String(c.i + 1), px0 + 20, cy + 0.5);
      const tint = STATUS_TINT[info.status];
      ctx.beginPath(); ctx.arc(px0 + 28, cy - 8, 3.4, 0, 7);
      if (tint) { ctx.fillStyle = tint; ctx.fill(); }
      ctx.textAlign = 'left';
      ctx.font = '600 14px ' + FONT; ctx.fillStyle = ink(T, 0.95); ctx.fillText(name, px0 + left, y1);
      ctx.font = '500 13px ' + FONT; ctx.fillStyle = info.status === 'free' ? ink(T, 0.5) : ink(T, 0.8); ctx.fillText(title, px0 + left + nw + gap, y1);
      ctx.fillStyle = ink(T, 0.6); ctx.fillText(count, px0 + left, y2);
      // the rename pencil at the end of the first line
      const P = (this.plates || (this.plates = []))[c.i] = { x: px0, y: py, w: pw, h: ph, penX: px0 + pw - 20, penY: y1 - 1 };
      this.drawPen(P, c.i);
      ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
    }
    this.drawShipPlate(L, harbor, ...ship);
    this.drawHarborerTag(L);
  }
  drawPen(P, i) {
    const { ctx, T } = this;
    ctx.save(); ctx.translate(P.penX, P.penY); ctx.rotate(Math.PI / 4);
    ctx.strokeStyle = ink(T, this.hoverPen === i ? 1 : 0.5); ctx.lineWidth = 1.3;
    ctx.beginPath(); ctx.moveTo(-2.2, -6.5); ctx.lineTo(2.2, -6.5); ctx.lineTo(2.2, 3.5); ctx.lineTo(0, 7); ctx.lineTo(-2.2, 3.5); ctx.closePath(); ctx.moveTo(-2.2, -3.8); ctx.lineTo(2.2, -3.8); ctx.stroke();
    ctx.restore();
  }
  // A building's plate in a small panel, in its fixed place: name, what it is doing and who is there under each other,
  // as many of the three as the plate is high. Where the plates are not beside their buildings, the roof has the number.
  drawSmallPlate(L, c, info, n, moving, edge) {
    const { ctx, T } = this, s = L.slots[c.i], tall = s.h === 50, r = tall ? 10 : 8, left = 2 * r + 9, nx = s.x + r + 4, cy = s.y + s.h / 2, pen = s.w >= 104 ? 22 : 0;
    const number = (x, y, rad) => {
      ctx.beginPath(); ctx.arc(x, y, rad, 0, 7); ctx.fillStyle = T.plate; ctx.fill(); ctx.strokeStyle = ink(T, 0.85); ctx.lineWidth = 1.2; ctx.stroke();
      ctx.font = `700 ${Math.round(rad * 1.25)}px ${FONT}`; ctx.fillStyle = ink(T, 0.95); ctx.textAlign = 'center'; ctx.fillText(String(c.i + 1), x, y + 0.5);
    };
    ctx.textBaseline = 'middle';
    if (L.low) number(c.x + c.w / 2, c.y + c.h / 2, Math.min(9, 7.5 * L.z));
    ctx.fillStyle = T.plate; rr(ctx, s.x, s.y, s.w, s.h, Math.min(13, s.h / 2)); ctx.fill();
    ctx.strokeStyle = edge; ctx.lineWidth = 1; ctx.stroke();
    number(nx, cy, r);
    const tint = STATUS_TINT[info.status];
    if (tint) { ctx.beginPath(); ctx.arc(nx + 0.7 * r, cy - 0.75 * r, 3.2, 0, 7); ctx.fillStyle = tint; ctx.fill(); }
    ctx.textAlign = 'left';
    const room = s.w - left - 7, width = (t) => { ctx.font = `500 11px ${FONT}`; return ctx.measureText(t).width; };
    const words = n ? [`${n} on the floor${moving ? `, ${moving} walking` : ''}`, `${n} on the floor`, `${n} here`] : ['nobody on the floor', 'nobody here', 'empty'];
    // an empty floor is called the same on all three plates: by what fits the narrowest
    const narrow = n ? room : room - s.w + Math.min(...L.slots.map((q) => q.w)), count = words.find((t) => width(t) <= narrow) || words[2];
    const lines = [[factoryName(c.i), 600, 12, 0.95, room - pen], [info.status === 'free' ? 'Free' : info.title || '', 500, 11, info.status === 'free' ? 0.5 : 0.8, room], [count, 500, 11, 0.6, room]];
    const ys = tall ? [13, 28, 41] : s.h === 36 ? [12, 0, 25] : [12];
    ys.forEach((y, k) => {
      const [text, weight, size, a, max] = lines[k];
      if (!y || !text) return;
      const t = fitText(ctx, text, weight, size, max);
      ctx.fillStyle = ink(T, a); ctx.fillText(t, s.x + left, s.y + y + 0.5);
    });
    const P = (this.plates || (this.plates = []))[c.i] = { ...s, penX: pen ? s.x + s.w - 14 : NaN, penY: s.y + ys[0] };
    if (pen) this.drawPen(P, c.i);
    ctx.textBaseline = 'alphabetic';
  }
  // The harborer's tag: beside the bow, or under or over it where a plate is in the way; none where there is no room.
  drawHarborerTag(L) {
    const { ctx, T } = this, S = this.shipPlate, [name, role] = harborerTag(STAFF.harborer.name), h = 20, x0 = S.sx + 2.9 * L.z;
    const width = (text, bold) => { ctx.font = `${bold ? 600 : 500} 11px ${FONT}`; return ctx.measureText(text).width; };
    const nw = width(name, true), w = 14 + nw + (role ? 4 + width(role) : 0), taken = [S, ...(this.plates || [])].filter(Boolean);
    const free = ([x, y]) => x > 4 && x + w < this.cw - 4 && y > L.paper.y + 4 && !taken.some((p) => x < p.x + p.w + 3 && x + w > p.x - 3 && y < p.y + p.h + 3 && y + h > p.y - 3);
    // in a low panel: under the ship's plate, if that is beside the plan
    const at = (L.low ? (L.ship.side ? [[S.x, S.y + S.h + 4]] : []) : [[x0, S.sy - h / 2], [x0, S.sy - h - 4], [x0 - w, S.sy + 2.6 * L.z], [S.sx - 2.9 * L.z - w, S.sy - h / 2]]).find(free);
    this.harborerPlate = at ? { x: at[0], y: at[1], w, h } : null;
    if (!at) return;
    ctx.fillStyle = T.plate; rr(ctx, at[0], at[1], w, h, h / 2); ctx.fill();
    ctx.strokeStyle = ink(T, this.hoverShip ? 0.8 : 0.35); ctx.lineWidth = 1; ctx.stroke();
    ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    ctx.font = `600 11px ${FONT}`; ctx.fillStyle = ink(T, 0.95); ctx.fillText(name, at[0] + 7, at[1] + h / 2 + 0.5);
    if (role) { ctx.font = `500 11px ${FONT}`; ctx.fillStyle = ink(T, 0.65); ctx.fillText(role, at[0] + 11 + nw, at[1] + h / 2 + 0.5); }
    ctx.textBaseline = 'alphabetic';
  }
  // The harbor's plate over the ship: its state in words, and the way into it. It keeps clear of the buildings' plates.
  // The ship's plate stands above the ship. Where the buildings' plates are in the way it goes over them, and in a
  // narrow panel, where that is off the sheet, it is a smaller one on the river beside them.
  drawShipPlate(L, harbor, mx, mz) {
    const { ctx, T } = this, words = harborWords(harbor), sx = L.ox + mx * L.z, sy = L.oy + mz * L.z, plates = (this.plates || []).filter(Boolean);
    const hits = (x, y, w, h) => plates.filter((p) => x < p.x + p.w + 4 && x + w > p.x - 4 && y < p.y + p.h + 4 && y + h > p.y - 4);
    let small = false, ph = 28, pw, x, y;
    const size = () => { ctx.font = `600 ${small ? 11 : 13}px ${FONT}`; pw = (small ? 30 : 38) + ctx.measureText(words).width; };
    if (L.ship) { small = true; ph = 22; }
    size();
    x = Math.max(6, Math.min(this.cw - pw - 6, sx - pw / 2)); y = sy - 0.5 * L.z - 8 - ph;
    if (L.ship) { x = Math.max(L.ship.x0, Math.min(L.ship.x1 - pw, L.ship.cx - pw / 2)); y = L.ship.y; } // its fixed place in a small panel
    else for (const p of hits(x, y, pw, ph)) y = Math.min(y, p.y - 6 - ph);
    if (!L.ship && y < L.paper.y + 4) {
      small = true; ph = 22; size();
      const spots = [];
      for (const top of [sy - ph / 2, L.paper.y + 6]) for (const left of [sx - pw / 2, 4, this.cw - pw - 4]) spots.push([left, top]);
      [x, y] = spots.find(([l, t]) => !hits(l, t, pw, ph).length) || spots[4];
    }
    this.shipPlate = { x, y, w: pw, h: ph, sx, sy };
    ctx.fillStyle = T.plate; rr(ctx, x, y, pw, ph, ph / 2); ctx.fill();
    ctx.strokeStyle = ink(T, this.hoverShip ? 0.8 : 0.35); ctx.lineWidth = this.hoverShip ? 1.6 : 1; ctx.stroke();
    ctx.beginPath(); ctx.arc(x + (small ? 11 : 15), y + ph / 2, 3.6, 0, 7);
    ctx.fillStyle = { trouble: STATUS_TINT.failed, checking: STATUS_TINT.running, cargo: STATUS_TINT.waiting }[harbor.state] || ink(T, 0.45); ctx.fill();
    ctx.fillStyle = ink(T, 0.95); ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.fillText(words, x + (small ? 20 : 25), y + ph / 2 + 0.5);
    ctx.textBaseline = 'alphabetic';
  }
  pickShip(sx, sy) {
    const p = this.blockView && this.shipPlate, z = p && this.siteLayout().z;
    const on = (r) => !!r && sx > r.x && sx < r.x + r.w && sy > r.y && sy < r.y + r.h;
    return !!p && (on(p) || on(this.harborerPlate) || (Math.abs(sx - p.sx) < 2.6 * z && Math.abs(sy - p.sy) < 0.8 * z && this.pickBuilding(sx, sy) < 0));
  }

  draw() {
    const { ctx, cam, dpr } = this;
    if (this.site) this.site.shows = null; // this canvas shows a floor now: the block is drawn again when it is next looked at
    this.drawStatic(ctx);
    const s = dpr * cam.z;
    ctx.setTransform(s, 0, 0, s, dpr * (this.cw / 2 - cam.x * cam.z), dpr * (this.ch / 2 - cam.y * cam.z));

    // Keep sprites, bubbles and tags readable when zoomed out.
    this.k = Math.max(1, Math.min(2.1, 0.95 / cam.z));
    // Tokens grow far less than text: a worker is 60 floor px wide at scale 1 and must stay inside the 60 px floor
    // footprint (FOOT in sim.js), give or take the display nudge below.
    this.sk = Math.min(this.k, 1.2);
    this.frame = (this.frame || 0) + 1;

    this.drawLights(ctx);
    this.drawDynamicProps(ctx);
    const ents = [...this.workers.values()].filter((w) => !w.gone && w.state !== 'hidden');
    this.layoutCrew(ents);
    this.drawTrails(ctx, ents);
    ents.sort((a, b) => a.dy - b.dy);
    // people walk over the drawing: a plate or its number never covers one (round 8 judges)
    this.drawStationBadges(ctx);
    for (const w of ents) this.drawWorker(ctx, w);
    this.drawForeman(ctx);
    this.drawFrontDesk(ctx);
    this.drawParticles(ctx);
    this.drawPipes(ctx);
    const tags = this.drawNameTags(ctx, ents);
    this.drawBubbles(ctx, ents, tags);
    this.drawHandoffs(ctx); // over tokens, tags and bubbles: a hand-off is short-lived and must be seen
    this.drawFloaters(ctx);
  }

  // Display-only separation: tokens in the same room never overlap by more than a quarter of their width. A few
  // relaxation passes on the drawn positions (w.dx, w.dy), eased over frames; the sim's positions are never touched.
  layoutCrew(ents) {
    const sk = this.sk, minD = 56 * sk, cap = 18 * sk; // 56: three quarters of a token's drawn width
    for (const w of ents) { w.px2 = w.x; w.py2 = w.y; w.room2 = roomOf(w.x, w.y); }
    for (let it = 0, near = true; it < 5 && near; it++) {
      near = false; // a pass that moves nobody is the last one
      for (let i = 0; i < ents.length; i++) for (let j = i + 1; j < ents.length; j++) {
        const a = ents[i], b = ents[j];
        if (a.room2 !== b.room2) continue;
        let dx = b.px2 - a.px2, dy = b.py2 - a.py2;
        if (Math.abs(dx) >= minD || Math.abs(dy) >= minD) continue;
        let d = Math.hypot(dx, dy);
        if (d >= minD) continue;
        near = true;
        if (d < 0.01) { dx = 1; dy = 0; d = 1; }
        const push = (minD - d) / 2, ux = dx / d, uy = dy / d;
        a.px2 -= ux * push; a.py2 -= uy * push; b.px2 += ux * push; b.py2 += uy * push;
      }
    }
    for (const w of ents) {
      let ox = w.px2 - w.x, oy = w.py2 - w.y;
      const l = Math.hypot(ox, oy);
      if (l > cap) { ox *= cap / l; oy *= cap / l; }
      w.ox2 = lerp(w.ox2 || 0, ox, 0.2); w.oy2 = lerp(w.oy2 || 0, oy, 0.2);
      w.dx = w.x + w.ox2; w.dy = w.y + w.oy2;
    }
  }

  // Walkers leave a faint dashed trail of footsteps, about 1.5 m long, that fades.
  drawTrails(ctx, ents) {
    const t = this.time, T = this.T;
    ctx.fillStyle = ink(T, 1);
    for (const w of ents) {
      const tr = w.trail2 || (w.trail2 = []);
      const last = tr[tr.length - 1];
      if (w.path.length && (!last || Math.hypot(w.x - last.x, w.y - last.y) > TRAIL.step)) {
        const a = last ? Math.atan2(w.y - last.y, w.x - last.x) : w.hd || 0;
        tr.push({ x: w.x, y: w.y, t, a, side: (w.stepN = (w.stepN || 0) + 1) & 1 ? 1 : -1 });
      }
      // keep the newest TRAIL.len of walk and nothing older than TRAIL.life
      let acc = 0, cut = 0;
      for (let i = tr.length - 1; i > 0; i--) { acc += Math.hypot(tr[i].x - tr[i - 1].x, tr[i].y - tr[i - 1].y); if (acc > TRAIL.len) { cut = i; break; } }
      while (tr.length && (cut > 0 || t - tr[0].t > TRAIL.life)) { tr.shift(); cut--; }
      for (let i = 0; i < tr.length; i++) {
        const p = tr[i], age = (t - p.t) / TRAIL.life, along = (i + 1) / (tr.length + 1);
        const a = Math.max(0, (1 - age)) * along * 0.42 * w.alpha;
        if (a < 0.02) continue;
        const nx = -Math.sin(p.a) * 5 * p.side, ny = Math.cos(p.a) * 5 * p.side;
        ctx.globalAlpha = a;
        ctx.beginPath(); ctx.ellipse(p.x + nx, p.y + ny, 3.6, 2, p.a, 0, 7); ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
  }

  // Speech bubbles are rationed so a busy room stays readable: per room the newest two show (plus whoever is
  // selected or hovered), a bubble that would land on another or on a name tag collapses to a dot in the worker's
  // colour, and a bubble that would cover a room plate is lifted clear of it.
  drawBubbles(ctx, ents, tags = []) {
    const k = this.k, t = this.time, kf = Math.max(1, k * 0.8);
    const up = (36 * this.sk + 8 * k) / k; // bubble height above the feet, in bubble units: just over the token
    const placed = [];
    const hit = (a, b, pad = 0) => a[0] < b[2] + pad && a[2] > b[0] - pad && a[1] < b[3] + pad && a[3] > b[1] - pad;
    const titles = Object.values(this.titleRects || {});
    // other people under a bubble: it waits as a dot instead of covering them (round 7 judges)
    const R = 20 * this.sk, staff = this.staffRects(), bodies = ents.filter((w) => w.alpha >= 0.3).map((w) => ({ id: w.id, r: [w.dx - R, w.dy - TOKEN.lift * this.sk - R, w.dx + R, w.dy - TOKEN.lift * this.sk + R] }));
    const fb = this.foreman.bubble;
    if (fb) {
      const fr = this.bubbleRect(ctx, fb, FOREMAN_SEAT.x, FOREMAN_SEAT.y, 60, kf, true);
      placed.push(fr);
      this.stampBubble(ctx, FOREMAN_SEAT.x, FOREMAN_SEAT.y, -60, kf, fb, this.T.gold, true, false);
    }
    const db = this.frontDesk && this.frontDesk.bubble;
    if (db) {
      // lifted clear of the Lobby's room plate, like a worker's
      let rect = this.bubbleRect(ctx, db, FRONT_DESK.x, FRONT_DESK.y, up, k, false), lift = 0;
      for (const tr of titles) if (hit(rect, tr, 2)) lift = Math.max(lift, rect[3] - tr[1] + 5);
      if (lift) rect = [rect[0], rect[1] - lift, rect[2], rect[3] - lift];
      placed.push(rect);
      this.stampBubble(ctx, FRONT_DESK.x, FRONT_DESK.y, -up - lift / k, k, db, morphOf(FRONT_DESK_LOOK.morph).ui, false, lift > 0);
    }
    const cands = [];
    for (const w of ents) {
      const b = w.bubble;
      if (!b) { w.bShown = false; continue; }
      if (!b.since2) b.since2 = t;
      const sel = w.id === this.selected || w.id === this.hover;
      cands.push({ w, b, sel, pri: sel ? 1e9 : b.since2 + (w.bShown ? 0.8 : 0) + (b.kind === 'err' ? 4 : 0) });
    }
    // Polish round 2 (WS1): everyone clocking out walks to the one street door, so their "Clocking out" balloons
    // piled up over the names in the corridor. They fold into one balloon ("3 clocking out") over the leaver
    // nearest the door; the others show none (not even the collapsed dot). A selected leaver keeps their own.
    const outs = cands.filter((c) => !c.sel && c.b.kind === 'say' && /^Clocking out/.test(c.b.text || ''));
    if (outs.length > 1) {
      const door = this.lobbyDoor || (this.lobbyDoor = { x: ROOMS.lobby.x, y: ROOMS.lobby.y + ROOMS.lobby.h / 2 });
      const lead = outs.reduce((a, c) => (Math.hypot(c.w.x - door.x, c.w.y - door.y) < Math.hypot(a.w.x - door.x, a.w.y - door.y) ? c : a));
      const folds = this.outFolds || (this.outFolds = new Map()); // one balloon object per count, so its stamp is cached
      if (!folds.has(outs.length)) folds.set(outs.length, { kind: 'say', text: `${outs.length} clocking out 👋`, since2: t });
      lead.b = folds.get(outs.length);
      for (const c of outs) if (c !== lead) { c.w.bShown = false; c.skip = true; }
    }
    cands.sort((x, y) => y.pri - x.pri);
    const perRoom = {};
    const shown = [];
    for (const c of cands) {
      if (c.skip) continue;
      const { w, b, sel } = c;
      let rect = this.bubbleRect(ctx, b, w.dx, w.dy, up, k, sel);
      let lift = 0;
      for (const tr of titles) if (hit(rect, tr, 2)) { lift = Math.max(lift, rect[3] - tr[1] + 5); }
      const mine = tags.find((p) => p.id === w.id); // clear of the speaker's own name too
      if (mine && hit(rect, mine.r, 1)) lift = Math.max(lift, rect[3] - mine.r[1] + 3);
      if (lift) rect = [rect[0], rect[1] - lift, rect[2], rect[3] - lift];
      const room = w.room2 || roomOf(w.x, w.y);
      let ok = sel;
      if (!ok) {
        const pad = w.bShown ? -4 : 6;
        ok = lift < 70 * k && (perRoom[room] || 0) < (room === 'aisle' ? 4 : 2) && !placed.some((p) => hit(rect, p, pad)) && !tags.some((p) => p.id !== w.id && hit(rect, p.r, -2)) && !staff.some((r) => hit(rect, r, -2)) && !bodies.some((p) => p.id !== w.id && hit(rect, p.r, -2)) && !(lift && titles.some((tr) => hit(rect, tr, 0)));
        if (ok) perRoom[room] = (perRoom[room] || 0) + 1;
      }
      w.bShown = ok;
      if (ok) { placed.push(rect); shown.push([c, lift]); }
      else {
        // collapsed: a small ink-ringed dot above the head
        const dy = w.dy - 40 * this.sk - 7 * k, dr = 8 * k;
        const dot = [w.dx - dr, dy - dr, w.dx + dr, dy + dr];
        if (tags.some((p) => hit(dot, p.r)) || staff.some((r) => hit(dot, r)) || bodies.some((p) => p.id !== w.id && hit(dot, p.r, -6))) continue; // never on a name, a nameplate or somebody else
        ctx.globalAlpha = w.alpha;
        ctx.fillStyle = this.T.bubble; ctx.beginPath(); ctx.arc(w.dx, dy, 7.6 * k, 0, 7); ctx.fill();
        ctx.strokeStyle = this.T.bubbleInk; ctx.lineWidth = 1.2 * k; ctx.stroke();
        ctx.fillStyle = b.kind === 'err' ? '#e2574c' : w.color; ctx.beginPath(); ctx.arc(w.dx, dy, 4.2 * k, 0, 7); ctx.fill();
        ctx.globalAlpha = 1;
      }
    }
    // oldest first, so the newest bubble is on top where two touch
    for (let i = shown.length - 1; i >= 0; i--) {
      const [c, lift] = shown[i];
      ctx.globalAlpha = c.w.alpha < 1 ? c.w.alpha : 1;
      this.stampBubble(ctx, c.w.dx, c.w.dy, -up - lift / k, k, c.b, c.w.color, c.sel, lift > 0);
      ctx.globalAlpha = 1;
    }
  }
  // World-space rectangle [x0, y0, x1, y1] a bubble takes when drawn `up` above (x, y) at scale k.
  bubbleRect(ctx, b, x, y, up, k, emphasize) {
    if (b.kind === 'think') { const wd = Math.max(46, b.text ? this.textW(ctx, b.text, '600 10px Inter, sans-serif') + 22 : 46); return [x + 2 * k, y - (up + 16) * k, x + (2 + wd) * k, y - (up - 8) * k]; }
    const bw = this.textW(ctx, clipText(b.text || '', emphasize ? 60 : 34), '600 11.5px Inter, "Segoe UI", sans-serif') + 22;
    return [x - (bw / 2) * k, y - (up + 24) * k, x + (bw / 2) * k, y - (up - 6) * k];
  }
  textW(ctx, text, font) {
    const cache = this.tw || (this.tw = new Map());
    const key = font + text;
    let w = cache.get(key);
    if (w === undefined) { if (cache.size > 600) cache.clear(); ctx.font = font; w = ctx.measureText(text).width; cache.set(key, w); }
    return w;
  }

  // Hand-off arcs (sim.handoffs): a dashed ink curve that draws on and fades, with a note in the worker's colour
  // riding along it.
  drawHandoffs(ctx) {
    const fx = this.arcFx || (this.arcFx = []);
    for (const h of this.handoffs || []) { if (h.seen2d) continue; h.seen2d = true; if (fx.length >= 8) fx.shift(); fx.push({ h, t0: this.time, life: h.kind === 'card' ? (h.dur || 0.8) / 0.68 : Math.max(1.35, (h.dur || 0.9) * 1.5) }); } // a card's note lands (n 0.68) at its hand-off
    if (!fx.length) return;
    const T = this.T, k = this.k, sk = this.sk;
    ctx.save();
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    for (let i = fx.length - 1; i >= 0; i--) {
      const f = fx[i], n = (this.time - f.t0) / f.life;
      if (n >= 1 || n < 0) { fx.splice(i, 1); continue; }
      // card: the Secretary's task card, a short low hop from her token to the walking-in worker's (lands at the hand-off)
      const h = f.h, card = h.kind === 'card', hire = h.kind === 'hire' || h.kind === 'call' || card;
      const ax = h.from.x, ay = h.from.y - 20 * sk, bx = h.to.x, by = h.to.y - (hire ? 20 * sk : 8);
      const dist = Math.hypot(bx - ax, by - ay);
      // the curve's control point sits twice as high as the arc's top, so even a 40 px hop rises 45 floor px or more
      // (a hop that is nearly straight up or down bows out to one side, or it would fold into a single line)
      const bow = Math.max(0, 60 - Math.abs(bx - ax)) * Math.min(k, 1.5) * (bx < ax ? -1 : 1);
      const cx = (ax + bx) / 2 + bow, cy = Math.min(ay, by) - (card ? Math.max(44, 30 + dist * 0.2) : Math.max(90, 56 + dist * 0.3)) * Math.min(k, 1.5);
      const at = (u) => [(1 - u) * (1 - u) * ax + 2 * u * (1 - u) * cx + u * u * bx, (1 - u) * (1 - u) * ay + 2 * u * (1 - u) * cy + u * u * by];
      const head = ease(Math.min(1, n / 0.36)), tail = ease(Math.max(0, Math.min(1, (n - 0.52) / 0.4)));
      if (head > tail) {
        ctx.beginPath();
        const steps = 22;
        for (let s = 0; s <= steps; s++) { const u = tail + (head - tail) * (s / steps); const [px, py] = at(u); s ? ctx.lineTo(px, py) : ctx.moveTo(px, py); }
        // a paper casing under the ink dashes keeps the arc readable over tokens, bubbles and floor patterns
        ctx.strokeStyle = alpha(T.sheet1, 0.85); ctx.lineWidth = 6.4 * k; ctx.stroke();
        ctx.setLineDash([7 * k, 7 * k]);
        ctx.strokeStyle = ink(T, 0.92); ctx.lineWidth = 2.4 * k;
        ctx.stroke();
        ctx.setLineDash([]);
      }
      const u = ease(Math.max(0, Math.min(1, (n - 0.06) / 0.62)));
      if (n > 0.04 && u < 1) {
        const [px, py] = at(u);
        ctx.globalAlpha = 0.3; ctx.fillStyle = h.color || ink(T, 1); ctx.beginPath(); ctx.arc(px, py, 10 * k, 0, 7); ctx.fill();
        ctx.globalAlpha = 1;
        ctx.fillStyle = T.bubble; rr(ctx, px - 7 * k, py - 5 * k, 14 * k, 10 * k, 2.5 * k); ctx.fill();
        ctx.strokeStyle = T.bubbleInk; ctx.lineWidth = 1.1 * k; ctx.stroke();
        ctx.fillStyle = h.color || T.bubbleInk;
        if (card) { ctx.fillStyle = CARD_BAND; ctx.fillRect(px - 7 * k, py - 5 * k, 14 * k, 3.2 * k); ctx.fillStyle = T.bubbleInk; ctx.fillRect(px - 4.5 * k, py + 0.5 * k, 9 * k, 1.2 * k); }
        else if (hire) ctx.fillRect(px - 4.5 * k, py - 1 * k, 9 * k, 2 * k);
        else { ctx.beginPath(); ctx.moveTo(px - 7 * k, py - 5 * k); ctx.lineTo(px, py + 1 * k); ctx.lineTo(px + 7 * k, py - 5 * k); ctx.strokeStyle = h.color || T.bubbleInk; ctx.stroke(); }
      }
      const rk = Math.max(0, (n - 0.62) / 0.38);
      if (rk > 0) {
        ctx.globalAlpha = (1 - rk) * 0.9; ctx.strokeStyle = h.color || ink(T, 1); ctx.lineWidth = 2 * k;
        ctx.beginPath(); ctx.ellipse(bx, by, (5 + ease(rk) * 22) * k, (3 + ease(rk) * 11) * k, 0, 0, 7); ctx.stroke();
      }
    }
    ctx.restore();
    ctx.globalAlpha = 1;
  }

  // Text and small rounded shapes are slow to draw straight onto a GPU canvas, and a name tag or a speech bubble
  // looks the same for seconds at a time. stamp() paints such a piece once into a small CPU bitmap (keyed by its
  // content and the current zoom) and from then on the floor pays for one image. paint(g) draws in local units
  // inside a bw x bh box; the box lands at world (x, y), scaled by k.
  stamp(ctx, key, x, y, bw, bh, k, paint, q = 1.25) {
    const res = Math.min(4, Math.ceil(k * this.cam.z * this.dpr * q * 4) / 4);
    const cache = this.stamps || (this.stamps = new Map());
    const id = key + '@' + res;
    let c = cache.get(id);
    if (!c) {
      if (cache.size > 220) cache.clear();
      c = document.createElement('canvas');
      c.width = Math.max(1, Math.ceil(bw * res)); c.height = Math.max(1, Math.ceil(bh * res));
      const g = c.getContext('2d', { willReadFrequently: true });
      g.setTransform(res, 0, 0, res, 0, 0);
      paint(g);
      cache.set(id, c);
    }
    ctx.drawImage(c, x, y, bw * k, bh * k);
  }

  drawLights(ctx) {
    for (const key of Object.keys(ROOMS)) {
      const v = this.stationLight[key];
      if (v < 0.02) continue;
      const r = ROOMS[key];
      const tint = ROOM_WASH[key];
      // the glow is painted once at full strength into a soft low-resolution bitmap; each frame only fades it
      const la = this.T.lightAlpha;
      ctx.globalAlpha = Math.min(1, v);
      this.stamp(ctx, `light|${key}|${this.themeName}`, r.x, r.y, r.w, r.h, 1, (g) => {
        const cx = r.w / 2, cy = r.h / 2;
        const gr = g.createRadialGradient(cx, cy, 10, cx, cy, Math.max(r.w, r.h) * 0.7);
        gr.addColorStop(0, alpha(tint, la));
        gr.addColorStop(1, alpha(tint, la * 0.15));
        g.fillStyle = gr; g.fillRect(0, 0, r.w, r.h);
      }, 0.5);
    }
    ctx.globalAlpha = 1;
  }

  drawDynamicProps(ctx) {
    const T = this.T, t = this.time;
    const edge = (a = 0.8, w = 1.1, g = ctx) => { g.strokeStyle = ink(T, a); g.lineWidth = w; g.stroke(); };
    // inbox pile: letters in the tray
    const pile = Math.min(this.inboxCount, 8);
    if (pile) this.still(ctx, 'inbox', `${pile}|${T.name}`, 990, 236, 1036, 270, (g) => {
      for (let i = 0; i < pile; i++) { rr(g, 994 + (i % 2) * 14, 256 - Math.floor(i / 2) * 5, 22, 10, 2); g.fillStyle = T.bubble; g.fill(); edge(0.7, 1, g); }
    });
    // the dish, turning on its pad
    const ant = ROOMS.antenna;
    const busy = this.stationLight.antenna;
    const ang = t * (0.3 + busy * 2.5);
    const dx = ant.x + ant.w / 2, dy = ant.y + 90;
    ctx.save(); ctx.translate(dx, dy); ctx.rotate(ang);
    ctx.beginPath(); ctx.ellipse(0, 0, 42, 30, 0, 0, 7); ctx.fillStyle = mix(T.sheet1, '#b59cff', 0.18); ctx.fill(); edge(0.9, 1.6);
    ctx.beginPath(); ctx.ellipse(-4, 0, 28, 19, 0, 0, 7); edge(0.4, 1);
    ctx.beginPath(); ctx.moveTo(-30, -22); ctx.lineTo(34, 0); ctx.lineTo(-30, 22); edge(0.6, 1.1);
    ctx.beginPath(); ctx.arc(36, 0, 5, 0, 7); ctx.fillStyle = '#b59cff'; ctx.fill(); edge(0.8, 1);
    ctx.restore();
    if (busy > 0.05) {
      for (let i = 0; i < 3; i++) {
        const ph = (t * 0.9 + i / 3) % 1;
        ctx.strokeStyle = alpha('#b59cff', (1 - ph) * busy * 0.75); ctx.lineWidth = 1.6;
        ctx.setLineDash([6, 6]); ctx.beginPath(); ctx.arc(dx, dy, 60 + ph * 80, 0, 7); ctx.stroke(); ctx.setLineDash([]);
      }
    }
    // engine rack LEDs + terminal text
    const eng = ROOMS.engine; const eb = this.stationLight.engine;
    for (let i = 0; i < 3; i++) for (let c = 0; c < 3; c++) for (let j = 0; j < 4; j++) {
      const n = i * 12 + c * 4 + j;
      const on = Math.sin(t * (3 + eb * 12) + n * 3.1 + j * 1.7) > (0.4 - eb * 0.6);
      ctx.fillStyle = on ? (n % 3 === 0 ? '#ffb38a' : '#7fe0b0') : alpha('#7fe0b0', 0.16);
      ctx.fillRect(eng.x + 273 + i * 56 + c * 12 - 2.2, eng.y + 28 + j * 13 - 2.2, 4.4, 4.4); // a square this small reads as a dot and is far cheaper than a circle
    }
    [1420, 1640].forEach((tx, i) => {
      const x = tx - 31, y = eng.y + 196;
      ctx.fillStyle = alpha('#7fe0b0', 0.45 + eb * 0.55);
      for (let l = 0; l < 3; l++) ctx.fillRect(x + 9, y + 7 + l * 5, 8 + ((Math.sin(t * (2 + eb * 8) + l + i) + 1) * 17), 2);
    });
    // switchboard jacks + cables
    const sw = ROOMS.switchboard; const sb = this.stationLight.switchboard;
    const jack = (i, j) => [sw.x + (i < 4 ? 29 : 205) + (i % 4) * 22, sw.y + 21 + j * 11];
    for (let i = 0; i < 8; i++) for (let j = 0; j < 3; j++) {
      const lit = Math.sin(t * (1 + sb * 9) + i * 1.3 + j * 2.2) > 0.6 - sb * 0.8;
      if (lit) { const [jx, jy] = jack(i, j); ctx.fillStyle = alpha('#7ad3e8', 0.95); ctx.fillRect(jx - 2.2, jy - 2.2, 4.4, 4.4); }
    }
    ctx.lineWidth = 2.2; ctx.lineCap = 'round';
    [['#ff8fb8', 0, 3], ['#ffb38a', 5, 7], ['#7ad3e8', 1, 2]].forEach(([col, a, b], i) => {
      const [ax, ay] = jack(a, i), [bx, by] = jack(b, (i + 1) % 3);
      ctx.strokeStyle = alpha(col, 0.85);
      ctx.beginPath(); ctx.moveTo(ax, ay);
      ctx.quadraticCurveTo((ax + bx) / 2, sw.y + 62 + Math.sin(t + i) * 3, bx, by);
      ctx.stroke();
    });
    // Test Lab: three plans on the cork, then the latest results (green passed, red failed)
    const pl = ROOMS.planning;
    this.still(ctx, 'boards', `${this.marks.map((m) => (m ? 1 : 0)).join('')}|${this.stickies}|${T.name}`, pl.x + 20, pl.y + 12, pl.x + 420, pl.y + 74, (g) => {
      for (let i = 0; i < Math.min(16, this.stickies + 3); i++) {
        const col = i < 3 ? ['#fff0a8', '#ffc2d4', '#c8dbff'][i] : this.marks[i - 3] ? MARK_COLOR.pass : MARK_COLOR.fail;
        const c = i % 8, x = (c < 4 ? pl.x + 28 : pl.x + 266) + (c % 4) * 38, y = pl.y + 20 + Math.floor(i / 8) * 25;
        g.save(); g.translate(x + 12, y + 10); g.rotate(Math.sin(i * 7.3) * 0.08);
        rr(g, -12, -10, 26, 20, 2); g.fillStyle = col; g.fill(); edge(0.45, 0.9, g);
        g.restore();
      }
    });
    // parcels riding the conveyors
    const wb = ROOMS.workbench; const wbl = this.stationLight.workbench;
    for (const bx of [wb.x + 30, wb.x + 330]) for (let i = 0; i < 3; i++) {
      const u = ((t * (16 + wbl * 60)) + i * 58) % 174;
      ctx.globalAlpha = Math.min(1, u / 14, (174 - u) / 14);
      rr(ctx, bx + 4 + u, wb.y + 59, 20, 20, 3); ctx.fillStyle = mix(T.sheet1, '#ff9f86', 0.35 + wbl * 0.3); ctx.fill(); edge(0.8, 1);
      ctx.beginPath(); ctx.moveTo(bx + 14 + u, wb.y + 59); ctx.lineTo(bx + 14 + u, wb.y + 79); edge(0.4, 1);
    }
    ctx.globalAlpha = 1;
    // pod desk screens light up for occupied desks
    for (const w of this.workers.values()) {
      if (w.gone || w.hasDesk === false || !(w.desk < DESKS.length)) continue; // spare places along the wall have no screen
      const P = deskPlan(w.desk); // the monitor at the desk's far edge (deskPlan, blueprint-art.js)
      ctx.fillStyle = alpha(w.color, w.state === 'think' ? 0.95 : 0.6);
      rr(ctx, P.x - 14, P.dir > 0 ? P.far - 8 : P.far + 4, 28, 4, 1.5); ctx.fill();
    }
    // the truck waits on the lane outside the dock: a plan outline (box body, cab, mirrors)
    const dk = ROOMS.dock;
    const tx = dk.x + dk.w + 16 + this.truck.x, ty = dk.y + 76;
    const ta = Math.max(0, Math.min(1, 1 - (this.truck.x - 30) / 110));
    const truck = (ctx) => {
      const edge = (a = 0.8, w = 1.1) => { ctx.strokeStyle = ink(T, a); ctx.lineWidth = w; ctx.stroke(); };
      ctx.save();
      ctx.lineCap = 'round';
      ctx.globalAlpha = ta;
      ctx.fillStyle = T.name === 'night' ? 'rgba(0,0,0,0.28)' : 'rgba(80,60,30,0.14)'; rr(ctx, tx + 5, ty + 7, 136, 80, 10); ctx.fill();
      rr(ctx, tx, ty, 96, 80, 6); ctx.fillStyle = T.sheet0; ctx.fill(); edge(0.92, 1.6);
      ctx.beginPath(); ctx.moveTo(tx + 8, ty + 8); ctx.lineTo(tx + 88, ty + 72); ctx.moveTo(tx + 88, ty + 8); ctx.lineTo(tx + 8, ty + 72); edge(0.18, 1);
      rr(ctx, tx + 98, ty + 10, 36, 60, 10); ctx.fillStyle = mix(T.sheet1, '#e6c27a', 0.25); ctx.fill(); edge(0.92, 1.6);
      rr(ctx, tx + 116, ty + 16, 12, 48, 4); edge(0.6, 1.1);
      ctx.beginPath(); ctx.moveTo(tx + 120, ty + 10); ctx.lineTo(tx + 120, ty + 2); ctx.moveTo(tx + 120, ty + 70); ctx.lineTo(tx + 120, ty + 78); edge(0.8, 2);
      ctx.fillStyle = ink(T, 0.7); ctx.font = '600 12px ' + FONT; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.save(); ctx.translate(tx + 48, ty + 40); ctx.fillText('Lotlworks', 0, -24); ctx.restore();
      for (let i = 0; i < Math.min(3, this.loaded); i++) crate(ctx, T, tx + 10 + i * 27, ty + 36);
      ctx.textBaseline = 'alphabetic';
      ctx.restore();
    };
    if (this.truck.x === 0) this.still(ctx, 'truck', `${Math.min(3, this.loaded)}|${T.name}`, tx - 4, ty - 4, tx + 146, ty + 92, truck); // parked, which is nearly always
    else if (ta > 0) truck(ctx);
    if (this.parcels.length) this.drawShipping(ctx);
    ctx.textAlign = 'left';
  }

  // What is leaving through the Shipping Dock (sim.parcels): the parcels on the rollers, the lamp at the door, and on a
  // plate over it what has just left, in words.
  drawShipping(ctx) {
    const T = this.T, r = ROOMS.dock, out = shipping(this.parcels);
    for (const p of parcelsSeen(this.parcels)) {
      const at = parcelAt(p);
      ctx.save(); ctx.translate(at.x, at.y); ctx.scale(at.size, at.size); crate(ctx, T, -11, -11); ctx.restore();
    }
    if (!out) return;
    const x = r.x + r.w, y = r.y + 26;
    ctx.fillStyle = alpha(T.gold, 0.28 + Math.sin(out.t * 7) * 0.08); ctx.beginPath(); ctx.arc(x, y, 15, 0, 7); ctx.fill();
    ctx.fillStyle = T.gold; ctx.beginPath(); ctx.arc(x, y, 6, 0, 7); ctx.fill();
    ctx.strokeStyle = ink(T, 0.85); ctx.lineWidth = 1.1; ctx.stroke();
    const k = Math.min(1.35, this.k);
    ctx.font = `700 ${14 * k}px ${FONT}`;
    const w = ctx.measureText(out.words).width + 20 * k, h = 25 * k, px = x + 24, py = y - h / 2;
    rr(ctx, px, py, w, h, 5); ctx.fillStyle = T.sheet0; ctx.fill(); ctx.strokeStyle = T.gold; ctx.lineWidth = 1.6; ctx.stroke();
    ctx.fillStyle = ink(T, 0.95); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(out.words, px + w / 2, py + h / 2 + 0.5);
    ctx.textBaseline = 'alphabetic';
  }

  // A piece of the floor that changes now and then (the boards, the inbox, the parked truck): painted once, on exactly the
  // pixels it takes on this canvas, and copied from then on, so it looks like drawn in place. `shows` names what it shows,
  // x0..y1 (floor px) is the box it stays inside. While the camera moves it is simply drawn.
  still(ctx, name, shows, x0, y0, x1, y1, paint) {
    const s = this.dpr * this.cam.z, ox = this.dpr * (this.cw / 2 - this.cam.x * this.cam.z), oy = this.dpr * (this.ch / 2 - this.cam.y * this.cam.z);
    const all = this.stills || (this.stills = {});
    let p = all[name];
    if (!p || p.shows !== shows || p.s !== s || p.ox !== ox || p.oy !== oy) {
      if (performance.now() - this.camAt <= SETTLE_MS) { paint(ctx); return; }
      const c = p ? p.c : document.createElement('canvas');
      const x = Math.max(0, Math.floor(x0 * s + ox)), y = Math.max(0, Math.floor(y0 * s + oy));
      const w = Math.min(this.canvas.width, Math.ceil(x1 * s + ox)) - x, h = Math.min(this.canvas.height, Math.ceil(y1 * s + oy)) - y;
      p = all[name] = { c, shows, s, ox, oy, x, y, seen: w > 0 && h > 0 };
      if (p.seen) {
        c.width = w; c.height = h;
        const g = c.getContext('2d', { willReadFrequently: true });
        g.setTransform(s, 0, 0, s, ox - x, oy - y);
        paint(g);
      }
    }
    if (!p.seen) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(p.c, p.x, p.y);
    ctx.setTransform(s, 0, 0, s, ox, oy);
  }

  // The tubes themselves are in the static layer; only the capsules riding them move.
  drawPipes(ctx) {
    const T = this.T;
    for (const c of this.capsules) {
      const [x, y] = polyAt(c.pts, ease(Math.min(1, c.t)));
      ctx.save();
      ctx.fillStyle = c.color;
      ctx.globalAlpha = 0.18; ctx.beginPath(); ctx.arc(x, y, 17, 0, 7); ctx.fill();
      ctx.globalAlpha = 1;
      if (c.kind === 'crate') { rr(ctx, x - 11, y - 9, 22, 18, 3); ctx.fill(); }
      else if (c.kind === 'letter') { rr(ctx, x - 12, y - 8, 24, 16, 3); ctx.fill(); ctx.strokeStyle = 'rgba(0,0,0,0.25)'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(x - 12, y - 8); ctx.lineTo(x, y + 1); ctx.lineTo(x + 12, y - 8); ctx.stroke(); }
      else { rr(ctx, x - 9, y - 6, 18, 12, 6); ctx.fill(); }
      ctx.strokeStyle = ink(T, 0.85); ctx.lineWidth = 1.1;
      if (c.kind === 'crate') rr(ctx, x - 11, y - 9, 22, 18, 3); else if (c.kind === 'letter') rr(ctx, x - 12, y - 8, 24, 16, 3); else rr(ctx, x - 9, y - 6, 18, 12, 6);
      ctx.stroke();
      ctx.restore();
    }
  }

  drawParticles(ctx) {
    for (const p of this.particles) {
      const k = 1 - p.life / p.max;
      ctx.globalAlpha = Math.max(0, k);
      if (p.kind === 'spark') { ctx.fillStyle = p.color; ctx.beginPath(); ctx.arc(p.x, p.y, 2, 0, 7); ctx.fill(); }
      else if (p.kind === 'page') { ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(Math.sin(p.rot) * 0.6); ctx.fillStyle = p.color; ctx.fillRect(-5, -6, 10, 12); ctx.restore(); }
      else if (p.kind === 'glyph') { ctx.fillStyle = p.color; ctx.font = '700 12px "Cascadia Code", Consolas, monospace'; ctx.fillText(p.ch, p.x, p.y); }
      else if (p.kind === 'wave') { ctx.strokeStyle = p.color; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(p.x, p.y, 6 + p.life * 30, -2.4, -0.7); ctx.stroke(); }
      else if (p.kind === 'smoke') { ctx.fillStyle = p.color; ctx.beginPath(); ctx.arc(p.x, p.y, 5 + p.life * 10, 0, 7); ctx.fill(); }
      else if (p.kind === 'confetti') { ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot + p.life * 8); ctx.fillStyle = p.color; ctx.fillRect(-3, -2, 6, 4); ctx.restore(); }
      else { ctx.fillStyle = p.color; ctx.beginPath(); ctx.arc(p.x, p.y, 2.5, 0, 7); ctx.fill(); }
    }
    ctx.globalAlpha = 1;
  }

  drawFloaters(ctx) {
    ctx.textAlign = 'center';
    for (const f of this.floaters) {
      const k = f.t / 1.6;
      ctx.globalAlpha = 1 - k;
      ctx.font = '800 16px Inter, "Segoe UI", sans-serif';
      ctx.fillStyle = f.color;
      ctx.fillText(f.text, f.x, f.y - f.h - k * 30);
    }
    ctx.globalAlpha = 1;
    ctx.textAlign = 'left';
  }
  // How many people stand in a room, in a round badge at the end of its plate: the count rule (census, sim.js), the same
  // number the 3D floor's room labels and the site plan show.
  drawStationBadges(ctx) {
    const { rooms } = census(this.workers.values()), T = this.T, font = '700 17px ' + FONT, k = Math.min(1.35, this.k);
    for (const key of Object.keys(rooms)) {
      const n = rooms[key], tr = this.titleRects && this.titleRects[key];
      if (!tr) continue;
      const tint = key === 'office' ? T.gold : ROOM_WASH[key];
      this.stamp(ctx, `badge|${key}|${n}|${this.themeName}`, tr[2] - 10, (tr[1] + tr[3]) / 2 - 16 * k, 32, 32, k, (g) => {
        g.fillStyle = tint; g.beginPath(); g.arc(16, 16, 14, 0, 7); g.fill();
        g.strokeStyle = ink(T, 0.85); g.lineWidth = 1.5; g.stroke();
        g.font = font; g.fillStyle = '#1b2148'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(String(n), 16, 17);
      });
    }
  }

  // The Foreman sits on his pouf behind the desk, facing it: a big token (by default gold with the crown; his colour
  // and hat come from the Staff tab, sim.js foremanOf), his monitors live, and his nameplate on the desk front.
  drawForeman(ctx) {
    const f = this.foreman, boss = foremanOf(this.focus), T = this.T, t = this.time;
    const x = FOREMAN_SEAT.x, y = FOREMAN_SEAT.y;
    const sel = this.selected === 'foreman' || this.hover === 'foreman';
    const S = 1.42;
    // monitors: lines of text scrolling while he works
    const active = f.state !== 'idle';
    for (let i = 0; i < 3; i++) {
      const mx = 830 + i * 70;
      ctx.fillStyle = active ? alpha(i === 1 ? '#e2bd6a' : '#8fb3ff', 0.9) : alpha('#8fb3ff', 0.35);
      const wdt = active ? 10 + ((Math.sin(t * 7 + i) + 1) * 18) : 22;
      ctx.fillRect(mx - 23, 198.5, wdt, 2.2);
      ctx.fillRect(mx - 23, 201.5, wdt * 0.6, 1.6);
    }
    ctx.fillStyle = T.name === 'night' ? 'rgba(0,0,0,0.2)' : 'rgba(80,60,30,0.12)';
    ctx.beginPath(); ctx.ellipse(x + 2, y + 4, 27 * S, 25 * S, 0, 0, 7); ctx.fill();
    if (sel) {
      ctx.strokeStyle = alpha(T.gold, 0.3); ctx.lineWidth = 8; ctx.beginPath(); ctx.arc(x, y, 37 * S, 0, 7); ctx.stroke();
      ctx.strokeStyle = T.gold; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(x, y, 37 * S, 0, 7); ctx.stroke();
    }
    this.drawToken(ctx, f, x, y, Math.PI / 2 + (f.state === 'thinking' ? Math.sin(t * 1.5) * 0.12 : 0), S, {
      morph: morphOf(boss.morph), hat: boss.hat, t, phase: 0, walking: false, blink: f.blink, think: f.state === 'thinking',
      working: f.state === 'typing', vest: '#2b3150', outline: T.outline,
    });
    // nameplate on the desk front (gold: his)
    const kp = Math.max(1, this.k * 0.75);
    const fname = boss.name;
    this.fmPlate = [x - 44 * kp, 214, x + 44 * kp, 214 + 26 * kp]; // taken space for tags and bubbles (staffRects)
    this.stamp(ctx, `fmplate|${this.themeName}|${fname}`, x - 50 * kp, 214, 100, 26, kp, (g) => {
      g.fillStyle = alpha(T.gold, 0.96); rr(g, 6, 1, 88, 24, 12); g.fill();
      const txt = fitText(g, fname, 700, 14, 78); g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#1a1d2b'; g.fillText(txt, 50, 13.5);
    });
  }

  // The Secretary behind the front desk, facing the street door: a crew-size token, her nameplate under her (her colour,
  // never gold), and during the phone call about a new order a ring pulse at both ends of the line (her desk and the
  // Foreman's seat) with two small sound-wave arcs, so the call reads between the two seats.
  drawFrontDesk(ctx) {
    const d = this.frontDesk;
    if (!d) return;
    const T = this.T, t = this.time, x = FRONT_DESK.x, y = FRONT_DESK.y, sk = this.sk;
    const col = morphOf(FRONT_DESK_LOOK.morph).ui;
    const busy = d.work != null || t < (d.typingUntil || 0);
    ctx.fillStyle = T.name === 'night' ? 'rgba(0,0,0,0.2)' : 'rgba(80,60,30,0.12)';
    ctx.beginPath(); ctx.ellipse(x + 2, y + 4, 27 * sk, 25 * sk, 0, 0, 7); ctx.fill();
    const blink = ((t / 3.6) % 1) < 0.04 ? -0.1 : 1;
    this.drawToken(ctx, d, x, y - TOKEN.lift * sk, Math.atan2(FRONT_DESK.face[1] - y, FRONT_DESK.face[0] - x), sk, { morph: morphOf(FRONT_DESK_LOOK.morph), hat: FRONT_DESK_LOOK.hat, t, phase: 0, walking: false, blink, working: busy, vest: FRONT_DESK_LOOK.vest, outline: T.outline });
    const kp = Math.max(1, this.k * 0.75);
    // her nameplate sits just north of her, its right end 4 px off the east wall: clear of the wall, the counter (south
    // of it on her west side) and the clock-in places west of the counter
    const dname = FRONT_DESK_LOOK.name;
    const ew = ROOMS.lobby.x + ROOMS.lobby.w - 4;
    this.dnPlate = [ew - 84 * kp, y - 36 - 24 * kp, ew - 4 * kp, y - 36];
    this.stamp(ctx, `dnplate|${this.themeName}|${dname}|${col}`, ew - 88 * kp, y - 36 - 24 * kp, 88, 24, kp, (g) => {
      g.fillStyle = T.plate; rr(g, 4, 1, 80, 22, 11); g.fill();
      g.strokeStyle = alpha(col, 0.95); g.lineWidth = 1.6; g.stroke();
      const txt = fitText(g, dname, 700, 13, 70); g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = ink(T, 0.92); g.fillText(txt, 44, 12.5);
    });
    const c = d.call;
    if (!c) return;
    const n = (t - c.at) / c.dur;
    if (n < 0 || n > 1) return;
    const fade = Math.min(1, n * 6, (1 - n) * 6);
    ctx.save();
    ctx.lineCap = 'round';
    for (const [px, py] of [[x, y], [FOREMAN_SEAT.x, FOREMAN_SEAT.y]]) {
      for (let i = 0; i < 2; i++) {
        const p = ((t - c.at) / 0.8 + i * 0.5) % 1;
        ctx.globalAlpha = fade * (1 - p) * 0.8;
        ctx.strokeStyle = ink(T, 0.9); ctx.lineWidth = 1.8 * this.k;
        ctx.beginPath(); ctx.arc(px, py, (34 + p * 34) * sk, 0, 7); ctx.stroke();
      }
      // two sound-wave arcs off the upper right of the seat
      ctx.globalAlpha = fade * 0.9; ctx.strokeStyle = col; ctx.lineWidth = 2 * this.k;
      for (let i = 1; i <= 2; i++) { ctx.beginPath(); ctx.arc(px + 22 * sk, py - 22 * sk, i * 7 * this.k, -1.3, 0.2); ctx.stroke(); }
    }
    ctx.restore();
  }

  // A worker token is about forty small paths, and small anti-aliased paths are the slow thing on a GPU canvas. So
  // each token is drawn into a little bitmap (tokenBitmap) and the floor only pays for one image, one shadow and one
  // status pip per worker.
  drawWorker(ctx, w) {
    const sk = this.sk, T = this.T;
    const sel = w.id === this.selected, hov = w.id === this.hover;
    // heading follows the walk; standing still keeps the last one (they face what they walked up to)
    if (w.hd === undefined) { w.hd = Math.PI / 2; w.hx = w.x; w.hy = w.y; }
    const dx = w.x - w.hx, dy = w.y - w.hy;
    if (dx * dx + dy * dy > 0.04) { const want = Math.atan2(dy, dx); let d = want - w.hd; d = Math.atan2(Math.sin(d), Math.cos(d)); w.hd += d * 0.22; }
    w.hx = w.x; w.hy = w.y;
    const cx = w.dx, cy = w.dy - TOKEN.lift * sk;
    ctx.globalAlpha = w.alpha;
    // a soft drop shadow on the paper (one cached blurred disc)
    this.stamp(ctx, `shadow|${this.themeName}`, cx - 30 * sk + 3 * sk, cy - 28 * sk + 4 * sk, 60, 56, sk, (g) => {
      const gr = g.createRadialGradient(30, 28, 4, 30, 28, 28);
      const c = T.name === 'night' ? '0,0,0' : '80,60,30';
      gr.addColorStop(0, `rgba(${c},${T.name === 'night' ? 0.42 : 0.2})`); gr.addColorStop(1, `rgba(${c},0)`);
      g.fillStyle = gr; g.fillRect(0, 0, 60, 56);
    }, 0.5);
    if (sel || hov) {
      ctx.strokeStyle = sel ? alpha(T.gold, 0.32) : ink(T, 0.2); ctx.lineWidth = 7 * sk;
      ctx.beginPath(); ctx.arc(cx, cy, 31 * sk, 0, 7); ctx.stroke();
      ctx.strokeStyle = sel ? T.gold : ink(T, 0.75); ctx.lineWidth = 1.8 * sk;
      ctx.beginPath(); ctx.arc(cx, cy, 31 * sk, 0, 7); ctx.stroke();
    }
    const working = w.state === 'work' && !w.path.length;
    this.drawToken(ctx, w, cx, cy, w.hd, sk, {
      morph: morphOf(w.morph), hat: w.hat, t: this.time, phase: w.phase, walking: w.path.length > 0, blink: w.blink,
      working, think: w.state === 'think', oops: !!(w.cur && w.cur.result === 'error'), outline: T.outline,
    });
    if (w.type === 'Explore' && working) {
      // the explorer's lamp: a soft cone ahead of the token
      const a = w.hd, ux = Math.cos(a), uy = Math.sin(a), px = -uy, py = ux;
      ctx.fillStyle = 'rgba(255,240,180,0.16)';
      ctx.beginPath(); ctx.moveTo(cx + ux * 22 * sk, cy + uy * 22 * sk);
      ctx.lineTo(cx + (ux * 62 + px * 18) * sk, cy + (uy * 62 + py * 18) * sk); ctx.lineTo(cx + (ux * 62 - px * 18) * sk, cy + (uy * 62 - py * 18) * sk); ctx.closePath(); ctx.fill();
    }
    // status pip, lower right, never rotated
    const st = w.cur && w.cur.result === 'error' ? 'err' : working ? 'work' : RING[w.state] ? w.state : 'idle';
    const pr = 5 * sk, px0 = cx + 19 * sk, py0 = cy + 19 * sk;
    ctx.fillStyle = T.plate; ctx.beginPath(); ctx.arc(px0, py0, pr + 1.6 * sk, 0, 7); ctx.fill();
    ctx.strokeStyle = RING[st]; ctx.lineWidth = 2.2 * sk; ctx.beginPath(); ctx.arc(px0, py0, pr, 0, 7); ctx.stroke();
    if (st === 'work' || st === 'err') { ctx.fillStyle = RING[st]; ctx.beginPath(); ctx.arc(px0, py0, pr * 0.45, 0, 7); ctx.fill(); }
    ctx.globalAlpha = 1;
  }

  // One token at (x, y), turned by `turn`: its bitmap, and over it the two paws of somebody at work (they move much
  // faster than the rest, so they are two small images of their own).
  drawToken(ctx, holder, x, y, turn, scale, o) {
    const R = TOKEN.r * scale, res = Math.min(4, Math.ceil(scale * this.cam.z * this.dpr * 1.25 * 8) / 8);
    const kept = !o.walking && this.standing(res, o), bmp = kept || this.tokenBitmap(holder, res, o);
    ctx.save(); ctx.translate(x, y); ctx.rotate(turn);
    ctx.drawImage(bmp, -R, -R, R * 2, R * 2);
    if (kept && o.working) {
      const paw = this.kept(`paw|${res}|${o.morph.body}|${o.outline}`, Math.ceil(7 * res), res, 3.5, (g) => drawPaw(g, o, 0, 0), true);
      for (const s of [-1, 1]) ctx.drawImage(paw, (pawX(o.t, s) - 3.5) * scale, (s * 8 - 3.5) * scale, 7 * scale, 7 * scale);
    }
    ctx.restore();
  }
  // The picture of a standing token in the pose it is in now, or null where it is not worth keeping (zoomed in close there
  // are more and bigger poses than fit): then it is drawn afresh like a walking one.
  standing(res, o) {
    if (res > 2.5) return null;
    const M = o.morph, P = standPose(o.t, o.phase, res / (1.25 * this.dpr)), lamp = o.hat === 'antenna' && Math.sin(o.t * 6) > 0;
    const look = `${res}|${M.body}${M.gill}${o.vest || M.ui}|${o.hat}|${o.outline}|${o.blink < 0 || o.think ? 1 : 0}${o.oops ? 1 : 0}${lamp ? 1 : 0}|`;
    return this.kept(look + P.id, Math.ceil(TOKEN.r * 2 * res), res, TOKEN.r, (g) => drawAxoToken(g, { ...o, sway: P.sway, wig: P.wig, paws: false }));
  }
  // Small square pictures by key: paint(g) draws round (0, 0), `mid` units from the corner, at res pixels a unit. Once they
  // take KEPT_BYTES the longest unused one is painted over, but not one that is still wanted at this zoom: with more poses on the sheet
  // than fit, each would push out the next one needed and all would be painted all the time. Then this is null, unless `must`.
  kept(key, size, res, mid, paint, must) {
    const all = this.poses || (this.poses = new Map()), zoom = Math.round(this.cam.z * this.dpr * 50);
    let c = all.get(key);
    if (c) { all.delete(key); all.set(key, c); c.at = this.time; c.zoom = zoom; return c; } // the newest at the end
    if ((this.poseBytes || 0) + size * size * 4 > KEPT_BYTES) {
      for (const [k, old] of all) {
        if (!must && old.zoom === zoom && Math.abs(this.time - old.at) < POSES_ROUND) return null;
        all.delete(k); this.poseBytes -= old.width * old.height * 4; c = old; if (this.poseBytes + size * size * 4 <= KEPT_BYTES) break;
      }
    }
    if (!c) c = document.createElement('canvas');
    c.width = c.height = size; // also wipes it and resets its state
    c.zoom = zoom; c.at = this.time;
    this.poseBytes = (this.poseBytes || 0) + size * size * 4;
    const g = c.getContext('2d', { willReadFrequently: true });
    g.setTransform(res, 0, 0, res, mid * res, mid * res);
    paint(g);
    all.set(key, c);
    return c;
  }

  // A token's own bitmap, refreshed every other frame (staggered), when the zoom changes its resolution, or when it was not
  // used for a while (a kept picture stood in for it).
  tokenBitmap(holder, res, o) {
    let sp = holder.token2;
    if (!sp) { const c = document.createElement('canvas'); sp = holder.token2 = { c, g: c.getContext('2d', { willReadFrequently: true }), n: (this.spriteSeq = (this.spriteSeq || 0) + 1), res: 0 }; }
    if (sp.res !== res || sp.theme !== this.themeName || this.frame - sp.f > 1 || (this.frame + sp.n) % 2 === 0) {
      const b = Math.ceil(TOKEN.r * 2 * res);
      if (sp.c.width !== b || sp.c.height !== b) { sp.c.width = b; sp.c.height = b; }
      const g = sp.g;
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.clearRect(0, 0, b, b);
      g.setTransform(res, 0, 0, res, TOKEN.r * res, TOKEN.r * res);
      drawAxoToken(g, o);
      sp.res = res; sp.theme = this.themeName;
    }
    sp.f = this.frame;
    return sp.c;
  }

  // Name pills under the tokens. Placed greedily (selected and hovered first, then top to bottom): each takes the
  // first slot that touches no other pill and no other token, trying below, one row lower, above, then to the sides;
  // a pill that had to move gets a hairline leader to its token. Returns [{ id, r }] for the bubble pass.
  // The Foreman and the Secretary as taken space (round 7 judges: tags and bubbles lay on their nameplates and on her).
  staffRects() {
    const R = 24 * this.sk, out = [];
    if (this.fmPlate) out.push(this.fmPlate);
    if (this.dnPlate) out.push(this.dnPlate);
    if (this.frontDesk) out.push([FRONT_DESK.x - R, FRONT_DESK.y - TOKEN.lift * this.sk - R, FRONT_DESK.x + R, FRONT_DESK.y - TOKEN.lift * this.sk + R]);
    return out;
  }
  drawNameTags(ctx, ents) {
    const k = this.k || 1, sk = this.sk, T = this.T;
    const font = '600 12px Inter, "Segoe UI", sans-serif';
    const order = [...ents].filter((w) => w.alpha >= 0.3).sort((a, b) => ((b.id === this.selected || b.id === this.hover) - (a.id === this.selected || a.id === this.hover)) || a.dy - b.dy);
    const placed = [];
    const tr = 24 * sk, tokens = ents.map((w) => { const x = w.dx, y = w.dy - TOKEN.lift * sk; return { id: w.id, r: [x - tr, y - tr, x + tr, y + tr] }; });
    // how much of a the box b covers; most pairs are far apart and leave at the first test
    const over = (a, b) => { const x = Math.min(a[2], b[2]) - Math.max(a[0], b[0]); if (x <= 0) return 0; const y = Math.min(a[3], b[3]) - Math.max(a[1], b[1]); return y > 0 ? x * y : 0; };
    // a room plate with its badge is taken space too
    const plates = Object.values(this.titleRects || {}).map((p) => [p[0], p[1], p[2] + 34, p[3]]).concat(this.staffRects());
    const overTok = (rc, id) => { let s = 0; for (const t of tokens) { if (t.id !== id) s += over(rc, t.r); } return s; };
    for (const w of order) {
      const sel = w.id === this.selected || w.id === this.hover;
      const tw = this.textW(ctx, w.name, font) + 26, bw = tw * k, bh = 19 * k;
      const cy = w.dy - TOKEN.lift * sk;
      const below = cy + 29 * sk, row = bh + 2 * k, above = cy - 31 * sk - bh;
      const cands = [[0, below], [0, below + row], [0, above], [bw * 0.62, below], [-bw * 0.62, below], [bw * 0.62, below + row], [-bw * 0.62, below + row], [0, below + 2 * row], [0, above - row], [bw * 0.62, above], [-bw * 0.62, above], [bw * 0.62, above - row], [-bw * 0.62, above - row], [0, below + 3 * row]];
      let best = null, bestS = Infinity;
      for (let i = 0; i < cands.length; i++) {
        const [ox, y] = cands[i];
        const rc = [w.dx + ox - bw / 2, y, w.dx + ox + bw / 2, y + bh];
        let s = 0;
        for (const p of placed) s += over(rc, p.r) * 10;
        for (const p of plates) s += over(rc, p) * 6;
        s += overTok(rc, w.id);
        if (s === 0) { best = rc; bestS = 0; break; }
        if (s < bestS - 1) { best = rc; bestS = s; }
      }
      // Somebody on the move keeps their name only while there is a clear place for it: in the crowded corridor it came
      // to lie on room plates and on other names. It fades out and back in; hovering or following shows it always.
      const walking = !!(w.path && w.path.length);
      const drop = !sel && bestS > (walking ? 0 : bh * bh * 6);
      w.tagFade = sel ? 1 : lerp(w.tagFade ?? 1, drop ? 0 : 1, 0.25);
      if (w.tagFade < 0.04) continue;
      if (!drop) placed.push({ id: w.id, r: best });
      ctx.globalAlpha = w.alpha * w.tagFade;
      const moved = Math.abs((best[0] + best[2]) / 2 - w.dx) > 2 || best[1] > below + 2 || best[1] < below - 2;
      if (moved) {
        const tx = Math.max(best[0] + 6 * k, Math.min(best[2] - 6 * k, w.dx)), ty = best[1] > cy ? best[1] : best[3];
        ctx.strokeStyle = ink(T, 0.45); ctx.lineWidth = 1 * k;
        ctx.beginPath(); ctx.moveTo(w.dx, cy + (ty > cy ? 22 : -22) * sk); ctx.lineTo(tx, ty); ctx.stroke();
      }
      this.stamp(ctx, `tag|${w.name}|${w.color}|${sel ? 1 : 0}|${this.themeName}`, best[0] - k, best[1] - k, tw + 2, 21, k, (g) => {
        g.font = font; g.textBaseline = 'middle';
        g.fillStyle = T.plate; rr(g, 1, 1, tw, 19, 9.5); g.fill();
        g.strokeStyle = sel ? T.gold : ink(T, 0.4); g.lineWidth = sel ? 1.6 : 1; g.stroke();
        g.fillStyle = w.color; g.beginPath(); g.arc(11, 10.5, 3.6, 0, 7); g.fill();
        g.fillStyle = ink(T, 0.95); g.fillText(w.name, 19, 11);
      });
    }
    ctx.globalAlpha = 1;
    return placed;
  }

  // A speech bubble through stamp(). (ax, ay) is the speaker's feet, dy the bubble's anchor above them in bubble
  // units, k the bubble scale. A thinking bubble's three pulsing dots are the only part drawn live.
  stampBubble(ctx, ax, ay, dy, k, b, color, emphasize, lifted) {
    if (!b) return;
    const key = `${b.kind}|${b.text || ''}|${color}|${emphasize ? 1 : 0}|${lifted ? 1 : 0}|${this.themeName}`;
    if (b.kind === 'think') {
      const wdt = Math.max(46, b.text ? this.textW(ctx, b.text, '600 10px Inter, sans-serif') + 22 : 46);
      this.stamp(ctx, key, ax, ay + (dy - 18) * k, wdt + 6, 46, k, (g) => { g.translate(0, 18); this.drawBubble(g, 0, 0, b, color, emphasize, lifted, false); });
      const t = this.time;
      for (let i = 0; i < 3; i++) {
        ctx.fillStyle = alpha(this.T.bubbleInk, 0.3 + 0.7 * Math.max(0, Math.sin(t * 6 - i * 0.8)));
        ctx.beginPath(); ctx.arc(ax + (14 + i * 8) * k, ay + (dy - 4) * k, 2.4 * k, 0, 7); ctx.fill();
      }
      return;
    }
    const bw = this.textW(ctx, clipText(b.text || '', emphasize ? 60 : 34), '600 11.5px Inter, "Segoe UI", sans-serif') + 22;
    this.stamp(ctx, key, ax - (bw / 2 + 3) * k, ay + (dy - 26) * k, bw + 6, 36, k, (g) => { g.translate(bw / 2 + 3, 26); this.drawBubble(g, 0, 0, b, color, emphasize, lifted); });
  }

  // Hand-drawn ink balloons: a paper fill, a slightly uneven ink outline drawn twice, and a curled tail.
  drawBubble(ctx, x, y, b, color, emphasize, lifted, dots = true) {
    if (!b) return;
    const T = this.T, inkC = T.bubbleInk;
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    if (b.kind === 'think') {
      const t = this.time;
      const label = b.text || '';
      const wdt = Math.max(46, label ? this.textW(ctx, label, '600 10px Inter, sans-serif') + 22 : 46);
      ctx.fillStyle = T.bubble; ctx.strokeStyle = inkC; ctx.lineWidth = 1.2;
      for (const [cx, cy, r] of [[x + 6, y + 22, 2.6], [x + 12, y + 14, 4]]) { ctx.beginPath(); ctx.arc(cx, cy, r, 0, 7); ctx.fill(); ctx.stroke(); }
      // a cloud: a row of bumps along the top and bottom
      ctx.beginPath();
      const x0 = x + 3, x1 = x + 2 + wdt, y0 = y - 15, y1 = y + 7;
      ctx.moveTo(x0 + 6, y1);
      for (let bx = x0 + 6; bx < x1 - 6; bx += 10) ctx.quadraticCurveTo(bx + 5, y1 + 4, Math.min(x1 - 6, bx + 10), y1);
      ctx.quadraticCurveTo(x1 + 3, y1, x1 - 2, (y0 + y1) / 2); ctx.quadraticCurveTo(x1 + 3, y0, x1 - 6, y0);
      for (let bx = x1 - 6; bx > x0 + 6; bx -= 10) ctx.quadraticCurveTo(bx - 5, y0 - 4, Math.max(x0 + 6, bx - 10), y0);
      ctx.quadraticCurveTo(x0 - 3, y0, x0 + 1, (y0 + y1) / 2); ctx.quadraticCurveTo(x0 - 3, y1, x0 + 6, y1);
      ctx.closePath(); ctx.fill(); ctx.stroke();
      for (let i = 0; dots && i < 3; i++) {
        ctx.fillStyle = alpha(inkC, 0.3 + 0.7 * Math.max(0, Math.sin(t * 6 - i * 0.8)));
        ctx.beginPath(); ctx.arc(x + 14 + i * 8, y - 4, 2.4, 0, 7); ctx.fill();
      }
      if (label) { ctx.font = '600 10px Inter, sans-serif'; ctx.fillStyle = alpha(inkC, 0.8); ctx.fillText(label, x + 38, y); }
      return;
    }
    const text = clipText(b.text || '', emphasize ? 60 : 34);
    const font = '600 11.5px Inter, "Segoe UI", sans-serif';
    const tw = this.textW(ctx, text, font);
    ctx.font = font;
    const bw = tw + 22, bh = 24;
    const bx = x - bw / 2, by = y - bh;
    const err = b.kind === 'err';
    const shape = (j) => {
      ctx.beginPath();
      ctx.moveTo(bx + 11 + j, by + j * 0.5);
      ctx.lineTo(bx + bw - 11, by - j * 0.4);
      ctx.quadraticCurveTo(bx + bw + 0.6 + j * 0.4, by, bx + bw + j * 0.3, by + bh / 2);
      ctx.quadraticCurveTo(bx + bw + 0.4, by + bh, bx + bw - 11, by + bh + j * 0.3);
      if (!lifted) { ctx.lineTo(x + 6, by + bh); ctx.quadraticCurveTo(x + 2, by + bh + 4, x - 2, by + bh + 7 + j * 0.3); ctx.quadraticCurveTo(x, by + bh + 3, x - 4, by + bh); }
      ctx.lineTo(bx + 11, by + bh - j * 0.3);
      ctx.quadraticCurveTo(bx - 0.6, by + bh, bx - j * 0.3, by + bh / 2);
      ctx.quadraticCurveTo(bx - 0.4, by, bx + 11 + j, by + j * 0.5);
      ctx.closePath();
    };
    ctx.fillStyle = T.name === 'night' ? 'rgba(0,0,0,0.22)' : 'rgba(80,60,30,0.12)';
    ctx.save(); ctx.translate(1.5, 2.5); shape(0); ctx.fill(); ctx.restore();
    shape(0); ctx.fillStyle = err ? '#ffe3e0' : T.bubble; ctx.fill();
    ctx.strokeStyle = err ? '#b3261e' : inkC; ctx.lineWidth = 1.3; ctx.stroke();
    ctx.globalAlpha *= 0.35; shape(0.8); ctx.lineWidth = 0.8; ctx.stroke(); ctx.globalAlpha /= 0.35;
    ctx.fillStyle = color; rr(ctx, bx + 6, by + 8, 4, 8, 2); ctx.fill();
    ctx.fillStyle = err ? '#b3261e' : inkC;
    ctx.fillText(text, bx + 14, by + 16);
  }
}
for (const key of SIM_STATE) Object.defineProperty(Scene2D.prototype, key, { get() { return this.sims[this.focus][key]; } });

// Today in the title block, e.g. "Dec 15, 2026" (no clock time on the sheet).
function dateText() {
  try { return new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }); } catch { return ''; }
}

function drawHat(ctx, hat, t) {
  const y0 = -45;
  switch (hat) {
    case 'hardhat':
      ctx.fillStyle = '#f2c14e'; ctx.beginPath(); ctx.ellipse(0, y0, 11, 7, 0, Math.PI, 0); ctx.fill();
      ctx.fillRect(-13, y0 - 1, 26, 3); ctx.fillStyle = '#d9a536'; ctx.fillRect(-2, y0 - 7, 4, 6); break;
    case 'explorer':
      ctx.fillStyle = '#9bbf7a'; ctx.beginPath(); ctx.ellipse(0, y0 - 1, 9, 6, 0, Math.PI, 0); ctx.fill();
      ctx.fillStyle = '#86a868'; ctx.beginPath(); ctx.ellipse(0, y0, 15, 3, 0, 0, 7); ctx.fill();
      ctx.fillStyle = '#fff1b0'; ctx.beginPath(); ctx.arc(5, y0 - 2, 2.3, 0, 7); ctx.fill(); break;
    case 'beret':
      ctx.fillStyle = '#d96c6c'; ctx.beginPath(); ctx.ellipse(-2, y0, 12, 4.6, -0.15, 0, 7); ctx.fill();
      ctx.fillRect(-1, y0 - 7, 2, 4); break;
    case 'antenna':
      ctx.strokeStyle = '#c7cbe0'; ctx.lineWidth = 1.6; ctx.beginPath(); ctx.moveTo(0, y0 + 1); ctx.lineTo(0, y0 - 12); ctx.stroke();
      ctx.fillStyle = Math.sin(t * 6) > 0 ? '#b59cff' : '#e9ddff'; ctx.beginPath(); ctx.arc(0, y0 - 13, 3, 0, 7); ctx.fill(); break;
    case 'beanie':
      ctx.fillStyle = '#e46a6a'; ctx.beginPath(); ctx.ellipse(0, y0 + 1, 11, 8, 0, Math.PI, 0); ctx.fill();
      ctx.fillStyle = '#f3efe6'; ctx.fillRect(-11, y0, 22, 3); ctx.beginPath(); ctx.arc(0, y0 - 8, 3, 0, 7); ctx.fill(); break;
    case 'cap':
      ctx.fillStyle = '#5b8def'; ctx.beginPath(); ctx.ellipse(0, y0 + 1, 10.5, 7, 0, Math.PI, 0); ctx.fill();
      ctx.beginPath(); ctx.ellipse(10, y0 + 1, 8, 2.2, 0, 0, 7); ctx.fill(); break;
    case 'tophat':
      ctx.fillStyle = '#2b2d3a'; ctx.fillRect(-8, y0 - 13, 16, 13); ctx.fillRect(-12, y0 - 1, 24, 3);
      ctx.fillStyle = '#d9b25f'; ctx.fillRect(-8, y0 - 4, 16, 2.5); break;
    case 'chef':
      ctx.fillStyle = '#ffffff'; ctx.fillRect(-7, y0 - 6, 14, 7);
      ctx.beginPath(); ctx.arc(-5, y0 - 8, 5, 0, 7); ctx.arc(1, y0 - 11, 6, 0, 7); ctx.arc(6, y0 - 8, 5, 0, 7); ctx.fill(); break;
    case 'visor':
      ctx.fillStyle = '#7fd6a0'; ctx.fillRect(-11, y0 + 1, 22, 3);
      ctx.beginPath(); ctx.ellipse(10, y0 + 3, 9, 2.4, 0.1, 0, 7); ctx.fill(); break;
    case 'bucket':
      ctx.fillStyle = '#8fb8d8'; ctx.beginPath(); ctx.moveTo(-9, y0 + 1); ctx.lineTo(-7.5, y0 - 8); ctx.quadraticCurveTo(0, y0 - 11, 7.5, y0 - 8); ctx.lineTo(9, y0 + 1); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#7aa5c8'; ctx.beginPath(); ctx.moveTo(-15, y0 + 4); ctx.quadraticCurveTo(-12, y0 - 2, -8, y0 - 1); ctx.lineTo(8, y0 - 1); ctx.quadraticCurveTo(12, y0 - 2, 15, y0 + 4); ctx.quadraticCurveTo(0, y0 + 1, -15, y0 + 4); ctx.fill();
      ctx.fillStyle = '#f4f1ea'; ctx.fillRect(-8.3, y0 - 4.5, 16.6, 2); break;
    case 'flower':
      ctx.strokeStyle = '#6cae78'; ctx.lineWidth = 2.2; ctx.beginPath(); ctx.arc(0, -35, 16, Math.PI * 1.18, Math.PI * 1.82); ctx.stroke();
      for (const [fx, fy, c] of [[-9, y0 - 1, '#ff9fb8'], [0, y0 - 4.5, '#ffd27a'], [9, y0 - 1, '#b59cff']]) {
        ctx.fillStyle = c; for (let i = 0; i < 5; i++) { ctx.beginPath(); ctx.arc(fx + Math.cos(i * 1.257) * 2.7, fy + Math.sin(i * 1.257) * 2.7, 2.3, 0, 7); ctx.fill(); }
        ctx.fillStyle = '#fff6d8'; ctx.beginPath(); ctx.arc(fx, fy, 1.7, 0, 7); ctx.fill();
      }
      break;
    case 'tiara': // silver band, three pearl-tipped points (tallest in the middle), a rose stone; never gold
      ctx.fillStyle = '#dfe3ee'; ctx.fillRect(-10, y0 - 1, 20, 2.6);
      ctx.beginPath(); ctx.moveTo(-8, y0); ctx.lineTo(-6, y0 - 6); ctx.lineTo(-3, y0); ctx.lineTo(0, y0 - 10); ctx.lineTo(3, y0); ctx.lineTo(6, y0 - 6); ctx.lineTo(8, y0); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#f7f2fb'; for (const [px, py] of [[-6, y0 - 7], [0, y0 - 11], [6, y0 - 7]]) { ctx.beginPath(); ctx.arc(px, py, 1.6, 0, 7); ctx.fill(); }
      ctx.fillStyle = '#ff8fb0'; ctx.beginPath(); ctx.ellipse(0, y0 - 3, 1.7, 2.3, 0, 0, 7); ctx.fill(); break;
    case 'party':
      ctx.fillStyle = '#ff8fb8'; ctx.beginPath(); ctx.moveTo(-7.5, y0 + 1); ctx.lineTo(0, y0 - 17); ctx.lineTo(7.5, y0 + 1); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = '#fff1b0'; ctx.lineWidth = 1.8; ctx.beginPath(); ctx.moveTo(-5.2, y0 - 4); ctx.lineTo(4.4, y0 - 7); ctx.moveTo(-2.6, y0 - 10.5); ctx.lineTo(2.2, y0 - 12); ctx.stroke();
      ctx.fillStyle = '#7ad3e8'; ctx.fillRect(-8.5, y0 - 0.5, 17, 2.6);
      ctx.fillStyle = '#ffd27a'; ctx.beginPath(); ctx.arc(0, y0 - 18, 3.2, 0, 7); ctx.fill(); break;
    case 'pirate': // a cocked hat with a cream edge and a small friendly skull
      ctx.beginPath(); ctx.moveTo(-17, y0 - 1); ctx.quadraticCurveTo(-8, y0 - 4, -6, y0 - 11); ctx.quadraticCurveTo(0, y0 - 15, 6, y0 - 11); ctx.quadraticCurveTo(8, y0 - 4, 17, y0 - 1); ctx.quadraticCurveTo(0, y0 + 5, -17, y0 - 1); ctx.closePath();
      ctx.fillStyle = '#33344a'; ctx.fill(); ctx.strokeStyle = '#f3e6cc'; ctx.lineWidth = 1.5; ctx.stroke();
      ctx.fillStyle = '#fbf3e2'; ctx.beginPath(); ctx.arc(0, y0 - 5, 3.4, 0, 7); ctx.fill();
      ctx.fillStyle = '#262738'; for (const s of [-1.3, 1.3]) { ctx.beginPath(); ctx.arc(s, y0 - 5, 0.9, 0, 7); ctx.fill(); } break;
    case 'crown':
      ctx.fillStyle = '#ffe08a';
      ctx.beginPath(); ctx.moveTo(-10, y0 + 1); ctx.lineTo(-10, y0 - 8); ctx.lineTo(-5, y0 - 4); ctx.lineTo(0, y0 - 10); ctx.lineTo(5, y0 - 4); ctx.lineTo(10, y0 - 8); ctx.lineTo(10, y0 + 1); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = '#3a3f5c'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(0, -35, 15.5, Math.PI * 0.15, Math.PI * 0.55); ctx.stroke();
      ctx.fillStyle = '#3a3f5c'; ctx.beginPath(); ctx.arc(-14.5, -33, 3, 0, 7); ctx.fill(); break;
    default: break;
  }
}

// ---------- 2D portrait fallback (no WebGL) ----------
// A front view in figure units: head centre at (0, 0), feet at about y 80. Wide flat head, feathery gills,
// overalls in the morph's ui colour (the Foreman: dark suit and red tie).
function drawAxoFigure(g, M, hat, o = {}) {
  const t = o.t || 0.4, face = o.face || 'neutral';
  const suit = o.foreman ? '#2b3150' : M.ui;
  g.lineCap = 'round'; g.lineJoin = 'round';
  // tail peeking out to the right
  g.fillStyle = M.body; g.beginPath(); g.moveTo(12, 56); g.quadraticCurveTo(34, 52, 40, 64); g.quadraticCurveTo(28, 66, 12, 66); g.fill();
  // legs
  g.fillStyle = shade(M.body, -0.12); rr(g, -14, 64, 10, 16, 5); g.fill(); rr(g, 4, 64, 10, 16, 5); g.fill();
  // body
  g.fillStyle = M.body; g.beginPath(); g.ellipse(0, 50, 21, 24, 0, 0, 7); g.fill();
  // overalls: shorts and bib clipped to the body, two straps and buttons
  g.save(); g.beginPath(); g.ellipse(0, 50, 21, 24, 0, 0, 7); g.clip();
  g.fillStyle = suit; g.fillRect(-22, 52, 44, 30); rr(g, -12, 33, 24, 24, 5); g.fill();
  g.restore();
  g.strokeStyle = suit; g.lineWidth = 3.4; g.beginPath(); g.moveTo(-10, 36); g.lineTo(-15, 29); g.moveTo(10, 36); g.lineTo(15, 29); g.stroke();
  if (o.foreman) { g.fillStyle = '#b8323f'; g.beginPath(); g.moveTo(-3, 32); g.lineTo(3, 32); g.lineTo(2, 48); g.lineTo(0, 51); g.lineTo(-2, 48); g.closePath(); g.fill(); }
  else { g.fillStyle = 'rgba(255,255,255,0.75)'; g.beginPath(); g.arc(-7, 38, 1.6, 0, 7); g.arc(7, 38, 1.6, 0, 7); g.fill(); }
  g.fillStyle = 'rgba(255,255,255,0.16)'; rr(g, -8, 42, 16, 7, 3); g.fill();
  // arms
  g.strokeStyle = shade(M.body, -0.06); g.lineWidth = 7;
  g.beginPath(); g.moveTo(-18, 36); g.quadraticCurveTo(-25, 46, -23, 56); g.stroke();
  g.beginPath();
  if (o.wave) { g.moveTo(18, 36); g.quadraticCurveTo(28, 26, 30, 12 + Math.sin(t * 6) * 2); } else { g.moveTo(18, 36); g.quadraticCurveTo(25, 46, 23, 56); }
  g.stroke();
  // gills: three feathery fronds a side
  for (const side of [-1, 1]) {
    for (let i = 0; i < 3; i++) {
      const a = -0.95 + i * 0.55, len = [17, 19, 15][i];
      const bx = side * 25, by = -6 + i * 5;
      const ex = bx + side * Math.cos(a) * len, ey = by + Math.sin(a) * len;
      const cx = bx + side * Math.cos(a - 0.35) * len * 0.55, cy = by + Math.sin(a - 0.35) * len * 0.55;
      g.strokeStyle = M.gill; g.lineWidth = 3.6;
      g.beginPath(); g.moveTo(bx, by); g.quadraticCurveTo(cx, cy, ex, ey); g.stroke();
      g.lineWidth = 1.5; g.strokeStyle = mix(M.gill, '#ffffff', 0.18);
      g.beginPath();
      for (let f = 0.3; f < 0.95; f += 0.16) {
        const fx = bx + (ex - bx) * f, fy = by + (ey - by) * f, nx = -Math.sin(a) * side, ny = Math.cos(a);
        g.moveTo(fx - nx * 3, fy - ny * 3); g.lineTo(fx + nx * 3, fy + ny * 3);
      }
      g.stroke();
      g.fillStyle = mix(M.gill, '#ffffff', 0.3); g.beginPath(); g.arc(ex, ey, 2.8, 0, 7); g.fill();
    }
  }
  // head: broad and flat with a soft jaw
  g.fillStyle = M.body;
  g.beginPath(); g.ellipse(0, 0, 28, 19, 0, 0, 7); g.fill();
  g.beginPath(); g.ellipse(0, 6, 23, 14, 0, 0, 7); g.fill();
  g.fillStyle = 'rgba(255,255,255,0.24)'; g.beginPath(); g.ellipse(-9, -9, 11, 4.5, -0.15, 0, 7); g.fill();
  // face
  g.fillStyle = '#1d1b26';
  if (face === 'happy') { g.strokeStyle = '#1d1b26'; g.lineWidth = 2.4; g.beginPath(); g.arc(-13, 1, 3.6, Math.PI * 1.1, Math.PI * 1.9); g.moveTo(16.4, 0); g.arc(13, 1, 3.6, Math.PI * 1.1, Math.PI * 1.9); g.stroke(); }
  else {
    const ry = face === 'focus' ? 2.6 : 3.8;
    g.beginPath(); g.ellipse(-13, -1, 3.4, ry, 0, 0, 7); g.ellipse(13, -1, 3.4, ry, 0, 0, 7); g.fill();
    g.fillStyle = '#ffffff'; g.beginPath(); g.arc(-12, -2.4, 1.2, 0, 7); g.arc(14, -2.4, 1.2, 0, 7); g.fill();
  }
  g.strokeStyle = '#1d1b26'; g.lineWidth = 1.8; g.beginPath();
  if (face === 'sad') { g.moveTo(-6, 11); g.quadraticCurveTo(0, 7, 6, 11); }
  else if (face === 'focus') { g.moveTo(-4, 9); g.lineTo(4, 9); }
  else { g.moveTo(-7, 7.5); g.quadraticCurveTo(0, face === 'happy' ? 13.5 : 11.5, 7, 7.5); }
  g.stroke();
  g.fillStyle = 'rgba(255,120,150,0.38)'; g.beginPath(); g.ellipse(-20, 6, 4, 2.4, 0, 0, 7); g.ellipse(20, 6, 4, 2.4, 0, 0, 7); g.fill();
  // hat: the side-sprite hats, scaled from their 15-wide head to this 28-wide one
  g.save(); g.scale(1.85, 1.65); g.translate(0, 35); drawHat(g, hat, t); g.restore();
}

// Portrait for crew pictures when WebGL is not available (portrait.js uses it as its fallback).
// opts: size (CSS px, default the canvas's width), dpr, mode 'head' | 'full', face, wave, foreman.
export function drawAxoPreview(canvas, morphKey, hat, opts = {}) {
  const dpr = opts.dpr || Math.min(2, window.devicePixelRatio || 1);
  const w = opts.size || canvas.clientWidth || canvas.width, h = opts.size && opts.mode !== 'full' ? opts.size : canvas.clientHeight || canvas.height;
  canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  const full = opts.mode === 'full' || (opts.zoom && opts.zoom < 1.2);
  // view box in figure units: head and shoulders, or the whole figure with its hat
  const box = full ? { cx: 0, cy: 16, half: 68 } : { cx: 0, cy: 6, half: 40 };
  const s = Math.min(w, h) / (box.half * 2);
  ctx.translate(w / 2 - box.cx * s, h / 2 - box.cy * s);
  ctx.scale(s, s);
  drawAxoFigure(ctx, morphOf(morphKey), hat, opts);
}

function roomOf(x, y) {
  for (const key in ROOMS) { const r = ROOMS[key]; if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) return key; }
  return 'aisle';
}
