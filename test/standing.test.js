'use strict';
// Standing orders: rounds that follow each other, each in a new session, until the owner stops them.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const net = require('net');
const { spawn, spawnSync } = require('child_process');
const S = require('../server/standing');

const ROOT = path.join(__dirname, '..');
const IS_WIN = process.platform === 'win32';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const base = { title: 'Sheet', prompt: 'Improve the sheet', cwd: '/w', stateFile: '/w/STATE.md', mode: 'full' };

test('an order needs a prompt, a folder, a state file and the right to write it', () => {
  const o = S.clean({ ...base, effort: 'medium', maxWorkers: 2, on: false, round: 9 });
  assert.equal(o.on, true); assert.equal(o.round, 0); assert.equal(o.effort, 'medium');
  for (const k of ['prompt', 'cwd', 'stateFile']) assert.throws(() => S.clean({ ...base, [k]: '' }));
  assert.throws(() => S.clean({ ...base, mode: 'readonly' }));
  const c = S.clean({ prompt: 'New words' }, { ...o, round: 4 });
  assert.deepEqual([c.id, c.round, c.prompt, c.title], [o.id, 4, 'New words', 'Sheet']);
  assert.match(S.roundPrompt(o, 3), /round 3[\s\S]*STATE\.md/);
});

test('a round gets its own crew, no front desk and no manual for saving crews', () => {
  const C = require('../server/crew'), c = C.seedCrew(), profile = c.profiles.find((p) => p.crew.length);
  assert.deepEqual(Object.keys(C.agentsFor(profile, c, { round: true })).sort(), [...profile.crew].sort());
  const p = C.foremanPrompt({ maxWorkers: 2, profile, crew: c, round: true }), full = C.foremanPrompt({ maxWorkers: 2, profile, crew: c });
  assert.ok(p.length < full.length / 1.5);
  assert.doesNotMatch(p, /factory-save|FIRST hire/);
  assert.match(full, /factory-save/);
});

test('orders keep every tool only when asked', () => {
  assert.equal(S.clean(base).allTools, false);
  assert.equal(S.clean({ ...base, allTools: true }).allTools, true);
});

test('good rounds follow at once; failed, very short and empty ones back off', () => {
  const o = { weak: 0, idle: 0 }, long = 30 * 60000;
  assert.equal(S.next(o, { result: 'ok', ms: long }).wait, 1000);
  const waits = []; let c = { ...o };
  for (let i = 0; i < 8; i++) { const n = S.next(c, { isError: true, ms: long }); waits.push(n.wait / 60000); c = n; }
  assert.deepEqual(waits, [2, 4, 8, 16, 32, 60, 60, 60]);
  assert.equal(S.next(o, { result: 'ok', ms: 5000 }).wait, 120000, 'a round of seconds did nothing');
  assert.equal(S.next({ weak: 0, idle: 1 }, { result: 'x\n' + S.IDLE_WORD, ms: long }).wait, 60 * 60000);
});

const FAKE = `
const fs = require('fs'), path = require('path');
const out = (o) => process.stdout.write(JSON.stringify(o) + '\\n');
const args = process.argv.slice(2);
let buf = '';
process.stdin.on('data', (d) => {
  buf += d; const i = buf.indexOf('\\n'); if (i < 0) return;
  const text = JSON.parse(buf.slice(0, i)).message.content[0].text; buf = buf.slice(i + 1);
  fs.appendFileSync(path.join(__dirname, 'calls.jsonl'), JSON.stringify({ resume: args.includes('--resume'), effort: args[args.indexOf('--effort') + 1], tools: args.includes('--tools'), ttl: process.env.CLAUDE_CODE_PROMPT_CACHE_TTL, text }) + '\\n');
  out({ type: 'system', subtype: 'init', session_id: 'sess-' + process.pid, model: 'fake' });
  const done = () => out({ type: 'result', subtype: 'success', is_error: false, result: 'done', session_id: 'x', usage: {} });
  if (fs.existsSync(path.join(__dirname, 'hang'))) return setInterval(() => { if (fs.existsSync(path.join(__dirname, 'go'))) { fs.rmSync(path.join(__dirname, 'go')); done(); } }, 50);
  if (fs.existsSync(path.join(__dirname, 'leave'))) { // ends, and leaves a program behind that holds its output
    require('child_process').spawn(process.execPath, ['-e', 'setTimeout(() => {}, 25000)'], { cwd: require('os').tmpdir(), stdio: ['ignore', 'inherit', 'ignore'], detached: true, windowsHide: true }).unref();
    done();
    return setTimeout(() => process.exit(0), 100);
  }
  if (fs.existsSync(path.join(__dirname, 'limit'))) { fs.rmSync(path.join(__dirname, 'limit')); return out({ type: 'result', subtype: 'success', is_error: true, result: 'Claude AI usage limit reached|' + (Math.floor(Date.now() / 1000) - 100), session_id: 'x', usage: {} }); }
  out({ type: 'result', subtype: 'success', is_error: false, result: 'done', session_id: 'x', usage: {} });
});
process.stdin.on('end', () => process.exit(0));
`;
const freePort = () => new Promise((resolve) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); }); });
function request(port, method, p, body) {
  return new Promise((resolve, reject) => {
    const data = body ? JSON.stringify(body) : '';
    const r = http.request({ host: '127.0.0.1', port, method, path: p, headers: { 'x-factory': '1', 'content-type': 'application/json', 'content-length': Buffer.byteLength(data) } }, (res) => {
      let s = ''; res.on('data', (d) => { s += d; }); res.on('end', () => resolve(JSON.parse(s)));
    });
    r.on('error', reject); r.end(data);
  });
}
async function rig(t, flags = [], env = {}, script = 'server/index.js') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cf-stand-')), data = path.join(dir, 'data');
  fs.mkdirSync(data);
  fs.writeFileSync(path.join(dir, 'fake.js'), FAKE);
  for (const f of flags) fs.writeFileSync(path.join(dir, f), '');
  const bin = path.join(dir, IS_WIN ? 'claude.cmd' : 'claude');
  fs.writeFileSync(bin, IS_WIN ? '@node "%~dp0fake.js" %*\r\n' : '#!/bin/sh\nexec node "$(dirname "$0")/fake.js" "$@"\n', { mode: 0o755 });
  const port = await freePort();
  let proc = null, pid = 0; // pid: the server on the port, also when it has replaced the one we started
  const r = {
    dir, port, order: { ...base, cwd: dir, stateFile: path.join(dir, 'STATE.md'), effort: 'medium' },
    calls: () => { try { return fs.readFileSync(path.join(dir, 'calls.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l)); } catch { return []; } },
    state: () => request(port, 'GET', '/api/state'),
    req: (m, p, b) => request(port, m, p, b),
    async boot() {
      let log = '';
      proc = spawn(process.execPath, [path.resolve(ROOT, script), '--no-open'], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
        env: { ...process.env, FACTORY_PORT: String(port), FACTORY_DATA: data, FACTORY_WORKSPACE: dir, CLAUDE_BIN: bin, FACTORY_ONLINE_HOST: 'off', FACTORY_ROUND_CLOSE_MS: '50', FACTORY_ROUND_GAP: '0', FACTORY_RESUME_MIN_MS: '50', FACTORY_RESTART_WAIT_MS: '100', FACTORY_ORPHAN_WAIT_MS: '1500', ...env } });
      pid = proc.pid;
      proc.stdout.on('data', (d) => { log += d; }); proc.stderr.on('data', (d) => { log += d; });
      await r.until(() => { assert.equal(proc.exitCode, null, log); return log.includes('is open at'); });
    },
    async kill() {
      if (IS_WIN) spawnSync('taskkill', ['/pid', String(pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true }); else process.kill(pid, 'SIGKILL');
      await r.until(() => { try { process.kill(pid, 0); return false; } catch { return true; } });
    },
    started: () => proc,
    adopt(p) { pid = p; },
    async until(fn, ms = 30000) { for (const t0 = Date.now(); ;) { const v = await fn(); if (v) return v; assert.ok(Date.now() - t0 < ms, 'timed out: ' + fn); await wait(50); } },
  };
  t.after(async () => {
    try { for (const o of (await r.state()).standing) await r.req('POST', `/api/standing/${o.id}/stop`, { now: true }); await wait(300); } catch { /* not up */ }
    try { process.kill(pid, 0); await r.kill(); } catch { /* gone */ }
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  });
  await r.boot();
  return r;
}

test('rounds follow each other in new sessions until the order is stopped', async (t) => {
  const r = await rig(t);
  const { order } = await r.req('POST', '/api/standing', r.order);
  await r.until(() => r.calls().length >= 3);
  assert.ok(r.calls().every((c) => !c.resume && c.effort === 'medium'));
  assert.match(r.calls()[2].text, /This is round 3/);
  assert.ok(r.calls().every((c) => c.tools && c.ttl === '5m'), 'rounds start small and with the cheap cache');
  assert.equal((await r.req('PUT', `/api/standing/${order.id}`, { allTools: true })).order.allTools, true);
  const lean = r.calls().length;
  await r.until(() => r.calls().slice(lean + 1).some((c) => !c.tools));
  await r.req('POST', `/api/standing/${order.id}/stop`, {});
  await r.until(async () => !(await r.state()).live.length);
  const n = r.calls().length;
  await wait(2500);
  assert.equal(r.calls().length, n, 'nothing starts after a stop');
  const s = await r.state();
  assert.equal(s.standing[0].on, false);
  assert.equal(s.standing[0].prompt, undefined, 'the long order text is not sent with every change');
  assert.equal(s.schedule.length, 0);
  await r.req('POST', `/api/standing/${order.id}/start`, {});
  await r.until(() => r.calls().length > n);
});

test('the Stop button on a working round stops the order', async (t) => {
  const r = await rig(t, ['hang']);
  await r.req('POST', '/api/standing', r.order);
  const s = await r.until(async () => { const x = await r.state(); return x.live.length && r.calls().length && x; });
  await r.req('POST', `/api/jobs/${s.live[0]}/stop`, {});
  await r.until(async () => { const x = await r.state(); return !x.live.length && !x.standing[0].on; });
  await wait(1500);
  assert.equal(r.calls().length, 1);
});

test('a round cut off by a restart or a usage limit starts over in a new session', async (t) => {
  const r = await rig(t, ['hang']);
  await r.req('POST', '/api/standing', r.order);
  await r.until(() => r.calls().length === 1);
  await wait(600); // the lists are saved a moment after a change
  await r.kill();
  fs.rmSync(path.join(r.dir, 'hang'));
  fs.writeFileSync(path.join(r.dir, 'limit'), '');
  await r.boot();
  await r.until(() => r.calls().length >= 4, 20000);
  assert.ok(r.calls().every((c) => !c.resume));
  assert.equal((await r.state()).live.length <= 1, true, 'one round at a time');
});

const job = async (r, i) => (await r.state()).jobs.slice().reverse()[i]; // oldest first

test('a round that hangs is stopped and the next one starts', async (t) => {
  const r = await rig(t, ['hang'], { FACTORY_TICK_MS: '1500' });
  await r.req('POST', '/api/standing', r.order);
  await r.until(async () => (await job(r, 0))?.sessionId);
  await wait(200); // it hangs by now
  fs.rmSync(path.join(r.dir, 'hang'));
  await r.until(() => r.calls().length >= 2, 60000);
  assert.equal((await job(r, 0)).status, 'failed');
  assert.equal((await r.state()).standing[0].on, true);
});

test('a session that ended but left a program holding its output is over', async (t) => {
  const r = await rig(t, ['leave'], { FACTORY_EXIT_WAIT_MS: '200' });
  await r.req('POST', '/api/standing', r.order);
  await r.until(() => r.calls().length >= 2, 20000);
  assert.equal((await job(r, 0)).status, 'done');
});

test('a session the system refuses to start does not stay on the list as working', async (t) => {
  const r = await rig(t);
  await r.req('POST', '/api/jobs', { prompt: 'x', cwd: r.dir, model: 'a\u0000b' }); // spawn throws at once
  const s = await r.state();
  assert.deepEqual([s.live, s.jobs[0].status], [[], 'failed']);
});

for (const [how, script] of [['by itself', 'server/index.js'], ['by its launcher', 'bin/claude-factory.js']]) {
  test(`a restart when idle: the round finishes, none starts, a new server (started ${how}) goes on with the order`, async (t) => {
    const r = await rig(t, ['hang'], {}, script);
    const away = (m) => r.req(m, '/api/restart');
    const old = (await r.state()).pid;
    await r.req('POST', '/api/standing', r.order);
    await r.until(() => r.calls().length === 1);
    const { live, restarting } = await away('POST');
    assert.equal(live.length, 1); assert.equal(restarting, true);
    await wait(400);
    assert.equal((await r.state()).restarting, true, 'it waits for the round');
    assert.equal((await away('DELETE')).restarting, false, 'and can be taken back');
    assert.equal((await r.state()).restarting, undefined);
    await away('POST');
    fs.rmSync(path.join(r.dir, 'hang'));
    fs.writeFileSync(path.join(r.dir, 'go'), ''); // the round goes on
    const pid = await r.until(async () => { try { const s = await r.state(); return s.pid !== old && s.pid; } catch { return 0; /* between the two */ } });
    if (script.startsWith('server')) r.adopt(pid); else assert.equal(r.started().exitCode, null, 'the launcher stays');
    const first = await job(r, 0);
    assert.equal(first.status, 'done', 'the round was not cut off');
    await r.until(() => r.calls().length >= 3);
    assert.ok(r.calls().every((c) => !c.resume));
    assert.match(r.calls()[1].text, /This is round 2/);
  });
}

test('a new version that does not load is not switched to; a restart needs the header', async (t) => {
  const app = fs.mkdtempSync(path.join(os.tmpdir(), 'cf-app-'));
  t.after(() => fs.rmSync(app, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
  fs.cpSync(path.join(ROOT, 'server'), path.join(app, 'server'), { recursive: true });
  const r = await rig(t, [], {}, path.join(app, 'server/index.js'));
  const { pid } = await r.state();
  assert.equal((await fetch(`http://127.0.0.1:${r.port}/api/restart`, { method: 'POST' })).status, 403);
  assert.equal((await r.state()).restarting, undefined);
  fs.appendFileSync(path.join(app, 'server/names.js'), '\n}');
  assert.equal((await r.req('POST', '/api/restart')).restarting, true);
  await r.until(async () => !(await r.state()).restarting);
  assert.equal((await r.state()).pid, pid, 'the old one goes on');
});
