// Regression tests for render-area audit pass 1: sound on a blocked/suspended context, idle suspend, and the
// pure pieces of the scene fixes that load in node (source checks where a browser is needed).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const FILE = path.join(__dirname, '..', 'public', 'sound.js');
let loading = null;
const load = () => (loading = loading || import('data:text/javascript;base64,' + fs.readFileSync(FILE).toString('base64')).then((mod) => ({ mod }), (e) => ({ mod: null, why: e.message })));
const soundTest = (name, fn) => test(name, async (t) => {
  const { mod, why } = await load();
  if (!mod) assert.fail(`cannot import public/sound.js on Node ${process.version}: ${why}`); // a load error fails, never skips
  assert.equal(typeof mod.createSound, 'function', 'sound.js exports createSound');
  assert.ok(Number.isFinite(mod.IDLE_SUSPEND) && mod.IDLE_SUSPEND > 0, 'sound.js exports a positive IDLE_SUSPEND');
  await fn(mod, t);
});

// A context the browser refuses to start (no click yet) unless `unlocked`.
function blockedAudio() {
  const log = { starts: [], resumed: 0, suspended: 0 };
  const P = () => ({ value: 0, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {}, setTargetAtTime() {} });
  const N = () => ({ gain: P(), frequency: P(), Q: P(), threshold: P(), knee: P(), ratio: P(), attack: P(), release: P(), connect() {}, start(t) { log.starts.push(t); }, stop() {} });
  class Ctx {
    constructor() { this.state = 'suspended'; this.currentTime = 0; this.sampleRate = 8000; this.destination = {}; log.ctx = this; }
    resume() { log.resumed++; if (log.unlocked) this.state = 'running'; return Promise.resolve(); }
    suspend() { log.suspended++; this.state = 'suspended'; return Promise.resolve(); }
    createGain() { return N(); } createBiquadFilter() { return N(); } createDynamicsCompressor() { return N(); }
    createOscillator() { return N(); } createBufferSource() { return N(); }
    createBuffer(c, l) { return { getChannelData: () => new Float32Array(l) }; }
  }
  return { Ctx, log };
}

soundTest('cues are not piled up on a context that cannot start yet (no gesture since load)', ({ createSound }) => {
  const { Ctx, log } = blockedAudio();
  let now = 0;
  const s = createSound({ on: true, AudioContext: Ctx, now: () => now, userActivation: { isActive: false, hasBeenActive: false } });
  s.setBusy(3, true); // a live shift after a reload
  const hum = log.starts.length;
  for (let sec = 0; sec < 60; sec++) { now = sec * 1000; for (let k = 0; k < 10; k++) s.station('workbench'); s.cue('report'); s.cue('chord'); }
  assert.equal(log.starts.length - hum, 0, 'nothing is scheduled on the frozen clock');
  assert.equal(s.stats.played, 0);
  assert.ok(s.stats.dropped > 0);
  // the first click unlocks it; from then on cues play normally
  log.unlocked = true;
  s.unlock();
  assert.equal(log.ctx.state, 'running');
  now += 5000;
  assert.equal(s.cue('hire'), true);
});

soundTest('after a first gesture, a suspended context still gets its cue while it resumes', ({ createSound }) => {
  const { Ctx } = blockedAudio();
  const s = createSound({ on: true, AudioContext: Ctx, now: () => 0, userActivation: { isActive: false, hasBeenActive: true } });
  assert.equal(s.cue('toggle'), true);
});

soundTest('the audio context is suspended after a quiet spell, and wakes for the next sound', ({ createSound, IDLE_SUSPEND }) => {
  const { Ctx, log } = blockedAudio();
  log.unlocked = true;
  let now = 0;
  const timers = [];
  const s = createSound({ on: true, AudioContext: Ctx, now: () => now, setTimeout: (fn, ms) => { timers.push({ fn, ms }); return timers.length; }, clearTimeout: (id) => { if (timers[id - 1]) timers[id - 1].fn = null; } });
  const fire = () => { const live = timers.splice(0); for (const t of live) if (t.fn) t.fn(); };
  s.setBusy(2, true);
  assert.equal(s.cue('report'), true);
  assert.equal(log.ctx.state, 'running');
  fire(); // live shift: no suspend scheduled (and any stale timer is cancelled)
  assert.equal(log.suspended, 0, 'never suspended during a live shift');
  s.cue('chord');
  s.setBusy(0, false); // the shift ended right as the chord started
  now += 500;
  fire(); // too soon after the chord: re-armed instead
  assert.equal(log.suspended, 0, 'the chord tail is not cut');
  now += IDLE_SUSPEND * 1000;
  fire();
  assert.equal(log.suspended, 1, 'quiet floor: audio thread released');
  assert.equal(log.ctx.state, 'suspended');
  assert.equal(s.cue('hire'), true, 'a cue wakes it');
  assert.equal(log.ctx.state, 'running');
  // turning sound off also releases it after the quiet spell
  s.setBusy(4, true);
  s.setOn(false);
  now += IDLE_SUSPEND * 1000 + 1;
  fire();
  assert.equal(log.suspended, 2);
  s.setOn(true);
  assert.equal(log.ctx.state, 'running', 'turning it back on during a live shift resumes');
});

// scene3d/scene2d need a browser and WebGL; these check that the fixes are wired in the source.
const src = (f) => fs.readFileSync(path.join(__dirname, '..', 'public', f), 'utf8').replace(/\r\n/g, '\n');
test('3D: perf check gets the real frame time, env map is rebuilt after context restore, DPR is watched', () => {
  const s = src('scene3d.js');
  assert.match(s, /this\.watchPerf\(realDt\)/, 'watchPerf is fed the unclamped frame time');
  assert.match(s, /webglcontextrestored[\s\S]{0,200}studioEnvironment/, 'environment rebuilt on restore');
  assert.match(s, /watchPixelRatio\(\(\) => this\.resize\(\)\)/);
  assert.doesNotMatch(s, /querySelectorAll\('\.f3-float'\)/, 'no per-frame DOM query for floaters');
  assert.doesNotMatch(s, /c\.set\('#/, 'no per-frame color string parsing for lamps');
  assert.match(src('axo3d.js'), /webglcontextrestored[\s\S]{0,200}studioEnvironment/, 'portrait stage rebuilds its environment too');
});

test('2D: a gap in perf measurement starts a fresh window instead of reading as a slow frame', () => {
  // Run Scene2D.watchPerf on a stub, through the method's own source.
  const s = src('scene2d.js');
  const start = s.indexOf('  watchPerf(now) {');
  assert.ok(start > 0);
  let depth = 0, i = s.indexOf('{', start), end = i;
  for (; end < s.length; end++) { if (s[end] === '{') depth++; else if (s[end] === '}' && --depth === 0) break; }
  const body = s.slice(i + 1, end);
  const watchPerf = new Function('now', body);
  const busyWorker = { gone: false, state: 'work' };
  const stub = { workers: new Map([['a', busyWorker]]), dprCap: 0, resized: 0, resize() { this.resized++; }, invalidate() {} };
  global.window = { devicePixelRatio: 1.5 };
  try {
    let now = 1000;
    for (let f = 0; f < 200; f++) { now += 16; watchPerf.call(stub, now); } // smooth 60 fps
    assert.equal(stub.dprCap, 0);
    now += 3000; // the 3D view (or another tab) was shown for 3 s
    for (let f = 0; f < 200; f++) { now += 16; watchPerf.call(stub, now); }
    assert.equal(stub.dprCap, 0, 'coming back to a 60 fps blueprint keeps full sharpness');
    for (let f = 0; f < 200; f++) { now += 40; watchPerf.call(stub, now); } // genuinely slow: 25 fps
    assert.equal(stub.dprCap, 1, 'a really slow blueprint still drops to 1x');
  } finally { delete global.window; }
});
