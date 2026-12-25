// The floor's baked light (visual round 12): one small picture of the whole building seen from above. RGB is the lamp
// light that reaches each spot (soft pools from roomlook.js, colour included, light falling out through the doors, wall
// lanterns washing the corridors), alpha is how open the spot is (dark along the walls, and the soft shadows the lamps
// throw behind the furniture). scene3d.js roomLit() reads it once per pixel in every material on the open floor, which
// replaced a loop over ten lamps: the light got detail and the shader got cheaper. Baked once, on the CPU (a
// tenth of a second or so), no shadow maps, and nothing here runs per frame.
//
// Encoding: 8 bits, colour stored as sqrt(value / BL_MAX). Alpha counts only near the floor (the shader fades it out with
// height), so the shadow behind a desk never darkens the desk or somebody standing there.

import { W, H, ROOMS, PROPS, doorOf } from './sim.js';
import { LOOK, LANTERNS, NOOKS, LANTERN_COLOR } from './roomlook.js';

export const BL_MAX = 2.5;
export const BL_PAD = 40; // floor px the picture reaches past the floor on every side
const STEP = 4; // floor px per texel
const SH = 7; // floor px per cell of the coarser shadow grid
const DOOR_HALF = 36;
const HALL = [0.12, 0.1, 0.13]; // the corridors where no lamp reaches
const JX = [-9, 8, 4, -6], JY = [-4, -8, 9, 7]; // a lamp is a hand wide

// how tall a piece of furniture is for its lamp shadow (m); anything not listed counts as 0.4
const TALL = {
  shelf: 1.25, 'dish pad': 0.45, console: 0.5, 'patch panel': 1.0, 'server racks': 1.05, 'engine block': 0.7, flywheel: 0.7, shelving: 0.7, pallet: 0.6,
  chute: 0.6, conveyor: 0.36, 'roller conveyor': 0.36, 'water heater': 0.75, 'parts rack': 0.72, "foreman's desk": 0.5, credenza: 0.45, whiteboard: 0.9,
  ladder: 0.2, 'coat rack': 0.1, 'time clock': 0.9, 'floor lamp': 0, mast: 0, stool: 0.25, "foreman's pouf": 0.3, 'inbox tray': 0.12, bench: 0.42, 'lab bench': 0.5,
};
const lin = (hex) => [1, 3, 5].map((i) => { const v = parseInt(hex.slice(i, i + 2), 16) / 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); });
const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const pool = (d2, r) => { const k = 1 + (d2 / (r * r)); return 1 / (k * k); };

// -> { data (Uint8Array RGBA), w, h }; row 0 is the north edge. Typed arrays and lights added one by one over the
// texels they reach: the first draft asked every texel for every lamp and took seconds.
export function bakeLight() {
  const w = Math.ceil((W + 2 * BL_PAD) / STEP), h = Math.ceil((H + 2 * BL_PAD) / STEP), N = w * h;
  const rgb = new Float32Array(N * 3), open = new Float32Array(N).fill(1), owner = new Int8Array(N).fill(-2); // -2 street, -1 corridor, else the room
  const keys = Object.keys(ROOMS), px = (i) => (i + 0.5) * STEP - BL_PAD;
  const lo = (x) => Math.max(0, Math.ceil((x + BL_PAD) / STEP - 0.5)), hi = (x, n) => Math.min(n - 1, Math.floor((x + BL_PAD) / STEP - 0.5));

  // who owns a texel, and how far it is from the nearest wall
  const dist = new Float32Array(N);
  for (let j = lo(-18); j <= hi(H + 18, h); j++) {
    const y = px(j), dy = Math.min(y + 11, H + 11 - y);
    for (let i = lo(-18); i <= hi(W + 18, w); i++) { const x = px(i); owner[j * w + i] = -1; dist[j * w + i] = Math.max(0, Math.min(dy, x + 11, W + 11 - x)); }
  }
  keys.forEach((key, n) => {
    const r = ROOMS[key], reach = 60;
    for (let j = lo(r.y - reach); j <= hi(r.y + r.h + reach, h); j++) {
      const y = px(j), dy = Math.max(r.y - y, y - r.y - r.h);
      for (let i = lo(r.x - reach); i <= hi(r.x + r.w + reach, w); i++) {
        const x = px(i), dx = Math.max(r.x - x, x - r.x - r.w), k = j * w + i;
        if (dx < 0 && dy < 0) { owner[k] = n; dist[k] = Math.max(0, Math.min(-dx, -dy) - 9); }
        else if (owner[k] === -1) dist[k] = Math.min(dist[k], dx > 0 && dy > 0 ? Math.sqrt(dx * dx + dy * dy) : Math.max(dx, dy));
      }
    }
  });
  const ambs = keys.map((k) => lin(LOOK[k].amb).map((v) => v * 0.18 + 0.035));
  for (let k = 0; k < N; k++) {
    const o = owner[k];
    if (o === -2) continue;
    const a = o < 0 ? HALL : ambs[o];
    rgb[k * 3] = a[0]; rgb[k * 3 + 1] = a[1]; rgb[k * 3 + 2] = a[2];
    open[k] = 1 - 0.5 * Math.exp(-dist[k] / 14);
  }
  // one pool of light on the texels of one owner; sx squeezes it sideways, off = where a wall stops it
  const splat = (own, x, y, c, i, r, reach, sx = 1, y0 = -1e9) => {
    const R2 = reach * reach, k2 = 1 / (r * r), fade = 1 / R2;
    for (let j = lo(Math.max(y - reach, y0)); j <= hi(y + reach, h); j++) {
      const dy = px(j) - y, dy2 = dy * dy;
      for (let q = lo(x - reach); q <= hi(x + reach, w); q++) {
        const k = j * w + q;
        if (owner[k] !== own) continue;
        const dx = px(q) - x, d2 = dx * dx * sx + dy2;
        if (d2 >= R2) continue;
        const a = 1 + d2 * k2, e = 1 - d2 * fade, v = (i * e) / (a * a);
        rgb[k * 3] += c[0] * v; rgb[k * 3 + 1] += c[1] * v; rgb[k * 3 + 2] += c[2] * v;
      }
    }
  };

  // ---- corridors: lanterns, the four alcoves, and light through the open doors (a wedge, soft at the sides)
  const lc = lin(LANTERN_COLOR);
  for (const [x, y] of LANTERNS) splat(-1, x, y + 12, lc, 2.3, 34, 190, 1.1, y - 6);
  for (const [x, y, c, i, r] of NOOKS) splat(-1, x, y, lin(c), i, r, 260);
  for (const key of keys) {
    const d = doorOf(key), r = ROOMS[key], s = d.y !== r.y ? 1 : -1, y0 = s > 0 ? r.y + r.h - 4 : r.y + 4, c = lin(LOOK[key].spill[0]), pow = LOOK[key].spill[1];
    for (let j = lo(s > 0 ? y0 : y0 - 190); j <= hi(s > 0 ? y0 + 190 : y0, h); j++) {
      const out = (px(j) - y0) * s, t = 70 / (70 + out), f = pow / (1 + (out / 78) ** 2) ** 1.5 * (1 - smooth(130, 190, out));
      for (let i = lo(d.x - 170); i <= hi(d.x + 170, w); i++) {
        const k = j * w + i;
        if (owner[k] !== -1) continue;
        const v = f * smooth(0, 7 + out * 0.1, DOOR_HALF + 3 - Math.abs(px(i) - d.x) * t);
        if (v > 0) { rgb[k * 3] += c[0] * v; rgb[k * 3 + 1] += c[1] * v; rgb[k * 3 + 2] += c[2] * v; }
      }
    }
  }

  // ---- rooms: the lamps, and their shadows on a coarse grid (from each cell a few rays to a lamp a hand wide)
  keys.forEach((key, n) => {
    const r = ROOMS[key], lamps = LOOK[key].lamps;
    for (const [x, y, c, i, rad] of lamps) splat(n, x, y, lin(c), i, rad, rad * 4.5);
    const boxes = PROPS.filter((p) => p.room === key && p.view !== '2d').map((p) => [p.x0, p.x1, p.y0, p.y1, TALL[p.name] ?? 0.4]).filter((b) => b[4] > 0.06);
    const B = new Float32Array(boxes.flat()), gw = Math.ceil(r.w / SH) + 1, gh = Math.ceil(r.h / SH) + 1, vis = new Float32Array(gw * gh);
    for (let gj = 0; gj < gh; gj++) for (let gi = 0; gi < gw; gi++) {
      const x = r.x + gi * SH, y = r.y + gj * SH;
      let sum = 1e-4, lit = 1e-4;
      for (let q = 0; q < lamps.length; q++) {
        const l = lamps[q], lx = l[0], ly = l[1], lh = l[5], e = l[3] * pool((x - lx) * (x - lx) + (y - ly) * (y - ly), l[4]);
        if (e < 0.05) continue;
        sum += e;
        let ok = 0;
        for (let m = 0; m < JX.length; m++) {
          const dx = lx + JX[m] - x || 1e-3, dy = ly + JY[m] - y || 1e-3;
          let blocked = false;
          for (let b = 0; b < B.length; b += 5) {
            const x0 = B[b], x1 = B[b + 1], y0 = B[b + 2], y1 = B[b + 3];
            if (lx > x0 && lx < x1 && ly > y0 && ly < y1) continue; // the lamp stands on this one
            // the ray climbs from the floor to the lamp: it is below the box's top only over its first part
            const ax = (x0 - x) / dx, bx = (x1 - x) / dx, ay = (y0 - y) / dy, by = (y1 - y) / dy;
            const t0 = Math.max(0, Math.min(ax, bx), Math.min(ay, by)), t1 = Math.min(1, B[b + 4] / lh, Math.max(ax, bx), Math.max(ay, by));
            if (t1 > t0) { blocked = true; break; }
          }
          if (!blocked) ok++;
        }
        lit += (e * ok) / JX.length;
      }
      vis[gj * gw + gi] = lit / sum;
    }
    for (let j = lo(r.y); j <= hi(r.y + r.h, h); j++) for (let i = lo(r.x); i <= hi(r.x + r.w, w); i++) {
      const fx = (px(i) - r.x) / SH, fy = (px(j) - r.y) / SH, a = Math.min(gw - 2, Math.floor(fx)), b = Math.min(gh - 2, Math.floor(fy)), u = fx - a, v = fy - b, o = b * gw + a;
      const s = (vis[o] * (1 - u) + vis[o + 1] * u) * (1 - v) + (vis[o + gw] * (1 - u) + vis[o + gw + 1] * u) * v;
      open[j * w + i] *= 0.36 + 0.64 * s;
    }
  });

  const data = new Uint8Array(N * 4);
  for (let n = 0; n < N; n++) {
    for (let c = 0; c < 3; c++) data[n * 4 + c] = Math.round(255 * Math.sqrt(Math.min(1, rgb[n * 3 + c] / BL_MAX)));
    data[n * 4 + 3] = Math.round(255 * open[n]);
  }
  return { data, w, h };
}
