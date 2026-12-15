// Regression tests for render-area audit pass 2: frozen particles behind the blueprint, a click waking idle
// audio for good, the unused skyline texture kept on the GPU, and a resize cutting a camera flight short.
// scene3d/skyline need a browser, so their methods are run on stubs through the method's own source.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const src = (f) => fs.readFileSync(path.join(__dirname, '..', 'public', f), 'utf8').replace(/\r\n/g, '\n');
// The body of a class method `name(args) {` (first match after an indented start), as a function of
// (...free, ...args) where free are module-level names the body uses.
function method(file, head, free, args) {
  const s = src(file);
  const start = s.indexOf('\n  ' + head);
  assert.ok(start > 0, `${head} found in ${file}`);
  let depth = 0, i = s.indexOf('{', start + head.length), end = i;
  for (; end < s.length; end++) { if (s[end] === '{') depth++; else if (s[end] === '}' && --depth === 0) break; }
  return new Function(...free, ...args, s.slice(i + 1, end));
}

test('3D: no particles are spawned while the blueprint is the view on screen', () => {
  const burst = method('scene3d.js', 'simBurst(i, x, y, kind, n, h) {', ['X', 'Z', 'S', 'FX'], ['i', 'x', 'y', 'kind', 'n', 'h']);
  const ambient = method('scene3d.js', 'simAmbient(sim, dt) {', ['X', 'Z', 'ROOMS', 'FX'], ['sim', 'dt']);
  const mk = (active) => {
    const spawned = [];
    const arr = () => new Proxy([], { set: () => true });
    // any per-particle field (align, grav, curve, ...) is a write-only array
    const P = new Proxy({ spawn: (...a) => { spawned.push(a); return 0; } }, { get: (o, k) => (k in o ? o[k] : (o[k] = arr())) });
    const FX = { rnd: () => 0, FRAME: new Proxy({}, { get: () => 0 }), CURVE: new Proxy({}, { get: () => 0 }), popConfetti: (a, b, x, y, z, n) => { for (let k = 0; k < n; k++) P.spawn(); }, errorCloud: () => P.spawn() };
    const sim = { stickies: 0, stationLight: { engine: 1 }, workers: new Map([[1, { state: 'work', cur: { station: 'workbench' }, path: [], x: 0, y: 0, face: 0 }]]) };
    return { spawned, sim, FX, view: { active, shown: 0, sim, floor: { visible: true }, sparks: P, bits: P } };
  };
  const id = (v) => v;
  for (const active of [false, true]) {
    const { spawned, sim, FX, view } = mk(active);
    burst.call(view, id, id, 0.01, FX, 0, 10, 10, 'confetti', 20, 30);
    for (let f = 0; f < 120; f++) ambient.call(view, id, id, { engine: { x: 0, y: 0 } }, FX, sim, 1 / 60);
    if (active) assert.ok(spawned.length > 20, 'the 3D view still gets its sparks');
    else assert.equal(spawned.length, 0, 'nothing piles up frozen behind the blueprint');
  }
  assert.match(src('scene3d.js'), /else if \(this\.sparks\) \{ this\.sparks\.clear\(\); this\.bits\.clear\(\); \}/, 'coming back to 3D starts with no stale particles');
});

test('3D: a resize mid-flight moves the destination instead of snapping the camera there', () => {
  const flyTo0 = method('scene3d.js', 'flyTo(pose, snap) {', ['THREE'], ['pose', 'snap']);
  const THREE = { Vector3: class { constructor() { this.x = 0; } set(x) { this.x = x; return this; } copy(o) { this.x = o.x; return this; } } };
  const flyTo = function (pose, snap) { return flyTo0.call(this, THREE, pose, snap); };
  const V = (x) => ({ x, copy(o) { this.x = o.x; return this; }, clone() { return V(this.x); }, distanceTo(o) { return Math.abs(this.x - o.x); } });
  const cam = () => ({ target: V(0), r: 10, theta: 0, phi: 0.8, t: { target: V(0), r: 10, theta: 0, phi: 0.8 }, flight: null });
  const pose = { target: V(5), r: 20, theta: 0, phi: 0.9 };
  const c = cam();
  flyTo.call({ cam: c }, pose, false);
  const fl = c.flight;
  assert.ok(fl, 'a flight started');
  fl.u = 0.4;
  flyTo.call({ cam: c }, { target: V(6), r: 22, theta: 0, phi: 0.9 }, 'retarget');
  assert.equal(c.flight, fl, 'the same glide carries on');
  assert.equal(fl.u, 0.4);
  assert.equal(c.r, 10, 'the camera did not jump');
  assert.equal(c.t.r, 22, 'it now heads for the new framing');
  assert.equal(c.t.target.x, 6);
  // at rest, a retarget is a snap as before
  const d = cam();
  flyTo.call({ cam: d }, pose, 'retarget');
  assert.equal(d.flight, null);
  assert.equal(d.r, 20);
  assert.match(src('scene3d.js'), /if \(this\.cam\.fitted\) this\.fit\(this\.cam\.flight \? 'retarget' : true\);/);
});

test('3D: per-frame color strings and key arrays are not rebuilt each frame', () => {
  const s = src('scene3d.js');
  assert.doesNotMatch(s, /Object\.keys\(ROOMS\)\[i\]/);
  assert.doesNotMatch(s, /const occ = new Map\(\)/);
  assert.doesNotMatch(s, /P\.ring\.material\.color\.set\(w\.id/);
  assert.doesNotMatch(src('city.js'), /beaconMat\.color\.set\(STATUS_COLORS/);
});

test('skyline: switching theme releases the GPU copy of the painting no longer shown, and reuses its canvas', () => {
  // visual round 9 design: only the theme on screen keeps a texture (GPU copy and pixels); the other is released
  const setTheme = method('skyline.js', 'setTheme(name) {', ['PALETTES', 'photoState', 'loadPhoto'], ['name']);
  let painted = 0;
  const PALETTES = { night: {}, day: {} };
  const sky = {
    textures: {}, material: { map: null, needsUpdate: false }, U: { uStars: { value: 0 } },
    texture(name) { if (!this.textures[name]) { painted++; this.textures[name] = { disposed: 0, dispose() { this.disposed++; } }; } return this.textures[name]; },
  };
  const call = (n) => setTheme.call(sky, PALETTES, 2, () => {}, n);
  call('night');
  const night = sky.material.map;
  call('night');
  assert.equal(night.disposed, 0, 'same theme again: nothing released');
  assert.equal(painted, 1);
  call('day');
  assert.equal(night.disposed, 1, 'night texture freed on the GPU');
  assert.deepEqual(Object.keys(sky.textures), ['day'], 'only the theme on screen is kept');
  call('night');
  assert.equal(sky.textures.day, undefined);
  assert.equal(sky.U.uStars.value, 1);
});

test('sound: a click on a quiet floor wakes audio only until the idle timer puts it back to sleep', async () => {
  const { createSound, IDLE_SUSPEND } = await import('data:text/javascript;base64,' + fs.readFileSync(path.join(__dirname, '..', 'public', 'sound.js')).toString('base64'));
  const log = { suspended: 0 };
  const P = () => ({ value: 0, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {}, setTargetAtTime() {} });
  const N = () => ({ gain: P(), frequency: P(), Q: P(), threshold: P(), knee: P(), ratio: P(), attack: P(), release: P(), connect() {}, start() {}, stop() {} });
  class Ctx {
    constructor() { this.state = 'running'; this.currentTime = 0; this.sampleRate = 8000; this.destination = {}; log.ctx = this; }
    resume() { this.state = 'running'; return Promise.resolve(); }
    suspend() { log.suspended++; this.state = 'suspended'; return Promise.resolve(); }
    createGain() { return N(); } createBiquadFilter() { return N(); } createDynamicsCompressor() { return N(); }
    createOscillator() { return N(); } createBufferSource() { return N(); }
    createBuffer(c, l) { return { getChannelData: () => new Float32Array(l) }; }
  }
  let now = 0;
  const timers = [];
  const s = createSound({ on: true, AudioContext: Ctx, now: () => now, userActivation: { isActive: true, hasBeenActive: true }, setTimeout: (fn) => { timers.push({ fn }); return timers.length; }, clearTimeout: (id) => { if (timers[id - 1]) timers[id - 1].fn = null; } });
  const pending = () => timers.filter((t) => t.fn).length;
  const fire = () => { const live = timers.splice(0); for (const t of live) if (t.fn) t.fn(); };
  assert.equal(s.cue('toggle'), true);
  now += IDLE_SUSPEND * 1000 + 1;
  fire();
  assert.equal(log.ctx.state, 'suspended');
  s.unlock(); // a click in the Hiring hall after the shift ended
  assert.equal(log.ctx.state, 'running');
  assert.equal(pending(), 1, 'the idle timer is armed again');
  now += IDLE_SUSPEND * 1000 + 1;
  fire();
  assert.equal(log.ctx.state, 'suspended', 'and it is released again');
  assert.equal(log.suspended, 2);
});
