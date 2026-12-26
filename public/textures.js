// Procedural surface textures (no image files): tileable noise painted into canvases. Color maps are near-white
// grayscale so a material's color still sets the hue (themes just recolor), plus bump and roughness maps for depth.

import * as THREE from './vendor/three.module.js';

function rng(seed) {
  return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

const GRID = 512; // the widest picture painted here
// Tileable value noise with fractal octaves. Returns f(x, y) in [0, 1] for x, y in [0, 1).
function fbm(seed, base = 8, octaves = 4) {
  const layers = [];
  for (let o = 0; o < octaves; o++) {
    const n = base << o, r = rng(seed + o * 101), g = new Float32Array(n * n);
    for (let i = 0; i < g.length; i++) g[i] = r();
    layers.push({ n, g, amp: Math.pow(0.5, o) });
  }
  const total = layers.reduce((a, l) => a + l.amp, 0), count = layers.length;
  // Called a million times while the floor is built. Nearly every caller walks a picture row by row on whole pixels, so a
  // row is worked out in one go (the steps across it once for all rows); any other point is worked out by itself below.
  let cols = null, row = null, rowY = -1;
  const fillRow = (y) => {
    if (!cols) {
      row = new Float64Array(GRID);
      cols = layers.map(({ n }) => {
        const xa = new Uint16Array(GRID), xb = new Uint16Array(GRID), tx = new Float64Array(GRID);
        for (let i = 0; i < GRID; i++) { const fx = (i / GRID) * n, x0 = fx | 0, ux = fx - x0; tx[i] = ux * ux * (3 - 2 * ux); xa[i] = x0 % n; xb[i] = (x0 + 1) % n; }
        return { xa, xb, tx };
      });
    }
    row.fill(0); rowY = y;
    for (let o = 0; o < count; o++) {
      const { n, g, amp } = layers[o], { xa, xb, tx } = cols[o], fy = y * n, y0 = fy | 0, uy = fy - y0, ty = uy * uy * (3 - 2 * uy), ya = (y0 % n) * n, yb = ((y0 + 1) % n) * n;
      for (let i = 0; i < GRID; i++) {
        const a = g[ya + xa[i]], b = g[ya + xb[i]], c = g[yb + xa[i]], d = g[yb + xb[i]], t = tx[i];
        row[i] += amp * (a + (b - a) * t + (c - a) * ty + (a - b - c + d) * t * ty);
      }
    }
    for (let i = 0; i < GRID; i++) row[i] /= total;
  };
  return (x, y) => {
    const i = x * GRID;
    if (i === (i | 0) && i >= 0 && i < GRID) { if (y !== rowY) fillRow(y); return row[i]; }
    let v = 0;
    for (let o = 0; o < count; o++) {
      const l = layers[o], n = l.n, g = l.g;
      const fx = x * n, fy = y * n, x0 = fx | 0, y0 = fy | 0, ux = fx - x0, uy = fy - y0;
      const tx = ux * ux * (3 - 2 * ux), ty = uy * uy * (3 - 2 * uy);
      const xa = x0 % n, xb = (x0 + 1) % n, ya = (y0 % n) * n, yb = ((y0 + 1) % n) * n;
      const a = g[ya + xa], b = g[ya + xb], c = g[yb + xa], d = g[yb + xb];
      v += l.amp * (a + (b - a) * tx + (c - a) * ty + (a - b - c + d) * tx * ty);
    }
    return v / total;
  };
}

function canvas(size) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  return c;
}
// Fill a canvas pixel by pixel from f(u, v) -> [r, g, b] or one grey (image data clamps to 0..255 by itself).
function paintPixels(c, f) {
  const g = c.getContext('2d'), n = c.width, img = g.createImageData(n, n), d = img.data;
  for (let y = 0, i = 0; y < n; y++) for (let x = 0; x < n; x++, i += 4) {
    const p = f(x / n, y / n, x, y);
    if (typeof p === 'number') d[i] = d[i + 1] = d[i + 2] = p; else { d[i] = p[0]; d[i + 1] = p[1]; d[i + 2] = p[2]; }
    d[i + 3] = 255;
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
  // poured concrete with a soft epoxy finish: broad gentle clouds and a whisper of grit (no cracks or lines, which
  // read as streaks once the texture is stretched over a long aisle)
  concrete(n) {
    const big = fbm(3, 3, 4), grit = fbm(9, 64, 1);
    const h = (u, v) => 0.7 * big(u, v) + 0.3 * grit(u, v);
    return {
      color: (u, v) => { const k = 228 + (big(u, v) - 0.5) * 16 + (grit(u, v) - 0.5) * 5; return [k, k, k - 1]; },
      height: (u, v) => 0.5 + (h(u, v) - 0.5) * 0.25, rough: (u, v) => 200 + (big(u, v) - 0.5) * 26,
    };
  },
  // floor tiles: 4x4 square glazed tiles, hairline pale grout of even width (square corners, so the joints never
  // swell into a '+' motif) and a whisper of per-tile tone. Grout sits a touch lower in the bump.
  tile(n) {
    const big = fbm(21, 2, 2), r = rng(4), tone = Array.from({ length: 16 }, () => (r() - 0.5) * 4);
    const line = 1.4 / n; // half width of the grout line in uv (about 3 px at 512)
    const grout = (u, v) => { const fu = (u * 4) % 1, fv = (v * 4) % 1; const e = Math.min(fu, 1 - fu, fv, 1 - fv) / 4; return e < line ? 0 : e < line * 2.2 ? (e - line) / (line * 1.2) : 1; };
    return {
      color: (u, v) => { const t = tone[((v * 4) | 0) * 4 + ((u * 4) | 0)], gr = grout(u, v); const k = (236 + t + (big(u, v) - 0.5) * 4) * (0.94 + 0.06 * gr); return [k, k, k]; },
      height: (u, v) => 0.45 + 0.1 * grout(u, v), rough: (u, v) => (grout(u, v) < 1 ? 230 : 185 + (big(u, v) - 0.5) * 12),
    };
  },
  // fine wood (furniture tops, benches, boards): straight close grain and narrow strips (16 per texture, about 7 cm at
  // 0.9 repeats a meter) with only a faint seam, so nothing reads as floor planks on a desk.
  planks(n) {
    const grain = fbm(33, 4, 3), fine = fbm(34, 96, 1), r = rng(8), tone = Array.from({ length: 16 }, () => (r() - 0.5) * 12), off = Array.from({ length: 16 }, () => r());
    return {
      color: (u, v) => {
        const row = (v * 16) | 0, fv = (v * 16) % 1, fu = (u + off[row]) % 1;
        const seam = Math.min(fv, 1 - fv) < 0.025 ? 0.9 : 1;
        const g = Math.sin((fv * 3 + grain(fu * 0.5, v) * 5 + v * 40) * Math.PI) * 0.5 + 0.5;
        const k = (214 + tone[row] + g * 14 + (fine(u, v) - 0.5) * 10) * seam;
        return [k, k * 0.975, k * 0.945];
      },
      height: (u, v) => { const fv = (v * 16) % 1; return Math.min(fv, 1 - fv) < 0.025 ? 0.4 : 0.55 + (fine(u, v) - 0.5) * 0.1; },
      rough: (u, v) => 170 + (fine(u, v) - 0.5) * 30,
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
// Round 3 (WS3): herringbone (office), terrazzo (lobby), tile (large-format, thin soft grout), concrete (soft epoxy
// pour) and woodfine (furniture tops: straight fine grain, no planks). 'woodFine' is an alias of 'woodfine'.
const ASSET_MAPS = { wood: 'cr', plaster: 'n', fabric: 'cnr', herringbone: 'cnr', terrazzo: 'cnr', tile: 'cnr', concrete: 'cnr', woodfine: 'cnr' };
const ASSET_ALIAS = { woodFine: 'woodfine' };
// Texture detail per quality tier (visual round 9). From the default floor camera a texel of these maps is a few
// millimetres on a 0.25 m tile, so the normal maps (and on Low the roughness maps too) cost bandwidth and shader time
// without a visible difference: 'high' keeps every map, 'balanced' drops the normal maps, 'low' keeps colour only.
// setTextureDetail(level) applies to maps asked for after the call (call it before the floor is built; switching
// back to 'high' hands out the full maps again, cached separately). Default 'high', so nothing changes unless called.
const DETAIL_DROP = { high: '', balanced: 'n', low: 'nr' };
// Polish round 3 (WS4): on 'balanced' the roughness maps become flat too: a 1 x 1 texture holding the map's mean
// value (worked out once its image arrives), so a material keeps the same average roughness while the floors (the
// biggest area on screen) skip a full size anisotropic fetch per pixel. 'low' still drops them outright.
const DETAIL_FLAT = { high: '', balanced: 'r', low: '' };
let detail = 'high';
export function setTextureDetail(level) { if (DETAIL_DROP[level] != null) detail = level; return detail; }
export function textureDetail() { return detail; }
const assetCache = new Map();
const pendingClones = new Map(); // loading texture -> clones made before its image arrived (floorMaps)
let loader = null;
export function assetMaps(name, rx, ry = rx) {
  name = ASSET_ALIAS[name] || name;
  const drop = DETAIL_DROP[detail];
  const key = `${name}@${rx}x${ry}:${detail}`;
  if (assetCache.has(key)) return assetCache.get(key);
  loader = loader || new THREE.TextureLoader();
  const out = {}, has = (ASSET_MAPS[name] || '').replace(new RegExp(`[${drop || ' '}]`, 'g'), '');
  const one = (suffix, srgb) => {
    const t = loader.load(`assets/tex/${name}_${suffix}.webp`, (tt) => { for (const c of pendingClones.get(tt) || []) c.needsUpdate = true; pendingClones.delete(tt); });
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(rx, ry);
    t.anisotropy = 8;
    return t;
  };
  if (has.includes('c')) out.map = one('c', true);
  if (has.includes('n')) out.normalMap = one('n', false);
  if (has.includes('r')) out.roughnessMap = (DETAIL_FLAT[detail] || '').includes('r') ? flatMap(`assets/tex/${name}_r.webp`, rx, ry) : one('r', false);
  assetCache.set(key, out);
  return out;
}

// A 1 x 1 stand-in for a data map (balanced tier): white until the image loads, then its mean grey. t.userData.flat
// lists every texture sharing its source (floorMaps adds its copies), so all of them upload the new value.
function flatMap(url, rx, ry) {
  const t = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(rx, ry);
  t.needsUpdate = true;
  t.userData.flat = [t];
  loader.load(url, (img) => {
    const im = img.image, n = Math.min(256, im.width || 256), c = canvas(n), g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(im, 0, 0, n, n);
    const d = g.getImageData(0, 0, n, n).data;
    let s = 0;
    for (let i = 1; i < d.length; i += 4) s += d[i]; // roughness reads the green channel
    const v = Math.round(s / (d.length / 4));
    t.image.data.set([v, v, v, 255]);
    for (const x of t.userData.flat) x.needsUpdate = true;
    img.dispose();
  });
  return t;
}

// Room floors at their real size: floorMaps(kind, wMeters, hMeters, { unitUV }) -> { map, roughnessMap, normalMap,
// normalScale } for kind 'wood' | 'herringbone' | 'terrazzo' | 'tile' | 'concrete'.
// UVs: by default the floor's UVs are in meters, centred on the room (what slabGeo()/ExtrudeGeometry gives in
// scene3d.js), so the repeat is per meter and w/h only snap the pattern: a whole number of tiles (or a centred
// herringbone column) meets each wall. With { unitUV: true } the UVs run 0..1 over the room and the repeat is scaled
// by the room size instead. Textures are cached per kind and size; every room shares the same images.
// Meters of floor one texture covers (character scale: a crew member is 0.55 m tall, so a tile is about 0.25 m).
const FLOOR = {
  wood: { asset: 'wood', span: 1 / 0.9, cells: 8, normal: 0 },
  herringbone: { asset: 'herringbone', span: 1.3, cells: 4, normal: 0.45 },
  terrazzo: { asset: 'terrazzo', span: 1.1, cells: 1, normal: 0.35 },
  tile: { asset: 'tile', span: 2.0, cells: 8, normal: 0.5 },
  concrete: { asset: 'concrete', span: 2.6, cells: 1, normal: 0.4 },
};
const floorCache = new Map();
export function floorMaps(kind, w = 4, h = 3, o = {}) {
  const F = FLOOR[kind] || FLOOR.concrete;
  const key = `${kind}:${w.toFixed(2)}x${h.toFixed(2)}${o.unitUV ? 'u' : 'm'}:${detail}`;
  if (floorCache.has(key)) return floorCache.get(key);
  const base = assetMaps(F.asset, 1);
  const rep = 1 / F.span, cell = 1 / F.cells;
  // offset so a grout line (or a plank / column edge) lands on the room's west and north edges
  const snap = (len) => { const a = (len / 2) * rep; return ((a % cell) + cell) % cell; };
  const out = {};
  for (const [k, t] of Object.entries(base)) {
    if (!t || !t.isTexture) continue;
    // a new texture on the same image source (not clone(): that marks it for upload before the image exists);
    // it is marked now if the image is in, else when the load lands
    const c = t.isDataTexture ? new THREE.DataTexture() : new THREE.Texture();
    c.source = t.source;
    c.colorSpace = t.colorSpace; c.wrapS = c.wrapT = THREE.RepeatWrapping; c.anisotropy = t.anisotropy;
    if (t.image && t.image.width) c.needsUpdate = true; else { if (!pendingClones.has(t)) pendingClones.set(t, []); pendingClones.get(t).push(c); }
    if (t.userData.flat) t.userData.flat.push(c); // a flat stand-in (balanced): follow its mean when it lands
    if (o.unitUV) { c.repeat.set(w * rep, h * rep); c.offset.set(0, 0); } else { c.repeat.set(rep, rep); c.offset.set(snap(w), snap(h)); }
    out[k] = c;
  }
  if (out.normalMap) out.normalScale = new THREE.Vector2(F.normal, F.normal);
  floorCache.set(key, out);
  return out;
}

const cache = new Map();
// The mean of each surface's roughness, so that Balanced needs no painted roughness canvas (test/textures.test.js
// works them out again from the painters above).
export const ROUGH_MEAN = { concrete: 199, tile: 189, planks: 170, block: 215, plaster: 214, brushed: 187, satin: 233, asphalt: 230, fabric: 240, knit: 250 };
export const roughOf = (kind, size = 512) => SURFACES[kind](size).rough;
// An object whose textures are made at their first use: painting one takes 30 to 200 ms, and most materials read one or
// two of the three.
function lazy(makers) {
  const out = {};
  for (const [k, make] of Object.entries(makers)) { let t; Object.defineProperty(out, k, { enumerable: true, get: () => t || (t = make()) }); }
  return out;
}
// surface('concrete') -> { map, bumpMap, roughnessMap } THREE textures (shared; clone() them to change repeat)
export function surface(kind, size = 512) {
  const flat = (DETAIL_FLAT[detail] || '').includes('r'); // balanced: the roughness map as its mean (see DETAIL_FLAT)
  const key = kind + size + (flat ? 'f' : '');
  if (cache.has(key)) return cache.get(key);
  let painter = null;
  const s = () => painter || (painter = SURFACES[kind](size));
  const paint = (f, srgb) => { const c = canvas(size); paintPixels(c, f); return tex(c, srgb); };
  const out = lazy({
    map: () => paint(s().color, true),
    bumpMap: () => { const h = s().height; return paint((u, v, x, y) => h(u, v, x, y) * 255, false); },
    roughnessMap: () => (flat ? greyTex(ROUGH_MEAN[kind]) : paint(s().rough, false)),
  });
  cache.set(key, out);
  return out;
}

// A 1 x 1 repeat-wrapped texture holding one grey.
function greyTex(v) {
  const t = new THREE.DataTexture(new Uint8Array([v, v, v, 255]), 1, 1);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.needsUpdate = true;
  return t;
}

// Same textures with a different repeat (textures share the canvas, so this is cheap).
export function surfaceRepeat(kind, rx, ry = rx) {
  const key = `${kind}@${rx.toFixed(2)}x${ry.toFixed(2)}${(DETAIL_FLAT[detail] || '').includes('r') ? 'f' : ''}`;
  if (cache.has(key)) return cache.get(key);
  const base = surface(kind);
  const copy = (k) => () => { const c = base[k].clone(); c.repeat.set(rx, ry); c.needsUpdate = true; return c; };
  const out = lazy({ map: copy('map'), bumpMap: copy('bumpMap'), roughnessMap: copy('roughnessMap') });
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
