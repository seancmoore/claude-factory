'use strict';
// What an open page may cost: no rule or read that makes the browser lay the whole page out again on every frame.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const PUB = path.join(__dirname, '..', 'public');
const read = (f) => fs.readFileSync(path.join(PUB, f), 'utf8').replace(/\r\n/g, '\n');
const css = fs.readdirSync(PUB).filter((f) => f.endsWith('.css'));

test('no style rule hangs on body:has() or html:has(): it restyles the whole page after every change in it', () => {
  for (const f of css) assert.doesNotMatch(read(f).replace(/\/\*[\s\S]*?\*\//g, ''), /(?:body|html|:root|\.floor|\.overlay3d)[^\s,{>+~]*:has\(/, f);
});

// A page with one sheet, the toast and an order box that refuses the focus while a sheet is marked as open.
function page() {
  const cls = (...c) => { const k = new Set(c); return { add: (...x) => x.forEach((v) => k.add(v)), remove: (...x) => x.forEach((v) => k.delete(v)), contains: (x) => k.has(x) }; };
  const sheet = { classList: cls('sheet') }, toast = { classList: cls('toast', 'hidden') }, data = {};
  const doc = { body: { dataset: data }, activeElement: null, getElementById: (id) => (id === 'toast' ? toast : sheet),
    querySelectorAll: () => (sheet.classList.contains('hidden') ? [] : [sheet]) };
  const box = { isConnected: true, focus() { if (data.over !== 'open') doc.activeElement = box; } };
  return { sheet, toast, data, doc, box };
}
const fn = (src, name) => src.match(new RegExp(`\\n(?:export )?(function ${name}\\([\\s\\S]*?\\n\\}\\n)`))[1];

test('the marks on <body> follow the sheets and the toast', async () => {
  const { markOver } = await import(pathToFileURL(path.join(PUB, 'over.js')).href), P = page(), was = globalThis.document;
  globalThis.document = P.doc;
  try {
    markOver(); assert.deepEqual(P.data, { over: 'open' });
    P.sheet.classList.add('leaving'); markOver(); assert.deepEqual(P.data, { over: 'leaving' });
    P.sheet.classList.add('hidden'); P.toast.classList.remove('hidden'); markOver(); assert.deepEqual(P.data, { toast: '1' });
  } finally { globalThis.document = was; }
  assert.match(read('layout.js'), /\n  watchOver\(\);/);
  assert.match(read('world.css'), /body\[data-over="open"\]/);
  assert.match(read('world.css'), /body\[data-toast\]/);
  assert.match(read('overlay.css'), /body\[data-over\]\[data-over\] \.floor \.overlay3d,/);
});

test('a sheet that closes gives the focus back in the same step', async () => {
  const { markOver } = await import(pathToFileURL(path.join(PUB, 'over.js')).href), was = globalThis.document;
  const closers = {
    'app.js': (P) => new Function('sheetTimers', 'reduceMotion', 'markOver', `${fn(read('app.js'), 'hideSheet')} return hideSheet;`)(new WeakMap(), () => true, markOver)(P.sheet),
    'app.js, fading': (P) => new Function('sheetTimers', 'reduceMotion', 'markOver', 'setTimeout', `${fn(read('app.js'), 'hideSheet')} return hideSheet;`)(new WeakMap(), () => false, markOver, () => 0)(P.sheet),
    'reports.js': (P) => new Function('$', 'st', 'markOver', `${fn(read('reports.js'), 'close')} close();`)(() => P.sheet, { from: P.box }, markOver),
    'changes.js': (P) => new Function('$', 'state', 'markOver', `${fn(read('changes.js'), 'close')} close();`)(() => P.sheet, { returnFocus: P.box }, markOver),
    'transcript.js': (P) => new Function('sheet', 'st', 'markOver', '$q', `${fn(read('transcript.js'), 'closeTranscript')} closeTranscript();`)(P.sheet, { returnFocus: P.box }, markOver, () => ({ replaceChildren() {} })),
  };
  for (const [name, close] of Object.entries(closers)) {
    const P = page();
    globalThis.document = P.doc;
    try { markOver(); assert.equal(P.data.over, 'open'); close(P); P.box.focus(); } finally { globalThis.document = was; }
    assert.equal(P.doc.activeElement, P.box, name);
  }
  // and nobody hides or shows a sheet without saying so
  for (const f of ['reports.js', 'changes.js', 'transcript.js', 'insights.js']) assert.equal((read(f).match(/\n  markOver\(\);/g) || []).length, 2, f);
});

test('a page left alone still notices a machine that cannot keep up', () => {
  assert.match(read('scene3d.js'), /if \(!this\.auto \|\| this\.away \|\|/);
  assert.match(read('scene3d.js'), /fps < \(this\.paced \? AUTO\.restFps : AUTO\.downFps\)/);
  const src = read('scene2d.js'), body = src.slice(src.indexOf('  watchPerf(now) {') + 18, src.indexOf('  // ---------- camera / input'));
  const watch = new Function('now', body.slice(0, body.lastIndexOf('}'))), was = globalThis.window;
  globalThis.window = { devicePixelRatio: 2 };
  try {
    for (const [paced, ms, cap] of [[true, 1000 / 30, 0], [true, 1000 / 23.9, 0], [true, 1000 / 15, 1], [false, 1000 / 25, 1], [false, 1000 / 60, 0]]) {
      const v = { paced, dprCap: 0, workers: new Map([[1, { state: 'walk' }]]), invalidate() {}, resize() {} };
      for (let t = 0; t < 8000; t += ms) watch.call(v, t);
      assert.equal(v.dprCap, cap, `${paced ? 'left alone' : 'watched'} at ${Math.round(1000 / ms)} fps`);
    }
  } finally { globalThis.window = was; }
});

test('endless animations move opacity and transform only', () => {
  const all = css.map(read).join('\n').replace(/\/\*[\s\S]*?\*\//g, '');
  const endless = new Set([...all.matchAll(/animation:\s*([\w-]+)[^;}]*infinite/g)].map((m) => m[1]));
  assert.ok(endless.size > 5);
  for (const name of endless) {
    const at = all.indexOf(`@keyframes ${name} {`);
    assert.ok(at >= 0, name);
    let depth = 0, i = all.indexOf('{', at);
    const from = i;
    do { depth += all[i] === '{' ? 1 : all[i] === '}' ? -1 : 0; i++; } while (depth);
    for (const [, prop] of all.slice(from + 1, i).matchAll(/([\w-]+)\s*:/g)) assert.ok(['opacity', 'transform', 'translate', 'scale', 'rotate', 'animation-timing-function'].includes(prop), `${name} animates ${prop}`);
  }
  // in a folded panel all of them stand still: one that runs unseen keeps the whole page busy on every refresh
  const rule = all.match(/\n\.p\[inert\] ([^{}]*)\{ animation-play-state: paused !important; \}/);
  assert.ok(rule);
  for (const part of ['.pw', '.pill i', '.wst > i', '.tl-st i', '.dots i', '.nap-z i', '.nap-z canvas']) assert.ok(rule[1].includes(part), part);
});

test('a page nobody touches rests at 30 frames a second, a hand on it wakes it at once', async () => {
  const on = {}, was = { window: globalThis.window, document: globalThis.document };
  let focus = true;
  globalThis.window = { addEventListener: (t, f) => { on[t] = f; } };
  globalThis.document = { hasFocus: () => focus };
  try {
    const { watched, skips, RESTS_AFTER } = await import(pathToFileURL(path.join(PUB, 'pace.js')).href);
    on.pointermove();
    const now = performance.now();
    assert.equal(watched(now), true);
    assert.equal(watched(now + RESTS_AFTER + 50), false, 'left alone');
    focus = false;
    assert.equal(watched(now), false, 'another window is in front');
    for (const t of ['pointermove', 'pointerdown', 'wheel', 'keydown', 'touchmove']) assert.equal(typeof on[t], 'function', t);
    // a 60 Hz screen: every second frame; somebody watching: every frame
    let last = 0, drawn = 0;
    for (let i = 1; i <= 60; i++) { const t = i * 1000 / 60; if (!skips(true, t, last)) { last = t; drawn++; } }
    assert.equal(drawn, 30);
    assert.equal(skips(false, 1, 0), false);
  } finally { Object.assign(globalThis, was); }
  for (const f of ['scene2d.js', 'scene3d.js']) assert.match(read(f), /import \{ watched, skips, nextFrame \} from '\.\/pace\.js';/, f);
});

// A clock, a screen and the browser's timers, all by hand. render: ms a drawn frame takes.
async function screen(hz, run) {
  const names = ['window', 'document', 'performance', 'requestAnimationFrame', 'setTimeout', 'clearTimeout'], was = names.map((n) => Object.getOwnPropertyDescriptor(globalThis, n));
  const on = {}, S = { t: 0, asked: [], timers: new Map(), frames: 0, slow: 0, focus: true }, step = 1000 / hz;
  let id = 0;
  const put = (n, value) => Object.defineProperty(globalThis, n, { value, configurable: true, writable: true });
  put('window', { addEventListener: (t, f) => { (on[t] || (on[t] = [])).push(f); } });
  put('document', { hasFocus: () => S.focus, addEventListener: (t, f) => { (on[t] || (on[t] = [])).push(f); } });
  put('performance', { now: () => S.t });
  put('requestAnimationFrame', (f) => S.asked.push(f));
  put('setTimeout', (f, ms) => { S.timers.set(++id, { f, at: S.t + ms + S.slow }); return id; });
  put('clearTimeout', (k) => S.timers.delete(k));
  S.fire = (t) => { for (const f of on[t]) f(); };
  S.play = (ms) => { // goes from refresh to refresh; the timers due in between run at their time
    const end = S.t + ms;
    for (let v = (Math.floor(S.t / step + 1e-6) + 1) * step; v <= end; v = Math.max(v + step, (Math.floor(S.t / step) + 1) * step)) {
      for (;;) {
        const [k, x] = [...S.timers].sort((a, b) => a[1].at - b[1].at)[0] || [];
        if (!x || x.at > v) break;
        S.timers.delete(k); S.t = Math.max(S.t, x.at); x.f();
      }
      S.t = Math.max(S.t, v);
      if (S.asked.length) { S.frames++; for (const f of S.asked.splice(0)) f(v); }
    }
    S.t = Math.max(S.t, end);
  };
  try {
    const url = pathToFileURL(path.join(PUB, 'pace.js')).href; // a module of its own for each screen
    await run(S, await import(`${url}?${hz}-${Math.random()}`));
  } finally { names.forEach((n, i) => { if (was[i]) Object.defineProperty(globalThis, n, was[i]); else delete globalThis[n]; }); }
}
// a loop as the scenes have it
function loops(S, P, draw) {
  const v = { last: 0, at: [] };
  const loop = (now) => {
    const paced = !P.watched(now);
    if (P.skips(paced, now, v.last)) { requestAnimationFrame(loop); return; }
    v.last = now; v.at.push(now); S.t += draw;
    P.nextFrame(loop, paced, now);
  };
  requestAnimationFrame(loop);
  return v;
}
const steps = (at, from) => at.filter((t) => t > from).map((t, i, a) => (i ? t - a[i - 1] : 0)).slice(1);

test('a paced page does not ask the browser for the frames it skips, and its steps stay as even as before', async () => {
  for (const [hz, every, most] of [[60, 2, 1], [75, 2, 1], [120, 3, 2], [144, 4, 2]]) {
    await screen(hz, async (S, P) => {
      const a = loops(S, P, 4), b = loops(S, P, 1); // two scenes, one of them slower
      S.play(P.RESTS_AFTER + 1000);
      const from = S.t, n = S.frames;
      S.play(4000);
      for (const v of [a, b]) for (const d of steps(v.at, from)) assert.ok(Math.abs(d - every * 1000 / hz) < 0.01, `${hz} Hz: a step of ${d}`);
      const drawn = a.at.filter((t) => t > from).length;
      assert.ok(S.frames - n <= drawn * most + 2, `${hz} Hz: ${S.frames - n} frames asked for ${drawn} drawn ones`);
    });
  }
});

test('loops that fell out of step do not wake each other between two drawn frames', async () => {
  await screen(60, async (S, P) => {
    const a = loops(S, P, 3);
    S.play(P.RESTS_AFTER + 1000 + 17);
    const other = (now) => P.nextFrame(other, true, now); // it starts on a frame the scene skips
    requestAnimationFrame(other);
    S.play(500);
    const from = S.t, n = S.frames;
    S.play(3000);
    assert.ok(S.frames - n <= a.at.filter((t) => t > from).length + 2, `${S.frames - n} frames for ${a.at.filter((t) => t > from).length} drawn`);
  });
});

test('a hand on the page, the focus and a page shown again end the nap at once', async () => {
  for (const what of ['pointermove', 'keydown', 'wheel', 'focus', 'visibilitychange']) await screen(60, async (S, P) => {
    loops(S, P, 2); let words = 0;
    S.play(P.RESTS_AFTER + 1000);
    while (S.asked.length) S.play(1000 / 60);
    P.withFrame(() => words++);
    assert.equal(S.asked.length, 0, 'napping: what waits for a frame comes with it');
    S.fire(what);
    assert.equal(S.asked.length, 2, what); assert.equal(S.timers.size, 0);
    S.play(17); assert.equal(words, 1);
    P.withFrame(() => words++); S.play(40); assert.equal(words, 2);
  });
});

test('where the timers come late the page asks for every frame, as without a nap', async () => {
  await screen(60, async (S, P) => {
    const a = loops(S, P, 3);
    S.play(P.RESTS_AFTER + 1000);
    S.slow = 15; // Windows on battery: timers in steps of 15.6 ms
    S.play(1000);
    const from = S.t; S.play(9000);
    for (const d of steps(a.at, from)) assert.ok(Math.abs(d - 2000 / 60) < 0.01, `a step of ${d}`);
    S.slow = 0; S.play(12000); // and it naps again when they are back
    const n = S.frames, t = S.t; S.play(2000);
    assert.ok(S.frames - n <= a.at.filter((x) => x > t).length + 2);
  });
});

test('nothing is written into a folded panel for show', () => {
  assert.match(fn(read('app.js'), 'tickText'), /el\.closest\('\[inert\]'\)/);
  assert.doesNotMatch(read('layout.js'), /\$\('\w+'\)\.inert =/); // off() writes it only when it changes
  assert.match(read('layout.js'), /if \(e\.inert !== v\) e\.inert = v;/);
  assert.match(fn(read('app.js'), 'markDirty'), /withFrame\(/);
});
