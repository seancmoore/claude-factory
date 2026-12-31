'use strict';
// A shift that waits says for what: the usage limit, the connection, or the owner (shiftWait in public/attention-rules.js,
// used by the Shift log and by the details of a Harbor idea). Run: node --test test/shift-wait.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const PUBLIC = path.join(__dirname, '..', 'public');
const load = () => import(pathToFileURL(path.join(PUBLIC, 'attention-rules.js')).href);
const now = new Date(2026, 0, 5, 12, 0).getTime(), at = new Date(2026, 0, 5, 14, 5).getTime();
// What the page says about shift j1, given the plans the server sent along.
async function says(schedule, job = {}, live = true) {
  const { shiftWait, withPlans } = await load();
  return shiftWait(withPlans([{ id: 'j1', status: 'waiting', ...job }], schedule)[0], live, now);
}
const plan = (more) => [{ id: 'r-1', jobId: 'j1', kind: 'limit', at, ...more }];

test('paused for the usage limit: goes on by itself, with the time when it is still to come', async () => {
  assert.deepEqual(await says(plan()), { cls: 'paused', word: 'Paused for the usage limit, goes on by itself at 2:05 PM' });
  assert.equal((await says(plan({ kind: undefined }))).word, 'Paused for the usage limit, goes on by itself at 2:05 PM', 'a plan from before there were kinds');
  assert.equal((await says(plan({ at: new Date(2026, 0, 6, 0, 30).getTime() }))).word, 'Paused for the usage limit, goes on by itself at 12:30 AM on Jan 6');
  for (const none of [now - 1, undefined]) assert.equal((await says(plan({ at: none }))).word, 'Paused for the usage limit, goes on by itself');
  assert.equal((await says(plan(), { status: 'done' }, false)).cls, 'paused', 'it closes after a few minutes and goes on all the same');
});

test('lost connection: goes on by itself, at the next try or once it is back', async () => {
  assert.deepEqual(await says(plan({ kind: 'network' })), { cls: 'paused', word: 'Lost the connection, goes on by itself, next try at 2:05 PM' });
  assert.equal((await says(plan({ kind: 'network', at: now - 1 }))).word, 'Lost the connection, goes on by itself once it is back');
  assert.equal((await says(plan({ offline: true }))).word, 'Lost the connection, goes on by itself once it is back', 'the limit is over, but Claude cannot be reached');
  assert.equal((await says(plan({ kind: 'restart' }), { status: 'interrupted' }, false)).word, 'Cut off by a restart, goes on by itself at 2:05 PM');
});

test('waiting for the owner: only when nothing is planned for it', async () => {
  const you = { cls: 'waiting', word: 'Waiting for you' };
  assert.deepEqual(await says([]), you);
  assert.deepEqual(await says(undefined, { pausedUntil: at }), you, 'the plan was given up');
  assert.deepEqual(await says(plan({ jobId: 'j2' })), you, 'the plan of another shift');
  assert.deepEqual(await says(plan({ kind: 'round' })), you, 'the next round is a new shift');
  assert.equal(await says(plan(), { status: 'running' }), null, 'back at work');
  assert.equal(await says([], { status: 'done' }, false), null);
});

test('the Shift log and the Harbor sheet both ask it, and nobody has the words a second time', () => {
  const read = (f) => fs.readFileSync(path.join(PUBLIC, f), 'utf8');
  assert.match(read('app.js'), /const status = shiftWait\(j, live\) \|\|/);
  assert.equal(read('app.js').match(/withPlans\(nameShifts\(/g).length, 2, 'the first load and every update');
  assert.match(read('harbor-idea.js'), /shiftWait\(j, on\)/);
  for (const f of ['app.js', 'harbor-idea.js']) assert.doesNotMatch(read(f), /'waiting for you'/i, f);
});
