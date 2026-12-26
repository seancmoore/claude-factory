'use strict';
// The 3D floor is built in slices next to a page that already works, and only when it is looked at.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const PUB = path.join(__dirname, '..', 'public');
const mod = (f) => import(pathToFileURL(path.join(PUB, f)).href);
const read = (f) => fs.readFileSync(path.join(PUB, f), 'utf8').replace(/\r\n/g, '\n');
const fnSource = (src, name) => src.match(new RegExp(`\\n(?:async )?function\\*? ${name}\\([\\s\\S]*?\\n\\}\\n`))[0];

test('inSlices gives the page back between steps, waits for promises and ends with the same result as drain', async () => {
  const { drain, inSlices } = await mod('slices.js');
  const log = [];
  function* build(tag) {
    for (let i = 0; i < 6; i++) { const t = performance.now(); while (performance.now() - t < 4); log.push(tag + i); yield; }
    return (yield Promise.resolve(7)) || 'no wait';
  }
  assert.equal(drain(build('d')), 'no wait');
  // Each pause is one message to itself: a task of its own in a browser. Counted here and not by what else ran in between,
  // because Node may answer several messages in a row before a timer or setImmediate gets its turn.
  const Real = globalThis.MessageChannel;
  let pauses = 0;
  globalThis.MessageChannel = class { constructor() { const c = new Real(), post = c.port2.postMessage.bind(c.port2); c.port2.postMessage = (m) => { pauses++; post(m); }; return c; } };
  const awake = setInterval(() => {}, 1000); // (the pauses alone do not keep Node running)
  try { assert.equal(await inSlices(build('s'), 5), 7); } finally { globalThis.MessageChannel = Real; clearInterval(awake); }
  assert.deepEqual(log.slice(6), ['s0', 's1', 's2', 's3', 's4', 's5']);
  assert.ok(pauses >= 2, `the page got its turn in between (${pauses} times)`);
  await assert.rejects(inSlices((function* () { yield; throw new Error('no floor'); })()), /no floor/);
});

test('the town is the same built in slices and in one go', async () => {
  const src = read('city.js');
  assert.match(src, /if \(!opts\.sliced\) drain\(this\.build\(\)\);/);
  assert.match(read('scene3d.js'), /if \(!opts\.sliced\) drain\(this\.build\(\)\);/);
  // a generator that is called without yield* would silently build nothing
  for (const f of ['scene3d.js', 'city.js']) {
    const s = read(f), gens = [...s.matchAll(/\n  \*(\w+)\(/g)].map((m) => m[1]);
    assert.ok(gens.length);
    for (const g of gens) for (const m of s.matchAll(new RegExp(`(.{0,14})this\\.${g}\\(`, 'g'))) assert.match(m[1], /yield\* $|drain\($|inSlices\($/, `${f}: ${g} is run, not only called`);
    // parts called by name are plain methods
    for (const m of s.matchAll(/for \(const part of \[([^\]]+)\]\)/g)) for (const p of m[1].match(/\w+/g)) assert.ok(!gens.includes('build' + p) && s.includes(`\n  build${p}(`), p);
  }
});

test('the Blueprint never loads the 3D floor; the veil waits for its first real picture', () => {
  const app = read('app.js');
  assert.equal(app.match(/import\('\.\/scene3d\.js'\)/g).length, 1);
  assert.doesNotMatch(app, /from '\.\/scene3d\.js'/);
  assert.match(fnSource(app, 'setView'), /if \(v === '3d'\) load3D\(\);/);
  assert.match(app, /const ready = view === '3d' \? load3D\(\) : Promise\.resolve\(\);/);
  assert.match(fnSource(app, 'veilAfterFirstFrame'), /view !== '3d' \|\| S\.no3d \|\| \(scene3d && scene3d\.drawn > 0\)/);
  assert.match(read('scene3d.js'), /this\.render\(rawDt\); this\.drawn = \(this\.drawn \|\| 0\) \+ 1;/);
});

test('a 3D floor that joins late gets the histories alone, and everything else the page did meanwhile', () => {
  const join = fnSource(read('app.js'), 'join3D');
  assert.match(join, /scenes = \[s3\];[\s\S]*fillFloor\(tr\);[\s\S]*finally \{ scenes = all; \}/);
  for (const k of ['setTheme', 'setNames', 'setBuildingInfo', 'setFocus', 'showBlock', 'setFree', 'selected', 'setStaff', 'setQuality', 'setActive']) assert.ok(join.includes(`s3.${k}`), k);
});
