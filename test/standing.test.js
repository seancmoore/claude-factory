'use strict';
// Standing orders: rounds that follow each other, each in a new session, until the owner stops them.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const S = require('../server/standing');
const { rig, wait, base } = require('./rig');

test('an order needs a prompt, a folder, a state file and the right to write it', () => {
  const o = S.clean({ ...base, effort: 'medium', maxWorkers: 2, on: false, round: 9 });
  assert.equal(o.on, true); assert.equal(o.round, 0); assert.equal(o.effort, 'medium');
  for (const k of ['prompt', 'cwd', 'stateFile']) assert.throws(() => S.clean({ ...base, [k]: '' }));
  assert.throws(() => S.clean({ ...base, mode: 'readonly' }));
  const c = S.clean({ prompt: 'New words' }, { ...o, round: 4 });
  assert.deepEqual([c.id, c.round, c.prompt, c.title], [o.id, 4, 'New words', 'Sheet']);
  assert.match(S.roundPrompt(o, 3), /round 3[\s\S]*STATE\.md/);
});

test('a round gets its own crew, no front desk and no manual for saving crews', () => {
  const C = require('../server/crew'), c = C.seedCrew(), profile = c.profiles.find((p) => p.crew.length);
  assert.deepEqual(Object.keys(C.agentsFor(profile, c, { round: true })).sort(), [...profile.crew].sort());
  const p = C.foremanPrompt({ maxWorkers: 2, profile, crew: c, round: true }), full = C.foremanPrompt({ maxWorkers: 2, profile, crew: c });
  assert.ok(p.length < full.length / 1.5);
  assert.doesNotMatch(p, /factory-save|FIRST hire/);
  assert.match(full, /factory-save/);
});

test('orders keep every tool only when asked', () => {
  assert.equal(S.clean(base).allTools, false);
  assert.equal(S.clean({ ...base, allTools: true }).allTools, true);
});

test('good rounds follow at once; failed, very short and empty ones back off', () => {
  const o = { weak: 0, idle: 0 }, long = 30 * 60000;
  assert.equal(S.next(o, { result: 'ok', ms: long }).wait, 1000);
  const waits = []; let c = { ...o };
  for (let i = 0; i < 8; i++) { const n = S.next(c, { isError: true, ms: long }); waits.push(n.wait / 60000); c = n; }
  assert.deepEqual(waits, [2, 4, 8, 16, 32, 60, 60, 60]);
  assert.equal(S.next(o, { result: 'ok', ms: 5000 }).wait, 120000, 'a round of seconds did nothing');
  assert.equal(S.next({ weak: 0, idle: 1 }, { result: 'x\n' + S.IDLE_WORD, ms: long }).wait, 60 * 60000);
});

test('rounds follow each other in new sessions until the order is stopped', async (t) => {
  const r = await rig(t);
  const { order } = await r.req('POST', '/api/standing', r.order);
  await r.until(() => r.calls().length >= 3);
  assert.ok(r.calls().every((c) => !c.resume && c.effort === 'medium'));
  assert.match(r.calls()[2].text, /This is round 3/);
  assert.ok(r.calls().every((c) => c.tools && c.ttl === '5m'), 'rounds start small and with the cheap cache');
  assert.ok(r.calls().every((c) => !c.cap && c.wait === '270000' && c.settings), 'the end of a failed command is not cut off');
  assert.equal((await r.req('PUT', `/api/standing/${order.id}`, { allTools: true })).order.allTools, true);
  const lean = r.calls().length;
  await r.until(() => r.calls().slice(lean + 1).some((c) => !c.tools));
  await r.req('POST', `/api/standing/${order.id}/stop`, {});
  await r.until(async () => !(await r.state()).live.length);
  const n = r.calls().length;
  await wait(1000); // rounds follow each other after 50 ms here
  assert.equal(r.calls().length, n, 'nothing starts after a stop');
  const s = await r.state();
  assert.equal(s.standing[0].on, false);
  assert.equal(s.standing[0].prompt, undefined, 'the long order text is not sent with every change');
  assert.equal(s.schedule.length, 0);
  await r.req('POST', `/api/standing/${order.id}/start`, {});
  await r.until(() => r.calls().length > n);
});

test('the Stop button on a working round stops the order', async (t) => {
  const r = await rig(t, ['hang']);
  await r.req('POST', '/api/standing', r.order);
  const s = await r.until(async () => { const x = await r.state(); return x.live.length && r.calls().length && x; });
  await r.req('POST', `/api/jobs/${s.live[0]}/stop`, {});
  await r.until(async () => { const x = await r.state(); return !x.live.length && !x.standing[0].on; });
  await wait(700);
  assert.equal(r.calls().length, 1);
});

test('a round cut off by a restart or a usage limit starts over in a new session', async (t) => {
  const r = await rig(t, ['hang']);
  await r.req('POST', '/api/standing', r.order);
  await r.until(() => r.calls().length === 1);
  await r.until(() => r.saved('jobs/index.json')[0]?.sessionId && r.saved('standing.json').length);
  await r.kill();
  fs.rmSync(path.join(r.dir, 'hang'));
  fs.writeFileSync(path.join(r.dir, 'limit'), '');
  await r.boot();
  await r.until(() => r.calls().length >= 4, 20000);
  assert.ok(r.calls().every((c) => !c.resume));
  assert.equal((await r.state()).live.length <= 1, true, 'one round at a time');
});
