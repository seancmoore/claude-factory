// Server regression tests (audit pass 3): request bodies keep multibyte UTF-8 across TCP chunks, and an ended
// shift's transcript reads share one cached parse that still follows the file when it changes.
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
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const freePort = () => new Promise((resolve, reject) => {
  const srv = net.createServer();
  srv.unref();
  srv.on('error', reject);
  srv.listen(0, '127.0.0.1', () => { const { port } = srv.address(); srv.close(() => resolve(port)); });
});

function request(port, method, p, body) {
  return new Promise((resolve, reject) => {
    const data = body ? Buffer.from(JSON.stringify(body), 'utf8') : Buffer.alloc(0);
    const r = http.request({ host: '127.0.0.1', port, method, path: p, headers: { 'x-factory': '1', 'content-type': 'application/json', 'content-length': data.length } }, (res) => {
      const chunks = [];
      res.on('data', (d) => chunks.push(d));
      res.on('end', () => { const s = Buffer.concat(chunks).toString('utf8'); let b = s; try { b = JSON.parse(s); } catch { /* text */ } resolve({ status: res.statusCode, body: b }); });
    });
    r.on('error', reject);
    r.end(data);
  });
}

async function startServer(t) {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'cf-data3-'));
  const port = await freePort();
  const proc = spawn(process.execPath, [path.join(ROOT, 'server', 'index.js')], {
    env: { ...process.env, FACTORY_NAMING: 'off', FACTORY_PORT: String(port), FACTORY_DATA: data, FACTORY_WORKSPACE: data, CLAUDE_BIN: 'claude-not-used', FACTORY_DEMO_MAX_SPEED: '40' },
    stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
  });
  let log = '';
  proc.stdout.on('data', (d) => { log += d; });
  proc.stderr.on('data', (d) => { log += d; });
  const exited = new Promise((r) => (proc.exitCode != null ? r() : proc.once('exit', r)));
  let stopped = false;
  async function stop() {
    if (stopped) return;
    stopped = true;
    if (proc.exitCode == null) {
      if (IS_WIN) spawnSync('taskkill', ['/pid', String(proc.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
      else proc.kill();
      await exited;
    }
    fs.rmSync(data, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
  t.after(stop);
  for (let i = 0; i < 300 && !log.includes('is open at') && proc.exitCode == null; i++) await wait(50);
  assert.ok(log.includes('is open at'), 'server started: ' + log);
  return {
    port, data, stop,
    req: (method, p, body) => request(port, method, p, body),
    async until(fn, ms = 30000) {
      const t0 = Date.now();
      for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t0 > ms) throw new Error('timed out\n' + log); await wait(60); }
    },
  };
}

test('a large follow-up with multibyte characters arrives intact (no U+FFFD at chunk boundaries)', async (t) => {
  const s = await startServer(t);
  try {
    const r = await s.req('POST', '/api/jobs', { demo: true, prompt: 'rush hour', seed: 1, speed: 0.25 });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const id = r.body.job.id;
    const text = 'é'.repeat(200000) + ' 日本語 🦎';
    const m = await s.req('POST', `/api/jobs/${id}/message`, { text });
    assert.equal(m.status, 200, JSON.stringify(m.body));
    const ev = await s.until(async () => {
      const evs = (await s.req('GET', `/api/jobs/${id}/events`)).body.events || [];
      return evs.find((e) => e.kind === 'job.message' && e.text && e.text.length > 1000);
    });
    assert.ok(!ev.text.includes('�'), 'no replacement characters');
    assert.equal(ev.text, text.trim());
    await s.req('POST', `/api/jobs/${id}/stop`);
  } finally { await s.stop(); }
});

test('an oversized body is refused with 413 and the server keeps answering', async (t) => {
  const s = await startServer(t);
  try {
    const r = await s.req('POST', '/api/jobs', { demo: true, prompt: 'x'.repeat(2100000) }).catch(() => ({ status: 413 }));
    assert.equal(r.status, 413);
    assert.equal((await s.req('GET', '/api/state')).status, 200);
  } finally { await s.stop(); }
});

test('an ended shift transcript: concurrent reads agree, and a changed raw file is read again', async (t) => {
  const s = await startServer(t);
  try {
    const r = await s.req('POST', '/api/jobs', { demo: true, prompt: 'hello', seed: 1, speed: 40 });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const id = r.body.job.id;
    await s.until(async () => { const st = (await s.req('GET', '/api/state')).body; return !(st.live || []).includes(id); });
    const url = `/api/jobs/${id}/transcript?worker=foreman`;
    const first = await s.req('GET', url);
    assert.equal(first.status, 200, JSON.stringify(first.body));
    const many = await Promise.all(Array.from({ length: 6 }, () => s.req('GET', url)));
    for (const x of many) assert.deepEqual(x.body, first.body);
    // The cache follows the file: a new line shows up on the next read.
    const raw = path.join(s.data, 'jobs', id + '.raw.jsonl');
    fs.appendFileSync(raw, JSON.stringify({ type: 'assistant', parent_tool_use_id: null, message: { id: 'zz', role: 'assistant', content: [{ type: 'text', text: 'appended after the end' }] } }) + '\n');
    const after = await s.req('GET', url);
    assert.equal(after.status, 200);
    assert.ok(JSON.stringify(after.body).includes('appended after the end'), 'changed file is parsed again');
    // A shift whose files are gone is a 404, not a stale cached answer.
    assert.equal((await s.req('DELETE', `/api/jobs/${id}`)).status, 200);
    assert.equal((await s.req('GET', url)).status, 404);
  } finally { await s.stop(); }
});
