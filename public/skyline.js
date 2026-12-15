// A painted New York style skyline that wraps around the whole scene (a theatre backdrop on the inside of a big
// cylinder). It carries the tall silhouettes, so the 3D city in front can stay low and never block the factory.

import * as THREE from './vendor/three.module.js';

function mulberry(seed) {
  return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

const PALETTES = {
  night: {
    sky: ['#03050d', '#0a1028', '#1d1d46', '#3d2f5e', '#7a4a6a'], stars: true, moon: '#fff3d6',
    far: '#2b2a52', mid: '#1c1c3c', near: '#11122a', lit: ['#ffd98a', '#ffe7b0', '#cfe2ff', '#ffc874'], litChance: [0.18, 0.32, 0.42], glow: 'rgba(255,170,120,0.22)',
  },
  day: {
    sky: ['#5f9fdc', '#86b9e8', '#b5d3ef', '#dbe7f0', '#efe6d8'], stars: false, moon: null,
    far: '#b9c5d8', mid: '#94a4c0', near: '#7583a2', lit: ['#eef4fb', '#fbe6c2', '#d6e4f4'], litChance: [0.05, 0.13, 0.18], glow: 'rgba(255,216,172,0.42)',
  },
};

function paint(theme) {
  const P = PALETTES[theme];
  const W = 4096, H = 1024, horizon = H * 0.86;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d');
  const sky = g.createLinearGradient(0, 0, 0, horizon);
  P.sky.forEach((s, i) => sky.addColorStop(i / (P.sky.length - 1), s));
  g.fillStyle = sky; g.fillRect(0, 0, W, H);
  const rnd = mulberry(theme === 'night' ? 11 : 12);
  if (P.stars) for (let i = 0; i < 700; i++) { g.fillStyle = `rgba(255,255,255,${0.2 + rnd() * 0.6})`; const s = rnd() < 0.08 ? 2 : 1; g.fillRect(rnd() * W, rnd() * H * 0.5, s, s); }
  if (P.moon) {
    const mx = W * 0.18, my = H * 0.2;
    const halo = g.createRadialGradient(mx, my, 10, mx, my, 120);
    halo.addColorStop(0, 'rgba(255,240,210,0.35)'); halo.addColorStop(1, 'rgba(255,240,210,0)');
    g.fillStyle = halo; g.fillRect(mx - 130, my - 130, 260, 260);
    g.fillStyle = P.moon; g.beginPath(); g.arc(mx, my, 34, 0, 7); g.fill();
  }
  if (theme === 'day') { // a few soft clouds
    for (let i = 0; i < 14; i++) { const x = rnd() * W, y = H * (0.12 + rnd() * 0.3), r = 40 + rnd() * 90; g.fillStyle = 'rgba(255,255,255,0.35)'; for (let k = 0; k < 5; k++) { g.beginPath(); g.ellipse(x + k * r * 0.5, y + Math.sin(k) * 10, r * 0.6, r * 0.28, 0, 0, 7); g.fill(); } }
  }
  // city glow along the horizon
  const glow = g.createLinearGradient(0, horizon - 260, 0, horizon);
  glow.addColorStop(0, 'rgba(0,0,0,0)'); glow.addColorStop(1, P.glow);
  g.fillStyle = glow; g.fillRect(0, horizon - 260, W, 260);

  const windows = (x, top, w, chance, scale = 1) => {
    if (chance <= 0) return;
    const cw = 7 * scale, rh = 11 * scale;
    for (let y = top + 8 * scale; y < horizon - 4; y += rh) {
      for (let wx = x + 4 * scale; wx < x + w - 5 * scale; wx += cw) {
        if (rnd() < chance) { g.fillStyle = P.lit[(rnd() * P.lit.length) | 0]; g.globalAlpha = 0.55 + rnd() * 0.45; g.fillRect(wx, y, 3 * scale, 5 * scale); }
      }
    }
    g.globalAlpha = 1;
  };
  const block = (x, w, h, color, chance, scale) => {
    const top = horizon - h;
    g.fillStyle = color; g.fillRect(x, top, w, h + 2);
    // rooftop details: setbacks, antennas, water towers
    const r = rnd();
    if (r < 0.25 && w > 50) { g.fillRect(x + w * 0.2, top - h * 0.12, w * 0.6, h * 0.12 + 1); }
    else if (r < 0.4) { g.fillRect(x + w * 0.5 - 1.5, top - 40 * scale, 3 * scale, 40 * scale); }
    else if (r < 0.55 && w > 30) { const tx = x + w * (0.25 + rnd() * 0.4); g.fillRect(tx, top - 16 * scale, 14 * scale, 12 * scale); g.beginPath(); g.moveTo(tx - 2, top - 16 * scale); g.lineTo(tx + 7 * scale, top - 24 * scale); g.lineTo(tx + 16 * scale, top - 16 * scale); g.fill(); }
    windows(x, top, w, chance, scale);
  };
  const layer = (color, minH, maxH, minW, maxW, chance, scale) => {
    let x = -20;
    while (x < W + 20) { const w = minW + rnd() * (maxW - minW); const h = minH + rnd() * (maxH - minH) * (rnd() < 0.15 ? 1.4 : 1); block(x, w, h, color, chance, scale); x += w + (rnd() < 0.2 ? rnd() * 18 : 0); }
  };
  layer(P.far, 90, 300, 40, 110, P.litChance[0], 0.8);

  // landmark-style silhouettes (original takes on the classic shapes)
  const deco = (cx, base, color, chance) => { // stepped art-deco tower with a mast
    const tiers = [[150, 330], [118, 80], [92, 60], [66, 48], [40, 36]];
    let y = horizon;
    g.fillStyle = color;
    for (const [w, h] of tiers) { g.fillRect(cx - w / 2, y - h, w, h + 1); windows(cx - w / 2, y - h, w, chance, 1); g.fillStyle = color; y -= h; }
    g.fillRect(cx - 9, y - 50, 18, 50); g.fillRect(cx - 3, y - 140, 6, 90);
    if (theme === 'night') { g.fillStyle = '#ff4d4d'; g.beginPath(); g.arc(cx, y - 142, 4, 0, 7); g.fill(); }
  };
  const crown = (cx, color, chance) => { // terraced steel crown with arches
    const w = 110, h = 420, top = horizon - h;
    g.fillStyle = color; g.fillRect(cx - w / 2, top, w, h); windows(cx - w / 2, top, w, chance, 1);
    let y = top, rw = w * 0.8;
    for (let i = 0; i < 5; i++) {
      g.fillStyle = color; g.beginPath(); g.moveTo(cx - rw / 2, y); g.quadraticCurveTo(cx, y - 52, cx + rw / 2, y); g.fill();
      if (theme === 'night') { g.strokeStyle = 'rgba(255,240,200,0.85)'; g.lineWidth = 2; g.beginPath(); g.moveTo(cx - rw / 2 + 6, y - 2); g.quadraticCurveTo(cx, y - 46, cx + rw / 2 - 6, y - 2); g.stroke(); }
      y -= 26; rw *= 0.76;
    }
    g.fillStyle = color; g.beginPath(); g.moveTo(cx - 5, y + 10); g.lineTo(cx, y - 90); g.lineTo(cx + 5, y + 10); g.fill();
  };
  const glassTower = (cx, color, chance) => { // tall tapered tower with a spire
    const h = 560, wb = 140, wt = 60, top = horizon - h;
    g.fillStyle = color; g.beginPath(); g.moveTo(cx - wb / 2, horizon); g.lineTo(cx - wt / 2, top); g.lineTo(cx + wt / 2, top); g.lineTo(cx + wb / 2, horizon); g.fill();
    g.strokeStyle = theme === 'night' ? 'rgba(160,190,255,0.25)' : 'rgba(255,255,255,0.25)'; g.lineWidth = 2;
    g.beginPath(); g.moveTo(cx, horizon); g.lineTo(cx, top); g.stroke();
    if (chance > 0) for (let i = 0; i < 160; i++) { const t = rnd(); const y = horizon - t * h; const half = (wb + (wt - wb) * t) / 2 - 6; g.fillStyle = P.lit[(rnd() * P.lit.length) | 0]; g.globalAlpha = 0.6; g.fillRect(cx - half + rnd() * half * 2, y, 3, 4); }
    g.globalAlpha = 1;
    g.fillStyle = color; g.fillRect(cx - 2, top - 150, 4, 150);
    if (theme === 'night') { g.fillStyle = '#ffffff'; g.beginPath(); g.arc(cx, top - 152, 3, 0, 7); g.fill(); }
  };
  // two copies of the panorama are stitched around the cylinder, so place landmarks once per half
  deco(W * 0.36, 0, P.mid, P.litChance[1]);
  crown(W * 0.47, P.mid, P.litChance[1]);
  glassTower(W * 0.16, P.mid, P.litChance[1]);
  deco(W * 0.83, 0, P.mid, P.litChance[1]);
  layer(P.mid, 110, 360, 50, 130, P.litChance[1], 1);
  layer(P.near, 60, 200, 60, 160, P.litChance[2], 1.1);
  // below the horizon: the base of the city, so no sky shows under the buildings
  g.fillStyle = P.near; g.fillRect(0, horizon, W, H - horizon);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

export class Skyline {
  constructor(scene, opts = {}) {
    this.radius = opts.radius || 52;
    this.height = opts.height || 34;
    this.textures = {};
    const geo = new THREE.CylinderGeometry(this.radius, this.radius, this.height, 96, 1, true);
    this.material = new THREE.MeshBasicMaterial({ side: THREE.BackSide, fog: false, depthWrite: false });
    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.position.y = this.height * 0.36 - 1.24; // horizon line (86% down the painting) sits just below street level
    this.mesh.renderOrder = -1;
    scene.add(this.mesh);
  }
  // Each painting is a 4096 px canvas. The one not on screen keeps only its canvas (so a toggle back costs an
  // upload, not a repaint); its GPU copy, about 22 MB of shared memory with mipmaps, is released.
  setTheme(name) {
    const old = this.material.map;
    if (!this.textures[name]) { const t = paint(name); t.repeat.set(2, 1); this.textures[name] = t; }
    const next = this.textures[name];
    if (old === next) return;
    if (old) old.dispose(); // three re-uploads it from its canvas if it is shown again
    next.needsUpdate = true;
    this.material.map = next;
    this.material.needsUpdate = true;
  }
}
