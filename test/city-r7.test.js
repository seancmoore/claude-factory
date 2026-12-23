'use strict';
// Polish round 7: the town outside the factories. The real City is built in node on a stub canvas (nothing is drawn) and
// checked for what an orbit of the block view shows: houses at every heading, a cull that never leaves a hole in the
// frame or the shadow map, and a ground that melts into exactly the colour of the painted horizon.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const PUB = path.join(__dirname, '..', 'public');
const mod = (f) => import(pathToFileURL(path.join(PUB, f)).href);

function stubDom() {
  const ctx = (c) => new Proxy({}, {
    get(t, k) {
      if (k in t) return t[k];
      if (k === 'getImageData' || k === 'createImageData') return (x, y, w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) });
      if (k === 'createLinearGradient' || k === 'createRadialGradient') return () => ({ addColorStop(o, col) { assert.ok(o >= 0 && o <= 1, 'gradient stop ' + o); assert.doesNotMatch(String(col), /NaN|undefined/); } });
      if (k === 'measureText') return () => ({ width: 10 });
      if (k === 'canvas') return c;
      return () => {};
    },
    set(t, k, v) { t[k] = v; return true; },
  });
  globalThis.document = { createElement() { const c = { width: 1, height: 1, style: {} }; c.getContext = () => (c.ctx || (c.ctx = ctx(c))); return c; } };
  globalThis.Path2D = class { moveTo() {} lineTo() {} closePath() {} arc() {} rect() {} };
}

let built = null;
async function city() {
  if (built) return built;
  stubDom();
  const THREE = await mod('vendor/three.module.js'), { City } = await mod('city.js');
  // the block as scene3d.js lays it out (LOTS, PARKS, TRUCK_REACH), in metres
  const L = [[-11.5, 0], [11.5, -7.8], [11.5, 7.8]], hx = 9.35, hz = 5.65;
  const lots = L.map(([x, z]) => ({ x0: x - hx, x1: x + hx, z0: z - hz, z1: z + hz, roadZ: z }));
  const parks = [-1, 1].map((s) => ({ x0: -20.85, x1: -2.15, z0: s < 0 ? -14.15 : 6.75, z1: s < 0 ? -6.75 : 14.15 }));
  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog('#262046', 30, 80);
  const c = new City(scene, { lots, truckReach: 10.85, streets: [{ x: 0 }], parks }, {});
  c.setTheme('night');
  return (built = { THREE, c, scene });
}
// the block camera: r metres from a point near the middle of the block, theta round it, phi from vertical
function look(THREE, c, theta, { r = 89, phi = 0.873, aspect = 1.03, tx = 0.75, tz = -5.2 } = {}) {
  const cam = new THREE.PerspectiveCamera(34, aspect, 0.1, 260);
  cam.position.set(tx + r * Math.sin(phi) * Math.sin(theta), r * Math.cos(phi), tz + r * Math.sin(phi) * Math.cos(theta));
  cam.lookAt(tx, 0, tz);
  cam.updateMatrixWorld();
  c.skyline.face(cam);
  return cam;
}
const spots = (m) => Array.from({ length: m.count }, (_, i) => [m.instanceMatrix.array[i * 16 + 12], m.instanceMatrix.array[i * 16 + 14]]);
const spotsOf = (sets) => sets.flatMap(spots), townCount = (c) => c.bldSets.reduce((n, m) => n + m.count, 0);
const HEADINGS = Array.from({ length: 16 }, (_, k) => (k / 16) * Math.PI * 2);

test('every heading of an orbit looks at a town: no empty quarter in the frame', async () => {
  const { THREE, c } = await city();
  c.setView('block');
  for (const aspect of [1.03, 1.3]) for (const th of HEADINGS) {
    const cam = look(THREE, c, th, { aspect });
    c.cullBlock();
    const houses = [...spotsOf(c.bldSets), ...spotsOf(c.farTrees)], v = new THREE.Vector3(), bins = new Map();
    for (const [x, z] of houses) { v.set(x, 0, z).project(cam); if (Math.abs(v.x) < 1 && Math.abs(v.y) < 1) { const k = Math.floor((v.x + 1) * 3); bins.set(k, (bins.get(k) || 0) + 1); } }
    // six columns across the panel, each with buildings or trees of the town in it
    for (let k = 0; k < 6; k++) assert.ok((bins.get(k) || 0) >= 5, `heading ${(th * 57.3).toFixed(0)}, aspect ${aspect}: column ${k} holds ${bins.get(k) || 0}`);
  }
});

test('the block cull drops nothing that is in the frame or in the shadow map', async () => {
  const { THREE, c } = await city();
  c.applyView(null);
  const sets = [...c.bldSets, ...c.trees, ...c.farTrees, c.poles], all = sets.map(spots), v = new THREE.Vector3();
  let drawn = 0, total = 0;
  for (const th of HEADINGS) {
    const cam = look(THREE, c, th);
    c.cullPose = null;
    c.cullBlock();
    const far = c.uniforms.uFootD.value, f = c.uniforms.uHazeF.value;
    sets.forEach((k, i) => {
      const kept = new Set(spots(k).map((p) => p.join()));
      total += all[i].length; drawn += kept.size;
      for (const [x, z] of all[i]) {
        v.set(x, 0, z).project(cam);
        const seen = Math.abs(v.x) < 1 && Math.abs(v.y) < 1 && x * f.x + z * f.y < far, shades = Math.abs(x) < 31 && Math.abs(z) < 25;
        if (seen || shades) assert.ok(kept.has([x, z].join()), `${k.name || 'a lamp'} at ${x.toFixed(1)}, ${z.toFixed(1)} went missing at ${(th * 57.3).toFixed(0)} degrees`);
      }
    });
  }
  assert.ok(drawn < total * 0.75, `the cull earns its keep (${drawn} of ${total})`);
});

test('a theme switch repaints the whole town, culled or not, and the ground ends in the horizon\'s own colour', async () => {
  const { THREE, c } = await city();
  c.applyView(null);
  const n = townCount(c);
  look(THREE, c, 0);
  c.cullBlock();
  assert.ok(townCount(c) < n);
  c.setTheme('day');
  assert.equal(townCount(c), n, 'back in full, so colours land on their own instances');
  const horizon = /day: \{[\s\S]*?sky: \[\['(#[0-9a-f]{6})', 0\]/.exec(fs.readFileSync(path.join(PUB, 'skyline.js'), 'utf8'))[1];
  assert.equal('#' + c.uniforms.uFootC.value.getHexString(), horizon);
  assert.equal(c.skyline.haze, c.uniforms.uFootC, 'the backdrop and the ground share one colour');
  c.setTheme('night');
});

test('the floor view keeps its own, smaller cull', async () => {
  const { c, scene } = await city();
  c.setView('floor', 0);
  assert.ok(c.farTrees.every((m) => !m.visible) && !c.farGround.visible, 'nothing of the far bank');
  assert.ok(spotsOf(c.bldSets).every(([, z]) => z > c.river.far));
  const count = townCount(c);
  c.update(0.016);
  assert.equal(townCount(c), count, 'the block cull does not run over it');
  // what the town may cost there, in triangles, per building (before round 11: 46.2k, 41.2k, 46.7k; real houses
  // and trees instead of boxes and blobs may add 80k and 15 draws)
  for (const [lot, max] of [[0, 126000], [1, 121000], [2, 126000]]) {
    c.setView('floor', lot);
    let tris = 0;
    scene.traverseVisible((m) => {
      if (!m.isMesh) return;
      const g = m.geometry, n = Math.min(g.index ? g.index.count : g.attributes.position.count, g.drawRange.count);
      tris += (n / 3) * (m.isInstancedMesh ? m.count : 1);
    });
    assert.ok(tris <= max, `the town of floor view ${lot + 1}: ${Math.round(tris)} triangles`);
  }
  c.setView('block');
  assert.ok(c.farTrees.every((m) => m.visible) && c.farGround.visible);
});
