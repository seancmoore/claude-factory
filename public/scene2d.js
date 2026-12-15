// 2D "blueprint" renderer for the factory floor: a flat canvas view of the same simulation the 3D view runs.
import { BUILDINGS } from './block.js';
import { FloorSim, W, H, UA, LA, CORRIDORS, STATIONS, ROOMS, DESKS, FOREMAN_POS, PIPE_TICKETS, PIPE_SHIP, PIPE_INTAKE, doorOf, polyAt, lerp, ease, clipText, morphOf, mix } from './sim.js';

const FONT = 'Inter, "Segoe UI", system-ui, sans-serif';

// Blueprint at dusk: a deep navy sheet with light line work and gold annotations. Day is ink on warm paper.
const THEMES = {
  night: {
    bg: '#0e1830', sheetGlow: 'rgba(86,118,196,0.16)', grid: 'rgba(160,188,240,0.055)', gridMajor: 'rgba(160,188,240,0.13)',
    slab: '#12203f', slabLine: 'rgba(196,214,246,0.26)', aisle: '#182b52', aisleLine: 'rgba(226,189,106,0.5)',
    room: '#1c305a', wallLine: '#d3def5', wallInner: 'rgba(211,222,245,0.3)',
    prop: '#263f70', propHi: '#30508a', propLine: 'rgba(211,222,245,0.6)', paper: '#f4f1ea', leaf: '#5c9a6e', glassLine: '#9fd4ff',
    text: '#f1f3fa', soft: '#bcc8e4', faint: '#8494ba', gold: '#e2bd6a', shadow: 'rgba(0,0,0,0.4)',
    screen: '#0a1222', pipe: 'rgba(206,220,248,0.22)', pipeHi: 'rgba(255,255,255,0.16)',
    lightAlpha: 0.26,
  },
  day: {
    bg: '#f3eee3', sheetGlow: 'rgba(255,255,255,0.55)', grid: 'rgba(51,71,107,0.06)', gridMajor: 'rgba(51,71,107,0.13)',
    slab: '#f9f5ec', slabLine: 'rgba(51,71,107,0.28)', aisle: '#ece5d5', aisleLine: 'rgba(166,124,30,0.6)',
    room: '#fffdf7', wallLine: '#33476b', wallInner: 'rgba(51,71,107,0.28)',
    prop: '#ece5d6', propHi: '#e1d8c6', propLine: 'rgba(51,71,107,0.6)', paper: '#ffffff', leaf: '#5c9a6e', glassLine: '#4f86c6',
    text: '#26344f', soft: '#4d5d7e', faint: '#8a93a8', gold: '#a67c1e', shadow: 'rgba(80,60,30,0.16)',
    screen: '#26344f', pipe: 'rgba(51,71,107,0.18)', pipeHi: 'rgba(255,255,255,0.7)',
    lightAlpha: 0.18,
  },
};

// What the fitted view frames: the plan (with the entrance mat and the truck), plus a header and a footer strip.
// The right edge follows the dock so the whole truck (cab, headlights, shadow) is always inside the frame.
const TRUCK_X = () => ROOMS.dock.x + ROOMS.dock.w + 16;
const SHEET = { x0: -75, x1: Math.max(W + 60, TRUCK_X() + 134 + 62), planTop: -50, planBot: H + 16, head: 150, foot: 190 };

function rr(ctx, x, y, w, h, r) {
  r = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
function mulberry(seed) {
  return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}


function shade(hex, amt) {
  const n = parseInt(hex.slice(1), 16);
  let r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  if (amt > 0) { r += (255 - r) * amt; g += (255 - g) * amt; b += (255 - b) * amt; } else { r *= 1 + amt; g *= 1 + amt; b *= 1 + amt; }
  return `rgb(${r | 0},${g | 0},${b | 0})`;
}
function alpha(hex, a) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

// What the drawing code reads from "the floor": each is a getter onto the focused building's sim (see the end of
// the class), so the blueprint draws building `focus` exactly the way it drew the only floor before.
const SIM_STATE = ['workers', 'foreman', 'time', 'stationLight', 'inboxCount', 'stickies', 'truck', 'capsules', 'particles', 'floaters', 'handoffs', 'occupancy'];
// Block overview: the part of the sheet shown for each building, and the status light colors.
const PLAN = { x0: SHEET.x0, y0: SHEET.planTop, x1: SHEET.x1, y1: SHEET.planBot };
const TOP_STRIP = 88; // CSS px at the top of the panel kept clear for the controls drawn over the canvas
const STATUS_TINT = { free: null, running: '#e2bd6a', waiting: '#8ee6a8', done: '#8fb3ff', failed: '#ff8a80' };

// One sim per building on the block (sims[i]); all of them run every frame, the focused one is drawn in full.
export class Scene2D {
  constructor(canvas, opts = {}) {
    this.opts = opts;
    this.sims = Array.from({ length: BUILDINGS }, () => new FloorSim({ onGone: (id) => opts.onGone && opts.onGone(id) }));
    this.focus = 0;
    this.blockView = false;
    this.info = this.sims.map(() => ({ status: 'free', title: '' }));
    this.selected = null; this.hover = null; this.followMode = false;
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false }); // every frame paints the whole canvas
    this.themeName = 'night';
    this.T = THEMES.night;
    this.cam = { x: W / 2, y: H / 2, z: 1, tx: W / 2, ty: H / 2, tz: 1, fitted: true };
    this.static = null;
    this.staticScale = 0;
    this.active = true;
    this.resize();
    this.bindInput();
    this.last = performance.now();
    const loop = (now) => {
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
  }

  setTheme(name) { this.themeName = name; this.T = THEMES[name]; this.static = null; }
  setActive(on) { this.active = on; this.canvas.style.display = on ? '' : 'none'; if (on) { this.resize(); this.fit(true); } }

  // ---------- buildings ----------
  // Draw building i in full and move the camera onto it (a short push-in unless snap). Leaves the block view.
  setFocus(i, { snap } = {}) {
    if (!(i >= 0 && i < this.sims.length)) return;
    const same = i === this.focus && !this.blockView;
    if (i !== this.focus) { this.focus = i; this.static = null; this.arcFx = []; } // the title block names the building
    this.blockView = false;
    this.hover = null;
    if (same) return;
    this.fit(true);
    if (!snap) this.cam.z = this.cam.tz * 0.86;
  }
  // All three plans side by side (or stacked, whichever is larger); click one to open it.
  showBlock() { this.blockView = true; this.hover = null; this.followMode = false; }
  setBuildingInfo(i, info) { if (this.info[i]) this.info[i] = { ...this.info[i], ...info }; }

  update(dt) {
    const cam = this.cam;
    const follow = this.selected && this.workers.get(this.selected);
    if (follow && !follow.gone && this.followMode) { cam.tx = follow.x; cam.ty = follow.y; }
    const k = 1 - Math.pow(0.001, dt);
    cam.x = lerp(cam.x, cam.tx, k); cam.y = lerp(cam.y, cam.ty, k); cam.z = lerp(cam.z, cam.tz, k);
    for (const sim of this.sims) sim.update(dt * sim.speed);
  }

  // The blueprint's cost is filling pixels, not script. While a shift is on the floor and the frame rate is under
  // 45, the canvas drops to one backing pixel per CSS pixel; it goes back to full sharpness once the floor is empty.
  watchPerf(now) {
    const p = this.perf2 || (this.perf2 = { frames: 0, since: now, idleSince: 0 });
    let busy = false;
    for (const w of this.workers.values()) if (!w.gone && w.state !== 'hidden') { busy = true; break; }
    if (!busy) {
      p.frames = 0; p.since = now;
      if (this.dprCap) { if (!p.idleSince) p.idleSince = now; else if (now - p.idleSince > 4000) { this.dprCap = 0; this.static = null; this.resize(); } }
      return;
    }
    p.idleSince = 0;
    p.frames++;
    if (now - p.since < 2000) return;
    const fps = (p.frames * 1000) / (now - p.since);
    p.frames = 0; p.since = now;
    if (!this.dprCap && fps < 45 && (window.devicePixelRatio || 1) > 1) { this.dprCap = 1; this.static = null; this.resize(); }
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
    if (this.cam.fitted) this.fit(true);
  }
  fit(snap) {
    const cw = this.cw || 1200, ch = this.ch || 800;
    const bw = SHEET.x1 - SHEET.x0, bh = SHEET.planBot - SHEET.planTop + SHEET.head + SHEET.foot;
    // the top strip of the panel belongs to the building chips and the live-shift tabs: the drawing starts below it
    const top = Math.min(TOP_STRIP, ch * 0.2);
    const z = Math.min(cw / bw, (ch - top) / bh);
    // the sheet is the whole panel; spare height goes to the header and (mostly) the footer
    const vw = cw / z, vh = ch / z, extra = vh - top / z - bh;
    const head = SHEET.head + extra * 0.4;
    const sheet = { x: Math.round((SHEET.x0 + SHEET.x1) / 2 - vw / 2), y: Math.round(SHEET.planTop - head - top / z), w: Math.round(vw), h: Math.round(vh) };
    const old = this.sheet;
    if (!old || old.x !== sheet.x || old.y !== sheet.y || old.w !== sheet.w || old.h !== sheet.h) { this.sheet = sheet; this.static = null; }
    const tx = this.sheet.x + this.sheet.w / 2, ty = this.sheet.y + this.sheet.h / 2;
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
  // Block view: where each building's plan sits on the canvas, in CSS px. z is its scale.
  blockCells() {
    const n = this.sims.length, pad = 16, top = TOP_STRIP, label = 30;
    const pw = PLAN.x1 - PLAN.x0, ph = PLAN.y1 - PLAN.y0;
    const lay = (cols) => {
      const rows = Math.ceil(n / cols);
      const cw = (this.cw - pad * (cols + 1)) / cols, ch = (this.ch - top - pad * rows) / rows - label;
      return { cols, cw, ch, z: Math.max(0.02, Math.min(cw / pw, ch / ph)) };
    };
    const a = lay(n), b = lay(1), L = a.z >= b.z ? a : b;
    return this.sims.map((_, i) => {
      const col = i % L.cols, row = Math.floor(i / L.cols);
      const w = pw * L.z, h = ph * L.z;
      return { i, z: L.z, w, h, x: pad + col * (L.cw + pad) + (L.cw - w) / 2, y: top + row * (L.ch + label + pad) + label + (L.ch - h) / 2 };
    });
  }
  pickBuilding(sx, sy) {
    for (const c of this.blockCells()) if (sx >= c.x && sx <= c.x + c.w && sy >= c.y - 30 && sy <= c.y + c.h) return c.i;
    return -1;
  }
  pick(sx, sy) {
    if (this.blockView) return null;
    const p = this.toWorld(sx, sy);
    let best = null, bd = 26 * (this.sk || 1);
    for (const w of this.workers.values()) {
      if (w.gone || w.state === 'hidden') continue;
      const d = Math.hypot(w.x - p.x, w.y - TOKEN.lift * (this.sk || 1) - p.y);
      if (d < bd) { bd = d; best = w.id; }
    }
    if (!best && Math.hypot(FOREMAN_POS.x - p.x, FOREMAN_POS.y - 20 - p.y) < 34) best = 'foreman';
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
        cv.style.cursor = this.hoverB >= 0 ? 'pointer' : 'default';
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
        if (this.blockView) { const b = this.pickBuilding(e.clientX - r.left, e.clientY - r.top); if (b >= 0 && this.opts.onBuilding) this.opts.onBuilding(b); }
        else { const id = this.pick(e.clientX - r.left, e.clientY - r.top); this.opts.onPick && this.opts.onPick(id); }
      }
      drag = null;
    });
    cv.addEventListener('pointerleave', () => { this.hover = null; this.hoverB = -1; this.opts.onHover && this.opts.onHover(null); });
    cv.addEventListener('dblclick', () => { if (!this.blockView) this.fit(); });
  }

  // ---------- drawing ----------
  // The block: every building's plan from the shared static sheet, its crew as dots in their own colors, and a
  // label with the status light, the shift and how many are on the floor. Cheap enough to draw all three live.
  drawBlock() {
    const { ctx, dpr, T } = this;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = T.bg;
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    if (!this.sheet) this.fit(true);
    if (!this.static) this.buildStatic(Math.min(2.2, dpr * this.cam.tz, Math.sqrt(11e6 / (this.sheet.w * this.sheet.h))));
    const sh = this.staticSheet, sc = this.staticScale;
    const pw = PLAN.x1 - PLAN.x0, ph = PLAN.y1 - PLAN.y0;
    for (const c of this.blockCells()) {
      const sim = this.sims[c.i], info = this.info[c.i];
      const s = dpr * c.z;
      ctx.setTransform(s, 0, 0, s, dpr * c.x - PLAN.x0 * s, dpr * c.y - PLAN.y0 * s);
      ctx.drawImage(this.static, (PLAN.x0 - sh.x) * sc, (PLAN.y0 - sh.y) * sc, pw * sc, ph * sc, PLAN.x0, PLAN.y0, pw, ph);
      for (const key of Object.keys(ROOMS)) {
        const v = sim.stationLight[key];
        if (!(v > 0.05)) continue;
        const r = ROOMS[key];
        ctx.fillStyle = alpha(STATIONS[key].tint, Math.min(0.34, v * 0.3)); rr(ctx, r.x, r.y, r.w, r.h, 22); ctx.fill();
      }
      let n = 0;
      const dot = (x, y, col, a = 1) => {
        ctx.globalAlpha = a;
        ctx.fillStyle = 'rgba(20,23,36,0.7)'; ctx.beginPath(); ctx.arc(x, y - 14, 19, 0, 7); ctx.fill();
        ctx.fillStyle = col; ctx.beginPath(); ctx.arc(x, y - 14, 15, 0, 7); ctx.fill();
        ctx.globalAlpha = 1;
      };
      dot(FOREMAN_POS.x, FOREMAN_POS.y, sim.foreman.state === 'idle' ? alpha('#e2bd6a', 0.6) : '#e2bd6a');
      for (const w of sim.workers.values()) { if (w.gone || w.state === 'hidden') continue; n++; dot(w.x, w.y, w.color, w.alpha); }
      // frame and label, in screen px
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const on = c.i === this.focus, hot = c.i === this.hoverB;
      ctx.strokeStyle = on ? T.gold : hot ? alpha(T.gold, 0.6) : T.slabLine; ctx.lineWidth = on ? 2.5 : 1.5;
      rr(ctx, c.x - 4, c.y - 4, c.w + 8, c.h + 8, 12); ctx.stroke();
      const ly = c.y - 15;
      const tint = STATUS_TINT[info.status];
      ctx.beginPath(); ctx.arc(c.x + 8, ly, 5, 0, 7);
      if (tint) { ctx.fillStyle = tint; ctx.fill(); } else { ctx.strokeStyle = T.faint; ctx.lineWidth = 1.5; ctx.stroke(); }
      ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
      ctx.font = '700 12px ' + FONT; ctx.fillStyle = T.gold;
      const head = `BUILDING ${c.i + 1}`;
      ctx.fillText(head, c.x + 20, ly + 0.5);
      const hw = ctx.measureText(head).width;
      const count = n ? `${n} on the floor` : '';
      ctx.font = '600 12px ' + FONT;
      const cwd = count ? ctx.measureText(count).width : 0;
      if (count) { ctx.textAlign = 'right'; ctx.fillStyle = T.soft; ctx.fillText(count, c.x + c.w, ly + 0.5); ctx.textAlign = 'left'; }
      ctx.fillStyle = info.status === 'free' ? T.faint : T.text;
      const room = c.w - 20 - hw - 12 - cwd - 10;
      let title = info.status === 'free' ? 'Free' : info.title || '';
      while (title.length > 1 && ctx.measureText(title).width > room) title = title.slice(0, -2).trimEnd() + '…';
      if (room > 30) ctx.fillText(title, c.x + 20 + hw + 12, ly + 0.5);
      ctx.textBaseline = 'alphabetic';
    }
  }

  draw() {
    const { ctx, cam, dpr, T } = this;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = T.bg;
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    const s = dpr * cam.z;
    ctx.setTransform(s, 0, 0, s, dpr * (this.cw / 2 - cam.x * cam.z), dpr * (this.ch / 2 - cam.y * cam.z));

    // Keep sprites, bubbles and tags readable when zoomed out.
    this.k = Math.max(1, Math.min(2.1, 0.95 / cam.z));
    // Sprites grow far less than text: a worker is 54 floor px wide at scale 1 and must stay inside the 60 px floor
    // footprint (FOOT in sim.js) at every zoom.
    this.sk = Math.min(this.k, 1.1);
    this.frame = (this.frame || 0) + 1;
    const sh = this.sheet;
    const want = Math.min(2.2, s, Math.sqrt(11e6 / (sh.w * sh.h)));
    if (!this.static || Math.abs(want - this.staticScale) / this.staticScale > 0.2) this.buildStatic(want);
    ctx.drawImage(this.static, sh.x, sh.y, sh.w, sh.h);

    this.drawLights(ctx);
    this.drawDynamicProps(ctx);
    // depth-sort workers + foreman
    const ents = [...this.workers.values()].filter((w) => !w.gone && w.state !== 'hidden');
    ents.sort((a, b) => a.y - b.y);
    let foremanDrawn = false;
    for (const w of ents) {
      if (!foremanDrawn && w.y > FOREMAN_POS.y + 72) { this.drawForeman(ctx); foremanDrawn = true; }
      this.drawWorker(ctx, w);
    }
    if (!foremanDrawn) this.drawForeman(ctx);
    this.drawParticles(ctx);
    this.drawPipes(ctx);
    for (const w of ents) this.drawNameTag(ctx, w);
    this.drawStationBadges(ctx);
    this.drawBubbles(ctx, ents);
    this.drawHandoffs(ctx); // over sprites, tags and bubbles: a hand-off is short-lived and must be seen
    this.drawFloaters(ctx);
  }

  // Speech bubbles are rationed so a busy room stays readable: per room the newest two show (plus whoever is
  // selected or hovered), a bubble that would land on another collapses to a dot in the worker's color, and a
  // bubble that would cover a room title is lifted clear of it.
  drawBubbles(ctx, ents) {
    const k = this.k, t = this.time, kf = Math.max(1, k * 0.8);
    const up = (42 * this.sk + 8 * k) / k; // bubble height above the feet, in bubble units: just over the sprite's head
    const placed = [];
    const hit = (a, b, pad = 0) => a[0] < b[2] + pad && a[2] > b[0] - pad && a[1] < b[3] + pad && a[3] > b[1] - pad;
    const titles = Object.values(this.titleRects || {});
    const fb = this.foreman.bubble;
    if (fb) {
      const fr = this.bubbleRect(ctx, fb, FOREMAN_POS.x, FOREMAN_POS.y, 74, kf, true);
      placed.push(fr);
      this.stampBubble(ctx, FOREMAN_POS.x, FOREMAN_POS.y, -74, kf, fb, '#e2bd6a', true, false);
    }
    const cands = [];
    for (const w of ents) {
      const b = w.bubble;
      if (!b) { w.bShown = false; continue; }
      if (!b.since2) b.since2 = t;
      const sel = w.id === this.selected || w.id === this.hover;
      cands.push({ w, b, sel, pri: sel ? 1e9 : b.since2 + (w.bShown ? 0.8 : 0) + (b.kind === 'err' ? 4 : 0) });
    }
    cands.sort((x, y) => y.pri - x.pri);
    const perRoom = {};
    const shown = [];
    for (const c of cands) {
      const { w, b, sel } = c;
      let rect = this.bubbleRect(ctx, b, w.x, w.y, up, k, sel);
      let lift = 0;
      for (const tr of titles) if (hit(rect, tr, 2)) { lift = Math.max(lift, rect[3] - tr[1] + 5); }
      if (lift) rect = [rect[0], rect[1] - lift, rect[2], rect[3] - lift];
      const room = roomOf(w.x, w.y);
      let ok = sel;
      if (!ok) {
        const pad = w.bShown ? -4 : 6;
        ok = lift < 70 * k && (perRoom[room] || 0) < (room === 'aisle' ? 4 : 2) && !placed.some((p) => hit(rect, p, pad)) && !(lift && titles.some((tr) => hit(rect, tr, 0)));
        if (ok) perRoom[room] = (perRoom[room] || 0) + 1;
      }
      w.bShown = ok;
      if (ok) { placed.push(rect); shown.push([c, lift]); }
      else {
        // collapsed: a small dot above the head
        const dy = w.y - 52 * this.sk - 9 * k;
        ctx.globalAlpha = w.alpha;
        ctx.fillStyle = 'rgba(20,23,36,0.6)'; ctx.beginPath(); ctx.arc(w.x, dy, 8.6 * k, 0, 7); ctx.fill();
        ctx.fillStyle = b.kind === 'err' ? '#ff7a7a' : w.color; ctx.beginPath(); ctx.arc(w.x, dy, 6.4 * k, 0, 7); ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,0.55)'; ctx.beginPath(); ctx.arc(w.x - 2 * k, dy - 2 * k, 1.8 * k, 0, 7); ctx.fill();
        ctx.globalAlpha = 1;
      }
    }
    // oldest first, so the newest bubble is on top where two touch
    for (let i = shown.length - 1; i >= 0; i--) {
      const [c, lift] = shown[i];
      ctx.globalAlpha = c.w.alpha < 1 ? c.w.alpha : 1;
      this.stampBubble(ctx, c.w.x, c.w.y, -up - lift / k, k, c.b, c.w.color, c.sel, lift > 0);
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

  // Hand-off arcs (sim.handoffs): a dashed gold curve that draws on and fades, with a dot riding along it.
  drawHandoffs(ctx) {
    const fx = this.arcFx || (this.arcFx = []);
    for (const h of this.handoffs || []) { if (h.seen2d) continue; h.seen2d = true; if (fx.length >= 8) fx.shift(); fx.push({ h, t0: this.time, life: Math.max(1.35, (h.dur || 0.9) * 1.5) }); }
    if (!fx.length) return;
    const T = this.T, k = this.k, sk = this.sk;
    ctx.save();
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    for (let i = fx.length - 1; i >= 0; i--) {
      const f = fx[i], n = (this.time - f.t0) / f.life;
      if (n >= 1 || n < 0) { fx.splice(i, 1); continue; }
      const h = f.h, hire = h.kind === 'hire';
      const ax = h.from.x, ay = h.from.y - 26 * sk, bx = h.to.x, by = h.to.y - (hire ? 26 * sk : 8);
      const dist = Math.hypot(bx - ax, by - ay);
      // the curve's control point sits twice as high as the arc's top, so even a 40 px hop rises 45 floor px or more
      // (a hop that is nearly straight up or down bows out to one side, or it would fold into a single line)
      const bow = Math.max(0, 60 - Math.abs(bx - ax)) * Math.min(k, 1.5) * (bx < ax ? -1 : 1);
      const cx = (ax + bx) / 2 + bow, cy = Math.min(ay, by) - Math.max(90, 56 + dist * 0.3) * Math.min(k, 1.5);
      const at = (u) => [(1 - u) * (1 - u) * ax + 2 * u * (1 - u) * cx + u * u * bx, (1 - u) * (1 - u) * ay + 2 * u * (1 - u) * cy + u * u * by];
      const head = ease(Math.min(1, n / 0.36)), tail = ease(Math.max(0, Math.min(1, (n - 0.52) / 0.4)));
      if (head > tail) {
        ctx.beginPath();
        const steps = 22;
        for (let s = 0; s <= steps; s++) { const u = tail + (head - tail) * (s / steps); const [px, py] = at(u); s ? ctx.lineTo(px, py) : ctx.moveTo(px, py); }
        // a dark casing under the gold dashes keeps the arc readable over sprites, bubbles and pale floors
        ctx.strokeStyle = 'rgba(20,23,36,0.6)'; ctx.lineWidth = 6.4 * k; ctx.globalAlpha = 0.9; ctx.stroke();
        ctx.setLineDash([7 * k, 9 * k]);
        ctx.strokeStyle = T.gold; ctx.lineWidth = 3.6 * k; ctx.globalAlpha = 1;
        ctx.stroke();
        ctx.setLineDash([]);
      }
      const u = ease(Math.max(0, Math.min(1, (n - 0.06) / 0.62)));
      if (n > 0.04 && u < 1) {
        const [px, py] = at(u);
        ctx.globalAlpha = 0.3; ctx.fillStyle = h.color || T.gold; ctx.beginPath(); ctx.arc(px, py, 10 * k, 0, 7); ctx.fill();
        ctx.globalAlpha = 1;
        if (hire) { ctx.fillStyle = '#f6f2ea'; rr(ctx, px - 7 * k, py - 4.5 * k, 14 * k, 9 * k, 2.5 * k); ctx.fill(); ctx.fillStyle = h.color || T.gold; ctx.fillRect(px - 4.5 * k, py - 1 * k, 9 * k, 2 * k); }
        else { ctx.fillStyle = '#e6c27a'; rr(ctx, px - 6.5 * k, py - 6 * k, 13 * k, 12 * k, 3 * k); ctx.fill(); ctx.fillStyle = h.color || '#b8902f'; ctx.fillRect(px - 1.3 * k, py - 6 * k, 2.6 * k, 12 * k); }
      }
      const rk = Math.max(0, (n - 0.62) / 0.38);
      if (rk > 0) {
        ctx.globalAlpha = (1 - rk) * 0.9; ctx.strokeStyle = h.color || T.gold; ctx.lineWidth = 2.4 * k;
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
  // An axolotl drawn through its own bitmap (see drawWorker). holder keeps the bitmap; o is drawAxo's options.
  axoBitmap(holder, scale, o) {
    const res = Math.min(4, Math.ceil(scale * this.cam.z * this.dpr * 1.25 * 8) / 8);
    let sp = holder.sprite;
    if (!sp) { const c = document.createElement('canvas'); sp = holder.sprite = { c, g: c.getContext('2d', { willReadFrequently: true }), n: (this.spriteSeq = (this.spriteSeq || 0) + 1), res: 0 }; }
    if (sp.res !== res || (this.frame + sp.n) % 2 === 0) {
      const bw = Math.ceil(SPRITE.w * res), bh = Math.ceil(SPRITE.h * res);
      if (sp.c.width !== bw || sp.c.height !== bh) { sp.c.width = bw; sp.c.height = bh; }
      const g = sp.g;
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.clearRect(0, 0, bw, bh);
      g.setTransform(res, 0, 0, res, SPRITE.ox * res, SPRITE.oy * res);
      drawAxo(g, { ...o, x: 0, y: 0, scale: 1 });
      sp.res = res;
    }
    return sp.c;
  }

  scaled(ctx, ax, ay, k, fn) {
    if (k === 1) { fn(); return; }
    ctx.save(); ctx.translate(ax, ay); ctx.scale(k, k); ctx.translate(-ax, -ay); fn(); ctx.restore();
  }

  buildStatic(scale) {
    const T = this.T, sh = this.sheet;
    const c = document.createElement('canvas');
    c.width = Math.round(sh.w * scale);
    c.height = Math.round(sh.h * scale);
    const g = c.getContext('2d');
    g.scale(scale, scale);
    g.translate(-sh.x, -sh.y);
    const x0 = sh.x, y0 = sh.y, x1 = sh.x + sh.w, y1 = sh.y + sh.h;
    // the sheet: deep paper, a soft glow behind the plan, fine + major grid (one major square = 1 m)
    g.fillStyle = T.bg; g.fillRect(x0, y0, sh.w, sh.h);
    const glow = g.createRadialGradient(W / 2, H / 2, 120, W / 2, H / 2, Math.max(sh.w, sh.h) * 0.6);
    glow.addColorStop(0, T.sheetGlow); glow.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = glow; g.fillRect(x0, y0, sh.w, sh.h);
    g.lineWidth = Math.max(1, 1 / scale);
    for (let x = Math.ceil(x0 / 20) * 20; x <= x1; x += 20) { g.strokeStyle = x % 100 === 0 ? T.gridMajor : T.grid; g.beginPath(); g.moveTo(x, y0); g.lineTo(x, y1); g.stroke(); }
    for (let y = Math.ceil(y0 / 20) * 20; y <= y1; y += 20) { g.strokeStyle = y % 100 === 0 ? T.gridMajor : T.grid; g.beginPath(); g.moveTo(x0, y); g.lineTo(x1, y); g.stroke(); }

    // building slab
    g.save();
    g.shadowColor = T.shadow; g.shadowBlur = 34 * scale; g.shadowOffsetY = 12 * scale;
    g.fillStyle = T.slab; rr(g, 8, -22, W - 16, H + 34, 40); g.fill();
    g.restore();
    g.strokeStyle = T.slabLine; g.lineWidth = 1.5; rr(g, 8, -22, W - 16, H + 34, 40); g.stroke();
    // road stub out of the shipping dock, where the truck waits
    const dk = ROOMS.dock;
    g.fillStyle = T.aisle; g.fillRect(dk.x + dk.w + 2, dk.y + 126, x1 - dk.x - dk.w, 62);
    g.setLineDash([16, 14]); g.strokeStyle = T.aisleLine; g.lineWidth = 2.5;
    g.beginPath(); g.moveTo(dk.x + dk.w + 16, dk.y + 180); g.lineTo(x1, dk.y + 180); g.stroke();
    g.setLineDash([]);
    // aisles
    g.fillStyle = T.aisle;
    rr(g, 22, UA - 40, W - 44, LA + 44 - (UA - 40), 34); g.fill();
    g.setLineDash([18, 16]); g.strokeStyle = T.aisleLine; g.lineWidth = 2.5;
    g.beginPath(); g.moveTo(52, UA - 9); g.lineTo(W - 52, UA - 9); g.stroke();
    g.beginPath(); g.moveTo(52, LA); g.lineTo(W - 52, LA); g.stroke();
    g.setLineDash([]);
    // entrance: threshold mat with an arrow in
    g.fillStyle = alpha(T.gold, 0.1); rr(g, -56, 492, 98, 66, 14); g.fill();
    g.setLineDash([6, 6]); g.strokeStyle = alpha(T.gold, 0.7); g.lineWidth = 1.6; rr(g, -56, 492, 98, 66, 14); g.stroke(); g.setLineDash([]);
    g.strokeStyle = T.gold; g.lineWidth = 2.5; g.lineCap = 'round'; g.lineJoin = 'round';
    g.beginPath(); g.moveTo(-36, 525); g.lineTo(18, 525); g.moveTo(6, 514); g.lineTo(18, 525); g.lineTo(6, 536); g.stroke();
    this.note(g, 'ENTRY', -7, 476);

    this.titleRects = {};
    for (const key of Object.keys(ROOMS)) this.drawRoom(g, key);
    this.drawTitleBlock(g);
    this.static = c;
    this.staticScale = scale;
    this.staticSheet = sh;
  }

  // small gold capitals used for annotations on the sheet
  note(g, txt, x, y, align = 'center') {
    g.save();
    g.font = '700 14px ' + FONT;
    try { g.letterSpacing = '1.4px'; } catch {}
    g.textAlign = align; g.textBaseline = 'middle'; g.fillStyle = this.T.gold;
    g.fillText(txt, x, y);
    g.restore();
  }

  // header (title, scale, compass) and footer (station key) that use the spare height of the panel
  drawTitleBlock(g) {
    const T = this.T, sh = this.sheet;
    const L = Math.max(sh.x + 44, SHEET.x0 + 4), R = Math.min(sh.x + sh.w - 44, SHEET.x1 - 4);
    g.textBaseline = 'alphabetic'; g.textAlign = 'left';
    // ---- header ----
    const hb = SHEET.planTop - 26; // header baseline zone ends here
    g.font = '650 46px ' + FONT; g.fillStyle = T.text;
    g.fillText('Claude Factory', L, hb - 40);
    const tw = g.measureText('Claude Factory').width;
    g.font = '400 46px ' + FONT; g.fillStyle = T.faint;
    g.fillText('Floor plan', L + tw + 18, hb - 40);
    this.note(g, `BLUEPRINT  ·  BUILDING ${this.focus + 1} OF ${this.sims.length}  ·  NORTH UP  ·  ONE GRID SQUARE = 1 M`, L + 2, hb - 8, 'left');
    // compass
    const cx = R - 40, cy = hb - 46, cr = 34;
    g.strokeStyle = T.wallInner; g.lineWidth = 1.5; g.beginPath(); g.arc(cx, cy, cr, 0, 7); g.stroke();
    g.fillStyle = T.gold; g.beginPath(); g.moveTo(cx, cy - cr + 5); g.lineTo(cx + 10, cy + 6); g.lineTo(cx, cy); g.closePath(); g.fill();
    g.fillStyle = alpha(T.gold, 0.45); g.beginPath(); g.moveTo(cx, cy - cr + 5); g.lineTo(cx - 10, cy + 6); g.lineTo(cx, cy); g.closePath(); g.fill();
    g.strokeStyle = T.wallInner; g.beginPath(); g.moveTo(cx, cy + 6); g.lineTo(cx, cy + cr - 6); g.stroke();
    this.note(g, 'N', cx, cy - cr - 13);
    // scale bar
    const sx = cx - cr - 360, sy = cy + 14;
    for (let i = 0; i < 3; i++) { g.fillStyle = i % 2 ? alpha(T.gold, 0.25) : T.gold; g.fillRect(sx + i * 100, sy, 100, 7); }
    g.strokeStyle = T.gold; g.lineWidth = 1.2; g.strokeRect(sx, sy, 300, 7);
    g.font = '600 15px ' + FONT; g.fillStyle = T.soft; g.textAlign = 'center';
    ['0', '1', '2', '3 m'].forEach((s, i) => g.fillText(s, sx + i * 100, sy - 9));
    g.textAlign = 'left';
    // ---- footer: station key ----
    const fy = SHEET.planBot + 16, fh = sh.y + sh.h - fy;
    g.strokeStyle = T.slabLine; g.lineWidth = 1.5; g.beginPath(); g.moveTo(L, fy); g.lineTo(R, fy); g.stroke();
    const kx = L + (R - L) * 0.4;
    this.note(g, 'STATION KEY', kx, fy + 30, 'left');
    const keys = Object.keys(STATIONS), cols = 5, cw = (R - kx) / cols;
    const rh = Math.max(50, Math.min(96, (fh - 110) / 2));
    keys.forEach((k, i) => {
      const st = STATIONS[k], x = kx + (i % cols) * cw, y = fy + 62 + Math.floor(i / cols) * rh;
      g.fillStyle = alpha(st.tint, 0.22); rr(g, x, y, 26, 26, 8); g.fill();
      g.strokeStyle = st.tint; g.lineWidth = 2; rr(g, x, y, 26, 26, 8); g.stroke();
      g.textBaseline = 'top';
      g.font = '650 19px ' + FONT; g.fillStyle = T.text; g.fillText(st.label, x + 36, y - 3);
      g.font = '500 15.5px ' + FONT; g.fillStyle = T.soft; g.fillText(st.sub, x + 36, y + 20);
    });
    this.note(g, `CLAUDE CO.  ·  SHEET A-0${this.focus + 1}`, R, sh.y + sh.h - 30, 'right');
    g.textBaseline = 'alphabetic';
  }

  drawRoom(g, key) {
    const T = this.T;
    const r = ROOMS[key];
    const st = STATIONS[key];
    const night = this.themeName === 'night';
    const R = 22, wTop = night ? 0.2 : 0.16, wBot = 0.05;
    // floor with a wash of the station color
    g.fillStyle = T.room; rr(g, r.x, r.y, r.w, r.h, R); g.fill();
    const grad = g.createLinearGradient(r.x, r.y, r.x, r.y + r.h);
    grad.addColorStop(0, alpha(st.tint, wTop));
    grad.addColorStop(1, alpha(st.tint, wBot));
    g.fillStyle = grad; rr(g, r.x, r.y, r.w, r.h, R); g.fill();
    // walls: a bright drawn line with a hairline inside it
    g.strokeStyle = T.wallLine; g.lineWidth = 3; rr(g, r.x, r.y, r.w, r.h, R); g.stroke();
    g.strokeStyle = T.wallInner; g.lineWidth = 1.2; rr(g, r.x + 7, r.y + 7, r.w - 14, r.h - 14, R - 6); g.stroke();

    // openings. s = +1 when the room is below the wall line (top wall), -1 for a bottom wall.
    const inside = (wy) => mix(T.room, st.tint, lerp(wTop, wBot, (wy - r.y) / r.h));
    const gapH = (x, wy, half, leaf) => {
      const s = wy === r.y ? 1 : -1;
      g.fillStyle = T.slab; g.fillRect(x - half, wy - 3, half * 2, 6);
      g.fillStyle = inside(wy); g.fillRect(x - half, s > 0 ? wy : wy - 10, half * 2, 10);
      g.strokeStyle = T.gold; g.lineWidth = 2.6; g.lineCap = 'round';
      for (const jx of [x - half, x + half]) { g.beginPath(); g.moveTo(jx, wy - 6); g.lineTo(jx, wy + 6); g.stroke(); }
      if (!leaf) return;
      const L = half * 2 - 6;
      g.beginPath(); g.moveTo(x - half, wy); g.lineTo(x - half, wy + s * L); g.stroke();
      g.strokeStyle = alpha(T.gold, 0.5); g.lineWidth = 1.2; g.setLineDash([4, 5]);
      g.beginPath(); g.arc(x - half, wy, L, 0, s * Math.PI / 2, s < 0); g.stroke();
      g.setLineDash([]);
    };
    const gapV = (wx, ya, yb, kind) => {
      const s = wx === r.x ? 1 : -1;
      g.fillStyle = T.slab; g.fillRect(wx - 3, ya, 6, yb - ya);
      g.fillStyle = inside((ya + yb) / 2); g.fillRect(s > 0 ? wx : wx - 10, ya, 10, yb - ya);
      g.strokeStyle = T.gold; g.lineWidth = 2.6; g.lineCap = 'round';
      for (const jy of [ya, yb]) { g.beginPath(); g.moveTo(wx - 6, jy); g.lineTo(wx + 6, jy); g.stroke(); }
      if (kind === 'double') {
        const L = (yb - ya) / 2 - 4;
        g.beginPath(); g.moveTo(wx, ya); g.lineTo(wx + s * L, ya); g.moveTo(wx, yb); g.lineTo(wx + s * L, yb); g.stroke();
        g.strokeStyle = alpha(T.gold, 0.5); g.lineWidth = 1.2; g.setLineDash([4, 5]);
        g.beginPath(); g.arc(wx, ya, L, 0, Math.PI / 2); g.stroke();
        g.beginPath(); g.arc(wx, yb, L, 0, -Math.PI / 2, true); g.stroke();
        g.setLineDash([]);
      } else { // roll-up door
        g.setLineDash([10, 7]); g.lineWidth = 2; g.beginPath(); g.moveTo(wx, ya + 8); g.lineTo(wx, yb - 8); g.stroke(); g.setLineDash([]);
      }
    };
    const d = doorOf(key);
    gapH(d.x, d.y, 28, key !== 'pods');
    if (key === 'lobby') gapV(r.x, 474, 576, 'double');
    if (key === 'dock') gapV(r.x + r.w, 464, 602, 'roll');

    // title sits outside the room (above, or below for the bottom row) so workers and bubbles never cover it
    const ty = r.y > 700 ? r.y + r.h + 11 : r.y - 31;
    g.textBaseline = 'top'; g.textAlign = 'left';
    g.fillStyle = st.tint; rr(g, r.x + 6, ty + 6, 11, 11, 5.5); g.fill();
    g.font = '650 23px ' + FONT; g.fillStyle = T.text; g.fillText(st.label, r.x + 25, ty);
    const tw = g.measureText(st.label).width;
    g.font = '500 17.5px ' + FONT; g.fillStyle = T.soft; g.fillText(st.sub, r.x + 25 + tw + 12, ty + 4.5);
    // remembered so live tags, badges and bubbles can keep off the title
    this.titleRects[key] = [r.x + 2, ty - 2, r.x + 25 + tw + 12 + g.measureText(st.sub).width + 4, ty + 27];

    const rnd = mulberry(key.length * 977 + r.x);
    const P = (x, y, w, h, rad = 7, col = T.prop) => { g.fillStyle = col; rr(g, x, y, w, h, rad); g.fill(); g.strokeStyle = T.propLine; g.lineWidth = 1.4; g.stroke(); };
    const O = (x, y, rad, col = T.prop) => { g.fillStyle = col; g.beginPath(); g.arc(x, y, rad, 0, 7); g.fill(); g.strokeStyle = T.propLine; g.lineWidth = 1.4; g.stroke(); };
    const plant = (x, y, s = 1) => {
      g.fillStyle = T.leaf;
      for (let i = 0; i < 7; i++) { g.beginPath(); g.ellipse(x + Math.cos(i * 0.9) * 9 * s, y + Math.sin(i * 0.9) * 9 * s, 9 * s, 4.5 * s, i * 0.9, 0, 7); g.fill(); }
      O(x, y, 5.5 * s, '#b9774f');
    };
    switch (key) {
      case 'archive': {
        // shelves along the back wall, seen from above: rows of spines
        for (let s = 0; s < 3; s++) {
          const sx = r.x + 25 + s * 134, sy = r.y + 14;
          P(sx, sy, 122, 38, 7, T.propHi);
          let bx = sx + 6;
          while (bx < sx + 110) {
            const bw = 5 + rnd() * 7;
            g.fillStyle = shade(['#8fb3ff', '#ffb38a', '#7fe0b0', '#e2bd6a', '#c79bff', '#ff8fb8'][(rnd() * 6) | 0], night ? -0.12 : 0.05);
            rr(g, bx, sy + 6 + rnd() * 4, bw, 24, 2); g.fill();
            bx += bw + 1.6;
          }
        }
        // a reading rug in the middle (flat: the way in from the door stays open) and low stacks in the front corners
        g.fillStyle = alpha('#8fb3ff', night ? 0.1 : 0.14); rr(g, r.x + 110, r.y + 150, 220, 84, 30); g.fill();
        g.setLineDash([3, 6]); g.strokeStyle = alpha('#8fb3ff', 0.4); g.lineWidth = 1.2; rr(g, r.x + 110, r.y + 150, 220, 84, 30); g.stroke(); g.setLineDash([]);
        for (const sx of [r.x + 14, r.x + r.w - 110]) {
          P(sx, r.y + 228, 96, 30, 7, T.propHi);
          for (let bx = sx + 6; bx < sx + 86; bx += 9) { g.fillStyle = shade(['#8fb3ff', '#ffb38a', '#7fe0b0', '#e2bd6a', '#c79bff'][(rnd() * 5) | 0], night ? -0.12 : 0.05); rr(g, bx, r.y + 233, 7, 20, 2); g.fill(); }
        }
        g.fillStyle = alpha('#ffd98a', night ? 0.22 : 0.3); g.beginPath(); g.ellipse(r.x + r.w - 62, r.y + 243, 30, 14, 0, 0, 7); g.fill();
        O(r.x + r.w - 62, r.y + 243, 4.5, '#ffe3a0');
        break;
      }
      case 'office': {
        // windows in the back wall
        for (const wx of [700, 1100]) {
          g.fillStyle = T.slab; g.fillRect(wx - 56, r.y - 4, 112, 8);
          g.strokeStyle = T.glassLine; g.lineWidth = 1.6;
          g.strokeRect(wx - 56, r.y - 4, 112, 8);
          g.beginPath(); g.moveTo(wx - 56, r.y); g.lineTo(wx + 56, r.y); g.stroke();
        }
        // rug
        g.fillStyle = alpha(T.gold, 0.07); g.beginPath(); g.ellipse(900, 196, 200, 78, 0, 0, 7); g.fill();
        g.setLineDash([3, 6]); g.strokeStyle = alpha(T.gold, 0.35); g.lineWidth = 1.2; g.beginPath(); g.ellipse(900, 196, 200, 78, 0, 0, 7); g.stroke(); g.setLineDash([]);
        P(642, 106, 52, 42, 10, T.propHi); this.note(g, 'TICKETS', 668, 163);
        P(1106, 106, 52, 42, 10, T.propHi); this.note(g, 'SHIP', 1132, 163);
        P(983, 236, 64, 36, 9); this.note(g, 'INBOX', 1015, 223);
        O(900, 62, 15, T.propHi); g.strokeStyle = T.gold; g.lineWidth = 1.6; g.beginPath(); g.arc(900, 62, 9, 0, 7); g.stroke();
        plant(652, 294, 1.1); plant(1150, 296, 0.95);
        P(1128, 44, 34, 28, 7); g.fillStyle = '#ff7a7a'; g.beginPath(); g.arc(1145, 58, 3.5, 0, 7); g.fill();
        break;
      }
      case 'antenna': {
        // consoles on the side walls, the dish pad in the middle (the dish itself turns, see drawDynamicProps)
        for (const cx of [r.x + 14, r.x + r.w - 46]) for (const cy of [r.y + 62, r.y + 166]) {
          P(cx, cy, 32, 84, 8, T.propHi);
          g.fillStyle = T.screen; rr(g, cx + 6, cy + 10, 20, 64, 4); g.fill();
          g.strokeStyle = alpha('#b59cff', 0.8); g.lineWidth = 1.4; g.beginPath();
          for (let i = 0; i <= 56; i += 4) g.lineTo(cx + 16 + Math.sin(i * 0.45) * 5 * Math.sin(i * 0.06), cy + 14 + i);
          g.stroke();
        }
        O(r.x + r.w / 2, r.y + 90, 60, T.prop);
        g.setLineDash([4, 7]); g.strokeStyle = alpha('#b59cff', 0.4); g.lineWidth = 1.3;
        g.beginPath(); g.arc(r.x + r.w / 2, r.y + 90, 76, Math.PI * 0.05, Math.PI * 0.95); g.stroke(); g.setLineDash([]);
        O(r.x + r.w - 72, r.y + 28, 7, T.propHi); g.fillStyle = '#ff5a5a'; g.beginPath(); g.arc(r.x + r.w - 72, r.y + 28, 3, 0, 7); g.fill();
        break;
      }
      case 'planning': {
        // pin boards either side of the door (stickies are added live)
        P(r.x + 20, r.y + 14, 162, 60, 6, T.paper);
        P(r.x + 258, r.y + 14, 162, 60, 6, T.paper);
        // round table with chairs
        for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2 + 0.52; O(r.x + 220 + Math.cos(a) * 58, r.y + 226 + Math.sin(a) * 40, 9, T.prop); }
        O(r.x + 220, r.y + 226, 42, T.propHi);
        g.fillStyle = T.paper; g.save(); g.translate(r.x + 212, r.y + 220); g.rotate(-0.2); rr(g, -12, -9, 26, 18, 2); g.fill(); g.restore();
        break;
      }
      case 'workbench': {
        // conveyor in two runs (the door is between them), robot arms behind, benches for the front row
        for (const bx of [r.x + 30, r.x + 330]) {
          P(bx, r.y + 52, 200, 34, 17, T.prop);
          g.strokeStyle = T.wallInner; g.lineWidth = 1.5;
          for (let x = bx + 20; x < bx + 190; x += 18) { g.beginPath(); g.moveTo(x, r.y + 57); g.lineTo(x, r.y + 81); g.stroke(); }
        }
        for (const ax of [r.x + 130, r.x + 430]) {
          g.strokeStyle = '#f2c14e'; g.lineWidth = 5; g.lineCap = 'round'; g.beginPath(); g.moveTo(ax, r.y + 30); g.lineTo(ax + 20, r.y + 56); g.stroke();
          O(ax, r.y + 30, 11, '#ff9f86'); O(ax + 20, r.y + 58, 5, '#ffd27a');
        }
        P(r.x + r.w / 2 - 30, r.y + r.h - 28, 60, 18, 5, '#b48a5a');
        for (const bx of [r.x + 130, r.x + r.w - 130]) {
          P(bx - 48, r.y + 186, 96, 24, 8, T.propHi);
          g.strokeStyle = alpha('#ff9f86', 0.9); g.lineWidth = 2.4; g.beginPath(); g.arc(bx - 26, r.y + 198, 6, 0, 7); g.stroke();
          g.fillStyle = '#e46a6a'; rr(g, bx + 14, r.y + 193, 20, 10, 3); g.fill();
        }
        break;
      }
      case 'engine': {
        // engine block with pistons, server racks (LEDs are live), two terminals for the front row
        P(r.x + 18, r.y + 16, 166, 64, 12, night ? '#2c4a4a' : '#cfe3da');
        for (let i = 0; i < 4; i++) { O(r.x + 44 + i * 38, r.y + 48, 13, T.propHi); O(r.x + 44 + i * 38, r.y + 48, 6, T.prop); }
        for (let i = 0; i < 3; i++) P(r.x + 262 + i * 56, r.y + 16, 46, 64, 6, T.screen);
        for (const tx of [1420, 1640]) P(tx - 31, r.y + 196, 62, 26, 7, T.propHi);
        break;
      }
      case 'switchboard': {
        // patch panels either side of the door (lit jacks and cables are live)
        for (const px of [r.x + 16, r.x + 192]) {
          P(px, r.y + 12, 92, 40, 8, T.propHi);
          for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) { g.fillStyle = T.screen; g.beginPath(); g.arc(px + 13 + i * 22, r.y + 21 + j * 11, 3.2, 0, 7); g.fill(); }
        }
        break;
      }
      case 'pods': {
        DESKS.forEach((d) => {
          const y = d.row === 0 ? d.y - 24 : d.y - 16;
          P(d.x - 36, y, 72, 26, 9, T.propHi);
          g.fillStyle = T.screen; rr(g, d.x - 15, y + (d.row === 0 ? 4 : 10), 30, 12, 4); g.fill();
        });
        // water cooler by the east wall
        O(r.x + r.w - 18, r.y + r.h / 2 - 34, 10, T.propHi); O(r.x + r.w - 18, r.y + r.h / 2 - 34, 6, night ? '#5c9fd0' : '#9fd0f2');
        break;
      }
      case 'lobby': {
        P(101, 470, 48, 26, 8, T.propHi); this.note(g, 'TICKETS', 125, 508);
        O(322, 458, 13, T.paper); g.strokeStyle = '#3a3f5c'; g.lineWidth = 1.8; g.lineCap = 'round'; g.beginPath(); g.moveTo(322, 458); g.lineTo(322, 450); g.moveTo(322, 458); g.lineTo(328, 461); g.stroke();
        P(198, 580, 114, 20, 10);
        plant(328, 590, 0.8); plant(74, 590, 0.8);
        break;
      }
      case 'dock': {
        P(1590, 450, 44, 40, 9, T.propHi);
        // roller conveyor out to the truck
        P(1640, 526, 108, 26, 8, T.prop);
        g.strokeStyle = T.wallInner; g.lineWidth = 1.5;
        for (let x = 1652; x < 1742; x += 12) { g.beginPath(); g.moveTo(x, 530); g.lineTo(x, 548); g.stroke(); }
        P(1498, 552, 36, 36, 5, '#b48a5a'); P(1538, 564, 26, 24, 5, '#c49a68'); P(1503, 524, 26, 24, 5, '#c9a777');
        break;
      }
      default: break;
    }
  }

  drawLights(ctx) {
    for (const key of Object.keys(ROOMS)) {
      const v = this.stationLight[key];
      if (v < 0.02) continue;
      const r = ROOMS[key];
      const st = STATIONS[key];
      // the glow is painted once at full strength into a soft low-resolution bitmap; each frame only fades it
      const la = Math.min(1, this.T.lightAlpha * 1.4);
      ctx.globalAlpha = Math.min(1, v);
      this.stamp(ctx, `light|${key}|${this.themeName}`, r.x - 3, r.y - 3, r.w + 6, r.h + 6, 1, (g) => {
        const cx = 3 + r.w / 2, cy = 3 + r.h / 2;
        const gr = g.createRadialGradient(cx, cy, 10, cx, cy, Math.max(r.w, r.h) * 0.7);
        gr.addColorStop(0, alpha(st.tint, la));
        gr.addColorStop(1, alpha(st.tint, 0));
        g.fillStyle = gr;
        rr(g, 3, 3, r.w, r.h, 22); g.fill();
        g.strokeStyle = alpha(st.tint, 0.8); g.lineWidth = 3.5;
        rr(g, 3, 3, r.w, r.h, 22); g.stroke();
      }, 0.75);
    }
    ctx.globalAlpha = 1;
  }

  drawDynamicProps(ctx) {
    const T = this.T, t = this.time;
    // inbox pile
    for (let i = 0; i < Math.min(this.inboxCount, 8); i++) {
      ctx.fillStyle = shade('#e6c27a', -0.05 * (i % 3));
      rr(ctx, 995 + (i % 2) * 14, 258 - Math.floor(i / 2) * 6, 20, 10, 3); ctx.fill();
    }
    // dish
    const ant = ROOMS.antenna;
    const busy = this.stationLight.antenna;
    const ang = t * (0.3 + busy * 2.5);
    const dx = ant.x + ant.w / 2, dy = ant.y + 90;
    ctx.save(); ctx.translate(dx, dy); ctx.rotate(ang);
    ctx.fillStyle = '#d8dcf0'; ctx.beginPath(); ctx.ellipse(0, 0, 42, 28, 0, 0, 7); ctx.fill();
    ctx.fillStyle = '#b8bfdc'; ctx.beginPath(); ctx.ellipse(0, 0, 28, 17, 0, 0, 7); ctx.fill();
    ctx.strokeStyle = '#9aa2c4'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(36, 0); ctx.stroke();
    ctx.fillStyle = '#b59cff'; ctx.beginPath(); ctx.arc(36, 0, 5, 0, 7); ctx.fill();
    ctx.restore();
    if (busy > 0.05) {
      for (let i = 0; i < 3; i++) {
        const ph = (t * 0.9 + i / 3) % 1;
        ctx.strokeStyle = alpha('#b59cff', (1 - ph) * busy * 0.8); ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(dx, dy, 50 + ph * 90, 0, 7); ctx.stroke();
      }
    }
    // engine rack LEDs + terminal text
    const eng = ROOMS.engine; const eb = this.stationLight.engine;
    for (let i = 0; i < 3; i++) for (let c = 0; c < 3; c++) for (let j = 0; j < 4; j++) {
      const n = i * 12 + c * 4 + j;
      const on = Math.sin(t * (3 + eb * 12) + n * 3.1 + j * 1.7) > (0.4 - eb * 0.6);
      ctx.fillStyle = on ? (n % 3 === 0 ? '#ffc65c' : '#7fe0b0') : alpha('#7fe0b0', 0.18);
      ctx.fillRect(eng.x + 273 + i * 56 + c * 12 - 2.4, eng.y + 28 + j * 13 - 2.4, 4.8, 4.8); // a square this small reads as a dot and is far cheaper than a circle
    }
    [1420, 1640].forEach((tx, i) => {
      const x = tx - 31, y = eng.y + 196;
      ctx.fillStyle = T.screen; rr(ctx, x + 5, y + 4, 52, 18, 4); ctx.fill();
      ctx.fillStyle = alpha('#7fe0b0', 0.45 + eb * 0.55);
      for (let l = 0; l < 3; l++) ctx.fillRect(x + 9, y + 7 + l * 5, 8 + ((Math.sin(t * (2 + eb * 8) + l + i) + 1) * 17), 2);
    });
    // switchboard jacks + cables
    const sw = ROOMS.switchboard; const sb = this.stationLight.switchboard;
    const jack = (i, j) => [sw.x + (i < 4 ? 29 : 205) + (i % 4) * 22, sw.y + 21 + j * 11];
    for (let i = 0; i < 8; i++) for (let j = 0; j < 3; j++) {
      const lit = Math.sin(t * (1 + sb * 9) + i * 1.3 + j * 2.2) > 0.6 - sb * 0.8;
      if (lit) { const [jx, jy] = jack(i, j); ctx.fillStyle = alpha('#7ad3e8', 0.95); ctx.fillRect(jx - 2.5, jy - 2.5, 5, 5); }
    }
    ctx.lineWidth = 2.4; ctx.lineCap = 'round';
    [['#ff8fb8', 0, 3], ['#ffc65c', 5, 7], ['#7ad3e8', 1, 2]].forEach(([col, a, b], i) => {
      const [ax, ay] = jack(a, i), [bx, by] = jack(b, (i + 1) % 3);
      ctx.strokeStyle = alpha(col, 0.8);
      ctx.beginPath(); ctx.moveTo(ax, ay);
      ctx.quadraticCurveTo((ax + bx) / 2, sw.y + 66 + Math.sin(t + i) * 3, bx, by);
      ctx.stroke();
    });
    // planning stickies
    const pl = ROOMS.planning;
    for (let i = 0; i < Math.min(16, this.stickies + 3); i++) {
      const col = ['#ffd27a', '#ff9fb8', '#9fe0b8', '#a8c8ff'][i % 4];
      const c = i % 8, x = (c < 4 ? pl.x + 28 : pl.x + 266) + (c % 4) * 38, y = pl.y + 20 + Math.floor(i / 8) * 25;
      ctx.fillStyle = col; ctx.save(); ctx.translate(x + 12, y + 10); ctx.rotate(Math.sin(i * 7.3) * 0.08); rr(ctx, -12, -10, 26, 20, 3); ctx.fill(); ctx.restore();
    }
    // conveyor motion
    const wb = ROOMS.workbench; const wbl = this.stationLight.workbench;
    ctx.fillStyle = alpha('#ff9f86', 0.6 + wbl * 0.4);
    for (const bx of [wb.x + 30, wb.x + 330]) for (let i = 0; i < 3; i++) {
      const u = ((t * (16 + wbl * 60)) + i * 58) % 174;
      ctx.globalAlpha = Math.min(1, u / 14, (174 - u) / 14);
      rr(ctx, bx + 2 + u, wb.y + 60, 22, 18, 4); ctx.fill();
    }
    ctx.globalAlpha = 1;
    // pod desk screens light up for occupied desks
    for (const w of this.workers.values()) {
      if (w.gone || w.hasDesk === false || !(w.desk < DESKS.length)) continue; // spare places along the wall have no screen
      const d = DESKS[w.desk];
      const y = (d.row === 0 ? d.y - 24 : d.y - 16) + (d.row === 0 ? 4 : 10);
      ctx.fillStyle = alpha(w.color, w.state === 'think' ? 0.95 : 0.55);
      rr(ctx, d.x - 13, y + 2, 26, 8, 3); ctx.fill();
    }
    // the truck waits on the road outside the dock
    const dk = ROOMS.dock;
    const tx = dk.x + dk.w + 16 + this.truck.x, ty = dk.y + 76;
    const ta = Math.max(0, Math.min(1, 1 - (this.truck.x - 30) / 110));
    if (ta > 0) {
      ctx.save();
      ctx.globalAlpha = ta;
      ctx.fillStyle = 'rgba(0,0,0,0.22)'; ctx.beginPath(); ctx.ellipse(tx + 66, ty + 92, 74, 8, 0, 0, 7); ctx.fill();
      ctx.fillStyle = '#ece7db'; rr(ctx, tx, ty, 94, 80, 10); ctx.fill();
      ctx.fillStyle = '#d9b25f'; rr(ctx, tx + 94, ty + 24, 40, 56, 10); ctx.fill();
      ctx.fillStyle = T.screen; rr(ctx, tx + 110, ty + 32, 19, 18, 5); ctx.fill();
      ctx.fillStyle = '#2a2d3a'; [tx + 22, tx + 70, tx + 114].forEach((x) => { ctx.beginPath(); ctx.arc(x, ty + 83, 10, 0, 7); ctx.fill(); });
      ctx.fillStyle = '#8f96ab'; [tx + 22, tx + 70, tx + 114].forEach((x) => { ctx.beginPath(); ctx.arc(x, ty + 83, 4, 0, 7); ctx.fill(); });
      ctx.fillStyle = '#b8902f'; ctx.font = '700 11.5px ' + FONT; ctx.textAlign = 'center'; ctx.fillText('CLAUDE CO.', tx + 47, ty + 30);
      for (let i = 0; i < Math.min(3, this.truck.crates); i++) { ctx.fillStyle = '#c49a68'; rr(ctx, tx + 9 + i * 27, ty + 46, 22, 20, 4); ctx.fill(); }
      ctx.restore();
    }
    ctx.textAlign = 'left';
  }

  drawPipes(ctx) {
    const T = this.T;
    for (const pts of [PIPE_TICKETS, PIPE_SHIP, PIPE_INTAKE]) {
      ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      ctx.strokeStyle = T.pipe; ctx.lineWidth = 12;
      ctx.beginPath(); pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.stroke();
      ctx.strokeStyle = T.pipeHi; ctx.lineWidth = 2;
      ctx.beginPath(); pts.forEach(([x, y], i) => (i ? ctx.lineTo(x - 3, y - 3) : ctx.moveTo(x - 3, y - 3))); ctx.stroke();
    }
    for (const c of this.capsules) {
      const [x, y] = polyAt(c.pts, ease(Math.min(1, c.t)));
      ctx.save();
      ctx.fillStyle = c.color;
      ctx.globalAlpha = 0.16; ctx.beginPath(); ctx.arc(x, y, 19, 0, 7); ctx.fill();
      ctx.globalAlpha = 0.22; ctx.beginPath(); ctx.arc(x, y, 13, 0, 7); ctx.fill();
      ctx.globalAlpha = 1;
      if (c.kind === 'crate') { rr(ctx, x - 11, y - 9, 22, 18, 4); ctx.fill(); }
      else if (c.kind === 'letter') { rr(ctx, x - 12, y - 8, 24, 16, 4); ctx.fill(); ctx.strokeStyle = 'rgba(0,0,0,0.25)'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(x - 12, y - 8); ctx.lineTo(x, y + 1); ctx.lineTo(x + 12, y - 8); ctx.stroke(); }
      else { rr(ctx, x - 9, y - 6, 18, 12, 6); ctx.fill(); }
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

  drawStationBadges(ctx) {
    const occ = this.occupancy || {}, T = this.T;
    ctx.font = '700 15px ' + FONT;
    for (const key of Object.keys(occ)) {
      if (!ROOMS[key] || key === 'office') continue;
      const r = ROOMS[key];
      const n = occ[key];
      const txt = `${n} working`;
      const w = this.textW(ctx, txt, '700 15px ' + FONT) + 22;
      const tr = this.titleRects && this.titleRects[key];
      const x = r.x + r.w - w - 4, y = r.y > 700 ? r.y + r.h + 9 : r.y - 33;
      if (tr && tr[2] > x - 8) {
        // the title line runs into the badge: fade the end of the sub label out under it instead of colliding
        const bg = r.y > UA && r.y < LA ? T.aisle : T.slab;
        const gr = ctx.createLinearGradient(x - 34, 0, x - 6, 0);
        gr.addColorStop(0, alpha(bg, 0)); gr.addColorStop(1, bg);
        ctx.fillStyle = gr; ctx.fillRect(x - 34, y - 1, 28, 28);
        ctx.fillStyle = bg; ctx.fillRect(x - 6, y - 1, tr[2] - x + 12, 28);
      }
      this.stamp(ctx, `badge|${key}|${n}`, x - 1, y - 1, w + 2, 27, 1, (g) => {
        g.font = '700 15px ' + FONT;
        g.fillStyle = alpha(STATIONS[key].tint, 0.95); rr(g, 1, 1, w, 25, 12.5); g.fill();
        g.fillStyle = '#1a1d2b'; g.fillText(txt, 12, 18.5);
      });
    }
  }

  // The foreman sits behind his desk: chair, then him, then the desk and monitors over his lap.
  drawForeman(ctx) {
    const f = this.foreman, T = this.T, t = this.time;
    const x = FOREMAN_POS.x, y = FOREMAN_POS.y;
    const bob = f.state === 'typing' ? Math.sin(t * 18) * 1.2 : Math.sin(t * 2) * 1;
    const edge = () => { ctx.strokeStyle = T.propLine; ctx.lineWidth = 1.4; ctx.stroke(); };
    ctx.fillStyle = T.prop; rr(ctx, x - 31, y - 64, 62, 80, 18); ctx.fill(); edge();
    const bmp = this.axoBitmap(f, 1.45, {
      morph: morphOf('gold'), dir: 1, phase: 0, walking: false, blink: f.blink, T, hat: 'crown',
      look: f.state === 'thinking' ? Math.sin(t * 1.5) * 0.6 : 0, arms: f.state === 'typing' ? 'type' : f.state === 'dispatching' ? 'wave' : 'rest', t,
      selected: this.selected === 'foreman' || this.hover === 'foreman', faceMode: f.state === 'thinking' ? 'think' : 'normal', noShadow: true,
    });
    ctx.drawImage(bmp, x - SPRITE.ox * 1.45, y + 28 + bob - SPRITE.oy * 1.45, SPRITE.w * 1.45, SPRITE.h * 1.45);
    // desk
    ctx.fillStyle = T.shadow; ctx.globalAlpha = 0.45; rr(ctx, x - 127, y + 15, 254, 58, 20); ctx.fill(); ctx.globalAlpha = 1;
    ctx.fillStyle = T.propHi; rr(ctx, x - 128, y + 10, 256, 58, 20); ctx.fill();
    rr(ctx, x - 128, y + 10, 256, 58, 20); edge();
    // monitors on the desk
    const active = f.state !== 'idle';
    for (let i = 0; i < 3; i++) {
      const mx = x - 80 + i * 80, my = y + 24;
      ctx.fillStyle = T.propLine; ctx.fillRect(mx - 3, my - 2, 6, 8);
      ctx.fillStyle = T.screen; rr(ctx, mx - 25, my - 30, 50, 30, 6); ctx.fill();
      ctx.fillStyle = active ? alpha(i === 1 ? '#e2bd6a' : '#8fb3ff', 0.95) : alpha('#8fb3ff', 0.4);
      for (let l = 0; l < 4; l++) {
        const wdt = active ? 9 + ((Math.sin(t * 7 + l * 2 + i) + 1) * 14) : 16 + l * 4;
        ctx.fillRect(mx - 19, my - 25 + l * 6, wdt, 2.6);
      }
    }
    // nameplate on the desk front
    ctx.font = '700 15px ' + FONT; ctx.textAlign = 'center';
    const label = 'Foreman';
    const lw = ctx.measureText(label).width + 26;
    ctx.fillStyle = alpha('#e2bd6a', 0.97); rr(ctx, x - lw / 2, y + 34, lw, 25, 12.5); ctx.fill();
    ctx.fillStyle = '#1a1d2b'; ctx.fillText(label, x, y + 52);
    ctx.textAlign = 'left';
  }

  // A worker sprite is about forty small paths, and small anti-aliased paths are the slow thing on a GPU canvas.
  // So each worker is drawn into its own little bitmap (refreshed every other frame, staggered between workers) and
  // the floor only pays for one image per worker. willReadFrequently keeps those bitmaps on the CPU, where a few
  // dozen tiny paths cost next to nothing.
  drawWorker(ctx, w) {
    const sk = this.sk;
    const sel = w.id === this.selected, hov = w.id === this.hover;
    // heading follows the walk; standing still keeps the last one (they face what they walked up to)
    if (w.hd === undefined) { w.hd = Math.PI / 2; w.hx = w.x; w.hy = w.y; }
    const dx = w.x - w.hx, dy = w.y - w.hy;
    if (dx * dx + dy * dy > 0.04) { const want = Math.atan2(dy, dx); let d = want - w.hd; d = Math.atan2(Math.sin(d), Math.cos(d)); w.hd += d * 0.22; }
    w.hx = w.x; w.hy = w.y;
    const cx = w.x, cy = w.y - TOKEN.lift * sk;
    ctx.globalAlpha = w.alpha;
    if (sel || hov) {
      ctx.strokeStyle = sel ? alpha('#e2bd6a', 0.95) : alpha(w.color, 0.7); ctx.lineWidth = 2.2 * sk;
      ctx.beginPath(); ctx.arc(cx, cy, 25 * sk, 0, 7); ctx.stroke();
    }
    const working = w.state === 'work' && !w.path.length;
    const bmp = this.tokenBitmap(w, sk, {
      morph: morphOf(w.morph), hat: w.hat, t: this.time, phase: w.phase, walking: w.path.length > 0, blink: w.blink,
      working, think: w.state === 'think', oops: !!(w.cur && w.cur.result === 'error'), lane: w.lane || 0,
    });
    // a soft contact shadow, then the token turned to its heading
    ctx.fillStyle = this.themeName === 'night' ? 'rgba(0,0,0,0.32)' : 'rgba(60,45,20,0.16)';
    ctx.beginPath(); ctx.ellipse(cx + 2 * sk, cy + 3.5 * sk, 21 * sk, 17 * sk, 0, 0, 7); ctx.fill();
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(w.hd);
    const R = TOKEN.r * TOKEN.k * sk;
    ctx.drawImage(bmp, -R, -R, R * 2, R * 2);
    ctx.restore();
    if (w.type === 'Explore' && working) {
      // the explorer's lamp: a soft cone ahead of the token
      const a = w.hd, ux = Math.cos(a), uy = Math.sin(a), px = -uy, py = ux;
      ctx.fillStyle = 'rgba(255,240,180,0.16)';
      ctx.beginPath(); ctx.moveTo(cx + ux * 14 * sk, cy + uy * 14 * sk);
      ctx.lineTo(cx + (ux * 52 + px * 16) * sk, cy + (uy * 52 + py * 16) * sk); ctx.lineTo(cx + (ux * 52 - px * 16) * sk, cy + (uy * 52 - py * 16) * sk); ctx.closePath(); ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  // A top-down token drawn through its own bitmap like the side sprites (refreshed every other frame, staggered).
  tokenBitmap(holder, scale, o) {
    const res = Math.min(4, Math.ceil(scale * this.cam.z * this.dpr * 1.25 * 8) / 8);
    let sp = holder.token;
    if (!sp) { const c = document.createElement('canvas'); sp = holder.token = { c, g: c.getContext('2d', { willReadFrequently: true }), n: (this.spriteSeq = (this.spriteSeq || 0) + 1), res: 0 }; }
    if (sp.res !== res || (this.frame + sp.n) % 2 === 0) {
      const q = res * TOKEN.k, b = Math.ceil(TOKEN.r * 2 * q);
      if (sp.c.width !== b || sp.c.height !== b) { sp.c.width = b; sp.c.height = b; }
      const g = sp.g;
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.clearRect(0, 0, b, b);
      g.setTransform(q, 0, 0, q, TOKEN.r * q, TOKEN.r * q);
      drawToken(g, o);
      sp.res = res;
    }
    return sp.c;
  }

  drawNameTag(ctx, w) {
    if (w.alpha < 0.3) return;
    const sel = w.id === this.selected || w.id === this.hover;
    const font = '700 11.5px Inter, "Segoe UI", sans-serif';
    const tw = this.textW(ctx, w.name, font) + 14;
    // a tag that drifts across a room title goes faint so the title stays readable
    const k = this.k || 1, x0 = w.x - (tw / 2) * k, x1 = w.x + (tw / 2) * k, y0 = w.y + 8 * k, y1 = w.y + 24 * k;
    let over = false;
    if (!sel && this.titleRects) for (const key in this.titleRects) { const tr = this.titleRects[key]; if (x0 < tr[2] && x1 > tr[0] && y0 < tr[3] && y1 > tr[1]) { over = true; break; } }
    w.tagFade = lerp(w.tagFade ?? 1, over ? 0.16 : 1, 0.2);
    ctx.globalAlpha = w.alpha * w.tagFade;
    this.stamp(ctx, `tag|${w.name}|${sel ? w.color : ''}`, w.x - (tw / 2 + 1) * k, w.y + 7 * k, tw + 2, 18, k, (g) => {
      g.font = font; g.textAlign = 'center';
      g.fillStyle = sel ? w.color : alpha('#141724', 0.78);
      rr(g, 1, 1, tw, 16, 8); g.fill();
      g.fillStyle = sel ? '#141724' : '#f3efe6';
      g.fillText(w.name, 1 + tw / 2, 12.5);
    });
    ctx.globalAlpha = 1;
  }

  // A speech bubble through stamp(). (ax, ay) is the speaker's feet, dy the bubble's anchor above them in bubble
  // units, k the bubble scale. A thinking bubble's three pulsing dots are the only part drawn live.
  stampBubble(ctx, ax, ay, dy, k, b, color, emphasize, lifted) {
    if (!b) return;
    const key = `${b.kind}|${b.text || ''}|${color}|${emphasize ? 1 : 0}|${lifted ? 1 : 0}|${this.themeName}`;
    if (b.kind === 'think') {
      const wdt = Math.max(46, b.text ? this.textW(ctx, b.text, '600 10px Inter, sans-serif') + 22 : 46);
      this.stamp(ctx, key, ax, ay + (dy - 18) * k, wdt + 5, 46, k, (g) => { g.translate(0, 18); this.drawBubble(g, 0, 0, b, color, emphasize, lifted, false); });
      const t = this.time;
      for (let i = 0; i < 3; i++) {
        ctx.fillStyle = alpha('#3a3630', 0.35 + 0.65 * Math.max(0, Math.sin(t * 6 - i * 0.8)));
        ctx.beginPath(); ctx.arc(ax + (14 + i * 8) * k, ay + (dy - 4) * k, 2.6 * k, 0, 7); ctx.fill();
      }
      return;
    }
    const bw = this.textW(ctx, clipText(b.text || '', emphasize ? 60 : 34), '600 11.5px Inter, "Segoe UI", sans-serif') + 22;
    this.stamp(ctx, key, ax - (bw / 2 + 2) * k, ay + (dy - 25) * k, bw + 4, 34, k, (g) => { g.translate(bw / 2 + 2, 25); this.drawBubble(g, 0, 0, b, color, emphasize, lifted); });
  }

  drawBubble(ctx, x, y, b, color, emphasize, lifted, dots = true) {
    if (!b) return;
    const T = this.T;
    if (b.kind === 'think') {
      const t = this.time;
      ctx.fillStyle = this.themeName === 'night' ? '#f3efe6' : '#ffffff';
      ctx.strokeStyle = alpha(color, 0.6); ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(x + 6, y + 22, 3, 0, 7); ctx.fill();
      ctx.beginPath(); ctx.arc(x + 12, y + 14, 4.5, 0, 7); ctx.fill();
      const label = b.text || '';
      const wdt = Math.max(46, label ? this.textW(ctx, label, '600 10px Inter, sans-serif') + 22 : 46);
      ctx.font = '600 10px Inter, sans-serif';
      rr(ctx, x + 2, y - 16, wdt, 24, 12); ctx.fill(); ctx.stroke();
      for (let i = 0; dots && i < 3; i++) {
        ctx.fillStyle = alpha('#3a3630', 0.35 + 0.65 * Math.max(0, Math.sin(t * 6 - i * 0.8)));
        ctx.beginPath(); ctx.arc(x + 14 + i * 8, y - 4, 2.6, 0, 7); ctx.fill();
      }
      if (label) { ctx.fillStyle = '#6d665a'; ctx.fillText(label, x + 38, y); }
      return;
    }
    const text = clipText(b.text || '', emphasize ? 60 : 34);
    const font = '600 11.5px Inter, "Segoe UI", sans-serif';
    const tw = this.textW(ctx, text, font);
    ctx.font = font;
    const bw = tw + 22, bh = 24;
    const bx = x - bw / 2, by = y - bh;
    // a soft offset shadow from two flat shapes: far cheaper than a blurred canvas shadow on every bubble
    ctx.fillStyle = 'rgba(0,0,0,0.1)'; rr(ctx, bx - 1.5, by + 1, bw + 3, bh + 4.5, 14); ctx.fill();
    ctx.fillStyle = 'rgba(0,0,0,0.13)'; rr(ctx, bx, by + 2, bw, bh + 1.5, 12.5); ctx.fill();
    ctx.fillStyle = b.kind === 'err' ? '#ffe3e0' : this.themeName === 'night' ? '#f6f2ea' : '#ffffff';
    rr(ctx, bx, by, bw, bh, 12); ctx.fill();
    if (!lifted) { ctx.beginPath(); ctx.moveTo(x - 5, by + bh - 1); ctx.lineTo(x, by + bh + 6); ctx.lineTo(x + 5, by + bh - 1); ctx.fill(); }
    ctx.fillStyle = color; rr(ctx, bx + 6, by + 8, 4, 8, 2); ctx.fill();
    ctx.fillStyle = b.kind === 'err' ? '#b3261e' : '#2e2a24';
    ctx.fillText(text, bx + 14, by + 16);
  }
}
for (const key of SIM_STATE) Object.defineProperty(Scene2D.prototype, key, { get() { return this.sims[this.focus][key]; } });

// The bitmap a worker sprite is cached in, in sprite units: big enough for every hat, pose and carried item.
const SPRITE = { w: 76, h: 78, ox: 38, oy: 70 };

// The 2D axolotl worker. (x, y) is the feet position; o.morph is a palette from MORPHS.
function drawAxo(ctx, o) {
  const { x, y, morph: M, scale: s, dir, phase, walking, t } = o;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(s * dir, s);
  // shadow
  if (!o.noShadow) { ctx.fillStyle = 'rgba(0,0,0,0.22)'; ctx.beginPath(); ctx.ellipse(0, 1, 15, 4.5, 0, 0, 7); ctx.fill(); }
  if (o.arms === 'sip') ctx.rotate(Math.sin(t * 1.1 + (o.lane || 0)) * 0.05); // easy sway on a break
  const bounce = walking ? Math.abs(Math.sin(phase)) * 2.5 : 0;
  // tail (behind, sways)
  const sway = Math.sin(t * 3 + phase) * (walking ? 5 : 2.5);
  ctx.fillStyle = M.body;
  ctx.beginPath(); ctx.moveTo(-6, -14 - bounce); ctx.quadraticCurveTo(-20, -18 - bounce + sway * 0.3, -27, -10 + sway); ctx.quadraticCurveTo(-18, -6 - bounce, -6, -7 - bounce); ctx.closePath(); ctx.fill();
  ctx.fillStyle = alpha(M.gill, 0.55);
  ctx.beginPath(); ctx.moveTo(-10, -15 - bounce); ctx.quadraticCurveTo(-21, -21 - bounce + sway * 0.3, -27, -10 + sway); ctx.quadraticCurveTo(-20, -15 - bounce, -10, -13 - bounce); ctx.fill();
  // legs
  const legA = walking ? Math.sin(phase) * 3.5 : 0;
  ctx.fillStyle = shade(M.body, -0.12);
  rr(ctx, -8 + legA * 0.4, -7, 6, 7, 3); ctx.fill();
  rr(ctx, 2 - legA * 0.4, -7, 6, 7, 3); ctx.fill();
  ctx.translate(0, -bounce);
  // body
  ctx.fillStyle = M.body; ctx.beginPath(); ctx.ellipse(0, -15, 11.5, 10, 0, 0, 7); ctx.fill();
  ctx.fillStyle = M.belly; ctx.beginPath(); ctx.ellipse(1.5, -13, 6.5, 6, 0, 0, 7); ctx.fill();
  // arms
  ctx.strokeStyle = shade(M.body, -0.08); ctx.lineWidth = 4.2; ctx.lineCap = 'round';
  const armSwing = walking ? Math.sin(phase + Math.PI) * 3 : 0;
  let la = [-8, -17, -12, -10 + armSwing], ra = [8, -17, 12, -10 - armSwing];
  if (o.arms === 'work') { const k = Math.sin(t * 14) * 3; la = [-8, -17, -2, -21 + k]; ra = [8, -17, 15, -21 - k]; }
  if (o.arms === 'type') { const k = Math.sin(t * 22) * 1.5; la = [-8, -17, -4, -10 + k]; ra = [8, -17, 8, -10 - k]; }
  if (o.arms === 'wave') { const k = Math.sin(t * 10) * 4; ra = [8, -17, 14 + k * 0.3, -32 + k]; }
  if (o.arms === 'chin') { ra = [8, -17, 5, -27]; }
  if (o.arms === 'sip') { const sip = Math.max(0, Math.sin(t * 0.9 + (o.lane || 0))); ra = [8, -17, 12 - sip * 5, -15 - sip * 11]; }
  ctx.beginPath(); ctx.moveTo(la[0], la[1]); ctx.lineTo(la[2], la[3]); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(ra[0], ra[1]); ctx.lineTo(ra[2], ra[3]); ctx.stroke();
  if (o.carry) drawCarry(ctx, o.carry, ra[2], ra[3], t);
  // gills: three fronds a side with round tips
  const wig = Math.sin(t * 4 + phase) * 0.12;
  ctx.strokeStyle = M.gill; ctx.lineWidth = 2.6;
  for (const side of [-1, 1]) {
    for (let i = 0; i < 3; i++) {
      const a = (-0.55 + i * 0.5 + wig * side) ;
      const bx = side * 13, by = -37 + i * 3;
      const ex = bx + side * Math.cos(a) * 9, ey = by - Math.sin(a) * 9 - 2;
      ctx.beginPath(); ctx.moveTo(bx, by); ctx.lineTo(ex, ey); ctx.stroke();
      ctx.fillStyle = M.gill; ctx.beginPath(); ctx.arc(ex, ey, 2.4, 0, 7); ctx.fill();
    }
  }
  // head
  ctx.fillStyle = M.body; ctx.beginPath(); ctx.ellipse(0, -35, 15, 11.5, 0, 0, 7); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.18)'; ctx.beginPath(); ctx.ellipse(-4, -41, 7, 3, -0.2, 0, 7); ctx.fill();
  // face
  const look = (o.look || 0) * 2 + (walking ? 1.5 : 0);
  ctx.fillStyle = '#1d1b26';
  if (o.faceMode === 'think') { ctx.fillRect(-7 + look, -36, 4.5, 1.8); ctx.fillRect(3 + look, -36, 4.5, 1.8); }
  else if (o.blink < 0) { ctx.fillRect(-7 + look, -35, 4.5, 1.4); ctx.fillRect(3 + look, -35, 4.5, 1.4); }
  else {
    ctx.beginPath(); ctx.arc(-5 + look, -35, 2.4, 0, 7); ctx.arc(5 + look, -35, 2.4, 0, 7); ctx.fill();
    ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(-4.2 + look, -36, 0.9, 0, 7); ctx.arc(5.8 + look, -36, 0.9, 0, 7); ctx.fill();
  }
  ctx.strokeStyle = o.faceMode === 'oops' ? '#b3261e' : '#1d1b26'; ctx.lineWidth = 1.3;
  ctx.beginPath();
  if (o.faceMode === 'oops') { ctx.moveTo(-4 + look, -28.5); ctx.quadraticCurveTo(look, -31, 4 + look, -28.5); }
  else { ctx.moveTo(-5 + look, -30.5); ctx.quadraticCurveTo(look, -27, 5 + look, -30.5); }
  ctx.stroke();
  ctx.fillStyle = 'rgba(255,120,150,0.35)'; ctx.beginPath(); ctx.ellipse(-10 + look, -31, 2.6, 1.6, 0, 0, 7); ctx.ellipse(10 + look, -31, 2.6, 1.6, 0, 0, 7); ctx.fill();
  if (o.headlamp) {
    ctx.fillStyle = 'rgba(255,240,180,0.18)';
    ctx.beginPath(); ctx.moveTo(4, -47); ctx.lineTo(44, -70); ctx.lineTo(50, -30); ctx.closePath(); ctx.fill();
  }
  drawHat(ctx, o.hat, t);
  if (o.selected) { ctx.strokeStyle = alpha('#e2bd6a', 0.9); ctx.lineWidth = 1.5; ctx.beginPath(); ctx.ellipse(0, -35, 17, 13.5, 0, 0, 7); ctx.stroke(); }
  ctx.restore();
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
    case 'party':
      ctx.fillStyle = '#ff8fb8'; ctx.beginPath(); ctx.moveTo(-7.5, y0 + 1); ctx.lineTo(0, y0 - 17); ctx.lineTo(7.5, y0 + 1); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = '#fff1b0'; ctx.lineWidth = 1.8; ctx.beginPath(); ctx.moveTo(-5.2, y0 - 4); ctx.lineTo(4.4, y0 - 7); ctx.moveTo(-2.6, y0 - 10.5); ctx.lineTo(2.2, y0 - 12); ctx.stroke();
      ctx.fillStyle = '#7ad3e8'; ctx.fillRect(-8.5, y0 - 0.5, 17, 2.6);
      ctx.fillStyle = '#ffd27a'; ctx.beginPath(); ctx.arc(0, y0 - 18, 3.2, 0, 7); ctx.fill(); break;
    case 'crown':
      ctx.fillStyle = '#ffe08a';
      ctx.beginPath(); ctx.moveTo(-10, y0 + 1); ctx.lineTo(-10, y0 - 8); ctx.lineTo(-5, y0 - 4); ctx.lineTo(0, y0 - 10); ctx.lineTo(5, y0 - 4); ctx.lineTo(10, y0 - 8); ctx.lineTo(10, y0 + 1); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = '#3a3f5c'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(0, -35, 15.5, Math.PI * 0.15, Math.PI * 0.55); ctx.stroke();
      ctx.fillStyle = '#3a3f5c'; ctx.beginPath(); ctx.arc(-14.5, -33, 3, 0, 7); ctx.fill(); break;
    default: break;
  }
}

function drawCarry(ctx, kind, hx, hy, t) {
  ctx.save();
  ctx.translate(hx, hy);
  switch (kind) {
    case 'book': ctx.fillStyle = '#8fb3ff'; rr(ctx, -2, -6, 11, 13, 2); ctx.fill(); ctx.fillStyle = '#f4efe2'; ctx.fillRect(0, -5, 8, 2); break;
    case 'wrench': ctx.rotate(Math.sin(t * 14) * 0.6); ctx.fillStyle = '#c7cbe0'; ctx.fillRect(-1.5, -12, 3, 12); ctx.beginPath(); ctx.arc(0, -13, 4, 0, 7); ctx.fill(); break;
    case 'laptop': ctx.fillStyle = '#3a3f5c'; rr(ctx, -2, -8, 14, 10, 2); ctx.fill(); ctx.fillStyle = '#7fe0b0'; ctx.fillRect(0, -6, 10, 6); break;
    case 'radio': ctx.fillStyle = '#b59cff'; rr(ctx, -2, -8, 9, 12, 2); ctx.fill(); ctx.strokeStyle = '#c7cbe0'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(5, -8); ctx.lineTo(8, -16); ctx.stroke(); break;
    case 'clipboard': ctx.fillStyle = '#ffd27a'; rr(ctx, -2, -9, 11, 14, 2); ctx.fill(); ctx.fillStyle = '#8a6a2a'; ctx.fillRect(1, -10, 5, 3); break;
    case 'plug': ctx.fillStyle = '#7ad3e8'; rr(ctx, -2, -6, 8, 8, 2); ctx.fill(); ctx.fillStyle = '#c7cbe0'; ctx.fillRect(0, -10, 1.5, 4); ctx.fillRect(3, -10, 1.5, 4); break;
    case 'package': ctx.fillStyle = '#e6c27a'; rr(ctx, -5, -12, 16, 14, 3); ctx.fill(); ctx.fillStyle = '#b8902f'; ctx.fillRect(2, -12, 2, 14); break;
    case 'cup': ctx.fillStyle = '#f6f2ea'; ctx.beginPath(); ctx.moveTo(-1, -9); ctx.lineTo(8, -9); ctx.lineTo(7, 1); ctx.lineTo(0, 1); ctx.closePath(); ctx.fill(); ctx.fillStyle = '#d9b25f'; ctx.fillRect(-0.4, -6, 7.8, 3.6); ctx.strokeStyle = 'rgba(255,255,255,0.55)'; ctx.lineWidth = 1.1; ctx.beginPath(); ctx.moveTo(2, -11); ctx.quadraticCurveTo(0.5, -13.5, 2.5, -16 - Math.sin(t * 2) * 1.2); ctx.moveTo(5.5, -11); ctx.quadraticCurveTo(4, -14, 6, -17 - Math.sin(t * 2 + 1) * 1.2); ctx.stroke(); break;
    case 'ticket': ctx.fillStyle = '#f6f2ea'; rr(ctx, -1, -8, 12, 8, 2); ctx.fill(); ctx.fillStyle = '#d9b25f'; ctx.fillRect(1, -6, 8, 1.5); break;
    default: break;
  }
  ctx.restore();
}

// ---------- blueprint crew tokens (top-down) ----------
// Token units: the token faces +x and is centred on (0, 0); r is the bitmap's half size, lift how far above the
// feet point the centre sits (so the name pill below and the bubble above both clear it).
const TOKEN = { r: 30, k: 1.28, lift: 15 }; // k: drawn size over token units
// One colour per hat, the same hues the 3D hats and the side sprites use: the token shows it as a dot on the head.
const HAT_DOT = {
  hardhat: ['#f2c14e', '#d9a536'], explorer: ['#9bbf7a', '#86a868'], beret: ['#d96c6c', '#b84f50'], antenna: ['#c7cbe0', '#b59cff'],
  beanie: ['#e46a6a', '#f3efe6'], cap: ['#5b8def', '#3f6fcf'], tophat: ['#2b2d3a', '#d9b25f'], chef: ['#ffffff', '#e6e2da'],
  visor: ['#7fd6a0', '#5fb985'], bucket: ['#8fb8d8', '#7aa5c8'], flower: ['#ff9fb8', '#ffd27a'], party: ['#ff8fb8', '#ffd27a'],
  crown: ['#ffe08a', '#e2bd6a'],
};

function drawToken(g, o) {
  const M = o.morph, t = o.t, ph = o.phase || 0;
  const step = o.walking ? Math.sin(ph) : 0;
  const sway = Math.sin(t * 3 + ph) * (o.walking ? 0.35 : 0.16);
  // tail: a soft tapering paddle behind, with a fin line in the gill colour
  g.save(); g.translate(-9, 0); g.rotate(sway);
  g.fillStyle = M.body;
  g.beginPath(); g.moveTo(2, -5.2); g.quadraticCurveTo(-12, -4.6, -20, 0); g.quadraticCurveTo(-12, 4.6, 2, 5.2); g.closePath(); g.fill();
  g.strokeStyle = alpha(M.gill, 0.7); g.lineWidth = 1.3; g.lineCap = 'round';
  g.beginPath(); g.moveTo(-1, 0); g.lineTo(-17.5, 0); g.stroke();
  g.restore();
  // four stubby legs
  g.fillStyle = shade(M.body, -0.14);
  for (const [lx, ly, k] of [[5, -1, 1], [5, 1, -1], [-6, -1, -1], [-6, 1, 1]]) {
    g.beginPath(); g.ellipse(lx + step * k * 1.6, ly * 9.2, 3.1, 2.4, ly * 0.5, 0, 7); g.fill();
  }
  // body in overalls: the morph's own ui colour with two straps
  g.fillStyle = shade(M.ui, -0.05); g.beginPath(); g.ellipse(-2, 0, 10.5, 8.6, 0, 0, 7); g.fill();
  g.strokeStyle = alpha('#ffffff', 0.35); g.lineWidth = 1.2;
  g.beginPath(); g.moveTo(-8, -4); g.lineTo(4, -4.6); g.moveTo(-8, 4); g.lineTo(4, 4.6); g.stroke();
  // gills: three feathery fronds a side, swept back from the back corners of the head
  const wig = Math.sin(t * 4 + ph) * 0.12;
  for (const side of [-1, 1]) {
    for (let i = 0; i < 3; i++) {
      const a = side * (1.85 + i * 0.42 + wig * side), len = 7.6 - Math.abs(i - 1) * 1.1;
      const bx = 6.5 - i * 2.4, by = side * 9.4;
      const ex = bx + Math.cos(a) * len, ey = by + Math.sin(a) * len;
      g.strokeStyle = M.gill; g.lineWidth = 2.1; g.lineCap = 'round';
      g.beginPath(); g.moveTo(bx, by); g.lineTo(ex, ey); g.stroke();
      // the feathery filaments
      g.lineWidth = 0.9; g.strokeStyle = alpha(M.gill, 0.8);
      g.beginPath();
      for (let f = 0.35; f < 0.95; f += 0.2) {
        const fx = bx + (ex - bx) * f, fy = by + (ey - by) * f, nx = -Math.sin(a), ny = Math.cos(a);
        g.moveTo(fx - nx * 1.8, fy - ny * 1.8); g.lineTo(fx + nx * 1.8, fy + ny * 1.8);
      }
      g.stroke();
      g.fillStyle = mix(M.gill, '#ffffff', 0.25); g.beginPath(); g.arc(ex, ey, 1.6, 0, 7); g.fill();
    }
  }
  // head: wide and flat, a little wider than long, with a soft top light
  g.fillStyle = M.body; g.beginPath(); g.ellipse(8.5, 0, 9.2, 11.6, 0, 0, 7); g.fill();
  g.fillStyle = 'rgba(255,255,255,0.22)'; g.beginPath(); g.ellipse(6.5, -3.5, 4.6, 5.6, -0.3, 0, 7); g.fill();
  g.strokeStyle = shade(M.body, -0.22); g.lineWidth = 0.8; g.beginPath(); g.ellipse(8.5, 0, 9.2, 11.6, 0, 0, 7); g.stroke();
  // hat seen from above: a crown in the hat's colour covering the back of the head, a darker brim, a soft top light
  const hd = HAT_DOT[o.hat] || HAT_DOT.hardhat;
  if (o.hat !== 'none') {
    g.fillStyle = 'rgba(0,0,0,0.18)'; g.beginPath(); g.ellipse(4.6, 0.8, 6.6, 8.4, 0, 0, 7); g.fill();
    g.fillStyle = hd[1]; g.beginPath(); g.ellipse(5.4, 0, 6.6, 8.4, 0, 0, 7); g.fill();
    g.fillStyle = hd[0]; g.beginPath(); g.ellipse(5, 0, 5, 6.6, 0, 0, 7); g.fill();
    g.fillStyle = 'rgba(255,255,255,0.35)'; g.beginPath(); g.ellipse(4, -2.4, 2.2, 2.8, -0.4, 0, 7); g.fill();
  }
  // big eyes set wide at the front corners of the head, looking ahead
  const shut = o.blink < 0 || o.think;
  for (const side of [-1, 1]) {
    if (shut) { g.strokeStyle = '#1d1b26'; g.lineWidth = 1.4; g.beginPath(); g.moveTo(13, side * 6.6 - 2); g.lineTo(13, side * 6.6 + 2); g.stroke(); continue; }
    g.fillStyle = '#1d1b26'; g.beginPath(); g.ellipse(13, side * 6.6, 2.5, 2.9, 0, 0, 7); g.fill();
    g.fillStyle = '#ffffff'; g.beginPath(); g.arc(13.8, side * 6.6 - 1, 0.95, 0, 7); g.fill();
  }
  // a smile line at the snout
  g.strokeStyle = shade(M.body, -0.35); g.lineWidth = 0.9; g.beginPath(); g.arc(13.5, 0, 3.2, -0.9, 0.9); g.stroke();
  if (o.oops) { g.strokeStyle = '#ff8a80'; g.lineWidth = 1.4; g.beginPath(); g.arc(8.5, 0, 13.4, -0.6, 0.6); g.stroke(); }
  if (o.working) { // a busy worker's hands go: two little paws at the front
    const k = Math.sin(t * 14) * 1.2;
    g.fillStyle = shade(M.body, -0.08);
    g.beginPath(); g.arc(17.5 + k, -6.5, 2.2, 0, 7); g.arc(17.5 - k, 6.5, 2.2, 0, 7); g.fill();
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
