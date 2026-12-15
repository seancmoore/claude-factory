// Replay chapters data (public/replay-marks-data.js): marks from events, merging close ticks, jumps, slider values.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { buildTimeline } = require('../server/demo');
const { Normalizer } = require('../server/normalize');

const FILE = path.join(__dirname, '..', 'public', 'replay-marks-data.js');
let loading = null;
const load = () => (loading = loading || import('data:text/javascript;base64,' + fs.readFileSync(FILE).toString('base64')));
const rmTest = (name, fn) => test(name, async () => fn(await load()));

const EVENTS = [
  { t: 0, kind: 'job.created', prompt: 'fix checkout', crew: [] },
  { t: 300, kind: 'job.init' },
  { t: 3000, kind: 'worker.spawn', workerId: 'w1', description: 'Read the logs', type: 'general-purpose' },
  { t: 3300, kind: 'worker.spawn', workerId: 'w2', description: 'Trace the path', type: 'general-purpose' },
  { t: 3400, kind: 'worker.spawn', workerId: 'w3', description: 'Run the suite', type: 'general-purpose', background: true },
  { t: 9000, kind: 'worker.done', workerId: 'w1', status: 'completed' },
  { t: 9030, kind: 'worker.handback', workerId: 'w1', isError: false },
  { t: 12000, kind: 'worker.done', workerId: 'w2', status: 'failed' },
  { t: 12030, kind: 'worker.handback', workerId: 'w2', isError: true },
  { t: 15000, kind: 'job.result', isError: false, limitHit: false },
  { t: 16000, kind: 'job.message', text: 'Now also   check the refunds page and tell me which of the three providers had the slowest response' },
  { t: 17000, kind: 'job.message', text: 'auto fix', auto: true },
  { t: 18000, kind: 'job.stderr', text: 'warning: something odd happened on the wire' },
  { t: 20000, kind: 'worker.done', workerId: 'w3', status: 'completed' },
  { t: 21000, kind: 'job.result', isError: true, limitHit: true },
  { t: 22000, kind: 'job.result', isError: true, limitHit: false },
  { t: 23000, kind: 'job.end', status: 'done' },
];

rmTest('buildMarks picks the moments that matter, in time order', (m) => {
  const names = new Map([['w1', 'Pip'], ['w2', 'Nova']]);
  const marks = m.buildMarks(EVENTS, { names });
  assert.deepEqual(marks.map((x) => [x.t, x.kind, x.label]), [
    [0, 'start', 'Shift started'],
    [3000, 'hire', 'Hired Pip'],
    [3300, 'hire', 'Hired Nova'],
    [3400, 'hire', 'Hired Run the suite'], // no name known: its description
    [9030, 'report', 'Pip reported'],
    [12000, 'failed', 'Nova failed'],
    [12030, 'report', 'Nova reported'],
    [15000, 'answer', 'Answer'],
    [16000, 'order', 'Order: Now also check the refunds page and tell me which of the thr…'],
    [18000, 'problem', 'Problem: warning: something odd happened on the wire'],
    [20000, 'report', 'Run the suite reported'], // a background worker's finish is its report
    [21000, 'limit', 'Usage limit hit'],
    [22000, 'error', 'Turn ended with an error'],
    [23000, 'end', 'Clocked out'],
  ]);
  assert.equal(marks.find((x) => x.kind === 'failed').workerId, 'w2');
  assert.ok(marks.find((x) => x.kind === 'order').label.length <= 'Order: '.length + 61);
  // Plain object names work too; a stopped shift says so.
  const stopped = m.buildMarks([...EVENTS.slice(0, 3), { t: 4000, kind: 'job.end', status: 'stopped' }], { names: { w1: 'Pip' } });
  assert.deepEqual(stopped.map((x) => x.label), ['Shift started', 'Hired Pip', 'Stopped']);
  assert.deepEqual(m.buildMarks([], {}), []);
  // Without job.created the first event starts the shift.
  assert.equal(m.buildMarks(EVENTS.slice(1))[0].t, 300);
});

rmTest('inferNames hands out names the way app.js does', (m) => {
  const ev = [
    { kind: 'job.created', crew: [{ id: 'scout', name: 'Scout' }] },
    { kind: 'worker.spawn', workerId: 'a', type: 'general-purpose' },
    { kind: 'worker.spawn', workerId: 'b', type: 'scout' },
    { kind: 'worker.spawn', workerId: 'c', type: 'scout' },
    { kind: 'worker.spawn', workerId: 'd', type: 'Explore', description: 'Look around' },
  ];
  const names = m.inferNames(ev, { identity: (i) => ({ name: ['Pip', 'Juno', 'Moss', 'Rook'][i] }) });
  assert.deepEqual([...names], [['a', 'Pip'], ['b', 'Scout'], ['c', 'Scout 2'], ['d', 'Rook']]);
  assert.equal(m.inferNames(ev).get('d'), 'Look around');
});

rmTest('a hire burst merges into one tick', (m) => {
  const marks = [{ t: 300, kind: 'start', label: 'Shift started' }];
  for (let i = 0; i < 11; i++) marks.push({ t: 3000 + i * 20, kind: 'hire', label: 'Hired w' + i, workerId: 'w' + i }); // 11 within 200 ms
  marks.push({ t: 33000, kind: 'report', label: 'w0 reported' }, { t: 61700, kind: 'answer', label: 'Answer' });
  const ticks = m.clusterMarks(marks, 74000, 600);
  assert.equal(ticks.length, 4);
  const burst = ticks[1];
  assert.equal(burst.count, 11);
  assert.equal(burst.t, 3000);
  assert.equal(burst.tEnd, 3200);
  assert.equal(burst.kind, 'hire');
  assert.deepEqual(burst.labels, ['Hired 11 workers']);
  assert.deepEqual(ticks.map((c) => c.count), [1, 11, 1, 1]);
  // A failure beats a hire for the tick's colour, and both stay in the labels.
  const mixed = m.clusterMarks([{ t: 1000, kind: 'hire', label: 'Hired Pip' }, { t: 1010, kind: 'failed', label: 'Nova failed' }], 74000, 600);
  assert.equal(mixed.length, 1);
  assert.equal(mixed[0].kind, 'failed');
  assert.deepEqual(mixed[0].labels, ['Hired Pip', 'Nova failed']);
  assert.deepEqual([...mixed[0].kinds].sort(), ['failed', 'hire']);
  // Wider bar: same marks spread out (6 px gap at 600 px over 74 s is ~740 ms).
  assert.equal(m.clusterMarks([{ t: 1000, kind: 'hire' }, { t: 2000, kind: 'hire' }], 74000, 600).length, 2);
  assert.equal(m.clusterMarks([{ t: 1000, kind: 'hire' }, { t: 1500, kind: 'hire' }], 74000, 600).length, 1);
  assert.deepEqual(m.clusterMarks([], 74000, 600), []);
});

rmTest('nextMark steps forward and back, and stops at the ends', (m) => {
  const marks = [{ t: 0 }, { t: 3000 }, { t: 9000 }, { t: 15000 }];
  assert.equal(m.nextMark(marks, 0, 1).t, 3000);
  assert.equal(m.nextMark(marks, 3000, 1).t, 9000);
  assert.equal(m.nextMark(marks, 2800, 1).t, 9000, 'a mark within 250 ms ahead counts as reached');
  assert.equal(m.nextMark(marks, 15000, 1), null);
  assert.equal(m.nextMark(marks, 20000, 1), null);
  assert.equal(m.nextMark(marks, 9000, -1).t, 3000);
  assert.equal(m.nextMark(marks, 9500, -1).t, 3000, 'just past a mark, [ goes to the one before it');
  assert.equal(m.nextMark(marks, 9800, -1).t, 9000);
  assert.equal(m.nextMark(marks, 500, -1), null);
  assert.equal(m.nextMark(marks, 0, -1), null);
  assert.equal(m.nextMark([], 0, 1), null);
});

rmTest('toScrub rounds up and clamps', (m) => {
  assert.equal(m.toScrub(0, 74000), 0);
  assert.equal(m.toScrub(3000, 74000), 41); // 40.54 -> 41
  assert.equal(m.toScrub(74000, 74000), 1000);
  assert.equal(m.toScrub(90000, 74000), 1000);
  assert.equal(m.toScrub(-5, 74000), 0);
  assert.equal(m.toScrub(10, 0), 0);
  // The seek app.js does (value / 1000 * dur) always lands at or after the event.
  for (const dur of [74019 + 1500, 12345, 1000, 3, 999999]) {
    for (let t = 0; t <= dur; t += Math.max(1, Math.floor(dur / 997))) assert.ok((m.toScrub(t, dur) / 1000) * dur >= t, `t ${t} dur ${dur}`);
  }
  assert.equal(m.fmtTime(74019), '1:14');
  assert.equal(m.fmtTime(3725000), '1:02:05');
});

rmTest('a real rush hour gets one failure and two answers', (m) => {
  const { timeline } = buildTimeline('rush hour', 1);
  const n = new Normalizer();
  const events = [];
  for (const { at, raw } of timeline) for (const ev of n.feed(raw)) events.push({ ...ev, t: at });
  const names = m.inferNames(events, { identity: (i) => ({ name: 'Worker ' + (i + 1) }) });
  const marks = m.buildMarks(events, { names });
  const failed = marks.filter((x) => x.kind === 'failed');
  assert.equal(failed.length, 1);
  assert.equal(failed[0].label, names.get(failed[0].workerId) + ' failed');
  assert.ok(marks.filter((x) => x.kind === 'answer').length >= 2);
  assert.equal(marks.filter((x) => x.kind === 'hire').length, 12);
  assert.equal(marks.filter((x) => x.kind === 'report').length, 12, '11 hand-backs plus the background worker');
  for (let i = 1; i < marks.length; i++) assert.ok(marks[i].t >= marks[i - 1].t);
  // On a 600 px bar the first 11 hires are one tick.
  const dur = events[events.length - 1].t + 1500;
  const ticks = m.clusterMarks(marks, dur, 600);
  assert.ok(ticks.some((c) => c.kind === 'hire' && c.count === 11 && c.labels[0] === 'Hired 11 workers'));
  // Stepping with ] visits every tick, always forward.
  let head = 0, steps = 0;
  const stops = ticks.map((c) => ({ t: c.tEnd }));
  for (let s = m.nextMark(stops, head, 1); s; s = m.nextMark(stops, head, 1)) { assert.ok(s.t > head); head = (m.toScrub(s.t, dur) / 1000) * dur; steps++; }
  assert.ok(steps >= 5);
});
