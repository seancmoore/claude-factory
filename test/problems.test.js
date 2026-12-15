// Problems panel data (public/problems-data.js): errors, blocked tools and failed workers with fixes.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { Normalizer } = require('../server/normalize');
const { buildTimeline } = require('../server/demo');

const FILE = path.join(__dirname, '..', 'public', 'problems-data.js');
let loading = null;
const load = () => (loading = loading || import('data:text/javascript;base64,' + fs.readFileSync(FILE).toString('base64')));
const pt = (name, fn) => test(name, async () => fn(await load()));
const noEmDash = (items) => { for (const it of items) for (const v of Object.values(it)) assert.ok(!String(v).includes('—'), `em dash in ${v}`); };

pt('a tool error is joined to its tool name and summary', (m) => {
  const { items, counts } = m.collectProblems([
    { kind: 'worker.tool', workerId: 'w1', toolId: 't1', name: 'Bash', summary: 'npm test', t: 1000 },
    { kind: 'worker.toolResult', workerId: 'w1', toolId: 't1', isError: false, preview: 'ok', t: 1500 },
    { kind: 'worker.tool', workerId: 'w1', toolId: 't2', name: 'WebFetch', summary: 'example.com', t: 2000 },
    { kind: 'worker.toolResult', workerId: 'w1', toolId: 't2', isError: true, preview: 'Error: 401 Unauthorized', t: 2600 },
    { kind: 'foreman.tool', workerId: null, toolId: 't3', name: 'Read', summary: 'a.js', t: 3000 },
    { kind: 'foreman.toolResult', workerId: null, toolId: 't3', isError: true, preview: 'File does not exist.', t: 3100 },
  ], {});
  assert.equal(items.length, 2);
  const a = items.find((i) => i.tool === 'WebFetch');
  assert.equal(a.title, 'WebFetch failed');
  assert.equal(a.summary, 'example.com');
  assert.equal(a.detail, 'Error: 401 Unauthorized');
  assert.equal(a.workerId, 'w1');
  assert.equal(a.t, 2600);
  const b = items.find((i) => i.tool === 'Read');
  assert.equal(b.workerId, null);
  assert.equal(counts.error + counts.warn, 2);
  noEmDash(items);
});

pt('a failed worker is one item, handback and done folded together', (m) => {
  const { items, counts } = m.collectProblems([
    { kind: 'worker.handback', workerId: 'w2', isError: true, report: 'Could not reach the sandbox', t: 5000 },
    { kind: 'worker.done', workerId: 'w2', status: 'failed', summary: 'Could not reach the sandbox', t: 5001 },
    { kind: 'worker.done', workerId: 'w3', status: 'completed', summary: 'fine', t: 5002 },
    { kind: 'worker.done', workerId: 'w4', status: 'failed', summary: '', t: 6000 },
  ], {});
  assert.equal(items.length, 2);
  assert.equal(items[0].kind, 'worker');
  assert.equal(items[0].severity, 'error');
  assert.equal(items[0].title, 'Worker failed');
  assert.equal(items[0].workerId, 'w2');
  assert.equal(items[0].detail, 'Could not reach the sandbox');
  assert.equal(items[0].count, 1);
  assert.equal(items[1].workerId, 'w4');
  assert.equal(counts.error, 2);
});

pt('permission denials in read only: one item per tool with count and the readonly hints', (m) => {
  const { items } = m.collectProblems([
    { kind: 'job.created', mode: 'readonly', cwd: 'C:/work', t: 0 },
    { kind: 'job.result', isError: false, limitHit: false, permissionDenials: ['Bash', 'Bash', 'Edit'], t: 9000 },
  ], {});
  assert.equal(items.length, 2);
  const bash = items.find((i) => i.tool === 'Bash');
  const edit = items.find((i) => i.tool === 'Edit');
  assert.equal(bash.count, 2);
  assert.equal(edit.count, 1);
  assert.equal(bash.kind, 'denied');
  assert.equal(bash.hint, 'Access was Read only, which blocks shell commands. Pick Full (commands too) under Access, then Run again from the Shift log.');
  assert.equal(edit.hint, 'Pick Read + edit files under Access.');
  // edits mode still blocks shells but not Edit
  assert.match(m.hintFor({ kind: 'denied', tool: 'PowerShell' }, { mode: 'edits' }), /blocks shell commands/);
  assert.equal(m.hintFor({ kind: 'denied', tool: 'Edit' }, { mode: 'edits' }), null);
  assert.equal(m.hintFor({ kind: 'denied', tool: 'Bash' }, { mode: 'full' }), null);
  // denials across two turns add up on the same row
  const two = m.collectProblems([
    { kind: 'job.result', permissionDenials: ['Bash'], t: 1 },
    { kind: 'job.result', permissionDenials: ['Bash'], t: 2 },
  ], { mode: 'readonly' });
  assert.equal(two.items.length, 1);
  assert.equal(two.items[0].count, 2);
  noEmDash(items);
});

pt('identical errors merge with a count; different details stay apart', (m) => {
  const ev = [];
  for (let i = 0; i < 3; i++) {
    ev.push({ kind: 'worker.tool', workerId: 'w' + i, toolId: 't' + i, name: 'Edit', summary: 'x.js', t: i * 100 });
    ev.push({ kind: 'worker.toolResult', workerId: 'w' + i, toolId: 't' + i, isError: true, preview: 'File has not been read yet. Read it first before writing to it.', t: i * 100 + 50 });
  }
  ev.push({ kind: 'worker.tool', workerId: 'w9', toolId: 't9', name: 'Edit', summary: 'y.js', t: 900 });
  ev.push({ kind: 'worker.toolResult', workerId: 'w9', toolId: 't9', isError: true, preview: 'String to replace not found in file.', t: 950 });
  const { items } = m.collectProblems(ev, { cwd: 'C:/proj' });
  assert.equal(items.length, 2);
  assert.equal(items[0].count, 3);
  assert.equal(items[0].t, 50, 'a merged item keeps its first time');
  assert.equal(items[0].hint, 'Claude Code needs a Read before an Edit; usually harmless, the worker retries.');
  assert.equal(items[1].hint, 'A path did not exist. Check the Folder the shift ran in: C:/proj.');
  const two = m.collectProblems([{ kind: 'job.stderr', text: 'boom' }, { kind: 'job.stderr', text: 'boom' }], {});
  assert.equal(two.items.length, 1);
  assert.equal(two.items[0].count, 2);
});

pt('the usage limit hint depends on auto-resume', (m) => {
  const ev = [{ kind: 'job.result', isError: true, limitHit: true, result: "You've hit your session limit · resets 2:30am (America/New_York)", permissionDenials: [], t: 4000 }];
  const on = m.collectProblems(ev, { autoResume: true });
  const off = m.collectProblems(ev, { autoResume: false });
  assert.equal(on.items.length, 1, 'a limit hit is not also a turn error');
  assert.equal(on.items[0].title, 'Usage limit hit');
  assert.equal(on.items[0].severity, 'warn');
  assert.equal(on.items[0].hint, 'The factory will auto-resume when the limit resets (see Shift log).');
  assert.equal(off.items[0].hint, 'Turn on Auto-resume in Hiring hall, Settings.');
  assert.deepEqual(on.counts, { error: 0, warn: 1 });
});

pt('stderr lines are errors, Heads up lines are warnings; other hints', (m) => {
  const { items } = m.collectProblems([
    { kind: 'job.stderr', text: 'Heads up: Bash is blocked in Read only', t: 10 },
    { kind: 'job.stderr', text: 'API Error: 529 overloaded', t: 20 },
    { kind: 'job.stderr', text: '   ', t: 30 },
    { kind: 'job.end', status: 'failed', error: 'Folder not found: C:/nope', t: 40 },
    { kind: 'job.end', status: 'stopped', t: 50 },
  ], {});
  assert.equal(items.length, 3);
  const heads = items.find((i) => i.detail.startsWith('Heads up'));
  assert.equal(heads.severity, 'warn');
  const err = items.find((i) => /529/.test(i.detail));
  assert.equal(err.kind, 'stderr');
  assert.equal(err.severity, 'error');
  assert.equal(err.hint, 'The API was busy. Claude Code retries on its own.');
  const end = items.find((i) => i.kind === 'end');
  assert.equal(end.title, 'Shift failed');
  assert.equal(end.hint, 'Pick an existing folder in the composer.');
  assert.equal(m.hintFor({ kind: 'tool', title: 'Bash failed', detail: 'ENOENT' }, {}), 'A path did not exist. Check the Folder the shift ran in.');
  assert.equal(m.hintFor({ kind: 'tool', title: 'x', detail: 'something odd' }, {}), null);
  assert.equal(m.hintFor(null), null);
});

pt('items are ordered by severity, then time', (m) => {
  const { items, counts } = m.collectProblems([
    { kind: 'job.stderr', text: 'Heads up: early', t: 1 },
    { kind: 'worker.done', workerId: 'w1', status: 'failed', summary: 'late', t: 900 },
    { kind: 'job.end', status: 'interrupted', t: 950 },
    { kind: 'job.stderr', text: 'early error', t: 100 },
    { kind: 'job.result', isError: true, limitHit: false, result: 'bad turn', permissionDenials: [], t: 500 },
  ], {});
  assert.deepEqual(items.map((i) => [i.severity, i.t]), [['error', 100], ['error', 500], ['error', 900], ['warn', 1], ['warn', 950]]);
  assert.deepEqual(counts, { error: 3, warn: 2 });
  assert.equal(new Set(items.map((i) => i.id)).size, items.length, 'ids are unique');
});

pt('empty or junk input gives no problems; clock and plain text', (m) => {
  assert.deepEqual(m.collectProblems([], {}), { items: [], counts: { error: 0, warn: 0 } });
  assert.deepEqual(m.collectProblems(null).items, []);
  assert.deepEqual(m.collectProblems([null, 3, { kind: 'worker.toolResult', isError: false }]).items, []);
  assert.equal(m.clock(0), '0:00');
  assert.equal(m.clock(65500), '1:05');
  assert.equal(m.clock(3723000), '1:02:03');
  assert.equal(m.plainText([]), 'No problems in this shift.');
  const { items } = m.collectProblems([{ kind: 'job.result', permissionDenials: ['Bash', 'Bash'], t: 61000 }], { mode: 'readonly' });
  const txt = m.plainText(items, () => 'Nova');
  assert.match(txt, /\[error\] Bash was blocked \(x2\) at 1:01/);
  assert.match(txt, /Fix: Access was Read only/);
  assert.ok(!txt.includes('—'));
});

pt('rush hour demo: Nova\'s failed sandbox worker shows up as an error', (m) => {
  const { timeline } = buildTimeline('rush hour', 1);
  const n = new Normalizer();
  const ev = [];
  for (const { at, raw } of timeline) for (const e of n.feed(raw)) ev.push({ ...e, t: at });
  const { items, counts } = m.collectProblems(ev, { mode: 'demo' });
  assert.ok(counts.error >= 1);
  const nova = items.find((i) => i.severity === 'error' && i.kind === 'worker' && /Could not reach the payments sandbox/.test(i.detail));
  assert.ok(nova, 'the failed worker is listed');
  const spawn = ev.find((e) => e.kind === 'worker.spawn' && e.workerId === nova.workerId);
  assert.equal(spawn.description, 'Test the payments sandbox');
  assert.ok(items.some((i) => i.kind === 'tool' && i.workerId === nova.workerId && i.tool === 'WebFetch'), 'her tool errors are listed too');
  // the shopping demo has nothing to report
  const shop = buildTimeline('find me a winter jacket', 1);
  const n2 = new Normalizer();
  const ev2 = [];
  for (const { at, raw } of shop.timeline) for (const e of n2.feed(raw)) ev2.push({ ...e, t: at });
  assert.equal(m.collectProblems(ev2, { mode: 'demo' }).items.length, 0);
  noEmDash(items);
});
