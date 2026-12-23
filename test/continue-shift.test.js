'use strict';
// After a server restart every shift is history: the Shift log must be able to carry on a real one in its own session.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const app = fs.readFileSync(path.join(__dirname, '../public/app.js'), 'utf8').replace(/\r\n/g, '\n');

function fnSource(name) {
  const at = app.indexOf(`async function ${name}(`);
  assert.ok(at >= 0, name);
  const end = app.indexOf('\n}\n', at);
  return app.slice(at, end + 2);
}

const plain = (name) => { const at = app.indexOf(`\nfunction ${name}(`); assert.ok(at >= 0, name); return app.slice(at, app.indexOf('\n}\n', at) + 2); };

test('Continue is offered for ended real shifts only, live or from the Shift log', () => {
  const line = app.match(/const canResume = (.+);\n/)[1];
  const can = new Function('S', 'm', `${plain('canContinue')}; return !!(${line});`);
  const live = new Set(['b']), jobs = [{ id: 'b', sessionId: 's2' }];
  const real = { id: 'a', sessionId: 's1' };
  assert.equal(can({ mode: 'replay', ended: false, live, jobs }, real), true, 'opened from the Shift log');
  assert.equal(can({ mode: 'live', ended: true, live, jobs }, real), true);
  assert.equal(can({ mode: 'live', ended: false, live, jobs }, real), false, 'still running');
  assert.equal(can({ mode: 'replay', live, jobs }, { id: 'b', sessionId: 's2' }), false, 'its session is in use');
  assert.equal(can({ mode: 'replay', live, jobs }, { id: 'e', sessionId: 's2' }), false, 'a newer shift is at work in the same session');
  assert.equal(can({ mode: 'replay', live, jobs }, { id: 'c', sessionId: 's3', demo: true }), false);
  assert.equal(can({ mode: 'replay', live, jobs }, { id: 'd' }), false, 'no session to go back to');
});

test('Continue is a labelled button in the Shift log, in the composer and on the start screen', () => {
  const html = fs.readFileSync(path.join(__dirname, '../public/index.html'), 'utf8');
  assert.match(app, /canContinue\(j\) \? `<button class="cont" data-a="continue"[^`]*Continue<\/button>`/);
  assert.match(html, /id="optResume"[\s\S]{0,500}>Continue<\/span>/);
  assert.match(html, /id="wlContinue"[\s\S]{0,400}>Continue<\/span>/);
});

test('Continue readies an order, never writes over one, and takes its own back', () => {
  const p = { value: '', focus() {}, select() {} }, box = { checked: false };
  const order = app.match(/const CONTINUE_ORDER = '(.+)';/)[1];
  const set = new Function('$', 'CONTINUE_ORDER', `${plain('setContinue')}; return setContinue;`)((id) => (id === 'prompt' ? p : box), order);
  set(true); assert.equal(p.value, order); assert.equal(box.checked, true);
  set(false); assert.equal(p.value, '');
  p.value = 'mine'; set(true); assert.equal(p.value, 'mine'); set(false); assert.equal(p.value, 'mine');
});

test('continuing from a replay sends the old session and folder, although the replay closes first', async () => {
  const run = async (checked) => {
    const sent = [];
    const S = { mode: 'replay', meta: { id: 'a', sessionId: 's1', cwd: '/old' }, starting: 0, mine: new Set(), defaultCwd: '/new' };
    const $ = (id) => ({ optResume: { checked }, resumeRow: { classList: { contains: () => false } } }[id]);
    const v = (value) => ({ value });
    const opt = { workers: v('4'), model: v(''), mode: v('read'), delegate: { checked: true }, profile: v('auto'), cwd: v('') };
    const start = new Function('S', '$', 'opt', 'exitReplay', 'liveShiftOpen', 'api', 'realCwd', 'viewed', 'tracks', 'watch', 'renderStatus', 'viewShift',
      `${fnSource('startShift')}; return startShift;`)(S, $, opt, () => { S.mode = 'idle'; S.meta = null; }, () => false,
      async (url, o) => { sent.push(JSON.parse(o.body)); return { job: { id: 'n' } }; }, (x) => x, () => true, new Map(), async () => {}, () => {}, () => {});
    await start('carry on');
    return sent[0];
  };
  const on = await run(true);
  assert.equal(on.resumeSessionId, 's1');
  assert.equal(on.cwd, '/old');
  const off = await run(false);
  assert.equal(off.resumeSessionId, undefined, 'unticked: a new shift');
  assert.equal(off.cwd, '/new');
});

test('a continued shift keeps the name its session began with', () => {
  const name = new Function(`${plain('nameShifts')}; return nameShifts;`)();
  const jobs = [{ id: 'd', sessionId: 'demo', demo: true, title: 'rush hour' }, { id: 'c', sessionId: 's', title: 'Carry on' }, { id: 'x', title: 'no session' }, { id: 'b', sessionId: 's', title: 'go on' }, { id: 'a', sessionId: 's', title: 'Build the shop' }];
  const out = name(jobs);
  assert.deepEqual(out.map((j) => j.title), ['rush hour', 'Build the shop', 'no session', 'Build the shop', 'Build the shop']);
  assert.deepEqual(out.map((j) => !!j.continued), [false, true, false, true, false]);
  assert.equal(jobs[1].title, 'Carry on', 'the list from the server is not changed');
});
