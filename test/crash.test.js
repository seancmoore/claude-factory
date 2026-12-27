'use strict';
// A server that runs into an error of its own: the launcher starts it again and the order goes on, but not for ever.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { rig, wait, job } = require('./rig');

// the server throws as soon as the file `boom` is there; with `boom-stays` it does so on every start
function bomb(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cf-pre-')), pre = path.join(dir, 'boom.js').replace(/\\/g, '/');
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(pre, "const fs = require('fs'), f = __dirname + '/boom'; if (String(process.argv[1]).endsWith('index.js')) setInterval(() => { if (!fs.existsSync(f)) return; if (!fs.existsSync(f + '-stays')) fs.rmSync(f); throw new Error('boom'); }, 300).unref();\n");
  return { env: { NODE_OPTIONS: `--require "${pre}"` }, set: (stays) => { if (stays) fs.writeFileSync(path.join(dir, 'boom-stays'), ''); fs.writeFileSync(path.join(dir, 'boom'), ''); } };
}
const gone = (pid) => { try { process.kill(pid, 0); return false; } catch { return true; } };
const up = async (r) => { try { return await r.state(); } catch { return null; } };

test('a server that fails is started again and its order goes on, one round at a time', async (t) => {
  const b = bomb(t), r = await rig(t, ['hang'], b.env, 'bin/claude-factory.js');
  const { pid } = await r.state();
  await r.req('POST', '/api/standing', r.order);
  await r.until(async () => (await job(r, 0))?.sessionId);
  await wait(500); // saved by now
  const session = r.calls()[0];
  fs.rmSync(path.join(r.dir, 'hang'));
  b.set();
  const now = await r.until(async () => { const s = await up(r); return s && s.pid !== pid && s; });
  assert.equal(r.started().exitCode, null, 'the launcher stays');
  assert.match(r.log(), /The server stops: Error: boom[\s\S]*started again/);
  assert.equal(now.standing[0].on, true);
  if (session.pid) assert.ok(gone(session.pid), 'the session of the old server is not left beside the new one');
  await r.until(() => r.calls().length >= 2);
  const s = await r.state();
  assert.deepEqual(s.jobs.slice(-2).map((j) => j.status === 'interrupted'), [false, true], 'the cut off round is over');
  assert.ok(s.live.length <= 1, 'one round at a time');
});

test('a server that fails again and again stays closed after the fourth time', async (t) => {
  const b = bomb(t), r = await rig(t, [], b.env, 'bin/claude-factory.js');
  b.set(true);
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
