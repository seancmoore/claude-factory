'use strict';
// Visual round 12: the world outside the outer walls. Built in node on a stub canvas (nothing is drawn) and checked for
// what the kept picture (movers are flagged), the lid and the horizon rely on.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const PUB = path.join(__dirname, '..', 'public');
const mod = (f) => import(pathToFileURL(path.join(PUB, f)).href);
const read = (f) => fs.readFileSync(path.join(PUB, f), 'utf8');

function stubDom() {
  const ctx = (c) => new Proxy({}, {
    get(t, k) {
      if (k in t) return t[k];
      if (k === 'getImageData' || k === 'createImageData') return (x, y, w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) });
      if (k === 'createLinearGradient' || k === 'createRadialGradient') return () => ({ addColorStop(o, col) { assert.ok(o >= 0 && o <= 1); assert.doesNotMatch(String(col), /NaN|undefined/); } });
      if (k === 'measureText') return () => ({ width: 10 });
      if (k === 'canvas') return c;
      return () => {};
    },
    set(t, k, v) { t[k] = v; return true; },
  });
  globalThis.document = { createElement() { const c = { width: 1, height: 1, style: {} }; c.getContext = () => (c.ctx || (c.ctx = ctx(c))); return c; } };
  globalThis.Path2D = class { moveTo() {} lineTo() {} closePath() {} arc() {} rect() {} };
}
const DIMS = { w: 18.7, d: 11.3, dock: [-1, 1], door: [-0.6, 0.6], truckX: 9.6, truckZ: 0 };

test('the night ground ends in the colour the painted night sky starts with', () => {
  const foot = /FOOT = \{ night: '(#[0-9a-f]{6})'/.exec(read('city.js'))[1], sky = /night: \{[\s\S]*?sky: \[\['(#[0-9a-f]{6})', 0\]/.exec(read('skyline.js'))[1];
  assert.equal(foot, sky);
});

test('every factory: a billboard on the north edge, clear of its own roof, that leaves with the lid', async () => {
  stubDom();
  const THREE = await mod('vendor/three.module.js'), { Shell } = await mod('shell.js');
  for (const [x, z] of [[-11.5, 0], [11.5, -7.8], [11.5, 7.8]]) {
    const parent = new THREE.Group(), s = new Shell(parent, x, z, DIMS), P = s.sign.geometry.attributes.position.array;
    let lo = Infinity, zMax = -Infinity, w0 = Infinity, w1 = -Infinity;
    for (let i = 0; i < P.length; i += 3) { if (P[i + 1] < s.g.rt + 0.1) continue; w0 = Math.min(w0, P[i]); w1 = Math.max(w1, P[i]); lo = Math.min(lo, P[i + 1]); zMax = Math.max(zMax, P[i + 2]); }
    assert.ok(w1 - w0 > 8, 'wide enough to read from the block camera');
    assert.ok(zMax < -DIMS.d / 2 + 1.6 && lo > s.g.rt + 0.6, `${zMax} ${lo}`);
    assert.ok(w0 > -DIMS.w / 2 && w1 < DIMS.w / 2);
    s.update(1, 0, 0, true);
    assert.equal(s.signMat.opacity, 1);
    s.update(2, 0.99, 0, true);
    assert.ok(s.signMat.opacity < 0.05, 'gone with the lid');
    s.update(3, 0, 0, true);
    // wall glass and roof glass share one buffer, no triangle twice, none lost
    const a = s.windows.geometry.drawRange, b = s.glass.geometry.drawRange;
    assert.equal(a.start, 0); assert.equal(a.count, b.start); assert.equal(b.start + b.count, s.g.winVerts);
    assert.equal(s.windows.geometry.attributes.color, s.glass.geometry.attributes.color);
    for (const n of [0, 3, 12]) for (const night of [true, false]) { s.setTheme(night); s.setActivity(n, n > 0); assert.ok(s.winCol.array.every(Number.isFinite)); }
    for (const g of [s.g.body, s.g.metal]) assert.ok(g.attributes.position.array.every(Number.isFinite) && g.attributes.aGlow.array.every(Number.isFinite));
  }
});

test('whatever moves by itself is flagged for the kept picture', async () => {
  stubDom();
  const THREE = await mod('vendor/three.module.js'), { Shell } = await mod('shell.js'), parent = new THREE.Group(), s = new Shell(parent, -11.5, 0, DIMS);
  for (const m of [s.windows, s.beacon, s.truck, Shell.fx.glow.mesh, Shell.fx.puff.mesh]) assert.equal(m.userData.live, true);
  assert.ok(!s.glass.userData.live && !s.body.userData.live && !s.sign.userData.live, 'the building itself stands still');
  const city = read('city.js');
  assert.match(city, /this\.waterMat\.userData\.live = true/);
  assert.match(city, /for \(const m of \[this\.cabBodies, this\.cabLights, this\.boats, this\.ferry, this\.decals, this\.walkers\.mesh\]\) m\.userData\.live = true/);
  assert.match(city, /for \(const m of this\.carMeshes\) m\.userData\.live = true/);
});
