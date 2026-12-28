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
  for (const f of ['scene2d.js', 'scene3d.js']) assert.match(read(f), /import \{ watched, skips \} from '\.\/pace\.js';/, f);
});

test('nothing is written into a folded panel for show', () => {
  assert.match(fn(read('app.js'), 'tickText'), /el\.closest\('\[inert\]'\)/);
  assert.doesNotMatch(read('layout.js'), /\$\('\w+'\)\.inert =/); // off() writes it only when it changes
  assert.match(read('layout.js'), /if \(e\.inert !== v\) e\.inert = v;/);
});
