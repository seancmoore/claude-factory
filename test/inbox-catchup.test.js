'use strict';
// The inbox after loading and after an outage: what waits for the owner now is in it, once, and nothing old comes back.
// Runs the whole of public/attention.js against a stand-in page, browser storage and server.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const PUB = path.join(__dirname, '..', 'public');
const SRC = fs.readFileSync(path.join(PUB, 'attention.js'), 'utf8').replace(/\r\n/g, '\n').replace(/import (\{[^}]*\}) from '\.\/attention-rules\.js';/, 'const $1 = rules;').replace('LOOK_MS = 10000', 'LOOK_MS = 60');
const settle = () => new Promise((r) => setTimeout(r, 20));

// The server: shifts with their events. A page is a load of the browser's page; both keep what the storage holds.
function world() {
  const w = { shifts: new Map(), store: new Map(), t0: Date.now() - 600000, asked: [] };
  w.shift = (id, ...events) => {
    const all = w.shifts.get(id) || w.shifts.set(id, []).get(id);
    for (const e of events) all.push({ ...e, seq: all.length + 1, t: 1000 * (all.length + 1), job: id });
    return all.at(-1);
  };
  const status = (id) => w.shifts.get(id).reduce((s, e) => (e.kind === 'job.status' || e.kind === 'job.end' ? e.status : s), 'running');
  w.hello = () => {
    const jobs = [...w.shifts.keys()].map((id) => ({ id, title: 'Shift ' + id, status: status(id), createdAt: w.t0 }));
    return { type: 'hello', jobs, live: jobs.filter((j) => j.status === 'running' || j.status === 'waiting').map((j) => j.id) };
  };
  w.load = async ({ late, viewing = null } = {}) => {
    const rules = await import('../public/attention-rules.js');
    const el = () => ({ classList: { toggle() {} }, style: {}, setAttribute() {}, getAttribute: () => '', addEventListener() {}, appendChild() {}, prepend() {}, contains: () => false });
    const on = {}, p = { rings: [], notes: [] }, S = { viewing, mode: 'live', jobs: [], live: new Set() };
    const window = { addEventListener: (k, fn) => { on[k] = fn; }, factory: { S, sound: { on: true, cue: (c) => p.rings.push(c) } } };
    class Notification { static permission = 'granted'; constructor(title) { p.notes.push(title); } }
    const localStorage = { getItem: (k) => w.store.get(k) ?? null, setItem: (k, v) => w.store.set(k, v) };
    w.store.set('factory.notify', 'true');
    const fetch = async (url) => {
      if (w.down) throw new Error('down');
      const u = new URL(url, 'http://x'), id = u.pathname.split('/')[3], kinds = u.searchParams.get('kinds').split(',');
      w.asked.push(id);
      const events = w.shifts.get(id).filter((e) => kinds.includes(e.kind) && e.seq > Number(u.searchParams.get('after')));
      if ((w.slow || '').includes(id)) await new Promise((r) => { const before = w.answer; w.answer = () => { before?.(); r(); }; });
      if (w.meanwhile) { const f = w.meanwhile; w.meanwhile = null; f(); }
      return { json: async () => ({ events }) };
    };
    const say = (msg) => { window.factory.hello ||= msg; on['factory:stream']({ detail: msg }); };
    if (late) { window.factory.hello = late; const now = w.hello(); S.jobs = now.jobs; S.live = new Set(now.live); } // greeted before the file was here
    new Function('rules', 'window', 'document', 'localStorage', 'Notification', 'fetch', 'setInterval', 'CSS', SRC)(
      rules, window, { getElementById: el, createElement: el, querySelector: () => null, addEventListener() {}, head: el(), body: el(), hidden: false }, localStorage, Notification, fetch, () => 0, {});
    p.hello = async () => { say(w.hello()); await settle(); };
    p.live = (id, e) => { const ev = w.shift(id, e); say({ ...w.hello(), type: 'jobs' }); say({ type: 'event', event: ev }); };
    p.ids = () => window.factoryInbox.items.map((x) => x.id);
    p.items = () => window.factoryInbox.items;
    p.clear = () => w.store.set('factory.inbox', '[]'); // as Clear leaves it, for the next load
    if (!late) await p.hello(); else await settle();
    return p;
  };
  return w;
}
const ASKS = { kind: 'job.status', status: 'waiting' }, WORKS = { kind: 'job.status', status: 'running' }, TEXT = { kind: 'foreman.text' };

test('a question asked while the page was loading lands once, without a sound, and a reload adds nothing', async () => {
  const w = world();
  w.shift('a', TEXT, ASKS);
  const p = await w.load();
  assert.deepEqual(p.ids(), ['a:2']);
  assert.equal(p.items()[0].read, false);
  assert.equal(p.items()[0].at, w.t0 + 2000, 'when it was asked, not when it was found');
  assert.deepEqual([p.rings, p.notes], [[], []]);
  await p.hello();
  assert.deepEqual((await w.load()).ids(), ['a:2']);
});

test('a question between the hello and the inbox itself is not lost', async () => {
  const w = world();
  w.shift('a', TEXT);
  const late = w.hello();
  w.shift('a', ASKS);
  assert.deepEqual((await w.load({ late })).ids(), ['a:2']);
});

test('after an outage every question is there, newest first, with one sound and one notice for all', async () => {
  const w = world();
  w.shift('a', TEXT); w.shift('b', TEXT); w.shift('c', TEXT);
  const p = await w.load();
  w.shift('b', ASKS); w.shift('a', TEXT, ASKS); w.shift('c', ASKS, WORKS);
  await p.hello();
  assert.deepEqual(p.ids(), ['a:3', 'b:2'], 'one that was answered meanwhile is not told');
  assert.deepEqual([p.rings, p.notes], [['chord'], ['Answer ready']]);
  await p.hello();
  assert.equal(p.ids().length, 2);
  assert.equal(p.rings.length, 1);
});

test('answered, cleared or ended: it does not come back, and the next question does', async () => {
  const w = world();
  w.shift('a', TEXT); w.shift('b', ASKS, WORKS); w.shift('c', ASKS, { kind: 'job.end', status: 'done' });
  let p = await w.load();
  assert.deepEqual(p.ids(), []);
  p.live('a', ASKS);
  assert.deepEqual(p.ids(), ['a:2']);
  p.clear();
  p = await w.load();
  assert.deepEqual(p.ids(), [], 'cleared');
  w.shift('a', WORKS, ASKS);
  p = await w.load();
  assert.deepEqual(p.ids(), ['a:4']);
});

test('an item from before this was kept counts as told too', async () => {
  const w = world();
  w.shift('a', ASKS);
  w.store.set('factory.inbox', JSON.stringify([{ id: 'a:1', job: 'a', kind: 'answered', level: 'info', title: 'Answer ready', at: 1, read: true }]));
  const p = await w.load();
  assert.equal(p.items()[0].read, true);
  p.clear();
  assert.deepEqual((await w.load()).ids(), []);
});

test('a pause is no question, answered while it was looked up neither, and broken off again the next hello finds it', async () => {
  const w = world();
  w.shift('a', { ...ASKS, cut: true }); w.shift('b', TEXT);
  const p = await w.load();
  assert.deepEqual(p.ids(), []);
  w.shift('b', ASKS);
  w.meanwhile = () => p.live('b', WORKS);
  await p.hello();
  assert.deepEqual(p.ids(), []);
  w.shift('b', ASKS); w.down = true;
  await p.hello();
  assert.deepEqual(p.ids(), []);
  w.down = false;
  await p.hello();
  assert.deepEqual(p.ids(), ['b:4']);
});

test('one answer that does not come holds back no other, and lands by itself when it does', async () => {
  const w = world();
  w.shift('a', TEXT); w.shift('b', TEXT);
  const p = await w.load();
  w.shift('a', ASKS); w.shift('b', ASKS);
  w.slow = 'a';
  await p.hello();
  for (let i = 0; i < 100 && !p.ids().length; i++) await settle();
  assert.deepEqual(p.ids(), ['b:2']); assert.equal(p.rings.length, 1);
  w.answer(); await settle();
  assert.deepEqual(p.ids().sort(), ['a:2', 'b:2']); assert.equal(p.rings.length, 2);
});

test('several late answers ring once, each is there as soon as it comes, and none is told twice', async () => {
  const w = world();
  for (const id of 'abcd') w.shift(id, TEXT);
  const p = await w.load({ viewing: 'a' });
  for (const id of 'abcd') w.shift(id, ASKS);
  w.slow = 'abcd';
  await p.hello();
  await new Promise((r) => setTimeout(r, 100));
  assert.deepEqual(p.ids(), []);
  w.answer(); await settle();
  assert.deepEqual(p.ids().sort(), ['a:2', 'b:2', 'c:2', 'd:2']);
  assert.deepEqual([p.rings.length, p.notes.length], [1, 1], 'the one on the screen is quiet and does not use up the ring');
  w.slow = ''; await p.hello();
  assert.deepEqual([p.ids().length, p.rings.length], [4, 1]);
});

test('the shift on the screen: listed as read, and quiet', async () => {
  const w = world();
  w.shift('a', TEXT);
  const p = await w.load({ viewing: 'a' });
  w.shift('a', ASKS);
  await p.hello();
  assert.deepEqual([p.ids(), p.items()[0].read, p.rings, p.notes], [['a:2'], true, [], []]);
});

test('a turn that ended with an error is no answer: one item, also after a reload, and the next answer lands', async () => {
  const w = world();
  w.shift('a', TEXT);
  const p = await w.load(), titles = () => p.items().map((x) => x.title);
  p.live('a', { kind: 'job.result', isError: true, result: 'API Error: Connection error.' });
  p.live('a', ASKS); // what the server says between that and the end, when the shift has used up its own limit
  assert.deepEqual(titles(), ['Turn ended with an error']);
  assert.deepEqual(p.rings, ['error']);
  assert.deepEqual((await w.load()).items().map((x) => x.title), ['Turn ended with an error'], 'not looked up later either');
  p.live('a', WORKS);
  p.live('a', { kind: 'job.result', isError: false });
  p.live('a', ASKS);
  assert.deepEqual(titles(), ['Answer ready', 'Turn ended with an error']);
  // an error the inbox leaves out (the usage limit) with no pause behind it: then the wait is the only word of it
  p.live('a', WORKS);
  p.live('a', { kind: 'job.result', isError: true, limitHit: true });
  p.live('a', ASKS);
  assert.equal(titles().length, 3);
});

test('a turn that ended with an error while the page was loading or had no contact is no answer either', async () => {
  const w = world(), ERR = { kind: 'job.result', isError: true, result: 'API Error: Connection error.' }, OK = { kind: 'job.result', isError: false };
  const titles = (p) => p.items().map((x) => x.title);
  w.shift('a', TEXT, ERR, ASKS);
  w.shift('b', ERR, ASKS, WORKS, OK, ASKS); // it has answered since
  w.shift('c', { ...ERR, limitHit: true }, ASKS); // an error the inbox leaves out: the wait is the only word of it
  let p = await w.load();
  assert.deepEqual(p.ids().sort(), ['a:2', 'b:5', 'c:2']);
  assert.equal(p.items().find((x) => x.job === 'a').title, 'Turn ended with an error');
  assert.deepEqual(p.rings, []);
  p.clear();
  p = await w.load();
  assert.deepEqual(p.ids(), [], 'cleared: it does not come back');
  // it came as an event, then the contact was lost: known already, also after it was cleared
  p.live('a', WORKS); p.live('a', ERR);
  assert.deepEqual(titles(p), ['Turn ended with an error']);
  w.shift('a', ASKS);
  await p.hello();
  assert.deepEqual([titles(p), p.rings], [['Turn ended with an error'], ['error']]);
  // the whole turn went by without contact: one item, one sound
  w.shift('a', WORKS, ERR, ASKS);
  await p.hello();
  assert.deepEqual([titles(p).length, p.rings], [2, ['error', 'error']]);
  p.live('a', WORKS); p.live('a', OK); p.live('a', ASKS);
  assert.equal(titles(p)[0], 'Answer ready');
});
