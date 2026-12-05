// 2D "blueprint" renderer for the factory floor: a flat canvas view of the same simulation the 3D view runs.
import { FloorSim, W, H, UA, LA, CORRIDORS, STATIONS, ROOMS, DESKS, FOREMAN_POS, PIPE_TICKETS, PIPE_SHIP, PIPE_INTAKE, doorOf, polyAt, lerp, ease, clipText, morphOf } from './sim.js';

const THEMES = {
  night: {
    bg: '#141724', floor: '#1a1e2e', grid: 'rgba(255,255,255,0.028)', aisle: '#1f2437', aisleLine: 'rgba(217,178,95,0.22)',
    room: '#232842', roomHi: '#2a3050', wall: '#151827', lip: '#2f365a', ring: 'rgba(255,255,255,0.06)',
    text: '#ece8de', soft: '#aab0c6', faint: '#767d99', gold: '#d9b25f', shadow: 'rgba(0,0,0,0.35)',
    furniture: '#30365a', furnitureHi: '#3a4170', screen: '#0d0f18', glass: 'rgba(160,190,255,0.06)', pipe: 'rgba(200,210,240,0.16)', pipeHi: 'rgba(255,255,255,0.10)',
    face: '#151826', eye: '#9ff3ff', lightAlpha: 0.22,
  },
  day: {
    bg: '#efeae0', floor: '#f6f2ea', grid: 'rgba(60,50,30,0.035)', aisle: '#ece6da', aisleLine: 'rgba(184,144,47,0.35)',
    room: '#fffdf8', roomHi: '#ffffff', wall: '#ddd5c4', lip: '#e9e1d1', ring: 'rgba(60,50,30,0.08)',
    text: '#37332c', soft: '#6d665a', faint: '#9a9283', gold: '#b8902f', shadow: 'rgba(80,60,30,0.16)',
    furniture: '#e8e1d3', furnitureHi: '#f1ebdf', screen: '#2a2d3a', glass: 'rgba(120,150,220,0.05)', pipe: 'rgba(90,80,60,0.16)', pipeHi: 'rgba(255,255,255,0.6)',
    face: '#242838', eye: '#8cf0ff', lightAlpha: 0.16,
  },
};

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

export class Scene2D extends FloorSim {
  constructor(canvas, opts = {}) {
    super(opts);
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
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
      const dt = Math.min(0.05, (now - this.last) / 1000);
      this.last = now;
      if (!document.hidden) {
        this.update(dt * this.speed, dt);
        if (this.active) this.draw();
      }
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
    new ResizeObserver(() => this.resize()).observe(canvas.parentElement);
  }

  setTheme(name) { this.themeName = name; this.T = THEMES[name]; this.static = null; }
  setActive(on) { this.active = on; this.canvas.style.display = on ? '' : 'none'; if (on) { this.resize(); this.fit(true); } }

  update(dt, rawDt = dt) {
    const cam = this.cam;
    const follow = this.selected && this.workers.get(this.selected);
    if (follow && !follow.gone && this.followMode) { cam.tx = follow.x; cam.ty = follow.y; }
    const k = 1 - Math.pow(0.001, rawDt);
    cam.x = lerp(cam.x, cam.tx, k); cam.y = lerp(cam.y, cam.ty, k); cam.z = lerp(cam.z, cam.tz, k);
    super.update(dt);
  }

  // ---------- camera / input ----------
  resize() {
    const el = this.canvas.parentElement;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this.dpr = dpr;
    this.cw = el.clientWidth; this.ch = el.clientHeight;
    this.canvas.width = Math.round(this.cw * dpr);
    this.canvas.height = Math.round(this.ch * dpr);
    this.canvas.style.width = this.cw + 'px';
    this.canvas.style.height = this.ch + 'px';
    if (this.cam.fitted) this.fit(true);
  }
  fit(snap) {
    const z = Math.min(this.cw / (W + 40), this.ch / (H + 40));
    Object.assign(this.cam, { tx: W / 2, ty: H / 2, tz: z, fitted: true });
    if (snap) Object.assign(this.cam, { x: W / 2, y: H / 2, z });
    this.followMode = false;
  }
  zoomBy(f, sx, sy) {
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
  pick(sx, sy) {
    const p = this.toWorld(sx, sy);
    let best = null, bd = 26 * (this.k || 1);
    for (const w of this.workers.values()) {
      if (w.gone || w.state === 'hidden') continue;
      const d = Math.hypot(w.x - p.x, w.y - 18 * (this.k || 1) - p.y);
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
      if (drag && !drag.moved) { const id = this.pick(e.clientX - r.left, e.clientY - r.top); this.opts.onPick && this.opts.onPick(id); }
      drag = null;
    });
    cv.addEventListener('pointerleave', () => { this.hover = null; this.opts.onHover && this.opts.onHover(null); });
    cv.addEventListener('dblclick', () => this.fit());
  }

  // ---------- drawing ----------
  draw() {
    const { ctx, cam, dpr, T } = this;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = T.bg;
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    const s = dpr * cam.z;
    ctx.setTransform(s, 0, 0, s, dpr * (this.cw / 2 - cam.x * cam.z), dpr * (this.ch / 2 - cam.y * cam.z));

    // Keep sprites, bubbles and tags readable when zoomed out.
    this.k = Math.max(1, Math.min(2.1, 0.72 / cam.z));
    const want = Math.min(2.2, s);
    if (!this.static || Math.abs(want - this.staticScale) / this.staticScale > 0.2) this.buildStatic(want);
    ctx.drawImage(this.static, -60, -60, W + 120, H + 120);

    this.drawLights(ctx);
    this.drawDynamicProps(ctx);
    // depth-sort workers + foreman
    const ents = [...this.workers.values()].filter((w) => !w.gone && w.state !== 'hidden');
    ents.sort((a, b) => a.y - b.y);
    let foremanDrawn = false;
    for (const w of ents) {
      if (!foremanDrawn && w.y > FOREMAN_POS.y + 10) { this.drawForeman(ctx); foremanDrawn = true; }
      this.scaled(ctx, w.x, w.y, this.k, () => this.drawWorker(ctx, w));
    }
    if (!foremanDrawn) this.drawForeman(ctx);
    this.drawParticles(ctx);
    this.drawPipes(ctx);
    const kf = Math.max(1, this.k * 0.8);
    for (const w of ents) this.scaled(ctx, w.x, w.y, this.k, () => this.drawBubble(ctx, w.x, w.y - 58, w.bubble, w.color, w.id === this.selected || w.id === this.hover));
    this.scaled(ctx, FOREMAN_POS.x, FOREMAN_POS.y, kf, () => this.drawBubble(ctx, FOREMAN_POS.x, FOREMAN_POS.y - 74, this.foreman.bubble, '#e2bd6a', true));
    for (const w of ents) this.scaled(ctx, w.x, w.y, this.k, () => this.drawNameTag(ctx, w));
    this.drawFloaters(ctx);
    this.drawStationBadges(ctx);
  }

  scaled(ctx, ax, ay, k, fn) {
    if (k === 1) { fn(); return; }
    ctx.save(); ctx.translate(ax, ay); ctx.scale(k, k); ctx.translate(-ax, -ay); fn(); ctx.restore();
  }

  buildStatic(scale) {
    const T = this.T;
    const c = document.createElement('canvas');
    c.width = Math.round((W + 120) * scale);
    c.height = Math.round((H + 120) * scale);
    const g = c.getContext('2d');
    g.scale(scale, scale);
    g.translate(60, 60);
    // floor
    g.fillStyle = T.floor;
    rr(g, -30, -30, W + 60, H + 60, 40); g.fill();
    g.strokeStyle = T.grid; g.lineWidth = 1;
    for (let x = 0; x <= W; x += 40) { g.beginPath(); g.moveTo(x, -20); g.lineTo(x, H + 20); g.stroke(); }
    for (let y = 0; y <= H; y += 40) { g.beginPath(); g.moveTo(-20, y); g.lineTo(W + 20, y); g.stroke(); }
    // aisles
    g.fillStyle = T.aisle;
    rr(g, 10, UA - 40, W - 20, 80, 30); g.fill();
    rr(g, 10, LA - 45, W - 20, 90, 30); g.fill();
    for (const cx of CORRIDORS) { g.fillRect(cx - 32, UA, 64, LA - UA); }
    g.setLineDash([18, 16]); g.strokeStyle = T.aisleLine; g.lineWidth = 3;
    g.beginPath(); g.moveTo(40, UA); g.lineTo(W - 40, UA); g.stroke();
    g.beginPath(); g.moveTo(40, LA); g.lineTo(W - 40, LA); g.stroke();
    g.setLineDash([]);
    // entrance mat
    g.fillStyle = alpha('#d9b25f', 0.18); rr(g, -26, 488, 70, 64, 14); g.fill();

    for (const key of Object.keys(ROOMS)) this.drawRoom(g, key);
    this.static = c;
    this.staticScale = scale;
  }

  drawRoom(g, key) {
    const T = this.T;
    const r = ROOMS[key];
    const st = STATIONS[key];
    // shadow
    g.save();
    g.shadowColor = T.shadow; g.shadowBlur = 30; g.shadowOffsetY = 10;
    g.fillStyle = T.room; rr(g, r.x, r.y, r.w, r.h, 26); g.fill();
    g.restore();
    // tint wash
    const grad = g.createLinearGradient(r.x, r.y, r.x, r.y + r.h);
    grad.addColorStop(0, alpha(st.tint, this.themeName === 'night' ? 0.10 : 0.10));
    grad.addColorStop(1, alpha(st.tint, 0.02));
    g.fillStyle = grad; rr(g, r.x, r.y, r.w, r.h, 26); g.fill();
    // back wall lip
    g.save(); rr(g, r.x, r.y, r.w, r.h, 26); g.clip();
    g.fillStyle = T.lip; g.fillRect(r.x, r.y, r.w, 16);
    g.fillStyle = alpha(st.tint, 0.35); g.fillRect(r.x, r.y + 16, r.w, 2);
    g.restore();
    g.strokeStyle = T.ring; g.lineWidth = 2; rr(g, r.x + 1, r.y + 1, r.w - 2, r.h - 2, 25); g.stroke();
    // door gap
    const d = doorOf(key);
    g.fillStyle = T.aisle;
    const top = d.y === r.y;
    rr(g, d.x - 30, top ? r.y - 4 : r.y + r.h - 10, 60, 14, 6); g.fill();
    g.fillStyle = alpha(st.tint, 0.5);
    g.fillRect(d.x - 30, top ? r.y - 4 : r.y + r.h + 2, 60, 2);
    // label
    g.font = '650 19px Inter, "Segoe UI", system-ui, sans-serif';
    g.fillStyle = T.text; g.textBaseline = 'top';
    const lx = r.x + 22, ly = r.y + 28;
    g.fillStyle = st.tint; rr(g, lx, ly + 5, 9, 9, 4.5); g.fill();
    g.fillStyle = T.text; g.fillText(st.label, lx + 16, ly);
    g.font = '500 13px Inter, "Segoe UI", system-ui, sans-serif'; g.fillStyle = T.faint;
    g.fillText(st.sub, lx + 16, ly + 24);

    const rnd = mulberry(key.length * 977 + r.x);
    const F = (x, y, w, h, rad = 8, col = T.furniture) => { g.fillStyle = col; rr(g, x, y, w, h, rad); g.fill(); };
    switch (key) {
      case 'archive': {
        for (let s = 0; s < 3; s++) {
          const sx = r.x + 40 + s * 130, sy = r.y + 70;
          F(sx, sy, 110, 66, 8, T.furnitureHi);
          for (let row = 0; row < 2; row++) {
            let bx = sx + 6;
            while (bx < sx + 100) {
              const bw = 5 + rnd() * 7, bh = 22 + rnd() * 6;
              g.fillStyle = shade(['#8fb3ff', '#ffb38a', '#7fe0b0', '#e2bd6a', '#c79bff', '#ff8fb8'][(rnd() * 6) | 0], this.themeName === 'night' ? -0.15 : 0.1);
              rr(g, bx, sy + 6 + row * 31 + (28 - bh), bw, bh, 2); g.fill();
              bx += bw + 1.5;
            }
          }
        }
        F(r.x + 120, r.y + 215, 200, 36, 12);
        g.fillStyle = alpha('#ffd98a', 0.14); g.beginPath(); g.ellipse(r.x + 220, r.y + 233, 60, 22, 0, 0, 7); g.fill();
        break;
      }
      case 'office': {
        g.fillStyle = T.glass; rr(g, r.x + 10, r.y + 10, r.w - 20, r.h - 20, 20); g.fill();
        g.fillStyle = alpha('#e2bd6a', 0.08); g.beginPath(); g.ellipse(900, 180, 210, 90, 0, 0, 7); g.fill();
        F(780, 170, 240, 52, 18, T.furnitureHi); // desk
        F(642, 108, 52, 40, 10); // ticket printer
        g.fillStyle = T.faint; g.font = '600 9px Inter, sans-serif'; g.fillText('TICKETS', 648, 152);
        F(985, 236, 64, 40, 10); // inbox tray
        g.fillText('INBOX', 1001, 280);
        F(1110, 108, 44, 40, 10); // shipping chute
        g.fillText('SHIP', 1120, 152);
        // plant
        g.fillStyle = '#5c8f6a'; for (let i = 0; i < 6; i++) { g.beginPath(); g.ellipse(668 + Math.cos(i) * 12, 262 + Math.sin(i * 1.7) * 8, 12, 6, i, 0, 7); g.fill(); }
        F(656, 268, 24, 20, 6, '#a77d55');
        break;
      }
      case 'antenna': {
        F(r.x + 40, r.y + 190, 70, 40, 10); F(r.x + r.w - 110, r.y + 190, 70, 40, 10);
        F(r.x + 50, r.y + 90, 60, 44, 10); F(r.x + r.w - 110, r.y + 90, 60, 44, 10);
        g.fillStyle = T.furnitureHi; g.beginPath(); g.arc(r.x + r.w / 2, r.y + 160, 54, 0, 7); g.fill();
        break;
      }
      case 'planning': {
        F(r.x + 40, r.y + 60, r.w - 80, 70, 10, '#f4f1ea');
        g.strokeStyle = 'rgba(0,0,0,0.08)'; g.lineWidth = 2; rr(g, r.x + 40, r.y + 60, r.w - 80, 70, 10); g.stroke();
        F(r.x + 110, r.y + 175, 220, 60, 22);
        for (let i = 0; i < 4; i++) { g.fillStyle = T.furnitureHi; g.beginPath(); g.arc(r.x + 140 + i * 55, r.y + 165, 9, 0, 7); g.fill(); g.beginPath(); g.arc(r.x + 140 + i * 55, r.y + 246, 9, 0, 7); g.fill(); }
        break;
      }
      case 'workbench': {
        for (let i = 0; i < 4; i++) {
          const bx = r.x + 40 + i * 130;
          F(bx, r.y + 80, 100, 50, 12, T.furnitureHi);
          g.strokeStyle = alpha('#ff9f86', 0.6); g.lineWidth = 3;
          g.beginPath(); g.arc(bx + 30, r.y + 105, 10, 0, 7); g.stroke();
          g.beginPath(); g.arc(bx + 70, r.y + 105, 7, 0, 7); g.stroke();
        }
        // conveyor strip
        F(r.x + 30, r.y + 175, r.w - 60, 26, 13, T.furniture);
        g.strokeStyle = T.ring; g.lineWidth = 2;
        for (let x = r.x + 50; x < r.x + r.w - 40; x += 24) { g.beginPath(); g.moveTo(x, r.y + 178); g.lineTo(x, r.y + 198); g.stroke(); }
        break;
      }
      case 'engine': {
        for (let i = 0; i < 5; i++) F(r.x + 40 + i * 76, r.y + 60, 56, 90, 8, T.furnitureHi);
        for (let i = 0; i < 4; i++) F(r.x + 50 + i * 90, r.y + 180, 70, 30, 8);
        break;
      }
      case 'switchboard': {
        F(r.x + 30, r.y + 50, r.w - 60, 50, 10, T.furnitureHi);
        for (let i = 0; i < 10; i++) for (let j = 0; j < 3; j++) { g.fillStyle = T.screen; g.beginPath(); g.arc(r.x + 50 + i * 22, r.y + 62 + j * 13, 3.2, 0, 7); g.fill(); }
        break;
      }
      case 'pods': {
        DESKS.forEach((d, i) => {
          const y = d.row === 0 ? d.y - 6 : d.y - 18;
          F(d.x - 38, y, 76, 30, 10, T.furnitureHi);
          F(d.x - 16, d.row === 0 ? y + 2 : y + 2, 32, 12, 4, T.screen);
        });
        break;
      }
      case 'lobby': {
        // entrance door on the left wall
        g.fillStyle = T.aisle; rr(g, r.x - 6, 490, 20, 64, 6); g.fill();
        g.fillStyle = alpha('#d9b25f', 0.6); g.fillRect(r.x - 2, 490, 3, 64);
        F(95, 508, 60, 30, 10, T.furnitureHi); // dispenser
        g.fillStyle = T.faint; g.font = '600 9px Inter, sans-serif'; g.fillText('TICKETS', 105, 527);
        F(250, 500, 26, 34, 6); // time clock
        g.fillStyle = T.screen; g.beginPath(); g.arc(263, 512, 8, 0, 7); g.fill();
        F(200, 570, 110, 22, 11); // bench
        g.fillStyle = '#5c8f6a'; for (let i = 0; i < 6; i++) { g.beginPath(); g.ellipse(310 + Math.cos(i) * 10, 478 + Math.sin(i * 1.7) * 7, 11, 5, i, 0, 7); g.fill(); }
        break;
      }
      case 'dock': {
        F(r.x + 30, r.y + 120, 40, 34, 6, '#b48a5a'); F(r.x + 76, r.y + 128, 30, 26, 6, '#c49a68');
        g.fillStyle = alpha('#e6c27a', 0.25);
        for (let i = 0; i < 6; i++) g.fillRect(r.x + r.w - 18, r.y + 50 + i * 16, 10, 8);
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
      const cx = r.x + r.w / 2, cy = r.y + r.h / 2;
      const gr = ctx.createRadialGradient(cx, cy, 10, cx, cy, Math.max(r.w, r.h) * 0.7);
      gr.addColorStop(0, alpha(st.tint, this.T.lightAlpha * v * 1.4));
      gr.addColorStop(1, alpha(st.tint, 0));
      ctx.fillStyle = gr;
      rr(ctx, r.x, r.y, r.w, r.h, 26); ctx.fill();
      ctx.strokeStyle = alpha(st.tint, 0.55 * v); ctx.lineWidth = 2.5;
      rr(ctx, r.x + 1, r.y + 1, r.w - 2, r.h - 2, 25); ctx.stroke();
    }
  }

  drawDynamicProps(ctx) {
    const T = this.T, t = this.time;
    // office monitors
    const f = this.foreman;
    for (let i = 0; i < 3; i++) {
      const mx = 830 + i * 50, my = 158;
      ctx.fillStyle = T.screen; rr(ctx, mx - 20, my - 26, 40, 26, 5); ctx.fill();
      const active = f.state !== 'idle';
      ctx.fillStyle = active ? alpha(i === 1 ? '#e2bd6a' : '#8fb3ff', 0.9) : alpha('#8fb3ff', 0.35);
      for (let l = 0; l < 4; l++) {
        const wdt = active ? 8 + ((Math.sin(t * 7 + l * 2 + i) + 1) * 11) : 14 + l * 3;
        ctx.fillRect(mx - 16, my - 22 + l * 5, wdt, 2.2);
      }
    }
    // inbox pile
    for (let i = 0; i < Math.min(this.inboxCount, 8); i++) {
      ctx.fillStyle = shade('#e6c27a', -0.05 * (i % 3));
      rr(ctx, 995 + (i % 2) * 14, 262 - Math.floor(i / 2) * 7, 20, 10, 3); ctx.fill();
    }
    // dish
    const ant = ROOMS.antenna;
    const busy = this.stationLight.antenna;
    const ang = t * (0.3 + busy * 2.5);
    const dx = ant.x + ant.w / 2, dy = ant.y + 160;
    ctx.save(); ctx.translate(dx, dy); ctx.rotate(ang);
    ctx.fillStyle = '#d8dcf0'; ctx.beginPath(); ctx.ellipse(0, 0, 40, 26, 0, 0, 7); ctx.fill();
    ctx.fillStyle = '#b8bfdc'; ctx.beginPath(); ctx.ellipse(0, 0, 26, 16, 0, 0, 7); ctx.fill();
    ctx.strokeStyle = '#9aa2c4'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(34, 0); ctx.stroke();
    ctx.fillStyle = '#b59cff'; ctx.beginPath(); ctx.arc(34, 0, 5, 0, 7); ctx.fill();
    ctx.restore();
    if (busy > 0.05) {
      for (let i = 0; i < 3; i++) {
        const ph = (t * 0.9 + i / 3) % 1;
        ctx.strokeStyle = alpha('#b59cff', (1 - ph) * busy * 0.8); ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(dx, dy, 50 + ph * 90, 0, 7); ctx.stroke();
      }
    }
    // engine racks LEDs + console text
    const eng = ROOMS.engine; const eb = this.stationLight.engine;
    for (let i = 0; i < 5; i++) for (let j = 0; j < 6; j++) {
      const on = Math.sin(t * (3 + eb * 12) + i * 3.1 + j * 1.7) > (0.4 - eb * 0.6);
      ctx.fillStyle = on ? (j % 3 === 0 ? '#ffc65c' : '#7fe0b0') : alpha('#7fe0b0', 0.15);
      ctx.beginPath(); ctx.arc(eng.x + 52 + i * 76, eng.y + 76 + j * 12, 2.6, 0, 7); ctx.fill();
    }
    for (let i = 0; i < 4; i++) {
      const x = eng.x + 50 + i * 90, y = eng.y + 180;
      ctx.fillStyle = T.screen; rr(ctx, x + 6, y + 4, 58, 22, 4); ctx.fill();
      ctx.fillStyle = alpha('#7fe0b0', 0.4 + eb * 0.6);
      for (let l = 0; l < 3; l++) ctx.fillRect(x + 10, y + 8 + l * 6, 10 + ((Math.sin(t * (2 + eb * 8) + l + i) + 1) * 18), 2);
    }
    // switchboard jacks + cables
    const sw = ROOMS.switchboard; const sb = this.stationLight.switchboard;
    for (let i = 0; i < 10; i++) for (let j = 0; j < 3; j++) {
      const lit = Math.sin(t * (1 + sb * 9) + i * 1.3 + j * 2.2) > 0.6 - sb * 0.8;
      if (lit) { ctx.fillStyle = alpha('#7ad3e8', 0.9); ctx.beginPath(); ctx.arc(sw.x + 50 + i * 22, sw.y + 62 + j * 13, 2.6, 0, 7); ctx.fill(); }
    }
    ctx.lineWidth = 2.5;
    [['#ff8fb8', 2, 7], ['#ffc65c', 4, 1], ['#7ad3e8', 6, 9]].forEach(([col, a, b], i) => {
      ctx.strokeStyle = alpha(col, 0.7);
      ctx.beginPath(); ctx.moveTo(sw.x + 50 + a * 22, sw.y + 62 + i * 13);
      ctx.quadraticCurveTo(sw.x + 50 + ((a + b) / 2) * 22, sw.y + 112 + Math.sin(t + i) * 4, sw.x + 50 + b * 22, sw.y + 62 + ((i + 1) % 3) * 13);
      ctx.stroke();
    });
    // planning stickies
    const pl = ROOMS.planning;
    for (let i = 0; i < this.stickies + 3; i++) {
      const col = ['#ffd27a', '#ff9fb8', '#9fe0b8', '#a8c8ff'][i % 4];
      const x = pl.x + 56 + (i % 9) * 38, y = pl.y + 68 + Math.floor(i / 9) * 26;
      if (y > pl.y + 120) break;
      ctx.fillStyle = col; ctx.save(); ctx.translate(x + 12, y + 10); ctx.rotate(Math.sin(i * 7.3) * 0.08); rr(ctx, -12, -10, 26, 20, 3); ctx.fill(); ctx.restore();
    }
    // workbench conveyor motion
    const wb = ROOMS.workbench; const wbl = this.stationLight.workbench;
    ctx.fillStyle = alpha('#ff9f86', 0.5 + wbl * 0.4);
    for (let i = 0; i < 5; i++) {
      const x = wb.x + 40 + (((t * (20 + wbl * 70)) + i * 100) % (wb.w - 90));
      rr(ctx, x, wb.y + 179, 22, 18, 4); ctx.fill();
    }
    // pod desk screens light up for occupied desks
    for (const w of this.workers.values()) {
      if (w.gone) continue;
      const d = DESKS[w.desk % DESKS.length];
      const y = d.row === 0 ? d.y - 4 : d.y - 16;
      ctx.fillStyle = alpha(w.color, w.state === 'think' ? 0.95 : 0.5);
      rr(ctx, d.x - 14, y + 2, 28, 8, 3); ctx.fill();
    }
    // dock + truck
    const dk = ROOMS.dock;
    const tx = dk.x + dk.w - 70 + this.truck.x;
    ctx.save();
    ctx.globalAlpha = tx > W + 160 ? 0 : 1;
    ctx.fillStyle = 'rgba(0,0,0,0.18)'; ctx.beginPath(); ctx.ellipse(tx + 70, dk.y + 160, 80, 10, 0, 0, 7); ctx.fill();
    ctx.fillStyle = '#e9e4d8'; rr(ctx, tx, dk.y + 60, 110, 92, 10); ctx.fill();
    ctx.fillStyle = '#d9b25f'; rr(ctx, tx + 110, dk.y + 88, 46, 64, 10); ctx.fill();
    ctx.fillStyle = T.screen; rr(ctx, tx + 128, dk.y + 96, 22, 20, 5); ctx.fill();
    ctx.fillStyle = '#2a2d3a'; [tx + 26, tx + 84, tx + 134].forEach((x) => { ctx.beginPath(); ctx.arc(x, dk.y + 154, 11, 0, 7); ctx.fill(); });
    ctx.fillStyle = '#b8902f'; ctx.font = '700 12px Inter, sans-serif'; ctx.textAlign = 'center'; ctx.fillText('CLAUDE CO.', tx + 55, dk.y + 112);
    for (let i = 0; i < this.truck.crates; i++) { ctx.fillStyle = '#c49a68'; rr(ctx, tx + 12 + i * 26, dk.y + 124, 22, 20, 4); ctx.fill(); }
    ctx.restore();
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
      ctx.shadowColor = c.color; ctx.shadowBlur = 16;
      ctx.fillStyle = c.color;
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
    const occ = this.occupancy || {};
    ctx.font = '700 11px Inter, "Segoe UI", sans-serif';
    for (const key of Object.keys(occ)) {
      if (!ROOMS[key] || key === 'office') continue;
      const r = ROOMS[key];
      const n = occ[key];
      const txt = `${n} working`;
      const w = ctx.measureText(txt).width + 18;
      const x = r.x + r.w - w - 18, y = r.y + 26;
      ctx.fillStyle = alpha(STATIONS[key].tint, 0.9); rr(ctx, x, y, w, 20, 10); ctx.fill();
      ctx.fillStyle = '#1a1d2b'; ctx.fillText(txt, x + 9, y + 14);
    }
  }

  drawForeman(ctx) {
    const f = this.foreman, T = this.T, t = this.time;
    const x = FOREMAN_POS.x, y = FOREMAN_POS.y;
    const bob = f.state === 'typing' ? Math.sin(t * 18) * 1.2 : Math.sin(t * 2) * 1;
    // chair
    ctx.fillStyle = T.furniture; rr(ctx, x - 26, y - 10, 52, 30, 12); ctx.fill();
    ctx.fillStyle = 'rgba(0,0,0,0.2)'; ctx.beginPath(); ctx.ellipse(x, y + 22, 26, 7, 0, 0, 7); ctx.fill();
    const kf = Math.max(1, (this.k || 1) * 0.8);
    drawAxo(ctx, {
      x, y: y + 14 + bob, morph: morphOf('gold'), scale: 1.45 * kf, dir: 1, phase: 0, walking: false, blink: f.blink, T, hat: 'crown',
      look: f.state === 'thinking' ? Math.sin(t * 1.5) * 0.6 : 0, arms: f.state === 'typing' ? 'type' : f.state === 'dispatching' ? 'wave' : 'rest', t,
      selected: this.selected === 'foreman' || this.hover === 'foreman', faceMode: f.state === 'thinking' ? 'think' : 'normal',
    });
    // name
    ctx.font = '700 12px Inter, "Segoe UI", sans-serif'; ctx.textAlign = 'center';
    const label = 'Foreman';
    const lw = ctx.measureText(label).width + 20;
    ctx.fillStyle = alpha('#e2bd6a', 0.95); rr(ctx, x - lw / 2, y + 30, lw, 20, 10); ctx.fill();
    ctx.fillStyle = '#1a1d2b'; ctx.fillText(label, x, y + 44);
    ctx.textAlign = 'left';
  }

  drawWorker(ctx, w) {
    const T = this.T;
    ctx.save();
    ctx.globalAlpha = w.alpha;
    const sel = w.id === this.selected, hov = w.id === this.hover;
    if (sel || hov) {
      ctx.strokeStyle = alpha(w.color, sel ? 0.95 : 0.6); ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.ellipse(w.x, w.y + 2, 22, 8, 0, 0, 7); ctx.stroke();
    }
    const working = w.state === 'work' && !w.path.length;
    drawAxo(ctx, {
      x: w.x, y: w.y, morph: morphOf(w.morph), scale: 1, dir: w.dir, phase: w.phase, walking: w.path.length > 0, blink: w.blink, T,
      hat: w.hat, arms: working ? 'work' : w.state === 'think' ? 'chin' : 'rest', t: this.time,
      carry: w.carry, faceMode: w.state === 'think' ? 'think' : w.cur && w.cur.result === 'error' ? 'oops' : 'normal', headlamp: w.type === 'Explore' && working,
    });
    ctx.restore();
  }

  drawNameTag(ctx, w) {
    if (w.alpha < 0.3) return;
    const sel = w.id === this.selected || w.id === this.hover;
    ctx.font = '700 10.5px Inter, "Segoe UI", sans-serif'; ctx.textAlign = 'center';
    const tw = ctx.measureText(w.name).width + 14;
    ctx.globalAlpha = w.alpha;
    ctx.fillStyle = sel ? w.color : alpha('#141724', 0.78);
    rr(ctx, w.x - tw / 2, w.y + 8, tw, 16, 8); ctx.fill();
    ctx.fillStyle = sel ? '#141724' : '#f3efe6';
    ctx.fillText(w.name, w.x, w.y + 19.5);
    ctx.globalAlpha = 1; ctx.textAlign = 'left';
  }

  drawBubble(ctx, x, y, b, color, emphasize) {
    if (!b) return;
    const T = this.T;
    if (b.kind === 'think') {
      const t = this.time;
      ctx.fillStyle = this.themeName === 'night' ? '#f3efe6' : '#ffffff';
      ctx.strokeStyle = alpha(color, 0.6); ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(x + 6, y + 22, 3, 0, 7); ctx.fill();
      ctx.beginPath(); ctx.arc(x + 12, y + 14, 4.5, 0, 7); ctx.fill();
      const label = b.text || '';
      ctx.font = '600 10px Inter, sans-serif';
      const wdt = Math.max(46, label ? ctx.measureText(label).width + 22 : 46);
      rr(ctx, x + 2, y - 16, wdt, 24, 12); ctx.fill(); ctx.stroke();
      for (let i = 0; i < 3; i++) {
        ctx.fillStyle = alpha('#3a3630', 0.35 + 0.65 * Math.max(0, Math.sin(t * 6 - i * 0.8)));
        ctx.beginPath(); ctx.arc(x + 14 + i * 8, y - 4, 2.6, 0, 7); ctx.fill();
      }
      if (label) { ctx.fillStyle = '#6d665a'; ctx.fillText(label, x + 38, y); }
      return;
    }
    const text = clipText(b.text || '', emphasize ? 60 : 34);
    ctx.font = '600 11.5px Inter, "Segoe UI", sans-serif';
    const tw = ctx.measureText(text).width;
    const bw = tw + 22, bh = 24;
    const bx = x - bw / 2, by = y - bh;
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.25)'; ctx.shadowBlur = 10; ctx.shadowOffsetY = 3;
    ctx.fillStyle = b.kind === 'err' ? '#ffe3e0' : this.themeName === 'night' ? '#f6f2ea' : '#ffffff';
    rr(ctx, bx, by, bw, bh, 12); ctx.fill();
    ctx.restore();
    ctx.fillStyle = b.kind === 'err' ? '#ffe3e0' : this.themeName === 'night' ? '#f6f2ea' : '#ffffff';
    ctx.beginPath(); ctx.moveTo(x - 5, by + bh - 1); ctx.lineTo(x, by + bh + 6); ctx.lineTo(x + 5, by + bh - 1); ctx.fill();
    ctx.fillStyle = color; rr(ctx, bx + 6, by + 8, 4, 8, 2); ctx.fill();
    ctx.fillStyle = b.kind === 'err' ? '#b3261e' : '#2e2a24';
    ctx.fillText(text, bx + 14, by + 16);
  }
}

// The 2D axolotl worker. (x, y) is the feet position; o.morph is a palette from MORPHS.
function drawAxo(ctx, o) {
  const { x, y, morph: M, scale: s, dir, phase, walking, t } = o;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(s * dir, s);
  // shadow
  ctx.fillStyle = 'rgba(0,0,0,0.22)'; ctx.beginPath(); ctx.ellipse(0, 1, 15, 4.5, 0, 0, 7); ctx.fill();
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
    case 'ticket': ctx.fillStyle = '#f6f2ea'; rr(ctx, -1, -8, 12, 8, 2); ctx.fill(); ctx.fillStyle = '#d9b25f'; ctx.fillRect(1, -6, 8, 1.5); break;
    default: break;
  }
  ctx.restore();
}

// Portrait used by the Hiring hall cards and the roster.
export function drawAxoPreview(canvas, morphKey, hat, opts = {}) {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = canvas.clientWidth || canvas.width, h = canvas.clientHeight || canvas.height;
  canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  const s = (h / 62) * (opts.zoom || 1);
  drawAxo(ctx, { x: w / 2, y: h - 6 * s, morph: morphOf(morphKey), scale: s, dir: 1, phase: 0, walking: false, blink: 1, t: opts.t || 0.4, hat, arms: opts.wave ? 'wave' : 'rest', faceMode: 'normal' });
}
