// Shift limits: server/guard.js (pure) and the server wiring (demo shifts with a guard, live raise, settings).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const net = require('net');
const { spawn, spawnSync } = require('child_process');
const g = require('../server/guard');

const ROOT = path.join(__dirname, '..');
const IS_WIN = process.platform === 'win32';
// A port the OS says is free right now (listen on 0), so parallel test runs and other local apps never collide.
const freePort = () => new Promise((resolve, reject) => {
  const srv = net.createServer();
  srv.unref();
  srv.on('error', reject);
  srv.listen(0, '127.0.0.1', () => { const { port } = srv.address(); srv.close(() => resolve(port)); });
});
// A stand-in for Claude Code that only records that it ran and fails. An empty or missing CLAUDE_BIN is not enough:
// findClaude() then falls back to the developer's real, signed-in claude, so a regressed guard would spend money.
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

// ---------- pure ----------
test('normalizeGuard defaults, clamps and drops junk', () => {
  assert.deepEqual(g.normalizeGuard(), { maxCostUsd: 0, maxTokens: 0, maxMinutes: 0 });
  assert.deepEqual(g.normalizeGuard(null), { maxCostUsd: 0, maxTokens: 0, maxMinutes: 0 });
  assert.deepEqual(g.normalizeGuard({ maxCostUsd: 'abc', maxTokens: {}, maxMinutes: true }), { maxCostUsd: 0, maxTokens: 0, maxMinutes: 0 });
  assert.deepEqual(g.normalizeGuard({ maxCostUsd: -5, maxTokens: -1, maxMinutes: NaN }), { maxCostUsd: 0, maxTokens: 0, maxMinutes: 0 });
  assert.deepEqual(g.normalizeGuard({ maxCostUsd: 5000, maxTokens: 1e9, maxMinutes: 99999 }), { maxCostUsd: 1000, maxTokens: 50e6, maxMinutes: 1440 });
  assert.deepEqual(g.normalizeGuard({ maxCostUsd: '4.999', maxTokens: '200000.4', maxMinutes: 45 }), { maxCostUsd: 5, maxTokens: 200000, maxMinutes: 45 });
  assert.equal(g.hasCaps(g.normalizeGuard({})), false);
  assert.equal(g.hasCaps(g.normalizeGuard({ maxMinutes: 1 })), true);
});

test('estimateCost uses the per-family rates and cache multipliers', () => {
  const M = 1e6;
  const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} vs ${b}`);
  close(g.estimateCost({ model: 'claude-opus-4-1', inputRaw: M, output: M }), 5 + 25);
  close(g.estimateCost({ model: 'claude-sonnet-4-5', inputRaw: M, output: M }), 3 + 15);
  close(g.estimateCost({ model: 'claude-haiku-4-5', inputRaw: M, output: M }), 1 + 5);
  close(g.estimateCost({ model: 'something-else', inputRaw: M, output: M }), 3 + 15);
  close(g.estimateCost({ model: null, inputRaw: M }), 3);
  close(g.estimateCost({ model: 'opus', cacheWrite: M }), 5 * 1.25);
  close(g.estimateCost({ model: 'opus', cacheRead: M }), 5 * 0.1);
  assert.equal(g.estimateCost(null), 0);
});

test('tally sums tokens and cost; a reported result cost replaces the estimate so far', () => {
  const t = g.createTally();
  g.addEvent(t, { kind: 'worker.usage', model: 'sonnet', inputRaw: 1000, cacheRead: 100000, cacheWrite: 2000, output: 500 });
  g.addEvent(t, { kind: 'foreman.usage', model: 'opus', inputRaw: 10, cacheRead: 0, cacheWrite: 0, output: 90 });
  g.addEvent(t, { kind: 'worker.tool', name: 'Read' });
  assert.equal(t.tokens, 1000 + 100000 + 2000 + 500 + 100);
  const est = (1000 * 3 + 2000 * 3 * 1.25 + 100000 * 0.3 + 500 * 15 + 10 * 5 + 90 * 25) / 1e6;
  assert.ok(Math.abs(g.costOf(t) - est) < 1e-12);
  g.addEvent(t, { kind: 'job.result', costUsd: 1.2 });
  assert.equal(t.estimate, 0, 'estimate since the last result is reset');
  assert.equal(g.costOf(t), 1.2);
  g.addEvent(t, { kind: 'worker.usage', model: 'haiku', inputRaw: 1e6, cacheRead: 0, cacheWrite: 0, output: 0 });
  assert.ok(Math.abs(g.costOf(t) - 2.2) < 1e-9, 'reported plus the estimate since');
  g.addEvent(t, { kind: 'job.result', costUsd: 0 }); // demos report 0: not a report
  assert.ok(Math.abs(g.costOf(t) - 2.2) < 1e-9);
  g.addEvent(t, { kind: 'job.result', costUsd: null });
  assert.ok(Math.abs(g.costOf(t) - 2.2) < 1e-9);
  assert.equal(t.tokens, 103600 + 1e6, 'tokens never reset');
});

test('check warns once at 80% and stops at 100%', () => {
  const guard = g.normalizeGuard({ maxTokens: 1000 });
  const t = g.createTally();
  const use = (n) => g.addEvent(t, { kind: 'worker.usage', model: 'x', inputRaw: n, cacheRead: 0, cacheWrite: 0, output: 0 });
  use(799);
  assert.equal(g.check(guard, t, 0), null);
  use(1);
  assert.deepEqual(g.check(guard, t, 0), { level: 'warn', limit: 'tokens', value: 800, cap: 1000 });
  use(100);
  assert.equal(g.check(guard, t, 0), null, 'warns only once');
  use(100);
  assert.deepEqual(g.check(guard, t, 0), { level: 'stop', limit: 'tokens', value: 1000, cap: 1000 });
  use(500);
  assert.equal(g.check(guard, t, 0), null, 'never trips again after a stop');
});

test('cost limit, minutes limit with elapsed time, and the most pressing limit wins', () => {
  const t = g.createTally();
  g.addEvent(t, { kind: 'job.result', costUsd: 4.1 });
  const hit = g.check(g.normalizeGuard({ maxCostUsd: 5 }), t, 0);
  assert.equal(hit.level, 'warn');
  assert.equal(hit.limit, 'cost');
  assert.equal(g.warnText(hit), 'Heads up: this shift has used $4.10 of its $5.00 limit.');

  const m = g.createTally();
  const guard = g.normalizeGuard({ maxMinutes: 10 });
  assert.equal(g.check(guard, m, 7.9 * 60000), null);
  assert.equal(g.check(guard, m, 8 * 60000).level, 'warn');
  const stop = g.check(guard, m, 10 * 60000);
  assert.equal(stop.level, 'stop');
  assert.equal(stop.limit, 'minutes');
  assert.match(g.stopText(stop), /^Stopped by its limit: 10 of 10 minutes\./);

  const both = g.createTally();
  g.addEvent(both, { kind: 'foreman.usage', model: 'x', inputRaw: 51234, cacheRead: 0, cacheWrite: 0, output: 0 });
  const s = g.check(g.normalizeGuard({ maxTokens: 50000, maxMinutes: 10 }), both, 9 * 60000);
  assert.equal(s.level, 'stop', 'a stop beats a warn');
  assert.equal(g.stopText(s), 'Stopped by its limit: 51k of 50k tokens. Continue this session to keep going. The Limits button under your order changes the limit for new shifts.');
});

test('a 0 cap never trips, and raising a cap re-arms its warning', () => {
  const t = g.createTally();
  g.addEvent(t, { kind: 'worker.usage', model: 'opus', inputRaw: 9e7, cacheRead: 0, cacheWrite: 0, output: 9e7 });
  assert.equal(g.check(g.normalizeGuard({}), t, 1e12), null);
  assert.equal(g.check(null, t, 1e12), null);

  const u = g.createTally();
  const a = g.normalizeGuard({ maxTokens: 1000 });
  g.addEvent(u, { kind: 'worker.usage', model: 'x', inputRaw: 850, cacheRead: 0, cacheWrite: 0, output: 0 });
  assert.equal(g.check(a, u, 0).level, 'warn');
  const b = g.normalizeGuard({ maxTokens: 1050 });
  g.updateGuard(u, a, b);
  assert.equal(g.check(b, u, 0).level, 'warn', 'warns again for the raised cap');
  const c = g.normalizeGuard({ maxTokens: 1050, maxMinutes: 5 });
  g.updateGuard(u, b, c);
  assert.equal(g.check(c, u, 0), null, 'an unchanged cap does not warn twice');
});

test('no page script leaves the reason of a failure in a tooltip only', () => {
  const dir = path.join(ROOT, 'public');
  for (const f of fs.readdirSync(dir).filter((n) => n.endsWith('.js'))) {
    assert.ok(!/\.title = ['"`]Could not/.test(fs.readFileSync(path.join(dir, f), 'utf8')), `${f}: say it on the page`);
  }
});

test('copy has no em dashes', () => {
  const texts = [
    g.warnText({ limit: 'cost', value: 4.1, cap: 5 }), g.warnText({ limit: 'tokens', value: 41000, cap: 50000 }),
    g.warnText({ limit: 'minutes', value: 36, cap: 45 }), g.stopText({ limit: 'cost', value: 5.02, cap: 5 }),
    g.stopText({ limit: 'tokens', value: 2.5e6, cap: 2e6 }), g.stopText({ limit: 'minutes', value: 45.2, cap: 45 }),
  ];
  for (const s of texts) assert.ok(!/—/.test(s), s);
  assert.equal(g.fmtTokens(2.5e6), '2.5M');
  assert.equal(g.fmtTokens(999), '999');
  const ui = fs.readFileSync(path.join(ROOT, 'public', 'guard.js'), 'utf8').replace(/\r\n/g, '\n');
  assert.ok(!/—/.test(ui), 'public/guard.js copy has no em dashes');
});

// ---------- server ----------
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
function request(port, method, p, body) {
  return new Promise((resolve, reject) => {
    const data = body ? JSON.stringify(body) : '';
    const r = http.request({ host: '127.0.0.1', port, method, path: p, headers: { 'x-factory': '1', 'content-type': 'application/json', 'content-length': Buffer.byteLength(data) } }, (res) => {
      let s = '';
      res.on('data', (d) => { s += d; });
      res.on('end', () => { let b = s; try { b = JSON.parse(s); } catch { /* text */ } resolve({ status: res.statusCode, body: b }); });
    });
    r.on('error', reject);
    r.end(data);
  });
}
async function startServer(t, dataDir) {
  const data = dataDir || fs.mkdtempSync(path.join(os.tmpdir(), 'cf-guard-'));
  const ws = path.join(data, 'ws');
  fs.mkdirSync(ws, { recursive: true });
  const port = await freePort();
  // These tests only run demos, which never start Claude Code: the stub proves it.
  const fake = noClaude(data);
  const proc = spawn(process.execPath, [path.join(ROOT, 'server', 'index.js')], {
    env: { ...process.env, FACTORY_NAMING: 'off', FACTORY_ONLINE_HOST: 'off', FACTORY_PORT: String(port), FACTORY_DATA: data, FACTORY_WORKSPACE: ws, CLAUDE_BIN: fake.bin, FACTORY_DEMO_MAX_SPEED: '20' },
    stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
  });
  let log = '';
  proc.stdout.on('data', (d) => { log += d; });
  proc.stderr.on('data', (d) => { log += d; });
  const exited = new Promise((r) => (proc.exitCode != null ? r() : proc.once('exit', r)));
  let stopped = false;
  // Registered before the startup wait, so a slow or failed start still kills the child (whose pipes would otherwise
  // keep this test process alive) and removes its folder.
  async function stop({ keep } = {}) {
    if (stopped) return;
    stopped = true;
    if (proc.exitCode == null) {
      if (IS_WIN) spawnSync('taskkill', ['/pid', String(proc.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
      else proc.kill();
      await exited;
    }
    const called = fs.existsSync(fake.marker);
    if (!keep) fs.rmSync(data, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    assert.equal(called, false, 'the server tried to start Claude Code');
  }
  t.after(() => stop());
  for (let i = 0; i < 300 && !log.includes('is open at') && proc.exitCode == null; i++) await wait(50);
  assert.ok(log.includes('is open at'), 'server started: ' + log);
  const s = {
    port, data,
    get log() { return log; },
    req: (method, p, body) => request(port, method, p, body),
    state: () => request(port, 'GET', '/api/state').then((r) => r.body),
    job: async (id) => (await s.state()).jobs.find((j) => j.id === id),
    events: async (id) => (await request(port, 'GET', `/api/jobs/${id}/events`)).body.events,
    async until(fn, ms = 30000) {
      const t0 = Date.now();
      for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t0 > ms) throw new Error('timed out\n' + log); await wait(100); }
    },
    stop,
  };
  return s;
}
const demo = (s, extra) => s.req('POST', '/api/jobs', { demo: true, prompt: 'rush hour', seed: 1, ...extra }).then((r) => { assert.equal(r.status, 200, JSON.stringify(r.body)); return r.body.job; });

test('a rush hour demo with a 50k token limit warns, then stops itself, and nothing works after the stop', async (t) => {
  const s = await startServer(t);
  try {
    // seed 2: its usage goes 26k, 44k, 61k, so the 80 % warning (40k) and the stop come from two different lines
    const job = await demo(s, { seed: 2, speed: 8, guard: { maxTokens: 50000 } });
    assert.deepEqual(job.guard, { maxCostUsd: 0, maxTokens: 50000, maxMinutes: 0 });
    const end = await s.until(async () => (await s.events(job.id)).find((e) => e.kind === 'job.end'), 30000);
    assert.equal(end.status, 'stopped');
    const evs = await s.events(job.id);
    const guards = evs.filter((e) => e.kind === 'job.guard');
    assert.deepEqual(guards.map((e) => e.level), ['warn', 'stop']);
    assert.equal(guards[1].limit, 'tokens');
    assert.ok(guards[1].value >= 50000 && guards[0].value >= 40000 && guards[0].value < 50000);
    const stopSeq = guards[1].seq;
    assert.ok(!evs.some((e) => e.seq > stopSeq && (e.kind === 'worker.tool' || e.kind === 'worker.spawn' || e.kind === 'job.guard')), 'no work after the stop');
    const lines = evs.filter((e) => e.kind === 'job.stderr').map((e) => e.text);
    assert.ok(lines.some((t) => /^Heads up: this shift has used \d+k of its 50k token limit\.$/.test(t)), lines.join('\n'));
    assert.ok(lines.some((t) => /^Stopped by its limit: \d+k of 50k tokens\. Continue this session/.test(t)), lines.join('\n'));
    assert.equal(evs.filter((e) => e.kind === 'job.end').length, 1);
    const row = await s.job(job.id);
    assert.equal(row.status, 'stopped');
    assert.equal(row.stopReason, 'guard');
    assert.deepEqual(row.guard, { maxCostUsd: 0, maxTokens: 50000, maxMinutes: 0 });
    const n = evs.length;
    await wait(600); // about 5 s of the demo
    assert.equal((await s.events(job.id)).length, n, 'nothing is emitted after job.end');
  } finally { await s.stop(); }
});

test('the same demo with no limit still finishes done, and raising a live limit lets it finish', async (t) => {
  const s = await startServer(t);
  try {
    const plain = await demo(s, { speed: 20 });
    assert.equal(plain.guard, null, 'a demo without a guard has none');
    // rush hour uses about 980k tokens: raise from 600k to 2M right after it starts, long before its warning at 480k.
    const raised = await demo(s, { speed: 20, guard: { maxTokens: 600000 } });
    const put = await s.req('PUT', `/api/jobs/${raised.id}/guard`, { guard: { maxTokens: 2000000 } });
    assert.equal(put.status, 200, JSON.stringify(put.body));
    assert.deepEqual(put.body.guard, { maxCostUsd: 0, maxTokens: 2000000, maxMinutes: 0 });
    for (const id of [plain.id, raised.id]) {
      const end = await s.until(async () => (await s.events(id)).find((e) => e.kind === 'job.end'), 40000);
      assert.equal(end.status, 'done', id);
    }
    assert.ok(!(await s.events(raised.id)).some((e) => e.kind === 'job.guard'));
    const row = await s.job(raised.id);
    assert.equal(row.guard.maxTokens, 2000000);
    assert.equal(row.stopReason, undefined);
    assert.equal((await s.req('PUT', `/api/jobs/${raised.id}/guard`, { guard: { maxTokens: 1 } })).status, 404, 'not live any more');
    assert.equal((await s.req('PUT', '/api/jobs/nope/guard', { guard: {} })).status, 404);
  } finally { await s.stop(); }
});

test('lowering a live limit below what is used stops the shift at once', async (t) => {
  const s = await startServer(t);
  try {
    const job = await demo(s, { speed: 8, guard: {} });
    await s.until(async () => (await s.events(job.id)).some((e) => e.kind === 'worker.usage'), 15000);
    await s.req('PUT', `/api/jobs/${job.id}/guard`, { maxTokens: 1000 });
    const end = await s.until(async () => (await s.events(job.id)).find((e) => e.kind === 'job.end'), 10000);
    assert.equal(end.status, 'stopped');
    assert.equal((await s.job(job.id)).stopReason, 'guard');
  } finally { await s.stop(); }
});

test('the limits setting is saved, cleaned, and survives a restart', async (t) => {
  let s = await startServer(t);
  const data = s.data;
  try {
    assert.deepEqual((await s.state()).settings.guard, { maxCostUsd: 25, maxTokens: 0, maxMinutes: 0 });
    const put = await s.req('PUT', '/api/settings', { guard: { maxCostUsd: 5, maxTokens: 200000, maxMinutes: 'x' } });
    assert.equal(put.status, 200);
    assert.deepEqual(put.body.settings.guard, { maxCostUsd: 5, maxTokens: 200000, maxMinutes: 0 });
    // Other settings leave it alone.
    await s.req('PUT', '/api/settings', { idleMinutes: 15 });
    // Config writes are async (tmp + rename): wait until both changes are on disk rather than guessing how long.
    const cfgFile = path.join(data, 'config.json');
    await s.until(() => {
      try { const c = JSON.parse(fs.readFileSync(cfgFile, 'utf8')); return c.idleMinutes === 15 && c.guard && c.guard.maxTokens === 200000; } catch { return false; }
    }, 15000);
    await s.stop({ keep: true });
    s = await startServer(t, data);
    const st = await s.state();
    assert.deepEqual(st.settings.guard, { maxCostUsd: 5, maxTokens: 200000, maxMinutes: 0 });
    assert.equal(st.settings.idleMinutes, 15);
    // Mutations still need the header.
    const r = await new Promise((resolve) => {
      const q = http.request({ host: '127.0.0.1', port: s.port, method: 'PUT', path: '/api/jobs/x/guard', headers: { 'content-type': 'application/json' } }, (res) => { res.resume(); resolve(res.statusCode); });
      q.end('{}');
    });
    assert.equal(r, 403);
  } finally { await s.stop(); }
});
