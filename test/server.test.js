// Run with: npm test   (uses the built-in node:test runner, no dependencies)
const test = require('node:test');
const assert = require('node:assert/strict');
const { Normalizer, stationFor, summarize } = require('../server/normalize');
const { buildTimeline } = require('../server/demo');
const { parseReset, isLimitMessage } = require('../server/limits');
const crew = require('../server/crew');

function run(timeline) {
  const n = new Normalizer();
  const out = [];
  for (const { raw } of timeline) out.push(...n.feed(raw));
  out.push(...n.finish('done'));
  return out;
}

test('demo shifts normalize into a full worker lifecycle', () => {
  for (const prompt of ['find me a jacket', 'audit my site', 'keyboards']) {
    const { timeline } = buildTimeline(prompt);
    const ev = run(timeline);
    const kinds = (k) => ev.filter((e) => e.kind === k);
    const spawns = kinds('worker.spawn');
    assert.ok(spawns.length >= 3, 'hires workers');
    for (const s of spawns) {
      assert.equal(kinds('worker.done').filter((d) => d.workerId === s.workerId).length, 1, 'each worker finishes exactly once');
      assert.ok(kinds('worker.tool').some((t) => t.workerId === s.workerId), 'each worker uses tools');
    }
    assert.equal(kinds('job.result').length, 1);
    assert.ok(kinds('worker.usage').length > 0, 'per-worker usage is reported');
  }
});

test('foreman usage is counted once per message id', () => {
  const n = new Normalizer();
  const msg = (content) => ({ type: 'assistant', parent_tool_use_id: null, message: { id: 'm1', model: 'claude-x', content: [content], usage: { input_tokens: 1, output_tokens: 50 } } });
  const ev = [...n.feed(msg({ type: 'text', text: 'hi' })), ...n.feed(msg({ type: 'thinking', thinking: '' }))];
  assert.equal(ev.filter((e) => e.kind === 'foreman.usage').length, 1);
});

test('background workers survive the end of a turn', () => {
  const n = new Normalizer();
  n.feed({ type: 'assistant', parent_tool_use_id: null, message: { content: [{ type: 'tool_use', id: 'w1', name: 'Agent', input: { description: 'bg job', subagent_type: 'general-purpose', run_in_background: true } }] } });
  n.feed({ type: 'assistant', parent_tool_use_id: null, message: { content: [{ type: 'tool_use', id: 'w2', name: 'Agent', input: { description: 'fg job' } }] } });
  const ev = n.feed({ type: 'result', is_error: false, result: 'ok', total_cost_usd: 0.01, usage: {} });
  const done = ev.filter((e) => e.kind === 'worker.done').map((e) => e.workerId);
  assert.deepEqual(done, ['w2']);
  const later = n.feed({ type: 'system', subtype: 'task_notification', tool_use_id: 'w1', status: 'completed', summary: 'finished later' });
  assert.equal(later[0].kind, 'worker.done');
});

test('result carries per-model cost and limit info', () => {
  const n = new Normalizer();
  const [r] = n.feed({ type: 'result', is_error: true, result: "You've hit your session limit · resets 2:30am (America/New_York)", modelUsage: { 'claude-opus-5-5': { costUSD: 1.5, inputTokens: 10, outputTokens: 20 } }, usage: {} });
  assert.equal(r.limitHit, true);
  assert.ok(r.resetAt > Date.now());
  assert.equal(r.modelUsage['claude-opus-5-5'].costUSD, 1.5);
});

test('tools map to stations with readable summaries', () => {
  assert.equal(stationFor('Read'), 'archive');
  assert.equal(stationFor('Bash'), 'engine');
  assert.equal(stationFor('WebFetch'), 'antenna');
  assert.equal(stationFor('mcp__github__create_issue'), 'switchboard');
  assert.equal(summarize('Read', { file_path: '/a/b/c.js' }), 'Reading c.js');
  assert.equal(summarize('mcp__claude_ai_Gmail__search', {}), 'Gmail: search');
});

test('usage-limit reset times parse to the next occurrence', () => {
  const now = Date.UTC(2026, 11, 5, 5, 0); // 00:00 in New York
  const at = parseReset("You've hit your session limit · resets 2:30am (America/New_York)", now);
  assert.equal((at - now) / 60000, 150);
  const pm = parseReset('resets 1pm (UTC)', Date.UTC(2026, 11, 5, 14, 0));
  assert.equal((pm - Date.UTC(2026, 11, 5, 14, 0)) / 3600000, 23);
  assert.equal(parseReset('resets in 2h 15m', 0), 135 * 60000);
  assert.equal(parseReset('no time here'), null);
  assert.ok(isLimitMessage("You've hit your weekly limit"));
  assert.ok(!isLimitMessage('All good'));
});

test('saved crew validates, builds --agents and briefs the foreman', () => {
  const c = crew.seedCrew();
  const shopping = c.profiles.find((p) => p.id === 'shopping');
  const agents = crew.agentsFor(shopping, c);
  assert.ok(agents['stingy-shopper']);
  assert.match(agents['stingy-shopper'].prompt, /Penny/);
  assert.deepEqual(agents['stingy-shopper'].tools, crew.TOOLSETS.research);
  const prompt = crew.foremanPrompt({ maxWorkers: 0, profile: shopping, crew: c });
  assert.match(prompt, /stingy-shopper/);
  assert.match(prompt, /Only hire from this saved crew/);
  assert.match(prompt, /as many workers as/);
  assert.throws(() => crew.cleanCrew({ hires: [{ id: 'Bad Id', name: 'x' }] }));
  assert.throws(() => crew.cleanCrew({ hires: [{ id: 'explore', name: 'x' }] }));
  const cleaned = crew.cleanCrew({ hires: [{ id: 'ok-one', name: 'Ok', color: 'nope', tools: 'weird' }], profiles: [{ id: 'pf', crew: ['ok-one', 'missing'] }] });
  assert.equal(cleaned.hires[0].color, 'pink');
  assert.equal(cleaned.hires[0].tools, 'research');
  assert.deepEqual(cleaned.profiles[0].crew, ['ok-one']);
});

test('the foreman can save reusable crews with a factory-save block', () => {
  const c = crew.seedCrew();
  const block = ['Saved it.', '```factory-save', JSON.stringify({
    factory: { id: 'groceries', name: 'Groceries', icon: '🛒', brief: 'Weekly grocery runs', crew: ['grocery-scout'] },
    hires: [{ id: 'grocery-scout', name: 'Penny', title: 'Price scout', tools: 'research', color: 'mint', hat: 'cap', when: 'Comparing store prices', style: 'Frugal.' }],
  }), '```'].join('\n');
  const [save] = crew.extractSaves(block);
  const r = crew.applySave(c, save.data);
  assert.equal(r.factory, 'groceries');
  const h = r.crew.hires.find((x) => x.id === 'grocery-scout');
  assert.equal(h.name, 'Penny 2', 'names stay unique');
  assert.deepEqual(r.crew.profiles.find((p) => p.id === 'groceries').crew, ['grocery-scout']);
  assert.throws(() => crew.applySave(c, { factory: { id: 'x-y', name: 'X', crew: ['nobody'] } }), /unknown worker/);
  assert.equal(crew.extractSaves('```factory-save\n{broken\n```')[0].error.startsWith('The JSON did not parse'), true);
  // Auto mode: no profile means every saved worker is on call and the prompt lists the factories
  assert.equal(Object.keys(crew.agentsFor(null, c)).length, c.hires.length);
  assert.match(crew.foremanPrompt({ maxWorkers: 4, profile: null, crew: c }), /Factory "Personal shopping"/);
});
