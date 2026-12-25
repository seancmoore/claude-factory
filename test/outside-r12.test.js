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

test('the town by the block: a big wheel over the water that turns with upright cabins, a market in the park, both gone from the floor view', async () => {
  stubDom();
  const THREE = await mod('vendor/three.module.js'), { City } = await mod('city.js');
  const lots = [[-11.5, 0], [11.5, -7.8], [11.5, 7.8]].map(([x, z]) => ({ x0: x - 9.35, x1: x + 9.35, z0: z - 5.65, z1: z + 5.65, roadZ: z }));
  const parks = [-1, 1].map((s) => ({ x0: -20.85, x1: -2.15, z0: s < 0 ? -14.15 : 6.75, z1: s < 0 ? -6.75 : 14.15 })), scene = new THREE.Scene();
  scene.fog = new THREE.Fog('#262046', 30, 80);
  const c = new City(scene, { lots, truckReach: 10.85, streets: [{ x: 0 }], parks }, {});
  c.setTheme('night');
  const { rotor, cabins, n, R } = c.wheelParts, F = c.far.fair;
  assert.ok(F.z < c.river.far && F.x > c.centre.x + 8, 'across the river, right of the middle');
  // no house stands inside the wheel
  for (const h of c.homes.list) if (h.kind !== 'stall') assert.ok(Math.hypot(h.x - F.x, h.z - F.z) > 2, `${h.kind} at ${h.x} ${h.z}`);
  for (const m of [rotor, cabins]) assert.ok(m.userData.live && !m.castShadow);
  const at = () => Array.from({ length: n }, (_, k) => [...cabins.instanceMatrix.array.slice(k * 16, k * 16 + 16)]), a = at();
  c.turnWheel(9);
  const b = at();
  assert.notDeepEqual(a, b);
  for (const m of b) { assert.deepEqual([m[0], m[1], m[5]], [1, 0, 1], 'upright'); assert.ok(Math.abs(Math.hypot(m[12], m[13]) - R) < 1e-4); }
  // the market: stalls on both sides of the long path, clear of the fountain, no tree through a roof
  const p = parks[1], cx = (p.x0 + p.x1) / 2, cz = (p.z0 + p.z1) / 2, stalls = c.homes.list.filter((h) => h.kind === 'stall' && h.x > p.x0 && h.x < p.x1 && h.z > p.z0 && h.z < p.z1);
  assert.ok(stalls.length >= 9 && new Set(stalls.map((h) => Math.sign(h.z - cz))).size === 2);
  for (const h of stalls) {
    assert.ok(Math.hypot(h.x - cx, h.z - cz) > 2.4 && Math.abs(h.z - cz) - h.d / 2 > 0.4, 'the path stays free');
    for (const t of c.treeAt) assert.ok(Math.abs(t[0] - h.x) > 0.6 || Math.abs(t[2] - h.z) > 0.6, 'a tree in a stall');
  }
  // the garden: no crown over a picnic, and none of its small parts in the floor view's share of the street mesh
  const G = c.nearTown.park, all = c.treeAt.concat(c.farTreeAt);
  for (const [x, dz] of G.picnics) for (const t of all) assert.ok(Math.hypot(t[0] - x, t[2] - G.z0 - dz) > 0.6, `a tree on the picnic at ${x}`);
  const P = c.streetMesh.geometry.attributes.position, idx = c.streetMesh.geometry.index;
  for (let i = 0; i < c.streetMesh.userData.nearVerts; i++) assert.ok(P.getZ(idx ? idx.getX(i) : i) < G.z0 + 0.6);
  c.setView('floor', 0);
  assert.equal(c.wheel.visible, false);
  c.setView('block');
  assert.equal(c.wheel.visible, true);
});

test('a name on the billboard: any 24 characters stay inside the neon line', async () => {
  const src = read('shell.js'), w = +/SIGN_W = (\d+)/.exec(src)[1], margin = +/maxW: SIGN_W - (\d+)/.exec(src)[1];
  assert.ok(margin >= 2 * 24 + 2 * 13 + 40, 'neon line, its glow and some air on both sides');
  assert.match(src, /signLayout\(name\.toUpperCase\(\)/);
  assert.match(src, /size: 150, two: 84/);
  assert.ok(2 * 84 * 1.04 < 240 - 2 * 24, 'two lines fit between the neon lines');
  assert.ok(w - margin > 850);
});

test('a neighbour\'s billboard steps out of the way of an open floor to the north of it, and only then', () => {
  const scene = fs.readFileSync(path.join(__dirname, '..', 'public', 'scene3d.js'), 'utf8');
  assert.match(scene, /setBoardDown\(key === 'floor' && i !== this\.shown && l\.z > LOTS\[this\.shown\]\.z\)/);
  const shell = fs.readFileSync(path.join(__dirname, '..', 'public', 'shell.js'), 'utf8');
  assert.match(shell, /vLidZ < uLow\.x && vLidY > uLow\.y/);
});
