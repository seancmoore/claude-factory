'use strict';
// Rounds that were told to end: what still works is waited for, what only hangs about is ended (see stuck.test.js).
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { rig, wait, job, lastEvent } = require('./rig');

describe('stuck-close', { concurrency: 3 }, () => { // side by side: they mostly wait, each with its own server, port and folder

// FACTORY_DEAD_MS here is also how long the stand-in may take to start. With 4 seconds a busy machine lost rounds that had
// only just begun: the kill was on its way while the round still answered.
test('a session that answered and was told to end, but is held open, is ended with all it started', async (t) => {
  const r = await rig(t, ['deaf'], { FACTORY_TICK_MS: '300', FACTORY_DEAD_MS: '10000' });
  const { job: own } = await r.req('POST', '/api/jobs', { prompt: 'x', cwd: r.dir });
  await r.until(async () => (await job(r, 0)).status === 'waiting');
  await r.req('POST', `/api/jobs/${own.id}/end`);
  await r.req('POST', '/api/standing', r.order);
  await r.until(async () => (await job(r, 1))?.status === 'done', 60000);
  const { id } = await job(r, 1);
  assert.ok((await r.state()).live.includes(own.id), 'only rounds: an ordinary shift is left alone');
  r.unset('deaf');
  await r.req('POST', `/api/jobs/${own.id}/stop`);
  assert.ok((await r.req('GET', `/api/jobs/${id}/events`)).events.some((e) => /something it had started kept it open/.test(e.text || '')));
});

for (const [what, flags] of [['a background command', { bg: 14000 }], ['a background worker', { bg: 14000, agent: '' }], ['a turn it started by itself', { again: 14000 }]]) {
  test(`a round told to end is not cut off while ${what} still runs`, async (t) => {
    // (it is clocked out by hand here, so it must not close by itself first: a slow machine never saw it wait)
    const r = await rig(t, [], { FACTORY_TICK_MS: '300', FACTORY_DEAD_MS: '10000', FACTORY_ROUND_CLOSE_MS: '60000' });
    for (const [f, v] of Object.entries(flags)) r.set(f, v);
    await r.req('POST', '/api/standing', r.order);
    await r.until(async () => (await job(r, 0))?.status === 'waiting');
    const { id } = await job(r, 0);
    await r.req('POST', `/api/jobs/${id}/end`);
    await r.until(async () => !(await r.state()).live.length, 60000);
    assert.equal(r.finished().length, 1, 'it finished');
    const end = await lastEvent(r, id);
    assert.deepEqual([end.status, end.reason], ['done', 'user']);
  });
}

test('a round whose process has ended is not taken for stuck', async (t) => {
  const r = await rig(t, ['leave'], { FACTORY_TICK_MS: '100', FACTORY_DEAD_MS: '10000', FACTORY_EXIT_WAIT_MS: '13000' });
  await r.req('POST', '/api/standing', r.order);
  await r.until(async () => (await job(r, 0))?.status === 'done', 60000);
  const { events } = await r.req('GET', `/api/jobs/${(await job(r, 0)).id}/events`);
  assert.ok(!events.some((e) => /kept it open/.test(e.text || '')));
});

test('clocking out a round that waits for the limit stops its order at once, plan and all', async (t) => {
  const r = await rig(t, ['deaf', 'limit-soon'], { FACTORY_RESUME_MIN_MS: '20000' });
  await r.req('POST', '/api/standing', r.order);
  await r.until(async () => (await job(r, 0))?.pausedUntil);
  await r.req('POST', `/api/jobs/${(await job(r, 0)).id}/end`);
  const s = await r.state();
  assert.equal(s.live.length, 1, 'still there');
  assert.deepEqual([s.standing[0].on, s.schedule.length, s.jobs[0].pausedUntil], [false, 0, null]);
  await r.req('POST', `/api/standing/${s.standing[0].id}/start`, {}); // on again, and clocked out again
  await r.req('POST', `/api/jobs/${s.live[0]}/end`);
  assert.equal((await r.state()).standing[0].on, false);
});

test('a plan that finds the last round still open ends it and is carried out', async (t) => {
  // the round hits the limit, is clocked out, and does not go; the limit is over before the short limit is
  const r = await rig(t, ['deaf', 'limit-soon'], { FACTORY_RESUME_MIN_MS: '20000', FACTORY_DEAD_MS: '600000' });
  await r.req('PUT', '/api/settings', { idleMinutes: 0.01 });
  await r.req('POST', '/api/standing', r.order);
  await r.until(async () => (await job(r, 0))?.pausedUntil);
  const first = await job(r, 0);
  await r.until(async () => (await r.req('GET', `/api/jobs/${first.id}/events`)).events.some((e) => e.kind === 'job.closing'));
  assert.deepEqual((await r.state()).live, [first.id], 'closed, and still there');
  const [plan] = (await r.state()).schedule;
  await r.req('POST', `/api/schedule/${plan.id}/now`);
  assert.equal((await r.state()).schedule.length, 1, 'the plan is not dropped');
  r.unset('deaf');
  await r.until(() => r.calls().length >= 2);
  assert.equal((await job(r, 0)).status, 'done');
  assert.equal((await r.state()).standing[0].on, true);
});

test('a plan does not cut off what the last round still has running', async (t) => {
  const r = await rig(t, ['limit-soon'], { FACTORY_RESUME_MIN_MS: '20000' });
  r.set('bg', 5000);
  await r.req('PUT', '/api/settings', { idleMinutes: 0.01 });
  await r.req('POST', '/api/standing', r.order);
  await r.until(async () => (await job(r, 0))?.pausedUntil);
  const { id } = await job(r, 0);
  await r.until(async () => (await r.req('GET', `/api/jobs/${id}/events`)).events.some((e) => e.kind === 'job.closing'));
  await r.req('POST', `/api/schedule/${(await r.state()).schedule[0].id}/now`);
  await r.until(async () => !(await r.state()).live.length);
  assert.equal(r.finished().length, 1);
  assert.equal((await r.state()).schedule.length, 1, 'the plan stays');
});

test('a round the system refuses to start is planned again, later each time', async (t) => {
  const pre = path.join(fs.mkdtempSync(path.join(require('os').tmpdir(), 'cf-pre-')), 'throw.js').replace(/\\/g, '/');
  t.after(() => fs.rmSync(path.dirname(pre), { recursive: true, force: true }));
  fs.writeFileSync(pre, "const cp = require('child_process'), real = cp.spawn; cp.spawn = function (cmd) { if (String(cmd).includes('claude')) throw Object.assign(new Error('spawn ENOMEM'), { code: 'ENOMEM' }); return real.apply(this, arguments); };");
  const r = await rig(t, [], { NODE_OPTIONS: `--require "${pre}"`, FACTORY_ROUND_GAP: '1' });
  await r.req('POST', '/api/standing', r.order);
  await r.until(async () => (await r.state()).jobs.length);
  const s = await r.state();
  assert.equal(s.jobs[0].status, 'failed');
  assert.equal(s.standing[0].weak, 1);
  assert.equal(s.schedule.length, 1);
  assert.ok(s.schedule[0].at - Date.now() > 60000, 'in about 2 minutes, not at once');
});

});
