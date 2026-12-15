// Audit pass 1 regressions for the app area. md.js is DOM-free, so it runs in node. Every md() call runs in a
// worker with a time limit: the old renderer looped forever (and grew memory) on a pipe row with no separator.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { Worker } = require('node:worker_threads');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'public', 'md.js')).toString('base64');

// Renders every input in one worker; rejects if it does not finish within ms.
function mdAll(inputs, ms = 3000) {
  const code = `
    const { parentPort, workerData } = require('node:worker_threads');
    import('data:text/javascript;base64,${SRC}').then(({ md }) => parentPort.postMessage(workerData.map((s) => md(s))),
      (e) => parentPort.postMessage({ error: e.message }));`;
  return new Promise((resolve, reject) => {
    const w = new Worker(code, { eval: true, workerData: inputs });
    // The clock starts once the worker is up: a cold worker start on a loaded machine (the whole suite runs in
    // parallel) is not md() hanging.
    let timer = null;
    w.once('online', () => { timer = setTimeout(() => { w.terminate(); reject(new Error(`md() did not return within ${ms} ms`)); }, ms); });
    w.once('message', (m) => { clearTimeout(timer); w.terminate(); m && m.error ? reject(new Error(m.error)) : resolve(m); });
    w.once('error', (e) => { clearTimeout(timer); reject(e); });
  });
}
const md1 = async (s) => (await mdAll([s]))[0];

test('md: a pipe row with no separator is a paragraph, never a hang', async () => {
  const [a, b, c, d] = await mdAll([
    'Results:\n| only row |\ndone',
    'ok\n\n| a | b |',
    '|---|---\n| a | b |\n|---|---',
    '| a | b |\n|---|---|',
  ]);
  assert.equal(a, '<p>Results:<br>| only row |<br>done</p>');
  assert.equal(b, '<p>ok</p><p>| a | b |</p>');
  assert.match(c, /^<p>/);
  assert.match(d, /<table>/);
});

test('md: a real table after a paragraph line still renders as a table', async () => {
  const html = await md1('Intro\n| h1 | h2 |\n|---|---|\n| 1 | 2 |');
  assert.equal(html, '<p>Intro</p><div class="md-table"><table><thead><tr><th>h1</th><th>h2</th></tr></thead><tbody><tr><td>1</td><td>2</td></tr></tbody></table></div>');
});

test('md: fuzzed input always returns', async () => {
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const parts = ['|', '| a |', '|---|', '```', '# h', '- x', '1. y', '> q', '', ' ', '*', '**', '`', 'text', '[l](http://x)'];
  const inputs = [];
  for (let n = 0; n < 400; n++) {
    const lines = [];
    for (let k = 0, len = 1 + Math.floor(rnd() * 8); k < len; k++) lines.push(parts[Math.floor(rnd() * parts.length)] + (rnd() < 0.3 ? parts[Math.floor(rnd() * parts.length)] : ''));
    inputs.push(lines.join('\n'));
  }
  const out = await mdAll(inputs, 5000);
  assert.equal(out.length, inputs.length);
});

test('md: emphasis never runs inside code spans or link URLs', async () => {
  assert.equal(await md1('Use `src/**/*.ts` and `*.js` files'), '<p>Use <code>src/**/*.ts</code> and <code>*.js</code> files</p>');
  assert.equal(await md1('[x](http://a*b*c)'), '<p><a href="http://a*b*c" target="_blank" rel="noopener noreferrer">x</a></p>');
  assert.equal(await md1('**bold** and *em* and [**l**](https://x.y)'), '<p><strong>bold</strong> and <em>em</em> and <a href="https://x.y" target="_blank" rel="noopener noreferrer"><strong>l</strong></a></p>');
  assert.equal(await md1('<b>"x"</b> `<i>`'), '<p>&lt;b&gt;&quot;x&quot;&lt;/b&gt; <code>&lt;i&gt;</code></p>');
});
