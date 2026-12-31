'use strict';
// A shift that has answered while a helper or a command still works in the background says so, and waits for the owner only
// once that work has ended. Run: node --test test/background-wait.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { rig, job } = require('./rig');

const PUBLIC = path.join(__dirname, '..', 'public');
const load = (f) => import(pathToFileURL(path.join(PUBLIC, f)).href);
const APP = fs.readFileSync(path.join(PUBLIC, 'app.js'), 'utf8').replace(/\r\n/g, '\n');
const waitState = new Function(`${APP.match(/function waitState\([\s\S]*?\n\}\n/)[0]}; return waitState;`)();
const YOU = { cls: 'waiting', word: 'Waiting for you' };

// Stands in for Claude Code: answers, and then says what the files say line by line, as the real one does.
const FAKE = `
const fs = require('fs'), path = require('path');
const out = (o) => process.stdout.write(JSON.stringify(o) + '\\n');
const sys = (subtype, o) => out({ type: 'system', subtype, ...o });
const file = path.join(__dirname, 'say');
const say = {
  tasks: (...types) => sys('background_tasks_changed', { tasks: types.map((task_type, i) => ({ task_id: 't' + i, task_type })) }),
  hire: (id) => sys('task_started', { task_id: id, tool_use_id: 'use-' + id, subagent_type: 'general-purpose', description: id, is_backgrounded: true }),
  end: (id) => sys('task_notification', { task_id: id, tool_use_id: 'use-' + id, status: 'completed', summary: 'done' }),
  answer: () => out({ type: 'result', subtype: 'success', is_error: false, result: 'done', session_id: 's', usage: {} }),
  turn: () => out({ type: 'assistant', message: { id: 'm', role: 'assistant', content: [{ type: 'text', text: 'back' }] } }),
};
process.stdin.once('data', () => sys('init', { session_id: 's', model: 'fake' }));
process.stdin.on('end', () => process.exit(0));
setInterval(() => {
  let list; try { list = JSON.parse(fs.readFileSync(file, 'utf8')); fs.rmSync(file); } catch { return; }
  for (const [what, ...rest] of list) say[what](...rest);
}, 20);
`;

// The page's own stream, read like the inbox reads it: each event with the row the page has at that moment. -> the titles so far.
async function inbox(t, port, classify) {
  const titles = [], rows = new Map();
  let text = '';
  const req = http.get({ host: '127.0.0.1', port, path: '/api/stream?rows=1' });
  t.after(() => req.destroy());
  const res = await new Promise((done, no) => { req.once('response', done); req.once('error', no); });
  req.on('error', () => {}); res.on('error', () => {});
  res.setEncoding('utf8').on('data', (d) => {
    const parts = (text += d).split('\n\n');
    text = parts.pop();
    for (const p of parts) {
      if (!p.startsWith('data: ')) continue;
      const m = JSON.parse(p.slice(6));
      for (const j of m.rows || m.jobs || []) rows.set(j.id, j);
      const item = m.type === 'event' && classify(m.event, rows.get(m.event.job));
      if (item) titles.push(item.title);
    }
  });
  return titles;
}

async function shift(t) {
  const { shiftWait, withPlans, classify } = await load('attention-rules.js'), { ideaHtml } = await load('harbor-idea.js');
  const r = await rig(t);
  r.set('fake.js', FAKE);
  const news = await inbox(t, r.port, classify);
  await r.req('POST', '/api/jobs', { prompt: 'Look around', cwd: r.dir, mode: 'full' });
  const events = async () => (await r.req('GET', `/api/jobs/${(await job(r, 0)).id}/events`)).events;
  const row = async () => { const s = await r.state(), j = withPlans(s.jobs, s.schedule)[0]; return { j, live: s.live.includes(j.id) }; };
  await r.until(async () => (await events()).some((e) => e.kind === 'job.init'));
  return {
    r, row, news,
    say: (...list) => { r.set('say.tmp', JSON.stringify(list)); fs.renameSync(path.join(r.dir, 'say.tmp'), path.join(r.dir, 'say')); },
    // Waits until the Shift log says this, then asks the Harbor and the panels: they say the same.
    async says(want) {
      let got;
      await r.until(async () => { const { j, live } = await row(); got = shiftWait(j, live); return JSON.stringify(got) === JSON.stringify(want); }, 20000, 'the row to say ' + JSON.stringify(want));
      const { j } = await row();
      const idea = { id: 'i', state: 'sent', text: 'x', jobId: j.id, stateAt: new Date().toISOString(), history: [{ state: 'sent', at: new Date().toISOString(), jobId: j.id }] };
      const html = ideaHtml(idea, [idea], () => ({ ...j, live: true }), () => '');
      if (want) assert.ok(html.includes(`wst ${want.cls}`) && html.includes(want.word), 'Harbor: ' + html);
      const tr = { status: j.status, working: new Set(), commands: 0, startAt: 0 };
      for (const e of await events()) {
        if (e.kind === 'worker.spawn') tr.working.add(e.workerId);
        if (e.kind === 'worker.done') tr.working.delete(e.workerId);
        if (e.kind === 'job.background') tr.commands = e.commands;
      }
      const panel = waitState(tr, 10, 0, 1);
      if (!want) assert.equal(panel, null);
      else if (want.cls === 'working') assert.ok(panel.kind === 'busy' && panel.title.startsWith(want.word), panel.title);
      else assert.equal(panel.kind, 'finished');
    },
  };
}

test('helpers behind the answer: the row counts them down, then the shift waits for the owner', async (t) => {
  const s = await shift(t);
  s.say(['hire', 'a'], ['hire', 'b'], ['tasks', 'local_agent', 'local_agent'], ['answer']);
  await s.says({ cls: 'working', word: 'Answered, 2 still working' });
  s.say(['end', 'a'], ['tasks', 'local_agent']);
  await s.says({ cls: 'working', word: 'Answered, 1 still working' });
  s.say(['end', 'b'], ['tasks']);
  await s.says(YOU);
  await s.r.until(() => s.news.length > 1, 20000, 'the inbox to hear of it');
  assert.deepEqual(s.news, ['Answered, 2 still working', 'Waiting for you']);
});

test('a command behind the answer; and when the Foreman goes on by itself, only the new answer is news', async (t) => {
  const s = await shift(t);
  s.say(['tasks', 'local_bash'], ['answer']);
  await s.says({ cls: 'working', word: 'Answered, 1 command running' });
  s.say(['tasks', 'local_bash', 'local_bash']);
  await s.says({ cls: 'working', word: 'Answered, 2 commands running' });
  s.say(['tasks'], ['turn']);
  await s.says(null);
  assert.equal((await s.row()).j.behind, undefined, 'back at work: nothing is behind an answer');
  s.say(['answer']);
  await s.says(YOU);
  await new Promise((done) => setTimeout(done, 3500));
  assert.deepEqual(s.news, ['Answered, 1 command running', 'Answer ready'], 'no word of its own for the command that ended');
});

test('a shift that was cut off or closed never says that work goes on', async () => {
  const { shiftWait, withPlans } = await load('attention-rules.js'), behind = { workers: 1, commands: 1 };
  for (const status of ['interrupted', 'done', 'stopped', 'failed']) assert.equal(shiftWait({ status, behind }, false), null, status);
  assert.equal(shiftWait({ status: 'waiting', behind }, false), null, 'not open any more');
  assert.equal(shiftWait({ status: 'running', behind }, true), null);
  const plan = [{ jobId: 'j', kind: 'limit', at: 1 }];
  assert.equal(shiftWait(withPlans([{ id: 'j', status: 'waiting', behind }], plan)[0], true).cls, 'paused', 'a pause comes first, as in the panels');
});

test('the inbox and the notification say what the row says', async () => {
  const { classify, wantsNotify } = await load('attention-rules.js'), ev = { kind: 'job.status', status: 'waiting' };
  const at = (behind) => classify(ev, { status: 'waiting', title: 'Sheet', behind });
  assert.equal(at({ workers: 2, commands: 1 }).title, 'Answered, 2 still working');
  assert.equal(at({ workers: 0, commands: 1 }).title, 'Answered, 1 command running');
  assert.equal(at(undefined).title, 'Answer ready');
  assert.ok(wantsNotify(classify({ kind: 'job.free' }, { title: 'Sheet' }), false));
});
