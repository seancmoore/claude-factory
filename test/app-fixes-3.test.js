// Audit pass 3 regressions for public/app.js and public/md.js. md.js is pure and run as a module; app.js needs a
// DOM, so its fixes are run from their own source where they are pure, and otherwise pinned by the code that carries them.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const APP = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8').replace(/\r\n/g, '\n');
const loadMd = () => import('data:text/javascript;base64,' + fs.readFileSync(path.join(__dirname, '..', 'public', 'md.js')).toString('base64'));

function fnSource(name) {
  const m = APP.match(new RegExp(`(?:async )?function ${name}\\([\\s\\S]*?\\n}\\n`));
  assert.ok(m, `${name} not found in app.js`);
  return m[0];
}

test('md: a link with parentheses in its URL keeps the whole URL and leaves no stray paren', async () => {
  const { md } = await loadMd();
  const html = md('See [Python](https://en.wikipedia.org/wiki/Python_(programming_language)) now.');
  assert.match(html, /href="https:\/\/en\.wikipedia\.org\/wiki\/Python_\(programming_language\)"/);
  assert.match(html, /<\/a> now\./);
  // plain links, a following parenthetical and escaping still behave
  const h2 = md('[x](https://a.b/c) (note) [q](https://x.y/a"b) [bad](javascript:alert(1))');
  assert.match(h2, /href="https:\/\/a\.b\/c"[^>]*>x<\/a> \(note\)/);
  assert.match(h2, /href="https:\/\/x\.y\/a&quot;b"/);
  assert.doesNotMatch(h2, /href="javascript/);
});

test('demo: startDemo has its own in-flight guard and disables both demo buttons', () => {
  const src = fnSource('startDemo');
  assert.match(src, /if \(demoStarting\) return;/);
  assert.match(src, /demoStarting = true/);
  assert.match(src, /btnDemo2/);
  // simulate two clicks against the guard: the second sees the flag and returns before any POST
  let posts = 0;
  let release;
  const fn = new Function('S', '$', 'startDemoOnce', `let demoStarting = false; ${src}; return startDemo;`)(
    {}, () => ({ disabled: false }), () => { posts++; return new Promise((r) => (release = r)); });
  const a = fn(); const b = fn();
  assert.equal(posts, 1);
  release();
  return Promise.all([a, b]);
});

test('crew cap: a saved cap above the slider range becomes 32, not no cap', () => {
  const line = APP.match(/const crewSlider = .*\n/);
  assert.ok(line);
  const crewSlider = new Function(`${line[0]}; return crewSlider;`)();
  assert.equal(crewSlider(40), 32);
  assert.equal(crewSlider(64), 32);
  assert.equal(crewSlider(6), 6);
  assert.equal(crewSlider(0), 33); // 0 = no cap = the slider's far right
  assert.doesNotMatch(APP, /maxWorkers === 0 \? 33 :/);
  assert.match(APP, /id="pfMax" type="number" min="0" max="32"/);
});

test('cost: usage after the last reported cost keeps the header and roster an estimate', () => {
  assert.match(APP, /case 'foreman\.usage':\s*\n\s*st\.costTail = true;/);
  assert.match(APP, /st\.cost = ev\.costUsd;\s*\n\s*st\.costTail = false;/);
  assert.match(APP, /st\.cost != null && !live && !st\.costTail/);
});

test('time: an ended shift shows its wall-clock length, not one turn\'s duration_ms', () => {
  const src = fnSource('renderStatus');
  assert.doesNotMatch(src, /durationMs != null && S\.ended/);
});

test('replay: the frame step is clamped so a hidden tab does not dump the replay at once', () => {
  assert.match(fnSource('replayTick'), /Math\.min\(250,/);
});

test('replay: seek keeps the selected worker', () => {
  const src = fnSource('seek');
  assert.match(src, /const prev = S\.selected/);
  assert.match(src, /selectWorker\(prev\)/);
});

test('detail panel: tool rows reuse cached HTML until status, preview or open state change', () => {
  const src = fnSource('timelineHtml');
  let calls = 0;
  const fn = new Function('S', 'STATIONS', 'esc', 'icon', 'toolIcon', 'JSON', `${src}; return timelineHtml;`)(
    { workers: new Map() }, { switchboard: { tint: '#fff' } }, (s) => String(s), (n) => `<i>${n}</i>`, () => 'file',
    { stringify: (v) => { calls++; return JSON.stringify(v); } });
  const items = [{ kind: 'tool', name: 'Read', summary: 'a', input: { p: 1 }, status: 'running' }];
  const a = fn(items, new Set());
  fn(items, new Set());
  assert.equal(calls, 1);
  items[0].status = 'ok'; items[0].preview = 'done';
  const b = fn(items, new Set());
  assert.equal(calls, 2);
  assert.notEqual(a, b);
  fn(items, new Set(['0']));
  assert.equal(calls, 3);
});
