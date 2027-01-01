'use strict';
// A worker saved during a shift works in that same shift, and nothing that runs is cut off for it.
// Run: node --test test/hire-at-once.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { rig, job } = require('./rig');

// Stands in for Claude Code: knows only the workers its own --agents file held when it started, and does what the line says.
const FAKE = `
const fs = require('fs'), path = require('path');
const args = process.argv.slice(2), arg = (n) => (args.includes(n) ? args[args.indexOf(n) + 1] : '');
const out = (o) => process.stdout.write(JSON.stringify(o) + '\\n');
const has = (f) => fs.existsSync(path.join(__dirname, f));
const log = (o) => fs.appendFileSync(path.join(__dirname, 'calls.jsonl'), JSON.stringify({ pid: process.pid, ...o }) + '\\n');
const agents = arg('--agents') ? JSON.parse(fs.readFileSync(arg('--agents'), 'utf8')) : {};
const session = arg('--resume') || 'sess-' + process.pid;
const say = (...content) => out({ type: 'assistant', message: { id: 'm' + Math.random(), role: 'assistant', content } });
const text = (t) => say({ type: 'text', text: t });
const answer = (bad) => out({ type: 'result', subtype: 'success', is_error: !!bad, result: 'done', session_id: session, usage: {} });
const tasks = (n) => out({ type: 'system', subtype: 'background_tasks_changed', tasks: Array(n).fill({ task_id: 'b', task_type: 'local_bash' }) });
const save = (o) => text('\`\`\`factory-save\\n' + JSON.stringify({ hires: [{ id: 'scout', name: 'Scout', title: 'Finder', when: 'Finding', style: 'Look twice.', tools: 'research', color: 'blue', hat: 'cap' }], ...o }) + '\\n\`\`\`');
const hire = () => {
  if (!agents.scout) return text('Agent type scout not found');
  const id = 'use-' + process.pid;
  say({ type: 'tool_use', id, name: 'Agent', input: { subagent_type: 'scout', description: 'Find the thing', prompt: 'go' } });
  out({ type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: 'found it' }] } });
};
let buf = '', open = false;
process.stdin.on('data', (d) => {
  buf += d;
  for (let i; (i = buf.indexOf('\\n')) >= 0; buf = buf.slice(i + 1)) {
    const line = JSON.parse(buf.slice(0, i)).message.content[0].text;
    log({ text: line, resume: arg('--resume'), scout: agents.scout });
    out({ type: 'system', subtype: 'init', session_id: session, model: 'fake' });
    if (/background/.test(line)) { open = true; tasks(1); const w = setInterval(() => { if (has('bg-end')) { clearInterval(w); open = false; log({ bg: 'ended' }); tasks(0); } }, 20); }
    if (/save/.test(line)) save(/now/.test(line) ? { hireNow: true } : {});
    if (/hire/.test(line)) hire();
    if (/again/.test(line) || has('again')) save({ hireNow: true });
    answer(/fail/.test(line));
  }
});
process.stdin.on('end', () => {
  if (has('deaf')) return setInterval(() => {}, 1000);
  const leave = () => { log({ exit: open ? 'cut off' : 'clean' }); process.exit(0); };
  if (!has('late')) return leave();
  fs.rmSync(path.join(__dirname, 'late')); // a helper's report had just come in: it answers that first
  out({ type: 'system', subtype: 'init', session_id: session, model: 'fake' });
  setTimeout(() => { text('late report'); answer(); log({ late: true }); leave(); }, 900);
});
`;

async function shift(t, prompt, body = {}) {
  const r = await rig(t, [], { FACTORY_EXIT_WAIT_MS: '300' });
  r.set('fake.js', FAKE);
  const s = {
    r, row: () => job(r, 0),
    lines: () => r.calls().filter((c) => c.text),
    events: async (kind) => (await r.req('GET', `/api/jobs/${(await s.row()).id}/events`)).events.filter((e) => !kind || e.kind === kind),
    send: async (text) => r.req('POST', `/api/jobs/${(await s.row()).id}/message`, { text }),
    // the shift has answered this many lines, and waits
    answered: (n) => r.until(async () => s.lines().length === n && (await s.row()).status === 'waiting', 20000, n + ' answered lines'),
    worked: async () => (await s.events('worker.spawn')).filter((e) => e.type === 'scout').length,
  };
  await r.req('POST', '/api/jobs', { prompt, cwd: r.dir, mode: 'full', ...body });
  return s;
}
const quiet = () => new Promise((done) => setTimeout(done, 700));

test('a saved worker does a job after the next message, in the same shift, with its own tools', async (t) => {
  const s = await shift(t, 'save a scout', { profileId: 'shopping' });
  await s.answered(1);
  await quiet();
  assert.equal(s.lines().length, 1, 'no turn of its own: nobody asked for the worker yet');
  await s.send('hire it');
  await s.answered(2);
  assert.equal(await s.worked(), 1);
  const [a, b] = s.lines();
  assert.equal(b.resume, 'sess-' + a.pid, 'the same session goes on');
  assert.deepEqual(b.scout.tools, ['Read', 'Glob', 'Grep', 'WebSearch', 'WebFetch', 'TodoWrite'], 'no more tools than it was saved with, also in a shift with full access');
  assert.equal((await s.r.state()).jobs.length, 1);
  assert.equal((await s.events('job.end')).length, 0);
  assert.equal((await s.events('crew.ready'))[0].hires[0].name, 'Scout');
  await s.send('hire it');
  await s.answered(3);
  assert.equal(s.lines()[2].pid, b.pid, 'nothing new was saved: the session stays as it is');
  // Carried on later, as after a usage limit: the factory does not have the worker on its crew, the session still does.
  const { id, sessionId } = await s.row();
  await s.r.req('POST', `/api/jobs/${id}/end`);
  await s.r.until(async () => (await s.row()).status === 'done');
  await s.r.req('POST', '/api/jobs', { prompt: 'hire it', cwd: s.r.dir, mode: 'full', profileId: 'shopping', resumeSessionId: sessionId });
  await s.r.until(() => s.lines().length === 4);
  assert.ok(s.lines()[3].scout);
});

test('an order that still needs the worker goes on by itself, once', async (t) => {
  const s = await shift(t, 'save a scout for now');
  await s.r.until(() => s.lines().length === 2);
  await s.answered(2);
  await quiet();
  assert.equal(s.lines().length, 2);
  assert.match(s.lines()[1].text, /ready to hire \(subagent_type\): scout/);
  assert.equal(await s.worked(), 1);
  assert.deepEqual((await s.events('job.status')).map((e) => e.status), ['waiting'], 'it never looked finished in between');
});

test('it cannot go on and on without the owner, and not after a failed turn', async (t) => {
  const s = await shift(t, 'save now and fail');
  await s.answered(1);
  await quiet();
  assert.equal(s.lines().length, 1);
  s.r.set('again');
  await s.send('look');
  await s.answered(5); // the message and three turns of its own
  await quiet();
  assert.equal(s.lines().length, 5);
});

test('work in the background is not cut off: a message goes to it at once, the worker comes when it has ended', async (t) => {
  const s = await shift(t, 'save a scout for now, with a background command');
  await s.answered(1);
  await s.send('how is it going');
  await s.answered(2);
  await quiet();
  assert.equal(s.lines()[1].pid, s.lines()[0].pid);
  assert.equal(s.lines().length, 2);
  s.r.set('bg-end');
  await s.answered(3);
  assert.equal(await s.worked(), 1);
  const all = s.r.calls().filter((c) => c.bg || c.exit).map((c) => c.bg || c.exit);
  assert.deepEqual(all, ['ended', 'clean']);
});

test('a report that had just come in is answered first, and messages sent meanwhile all arrive in order', async (t) => {
  const s = await shift(t, 'save a scout');
  await s.answered(1);
  s.r.set('late');
  await s.send('one: hire it');
  await s.send('two');
  const id = (await s.row()).id;
  await s.r.req('POST', `/api/jobs/${id}/end`); // clocked out: what was sent is still answered
  await s.r.until(async () => (await s.row()).status === 'done', 20000);
  const calls = s.r.calls();
  assert.deepEqual(calls.map((c) => c.text || (c.late ? 'late' : c.exit)), ['save a scout', 'late', 'clean', 'one: hire it', 'two', 'clean']);
  assert.equal(await s.worked(), 1);
  assert.equal((await s.events('job.result')).length, 4);
});

test('an old process that has nothing to do and does not go does not hold the message up', async (t) => {
  const s = await shift(t, 'save a scout');
  await s.answered(1);
  s.r.set('deaf');
  await s.send('hire it');
  await s.answered(2);
  s.r.unset('deaf');
  assert.equal(await s.worked(), 1);
});

test('stopped while the session is opened again, it stays stopped', async (t) => {
  const s = await shift(t, 'save a scout');
  await s.answered(1);
  s.r.set('late');
  await s.send('hire it');
  await s.r.req('POST', `/api/jobs/${(await s.row()).id}/stop`);
  await s.r.until(async () => (await s.row()).status === 'stopped', 20000);
  await quiet();
  assert.equal(s.lines().length, 1);
});

test('the page shows the new worker in its own look, and the dossier by its name', () => {
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8').replace(/\r\n/g, '\n');
  const line = app.match(/case 'crew\.ready': (tr\.[^\n]*?) break;/)[1];
  const tr = { crewSnap: [{ id: 'scout', name: 'Old' }, { id: 'b', name: 'B' }] }, ev = { kind: 'crew.ready', hires: [{ id: 'scout', name: 'Scout' }] };
  new Function('tr', 'ev', line)(tr, ev);
  assert.deepEqual(tr.crewSnap.map((c) => c.name), ['B', 'Scout']);
  assert.ok(require('../server/export').KINDS.includes('crew.ready'));
});
