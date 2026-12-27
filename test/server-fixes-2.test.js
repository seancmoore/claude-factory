// Server regression tests (audit pass 2): crew saves that fail, auto-resume floor/backoff, "Resume now" failures,
// cancelling a pending resume, ?after with nested seq keys, and the transcript endpoint on a live shift.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const net = require('net');
const { spawn, spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const IS_WIN = process.platform === 'win32';
// A port the OS says is free right now (listen on 0), so parallel test runs and other local apps never collide.
const freePort = () => new Promise((resolve, reject) => {
  const srv = net.createServer();
  srv.unref();
  srv.on('error', reject);
  srv.listen(0, '127.0.0.1', () => { const { port } = srv.address(); srv.close(() => resolve(port)); });
});

// A fake Claude Code. Each stream-json user line gets init, an optional scripted opening, one assistant line and a
// result, after FAKE_TURN_MS. FAKE_LIMIT_TEXT: every result is a usage-limit error with that text (FAKE_LIMIT_FIRST=1:
// only the process's first). FAKE_HIRE=<id>: the first turn hires that saved worker. FAKE_NESTED=1: the first turn has
// a worker call a tool whose input holds {seq, t}.
const FAKE = `
const fs = require('fs');
const turnMs = Number(process.env.FAKE_TURN_MS || 50);
const out = (o) => process.stdout.write(JSON.stringify(o) + '\\n');
if (process.env.FAKE_LINES) fs.writeFileSync(process.env.FAKE_LINES, '');
let queue = Promise.resolve(); let buf = ''; let n = 0;
process.stdin.setEncoding('utf8');
process.stdin.on('data', (d) => {
  buf += d; let i;
  while ((i = buf.indexOf('\\n')) !== -1) {
    const line = buf.slice(0, i); buf = buf.slice(i + 1);
    if (!line.trim()) continue;
    if (process.env.FAKE_LINES) fs.appendFileSync(process.env.FAKE_LINES, 'x\\n');
    queue = queue.then(() => new Promise((res) => {
      const k = ++n;
      out({ type: 'system', subtype: 'init', session_id: 'sess-1', model: 'fake' });
      if (k === 1 && process.env.FAKE_HIRE) out({ type: 'assistant', message: { id: 'h1', role: 'assistant', content: [{ type: 'tool_use', id: 'toolu_w1', name: 'Agent', input: { subagent_type: process.env.FAKE_HIRE, description: 'Shop', prompt: 'go' } }], usage: {} }, session_id: 'sess-1' });
      if (k === 1 && process.env.FAKE_NESTED) {
        out({ type: 'assistant', message: { id: 'h1', role: 'assistant', content: [{ type: 'tool_use', id: 'toolu_w1', name: 'Agent', input: { subagent_type: 'general-purpose', description: 'Look', prompt: 'go' } }], usage: {} }, session_id: 'sess-1' });
        out({ type: 'assistant', parent_tool_use_id: 'toolu_w1', message: { id: 'h2', role: 'assistant', content: [{ type: 'tool_use', id: 'toolu_q1', name: 'mcp__db__query', input: { table: 'log', seq: 1, t: 0 } }], usage: {} }, session_id: 'sess-1' });
      }
      setTimeout(() => {
        out({ type: 'assistant', message: { id: 'm' + k, role: 'assistant', content: [{ type: 'text', text: 'working ' + k }], usage: {} }, session_id: 'sess-1' });
        const limit = process.env.FAKE_LIMIT_TEXT && (!process.env.FAKE_LIMIT_FIRST || k === 1);
        out({ type: 'result', subtype: 'success', is_error: !!limit, result: limit ? process.env.FAKE_LIMIT_TEXT : 'done ' + k, total_cost_usd: 0, session_id: 'sess-1', usage: {} });
        res();
      }, turnMs);
    }));
  }
});
process.stdin.on('end', () => queue.then(() => process.exit(0)));
`;

function makeFake() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cf fake2 '));
  fs.writeFileSync(path.join(dir, 'fake.js'), FAKE);
  let bin;
  if (IS_WIN) {
    bin = path.join(dir, 'claude.cmd');
    fs.writeFileSync(bin, `@node "%~dp0fake.js" %*\r\n`);
  } else {
    bin = path.join(dir, 'claude');
    fs.writeFileSync(bin, `#!/bin/sh\nexec node "$(dirname "$0")/fake.js" "$@"\n`);
    fs.chmodSync(bin, 0o755);
  }
  return { dir, bin };
}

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

async function startServer(t, env = {}, prep) {
  const fake = makeFake();
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'cf-data2-'));
  const ws = path.join(data, 'ws');
  fs.mkdirSync(ws);
  if (prep) prep(data);
  const port = await freePort();
  const proc = spawn(process.execPath, [path.join(ROOT, 'server', 'index.js')], {
    env: { ...process.env, FACTORY_NAMING: 'off', FACTORY_ONLINE_HOST: 'off', FACTORY_PORT: String(port), FACTORY_DATA: data, FACTORY_WORKSPACE: ws, CLAUDE_BIN: fake.bin, FAKE_LINES: path.join(data, 'lines.txt'), ...env },
    stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
  });
  let log = '';
  let exited = false;
  proc.stdout.on('data', (d) => { log += d; });
  proc.stderr.on('data', (d) => { log += d; });
  const gone = new Promise((r) => (proc.exitCode != null ? r() : proc.once('exit', r)));
  proc.on('exit', () => { exited = true; });
  let stopped = false;
  // Registered before the startup wait, so a slow or failed start still kills the child and removes its folders.
  async function stop() {
    if (stopped) return;
    stopped = true;
    if (proc.exitCode == null) {
      // Stop every live shift through the API first: on Windows proc.kill() is TerminateProcess, so the server's
      // own SIGTERM shutdown never runs and its fake claude children would be left holding the ws folder.
      try {
        const st = await request(port, 'GET', '/api/state');
        for (const id of (st.body && st.body.live) || []) await request(port, 'POST', `/api/jobs/${id}/stop`).catch(() => {});
        for (let i = 0; i < 50; i++) { const r = await request(port, 'GET', '/api/state'); if (!r.body.live || !r.body.live.length) break; await wait(60); }
      } catch { /* server not answering: kill it anyway */ }
      if (IS_WIN) spawnSync('taskkill', ['/pid', String(proc.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
      else proc.kill();
      await gone;
    }
    for (const d of [data, fake.dir]) fs.rmSync(d, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
  t.after(stop);
  for (let i = 0; i < 300 && !log.includes('is open at') && proc.exitCode == null; i++) await wait(50);
  assert.ok(log.includes('is open at'), 'server started: ' + log);
  const s = {
    port, data, ws, proc,
    get exited() { return exited; },
    get log() { return log; },
    req: (method, p, body) => request(port, method, p, body),
    state: () => request(port, 'GET', '/api/state').then((r) => r.body),
    job: async (id) => (await s.state()).jobs.find((j) => j.id === id),
    events: async (id, q = '') => (await request(port, 'GET', `/api/jobs/${id}/events${q}`)).body.events,
    async until(fn, ms = 20000) {
      const t0 = Date.now();
      for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t0 > ms) throw new Error('timed out\n' + log); await wait(60); }
    },
    stop,
  };
  return s;
}
const start = (s, body) => s.req('POST', '/api/jobs', { prompt: 'find me a jacket', cwd: s.ws, ...body }).then((r) => { assert.equal(r.status, 200, JSON.stringify(r.body)); return r.body.job.id; });

test('a crew.json that cannot be saved neither crashes the server nor fails the request', async (t) => {
  // crew.json is a directory: every rename onto it fails, like EPERM on Windows while another program holds it open.
  const s = await startServer(t, { FAKE_HIRE: 'stingy-shopper', FAKE_TURN_MS: '60000' }, (data) => fs.mkdirSync(path.join(data, 'crew.json')));
  try {
    const crew = (await s.state()).crew;
    const put = await s.req('PUT', '/api/crew', { crew });
    assert.equal(put.status, 200, 'the in-memory crew changed, so the request succeeds');
    // A saved hire spawns in an unfinished turn, then the shift is stopped: endRun saves the crew stats.
    const id = await start(s);
    await s.until(async () => (await s.events(id)).some((e) => e.kind === 'worker.spawn'));
    await s.req('POST', `/api/jobs/${id}/stop`);
    await s.until(async () => s.exited || (await s.job(id)).status === 'stopped');
    await wait(300);
    assert.equal(s.exited, false, 'server still up\n' + s.log);
    assert.equal((await s.job(id)).status, 'stopped');
  } finally { await s.stop(); }
});

test('auto-resume after a reset time in the past waits at least the floor instead of firing every second', async (t) => {
  const s = await startServer(t, { FAKE_LIMIT_TEXT: 'Claude AI usage limit reached|1765432800', FACTORY_PLAN_MIN_MS: '50' });
  try {
    const id = await start(s);
    const entry = await s.until(async () => (await s.state()).schedule.find((e) => e.jobId === id));
    assert.ok(entry.at - Date.now() > 4 * 60000, 'resume is at least about 5 minutes out');
    await wait(1000); // a resume planned for now would have fired many times (its 1 s timer floor is 50 ms here)
    const turns = fs.readFileSync(path.join(s.data, 'lines.txt'), 'utf8').split('\n').filter(Boolean).length;
    assert.equal(turns, 1, 'no automatic follow-ups were sent');
    assert.equal((await s.events(id)).filter((e) => e.kind === 'job.result').length, 1);
  } finally { await s.stop(); }
});

test('auto-resume backs off and gives up after repeated limits', async (t) => {
  const s = await startServer(t, { FAKE_LIMIT_TEXT: 'Claude AI usage limit reached|1765432800', FACTORY_RESUME_MIN_MS: '20', FACTORY_PLAN_MIN_MS: '20' });
  try {
    const id = await start(s);
    // 20 ms floor doubling: 0.02, 0.04, 0.08, 0.16, 0.32, 0.64 s, then it stops (the next would be 1.28 s).
    await s.until(async () => (await s.events(id)).some((e) => e.kind === 'job.stderr' && /Auto-resume failed/.test(e.text)), 30000);
    const results = (await s.events(id)).filter((e) => e.kind === 'job.result').length;
    assert.equal(results, 7, 'the first turn plus six automatic tries');
    assert.equal((await s.state()).schedule.length, 0);
    await wait(1600);
    assert.equal((await s.events(id)).filter((e) => e.kind === 'job.result').length, 7, 'nothing after giving up');
  } finally { await s.stop(); }
});

test('"Resume now" reports a resume that could not start and keeps the pending entry', async (t) => {
  const s = await startServer(t, { FAKE_LIMIT_TEXT: "You've hit your session limit · resets in 30m", FAKE_LIMIT_FIRST: '1' });
  try {
    const cwd = path.join(s.data, 'gone');
    fs.mkdirSync(cwd);
    const id = await start(s, { cwd });
    const entry = await s.until(async () => (await s.state()).schedule.find((e) => e.jobId === id));
    await s.req('POST', `/api/jobs/${id}/end`);
    await s.until(async () => (await s.job(id)).status === 'done');
    fs.rmSync(cwd, { recursive: true, force: true });
    const r = await s.req('POST', `/api/schedule/${entry.id}/now`);
    assert.equal(r.status, 400, JSON.stringify(r.body));
    assert.match(r.body.error, /Folder not found/);
    assert.ok((await s.state()).schedule.find((e) => e.id === entry.id), 'entry kept');
  } finally { await s.stop(); }
});

test('cancelling a pending resume clears the pause: the shift then ends as a plain close, not a limit pause', async (t) => {
  const s = await startServer(t, { FAKE_LIMIT_TEXT: "You've hit your session limit · resets in 30m", FAKE_LIMIT_FIRST: '1' });
  try {
    const id = await start(s);
    const entry = await s.until(async () => (await s.state()).schedule.find((e) => e.jobId === id));
    assert.equal((await s.req('DELETE', `/api/schedule/${entry.id}`)).status, 200);
    await s.until(async () => (await s.events(id)).some((e) => e.kind === 'job.resumeCancelled'));
    await s.req('POST', `/api/jobs/${id}/end`);
    await s.until(async () => ['done', 'failed'].includes((await s.job(id)).status));
    const end = (await s.events(id)).find((e) => e.kind === 'job.end');
    assert.notEqual(end.reason, 'limit');
  } finally { await s.stop(); }
});

test('?after keeps an event whose tool input holds nested seq and t keys; transcripts of a live shift stay current', async (t) => {
  const s = await startServer(t, { FAKE_NESTED: '1' });
  try {
    const id = await start(s);
    await s.until(async () => (await s.job(id)).status === 'waiting');
    const all = await s.events(id);
    const tool = all.find((e) => e.kind === 'worker.tool' && e.name === 'mcp__db__query');
    assert.ok(tool && tool.seq > 3, 'the nested tool call is there');
    const tail = await s.events(id, `?after=${tool.seq - 1}`);
    assert.deepEqual(tail.map((e) => e.seq), all.filter((e) => e.seq >= tool.seq).map((e) => e.seq));
    // Live transcript: read twice, with a turn in between (the second read only parses the new bytes).
    const tx1 = (await s.req('GET', `/api/jobs/${id}/transcript?worker=foreman`)).body;
    assert.deepEqual(tx1.workers.map((w) => w.id), ['toolu_w1']);
    const w1 = (await s.req('GET', `/api/jobs/${id}/transcript?worker=toolu_w1`)).body;
    assert.ok(w1.items.some((i) => i.kind === 'tool' && i.name === 'mcp__db__query'));
    await s.req('POST', `/api/jobs/${id}/message`, { text: 'and a hat' });
    await s.until(async () => (await s.events(id)).filter((e) => e.kind === 'job.result').length === 2);
    await wait(200);
    const tx2 = (await s.req('GET', `/api/jobs/${id}/transcript?worker=foreman`)).body;
    const texts = tx2.items.filter((i) => i.kind === 'text').map((i) => i.text);
    assert.deepEqual(texts, ['working 1', 'working 2']);
    const more = (await s.req('GET', `/api/jobs/${id}/transcript?worker=foreman&from=${tx1.items.length}`)).body; // what a refresh asks for
    assert.deepEqual(tx1.items.concat(more.items), tx2.items);
    assert.equal((await s.req('GET', `/api/jobs/${id}/transcript?worker=foreman&from=999`)).body.items.length, tx2.items.length, 'a page that knows more than there is starts over');
    // Ended shift: read whole from disk, same content.
    await s.req('POST', `/api/jobs/${id}/end`);
    await s.until(async () => (await s.job(id)).status === 'done');
    const tx3 = (await s.req('GET', `/api/jobs/${id}/transcript?worker=foreman`)).body;
    assert.deepEqual(tx3, tx2);
  } finally { await s.stop(); }
});
