// The idle close must not cut off background workers: while one is open and the shift still produces output it waits.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const src = fs.readFileSync(path.join(__dirname, '..', 'server', 'index.js'), 'utf8').replace(/\r\n/g, '\n');
const body = src.match(/function armIdle\(run\) \{[\s\S]*?\n\}\n/)[0];

const BG_QUIET = 45 * 60000;
function rig(idleMinutes = 30, draining = null) {
  let now = 0; const timers = []; const ended = [];
  const armIdle = new Function('config', 'setTimeout', 'clearTimeout', 'Date', 'endShift', 'BG_QUIET_MS', 'draining', 'awake', `${body}; return armIdle;`)(
    { idleMinutes }, (fn, ms) => timers.push({ fn, at: now + ms }), () => {}, { now: () => now }, (id, why) => ended.push([id, why]), BG_QUIET, draining, () => now);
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

test('idle close: a silent background command holds an answered shift open, a forgotten one does not', () => {
  const a = rig(10); const run = shift([], { bgTasks: 1 });
  a.armIdle(run);
  a.fire(); a.fire(); a.fire();
  assert.deepEqual(a.ended, [], 'a 25 minute command that prints nothing: still open after 30 minutes');
  run.bgTasks = 0;
  a.fire();
  assert.deepEqual(a.ended, [['j', 'idle']], 'nothing left running: it closes');

  const b = rig(10); const dev = shift([], { bgTasks: 1 });
  b.armIdle(dev);
  while (!b.ended.length && b.now < 1000 * 60000) b.fire();
  assert.equal(b.now, 50 * 60000, 'silent for 45 minutes: taken for forgotten');

  const c = rig(10); const paused = shift([], { bgTasks: 1, meta: { id: 'j', pausedUntil: 1 } });
  c.armIdle(paused); c.fire();
  assert.deepEqual(c.ended, [['j', 'idle']], 'a limit pause closes anyway');
});

test('background tasks: the page hears about commands, not workers, and only when their number changes', () => {
  const said = [];
  const note = new Function('emit', `${src.match(/function noteBackground\(run, tasks\) \{[\s\S]*?\n\}\n/)[0]}; return noteBackground;`)((run, ev) => said.push(ev));
  const run = {};
  note(run, [{ task_type: 'local_agent' }]);
  assert.equal(run.bgTasks, 1);
  assert.deepEqual(said, []);
  note(run, [{ task_type: 'local_agent' }, { task_type: 'local_bash' }]);
  note(run, [{ task_type: 'local_bash' }]);
  note(run, []);
  assert.deepEqual(said, [{ kind: 'job.background', commands: 1 }, { kind: 'job.background', commands: 0 }]);
  assert.equal(run.bgTasks, 0);
});

test('while a restart waits, an answered shift closes after 10 minutes at most, also when it would stay open for ever', () => {
  for (const [set, at] of [[0, 10], [30, 10], [5, 5]]) {
    const a = rig(set, {});
    a.armIdle(shift([]));
    a.fire();
    assert.equal(a.now, at * 60000);
    assert.equal(a.ended.length, 1);
  }
  const off = rig(0);
  off.armIdle(shift([]));
  assert.equal(off.timers.length, 0);
});
