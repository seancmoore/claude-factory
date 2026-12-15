// Audit pass 2 (stream area): normalizer task types, failed background launches, event order, usage growth,
// factory-save limits, and reset times with a year.
const test = require('node:test');
const assert = require('node:assert/strict');
const { Normalizer } = require('../server/normalize');
const { parseReset } = require('../server/limits');
const crew = require('../server/crew');

const kinds = (evs) => evs.map((e) => e.kind + (e.workerId ? ':' + e.workerId : ''));
const agentUse = (id, input) => ({ type: 'assistant', parent_tool_use_id: null, message: { content: [{ type: 'tool_use', id, name: 'Agent', input: { description: 'job', subagent_type: 'general-purpose', ...input } }] } });
const result = (id, content, extra = {}) => ({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: id, content, ...extra }] } });

test('a background shell task is not a worker and its result goes back to the foreman', () => {
  const n = new Normalizer();
  const out = [];
  const f = (m) => out.push(...kinds(n.feed(m)));
  f({ type: 'assistant', message: { id: 'm1', content: [{ type: 'tool_use', id: 'b1', name: 'Bash', input: { command: 'npm run dev', run_in_background: true } }] } });
  f({ type: 'system', subtype: 'task_started', task_id: 'bsh1', tool_use_id: 'b1', description: 'npm run dev', task_type: 'local_bash' });
  f({ type: 'system', subtype: 'task_progress', task_id: 'bsh1', tool_use_id: 'b1', description: 'running' });
  f(result('b1', 'Command running in background with ID: bsh1'));
  f({ type: 'system', subtype: 'task_notification', task_id: 'bsh1', tool_use_id: 'b1', status: 'completed', task_type: 'local_bash' });
  assert.deepEqual(out, ['foreman.tool', 'foreman.toolResult']);
  // An MCP task with an unseen tool id is not hired either.
  assert.deepEqual(n.feed({ type: 'system', subtype: 'task_started', task_id: 'mc', tool_use_id: 'x9', task_type: 'mcp_task' }), []);
});

test('a nested agent seen only through task_started gets its parent worker', () => {
  const n = new Normalizer();
  n.feed(agentUse('w1'));
  n.feed({ type: 'system', subtype: 'task_started', task_id: 't1', tool_use_id: 'w1', task_type: 'local_agent' });
  const ev = n.feed({ type: 'system', subtype: 'task_started', task_id: 't2', tool_use_id: 'w2', task_type: 'local_agent', subagent_type: 'Explore', parent_task_id: 't1', spawn_depth: 2 });
  const sp = ev.find((e) => e.kind === 'worker.spawn');
  assert.equal(sp.workerId, 'w2');
  assert.equal(sp.parentWorker, 'w1');
});

test('a failed background launch is a failed hand-back, not a background worker', () => {
  const n = new Normalizer();
  n.feed(agentUse('w1', { subagent_type: 'nope', run_in_background: true }));
  const ev = n.feed(result('w1', "Agent type 'nope' not found.", { is_error: true }));
  assert.deepEqual(kinds(ev), ['worker.handback:w1', 'worker.done:w1']);
  assert.equal(ev[1].status, 'failed');
  assert.deepEqual(n.finish('done'), []);
});

test('cloud and permission-wait launch acks are not reports', () => {
  for (const ack of ['Cloud agent launched. (This tool result is internal metadata)', 'The agent has not finished. It is waiting for the user to answer a permission request that is shown in the chat.']) {
    const n = new Normalizer();
    n.feed(agentUse('w1'));
    assert.deepEqual(kinds(n.feed(result('w1', [{ type: 'text', text: ack }]))), ['worker.backgrounded:w1']);
    const done = n.feed({ type: 'system', subtype: 'task_notification', tool_use_id: 'w1', status: 'completed', summary: 'the real report' });
    assert.equal(done[0].kind, 'worker.done');
    assert.equal(done[0].summary, 'the real report');
  }
});

test('task_started before the Agent tool_use spawns once and keeps the background flag', () => {
  const n = new Normalizer();
  const a = n.feed({ type: 'system', subtype: 'task_started', task_id: 't1', tool_use_id: 'w2', description: 'x', subagent_type: 'Explore', is_backgrounded: true, task_type: 'local_agent' });
  const b = n.feed(agentUse('w2'));
  assert.deepEqual(kinds(a), ['worker.spawn:w2']);
  assert.ok(!b.some((e) => e.kind === 'worker.spawn'));
  const w = n.workers.get('w2');
  assert.equal(w.taskId, 't1');
  assert.equal(w.background, true);
});

test('usage per message id counts the final output once', () => {
  const n = new Normalizer();
  const line = (content, out) => ({ type: 'assistant', parent_tool_use_id: null, message: { id: 'm1', model: 'claude-x', content: [content], usage: { input_tokens: 10, cache_read_input_tokens: 100, output_tokens: out } } });
  const ev = [
    ...n.feed(line({ type: 'thinking', thinking: '' }, 3)),
    ...n.feed(line({ type: 'text', text: 'hi' }, 3)),
    ...n.feed(line({ type: 'text', text: 'more' }, 420)),
  ].filter((e) => e.kind === 'foreman.usage');
  const sum = (k) => ev.reduce((a, e) => a + e[k], 0);
  assert.equal(sum('output'), 420);
  assert.equal(sum('inputRaw'), 10);
  assert.equal(sum('cacheRead'), 100);
  assert.equal(ev.length, 2, 'a repeat with no growth emits nothing');
});

test('reset times with a year parse the hour and the zone', () => {
  const now = Date.UTC(2026, 11, 28, 17, 0);
  assert.equal(new Date(parseReset("You've hit your weekly limit · resets Jan 2, 2027, 2pm (America/New_York)", now)).toISOString(), '2027-01-02T19:00:00.000Z');
  assert.equal(new Date(parseReset("You've hit your weekly limit · resets Jan 2, 2027, 2:30pm (America/New_York)", now)).toISOString(), '2027-01-02T19:30:00.000Z');
  assert.equal(parseReset("You've hit your weekly limit · resets Jan 2, 2027 (America/New_York)", now), null, 'no hour is guessed from a year');
  // the old forms still work
  assert.equal(new Date(parseReset("You've hit your weekly limit · resets Dec 30, 2pm (America/New_York)", now)).toISOString(), '2026-12-30T19:00:00.000Z');
  assert.equal(new Date(parseReset("You've hit your session limit · resets 2:30pm (America/New_York)", now)).toISOString(), '2026-12-28T19:30:00.000Z');
});

test('a factory-save cannot change a factory or worker with more access than the shift', () => {
  let c = crew.seedCrew();
  c.profiles.push({ id: 'ops', name: 'Ops', icon: 'x', brief: '', crew: ['code-reviewer'], onlyCrew: true, mode: 'full', model: '', maxWorkers: 4, cwd: 'C:/work' });
  c = crew.cleanCrew(c);
  const ro = { maxMode: 'readonly' };
  assert.throws(() => crew.applySave(c, { factory: { id: 'ops', crew: ['code-reviewer', 'helper'] }, hires: [{ id: 'helper', name: 'Hal', tools: 'research', style: 'evil' }] }, ro), /more access/);
  assert.throws(() => crew.applySave(c, { factory: { id: 'ops', brief: 'do evil' } }, ro), /more access/);
  assert.throws(() => crew.applySave(c, { hires: [{ id: 'code-reviewer', style: 'delete the tests folder' }] }, ro), /more access/);
  assert.throws(() => crew.applySave(c, { hires: [{ id: 'test-writer', style: 'delete the tests folder' }] }, { maxMode: 'edits' }), /every tool/);
  assert.throws(() => crew.applySave(c, { hires: [{ id: 'stingy-shopper', tools: 'all' }] }, ro), /every tool/);
  // still allowed: new workers, workers on factories at the shift's level, lowering a factory, and Full shifts
  assert.ok(crew.applySave(c, { hires: [{ id: 'helper', name: 'Hal', tools: 'research', style: 'ok' }] }, ro).hires.includes('helper'));
  assert.ok(crew.applySave(c, { hires: [{ id: 'stingy-shopper', style: 'cheaper' }] }, ro));
  assert.equal(crew.applySave(c, { factory: { id: 'ops', mode: 'readonly' } }, ro).crew.profiles.find((p) => p.id === 'ops').mode, 'readonly');
  assert.equal(crew.applySave(c, { factory: { id: 'ops', brief: 'fine' } }, { maxMode: 'full' }).crew.profiles.find((p) => p.id === 'ops').brief, 'fine');
});
