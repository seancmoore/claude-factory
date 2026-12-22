// Polish round 7 render rules that can be checked without a browser: pure helpers are cut out of scene3d.js, the rest is
// checked in source.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = (f) => fs.readFileSync(path.join(__dirname, '..', 'public', f), 'utf8').replace(/\r\n/g, '\n');
const SRC = read('scene3d.js'), POST = read('post.js'), SIM = read('sim.js');
const [, HOME_BACK, SPOT_BUSY] = SRC.match(/const HOME_BACK = ([\d.]+), SPOT_BUSY = ([\d.]+)/).map(Number);
const fn = SRC.match(/function pickSpot\(n, fits, soft, cur, homeFor\) \{[\s\S]*?\n\}/)[0];
const pickSpot = new Function('HOME_BACK', 'SPOT_BUSY', `${fn}; return pickSpot;`)(HOME_BACK, SPOT_BUSY);
const method = (name) => SRC.match(new RegExp(`\\n  ${name}\\([^)]*\\) \\{[\\s\\S]*?\\n  \\}\\n`))[0];
const none = () => 0;

test('room label places: home when free, else the first free place, else nowhere', () => {
  assert.equal(pickSpot(5, () => true, none, -1, 0), 0);
  assert.equal(pickSpot(5, (i) => i > 1, none, -1, 0), 2);
  assert.equal(pickSpot(5, () => false, none, 3, 0), -1);
});

test('room label places: it stays put while it fits and goes home once home has been clear for a while', () => {
  assert.equal(pickSpot(5, () => true, none, 3, HOME_BACK - 0.1), 3, 'home only just clear');
  assert.equal(pickSpot(5, () => true, none, 3, HOME_BACK), 0);
  assert.equal(pickSpot(5, (i) => i !== 3, none, 3, 0), 0, 'someone walks into its place');
});

test('room label places: a place someone is about to walk through loses to a clear one further down', () => {
  const soft = (i) => (i === 0 ? 1 : 0);
  assert.equal(pickSpot(5, () => true, soft, -1, 0), 1);
  assert.equal(pickSpot(5, (i) => i === 0, soft, -1, 0), 0, 'but beats having no label');
  assert.equal(pickSpot(20, (i) => i === 0 || i > SPOT_BUSY, soft, -1, 0), 0, 'and beats one much further down');
});

test('heads are taken places before any chip is placed, the Foreman\'s and the Secretary\'s too', () => {
  const lay = method('layoutOverlay');
  const heads = lay.indexOf('of this.ovBodies'), chips = lay.indexOf('for (const it of items)');
  assert.ok(heads > 0 && heads < chips);
  const ov = method('renderOverlay');
  assert.match(ov, /takeHead\(this\.deskParts, 'secretary'\)/);
  assert.match(ov, /takeHead\(this\.foremanParts, 'foreman'\)/);
  assert.match(ov, /takeHead\(v\.parts, w\.id\)/);
});

test('softWalk reads the planned walk at the sim\'s own sample step', () => {
  assert.equal(SRC.match(/WALK_TICK = ([\d.]+)/)[1], SIM.match(/const TICK = ([\d.]+)/)[1]);
});

test('floor shadow frame: nothing of the near town casts into it', () => {
  const m = method('setShadowFrame');
  for (const k of ['nearBlocks', 'nearRoofs', 'parked', 'blocks']) assert.ok(m.includes(`cast(this.city.${k})`), k);
});

test('what the first hires draw through is built with the floor, so the background compile links it', () => {
  const c = SRC.match(/\n  constructor\(canvas, overlay[\s\S]*?\n  \}\n/)[0];
  assert.ok(c.indexOf('this.buildFrontDeskClerk()') < c.indexOf('this.warmCrew()'));
  const w = method('warmCrew');
  for (const k of ['faceInst(m)', 'carryInst(', 'P.beam', 'cardFlyers']) assert.ok(w.includes(k), k);
  assert.match(method('warmDraw'), /isReady/, 'never drawn before it is linked');
});

test('night grade: contrast eases into black instead of cutting to it, and joins smoothly at the pivot', () => {
  assert.match(POST, /lo = uPivot \* pow\(max\(c\.rgb, vec3\(0\.0\)\) \/ uPivot, vec3\(uContrast\)\)/);
  const p = 0.45, k = 1.38, lo = (x) => p * (x / p) ** k, hi = (x) => (x - p) * k + p;
  assert.ok(Math.abs(lo(p) - hi(p)) < 1e-9);
  assert.ok(Math.abs((lo(p) - lo(p - 1e-4)) / 1e-4 - k) < 1e-2, 'same slope');
  assert.ok(lo(0.1) > 0.04 && hi(0.1) < 0);
});
