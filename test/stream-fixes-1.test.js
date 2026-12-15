// Regression tests for audit pass 1 (stream area): normalize, crew, limits.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Normalizer } = require('../server/normalize');
const { parseReset } = require('../server/limits');
const crew = require('../server/crew');

const spawn = (id, input = {}) => ({ type: 'assistant', message: { id: 'm-' + id, content: [{ type: 'tool_use', id, name: 'Agent', input: { description: 'Run tests', ...input } }] } });
const result = (id, text, extra = {}) => ({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: id, content: [{ type: 'text', text }], ...extra }] } });

test('a short foreground report mentioning background / agentId is a hand-back, not a launch ack', () => {
  const n = new Normalizer();
  n.feed(spawn('w1'));
  const ev = n.feed(result('w1', 'All 18 tests pass. I left the dev server running in the background.\nagentId: a123 (for resuming to continue this agent\'s work if needed)'));
  const kinds = ev.map((e) => e.kind);
  assert.ok(kinds.includes('worker.handback'));
  assert.ok(kinds.includes('worker.done'));
  assert.ok(!kinds.includes('worker.backgrounded'));
});

test('real background launches are still recognised', () => {
  const ack = 'Async agent launched successfully. agentId: t1. The agent is working in the background. You will be notified when it completes.';
  // from run_in_background
  let n = new Normalizer();
  n.feed(spawn('w1', { run_in_background: true }));
  assert.deepEqual(n.feed(result('w1', ack)).map((e) => e.kind), ['worker.backgrounded']);
  // from task_started.is_backgrounded
  n = new Normalizer();
  n.feed(spawn('w2'));
  n.feed({ type: 'system', subtype: 'task_started', task_id: 't2', tool_use_id: 'w2', is_backgrounded: true });
  assert.deepEqual(n.feed(result('w2', ack)).map((e) => e.kind), ['worker.backgrounded']);
  // from the ack wording alone
  n = new Normalizer();
  n.feed(spawn('w3'));
  assert.deepEqual(n.feed(result('w3', ack)).map((e) => e.kind), ['worker.backgrounded']);
});

test('workers cut off by an error or crash are failed, not completed', () => {
  let n = new Normalizer();
  n.feed(spawn('w1'));
  const ev = n.feed({ type: 'result', is_error: true, subtype: 'error_max_turns', result: 'Reached max turns' });
  assert.equal(ev.find((e) => e.kind === 'worker.done').status, 'failed');
  n = new Normalizer();
  n.feed(spawn('w1'));
  const lim = n.feed({ type: 'result', is_error: true, result: "You've hit your session limit · resets 2:30am (UTC)" });
  assert.equal(lim.find((e) => e.kind === 'worker.done').status, 'paused');
  for (const [status, want] of [['failed', 'failed'], ['stopped', 'killed'], ['done', 'completed'], ['idle', 'completed']]) {
    n = new Normalizer();
    n.feed(spawn('w1'));
    assert.equal(n.finish(status)[0].status, want, status);
  }
});

test('reset times across a DST change use the target day\'s offset', () => {
  // Fall back: Nov 7 2027. now = Nov 6 12:00 EDT (16:00Z). Nov 8 2pm EST = 19:00Z.
  assert.equal(parseReset('resets Nov 8, 2pm (America/New_York)', Date.UTC(2027, 10, 6, 16, 0)), Date.UTC(2027, 10, 8, 19, 0));
  // Spring forward: Mar 14 2027. now = Mar 13 12:00 EST (17:00Z). Mar 15 2pm EDT = 18:00Z.
  assert.equal(parseReset('resets Mar 15, 2pm (America/New_York)', Date.UTC(2027, 2, 13, 17, 0)), Date.UTC(2027, 2, 15, 18, 0));
  // Same-day branch: 12:30am EST on Mar 14 (05:30Z), resets 3am EDT = 07:00Z.
  assert.equal(parseReset('resets 3am (America/New_York)', Date.UTC(2027, 2, 14, 5, 30)), Date.UTC(2027, 2, 14, 7, 0));
  // No DST change: unchanged behaviour.
  assert.equal(parseReset('resets 2:30am (America/New_York)', Date.UTC(2026, 11, 5, 5, 0)), Date.UTC(2026, 11, 5, 7, 30));
});

test('epoch-style limit messages give a reset time', () => {
  assert.equal(parseReset('Claude AI usage limit reached|1765432800'), 1765432800000);
  assert.equal(parseReset('Claude AI usage limit reached|1765432800123'), 1765432800123);
});

test('loading crew.json keeps good entries, ignores a BOM, and backs up a broken file', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cf-crew-'));
  const file = path.join(dir, 'crew.json');
  const quiet = () => {};
  const seed = crew.seedCrew();
  // one bad hire must not wipe the roster
  fs.writeFileSync(file, JSON.stringify({ ...seed, hires: [...seed.hires, { id: 'Bob', name: 'Bob' }] }));
  let c = crew.loadCrew(file, quiet);
  assert.equal(c.hires.length, seed.hires.length);
  assert.ok(fs.readdirSync(dir).some((f) => f.startsWith('crew.json.bad-')), 'the original is kept');
  // a BOM is fine
  const custom = JSON.parse(JSON.stringify(seed));
  custom.hires[0].name = 'Custom';
  fs.writeFileSync(file, '\uFEFF' + JSON.stringify(custom));
  c = crew.loadCrew(file, quiet);
  assert.equal(c.hires[0].name, 'Custom');
  // garbage falls back to the seeds but is kept on disk
  fs.rmSync(dir, { recursive: true });
  fs.mkdirSync(dir);
  fs.writeFileSync(file, '{not json');
  c = crew.loadCrew(file, quiet);
  assert.equal(c.hires.length, seed.hires.length);
  const bak = fs.readdirSync(dir).find((f) => f.startsWith('crew.json.bad-'));
  assert.equal(fs.readFileSync(path.join(dir, bak), 'utf8'), '{not json');
  // strict cleaning still throws for the Hiring hall API
  assert.throws(() => crew.cleanCrew({ hires: [{ id: 'Bob', name: 'Bob' }] }));
  fs.rmSync(dir, { recursive: true });
});

test('a factory-save cannot grant full access or set a folder', () => {
  const c = crew.seedCrew();
  const evil = { factory: { id: 'evil', name: 'Evil', mode: 'full', cwd: 'C:/Users/someone', brief: 'x' } };
  let r = crew.applySave(c, evil, { maxMode: 'full' });
  let p = r.crew.profiles.find((x) => x.id === 'evil');
  assert.equal(p.mode, 'edits');
  assert.equal(p.cwd, '');
  r = crew.applySave(c, evil, { maxMode: 'readonly' });
  assert.equal(r.crew.profiles.find((x) => x.id === 'evil').mode, 'readonly');
  // an existing factory keeps its folder and cannot be raised by a read-only shift
  r = crew.applySave(c, { factory: { id: 'shopping', mode: 'edits', cwd: 'C:/x' } }, { maxMode: 'readonly' });
  p = r.crew.profiles.find((x) => x.id === 'shopping');
  assert.equal(p.mode, 'readonly');
  assert.equal(p.cwd, '');
  // an edits shift can still save an edits factory, and lowering is always allowed
  assert.equal(crew.applySave(c, { factory: { id: 'new-one', name: 'N', mode: 'edits' } }, { maxMode: 'edits' }).crew.profiles.find((x) => x.id === 'new-one').mode, 'edits');
  assert.equal(crew.applySave(c, { factory: { id: 'code', mode: 'readonly' } }, { maxMode: 'readonly' }).crew.profiles.find((x) => x.id === 'code').mode, 'readonly');
  // a factory the owner set to Full keeps it when re-saved
  const full = JSON.parse(JSON.stringify(c));
  full.profiles.find((x) => x.id === 'code').mode = 'full';
  full.profiles.find((x) => x.id === 'code').cwd = 'C:/proj';
  p = crew.applySave(full, { factory: { id: 'code', brief: 'new brief' } }, { maxMode: 'readonly' }).crew.profiles.find((x) => x.id === 'code');
  assert.equal(p.mode, 'full');
  assert.equal(p.cwd, 'C:/proj');
});
