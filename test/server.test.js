// Run with: npm test   (uses the built-in node:test runner, no dependencies)
const test = require('node:test');
const assert = require('node:assert/strict');
const { Normalizer, stationFor, summarize } = require('../server/normalize');
const { buildTimeline, SCENARIOS } = require('../server/demo');
const { parseReset, isLimitMessage } = require('../server/limits');
const crew = require('../server/crew');
const fs = require('fs');
const os = require('os');
const path = require('path');

function run(timeline) {
  const n = new Normalizer();
  const out = [];
  for (const { raw } of timeline) out.push(...n.feed(raw));
  // A scripted shift closes every worker itself; nothing should be left for the exit sweep.
  assert.deepEqual(n.finish('done'), [], 'no worker is left open when the stream ends');
  return out;
}

test('demo shifts normalize into a full worker lifecycle', () => {
  for (const prompt of ['find me a jacket', 'audit my site', 'keyboards', 'rush hour']) {
    const { timeline } = buildTimeline(prompt);
    const ev = run(timeline);
    const kinds = (k) => ev.filter((e) => e.kind === k);
    const spawns = kinds('worker.spawn');
    assert.ok(spawns.length >= 3, 'hires workers');
    assert.equal(new Set(spawns.map((s) => s.workerId)).size, spawns.length, 'worker ids are unique');
    assert.equal(kinds('worker.done').length, spawns.length, 'no worker.done without a spawn');
    for (const s of spawns) {
      assert.equal(kinds('worker.done').filter((d) => d.workerId === s.workerId).length, 1, 'each worker finishes exactly once');
      assert.ok(kinds('worker.tool').some((t) => t.workerId === s.workerId), 'each worker uses tools');
      assert.ok(ev.findIndex((e) => e.kind === 'worker.done' && e.workerId === s.workerId) > ev.indexOf(s), 'a worker finishes after it is hired');
    }
    assert.equal(kinds('job.result').length, prompt === 'rush hour' ? 2 : 1);
    assert.equal(ev[ev.length - 1].kind, 'job.result', 'the shift ends on an answer');
    assert.ok(kinds('worker.usage').length > 0, 'per-worker usage is reported');
    for (let i = 1; i < timeline.length; i++) assert.ok(timeline[i].at >= timeline[i - 1].at, 'the timeline is in time order');
  }
});

test('demo scenarios are picked by intent and carry their own factory label', () => {
  const pick = (p) => { const { scenario, profileId } = buildTimeline(p); return [scenario, profileId]; };
  assert.deepEqual(pick(''), ['keyboards', 'auto']);
  assert.deepEqual(pick(undefined), ['keyboards', 'auto']);
  // The default keyboard order mentions a "buying guide"; that must not make it a shopping shift.
  assert.deepEqual(pick(buildTimeline('').prompt), ['keyboards', 'auto']);
  assert.deepEqual(pick('find me a winter jacket'), ['shopping', 'shopping']);
  assert.deepEqual(pick('which sneakers should I buy'), ['shopping', 'shopping']);
  assert.deepEqual(pick('audit my site'), ['site', 'auto']);
  for (const p of ['rush hour', 'Stress test the floor', 'make it busy']) assert.deepEqual(pick(p), ['rush', 'auto']);
  // Every scenario's own prompt leads back to that scenario.
  for (const sc of SCENARIOS) assert.equal(buildTimeline(sc.prompt).scenario, sc.id);
  assert.equal(new Set(SCENARIOS.map((s) => s.id)).size, SCENARIOS.length);
});

test('the rush hour demo fills every room and covers the awkward cases', () => {
  for (let round = 0; round < 5; round++) { // timings are jittered, so check the ordering holds across builds
    const { timeline } = buildTimeline('rush hour');
    const ev = run(timeline);
    const kinds = (k) => ev.filter((e) => e.kind === k);
    const spawns = kinds('worker.spawn');
    assert.ok(spawns.length >= 10 && spawns.length <= 12, 'ten to twelve workers');

    const stations = new Set(kinds('worker.tool').map((t) => t.station));
    for (const room of ['archive', 'antenna', 'planning', 'workbench', 'engine', 'switchboard']) assert.ok(stations.has(room), room + ' is used');
    assert.ok(kinds('worker.tool').some((t) => t.name.startsWith('mcp__')), 'an MCP tool is called');
    assert.ok(kinds('worker.tool').some((t) => t.name === 'Skill'), 'a skill is used');

    const subs = spawns.filter((s) => s.parentWorker);
    assert.equal(subs.length, 1, 'one worker hires a helper');
    const boss = spawns.find((s) => s.workerId === subs[0].parentWorker);
    assert.ok(boss && !boss.parentWorker, 'the helper belongs to a worker the foreman hired');
    const doneAt = (id) => ev.findIndex((e) => e.kind === 'worker.done' && e.workerId === id);
    assert.ok(ev.indexOf(subs[0]) > ev.indexOf(boss) && doneAt(subs[0].workerId) < doneAt(boss.workerId), 'the helper comes and goes inside its boss\'s shift');

    const failed = kinds('worker.done').filter((d) => d.status === 'failed');
    assert.equal(failed.length, 1, 'one worker fails');
    assert.ok(kinds('worker.handback').some((h) => h.workerId === failed[0].workerId && h.isError), 'its hand-back is an error');

    const bg = spawns.filter((s) => s.background);
    assert.equal(bg.length, 1, 'one background worker');
    assert.ok(kinds('worker.backgrounded').some((b) => b.workerId === bg[0].workerId));
    const [first, second] = kinds('job.result').map((r) => ev.indexOf(r));
    assert.ok(doneAt(bg[0].workerId) > first && doneAt(bg[0].workerId) < second, 'the background worker lands between the two answers');
    for (const s of spawns) if (!s.background) assert.ok(doneAt(s.workerId) < first, 'foreground workers finish before the first answer');
    assert.notEqual(ev[first].result, ev[second].result, 'the two answers differ');
  }
});

test('a seeded demo is repeatable: same prompt and seed, same events', () => {
  for (const prompt of ['rush hour', 'find me a jacket', 'audit my site', '']) {
    const a = buildTimeline(prompt, 1234);
    const b = buildTimeline(prompt, 1234);
    assert.equal(a.seed, 1234);
    assert.deepEqual(a.timeline, b.timeline, 'the raw timelines match line for line');
    // And the events the UI sees match too: same ids, order, tools and outcomes.
    assert.deepEqual(run(a.timeline), run(b.timeline));
    const c = buildTimeline(prompt, 1235);
    assert.notDeepEqual(a.timeline.map((e) => e.at), c.timeline.map((e) => e.at), 'another seed gives other timings');
  }
  // A string seed from the API or the ?seed= address bar parameter works the same as a number.
  assert.deepEqual(buildTimeline('rush hour', '77').timeline, buildTimeline('rush hour', 77).timeline);
  // No seed: a fresh one is picked, reported, and replays the same shift when passed back.
  const free = buildTimeline('rush hour');
  assert.ok(Number.isInteger(free.seed) && free.seed >= 0);
  assert.deepEqual(buildTimeline('rush hour', free.seed).timeline, free.timeline);
  // Ids never collide inside one shift.
  const ids = run(buildTimeline('rush hour', 5).timeline).filter((e) => e.kind === 'worker.tool').map((e) => e.toolId);
  assert.equal(new Set(ids).size, ids.length);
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
  assert.equal(cleaned.hires[0].hat, 'hardhat', 'a missing hat falls back to the hard hat');
  for (const hat of ['bucket', 'flower', 'party']) {
    assert.ok(crew.HATS.includes(hat));
    assert.equal(crew.cleanCrew({ hires: [{ id: 'hat-test', name: 'Hat', hat }] }).hires[0].hat, hat, hat + ' is kept');
  }
  assert.equal(crew.cleanCrew({ hires: [{ id: 'hat-test', name: 'Hat', hat: 'sombrero' }] }).hires[0].hat, 'hardhat', 'unknown hats fall back');
  assert.match(crew.foremanPrompt({ maxWorkers: 4, profile: null, crew: c }), /bucket, flower, party/, 'the foreman is told about the new hats');
  assert.equal(cleaned.hires[0].tools, 'research');
  assert.deepEqual(cleaned.profiles[0].crew, ['ok-one']);
});

test('Danielle (front desk) is on call in every factory and briefed first by the foreman', () => {
  // She is a staple like the Foreman: the seed crew and any loaded crew without her get the default hire.
  const seeded = crew.seedCrew();
  assert.equal(seeded.hires.filter((h) => h.id === 'danielle').length, 1, 'the seed crew has her once');
  assert.equal(seeded.hires.find((h) => h.id === 'danielle').hat, 'tiara');
  const tmp = path.join(os.tmpdir(), `cf-crew-${process.pid}-${Date.now()}.json`);
  fs.writeFileSync(tmp, JSON.stringify({ hires: [], profiles: [] }));
  try { assert.ok(crew.loadCrew(tmp, () => {}).hires.some((h) => h.id === 'danielle'), 'a loaded crew without her gets her'); } finally { fs.rmSync(tmp, { force: true }); }
  // Without a danielle hire (a crew that never went through seed/load) nothing changes.
  const base = crew.cleanCrew({ active: 'general', hires: crew.SEED_HIRES, profiles: crew.SEED_PROFILES });
  const shop0 = base.profiles.find((p) => p.id === 'shopping');
  assert.ok(!crew.agentsFor(shop0, base).danielle);
  assert.doesNotMatch(crew.foremanPrompt({ maxWorkers: 0, profile: shop0, crew: base }), /Front desk/);
  const c = crew.cleanCrew({
    hires: [...base.hires, { id: 'danielle', name: 'Danielle', title: 'Front desk prompt translator', color: 'coral', hat: 'flower', tools: 'research', when: "Rewriting the owner's order into a clear brief." }],
    profiles: base.profiles,
  });
  assert.equal(crew.FRONT_DESK_ID, 'danielle');
  // (a) every factory profile, only-crew ones too, and Auto.
  for (const p of c.profiles) {
    assert.ok(!p.crew.includes('danielle'), 'she is not on the seed profiles');
    const agents = crew.agentsFor(p, c);
    assert.ok(agents.danielle, `danielle is on call in ${p.id}`);
    assert.match(agents.danielle.prompt, /Danielle/);
    for (const id of p.crew) assert.ok(agents[id], `${p.id} still has ${id}`);
    assert.equal(Object.keys(agents).length, p.crew.length + 1, 'no one else is added');
  }
  assert.ok(crew.agentsFor(null, c).danielle);
  assert.equal(Object.keys(crew.agentsFor(null, c)).length, c.hires.length, 'Auto lists her once');
  const withHer = { ...c.profiles[0], crew: ['danielle'] };
  assert.deepEqual(Object.keys(crew.agentsFor(withHer, c)), ['danielle'], 'listed once when already on the crew');
  // (b) the foreman rule, for a profile, an only-crew profile and Auto.
  const shop = c.profiles.find((p) => p.id === 'shopping');
  assert.ok(shop.onlyCrew);
  for (const profile of [shop, c.profiles.find((p) => p.id === 'code'), null]) {
    const prompt = crew.foremanPrompt({ maxWorkers: 0, profile, crew: c });
    assert.match(prompt, /Front desk: Danielle \(subagent_type "danielle"/);
    assert.match(prompt, /FIRST hire danielle in the foreground/);
    assert.match(prompt, /owner's exact words/);
    assert.match(prompt, /including factories that only use their own saved crew/);
    assert.match(prompt, /Skip her for trivial one-liners/);
  }
  assert.match(crew.foremanPrompt({ maxWorkers: 0, profile: shop, crew: c }), /Only hire from this saved crew \(and the front desk below\)/);
  assert.match(crew.foremanPrompt({ maxWorkers: 0, profile: shop, crew: c }), /this factory's brief/);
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
