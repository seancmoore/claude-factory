// The sky and the far city: a painted theatre backdrop on the inside of a tall open cylinder around the whole scene.
// From the bottom up: pure haze (the scene fog colour, so the 3D ground and town melt into it with no seam), the
// horizon, soft rounded far-city silhouettes that dissolve into the haze toward their feet (a few lit windows), then
// a real sky. Night: deep indigo with a warm peach city glow along the horizon, separate soft cloud puffs lit a muted
// peach from below (dim, under 0.5 linear, so the glow never catches them), sparse stars and a round moon. Day: a real
// CC0 sky photo (Poly Haven, see assets/env/LICENSE.txt) shown at twice its scale so the block view's low slice of sky
// holds blue and cumulus, over a thin blue-grey haze band (#aebfd2) at the horizon; the far silhouettes take pastel
// walls. Round shapes are drawn in metres (texture pixels are about 2:1 on the cylinder). post.js keeps its
// tilt-shift blur off this sky (it reads SKY.radius / SKY.horizon).
//
// How the haze is applied: the painting carries a per-pixel haze amount in its alpha channel (0 = clear, 1 = all
// haze), and the shader mixes toward `uHaze` at the same point of the pipeline as city.js's haze, so the backdrop and
// the 3D town fade into exactly the same colour in both qualities. The texture is a DataTexture built from two
// canvases (colour and haze), so the colour under a hazy pixel is never lost to premultiplied alpha.

import * as THREE from './vendor/three.module.js';

function mulberry(seed) {
  return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// Shape of the backdrop, in meters. The painted horizon stands a little above street level so a high camera still
// sees it (like a far haze bank); everything below it is haze.
// `radius` is filled in by the Skyline constructor (post.js reads it to keep the tilt-shift blur off the sky).
export const SKY = { height: 96, bottom: -2, horizon: 1.6, radius: 0 };
const W = 2048, H = 1024; // one turn of the cylinder (no repeat: a single moon)
const PXM = H / SKY.height; // pixels per meter, vertical
const HROW = H - (SKY.horizon - SKY.bottom) * PXM; // canvas row of the horizon
const rowAt = (m) => HROW - m * PXM; // canvas row m meters above the horizon

// sky: [colour, meters above the horizon] stops; far/mid/near silhouette layers (far is the palest, closest to the
// haze); haze [at the foot, at the top] per layer; lit window tints
const PALETTES = {
  night: {
    sky: [['#3a2f55', 0], ['#2a2448', 4], ['#211c3c', 10], ['#191630', 22], ['#141128', 45], ['#100d20', 90]],
    glow: [255, 176, 128, 0.24], stars: 40, moon: '#f8eedb',
    far: '#3a3560', mid: '#2e2a50', near: '#272343', lit: ['#ffc98a', '#ffd9a8', '#ffb877', '#b9c6ff'], litChance: [0.07, 0.1, 0.12],
    haze: { far: [0.86, 0.46], mid: [0.76, 0.3], near: [0.66, 0.2], win: 0.25 },
    // painted clouds (visual round 8): separate soft cumulus puffs with gaps of clear sky between them, cool lavender
    // on top and a muted peach underside; kept dim (well under 0.5 linear) so neither the glow nor the tilt-shift
    // smears them into a band
    banks: { back: ['#342d5e', '#493e6e', '#7c5c78'], front: ['#383062', '#504370', '#94707e'] },
  },
  day: {
    // blue-grey all the way down (never cream or white), with a warmer band low on the horizon
    sky: [['#d9d6d4', 0], ['#c9d2de', 1.8], ['#b6c5d7', 6], ['#a3b8d0', 22], ['#8fa9c8', 90]],
    glow: [255, 214, 178, 0.2], stars: 0, moon: null,
    far: '#b9c3cf', mid: '#a9b3c2', near: '#9eaabb', lit: ['#fdf3e2', '#f7e7cd', '#e8eef7'], litChance: [0.02, 0.03, 0.04],
    // pastel walls for the painted far city by day (each building picks one), so it reads as a town, not fog
    tints: ['#d6c3b8', '#c3cdd8', '#c9d1c0', '#d9cfbd', '#cfc3cf', '#bfcbd0'],
    haze: { far: [0.5, 0.22], mid: [0.4, 0.13], near: [0.32, 0.08], win: 0.6 },
    photo: true,
  },
};

function roundTop(g, x, top, w, h, r) {
  r = Math.min(r, w / 2, h);
  g.beginPath();
  g.moveTo(x, top + h); g.lineTo(x, top + r); g.quadraticCurveTo(x, top, x + r, top); g.lineTo(x + w - r, top); g.quadraticCurveTo(x + w, top, x + w, top + r); g.lineTo(x + w, top + h);
  g.closePath();
}
const mixHex = (a, b, k) => { const p = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)); const A = p(a), B = p(b); return `rgb(${A.map((v, i) => Math.round(v + (B[i] - v) * k)).join(',')})`; };
const grey = (h) => { const v = Math.round(Math.max(0, Math.min(1, h)) * 255); return `rgb(${v},${v},${v})`; };

// The sky photo (a strip from the horizon up to 55 degrees, made from a Poly Haven HDRI outside the repo), loaded once.
const PHOTO_URL = 'assets/env/sky_day_kloofendal_48d.jpg';
const PHOTO_TOP = 55; // degrees at the strip's top row
let photo = null, photoState = 0; // 0 not asked, 1 loading, 2 ready, 3 failed
function loadPhoto(done) {
  if (photoState === 2) return done();
  if (photoState === 1 || photoState === 3) return;
  photoState = 1;
  const img = new Image();
  img.onload = () => {
    const c = document.createElement('canvas');
    c.width = img.width; c.height = img.height;
    const g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(img, 0, 0);
    photo = { w: c.width, h: c.height, data: g.getImageData(0, 0, c.width, c.height).data };
    photoState = 2;
    done();
  };
  img.onerror = () => { photoState = 3; };
  img.src = PHOTO_URL;
}

// Sky above the horizon from the photo: day uses its colour, night only its clouds (whiteness), relit warm from
// below. Rows are warped so the strip's elevation matches the cylinder's (height = radius * tan(elevation)).
function paintPhoto(g, theme, P, radius) {
  const top = Math.max(0, Math.floor(rowAt(radius * Math.tan((PHOTO_TOP * Math.PI) / 180))));
  const bottom = Math.ceil(HROW);
  const img = g.getImageData(0, top, W, bottom - top), d = img.data;
  const sample = (u, v) => { // nearest is plenty after the warp, the texture is mipmapped; u wraps (the strip is a full turn)
    const x = Math.min(photo.w - 1, Math.max(0, ((u - Math.floor(u)) * photo.w) | 0)), y = Math.min(photo.h - 1, Math.max(0, (v * photo.h) | 0));
    return (y * photo.w + x) * 4;
  };
  const C = P.clouds;
  for (let r = top; r < bottom; r++) {
    const m = (HROW - r) / PXM; // meters above the horizon
    const elev = Math.atan2(m, radius) * 180 / Math.PI;
    const v = 1 - elev / PHOTO_TOP; // 0 = strip top
    const o = (r - top) * W * 4;
    if (theme === 'day') {
      // The block view only sees the lowest 14 degrees or so, where the photo is white haze. So the strip is shown at
      // twice its scale (elevation and longitude both x2, clouds keep their shape) and turned so the cumulus side faces
      // north: blue sky and clouds fill the view above a thin haze band. Blended in over the first few metres.
      const k = smooth(0.4, 3.2, m), vd = 1 - Math.min(PHOTO_TOP, elev * 2) / PHOTO_TOP;
      for (let x = 0; x < W; x++) {
        const s = sample((x / W) * 2 + 0.16, vd), i = o + x * 4;
        d[i] += (photo.data[s] * 1.3 - d[i]) * k; d[i + 1] += (photo.data[s + 1] * 1.25 - d[i + 1]) * k; d[i + 2] += (Math.min(255, photo.data[s + 2] * 1.14) - d[i + 2]) * k;
      }
    } else {
      // clouds only in a band above the horizon; warm underlight near it, cool lavender higher up
      const band = smooth(0.6, 3, m) * (1 - smooth(14, 34, m));
      if (band <= 0) continue;
      const warmth = 1 - smooth(1, 16, m);
      for (let x = 0; x < W; x++) {
        const s = sample(x / W, v), pr = photo.data[s], pg = photo.data[s + 1], pb = photo.data[s + 2];
        const mx = Math.max(pr, pg, pb, 1), mn = Math.min(pr, pg, pb);
        const dens = smooth(0.74, 0.94, mn / mx) * smooth(110, 200, mx);
        if (dens <= 0) continue;
        const a = dens * band * C.alpha, i = o + x * 4, w = warmth * (0.75 + 0.25 * (1 - dens));
        const cr = C.cool[0] + (C.warm[0] - C.cool[0]) * w, cg = C.cool[1] + (C.warm[1] - C.cool[1]) * w, cb = C.cool[2] + (C.warm[2] - C.cool[2]) * w;
        d[i] += (cr - d[i]) * a; d[i + 1] += (cg - d[i + 1]) * a; d[i + 2] += (cb - d[i + 2]) * a;
      }
    }
  }
  g.putImageData(img, 0, top);
}

function paint(theme, radius) {
  const P = PALETTES[theme];
  const mk = () => { const c = document.createElement('canvas'); c.width = W; c.height = H; return c; };
  const cc = mk(), hc = mk();
  const g = cc.getContext('2d', { willReadFrequently: true }), h = hc.getContext('2d', { willReadFrequently: true });
  // sky gradient (meters above the horizon -> rows), haze 0 above the horizon, 1 below it
  const sky = g.createLinearGradient(0, rowAt(90), 0, HROW);
  for (const [c, m] of P.sky) sky.addColorStop(Math.max(0, Math.min(1, 1 - m / 90)), c);
  g.fillStyle = sky; g.fillRect(0, 0, W, H);
  h.fillStyle = '#000'; h.fillRect(0, 0, W, H);
  const hz = h.createLinearGradient(0, rowAt(2.2), 0, HROW + 1);
  hz.addColorStop(0, 'rgba(255,255,255,0)'); hz.addColorStop(1, 'rgba(255,255,255,1)');
  h.fillStyle = hz; h.fillRect(0, rowAt(2.2), W, HROW + 1 - rowAt(2.2));
  h.fillStyle = '#fff'; h.fillRect(0, HROW, W, H - HROW);

  if (P.photo && photoState === 2) {
    paintPhoto(g, theme, P, radius);
    // the photo's own horizon is near white: lay the blue-grey gradient back over its lowest metres
    const lo = g.createLinearGradient(0, rowAt(3.5), 0, HROW);
    lo.addColorStop(0, 'rgba(174,191,210,0)'); lo.addColorStop(0.6, 'rgba(174,191,210,0.55)'); lo.addColorStop(1, 'rgba(174,191,210,0.9)'); // #aebfd2, the day fog
    g.fillStyle = lo; g.fillRect(0, rowAt(3.5), W, HROW - rowAt(3.5));
  }
  const rnd = mulberry(theme === 'night' ? 11 : 12);
  if (P.stars) {
    for (let i = 0; i < P.stars; i++) {
      const m = 5 + Math.pow(rnd(), 0.7) * 80, x = rnd() * W, a = (0.1 + rnd() * 0.28) * smooth(5, 12, m);
      g.fillStyle = `rgba(255,246,230,${a})`; g.beginPath(); g.arc(x, rowAt(m), rnd() < 0.12 ? 1.5 : 0.9, 0, 7); g.fill();
    }
  }
  // texture pixels are not square on the cylinder (a turn is 2048 px around 2 pi r metres, the height 1024 px over 96 m),
  // so round things are drawn in metres: x scaled by PXH, y by PXM (about twice as many pixels per metre)
  const PXH = W / (2 * Math.PI * radius), ASP = PXM / PXH;
  if (P.moon) {
    // low in the north-west sky, so the block view sees it above the far city: a crisp soft-edged disc, a gentle halo
    const mx = W * 0.458, my = rowAt(10), mr = 14;
    g.save(); g.translate(mx, my); g.scale(1, ASP);
    const halo = g.createRadialGradient(0, 0, mr * 0.9, 0, 0, mr * 5);
    halo.addColorStop(0, 'rgba(255,232,204,0.2)'); halo.addColorStop(0.3, 'rgba(255,226,196,0.06)'); halo.addColorStop(1, 'rgba(255,226,196,0)');
    g.fillStyle = halo; g.fillRect(-mr * 5, -mr * 5, mr * 10, mr * 10);
    const disc = g.createRadialGradient(-mr * 0.3, -mr * 0.35, 1, 0, 0, mr);
    disc.addColorStop(0, '#fffaf0'); disc.addColorStop(0.75, P.moon); disc.addColorStop(1, '#eadcc4');
    g.filter = 'blur(0.5px)'; g.fillStyle = disc; g.beginPath(); g.arc(0, 0, mr, 0, 7); g.fill(); g.filter = 'none';
    g.fillStyle = 'rgba(214,196,178,0.3)';
    for (const [dx, dy, r] of [[3.5, -2.5, 3], [-4, 3, 2.3], [1.5, 5, 1.6], [-2.5, -5, 1.4]]) { g.beginPath(); g.arc(dx, dy, r, 0, 7); g.fill(); }
    g.restore();
  }
  if (P.banks) {
    // clouds: flat-bottomed clusters of round bumps (drawn in metres), cool lavender on top, a muted peach underside
    // where the city lights them from below
    const cr = mulberry(77);
    const bank = (cx, m, wm, hm, cols, alpha) => {
      const base = rowAt(m), path = new Path2D();
      let x = -wm / 2;
      while (x < wm / 2) {
        const edge = Math.min(x + wm / 2, wm / 2 - x) / (wm / 2);
        const r = hm * (0.42 + 0.6 * Math.sqrt(Math.max(0.05, edge)) * (0.6 + cr() * 0.4));
        path.moveTo(x + r, -r * 0.62); path.arc(x, -r * 0.62, r, 0, Math.PI * 2);
        x += r * (0.75 + cr() * 0.5);
      }
      path.rect(-wm / 2, -hm * 0.42, wm, hm * 0.42);
      g.save();
      g.beginPath(); g.rect(0, 0, W, base); g.clip(); // a flat underside
      g.translate(cx, base); g.scale(PXH, PXM);
      g.filter = 'blur(1.6px)';
      const gr2 = g.createLinearGradient(0, -hm * 1.6, 0, 0);
      gr2.addColorStop(0, cols[0]); gr2.addColorStop(0.55, cols[1]); gr2.addColorStop(1, cols[2]);
      g.globalAlpha = alpha; g.fillStyle = gr2; g.fill(path);
      g.restore();
    };
    const B = P.banks, u0 = 0.5;
    // the block view's slice of sky (north): separate puffs (u, base m, width m, bump m) above the far skyline, higher
    // smaller ones further back, and the moon in a clear gap
    for (const [u, m, w, h] of [[0.385, 11.0, 9, 1.4], [0.52, 11.4, 10, 1.5], [0.33, 11.6, 9, 1.4], [0.585, 11.2, 9, 1.4], [0.43, 12.4, 7, 1.2]]) bank(u * W, m, w, h, B.back, 0.85);
    for (const [u, m, w, h] of [[0.37, 6.6, 12, 1.9], [0.41, 7.6, 9, 1.6], [0.505, 6.8, 12, 2.0], [0.55, 7.7, 9, 1.6], [0.3, 6.7, 11, 1.8], [0.61, 6.9, 11, 1.8]]) bank(u * W, m, w, h, B.front, 0.92);
    // and a loose ring of smaller ones all the way round
    for (let i = 0; i < 18; i++) { const u = cr(); if (Math.abs(u - u0) < 0.28) continue; bank(u * W, 5 + cr() * 8, 9 + cr() * 9, 1.2 + cr() * 0.8, cr() < 0.5 ? B.back : B.front, 0.85); }
  }
  // warm city glow along the horizon (night peach, day a pale warm haze)
  const [gr, gg, gb, ga] = P.glow;
  const glow = g.createLinearGradient(0, rowAt(16), 0, HROW);
  glow.addColorStop(0, `rgba(${gr},${gg},${gb},0)`); glow.addColorStop(0.6, `rgba(${gr},${gg},${gb},${ga * 0.45})`); glow.addColorStop(1, `rgba(${gr},${gg},${gb},${ga})`);
  g.fillStyle = glow; g.fillRect(0, rowAt(16), W, HROW - rowAt(16));

  // silhouettes: each shape is filled in both canvases, the colour one with its layer colour, the haze one with a
  // gradient from the layer's foot haze to its top haze, so every building dissolves into the fog toward the ground
  const sil = (path, color, hz2, topRow) => {
    path(g); g.fillStyle = color; g.fill();
    const hg = h.createLinearGradient(0, topRow, 0, HROW);
    hg.addColorStop(0, grey(hz2[1])); hg.addColorStop(1, grey(hz2[0]));
    path(h); h.fillStyle = hg; h.fill();
  };
  const windows = (x, top, w, chance, scale, hzWin) => {
    if (chance <= 0) return;
    const cw = 7 * scale, rh = 9 * scale;
    for (let y = top + 6 * scale; y < HROW - 4; y += rh) {
      for (let wx = x + 4 * scale; wx < x + w - 5 * scale; wx += cw) {
        if (rnd() < chance) {
          g.fillStyle = P.lit[(rnd() * P.lit.length) | 0]; g.globalAlpha = 0.5 + rnd() * 0.4; g.fillRect(wx, y, 2.6 * scale, 3.6 * scale);
          h.fillStyle = grey(hzWin + 0.4 * smooth(rowAt(4), HROW, y)); h.fillRect(wx, y, 2.6 * scale, 3.6 * scale);
        }
      }
    }
    g.globalAlpha = 1;
  };
  const block = (x, w, hm, color, hz2, chance, scale) => {
    const top = rowAt(hm), hh = HROW - top;
    sil((c) => roundTop(c, x, top, w, hh + 2, 6 * scale), color, hz2, top);
    const r = rnd();
    if (r < 0.22 && w > 40) { const t2 = top - hh * 0.1; sil((c) => roundTop(c, x + w * 0.22, t2, w * 0.56, hh * 0.1 + 3, 5 * scale), color, hz2, t2); }
    else if (r < 0.3 && w > 26) { const tx = x + w * (0.25 + rnd() * 0.4), t2 = top - 12 * scale; sil((c) => { roundTop(c, tx, t2, 10 * scale, 8 * scale, 3 * scale); c.rect(tx + 1, top - 5 * scale, 1.5, 5 * scale); c.rect(tx + 7.5 * scale, top - 5 * scale, 1.5, 5 * scale); }, color, hz2, t2); }
    else if (r < 0.36) { const t2 = top - 18 * scale; sil((c) => { c.beginPath(); c.rect(x + w * 0.5 - 1, t2, 2, 18 * scale); }, color, hz2, t2); }
    windows(x, top, w, chance, scale, P.haze.win);
  };
  // heights in meters above the horizon at 60 m away: low and wide, a model town's distant edge, not a wall
  const layer = (color, hz2, minH, maxH, minW, maxW, chance, scale) => {
    let x = -10;
    while (x < W + 10) {
      const w = minW + rnd() * (maxW - minW), hm = minH + rnd() * (maxH - minH) * (rnd() < 0.12 ? 1.4 : 1);
      // by day each building takes a pastel wall (mixed toward the layer colour, so the far rows stay paler)
      const col = P.tints ? mixHex(P.tints[(rnd() * P.tints.length) | 0], color, 0.18) : color;
      block(x, w, hm, col, hz2, chance, scale);
      x += w + (rnd() < 0.35 ? 2 + rnd() * 14 : 0);
    }
  };
  layer(P.far, P.haze.far, 1.4, 4.2, 18, 50, P.litChance[0], 0.55);
  // gentle landmark silhouettes (original shapes): stepped towers and a slim rounded spire
  const stepped = (cx, color, hz2, chance) => {
    let base = 0;
    for (const [w, hm] of [[46, 5.2], [36, 1.3], [26, 1], [17, 0.8]]) {
      const top = rowAt(base + hm), bot = rowAt(base);
      sil((c) => roundTop(c, cx - w / 2, top, w, bot - top + 2, 7), color, hz2, top);
      windows(cx - w / 2, top, w, chance, 0.6, P.haze.win);
      base += hm;
    }
    const mt = rowAt(base + 2.2);
    sil((c) => { c.beginPath(); c.rect(cx - 1.5, mt, 3, rowAt(base) - mt); }, color, hz2, mt);
    if (theme === 'night') { g.fillStyle = 'rgba(255,120,110,0.85)'; g.beginPath(); g.arc(cx, mt - 1, 2.2, 0, 7); g.fill(); h.fillStyle = grey(0.2); h.beginPath(); h.arc(cx, mt - 1, 2.2, 0, 7); h.fill(); }
  };
  const spire = (cx, color, hz2, chance) => {
    const top = rowAt(8.5), wb = 30;
    sil((c) => { c.beginPath(); c.moveTo(cx - wb / 2, HROW + 2); c.lineTo(cx - wb / 2, top + 22); c.quadraticCurveTo(cx - wb / 2, top, cx, top - 12); c.quadraticCurveTo(cx + wb / 2, top, cx + wb / 2, top + 22); c.lineTo(cx + wb / 2, HROW + 2); c.closePath(); }, color, hz2, top - 12);
    windows(cx - wb / 2 + 4, top + 20, wb - 8, chance, 0.6, P.haze.win);
  };
  stepped(W * 0.43, P.mid, P.haze.mid, P.litChance[1]);
  spire(W * 0.6, P.mid, P.haze.mid, P.litChance[1]);
  stepped(W * 0.08, P.mid, P.haze.mid, P.litChance[1]);
  stepped(W * 0.78, P.mid, P.haze.mid, P.litChance[1]);
  layer(P.mid, P.haze.mid, 1.4, 4.6, 20, 56, P.litChance[1], 0.6);
  layer(P.near, P.haze.near, 0.8, 2.8, 24, 64, P.litChance[2], 0.65);

  // merge: rgb from the colour canvas, alpha = 1 - haze; rows flipped so row 0 is the bottom of the cylinder (v = 0)
  const cd = g.getImageData(0, 0, W, H).data, hd = h.getImageData(0, 0, W, H).data;
  const out = new Uint8Array(W * H * 4);
  for (let y = 0; y < H; y++) {
    const src = y * W * 4, dst = (H - 1 - y) * W * 4;
    for (let x = 0; x < W * 4; x += 4) {
      out[dst + x] = cd[src + x]; out[dst + x + 1] = cd[src + x + 1]; out[dst + x + 2] = cd[src + x + 2]; out[dst + x + 3] = 255 - hd[src + x];
    }
  }
  return out;
}

export class Skyline {
  // opts.radius: the cylinder radius (the 3D town stays inside it). opts.haze: a shared { value: THREE.Color }
  // uniform (the scene fog colour, copied every frame by city.js); the backdrop melts into it below the horizon.
  // opts.height is ignored (kept for callers): the backdrop is always SKY.height tall, so no camera sees its top.
  constructor(scene, opts = {}) {
    this.scene = scene;
    this.radius = opts.radius || 52;
    SKY.radius = this.radius;
    this.height = SKY.height;
    this.horizon = SKY.horizon;
    this.textures = {};
    this.theme = null;
    this.haze = opts.haze || { value: new THREE.Color('#191630') };
    const geo = new THREE.CylinderGeometry(this.radius, this.radius, this.height, 128, 1, true);
    this.material = new THREE.MeshBasicMaterial({ side: THREE.BackSide, fog: false, depthWrite: false });
    // night life drawn in the shader (visual round 7): a field of small stars that twinkle slowly (only where the
    // painted sky is dark, so never over a cloud or the moon) and, every 40 to 90 s, a shooting star
    this.U = { uT: { value: 0 }, uStars: { value: 1 }, uShoot: { value: new THREE.Vector4(0, 0, 0, 0) }, uStarV: { value: 1 - rowAt(4.5) / H } };
    this.nextShoot = 30 + Math.random() * 30;
    this.shootT = -1;
    this.material.onBeforeCompile = (sh) => {
      sh.uniforms.uHaze = this.haze;
      Object.assign(sh.uniforms, this.U);
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', `#include <common>
uniform vec3 uHaze; uniform float uT; uniform float uStars; uniform vec4 uShoot; uniform float uStarV;
float skyHaze;
float skH( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 ); }`)
        .replace('#include <map_fragment>', `#include <map_fragment>
  skyHaze = 1.0 - diffuseColor.a; diffuseColor.a = 1.0;
  if ( uStars > 0.0 ) {
    vec2 tc = vMapUv * vec2( ${W}.0, ${H}.0 );
    float dark = 1.0 - smoothstep( 0.035, 0.09, dot( diffuseColor.rgb, vec3( 0.3, 0.59, 0.11 ) ) );
    float above = smoothstep( uStarV, uStarV + 0.03, vMapUv.y ) * ( 1.0 - skyHaze );
    vec2 cell = floor( tc / 14.0 );
    float h = skH( cell );
    float star = 0.0;
    if ( h > 0.9 ) {
      vec2 sp = ( cell + 0.2 + 0.6 * vec2( skH( cell + 3.1 ), skH( cell + 7.7 ) ) ) * 14.0;
      float tw = 0.5 + 0.5 * sin( uT * ( 0.6 + 2.2 * fract( h * 13.0 ) ) + h * 60.0 );
      star = ( 1.0 - smoothstep( 0.3, 1.5 + 0.6 * fract( h * 7.0 ), length( tc - sp ) ) ) * ( 0.25 + 0.75 * fract( h * 31.0 ) ) * ( 0.35 + 0.65 * tw );
    }
    // the shooting star: a short bright head with a fading tail, travelling down and to the left
    float sh = 0.0;
    if ( uShoot.w > 0.0 ) {
      vec2 dir = normalize( vec2( -0.82, -0.42 ) ), head = uShoot.xy * vec2( ${W}.0, ${H}.0 ) + dir * uShoot.z * 150.0;
      vec2 d = tc - head; float along = -dot( d, dir ), across = abs( d.x * dir.y - d.y * dir.x );
      float tail = 34.0 + 30.0 * uShoot.z;
      sh = step( -1.5, along ) * ( 1.0 - smoothstep( 0.0, tail, along ) ) * ( 1.0 - smoothstep( 0.4, 1.4, across ) ) * uShoot.w;
    }
    diffuseColor.rgb += vec3( 1.0, 0.95, 0.88 ) * ( star * dark * 0.55 + sh * 0.9 ) * above * uStars;
  }`)
        .replace('#include <fog_fragment>', `#include <fog_fragment>
  gl_FragColor = vec4( mix( gl_FragColor.rgb, uHaze, skyHaze ), 1.0 );`);
    };
    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.position.y = SKY.bottom + this.height / 2;
    // drawn after the opaque town (depth test on, no depth write) so the GPU skips every pixel the city covers
    this.mesh.renderOrder = 50;
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);
  }
  texture(name) {
    if (this.textures[name]) return this.textures[name];
    const t = new THREE.DataTexture(paint(name, this.radius), W, H, THREE.RGBAFormat);
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = THREE.RepeatWrapping;
    t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true;
    t.anisotropy = 4;
    t.needsUpdate = true;
    this.textures[name] = t;
    return t;
  }
  setTheme(name) {
    if (!PALETTES[name]) name = 'night';
    this.theme = name;
    // only the theme on screen keeps its texture (about 11 MB of GPU memory each with mips)
    for (const k of Object.keys(this.textures)) if (k !== name) { this.textures[k].dispose(); delete this.textures[k]; }
    this.material.map = this.texture(name);
    this.material.needsUpdate = true;
    this.U.uStars.value = name === 'night' ? 1 : 0;
    // the photo sky (day only) arrives a moment later: repaint once it is in
    if (PALETTES[name].photo && photoState !== 2) loadPhoto(() => { if (this.textures.day) { this.textures.day.dispose(); delete this.textures.day; } if (this.theme === 'day') { this.material.map = this.texture('day'); this.material.needsUpdate = true; } });
  }
  // Per frame (from city.js): star twinkle and the rare shooting star (night only; nothing allocated).
  update(t) {
    this.U.uT.value = t;
    const S = this.U.uShoot.value;
    if (this.theme !== 'night') { S.w = 0; return; }
    if (this.shootT < 0 && t >= this.nextShoot) {
      this.shootT = t;
      // somewhere in the block view's slice of the sky, above the cloud banks or between them
      S.set(0.47 + Math.random() * 0.14, 1 - rowAt(7 + Math.random() * 7) / H, 0, 0);
    }
    if (this.shootT >= 0) {
      const a = (t - this.shootT) / 0.9;
      if (a >= 1) { this.shootT = -1; S.w = 0; this.nextShoot = t + 40 + Math.random() * 50; }
      else { S.z = a; S.w = Math.sin(Math.min(1, a * 1.3) * Math.PI) ** 0.6; }
    }
  }
}
