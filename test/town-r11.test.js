'use strict';
// Round 11: the town is built from real house kinds in one baked surface material. The rules that keep it from sliding
// back into boxes, and from breaking: every kind is sound geometry with a pitched or furnished roof, every layer the
// shader knows has a size and a mean, the shipped textures match, and the block's layout data lands where it should.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
// an attribute's real numbers, `size` a vertex, whatever they are packed as (bytes, half floats)
const nums = (a, size) => Array.from({ length: a.count * size }, (_, i) => a[['getX', 'getY', 'getZ', 'getW'][i % size]](Math.floor(i / size)));
const PUB = path.join(__dirname, '..', 'public');
const mod = (f) => import(pathToFileURL(path.join(PUB, f)).href);
const read = (f) => fs.readFileSync(path.join(PUB, f), 'utf8');

test('every kind of building is sound: finite, unit normals, inside its own footprint, cheaper far away', async () => {
  const { KINDS, buildKind } = await mod('town-kit.js');
  assert.ok(Object.keys(KINDS).length >= 14);
  for (const [name, K] of Object.entries(KINDS)) {
    const [a, b] = [0, 1].map((lod) => buildKind(name, lod));
    for (const g of [a, b]) {
      for (const k of ['position', 'normal', 'aUv', 'aMat', 'aTone']) assert.ok(nums(g.attributes[k], k === 'aUv' ? 2 : 3).every(Number.isFinite), `${name} ${k}`);
      const N = nums(g.attributes.normal, 3), P = g.attributes.position.array, M = nums(g.attributes.aMat, 4);
      for (let i = 0; i < N.length; i += 3) assert.ok(Math.abs(Math.hypot(N[i], N[i + 1], N[i + 2]) - 1) < 0.02, `${name}: a normal of ${Math.hypot(N[i], N[i + 1], N[i + 2])}`);
      let top = 0;
      for (let i = 0; i < P.length; i += 3) { assert.ok(Math.abs(P[i]) < K.w / 2 + 0.45 && Math.abs(P[i + 2]) < K.d / 2 + 0.75, `${name} sticks out at ${P[i].toFixed(2)}, ${P[i + 2].toFixed(2)}`); top = Math.max(top, P[i + 1]); }
      assert.ok(top > 0.4 && top < 7, `${name} is ${top.toFixed(2)} m tall`);
      for (let i = 0; i < M.length; i += 4) assert.ok(M[i] >= 0 && M[i] < 16 && M[i + 1] >= 0 && M[i + 1] <= 4 && M[i + 2] > 0.2 && M[i + 2] <= 1.1 && M[i + 3] >= 0 && M[i + 3] <= 1, `${name}: layer, role, shade or window id out of range`);
    }
    assert.ok(b.index.count <= a.index.count, `${name}: the far version is no heavier`);
    assert.ok(a.index.count / 3 < 1400, `${name}: ${a.index.count / 3} triangles`);
  }
});

test('the surface layers agree with the shipped pictures', async () => {
  const { LAYER, LAYERS, LAYER_M, LAYER_MEAN } = await mod('town-mat.js');
  assert.equal(LAYER_M.length, LAYERS); assert.equal(LAYER_MEAN.length, LAYERS);
  assert.deepEqual(Object.values(LAYER).sort((a, b) => a - b), Array.from({ length: LAYERS }, (_, i) => i));
  let bytes = 0;
  for (const f of ['color', 'data', 'leaves']) {
    const b = fs.readFileSync(path.join(PUB, 'assets', 'town', `${f}.webp`));
    bytes += b.length;
    assert.equal(b.toString('latin1', 8, 12), 'WEBP');
    // the canvas size: VP8X, lossy VP8 or lossless VP8L
    const t = b.toString('latin1', 12, 16), h = t === 'VP8X' ? 1 + b.readUIntLE(27, 3) : t === 'VP8 ' ? b.readUInt16LE(28) & 0x3fff : 1 + ((b.readUInt32LE(21) >> 14) & 0x3fff);
    if (f !== 'leaves') assert.equal(h, 256 * LAYERS, `${f}.webp is ${h} px tall`);
  }
  assert.ok(bytes < 1e6, `${bytes} bytes of town textures`);
});

test('a street front is filled with whole houses that never overlap and never look like their neighbour', async () => {
  const { Homes } = await mod('town-build.js'), { KINDS, SCHEMES } = await mod('town-kit.js');
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (const sort of ['terrace', 'villas', 'old', 'mixed', 'shops']) for (const len of [2.6, 4.5, 8, 12]) for (let n = 0; n < 12; n++) {
    const H = new Homes({ x: 0, y: 0 });
    let last = -1e9, prev = -1;
    H.front(rnd, len, sort, (k, u, st) => {
      const h = H.add(k, u, 0, 0, rnd, { sx: st });
      assert.ok(u - h.w / 2 > last - 0.02, `${sort} ${len}: two houses overlap`);
      assert.ok(u - h.w / 2 > -0.13 && u + h.w / 2 < len + 0.13, `${sort} ${len}: a ${k} runs past the plot`);
      assert.ok(st > 0.85 && st < 1.15 && KINDS[k]);
      assert.notEqual(h.scheme, prev, 'two neighbours share a colour scheme'); prev = h.scheme; assert.ok(SCHEMES[h.scheme]);
      last = u + h.w / 2;
    });
  }
});

test('the ground pads face up and close', async () => {
  const { pad, padPoly, outline } = await mod('town-build.js'), { Pen } = await mod('town-kit.js');
  for (const go of [(p) => pad(p, 0, 0, 4, 3, 0.012, 'walk'), (p) => padPoly(p, outline(-2, -1, 2, 1, 0.3).filter((q) => q[0] < 1), 0.012, 'grass')]) {
    const p = new Pen();
    go(p);
    const g = p.geometry(), N = nums(g.attributes.normal, 3);
    let up = 0;
    for (let i = 1; i < N.length; i += 3) { assert.ok(N[i] > -0.01, 'no face of a pad looks down'); if (N[i] > 0.99) up++; }
    assert.ok(up > 8);
  }
});

test('the material keeps the rules that keep it cheap and quiet', () => {
  const m = read('town-mat.js');
  assert.match(m, /customProgramCacheKey/);
  assert.match(m, /generateMipmaps = true/, 'far detail needs mipmaps');
  assert.match(m, /if \( uRelief > 0\.0 \)/, 'the relief can be switched off');
  assert.match(m, /const SIZE = 256;/, 'sixteen layers of 512 px were 45 MB of video memory');
  assert.match(read('city.js'), /t\.format = THREE\.RedFormat/, 'the painted light is one channel');
  assert.match(read('city.js'), /t\.onUpdate = \(\) => \{ c\.width = c\.height = 1; \}/, 'its canvases are let go once uploaded');
  assert.doesNotMatch(read('city.js'), /p8-2|softPrism|paintFar/, 'the box town is gone');
});
