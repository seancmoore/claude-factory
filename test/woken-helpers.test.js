'use strict';
// A helper woken with SendMessage. The lines have the shape claude 2.1.354 really sends (field for field, made-up text):
// a new task_started with the helper's old task_id and the SendMessage call as its tool_use_id, the helper's own lines
// with the parent_tool_use_id of the Agent call that first hired it (often in an earlier shift) and agent_id = task_id.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { Normalizer } = require('../server/normalize');
const { buildTranscript, listWorkers } = require('../server/transcript');

const SESSION = '00000000-0000-4000-8000-000000000001';
const A = 'a4249a486e6d087b3', HIRED = 'toolu_01HiredInAnEarlierShift';
const sys = (subtype, o) => ({ type: 'system', subtype, session_id: SESSION, ...o });
const send = (id, to, message, parent = null, agent) => ({ type: 'assistant', parent_tool_use_id: parent, ...(agent ? { agent_id: agent } : {}), session_id: SESSION, message: { id: 'msg_' + id, role: 'assistant', content: [{ type: 'tool_use', id, name: 'SendMessage', input: { to, summary: 'carry on', message } }] } });
const ack = (id) => ({ type: 'user', parent_tool_use_id: null, session_id: SESSION, message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: [{ type: 'text', text: '{"success":true,"message":"Agent was stopped; resumed it in the background with your message."}' }] }] } });
const started = (call, prompt, task = A, o = {}) => sys('task_started', { task_id: task, run_id: '0my1qdzb9-56c0147d', tool_use_id: call, description: 'Screens and motion', subagent_type: 'general-purpose', is_backgrounded: true, spawn_depth: 1, task_type: 'local_agent', prompt, accepts_messages: true, wakes_on_message: true, ...o });
const step = (tid, parent = HIRED, agent = A) => ({ type: 'assistant', parent_tool_use_id: parent, agent_id: agent, session_id: SESSION, message: { id: 'msg_' + tid, role: 'assistant', content: [{ type: 'text', text: 'Looking at the last screen now.' }, { type: 'tool_use', id: tid, name: 'Bash', input: { command: 'npm test', description: 'Run the tests' } }] } });
const stepResult = (tid, parent = HIRED, agent = A) => ({ type: 'user', parent_tool_use_id: parent, agent_id: agent, session_id: SESSION, message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: tid, content: 'ok' }] } });
const progress = (call, n) => sys('task_progress', { task_id: A, run_id: '0my1qdzb9-56c0147d', tool_use_id: call, description: 'Running npm test', subagent_type: 'general-purpose', usage: { total_tokens: 1000 * n, tool_uses: n, duration_ms: 6000 }, last_tool_name: 'Bash' });
const finished = (call, status = 'completed') => [
  sys('task_updated', { task_id: A, run_id: '0my1qdzb9-56c0147d', patch: { status, end_time: 1 } }),
  sys('task_notification', { task_id: A, run_id: '0my1qdzb9-56c0147d', tool_use_id: call, status, output_file: '', summary: 'All done.', summary_is_report: true, usage: { total_tokens: 5000, tool_uses: 2, duration_ms: 9000 } }),
];
const wake = (call, prompt) => [send(call, A, prompt), started(call, prompt), ack(call)];
const run = (lines) => { const n = new Normalizer(); return { n, out: lines.flatMap((m) => n.feed(m)) }; };
const of = (out, ...kinds) => out.filter((e) => kinds.includes(e.kind));

const TWICE = [
  ...wake('toolu_wake1', 'Finish the checks.'), step('t1'), progress('toolu_wake1', 1), stepResult('t1'), ...finished('toolu_wake1'),
  { type: 'result', is_error: false, result: 'Waiting for the crew.', session_id: SESSION },
  ...wake('toolu_wake2', 'One more thing.'), step('t2'), progress('toolu_wake2', 2), stepResult('t2'),
];

test('a helper from an earlier shift shows up when it is woken, once, however often it is woken', () => {
  const { n, out } = run(TWICE);
  const spawns = of(out, 'worker.spawn');
  assert.equal(spawns.length, 1);
  assert.equal(spawns[0].workerId, A);
  assert.equal(spawns[0].description, 'Screens and motion');
  assert.equal(spawns[0].woken, true);
  assert.equal(spawns[0].background, true);
  assert.deepEqual(of(out, 'worker.done', 'worker.reopened').map((e) => e.kind + ':' + e.workerId), ['worker.done:' + A, 'worker.reopened:' + A]);
  assert.equal(n.workers.size, 1);
  assert.equal(n.workers.get(A).done, false, 'at work again, so the idle close waits for it');
});

test('its own steps, words, numbers and results are its own, never the Foreman\'s', () => {
  const { out } = run(TWICE);
  assert.deepEqual(of(out, 'worker.tool').map((e) => [e.workerId, e.toolId]), [[A, 't1'], [A, 't2']]);
  assert.deepEqual(of(out, 'worker.toolResult').map((e) => [e.workerId, e.toolId]), [[A, 't1'], [A, 't2']]);
  assert.deepEqual(of(out, 'worker.progress').map((e) => [e.workerId, e.toolUses]), [[A, 1], [A, 2]]);
  assert.ok(of(out, 'worker.text').every((e) => e.workerId === A));
  assert.equal(of(out, 'foreman.text').length, 0);
  assert.deepEqual(of(out, 'foreman.tool').map((e) => e.toolId), ['toolu_wake1', 'toolu_wake2'], 'the waking calls stay the Foreman\'s');
  assert.deepEqual(of(out, 'foreman.toolResult').map((e) => e.toolId), ['toolu_wake1', 'toolu_wake2'], 'and get their results');
});

test('a worker hired in this shift reopens under its own id', () => {
  const call = 'toolu_hire';
  const { n, out } = run([
    { type: 'assistant', parent_tool_use_id: null, message: { id: 'm', content: [{ type: 'tool_use', id: call, name: 'Agent', input: { description: 'Screens and motion', prompt: 'Build it', run_in_background: true } }] } },
    started(call, 'Build it'), step('t1', call), ...finished(call), ...wake('toolu_wake1', 'Fix one thing.'), step('t2', call), ...finished('toolu_wake1', 'failed'),
  ]);
  assert.equal(of(out, 'worker.spawn').length, 1);
  assert.deepEqual([...n.workers.keys()], [call]);
  assert.deepEqual(of(out, 'worker.tool').map((e) => e.workerId), [call, call]);
  assert.deepEqual(of(out, 'worker.reopened', 'worker.done').map((e) => `${e.kind}:${e.workerId}:${e.status || ''}`), [`worker.done:${call}:completed`, `worker.reopened:${call}:`, `worker.done:${call}:failed`]);
});

test('a message to a helper that is still working changes nothing, and one helper can wake another', () => {
  const B = 'af9c60dde8c6e7006';
  const { n, out } = run([
    ...wake('toolu_wake1', 'Finish.'), send('toolu_more', A, 'Also this.'), ack('toolu_more'),
    send('toolu_peer', B, 'Your turn.', HIRED, A), started('toolu_peer', 'Your turn.', B, { description: 'Rules' }), step('t9', 'toolu_01OtherOldHire', B),
  ]);
  assert.deepEqual([...n.workers.keys()], [A, B]);
  assert.equal(of(out, 'worker.reopened').length, 0);
  assert.equal(of(out, 'worker.tool').find((e) => e.toolId === 't9').workerId, B);
  assert.equal(of(out, 'worker.tool').find((e) => e.toolId === 'toolu_peer').workerId, A, 'the call that woke it belongs to the caller');
});

test('commands are still no workers, with or without a task_type', () => {
  const bash = (id) => ({ type: 'assistant', parent_tool_use_id: null, message: { id: 'm' + id, content: [{ type: 'tool_use', id, name: 'Bash', input: { command: 'ls' } }] } });
  const { n } = run([
    bash('b1'), sys('task_started', { task_id: 'b478qw2v2', tool_use_id: 'b1', description: 'List', is_backgrounded: false, task_type: 'local_bash' }), sys('task_notification', { task_id: 'b478qw2v2', tool_use_id: 'b1', status: 'completed', summary: 'List' }),
    bash('b2'), sys('task_started', { task_id: 'b999', tool_use_id: 'b2', description: 'Old CLI' }),
  ]);
  assert.equal(n.workers.size, 0);
});

test('the transcript and its worker list know a woken helper, with every message that woke it', () => {
  const t = buildTranscript(TWICE, { worker: A });
  assert.deepEqual(t.items.filter((i) => i.kind === 'prompt').map((i) => i.text), ['Finish the checks.', 'One more thing.']);
  assert.deepEqual(t.items.filter((i) => i.kind === 'tool').map((i) => i.id), ['t1', 't2']);
  assert.deepEqual(listWorkers(TWICE), [{ id: A, description: 'Screens and motion', subagentType: 'general-purpose', parent: null }]);
  assert.equal(buildTranscript(TWICE, { worker: 'foreman' }).items.filter((i) => i.kind === 'tool').length, 2);
});

const read = (...p) => fs.readFileSync(path.join(__dirname, '..', ...p), 'utf8').replace(/\r\n/g, '\n');
const load = (f) => import('data:text/javascript;base64,' + Buffer.from(read('public', f)).toString('base64'));

test('replay marks: every finish after a wake is a report of its own', async () => {
  const { buildMarks } = await load('replay-marks-data.js');
  const { out } = run([...TWICE, ...finished('toolu_wake2')]);
  assert.deepEqual(buildMarks(out.map((e, t) => ({ ...e, t }))).filter((m) => m.kind === 'report').length, 2);
});

test('Reports: the Foreman\'s latest words while the turn is going, nothing once it is answered', async () => {
  const { progressOf } = await load('reports-data.js');
  const ev = [{ kind: 'foreman.text', text: 'First', t: 10 }, { kind: 'job.result', result: 'Answer', t: 20 }, { kind: 'foreman.text', text: 'Both are on it.', t: 30 }, { kind: 'worker.text', text: 'mine', t: 40 }];
  assert.deepEqual(progressOf(ev, { createdAt: 1000 }), { at: 1030, text: 'Both are on it.' });
  assert.equal(progressOf(ev.slice(0, 2)), null);
  assert.equal(progressOf([]), null);
  assert.equal(progressOf(undefined), null);
});

test('floor: a finished worker stays, turns round or clocks in again, and is never two people', async () => {
  const { FloorSim } = await load('sim.js');
  const w = { id: 'w1', name: 'Pip', color: '#fff', type: 'general-purpose', description: 'x' };
  const play = (sim, s, until) => { for (let i = 0; i < s * 20; i++) { sim.update(0.05); if (until && until(sim.workers.get('w1'))) return true; } return !until; };
  const here = (e) => !e.gone && e.state !== 'hidden';
  for (const when of ['before the report', 'on the way out', 'gone']) {
    const sim = new FloorSim({});
    sim.spawn(w);
    assert.ok(play(sim, 60, here), 'came in');
    sim.done('w1', 'completed');
    if (when === 'on the way out') assert.ok(play(sim, 120, (e) => e.cur && e.cur.kind === 'exit'));
    if (when === 'gone') assert.ok(play(sim, 180, (e) => e.gone));
    sim.reopen(w);
    sim.tool('w1', { toolId: 't', name: 'Read', station: 'archive', summary: 'Reading' });
    assert.ok(play(sim, 240, (e) => here(e) && e.cur && e.cur.toolId === 't'), when + ': works on the new step');
    assert.deepEqual([sim.workers.size, sim.order.length], [1, 1], when);
    sim.toolResult('w1', 't', false);
    sim.done('w1', 'completed');
    assert.ok(play(sim, 240, (e) => e.gone), when + ': leaves again');
  }
});

test('floor: woken and finished again before reaching the door, a worker just leaves; a rebuild keeps a woken one', async () => {
  const { FloorSim } = await load('sim.js');
  const w = { id: 'w1', name: 'Pip', color: '#fff', type: 'general-purpose', description: 'x' };
  const go = (over) => {
    const sim = new FloorSim({});
    sim.spawn(w); for (let i = 0; i < 400; i++) sim.update(0.05);
    sim.done('w1', 'completed');
    for (let i = 0; i < 4000 && !(sim.workers.get('w1').cur || {}).kind?.startsWith('exit'); i++) sim.update(0.05);
    sim.reopen(w); if (over) sim.done('w1', 'completed');
    return sim;
  };
  const a = go(true); for (let i = 0; i < 2000; i++) a.update(0.05);
  assert.equal(a.workers.get('w1').gone, true);
  const b = go(false); b.settle();
  assert.equal(b.workers.get('w1').gone, false);
  assert.equal(b.workers.get('w1').doneQueued, false);
});
