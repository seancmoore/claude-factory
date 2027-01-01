'use strict';
// What a shift gets to keep it cheap, by default and as set: effort, workers at once, a cost limit, the workers' cache, and
// a model and an effort for every hire. A real server with a stand-in for Claude Code (rig.js) that writes down its arguments and environment.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { rig, job } = require('./rig');
const C = require('../server/crew.js');
const G = require('../server/guard.js');
const U = require('../server/usage.js');

const OPUS = 'claude-opus-5-6';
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
  assert.deepEqual([s.effort, s.maxWorkers, s.workerCache, s.lightModel, s.guard.maxCostUsd], ['medium', 0, '5m', undefined, 0]);
  let c = await shift(r);
  assert.deepEqual([after(c, '--effort'), sub(c, 'EFFORT'), cap(c), sub(c, 'PROMPT_CACHE_TTL')], ['medium', 'medium', '', '5m']);
  assert.match(c.foreman, /as many workers as the job really needs, each with one clear job\. /);
  assert.equal(c.agents['code-reviewer'].effort, 'high');
  assert.equal(c.agents['test-writer'].effort, undefined);

  assert.equal((await set(r, { effort: 'xhigh', maxWorkers: 5, workerCache: '1h' })).effort, 'xhigh');
  c = await shift(r);
  assert.deepEqual([after(c, '--effort'), sub(c, 'EFFORT'), cap(c), sub(c, 'PROMPT_CACHE_TTL')], ['xhigh', 'xhigh', '5', '1h']);
  assert.match(c.foreman, /but at most 5 at once/);
  assert.equal(cap(await shift(r, { maxWorkers: 0 })), '', 'no cap asked for on the page is no cap');
  const odd = await set(r, { effort: 'turbo', maxWorkers: -2, workerCache: '2d' });
  assert.deepEqual([odd.effort, odd.maxWorkers, odd.workerCache], ['', 0, '5m']);
  c = await shift(r);
  assert.deepEqual([after(c, '--effort'), sub(c, 'EFFORT'), cap(c)], [undefined, '', '']);
});

test('what the owner has in the environment wins', async (t) => {
  const r = await rig(t, [], { CLAUDECODE: '', CLAUDE_CODE_SUBAGENT_EFFORT: 'low', CLAUDE_CODE_MAX_CONCURRENT_SUBAGENTS: '9', CLAUDE_CODE_SUBAGENT_PROMPT_CACHE_TTL: '1h' });
  const c = await shift(r);
  assert.deepEqual([sub(c, 'EFFORT'), cap(c), sub(c, 'PROMPT_CACHE_TTL')], ['low', '9', '1h']);
});

test('a server started from inside a shift does not pass on the cap and effort of that shift', async (t) => {
  const r = await rig(t, [], { CLAUDECODE: '1', CLAUDE_CODE_SUBAGENT_EFFORT: 'max', CLAUDE_CODE_MAX_CONCURRENT_SUBAGENTS: '3' });
  const got = async () => { const c = await shift(r); return [sub(c, 'EFFORT'), cap(c)]; };
  assert.deepEqual(await got(), ['medium', '']);
  await set(r, { maxWorkers: 8, effort: 'low' });
  assert.deepEqual(await got(), ['low', '8']);
});

test('a reviewer thinks hard until its row says otherwise', () => {
  const one = (h) => C.cleanCrew({ hires: [{ name: 'X', ...h }] }).hires[0].effort;
  assert.equal(one({ id: 'pr-reviewer' }), 'high');
  assert.equal(one({ id: 'pr-reviewer', effort: '' }), '', 'a later choice sticks');
  assert.equal(one({ id: 'painter' }), '');
  assert.equal(one({ id: 'painter', effort: 'max' }), 'max');
  assert.equal(C.applySave(C.seedCrew(), { hires: [{ id: 'code-reviewer', title: 'New title', tools: 'read' }] }).crew.hires.find((h) => h.id === 'code-reviewer').effort, 'high');
});

test('the Foreman picks model and effort for every hire, and leaves alone what the owner has set', async (t) => {
  // As in a server started from inside a shift: none of it may overrule the Foreman.
  const r = await rig(t, [], { CLAUDE_CODE_SUBAGENT_MODEL: OPUS, CLAUDE_CODE_SUBAGENT_MODEL_FORCE: '1', CLAUDE_CODE_EFFORT_LEVEL: 'max' });
  const env = (c) => [sub(c, 'MODEL'), sub(c, 'MODEL_FORCE'), c.env.CLAUDE_CODE_EFFORT_LEVEL || ''];
  const { crew } = await r.state();
  crew.hires.find((h) => h.id === 'fit-checker').model = 'haiku';
  await r.req('PUT', '/api/crew', { crew });
  let c = await shift(r);
  assert.match(c.foreman, /owner explicitly asks you to pass both `model` and `effort` on every Agent call/);
  assert.match(c.foreman, /- sonnet, low: finding files.*\n- sonnet, medium: .*\n- opus, medium: .*\n- opus, high: code and pull request review/);
  assert.match(c.foreman, /- deal-hunter: Dash, Deal hunter\n- fit-checker: Taylor, Size and fit expert \(set by the owner: model haiku\)\n/);
  assert.match(c.foreman, /- code-reviewer: Rex, Code reviewer \(set by the owner: effort high\)\n/);
  assert.match(c.foreman, /- test-writer: Tess, Test writer\n/);
  assert.deepEqual(env(c), ['', '', '']);
  assert.deepEqual([c.agents.secretary.model, c.agents.secretary.effort], ['sonnet', 'medium']);

  c = await shift(r, { model: 'haiku' }); // nobody dearer than the Foreman
  assert.match(c.foreman, /- haiku, low: finding[^]*\n- haiku, high: code and/);
  assert.doesNotMatch(c.foreman, /- (sonnet|opus), /);
  assert.equal(c.agents.secretary.model, 'haiku');

  await set(r, { crewModel: OPUS });
  c = await shift(r);
  assert.deepEqual([after(c, '--model'), ...env(c)], [OPUS, OPUS, '1', '']);
  assert.match(c.foreman, /pass `effort` on every Agent call.*Never pass `model`[^]*\n- low: finding files[^]*\n- high: code and/);
  assert.doesNotMatch(c.foreman, /pass both|- (sonnet|opus), |model haiku/);
});

test('the limits one version set by itself go once, what the owner chose stays', async (t) => {
  const r = await rig(t);
  const file = path.join(r.dir, 'data', 'config.json');
  const restart = async (config) => { await r.kill(); if (config) fs.writeFileSync(file, JSON.stringify(config)); await r.boot(); const s = (await r.state()).settings; return [s.maxWorkers, s.guard.maxCostUsd, s.guard.maxMinutes, s.effort]; };
  const old = { guardSeen: true, lightModel: 'claude-sonnet-5-6', effort: 'high' };
  assert.deepEqual(await restart({ ...old, maxWorkers: 5, guard: { maxCostUsd: 40, maxMinutes: 30 } }), [5, 40, 30, 'high']);
  assert.deepEqual(await restart({ ...old, maxWorkers: 3, guard: { maxCostUsd: 25, maxMinutes: 30 } }), [0, 0, 30, 'high']);
  await set(r, { maxWorkers: 3, guard: { maxCostUsd: 25 } });
  await r.until(() => { const c = r.saved('config.json'); return c.maxWorkers === 3 && !('guardSeen' in c) && !('lightModel' in c); });
  assert.deepEqual((await restart()).slice(0, 2), [3, 25], 'chosen now, they stay');
});

test('a round stopped by the limit is followed by the next one', async (t) => {
  const r = await rig(t);
  r.set('cost', 26);
  await set(r, { maxWorkers: 3, guard: { maxCostUsd: 25 } });
  const { order } = await r.req('POST', '/api/standing', r.order);
  await r.until(async () => (await job(r, 0))?.status === 'stopped');
  assert.equal(cap(r.calls()[0]), '3', 'an order with no number of its own has the one from Settings');
  await r.until(() => r.calls().length >= 2);
  const s = await r.state();
  assert.equal(s.standing.find((o) => o.id === order.id).on, true);
  const { events } = await r.req('GET', `/api/jobs/${(await job(r, 0)).id}/events`);
  assert.ok(events.some((e) => /^Stopped by its limit: \$26\.00 of \$25\.00\. The next round starts by itself\./.test(e.text)));
});

test('a shift that continues a session is not charged for what the session had cost before', async (t) => {
  const r = await rig(t);
  await set(r, { guard: { maxCostUsd: 25 } });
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
  const code = ['const crewLabel = .*', 'const crewSlider = .*', 'const ownCap = .*', 'function crewDefault[^]*?\\n}', 'function showCap.*', 'function useSettings[^]*?\\n}'].map((re) => app.match(new RegExp(re))[0]).join('\n');
  const kept = { workers: 6, crewMax: 3, crewCap: 9 }, opt = { workers: {}, profile: { value: 'auto', options: [] }, mode: { options: [] }, model: { options: [] } };
  const S = { settings: { maxWorkers: 0 }, crew: { profiles: [{ id: 'big', maxWorkers: 12 }, { id: 'plain', maxWorkers: 0 }] } };
  const at = (id, n = 0) => { opt.profile.value = id; S.settings.maxWorkers = n; crewDefault(); return opt.workers.value; };
  const [crewDefault, useSettings] = new Function('opt', 'S', 'store', '$', code + '\nreturn [crewDefault, useSettings];')(opt, S, { set: (k, v) => { kept[k] = v; } }, () => ({}));
  assert.deepEqual([at('auto'), at('plain', 5), at('big', 5), at('auto', 3)], [33, 5, 12, 3]);
  assert.equal(kept.crewCap, null, 'a number picked by hand gives way');
  kept.crewCap = 9;
  useSettings({ maxWorkers: 3 });
  assert.deepEqual([opt.workers.value, kept.crewCap], [3, 9], 'Run again: its cap is for that order only');
  assert.doesNotMatch(app, /store\.[gs]et\('(workers|crewMax)'/);
});
