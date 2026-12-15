// Procedural surface textures (no image files): tileable noise painted into canvases. Color maps are near-white
// grayscale so a material's color still sets the hue (themes just recolor), plus bump and roughness maps for depth.

import * as THREE from './vendor/three.module.js';

function rng(seed) {
  return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// Tileable value noise with fractal octaves. Returns f(x, y) in [0, 1] for x, y in [0, 1).
function fbm(seed, base = 8, octaves = 4) {
  const layers = [];
  for (let o = 0; o < octaves; o++) {
    const n = base << o, r = rng(seed + o * 101), g = new Float32Array(n * n);
    for (let i = 0; i < g.length; i++) g[i] = r();
    layers.push({ n, g, amp: Math.pow(0.5, o) });
  }
  const total = layers.reduce((a, l) => a + l.amp, 0);
  const sm = (t) => t * t * (3 - 2 * t);
  return (x, y) => {
    let v = 0;
    for (const { n, g, amp } of layers) {
      const fx = x * n, fy = y * n, x0 = Math.floor(fx), y0 = Math.floor(fy), tx = sm(fx - x0), ty = sm(fy - y0);
      const a = g[(y0 % n) * n + (x0 % n)], b = g[(y0 % n) * n + ((x0 + 1) % n)];
      const c = g[((y0 + 1) % n) * n + (x0 % n)], d = g[((y0 + 1) % n) * n + ((x0 + 1) % n)];
      v += amp * (a + (b - a) * tx + (c - a) * ty + (a - b - c + d) * tx * ty);
    }
    return v / total;
  };
}

function canvas(size) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  return c;
}
// Fill a canvas pixel by pixel from f(u, v) -> [r, g, b] (0..255).
function paintPixels(c, f) {
  const g = c.getContext('2d'), n = c.width, img = g.createImageData(n, n), d = img.data;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const [r, gg, b] = f(x / n, y / n, x, y), i = (y * n + x) * 4;
    d[i] = r; d[i + 1] = gg; d[i + 2] = b; d[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  return g;
}
function tex(c, srgb) {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 16;
  return t;
}
const clamp = (v) => Math.max(0, Math.min(255, v));

// Each surface returns { map, bump, rough } canvases built from one height field.
const SURFACES = {
  // poured concrete: soft blotches, fine grit, a few hairline cracks
  concrete(n) {
    const big = fbm(3, 4, 5), grit = fbm(9, 64, 2);
    const h = (u, v) => 0.55 * big(u, v) + 0.45 * grit(u, v);
    return {
      color: (u, v) => { const k = 226 + (big(u, v) - 0.5) * 22 + (grit(u, v) - 0.5) * 8; return [k, k, k - 2]; },
      height: (u, v) => 0.5 + (h(u, v) - 0.5) * 0.4, rough: (u, v) => 205 + (big(u, v) - 0.5) * 30,
      extra(g) { g.strokeStyle = 'rgba(60,60,60,0.07)'; g.lineWidth = 1; const r = rng(5); for (let i = 0; i < 5; i++) { let x = r() * n, y = r() * n; g.beginPath(); g.moveTo(x, y); for (let k = 0; k < 9; k++) { x += (r() - 0.5) * 40; y += (r() - 0.3) * 30; g.lineTo(x, y); } g.stroke(); } },
    };
  },
  // floor tiles: 3x3 soft glazed squares with rounded corners, thin pale grout and a gentle per-tile tone
  tile(n) {
    const big = fbm(21, 3, 3), r = rng(4), tone = Array.from({ length: 9 }, () => (r() - 0.5) * 7);
    // signed distance to the edge of a rounded square tile (0 at the grout line, 0.5 in the middle)
    const edge = (u, v) => { const fu = (u * 3) % 1, fv = (v * 3) % 1; const dx = Math.max(0, 0.11 - Math.min(fu, 1 - fu)), dy = Math.max(0, 0.11 - Math.min(fv, 1 - fv)); return Math.min(fu, 1 - fu, fv, 1 - fv) - (dx && dy ? Math.hypot(dx, dy) - Math.min(dx, dy) : 0); };
    const grout = (u, v) => { const e = edge(u, v); return e < 0.012 ? 0 : e < 0.04 ? ((e - 0.012) / 0.028) ** 0.7 : 1; };
    return {
      color: (u, v) => { const t = tone[((v * 3) | 0) * 3 + ((u * 3) | 0)], gr = grout(u, v); const k = (234 + t + (big(u, v) - 0.5) * 6) * (0.86 + 0.14 * gr); return [k, k, k]; },
      height: (u, v) => 0.35 + 0.5 * grout(u, v), rough: (u, v) => (grout(u, v) < 1 ? 235 : 175 + (big(u, v) - 0.5) * 20),
    };
  },
  // wood planks: long boards, grain lines, seams
  planks(n) {
    const grain = fbm(33, 4, 4), fine = fbm(34, 64, 2), r = rng(8), tone = Array.from({ length: 8 }, () => (r() - 0.5) * 30), off = Array.from({ length: 8 }, () => r());
    return {
      color: (u, v) => {
        const row = (v * 8) | 0, fv = (v * 8) % 1, fu = (u + off[row]) % 1;
        const seam = Math.min(fv, 1 - fv) < 0.03 || Math.min(fu, 1 - fu) < 0.004 ? 0.55 : 1;
        const g = Math.sin((fv * 6 + grain(fu * 0.25, v) * 9) * Math.PI) * 0.5 + 0.5;
        const k = (205 + tone[row] + g * 28 + (fine(u, v) - 0.5) * 18) * seam;
        return [k, k * 0.97, k * 0.93];
      },
      height: (u, v) => { const fv = (v * 8) % 1; return Math.min(fv, 1 - fv) < 0.03 ? 0.1 : 0.6 + (fine(u, v) - 0.5) * 0.3; },
      rough: (u, v) => 150 + (fine(u, v) - 0.5) * 60,
    };
  },
  // painted cinder block walls
  block(n) {
    const grit = fbm(44, 48, 3), blot = fbm(45, 4, 3);
    const mortar = (u, v) => { const row = (v * 8) | 0, fu = (u * 4 + (row % 2) * 0.5) % 1, fv = (v * 8) % 1; const e = Math.min(fu * 2, (1 - fu) * 2, fv, 1 - fv); return e < 0.05 ? 0 : Math.min(1, (e - 0.05) / 0.05); };
    return {
      color: (u, v) => { const m = mortar(u, v); const k = (232 + (blot(u, v) - 0.5) * 22 + (grit(u, v) - 0.5) * 22) * (0.8 + 0.2 * m); return [k, k, k]; },
      height: (u, v) => 0.2 + 0.6 * mortar(u, v) + (grit(u, v) - 0.5) * 0.25, rough: () => 215,
    };
  },
  // smooth painted plaster: near flat, only a very faint large-scale trowel tone (no visible noise from the camera)
  plaster(n) {
    const big = fbm(47, 2, 2);
    return {
      color: (u, v) => { const k = 238 + (big(u, v) - 0.5) * 6; return [k, k, k - 1]; },
      height: (u, v) => 0.5 + (big(u, v) - 0.5) * 0.06, rough: (u, v) => 215 + (big(u, v) - 0.5) * 10,
    };
  },
  // brushed metal (trim, posts, pipes): near flat and isotropic, so it never streaks on a stretched face
  brushed(n) {
    const big = fbm(51, 2, 2);
    return {
      color: (u, v) => { const k = 232 + (big(u, v) - 0.5) * 8; return [k, k, k]; },
      height: () => 0.5, rough: (u, v) => 190 + (big(u, v) - 0.5) * 16,
    };
  },
  // satin paint (furniture bodies, cabinets, wall caps): flat colour, matte, a whisper of large tone
  satin(n) {
    const big = fbm(55, 2, 2);
    return {
      color: (u, v) => { const k = 236 + (big(u, v) - 0.5) * 5; return [k, k, k]; },
      height: () => 0.5, rough: (u, v) => 232 + (big(u, v) - 0.5) * 10,
    };
  },
  // asphalt: dark speckled aggregate
  asphalt(n) {
    const big = fbm(61, 6, 4), grit = fbm(62, 128, 1);
    return {
      color: (u, v) => { const g = grit(u, v); const k = 200 + (big(u, v) - 0.5) * 50 + (g > 0.72 ? 40 : g < 0.25 ? -35 : 0); return [k, k, k]; },
      height: (u, v) => grit(u, v), rough: () => 230,
    };
  },
  // woven fabric (seats, hats, vests)
  fabric(n) {
    const fine = fbm(71, 32, 2);
    return {
      color: (u, v, x, y) => { const w = ((x >> 1) + (y >> 1)) % 2 ? 0.94 : 1; const k = (236 + (fine(u, v) - 0.5) * 20) * w; return [k, k, k]; },
      height: (u, v, x, y) => (((x >> 1) + (y >> 1)) % 2 ? 0.35 : 0.75), rough: () => 240,
    };
  },
  // knit stitches for beanies
  knit(n) {
    return {
      color: (u, v) => { const fu = (u * 32) % 1, fv = (v * 24) % 1; const s = Math.abs(fu - 0.5) * 2; const vv = Math.abs(((fv + s * 0.5) % 1) - 0.5) * 2; const k = 205 + vv * 45; return [k, k, k]; },
      height: (u, v) => { const fu = (u * 32) % 1, fv = (v * 24) % 1; const s = Math.abs(fu - 0.5) * 2; return Math.abs(((fv + s * 0.5) % 1) - 0.5) * 2; }, rough: () => 250,
    };
  },
};

// CC0 photo maps from ambientCG, prepared by cf-tools (see public/assets/tex/LICENSE.txt): a near-grey colour map
// (the material colour still sets the hue), and optional normal and roughness maps squeezed into a matte range.
const ASSET_MAPS = { wood: 'cr', plaster: 'n', fabric: 'cnr' };
const assetCache = new Map();
let loader = null;
export function assetMaps(name, rx, ry = rx) {
  const key = `${name}@${rx}x${ry}`;
  if (assetCache.has(key)) return assetCache.get(key);
  loader = loader || new THREE.TextureLoader();
  const out = {}, has = ASSET_MAPS[name] || '';
  const one = (suffix, srgb) => {
    const t = loader.load(`assets/tex/${name}_${suffix}.webp`);
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(rx, ry);
    t.anisotropy = 8;
    return t;
  };
  if (has.includes('c')) out.map = one('c', true);
  if (has.includes('n')) out.normalMap = one('n', false);
  if (has.includes('r')) out.roughnessMap = one('r', false);
  assetCache.set(key, out);
  return out;
}

const cache = new Map();
// surface('concrete') -> { map, bumpMap, roughnessMap } THREE textures (shared; clone() them to change repeat)
export function surface(kind, size = 512) {
  const key = kind + size;
  if (cache.has(key)) return cache.get(key);
  const s = SURFACES[kind](size);
  const cc = canvas(size), hc = canvas(size), rc = canvas(size);
  const g = paintPixels(cc, (u, v, x, y) => s.color(u, v, x, y).map(clamp));
  if (s.extra) s.extra(g, size);
  paintPixels(hc, (u, v, x, y) => { const k = clamp(s.height(u, v, x, y) * 255); return [k, k, k]; });
  paintPixels(rc, (u, v, x, y) => { const k = clamp(s.rough(u, v, x, y)); return [k, k, k]; });
  const out = { map: tex(cc, true), bumpMap: tex(hc, false), roughnessMap: tex(rc, false) };
  cache.set(key, out);
  return out;
}

// Same textures with a different repeat (textures share the canvas, so this is cheap).
export function surfaceRepeat(kind, rx, ry = rx) {
  const key = `${kind}@${rx.toFixed(2)}x${ry.toFixed(2)}`;
  if (cache.has(key)) return cache.get(key);
  const base = surface(kind);
  const out = {};
  for (const [k, t] of Object.entries(base)) { const c = t.clone(); c.repeat.set(rx, ry); c.needsUpdate = true; out[k] = c; }
  cache.set(key, out);
  return out;
}

// Axolotl skin: body color with soft mottling, freckles and darker spots on the wild-type morphs. Wraps a sphere.
const skinCache = new Map();
export function skinTexture(body, opts = {}) {
  const key = body + (opts.spots || 0);
  if (skinCache.has(key)) return skinCache.get(key);
  const n = 512, c = canvas(n), g = c.getContext('2d');
  const col = new THREE.Color(body);
  const mott = fbm(81 + (opts.spots | 0), 6, 4), fine = fbm(82, 96, 1);
  const base = [col.r * 255, col.g * 255, col.b * 255].map((v) => Math.pow(v / 255, 1 / 1) * 255);
  paintPixels(c, (u, v) => {
    const m = (mott(u, v) - 0.5) * 22 + (fine(u, v) - 0.5) * 8;
    const top = (0.5 - v) * 14; // a touch darker on the back, lighter underneath
    return base.map((b) => clamp(b + m - top));
  });
  const r = rng(90 + (opts.spots | 0));
  const dark = `rgba(${(col.r * 120) | 0},${(col.g * 110) | 0},${(col.b * 110) | 0},`;
  const count = opts.spots ? 220 : 70;
  for (let i = 0; i < count; i++) {
    const x = r() * n, y = n * (0.08 + r() * 0.62), s = (opts.spots ? 2 + r() * 7 : 1 + r() * 2.2);
    g.fillStyle = dark + (opts.spots ? 0.25 + r() * 0.35 : 0.18 + r() * 0.18) + ')';
    g.beginPath(); g.ellipse(x, y, s * 1.3, s, r() * 3, 0, 7); g.fill();
  }
  // a few light iridophore flecks
  for (let i = 0; i < 60; i++) { g.fillStyle = `rgba(255,255,255,${0.12 + r() * 0.2})`; g.beginPath(); g.arc(r() * n, n * (0.1 + r() * 0.6), 0.8 + r() * 1.4, 0, 7); g.fill(); }
  const t = tex(c, true);
  skinCache.set(key, t);
  return t;
}

// Fine pore bump shared by all skins.
let poreTex = null;
export function poreBump() {
  if (poreTex) return poreTex;
  const n = 256, c = canvas(n), f = fbm(91, 64, 2), f2 = fbm(92, 16, 2);
  paintPixels(c, (u, v) => { const k = clamp((f(u, v) * 0.7 + f2(u, v) * 0.3) * 255); return [k, k, k]; });
  poreTex = tex(c, false);
  return poreTex;
}

// Reflective stripe vest texture (accent color with a silver band).
const vestCache = new Map();
export function vestTexture(color) {
  if (vestCache.has(color)) return vestCache.get(color);
  const n = 256, c = canvas(n), g = c.getContext('2d');
  const fab = fbm(93, 32, 2);
  const col = new THREE.Color(color);
  paintPixels(c, (u, v, x, y) => { const w = ((x >> 1) + (y >> 1)) % 2 ? 0.93 : 1; const k = (0.86 + (fab(u, v) - 0.5) * 0.12) * w; return [col.r * 255 * k, col.g * 255 * k, col.b * 255 * k].map(clamp); });
  g.fillStyle = '#dfe4ee'; g.fillRect(0, n * 0.52, n, n * 0.09);
  g.fillStyle = 'rgba(255,255,255,0.5)'; g.fillRect(0, n * 0.54, n, n * 0.015);
  const t = tex(c, true);
  vestCache.set(color, t);
  return t;
}
