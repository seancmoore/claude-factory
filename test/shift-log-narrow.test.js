'use strict';
// The Shift log and its plans ("Auto-resume at") in a narrow window: the words get the whole width and wrap, the buttons go
// under them. Run: node --test test/shift-log-narrow.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const css = fs.readFileSync(path.join(__dirname, '..', 'public', 'panels.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
// The rules outside every @media, and those of the max-width blocks that hold at this width: [selectors, body], in order
function rulesAt(width) {
  const out = [];
  const walk = (s) => {
    for (const m of s.matchAll(/([^{}]+)\{((?:[^{}]|\{[^{}]*\})*)\}/g)) {
      const head = m[1].trim(), max = /^@media \(max-width: (\d+)px\)$/.exec(head);
      if (max) { if (width <= +max[1]) walk(m[2]); } else if (!head.startsWith('@')) out.push([head.split(',').map((x) => x.trim()), m[2]]);
    }
  };
  walk(css); return out;
}
// The last value written for exactly this selector
function value(selector, prop, width) {
  let v;
  for (const [heads, body] of rulesAt(width)) if (heads.includes(selector)) for (const d of body.split(';')) { const [k, ...x] = d.split(':'); if (k.trim() === prop) v = x.join(':').trim(); }
  return v;
}
const PHONES = [320, 360, 390];

test('every kind of row: the words take the whole width, crew and buttons go under them', () => {
  for (const w of PHONES) {
    assert.equal(value('.srow', 'flex-wrap', w), 'wrap', `${w}px`);
    assert.equal(value('.srow .tt', 'flex-basis', w), '100%', `${w}px`);
    assert.equal(value('.srow .tt', 'order', w), '-1', `${w}px`);
    assert.equal(value('.srow .acts', 'flex-wrap', w), 'wrap', `${w}px: more buttons than fit on one line`);
    assert.equal(value('.sched-row .acts', 'flex-basis', w), '100%', `${w}px: a plan, a standing order`);
  }
  assert.equal(css.includes(':has(.wst.paused)'), false, 'not only the paused ones');
});

test('title, time of a plan, tags and every status word wrap instead of being cut off', () => {
  for (const w of PHONES) {
    for (const s of ['.srow .tt b', '.srow .tt .ttl', '.srow .tag', '.srow .sr-meta .wst']) {
      assert.equal(value(s, 'white-space', w), 'normal', `${s} at ${w}px`);
      assert.equal(value(s, 'overflow-wrap', w), 'anywhere', `${s} at ${w}px`);
    }
    for (const s of ['.srow .tag', '.srow .sr-meta .wst']) assert.equal(value(s, 'flex', w), '0 1 auto', `${s} at ${w}px`);
  }
});

test('the quiet buttons are seen where there is no hover', () => {
  for (const w of PHONES) assert.equal(value('.srow .more', 'opacity', w), '1', `${w}px`);
  assert.equal(value('.srow .more', 'opacity', 1280), '0');
});

test('the sheet is as wide as the phone, and many plans scroll instead of pushing the shifts out', () => {
  for (const w of PHONES) {
    assert.equal(value('body > #shifts > .sheet-card', 'width', w), '100vw', `${w}px`);
    assert.equal(value('.sched', 'overflow-y', w), 'auto', `${w}px`);
    assert.equal(value('.sched', 'max-height', w), '45%', `${w}px`);
  }
});

test('a wide window keeps its one line', () => {
  assert.equal(value('.srow', 'flex-wrap', 1280), undefined);
  assert.equal(value('.srow .tt', 'flex-basis', 1280), undefined);
  assert.equal(value('.srow .tt .ttl', 'white-space', 1280), 'nowrap');
});

test('a plan whose title is one long word stays inside its card, narrow or wide', () => {
  for (const w of [...PHONES, 1280]) assert.equal(value('.sched-row .sr-meta', 'overflow-wrap', w), 'anywhere', `${w}px`);
});
