'use strict';
// The Shift log and its plans ("Auto-resume at") in a narrow window: the words get the whole width and wrap, the buttons go
// under them. In a low one the sheet scrolls as one. Run: node --test test/shift-log-narrow.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const css = fs.readFileSync(path.join(__dirname, '..', 'public', 'panels.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
// The rules outside every @media, and those of the max-width and max-height blocks that hold at this size: [selectors, body], in order
function rulesAt(width, height) {
  const out = [];
  const walk = (s) => {
    for (const m of s.matchAll(/([^{}]+)\{((?:[^{}]|\{[^{}]*\})*)\}/g)) {
      const head = m[1].trim(), max = /^@media \(max-(width|height): (\d+)px\)$/.exec(head);
      if (max) { if ((max[1] === 'width' ? width : height) <= +max[2]) walk(m[2]); } else if (!head.startsWith('@')) out.push([head.split(',').map((x) => x.trim()), m[2]]);
    }
  };
  walk(css); return out;
}
// The last value written for exactly this selector
function value(selector, prop, width, height = 800) {
  let v;
  for (const [heads, body] of rulesAt(width, height)) if (heads.includes(selector)) for (const d of body.split(';')) { const [k, ...x] = d.split(':'); if (k.trim() === prop) v = x.join(':').trim(); }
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

test('a low window, a phone held sideways: title, plans and shifts scroll as one sheet, and every button is seen', () => {
  for (const [w, h] of [[844, 390], [667, 375], [932, 430]]) {
    assert.equal(value('body > #shifts > .sheet-card', 'overflow-y', w, h), 'auto', `${w}x${h}`);
    for (const s of ['#shifts .sched', '#shifts .shift-list']) {
      assert.equal(value(s, 'overflow', w, h), 'visible', `${s} at ${w}x${h}: no second scroll inside the first`);
      assert.equal(value(s, 'flex', w, h), 'none', `${s} at ${w}x${h}: the plans do not squeeze the shifts`);
      assert.equal(value(s, 'max-height', w, h), 'none', `${s} at ${w}x${h}`);
    }
    assert.equal(value('#shifts .panel-head', 'position', w, h), 'sticky', `${w}x${h}: Close stays in reach`);
    const z = (s) => +(value('#shifts ' + s, 'z-index', w, h) ?? value(s, 'z-index', w, h)) || 0; // auto counts as 0
    assert.ok(z('.panel-head') > z('.sl-day'), `${w}x${h}: the day headings pass under the title and Close`);
    assert.equal(value('body > #shifts > .sheet-card', 'scroll-padding-block', w, h), '4rem .5rem', `${w}x${h}: the focus never stops under the title`);
    assert.equal(value('.srow .more', 'opacity', w, h), '1', `${w}x${h}: Delete is seen, not only tapped`);
  }
  for (const [w, h] of [[1280, 800], [1366, 768], [390, 844]]) assert.equal(value('body > #shifts > .sheet-card', 'overflow-y', w, h), undefined, `${w}x${h} stays as it was`);
});

test('a wide window of any height: many plans scroll, and the shifts keep room for a day and two rows', () => {
  for (const [w, h] of [[1366, 768], [1280, 600], [1280, 800], [1920, 1080], [900, 560]]) {
    assert.equal(value('.sched', 'overflow-y', w, h), 'auto', `${w}x${h}`);
    assert.equal(value('.sched', 'min-height', w, h), '0', `${w}x${h}: the plans give way`);
    assert.equal(value('.shift-list', 'flex', w, h), '1 0 10rem', `${w}x${h}: the shifts do not`);
  }
});

test('a plan whose title is one long word stays inside its card, narrow or wide', () => {
  for (const w of [...PHONES, 1280]) assert.equal(value('.sched-row .sr-meta', 'overflow-wrap', w), 'anywhere', `${w}px`);
});
