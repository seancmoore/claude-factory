// Test-harness regressions (audit pass 3). The spawned-server tests point CLAUDE_BIN at a stub that only records
// that it ran, because an empty or missing CLAUDE_BIN makes findClaude() fall back to the developer's real, signed-in
// Claude Code. This checks the stub is what the server actually picks, and that a real (non-demo) shift trips it, so
// the "never called" asserts in guard / tests-fixes-1 / tests-fixes-2 are meaningful.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');
const http = require('node:http');
const { spawn, spawnSync } = require('node:child_process');

const SERVER = path.join(__dirname, '..', 'server', 'index.js');
const IS_WIN = process.platform === 'win32';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const freePort = () => new Promise((resolve, reject) => {
  const s = net.createServer();
  s.unref();
  s.on('error', reject);
  s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); });
});

function noClaude(dir) {
  const marker = path.join(dir, 'claude-was-called.txt');
  let bin;
  if (IS_WIN) {
    bin = path.join(dir, 'no-claude.cmd');
    fs.writeFileSync(bin, '@echo called>>"%~dp0claude-was-called.txt"\r\n@exit /b 1\r\n');
  } else {
    bin = path.join(dir, 'no-claude');
    fs.writeFileSync(bin, '#!/bin/sh\necho called >> "$(dirname "$0")/claude-was-called.txt"\nexit 1\n');
    fs.chmodSync(bin, 0o755);
  }
  return { bin, marker };
}

function request(port, method, p, body) {
  return new Promise((resolve, reject) => {
    const data = body ? JSON.stringify(body) : '';
    const r = http.request({ host: '127.0.0.1', port, method, path: p, headers: { 'x-factory': '1', origin: `http://127.0.0.1:${port}`, 'content-type': 'application/json', 'content-length': Buffer.byteLength(data) } }, (res) => {
      let s = '';
      res.on('data', (d) => { s += d; });
      res.on('end', () => { let b = s; try { b = JSON.parse(s); } catch { /* text */ } resolve({ status: res.statusCode, body: b }); });
    });
    r.on('error', reject);
    r.end(data);
  });
}

async function startServer(t, envFor) {
  const port = await freePort();
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cf-tf3-'));
  const ws = path.join(tmp, 'ws');
  fs.mkdirSync(ws);
  const fake = noClaude(tmp);
  const proc = spawn(process.execPath, [SERVER], {
    env: { ...process.env, FACTORY_NAMING: 'off', FACTORY_PORT: String(port), FACTORY_DATA: path.join(tmp, 'data'), FACTORY_WORKSPACE: ws, CLAUDE_BIN: fake.bin, FACTORY_DEMO_MAX_SPEED: '40', ...(envFor ? envFor(tmp) : {}) },
    stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
  });
  let log = '';
  proc.stdout.on('data', (d) => { log += d; });
  proc.stderr.on('data', (d) => { log += d; });
  const exited = new Promise((r) => (proc.exitCode != null ? r() : proc.once('exit', r)));
  t.after(async () => {
    if (proc.exitCode == null) {
      if (IS_WIN) spawnSync('taskkill', ['/pid', String(proc.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
      else proc.kill();
      await exited;
    }
    fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  });
  for (let i = 0; i < 300 && !log.includes('Using Claude Code at') && proc.exitCode == null; i++) await wait(50);
  assert.ok(log.includes('is open at'), 'server started: ' + log);
  return { port, ws, fake, proc, get log() { return log; } };
}

test('the server picks the no-claude stub, and a real shift runs it instead of the real Claude Code', async (t) => {
  const s = await startServer(t);
  assert.ok(s.log.includes(s.fake.bin), 'the server reports the stub as its Claude Code:\n' + s.log);
  const r = await request(s.port, 'POST', '/api/jobs', { prompt: 'hello', cwd: s.ws });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const t0 = Date.now();
  while (!fs.existsSync(s.fake.marker) && Date.now() - t0 < 15000) await wait(100);
  assert.ok(fs.existsSync(s.fake.marker), 'the stub recorded the call, so "never called" checks can see a regression');
});

test('a demo shift never runs the stub', async (t) => {
  const s = await startServer(t);
  const r = await request(s.port, 'POST', '/api/jobs', { demo: true, prompt: 'hello', seed: 1, speed: 40 });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const id = r.body.job.id;
  const t0 = Date.now();
  for (;;) {
    const st = (await request(s.port, 'GET', '/api/state')).body;
    if (!st.live.includes(id)) break;
    assert.ok(Date.now() - t0 < 40000, 'demo finished');
    await wait(200);
  }
  assert.equal(fs.existsSync(s.fake.marker), false);
});
