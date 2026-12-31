'use strict';
// The History tab of the Harbor sheet (public/harbor-history.js): checks and moves by time and day, in words that claim no
// more than the counts do. Run: node --test test/harbor-history.test.js
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const PUBLIC = path.join(__dirname, '..', 'public');
const load = () => import(pathToFileURL(path.join(PUBLIC, 'harbor-history.js')).href);
const icon = (n) => `<svg data-i="${n}"></svg>`;
const at = (day, h, m = 0) => new Date(2026, 0, day, h, m).getTime(), now = at(5, 12);
const check = (t, more = {}) => ({ first: t, at: t, times: 1, ms: 900, newVideos: 0, newIdeas: 0, later: 0, failed: 0, problem: '', ...more });
const idea = (id, moves = [], more = {}) => ({ id, text: `Idea ${id}`, video: id.split('-')[0], state: moves.at(-1)?.state || 'new', jobId: moves.at(-1)?.jobId || null, stateAt: moves.at(-1)?.at || null, moves, ...more });
const move = (state, t, jobId = null) => ({ state, at: t, jobId });
const words = (html) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
const draw = async (checks, ideas = [], shiftOf = () => null) => { const { historyOf, historyHtml } = await load(); return historyHtml(historyOf({ setUp: true, checks }, ideas, now), shiftOf, icon, now); };

test('checks and moves in one list, newest first, grouped by day', async () => {
  const { historyOf } = await load();
  const ideas = [idea('v1-1', [move('dismissed', at(3, 18)), move('new', at(4, 23, 59)), move('sent', at(5, 9, 30), 'j1')]), idea('v1-2', [move('sent', at(5, 9, 30)), move('dismissed', at(5, 9, 30))]), idea('v1-3')];
  const v = historyOf({ checks: [check(at(5, 11)), check(at(5, 0)), check(at(4, 10))] }, ideas, now);
  assert.deepEqual(v.days.map((d) => [d.day, d.list.map((e) => (e.check ? 'check' : `${e.idea.id} ${e.state} ${e.n}`))]), [
    ['today', ['check', 'v1-1 sent 2', 'v1-2 dismissed 1', 'v1-2 sent 0', 'check']], ['yesterday', ['v1-1 new 1', 'check']], ['Jan 3', ['v1-1 dismissed 0']]]);
  const html = await draw([check(at(5, 11))], ideas);
  assert.match(words(html), /^today 1 check, nothing new 11:00 AM Sent to a factory Idea v1-1 .*yesterday Brought back Idea v1-1 11:59 PM Jan 3 Dismissed Idea v1-1 6:00 PM$/);
  assert.equal(historyOf({ checks: [] }, [idea('v1-1', [], { state: 'sent', jobId: 'j', unmarked: true })], now).days.length, 0, 'no time is made up for an order that was not noted');
});

test('a check says what its counts say, and nothing about the ones it does not have', async () => {
  const { sayCheck } = await load(), say = (newVideos, newIdeas, later = 0, failed = 0, more = {}) => sayCheck({ newVideos, newIdeas, later, failed, times: 1, problem: '', ...more });
  assert.equal(say(2, 3), 'Read 2 videos, 3 new ideas');
  assert.equal(say(1, 1, 1, 2), 'Read 1 video, 1 new idea, 1 video left for the next check, 2 videos could not be read');
  assert.equal(say(1, 0), 'Read 1 video, no new ideas');
  assert.equal(say(0, 0), '1 check, nothing new');
  assert.equal(say(0, 0, 0, 1), '1 check, 1 video could not be read');
  assert.equal(say(0, 0, 0, 0, { problem: 'x' }), '1 check, no video read', 'after a problem nobody knows whether there was something new');
  assert.equal(say(2, null, null, null), 'Read 2 videos');
  assert.equal(say(null, 3), '1 check, 3 new ideas');
  assert.equal(say(null, 0), '1 check, no new ideas');
  assert.equal(say(null, 0, 0, 0, { problem: 'x' }), '1 check, with a problem', 'and no "no new ideas" either');
  assert.equal(say(null, 0, 2, 0, { problem: 'x' }), '1 check, 2 videos left for the next check');
  assert.equal(say(2, 0, 0, 0, { problem: 'x' }), 'Read 2 videos, no new ideas', 'those it did read');
  assert.equal(say(0, null), '1 check, no video read');
  assert.equal(say(null, null, null, null), '1 check');
  assert.equal(say(null, null, null, null, { problem: 'x' }), '1 check, with a problem');
  assert.equal(say('<b>', -1, 1.5, undefined), '1 check', 'what is no count is not known');
});

test('equal quiet checks are one line with their time span', async () => {
  const { sayCheck, spanOf } = await load(), row = (t, first, more) => check(t, { first, times: 12, ...more });
  assert.match(words(await draw([row(at(5, 11, 45), at(5, 9))])), /^today 12 checks, nothing new, 9:00 AM to 11:45 AM 11:45 AM$/);
  assert.equal(spanOf(row(at(5, 11, 45), at(4, 20)), now), 'yesterday, 8:00 PM to 11:45 AM');
  assert.equal(spanOf(row(at(5, 11, 45), null), now), '');
  assert.equal(spanOf(row(at(5, 11, 45), at(5, 11, 45) - 1000), now), '11:44 AM to 11:45 AM');
  assert.equal(spanOf(row(at(5, 11, 45) + 9000, at(5, 11, 45)), now), '');
  assert.equal(spanOf(check(at(5, 9)), now), '');
  assert.equal(sayCheck(row(1, 1, { failed: 1, later: 2 })), '12 checks, 2 videos left for the next check each time, 1 video could not be read each time', 'the counts of one check are not added up');
});

test('a move opens its idea, and its shift while the shift log has it', async () => {
  const ideas = [idea('v1-1', [move('sent', at(5, 9), 'j1'), move('new', at(5, 10))])];
  const html = await draw([], ideas, () => ({ id: 'j1' }));
  assert.match(html, /data-a="goto" data-id="v1-1" data-n="1"[^>]*><span>Idea v1-1</);
  assert.equal(html.match(/data-a="shift"/g).length, 1, 'only the move with a shift');
  assert.match(html, /data-a="shift" data-id="v1-1" data-n="0" data-job="j1"/);
  const gone = await draw([], ideas, () => null), early = await draw([], ideas, () => undefined);
  assert.ok(!gone.includes('data-a="shift"') && gone.includes('no longer in the shift log'));
  assert.ok(!early.includes('data-a="shift"') && !early.includes('no longer'), 'a log that has not come yet says nothing');
});

test('nothing yet, an older server, and a log that is full', async () => {
  const { historyOf, noHistory } = await load(), none = (h, ideas = []) => noHistory(historyOf(h, ideas, now))[1];
  assert.equal(await draw([]), '');
  assert.equal(none({ checks: [] }), 'History starts with the next check.');
  assert.match(none({ setUp: true }, [idea('v1-1', [move('sent', now)])]), /Update the factory and restart it\.$/);
  assert.deepEqual(historyOf(null, [], now).days, []);
  assert.equal(historyOf({ checks: [null, 7, { at: 'x' }, {}] }, [], now).days.length, 0);
  const server = fs.readFileSync(path.join(__dirname, '..', 'server/harbor.js'), 'utf8'), lines = (n) => Array.from({ length: n }, (_, i) => check(now - i * 6e4));
  assert.match(server, /CHECKS_MAX = 60, MOVES_MAX = 20;/, 'the numbers the page names');
  // At 60 the page cannot know whether a 61st was dropped: it says what is kept, never that something is gone.
  const full = await draw(lines(60)), moved = await draw([], [idea('v1-1', Array.from({ length: 20 }, (_, i) => move(i % 2 ? 'new' : 'sent', now - 1e6 + i)))]);
  assert.match(full, /<p class="hb-end">The last 60 lines of checks are kept\.<\/p>$/);
  assert.match(moved, /<p class="hb-end">Of each idea the last 20 moves are kept\.<\/p>$/);
  assert.doesNotMatch(full + moved, /older|gone|full/);
  assert.doesNotMatch(await draw(lines(59)), /hb-end/);
});

test('no word of a stranger becomes markup, a link or a button', async () => {
  const evil = '<img src=x onerror="a()"> https://example.com\u202e', html = await draw([check(now, { problem: evil, times: evil, first: evil, newVideos: evil })], [idea('v1"><u>', [move('sent', now, 'j"><u>')], { text: evil })], () => ({ title: evil }));
  assert.doesNotMatch(html, /<img|<a |href|<u>|\u202e/);
  assert.equal(html.split('&lt;img src=x onerror=&quot;a()&quot;&gt; https://example.com<').length, 3, 'the problem and the idea, as text');
  assert.equal(html.match(/<button/g).length, 2);
});

test('the tab: last, without a count, never with the pick bar, icons from the sprite', async () => {
  const page = fs.readFileSync(path.join(PUBLIC, 'harbor.js'), 'utf8'), sprite = fs.readFileSync(path.join(PUBLIC, 'assets/icons/icons.svg'), 'utf8');
  assert.ok(page.includes('<button type="button" data-f="history">History</button></div>'));
  assert.match(page, /'hidden', !st\.picked\.size \|\| st\.filter !== 'new'/);
  const html = await draw([check(now, { newVideos: 1 }), check(now), check(now, { problem: 'x' })], [idea('v1-1', ['sent', 'new', 'dismissed'].map((s) => move(s, now, 'j')))], () => ({}));
  const used = new Set([...html.matchAll(/data-i="([^"]+)/g)].map((m) => m[1]));
  assert.equal(used.size, 8, [...used].join());
  for (const n of used) assert.ok(sprite.includes(`id="i-${n}"`), n);
});

test('on a phone "Open the shift" goes below the idea instead of beside it', () => {
  const phone = fs.readFileSync(path.join(PUBLIC, 'harbor.js'), 'utf8').split('@media (max-width: 760px)')[1].split('`;')[0];
  assert.match(phone, /\.hb-day li \{ flex-wrap: wrap;/);
  assert.match(phone, /\.hb-day li > div \{ flex-basis: calc\(100% - 8rem\); \}/, 'the text takes the whole line, so the button cannot stay on it');
});

// The sheet itself (public/harbor.js) on a stand-in for the page that knows just enough: elements by id, and the buttons and
// rows in what was drawn.
function standIn(h) {
  const ids = new Map(), heard = {}, calls = [];
  class El {
    constructor(attrs = '') {
      this.cls = new Set(/class="([^"]*)"/.exec(attrs)?.[1].split(' ')); this.dataset = {}; this.attrs = {}; this.on = {}; this.kids = []; this.textContent = ''; this.style = { setProperty() {} };
      for (const [, k, v] of attrs.matchAll(/data-([a-z]+)="([^"]*)"/g)) this.dataset[k] = v;
      this.classList = { contains: (c) => this.cls.has(c), add: (c) => this.cls.add(c), remove: (c) => this.cls.delete(c), toggle: (c, on = !this.cls.has(c)) => { this.cls[on ? 'add' : 'delete'](c); } };
    }
    set id(v) { ids.set(v, this); }
    set className(v) { this.cls = new Set(v.split(' ')); }
    set innerHTML(v) { this.html = v; this.kids = [...v.matchAll(/<button([^>]*)>/g)].map((m) => new El(m[1])); }
    get innerHTML() { return this.html || ''; }
    get children() { return this.kids; }
    setAttribute(k, v) { this.attrs[k] = String(v); }
    addEventListener(k, fn) { this.on[k] = fn; }
    querySelector() { return null; }
    querySelectorAll(q) { const a = /data-a="(\w+)"/.exec(q)?.[1]; return this.kids.filter((k) => k.dataset.a && (!a || k.dataset.a === a)); }
    closest() { return this; }
    contains(x) { return this === x || this.kids.includes(x); }
    getClientRects() { return [1]; }
    getBoundingClientRect() { return { top: 0, bottom: 0 }; }
    appendChild(x) { return x; }
    focus() { document.activeElement = this; }
    setSelectionRange() {}
  }
  const el = (id) => { if (!ids.has(id)) ids.set(id, new El()); return ids.get(id); }, card = new El();
  const fake = {
    document: { getElementById: el, createElement: () => new El(), querySelector: () => card, querySelectorAll: () => [], head: new El(), body: new El(), documentElement: new El(), activeElement: null, addEventListener() {} },
    window: { addEventListener: (k, fn) => { heard[k] = fn; }, factory: { S: { jobs: [{ id: 'j1', title: 'x', status: 'done' }], live: new Set() }, tracks: new Map(), hello: true, openShift: async (id) => { calls.push(id); if (calls.length === 1) throw new Error('It is away.'); } } },
    MutationObserver: class { observe() {} }, setInterval: () => 0, fetch: async () => ({ ok: true, json: async () => h }), localStorage: { getItem: () => null, setItem() {} },
  };
  return { fake, el, card, heard, calls };
}

function asPage(t, fake) {
  const was = Object.fromEntries(Object.keys(fake).map((k) => [k, Object.getOwnPropertyDescriptor(globalThis, k)]));
  for (const [k, value] of Object.entries(fake)) Object.defineProperty(globalThis, k, { value, configurable: true, writable: true });
  t.after(() => { for (const [k, d] of Object.entries(was)) if (d) Object.defineProperty(globalThis, k, d); else delete globalThis[k]; delete globalThis.factoryHarbor; });
}

test('the sheet: History is drawn on its tab, its ideas and shifts open from there', async (t) => {
  const h = { setUp: true, checking: false, problem: '', videos: null, lastCheck: now, everyMinutes: 0, checks: [check(now)], ideas: [idea('v1-1', [move('sent', now - 9e5, 'j1')]), idea('v2-1', [move('dismissed', now - 6e5)]), idea('v3-1')] };
  const p = standIn(h);
  asPage(t, p.fake);
  await import(pathToFileURL(path.join(PUBLIC, 'harbor.js')).href);
  const sheet = p.el('harbor'), list = p.el('hbList'), tabs = p.el('hbTabs'), turn = () => new Promise((r) => setTimeout(r, 5));
  tabs.innerHTML = /id="hbTabs"[^>]*>(.*?)<\/div>/.exec(sheet.innerHTML)[1]; // the real tabs
  const tab = (f) => tabs.children.find((b) => b.dataset.f === f), on = () => tabs.children.filter((b) => b.classList.contains('on') && b.attrs['aria-pressed'] === 'true').map((b) => b.dataset.f).join();
  const click = async (target) => { sheet.on.click({ target }); await turn(); }, button = (a, id) => list.children.find((b) => b.dataset.a === a && b.dataset.id === id);
  await turn();
  p.heard['harbor:open']();
  assert.equal(on(), 'new');
  assert.ok(!list.innerHTML.includes('hb-day'));

  list.scrollTop = 99;
  await click(tab('history'));
  assert.equal(on(), 'history');
  assert.equal(list.scrollTop, 0);
  assert.match(words(list.innerHTML), /nothing new .*Dismissed Idea v2-1 .*Sent to a factory Idea v1-1 .*Open the shift/);

  for (const [id, state] of [['v1-1', 'sent'], ['v2-1', 'dismissed']]) {
    await click(tab('history'));
    await click(button('goto', id));
    assert.equal(on(), state, 'the tab the idea is in now');
    assert.equal(button('detail', id) === document.activeElement, true, 'the focus goes to the idea');
    assert.match(list.innerHTML, new RegExp(`data-a="detail" data-id="${id}" aria-expanded="true"[\\s\\S]*id="hbIdea"`), 'with its details open');
  }

  await click(tab('history'));
  await click(button('shift', 'v1-1'));
  assert.match(p.el('hbSaid').innerHTML, /That shift could not be opened\. It is away\./);
  assert.ok(!sheet.classList.contains('hidden'), 'a shift that does not open leaves the sheet open');
  await click(button('shift', 'v1-1'));
  assert.deepEqual(p.calls, ['j1', 'j1']);
  assert.ok(sheet.classList.contains('hidden'));
});

test('the sheet: a load that failed is made again on a line from the server, one at a time and not in a hurry', async (t) => {
  const turn = () => new Promise((r) => setImmediate(r));
  const h = { setUp: true, checking: true, problem: '', videos: null, lastCheck: now, everyMinutes: 0, checks: [], ideas: [idea('v1-1')] };
  const p = standIn(h), asked = [], orders = [];
  let clock = 0, timers = [], down = true, held = null;
  asPage(t, { ...p.fake,
    performance: { now: () => clock },
    setTimeout: (fn, ms = 0) => timers.push({ fn, at: clock + ms }),
    fetch: async (url, o) => {
      if (url === '/api/jobs') { orders.push(JSON.parse(o.body)); return { ok: true, json: async () => ({ job: { id: 'j2', building: 0 } }) }; }
      if (url !== '/api/harbor') return { ok: true, json: async () => ({}) };
      asked.push(clock);
      const bad = down;
      if (held) await held;
      return bad ? { ok: false, status: 500, json: async () => ({ error: 'It is down.' }) } : { ok: true, json: async () => h };
    },
  });
  const pass = async (ms) => { clock += ms; const due = timers.filter((x) => x.at <= clock); timers = timers.filter((x) => x.at > clock); for (const x of due) x.fn(); await turn(); };
  const line = () => p.heard['factory:stream']({ detail: { type: 'harbor', line: 'Reading video 1 of 2' } });
  await import(`${pathToFileURL(path.join(PUBLIC, 'harbor.js')).href}?again`); // a page of its own
  await turn();
  p.heard['harbor:open'](); // opening tries once more, and that fails too
  await turn();
  const problem = () => p.el('hbList').innerHTML + p.el('hbProblem').innerHTML;
  assert.match(problem(), /Try again/);

  asked.length = 0;
  for (let i = 0; i < 100; i++) { line(); await pass(100); } // ten seconds of quick lines while it stays down
  assert.ok(asked.length >= 2 && asked.length <= 4, `asked ${asked.length} times in 10 s`);

  await pass(5000);
  asked.length = 0;
  down = false;
  let answer;
  held = new Promise((r) => { answer = r; });
  line();
  await pass(3000);
  for (let i = 0; i < 100; i++) { line(); await pass(100); } // the answer is slow: the lines wait for it
  assert.equal(asked.length, 1, 'one load at a time');
  answer();
  held = null;
  await turn();
  assert.doesNotMatch(problem(), /Try again/);
  const send = p.el('hbList').children.find((b) => b.dataset.a === 'send' && b.dataset.id === 'v1-1');
  assert.ok(send, 'the list is back');

  asked.length = 0;
  line();
  await pass(10000);
  assert.equal(asked.length, 0, 'a working page does not load on every line');

  p.el('harbor').on.click({ target: send });
  await turn();
  p.el('hbForm').on.click({ target: p.el('hbSend') });
  await turn();
  assert.equal(orders.length, 1, p.el('hbErr').textContent);
  assert.match(orders[0].prompt, /Idea v1-1/);
});
