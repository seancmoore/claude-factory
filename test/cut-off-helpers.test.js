'use strict';
// Helpers the usage limit or the network stopped: interrupted, not failed, and remembered until the Foreman has been told.
// The server's side of it (the plan, a restart, the message) is in overnight.test.js.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { Normalizer } = require('../server/normalize');

const LIMIT = "You've hit your 5-hour limit · resets 5:50pm (UTC)";
const agent = (id, description, over = {}) => ({ type: 'assistant', message: { content: [{ type: 'tool_use', id, name: 'Agent', input: { description, subagent_type: 'doc-writer', prompt: 'x', ...over } }] } });
const started = (id, over = {}) => ({ type: 'system', subtype: 'task_started', task_type: 'local_agent', task_id: 't-' + id, tool_use_id: id, subagent_type: 'doc-writer', ...over });
const ended = (id, error, over = {}) => ({ type: 'system', subtype: 'task_notification', task_id: 't-' + id, tool_use_id: id, status: 'failed', summary: `Agent "Job ${id}" failed: Agent terminated early due to an API error: ${error}`, ...over });
const result = (over = {}) => ({ type: 'result', subtype: 'success', is_error: false, result: 'ok', session_id: 's', ...over });
const hired = (...ids) => { const n = new Normalizer(); for (const id of ids) { n.feed(agent(id, 'Job ' + id, { run_in_background: true })); n.feed(started(id, { is_backgrounded: true })); } return n; };
const how = (events) => events.filter((e) => e.kind === 'worker.done').map((e) => e.status);
const jobs = (n, open) => n.unfinished(open).map((h) => h.job);

test('a helper stopped by the limit or the network is paused, one that failed at its work is failed', () => {
  for (const error of [LIMIT, 'Connection error.', 'Overloaded (error type overloaded_error, HTTP 529)']) {
    const n = hired('a');
    const end = n.feed(ended('a', error));
    assert.deepEqual([how(end), end[0].summary, end[0].reason], [['paused'], '', `API error: ${error}`], error);
    assert.deepEqual(n.unfinished(), [{ id: 't-a', type: 'doc-writer', job: 'Job a' }], error);
  }
  const n = hired('a', 'b');
  assert.deepEqual(how(n.feed(ended('a', 'Prompt is too long'))), ['failed']);
  assert.deepEqual(how(n.feed(ended('b', '', { summary: 'Agent "Fix the usage limit banner" failed: Prompt is too long' }))), ['failed'], 'its job title is no error');
  assert.deepEqual(how(hired('c').feed(ended('c', '', { summary: 'The test service refused: ECONNREFUSED, request timed out' }))), ['failed'], 'nor is what it says about its work');
  assert.deepEqual(n.unfinished(), []);
});

test('a foreground helper is handed back like a success: the first line tells', () => {
  const back = (text) => {
    const n = new Normalizer();
    n.feed(agent('a', 'Job a'));
    return how(n.feed({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'a', content: [{ type: 'text', text }] }] } }))[0];
  };
  assert.equal(back(`  Agent terminated early due to an API error: ${LIMIT} (error type rate_limit)\n  \n  Everything below is PARTIAL output`), 'paused');
  assert.equal(back(`The log says:\nAgent terminated early due to an API error: ${LIMIT}`), 'completed', 'a report about one is a report');
});

test('a turn or a session that ends on the network pauses the helpers it takes along', () => {
  let n = new Normalizer();
  n.feed(agent('a', 'Job a'));
  assert.deepEqual(how(n.feed(result({ is_error: true, result: 'API Error: Connection error.' }))), ['paused']);
  n = new Normalizer();
  n.feed(agent('a', 'Job a'));
  assert.deepEqual(how(n.feed(result({ is_error: true, result: '' }), 'connect ECONNREFUSED')), ['paused'], 'the reason was on stderr');
  assert.deepEqual(how(hired('a').finish('done', true)), ['paused'], 'closed while it waits: not a report');
  assert.deepEqual(how(hired('a').finish('stopped', true)), ['killed'], 'the owner stopped it');
});

test('who is on the list: not the finished, not the woken, not a helper whose own boss is on it', () => {
  const n = hired('a', 'b', 'c');
  n.feed(started('d', { parent_task_id: 't-a' }));
  n.feed(ended('a', LIMIT));
  n.feed(ended('b', '', { status: 'completed', summary: 'done' }));
  assert.deepEqual(jobs(n), ['Job a', 'Job c'], 'c is still at work and would go down with the session');
  assert.deepEqual(jobs(n, false), ['Job a'], 'in a session that stays open it goes on');
  n.feed(started('a', { tool_use_id: 'send-1' }));
  assert.deepEqual(jobs(n, false), []);
});

test('a helper hired by another helper, cut off while that one was at work, is never on the list', () => {
  for (const boss of ['at work', 'finished']) {
    const n = hired('a');
    n.feed(started('d', { parent_task_id: 't-a', is_backgrounded: true }));
    n.feed(ended('d', LIMIT));
    if (boss === 'finished') n.feed(ended('a', '', { status: 'completed', summary: 'done' }));
    assert.deepEqual(jobs(n, false), [], boss);
  }
});

test('a background helper whose boss had finished before it was cut off is on the list', () => {
  const nested = (boss) => {
    const n = hired('a');
    n.feed(started('d', { parent_task_id: 't-a', is_backgrounded: true, description: 'Job d' }));
    n.feed(ended('a', LIMIT, boss));
    return n;
  };
  const finished = { status: 'completed', summary: 'done' };
  let n = nested(finished);
  assert.deepEqual([jobs(n), jobs(n, false)], [['Job d'], []], 'still at work: only if the session closes on it');
  n.feed(ended('d', LIMIT));
  assert.deepEqual(jobs(n, false), ['Job d']);
  n.settle(); n.settle();
  assert.deepEqual(jobs(n), [], 'cleared like any other');
  n = nested(finished);
  n.finish('done', true);
  assert.deepEqual(jobs(n), ['Job d'], 'the session closed on it');
  n = nested({});
  n.feed(ended('d', LIMIT));
  assert.deepEqual(jobs(n), ['Job a'], 'its boss was cut off too, and is continued');
});

test('why a helper was cut off: a warning in Problems, never a failed worker, and a line in the inbox if the shift went on', async () => {
  const page = (f) => import('data:text/javascript;base64,' + fs.readFileSync(path.join(__dirname, '../public', f)).toString('base64'));
  const [{ collectProblems }, { classify }] = [await page('problems-data.js'), await page('attention-rules.js')];
  const n = new Normalizer();
  n.feed(agent('a', 'Job a'));
  const back = n.feed({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'a', is_error: true, content: 'Agent terminated early due to an API error: Connection error.' }] } });
  for (const events of [hired('a').feed(ended('a', 'Connection error.')), back]) {
    const { items } = collectProblems(events);
    assert.deepEqual(items.map((x) => [x.severity, x.title, x.detail, x.count]), [['warn', 'Worker interrupted', 'API error: Connection error.', 1]]);
    assert.match(items[0].hint, /continue it/);
  }
  const it = classify({ kind: 'worker.cut', workerId: 'a', reason: 'API error: Connection error.' }, { title: 'x' });
  assert.deepEqual([it.level, it.title, it.body], ['warn', 'A worker was interrupted', 'API error: Connection error.']);
});

test('the strip and the folded rail give it the grey of the crew panel, not the red of a failure', () => {
  const read = (f) => fs.readFileSync(path.join(__dirname, '../public', f), 'utf8');
  const segOf = new Function(`${read('app.js').match(/const BAD_ST = [\s\S]*?const segOf = .*\n/)[0]} return segOf;`)();
  assert.deepEqual(['paused', 'failed', 'working', 'completed'].map((status) => segOf({ status })), ['cut', 'bad', 'run', 'ok']);
  for (const mark of ['.lc-strip i.cut', '.rail .w.cut::after']) assert.ok(read('world.css').includes(`${mark} { background: var(--faint); }`), mark);
});

test('a helper cut off during a turn outlives the end of that turn, and no more', () => {
  const n = hired('a');
  n.feed(ended('a', LIMIT));
  n.settle();
  assert.deepEqual(jobs(n), ['Job a']);
  n.settle();
  assert.deepEqual(jobs(n), []);
});

test('the crew panel says interrupted, and never counts it as failed or done', async () => {
  const APP = fs.readFileSync(path.join(__dirname, '../public/app.js'), 'utf8').replace(/\r\n/g, '\n');
  const body = APP.slice(APP.indexOf("case 'worker.done': {\n      const w = S.workers")).match(/^[\s\S]*?\n {6}break;\n {4}\}/)[0];
  const w = { id: 'a', name: 'Moss', tools: [] }, said = [];
  const say = (...a) => { said.push(a.join(' ')); };
  new Function('S', 'ev', 'performance', 'logEntry', 'ticker', 'cue', 'avatarHtml', 'esc', 'clip', 'plainText', 'icon', 'selectWorker', `switch ('worker.done') { ${body} }`)(
    { workers: new Map([['a', w]]) }, { workerId: 'a', status: 'paused', t: 1 }, performance, say, say, () => {}, () => '', String, String, String, String, () => {});
  assert.equal(w.activity, 'Ended: interrupted');
  assert.match(said.join('\n'), /Moss stopped \(interrupted\)[\s\S]*Moss interrupted/);
  const word = new Function(`${APP.match(/function statusWord[\s\S]*?\n}\n/)[0]} return statusWord;`)();
  assert.deepEqual(word(w.status), { cls: 'stopped', word: 'interrupted' });
  assert.ok(new Function(`${APP.match(/const BAD_ST = .*\n/)[0]} return BAD_ST;`)().has('paused'), 'no green mark');
  const sim = await import('data:text/javascript;base64,' + fs.readFileSync(path.join(__dirname, '../public/sim.js')).toString('base64'));
  assert.equal(sim.crewPhase(w.status), 'stopped');
});
