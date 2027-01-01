// The Foreman's new look on the 3D floor: built once, drawn when its shaders are linked, and his name changes with him.
// The real scene methods run here on a stand-in scene, without a browser; the test says when a figure is linked.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const mod = (f) => import(pathToFileURL(path.join(__dirname, '..', 'public', f)).href);
const ctx = () => new Proxy({}, {
  get(t, k) {
    if (k in t) return t[k];
    if (k === 'getImageData' || k === 'createImageData') return (x, y, w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) });
    if (k === 'createLinearGradient' || k === 'createRadialGradient') return () => ({ addColorStop() {} });
    if (k === 'measureText') return (s) => ({ width: String(s).length * 6 });
    return () => {};
  },
});
const canvas = () => { const c = { width: 1, height: 1, style: {} }; c.getContext = () => (c.ctx ||= ctx()); return c; };
globalThis.document = { createElement: canvas, addEventListener() {}, querySelector: () => null, documentElement: { dataset: {}, style: {} } };
globalThis.Path2D = class { moveTo() {} lineTo() {} closePath() {} arc() {} rect() {} };
globalThis.fetch = () => Promise.reject(new Error('no models here'));
console.info = console.warn = () => {};

const ANN = { name: 'Ann', morph: 'gold', hat: 'crown' }, BOB = { name: 'Bob', morph: 'mint', hat: 'party' }, CY = { name: 'Cy', morph: 'coral', hat: 'antenna' };
const tick = () => new Promise((r) => setTimeout(r, 0));

// A floor after its first frame with Ann at the desk. `jobs` are the figures being linked, `built` those made since.
async function office() {
  const THREE = await mod('vendor/three.module.js'), { Scene3D } = await mod('scene3d.js'), { setForemen } = await mod('sim.js');
  const s = Object.create(Scene3D.prototype), span = { textContent: '' }, jobs = [], built = [];
  Object.defineProperty(s, 'shown', { value: 0, writable: true });
  Object.assign(s, { floor: new THREE.Group(), scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(), foremanTag: { querySelector: () => span } });
  s.scene.add(s.floor);
  s.renderer = { shadowMap: { enabled: true }, getRenderTarget: () => null, setRenderTarget() {}, compileAsync: (root) => new Promise((done, fail) => jobs.push({ root, done, fail })) };
  const build = s.buildForeman;
  s.buildForeman = function (F) { const man = build.call(this, F); built.push(man.parts.root); return man; };
  const want = (...men) => { setForemen(men.map((foreman) => ({ foreman }))); s.setStaff({ foreman: true }); };
  // who is at the desk: always one figure, the one the scene animates, under this name
  const seen = () => { const up = s.floor.children.filter((o) => o.isGroup); assert.equal(up.length, 1, 'one Foreman'); assert.ok(up[0] === s.foremanParts.root); return [s.foremanLook, span.textContent]; };
  setForemen([{ foreman: ANN }]);
  s.seatForeman();
  s.linked = true; built.length = 0;
  assert.deepEqual([seen(), jobs.length], [['gold|crown', 'Ann'], 0]);
  return { s, jobs, built, want, seen };
}

test('asked for twice while he is being linked, a new look is built and linked once', async () => {
  const { s, jobs, built, want, seen } = await office();
  want(BOB); s.setStaff({ foreman: true }); s.seatForeman();
  assert.deepEqual([built.length, jobs.length], [1, 1]);
  jobs[0].done(); await tick();
  assert.deepEqual(seen(), ['mint|party', 'Bob']);
  assert.ok(s.foremanParts.root === built[0]);
  s.seatForeman();
  assert.deepEqual([built.length, jobs.length], [1, 1], 'and not again once he is there');
});

test('name and figure change together, also from factory to factory and with the name he has by then', async () => {
  const { s, jobs, want, seen } = await office();
  want(ANN, BOB); s.shown = 1; s.seatForeman();
  assert.deepEqual(seen(), ['gold|crown', 'Ann'], 'nobody else under the new name');
  want(ANN, { ...BOB, name: 'Rob' });
  assert.deepEqual(seen(), ['gold|crown', 'Ann']);
  jobs[0].done(); await tick();
  assert.deepEqual(seen(), ['mint|party', 'Rob']);
  want(ANN, { ...BOB, name: 'Bo' });
  assert.deepEqual([seen(), jobs.length], [['mint|party', 'Bo'], 1], 'a name alone waits for nothing');
  s.shown = 0; s.seatForeman();
  assert.deepEqual([seen(), jobs.length], [['gold|crown', 'Ann'], 1], 'one who has been there is back at once');
});

test('from A to B and back to A, B never comes; asked for again he is the same figure', async () => {
  const { jobs, built, want, seen } = await office();
  want(BOB); want({ ...ANN, name: 'Anna' });
  assert.deepEqual(seen(), ['gold|crown', 'Anna']);
  jobs[0].done(); await tick();
  assert.deepEqual(seen(), ['gold|crown', 'Anna'], 'B was cancelled');
  want(BOB); want(CY); want(BOB);
  assert.equal(built.length, 2, 'one Bob, one Cy');
  for (const j of jobs.splice(0).reverse()) j.done();
  await tick();
  assert.deepEqual(seen(), ['mint|party', 'Bob']);
});

test('a lost graphics context or a change of quality while he is being linked leaves one Foreman', async () => {
  const { s, jobs, built, want, seen } = await office();
  want(BOB); jobs[0].fail(new Error('context lost')); await tick();
  assert.deepEqual(seen(), ['mint|party', 'Bob']);
  want(CY);
  Object.assign(s, { sun: { shadow: { mapSize: { x: 1 } } }, dyn: { i: 0 }, setupPost() {}, applyTheme() {}, resize() {} });
  const version = () => { let v = 0; built[1].traverse((o) => { if (o.material) v += o.material.version; }); return v; }, before = version();
  s.setTier('low');
  assert.ok(version() > before, 'his materials follow the new quality, though he is not on the floor yet');
  assert.deepEqual(seen(), ['mint|party', 'Bob']);
  jobs[1].done(); await tick();
  assert.deepEqual(seen(), ['coral|antenna', 'Cy']);
});

test('after a change to or from Low, a Foreman who comes back is linked first; the one at the desk and one on the same quality are not', async () => {
  const { s, jobs, built, want, seen } = await office();
  Object.assign(s, { sun: { shadow: { mapSize: { x: 1, setScalar(v) { this.x = v; } } } }, dyn: { i: 0 }, setupPost() {}, applyTheme() {}, resize() {} });
  want(BOB); jobs.pop().done(); await tick();
  for (const [tier, back, look, was] of [['low', ANN, 'gold|crown', ['mint|party', 'Bob']], ['high', BOB, 'mint|party', ['gold|crown', 'Ann']]]) {
    s.setTier(tier); s.seatForeman();
    assert.deepEqual([seen(), jobs.length], [was, 0], `${tier}: he stays where he is`);
    want(back);
    assert.deepEqual([seen(), jobs.length], [was, 1], `${tier}: the one before stays while he is linked`);
    jobs.pop().done(); await tick();
    assert.deepEqual(seen(), [look, back.name]);
  }
  s.setTier('balanced'); want(ANN);
  assert.deepEqual([seen(), jobs.length, built.length], [['gold|crown', 'Ann'], 0, 1], 'High to Balanced changes no shader: back at once');
});
