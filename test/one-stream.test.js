'use strict';
// One event stream per page: app.js holds it and hands every message on, the inbox listens.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const PUB = path.join(__dirname, '..', 'public');

test('only app.js opens the event stream', () => {
  const opens = fs.readdirSync(PUB).filter((f) => f.endsWith('.js') && /new EventSource\('\/api\/stream/.test(fs.readFileSync(path.join(PUB, f), 'utf8')));
  assert.deepEqual(opens, ['app.js']);
});

test('the inbox gets every message, and the hello it may have missed', () => {
  const app = fs.readFileSync(path.join(PUB, 'app.js'), 'utf8').replace(/\r\n/g, '\n');
  const inbox = fs.readFileSync(path.join(PUB, 'attention.js'), 'utf8').replace(/\r\n/g, '\n');
  // passed on before app.js acts on it (and so before anything it changes)
  assert.match(app, /window\.factory\.hello = msg;\n\s*window\.dispatchEvent\(new CustomEvent\('factory:stream', \{ detail: msg \}\)\);\n\s*if \(msg\.type === 'hello'/);
  assert.match(inbox, /addEventListener\('factory:stream', \(e\) => take\(e\.detail\)\);/);
  assert.match(inbox, /if \(S && window\.factory\.hello\) take\(\{ \.\.\.window\.factory\.hello, jobs: S\.jobs, live: \[\.\.\.S\.live\] \}\);/);
});
