// The idle close must not cut off background workers: while one is open and the shift still produces output it waits.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const src = fs.readFileSync(path.join(__dirname, '..', 'server', 'index.js'), 'utf8').replace(/\r\n/g, '\n');
const body = src.match(/function armIdle\(run\) \{[\s\S]*?\n\}\n/)[0];

function rig() {
  let now = 0; const timers = []; const ended = [];
  const armIdle = new Function('config', 'setTimeout', 'clearTimeout', 'Date', 'endShift', `${body}; return armIdle;`)(
    { idleMinutes: 30 }, (fn, ms) => timers.push({ fn, at: now + ms }), () => {}, { now: () => now }, (id, why) => ended.push([id, why]));
  return { armIdle, ended, fire() { const t = timers.pop(); now = t.at; t.fn(); }, get now() { return now; }, timers };
}
const shift = (workers, more) => ({ meta: { id: 'j' }, turnActive: false, lastRawAt: 0, norm: { workers: new Map(workers.map((w, i) => [i, w])) }, ...more });

test('idle close: a quiet finished shift closes, one with a busy background worker waits', () => {
  const a = rig();
  a.armIdle(shift([{ done: true }]));
  a.fire();
  assert.deepEqual(a.ended, [['j', 'idle']]);

  const b = rig(); const w = { done: false }; const run = shift([w]);
  b.armIdle(run);
  run.lastRawAt = 20 * 60000; // it worked during the wait
  b.fire();
  assert.deepEqual(b.ended, [], 'still busy: not closed');
  assert.equal(b.timers.length, 1, 'armed again');
  w.done = true;
  b.fire();
  assert.deepEqual(b.ended, [['j', 'idle']]);
});

test('idle close: a worker whose end was lost does not hold a silent shift open, nor does a limit pause', () => {
  const a = rig();
  a.armIdle(shift([{ done: false }], { lastRawAt: -1 }));
  a.fire();
  assert.deepEqual(a.ended, [['j', 'idle']]);
  const b = rig(); const run = shift([{ done: false }], { meta: { id: 'j', pausedUntil: 1 } });
  b.armIdle(run); run.lastRawAt = 4 * 60000; b.fire();
  assert.deepEqual(b.ended, [['j', 'idle']]);
});
