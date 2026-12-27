'use strict';
// Reports: every answer stays readable after its shift has closed, one entry per conversation, and can be picked back up.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const read = (...p) => fs.readFileSync(path.join(__dirname, '..', ...p), 'utf8').replace(/\r\n/g, '\n');
const load = () => import('data:text/javascript;base64,' + Buffer.from(read('public', 'reports-data.js')).toString('base64'));
const LIMIT = "You've hit your session limit · resets 2:30am (America/New_York)";
const job = (id, o) => ({ id, sessionId: 's', status: 'done', turns: 1, workers: 1, createdAt: 1000, endedAt: 2000, title: id, resultPreview: 'Done.', ...o });

test('a conversation is one report under its first order, however many shifts it took', async () => {
  const { groupReports } = await load();
  const jobs = [job('c', { title: 'Continue exactly', endedAt: 9000, resultPreview: '## All **four** games are live\nmore' }), job('x', { sessionId: 't', endedAt: 5000 }), job('b', { resultPreview: LIMIT }), job('a', { title: 'Build the games' }),
    job('d', { demo: true, sessionId: 'demo' }), job('n', { sessionId: null, turns: 0 })];
  const out = groupReports(jobs);
  assert.deepEqual(out.map((r) => r.key), ['s', 't'], 'newest first; no demos, nothing that never answered');
  assert.equal(out[0].title, 'Build the games');
  assert.equal(out[0].id, 'c', 'picked up from its newest shift');
  assert.equal(out[0].preview, 'All four games are live');
  assert.equal(out[0].workers, 3);
});

test('states: finished only when nothing runs behind the answer', async () => {
  const { groupReports } = await load();
  const one = (o, live = [], sch = [], busy) => groupReports([job('a', o)], new Set(live), sch, busy)[0];
  assert.equal(one({ status: 'waiting' }, ['a']).state, 'open');
  assert.equal(one({ status: 'waiting' }, ['a'], [], () => true).state, 'working', 'background work');
  assert.equal(one({ status: 'running', turns: 0 }, ['a']).state, 'working', 'listed before its first answer');
  assert.equal(one({}).state, 'finished');
  assert.equal(one({ resultPreview: LIMIT }).state, 'limit');
  assert.equal(one({ resultPreview: LIMIT }).preview, '', 'a limit notice is not an answer');
  const p = one({ resultPreview: LIMIT }, [], [{ jobId: 'a', at: 77 }]);
  assert.deepEqual([p.state, p.resumeAt, p.over], ['paused', 77, false]);
  assert.equal(one({ status: 'failed' }).state, 'failed');
  assert.equal(one({ status: 'failed', resultPreview: '' }).over, false, 'nothing to read');
  assert.equal(one({ status: 'stopped' }).over, false, 'the owner stopped it: not news');
});

test('new marks: a finished answer is new until read, and again after another turn', async () => {
  const { groupReports, isNew, firstSeen, pruneSeen } = await load();
  const now = 10 * 864e5;
  const rs = groupReports([job('new', { sessionId: '1', endedAt: now - 1000 }), job('old', { sessionId: '2', endedAt: now - 5 * 864e5 })]);
  let seen = firstSeen(rs, now);
  assert.deepEqual(rs.map((r) => isNew(r, seen)), [true, false], 'the first visit does not call the whole history new');
  seen = { ...seen, 1: rs[0].sig, gone: 'z:1' };
  assert.equal(isNew(rs[0], seen), false);
  const again = groupReports([job('new', { sessionId: '1', turns: 2 })]);
  assert.equal(isNew(again[0], seen), true);
  assert.deepEqual(Object.keys(pruneSeen(seen, rs)).sort(), ['1', '2']);
});

test('answers: each with the order it belongs to; limit notices, empty turns and save blocks are left out', async () => {
  const { answersOf } = await load();
  const ev = [
    { kind: 'job.created', prompt: 'Build it', t: 0 }, { kind: 'foreman.text', text: 'On it', t: 1 },
    { kind: 'job.result', result: 'Built.\n```factory-save\n{}\n```', t: 10 },
    { kind: 'job.result', result: 'The helper is done too', t: 20 },
    { kind: 'job.message', text: 'fix the save', auto: true, t: 21 }, { kind: 'job.message', text: 'Now test it', t: 22 },
    { kind: 'job.result', result: '', t: 30 }, { kind: 'job.result', result: 'Tested', isError: false, t: 40 },
    { kind: 'job.result', result: LIMIT, limitHit: true, isError: true, t: 50 },
  ];
  const out = answersOf(ev, { createdAt: 100 });
  assert.deepEqual(out.map((a) => [a.at, a.order, a.text]), [[110, 'Build it', 'Built.'], [120, null, 'The helper is done too'], [140, 'Now test it', 'Tested']]);
  const auto = answersOf([{ kind: 'job.created', prompt: 'Your usage limit has reset.', resumedFromJob: 'a' }, { kind: 'job.result', result: 'ok' }]);
  assert.equal(auto[0].auto, true);
  const cut = answersOf([{ kind: 'job.created', prompt: 'p' }, { kind: 'foreman.text', text: 'Halfway there', t: 5 }, { kind: 'job.result', result: LIMIT, limitHit: true }]);
  assert.deepEqual([cut.length, cut[0].partial, cut[0].text], [1, true, 'Halfway there']);
});

test('search reads titles, orders and answers; first lines drop markdown', async () => {
  const { groupReports, matches, firstLine } = await load();
  const [r] = groupReports([job('a', { title: 'Shop', prompt: 'order boots', resultPreview: 'Found Timberlands' })]);
  assert.ok(matches(r, 'timber boots') && matches(r, '') && !matches(r, 'hats'));
  assert.equal(firstLine('\n---\n| a |\n## **Hi** `x`\nyo'), 'Hi x');
});

// ---------- picking a shift back up (app.js pickUpShift, run from its source) ----------
const APP = read('public', 'app.js');
function pickUp(jobs, live) {
  const src = APP.match(/async function pickUpShift\([\s\S]*?\n}\n/)[0];
  const sent = [], watched = [];
  const S = { jobs, live: new Set(live), mode: 'idle', starting: 0, mine: new Set() };
  const fn = new Function('S', 'api', 'exitReplay', 'watch', 'viewed', 'tracks', 'opt', `${src}; return pickUpShift;`)(S,
    async (url, o) => { sent.push([url, JSON.parse(o.body)]); return { job: { id: 'new' } }; }, () => {}, async (id) => { watched.push(id); }, () => false, new Map(), { model: { options: [{ value: '' }, { value: 'opus' }] } });
  return { fn, sent, watched, S };
}
test('pick up: an ended shift is reopened in its own session with its own settings', async () => {
  const p = pickUp([{ id: 'a', sessionId: 's', mode: 'edits', cwd: '/w', profileId: 'auto', maxWorkers: 4, delegate: true, model: 'claude-x' }], []);
  await p.fn('a', 'go on');
  assert.deepEqual(p.sent, [['/api/jobs', { prompt: 'go on', model: '', mode: 'edits', maxWorkers: 4, delegate: true, profileId: 'auto', cwd: '/w', resumeSessionId: 's' }]]);
  assert.deepEqual(p.watched, ['new']);
  assert.equal(p.S.starting, 0);
});
test('pick up: a session that is open gets the message, never a second shift; no session and demos are refused', async () => {
  const p = pickUp([{ id: 'b', sessionId: 's' }, { id: 'a', sessionId: 's' }, { id: 'c' }, { id: 'd', demo: true, sessionId: 'x' }], ['b']);
  await p.fn('a', 'hello');
  assert.deepEqual(p.sent, [['/api/jobs/b/message', { text: 'hello' }]]);
  await assert.rejects(p.fn('c', 'x'), /nothing to go back to/);
  await assert.rejects(p.fn('d', 'x'), /not in the Shift log/);
  assert.equal(p.sent.length, 1);
});

test('the header has the Reports button and the page loads the sheet', () => {
  const html = read('public', 'index.html');
  assert.match(html, /id="btnReports"[\s\S]*id="repCount"/);
  assert.match(html, /src="reports\.js"/);
  assert.match(APP, /openShift: [\s\S]*pickUpShift, reply, shiftBusy/);
});
