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

test('no frame is asked for by a replay that is not playing, and the floor watch makes no text', () => {
  const tick = fnSource(APP, 'replayTick');
  assert.match(tick, /!R\.playing\) \{ replaying = false; return; \}/);
  assert.doesNotMatch(APP, /\nrequestAnimationFrame\(replayTick\);/);
  const watch = fnSource(APP, 'watchFloorCounts');
  assert.doesNotMatch(watch, /\+=/);
  assert.match(watch, /if \(moved\)/);
});

test('the folded crew list is left alone until somebody is hired or it opens', () => {
  let reads = 0;
  const S = { order: ['a', 'b'], workers: new Map([['a', {}], ['b', {}]]) };
  const cards = new Map([['a', {}], ['b', {}]]), document = { body: { dataset: { right: '' } } };
  const run = new Function('S', 'rosterCards', 'document', '$', `const crewShown = () => document.body.dataset.right === 'crew';${fnSource(APP, 'renderRoster')}return renderRoster;`)(S, cards, document, () => { reads++; throw new Error('drawn'); });
  run(1, {});
  assert.equal(reads, 0);
  S.order.push('c'); // hired: Find and Problems look for the card
  assert.throws(() => run(1, {}), /drawn/);
  S.order.pop(); document.body.dataset.right = 'crew';
  assert.throws(() => run(1, {}), /drawn/);
  assert.match(read('layout.js'), /if \(opens\) A\.crewOpens\?\.\(\);/);
});

test('the folded conversation is neither measured, scrolled nor painted; it catches up as it opens', () => {
  const src = fnSource(APP, 'logEntry');
  let measured = 0, painted = [];
  const log = { get scrollHeight() { measured++; return 900; }, get clientHeight() { measured++; return 300; }, scrollTop: 600, appendChild() {} };
  const canvas = { closest: (q) => (q === '#log' ? log : null) };
  const el = { style: {}, classList: { add() {} }, querySelector: () => canvas, querySelectorAll: () => [canvas], addEventListener() {} };
  const document = { body: { dataset: { left: '' } }, createElement: () => el };
  const make = new Function('document', '$', 'S', 'stagger', 'paintAvatarsNow', 'queueAvatar', 'prof', `let logPinned = true; const avLater = new Set(), avQ = new Set(), wordsShown = () => !!document.body.dataset.left;${src}${fnSource(APP, 'paintAvatars')}return { logEntry, avLater };`);
  const page = make(document, () => (Object.assign(log, { classList: { add() {} } })), { instant: false }, () => {}, () => {}, (c) => painted.push(c), null);
  page.logEntry('ret', '<canvas class="av">');
  assert.equal(measured, 0);
  assert.equal(painted.length, 0);
  assert.deepEqual([...page.avLater], [canvas]);
  document.body.dataset.left = 'talk';
  page.logEntry('ret', '<canvas class="av">');
  assert.ok(measured > 0);
  assert.equal(painted.length, 1);
  assert.match(fnSource(APP, 'openWords'), /if \(logPinned\) L\.scrollTop = L\.scrollHeight;/);
  assert.match(fnSource(APP, 'resetPanels'), /avLater\.clear\(\);/, 'a shift that left the panels takes its faces along');
  assert.match(read('layout.js'), /if \(left && !wasLeft\) A\.wordsOpen\?\.\(\);/);
});

test('a change of staff repaints every face in sight; those in the folded conversation follow as it opens', () => {
  const face = (name, top, inLog, more = {}) => ({ name, isConnected: true, closest: (q) => (q === '#log' ? inLog : null), getBoundingClientRect: () => ({ top, bottom: top + 40 }), ...more });
  const log = { scrollTop: 0, scrollHeight: 5000, getBoundingClientRect: () => ({ top: 0, bottom: 800 }) };
  // the conversation comes first in the document, the order box and the crew list after it
  const near = face('near', 700, log), far = face('far', -3000, log), gone = face('gone', 100, log, { isConnected: false });
  const order = face('order box', 900, null), crew = face('crew', 200, null);
  const document = { body: { dataset: { left: '' } }, querySelectorAll: () => [near, far, gone, order, crew] };
  const queued = [], atOnce = [];
  const run = new Function('document', '$', 'S', 'queueAvatar', 'paintAvatarsNow', 'updateFold', 'prof', `let logPinned = true; const avLater = new Set(), avQ = new Set(), wordsShown = () => !!document.body.dataset.left;${fnSource(APP, 'paintAvatars')}${fnSource(APP, 'openWords')}return { paintAvatars, openWords, avLater };`)(
    document, () => log, { instant: false }, (c) => queued.push(c.name), (cs) => atOnce.push(...cs.map((c) => c.name)), () => {}, null);
  run.paintAvatars(document);
  assert.deepEqual(queued, ['order box', 'crew']);
  assert.deepEqual([...run.avLater].map((c) => c.name), ['near', 'far', 'gone']);
  document.body.dataset.left = 'talk';
  run.openWords();
  assert.equal(log.scrollTop, 5000, 'at the newest line');
  assert.deepEqual(atOnce, ['near'], 'what is in sight is there in the first frame');
  assert.deepEqual(queued, ['order box', 'crew', 'far'], 'the rest a few a frame, and nothing for a row that has left');
  assert.equal(run.avLater.size, 0);
});

test('a detail panel is not framed anew for what changes with every step', () => {
  for (const f of ['renderForemanDetail', 'renderWorkerDetail']) {
    const frame = fnSource(APP, f).match(/const html = `([\s\S]*?)`;\n/)[1];
    assert.doesNotMatch(frame, /f\.answer|f\.hired|mdOnce|activityOf|w\.says/, f);
    assert.match(frame, /data-p="/, f);
  }
  const status = fnSource(APP, 'renderStatus');
  assert.doesNotMatch(status, /\.innerHTML =|\.textContent =/, 'words written again are a new text node and a new layout');
});

test('a sheet that is closed does not keep what it read', () => {
  assert.match(fnSource(read('transcript.js'), 'closeTranscript'), /st\.data = null; \$q\('#txBody'\)\.replaceChildren\(\);/);
  assert.match(read('changes.js'), /if \(state\.cache\.size > 4\) state\.cache\.delete\(/);
});

test('the breathing dot of a worker is a layer of its own, not a canvas painted again every frame', () => {
  const css = read('panels.css');
  assert.doesNotMatch(css, /canvas\.av[^{}]*\[data-st="working"\][^{}]*\{[^}]*animation/);
  assert.match(css, /\.pw\.run::after \{[^}]*animation: cf-breathe/);
  assert.equal(APP.match(/<i class="pw\$\{breathes\(w\)\}"><canvas/g).length, 2, 'the crew list and the Foreman\'s hires');
});
