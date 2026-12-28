// HTTP layer tests. Starts the real server (server/index.js) as a child process on a free port with its own
// temp data and workspace folders, then checks the request guards (Host, x-factory header, Origin, static path
// escapes), a demo shift running from POST /api/jobs to `done`, and deleting the finished shift. No real Claude
// call is ever made: only demo shifts are started.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');
const http = require('node:http');
const { spawn } = require('node:child_process');
const { remove } = require('./rig');

const SERVER = path.join(__dirname, '..', 'server', 'index.js');
// A stand-in for Claude Code that only records that it ran and fails. An empty CLAUDE_BIN is not enough: findClaude()
// then falls back to the developer's real, signed-in claude, so a regressed guard here would start a paid session.
function noClaude(dir) {
  const marker = path.join(dir, 'claude-was-called.txt');
  let bin;
  if (process.platform === 'win32') {
    bin = path.join(dir, 'no-claude.cmd');
    fs.writeFileSync(bin, '@echo called>>"%~dp0claude-was-called.txt"\r\n@exit /b 1\r\n');
  } else {
    bin = path.join(dir, 'no-claude');
    fs.writeFileSync(bin, '#!/bin/sh\necho called >> "$(dirname "$0")/claude-was-called.txt"\nexit 1\n');
    fs.chmodSync(bin, 0o755);
  }
  return { bin, marker };
}

const freePort = () => new Promise((resolve, reject) => {
  const s = net.createServer();
  s.unref();
  s.on('error', reject);
  s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); });
});

// One raw request. `path` is sent exactly as given (no URL normalizing), so ../ and %2f reach the server.
function request(port, { method = 'GET', path: p = '/', headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, method, path: p, headers: { host: `127.0.0.1:${port}`, ...headers } }, (res) => {
      let s = '';
      res.setEncoding('utf8');
      res.on('data', (d) => { s += d; });
      res.on('end', () => {
        let json = null;
        try { json = JSON.parse(s); } catch { /* not json */ }
        resolve({ status: res.statusCode, text: s, json });
      });
    });
    req.on('error', reject);
    if (body !== undefined) req.write(typeof body === 'string' ? body : JSON.stringify(body));
    req.end();
  });
}

async function startServer(t) {
  const port = await freePort();
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cf-http-'));
  const fake = noClaude(tmp);
  const child = spawn(process.execPath, [SERVER], {
    env: { ...process.env, FACTORY_NAMING: 'off', FACTORY_PORT: String(port), FACTORY_DATA: path.join(tmp, 'data'), FACTORY_WORKSPACE: path.join(tmp, 'workspace'), CLAUDE_BIN: fake.bin, FACTORY_DEMO_MAX_SPEED: '20' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let log = '';
  child.stdout.on('data', (d) => { log += d; });
  child.stderr.on('data', (d) => { log += d; });
  t.after(async () => {
    if (child.exitCode == null) {
      const gone = new Promise((r) => child.once('exit', r));
      child.kill();
      await gone;
    }
    const called = fs.existsSync(fake.marker);
    await remove(tmp);
    assert.equal(called, false, 'the server tried to start Claude Code');
  });
  // Poll until it answers instead of guessing how long a cold start takes.
  for (let i = 0; i < 100; i++) {
    if (child.exitCode != null) break;
    try { if ((await request(port, { path: '/api/state' })).status === 200) return { port, origin: `http://127.0.0.1:${port}` }; } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`server did not start on port ${port}:\n${log}`);
}

const mutate = (origin, extra = {}) => ({ 'content-type': 'application/json', 'x-factory': '1', origin, ...extra });

test('http: the request guards refuse foreign hosts, missing headers, foreign origins and path escapes', async (t) => {
  const { port, origin } = await startServer(t);

  const state = await request(port, { path: '/api/state' });
  assert.equal(state.status, 200);
  assert.ok(Array.isArray(state.json.jobs) && Array.isArray(state.json.live), 'state lists jobs and live shifts');
  const home = await request(port, { path: '/' });
  assert.equal(home.status, 200);
  assert.match(home.text, /Claude Factory/);

  // DNS rebinding: any Host that is not this machine is refused, reads included.
  assert.equal((await request(port, { path: '/api/state', headers: { host: 'evil.example:' + port } })).status, 403);
  assert.equal((await request(port, { path: '/', headers: { host: `127.0.0.1:${port + 1}` } })).status, 403);

  // Mutations need x-factory: 1 and, when there is an Origin, a same-origin one.
  const demo = JSON.stringify({ demo: true, prompt: 'find me a jacket', seed: 1 });
  assert.equal((await request(port, { method: 'POST', path: '/api/jobs', headers: { 'content-type': 'application/json', origin }, body: demo })).status, 403, 'no x-factory header');
  assert.equal((await request(port, { method: 'POST', path: '/api/jobs', headers: mutate('https://evil.example'), body: demo })).status, 403, 'foreign Origin');
  assert.equal((await request(port, { method: 'POST', path: '/api/jobs', headers: mutate('not a url'), body: demo })).status, 403, 'unparseable Origin');
  assert.equal((await request(port, { method: 'PUT', path: '/api/settings', headers: mutate('https://evil.example'), body: { idleMinutes: 5 } })).status, 403);
  assert.equal((await request(port, { method: 'DELETE', path: '/api/jobs/x', headers: { origin } })).status, 403);
  assert.equal((await request(port, { path: '/api/state' })).json.jobs.length, 0, 'nothing refused was started');

  // Bad bodies are client errors, not crashes.
  assert.equal((await request(port, { method: 'POST', path: '/api/jobs', headers: mutate(origin), body: '{not json' })).status, 400);
  assert.equal((await request(port, { method: 'POST', path: '/api/jobs', headers: mutate(origin), body: { prompt: '   ' } })).status, 400, 'empty prompt');

  // Static files cannot reach outside public/.
  for (const p of ['/..%2fpackage.json', '/..%2f..%2fserver%2findex.js', '/%2e%2e%2fpackage.json', '/..%5cpackage.json']) {
    const r = await request(port, { path: p });
    assert.ok(r.status === 403 || r.status === 404, `${p} gave ${r.status}`);
    assert.ok(!/"name": "claude-factory"|require\(/.test(r.text), `${p} leaked a file outside public/`);
  }
  assert.equal((await request(port, { path: '/nope.js' })).status, 404);
  assert.equal((await request(port, { path: '/%E0%A4%A' })).status, 400, 'a malformed escape is a client error, not a 500');
});

test('http: a JSON body that is not an object is a 400, not a 500', async (t) => {
  const { port, origin } = await startServer(t);
  for (const body of ['null', '3', '"text"']) {
    const r = await request(port, { method: 'POST', path: '/api/jobs', headers: mutate(origin), body });
    assert.equal(r.status, 400, `${body} gave ${r.status} ${r.text}`);
  }
});

test('http: a demo shift runs to done, its events replay, and it can then be deleted', async (t) => {
  const { port, origin } = await startServer(t);
  const start = await request(port, { method: 'POST', path: '/api/jobs', headers: mutate(origin), body: { demo: true, prompt: 'find me a jacket', seed: 1, speed: 16 } });
  assert.equal(start.status, 200, start.text);
  const id = start.json.job.id;
  assert.ok(/^[\w-]+$/.test(id), 'job id is path safe');
  assert.equal(start.json.job.demo, true);

  const live = await request(port, { path: '/api/state' });
  assert.ok(live.json.live.includes(id), 'the shift is live while it runs');
  assert.equal((await request(port, { method: 'DELETE', path: '/api/jobs/' + id, headers: mutate(origin) })).status, 409, 'a running shift cannot be deleted');

  // About 33 s of demo at speed 16.
  let job = null;
  for (let i = 0; i < 300; i++) {
    const s = await request(port, { path: '/api/state' });
    job = s.json.jobs.find((j) => j.id === id);
    if (job && job.status === 'done' && !s.json.live.includes(id)) break;
    await new Promise((r) => setTimeout(r, 100));
  }
  assert.equal(job && job.status, 'done', 'the demo shift finished');

  const ev = await request(port, { path: `/api/jobs/${id}/events` });
  assert.equal(ev.status, 200);
  const kinds = ev.json.events.map((e) => e.kind);
  assert.equal(kinds[0], 'job.created');
  assert.equal(kinds[kinds.length - 1], 'job.end');
  assert.ok(kinds.includes('worker.spawn') && kinds.includes('job.result'));

  assert.equal((await request(port, { method: 'DELETE', path: '/api/jobs/' + id, headers: mutate(origin) })).status, 200);
  const after = await request(port, { path: '/api/state' });
  assert.ok(!after.json.jobs.some((j) => j.id === id), 'the deleted shift is gone from the list');
  assert.equal((await request(port, { path: `/api/jobs/${id}/events` })).status, 404, 'and so are its events');
});
