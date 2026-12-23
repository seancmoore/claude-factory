// Where a still camera rests: 100 % sharp, except the block view on Balanced (scene3d.js watchPerf), run through the method's own source.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const s = fs.readFileSync(path.join(__dirname, '..', 'public', 'scene3d.js'), 'utf8').replace(/\r\n/g, '\n');
const from = s.indexOf('  watchPerf(dt) {');
const body = s.slice(s.indexOf('{', from) + 1, s.indexOf('\n  }\n', from));
const tiers = /^export const TIERS = \{[\s\S]*?^\};/m.exec(s)[0].replace("export ", ""), dyn = /^const DYN = \{[^}]*\};/m.exec(s)[0], scales = /^const RENDER_SCALES = .*;/m.exec(s)[0];
const watchPerf = new Function('dt', `${tiers}\n${dyn}\n${scales}\n${body}`);

function rest(quality, blockView, dt = 1 / 60) {
  const set = [];
  const scene = { quality, blockView, auto: false, autoState: {}, camMoving: false, renderScale: 1, dyn: { i: 0, ema: 0, slow: 0, fast: 0, hold: 0 }, post: { setScale: (v) => set.push(v) } };
  const run = (sec) => { for (let t = 0; t < sec; t += dt) watchPerf.call(scene, dt); };
  run(12);
  return { scene, set, run };
}

test('a still floor stays at 100 % and the block view rests at 85 % on Balanced only', () => {
  assert.equal(rest('balanced', false).scene.renderScale, 1);
  assert.equal(rest('high', true).scene.renderScale, 1);
  const b = rest('balanced', true);
  assert.equal(b.scene.renderScale, 0.85);
  assert.deepEqual(b.set, [0.85], 'set once: a fast machine must not bounce between two sizes');
});

test('going back into a building brings the full sharpness back', () => {
  const b = rest('balanced', true);
  b.scene.blockView = false;
  b.run(6);
  assert.equal(b.scene.renderScale, 1);
});
