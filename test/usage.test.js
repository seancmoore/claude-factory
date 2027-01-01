'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const U = require('../server/usage');

const H = 3600e3, NOW = new Date(2026, 11, 27, 15, 10).getTime();
const today = (u, open = 0, now = NOW) => U.view(u, open, now).today;

test('a session is paid once, however many shifts carry it on', () => {
  const u = U.load(null);
  U.book(u, '1', 'a', 2, NOW);
  U.book(u, '1', 'a', 5, NOW);
  U.book(u, '1', 'a', 5, NOW);
  U.close(u, '1', 'a', { clean: true }, NOW);
  U.book(u, '2', 'a', 6, NOW); // the count goes on from the shift before
  U.book(u, '3', 'b', 1, NOW);
  assert.equal(today(u), 7);
  U.book(u, '2', 'a', 0.5, NOW); // less than before: the count has started again
  assert.equal(today(u), 7.5);
  U.book(u, '2', 'a', NaN, NOW);
  assert.equal(today(u), 7.5);
});

// Claude Code saves the count of a session only when it ends by itself; so a stopped shift is not in the next one's number.
test('a shift that continues a stopped one counts from the last clean end', () => {
  const u = U.load(null);
  U.book(u, '1', 'a', 10, NOW);
  U.close(u, '1', 'a', {}, NOW);
  U.book(u, '2', 'a', 6, NOW);
  assert.equal(today(u), 16);
  const v = U.load(null);
  U.book(v, '1', 'a', 3, NOW);
  U.close(v, '1', 'a', { clean: true }, NOW);
  U.book(v, '2', 'a', 10, NOW);
  U.close(v, '2', 'a', { tail: 0.5 }, NOW); // stopped in the middle of a turn: our estimate for that
  const again = U.load(JSON.parse(JSON.stringify(v)));
  U.catchUp(again, [{ id: '2', sessionId: 'a', costUsd: 10, status: 'stopped', createdAt: NOW, endedAt: NOW }, { id: '1', sessionId: 'a', costUsd: 3, status: 'done', createdAt: NOW, endedAt: NOW }]);
  assert.deepEqual(again, v, 'a restart books nothing again');
  U.book(again, '3', 'a', 4, NOW);
  assert.equal(today(again), 11.5);
});

test('a saved count of 0 is still known after a restart', () => {
  const u = U.load(null);
  U.saved(u, 'a', 0, 0, NOW);
  const again = U.load(JSON.parse(JSON.stringify(u)));
  assert.equal(U.before(again, 'a', 20), 0); // null would be: never heard of it
  assert.deepEqual(again, u);
});

test('what was estimated after the last number of a clean end is not paid twice', () => {
  const u = U.load(null);
  U.book(u, '1', 'a', 4, NOW);
  U.close(u, '1', 'a', { tail: 1, clean: true }, NOW);
  U.book(u, '2', 'a', 4.8, NOW); // the estimate was a little high
  assert.equal(today(u), 5);
  U.book(u, '2', 'a', 6, NOW);
  assert.equal(Math.round(today(u) * 10), 62);
});

test('the start counts what the shift list knows and the ledger does not, once, and never a demo', () => {
  const jobs = [
    { id: '3', sessionId: 'a', costUsd: 5, status: 'done', createdAt: NOW - H, endedAt: NOW },
    { id: '2', sessionId: 'a', costUsd: 2, status: 'done', createdAt: NOW - 30 * H, endedAt: NOW - 29 * H },
    { id: 'd', sessionId: 'x', costUsd: 50, demo: true, status: 'done', createdAt: NOW, endedAt: NOW },
    { id: 'n', sessionId: 'q', costUsd: null, status: 'done', createdAt: NOW, endedAt: NOW },
  ];
  const u = U.load(null);
  U.catchUp(u, jobs);
  assert.equal(today(u), 3);
  assert.equal(U.view(u, 0, NOW).week, 5);
  const again = U.load(JSON.parse(JSON.stringify(u)));
  U.catchUp(again, jobs);
  assert.deepEqual(again, u);
  // the server died before it had saved the last turn
  U.book(u, '4', 'z', 1, NOW);
  U.catchUp(u, [{ id: '4', sessionId: 'z', costUsd: 3, status: 'running', createdAt: NOW }]);
  assert.equal(today(u), 6);
});

test('day and week: from midnight, and from the start of the plan\'s own week', () => {
  const u = U.load(null), midnight = new Date(NOW).setHours(0, 0, 0, 0);
  U.book(u, '1', 'a', 1, midnight - 60000);
  U.book(u, '2', 'b', 2, midnight);
  U.book(u, '3', 'c', 4, NOW - 6 * 24 * H);
  assert.equal(today(u), 2);
  assert.equal(today(u, 0.5), 2.5);
  assert.equal(U.view(u, 0, NOW).week, 7);
  U.setRate(u, { fiveHour: 0.03, fiveHourReset: NOW + H, sevenDay: 0.6, sevenDayReset: NOW + 5 * 24 * H }, NOW);
  const v = U.view(u, 0, NOW);
  assert.equal(v.week, 3);
  assert.deepEqual([v.fiveHour.used, v.sevenDay.used, v.at], [0.03, 0.6, NOW]);
});

test('a window that has started again reads 0, and a reading that names one window keeps the other', () => {
  const u = U.load(null);
  assert.equal(U.view(u, 0, NOW).fiveHour, null);
  U.setRate(u, { fiveHour: null, sevenDay: null }, NOW);
  assert.equal(u.rate, null);
  U.setRate(u, { fiveHour: 0.9, fiveHourReset: NOW + H, sevenDay: 0.6, sevenDayReset: NOW + 9 * H }, NOW);
  U.setRate(u, { fiveHour: 0.95, fiveHourReset: NOW + H, sevenDay: null }, NOW);
  assert.equal(u.rate.sevenDay, 0.6);
  const v = U.view(u, 0, NOW + 2 * H);
  assert.deepEqual([v.fiveHour.used, v.fiveHour.over, v.sevenDay.used], [0, NOW + H, 0.6]);
  const later = NOW + 9 * H + 7.5 * 24 * H; // no shift for more than a week: the week is still one week
  assert.ok(later - U.view(u, 0, later).weekFrom <= 7 * 24 * H);
});

test('a damaged file, and what is too old, are dropped', () => {
  const u = U.load({ spent: { x: 1, [NOW]: 'a', [U.STEP]: 3 }, sessions: { a: null, b: { usd: 2 } }, runs: { c: 1, d: { usd: 1 } }, rate: 'no' });
  assert.deepEqual(u, { spent: { [U.STEP]: 3 }, sessions: { b: { usd: 2, tail: 0, at: 0 } }, runs: { d: { usd: 1, over: false, at: 0 } }, rate: null });
  U.book(u, 'e', 'c', 1, NOW);
  assert.equal(Object.keys(u.spent).length, 1);
  assert.deepEqual(U.load([]), { spent: {}, sessions: {}, runs: {}, rate: null });
});

test('the bar at the top shows all factories together', () => {
  const app = fs.readFileSync(path.join(__dirname, '../public/app.js'), 'utf8').replace(/\r\n/g, '\n');
  const fn = (name) => { const i = app.indexOf(`function ${name}(`); return app.slice(i, app.indexOf('\n}\n', i) + 3); };
  const els = {};
  const $ = (id) => (els[id] ||= { textContent: '', style: {}, parentElement: null, closest() { return this.chip ||= { title: '', hot: false, classList: { toggle(_, on) { els[id].chip.hot = on; } } }; } });
  const S = { usage: null, live: new Set(['1', '2', '3']), jobs: [{ id: '1', status: 'running' }, { id: '2', status: 'running' }, { id: '3', status: 'waiting' }], meta: { demo: true } };
  const paint = new Function('S', '$', 'say', `${fn('money')}; return paintTotals;`)(S, $, (el, t) => { el.textContent = t; });
  paint();
  assert.deepEqual([els.stLimit.textContent, els.stWeek.textContent, els.stToday.textContent], ['n/a', 'n/a', '$0.00']);
  const now = Date.now();
  S.usage = { today: 12.5, week: 2930.4, weekFrom: now, estimate: true, at: now, fiveHour: { used: 0.034, reset: now + H }, sevenDay: { used: 0.81, reset: now + H } };
  paint();
  assert.deepEqual([els.stToday.textContent, els.stWeekCost.textContent, els.stBusy.textContent], ['≈$12.50', '≈$2,930', '2']);
  assert.deepEqual([els.stLimit.textContent, els.stLimitBar.style.width, els.stLimit.chip.hot], ['3%', '3%', false]);
  assert.deepEqual([els.stWeek.textContent, els.stWeekBar.style.width, els.stWeek.chip.hot], ['81%', '81%', true]);
  S.usage.fiveHour.reset = now - 1;
  paint();
  assert.equal(els.stLimit.textContent, '0%');
  assert.match(els.stLimit.chip.title, /started again/);
});
