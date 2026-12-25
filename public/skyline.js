// The sky and the far city: a painted theatre backdrop, one tall flat that always stands square to the camera's
// heading `radius` metres out (round 9; it was a cylinder, whose horizon drew as a dome from the block camera).
// From the bottom up: pure haze (the scene fog colour, so the 3D ground and town melt into it with no seam), the
// horizon, soft rounded far-city silhouettes that dissolve into the haze toward their feet (a few lit windows), then
// a real sky. Night: deep indigo with a warm peach city glow along the horizon, separate soft cloud puffs lit a muted
// peach from below (dim, under 0.5 linear, so the glow never catches them), sparse stars and a round moon. Day
// (polish round 7): a painted model-railway backdrop: a clear blue that pales toward the horizon, a few small fair
// weather clouds, and three soft ridges of hills with a village and trees along the nearest, each standing in mist (the
// sky photo it replaces read as a storm front over a row of grey slabs). Round shapes are drawn in metres (texture
// pixels are about 2:1 on the cylinder). Round 12: an afterglow night, the moon and its clouds drawn in the shader. post.js keeps its tilt-shift blur off this sky (it reads SKY.radius / SKY.horizon).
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
export const SKY = { height: 96, bottom: -2, horizon: 0.4, radius: 0 }; // round 9: horizon 0.4 m (was 1.6), a lower, calmer edge
// round 12: the moon hangs over the end of the boulevard, so street, river and moon make one line through the block view:
// its place as a turn (0..1, the backdrop's u) and in metres above the painted horizon, and its radius in metres
export const MOON = { u: 0.5475, y: 6.5, r: 1.3 };
const W = 2048, H = 1024; // one turn of the cylinder (no repeat: a single moon)
const PXM = H / SKY.height; // pixels per meter, vertical
const HROW = H - (SKY.horizon - SKY.bottom) * PXM; // canvas row of the horizon
const rowAt = (m) => HROW - m * PXM; // canvas row m meters above the horizon

// sky: [colour, meters above the horizon] stops; far/mid/near silhouette layers (far is the palest, closest to the
// haze); haze [at the foot, at the top] per layer; lit window tints
const PALETTES = {
  night: {
    // round 12: the last light of the day. The block view shows about 15 m of sky, so the whole story happens in it: an
    // ember line along the horizon, rose, mauve, then deep blue indigo. The horizon stop is city.js FOOT.night
    sky: [['#7d4a5e', 0], ['#b0605c', 0.9], ['#8d4d66', 2.4], ['#5a3f70', 4.4], ['#33336a', 7.2], ['#1d2450', 11], ['#121739', 17], ['#0b0f28', 34], ['#080b1e', 90]],
    glow: [255, 150, 96, 0.2], glowM: 3.2, stars: 0,
    // three planes of far roofs, each a step darker and bluer toward the viewer, their feet in the rose mist
    far: '#6f4a6c', mid: '#46365f', near: '#2b2a4e', lit: ['#ffc98a', '#ffd9a8', '#ffb877', '#ffc98a'], litChance: [0.04, 0.09, 0.14],
    haze: { far: [0.7, 0.2], mid: [0.62, 0.1], near: [0.6, 0.04], win: 0.1 },
    // painted clouds (visual round 8): separate soft cumulus puffs with gaps of clear sky between them, cool lavender
    // on top and a muted peach underside; kept dim (well under 0.5 linear) so neither the glow nor the tilt-shift
    // smears them into a band
    // polish round 2 (WS3): the clouds are painted in the shader now (fbm wisps, see Skyline), not round puffs
    wisps: true,
  },
  day: {
    // the horizon stop is city.js FOOT.day, the colour the town's ground dissolves into, so there is no line between them
    sky: [['#d7e4ee', 0], ['#cddfee', 2], ['#b9d5ee', 6], ['#a0c7e9', 12], ['#8abae4', 22], ['#74a9da', 90]],
    glow: [255, 244, 226, 0.22], stars: 0, hazeM: 2.4,
    // ridges: [colour, base m, swing m, haze at the crest, haze at the foot]
    ridges: [['#a9c4dd', 1.9, 0.75, 0.2, 0.9], ['#97b8c8', 1.15, 0.5, 0.12, 0.88], ['#8fb39f', 0.62, 0.26, 0.08, 0.8]],
    leaf: ['#7fa78c', '#8bb093', '#769f88'], walls: ['#efe6d8', '#e9dccb', '#dfe3e4', '#eee2d2'], tiles: ['#c79a8a', '#a9adc0', '#c4a08c', '#b0a3b4'],
    clouds: { lit: [255, 254, 250], shade: [196, 212, 232] },
  },
};

function roundTop(g, x, top, w, h, r) {
  r = Math.min(r, w / 2, h);
  g.beginPath();
  g.moveTo(x, top + h); g.lineTo(x, top + r); g.quadraticCurveTo(x, top, x + r, top); g.lineTo(x + w - r, top); g.quadraticCurveTo(x + w, top, x + w, top + r); g.lineTo(x + w, top + h);
  g.closePath();
}
const grey = (h) => { const v = Math.round(Math.max(0, Math.min(1, h)) * 255); return `rgb(${v},${v},${v})`; };

// smooth value noise in [0, 1] (the clouds' ragged edges)
function noise2(x, y) {
  const h = (i, j) => { const s = Math.sin(i * 127.1 + j * 311.7) * 43758.5453; return s - Math.floor(s); };
  const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j, a = u * u * (3 - 2 * u), b = v * v * (3 - 2 * v);
  return (h(i, j) * (1 - a) + h(i + 1, j) * a) * (1 - b) + (h(i, j + 1) * (1 - a) + h(i + 1, j + 1) * a) * b;
}
// Day clouds: small fair-weather cumulus, each a run of overlapping balls on a soft flat base, shaded like a clay model
// (sunlit from the upper left, a pale blue underside, never grey). pxh = texture pixels a metre along the horizon.
function paintClouds(g, P, pxh) {
  const rnd = mulberry(415), top = Math.max(0, Math.floor(rowAt(26))), rows = Math.ceil(HROW) - top;
  const img = g.getImageData(0, top, W, rows), d = img.data, [L, S] = [P.clouds.lit, P.clouds.shade], turn = W / pxh;
  const list = [];
  // two tiers right round: a loose ring of small far ones low down, fewer and larger ones above; evenly spread, jittered
  // (sizes are skewed small and the gaps uneven, so they never line up like a frieze)
  for (let k = 0; k < 11; k++) { const q = rnd(); list.push([((k + rnd() * 0.95) / 11) * turn, 4.0 + rnd() * 3.2, 2.6 + q * q * 6.5, 0.7 + q * 0.75, 0.62 + 0.25 * q]); }
  for (let k = 0; k < 9; k++) { const q = rnd(); list.push([((k + rnd() * 0.9) / 9) * turn, 7.6 + rnd() * 5.4, 5.5 + q * 8.5, 1.5 + q * 1.5, 0.96]); }
  // round 12: a third tier, the big ones: summer cumulus standing in the mist behind the hills
  for (let k = 0; k < 9; k++) { const q = rnd(); list.unshift([((k + rnd() * 0.8) / 9) * turn, 1.5 + rnd() * 0.7, 7 + q * 8, 1.3 + q * 1.3, 0.8]); } // painted first: they are the furthest
  for (const [cx, base, w, h, alpha] of list) {
    // a low run of overlapping balls, and a heap of two or three bigger ones off its middle
    const balls = [], n = Math.round((w / h) * 1.7) + 2, off = (rnd() - 0.5) * 0.3;
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n, r = h * (0.4 + 0.24 * Math.sin(Math.PI * t) * (0.6 + 0.6 * rnd()));
      balls.push([(t - 0.5) * w * 0.86, base + r * 0.55, r]);
    }
    for (let i = 0; i < 3; i++) { const r = h * (0.55 + 0.2 * rnd()); balls.push([(off + (i - 1) * 0.15) * w, base + h * (0.62 + 0.3 * rnd() - 0.18 * Math.abs(i - 1)), r]); }
    const x0 = Math.floor((cx - w / 2 - h) * pxh), x1 = Math.ceil((cx + w / 2 + h) * pxh), r0 = Math.max(top, Math.floor(rowAt(base + h * 2))), r1 = Math.min(top + rows - 1, Math.ceil(rowAt(base - 0.4)));
    for (let r = r0; r <= r1; r++) for (let px = x0; px <= x1; px++) {
      const x = px / pxh - cx, y = (HROW - r) / PXM, wob = (noise2(px / pxh * 1.7, y * 1.9) - 0.5) * 0.34 + (noise2(px / pxh * 4.1, y * 4.3) - 0.5) * 0.16;
      let clear = 1, nx = 0, ny = 0, nz = 0, ws = 0;
      for (const [bx, by, br] of balls) {
        const dx = (x - bx) / br, dy = (y - by) / br, q = Math.hypot(dx, dy) + wob;
        if (q >= 1.12) continue;
        clear *= 1 - (1 - smooth(0.7, 1.12, q));
        const z = Math.sqrt(Math.max(0.02, 1 - q * q)), k = z * z * br;
        nx += dx * k; ny += dy * k; nz += z * k; ws += k;
      }
      const a = (1 - clear) * smooth(base - 0.3, base + 0.35, y + wob * 0.5) * alpha;
      if (a < 0.004) continue;
      const nl = Math.hypot(nx, ny, nz) || 1, light = (-0.45 * nx + 0.72 * ny + 0.52 * nz) / nl;
      const t = smooth(-0.15, 0.75, light) * (0.45 + 0.55 * smooth(base - 0.1, base + h * 0.9, y)), i = ((r - top) * W + (((px % W) + W) % W)) * 4;
      for (let c = 0; c < 3; c++) d[i + c] += (S[c] + (L[c] - S[c]) * t - d[i + c]) * a;
    }
  }
  g.putImageData(img, 0, top);
}
// Day hills: three ridges, far to near, each fading into the mist at its foot; round trees, hedgerows and a few small
// villages (pitched roofs, now and then a church) along the nearest one.
function paintHills(g, h, P, pxh) {
  const rnd = mulberry(909), t = (k) => (k / W) * Math.PI * 2, crest = [];
  P.ridges.forEach(([color, base, swing, hzTop, hzFoot], n) => {
    const ph = [rnd() * 6, rnd() * 6, rnd() * 6, rnd() * 6], K = [5 + n * 2, 9 + n * 4, 17 + n * 6, 31 + n * 9]; // whole waves a turn: no seam
    const m = (x) => base + swing * (0.55 * Math.sin(t(x) * K[0] + ph[0]) + 0.3 * Math.sin(t(x) * K[1] + ph[1]) + 0.12 * Math.sin(t(x) * K[2] + ph[2]) + 0.05 * Math.sin(t(x) * K[3] + ph[3]));
    crest.push(m);
    const shape = (c) => { c.beginPath(); c.moveTo(0, HROW + 1); for (let x = 0; x <= W; x += 2) c.lineTo(x, rowAt(m(x))); c.lineTo(W, HROW + 1); c.closePath(); };
    shape(g); g.fillStyle = color; g.fill();
    const hg = h.createLinearGradient(0, rowAt(base + swing), 0, HROW);
    hg.addColorStop(0, grey(hzTop)); hg.addColorStop(0.45, grey(hzTop + (hzFoot - hzTop) * 0.45)); hg.addColorStop(1, grey(hzFoot));
    shape(h); h.fillStyle = hg; h.fill();
  });
  const both = (fn, color, hz) => { fn(g); g.fillStyle = color; g.fill(); fn(h); h.fillStyle = grey(hz); h.fill(); };
  const near = crest[2], tree = (x, r) => { const y = near(x) + r * 0.25; both((c) => { c.beginPath(); c.ellipse(x, rowAt(y), r * pxh, r * 1.1 * PXM, 0, 0, 7); }, P.leaf[(rnd() * 3) | 0], 0.24); };
  for (let x = 6; x < W - 6; x += (0.3 + rnd() * rnd() * 5) * pxh) tree(x, 0.14 + rnd() * 0.2);
  for (let v = 0; v < 15; v++) {
    let x = ((v + 0.15 + rnd() * 0.6) / 15) * W;
    const n = 4 + ((rnd() * 5) | 0), church = rnd() < 0.4 ? (rnd() * n) | 0 : -1;
    for (let i = 0; i < n && x < W - 20; i++) {
      const w = (0.62 + rnd() * 0.4) * pxh, hh = 0.3 + rnd() * 0.14, y = near(x) - 0.1, y1 = rowAt(y + hh), wall = P.walls[(rnd() * 4) | 0], tile = P.tiles[(rnd() * 4) | 0];
      if (i === church) {
        both((c) => { c.beginPath(); c.rect(x - 0.42 * pxh, rowAt(y + 0.8), 0.32 * pxh, 0.8 * PXM); }, P.walls[0], 0.26);
        both((c) => { c.beginPath(); c.moveTo(x - 0.46 * pxh, rowAt(y + 0.8)); c.lineTo(x - 0.26 * pxh, rowAt(y + 1.5)); c.lineTo(x - 0.06 * pxh, rowAt(y + 0.8)); c.closePath(); }, P.tiles[1], 0.22);
      }
      both((c) => { c.beginPath(); c.rect(x, y1, w, hh * PXM); }, wall, 0.3);
      both((c) => { c.beginPath(); c.moveTo(x - 0.06 * pxh, y1); c.lineTo(x + w * 0.22, y1 - 0.26 * PXM); c.lineTo(x + w * 0.78, y1 - 0.26 * PXM); c.lineTo(x + w + 0.06 * pxh, y1); c.closePath(); }, tile, 0.24);
      if (rnd() < 0.5) tree(x + w * 1.1, 0.16 + rnd() * 0.12);
      x += w + (0.08 + rnd() * 0.5) * pxh;
    }
  }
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
  // the sky's own haze over its lowest metres (by day an eased ramp of P.hazeM, so the sky
  // melts into the mist with no band; night keeps its short 2.2 m)
  const hzM = P.hazeM || 2.2, hz = h.createLinearGradient(0, rowAt(hzM), 0, HROW + 1);
  for (let k = 0; k <= 8; k++) { const t = k / 8; hz.addColorStop(t, `rgba(255,255,255,${(P.hazeM ? t * t * (3 - 2 * t) * 0.92 + (t > 0.99 ? 0.08 : 0) : t).toFixed(3)})`); }
  h.fillStyle = hz; h.fillRect(0, rowAt(hzM), W, HROW + 1 - rowAt(hzM));
  h.fillStyle = '#fff'; h.fillRect(0, HROW, W, H - HROW);

  const rnd = mulberry(theme === 'night' ? 11 : 12);
  if (P.stars) {
    for (let i = 0; i < P.stars; i++) {
      const m = 5 + Math.pow(rnd(), 0.7) * 80, x = rnd() * W, a = (0.1 + rnd() * 0.28) * smooth(5, 12, m);
      g.fillStyle = `rgba(255,246,230,${a})`; g.beginPath(); g.arc(x, rowAt(m), rnd() < 0.12 ? 1.5 : 0.9, 0, 7); g.fill();
    }
  }
  // texture pixels are not square on the cylinder (a turn is 2048 px around 2 pi r metres, the height 1024 px over 96 m),
  // so round things are drawn in metres: x scaled by PXH, y by PXM (about twice as many pixels per metre)
  const PXH = W / (2 * Math.PI * radius);
  // warm city glow along the horizon (night peach, day a pale warm haze)
  const [gr, gg, gb, ga] = P.glow;
  const gm = P.glowM || 10, glow = g.createLinearGradient(0, rowAt(gm), 0, HROW);
  glow.addColorStop(0, `rgba(${gr},${gg},${gb},0)`); glow.addColorStop(0.6, `rgba(${gr},${gg},${gb},${ga * 0.45})`); glow.addColorStop(1, `rgba(${gr},${gg},${gb},${ga})`);
  g.fillStyle = glow; g.fillRect(0, rowAt(gm), W, HROW - rowAt(gm));

  const pack = () => {
    // merge: rgb from the colour canvas, alpha = 1 - haze; rows flipped so row 0 is the bottom of the cylinder (v = 0)
    const cd = g.getImageData(0, 0, W, H).data, hd = h.getImageData(0, 0, W, H).data;
    const out = new Uint8Array(W * H * 4);
    for (let y = 0; y < H; y++) {
      const src = y * W * 4, dst = (H - 1 - y) * W * 4;
      for (let x = 0; x < W * 4; x += 4) { out[dst + x] = cd[src + x]; out[dst + x + 1] = cd[src + x + 1]; out[dst + x + 2] = cd[src + x + 2]; out[dst + x + 3] = 255 - hd[src + x]; }
    }
    return out;
  };
  if (P.ridges) { paintClouds(g, P, PXH); paintHills(g, h, P, PXH); return pack(); }

  // the night town. Silhouettes: each shape is filled in both canvases, the colour one with its layer colour, the haze one with a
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
  // one house, hall or tower: a wall under a roof of its own (round 11 follow-up: flat tops read as a row of boxes)
  const block = (x, w, hm, color, hz2, chance, scale) => {
    const top = rowAt(hm), hh = HROW - top, r = rnd();
    const rise = Math.min(hh * 0.45, w * (0.3 + rnd() * 0.22)); // how far a pitched roof climbs above the wall
    const roof = (path, up) => sil(path, color, hz2, top - up);
    const poly = (pts) => (c) => { c.beginPath(); pts.forEach(([px, py], i) => (i ? c.lineTo(px, py) : c.moveTo(px, py))); c.closePath(); };
    const eave = 1.6 * scale, foot = top + 3;
    sil((c) => roundTop(c, x, top, w, hh + 2, 3 * scale), color, hz2, top);
    if (r < 0.34) roof(poly([[x - eave, foot], [x + w / 2, top - rise], [x + w + eave, foot]]), rise); // gable to the street
    else if (r < 0.6) { const k = Math.min(w * 0.3, rise); roof(poly([[x - eave, foot], [x + k, top - rise * 0.7], [x + w - k, top - rise * 0.7], [x + w + eave, foot]]), rise); } // hipped
    else if (r < 0.74) { const n = Math.max(2, Math.round(w / (15 * scale))), s = w / n; for (let i = 0; i < n; i++) roof(poly([[x + i * s, foot], [x + (i + 0.5) * s, top - s * 0.55], [x + (i + 1) * s, foot]]), s * 0.55); } // a terrace of gables
    else if (r < 0.84) roof((c) => { c.beginPath(); c.ellipse(x + w / 2, foot, w / 2, rise * 0.7, 0, Math.PI, 0); c.closePath(); }, rise); // a vaulted hall
    else if (r < 0.91) { // a church: a gable and a slim spire
      roof(poly([[x - eave, foot], [x + w / 2, top - rise], [x + w + eave, foot]]), rise);
      const tw = 9 * scale, tx = x + w * 0.22, up = hh * 0.35 + 8 * scale;
      roof(poly([[tx - tw / 2, foot], [tx - tw / 2, top - up], [tx, top - up - 26 * scale], [tx + tw / 2, top - up], [tx + tw / 2, foot]]), up + 26 * scale);
    } else roof((c) => roundTop(c, x + w * 0.2, top - hh * 0.12, w * 0.6, hh * 0.12 + 3, 5 * scale), hh * 0.12); // a flat roof, stepped in
    if (r < 0.74 && w > 20 * scale) for (const f of rnd() < 0.5 ? [0.24] : [0.2, 0.78]) roof(poly([[x + w * f, foot], [x + w * f, top - rise * 0.75], [x + w * f + 4 * scale, top - rise * 0.75], [x + w * f + 4 * scale, foot]]), rise * 0.75); // chimneys
    windows(x, top, w, chance, scale, P.haze.win);
  };
  // heights in meters above the horizon at 60 m away: low and wide, a model town's distant edge, not a wall
  const layer = (color, hz2, minH, maxH, minW, maxW, chance, scale) => {
    let x = -10;
    while (x < W + 10) {
      const w = minW + rnd() * (maxW - minW), hm = minH + rnd() * (maxH - minH) * (rnd() < 0.12 ? 1.4 : 1);
      block(x, w, hm, color, hz2, chance, scale);
      x += w + (rnd() < 0.35 ? 2 + rnd() * 14 : 0);
    }
  };
  layer(P.far, P.haze.far, 0.9, 2.6, 18, 50, P.litChance[0], 0.55);
  // gentle landmark silhouettes (original shapes): stepped towers and a slim rounded spire
  const stepped = (cx, color, hz2, chance) => {
    let base = 0;
    for (const [w, hm] of [[40, 2.9], [31, 0.75], [22, 0.6], [15, 0.45]]) {
      const top = rowAt(base + hm), bot = rowAt(base);
      sil((c) => roundTop(c, cx - w / 2, top, w, bot - top + 2, 7), color, hz2, top);
      windows(cx - w / 2, top, w, chance, 0.6, P.haze.win);
      base += hm;
    }
    const mt = rowAt(base + 1.3);
    sil((c) => { c.beginPath(); c.rect(cx - 1.5, mt, 3, rowAt(base) - mt); }, color, hz2, mt);
    { g.fillStyle = 'rgba(255,120,110,0.85)'; g.beginPath(); g.arc(cx, mt - 1, 2.2, 0, 7); g.fill(); h.fillStyle = grey(0.2); h.beginPath(); h.arc(cx, mt - 1, 2.2, 0, 7); h.fill(); }
  };
  const spire = (cx, color, hz2, chance) => {
    const top = rowAt(4.6), wb = 26;
    sil((c) => { c.beginPath(); c.moveTo(cx - wb / 2, HROW + 2); c.lineTo(cx - wb / 2, top + 22); c.quadraticCurveTo(cx - wb / 2, top, cx, top - 12); c.quadraticCurveTo(cx + wb / 2, top, cx + wb / 2, top + 22); c.lineTo(cx + wb / 2, HROW + 2); c.closePath(); }, color, hz2, top - 12);
    windows(cx - wb / 2 + 4, top + 20, wb - 8, chance, 0.6, P.haze.win);
  };
  // round 9: none in the block view's slice of sky (north, u 0.3 to 0.7): there the roofline stays low and calm and
  // the 3D stepped tower is the landmark; the rest of the ring keeps a few
  stepped(W * 0.08, P.mid, P.haze.mid, P.litChance[1]);
  spire(W * 0.22, P.mid, P.haze.mid, P.litChance[1]);
  stepped(W * 0.78, P.mid, P.haze.mid, P.litChance[1]);
  layer(P.mid, P.haze.mid, 0.8, 2.4, 20, 56, P.litChance[1], 0.6);
  layer(P.near, P.haze.near, 0.45, 1.3, 16, 44, P.litChance[2], 0.65); // p8: smaller, closer set: the 3D town's back rows carry on in paint

  return pack();
}

export class Skyline {
  // opts.radius: how far the backdrop stands from the origin (the 3D town stays inside it). opts.haze: a shared
  // { value: THREE.Color } uniform (the scene fog colour, copied every frame by city.js); the backdrop melts into it
  // below the horizon. opts.height is ignored (kept for callers): the backdrop is always SKY.height tall.
  //
  // Visual round 9: the backdrop is no longer a cylinder round the origin. Seen from the block camera (which stands
  // outside any such cylinder), its painted horizon, a circle, drew as a curved dome across the panel. Now it is one
  // flat theatre flat that always faces the camera's heading, `radius` metres beyond the origin: a horizontal line
  // on a vertical plane square to the view projects as a straight horizontal line, so the horizon is straight at every
  // tilt and every orbit. Its u follows the camera's heading at the same metres per texel as the old cylinder, so the
  // painting (moon, clouds, silhouettes) turns with an orbit like before.
  constructor(scene, opts = {}) {
    this.scene = scene;
    this.radius = opts.radius || 52;
    SKY.radius = this.radius;
    this.height = SKY.height;
    this.horizon = SKY.horizon;
    this.textures = {};
    this.theme = null;
    this.haze = opts.haze || { value: new THREE.Color('#191630') };
    this.foot = opts.foot || null; // optional { value: number }: how far along the heading the backdrop stands now
    this.cam = null; // the camera it was last drawn for (city.js culls the block view by it)
    this.heading = opts.heading || null; // optional { value: Vector2 }: the camera's heading on the ground, kept current
    const geo = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0); // base on y = 0, scaled to SKY.height
    this.material = new THREE.MeshBasicMaterial({ fog: false, depthWrite: false });
    // night life drawn in the shader (visual round 7): a field of small stars that twinkle slowly (only where the
    // painted sky is dark, so never over a cloud or the moon) and, every 40 to 90 s, a shooting star
    this.U = { uT: { value: 0 }, uStars: { value: 1 }, uShoot: { value: new THREE.Vector4(0, 0, 0, 0) }, uStarV: { value: 1 - rowAt(4.5) / H }, uHorV: { value: 1 - HROW / H }, uWisp: { value: 1 }, uMoon: { value: new THREE.Vector3(MOON.u * W, MOON.y, MOON.r) } };
    this.moon = opts.moon || null; // optional { value: Vector2 }: where on the ground plane the moon stands now (the river's moon path)
    this.nextShoot = 30 + Math.random() * 30;
    this.shootT = -1;
    this.material.onBeforeCompile = (sh) => {
      sh.uniforms.uHaze = this.haze;
      Object.assign(sh.uniforms, this.U);
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', `#include <common>
uniform vec3 uHaze; uniform float uT; uniform float uStars; uniform vec4 uShoot; uniform float uStarV; uniform float uHorV; uniform float uWisp; uniform vec3 uMoon;
float skyHaze;
float skH( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 ); }
// round 12: a striped balloon over the hills by day, where the moon hangs at night. p: from its middle, in radii (y up);
// returns colour and cover
vec4 skBalloon( vec2 p, vec3 a, vec3 b ) {
  float aa = max( fwidth( p.y ), 0.004 );
  if ( abs( p.x ) > 1.2 || p.y > 1.2 || p.y < -2.1 ) return vec4( 0.0 );
  float w = p.y > -0.25 ? sqrt( max( 0.0, 1.0 - p.y * p.y ) ) : 0.2 + 0.768 * sin( clamp( ( p.y + 1.4 ) / 1.15, 0.0, 1.0 ) * 1.5708 );
  float env = ( 1.0 - smoothstep( -aa, aa, abs( p.x ) - w ) ) * smoothstep( -1.4 - aa, -1.4 + aa, p.y );
  float u = asin( clamp( p.x / max( w, 0.05 ), -1.0, 1.0 ) ), st = smoothstep( -0.25, 0.25, sin( u * 5.0 + 0.9 ) );
  vec3 c = mix( a, b, st ); c = mix( c, b * vec3( 1.02, 1.0, 0.96 ), 1.0 - smoothstep( 0.1, 0.1 + aa, abs( p.y - 0.02 ) ) );
  vec3 n = vec3( p.x, p.y, sqrt( max( 0.0, 1.0 - min( 1.0, dot( p, p ) ) ) ) );
  c *= 0.58 + 0.56 * clamp( dot( n, vec3( -0.5, 0.55, 0.67 ) ), 0.0, 1.0 );
  float bk = ( 1.0 - smoothstep( 0.17 - aa, 0.17 + aa, abs( p.x ) ) ) * ( 1.0 - smoothstep( 0.13 - aa, 0.13 + aa, abs( p.y + 1.82 ) ) );
  float rope = ( 1.0 - smoothstep( 0.012, 0.012 + aa, abs( abs( p.x ) - 0.17 - 0.03 * ( p.y + 1.7 ) / 0.3 ) ) ) * step( -1.7, p.y ) * step( p.y, -1.4 ) * 0.7;
  return vec4( mix( vec3( 0.2, 0.11, 0.06 ), c, env ), max( env, max( bk, rope ) ) );
}
float skN( vec2 p ) { vec2 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f ); return mix( mix( skH( i ), skH( i + vec2( 1.0, 0.0 ) ), f.x ), mix( skH( i + vec2( 0.0, 1.0 ) ), skH( i + vec2( 1.0, 1.0 ) ), f.x ), f.y ); }
float skF( vec2 p ) { float a = 0.0, w = 0.5; for ( int i = 0; i < 4; i++ ) { a += w * skN( p ); p = p * 2.03 + vec2( 17.1, 3.7 ); w *= 0.5; } return a; }`)
        .replace('#include <map_fragment>', `#include <map_fragment>
  skyHaze = 1.0 - diffuseColor.a; diffuseColor.a = 1.0;
  if ( uStars > 0.0 ) {
    vec2 tc = vec2( fract( vMapUv.x ), vMapUv.y ) * vec2( ${W}.0, ${H}.0 ); // u runs past 0..1 on the backdrop
    float my = ( vMapUv.y - uHorV ) * ${(H / PXM).toFixed(3)}, pxh = ${(W / (2 * Math.PI * this.radius)).toFixed(4)};
    float open = 1.0 - skyHaze; // 0 on the painted roofs' feet
    float roofs = 1.0 - smoothstep( 2.6, 3.4, my ); // the painted town stands below this: no cloud, star or moon is drawn on it
    // the moon: a crisp disc with soft seas and a shaded limb, a tight ring of light and a wide faint one
    vec2 md = vec2( ( tc.x - uMoon.x ) / pxh, my - uMoon.y );
    float mr = length( md ) / uMoon.z, ma = 1.0 - smoothstep( 0.97, 1.03, mr );
    vec3 halo = vec3( 0.62, 0.52, 0.66 ) * ( 0.2 * exp( - max( mr - 1.0, 0.0 ) * 2.6 ) + 0.085 * exp( - max( mr - 1.0, 0.0 ) * 0.62 ) );
    // round 12: layered clouds, long flat banks at three heights drifting very slowly: cool slate bodies, their undersides
    // lit coral by the last light (the lower, the more), the bank near the moon rimmed with its silver
    float cloudA = 0.0, lit = 0.0;
    if ( uWisp > 0.0 && roofs < 1.0 ) {
      vec2 q = vec2( tc.x / pxh, my );
      float warp = skF( vec2( q.x / 21.0, q.y / 3.6 ) + 5.2 );
      float n = skF( vec2( q.x / 8.0 + warp * 1.1, q.y / 0.95 ) ), n2 = skF( vec2( q.x / 8.0 + warp * 1.1, ( q.y - 0.42 ) / 0.95 ) );
      float bank = 0.55 * exp( - pow( ( my - 4.6 ) / 0.9, 2.0 ) ) + 0.5 * exp( - pow( ( my - 8.6 ) / 1.3, 2.0 ) ) + 0.42 * exp( - pow( ( my - 13.4 ) / 2.2, 2.0 ) );
      float d = smoothstep( 0.62, 0.98, n + bank * 0.62 - 0.12 ), d2 = smoothstep( 0.62, 0.98, n2 + bank * 0.62 - 0.12 );
      lit = clamp( d - d2 * 0.85 + 0.1, 0.0, 1.0 ) * smoothstep( 0.0, 0.35, d ); // the underside: cloud here, less of it just below
      cloudA = d * ( 1.0 - roofs );
      float low = 1.0 - smoothstep( 4.0, 13.0, my );
      vec3 body = mix( vec3( 0.03, 0.036, 0.105 ), vec3( 0.13, 0.062, 0.135 ), low ), ember = mix( vec3( 0.2, 0.1, 0.17 ), vec3( 0.78, 0.24, 0.16 ), low );
      vec3 cc = mix( body, ember, lit * 0.85 );
      cc += vec3( 0.5, 0.52, 0.66 ) * lit * exp( - max( mr - 1.0, 0.0 ) * 1.1 ) * 0.5;
      diffuseColor.rgb = mix( diffuseColor.rgb, cc, cloudA * 0.82 );
    }
    diffuseColor.rgb += halo * open * ( 1.0 - 0.6 * cloudA ) * ( 1.0 - roofs );
    if ( ma > 0.0 ) {
      vec2 mp = md / uMoon.z;
      float seas = smoothstep( 0.46, 0.66, skF( mp * 1.5 + vec2( 3.7, 1.9 ) ) ), limb = 0.8 + 0.2 * sqrt( max( 0.0, 1.0 - mr * mr ) );
      vec3 mc = mix( vec3( 1.0, 0.93, 0.8 ), vec3( 0.66, 0.6, 0.6 ), seas * 0.7 ) * limb;
      diffuseColor.rgb = mix( diffuseColor.rgb, mc, ma * ( 1.0 - 0.72 * cloudA ) * ( 1.0 - roofs ) );
    }
    float dark = smoothstep( 6.0, 11.0, my ) * ( 1.0 - cloudA ) * ( 1.0 - ma ) * smoothstep( 1.4, 3.4, mr );
    float above = smoothstep( uStarV, uStarV + 0.03, vMapUv.y ) * open;
    vec2 cell = floor( tc / 13.0 );
    float h = skH( cell );
    float star = 0.0;
    if ( h > 0.8 ) {
      vec2 sp = ( cell + 0.2 + 0.6 * vec2( skH( cell + 3.1 ), skH( cell + 7.7 ) ) ) * 13.0;
      float tw = 0.5 + 0.5 * sin( uT * ( 0.6 + 2.2 * fract( h * 13.0 ) ) + h * 60.0 ), big = pow( fract( h * 31.0 ), 5.0 );
      vec2 sd = ( tc - sp ) / vec2( pxh, ${PXM.toFixed(3)} ); // metres: round stars, not tall ones
      star = ( 1.0 - smoothstep( 0.35, 1.0, length( sd ) / ( 0.06 + 0.07 * big ) ) ) * ( 0.22 + 0.9 * big + 0.2 * fract( h * 17.0 ) ) * ( 0.6 + 0.4 * tw );
    }
    // the shooting star: a short bright head with a fading tail, travelling down and to the left
    float sh = 0.0;
    if ( uShoot.w > 0.0 ) {
      vec2 dir = normalize( vec2( -0.82, -0.42 ) ), head = uShoot.xy * vec2( ${W}.0, ${H}.0 ) + dir * uShoot.z * 150.0;
      vec2 d = tc - head; d.x -= ${W}.0 * floor( d.x / ${W}.0 + 0.5 ); float along = -dot( d, dir ), across = abs( d.x * dir.y - d.y * dir.x );
      float tail = 34.0 + 30.0 * uShoot.z;
      sh = step( -1.5, along ) * ( 1.0 - smoothstep( 0.0, tail, along ) ) * ( 1.0 - smoothstep( 0.4, 1.4, across ) ) * uShoot.w;
    }
    diffuseColor.rgb += vec3( 1.0, 0.95, 0.88 ) * ( star * dark * 0.95 + sh * 0.9 ) * above * uStars;
    // round 10: the far skyline's lit windows twinkle (warm bright texels below the stars' line): each breathes at its
    // own pace, and a few go out and come back on over a minute or so
    float wWarm = smoothstep( 0.1, 0.22, diffuseColor.r - diffuseColor.b ) * smoothstep( 0.3, 0.45, diffuseColor.r ) * ( 1.0 - smoothstep( uStarV - 0.01, uStarV, vMapUv.y ) );
    if ( wWarm > 0.0 ) {
      float wh = skH( floor( tc / vec2( 4.0, 5.0 ) ) + 11.0 );
      float tw = 0.7 + 0.3 * sin( uT * ( 0.5 + 1.8 * wh ) + wh * 40.0 );
      if ( wh > 0.9 ) tw *= smoothstep( -0.2, 0.2, sin( uT * ( 0.05 + 0.06 * wh ) + wh * 30.0 ) );
      diffuseColor.rgb *= mix( 1.0, tw * 1.2, wWarm );
    }
  } else {
    vec2 bp = vec2( ( fract( vMapUv.x ) * ${W}.0 - uMoon.x ) / ${(W / (2 * Math.PI * this.radius)).toFixed(4)}, ( vMapUv.y - uHorV ) * ${(H / PXM).toFixed(3)} );
    vec4 bl = skBalloon( ( bp - vec2( -1.0, 6.9 ) ) / 1.35, vec3( 0.74, 0.16, 0.1 ), vec3( 0.93, 0.8, 0.6 ) );
    diffuseColor.rgb = mix( diffuseColor.rgb, bl.rgb, bl.a );
    bl = skBalloon( ( bp - vec2( 17.5, 5.4 ) ) / 0.62, vec3( 0.1, 0.27, 0.5 ), vec3( 0.93, 0.86, 0.72 ) );
    diffuseColor.rgb = mix( diffuseColor.rgb, bl.rgb, bl.a * 0.92 );
  }`)
        .replace('#include <fog_fragment>', `#include <fog_fragment>
  gl_FragColor = vec4( mix( gl_FragColor.rgb, uHaze, skyHaze ), 1.0 );`);
    };
    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.matrixAutoUpdate = false;
    // drawn after the opaque town (depth test on, no depth write) so the GPU skips every pixel the city covers
    this.mesh.renderOrder = 50;
    this.mesh.frustumCulled = false;
    this.fwd = new THREE.Vector3(); this.up = new THREE.Vector3(); this.v = new THREE.Vector3();
    this.mesh.onBeforeRender = (renderer, sc, cam) => this.face(cam);
    scene.add(this.mesh);
  }
  // Stand the backdrop square to the camera's heading, `radius` metres beyond the origin (further if the camera itself
  // came that far), wide enough for the view, and slide the painting along it so it follows the heading.
  face(cam) {
    if (!cam || !cam.isPerspectiveCamera) return;
    // still.js moves the camera a hair for each sample (jitterCam): the backdrop stays, or every sample would look like a
    // change of the scene and the kept picture would never be finished
    if (!cam.matrixWorldAutoUpdate) return;
    this.cam = cam;
    const e = cam.matrixWorld.elements, f = this.fwd.set(-e[8] + e[4], 0, -e[10] + e[6]); // view direction + screen up, on the ground
    if (f.lengthSq() < 1e-8) f.set(0, 0, -1);
    f.normalize();
    if (this.heading) this.heading.value.set(f.x, f.z);
    const cx = e[12], cy = e[13], cz = e[14];
    const camS = cx * f.x + cz * f.z; // how far along the heading the camera stands
    const d = Math.max(this.radius, camS + 12);
    if (this.foot) this.foot.value = d;
    if (this.moon) { // the painting slides with the heading: the moon's place on the flat right now
      let da = (MOON.u * 2 * Math.PI - Math.atan2(f.x, f.z)) % (2 * Math.PI);
      if (da > Math.PI) da -= 2 * Math.PI; else if (da < -Math.PI) da += 2 * Math.PI;
      this.moon.value.set(f.x * d + f.z * da * d, f.z * d - f.x * da * d);
    }
    const dist = Math.max(4, d - camS); // camera to the backdrop, along the heading
    const tanV = Math.tan((cam.fov * Math.PI) / 360) / (cam.zoom || 1), tanH = tanV * cam.aspect;
    // wide enough for the view's corners (a camera looking down sees the backdrop further off at its top corners)
    // polish round 6: plus twice the camera's sideways distance from the origin: the plane stays centred on the origin's
    // heading (so the painting does not slide on a pan), and a panned camera used to look past its end
    const lat = Math.abs(cz * f.x - cx * f.z);
    const width = 2.4 * Math.hypot(dist, Math.max(0, cy + 10)) * tanH + 8 + 2 * lat;
    const m = this.mesh.matrix.elements;
    // columns: x = camera right (-f.z, 0, f.x) * width, y = up * height, z = toward the camera; origin on the plane
    m[0] = -f.z * width; m[1] = 0; m[2] = f.x * width; m[3] = 0;
    m[4] = 0; m[5] = SKY.height; m[6] = 0; m[7] = 0;
    m[8] = -f.x; m[9] = 0; m[10] = -f.z; m[11] = 0;
    m[12] = f.x * d; m[13] = SKY.bottom; m[14] = f.z * d; m[15] = 1;
    this.mesh.matrixWorld.copy(this.mesh.matrix);
    // u: the old cylinder's mapping at the plane's centre (u = atan2(x, z) / 2 pi, increasing to the screen's left),
    // with one turn = 2 pi * radius metres; v is height (the plane spans exactly SKY.bottom .. SKY.bottom + SKY.height)
    const t = this.material.map;
    if (t) {
      const span = width / (2 * Math.PI * d);
      t.repeat.set(-span, 1);
      t.offset.set(Math.atan2(f.x, f.z) / (2 * Math.PI) + span / 2, 0);
    }
  }
  texture(name) {
    if (this.textures[name]) return this.textures[name];
    const t = new THREE.DataTexture(paint(name, this.radius), W, H, THREE.RGBAFormat);
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = THREE.RepeatWrapping;
    t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true;
    t.anisotropy = 4;
    t.needsUpdate = true;
    t.onUpdate = () => { t.image.data = null; t.onUpdate = null; }; // 8 MB of RAM back once it is on the GPU
    this.textures[name] = t;
    return t;
  }
  repaint() { for (const k of Object.keys(this.textures)) { this.textures[k].dispose(); delete this.textures[k]; } this.setTheme(this.theme); }
  setTheme(name) {
    if (!PALETTES[name]) name = 'night';
    this.theme = name;
    // only the theme on screen keeps its texture (about 11 MB of GPU memory each with mips)
    for (const k of Object.keys(this.textures)) if (k !== name) { this.textures[k].dispose(); delete this.textures[k]; }
    this.material.map = this.texture(name);
    this.material.needsUpdate = true;
    this.U.uStars.value = name === 'night' ? 1 : 0;
    if (this.U.uWisp) this.U.uWisp.value = PALETTES[name].wisps ? 1 : 0;
  }
  // Per frame (from city.js): star twinkle and the rare shooting star (night only; nothing allocated).
  update(t) {
    this.U.uT.value = t;
    const S = this.U.uShoot.value;
    if (this.theme !== 'night') { S.w = 0; return; }
    if (this.shootT < 0 && t >= this.nextShoot) {
      this.shootT = t;
      // somewhere in the block view's slice of the sky, above the cloud banks or between them
      S.set(0.44 + Math.random() * 0.14, 1 - rowAt(6 + Math.random() * 5) / H, 0, 0);
    }
    if (this.shootT >= 0) {
      const a = (t - this.shootT) / 0.9;
      if (a >= 1) { this.shootT = -1; S.w = 0; this.nextShoot = t + 40 + Math.random() * 50; }
      else { S.z = a; S.w = Math.sin(Math.min(1, a * 1.3) * Math.PI) ** 0.6; }
    }
  }
}
