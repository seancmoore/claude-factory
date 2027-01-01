'use strict';
// A worker saved during a shift works in that same shift, and nothing that runs is cut off for it.
// Run: node --test test/hire-at-once.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { rig, job } = require('./rig');
const usage = require('../server/usage');

// Stands in for Claude Code: knows only the workers its own --agents file held when it started, and does what the line says.
const FAKE = `
const fs = require('fs'), path = require('path');
const args = process.argv.slice(2), arg = (n) => (args.includes(n) ? args[args.indexOf(n) + 1] : '');
const out = (o) => process.stdout.write(JSON.stringify(o) + '\\n');
const has = (f) => fs.existsSync(path.join(__dirname, f));
const log = (o) => fs.appendFileSync(path.join(__dirname, 'calls.jsonl'), JSON.stringify({ pid: process.pid, ...o }) + '\\n');
const agents = arg('--agents') ? JSON.parse(fs.readFileSync(arg('--agents'), 'utf8')) : {};
const session = arg('--resume') || 'sess-' + process.pid;
if (has('noboot') && arg('--resume')) process.exit(1);
const num = (f) => (has(f) ? Number(fs.readFileSync(path.join(__dirname, f), 'utf8')) : 0);
let cost = num('cost-' + session); // like the real one: the count is saved only when it ends by itself
const say = (...content) => out({ type: 'assistant', message: { id: 'm' + Math.random(), role: 'assistant', content } });
const text = (t) => say({ type: 'text', text: t });
const answer = (bad) => {
  out({ total_cost_usd: cost += num('price'), type: 'result', subtype: 'success', is_error: !!bad, result: 'done', session_id: session, usage: {} });
  if (has('eager')) keep(); // as if it had been saved while it was ended: a kill on Windows leaves no time for that
};
const limit = () => out({ type: 'result', subtype: 'success', is_error: true, result: "You've hit your 5-hour limit · resets in 2h", session_id: session, usage: {} });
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
    const said = JSON.parse(buf.slice(0, i));
    if (said.type === 'control_request') { // an older version does not know the question
      out({ type: 'control_response', response: has('older') ? { subtype: 'error', error: 'Unsupported control request subtype' } : { subtype: 'success', response: { text: 'Estimated cost:        $' + cost.toFixed(2) + '\\nTotal duration (API):  0s' } } });
      continue;
    }
    const line = said.message.content[0].text.split('\\n')[0];
    log({ text: line, resume: arg('--resume'), scout: agents.scout });
    out({ type: 'system', subtype: 'init', session_id: session, model: 'fake' });
    if (/background/.test(line)) { open = true; tasks(1); const w = setInterval(() => { if (has('bg-end')) { clearInterval(w); open = false; log({ bg: 'ended' }); tasks(0); } }, 20); }
    if (/save/.test(line)) save(/now/.test(line) ? { hireNow: true } : {});
    if (/hire/.test(line)) hire();
    if (/again/.test(line) || has('again')) save({ hireNow: true });
    if (has('limit') && /^Your usage limit has reset/.test(line)) { limit(); continue; }
    if (!/silent/.test(line)) answer(/fail/.test(line));
  }
});
const keep = () => has('forgets') || fs.writeFileSync(path.join(__dirname, 'cost-' + session), String(cost));
if (has('saves')) process.on('SIGTERM', () => { if (has('saves')) keep(); process.exit(143); });
process.stdin.on('end', () => {
  if (has('saves') && process.platform === 'win32') keep(); // a kill there leaves no time for it
  if (has('deaf')) return setInterval(() => {}, 1000);
  const leave = () => { keep(); log({ exit: open ? 'cut off' : 'clean' }); process.exit(0); };
  if (has('holder')) require('child_process').spawn(process.execPath, ['-e', 'setTimeout(() => {}, 8000)'], { cwd: require('os').tmpdir(), stdio: ['ignore', 'inherit', 'ignore'], detached: true, windowsHide: true }).unref();
  if (!has('late')) return leave();
  const how = fs.readFileSync(path.join(__dirname, 'late'), 'utf8');
  fs.rmSync(path.join(__dirname, 'late')); // a helper's report had just come in: it answers that first
  out({ type: 'system', subtype: 'init', session_id: session, model: 'fake' });
  if (how === 'hangs') return setInterval(() => {}, 1000);
  if (how === 'leaves work') { tasks(1); say({ type: 'tool_use', id: 'bg', name: 'Agent', input: { subagent_type: 'scout', description: 'Look', prompt: 'go', run_in_background: true } }); }
  if (/limit/.test(how)) { // the helper it starts in its last turn goes down with it
    say({ type: 'tool_use', id: 'bg', name: 'Agent', input: { subagent_type: 'scout', description: 'Look', prompt: 'go', run_in_background: true } });
    out({ type: 'system', subtype: 'task_started', task_type: 'local_agent', task_id: 't-bg', tool_use_id: 'bg', is_backgrounded: true });
    if (how === 'limit') { limit(); return leave(); }
    out({ type: 'system', subtype: 'task_notification', task_id: 't-bg', tool_use_id: 'bg', status: 'failed', summary: 'Agent "Look" failed: Agent terminated early due to an API error: You have hit your 5-hour limit' });
    limit();
    const w = setInterval(() => { if (has('go')) { clearInterval(w); answer(); leave(); } }, 20);
    return;
  }
  setTimeout(() => { text('late report'); answer(); log({ late: has('data/kills') ? 'hurried' : 'late' }); leave(); }, 2000);
});
`;

// Loaded into the server: notes each process it kills, when it asks for it (on Windows the end itself can take a second).
const SPY = `import cp from 'node:child_process'; import fs from 'node:fs';
const run = cp.execFile, kill = process.kill, note = (pid) => fs.appendFileSync(process.env.FACTORY_DATA + '/kills', pid + ' ');
cp.execFile = (f, a, ...rest) => { if (f === 'taskkill') note(a[1]); return run(f, a, ...rest); };
process.kill = (pid, sig) => { if (sig) note(pid); return kill.call(process, pid, sig); };`;
async function shift(t, prompt, body = {}, env = {}, files = {}) {
  const r = await rig(t, [], { FACTORY_EXIT_WAIT_MS: '300', NODE_OPTIONS: '--import data:text/javascript,' + encodeURIComponent(SPY), ...env });
  r.set('fake.js', FAKE);
  for (const [f, v] of Object.entries(files)) r.set(f, v);
  const s = {
    r, row: () => job(r, 0), killed: () => fs.existsSync(path.join(r.dir, 'data/kills')),
    lines: () => r.calls().filter((c) => c.text),
    events: async (kind) => (await r.req('GET', `/api/jobs/${(await s.row()).id}/events`)).events.filter((e) => !kind || e.kind === kind),
    send: async (text) => r.req('POST', `/api/jobs/${(await s.row()).id}/message`, { text }),
    // the shift has answered this many lines, and waits
    answered: (n) => r.until(async () => s.lines().length === n && (await s.row()).status === 'waiting', 20000, n + ' answered lines'),
    worked: async () => (await s.events('worker.spawn')).filter((e) => e.type === 'scout').length,
  };
  if (prompt) await r.req('POST', '/api/jobs', { prompt, cwd: r.dir, mode: 'full', ...body });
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
  assert.deepEqual((await s.events('job.message')).map((e) => [e.text, e.auto]), [[s.lines()[1].text, true]], 'the history says what caused the turn');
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
  const s = await shift(t, 'save a scout', {}, { FACTORY_EXIT_WAIT_MS: '1000' }, { late: '' });
  await s.answered(1);
  await s.send('one: hire it');
  await s.send('two');
  const id = (await s.row()).id;
  await s.r.req('POST', `/api/jobs/${id}/end`); // clocked out: what was sent is still answered
  await s.r.until(async () => (await s.row()).status === 'done', 20000);
  const calls = s.r.calls();
  assert.deepEqual(calls.map((c) => c.text || c.late || c.exit), ['save a scout', 'late', 'clean', 'one: hire it', 'two', 'clean']);
  assert.equal(await s.worked(), 1);
  assert.equal((await s.events('job.result')).length, 4);
});

test('the old process has ended, but a program it left holds its output: its number is not killed, and the session goes on', async (t) => {
  const s = await shift(t, 'save a scout', {}, { FACTORY_EXIT_WAIT_MS: '1500' }, { holder: '', price: 10 });
  await s.answered(1);
  await s.send('hire it');
  await s.answered(2);
  assert.ok(!s.killed());
  assert.equal((await s.row()).costUsd, 20, 'it has saved its count: nothing is counted twice');
});

test('an old process that does not go is killed: the message arrives, and what was spent still counts, in the cost shown and in the limit', async (t) => {
  const s = await shift(t, 'save a scout', { guard: { maxCostUsd: 50 } }, {}, { deaf: '', price: 20 });
  await s.answered(1);
  await s.send('hire it');
  await s.answered(2);
  assert.equal(await s.worked(), 1);
  assert.equal((await s.row()).costUsd, 40);
  await s.send('three');
  await s.r.until(async () => (await s.row()).status === 'stopped', 20000);
  assert.equal((await s.events('job.guard')).at(-1).value, 60);
  const u = usage.load(null); // the next shift of the session starts from the count that was saved, which is without the lost part
  usage.book(u, 'a', 's', 40, 1e12); usage.close(u, 'a', 's', { clean: true, lost: 20 }, 1e12);
  assert.equal(usage.before(u, 's', 25), 20);
});

// The shift is over, and the session goes on in a new one with a limit that only its own 20 dollars fit in.
async function nextShift(s, how, spent, limit = 30) {
  const { id, sessionId } = await s.row();
  await s.r.req('POST', `/api/jobs/${id}/${how}`, {});
  await s.r.until(async () => !(await s.r.state()).live.length, 20000);
  const n = s.lines().length;
  const next = await s.r.req('POST', '/api/jobs', { prompt: 'next', cwd: s.r.dir, mode: 'full', resumeSessionId: sessionId, guard: { maxCostUsd: limit } });
  const row = async () => (await s.r.state()).jobs.find((j) => j.id === (next.id || next.job.id));
  await s.r.until(async () => s.lines().length > n && ['waiting', 'stopped'].includes((await row()).status), 20000);
  const { events } = await s.r.req('GET', `/api/jobs/${(await row()).id}/events`), last = events.filter((e) => e.kind === 'job.result').at(-1);
  assert.equal(last.costUsd - (last.costBefore || 0), 20, 'on its row');
  assert.ok(!events.some((e) => e.kind === 'job.guard'), 'in its limit');
  assert.equal((await s.r.state()).usage.week, spent, 'in the total');
}
for (const first of [false, true]) for (const two of ['hire it', 'stay silent']) {
  test(`save, switch, Stop, continue: each dollar counts once (${first ? 'continued' : 'new'} session, ${two})`, async (t) => {
    const s = await shift(t, 'save a scout', {}, {}, { price: 20 });
    await s.answered(1);
    let n = 1; // lines answered
    if (first) {
      await nextShift(s, 'end', 40, 500);
      s.row = () => job(s.r, 1);
      await s.send('save a scout');
      await s.answered(n = 3);
    }
    await s.send(two);
    if (two === 'hire it') await s.answered(++n);
    else await s.r.until(() => s.lines().length > n, 20000);
    await nextShift(s, 'stop', n * 20 + 20);
  });
}

test('a process that saved its count while it was killed is not counted twice, nor after a Stop', async (t) => {
  const s = await shift(t, 'save a scout', {}, {}, { deaf: '', saves: '', price: 20 });
  await s.answered(1);
  await s.send('hire it');
  await s.answered(2);
  assert.ok(s.killed());
  assert.equal((await s.row()).costUsd, 40);
  fs.rmSync(path.join(s.r.dir, 'saves')); // this is about the switch: the Stop itself saves nothing here
  await nextShift(s, 'stop', 60);
});

test('a process that ended by itself without saving its count: the ledger does not keep one', async (t) => {
  const s = await shift(t, 'save a scout', {}, {}, { forgets: '', price: 20 });
  await s.answered(1);
  s.r.set('price', '5');
  await s.send('hire it');
  await s.answered(2);
  assert.equal((await s.row()).costUsd, 25);
  s.r.set('price', '20');
  await nextShift(s, 'stop', 45);
});

test('an old process that crashes in the switch and has saved nothing: a turn that costs as much does not hide it, nor from the limit', async (t) => {
  const s = await shift(t, 'save a scout', { guard: { maxCostUsd: 50 } }, { FACTORY_EXIT_WAIT_MS: '10000' }, { forgets: '', price: 20 });
  await s.answered(1);
  await s.send('hire it');
  await s.answered(2);
  assert.ok(!s.killed());
  assert.equal((await s.row()).costUsd, 40);
  await s.send('three');
  await s.r.until(async () => (await s.row()).status === 'stopped', 20000);
  assert.equal((await s.events('job.guard')).at(-1).value, 60);
});

// SIGTERM on macOS and Linux leaves time to save the count; a kill on Windows does not, so there it is saved with the answer.
for (const files of [process.platform === 'win32' ? { eager: '' } : { saves: '' }, {}]) {
  test(`stopped, then continued twice: each dollar counts once (${Object.keys(files)[0] ? 'the count was saved while it was ended' : 'nothing was saved'})`, async (t) => {
    const s = await shift(t, 'one', {}, {}, { price: 20, ...files });
    await s.answered(1);
    await nextShift(s, 'stop', 40);
    s.row = () => job(s.r, 1);
    await nextShift(s, 'stop', 60);
  });
}

test('a count nobody has seen is rounded: a small turn after it is not taken for a count that began again', async (t) => {
  const s = await shift(t, 'one', {}, {}, { price: 20 });
  await s.answered(1);
  const { id, sessionId } = await s.row();
  await s.r.req('POST', `/api/jobs/${id}/stop`, {});
  await s.r.until(async () => !(await s.r.state()).live.length, 20000);
  s.r.set('cost-' + sessionId, '30.006'); // saved in the middle of a turn: it says 30.01
  s.r.set('price', '0.001');
  await s.r.req('POST', '/api/jobs', { prompt: 'next', cwd: s.r.dir, mode: 'full', resumeSessionId: sessionId });
  s.row = () => job(s.r, 1);
  await s.answered(2);
  const e = (await s.events('job.result')).at(-1), own = e.costUsd - e.costBefore;
  assert.ok(own >= 0.001 && own < 0.011, String(own));
});

test('a clean switch, then a kill, with a version that does not say what it starts from: it is the count of the clean switch', async (t) => {
  const s = await shift(t, 'save a scout', {}, {}, { older: '', price: 20 });
  await s.answered(1);
  await s.send('save once more');
  await s.answered(2);
  s.r.set('deaf', '');
  await s.send('hire it');
  await s.answered(3);
  assert.ok(s.killed());
  assert.equal((await s.row()).costUsd, 60);
});

test('a round that hangs during the switch is ended, and gets no new process', async (t) => {
  const s = await shift(t, '', {}, { FACTORY_HUNG_MS: '2000', FACTORY_TICK_MS: '200' }, { late: 'hangs' });
  await s.r.req('POST', '/api/standing', { ...s.r.order, prompt: 'save a scout for now' });
  await s.r.until(async () => (await s.row())?.status === 'failed', 20000);
  assert.ok(!s.lines().some((l) => l.resume === 'sess-' + s.lines()[0].pid));
});

test('work that ended with the old process does not keep the shift busy', async (t) => {
  const s = await shift(t, 'save a scout', {}, {}, { late: 'leaves work' });
  await s.answered(1);
  await s.send('two');
  await s.answered(2);
  assert.equal((await s.row()).behind, undefined);
});

const CUT = [{ id: 't-bg', type: 'scout', job: 'Look' }];
const plan = (s, not) => s.r.until(async () => (await s.r.state()).schedule.find((e) => e.id !== not), 20000, 'a planned resume');
test('a helper the old process started in its last turn, which hit the limit, is named when the limit is over', async (t) => {
  const s = await shift(t, 'save a scout', { autoResume: true }, {}, { late: 'limit' });
  await s.answered(1);
  await s.send('hire it');
  await s.answered(2);
  assert.deepEqual((await s.events('worker.done')).filter((e) => e.workerId === 'bg').map((e) => e.status), ['paused']);
  const e = await plan(s);
  assert.deepEqual(e.helpers, CUT);
  await s.r.req('POST', `/api/schedule/${e.id}/now`);
  await s.answered(3);
  assert.match(s.lines()[2].text, /cut off before they finished: "Look" \(scout, id t-bg\)/);
});

test('good turns before the one that answers a held resume message do not clear the helpers it names', async (t) => {
  const s = await shift(t, 'save a scout', { autoResume: true }, { FACTORY_EXIT_WAIT_MS: '20000' }, { late: 'limit, then a good turn', limit: '' });
  await s.answered(1);
  await s.send('hire it');
  const e = await plan(s);
  await s.r.req('POST', `/api/schedule/${e.id}/now`);
  assert.equal(s.lines().length, 1, 'held for the new process');
  s.r.set('go'); // the old one ends with a good turn; the new one answers "hire it" well, and the resume message hits the limit
  const again = await plan(s, e.id);
  assert.match(s.lines()[2].text, /cut off before they finished: "Look"/);
  assert.deepEqual(again.helpers, CUT);
});

test('a message that was held for a process that does not start is not lost without a word', async (t) => {
  const s = await shift(t, 'save a scout', {}, {}, { noboot: '' });
  await s.answered(1);
  await s.send('hire it');
  await s.r.until(async () => (await s.row()).status === 'failed', 20000);
  assert.ok((await s.events('job.stderr')).some((e) => /^Not delivered.*: hire it$/.test(e.text)));
});

test('stopped while the session is opened again, it stays stopped', async (t) => {
  const s = await shift(t, 'save a scout', {}, {}, { late: '' });
  await s.answered(1);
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
