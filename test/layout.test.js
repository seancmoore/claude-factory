// The shell (public/layout.js, world.css, index.html): the pure rules, and the promises other modules rely on.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { orderShape, freeArea, SIZE } from '../public/layout.js';

const read = (f) => fs.readFileSync(new URL(`../public/${f}`, import.meta.url), 'utf8');
const HTML = read('index.html');

test('the order box takes one of its shapes for every state', () => {
  assert.equal(orderShape({}, '', ''), 'compose');
  assert.equal(orderShape({}, 'fold', ''), 'slim');
  assert.equal(orderShape({ block: true, others: true }, '', ''), 'slim', 'over the town while shifts run');
  assert.equal(orderShape({ block: true, others: true }, 'compose', ''), 'compose');
  assert.equal(orderShape({ meta: {}, running: true }, '', ''), 'status');
  assert.equal(orderShape({ meta: {}, running: true }, 'reply', ''), 'reply');
  assert.equal(orderShape({ meta: {}, block: true }, '', ''), 'slim');
  assert.equal(orderShape({ meta: {}, waiting: true }, '', 'read'), 'reply', 'under an open answer you can write back');
  assert.equal(orderShape({ meta: {}, replay: true }, '', ''), 'none', 'the replay bar is there instead');
});

test('open panels take their side of the window, on a phone nothing does', () => {
  const at = (o) => freeArea({ w: 1600, h: 1000, r: 16, left: '', right: '', rail: false, order: 'status', orderH: 70, ...o });
  assert.deepEqual([at({}).l, at({}).r], [0, 0]);
  assert.equal(at({ left: 'talk' }).l, Math.round((SIZE.gap + SIZE.talk) * 16));
  assert.ok(at({ left: 'read' }).l > at({ left: 'talk' }).l);
  assert.ok(at({ right: 'worker' }).r > at({ right: 'crew' }).r && at({ right: 'crew' }).r > at({ rail: true }).r);
  for (const left of ['', 'talk', 'read']) for (const right of ['', 'crew', 'worker']) {
    const f = freeArea({ w: 400, h: 860, r: 14.5, left, right, rail: true, order: 'status', orderH: 70 });
    assert.equal(f.l + f.r, 0);
  }
});

test('no panel is see-through glass', () => {
  for (const f of fs.readdirSync(new URL('../public/', import.meta.url)).filter((n) => /\.(css|js)$/.test(n) || n === 'index.html')) {
    const css = read(f).replace(/\/\*[\s\S]*?\*\//g, '');
    assert.ok(!/backdrop-filter\s*:/.test(css), f);
  }
});

test('every id app.js and the add-ons take from the page is in the page', () => {
  const made = ['app.js', 'layout.js', 'attention.js', 'insights.js', 'guard.js', 'problems.js', 'changes.js', 'reports.js', 'palette.js', 'replay-marks.js', 'transcript.js', 'names.js'].map(read).join('\n');
  const have = new Set([...(HTML + made).matchAll(/\bid="([\w-]+)"/g), ...made.matchAll(/\.id = '([\w-]+)'/g), ...made.matchAll(/id: '([\w-]+)'/g)].map((m) => m[1]));
  const missing = [...new Set([...read('app.js').matchAll(/\$\('([\w-]+)'\)/g), ...read('layout.js').matchAll(/\$\('([\w-]+)'\)/g)].map((m) => m[1]))].filter((id) => !have.has(id));
  assert.deepEqual(missing, []);
});

test('a sent order folds the box, the note under an answer keeps its own height, a sign\'s faces are not the floor\'s canvas', () => {
  assert.equal([...read('app.js').matchAll(/new Event\('sent'\)/g)].length, 2, 'Send and New shift');
  assert.match(read('layout.js'), /addEventListener\('sent', \(\) => \{ ui\.want = ''; \$\('prompt'\)\.blur\(\); sync\(\); \}\)/);
  assert.match(read('world.css'), /\.words \.wait-note \{ flex: none; \}/);
  assert.match(read('world.css'), /\.f3-label\.shell \.sg canvas\.av \{ position: relative; inset: auto;/);
});
