// Sound synth tests. public/sound.js touches no DOM at import time, so it loads in node; a fake AudioContext
// stands in for the browser's. These prove the wiring and the limits, not how it sounds.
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
  await fn(mod, t);
});

// Records every node and every scheduled value so the tests can look at what would have played.
function fakeAudio() {
  const log = { contexts: 0, oscillators: 0, sources: 0, started: 0, stopped: 0, peaks: [], resumed: 0, params: [] };
  const param = (value = 0, name = '') => {
    const p = { value, name, events: [] };
    for (const m of ['setValueAtTime', 'linearRampToValueAtTime', 'exponentialRampToValueAtTime']) {
      p[m] = (v, t) => {
        assert.ok(Number.isFinite(v) && Number.isFinite(t) && t >= 0, `${m}(${v}, ${t}) is schedulable`);
        if (m === 'exponentialRampToValueAtTime') assert.ok(v > 0, 'an exponential ramp cannot target zero');
        p.events.push([m, v, t]);
      };
    }
    p.setTargetAtTime = (v, t, c) => { assert.ok(Number.isFinite(v) && c > 0); p.target = v; p.events.push(['setTargetAtTime', v, t]); };
    log.params.push(p);
    return p;
  };
  const node = (extra = {}) => ({ connect(to) { assert.ok(to, 'connect() needs a destination'); this.to = to; return to; }, ...extra });
  class Ctx {
    constructor() { log.contexts++; this.state = 'suspended'; this.currentTime = 1; this.sampleRate = 8000; this.destination = node(); log.ctx = this; }
    resume() { log.resumed++; this.state = 'running'; }
    createGain() { const g = node({ gain: param(1, 'gain') }); (log.gains = log.gains || []).push(g); return g; }
    createBiquadFilter() { return node({ type: 'lowpass', frequency: param(350), Q: param(1) }); }
    createDynamicsCompressor() { const c = node({ threshold: param(), knee: param(), ratio: param(), attack: param(), release: param() }); log.limiter = c; return c; }
    createOscillator() { log.oscillators++; return node({ type: 'sine', frequency: param(440), start() { log.started++; }, stop() { log.stopped++; } }); }
    createBufferSource() { log.sources++; return node({ buffer: null, loop: false, start() { log.started++; }, stop() { log.stopped++; } }); }
    createBuffer(ch, len) { const d = new Float32Array(len); return { getChannelData: () => d }; }
  }
  return { Ctx, log };
}

soundTest('sound is off by default and silent without an audio context', ({ createSound, CUES }) => {
  const { Ctx, log } = fakeAudio();
  const off = createSound({ AudioContext: Ctx });
  assert.equal(off.on, false);
  for (const name of Object.keys(CUES)) assert.equal(off.cue(name), false);
  off.setBusy(5, true);
  off.setVolume(0.9);
  off.unlock();
  assert.equal(log.contexts, 0, 'nothing is created until sound is turned on');

  // No WebAudio at all (old browser, node): every call is a quiet no-op, on or off.
  const none = createSound({ on: true, AudioContext: null });
  if (!globalThis.AudioContext) {
    assert.equal(none.cue('hire'), false);
    none.setBusy(3, true); none.setOn(false); none.setOn(true); none.setVolume(2); none.unlock();
    assert.equal(none.volume, 1, 'volume is clamped to 0..1');
  }
  // A context that refuses to start must not throw into the event reducer.
  const bad = createSound({ on: true, AudioContext: class { constructor() { throw new Error('blocked'); } } });
  assert.equal(bad.cue('hire'), false);
  assert.equal(bad.cue('chord'), false);
});

soundTest('every cue plays through the filtered, limited master chain', ({ createSound, CUES, MIX }) => {
  const { Ctx, log } = fakeAudio();
  let now = 0;
  const s = createSound({ on: true, volume: 0.4, AudioContext: Ctx, now: () => now });
  for (const name of Object.keys(CUES)) {
    now += 1000; // spaced out, so the rate limit is not in play
    assert.equal(s.cue(name), true, name + ' plays');
  }
  assert.equal(log.contexts, 1, 'one shared context');
  assert.ok(log.resumed >= 1, 'a suspended context is resumed');
  assert.equal(log.limiter.threshold.value, MIX.limiter.threshold);
  assert.equal(log.limiter.to, log.ctx.destination, 'the limiter is the last stop before the speakers');
  assert.equal(s.stats.played, Object.keys(CUES).length);
  const voices = Object.values(CUES).reduce((n, c) => n + c.voices.length, 0);
  assert.equal(log.stopped, voices, 'every cue voice is scheduled to stop (nothing rings forever)');
  assert.equal(s.cue('no-such-cue'), false);
  assert.equal(s.station('workbench'), true);
  assert.equal(s.station('some-new-room'), true, 'unknown stations fall back to the switchboard pop');

  // Gentle by construction: soft attacks, low peaks, and enough headroom that a stack of cues stays under 1.
  for (const [name, c] of Object.entries(CUES)) {
    for (const v of c.voices) {
      assert.ok(v.g > 0 && v.g <= 0.2, `${name}: voice peak ${v.g} is quiet`);
      assert.ok((v.a || 0.005) >= 0.001 && v.d > 0, `${name}: has an attack and a decay`);
    }
    const peak = c.voices.reduce((n, v) => n + v.g, 0);
    assert.ok(peak * MIX.masterMax <= 0.3, `${name}: all voices together peak at ${(peak * MIX.masterMax).toFixed(2)}`);
  }
  assert.ok(MIX.masterMax <= 0.6 && MIX.cueLowpass <= 5000);
  for (const need of ['archive', 'engine', 'antenna', 'workbench', 'switchboard', 'hire', 'report', 'error', 'whoosh', 'chord']) assert.ok(CUES[need], need + ' has a cue');
});

soundTest('ordinary cues are rate limited, important ones always get through', ({ createSound, MIX }) => {
  const { Ctx } = fakeAudio();
  let now = 5000;
  const s = createSound({ on: true, AudioContext: Ctx, now: () => now });
  let played = 0;
  for (let i = 0; i < 40; i++) { if (s.station('engine')) played++; now += 10; } // 40 tool calls in 0.4 s (rush hour)
  assert.equal(played, MIX.maxPerSecond);
  assert.equal(s.stats.dropped, 40 - MIX.maxPerSecond);
  assert.equal(s.cue('chord'), true, 'the final chord is never dropped');
  assert.equal(s.cue('error'), true);
  assert.equal(s.cue('hire'), false, 'still over the limit');
  now += 1001;
  assert.equal(s.cue('hire'), true, 'a second later there is room again');
});

soundTest('the hum follows the floor, and the switch and slider work live', ({ createSound, HUM, MIX }) => {
  const { Ctx, log } = fakeAudio();
  const s = createSound({ on: true, volume: 0.5, AudioContext: Ctx });
  s.setBusy(0, true);
  const hum = log.gains.find((g) => g.gain.value === 0); // the hum gain starts silent
  assert.ok(hum);
  assert.equal(hum.gain.target, HUM.base, 'a live shift with nobody working is the base level');
  s.setBusy(4, true);
  assert.ok(Math.abs(hum.gain.target - (HUM.base + 4 * HUM.perWorker)) < 1e-9, 'it rises with the number of working workers');
  s.setBusy(200, true);
  assert.equal(hum.gain.target, HUM.max, 'and is capped');
  s.setBusy(200, false);
  assert.equal(hum.gain.target, 0, 'no hum once the shift is over');
  s.setBusy(3, true);
  s.setOn(false);
  assert.equal(hum.gain.target, 0, 'turning sound off fades the hum out');
  assert.equal(s.cue('hire'), false);
  s.setOn(true);
  assert.ok(hum.gain.target > 0);

  const master = log.gains.find((g) => g.to === log.limiter);
  assert.equal(master.gain.value, 0.5 * MIX.masterMax);
  s.setVolume(1);
  assert.equal(master.gain.target, MIX.masterMax);
  s.setVolume(-3);
  assert.equal(master.gain.target, 0);
  assert.equal(s.volume, 0);
});
