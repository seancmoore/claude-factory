// Factory sound: a small WebAudio synth, no audio files. Off until the user turns it on.
//
// Signal path:  cue voices -> cue bus (low-pass) -+-> master gain (volume) -> limiter -> speakers
//               ambient hum -> hum gain ----------+
//
// Everything worth tuning is in the three tables below (MIX, HUM, CUES). Nothing else holds a number that
// changes how it sounds.

export const MIX = {
  volume: 0.5, // default slider position, 0..1
  masterMax: 0.55, // master gain when the slider is at 1 (headroom before the limiter)
  cueLowpass: 3800, // Hz; softens every cue
  maxPerSecond: 8, // ordinary cues beyond this in any one second are dropped
  limiter: { threshold: -14, knee: 10, ratio: 12, attack: 0.004, release: 0.2 },
};

// The hum is two detuned low tones plus filtered noise. Its level follows the number of workers at work.
export const HUM = {
  tones: [[55, 'sine', 0.5], [82.6, 'triangle', 0.22], [110.4, 'sine', 0.12]], // [Hz, wave, level]
  noise: { level: 0.5, lowpass: 420 },
  lowpass: 300, // Hz at an empty floor
  lowpassPerWorker: 28, // the hum opens up a little as the floor fills
  base: 0.018, // level while a shift is live with nobody working
  perWorker: 0.007,
  max: 0.085,
  glide: 0.9, // seconds to drift to a new level
};

// One row per voice: { wave, f, to, at, a, d, g, lp, bp, q }
//   wave  sine | triangle | square | sawtooth | noise
//   f     start pitch in Hz (noise: ignored)      to   glide to this pitch by the end
//   at    start offset in seconds                 a    attack seconds          d   decay seconds
//   g     peak level (0..1 before the mix)        lp   low-pass Hz             bp  band-pass Hz (q = sharpness)
// `always: true` lets a cue through the rate limit (the rare, meaningful ones).
export const CUES = {
  // stations
  archive: { voices: [{ wave: 'noise', at: 0, a: 0.004, d: 0.07, g: 0.2, bp: 2600, q: 0.8 }, { wave: 'noise', at: 0.05, a: 0.004, d: 0.09, g: 0.13, bp: 1700, q: 0.7 }] }, // page flick
  engine: { voices: [{ wave: 'square', f: 1500, at: 0, a: 0.001, d: 0.018, g: 0.07, lp: 2600 }, { wave: 'square', f: 1250, at: 0.07, a: 0.001, d: 0.018, g: 0.06, lp: 2600 }, { wave: 'square', f: 1650, at: 0.13, a: 0.001, d: 0.018, g: 0.05, lp: 2600 }] }, // key clicks
  antenna: { voices: [{ wave: 'sine', f: 900, to: 1500, at: 0, a: 0.01, d: 0.09, g: 0.1 }, { wave: 'sine', f: 1500, to: 1100, at: 0.1, a: 0.01, d: 0.08, g: 0.07 }] }, // radio chirp
  workbench: { voices: [{ wave: 'triangle', f: 2100, at: 0, a: 0.001, d: 0.16, g: 0.09 }, { wave: 'sine', f: 3150, at: 0, a: 0.001, d: 0.1, g: 0.04 }] }, // clink
  switchboard: { voices: [{ wave: 'sine', f: 320, to: 150, at: 0, a: 0.002, d: 0.07, g: 0.16 }, { wave: 'noise', at: 0, a: 0.001, d: 0.02, g: 0.08, lp: 1800 }] }, // patch pop
  planning: { voices: [{ wave: 'noise', at: 0, a: 0.02, d: 0.12, g: 0.1, bp: 3200, q: 1.5 }] }, // pencil scratch
  office: { voices: [{ wave: 'sine', f: 440, at: 0, a: 0.01, d: 0.1, g: 0.07 }] },
  // events
  order: { always: true, voices: [{ wave: 'triangle', f: 392, at: 0, a: 0.01, d: 0.16, g: 0.11 }, { wave: 'triangle', f: 523, at: 0.09, a: 0.01, d: 0.2, g: 0.1 }] },
  // the Foreman phones the Secretary's front desk (sim.js CALL_TIME): a soft desk-phone double trill once the order letter
  // has reached him (the intake tube takes 1.1 s), never a harsh bell
  ring: { voices: [0, 0.07, 0.14, 0.42, 0.49, 0.56].map((d, i) => ({ wave: 'sine', f: i % 2 ? 1568 : 1319, at: 1.1 + d, a: 0.006, d: 0.07, g: 0.045 })) },
  whoosh: { voices: [{ wave: 'noise', at: 0, a: 0.12, d: 0.5, g: 0.16, bp: 500, to: 1900, q: 1.1 }] }, // tube
  // spawn pop (visual round 7): a soft rising bubble with a tiny click on top, then the old two-note hello, quieter
  hire: { voices: [{ wave: 'sine', f: 420, to: 860, at: 0, a: 0.004, d: 0.07, g: 0.12 }, { wave: 'noise', at: 0, a: 0.001, d: 0.012, g: 0.035, bp: 3200, q: 1.2 }, { wave: 'sine', f: 660, at: 0.07, a: 0.008, d: 0.1, g: 0.06 }, { wave: 'sine', f: 880, at: 0.14, a: 0.008, d: 0.14, g: 0.055 }] },
  // a report: the parcel's whoosh along its arc, then a soft landing tick and the two-note "delivered"
  report: { voices: [{ wave: 'noise', at: 0, a: 0.09, d: 0.22, g: 0.07, bp: 900, to: 2400, q: 1.4 }, { wave: 'triangle', f: 1900, at: 0.3, a: 0.001, d: 0.045, g: 0.06, lp: 3000 }, { wave: 'sine', f: 240, to: 170, at: 0.3, a: 0.002, d: 0.06, g: 0.08 }, { wave: 'triangle', f: 784, at: 0.36, a: 0.006, d: 0.13, g: 0.08 }, { wave: 'triangle', f: 1175, at: 0.45, a: 0.006, d: 0.2, g: 0.07 }] },
  error: { always: true, voices: [{ wave: 'triangle', f: 233, to: 185, at: 0, a: 0.01, d: 0.22, g: 0.13, lp: 900 }, { wave: 'triangle', f: 196, to: 155, at: 0.16, a: 0.01, d: 0.26, g: 0.11, lp: 900 }] },
  saved: { always: true, voices: [{ wave: 'sine', f: 659, at: 0, a: 0.01, d: 0.2, g: 0.08 }, { wave: 'sine', f: 784, at: 0.09, a: 0.01, d: 0.2, g: 0.08 }, { wave: 'sine', f: 988, at: 0.18, a: 0.01, d: 0.3, g: 0.08 }] },
  // warm final chord: C major 9 spread, slow attack, long tail
  chord: { always: true, voices: [[130.8, 0], [196, 0.03], [261.6, 0.06], [329.6, 0.1], [392, 0.14], [587.3, 0.2]].map(([f, at]) => ({ wave: 'triangle', f, at, a: 0.06, d: 1.5, g: 0.075, lp: 2200 })) },
  // shift complete (visual round 7): a gentle major 6th arpeggio (C E G A) over a low C, bell-soft, long tail
  done: { always: true, voices: [{ wave: 'triangle', f: 130.8, at: 0, a: 0.12, d: 1.8, g: 0.06, lp: 900 }, ...[[523.3, 0], [659.3, 0.11], [784, 0.22], [880, 0.34]].flatMap(([f, at]) => [{ wave: 'sine', f, at, a: 0.012, d: 1.2, g: 0.07 }, { wave: 'sine', f: f * 2, at, a: 0.006, d: 0.35, g: 0.012 }])] },
  toggle: { always: true, voices: [{ wave: 'sine', f: 660, at: 0, a: 0.008, d: 0.12, g: 0.1 }] },
};

const clamp01 = (v) => Math.max(0, Math.min(1, Number(v) || 0));

// Seconds of silence (sound off, or no live shift) before the audio context is suspended, so the browser's audio
// thread stops running the hum graph. Long enough for the final chord's tail.
export const IDLE_SUSPEND = 2.5;

// opts: { on, volume, AudioContext (for tests), now (ms clock for the rate limit),
//         setTimeout/clearTimeout (for tests), userActivation (for tests; defaults to navigator.userActivation) }
export function createSound(opts = {}) {
  const Ctx = opts.AudioContext || globalThis.AudioContext || globalThis.webkitAudioContext || null;
  const clock = opts.now || (() => Date.now());
  const state = { on: !!opts.on, volume: opts.volume == null ? MIX.volume : clamp01(opts.volume), played: 0, dropped: 0 };
  let ctx = null, master = null, cueBus = null, humGain = null, humFilter = null, noiseBuf = null, broken = false;
  let recent = []; // start times (ms) of ordinary cues in the last second
  let busy = { working: 0, live: false };
  let lastCue = -Infinity, idleTimer = null;
  const setT = opts.setTimeout || globalThis.setTimeout, clearT = opts.clearTimeout || globalThis.clearTimeout;
  const activation = () => (opts.userActivation !== undefined ? opts.userActivation : globalThis.navigator && globalThis.navigator.userActivation);

  // A context that is not running yet: ask it to start, and say whether cues may be scheduled on it. Its clock is
  // frozen while suspended, so cues scheduled before the page has ever had a click or key press would all pile up at
  // the same instant and fire together once it is finally unlocked. After a first gesture a resume() succeeds within
  // moments, so scheduling then is fine (the cue just starts a few ms late).
  function wake() {
    if (ctx.state === 'running') return true;
    try { ctx.resume(); } catch { /* no audio */ }
    if (ctx.state === 'running') return true;
    const ua = activation();
    return !!(ua && (ua.isActive || ua.hasBeenActive));
  }
  // Suspend the whole graph after a quiet spell; anything that makes sound again resumes it.
  function idleCheck() {
    if (idleTimer != null) { try { clearT(idleTimer); } catch { /* none */ } idleTimer = null; }
    if (!ctx || (state.on && busy.live)) return;
    if (typeof setT !== 'function') return;
    idleTimer = setT(() => {
      idleTimer = null;
      if (!ctx || (state.on && busy.live) || ctx.state !== 'running') return;
      if (clock() - lastCue < IDLE_SUSPEND * 1000) { idleCheck(); return; }
      try { ctx.suspend(); } catch { /* no audio */ }
    }, IDLE_SUSPEND * 1000);
    if (idleTimer && typeof idleTimer.unref === 'function') idleTimer.unref();
  }

  function noise() {
    if (noiseBuf) return noiseBuf;
    const len = Math.floor(ctx.sampleRate * 1);
    noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    return noiseBuf;
  }

  // Builds the graph on first use. Returns false when there is no audio (old browser, blocked, node).
  function ready() {
    if (broken || !Ctx) return false;
    if (ctx) return true;
    try {
      ctx = new Ctx();
      const lim = ctx.createDynamicsCompressor();
      for (const [k, v] of Object.entries(MIX.limiter)) lim[k].value = v;
      master = ctx.createGain();
      master.gain.value = state.volume * MIX.masterMax;
      cueBus = ctx.createBiquadFilter();
      cueBus.type = 'lowpass';
      cueBus.frequency.value = MIX.cueLowpass;
      cueBus.connect(master);
      master.connect(lim);
      lim.connect(ctx.destination);

      humGain = ctx.createGain();
      humGain.gain.value = 0;
      humFilter = ctx.createBiquadFilter();
      humFilter.type = 'lowpass';
      humFilter.frequency.value = HUM.lowpass;
      humFilter.connect(humGain);
      humGain.connect(master);
      for (const [f, wave, level] of HUM.tones) {
        const o = ctx.createOscillator(), g = ctx.createGain();
        o.type = wave; o.frequency.value = f; g.gain.value = level;
        o.connect(g); g.connect(humFilter); o.start();
      }
      const n = ctx.createBufferSource(), nf = ctx.createBiquadFilter(), ng = ctx.createGain();
      n.buffer = noise(); n.loop = true;
      nf.type = 'lowpass'; nf.frequency.value = HUM.noise.lowpass;
      ng.gain.value = HUM.noise.level;
      n.connect(nf); nf.connect(ng); ng.connect(humFilter); n.start();
      return true;
    } catch (e) {
      broken = true;
      ctx = null;
      return false;
    }
  }

  function voice(v, t0) {
    const t = t0 + (v.at || 0);
    const a = Math.max(0.001, v.a || 0.005), d = Math.max(0.01, v.d || 0.1);
    const end = t + a + d;
    let src;
    if (v.wave === 'noise') {
      src = ctx.createBufferSource();
      src.buffer = noise();
      src.loop = true;
    } else {
      src = ctx.createOscillator();
      src.type = v.wave || 'sine';
      src.frequency.setValueAtTime(v.f || 440, t);
      if (v.to) src.frequency.exponentialRampToValueAtTime(v.to, end);
    }
    let node = src;
    if (v.bp || v.lp) {
      const f = ctx.createBiquadFilter();
      f.type = v.bp ? 'bandpass' : 'lowpass';
      f.frequency.setValueAtTime(v.bp || v.lp, t);
      if (v.bp && v.to && v.wave === 'noise') f.frequency.exponentialRampToValueAtTime(v.to, end); // a swept band is the whoosh
      if (v.q) f.Q.value = v.q;
      node.connect(f);
      node = f;
    }
    // Soft envelope: silence, quick rise, exponential fall, then a short linear tail to true zero (no clicks).
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(v.g ?? 0.1, t + a);
    g.gain.exponentialRampToValueAtTime(0.0005, end);
    g.gain.linearRampToValueAtTime(0, end + 0.02);
    node.connect(g);
    g.connect(cueBus);
    src.start(t);
    src.stop(end + 0.04);
  }

  function applyHum() {
    if (!ctx) return;
    const level = state.on && busy.live ? Math.min(HUM.max, HUM.base + busy.working * HUM.perWorker) : 0;
    try {
      humGain.gain.setTargetAtTime(level, ctx.currentTime, HUM.glide / 3);
      humFilter.frequency.setTargetAtTime(HUM.lowpass + busy.working * HUM.lowpassPerWorker, ctx.currentTime, HUM.glide / 3);
    } catch { /* no audio */ }
  }

  const api = {
    get on() { return state.on; },
    get volume() { return state.volume; },
    get stats() { return { played: state.played, dropped: state.dropped, context: ctx ? ctx.state : 'none' }; },
    // Play a cue by name (a key of CUES). Unknown names and a switched-off synth are silent no-ops.
    cue(name) {
      const c = CUES[name];
      if (!state.on || !c || !ready()) return false;
      const now = clock();
      recent = recent.filter((t) => now - t < 1000);
      if (!c.always) {
        if (recent.length >= MIX.maxPerSecond) { state.dropped++; return false; }
        recent.push(now);
      }
      try {
        if (!wake()) { state.dropped++; return false; } // blocked until the first click: nothing to queue up
        const t0 = ctx.currentTime + 0.01;
        for (const v of c.voices) voice(v, t0);
        state.played++;
        lastCue = clock();
        idleCheck();
        return true;
      } catch { return false; }
    },
    // The cue for a tool call at a station (falls back to the switchboard pop).
    station(key) { return api.cue(CUES[key] && key !== 'chord' ? key : 'switchboard'); },
    // Hum level: how many workers are busy, and whether a shift is live at all.
    setBusy(working, live) {
      if (busy.working === working && busy.live === !!live) return;
      busy = { working, live: !!live };
      if (state.on && live && ready()) wake();
      applyHum();
      idleCheck();
    },
    setOn(on) {
      state.on = !!on;
      if (state.on) { if (ready()) wake(); }
      applyHum();
      idleCheck();
    },
    setVolume(v) {
      state.volume = clamp01(v);
      if (ctx) { try { master.gain.setTargetAtTime(state.volume * MIX.masterMax, ctx.currentTime, 0.03); } catch { /* no audio */ } }
    },
    // Browsers keep audio suspended until a click or key press; call this from one.
    // A click while the floor is quiet wakes the context, so the idle timer is armed again to put it back to sleep.
    unlock() { if (state.on && ctx && ctx.state === 'suspended') { try { ctx.resume(); } catch { /* no audio */ } idleCheck(); } },
  };
  return api;
}
