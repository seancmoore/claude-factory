// Shift dossier: full transcripts from the raw stream and the markdown export. Run with: npm test
const test = require('node:test');
const assert = require('node:assert/strict');
const { buildTranscript, listWorkers, RESULT_CAP } = require('../server/transcript');
const { buildMarkdown, fmtWhen } = require('../server/export');
const { buildTimeline } = require('../server/demo');
const { Normalizer } = require('../server/normalize');

const rawLinesOf = (prompt, seed = 1) => buildTimeline(prompt, seed).timeline.map(({ raw }) => JSON.stringify(raw));

// The events a demo shift writes to <id>.events.jsonl (job.created first, job.end last), without the server.
function demoEvents(prompt, seed = 1) {
  const { timeline, prompt: p } = buildTimeline(prompt, seed);
  const n = new Normalizer();
  const out = [{ kind: 'job.created', prompt: p, mode: 'demo', model: '', cwd: 'demo', demo: true, profileId: 'auto', profileName: 'Auto', crew: [] }];
  for (const { at, raw } of timeline) for (const ev of n.feed(raw)) out.push({ ...ev, t: at });
  for (const ev of n.finish('done')) out.push(ev);
  out.push({ kind: 'job.end', status: 'done', t: timeline[timeline.length - 1].at + 400 });
  return out.map((e, i) => ({ ...e, seq: i + 1 }));
}

test('transcript: every shopping worker gets its ticket, tool calls and results', () => {
  const lines = rawLinesOf('find me a jacket');
  const workers = listWorkers(lines);
  assert.equal(workers.length, 3);
  for (const w of workers) {
    assert.ok(w.id && w.description && w.subagentType, 'listWorkers carries id, description and type');
    const { worker, items } = buildTranscript(lines, { worker: w.id });
    assert.equal(worker, w.id);
    assert.equal(items[0].kind, 'prompt', 'the ticket comes first');
    assert.ok(items[0].text.includes(w.description));
    assert.ok(items.some((x) => x.kind === 'tool'), 'has tool calls');
    assert.ok(items.some((x) => x.kind === 'result'), 'has tool results');
    assert.ok(items.some((x) => x.kind === 'text'), 'has the worker report');
    // Every result answers a tool call of this worker.
    const toolIds = new Set(items.filter((x) => x.kind === 'tool').map((x) => x.id));
    for (const r of items.filter((x) => x.kind === 'result')) assert.ok(toolIds.has(r.toolId));
    // Demo thinking blocks are empty: none is invented.
    assert.ok(!items.some((x) => x.kind === 'thinking'));
  }
});

test('transcript: the foreman sees only his own lines', () => {
  const lines = rawLinesOf('find me a jacket');
  const parsed = lines.map((l) => JSON.parse(l));
  const { worker, items } = buildTranscript(lines, { worker: 'foreman' });
  assert.equal(worker, 'foreman');
  assert.ok(items.length > 0);
  // Every item must trace back to a line without a parent: collect the ids/texts those lines carry.
  const ownTools = new Set();
  const ownTexts = new Set();
  for (const m of parsed) {
    if (m.parent_tool_use_id) continue;
    for (const c of m.message?.content || []) {
      if (c.type === 'tool_use') ownTools.add(c.id);
      if (c.type === 'tool_result') ownTools.add(c.tool_use_id);
      if (c.type === 'text') ownTexts.add(c.text);
    }
  }
  for (const it of items) {
    if (it.kind === 'tool') assert.ok(ownTools.has(it.id));
    if (it.kind === 'result') assert.ok(ownTools.has(it.toolId));
    if (it.kind === 'text') assert.ok(ownTexts.has(it.text));
  }
  // The foreman's hiring calls are his tool calls; the hand-backs are his results.
  assert.equal(items.filter((x) => x.kind === 'tool' && x.name === 'Agent').length, 3);
  assert.ok(items.some((x) => x.kind === 'result' && /report follows/.test(x.text)));
});

test('transcript: a sub-hire is listed with its parent and has its own ticket', () => {
  const lines = rawLinesOf('rush hour');
  const workers = listWorkers(lines);
  assert.equal(workers.length, 12);
  const sub = workers.find((w) => w.parent);
  assert.ok(sub, 'the rush hour helper has a parent');
  const { items } = buildTranscript(lines, { worker: sub.id });
  assert.equal(items[0].kind, 'prompt');
  // The failed worker's errors come through with isError.
  const failed = workers.find((w) => /payments sandbox/.test(w.description));
  const errs = buildTranscript(lines, { worker: failed.id }).items.filter((x) => x.kind === 'result' && x.isError);
  assert.equal(errs.length, 2);
  assert.match(errs[0].text, /401/);
});

test('transcript: results are cut at 20,000 characters and flagged', () => {
  const big = 'x'.repeat(50000);
  const lines = [
    JSON.stringify({ type: 'assistant', parent_tool_use_id: null, message: { content: [{ type: 'tool_use', id: 't1', name: 'Read', input: { file_path: 'a' } }] } }),
    JSON.stringify({ type: 'user', parent_tool_use_id: null, message: { content: [{ type: 'tool_result', tool_use_id: 't1', content: big }] } }),
    JSON.stringify({ type: 'user', parent_tool_use_id: null, message: { content: [{ type: 'tool_result', tool_use_id: 't2', content: [{ type: 'text', text: 'small' }, { type: 'image' }] }] } }),
  ];
  const { items } = buildTranscript(lines, { worker: 'foreman' });
  const [r1, r2] = items.filter((x) => x.kind === 'result');
  assert.equal(RESULT_CAP, 20000);
  assert.equal(r1.text.length, 20000);
  assert.equal(r1.truncated, true);
  assert.equal(r2.text, 'small\n[image]');
  assert.equal(r2.truncated, false);
});

test('transcript: garbage, empty and half-written lines are skipped', () => {
  const good = JSON.stringify({ type: 'assistant', message: { content: [{ type: 'text', text: 'hello' }, { type: 'thinking', thinking: 'hmm, let me see' }, { type: 'thinking', thinking: '' }] } });
  const lines = ['not json at all', '', '   ', good, '{"type":"assistant","message":{"content":[{"ty', 'null', '[1,2]'];
  let out;
  assert.doesNotThrow(() => { out = buildTranscript(lines, { worker: 'foreman' }); });
  assert.deepEqual(out.items, [{ kind: 'text', text: 'hello' }, { kind: 'thinking', text: 'hmm, let me see' }]);
  assert.deepEqual(buildTranscript(lines, { worker: 'toolu_nobody' }).items, []);
  assert.deepEqual(listWorkers(lines), []);
});

test('export: the rush hour dossier has the crew, the problems and no plumbing', () => {
  const events = demoEvents('rush hour');
  const created = Date.UTC(2026, 11, 14, 12, 0);
  const meta = { id: 'x', title: 'Rush hour: checkout is slow on launch day.', createdAt: created, status: 'done', demo: true, mode: 'demo', cwd: 'demo', profileName: 'Auto', durationMs: 75000 };
  // Plant a save block and an em dash in the answer: neither may reach the file.
  const last = [...events].reverse().find((e) => e.kind === 'job.result');
  last.result += '\n\nAll fixed \u2014 mostly.\n\n```factory-save\n{"hires":[]}\n```\n';
  const md = buildMarkdown(meta, events);
  assert.ok(md.startsWith('# Rush hour: checkout is slow on launch day.\n'));
  assert.ok(md.includes('## Order'));
  assert.ok(md.includes('## Crew'));
  assert.equal(md.split('\n').filter((l) => l.startsWith('### ')).length, 12, 'one heading per worker');
  assert.ok(md.includes('## Answer'));
  assert.ok(md.includes('## Problems'), 'rush hour has a failed worker');
  assert.match(md, /Test the payments sandbox\) ended failed/);
  assert.match(md, /- WebFetch: Fetching sandbox\.example-pay\.com\/v1\/health \(error\)/);
  assert.ok(!md.includes('factory-save'), 'save blocks are stripped');
  assert.ok(!md.includes('\u2014'), 'no em dashes');
  assert.ok(md.includes(fmtWhen(created)), 'the date is in the facts line');
  assert.ok(md.includes('1:15 long'));
  assert.ok(!/\$\d/.test(md.split('\n')[2]), 'no cost on a demo');
  // The answer's own "## Rush hour report" heading nests under ## Answer.
  assert.ok(md.includes('#### Rush hour report'));
});

test('export: a clean shopping shift has no Problems section; a real one shows its cost', () => {
  const events = demoEvents('find me a jacket', 3).filter((e) => !(e.kind === 'worker.toolResult' && e.isError));
  const md = buildMarkdown({ title: 'Jacket', createdAt: Date.now(), status: 'done', demo: false, mode: 'readonly', model: 'opus', cwd: 'C:/work', costUsd: 1.234 }, events);
  assert.ok(!md.includes('## Problems'));
  assert.match(md.split('\n')[2], /\$1\.23/);
  assert.match(md, /access Read only/);
  assert.match(md, /folder C:\/work/);
  assert.equal(md.split('\n').filter((l) => l.startsWith('### ')).length, 3);
});

test('export: follow-ups, permission denials and an empty shift', () => {
  const events = [
    { kind: 'job.created', prompt: 'Do the thing', crew: [{ id: 'stingy-shopper', name: 'Penny' }] },
    { kind: 'job.message', text: 'Also check the other thing' },
    { kind: 'job.message', text: 'auto fix please', auto: true },
    { kind: 'worker.spawn', workerId: 'w1', type: 'stingy-shopper', description: 'Hunt prices' },
    { kind: 'worker.spawn', workerId: 'w2', type: 'stingy-shopper', description: 'Hunt more prices' },
    { kind: 'job.result', result: 'Done.', permissionDenials: ['Bash', 'Bash'], t: 5000 },
  ];
  const md = buildMarkdown({ title: 'Thing', status: 'running' }, events);
  assert.match(md, /\*\*Follow-up:\*\* Also check the other thing/);
  assert.ok(!md.includes('auto fix please'));
  assert.ok(md.includes('### Penny · stingy-shopper'));
  assert.ok(md.includes('### Penny 2 · stingy-shopper'), 'a rehire repeated in one shift is numbered like the UI');
  assert.match(md, /Blocked by permissions: Bash\./);
  assert.ok(md.includes('Status: still working'));
  const empty = buildMarkdown({}, []);
  assert.ok(empty.startsWith('# Shift\n'));
  assert.ok(empty.includes('_No answer yet._'));
  assert.ok(!empty.includes('## Problems'));
});

test('fmtWhen writes 12-hour clock times', () => {
  assert.match(fmtWhen(new Date(2026, 11, 14, 19, 16).getTime()), /^Dec 14, 7:16 PM$/);
  assert.match(fmtWhen(new Date(2026, 0, 2, 0, 5).getTime()), /^Jan 2, 12:05 AM$/);
});
