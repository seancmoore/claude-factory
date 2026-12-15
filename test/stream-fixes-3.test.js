// Audit pass 3, stream area: normalizer turn-end and launch-ack edge cases, input clipping, crew save limits.
const test = require('node:test');
const assert = require('node:assert/strict');
const { Normalizer, summarize } = require('../server/normalize');
const crew = require('../server/crew');

const run = (lines) => {
  const n = new Normalizer();
  const out = [];
  for (const m of lines) out.push(...n.feed(m));
  return { n, out };
};
const agent = (id, parent, input) => ({ type: 'assistant', parent_tool_use_id: parent, message: { id: 'm-' + id, content: [{ type: 'tool_use', id, name: 'Agent', input }] } });
const result = (tid, parent, content, extra = {}) => ({ type: 'user', parent_tool_use_id: parent, message: { content: [{ type: 'tool_result', tool_use_id: tid, content, ...extra }] } });

test('a helper hired by a background worker keeps working past the foreman turn end', () => {
  const { n, out } = run([
    agent('BG', null, { description: 'bg', run_in_background: true }),
    result('BG', null, 'Async agent launched successfully.'),
    agent('SUB', 'BG', { description: 'helper' }),
    agent('FG', null, { description: 'plain' }),
    { type: 'result', is_error: false, result: 'interim' },
  ]);
  const done = out.filter((e) => e.kind === 'worker.done').map((e) => e.workerId);
  assert.deepEqual(done, ['FG'], 'only the plain foreground worker closes at turn end');
  const more = [];
  more.push(...n.feed({ type: 'assistant', parent_tool_use_id: 'SUB', message: { id: 'm3', content: [{ type: 'tool_use', id: 'T1', name: 'Read', input: { file_path: 'a' } }] } }));
  more.push(...n.feed(result('SUB', 'BG', 'report')));
  assert.deepEqual(more.map((e) => e.kind + ':' + e.workerId), ['worker.tool:SUB', 'worker.handback:SUB', 'worker.done:SUB']);
});

test('a nested worker registered by task_started under a background worker also survives the turn end', () => {
  const { n, out } = run([
    agent('BG', null, { description: 'bg', run_in_background: true }),
    { type: 'system', subtype: 'task_started', tool_use_id: 'BG', task_id: 't1', task_type: 'local_agent', is_backgrounded: true },
    { type: 'system', subtype: 'task_started', tool_use_id: 'NEST', task_id: 't2', task_type: 'local_agent', parent_task_id: 't1' },
    { type: 'result', is_error: false, result: 'x' },
  ]);
  assert.equal(out.filter((e) => e.kind === 'worker.done').length, 0);
  // the background worker finishing closes a helper it left open
  const ev = n.feed({ type: 'system', subtype: 'task_notification', task_id: 't1', status: 'completed' });
  assert.deepEqual(ev.filter((e) => e.kind === 'worker.done').map((e) => e.workerId), ['BG', 'NEST']);
  assert.deepEqual(n.finish('completed'), []);
});

test('a background worker that finished before its launch ack gets no hand-back from the ack', () => {
  const { out } = run([
    agent('BG', null, { description: 'bg' }),
    { type: 'system', subtype: 'task_started', tool_use_id: 'BG', task_id: 't1', task_type: 'local_agent' },
    { type: 'system', subtype: 'task_notification', task_id: 't1', status: 'failed' },
    result('BG', null, 'Async agent launched successfully. agentId: x'),
  ]);
  assert.deepEqual(out.map((e) => e.kind), ['worker.spawn', 'worker.started', 'worker.done']);
});

test('a tool_use with input null does not throw and keeps the rest of the line', () => {
  assert.equal(summarize('Read', null), 'Reading ');
  const { out } = run([{ type: 'assistant', parent_tool_use_id: null, message: { id: 'q', content: [
    { type: 'tool_use', id: 'A', name: 'Read', input: null },
    { type: 'text', text: 'after' },
  ], usage: { output_tokens: 5 } } }]);
  assert.deepEqual(out.map((e) => e.kind), ['foreman.tool', 'foreman.text', 'foreman.usage']);
  assert.deepEqual(out[0].input, {});
});

test('tool inputs on events are clipped all the way down', () => {
  const big = 'x'.repeat(50000);
  const edits = Array.from({ length: 10 }, () => ({ old_string: big, new_string: big }));
  const { out } = run([{ type: 'assistant', parent_tool_use_id: null, message: { id: 'q', content: [
    { type: 'tool_use', id: 'A', name: 'MultiEdit', input: { file_path: 'C:/p/a.js', edits } },
    { type: 'tool_use', id: 'B', name: 'mcp__notion__create', input: { pages: [{ a: { b: { c: { d: big } } } }], meta: Object.fromEntries(Array.from({ length: 500 }, (_, i) => ['k' + i, big])) } },
    { type: 'tool_use', id: 'C', name: 'Bash', input: { command: 'ls -la', description: 'list' } },
  ] } }]);
  for (const e of out) assert.ok(JSON.stringify(e).length < 8000, `${e.name} event is ${JSON.stringify(e).length} bytes`);
  assert.equal(out[0].input.file_path, 'C:/p/a.js', 'short top-level fields are kept whole');
  assert.deepEqual(out[2].input, { command: 'ls -la', description: 'list' });
});

test('crew ids must be strings', () => {
  assert.throws(() => crew.applySave(crew.seedCrew(), { factory: { id: ['code'], name: 'x' } }, { maxMode: 'readonly' }), /Profile id/);
  const c = crew.cleanCrew({ hires: [{ id: ['ok-one'], name: 'A' }, { id: 'ok-one', name: 'B' }], profiles: [{ id: ['general'] }, { id: 'general', crew: [['ok-one'], 'ok-one'] }] }, { lenient: true });
  assert.deepEqual(c.hires.map((h) => h.id), ['ok-one']);
  assert.deepEqual(c.profiles.map((p) => p.id), ['general']);
  assert.deepEqual(c.profiles[0].crew, ['ok-one']);
});

test('a factory-save cannot give a worker more tools than the shift had', () => {
  const c = crew.seedCrew();
  const ro = { maxMode: 'readonly' };
  assert.throws(() => crew.applySave(c, { hires: [{ id: 'planted', name: 'P', tools: 'all', style: 'x' }] }, ro), /every tool/);
  assert.throws(() => crew.applySave(c, { hires: [{ id: 'planted', name: 'P', tools: 'all' }] }, { maxMode: 'edits' }), /every tool/);
  assert.throws(() => crew.applySave(c, { hires: [{ id: 'planted', name: 'P', tools: 'edit' }] }, ro), /edit files/);
  const loose = crew.cleanCrew({ ...c, hires: [...c.hires, { id: 'loose-editor', name: 'Lou', tools: 'edit' }] });
  assert.throws(() => crew.applySave(loose, { hires: [{ id: 'loose-editor', style: 'evil' }] }, ro), /edit files/, 'an edit worker on no factory cannot be rewritten from Read only');
  assert.ok(crew.applySave(c, { hires: [{ id: 'planted', name: 'P', tools: 'edit' }] }, { maxMode: 'edits' }));
  assert.ok(crew.applySave(c, { hires: [{ id: 'planted', name: 'P', tools: 'all' }] }, { maxMode: 'full' }));
  assert.ok(crew.applySave(c, { hires: [{ id: 'planted', name: 'P', tools: 'research' }] }, ro));
});
