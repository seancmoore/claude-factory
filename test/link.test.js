'use strict';
// An open page and a server that went away: when it says so, when it stays quiet, and how it comes back.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { rig } = require('./rig');
const PUB = path.join(__dirname, '..', 'public');
const APP = fs.readFileSync(path.join(PUB, 'app.js'), 'utf8').replace(/\r\n/g, '\n');
const HTML = fs.readFileSync(path.join(PUB, 'index.html'), 'utf8');
const CSS = fs.readFileSync(path.join(PUB, 'style.css'), 'utf8');

// A clock that only moves when told to, and a server that is there (up), refuses, or takes the connection and says nothing (dumb).
async function page(o = {}) {
  const { keepLink, ...times } = await import('../public/link.js');
  const p = { t: 1e6, set: 0, hello: '{"type":"hello"}', server: 'up', told: [], open: [], timers: new Map(), n: 0, ...times };
  p.link = keepLink({
    now: () => p.t, wall: () => p.t + p.set, later: (fn, ms) => { p.timers.set(++p.n, { fn, at: p.t + ms }); return p.n; }, cancel: (id) => p.timers.delete(id),
    open() {
      const es = { closed: false, close() { es.closed = true; } }, how = p.server;
      p.open.push(es);
      if (how !== 'dumb') p.timers.set(++p.n, { at: p.t + 10, fn: () => { if (!es.closed) { if (how === 'up') es.onmessage({ data: p.hello }); else es.onerror(); } } });
      return es;
    },
    onMessage: (m) => p.told.push(m.type), onBreak: () => p.told.push('break'), onGone: (at) => { p.told.push('gone'); p.since = at; }, ...o,
  });
  p.run = (ms) => {
    for (const end = p.t + ms; ;) {
      const next = [...p.timers].filter(([, x]) => x.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
      if (!next) { p.t = end; return; }
      p.timers.delete(next[0]); p.t = Math.max(p.t, next[1].at); next[1].fn();
    }
  };
  p.drop = (server) => { p.server = server; p.open.at(-1).onerror(); };
  p.said = () => p.told.splice(0);
  p.run(100);
  assert.deepEqual(p.said(), ['hello']);
  return p;
}

test('a server that stops is said within seconds, once, and the page comes back by itself with one stream', async () => {
  const p = await page(), at = p.t;
  p.drop('refuses');
  p.run(4000);
  assert.deepEqual(p.said(), ['break'], 'not yet: it may be a restart');
  p.run(3000);
  assert.deepEqual(p.said(), ['gone']);
  assert.equal(p.since, at, 'since it broke, not since it was said');
  p.run(60000);
  assert.deepEqual(p.said(), [], 'said once');
  p.server = 'up';
  p.run(p.GRACE_MS);
  assert.deepEqual(p.said(), ['hello']);
  assert.equal(p.open.filter((es) => !es.closed).length, 1);
  p.open[0].onmessage({ data: '{"type":"event"}' }); p.open[0].onerror();
  assert.deepEqual(p.said(), [], 'an old stream has no say any more, so nothing comes twice');
});

test('an ordinary restart is not mentioned, and an update that takes over gets longer', async () => {
  const p = await page();
  p.drop('refuses'); p.run(3000); p.server = 'up'; p.run(1100);
  assert.deepEqual(p.said(), ['break', 'hello']);
  const { HANDOVER_MS } = p, q = await page({ grace: () => HANDOVER_MS });
  q.drop('refuses'); q.run(15000);
  assert.deepEqual(q.said(), ['break']);
  q.run(8000);
  assert.deepEqual(q.said(), ['gone']);
});

test('an answer without hello is not the factory: another program or the page of the launcher', async () => {
  const p = await page();
  p.drop('refuses'); p.run(7000); p.said();
  p.server = 'dumb'; p.run(120000);
  assert.deepEqual(p.said(), []);
  assert.ok(p.open.length > 5, 'it goes on trying');
});

test('a laptop that wakes up, or a tab that is looked at again, tries before it says anything', async () => {
  const p = await page();
  p.drop('up');
  p.t += 3600000; // slept: every timer is late
  p.link.retry(); p.run(100);
  assert.deepEqual(p.said(), ['break', 'hello']);
  p.link.retry();
  assert.equal(p.open.filter((es) => !es.closed).length, 1, 'a stream that stands is left alone');
});

// A server that says a word every 20 s, as its hello promises. hang(): it stands still, its connections stay open.
const beating = async () => {
  const p = await page(), beat = () => { if (p.server === 'up') p.open.at(-1).onmessage({ data: '{"type":"beat"}' }); p.timers.set(++p.n, { at: p.t + 20000, fn: beat }); };
  p.hello = '{"type":"hello","beat":20000}'; p.drop('up'); p.run(1100);
  assert.deepEqual(p.said(), ['break', 'hello']);
  p.timers.set(++p.n, { at: p.t + 20000, fn: beat });
  return p;
};
test('a server that hangs without closing anything is noticed, and comes back by itself', async () => {
  const p = await beating();
  p.run(600000);
  assert.deepEqual(p.said(), [], 'its word comes, and is not passed on');
  p.server = 'dumb'; p.run(40000);
  assert.deepEqual(p.said(), [], 'one late word is nothing');
  p.run(45000);
  assert.deepEqual(p.said(), ['break', 'gone']);
  p.server = 'up'; p.run(20000);
  assert.deepEqual(p.said(), ['hello']);
  p.run(600000);
  assert.deepEqual(p.said(), []);
  assert.equal(p.open.filter((es) => !es.closed).length, 1);
});

test('a server from before the sign of life is never taken for dead', async () => {
  const p = await page();
  p.run(3600000);
  assert.deepEqual(p.said(), []);
  assert.equal(p.open.length, 1);
});

test('a page that slept, was busy or is slowed down hears what came meanwhile before it judges', async () => {
  const p = await beating(), es = p.open.at(-1);
  for (let i = 0; i < 20; i++) { // the late timer runs first, then the word that waited in line
    const own = [...p.timers].filter(([, x]) => !/beat/.test(String(x.fn))).sort((a, b) => a[1].at - b[1].at)[0];
    p.t += 3600000; p.timers.delete(own[0]); own[1].fn();
    es.onmessage({ data: '{"type":"beat"}' });
  }
  assert.deepEqual(p.said(), []);
  assert.equal(es.closed, false);
});

test("the computer's clock set back or ahead during an outage changes nothing", async () => {
  for (const set of [-3600000, 3600000]) {
    const p = await page(), at = p.t;
    p.drop('refuses'); p.set = set;
    p.run(4000);
    assert.deepEqual(p.said(), ['break']);
    p.run(3000);
    assert.deepEqual(p.said(), ['gone']);
    assert.equal(p.since, at, 'the time of day when it broke');
  }
  assert.match(fs.readFileSync(path.join(PUB, 'link.js'), 'utf8'), /now = \(\) => performance\.now\(\)/);
});

test('the server promises its sign of life in the hello, and sends it', async (t) => {
  const r = await rig(t);
  const told = [], page = require('node:http').get({ host: '127.0.0.1', port: r.port, path: '/api/stream?rows=1' }, (res) => {
    let s = '';
    res.setEncoding('utf8').on('data', (d) => { s += d; const all = s.split('\n\n'); s = all.pop(); for (const x of all) told.push(JSON.parse(x.replace(/^data: /, ''))); });
  });
  page.on('error', () => {});
  t.after(() => page.destroy());
  await r.until(() => told.length);
  assert.equal(told[0].type, 'hello');
  assert.ok(told[0].beat >= 10000, 'rare');
  await r.until(() => told.some((m) => m.type === 'beat'), told[0].beat + 20000);
});

test('while it is gone no shift is shown as running, and an ended one stays as it was', () => {
  const src = APP.match(/const ownWait = [^]*?\nconst shownStatus = .*\n/)[0], quiet = APP.match(/function goneQuiet\([^]*?\nfunction backAgain\([^]*?\n\}\n/)[0];
  const S = { gone: 0, lost: true, mode: 'live', live: new Set(['a']), jobs: [{ id: 'a', status: 'running', sessionId: 's' }, { id: 'b', status: 'done' }] }, note = {};
  const f = new Function('S', 'waitState', '$', 'setHTML', 'icon', 'renderShifts', 'markDirty', 'CHECK_SVG', 'setTimeout', `let backTimer = 0; ${src}; ${quiet}; return { waitOf, shownStatus, goneQuiet, backAgain };`)(
    S, () => null, (id) => id, (id, html) => { note[id] = html; }, () => '', () => {}, () => {}, '', () => 0);
  assert.equal(f.waitOf({ status: 'running' }), null);
  assert.equal(f.shownStatus({ status: 'working' }), 'working');
  f.goneQuiet(5);
  assert.match(note.goneNote, /The factory cannot be reached\./);
  assert.equal(S.live.size, 0);
  assert.deepEqual(S.jobs.map((j) => j.status), ['interrupted', 'done']);
  assert.equal(S.jobs[0].sessionId, 's', 'what is being written stays with its shift');
  const w = f.waitOf({ status: 'running' });
  assert.deepEqual([w.kind, w.word], ['paused', 'No contact']);
  assert.equal(f.shownStatus({ status: 'working' }).word, 'No contact');
  assert.equal(f.shownStatus({ status: 'done' }), 'done');
  assert.equal(f.waitOf({ status: 'done', ended: true }), null);
  f.backAgain();
  assert.equal(S.gone, 5, 'broken off again while it caught up');
  S.lost = false; f.backAgain();
  assert.equal(f.waitOf({ status: 'running' }), null);
  assert.match(note.goneNote, /The factory is back\./);
  assert.match(APP, /resync\(\{ first: !helloSeen \}\)[^\n]*\.then\(backAgain\)/, 'only once the shifts have caught up');
  assert.match(HTML, /id="goneNote" role="status"/, 'read aloud');
  assert.match(APP, /if \(S\.gone\) \$\('btnSend'\)\.disabled = true;/);
  assert.match(APP, /hired: `[^\n]*statusHtml\(shownStatus\(w\), 'small'\)/, "the list in the Foreman's panel says it too");
  const foot = (sel, max) => CSS.split('\n').some((l) => l.startsWith(`@media (max-width: ${max}px)`) && l.slice(0, l.indexOf('.gone-note {')).includes(sel) && /\.gone-note \{ top: auto; bottom:/.test(l));
  for (const [open, max] of [['[data-left="talk"]', 760], ['[data-right="worker"]', 800], ['[data-right="crew"]', 1180]]) assert.ok(foot(open, max), `the notice stays off the top of ${open}: the close button is there`);
  assert.match(CSS, /@media \(min-width: 1180px\) \{ \[data-left="talk"\]:is\(\[data-right="crew"\], \[data-right="worker"\]\) \.gone-note:not\(:empty\) \{ max-width: min\(38rem, 100vw - var\(--fl, 0px\) - var\(--fr, 0px\) - 2 \* var\(--gap\)\); \} \}/, 'between two open panels it is no wider than what they leave free');
  assert.match(APP, /tr\.ended \|\| S\.lost\) return;/, 'a list that could not be read is no ending');
});
