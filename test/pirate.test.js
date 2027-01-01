'use strict';
// The pirate look: the cocked hat (any hire can wear it), and the crew build with a coat and a steel hook for a left hand.
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const mod = (f) => import(pathToFileURL(path.join(__dirname, '..', 'public', f)).href);
// a canvas that draws nothing and writes down the fill colours it was given
function canvas(fills = []) {
  return new Proxy({}, {
    get(t, k) {
      if (k in t) return t[k];
      if (k === 'getImageData' || k === 'createImageData') return (x, y, w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) });
      if (k === 'createLinearGradient' || k === 'createRadialGradient') return () => ({ addColorStop() {} });
      return () => {};
    },
    set(t, k, v) { t[k] = v; if (k === 'fillStyle') fills.push(v); return true; },
  });
}
globalThis.document = { createElement() { const c = { width: 1, height: 1, style: {} }, ctx = canvas(); c.getContext = () => ctx; return c; } };

const meshes = (P) => { const out = []; P.root.traverse((o) => { if (o.isMesh && ![P.blob, P.ring, P.beam].includes(o)) out.push(o); }); return out; };
const triangles = (P) => meshes(P).reduce((n, m) => n + (m.geometry.index ? m.geometry.index.count : m.geometry.attributes.position.count) / 3, 0);
const onBone = (m, bone) => { const s = m.geometry.attributes.skinIndex, out = []; for (let i = 0; i < s.count; i++) if (s.getX(i) === bone) out.push(i); return out; };
const same = (a, b) => assert.deepEqual(meshes(a).map((m) => m.geometry.uuid), meshes(b).map((m) => m.geometry.uuid));
const colours = (m, at) => at.map((i) => ['getX', 'getY', 'getZ'].map((k) => m.geometry.attributes.color[k](i)));
const steel = ([r, g, b]) => r > 0.5 && b > g && g > r; // bright and a little blue: never gold, never the cream trim

test('the hat is a row of its own that can be chosen like the others', async () => {
  const { buildAxo } = await mod('axo3d.js');
  for (const detail of ['floor', 'high']) assert.notEqual(triangles(buildAxo('mint', 'pirate', { detail })), triangles(buildAxo('mint', 'hardhat', { detail })), detail);
  assert.ok(require('../server/crew.js').HATS.includes('pirate'));
  assert.ok(require('../server/staff.js').STAFF_HATS.includes('pirate'));
});

test('the Blueprint draws the hat, with its skull', async () => {
  const { drawAxoToken } = await mod('blueprint-art.js'), { MORPHS } = await mod('sim.js');
  const draw = (hat) => { const fills = []; drawAxoToken(canvas(fills), { morph: MORPHS.mint, hat, t: 0 }); return fills; };
  const own = draw('pirate').filter((c) => !draw('none').includes(c));
  assert.ok(own.includes('#33344a') && own.includes('#fbf3e2'), own.join());
});

test('bones are numbered in floats: whole numbers make Direct3D build each skinned shader again inside its first draw', async () => {
  const { buildAxo } = await mod('axo3d.js');
  const skins = ['floor', 'high'].flatMap((detail) => meshes(buildAxo('mint', 'pirate', { detail }))).filter((m) => m.isSkinnedMesh);
  assert.ok(skins.length > 1);
  for (const m of skins) assert.ok(m.geometry.attributes.skinIndex.array instanceof Float32Array);
});

test('the hook replaces the left mitten only, is steel, and hangs on the left arm', async () => {
  const { buildAxo } = await mod('axo3d.js');
  for (const detail of ['floor', 'high']) {
    const plain = buildAxo('mint', 'pirate', { detail }), P = buildAxo('mint', 'pirate', { detail, pirate: true });
    assert.ok(onBone(P.skin, 1).length < onBone(plain.skin, 1).length / 2, 'the left hand is gone');
    assert.equal(onBone(P.skin, 2).length, onBone(plain.skin, 2).length, 'the right hand stays');
  }
  const P = buildAxo('mint', 'pirate', { detail: 'floor', pirate: true });
  assert.ok(colours(P.matte, onBone(P.matte, 1)).filter(steel).length > 40);
  assert.equal(colours(P.matte, onBone(P.matte, 2)).filter(steel).length, 0, 'a sleeve only');
  const H = buildAxo('mint', 'pirate', { detail: 'high', pirate: true }), metal = meshes(H).filter((m) => m.material.metalness > 0);
  assert.equal(metal.length, 1, 'one piece of metal');
  assert.ok(colours(metal[0], [0, 1, 2]).every(steel));
  let up = metal[0]; while (up && up !== H.arms[0].piv) up = up.parent;
  assert.ok(up, 'it moves with the left arm');
});

test('the outfit keeps the floor budget and takes its colours from the options', async () => {
  const { buildAxo } = await mod('axo3d.js');
  const P = buildAxo('mint', 'pirate', { detail: 'floor', pirate: true });
  assert.ok(triangles(P) <= 5500, `${triangles(P)} triangles`);
  assert.equal(meshes(P).length, meshes(buildAxo('mint', 'hardhat', { detail: 'floor' })).length, 'no draw more than anybody else');
  const seen = new Set([P, ...[{ vest: '#224466', pirate: true }, { pirate: { sash: '#884422' } }, { pirate: { trim: '#88ff22' } }].map((o) => buildAxo('mint', 'pirate', { detail: 'floor', ...o }))].map((q) => q.matte.geometry.uuid));
  assert.equal(seen.size, 4);
});

test('nobody else gets a hook: not the crew built after a pirate, and never the Foreman', async () => {
  const { buildAxo } = await mod('axo3d.js');
  for (const detail of ['floor', 'high']) {
    const before = buildAxo('sky', 'pirate', { detail });
    buildAxo('sky', 'pirate', { detail, pirate: true });
    same(before, buildAxo('sky', 'pirate', { detail }));
    same(buildAxo('gold', 'crown', { detail, headset: true }), buildAxo('gold', 'crown', { detail, headset: true, pirate: true }));
  }
});
