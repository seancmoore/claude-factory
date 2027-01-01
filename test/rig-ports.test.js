'use strict';
// Tests run side by side, several files at once and sometimes the whole suite twice. A rig (rig.js) must never get another one's
// port, and its clean-up must leave a server alone that is not its own.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const path = require('path');
const { spawn, execFile } = require('child_process');
const { rig } = require('./rig');

// Another test file: a rig whose first try is the port that this number leads to. Prints the port it got and cleans up.
const OTHER = `const real = Math.random; let first = true; Math.random = () => (first ? (first = false, Number(process.argv[2])) : real());
const after = [];
require(process.argv[1]).rig({ after: (f) => after.push(f) }).then(async (r) => { for (const f of after) await f(); console.log('port ' + r.port); });`;
const firstTry = async (n, fn) => { const real = Math.random; Math.random = () => { Math.random = real; return n; }; try { return await fn(); } finally { Math.random = real; } };

test('a port stays with its rig while the server is down: no rig in this or another file gets it', async (t) => {
  const n = Math.random(), a = await firstTry(n, () => rig(t));
  await a.kill(); // as in the middle of a restart: the port itself is free now
  const other = new Promise((done, fail) => { execFile(process.execPath, ['-e', OTHER, path.join(__dirname, 'rig.js'), String(n)], { windowsHide: true }, (e, out) => (e ? fail(e) : done(Number(/port (\d+)/.exec(out)[1])))); });
  assert.notEqual(await other, a.port, 'another file');
  const b = await firstTry(n, () => rig(t));
  assert.notEqual(b.port, a.port, 'this file');
  await a.boot();
  assert.equal((await a.state()).defaultCwd, a.dir);
  assert.equal((await b.state()).defaultCwd, b.dir);
});

test('the clean-up of a rig stops nothing on a server that is not its own', async (t) => {
  const after = [], r = await rig({ after: (f) => after.push(f) });
  await r.kill();
  // Another factory on the same port, at work: the process it says it is, an order and a session.
  const asked = [], its = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore', windowsHide: true });
  const server = http.createServer((req, res) => {
    if (req.method !== 'GET') asked.push(req.url);
    res.end(JSON.stringify({ pid: its.pid, defaultCwd: path.join(r.dir, '..', 'another'), standing: [{ id: 'order' }], live: ['session'] }));
  });
  t.after(() => { its.kill(); server.closeAllConnections?.(); server.close(); });
  await new Promise((done, fail) => { server.once('error', fail).listen(r.port, '127.0.0.1', done); });
  r.closeMs = 1000;
  const failed = await after[0]().then(() => null, (e) => e);
  await new Promise((done) => { setTimeout(done, 300); }); // the word that a process has ended comes a moment later
  assert.deepEqual(asked, [], 'told to stop nothing');
  assert.ok(its.exitCode == null && its.signalCode == null, 'and not ended');
  assert.equal(failed, null, 'its own server is gone, so the test it belongs to does not fail');
});
