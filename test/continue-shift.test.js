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

test('Continue this session is offered for ended real shifts only, live or from the Shift log', () => {
  const line = app.match(/const canResume = (.+);\n/)[1];
  const can = new Function('S', 'm', `return !!(${line});`);
  const live = new Set(['b']);
  const real = { id: 'a', sessionId: 's1' };
  assert.equal(can({ mode: 'replay', ended: false, live }, real), true, 'opened from the Shift log');
  assert.equal(can({ mode: 'live', ended: true, live }, real), true);
  assert.equal(can({ mode: 'live', ended: false, live }, real), false, 'still running');
  assert.equal(can({ mode: 'replay', live }, { id: 'b', sessionId: 's2' }), false, 'its session is in use');
  assert.equal(can({ mode: 'replay', live }, { id: 'c', sessionId: 's3', demo: true }), false);
  assert.equal(can({ mode: 'replay', live }, { id: 'd' }), false, 'no session to go back to');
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
