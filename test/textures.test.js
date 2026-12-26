'use strict';
// The surface painters: a texture is painted when a material first reads it, never before, and Balanced's flat
// roughness comes from a table instead of a painted canvas.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const load = () => import(pathToFileURL(path.join(__dirname, '..', 'public', 'textures.js')).href);

function fakeDocument() {
  const log = { painted: 0 };
  globalThis.document = {
    createElement: () => ({
      width: 1, height: 1,
      getContext() { return { createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }), putImageData() { log.painted++; } }; },
    }),
  };
  return log;
}

test('ROUGH_MEAN is the mean of what each roughness painter draws', async () => {
  const { ROUGH_MEAN, roughOf } = await load();
  const n = 512, px = new Uint8ClampedArray(1);
  for (const [kind, want] of Object.entries(ROUGH_MEAN)) {
    const f = roughOf(kind, n);
    let s = 0;
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { px[0] = f(x / n, y / n, x, y); s += px[0]; }
    assert.equal(Math.round(s / (n * n)), want, kind);
  }
});

test('a surface paints only the maps that are read, once, and a repeat shares them', async () => {
  const log = fakeDocument();
  try {
    const T = await load();
    T.setTextureDetail('balanced');
    const a = T.surfaceRepeat('satin', 1.5);
    assert.equal(log.painted, 0, 'nothing before the first read');
    assert.ok(a.map && a.roughnessMap);
    assert.equal(log.painted, 1, 'the colour only: the roughness is one grey');
    assert.equal(a.roughnessMap.image.data[1], T.ROUGH_MEAN.satin);
    assert.equal(T.surfaceRepeat('satin', 2).map.image, a.map.image);
    assert.equal(a.map, a.map);
    assert.equal(log.painted, 1);
    T.setTextureDetail('high');
    assert.ok(T.surfaceRepeat('satin', 1.5).roughnessMap.isTexture);
    assert.ok(log.painted >= 2, 'High paints the roughness when it is read');
  } finally { delete globalThis.document; }
});
