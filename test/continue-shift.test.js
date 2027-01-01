'use strict';
// Continue is a reply: it opens an empty box that writes to the Foreman of that very shift, in his own session and building.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const app = fs.readFileSync(path.join(__dirname, '../public/app.js'), 'utf8').replace(/\r\n/g, '\n');
const html = fs.readFileSync(path.join(__dirname, '../public/index.html'), 'utf8');

function fn(name) { const m = app.match(new RegExp(`\\n((?:async )?function ${name}\\()`)); assert.ok(m, name); return app.slice(m.index, app.indexOf('\n}\n', m.index) + 2); }

test('Continue is offered in the Shift log for ended real shifts only', () => {
  const can = new Function('S', 'j', `${app.match(/function canContinue[\s\S]*?\n}\n/)[0]}; return canContinue(j);`);
  const S = { live: new Set(['b']), jobs: [{ id: 'b', sessionId: 's2' }] };
  assert.equal(can(S, { id: 'a', sessionId: 's1' }), true);
  assert.equal(can(S, { id: 'b', sessionId: 's2' }), false, 'still running');
  assert.equal(can(S, { id: 'e', sessionId: 's2' }), false, 'a newer shift is at work in the same session');
  assert.equal(can(S, { id: 'c', sessionId: 's3', demo: true }), false);
  assert.equal(can(S, { id: 'd' }), false, 'no session to go back to');
});

test('what is on screen can be replied to once it is over, live or opened from the Shift log', () => {
  const can = (S) => new Function('S', `${fn('canReply')}; return canReply();`)(S);
  const real = { id: 'a', sessionId: 's1' };
  assert.equal(can({ mode: 'replay', ended: false, meta: real }), true);
  assert.equal(can({ mode: 'live', ended: true, meta: real }), true);
  assert.equal(can({ mode: 'live', ended: false, meta: real }), false, 'still open: it is messaged');
  assert.equal(can({ mode: 'live', ended: true, meta: { id: 'd', sessionId: 'x', demo: true } }), false);
  assert.equal(can({ mode: 'live', ended: true, meta: { id: 'd' } }), false);
  assert.equal(can({ mode: 'idle', ended: true, meta: null }), false);
});

test('Continue is a button everywhere, and puts no words in the owner\'s mouth', () => {
  assert.match(app, /canContinue\(j\) \? `<button class="cont" data-a="continue"[^`]*Continue<\/button>`/);
  assert.match(app, /<button type="button" class="sg-re"[^`]*>Continue<\/button>/, 'on the sign over a factory');
  assert.match(html, /<button type="button"[^>]*id="rpCarry"[^>]*>Continue<\/button>/);
  assert.match(html, /<button type="button"[^>]*id="wlContinue"/);
  assert.ok(!/Carry on where you left off/.test(app), 'no ready-made order');
  assert.ok(!/optResume/.test(app + html), 'no hidden tick that decides where an order goes');
});

function composer(S) {
  const sent = [], picked = [], v = (value) => ({ value });
  const opt = { workers: v('4'), model: v(''), mode: v('read'), delegate: { checked: true }, profile: v('auto'), cwd: v('') };
  const start = new Function('S', 'opt', 'exitReplay', 'pickUpShift', 'api', 'realCwd', 'viewed', 'tracks', 'watch', 'renderStatus', 'viewShift', 'store', 'showCap',
    `${fn('liveShiftOpen')}; ${fn('canReply')}; ${fn('startShift')}; return startShift;`)(S, opt, () => { S.mode = 'idle'; S.meta = null; },
    async (id, text) => { picked.push([id, text]); }, async (url, o) => { sent.push(JSON.parse(o.body)); return { job: { id: 'n' } }; }, (x) => x, () => true, new Map(), async () => {}, () => {}, () => {}, { get: () => 9 }, (n) => { opt.workers.value = n; });
  return { opt, start, sent, picked };
}
const state = (o) => ({ jobs: [], starting: 0, mine: new Set(), defaultCwd: '/new', meta: { id: 'a', sessionId: 's1', cwd: '/old' }, ...o });

test('the box writes to the shift on screen, open, over or from the Shift log; a new order is asked for by name', async () => {
  for (const o of [{ mode: 'live', ended: false }, { mode: 'live', ended: true }, { mode: 'replay' }]) {
    const c = composer(state(o));
    await c.start('and the tests?');
    assert.deepEqual(c.picked, [['a', 'and the tests?']], JSON.stringify(o));
    assert.equal(c.sent.length, 0, 'never a new shift');
    const n = composer(state(o));
    await n.start('something else', { forceNew: true });
    assert.equal(n.picked.length, 0);
    assert.equal(n.sent[0].resumeSessionId, undefined);
    assert.equal(n.sent[0].cwd, '/new');
    assert.deepEqual([n.sent[0].maxWorkers, n.opt.workers.value], [4, 9], 'then the slider is back at the owner\'s own number');
  }
  const demo = composer(state({ mode: 'live', ended: true, meta: { id: 'd', sessionId: 'x', demo: true } }));
  await demo.start('hi');
  assert.equal(demo.sent.length, 1, 'a demo has no Foreman to reply to');
});

test('a reply written while the shift closes itself opens it again in its own session, once it is out', async () => {
  const S = { jobs: [{ id: 'a', sessionId: 's', cwd: '/w' }], live: new Set(['a']), starting: 0, mine: new Set() }, sent = [];
  const api = async (url, o) => {
    sent.push([url, JSON.parse(o.body), S.live.has('a')]);
    if (url.endsWith('/message')) { setTimeout(() => S.live.delete('a'), 300); throw Object.assign(new Error('This shift is closing'), { status: 409 }); }
    return { job: { id: 'n' } };
  };
  const pick = new Function('S', 'api', 'watch', 'viewed', 'tracks', 'opt', `${fn('pickUpShift')}; return pickUpShift;`)(S, api, async () => {}, () => false, new Map(), { model: { options: [] } });
  assert.equal(await pick('a', 'one more thing'), 'n');
  assert.deepEqual(sent.map((x) => x[0]), ['/api/jobs/a/message', '/api/jobs']);
  assert.equal(sent[1][1].resumeSessionId, 's');
  assert.equal(sent[1][1].prompt, 'one more thing');
  assert.equal(sent[1][2], false, 'not before the old one is gone');
  assert.equal(S.jobs[0].id, 'n');
});

test('the shifts before a continued one are found by its session, the newest first', () => {
  const find = (jobs, id) => new Function('S', `${app.match(/function earlierShifts[\s\S]*?\n}\n/)[0]}; return earlierShifts;`)({ jobs })(id);
  const jobs = [{ id: 'd', resumeFrom: 's', sessionId: 's' }, { id: 'x', sessionId: 't' }, { id: 'b', resumeFrom: 's', sessionId: 's' }, { id: 'a', sessionId: 's' }];
  assert.deepEqual(find(jobs, 'd'), ['b', 'a']);
  assert.deepEqual(find(jobs, 'x'), []);
  assert.deepEqual(find([{ id: 'q', demo: true, sessionId: 'demo' }, { id: 'p', demo: true, sessionId: 'demo' }], 'q'), []);
  assert.deepEqual(find(jobs, 'unknown'), []);
});

test('a continued shift keeps the name its session began with', () => {
  const name = new Function(`${fn('nameShifts')}; return nameShifts;`)();
  const jobs = [{ id: 'd', sessionId: 'demo', demo: true, title: 'rush hour' }, { id: 'c', sessionId: 's', title: 'Carry on' }, { id: 'x', title: 'no session' }, { id: 'b', sessionId: 's', title: 'go on' }, { id: 'a', sessionId: 's', title: 'Build the shop' }];
  const out = name(jobs);
  assert.deepEqual(out.map((j) => j.title), ['rush hour', 'Build the shop', 'no session', 'Build the shop', 'Build the shop']);
  assert.deepEqual(out.map((j) => !!j.continued), [false, true, false, true, false]);
  assert.equal(jobs[1].title, 'Carry on', 'the list from the server is not changed');
});

test('what is being written stays with whom it is written to', () => {
  const S = { jobs: [{ id: 'b2', resumeFrom: 's', sessionId: 's' }, { id: 'a', sessionId: 't' }, { id: 'b', sessionId: 's' }], meta: null }, box = { value: 'a new order' };
  const src = app.slice(app.indexOf('const drafts = new Map();'), app.indexOf('function renderStatus()'));
  const doc = { activeElement: null };
  box.blur = () => { doc.activeElement = null; };
  const d = new Function('S', '$', 'document', `${app.match(/function earlierShifts[\s\S]*?\n}\n/)[0]}; ${src}; return { keepDrafts, clearSent, drafts };`)(S, () => box, doc);
  const go = (id) => { S.meta = id && { id }; d.keepDrafts(); return box.value; };
  assert.equal(go('a'), '', 'Continue opens an empty box');
  box.value = 'for a';
  assert.equal(go('b'), '', 'and nothing written to one Foreman reaches another');
  box.value = 'for b';
  assert.equal(go('b2'), 'for b', 'the shift that continues b is the same addressee');
  assert.equal(go('a'), 'for a');
  assert.equal(go(null), 'a new order');
  go('a'); // sent from the box of the new order; the new shift is on screen by now
  d.drafts.set('b', 'a new order'); // the same words, written to b and not sent yet
  d.clearSent('a new order', 'new');
  assert.equal(d.drafts.get('b'), 'a new order');
  assert.equal(box.value, 'for a', 'more was written meanwhile: kept');
  assert.equal(go(null), '');
  S.armedDemo = { prompt: 'rush hour' }; box.value = 'rush hour';
  assert.equal(go('a'), 'for a');
  assert.equal(S.armedDemo, null);
  assert.equal(go(null), '', 'a demo loaded from the Shift log never turns into a real order');
  box.value = 'please keep the'; doc.activeElement = box;
  go('a');
  assert.equal(doc.activeElement, null, 'swapped in the middle of a sentence: the rest of it does not go to the other Foreman');
  assert.equal(go(null), 'please keep the');
});

test('a shift that died before it had a session is not answered by a new one', async () => {
  const c = composer(state({ mode: 'live', ended: true, meta: { id: 'q' } }));
  await assert.rejects(c.start('hello'), /nobody to reply to/);
  assert.equal(c.sent.length, 0);
});
