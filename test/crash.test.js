'use strict';
// A server that runs into an error of its own: the launcher starts it again and the order goes on, but not for ever.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { rig, wait, job } = require('./rig');

// the server fails as soon as the file `boom` is there, in the way it names; with `boom-stays` it does so on every start
function bomb(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cf-pre-')), pre = path.join(dir, 'boom.js').replace(/\\/g, '/');
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(pre, `const fs = require('fs'), f = __dirname + '/boom';
    const fail = () => { if (!fs.existsSync(f)) return; const how = fs.readFileSync(f, 'utf8'); if (!fs.existsSync(f + '-stays')) fs.rmSync(f); if (how === 'abort') process.abort(); throw new Error('boom'); };
    if (String(process.argv[1]).endsWith('index.js')) { if (fs.existsSync(__dirname + '/load')) { fs.rmSync(__dirname + '/load'); throw new Error('load'); } setInterval(fail, 300).unref(); }`);
  return { env: { NODE_OPTIONS: `--require "${pre}"` }, set: (how = 'throw', name = 'boom') => fs.writeFileSync(path.join(dir, name), how) };
}
const gone = (pid) => { try { process.kill(pid, 0); return false; } catch { return true; } };
const up = async (r) => { try { return await r.state(); } catch { return null; } };

for (const how of ['throw', 'abort']) {
  test(`a server that fails (${how}) is started again and its order goes on, one session at a time`, async (t) => {
    const b = bomb(t), r = await rig(t, [], b.env, 'bin/claude-factory.js');
    const { pid } = await r.state();
    r.set('slow', 60000); // it would work on for a minute beside the next one
    await r.req('POST', '/api/standing', r.order);
    await r.until(async () => (await job(r, 0))?.sessionId);
    await wait(500); // saved by now
    const [old] = r.calls();
    r.unset('slow');
    b.set(how);
    await r.until(async () => { const s = await up(r); return s && s.pid !== pid; });
    assert.ok(gone(old.pid), 'the session of the old server has ended before the next server is there');
    assert.equal(r.started().exitCode, null, 'the launcher stays');
    assert.match(r.log(), /The server failed \(.+\) and is started again/);
    await r.until(() => r.calls().length >= 2);
    const s = await r.state();
    assert.equal(s.standing[0].on, true);
    assert.equal(s.jobs.at(-1).status, 'interrupted'); assert.ok(s.live.length <= 1);
  });
}

test('a server that does not come up after a failure is tried again; at the first start it is not', async (t) => {
  const b = bomb(t), r = await rig(t, [], b.env, 'bin/claude-factory.js');
  const { pid } = await r.state();
  b.set('', 'load'); b.set();
  await r.until(async () => { const s = await up(r); return s && s.pid !== pid; });
  assert.equal(r.log().match(/started again/g).length, 2);
  const kept = fs.readFileSync(path.join(r.dir, 'data', 'crash.log'), 'utf8');
  assert.match(kept, /The server stops: Error: boom\n\s+at /, 'the reason is kept for whoever started it without a window');
  assert.match(kept, /started again/);
});

test('a server that fails again and again stays closed after the fourth time', async (t) => {
  const b = bomb(t), r = await rig(t, [], b.env, 'bin/claude-factory.js');
  b.set('', 'boom-stays'); b.set();
  await r.until(() => r.started().exitCode != null, 60000);
  assert.equal(r.started().exitCode, 70);
  assert.equal(r.log().match(/The server stops: Error: boom/g).length, 4);
  assert.match(r.log(), /failed 4 times in half an hour/);
});

test('a server that is ended from outside is not started again', async (t) => {
  const r = await rig(t, [], {}, 'bin/claude-factory.js');
  process.kill((await r.state()).pid, 'SIGKILL');
  await r.until(() => r.started().exitCode != null || r.started().signalCode);
  await wait(2500);
  assert.equal(await up(r), null);
  assert.doesNotMatch(r.log(), /started again/);
});

test('only what a session itself started counts as its leftovers', () => {
  const { family } = require('../server/leftovers'), P = (pid, parent, born) => ({ pid, parent, born });
  const session = [{ pid: 10, at: 100000 }], until = 500000;
  assert.deepEqual(family([P(10, 1, 100010), P(11, 10, 100100), P(12, 11, 200000)], session, until), [10, 11, 12]);
  assert.deepEqual(family([P(11, 10, 100100), P(12, 11, 200000)], session, until), [11, 12], 'the one in between is gone already');
  assert.deepEqual(family([P(10, 1, 100010), P(13, 10, 600000)], session, until), [10, 13], 'it still lives and has started something since');
  assert.deepEqual(family([P(20, 10, 5000)], session, until), [], 'older than the session: its parent had the same number once');
  assert.deepEqual(family([P(10, 1, 503000), P(21, 10, 504000)], session, until), [], 'the number was given to another program since');
});
