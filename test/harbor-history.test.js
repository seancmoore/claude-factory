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
  assert.match(await draw(lines(60)), /it keeps 60 lines, older ones are gone/);
  assert.doesNotMatch(await draw(lines(59)), /are gone/);
  assert.match(await draw([], [idea('v1-1', Array.from({ length: 20 }, (_, i) => move(i % 2 ? 'new' : 'sent', now - 1e6 + i)))]), /the last 20 moves are kept/);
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
