'use strict';
// A server that runs into an error of its own: the launcher starts it again and the order goes on, but not for ever.
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { remove, wait, job, ...base } = require('./rig');

// These tests wait for Windows' list of programs, up to three times in a row. With all processors busy one list takes 15 to 30 seconds
// (5 on a quiet computer), and one that takes over 20 is asked for again. So the limit is far off: it only ends a wait for nothing.
const PATIENCE = 240000;
async function rig(...a) {
  const r = await base.rig(...a), { until } = r;
  r.until = (fn, ms = PATIENCE, what) => until(fn, ms, what);
  return r;
}

// the server fails as soon as the file `boom` is there, in the way it names; with `boom-stays` it does so on every start
function bomb(t, more = '') { // more: what else goes into each of our processes, the launcher too
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cf-pre-')), pre = path.join(dir, 'boom.js').replace(/\\/g, '/');
  t.after(() => remove(dir));
  fs.writeFileSync(pre, `const fs = require('fs'), f = __dirname + '/boom';
    const fail = () => { if (!fs.existsSync(f)) return; const how = fs.readFileSync(f, 'utf8'); if (!fs.existsSync(f + '-stays')) fs.rmSync(f); if (how === 'abort') process.abort(); throw new Error('boom'); };
    if (String(process.argv[1]).endsWith('index.js')) { if (fs.existsSync(__dirname + '/load')) { fs.rmSync(__dirname + '/load'); throw new Error('load'); } setInterval(fail, 300).unref(); }
    ${more}`);
  return { dir, env: { NODE_OPTIONS: `--require "${pre}"` }, set: (how = 'throw', name = 'boom') => fs.writeFileSync(path.join(dir, name), how) };
}
const front = (r, headers = {}) => new Promise((done) => { // what somebody who opens the factory gets
  require('http').get({ host: '127.0.0.1', port: r.port, path: '/', headers }, (res) => { let text = ''; res.on('data', (d) => { text += d; }); res.on('end', () => done({ status: res.statusCode, waiting: res.headers['x-lotlworks-waiting'], text })); }).on('error', () => done({}));
});
const run = (file, args, env) => new Promise((done) => { require('child_process').execFile(file, args, { windowsHide: true, timeout: 60000, env: { ...process.env, ...env } }, (e, out, err) => done({ code: e ? e.code : 0, out: out + err })); });
const gone = (pid) => { try { process.kill(pid, 0); return false; } catch { return true; } };
const up = async (r) => { try { return await r.state(); } catch { return null; } };

describe('crash', { concurrency: 3 }, () => { // side by side: they mostly wait, each with its own server, port and folder

for (const how of ['throw', 'abort']) {
  test(`a server that fails (${how}) is started again and its order goes on, one session at a time`, async (t) => {
    const b = bomb(t), r = await rig(t, [], b.env, 'bin/lotlworks.js');
    const { pid } = await r.state();
    r.set('slow', 600000); // it would work on beside the next one, for longer than the wait below
    await r.req('POST', '/api/standing', r.order);
    await r.until(async () => (await job(r, 0))?.sessionId);
    await r.until(() => fs.statSync(path.join(r.dir, `beat-${r.calls()[0].pid}`), { throwIfNoEntry: false })?.size && r.saved('jobs/index.json')[0]?.sessionId && r.saved('standing.json')[0]?.on);
    const [old] = r.calls();
    r.unset('slow');
    b.set(how);
    await r.until(async () => { const s = await up(r); return s && s.pid !== pid; }); // Windows lists all programs first, twice
    const seen = Date.now(), beat = () => Number(fs.readFileSync(path.join(r.dir, `beat-${old.pid}`), 'utf8'));
    await wait(400);
    assert.ok(beat() > 0, 'it did work');
    assert.ok(beat() <= seen, 'the session of the old server has ended before the next server is there');
    assert.equal(r.started().exitCode, null, 'the launcher stays');
    assert.match(r.log(), /The server failed \(.+\) and is started again/);
    await r.until(() => r.calls().length >= 2);
    const s = await r.state();
    assert.equal(s.standing[0].on, true);
    assert.equal(s.jobs.at(-1).status, 'interrupted'); assert.ok(s.live.length <= 1);
  });
}

test('a server that does not come up after a failure is tried again; at the first start it is not', async (t) => {
  const b = bomb(t), r = await rig(t, [], b.env, 'bin/lotlworks.js');
  const { pid } = await r.state();
  b.set('', 'load'); b.set();
  await r.until(async () => { const s = await up(r); return s && s.pid !== pid; });
  assert.equal(r.log().match(/started again/g).length, 2);
  const kept = fs.readFileSync(path.join(r.dir, 'data', 'crash.log'), 'utf8');
  assert.match(kept, /The server stops: Error: boom\n\s+at /, 'the reason is kept for whoever started it without a window');
  assert.match(kept, /started again/);
});

test('a server that fails again and again stays closed after the fourth time', async (t) => {
  const b = bomb(t), r = await rig(t, [], b.env, 'bin/lotlworks.js');
  b.set('', 'boom-stays'); b.set();
  await r.until(() => r.started().exitCode != null);
  // A computer with too much to do can refuse to start a program at all (Windows: 0xC0000142, seen in CI). That start failed as well,
  // but without our error, and when it was the last one the launcher leaves with its code.
  const refused = (r.log().match(/code 3221225794\b/g) || []).length;
  assert.ok(r.started().exitCode === 70 || (refused && r.started().exitCode === 0xC0000142), `code ${r.started().exitCode}`);
  assert.equal(r.log().match(/The server stops: Error: boom/g).length, 4 - refused);
  assert.match(r.log(), /failed 4 times in half an hour/);
});

test('a server that is ended from outside is not started again', async (t) => {
  const r = await rig(t, [], {}, 'bin/lotlworks.js');
  process.kill((await r.state()).pid, 'SIGKILL');
  await r.until(() => r.started().exitCode != null || r.started().signalCode);
  await wait(2500);
  assert.equal(await up(r), null);
  assert.doesNotMatch(r.log(), /started again/);
});

test('only what a session itself started counts as its leftovers', () => {
  const { family: f } = require('../server/leftovers'), family = (...a) => f(...a).map((p) => p.pid), P = (pid, parent, born) => ({ pid, parent, born });
  const session = [{ pid: 10, at: 100000 }], until = 500000;
  assert.deepEqual(family([P(10, 1, 100010), P(11, 10, 100100), P(12, 11, 200000)], session, until), [10, 11, 12]);
  assert.deepEqual(family([P(11, 10, 100100), P(12, 11, 200000)], session, until), [11, 12], 'the one in between is gone already');
  assert.deepEqual(family([P(10, 1, 100010), P(13, 10, 600000)], session, until), [10, 13], 'it still lives and has started something since');
  assert.deepEqual(family([P(20, 10, 5000)], session, until), [], 'older than the session: its parent had the same number once');
  assert.deepEqual(family([P(10, 1, 503000), P(21, 10, 504000)], session, until), [], 'the number was given to another program since');
  const ended = [{ ...session[0], till: 520000 }];
  assert.deepEqual(family([P(14, 10, 519000), P(15, 14, 530000)], ended, until), [14, 15], 'started before we ended its parent');
  assert.deepEqual(family([P(16, 10, 520001)], ended, until), [], 'started after that: by another program with the same number');
});

// What the launcher does: `starts` gets a line for each server, `busy` has the port taken once, `ctrl-c` is what it says.
const LAUNCHER = `if (String(process.argv[1]).endsWith('index.js')) fs.appendFileSync(__dirname + '/starts', 'x');
  else if (String(process.argv[1]).endsWith('lotlworks.js')) {
    const net = require('net'), listen = net.Server.prototype.listen, once = (n) => { if (!fs.existsSync(__dirname + '/' + n)) return false; fs.rmSync(__dirname + '/' + n); return true; };
    net.Server.prototype.listen = function (...a) { if (!once('busy')) return listen.apply(this, a); setImmediate(() => this.emit('error', Object.assign(new Error('busy'), { code: 'EADDRINUSE' }))); return this; };
    setInterval(() => { if (once('ctrl-c')) process.emit('SIGINT'); }, 100).unref();
  }`;

test('the wait before the next start has a page that says why, also when the port was taken at first', async (t) => {
  const b = bomb(t, LAUNCHER), r = await rig(t, [], b.env, 'bin/lotlworks.js');
  const { pid } = await r.state();
  b.set('', 'busy'); b.set();
  const f = await r.until(async () => { const got = await front(r); return got.waiting && got; });
  assert.equal(f.status, 503);
  assert.match(f.text, /The server failed \(code 70\) and is started again/);
  await r.until(async () => { const s = await up(r); return s && s.pid !== pid; });
  assert.equal((await front(r)).waiting, undefined, 'the port is the server\'s again');
  assert.ok(!fs.existsSync(path.join(b.dir, 'busy')));
  assert.equal(fs.readFileSync(path.join(b.dir, 'starts'), 'utf8'), 'xx');
});

const { spawn, execFile } = require('child_process');
const sleeper = (t) => { const p = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 600000)'], { stdio: 'ignore', windowsHide: true, detached: process.platform !== 'win32' }); t.after(() => p.kill()); return p; };
// When Windows says it was born. Date.now() after the start can be more than the allowed second later on a busy computer.
const bornAt = (p) => new Promise((done, no) => { execFile('powershell', ['-NoProfile', '-NonInteractive', '-Command', `([DateTimeOffset](Get-Process -Id ${p.pid}).StartTime).ToUnixTimeMilliseconds()`], { windowsHide: true }, (e, out) => (e ? no(e) : done(Number(out)))); });
const clear = (sessions, o) => new Promise((r) => require('../server/leftovers').endLeftovers(sessions, Date.now(), o, r));

const NO_LIST = `const cp = require('child_process'), run = cp.execFile; // instead of the list, a program that is never done in time
    cp.execFile = (c, a, o, then) => (c === 'powershell' && fs.existsSync(__dirname + '/no-list') ? run(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], { ...o, timeout: 200 }, then) : run(c, a, o, then));`;

test('without a list of processes nothing is ended and nothing goes on, until there is one', { skip: process.platform !== 'win32' }, async (t) => {
  const p = sleeper(t), at = Date.now(), said = [], times = []; // 999990, the session itself, is gone; what it started (p) works on
  let asked = 0, early = 0;
  await clear([{ pid: 999990, at }], { say: (s) => said.push(s), list: (then, ms) => {
    asked++; times.push(ms);
    if (asked <= 4) { if (gone(p.pid)) early++; return then(null); }
    then(gone(p.pid) ? [] : [{ pid: p.pid, parent: 999990, born: at }]);
  } });
  assert.ok(gone(p.pid)); assert.equal(early, 0); assert.ok(asked >= 6, asked + ' tries');
  assert.equal(said.filter((s) => /waits until that is known/.test(s)).length, 1);
  assert.deepEqual(times.slice(0, 4), [20000, 40000, 60000, 60000]);
});

test('a number that belongs to another program by now is left alone, and closing does not wait for a list', { skip: process.platform !== 'win32' }, async (t) => {
  const p = sleeper(t), old = Date.now() - 60000;
  let asked = 0;
  await clear([{ pid: p.pid, at: old }], { list: (then) => { asked++; then(asked === 1 ? [{ pid: p.pid, parent: 1, born: old }] : []); } });
  assert.equal(asked, 2); assert.ok(!gone(p.pid), 'the list was old: the number has been given away since');
  asked = 0;
  await clear([{ pid: p.pid, at: old }], { list: (then) => { asked++; then(null); }, stopped: () => asked >= 4 });
  assert.ok(!gone(p.pid), 'no list, no certainty');
  const said = [];
  await clear([{ pid: p.pid, at: old }], { say: (s) => said.push(s), list: () => { asked = 9; }, stopped: () => asked === 9 });
  assert.equal(said.length, 1); assert.match(said[0], /they may still be running/);
});

test('a second start during the wait starts no server, and closing says what may still be running', { skip: process.platform !== 'win32' }, async (t) => {
  const b = bomb(t, `${LAUNCHER} ${NO_LIST}`), r = await rig(t, [], b.env, 'bin/lotlworks.js');
  r.set('slow', 600000);
  await r.req('POST', '/api/standing', r.order);
  const old = await r.until(() => { const c = r.calls()[0]; return c && fs.statSync(path.join(r.dir, `beat-${c.pid}`), { throwIfNoEntry: false })?.size && c.pid; });
  t.after(() => { try { process.kill(old); } catch { /* gone */ } });
  b.set('', 'no-list'); b.set();
  await r.until(() => /waits until that is known/.test(r.log()));
  assert.match((await front(r)).text, /Windows does not say which programs are running/);
  assert.equal((await front(r, { host: 'example.com' })).status, 403);
  assert.equal(await up(r), null, 'an open page goes on trying');
  const env = { ...b.env, FACTORY_PORT: String(r.port), FACTORY_DATA: path.join(r.dir, 'data'), FACTORY_WORKSPACE: r.dir, CLAUDE_BIN: path.join(r.dir, 'claude.cmd') };
  const second = await run(process.execPath, [path.join(__dirname, '../bin/lotlworks.js'), '--no-open'], env);
  assert.equal(second.code, 1); assert.match(second.out, /no second one is started/);
  // the shortcut: opens the page (here it only prints what it would start), no message about another program
  const link = await run('powershell', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', `function Start-Process { "start $args" }; function Add-Type { throw 'a message' }; & '${path.join(__dirname, '../scripts/launch-windows.ps1')}'`], env);
  assert.match(link.out, new RegExp(`^start .*http://127\\.0\\.0\\.1:${r.port}\\s*$`));
  assert.equal(fs.readFileSync(path.join(b.dir, 'starts'), 'utf8'), 'x', 'one server so far');
  b.set('', 'ctrl-c');
  await r.until(() => r.started().exitCode != null);
  assert.match(r.log(), /they may still be running/);
  assert.ok(!gone(old), 'and it is');
  assert.equal(fs.readFileSync(path.join(b.dir, 'starts'), 'utf8'), 'x');
  process.kill(old); await r.until(() => gone(old));
});

// The window closed, the Task Manager: no word is possible any more. The start after it has to know by itself.
test('a launcher that is gone in the middle of the wait: the next start ends the old session first', { skip: process.platform !== 'win32' }, async (t) => {
  const b = bomb(t, `${LAUNCHER} ${NO_LIST}`), r = await rig(t, [], b.env, 'bin/lotlworks.js');
  r.set('slow', 600000);
  await r.req('POST', '/api/standing', r.order);
  const beat = (c) => c && Number(fs.readFileSync(path.join(r.dir, `beat-${c.pid}`), { encoding: 'utf8', flag: 'a+' }));
  const old = await r.until(() => { const c = r.calls()[0]; return beat(c) && r.saved('standing.json')[0]?.on && c; });
  let ended = false; // then its number may be another program's
  t.after(() => { if (!ended) try { process.kill(old.pid); } catch { /* gone */ } });
  b.set('', 'no-list'); b.set();
  await r.until(() => /waits until that is known/.test(r.log()));
  r.started().kill('SIGKILL');
  await r.until(() => r.started().signalCode);
  assert.ok(!gone(old.pid), 'the old session works on');
  const boot = r.boot(); // the list still fails
  await r.until(() => /was closed before the sessions of its last server had ended/.test(r.log()));
  const f = await r.until(async () => { const got = await front(r); return got.waiting && got; });
  assert.match(f.text, /was closed before the sessions of its last server had ended/);
  assert.equal(fs.readFileSync(path.join(b.dir, 'starts'), 'utf8'), 'x', 'no second server beside it');
  fs.rmSync(path.join(b.dir, 'no-list'));
  await boot;
  const seen = Date.now();
  await wait(400);
  ended = gone(old.pid);
  assert.ok(beat(old) <= seen && ended, 'it has ended before the next server is there');
  assert.ok(!fs.existsSync(path.join(r.dir, 'data', 'leftovers.json')), 'nothing is left to be ended');
});

test('a file from before a restart of the computer holds nothing up, also when there is never a list', { skip: process.platform !== 'win32' }, async (t) => {
  const b = bomb(t, `${NO_LIST}
    if (String(process.argv[1]).endsWith('lotlworks.js')) { const os = require('os'), now = Date.now(); fs.writeFileSync(__dirname + '/no-list', '');
      fs.writeFileSync(process.env.FACTORY_DATA + '/leftovers.json', JSON.stringify({ host: os.hostname(), uptime: os.uptime() + 5000, saved: now - 60000, until: now - 90000, sessions: [{ pid: 999990, at: now - 3600000 }] })); }`);
  const r = await rig(t, [], b.env, 'bin/lotlworks.js'); // (waits until the server is there)
  assert.ok(!fs.existsSync(path.join(r.dir, 'data', 'leftovers.json'))); assert.ok(!/old sessions|waits until/.test(r.log()));
});

test('what is kept for the next start says what was found, and nothing that is not certain is ended by it', { skip: process.platform !== 'win32' }, async (t) => {
  const { leftOpen } = require('../server/leftovers'), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cf-left-')), file = path.join(dir, 'leftovers.json');
  t.after(() => remove(dir));
  assert.equal(leftOpen(file), null);
  const now = Date.now(), H = 3600000, up = os.uptime(), s = { pid: 5, at: now - 9 * H };
  const note = (more, said) => { fs.writeFileSync(file, typeof more === 'string' ? more : JSON.stringify({ host: os.hostname(), uptime: up, saved: now, until: now - H, sessions: [s], ...more })); return leftOpen(file, said); };
  assert.ok(note({ sessions: [s, { pid: 6, at: now - 60000, till: now - 1000 }] }), 'also one that was born after the failure');
  const bad = { 'cut off': '{"until":1', empty: '', null: 'null', list: '[]', 'no session': { sessions: [] }, 'not a number': { sessions: [{ pid: '5', at: 1 }] }, 'nobody': { sessions: [null] }, 'no failure': { until: null },
    'without name and uptime': { host: undefined, uptime: undefined }, 'another computer': { host: 'another' },
    'clock put back': { saved: now + H }, 'clock put back a while ago': { saved: now - 60000, uptime: up - 2 * H / 1000 }, 'restarted, longer up than before': { saved: now - 9 * H, until: now - 9 * H, uptime: up - 1, sessions: [{ pid: 5, at: now - 10 * H }] },
    'failed later than saved': { until: now + H }, 'born later than saved': { sessions: [{ ...s, at: now + H }] }, 'ended later than saved': { sessions: [{ ...s, till: now + H }] }, 'ended before the failure': { sessions: [{ ...s, till: now - 2 * H }] }, 'end is no time': { sessions: [{ ...s, till: 'x' }] } };
  for (const [what, more] of Object.entries(bad)) {
    const said = [];
    assert.equal(note(more, (x) => said.push(x)), null, what); assert.equal(said.length, 1, what);
    assert.equal(fs.existsSync(file), what === 'another computer', what);
  }
  assert.equal(note({ uptime: up + 1000 }, () => assert.fail('a restart is no news')), null); assert.ok(!fs.existsSync(file));
  const p = sleeper(t), at = Date.now(), until = at - 60000; // 999990 > p, both a minute older than they are: only the list says so
  let look = 0, said = '';
  const go = (sessions, o) => new Promise((done) => require('../server/leftovers').endLeftovers(sessions, until, { file, ...o }, done));
  await go([{ pid: 999990, at: until }], { list: (then) => { look++; then([{ pid: p.pid, parent: 999990, born: until }]); }, stopped: () => look > 1, say: (x) => { said = x; } });
  assert.match(said, /The next start of Lotlworks looks for them/);
  assert.ok(!gone(p.pid), 'its number, but born at another moment');
  await go([{ pid: 999990, at: until }], { file: path.join(dir, 'none', 'leftovers.json'), list: () => {}, stopped: () => true, say: (x) => { said = x; } });
  assert.match(said, /restart the computer before you start/, 'it could not be written: no promise');
  const left = leftOpen(file); // closed while it was still in the list
  assert.equal(left.until, until); assert.deepEqual(left.sessions.map((s) => s.pid), [999990, p.pid]);
  await go(left.sessions, { list: (then) => then([{ pid: p.pid, parent: 1, born: at }]) }); // after a restart of the computer, say
  assert.ok(!gone(p.pid), 'a stranger with the same number'); assert.equal(leftOpen(file), null);
});

test('clock and uptime drift apart over days: an old session is still found, one that is not certain is not, and it says so', { skip: process.platform !== 'win32' }, (t) => {
  const { leftOpen, family } = require('../server/leftovers'), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cf-left-')), file = path.join(dir, 'leftovers.json'), uptime = os.uptime;
  t.after(() => remove(dir));
  const now = Date.now(), D = 24 * 3600000, saved = now - 3 * D, until = saved - 60000, s = { pid: 5, at: until - 3600000, till: until + 1000 };
  const note = (drift, { up = 9 * D, days = 3, ...more } = {}) => { // up: how long the computer was up when it was written
    const said = [], at = now - days * D;
    os.uptime = () => (up + days * D + drift) / 1000;
    fs.writeFileSync(file, JSON.stringify({ host: os.hostname(), uptime: up / 1000, saved: at, until: at - 60000, sessions: [{ ...s, at: at - 60000 - 3600000, till: at - 59000 }], ...more }));
    try { return { left: leftOpen(file, (x) => said.push(x)), said }; } finally { os.uptime = uptime; }
  };
  assert.equal(note(9000).left.until, until); assert.equal(note(9000).said.length, 0);
  for (const drift of [30000, -30000]) {
    const { left, said } = note(drift);
    assert.match(said.join(), /has drifted by 30 seconds/); assert.equal(said.length, 1);
    const born = (ms) => family([{ pid: 7, parent: 5, born: until + ms }], left.sessions, left.until).length;
    assert.equal(born(-60000), 1, 'its own'); assert.equal(born(-29000), 0, 'after a step back of 30 seconds a stranger looks like this');
  }
  for (const [what, got] of Object.entries({ 'too much for three days': note(50000), 'too much for an hour': note(15000, { days: 1 / 24 }), 'a restart moves it by as much': note(30000, { up: 20000 }), 'a session that had only just begun': note(30000, { sessions: [s, { pid: 6, at: until - 20000 }] }) })) {
    assert.equal(got.left, null, what); assert.match(got.said.join(), /Nothing is ended by it/, what);
  }
});

test('a note from another computer may be deleted, and one that cannot be read is not passed over in silence', { skip: process.platform !== 'win32' }, (t) => {
  const { leftOpen } = require('../server/leftovers'), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cf-left-')), file = path.join(dir, 'leftovers.json'), said = [];
  t.after(() => remove(dir));
  fs.writeFileSync(file, JSON.stringify({ host: 'another' }));
  assert.equal(leftOpen(file, (x) => said.push(x)), null); assert.match(said[0], /from another computer.*delete the file/); assert.ok(fs.existsSync(file));
  const L = require('../server/leftovers'), now = Date.now(), ours = [{ pid: 5, at: now - 3600000 }];
  assert.ok(L.keep(file, now, ours)); assert.equal(JSON.parse(fs.readFileSync(file)).host, 'another', 'theirs is not written over');
  assert.deepEqual(leftOpen(file, () => {}), { until: now, sessions: ours }, 'ours is beside it');
  L.drop(file);
  assert.deepEqual(fs.readdirSync(dir), ['leftovers.json'], 'ours is gone, theirs stays');
  L.keep(file, now, ours); fs.rmSync(file); // the other computer is done with its own
  assert.deepEqual(leftOpen(file, () => {}).sessions, ours);
  const [own] = fs.readdirSync(dir);
  fs.writeFileSync(path.join(dir, own), '{'); // damaged: the message names the file it is about
  assert.equal(leftOpen(file, (x) => said.push(x)), null); assert.ok(said.pop().includes(`(${own}) is damaged`));
  assert.deepEqual(fs.readdirSync(dir), []);
  fs.mkdirSync(file); // the simplest thing that is there and cannot be read
  assert.equal(leftOpen(file, (x) => said.push(x)), null); assert.match(said[1], /could not be read \(EISDIR\).*Nothing is ended/);
  fs.rmdirSync(file);
  assert.equal(leftOpen(file, (x) => said.push(x)), null); assert.equal(said.length, 2, 'no file: no word');
});

// Windows tells a closed console window as SIGHUP, and ends a process that does not listen for it at once. (Tried with a real window too.)
// `slow-kill`: taskkill only gets to its work after 10 seconds. `no-help`: the program that is to end the sessions then does not run.
// `closed` gets what the server itself saw: whether the note was there at once, and how long it stayed.
const CLOSING = `if (String(process.argv[1]).endsWith('leftovers.js') && fs.existsSync(__dirname + '/no-help')) process.exit(1);
  if (String(process.argv[1]).endsWith('index.js')) { const cp = require('child_process'), run = cp.execFile;
  cp.execFile = (c, a, ...more) => (c === 'taskkill' && fs.existsSync(__dirname + '/slow-kill') ? run(process.execPath, ['-e', 'setTimeout(() => require("child_process").execFileSync("taskkill", ' + JSON.stringify(a) + '), 10000)'], ...more) : run(c, a, ...more));
  setInterval(() => { if (!fs.existsSync(__dirname + '/close')) return; fs.rmSync(__dirname + '/close');
    const t0 = Date.now(); if (!process.emit('SIGHUP')) process.exit(1);
    const noted = fs.existsSync(process.env.FACTORY_DATA + '/leftovers.json');
    process.on('exit', () => fs.writeFileSync(__dirname + '/closed', JSON.stringify({ noted, ms: Date.now() - t0 }))); }, 50).unref(); }`;
const closed = (b) => JSON.parse(fs.readFileSync(path.join(b.dir, 'closed'), 'utf8'));
async function working(t) { // a factory in a window, with a session at work
  const b = bomb(t, CLOSING), r = await rig(t, [], b.env, 'bin/lotlworks.js');
  r.set('slow', 600000);
  await r.req('POST', '/api/standing', r.order);
  const beat = (c) => Number(c && fs.statSync(path.join(r.dir, `beat-${c.pid}`), { throwIfNoEntry: false })?.size && fs.readFileSync(path.join(r.dir, `beat-${c.pid}`), 'utf8'));
  const old = await r.until(() => { const c = r.calls()[0]; return beat(c) && r.saved('standing.json')[0]?.on && r.saved('jobs/index.json')[0]?.sessionId && c; });
  return { b, r, beat, old, note: path.join(r.dir, 'data', 'leftovers.json') };
}
test('the window is closed while it works: the sessions end with it, and the shift stays one to go on with', async (t) => {
  const { b, r, old, note } = await working(t);
  b.set('', 'close');
  await r.until(() => r.started().exitCode != null);
  const late = fs.existsSync(note); // a busy computer: the server had to leave first, and the session ends a little later
  if (late) await r.until(() => gone(old.pid)); else await wait(300);
  assert.ok(gone(old.pid), 'the session has ended');
  assert.equal(r.saved('jobs/index.json')[0].status, 'running', 'cut off, not stopped'); assert.equal(r.saved('standing.json')[0].on, true);
  assert.ok(!late || closed(b).ms >= 4000, 'the note only stays when the time ran out');
});
test('the window is closed and taskkill is too slow: the session ends all the same, without another start', { skip: process.platform !== 'win32' }, async (t) => {
  const { b, r, old, note } = await working(t);
  let ended = false; // then its number may be another program's
  t.after(() => { if (!ended) try { process.kill(old.pid); } catch { /* gone */ } });
  b.set('', 'slow-kill'); b.set('', 'close');
  await r.until(() => r.started().exitCode != null);
  assert.ok(closed(b).ms < 7000, 'it does not wait for ever');
  ended = await r.until(() => gone(old.pid), PATIENCE, 'the session works on, and nobody ends it');
  assert.ok(fs.existsSync(note), 'the next start looks once more');
});
test('a note of another computer: the page says it in words, with the same time after an update and a failure, and it is still there after the end', { skip: process.platform !== 'win32' }, async (t) => {
  const b = bomb(t, `if (String(process.argv[1]).endsWith('lotlworks.js')) fs.writeFileSync(process.env.FACTORY_DATA + '/leftovers.json', '{"host":"another"}');${CLOSING}`);
  const r = await rig(t, [], b.env, 'bin/lotlworks.js'), note = path.join(r.dir, 'data', 'leftovers.json');
  const { pid, startNote } = await r.state();
  assert.match(startNote.text, /from another computer/);
  const next = (old) => r.until(async () => { const s = await up(r); return s && s.pid !== old && s; });
  await r.req('POST', '/api/restart');
  const updated = await next(pid);
  assert.deepEqual(updated.startNote, startNote, 'after an update');
  await r.until(async () => !(await up(r))?.restarting);
  b.set();
  assert.deepEqual((await next(updated.pid)).startNote, startNote, 'after a failure');
  r.set('slow', 600000);
  await r.req('POST', '/api/standing', r.order);
  const old = await r.until(() => r.calls()[0]);
  b.set('', 'close');
  await r.until(() => r.started().exitCode != null && gone(old.pid)); // on a busy computer the session ends a little after the server
  assert.equal(fs.readFileSync(note, 'utf8'), '{"host":"another"}');
});
test('the window is closed and there is no time to end the sessions: the next start ends them first', { skip: process.platform !== 'win32' }, async (t) => {
  const { b, r, beat, old, note } = await working(t);
  let ended = false; // then its number may be another program's
  t.after(() => { if (!ended) try { process.kill(old.pid); } catch { /* gone */ } });
  b.set('', 'slow-kill'); b.set('', 'no-help'); b.set('', 'close');
  await r.until(() => r.started().exitCode != null);
  assert.ok(closed(b).noted, 'written down at once'); assert.ok(closed(b).ms < 7000, 'it does not wait for ever'); assert.ok(!gone(old.pid), 'the old session works on'); assert.ok(fs.existsSync(note));
  await r.boot();
  const seen = Date.now();
  await wait(400);
  ended = gone(old.pid);
  assert.ok(ended && beat(old) <= seen, 'it has ended before the next server is there'); assert.match(r.log(), /was closed before the sessions of its last server had ended/);
  assert.ok(!fs.existsSync(note));
});

test('a program that takes long to end: what it still started meanwhile is found, what came later is not touched', { skip: process.platform !== 'win32' }, async (t) => {
  const cp = require('child_process'), run = cp.execFile, file = require.resolve('../server/leftovers'), kept = require.cache[file];
  delete require.cache[file];
  cp.execFile = (c, a, ...more) => run(c, a.map((x) => x.replace('$p.Kill()', '')), ...more); // told to end, it does not within the two seconds
  let slow; try { slow = require(file); } finally { cp.execFile = run; require.cache[file] = kept; }
  const p = sleeper(t), at = await bornAt(p), P = (q, parent, born) => ({ pid: q.pid, parent, born });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cf-left-')), note = path.join(dir, 'leftovers.json');
  t.after(() => remove(dir));
  let look = 0, late, other, lateAt, otherAt, saved = false; // saved: its end is in the file before the next look
  const watch = setInterval(() => { try { if (look === 1 && /"till":/.test(fs.readFileSync(note, 'utf8'))) saved = true; } catch { /* not there yet */ } }, 50);
  t.after(() => clearInterval(watch));
  const done = new Promise((then) => slow.endLeftovers([{ pid: p.pid, at }], at - 60000, { file: note, stopped: () => look > 8, list: (say) => {
    if (++look === 1) { late = sleeper(t); lateAt = Date.now(); return say([P(p, 1, at)]); }
    if (!other) { p.kill(); other = sleeper(t); otherAt = Date.now(); } // it ends only now, unseen
    if (look === 3) late.kill();
    say([...(gone(late.pid) ? [] : [P(late, p.pid, lateAt)]), P(other, p.pid, otherAt)]);
  } }, then));
  await done;
  assert.ok(saved); assert.ok(look >= 3, 'the late one was found'); assert.ok(!gone(other.pid), 'a stranger lives');
});

test('what a session starts between the look and its end is found too', { skip: process.platform !== 'win32' }, async (t) => {
  const p = sleeper(t), at = await bornAt(p), P = (q, parent, born) => ({ pid: q.pid, parent, born });
  let look = 0, late, other, lateAt, otherAt;
  await new Promise((done) => require('../server/leftovers').endLeftovers([{ pid: p.pid, at }], at - 60000, { list: (then) => { // it failed a minute ago
    if (++look === 1) { late = sleeper(t); return bornAt(late).then((ms) => { lateAt = ms; then([P(p, 1, at)]); }); } // made just before `late` was there
    if (!other) { other = sleeper(t); otherAt = Date.now(); } // p has ended: its number may be another program's
    then([...(gone(late.pid) ? [] : [P(late, p.pid, lateAt)]), P(other, p.pid, otherAt)]);
  } }, done));
  assert.ok(gone(p.pid)); assert.ok(gone(late.pid), 'the late one has ended'); assert.ok(!gone(other.pid), 'a stranger lives');
});

test('a list that times out: the next server is not there before the old session is gone', { skip: process.platform !== 'win32' }, async (t) => {
  const b = bomb(t, NO_LIST);
  const r = await rig(t, [], b.env, 'bin/lotlworks.js');
  const { pid } = await r.state();
  r.set('slow', 600000);
  await r.req('POST', '/api/standing', r.order);
  await r.until(() => { const c = r.calls()[0]; return c && fs.statSync(path.join(r.dir, `beat-${c.pid}`), { throwIfNoEntry: false })?.size && r.saved('standing.json')[0]?.on; });
  const beat = () => Number(fs.readFileSync(path.join(r.dir, `beat-${r.calls()[0].pid}`), 'utf8'));
  b.set('', 'no-list'); b.set();
  await r.until(() => /waits until that is known/.test(r.log()));
  await wait(6000); // it used to go on after three tries
  assert.equal(await up(r), null, 'no next server yet');
  assert.ok(Date.now() - beat() < 2000, 'the old session still works');
  fs.rmSync(path.join(b.dir, 'no-list'));
  await r.until(async () => { const s = await up(r); return s && s.pid !== pid; });
  const seen = Date.now();
  await wait(400);
  assert.ok(beat() <= seen, 'it has ended before the next server is there');
});

test('what was found once is not lost when its parent ends first', { skip: process.platform !== 'win32' }, async (t) => {
  const child = sleeper(t), at = await bornAt(child), P = (pid, parent) => ({ pid, parent, born: at });
  let look = 0;
  const seen = [];
  await clear([{ pid: 999990, at }], { list: (then) => { // 999990 > 999991 > child; the one in between is gone at the second look
    look++; seen.push(gone(child.pid));
    then(look === 1 ? [P(999990, 1), P(999991, 999990)] : gone(child.pid) ? [] : [P(child.pid, 999991)]);
  } });
  assert.ok(gone(child.pid)); assert.ok(look >= 3, look + ' looks'); // more when Windows takes its time to end it
});

});
