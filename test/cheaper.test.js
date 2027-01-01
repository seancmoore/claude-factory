'use strict';
// What a shift gets to keep it cheap, by default and as set: effort, workers at once, a cost limit, the workers' cache and the
// Lookout. A real server with a stand-in for Claude Code (rig.js) that writes down its arguments and environment.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { rig, job } = require('./rig');
const C = require('../server/crew.js');
const G = require('../server/guard.js');
const U = require('../server/usage.js');

const SONNET = 'claude-sonnet-5-6', OPUS = 'claude-opus-5-6';
const after = (c, flag) => (c.args.includes(flag) ? c.args[c.args.indexOf(flag) + 1] : undefined);
const sub = (c, k) => c.env['CLAUDE_CODE_SUBAGENT_' + k] || '';
const cap = (c) => c.env.CLAUDE_CODE_MAX_CONCURRENT_SUBAGENTS || '';
async function shift(r, body = {}) {
  const n = r.calls().length;
  const { job: j } = await r.req('POST', '/api/jobs', { prompt: 'hi', cwd: r.dir, ...body });
  await r.until(() => r.calls().length > n);
  const c = r.calls()[n];
  await r.until(async () => (await r.state()).jobs.find((x) => x.id === j.id).status !== 'running');
  await r.req('POST', `/api/jobs/${j.id}/stop`);
  return { ...c, id: j.id, agents: JSON.parse(fs.readFileSync(after(c, '--agents'), 'utf8')), foreman: after(c, '--append-system-prompt-file') ? fs.readFileSync(after(c, '--append-system-prompt-file'), 'utf8') : '' };
}
const set = async (r, body) => (await r.req('PUT', '/api/settings', body)).settings;

test('effort, workers at once and the cache: the defaults, other choices, and off', async (t) => {
  const r = await rig(t);
  const s = (await r.state()).settings;
  assert.deepEqual([s.effort, s.maxWorkers, s.workerCache, s.lightModel, s.guard.maxCostUsd], ['medium', 3, '5m', SONNET, 25]);
  let c = await shift(r);
  assert.deepEqual([after(c, '--effort'), sub(c, 'EFFORT'), cap(c), sub(c, 'PROMPT_CACHE_TTL')], ['medium', 'medium', '3', '5m']);
  assert.match(c.foreman, /up to 3 workers at once.*about 3 workers in all besides the front desk/);
  assert.equal(c.agents['code-reviewer'].effort, 'high');
  assert.equal(c.agents['test-writer'].effort, undefined);
  c = await shift(r, { maxWorkers: 0 });
  assert.equal(cap(c), '', 'no cap asked for on the page is no cap');
  assert.match(c.foreman, /as many workers as/);

  assert.equal((await set(r, { effort: 'xhigh', maxWorkers: 5, workerCache: '1h' })).effort, 'xhigh');
  c = await shift(r);
  assert.deepEqual([after(c, '--effort'), sub(c, 'EFFORT'), cap(c), sub(c, 'PROMPT_CACHE_TTL')], ['xhigh', 'xhigh', '5', '1h']);
  const odd = await set(r, { effort: 'turbo', maxWorkers: -2, workerCache: '2d' });
  assert.deepEqual([odd.effort, odd.maxWorkers, odd.workerCache], ['', 0, '5m']);
  c = await shift(r);
  assert.deepEqual([after(c, '--effort'), sub(c, 'EFFORT'), cap(c)], [undefined, '', '']);
});

test('what the owner has in the environment wins', async (t) => {
  const r = await rig(t, [], { CLAUDE_CODE_SUBAGENT_EFFORT: 'low', CLAUDE_CODE_MAX_CONCURRENT_SUBAGENTS: '9', CLAUDE_CODE_SUBAGENT_PROMPT_CACHE_TTL: '1h' });
  const c = await shift(r);
  assert.deepEqual([sub(c, 'EFFORT'), cap(c), sub(c, 'PROMPT_CACHE_TTL')], ['low', '9', '1h']);
});

test('a reviewer thinks hard until its row says otherwise', () => {
  const one = (h) => C.cleanCrew({ hires: [{ name: 'X', ...h }] }).hires[0].effort;
  assert.equal(one({ id: 'pr-reviewer' }), 'high');
  assert.equal(one({ id: 'pr-reviewer', effort: '' }), '', 'a later choice sticks');
  assert.equal(one({ id: 'painter' }), '');
  assert.equal(one({ id: 'painter', effort: 'max' }), 'max');
  assert.equal(C.applySave(C.seedCrew(), { hires: [{ id: 'code-reviewer', title: 'New title', tools: 'read' }] }).crew.hires.find((h) => h.id === 'code-reviewer').effort, 'high');
});

test('the Lookout: a cheaper model for simple jobs, the crew model for everybody else', async (t) => {
  const r = await rig(t);
  let c = await shift(r, { mode: 'full' });
  assert.deepEqual([c.agents.lookout.model, c.agents.lookout.effort, c.agents.lookout.tools.includes('Bash')], [SONNET, 'medium', true]);
  assert.match(c.foreman, /subagent_type "lookout"/);
  assert.deepEqual([sub(c, 'MODEL'), sub(c, 'MODEL_FORCE')], ['', '']);
  c = await shift(r, { profileId: 'shopping' });
  assert.ok(c.agents.lookout && !c.agents.lookout.tools.includes('Bash'), 'in every factory, with no shell in Read only');
  assert.equal((await shift(r, { delegate: false })).agents.lookout, undefined, 'without a Foreman nobody sends it');
  assert.equal((await shift(r, { model: 'haiku' })).agents.lookout, undefined, 'it would be the dearer one');

  fs.mkdirSync(path.join(r.dir, 'claude-home'), { recursive: true });
  fs.writeFileSync(path.join(r.dir, 'claude-home', 'settings.json'), '{"model":"haiku"}');
  assert.equal((await shift(r)).agents.lookout, undefined, 'nor where Default is Haiku');
  fs.rmSync(path.join(r.dir, 'claude-home', 'settings.json'));

  await set(r, { crewModel: OPUS });
  c = await shift(r);
  assert.match(c.foreman, /Never pass a model on a hire/);
  assert.deepEqual([after(c, '--model'), sub(c, 'MODEL'), sub(c, 'MODEL_FORCE')], [OPUS, OPUS, '']);
  for (const [id, a] of Object.entries(c.agents)) assert.equal(a.model, id === 'lookout' ? SONNET : OPUS, id);
  await set(r, { crewModel: SONNET });
  assert.equal(sub(await shift(r), 'MODEL_FORCE'), '1', 'one model for both: as before');
  await set(r, { crewModel: OPUS, lightModel: '' });
  c = await shift(r);
  assert.deepEqual([c.agents.lookout, sub(c, 'MODEL_FORCE'), c.agents['deal-hunter'].model], [undefined, '1', 'haiku']);
  assert.doesNotMatch(c.foreman, /lookout/i);
  assert.throws(() => C.cleanCrew({ hires: [{ id: 'lookout', name: 'Mine' }] }), /reserved for the built-in Lookout/);
});

test('a FORCE the server was started with does not put the Lookout on another model', async (t) => {
  const r = await rig(t, [], { CLAUDE_CODE_SUBAGENT_MODEL: OPUS, CLAUDE_CODE_SUBAGENT_MODEL_FORCE: '1' });
  let c = await shift(r);
  assert.deepEqual([c.agents.lookout.model, sub(c, 'MODEL_FORCE')], [SONNET, '']);
  await set(r, { crewModel: OPUS });
  c = await shift(r);
  assert.deepEqual([c.agents.lookout.model, sub(c, 'MODEL'), sub(c, 'MODEL_FORCE')], [SONNET, OPUS, '']);
  await set(r, { crewModel: '', lightModel: '' });
  assert.equal(sub(await shift(r), 'MODEL_FORCE'), '1', 'with no Lookout it is the owner\'s to decide');
});

test('the cost limit comes on once, and only where no limit was set', async (t) => {
  const r = await rig(t);
  const file = path.join(r.dir, 'data', 'config.json');
  const restart = async (config) => { await r.kill(); if (config) fs.writeFileSync(file, JSON.stringify(config)); await r.boot(); return (await r.state()).settings.guard; };
  const off = { maxCostUsd: 0, maxTokens: 0, maxMinutes: 0 };
  assert.deepEqual(await restart({ guard: off, maxWorkers: null }), { ...off, maxCostUsd: 25 });
  await r.until(() => r.saved('config.json').guardSeen === true, 20000, 'the flag is saved at once, with nothing else changed');
  assert.equal((await r.state()).settings.maxWorkers, 3, 'no number is the default, not "no cap"');
  assert.deepEqual((await set(r, { guard: off })).guard, off);
  await r.until(() => r.saved('config.json').guard?.maxCostUsd === 0 && r.saved('config.json').guardSeen);
  assert.deepEqual(await restart(), off, 'switched off, it stays off');
  assert.deepEqual(await restart({ guard: { ...off, maxMinutes: 30 } }), { ...off, maxMinutes: 30 });
});

test('a round stopped by the limit is followed by the next one', async (t) => {
  const r = await rig(t);
  r.set('cost', 26);
  const { order } = await r.req('POST', '/api/standing', r.order);
  await r.until(async () => (await job(r, 0))?.status === 'stopped');
  assert.equal(cap(r.calls()[0]), '3', 'an order with no number of its own has the default');
  await r.until(() => r.calls().length >= 2);
  const s = await r.state();
  assert.equal(s.standing.find((o) => o.id === order.id).on, true);
  const { events } = await r.req('GET', `/api/jobs/${(await job(r, 0)).id}/events`);
  assert.ok(events.some((e) => /^Stopped by its limit: \$26\.00 of \$25\.00\. The next round starts by itself\./.test(e.text)));
});

test('a shift that continues a session is not charged for what the session had cost before', async (t) => {
  const r = await rig(t);
  r.set('cost', 300);
  const c = await shift(r, { resumeSessionId: 'an-old-session' });
  const { events } = await r.req('GET', `/api/jobs/${c.id}/events`);
  assert.equal(events.find((e) => e.kind === 'job.result').costBefore, 300);
  assert.ok(!events.some((e) => e.kind === 'job.guard'));

  const tally = G.createTally();
  for (const costUsd of [303, 310]) G.addEvent(tally, { kind: 'job.result', costUsd, costBefore: 300 });
  assert.equal(G.costOf(tally), 10);
  const u = U.load(null);
  U.book(u, '1', 's', 20, 1000); U.close(u, '1', 's', { clean: true }, 1000);
  assert.deepEqual([U.before(u, 's', 24), U.before(u, 's', 3), U.before(u, 'other', 9)], [20, 0, null]);
});

test('the launch slider: the factory\'s own number, else the one from Settings, and no number from before', () => {
  const app = fs.readFileSync(path.join(__dirname, '../public/app.js'), 'utf8').replace(/\r\n/g, '\n');
  const code = ['const crewLabel = .*', 'const crewSlider = .*', 'const ownCap = .*', 'function crewDefault[^]*?\\n}'].map((re) => app.match(new RegExp(re))[0]).join('\n');
  const kept = { workers: 6, crewMax: 9 }, opt = { workers: {}, profile: { value: 'auto' } };
  const S = { settings: { maxWorkers: 3 }, crew: { profiles: [{ id: 'big', maxWorkers: 12 }, { id: 'plain', maxWorkers: 0 }] } };
  const at = (id, n = 3) => { opt.profile.value = id; S.settings.maxWorkers = n; crewDefault(); return opt.workers.value; };
  const crewDefault = new Function('opt', 'S', 'store', '$', code + '\nreturn crewDefault;')(opt, S, { set: (k, v) => { kept[k] = v; } }, () => ({}));
  assert.deepEqual([at('auto'), at('plain', 5), at('big', 5), at('auto', 0)], [3, 5, 12, 33]);
  assert.equal(kept.crewMax, null, 'a number picked by hand gives way');
  assert.doesNotMatch(app, /store\.[gs]et\('workers'/);
});
