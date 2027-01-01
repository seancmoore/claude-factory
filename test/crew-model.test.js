// "One model for the whole crew" (config.crewModel): the Foreman gets --model, every worker the forced env, and an
// odd value reads as off. Runs the real server against a stand-in for Claude Code that records its args and env.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const net = require('net');
const { spawn, spawnSync } = require('child_process');
const { foremanPrompt, seedCrew } = require('../server/crew.js');

const ROOT = path.join(__dirname, '..');
const IS_WIN = process.platform === 'win32';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const freePort = () => new Promise((resolve, reject) => {
  const srv = net.createServer();
  srv.on('error', reject);
  srv.listen(0, '127.0.0.1', () => { const { port } = srv.address(); srv.close(() => resolve(port)); });
});
const FAKE = `const e = process.env;
require('fs').appendFileSync(e.FAKE_OUT, JSON.stringify({ args: process.argv.slice(2), sub: e.CLAUDE_CODE_SUBAGENT_MODEL || '', force: e.CLAUDE_CODE_SUBAGENT_MODEL_FORCE || '' }) + '\\n');`;

async function server(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cf-model-'));
  const data = path.join(dir, 'data'); const ws = path.join(dir, 'ws'); const outFile = path.join(dir, 'out.jsonl');
  fs.mkdirSync(data); fs.mkdirSync(ws);
  fs.writeFileSync(path.join(dir, 'fake.js'), FAKE);
  const bin = path.join(dir, IS_WIN ? 'claude.cmd' : 'claude');
  fs.writeFileSync(bin, IS_WIN ? '@node "%~dp0fake.js" %*\r\n' : '#!/bin/sh\nexec node "$(dirname "$0")/fake.js" "$@"\n');
  if (!IS_WIN) fs.chmodSync(bin, 0o755);
  const port = await freePort();
  const env = { ...process.env, FACTORY_NAMING: 'off', FACTORY_ONLINE_HOST: 'off', FACTORY_PORT: String(port), FACTORY_DATA: data, FACTORY_WORKSPACE: ws, CLAUDE_BIN: bin, FAKE_OUT: outFile };
  delete env.CLAUDE_CODE_SUBAGENT_MODEL; delete env.CLAUDE_CODE_SUBAGENT_MODEL_FORCE;
  const proc = spawn(process.execPath, [path.join(ROOT, 'server', 'index.js')], { env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  const exited = new Promise((r) => proc.once('exit', r));
  let log = '';
  proc.stdout.on('data', (d) => { log += d; }); proc.stderr.on('data', (d) => { log += d; });
  t.after(async () => {
    if (IS_WIN) spawnSync('taskkill', ['/pid', String(proc.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true }); else proc.kill();
    await exited;
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  });
  for (let i = 0; i < 300 && !log.includes('is open at') && proc.exitCode == null; i++) await wait(50);
  assert.ok(log.includes('is open at'), log);
  const req = (method, p, body) => fetch(`http://127.0.0.1:${port}${p}`, { method, headers: { 'x-factory': '1', 'content-type': 'application/json' }, body: body && JSON.stringify(body) }).then((r) => r.json());
  const runs = () => { try { return fs.readFileSync(outFile, 'utf8').trim().split('\n').map((l) => JSON.parse(l)); } catch { return []; } };
  const shift = async (body) => {
    const n = runs().length;
    await req('POST', '/api/jobs', { prompt: 'hello', cwd: ws, ...body });
    for (let i = 0; i < 300 && runs().length === n; i++) await wait(50);
    return runs()[n];
  };
  return { req, shift };
}
const modelArg = (r) => { const i = r.args.indexOf('--model'); return i < 0 ? '' : r.args[i + 1]; };

test('one model for the whole crew reaches the Foreman and forces every worker', async (t) => {
  const s = await server(t);
  const off = await s.shift({});
  assert.equal(modelArg(off), '');
  assert.deepEqual([off.sub, off.force], ['', '']);

  const put = await s.req('PUT', '/api/settings', { crewModel: 'claude-opus-5-6', lightModel: '' }); // with the Lookout: cheaper.test.js
  assert.equal(put.settings.crewModel, 'claude-opus-5-6');
  const on = await s.shift({ model: 'haiku' });
  assert.equal(modelArg(on), 'claude-opus-5-6');
  assert.deepEqual([on.sub, on.force], ['claude-opus-5-6', '1']);

  // Other settings leave it alone; a value that is not a model name turns it off.
  await s.req('PUT', '/api/settings', { idleMinutes: 10 });
  assert.equal((await s.req('GET', '/api/state')).settings.crewModel, 'claude-opus-5-6');
  for (const bad of ['--dangerous', 'a b', 'x"&calc', '']) assert.equal((await s.req('PUT', '/api/settings', { crewModel: bad })).settings.crewModel, '');
});

test('the Foreman is told to finish sheets as local files', () => {
  const p = foremanPrompt({ maxWorkers: 0, profile: null, crew: seedCrew() });
  assert.match(p, /edit the local file itself/);
  assert.match(p, /never a reason to stop/);
});
