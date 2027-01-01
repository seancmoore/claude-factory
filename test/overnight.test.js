'use strict';
// A night on a laptop: the connection drops, the machine sleeps, the server is restarted. Shifts carry on by themselves.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const net = require('net');
const { spawn, spawnSync } = require('child_process');
const O = require('../server/overnight');
const { freePort } = require('./rig');

const ROOT = path.join(__dirname, '..');
const IS_WIN = process.platform === 'win32';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

test('a lost connection is told apart from a real failure', () => {
  for (const s of [
    "Claude Code couldn't reach Anthropic to load your organization's settings (could not connect).",
    "Claude Code is still loading your organization's settings.",
    'API Error: Connection error.', 'API Error: 529 {"type":"overloaded_error"}', 'Unable to connect to API (ECONNREFUSED)', 'getaddrinfo ENOTFOUND api.anthropic.com', 'TypeError: fetch failed',
  ]) assert.ok(O.isConnectionTrouble(s), s);
  for (const s of ['', null, 'Invalid API key', 'API Error: 400 bad request', 'No conversation found with session ID: x', 'Reached maximum number of turns', "You've hit your session limit"]) assert.ok(!O.isConnectionTrouble(s), String(s));
});

test('tries spread out, and the check follows a proxy or gateway', () => {
  assert.deepEqual([0, 1, 2, 3, 4, 9].map((n) => O.retryDelay(n) / 60000), [1, 2, 5, 10, 15, 15]);
  assert.deepEqual(O.target({}), { host: 'api.anthropic.com', port: 443 });
  assert.deepEqual(O.target({ HTTPS_PROXY: 'http://proxy.local:8080' }), { host: 'proxy.local', port: 8080 });
  assert.deepEqual(O.target({ ANTHROPIC_BASE_URL: 'https://gw.local/v1' }), { host: 'gw.local', port: 443 });
  assert.equal(O.target({ FACTORY_ONLINE_HOST: 'off' }), null);
});

test('only shifts cut off in the middle of recent work carry on after a restart', () => {
  const now = 1e12, seen = (j) => j.seen ?? now - 1000;
  const ok = { id: 'a', status: 'running', sessionId: 's' };
  const pick = (over, sch = []) => O.cutOff([{ ...ok, ...over }], sch, seen, now).length;
  assert.equal(pick({}), 1);
  assert.equal(pick({ sessionId: null, resumeFrom: 's0' }), 1);
  assert.equal(pick({ status: 'waiting' }), 0, 'it had finished');
  assert.equal(pick({ status: 'stopped' }), 0);
  assert.equal(pick({ demo: true }), 0);
  assert.equal(pick({ autoResume: false }), 0);
  assert.equal(pick({ sessionId: null }), 0, 'nothing to go back to');
  assert.equal(pick({ seen: now - 25 * 3600e3 }), 0, 'too long ago');
  assert.equal(pick({ restarts: O.RESTART_MAX }), 0, 'it keeps going down');
  assert.equal(pick({}, [{ jobId: 'a' }]), 0, 'already planned');
});

// A stand-in for Claude Code. It logs its arguments and the line it was sent. While <dir>/offline exists it fails the way
// Claude Code does without a network: an error result with a made-up session, before any init. <dir>/drop: the first turn
// opens its session, then loses the connection. <dir>/hang: a turn that never ends. <dir>/script: what the first turn says instead.
const FAKE = `
const fs = require('fs'), path = require('path');
const has = (f) => fs.existsSync(path.join(__dirname, f));
const out = (o) => process.stdout.write(JSON.stringify(o) + '\\n');
const args = process.argv.slice(2), at = args.indexOf('--resume');
let buf = '';
process.stdin.on('data', (d) => {
  buf += d; const i = buf.indexOf('\\n'); if (i < 0) return;
  const text = JSON.parse(buf.slice(0, i)).message.content[0].text; buf = buf.slice(i + 1);
  fs.appendFileSync(path.join(__dirname, 'calls.jsonl'), JSON.stringify({ resume: at < 0 ? null : args[at + 1], text }) + '\\n');
  if (has('offline')) {
    process.stderr.write("Claude Code couldn't reach Anthropic to load your organization's settings (could not connect).\\n");
    out({ type: 'result', subtype: 'error_during_execution', is_error: true, session_id: 'made-up', usage: {} });
    return setTimeout(() => process.exit(1), 50);
  }
  out({ type: 'system', subtype: 'init', session_id: 'sess-1', model: 'fake' });
  if (has('wakes')) { // a background job ends later, and the Foreman goes on by himself with a question
    const t = setInterval(() => {
      if (!has('wake')) return;
      clearInterval(t);
      out({ type: 'system', subtype: 'init', session_id: 'sess-1', model: 'fake' });
      out({ type: 'result', subtype: 'success', is_error: false, result: 'Shall I go on?', session_id: 'sess-1', usage: {} });
    }, 50);
  }
  if (has('hang')) return;
  if (has('script')) { const f = path.join(__dirname, 'script'), s = fs.readFileSync(f, 'utf8'); fs.rmSync(f); return process.stdout.write(s); }
  if (has('drop')) { fs.rmSync(path.join(__dirname, 'drop')); return out({ type: 'result', subtype: 'success', is_error: true, result: 'API Error: Connection error.', session_id: 'sess-1', usage: {}, total_cost_usd: 1 }); }
  out({ type: 'result', subtype: 'success', is_error: false, result: 'done', session_id: 'sess-1', usage: {} });
});
process.stdin.on('end', () => process.exit(0));
`;
function request(port, method, p, body) {
  return new Promise((resolve, reject) => {
    const data = body ? JSON.stringify(body) : '';
    const r = http.request({ host: '127.0.0.1', port, method, path: p, headers: { 'x-factory': '1', 'content-type': 'application/json', 'content-length': Buffer.byteLength(data) } }, (res) => {
      let s = ''; res.on('data', (d) => { s += d; }); res.on('end', () => resolve(JSON.parse(s)));
    });
    r.on('error', reject); r.end(data);
  });
}
async function rig(t, flags = [], env = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cf-night-')), data = path.join(dir, 'data');
  fs.mkdirSync(data);
  fs.writeFileSync(path.join(dir, 'fake.js'), FAKE);
  const bin = path.join(dir, IS_WIN ? 'claude.cmd' : 'claude');
  fs.writeFileSync(bin, IS_WIN ? '@node "%~dp0fake.js" %*\r\n' : '#!/bin/sh\nexec node "$(dirname "$0")/fake.js" "$@"\n', { mode: 0o755 });
  const set = (f, on) => (on ? fs.writeFileSync(path.join(dir, f), '') : fs.rmSync(path.join(dir, f), { force: true }));
  for (const f of flags) set(f, true);
  const online = await freePort(), port = await freePort();
  let gate = null, proc = null;
  const r = {
    set,
    script: (lines) => fs.writeFileSync(path.join(dir, 'script'), lines.map((l) => JSON.stringify(l) + '\n').join('')),
    plan: (change) => { const f = path.join(data, 'schedule.json'), s = JSON.parse(fs.readFileSync(f, 'utf8')); s.forEach(change); fs.writeFileSync(f, JSON.stringify(s)); },
    saved: () => { try { return fs.readFileSync(path.join(data, 'jobs/index.json'), 'utf8'); } catch { return ''; } },
    calls: () => { try { return fs.readFileSync(path.join(dir, 'calls.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l)); } catch { return []; } },
    state: () => request(port, 'GET', '/api/state'),
    events: async (id) => (await request(port, 'GET', `/api/jobs/${id}/events`)).events,
    post: (p, body) => request(port, 'POST', p, { cwd: dir, ...body }),
    start: () => request(port, 'POST', '/api/jobs', { prompt: 'build it', mode: 'readonly', cwd: dir, delegate: false }),
    connect: () => new Promise((res) => { gate = net.createServer((s) => s.destroy()); gate.listen(online, '127.0.0.1', res); }),
    async boot() {
      let log = '';
      proc = spawn(process.execPath, [path.join(ROOT, 'server/index.js')], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
        env: { ...process.env, FACTORY_NAMING: 'off', FACTORY_PORT: String(port), FACTORY_DATA: data, FACTORY_WORKSPACE: dir, CLAUDE_BIN: bin, FACTORY_ONLINE_HOST: `127.0.0.1:${online}`, FACTORY_ONLINE_EVERY_MS: '100', FACTORY_NET_RETRY_MS: '100', FACTORY_RESTART_WAIT_MS: '100', FACTORY_ORPHAN_WAIT_MS: '1500', FACTORY_PLAN_MIN_MS: '50', ...env } });
      proc.stdout.on('data', (d) => { log += d; }); proc.stderr.on('data', (d) => { log += d; });
      await r.until(() => { assert.equal(proc.exitCode, null, log); return log.includes('is open at'); });
    },
    async kill() {
      const gone = new Promise((res) => proc.once('exit', res));
      if (IS_WIN) spawnSync('taskkill', ['/pid', String(proc.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true }); else proc.kill('SIGKILL');
      await gone;
    },
    async until(fn, ms = 20000) { for (const t0 = Date.now(); ;) { const v = await fn(); if (v) return v; assert.ok(Date.now() - t0 < ms, 'timed out: ' + fn); await wait(50); } },
  };
  t.after(async () => {
    try { const s = await r.state(); if (s.defaultCwd !== dir) throw new Error('not our server'); for (const id of s.live) await request(port, 'POST', `/api/jobs/${id}/stop`); await wait(300); } catch { /* not up */ }
    if (proc && proc.exitCode == null) await r.kill();
    if (gate) gate.close();
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  });
  await r.boot();
  return r;
}

test('a shift started without a connection waits for it, then sends the same order', async (t) => {
  const r = await rig(t, ['offline']);
  await r.start();
  const s = await r.until(async () => { const x = await r.state(); return x.schedule.length && x.schedule[0].offline && !x.live.length && x; });
  assert.equal(s.schedule[0].kind, 'network');
  assert.equal(s.jobs[0].status, 'done', 'waiting for the network is not a failed shift');
  assert.equal(s.jobs[0].sessionId, null, 'the made-up session is not kept');
  await wait(500);
  assert.equal(r.calls().length, 1, 'no try is spent while offline');
  r.set('offline', false);
  await r.connect();
  await r.until(() => r.calls().length === 2);
  assert.deepEqual(r.calls()[1], { resume: null, text: 'build it' });
  await r.until(async () => { const x = await r.state(); return !x.schedule.length && x.jobs[0].status === 'waiting'; });
});

test('a turn that loses its connection carries on in the same shift', async (t) => {
  const r = await rig(t, ['drop']);
  await r.connect();
  await r.start();
  await r.until(() => r.calls().length === 2);
  assert.match(r.calls()[1].text, /connection was lost.*Continue exactly where you left off/);
  await r.until(async () => { const x = await r.state(); return x.jobs[0].status === 'waiting' && !x.schedule.length && x.jobs[0].netAttempt === 0; });
  assert.equal((await r.state()).jobs.length, 1);
});

test('only the wait after a turn that was cut off is marked, not a question asked while the retry is still planned', async (t) => {
  const r = await rig(t, ['drop', 'wakes']); // no connection: the retry stays planned
  await r.start();
  await r.until(async () => { const x = await r.state(); return x.schedule.length === 1 && x.jobs[0].status === 'waiting'; });
  const { id } = (await r.state()).jobs[0];
  const waits = async () => (await r.events(id)).filter((e) => e.kind === 'job.status' && e.status === 'waiting').map((e) => !!e.cut);
  assert.deepEqual(await waits(), [true], 'the pause is no answer');
  r.set('wake', true);
  await r.until(async () => (await waits()).length === 2);
  assert.deepEqual(await waits(), [true, false], 'the question is');
  assert.ok((await r.state()).jobs[0].pausedUntil, 'the retry is still planned');
  r.set('wakes', false);
  await r.connect();
  await r.until(async () => (await waits()).length === 3);
  assert.deepEqual(await waits(), [true, false, false], 'and so is the answer after it');
});

test('a lost connection is one item in the inbox, and an error no retry follows still shows', async (t) => {
  const { classify } = await import('../public/attention-rules.js');
  const r = await rig(t, ['drop']); // no connection: the retry stays planned
  const items = async () => { const { id } = (await r.state()).jobs[0]; return (await r.events(id)).map((e) => classify(e, null)).filter(Boolean).map((x) => x.title); };
  const waits = () => r.until(async () => (await r.state()).jobs[0].status === 'waiting');
  await r.start(); await waits();
  assert.deepEqual(await items(), ['Lost the connection to Claude']);
  r.set('drop', true);
  await r.post('/api/jobs', { prompt: 'again', mode: 'readonly', delegate: false, autoResume: false }); await waits();
  assert.equal((await items())[0], 'Turn ended with an error', 'nobody tries again: the error is the news');
  r.set('drop', true);
  await r.post('/api/jobs', { prompt: 'dear', mode: 'readonly', delegate: false, guard: { maxCostUsd: 0.5 } });
  await r.until(async () => (await r.state()).jobs[0].status === 'stopped');
  assert.equal((await items())[0], 'Turn ended with an error', 'its own limit stops it at that result');
  r.set('drop', true);
  await r.post('/api/jobs', { prompt: 'on', mode: 'readonly', delegate: false, resumeSessionId: 'an-old-session', guard: { maxCostUsd: 0.5 } }); await waits();
  assert.deepEqual(await items(), ['Lost the connection to Claude'], 'what the session had cost before does not count for the limit');
});

test('continuing by hand takes the place of a planned resume', async (t) => {
  const r = await rig(t, ['drop']); // no connection: the resume stays planned
  await r.start();
  await r.until(async () => (await r.state()).schedule.length === 1);
  const id = (await r.state()).jobs[0].id;
  await r.post(`/api/jobs/${id}/end`);
  await r.until(async () => !(await r.state()).live.length);
  assert.equal((await r.state()).schedule.length, 1, 'clocking out keeps it');
  await r.post('/api/jobs', { prompt: 'go on', mode: 'readonly', delegate: false, resumeSessionId: 'sess-1' });
  assert.equal((await r.state()).schedule.length, 0);
});

test('a shift cut off by a restart is picked up once, in its own session', async (t) => {
  const r = await rig(t, ['hang']);
  await r.connect();
  await r.start();
  await r.until(async () => (await r.state()).jobs[0].sessionId === 'sess-1');
  await r.until(() => r.saved().includes('"sessionId": "sess-1"')); // the shift list is saved a moment after a change
  await r.kill();
  r.set('hang', false);
  await r.boot();
  await r.until(() => r.calls().length === 2);
  assert.equal(r.calls()[1].resume, 'sess-1');
  assert.match(r.calls()[1].text, /factory was restarted/);
  const s = await r.until(async () => { const x = await r.state(); return x.jobs[0].status === 'waiting' && x; });
  assert.equal(s.jobs[1].status, 'interrupted');
  await wait(400);
  assert.equal(r.calls().length, 2);
});

// Three helpers at work when the turn ends with `error`: one had finished, one was cut off, one is still open.
const NET = 'API Error: Connection error.', LIMIT = "You've hit your 5-hour limit · resets in 2h";
const crewCut = (error, ids = ['one', 'two', 'three']) => [
  ...ids.flatMap((id) => [
    { type: 'assistant', message: { content: [{ type: 'tool_use', id, name: 'Agent', input: { description: `Write part ${id}`, subagent_type: 'doc-writer', prompt: 'x', run_in_background: true } }] } },
    { type: 'system', subtype: 'task_started', task_type: 'local_agent', task_id: 't-' + id, tool_use_id: id, is_backgrounded: true },
  ]),
  { type: 'system', subtype: 'task_notification', task_id: 't-one', tool_use_id: 'one', status: 'completed', summary: 'done' },
  ...(ids.includes('two') ? [{ type: 'system', subtype: 'task_notification', task_id: 't-two', tool_use_id: 'two', status: 'failed', summary: `Agent "Write part two" failed: Agent terminated early due to an API error: ${error}` }] : []),
  { type: 'result', subtype: 'success', is_error: true, result: error, session_id: 'sess-1', usage: {} },
];
const planned = (r, n) => r.until(async () => { const e = (await r.state()).schedule[0]; return e && (e.helpers || []).length === n && e; });
const NAMED = (...who) => `These helpers were cut off before they finished: ${who.map((x) => `"Write part ${x}" (doc-writer, id t-${x})`).join('; ')}. First look at what they finished, and check whether someone else has done the job since. Then continue each one that is still needed with SendMessage to its id where that is possible, and hire a new one only if that fails.`;
const GO_ON = 'Continue exactly where you left off and finish the original order.';

test('after a usage limit the Foreman is told which helpers were cut off; the next time only about new ones', async (t) => {
  const r = await rig(t);
  r.script(crewCut(LIMIT));
  await r.start();
  const e = await planned(r, 2);
  r.script([{ type: 'result', subtype: 'success', is_error: true, result: LIMIT, session_id: 'sess-1', usage: {} }]); // still no use
  await r.post(`/api/schedule/${e.id}/now`);
  await r.until(() => r.calls().length === 2);
  assert.equal(r.calls()[1].text, `Your usage limit has reset. ${NAMED('two')} ${GO_ON}`, 'three is still at work in this session');
  const again = await r.until(async () => (await r.state()).schedule.find((x) => x.id !== e.id));
  await r.post(`/api/schedule/${again.id}/now`); // this turn ends well
  await r.until(async () => r.calls().length === 3 && (await r.state()).jobs[0].status === 'waiting');
  assert.equal(r.calls()[2].text, r.calls()[1].text, 'he had no turn to act on it');
  r.script([{ type: 'result', subtype: 'success', is_error: true, result: LIMIT, session_id: 'sess-1', usage: {} }]);
  const { id } = (await r.state()).jobs[0];
  await r.post(`/api/jobs/${id}/message`, { text: 'more' });
  const last = await planned(r, 1);
  await r.post(`/api/schedule/${last.id}/now`);
  await r.until(() => r.calls().length === 5);
  assert.equal(r.calls()[4].text, `Your usage limit has reset. ${GO_ON}`);
});

test('one answer to the resume and to a line of the owner clears the list, but not a helper cut off in that very turn', async (t) => {
  const r = await rig(t, [], { FACTORY_SETTLE_MS: '300' });
  r.script(crewCut(LIMIT, ['one', 'two']));
  await r.start();
  const e = await planned(r, 1);
  r.script([]); // no answer of its own
  await r.post(`/api/schedule/${e.id}/now`);
  await r.until(() => r.calls().length === 2);
  assert.match(r.calls()[1].text, /"Write part two"/);
  r.script([...crewCut(LIMIT, ['three']).slice(0, 2), // it starts three, which dies
    { type: 'system', subtype: 'task_notification', task_id: 't-three', tool_use_id: 'three', status: 'failed', summary: `Agent "Write part three" failed: Agent terminated early due to an API error: ${LIMIT}` },
    { type: 'result', subtype: 'success', is_error: false, result: 'done', session_id: 'sess-1', usage: {} }]);
  await r.post(`/api/jobs/${e.jobId}/message`, { text: 'and keep it short' });
  await r.until(async () => r.calls().length === 3 && (await r.state()).jobs[0].status === 'waiting');
  r.script([{ type: 'result', subtype: 'success', is_error: true, result: LIMIT, session_id: 'sess-1', usage: {} }]);
  await r.post(`/api/jobs/${e.jobId}/message`, { text: 'more' });
  const next = await r.until(async () => (await r.state()).schedule.find((x) => x.helpers));
  assert.deepEqual(next.helpers.map((h) => h.id), ['t-three']);
});

test('after a lost connection and a restart of the server the helpers are still named', async (t) => {
  const r = await rig(t);
  r.script(crewCut(NET));
  await r.start(); // no connection: the resume stays planned
  await planned(r, 2);
  const { id } = (await r.state()).jobs[0];
  await r.post(`/api/jobs/${id}/end`);
  await r.until(async () => !(await r.state()).live.length);
  const done = (await r.events(id)).filter((x) => x.kind === 'worker.done').map((x) => `${x.workerId} ${x.status}`);
  assert.deepEqual(done, ['one completed', 'two paused', 'three paused'], 'interrupted, neither failed nor finished');
  await r.kill();
  await r.boot();
  r.script([{ type: 'result', subtype: 'success', is_error: true, result: NET, session_id: 'sess-1', usage: {} }]); // lost again at once
  await r.connect();
  await r.until(() => r.calls().length === 3);
  const text = `The connection was lost for a while and is back. ${NAMED('two', 'three')} ${GO_ON}`;
  assert.deepEqual(r.calls()[1], { resume: 'sess-1', text });
  assert.equal(r.calls()[2].text, text, 'the new session passes them on');
});

test('a helper that was continued and finished is not named again when that turn hits the next limit', async (t) => {
  const r = await rig(t);
  r.script(crewCut(LIMIT));
  await r.start();
  const e = await planned(r, 2);
  await r.post(`/api/jobs/${e.jobId}/end`);
  await r.until(async () => !(await r.state()).live.length);
  r.script([
    { type: 'assistant', message: { content: [{ type: 'tool_use', id: 'send-1', name: 'SendMessage', input: { to: 't-two', message: 'go on' } }] } },
    { type: 'system', subtype: 'task_started', task_type: 'local_agent', task_id: 't-two', tool_use_id: 'send-1', is_backgrounded: true },
    { type: 'system', subtype: 'task_notification', task_id: 't-two', tool_use_id: 'send-1', status: 'completed', summary: 'done' },
    { type: 'result', subtype: 'success', is_error: true, result: LIMIT, session_id: 'sess-1', usage: {} },
  ]);
  await r.post(`/api/schedule/${e.id}/now`);
  const again = await r.until(async () => (await r.state()).schedule.find((x) => x.id !== e.id && x.helpers));
  await r.post(`/api/schedule/${again.id}/now`);
  await r.until(() => r.calls().length === 3);
  assert.equal(r.calls()[2].text, `Your usage limit has reset. ${NAMED('three')} ${GO_ON}`);
});

test('the inbox hears why a helper was cut off only when that did not pause the shift', async (t) => {
  for (const pauses of [false, true]) {
    const r = await rig(t);
    const lines = crewCut(NET, ['one', 'two']);
    if (!pauses) Object.assign(lines.at(-1), { is_error: false, result: 'done without it' });
    r.script(lines);
    await r.start();
    const { id } = await r.until(async () => (await r.state()).jobs.find((j) => j.status === 'waiting'));
    const events = await r.events(id), cut = events.filter((x) => x.kind === 'worker.cut').map((x) => [x.workerId, x.reason]);
    assert.deepEqual(cut, pauses ? [] : [['two', `API error: ${NET}`]]);
    assert.equal(events.some((x) => x.kind === 'job.paused'), pauses);
  }
});

test('a resume that Claude Code cannot be started for ends as a failed shift, and is not tried again', async (t) => {
  const r = await rig(t);
  r.script(crewCut(LIMIT));
  await r.start();
  const e = await planned(r, 2);
  await r.post(`/api/jobs/${e.jobId}/end`);
  await r.until(async () => !(await r.state()).live.length);
  await r.kill();
  r.plan((p) => { p.sessionId = 'sess\0'; }); // no system starts a program with this in its arguments: spawn() throws
  await r.boot();
  const said = await r.post(`/api/schedule/${e.id}/now`);
  assert.equal(said.error, undefined);
  const { schedule, jobs } = await r.state();
  assert.deepEqual([schedule.length, jobs.filter((j) => j.status === 'failed').length], [0, 1]);
});

test('with no helper cut off the message is the one it always was', async (t) => {
  for (const [error, why] of [[LIMIT, 'Your usage limit has reset.'], [NET, 'The connection was lost for a while and is back.']]) {
    const r = await rig(t);
    r.script(crewCut(error, ['one']));
    await r.start();
    const e = await planned(r, 0);
    await r.post(`/api/schedule/${e.id}/now`);
    await r.until(() => r.calls().length === 2);
    assert.equal(r.calls()[1].text, `${why} ${GO_ON}`);
  }
});
