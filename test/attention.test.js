// Attention inbox rules (public/attention-rules.js): which events need the owner, and the inbox list.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const FILE = path.join(__dirname, '..', 'public', 'attention-rules.js');
let loading = null;
const load = () => (loading = loading || import('data:text/javascript;base64,' + fs.readFileSync(FILE).toString('base64')));
const rt = (name, fn) => test(name, async () => fn(await load()));
const job = { id: 'j1', title: 'Find me a winter jacket', demo: false };
const noEmDash = (item) => { for (const v of Object.values(item)) assert.ok(!String(v).includes('—'), `em dash in ${v}`); };

rt('job.status waiting is an answer; other statuses are not', (m) => {
  const it = m.classify({ kind: 'job.status', status: 'waiting', job: 'j1', seq: 4 }, job);
  assert.deepEqual(it, { kind: 'answered', level: 'info', title: 'Answer ready', body: 'Find me a winter jacket' });
  assert.equal(m.classify({ kind: 'job.status', status: 'running' }, job), null);
  // the job row may be missing
  assert.equal(m.classify({ kind: 'job.status', status: 'waiting' }, undefined).body, 'Your shift');
});

rt('job.paused says when it picks back up, in 12-hour time', (m) => {
  const at = new Date(2026, 11, 14, 2, 30).getTime();
  const it = m.classify({ kind: 'job.paused', resumeAt: at }, job);
  assert.equal(it.kind, 'paused');
  assert.equal(it.level, 'warn');
  assert.equal(it.title, 'Paused for the usage limit');
  assert.equal(it.body, 'Picks back up at 2:30 AM');
});

rt('job.end: failed and interrupted alert, done and stopped do not', (m) => {
  const f = m.classify({ kind: 'job.end', status: 'failed', error: 'claude exited with code 1' }, job);
  assert.deepEqual(f, { kind: 'failed', level: 'error', title: 'Shift failed', body: 'claude exited with code 1' });
  const i = m.classify({ kind: 'job.end', status: 'interrupted' }, job);
  assert.equal(i.title, 'Shift interrupted');
  assert.equal(i.body, 'Find me a winter jacket');
  const long = m.classify({ kind: 'job.end', status: 'failed', error: 'x'.repeat(500) }, job);
  assert.ok(long.body.length <= 140);
  assert.equal(m.classify({ kind: 'job.end', status: 'done' }, job), null);
  assert.equal(m.classify({ kind: 'job.end', status: 'stopped' }, job), null);
});

rt('a turn cut off by a pause is no answer: the inbox hears of the pause only', (m) => {
  const ev = { kind: 'job.status', status: 'waiting', cut: true }, at = Date.now() + 3600000;
  for (const why of ['limit', 'network']) {
    const row = { ...job, status: 'waiting', pausedUntil: at }; // as the page has it by then: the pause is told first
    assert.equal(m.classify({ kind: 'job.paused', resumeAt: at, why }, row).kind, 'paused');
    assert.equal(m.classify(ev, row), null);
    assert.equal(m.classify(ev, { ...row, behind: { workers: 1 } }), null);
    assert.equal(m.classify({ kind: 'job.status', status: 'waiting' }, row).kind, 'answered', 'a real answer while the pause is still planned (or a server that does not mark the cut)');
  }
});
rt('job.result: blocked tools listed once, limit hit is left to job.paused, errors alert', (m) => {
  const b = m.classify({ kind: 'job.result', permissionDenials: ['Bash', 'Write', 'Bash', 'Bash'] }, job);
  assert.equal(b.kind, 'blocked');
  assert.equal(b.level, 'warn');
  assert.equal(b.title, 'Tools were blocked');
  assert.match(b.body, /Bash, Write/);
  assert.equal(b.body.match(/Bash/g).length, 1);
  assert.equal(m.classify({ kind: 'job.result', limitHit: true, isError: true, permissionDenials: ['Bash'] }, job), null);
  const e = m.classify({ kind: 'job.result', isError: true, permissionDenials: [] }, job);
  assert.equal(e.kind, 'failed');
  assert.equal(e.level, 'error');
  assert.equal(e.title, 'Turn ended with an error');
  assert.equal(m.classify({ kind: 'job.result', isError: true, cut: true, result: 'API Error: Connection error.' }, job), null, 'job.paused says it');
  assert.equal(m.classify({ kind: 'job.result', isError: true, result: 'API Error: Connection error.' }, job).kind, 'failed', 'no mark (given up, or an older server): it shows');
  assert.equal(m.classify({ kind: 'job.result', isError: false, permissionDenials: [] }, job), null);
  assert.equal(m.classify({ kind: 'job.result', isError: false }, undefined), null);
  // demos never go to waiting, so their answer counts as the answer
  const d = m.classify({ kind: 'job.result', isError: false }, { ...job, demo: true });
  assert.deepEqual(d, { kind: 'answered', level: 'info', title: 'Answer ready', body: 'Find me a winter jacket' });
  assert.equal(m.classify({ kind: 'job.result', limitHit: true, isError: true }, { ...job, demo: true }), null);
});

rt('worker.done: only a stop that is not a completion', (m) => {
  const w = m.classify({ kind: 'worker.done', status: 'failed', summary: 'Could not reach the store. ' + 'y'.repeat(300) }, job);
  assert.equal(w.kind, 'worker');
  assert.equal(w.level, 'warn');
  assert.equal(w.title, 'A worker stopped');
  assert.ok(w.body.startsWith('failed: Could not reach the store.'));
  assert.ok(w.body.length <= 'failed: '.length + 120);
  assert.equal(m.classify({ kind: 'worker.done', status: 'completed', summary: 'ok' }, job), null);
  assert.equal(m.classify({ kind: 'worker.done', summary: 'no status means completed' }, job), null);
  assert.equal(m.classify({ kind: 'worker.done', status: 'killed', summary: '' }, job).body, 'killed: Find me a winter jacket');
});

rt('events that never need the owner', (m) => {
  for (const kind of ['job.created', 'job.message', 'worker.spawn', 'tool.start', 'job.rate', 'job.closing']) {
    assert.equal(m.classify({ kind }, job), null, kind);
  }
  assert.equal(m.classify(null, job), null);
});

rt('no em dashes in any copy', (m) => {
  const evs = [
    { kind: 'job.status', status: 'waiting' }, { kind: 'job.paused', resumeAt: Date.now() },
    { kind: 'job.end', status: 'failed' }, { kind: 'job.end', status: 'interrupted' },
    { kind: 'job.result', permissionDenials: ['Bash'] }, { kind: 'job.result', isError: true },
    { kind: 'worker.done', status: 'failed', summary: 's' },
  ];
  for (const ev of evs) noEmDash(m.classify(ev, job));
});

rt('dedupeKey: one item per job and seq', (m) => {
  const ev = { kind: 'job.result', permissionDenials: ['Bash'], job: 'j1', seq: 9 };
  const a = m.classify(ev, job);
  assert.equal(m.dedupeKey(a, ev), m.dedupeKey({ ...a, kind: 'other' }, ev));
  assert.notEqual(m.dedupeKey(a, ev), m.dedupeKey(a, { ...ev, seq: 10 }));
  assert.notEqual(m.dedupeKey(a, ev), m.dedupeKey(a, { ...ev, job: 'j2' }));
  let list = [];
  const item = { id: m.dedupeKey(a, ev), job: 'j1', ...a, at: 1, read: false };
  list = m.addItem(list, item);
  list = m.addItem(list, { ...item });
  assert.equal(list.length, 1);
});

rt('fmtClock12', (m) => {
  const d = new Date(2026, 11, 14, 14, 5);
  assert.ok(m.fmtClock12(d).includes('2:05 PM'));
  assert.equal(m.fmtClock12(d.getTime()), '2:05 PM');
  assert.equal(m.fmtClock12(new Date(2026, 0, 1, 0, 0)), '12:00 AM');
  assert.equal(m.fmtClock12(new Date(2026, 0, 1, 12, 9)), '12:09 PM');
  assert.equal(m.fmtClock12('nope'), '');
});

rt('relTime', (m) => {
  const now = 1e12;
  assert.equal(m.relTime(now - 5000, now), 'just now');
  assert.equal(m.relTime(now - 120000, now), '2 min ago');
  assert.equal(m.relTime(now - 3 * 3600e3, now), '3 hr ago');
  assert.equal(m.relTime(now - 26 * 3600e3, now), 'yesterday');
  assert.equal(m.relTime(now - 4 * 86400e3, now), '4 days ago');
});

rt('inbox list: newest first, capped, pruned, sanitized', (m) => {
  let list = [];
  for (let i = 0; i < 60; i++) list = m.addItem(list, { id: `j${i % 3}:${i}`, job: `j${i % 3}`, kind: 'worker', level: 'warn', title: 't', body: '', at: i, read: i % 2 === 0 });
  assert.equal(list.length, m.MAX_ITEMS);
  assert.equal(list[0].id, 'j2:59');
  assert.equal(m.unreadCount(list), 25);
  const kept = m.pruneItems(list, ['j0', 'j1'], 1e12);
  assert.ok(kept.every((x) => x.job !== 'j2'));
  // a brand new item survives a jobs list that has not caught up yet
  assert.equal(m.pruneItems([{ id: 'n:1', job: 'n', at: 1000 }], [], 2000).length, 1);
  const clean = m.sanitize([null, 'x', { id: 'a:1', job: 'a', level: 'warn', title: 'T', at: 1 }, { id: 'a:1', job: 'a', level: 'warn', title: 'dup', at: 2 }, { id: 'b:1', job: 'b', level: 'loud', title: 'T' }, { id: 'c:1', job: 'c', level: 'info', title: 'T', at: 5, read: 1 }]);
  assert.deepEqual(clean.map((x) => x.id), ['c:1', 'a:1']);
  assert.equal(clean[0].read, true);
  assert.deepEqual(m.sanitize({}), []);
});

rt('suppression and desktop notification choice', (m) => {
  const ev = { job: 'j1' };
  assert.equal(m.suppressed(ev, { viewing: 'j1', mode: 'live', hidden: false }), true);
  assert.equal(m.suppressed(ev, { viewing: 'j1', mode: 'live', hidden: true }), false);
  assert.equal(m.suppressed(ev, { viewing: 'j1', mode: 'idle', hidden: false }), false);
  assert.equal(m.suppressed(ev, { viewing: 'j2', mode: 'live', hidden: false }), false);
  assert.equal(m.wantsNotify({ level: 'info', kind: 'answered' }, false), true);
  assert.equal(m.wantsNotify({ level: 'warn', kind: 'worker' }, false), true);
  assert.equal(m.wantsNotify({ level: 'error', kind: 'failed' }, true), false);
  assert.equal(m.wantsNotify({ level: 'info', kind: 'other' }, false), false);
});
