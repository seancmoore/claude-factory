'use strict';
// The details of one idea in the Harbor sheet (public/harbor-idea.js): all of what is known, nothing that is not, and
// every stranger's word as plain text. Run: node --test test/harbor-idea.test.js
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const PUBLIC = path.join(__dirname, '..', 'public');
const load = () => import(pathToFileURL(path.join(PUBLIC, 'harbor-idea.js')).href);
const idea = (id, more = {}) => ({ id, text: `Idea ${id}`, change: 'One line in a file', confidence: 'medium', at: '0:14', video: id.split('-')[0], sent: '', warnings: [], state: 'new', jobId: null, stateAt: null, ...more });
const icon = (n) => `<svg data-i="${n}"></svg>`;
const noon = new Date(2026, 0, 5, 12, 0).getTime(), min = 60000;
const draw = async (i, { all = [i], jobs = {} } = {}) => (await load()).ideaHtml(i, all, (id) => (jobs ? jobs[id] || null : undefined), icon);
const words = (html) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

test('ten long warnings are all there, to the last word', async () => {
  const warnings = Array.from({ length: 10 }, (_, n) => `Warning ${n} ${'tells an AI what to do '.repeat(80)}end ${n}`);
  const html = await draw(idea('v1-1', { warnings }));
  for (const w of warnings) assert.ok(html.includes(`<li>${w}</li>`), w.slice(0, 10));
  assert.match(words(html), /Read this one with care: 10 warnings/);
  assert.doesNotMatch(await draw(idea('v1-1')), /with care/, 'no warning, no group');
});

test('what is known is shown, what is not is left out', async () => {
  const html = words(await draw(idea('v1-1', { sent: new Date(noon).toISOString() })));
  assert.match(html, /Confidence Medium the inbox program’s own guess Time in the video 0:14 Came in .*12:00 PM/);
  assert.match(html, /What was done Nothing yet\. .*No other idea here is from this video\./);
  const bare = words(await draw(idea('v1-1', { confidence: 'constructor', at: 'now', sent: 'soon', video: '' })));
  assert.equal(bare, 'What was done Nothing yet. It waits for you.');
});

test('no word of a stranger becomes markup, a link or a button', async () => {
  const evil = '<img src=x onerror="a()"> https://example.com', job = 'j"><u>';
  const i = idea('v1-1', { id: 'v1"><u>', warnings: [evil], confidence: evil, at: evil, state: 'sent', jobId: job, stateAt: noon });
  const html = await draw(i, { all: [i, idea('v1-2', { text: evil, change: evil })], jobs: { [job]: { title: evil, status: evil, workers: evil, costUsd: evil, durationMs: evil } } });
  assert.doesNotMatch(html, /<img|<a |href|<u>/);
  assert.equal(html.split('&lt;img src=x onerror=&quot;a()&quot;&gt; https://example.com').length, 4, 'warning, title, the other idea');
  const page = fs.readFileSync(path.join(PUBLIC, 'harbor.js'), 'utf8');
  assert.ok(page.includes('<b>${esc(clean(i.text))}</b>') && page.includes('${esc(clean(i.change))}</p>'), 'the text and the change of the row itself');
});

test('the other ideas of the same video, each with its state and a way to it', async () => {
  const i = idea('v1-2'), all = [idea('v1-10', { state: 'dismissed' }), i, idea('v2-1'), idea('v1-1', { state: 'sent' }), idea('v1-3')];
  const html = await draw(i, { all });
  assert.deepEqual([...html.matchAll(/data-a="goto" data-id="([^"]+)"><span>([^<]+)<\/span><small>(\w+)</g)].map((m) => m.slice(1)), [['v1-1', 'Idea v1-1', 'Sent'], ['v1-3', 'Idea v1-3', 'New'], ['v1-10', 'Idea v1-10', 'Dismissed']]);
  const { sameVideo } = await load();
  assert.deepEqual(sameVideo(idea('a', { video: '' }), [idea('b', { video: '' })]), [], 'no video is not the same video');
});

test('what was done, from the moves, or from the state where there are none', async () => {
  const { movesOf } = await load(), steps = (more) => movesOf(idea('v1-1', more)).map((m) => [m.state, m.at, m.jobId]);
  const moves = [{ state: 'sent', at: 1, jobId: 'a' }, { state: 'new', at: 2, jobId: null }];
  assert.deepEqual(steps({ moves }), [['sent', 1, 'a'], ['new', 2, null]]);
  for (const none of [undefined, null, [], 'x', [null, { state: 'constructor' }]]) {
    assert.deepEqual(steps({ moves: none }), []);
    assert.deepEqual(steps({ moves: none, state: 'sent', stateAt: 5, jobId: 'b' }), [['sent', 5, 'b']]);
  }
  assert.deepEqual(steps({ moves, state: 'dismissed', stateAt: 9 }).at(-1), ['dismissed', 9, null], 'a click the server has not listed yet');
  assert.deepEqual(steps({ moves, state: 'sent', jobId: 'c', unmarked: true }).at(-1), ['sent', null, 'c'], 'an order it could not note: no time is made up');
  const html = words(await draw(idea('v1-1', { moves: moves.map((m) => ({ ...m, at: noon + m.at * min })) })));
  assert.match(html, /Sent to a factory \S.*12:01 PM That shift is no longer in the shift log\. Brought back .*12:02 PM/);
  assert.match(words(await draw(idea('v1-1', { moves: moves.slice(1) }))), /What came before this was not kept\. Brought back/);
});

test('the shift it went to: its result, that it runs, or that it is gone', async () => {
  const i = idea('v1-1', { state: 'sent', jobId: 'j1', stateAt: noon }), shift = async (j) => { const html = await draw(i, { jobs: { j1: { title: 'Check an idea', ...j } } }); return words(html.slice(html.indexOf('hb-shift">') + 10, html.indexOf('From the same'))); };
  assert.equal(await shift({ status: 'done', durationMs: 724000, workers: 3, costUsd: 0.4 }), 'Check an idea Done Took 12 min 3 workers $0.40 Open the shift');
  assert.equal(await shift({ status: 'stopped', durationMs: 0, workers: 0, costUsd: null }), 'Check an idea Stopped 0 workers Open the shift', 'only a counted 0 is a 0');
  assert.equal(await shift({ status: 'failed' }), 'Check an idea Failed Open the shift');
  assert.match(await shift({ status: 'running', live: true, workers: 0, costUsd: 0, createdAt: noon }), /^Check an idea Running now Started .*12:00 PM Open the shift$/);
  assert.match(await shift({ status: 'waiting', live: true, workers: 1 }), /Waiting for you 1 worker Open/);
  const plan = { kind: 'limit', at: new Date(2099, 0, 5, 14, 5).getTime() };
  assert.match(await shift({ status: 'waiting', live: true, workers: 1, plan }), /^Check an idea Paused for the usage limit, goes on by itself at 2:05 PM on Jan 5 1 worker Open/);
  assert.match(await shift({ status: 'done', workers: 1, plan: { ...plan, kind: 'network', offline: true } }), /^Check an idea Lost the connection, goes on by itself once it is back 1 worker Open/, 'closed, and still not done');
  assert.match(await draw(i, { jobs: { j1: { status: 'done' } } }), /data-a="shift" data-id="v1-1" data-n="0" data-job="j1"/);
  const gone = await draw(i);
  assert.match(gone, /That shift is no longer in the shift log\./);
  assert.doesNotMatch(gone, /data-a="shift"/);
  assert.doesNotMatch(await draw(i, { jobs: null }), /no longer/, 'a log that has not come yet says nothing about the shift');
  const sprite = fs.readFileSync(path.join(PUBLIC, 'assets/icons/icons.svg'), 'utf8'), all = await draw(idea('v1-1', { warnings: ['x'], moves: ['sent', 'new', 'dismissed'].map((state) => ({ state, at: noon, jobId: 'j1' })) }), { all: [idea('v1-2')], jobs: { j1: { status: 'failed' } } });
  for (const [, n] of all.matchAll(/data-i="([^"]+)/g)) assert.ok(sprite.includes(`id="i-${n}"`), n);
  const { tookOf } = await load();
  assert.deepEqual([undefined, 0, 400, 45000, 59700, 3599000, 3900000].map(tookOf), ['', '', '1 s', '45 s', '1 min', '1 h 00 min', '1 h 05 min']);
});

test('the sheet: one idea open at a time, kept over a redraw, and shifts painted after app.js has them', () => {
  const page = fs.readFileSync(path.join(PUBLIC, 'harbor.js'), 'utf8');
  assert.match(page, /data-a="detail" data-id="\$\{id\}" aria-expanded="\$\{open\}"/);
  assert.match(page, /st\.open = from && st\.open === id \? null : id;/);
  assert.match(page, /m\?\.type === 'jobs'\) setTimeout\(paint\)/);
});
