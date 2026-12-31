'use strict';
// A server that runs into an error of its own: the launcher starts it again and the order goes on, but not for ever.
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { rig, remove, wait, job } = require('./rig');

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
const gone = (pid) => { try { process.kill(pid, 0); return false; } catch { return true; } };
const up = async (r) => { try { return await r.state(); } catch { return null; } };

describe('crash', { concurrency: 3 }, () => { // side by side: they mostly wait, each with its own server, port and folder

for (const how of ['throw', 'abort']) {
  test(`a server that fails (${how}) is started again and its order goes on, one session at a time`, async (t) => {
    const b = bomb(t), r = await rig(t, [], b.env, 'bin/lotlworks.js');
    const { pid } = await r.state();
    r.set('slow', 180000); // it would work on beside the next one, for longer than the wait below
    await r.req('POST', '/api/standing', r.order);
    await r.until(async () => (await job(r, 0))?.sessionId);
    await r.until(() => fs.statSync(path.join(r.dir, `beat-${r.calls()[0].pid}`), { throwIfNoEntry: false })?.size && r.saved('jobs/index.json')[0]?.sessionId && r.saved('standing.json')[0]?.on);
    const [old] = r.calls();
    r.unset('slow');
    b.set(how);
    await r.until(async () => { const s = await up(r); return s && s.pid !== pid; }, 90000); // Windows lists all programs first, twice: slow on a busy computer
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
  await r.until(() => r.started().exitCode != null, 60000);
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
});

const { spawn } = require('child_process');
const sleeper = (t) => { const p = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], { stdio: 'ignore', windowsHide: true, detached: process.platform !== 'win32' }); t.after(() => p.kill()); return p; };
const clear = (sessions, o) => new Promise((r) => require('../server/leftovers').endLeftovers(sessions, Date.now(), o, r));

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
  await clear([{ pid: p.pid, at: old }], { list: () => { asked = 9; }, stopped: () => asked === 9 });
});

test('a list that times out: the next server is not there before the old session is gone', { skip: process.platform !== 'win32' }, async (t) => {
  const b = bomb(t, `const cp = require('child_process'), run = cp.execFile; // instead of the list, a program that is never done in time
    cp.execFile = (c, a, o, then) => (c === 'powershell' && fs.existsSync(__dirname + '/no-list') ? run(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], { ...o, timeout: 200 }, then) : run(c, a, o, then));`);
  const r = await rig(t, [], b.env, 'bin/lotlworks.js');
  const { pid } = await r.state();
  r.set('slow', 180000);
  await r.req('POST', '/api/standing', r.order);
  await r.until(() => { const c = r.calls()[0]; return c && fs.statSync(path.join(r.dir, `beat-${c.pid}`), { throwIfNoEntry: false })?.size && r.saved('standing.json')[0]?.on; });
  const beat = () => Number(fs.readFileSync(path.join(r.dir, `beat-${r.calls()[0].pid}`), 'utf8'));
  b.set('', 'no-list'); b.set();
  await r.until(() => /waits until that is known/.test(r.log()), 30000);
  await wait(6000); // it used to go on after three tries
  assert.equal(await up(r), null, 'no next server yet');
  assert.ok(Date.now() - beat() < 2000, 'the old session still works');
  fs.rmSync(path.join(b.dir, 'no-list'));
  await r.until(async () => { const s = await up(r); return s && s.pid !== pid; }, 90000);
  const seen = Date.now();
  await wait(400);
  assert.ok(beat() <= seen, 'it has ended before the next server is there');
});

test('what was found once is not lost when its parent ends first', { skip: process.platform !== 'win32' }, async (t) => {
  const child = sleeper(t), at = Date.now(), P = (pid, parent) => ({ pid, parent, born: at });
  let look = 0;
  const seen = [];
  await clear([{ pid: 999990, at }], { list: (then) => { // 999990 > 999991 > child; the one in between is gone at the second look
    look++; seen.push(gone(child.pid));
    then(look === 1 ? [P(999990, 1), P(999991, 999990)] : gone(child.pid) ? [] : [P(child.pid, 999991)]);
  } });
  assert.ok(gone(child.pid)); assert.ok(look >= 3, look + ' looks'); // more when Windows takes its time to end it
});

});
