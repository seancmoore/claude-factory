// A painted far city that wraps around the whole scene (a theatre backdrop on the inside of a big cylinder): soft
// rounded silhouettes in a few cool layers, most windows dark, the lit ones in three warm tints and one cool. Its
// lower part melts into the haze colour (the scene fog colour, shared with city.js), so the 3D town in front
// dissolves into it with no seam and the world never ends in a hard line.

import * as THREE from './vendor/three.module.js';

function mulberry(seed) {
  return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// sky runs top -> horizon; far/mid/near are the silhouette layers (far is the palest, closest to the haze)
const PALETTES = {
  night: {
    sky: ['#120f24', '#17142d', '#1d1938', '#262147', '#3a2d55'], glow: 'rgba(255,176,128,0.16)', stars: 120, moon: '#f6ead2',
    far: '#2c2850', mid: '#25213f', near: '#1f1c35', lit: ['#ffc98a', '#ffd9a8', '#ffb877', '#b9c6ff'], litChance: [0.05, 0.08, 0.1],
  },
  day: {
    sky: ['#bccadb', '#c9d3e0', '#d7dee7', '#e4e8ee', '#efece6'], glow: 'rgba(255,226,190,0.35)', stars: 0, moon: null,
    far: '#c3ccd8', mid: '#b2bccb', near: '#a4afc0', lit: ['#fdf3e2', '#f7e7cd', '#e8eef7'], litChance: [0.02, 0.03, 0.04],
  },
};

function roundTop(g, x, top, w, h, r) {
  r = Math.min(r, w / 2, h);
  g.beginPath();
  g.moveTo(x, top + h); g.lineTo(x, top + r); g.quadraticCurveTo(x, top, x + r, top); g.lineTo(x + w - r, top); g.quadraticCurveTo(x + w, top, x + w, top + r); g.lineTo(x + w, top + h);
  g.closePath(); g.fill();
}

function paint(theme) {
  const P = PALETTES[theme];
  const W = 4096, H = 1024, horizon = H * 0.86;
  const c = document.createElement('canvas');
  c.width = W / 2; c.height = H / 2; // painted at half size: cheaper to sample, just as soft
  const g = c.getContext('2d');
  g.scale(0.5, 0.5);
  const sky = g.createLinearGradient(0, 0, 0, horizon);
  P.sky.forEach((s, i) => sky.addColorStop(i / (P.sky.length - 1), s));
  g.fillStyle = sky; g.fillRect(0, 0, W, H);
  const rnd = mulberry(theme === 'night' ? 11 : 12);
  for (let i = 0; i < P.stars; i++) { g.fillStyle = `rgba(255,246,230,${0.12 + rnd() * 0.3})`; g.beginPath(); g.arc(rnd() * W, rnd() * H * 0.45, rnd() < 0.1 ? 1.4 : 0.8, 0, 7); g.fill(); }
  if (P.moon) {
    const mx = W * 0.18, my = H * 0.22;
    const halo = g.createRadialGradient(mx, my, 8, mx, my, 150);
    halo.addColorStop(0, 'rgba(255,236,206,0.22)'); halo.addColorStop(1, 'rgba(255,236,206,0)');
    g.fillStyle = halo; g.fillRect(mx - 160, my - 160, 320, 320);
    g.fillStyle = P.moon; g.beginPath(); g.arc(mx, my, 26, 0, 7); g.fill();
  }
  if (theme === 'day') { // a few soft clouds
    g.filter = 'blur(6px)';
    for (let i = 0; i < 16; i++) { const x = rnd() * W, y = H * (0.12 + rnd() * 0.3), r = 50 + rnd() * 90; g.fillStyle = 'rgba(255,255,255,0.4)'; for (let k = 0; k < 5; k++) { g.beginPath(); g.ellipse(x + k * r * 0.5, y + Math.sin(k) * 10, r * 0.6, r * 0.26, 0, 0, 7); g.fill(); } }
    g.filter = 'none';
  }
  // warm city glow along the horizon
  const glow = g.createLinearGradient(0, horizon - 300, 0, horizon);
  glow.addColorStop(0, 'rgba(0,0,0,0)'); glow.addColorStop(1, P.glow);
  g.fillStyle = glow; g.fillRect(0, horizon - 300, W, 300);

  const windows = (x, top, w, chance, scale) => {
    if (chance <= 0) return;
    const cw = 9 * scale, rh = 13 * scale;
    for (let y = top + 10 * scale; y < horizon - 6; y += rh) {
      for (let wx = x + 6 * scale; wx < x + w - 7 * scale; wx += cw) {
        if (rnd() < chance) { g.fillStyle = P.lit[(rnd() * P.lit.length) | 0]; g.globalAlpha = 0.45 + rnd() * 0.4; g.fillRect(wx, y, 3.5 * scale, 5 * scale); }
      }
    }
    g.globalAlpha = 1;
  };
  const block = (x, w, h, color, chance, scale) => {
    const top = horizon - h;
    g.fillStyle = color;
    roundTop(g, x, top, w, h + 2, 10 * scale);
    // a few roof details: a soft setback, a little water tower, a slim mast
    const r = rnd();
    if (r < 0.22 && w > 60) roundTop(g, x + w * 0.22, top - h * 0.1, w * 0.56, h * 0.1 + 4, 8 * scale);
    else if (r < 0.32 && w > 34) { const tx = x + w * (0.25 + rnd() * 0.4); g.fillRect(tx + 2, top - 8 * scale, 2, 8 * scale); g.fillRect(tx + 11 * scale, top - 8 * scale, 2, 8 * scale); roundTop(g, tx, top - 20 * scale, 15 * scale, 13 * scale, 5 * scale); }
    else if (r < 0.38) g.fillRect(x + w * 0.5 - 1.5, top - 30 * scale, 3, 30 * scale);
    windows(x, top, w, chance, scale);
  };
  const layer = (color, minH, maxH, minW, maxW, chance, scale) => {
    let x = -20;
    while (x < W + 20) { const w = minW + rnd() * (maxW - minW); const h = minH + rnd() * (maxH - minH) * (rnd() < 0.12 ? 1.35 : 1); block(x, w, h, color, chance, scale); x += w + (rnd() < 0.3 ? 4 + rnd() * 22 : 0); }
  };
  layer(P.far, 80, 260, 50, 120, P.litChance[0], 0.8);
  // two gentle landmark silhouettes (original shapes): a stepped tower and a slim rounded spire
  const stepped = (cx, color, chance) => {
    let y = horizon;
    for (const [w, h] of [[150, 300], [116, 70], [86, 50], [56, 40]]) { g.fillStyle = color; roundTop(g, cx - w / 2, y - h, w, h + 2, 12); windows(cx - w / 2, y - h, w, chance, 1); y -= h; }
    g.fillStyle = color; g.fillRect(cx - 3, y - 90, 6, 90);
    if (theme === 'night') { g.fillStyle = 'rgba(255,120,110,0.8)'; g.beginPath(); g.arc(cx, y - 92, 3.5, 0, 7); g.fill(); }
  };
  const spire = (cx, color, chance) => {
    const h = 470, wb = 120, top = horizon - h;
    g.fillStyle = color; g.beginPath(); g.moveTo(cx - wb / 2, horizon); g.lineTo(cx - wb / 2, top + 90); g.quadraticCurveTo(cx - wb / 2, top, cx, top - 40); g.quadraticCurveTo(cx + wb / 2, top, cx + wb / 2, top + 90); g.lineTo(cx + wb / 2, horizon); g.fill();
    windows(cx - wb / 2 + 8, top + 80, wb - 16, chance, 1);
  };
  stepped(W * 0.36, P.mid, P.litChance[1]);
  spire(W * 0.16, P.mid, P.litChance[1]);
  stepped(W * 0.83, P.mid, P.litChance[1]);
  layer(P.mid, 90, 300, 60, 140, P.litChance[1], 1);
  layer(P.near, 50, 170, 70, 170, P.litChance[2], 1.1);
  g.fillStyle = P.near; g.fillRect(0, horizon, W, H - horizon);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.anisotropy = 2;
  return t;
}

export class Skyline {
  // opts.haze: a shared { value: THREE.Color } uniform (the scene fog colour); the backdrop melts into it at the bottom
  constructor(scene, opts = {}) {
    this.radius = opts.radius || 52;
    this.height = opts.height || 34;
    this.textures = {};
    this.haze = opts.haze || { value: new THREE.Color('#191630') };
    const geo = new THREE.CylinderGeometry(this.radius, this.radius, this.height, 96, 1, true);
    this.material = new THREE.MeshBasicMaterial({ side: THREE.BackSide, fog: false, depthWrite: false });
    this.material.onBeforeCompile = (sh) => {
      sh.uniforms.uHaze = this.haze;
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying float vSkyV;').replace('#include <uv_vertex>', '#include <uv_vertex>\nvSkyV = uv.y;');
      // horizon sits at v = 0.14: below it all haze, just above it the far city is half lost in it, fading up
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vSkyV;\nuniform vec3 uHaze;')
        .replace('#include <fog_fragment>', '#include <fog_fragment>\n  gl_FragColor.rgb = mix( gl_FragColor.rgb, uHaze, clamp( 1.0 - smoothstep( 0.13, 0.42, vSkyV ), 0.0, 1.0 ) * 0.92 );');
    };
    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.position.y = this.height * 0.36 - 1.24; // horizon line (86% down the painting) sits just below street level
    // drawn after the opaque town (depth test on, no depth write) so the GPU skips every pixel the city covers
    this.mesh.renderOrder = 50;
    scene.add(this.mesh);
  }
  setTheme(name) {
    if (!this.textures[name]) { const t = paint(name); t.repeat.set(2, 1); this.textures[name] = t; }
    this.material.map = this.textures[name];
    this.material.needsUpdate = true;
  }
}
