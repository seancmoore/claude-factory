'use strict';
// A real server with a stand-in for Claude Code, for the tests of standing orders and restarts. Files in the rig's folder tell
// the stand-in what to do (see FAKE). No tests in here.
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const net = require('net');
const { spawn, execFile } = require('child_process');

const ROOT = path.join(__dirname, '..');
const IS_WIN = process.platform === 'win32';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const base = { title: 'Sheet', prompt: 'Improve the sheet', cwd: '/w', stateFile: '/w/STATE.md', mode: 'full' };

const FAKE = `
const fs = require('fs'), path = require('path');
const out = (o) => process.stdout.write(JSON.stringify(o) + '\\n');
const args = process.argv.slice(2);
const has = (f) => fs.existsSync(path.join(__dirname, f));
const ms = (f) => Number(fs.readFileSync(path.join(__dirname, f), 'utf8'));
const finished = () => fs.appendFileSync(path.join(__dirname, 'finished'), JSON.stringify({ pid: process.pid, t: Date.now() }) + '\\n');
if (args.includes('--system-prompt-file')) { // asked for the name of a job (server/label.js)
  let text = '';
  process.stdin.on('data', (d) => { text += d; });
  process.stdin.on('end', () => {
    fs.appendFileSync(path.join(__dirname, 'calls.jsonl'), JSON.stringify({ name: true, text, tools: args[args.indexOf('--tools') + 1], model: args[args.indexOf('--model') + 1] }) + '\\n');
    setTimeout(() => { process.stdout.write(has('name') ? fs.readFileSync(path.join(__dirname, 'name'), 'utf8') : ''); process.exit(0); }, has('name-slow') ? ms('name-slow') : 0);
  });
  return;
}
let buf = '', busy = false, eof = false;
process.stdin.on('data', (d) => {
  buf += d; const i = buf.indexOf('\\n'); if (i < 0) return;
  const text = JSON.parse(buf.slice(0, i)).message.content[0].text; buf = buf.slice(i + 1);
  fs.appendFileSync(path.join(__dirname, 'calls.jsonl'), JSON.stringify({ args, env: process.env, pid: process.pid, t: Date.now(), resume: args.includes('--resume'), effort: args[args.indexOf('--effort') + 1], tools: args.includes('--tools'), ttl: process.env.CLAUDE_CODE_PROMPT_CACHE_TTL, wait: process.env.BASH_MAX_TIMEOUT_MS, cap: process.env.BASH_MAX_OUTPUT_LENGTH, settings: args.includes('--settings') ? JSON.parse(fs.readFileSync(args[args.indexOf('--settings') + 1], 'utf8')) : null, text }) + '\\n');
  const slow = has('slow') && ms('slow'), bg = has('bg') && ms('bg'); // read before it speaks: tests take the file away once they have heard from it
  out({ type: 'system', subtype: 'init', session_id: 'sess-' + process.pid, model: 'fake' });
  if (has('chatty')) for (let i = 0; i < 800; i++) out({ type: 'assistant', message: { id: 'm' + i, role: 'assistant', content: [{ type: 'text', text: 'line ' + i + ' of a long answer' }] } });
  if (has('rate')) out({ type: 'rate_limit_event', rate_limit_info: { status: 'allowed', unifiedWindows: JSON.parse(fs.readFileSync(path.join(__dirname, 'rate'), 'utf8')) } });
  const cost = has('cost') ? { total_cost_usd: ms('cost'), session_id: 'sess-' + process.pid } : {};
  const done = () => out({ type: 'result', subtype: 'success', is_error: false, result: 'done', session_id: 'x', usage: {}, ...cost });
  if (fs.existsSync(path.join(__dirname, 'hang'))) return setInterval(() => { if (fs.existsSync(path.join(__dirname, 'go'))) { fs.rmSync(path.join(__dirname, 'go')); done(); } }, 50);
  if (fs.existsSync(path.join(__dirname, 'leave'))) { // ends, and leaves a program behind that holds its output
    require('child_process').spawn(process.execPath, ['-e', 'setTimeout(() => {}, 25000)'], { cwd: require('os').tmpdir(), stdio: ['ignore', 'inherit', 'ignore'], detached: true, windowsHide: true }).unref();
    done();
    return setTimeout(() => process.exit(0), 100);
  }
  if (slow !== false) { // a long step: says nothing for so many ms, then answers, also when it was told to end meanwhile
    busy = true;
    const beat = fs.openSync(path.join(__dirname, 'beat-' + process.pid), 'w'); // it lives: its number says little, Windows gives it to another program
    setInterval(() => fs.writeSync(beat, String(Date.now()), 0), 50).unref(); // written over in place: never empty, also when it is ended in the middle
    return setTimeout(() => { busy = false; finished(); done(); if (eof && !has('deaf')) process.exit(0); }, slow);
  }
  if (bg !== false) { // answers, and a background worker (agent) or command goes on for so many ms without a word
    busy = true;
    out({ type: 'system', subtype: 'background_tasks_changed', tasks: [{ task_id: 'a', task_type: has('agent') ? 'local_agent' : 'local_bash' }] });
    setTimeout(() => { busy = false; finished(); out({ type: 'system', subtype: 'background_tasks_changed', tasks: [] }); if (eof) process.exit(0); }, bg);
  }
  if (has('limit-soon')) { fs.rmSync(path.join(__dirname, 'limit-soon')); return out({ type: 'result', subtype: 'success', is_error: true, result: 'Claude AI usage limit reached|' + Math.floor(Date.now() / 1000), session_id: 'x', usage: {} }); }
  if (fs.existsSync(path.join(__dirname, 'limit'))) { fs.rmSync(path.join(__dirname, 'limit')); return out({ type: 'result', subtype: 'success', is_error: true, result: 'Claude AI usage limit reached|' + (Math.floor(Date.now() / 1000) - 100), session_id: 'x', usage: {} }); }
  done();
});
process.stdin.on('end', () => {
  eof = true;
  if (has('again')) { // told to end, it starts one more turn by itself, which takes so many ms
    const n = ms('again'); fs.rmSync(path.join(__dirname, 'again'));
    out({ type: 'assistant', message: { content: [{ type: 'text', text: 'back' }] } });
    return setTimeout(() => { finished(); out({ type: 'result', subtype: 'success', is_error: false, result: 'done', session_id: 'x', usage: {} }); process.exit(0); }, n);
  }
  if (has('deaf')) return setInterval(() => {}, 1000); if (!busy) process.exit(0); // deaf: something it started keeps it open
});
`;
// Below the numbers the system gives to anybody who asks (from 32768 on): a server that is started again leaves its port for
// seconds, and with such a number another program could have it by then.
const isFree = (port) => new Promise((done) => { const s = net.createServer(); s.once('error', () => done(false)); s.listen(port, '127.0.0.1', () => s.close(() => done(true))); });
// A free port is not enough: between that look and the start of the server, and while a server restarts, another test would see it
// free too. So whoever takes a port also listens on the one 6000 higher, until its process ends: no other test, in this file or
// another, gets the port meanwhile. The system drops it with the process, so a test that is killed leaves nothing locked.
const hold = (port) => new Promise((done) => { const s = net.createServer((c) => c.destroy()); s.once('error', () => done(null)); s.listen(port, '127.0.0.1', () => { s.unref(); done(s); }); });
async function freePort() {
  for (;;) {
    const port = 20000 + Math.floor(Math.random() * 6000), held = await hold(port + 6000);
    if (!held) continue;
    if (await isFree(port)) return port;
    held.close();
  }
}
// Deletes a folder that a server had. A second line only: the server has to have ended (kill() below waits for that). Windows lets go
// of its files a moment later, and the retries of rmSync only try the emptied folder again, not a file that came late.
async function remove(dir) {
  for (let left = 5; ; left--) {
    try { return fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); } catch (e) { if (!left) throw e; await wait(200); }
  }
}
function request(port, method, p, body) {
  return new Promise((resolve, reject) => {
    const data = body ? JSON.stringify(body) : '';
    const r = http.request({ host: '127.0.0.1', port, method, path: p, headers: { 'x-factory': '1', 'content-type': 'application/json', 'content-length': Buffer.byteLength(data) } }, (res) => {
      let s = ''; res.on('data', (d) => { s += d; }); res.on('end', () => resolve(JSON.parse(s)));
    });
    r.on('error', reject); r.end(data);
  });
}
const over = (p) => p.exitCode != null || p.signalCode != null;
async function rig(t, flags = [], env = {}, script = 'server/index.js') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cf-stand-')), data = path.join(dir, 'data');
  fs.mkdirSync(data);
  fs.writeFileSync(path.join(dir, 'fake.js'), FAKE);
  for (const f of flags) fs.writeFileSync(path.join(dir, f), '');
  const bin = path.join(dir, IS_WIN ? 'claude.cmd' : 'claude');
  fs.writeFileSync(bin, IS_WIN ? '@node "%~dp0fake.js" %*\r\n' : '#!/bin/sh\nexec node "$(dirname "$0")/fake.js" "$@"\n', { mode: 0o755 });
  const port = await freePort();
  let log = '', proc = null, pid = 0; // pid: the server on the port, also when it has replaced the one we started
  // The folder is this rig's alone, so it tells our server from one that somebody else has on the port.
  const foreign = (s) => !!s.defaultCwd && s.defaultCwd !== dir;
  // Nobody of ours. Only a refused connection or another server's answer says so: one that gets no answer is a server that hangs.
  const nobody = () => Promise.race([r.state().then(foreign, (e) => e.code === 'ECONNREFUSED'), new Promise((done) => { setTimeout(done, 5000, false).unref(); })]);
  const end = (p) => new Promise((done) => { if (IS_WIN) return execFile('taskkill', ['/pid', String(p), '/T', '/F'], { windowsHide: true }, done); try { process.kill(p, 'SIGKILL'); } catch { /* gone */ } done(); });
  const r = {
    closeMs: 30000, dir, port, set: (f, v = '') => fs.writeFileSync(path.join(dir, f), String(v)), unset: (f) => fs.rmSync(path.join(dir, f), { force: true }), log: () => log, order: { ...base, cwd: dir, stateFile: path.join(dir, 'STATE.md'), effort: 'medium' },
    calls: () => { try { return fs.readFileSync(path.join(dir, 'calls.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l)); } catch { return []; } },
    finished: () => { try { return fs.readFileSync(path.join(dir, 'finished'), 'utf8').trim().split('\n').map((l) => JSON.parse(l)); } catch { return []; } },
    saved: (name) => { try { return JSON.parse(fs.readFileSync(path.join(data, name), 'utf8')); } catch { return []; } }, // the lists are saved a moment after a change
    state: () => request(port, 'GET', '/api/state'),
    req: (m, p, b) => request(port, m, p, b),
    async boot() {
      log = '';
      proc = spawn(process.execPath, [path.resolve(ROOT, script), '--no-open'], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
        env: { ...process.env, FACTORY_NAMING: 'off', CLAUDE_CONFIG_DIR: path.join(dir, 'claude-home'), CLAUDE_CODE_DISABLE_BACKGROUND_TASKS: '', ...Object.fromEntries(['MODEL', 'MODEL_FORCE', 'EFFORT', 'PROMPT_CACHE_TTL'].map((k) => ['CLAUDE_CODE_SUBAGENT_' + k, ''])), CLAUDE_CODE_MAX_CONCURRENT_SUBAGENTS: '', BASH_MAX_OUTPUT_LENGTH: '', BASH_MAX_TIMEOUT_MS: '', FACTORY_PORT: String(port), FACTORY_DATA: data, FACTORY_WORKSPACE: dir, CLAUDE_BIN: bin, FACTORY_ONLINE_HOST: 'off', FACTORY_ROUND_CLOSE_MS: '50', FACTORY_ROUND_GAP: '0', FACTORY_RESUME_MIN_MS: '50', FACTORY_RESTART_WAIT_MS: '100', FACTORY_ORPHAN_WAIT_MS: '1500', FACTORY_PLAN_MIN_MS: '50', ...env } });
      const p = proc;
      pid = p.pid; p.shut = false; p.once('close', () => { p.shut = true; });
      proc.stdout.on('data', (d) => { log += d; }); proc.stderr.on('data', (d) => { log += d; });
      await r.until(() => { assert.equal(proc.exitCode, null, log); return log.includes('is open at'); });
    },
    // Ends the server, but only one that still runs: the number of one that has ended may be that of another test's program by now.
    // Then waits for the last one: under the launcher the server outlives it for a moment and still saves. It holds the same
    // output, which closes with the last of them.
    async kill() {
      if (pid === proc.pid ? !over(proc) : !await nobody()) await end(pid);
      await r.until(async () => proc.shut && await nobody(), r.closeMs, 'a server of this test never closed');
    },
    started: () => proc,
    async adopt(p) { await r.until(() => proc.exitCode != null); pid = p; }, // the old one ends once the new one has answered for 2 seconds
    // The limit only matters when something is wrong. A busy computer has taken more than 30 seconds to start a server.
    async until(fn, ms = 60000, what = fn) { for (const t0 = Date.now(); ;) { const v = await fn(); if (v) return v; assert.ok(Date.now() - t0 < ms, 'timed out: ' + what); await wait(50); } },
  };
  t.after(async () => {
    let last = 0, open = null; // last: the one on the port, whoever started it
    try { // the sessions first: they write to the folder too, and outlive a server that is killed
      const s = await r.state();
      if (foreign(s)) throw new Error('not our server'); // nothing on it is ours to stop
      last = s.pid;
      for (const o of s.standing) await r.req('POST', `/api/standing/${o.id}/stop`, { now: true });
      for (const id of s.live) await r.req('POST', `/api/jobs/${id}/stop`);
      await r.until(async () => !(await r.state()).live.length, 5000);
    } catch { /* not up */ }
    try { await r.kill(); } catch (e) { open = e; if (last) await end(last); proc.stdout.destroy(); proc.stderr.destroy(); } // it fails the test, but does not stay
    await remove(dir).catch((e) => { throw open || e; });
    if (open) throw open;
  });
  await r.boot();
  return r;
}
const job = async (r, i) => (await r.state()).jobs.slice().reverse()[i]; // oldest first
const lastEvent = async (r, id) => (await r.req('GET', `/api/jobs/${id}/events`)).events.at(-1);

module.exports = { rig, freePort, remove, wait, job, lastEvent, base, ROOT };
