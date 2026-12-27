// HTTP tests for the read-only shift endpoints added in Features 1 (audit pass 2): transcripts, export (md and
// json), the raw stream download and the SSE /api/stream hello frame, driven through the real server with a demo
// shift (no real Claude call). Also the static handler's answer to a malformed %-escape.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');
const http = require('node:http');
const { spawn } = require('node:child_process');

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
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const freePort = () => new Promise((resolve, reject) => {
  const s = net.createServer();
  s.unref();
  s.on('error', reject);
  s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); });
});

function request(port, { method = 'GET', path: p = '/', headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, method, path: p, headers: { host: `127.0.0.1:${port}`, ...headers } }, (res) => {
      let s = '';
      res.setEncoding('utf8');
      res.on('data', (d) => { s += d; });
      res.on('end', () => {
        let json = null;
        try { json = JSON.parse(s); } catch { /* not json */ }
        resolve({ status: res.statusCode, headers: res.headers, text: s, json });
      });
    });
    req.on('error', reject);
    if (body !== undefined) req.write(typeof body === 'string' ? body : JSON.stringify(body));
    req.end();
  });
}

// Reads the first SSE frame of /api/stream, then closes the connection.
function firstFrame(port) {
  return new Promise((resolve, reject) => {
    const req = http.get({ host: '127.0.0.1', port, path: '/api/stream', headers: { host: `127.0.0.1:${port}` } }, (res) => {
      let s = '';
      res.setEncoding('utf8');
      res.on('data', (d) => {
        s += d;
        const end = s.indexOf('\n\n');
        if (end === -1) return;
        req.destroy();
        resolve({ status: res.statusCode, type: res.headers['content-type'], frame: s.slice(0, end) });
      });
    });
    req.on('error', (e) => { if (e.code !== 'ECONNRESET') reject(e); });
    req.setTimeout(10000, () => { req.destroy(); reject(new Error('no SSE frame')); });
  });
}

async function startServer(t) {
  const port = await freePort();
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cf-http2-'));
  const fake = noClaude(tmp);
  const child = spawn(process.execPath, [SERVER], {
    env: { ...process.env, FACTORY_NAMING: 'off', FACTORY_PORT: String(port), FACTORY_DATA: path.join(tmp, 'data'), FACTORY_WORKSPACE: path.join(tmp, 'workspace'), CLAUDE_BIN: fake.bin, FACTORY_DEMO_MAX_SPEED: '20' },
    stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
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
    fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    assert.equal(called, false, 'the server tried to start Claude Code');
  });
  for (let i = 0; i < 150; i++) {
    if (child.exitCode != null) break;
    try { if ((await request(port, { path: '/api/state' })).status === 200) return { port, origin: `http://127.0.0.1:${port}` }; } catch { /* not up yet */ }
    await wait(100);
  }
  throw new Error(`server did not start on port ${port}:\n${log}`);
}

const mutate = (origin) => ({ 'content-type': 'application/json', 'x-factory': '1', origin });

test('http: transcript, export, raw and stream endpoints answer for a live and a finished demo shift', async (t) => {
  const { port, origin } = await startServer(t);

  const hello = await firstFrame(port);
  assert.equal(hello.status, 200);
  assert.match(hello.type, /text\/event-stream/);
  const h = JSON.parse(hello.frame.replace(/^data: /, ''));
  assert.equal(h.type, 'hello');
  assert.ok(Array.isArray(h.jobs) && Array.isArray(h.live), 'hello carries the public state');

  const start = await request(port, { method: 'POST', path: '/api/jobs', headers: mutate(origin), body: { demo: true, prompt: 'find me a jacket', seed: 1, speed: 12 } });
  assert.equal(start.status, 200, start.text);
  const id = start.json.job.id;

  // A live shift exports what exists so far.
  await wait(500);
  const liveMd = await request(port, { path: `/api/jobs/${id}/export?format=md` });
  assert.equal(liveMd.status, 200, liveMd.text);
  assert.ok((await request(port, { path: '/api/state' })).json.live.includes(id), 'still live during the export');
  const liveJson = await request(port, { path: `/api/jobs/${id}/export?format=json` });
  assert.equal(liveJson.status, 200);
  assert.ok(liveJson.json.events.some((e) => e.kind === 'job.created'), 'the live export has the opening event');
  assert.equal((await request(port, { path: `/api/jobs/${id}/raw` })).status, 200, 'a live shift has a raw stream');

  let job = null;
  for (let i = 0; i < 400; i++) {
    const s = await request(port, { path: '/api/state' });
    job = s.json.jobs.find((j) => j.id === id);
    if (job && job.status === 'done' && !s.json.live.includes(id)) break;
    await wait(100);
  }
  assert.equal(job && job.status, 'done', 'the demo shift finished');

  // Transcripts: the foreman's, then a worker's (which opens with its ticket).
  const fore = await request(port, { path: `/api/jobs/${id}/transcript?worker=foreman` });
  assert.equal(fore.status, 200, fore.text);
  assert.equal(fore.json.worker, 'foreman');
  assert.ok(fore.json.items.length > 0, 'the foreman said something');
  assert.ok(Array.isArray(fore.json.workers) && fore.json.workers.length > 0, 'the demo hired workers');
  const w = fore.json.workers[0];
  const tw = await request(port, { path: `/api/jobs/${id}/transcript?worker=${encodeURIComponent(w.id)}` });
  assert.equal(tw.status, 200);
  assert.equal(tw.json.worker, w.id);
  assert.equal(tw.json.items[0].kind, 'prompt', 'a worker transcript opens with its ticket');
  assert.equal((await request(port, { path: `/api/jobs/${id}/transcript` })).status, 400, 'a worker is required');
  assert.equal((await request(port, { path: `/api/jobs/${id}/transcript?worker=..%2fx` })).status, 400);
  assert.equal((await request(port, { path: '/api/jobs/nope/transcript?worker=foreman' })).status, 404);

  // Export: markdown and json are attachments named after the shift; json matches the events endpoint.
  const md = await request(port, { path: `/api/jobs/${id}/export?format=md` });
  assert.equal(md.status, 200);
  assert.match(md.headers['content-type'], /^text\/markdown/);
  assert.equal(md.headers['content-disposition'], `attachment; filename="claude-factory-${id}.md"`);
  assert.ok(md.text.length > 100 && md.text.length > liveMd.text.length, 'the finished dossier has more than the live one');
  assert.equal((await request(port, { path: `/api/jobs/${id}/export` })).text, md.text, 'md is the default');
  const js = await request(port, { path: `/api/jobs/${id}/export?format=json` });
  assert.equal(js.status, 200);
  assert.match(js.headers['content-type'], /^application\/json/);
  assert.equal(js.headers['content-disposition'], `attachment; filename="claude-factory-${id}.json"`);
  assert.equal(js.json.meta.id, id);
  const ev = await request(port, { path: `/api/jobs/${id}/events` });
  assert.deepEqual(js.json.events.map((e) => e.seq), ev.json.events.map((e) => e.seq), 'json export has every event');
  assert.equal((await request(port, { path: `/api/jobs/${id}/export?format=x` })).status, 400);
  assert.equal((await request(port, { path: '/api/jobs/nope/export' })).status, 404);

  const raw = await request(port, { path: `/api/jobs/${id}/raw` });
  assert.equal(raw.status, 200);
  assert.equal(raw.headers['content-disposition'], `attachment; filename="${id}.raw.jsonl"`);
  assert.ok(raw.text.split('\n').filter(Boolean).every((l) => { try { JSON.parse(l); return true; } catch { return false; } }), 'raw is ndjson');
  assert.equal((await request(port, { path: '/api/jobs/nope/raw' })).status, 404);
});

// The static handler runs decodeURIComponent on the path; a broken escape used to throw URIError into the
// catch-all, which answered 500.
test('http: a malformed %-escape in a static path is a 400, not a 500', async (t) => {
  const { port } = await startServer(t);
  for (const p of ['/%E0%A4%A', '/%', '/a%zz.js']) {
    const r = await request(port, { path: p });
    assert.equal(r.status, 400, `${p} gave ${r.status}`);
  }
});
