// The shell (public/layout.js, world.css, index.html): the pure rules, and the promises other modules rely on.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
let orderShape, freeArea, SIZE;
// Node 18 reads a .js test as CommonJS, so the page's modules are loaded here and not with a top import.
const loaded = (async () => {
  ({ orderShape, freeArea, SIZE } = await import('../public/layout.js'));
})();

const read = (f) => fs.readFileSync(path.join(__dirname, '../public', f), 'utf8');
const HTML = read('index.html');

test('the order box takes one of its shapes for every state', async () => {
  await loaded;
  assert.equal(orderShape({}, '', ''), 'compose');
  assert.equal(orderShape({}, 'fold', ''), 'slim');
  assert.equal(orderShape({ block: true, others: true }, '', ''), 'slim', 'over the town while shifts run');
  assert.equal(orderShape({ block: true, others: true }, 'compose', ''), 'compose');
  assert.equal(orderShape({ meta: {}, running: true }, '', ''), 'status');
  assert.equal(orderShape({ meta: {}, running: true }, 'reply', ''), 'reply');
  assert.equal(orderShape({ meta: {}, block: true }, '', ''), 'slim');
  assert.equal(orderShape({ meta: {}, waiting: true }, '', 'read'), 'reply', 'under an open answer you can write back');
  assert.equal(orderShape({ meta: {}, resumable: true }, '', 'read'), 'reply', 'also when the shift has closed itself meanwhile');
  assert.equal(orderShape({ meta: {}, resumable: true }, '', ''), 'status');
  assert.equal(orderShape({ meta: {}, replay: true, resumable: true }, 'reply', ''), 'reply', 'Continue on the replay bar');
  assert.equal(orderShape({ meta: {}, replay: true }, '', ''), 'none', 'the replay bar is there instead');
});

test('open panels take their side of the window, on a phone nothing does', async () => {
  await loaded;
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

test('no panel is see-through glass', async () => {
  await loaded;
  for (const f of fs.readdirSync(path.join(__dirname, '../public')).filter((n) => /\.(css|js)$/.test(n) || n === 'index.html')) {
    const css = read(f).replace(/\/\*[\s\S]*?\*\//g, '');
    assert.ok(!/backdrop-filter\s*:/.test(css), f);
  }
});

test('on a phone the Hiring hall wraps instead of scrolling sideways', () => {
  const css = read('world.css'), at = css.indexOf('/* the Hiring hall on a phone'), phone = css.slice(at, css.indexOf('\n}', at));
  for (const [rule, why] of [
    ['.hall-split > * { min-width: 0; }', 'the factory form is as wide as the window'],
    ['.hall-edit .field > span { white-space: normal; }', 'the long labels'],
    ['.hall-edit .frow { flex-wrap: wrap; }', 'the rows of fields'],
    ['.set-group .set-row { flex-wrap: wrap;', 'a wide control goes under its text'],
    ['#hallTabs button { padding: 0 .5rem; }', 'the four tabs'],
  ]) assert.ok(at > 0 && phone.includes(rule), why);
});

test('every id app.js and the add-ons take from the page is in the page', async () => {
  await loaded;
  const made = ['app.js', 'layout.js', 'attention.js', 'insights.js', 'guard.js', 'problems.js', 'changes.js', 'reports.js', 'palette.js', 'replay-marks.js', 'transcript.js', 'names.js'].map(read).join('\n');
  const have = new Set([...(HTML + made).matchAll(/\bid="([\w-]+)"/g), ...made.matchAll(/\.id = '([\w-]+)'/g), ...made.matchAll(/id: '([\w-]+)'/g)].map((m) => m[1]));
  const missing = [...new Set([...read('app.js').matchAll(/\$\('([\w-]+)'\)/g), ...read('layout.js').matchAll(/\$\('([\w-]+)'\)/g)].map((m) => m[1]))].filter((id) => !have.has(id));
  assert.deepEqual(missing, []);
});

test('the order box waits for its first shape: it is not drawn as one thing and then jumps to another', async () => {
  await loaded;
  assert.match(HTML, /<body class="booting"/);
  assert.match(read('world.css'), /body\.booting :is\(\.order,[^)]*\) \{ visibility: hidden;/);
  assert.match(read('layout.js'), /function settle\(\) \{ if \(!booting\(\)\) return; sync\(\); B\.classList\.remove\('booting'\); \}/);
  assert.match(read('app.js'), /resync\(\{ first: !helloSeen \}\)[^\n]*\.then\(\(\) => layout\.settle\(\)\)/, 'shown once the running shifts are seated');
  assert.match(read('app.js'), /layout = createLayout\(layoutApp\);\n  setTimeout\(layout\.settle, \d+\)/, 'and shown without a server too: the clock starts before the page waits for it');
});

test('a sent order folds the box, the note under an answer keeps its own height, a sign\'s faces are not the floor\'s canvas', async () => {
  await loaded;
  assert.equal([...read('app.js').matchAll(/new Event\('sent'\)/g)].length, 2, 'Send and New shift');
  assert.match(read('layout.js'), /addEventListener\('sent', \(\) => \{ ui\.want = ''; \$\('prompt'\)\.blur\(\); sync\(\); \}\)/);
  assert.match(read('world.css'), /\.words \.wait-note \{ flex: none; \}/);
  assert.match(read('world.css'), /\.f3-label\.shell \.sg canvas\.av \{ position: relative; inset: auto;/);
});
