'use strict';
// What the page works out while it opens: the shortcuts give exactly what the long way gave.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { pathToFileURL } = require('node:url');
const PUB = path.join(__dirname, '..', 'public');
const mod = (f) => import(pathToFileURL(path.join(PUB, f)).href);

test('flat() is the plain copy that toNonIndexed() and clone() make, and the builders use it', async () => {
  const THREE = await mod('vendor/three.module.js'), { flat } = await mod('flat.js');
  const { RoundedBoxGeometry } = await mod('vendor/addons/geometries/RoundedBoxGeometry.js');
  const bytes = new THREE.BoxGeometry(1, 2, 3); // small whole numbers, and four of them a corner
  bytes.setAttribute('tint', new THREE.BufferAttribute(new Uint8Array(24 * 4).map((_, i) => i), 4, true));
  for (const g of [bytes, new THREE.SphereGeometry(1, 9, 7), new RoundedBoxGeometry(2, 1, 1, 2, 0.1), new THREE.PlaneGeometry(1, 1).toNonIndexed()]) {
    const was = g.index ? g.toNonIndexed() : g.clone(), now = flat(g);
    assert.equal(now.index, null);
    assert.deepEqual(Object.keys(now.attributes), Object.keys(was.attributes));
    for (const [k, a] of Object.entries(was.attributes)) {
      const b = now.attributes[k];
      assert.deepEqual([b.itemSize, b.count, b.normalized], [a.itemSize, a.count, a.normalized], k);
      assert.deepEqual(b.array, a.array, k); // the same kind of array with the same numbers
      assert.notEqual(b.array, g.attributes[k].array, 'a copy: the shape itself is shared');
    }
  }
  // geo.clone() of a rounded box builds a default one first: over a thousand parts that was a tenth of the build
  for (const f of ['city.js', 'decor.js', 'scene3d.js', 'setdress.js', 'shell.js', 'town-build.js']) assert.doesNotMatch(fs.readFileSync(path.join(PUB, f), 'utf8'), /toNonIndexed\(\) : [\w.]+\.clone\(\)/, f);
});

test('the painted surfaces are the same pictures, bit for bit', async () => {
  const before = globalThis.document, made = []; // colour then height of each, hashed before the painters were made quicker
  const ctx = { createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }), putImageData: (im) => made.push(crypto.createHash('sha1').update(im.data).digest('hex').slice(0, 12)) };
  globalThis.document = { createElement: () => ({ getContext: () => ctx }) };
  try {
    const { surface } = await mod('textures.js');
    // (not planks: they use Math.sin, whose last digit is the engine's own business)
    for (const k of ['concrete', 'plaster', 'satin', 'fabric', 'asphalt']) { const s = surface(k); assert.ok(s.map && s.bumpMap); }
  } finally { globalThis.document = before; }
  assert.deepEqual(made, ['988ca63664de', 'da743f704e98', 'c6cdd5ac7104', 'af8525e658cc', 'd4ad80dda728', '709cf74b177c', 'd1eeba42c2ee', 'ce984c7b24f9', '257440784720', '261590a6bace']);
});

test('the machine rooms are merged once, when the whole floor stands', () => {
  const st = fs.readFileSync(path.join(PUB, 'stations.js'), 'utf8').replace(/\r\n/g, '\n'), s3 = fs.readFileSync(path.join(PUB, 'scene3d.js'), 'utf8').replace(/\r\n/g, '\n');
  assert.equal(st.match(/roomsUp\(s\)\.then\(/g).length, 2, 'the still parts and the moving ones both wait');
  assert.doesNotMatch(st, /Promise\.resolve\(\)\.then\(/, 'a microtask is over before the next room is built');
  // resolved by the last line of buildWorld, or the rooms' models would never be merged at all
  assert.match(s3, /\n  \*buildWorld\(\) \{[\s\S]*?this\.worldUp = new Promise[\s\S]*?\n    up\(\);\n  \}\n/);
});

test('no busy loop inside shellGeometry: the browser would optimise all 600 lines for three runs', () => {
  const src = fs.readFileSync(path.join(PUB, 'shell.js'), 'utf8').replace(/\r\n/g, '\n'), body = src.match(/\nfunction shellGeometry\([\s\S]*?\n\}\n/)[0];
  assert.match(body, /deckLight\(/); assert.match(body, /glassArrays\(/);
  assert.doesNotMatch(body, /i < \w+\.count/, 'per vertex work has a function of its own');
});
