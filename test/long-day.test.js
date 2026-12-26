'use strict';
// A page stays open for days while shifts come and go: what belongs to a shift that is over has to be let go of, and a
// panel nobody can see is not kept up to date.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', 'public', f), 'utf8').replace(/\r\n/g, '\n');
const APP = read('app.js'), POR = read('portrait.js');
const fnSource = (src, name) => src.match(new RegExp(`\\n(?:export )?function ${name}\\([\\s\\S]*?\\n\\}\\n`))[0].replace('export ', '');

test('portraits: a canvas that has left the page is let go of, one still on it is not', () => {
  const later = [];
  const { track, tracked } = new Function('setTimeout', `const tracked = new Set(); let trackMax = 200, sweeping = false;${fnSource(POR, 'track')}return { track, tracked };`)((f) => later.push(f));
  const kept = Array.from({ length: 20 }, () => ({ isConnected: true }));
  kept.forEach(track);
  for (let shift = 0; shift < 50; shift++) {
    const faces = Array.from({ length: 60 }, () => ({ isConnected: true }));
    faces.forEach(track);
    for (const c of faces) c.isConnected = false; // the log is emptied for the next shift
    while (later.length) later.shift()();
  }
  assert.ok(tracked.size <= 260, `${tracked.size} canvases held after 50 shifts`);
  for (const c of kept) assert.ok(tracked.has(c));
  assert.match(fnSource(POR, 'paintPortrait'), /\n {2}track\(canvas\);/);
  assert.equal(POR.match(/tracked\.add\(/g).length, 1, 'only through track()');
});

test('portraits: the pictures kept are the ones used last, and no more than a set number', () => {
  const line = (n) => POR.match(new RegExp(`\\nexport (function ${n}\\(.*\\})\\n`))[1];
  const { recent, keep } = new Function(`${line('recent')}\n${line('keep')}\nreturn { recent, keep };`)();
  const m = new Map();
  for (let i = 0; i < 5; i++) keep(m, i, 'p' + i, 5);
  assert.equal(recent(m, 0), 'p0'); // used again: 1 is the oldest now
  keep(m, 5, 'p5', 5);
  assert.deepEqual([...m.keys()], [2, 3, 4, 0, 5]);
  assert.equal(recent(m, 1), undefined);
  assert.doesNotMatch(POR, /\b(?:arts|cache|SKETCH)\.set\(/, 'every picture goes in through keep()');
});
