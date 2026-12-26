'use strict';
// Opening the page costs the graphics driver one build per different shader, 0.7 s of processor time for a lit one, so
// finishes that only lack a feature must not become a shader of their own (public/programs.js).
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const mod = (f) => import(pathToFileURL(path.join(__dirname, '..', 'public', f)).href);
function stubDom() {
  const ctx = () => new Proxy({}, {
    get(t, k) {
      if (k in t) return t[k];
      if (k === 'getImageData' || k === 'createImageData') return (x, y, w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) });
      if (k === 'createLinearGradient' || k === 'createRadialGradient') return () => ({ addColorStop() {} });
      return () => {};
    },
    set(t, k, v) { t[k] = v; return true; },
  });
  globalThis.document = { createElement() { const c = { width: 1, height: 1, style: {} }; c.getContext = () => (c.ctx || (c.ctx = ctx())); return c; } };
}
// what three.js makes another fragment shader for (WebGLPrograms.getParameters), as far as this page uses it
const shader = (m, g) => [m.type, m.customProgramCacheKey(), Object.keys(m.defines || {}).join(), ...['map', 'bumpMap', 'normalMap', 'roughnessMap', 'emissiveMap'].map((k) => (m[k] ? k : '')), m.sheen > 0, m.clearcoat > 0,
  m.vertexColors ? (m.vertexColors === true && g.attributes.color && g.attributes.color.itemSize === 4 ? 'rgba' : 'rgb') : '', m.transparent === false && m.blending === 1, m.side].join(' ');

test('portraits: every hat and finish of a studio figure is drawn with one shader, plus a two-sided one', async () => {
  stubDom();
  const { buildAxo, studioTwin } = await mod('axo3d.js'), { whiten } = await mod('programs.js');
  const seen = new Set(), before = new Set();
  for (const hat of ['hardhat', 'explorer', 'beret', 'antenna', 'beanie', 'cap', 'tophat', 'chef', 'visor', 'none', 'bucket', 'flower', 'party', 'tiara', 'crown']) {
    const P = buildAxo('pink', hat, { detail: 'high', headset: hat === 'crown', vest: hat === 'crown' ? '#2b3150' : undefined });
    for (const m of [P.blob, P.ring, P.beam]) if (m) m.removeFromParent();
    P.root.traverse((o) => { if (!o.isMesh) return; before.add(shader(o.material, o.geometry)); whiten(o.geometry); seen.add(shader(studioTwin(o.material), o.geometry)); });
  }
  assert.ok(before.size > 8, `the finishes themselves need ${before.size}`);
  assert.ok(seen.size <= 2, [...seen].join('\n'));
});

test('portraits: a feature that a finish lacks is there, and does nothing', async () => {
  const THREE = await mod('vendor/three.module.js'), { studioTwin } = await mod('axo3d.js');
  const m = new THREE.MeshPhysicalMaterial({ color: '#336699', roughness: 0.3, clearcoat: 0.5 }), t = studioTwin(m);
  assert.notEqual(t, m); assert.equal(studioTwin(m), t, 'made once');
  assert.ok(t.color.equals(m.color) && t.roughness === 0.3 && t.clearcoat === 0.5, 'its own look is kept');
  assert.equal(t.sheenColor.getHex(), 0); assert.ok(t.sheen < 1e-5);
  assert.deepEqual([...t.map.image.data], [255, 255, 255, 255]);
  assert.ok(studioTwin(new THREE.MeshStandardMaterial()).clearcoat < 1e-5);
  const b = new THREE.MeshBasicMaterial(); assert.equal(studioTwin(b), b);
});

test('floor: plain, baked, glowing and textured materials share shaders without changing what they show', async () => {
  const THREE = await mod('vendor/three.module.js'), { shareShaders, white } = await mod('programs.js');
  const tex = new THREE.Texture(), S = new THREE.Scene(), list = [];
  const add = (o, size, crew) => {
    const m = new THREE.MeshStandardMaterial(o), g = new THREE.BoxGeometry();
    m.customProgramCacheKey = function () { return this.onBeforeCompile + '|roomlight'; };
    if (crew) m.defines.CREW_LIT = '';
    if (size) g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(24 * size).fill(0.5), size));
    const q = new THREE.Mesh(g, m); S.add(q); list.push(q); return q;
  };
  const plain = [add({}), add({ vertexColors: true }, 3), add({ vertexColors: true }, 4)];
  const mapped = [add({ map: tex }), add({ map: tex, roughnessMap: tex }), add({ map: tex, roughnessMap: tex, vertexColors: true }, 4)];
  const lit = [add({ emissiveMap: tex }), add({ emissiveMap: tex, map: tex })];
  const clear = [add({ transparent: true }), add({ transparent: true, vertexColors: true }, 3), add({ transparent: true, vertexColors: true }, 4)];
  const crew = add({ vertexColors: true }, 4, true), hidden = add({}, 3), rough = add({ bumpMap: tex });
  plain.push(hidden);
  assert.equal(shareShaders(S), plain.length + mapped.length + lit.length + clear.length);
  for (const group of [plain, mapped, lit, clear]) assert.equal(new Set(group.map((q) => shader(q.material, q.geometry))).size, 1);
  assert.equal(plain[0].geometry.attributes.color.getX(3), 1, 'white, not black');
  assert.equal(plain[1].geometry.attributes.color.getX(3), 0.5);
  assert.equal(clear[1].geometry.attributes.color.getW(3), 1);
  assert.equal(plain[0].material.map, null, 'no texture reads for what has none in its group');
  assert.equal(mapped[0].material.map, tex); assert.equal(mapped[0].material.roughnessMap, white());
  assert.equal(crew.material.vertexColors, true); assert.equal(rough.material.vertexColors, false);
  assert.equal(hidden.geometry.attributes.color.getX(3), 1, 'colours a material leaves out stay out');
});

test('floor: the interior and the stations draw their roles with the same shader', async () => {
  const { roleMaterial } = await mod('interior.js'), a = roleMaterial(5, 'a'), b = roleMaterial(6, 'b');
  assert.equal(a.customProgramCacheKey(), b.customProgramCacheKey());
  assert.equal(a.userData.roles.unlit.length, b.userData.roles.unlit.length);
});
