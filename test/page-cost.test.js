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

test('the marks that took its place are set and used', () => {
  const layout = read('layout.js');
  assert.match(layout, /mark\('over', open\.length \? \(open\.some\(\(s\) => !s\.classList\.contains\('leaving'\)\) \? 'open' : 'leaving'\) : null\);/);
  assert.match(layout, /mark\('toast', /);
  assert.match(read('world.css'), /body\[data-over="open"\]/);
  assert.match(read('world.css'), /body\[data-toast\]/);
  assert.match(read('overlay.css'), /body\[data-over\]\[data-over\] \.floor \.overlay3d,/);
  assert.match(read('scene3d.js'), /classList\.toggle\('faces', html\.includes\('<canvas'\)\)/);
});

test('endless animations move opacity and transform only', () => {
  const all = css.map(read).join('\n').replace(/\/\*[\s\S]*?\*\//g, '');
  const endless = new Set([...all.matchAll(/animation:\s*([\w-]+)[^;}]*infinite/g)].map((m) => m[1]));
  assert.ok(endless.size > 5);
  const known = new Set(['av-breathe']); // a dot painted in a canvas's background; stands still while the crew panel is folded away
  for (const name of endless) {
    const at = all.indexOf(`@keyframes ${name} {`);
    assert.ok(at >= 0, name);
    let depth = 0, i = all.indexOf('{', at);
    const from = i;
    do { depth += all[i] === '{' ? 1 : all[i] === '}' ? -1 : 0; i++; } while (depth);
    if (known.has(name)) continue;
    for (const [, prop] of all.slice(from + 1, i).matchAll(/([\w-]+)\s*:/g)) assert.ok(['opacity', 'transform', 'translate', 'scale', 'rotate', 'animation-timing-function'].includes(prop), `${name} animates ${prop}`);
  }
  assert.match(all, /body:not\(\[data-right="crew"\]\) #crew canvas\.av \{ animation-play-state: paused; \}/);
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
