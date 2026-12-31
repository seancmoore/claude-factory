'use strict';
// Buttons on narrow windows: the words stay on one line, and the Hiring hall's list and form stack.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = (f) => fs.readFileSync(path.join(__dirname, '..', 'public', f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const page = read('index.html');
const at = (f) => page.indexOf(f);

// The rules of a stylesheet that hold at a window width, in order: [selector, body]
function rulesAt(css, width) {
  const out = [];
  const walk = (s) => {
    for (let i = 0; i < s.length;) {
      const open = s.indexOf('{', i); if (open < 0) return;
      let depth = 1, j = open + 1; for (; j < s.length && depth; j++) depth += s[j] === '{' ? 1 : s[j] === '}' ? -1 : 0;
      const head = s.slice(i, open).split(';').pop().trim(), body = s.slice(open + 1, j - 1); i = j;
      if (!head.startsWith('@')) { out.push([head, body]); continue; }
      if (!head.startsWith('@media')) continue;
      const max = /max-width:\s*(\d+)px/.exec(head), min = /min-width:\s*(\d+)px/.exec(head);
      if ((max || min) && (!max || width <= +max[1]) && (!min || width >= +min[1])) walk(body);
    }
  };
  walk(css); return out;
}
// The value that wins for one plain selector: the last one, over the stylesheets in the order the page loads them
function value(selector, prop, width) {
  const files = ['style.css', 'panels.css', 'overlay.css', 'names.css', 'world.css'].sort((a, b) => at(a) - at(b));
  let v = null;
  for (const [head, body] of files.flatMap((f) => rulesAt(read(f), width))) {
    if (!head.split(',').some((h) => h.trim() === selector)) continue;
    for (const d of body.split(';')) { const k = d.indexOf(':'); if (k > 0 && d.slice(0, k).trim() === prop) v = d.slice(k + 1).trim(); }
  }
  return v;
}

test('hiring hall: the list and the form stack in a narrow window and stand side by side in a wide one', () => {
  for (const w of [320, 390, 1000, 1100]) assert.equal(value('.hall-split', 'grid-template-columns', w), '1fr', `${w}px`);
  for (const w of [1101, 1280, 1600]) assert.match(value('.hall-split', 'grid-template-columns', w), /rem 1fr$/, `${w}px`);
});

test('hiring hall: the row of buttons wraps, the words in a button never do', () => {
  assert.equal(value('.hall-actions', 'flex-wrap', 390), 'wrap');
  assert.equal(value('.hall-actions button', 'white-space', 390), 'nowrap');
});
