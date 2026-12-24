'use strict';
// The kept picture (public/still.js): who counts as moving, and how the samples spread.
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { pathToFileURL } = require('url');
const load = (f) => import(pathToFileURL(path.join(__dirname, '..', 'public', f)).href);
const LIVE = 1 << 28, STILL = 1 << 27;

async function setup() {
  const THREE = await load('vendor/three.module.js'), { Watch } = await load('still.js');
  const scene = new THREE.Scene(), floor = new THREE.Group();
  scene.add(floor);
  const mesh = (o = {}) => { const m = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial()); Object.assign(m, o); floor.add(m); return m; };
  const w = new Watch();
  let t = 0;
  const frame = () => { scene.updateMatrixWorld(true); return w.scan(scene, floor, (t += 0.016)); };
  return { THREE, scene, mesh, frame };
}

test('a thing that keeps moving becomes live, a thing that stands still stays in the picture', async () => {
  const { mesh, frame } = await setup(), a = mesh(), b = mesh();
  frame();
  for (let i = 0; i < 5; i++) { a.position.x += 0.1; frame(); }
  assert.ok(a.layers.mask & LIVE); assert.ok(!(a.layers.mask & STILL));
  assert.ok(b.layers.mask & STILL); assert.ok(!(b.layers.mask & LIVE));
  a.position.x += 0.1;
  assert.strictEqual(frame(), 0, 'live things no longer disturb the picture');
});

test('one change only refreshes the picture', async () => {
  const { mesh, frame } = await setup(), a = mesh();
  frame(); assert.strictEqual(frame(), 0);
  a.position.y = 2;
  assert.ok(frame() > 0); assert.strictEqual(frame(), 0);
  assert.ok(a.layers.mask & STILL);
  a.visible = false; assert.ok(frame() >= 0);
});

test('a glowing screen that flickers is live through its material', async () => {
  const { mesh, frame } = await setup(), a = mesh();
  frame();
  for (let i = 0; i < 5; i++) { a.material.emissiveIntensity = i % 2; frame(); }
  assert.ok(a.layers.mask & LIVE);
});

test('userData.live on a parent covers everything below it, and hidden-layer meshes are left alone', async () => {
  const { THREE, scene, mesh, frame } = await setup(), a = mesh(), g = new THREE.Group(), hidden = mesh();
  g.userData.live = true; g.add(a); scene.add(g);
  hidden.layers.set(30); const was = hidden.layers.mask;
  frame();
  assert.ok(a.layers.mask & LIVE); assert.strictEqual(hidden.layers.mask, was);
  assert.ok(a.layers.mask & 1, 'the per-frame path still draws it');
});

test('samples: the first is the exact picture, the rest spread evenly and the sky stays above ground', async () => {
  const { jitter } = await load('still.js');
  const z = jitter(0);
  assert.deepStrictEqual([z.px, z.py], [0, 0]);
  let sx = 0, sy = 0;
  for (let i = 0; i < 40; i++) {
    const j = jitter(i);
    assert.ok(Math.abs(j.px) <= 0.65 && Math.abs(j.py) <= 0.65);
    assert.ok(j.sky[1] > 0.1); assert.ok(Math.abs(Math.hypot(...j.sky) - 1) < 1e-6);
    sx += j.sky[0]; sy += j.sky[2];
  }
  assert.ok(Math.abs(sx / 40) < 0.08 && Math.abs(sy / 40) < 0.08, 'no side of the sky is favoured');
});
