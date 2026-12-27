'use strict';
// Sessions that hang, that do not end, or that never start: the order goes on, and nothing healthy is cut off.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const S = require('../server/standing');
const { awakeClock } = require('../server/overnight');
const { rig, wait, job, lastEvent } = require('./rig');

test('a round that hangs is stopped and the next one starts', async (t) => {
  const r = await rig(t, ['hang'], { FACTORY_TICK_MS: '500', FACTORY_HUNG_MS: '6000' });
  await r.req('POST', '/api/standing', r.order);
  await r.until(async () => (await job(r, 0))?.sessionId);
  await wait(200); // it hangs by now
  fs.rmSync(path.join(r.dir, 'hang'));
  await r.until(() => r.calls().length >= 2, 60000);
  const j = await job(r, 0), end = await lastEvent(r, j.id);
  assert.equal(j.status, 'failed');
  assert.ok(j.durationMs >= 6000, 'not a moment too soon: ' + j.durationMs);
  assert.match(end.error, /The factory stopped this round/);
  assert.equal((await r.state()).standing[0].on, true);
});

test('a session that ended but left a program holding its output is over', async (t) => {
  const r = await rig(t, ['leave'], { FACTORY_EXIT_WAIT_MS: '200' });
  await r.req('POST', '/api/standing', r.order);
  await r.until(() => r.calls().length >= 2, 20000);
  assert.equal((await job(r, 0)).status, 'done');
});

test('a session the system refuses to start does not stay on the list as working', async (t) => {
  const r = await rig(t);
  await r.req('POST', '/api/jobs', { prompt: 'x', cwd: r.dir, model: 'a\u0000b' }); // spawn throws at once
  const s = await r.state();
  assert.deepEqual([s.live, s.jobs[0].status], [[], 'failed']);
});

test('a round that works quietly is left alone, also when it was clocked out in the middle of its turn', async (t) => {
  const r = await rig(t, [], { FACTORY_TICK_MS: '300', FACTORY_HUNG_MS: '20000', FACTORY_DEAD_MS: '2000' });
  r.set('slow', 7000);
  await r.req('POST', '/api/standing', r.order);
  await r.until(async () => (await job(r, 0))?.sessionId);
  r.unset('slow');
  await r.req('POST', `/api/jobs/${(await job(r, 0)).id}/end`); // the short limit passes three times before it answers
  await r.until(async () => !(await r.state()).live.length);
  const j = await job(r, 0);
  assert.equal(j.status, 'done');
  assert.ok(fs.existsSync(path.join(r.dir, 'finished')), 'its turn was finished');
  assert.equal((await lastEvent(r, j.id)).reason, 'user');
});

test('a clock out by hand stays one when the idle close comes after it', async (t) => {
  const r = await rig(t, ['deaf'], { FACTORY_TICK_MS: '300', FACTORY_DEAD_MS: '1000' });
  r.set('slow', 1500);
  await r.req('POST', '/api/standing', r.order);
  await r.until(async () => (await job(r, 0))?.sessionId);
  const { id } = await job(r, 0);
  await r.req('POST', `/api/jobs/${id}/end`);
  await r.until(async () => !(await r.state()).live.length);
  assert.equal((await lastEvent(r, id)).reason, 'user');
});

test('a round cut off after it was clocked out says that the factory did it', async (t) => {
  const r = await rig(t, ['hang', 'deaf'], { FACTORY_TICK_MS: '300', FACTORY_HUNG_MS: '3000', FACTORY_DEAD_MS: '60000' });
  await r.req('POST', '/api/standing', r.order);
  await r.until(async () => (await job(r, 0))?.sessionId);
  const { id } = await job(r, 0);
  await r.req('POST', `/api/jobs/${id}/end`);
  await r.until(async () => !(await r.state()).live.length);
  const end = await lastEvent(r, id);
  assert.deepEqual([end.status, end.reason], ['failed', 'stuck']);
  assert.match(end.error, /The factory stopped this round/);
  assert.equal((await r.state()).standing[0].on, false, 'the clock out still counts: the order rests');
});

test('a night asleep in the middle of a turn is not silence', async (t) => {
  const pre = path.join(fs.mkdtempSync(path.join(require('os').tmpdir(), 'cf-pre-')), 'sleep.js').replace(/\\/g, '/');
  t.after(() => fs.rmSync(path.dirname(pre), { recursive: true, force: true }));
  // from the moment the file is there, the server's clock is 439 minutes on
  fs.writeFileSync(pre, "const fs = require('fs'), now = Date.now; let on = 0; if (process.argv[1]?.endsWith('index.js')) Date.now = () => { on ||= fs.existsSync(__filename + '.on') ? 439 * 60000 : 0; return now() + on; };");
  const r = await rig(t, [], { FACTORY_TICK_MS: '500', FACTORY_HUNG_MS: '20000', NODE_OPTIONS: `--require "${pre}"` });
  r.set('slow', 5000);
  await r.req('POST', '/api/standing', r.order);
  await r.until(async () => (await job(r, 0))?.sessionId);
  r.unset('slow');
  fs.writeFileSync(pre + '.on', '');
  await r.until(async () => (await job(r, 0)).status === 'done');
  assert.ok((await job(r, 0)).durationMs > 400 * 60000, 'the night did pass');
});

test('the awake clock: sleep and a clock set back count as no time', () => {
  let now = 0;
  const awake = awakeClock(60000, () => now), step = (min) => { now += min * 60000; return awake() / 60000; };
  assert.deepEqual([step(1), step(2), step(439), step(1), step(-30), step(1)], [1, 3, 3, 4, 4, 5]);
});

test('who is stuck', () => {
  const min = 60000, is = (o) => S.stuck({ round: true, turn: true, spoke: true, closing: false, quiet: 11 * min, ...o });
  assert.equal(is({}), null, 'the longest silence of a healthy turn was about 10 minutes');
  assert.equal(is({ closing: true, quiet: 44 * min }), null);
  assert.equal(is({ quiet: 46 * min }), 'hung');
  assert.equal(is({ spoke: false }), 'mute');
  assert.equal(is({ turn: false }), null, 'it waits: the idle close sees to it');
  assert.equal(is({ turn: false, closing: true }), 'unclosed');
  assert.equal(is({ turn: false, closing: true, open: true }), null, 'a worker or a command still runs');
  assert.equal(is({ turn: false, closing: true, open: true, quiet: 46 * min }), 'unclosed');
  assert.equal(is({ round: false, turn: false, closing: true, quiet: 1e9 }), null, 'nor is one that was clocked out: its dev server may be meant to stay');
  assert.equal(is({ round: false, quiet: 1e9 }), null, 'an ordinary shift at work is left alone');
});

test('a session that answered and was told to end, but is held open, is ended with all it started', async (t) => {
  const r = await rig(t, ['deaf'], { FACTORY_TICK_MS: '300', FACTORY_DEAD_MS: '1500' });
  const { job: own } = await r.req('POST', '/api/jobs', { prompt: 'x', cwd: r.dir });
  await r.until(async () => (await job(r, 0)).status === 'waiting');
  await r.req('POST', `/api/jobs/${own.id}/end`);
  await r.req('POST', '/api/standing', r.order);
  await r.until(async () => (await job(r, 1))?.status === 'done');
  const { id } = await job(r, 1);
  assert.ok((await r.state()).live.includes(own.id), 'only rounds: an ordinary shift is left alone');
  r.unset('deaf');
  await r.req('POST', `/api/jobs/${own.id}/stop`);
  assert.ok((await r.req('GET', `/api/jobs/${id}/events`)).events.some((e) => /something it had started kept it open/.test(e.text || '')));
});

for (const [what, flags] of [['a background command', { bg: 5000 }], ['a background worker', { bg: 5000, agent: '' }], ['a turn it started by itself', { again: 5000 }]]) {
  test(`a round told to end is not cut off while ${what} still runs`, async (t) => {
    // (it is clocked out by hand here, so it must not close by itself first: a slow machine never saw it wait)
    const r = await rig(t, [], { FACTORY_TICK_MS: '300', FACTORY_DEAD_MS: '1000', FACTORY_ROUND_CLOSE_MS: '60000' });
    for (const [f, v] of Object.entries(flags)) r.set(f, v);
    await r.req('POST', '/api/standing', r.order);
    await r.until(async () => (await job(r, 0))?.status === 'waiting');
    const { id } = await job(r, 0);
    await r.req('POST', `/api/jobs/${id}/end`);
    await r.until(async () => !(await r.state()).live.length);
    assert.equal(r.finished().length, 1, 'it finished');
    const end = await lastEvent(r, id);
    assert.deepEqual([end.status, end.reason], ['done', 'user']);
  });
}

test('a round whose process has ended is not taken for stuck', async (t) => {
  const r = await rig(t, ['leave'], { FACTORY_TICK_MS: '100', FACTORY_DEAD_MS: '300', FACTORY_EXIT_WAIT_MS: '2500' });
  await r.req('POST', '/api/standing', r.order);
  await r.until(async () => (await job(r, 0))?.status === 'done');
  const { events } = await r.req('GET', `/api/jobs/${(await job(r, 0)).id}/events`);
  assert.ok(!events.some((e) => /kept it open/.test(e.text || '')));
});

test('clocking out a round that waits for the limit stops its order at once, plan and all', async (t) => {
  const r = await rig(t, ['deaf', 'limit-soon'], { FACTORY_RESUME_MIN_MS: '4000' });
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
  const r = await rig(t, ['deaf', 'limit-soon'], { FACTORY_RESUME_MIN_MS: '4000', FACTORY_DEAD_MS: '600000' });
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
  const r = await rig(t, ['limit-soon'], { FACTORY_RESUME_MIN_MS: '4000' });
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
